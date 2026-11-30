"""Import and export hierarchical Markdown checklists."""
import base64
import binascii
import hashlib
import json
import re
from collections import defaultdict
from dataclasses import dataclass, field
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from store import NotFound, Store, ValidationError, normalize_due_at


LIST_LINE = re.compile(r"^(\s*)(?:[-+*]|\d+[.)])\s+(?:\[([ xX])\](?:\s+|$))?(.*)$")
HEADING = re.compile(r"^(#{1,6})\s+(.+)$")
IMAGE = re.compile(r"""<img\b[^>]*>|!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^)]*["'])?\s*\)""", re.I)
LINK = re.compile(r"\[([^\]]+)\]\((https?://[^\s)]+)\)")
URL = re.compile(r"https?://[^\s<>]+")
DEADLINE_SUFFIX = re.compile(r"\s+<!-- due: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) -->\s*$")
MAX_IMAGE = 16 * 1024 * 1024


@dataclass
class Entry:
    parent: int
    raw: str
    done: bool
    line: int
    notes: list = field(default_factory=list)


def outline(markdown):
    entries, document_notes, ancestors, headings = [], [], [], []
    pending_blanks = 0
    fence = None
    for line_no, line in enumerate(markdown.lstrip("\ufeff").splitlines(), 1):
        if not line.strip():
            pending_blanks += 1
            continue
        indent = len(line) - len(line.lstrip())
        width = len(line[:indent].expandtabs(4))
        stripped = line.lstrip()
        match = None if fence else LIST_LINE.match(line)
        h = None if fence else HEADING.match(line)
        if match or h:
            if h:
                while headings and headings[-1][0] >= len(h[1]):
                    headings.pop()
                parent = headings[-1][1] if headings else None
                headings.append((len(h[1]), len(entries)))
                ancestors.clear()
                entries.append(Entry(parent, h[2], False, line_no))
            else:
                while ancestors and ancestors[-1][0] >= width:
                    ancestors.pop()
                parent = ancestors[-1][1] if ancestors else (headings[-1][1] if headings else None)
                ancestors.append((width, len(entries)))
                entries.append(Entry(parent, match[3], (match[2] or "").lower() == "x", line_no))
        else:
            target = document_notes
            if ancestors and width > ancestors[-1][0]:
                target = entries[ancestors[-1][1]].notes
            elif ancestors and width == 0:
                ancestors.clear()
            if target and pending_blanks:
                target.extend([""] * pending_blanks)
            target.append(line if target is document_notes else line[min(indent, ancestors[-1][0] + 2):])
            marker = re.match(r"^(`{3,}|~{3,})", stripped)
            if marker:
                if fence is None:
                    fence = marker[1]
                elif stripped.rstrip().startswith(fence) and not stripped.strip(fence[0]).strip():
                    fence = None
        pending_blanks = 0
    return entries, "\n".join(document_notes).strip("\n")


class ImageTag(HTMLParser):
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "img":
            self.image = dict(attrs)


def image_ref(match):
    if match[0].startswith("<"):
        tag = ImageTag()
        tag.feed(match[0])
        attrs = getattr(tag, "image", {})
        return attrs.get("alt") or "", attrs.get("src") or ""
    return match[1] or "", match[2] or match[3] or ""


def load_image(ref, source):
    """Only the local CLI resolves filesystem references. Web imports accept inline images."""
    if ref.lower().startswith("data:"):
        head, sep, data = ref.partition(",")
        if not sep or len(data) > (MAX_IMAGE * 4 // 3 + 8) or not re.fullmatch(r"data:image/[\w.+-]+;base64", head, re.I):
            return None
        try:
            blob = base64.b64decode(data, validate=True)
        except (ValueError, binascii.Error):
            return None
        name = None
    else:
        if not source or not ref or len(ref) > 4096:
            return None
        parsed = urlsplit(ref)
        if parsed.scheme or parsed.netloc:
            return None
        path = (source.parent / unquote(parsed.path)).resolve()
        if source.parent.resolve() not in path.parents:
            return None
        try:
            if not path.is_file() or path.stat().st_size > MAX_IMAGE:
                return None
            with path.open("rb") as handle:
                blob = handle.read(MAX_IMAGE + 1)
        except OSError:
            return None
        name = path.name
    if len(blob) > MAX_IMAGE:
        return None
    if blob.startswith(b"\xff\xd8\xff"):
        mime, ext = "image/jpeg", "jpg"
    elif blob.startswith(b"\x89PNG\r\n\x1a\n"):
        mime, ext = "image/png", "png"
    elif blob.startswith((b"GIF87a", b"GIF89a")):
        mime, ext = "image/gif", "gif"
    elif blob.startswith(b"RIFF") and blob[8:12] == b"WEBP":
        mime, ext = "image/webp", "webp"
    else:
        return None
    return name or f"参考图片.{ext}", blob, mime


def display(raw):
    references = []
    value = IMAGE.sub("", raw)
    for match in LINK.finditer(value):
        references.append(match[2])
    value = LINK.sub(lambda m: m[1], value)
    for match in URL.finditer(value):
        references.append(match[0])
    value = URL.sub("", value).strip()
    value = re.sub(r"\*\*(.+?)\*\*|__(.+?)__", lambda m: m[1] or m[2], value)
    value = re.sub(r"`([^`]+)`", r"\1", value)
    if not value:
        images = [image_ref(m)[0] for m in IMAGE.finditer(raw)]
        value = next((alt for alt in images if alt.strip()), "参考截图" if images else "查看链接" if references else "未命名事项")
    return unescape(value), list(dict.fromkeys(references))


def transfer_schema(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS md_imports (
        list_id TEXT PRIMARY KEY REFERENCES lists(id) ON DELETE CASCADE,
        name TEXT NOT NULL, digest TEXT NOT NULL, source_path TEXT UNIQUE, UNIQUE(name,digest))""")
    conn.execute("""CREATE TABLE IF NOT EXISTS md_original (
        task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, line_no INTEGER NOT NULL,
        title TEXT NOT NULL, raw TEXT NOT NULL, auto_notes TEXT NOT NULL, images TEXT NOT NULL)""")


def import_markdown(store, name, content, *, source_path=None):
    if not isinstance(content, str) or not isinstance(name, str) or not name.strip():
        raise ValidationError("请选择有名称的 Markdown 文件")
    clean_name = Path(name).name.strip()
    if clean_name.lower().endswith((".md", ".markdown")):
        clean_name = Path(clean_name).stem
    if not clean_name:
        raise ValidationError("清单名称不能为空")
    src = Path(source_path).resolve() if source_path else None
    digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
    items, notes = outline(content)
    with store.write() as conn:
        transfer_schema(conn)
        old = conn.execute("SELECT list_id,digest FROM md_imports WHERE (name=? AND digest=?) OR source_path=? LIMIT 1",
                           (clean_name, digest, str(src) if src else None)).fetchone()
        if old:
            count = conn.execute("SELECT count(*) FROM tasks WHERE list_id=?", (old[0],)).fetchone()[0]
            return {"id": old[0], "list_id": old[0], "created": False, "task_count": count, "source_changed": old[1] != digest}
        list_id = store.insert_list(conn, clean_name, notes)
        ids = []
        for entry in items:
            original = entry.raw
            due_at = None
            if deadline := DEADLINE_SUFFIX.search(original):
                try:
                    due_at = normalize_due_at(deadline[1])
                except ValidationError:
                    pass
                else:
                    original = original[:deadline.start()]
            title, references = display(original)
            payload = []
            for match in IMAGE.finditer(entry.raw):
                alt, ref = image_ref(match)
                loaded = load_image(ref, src)
                if loaded:
                    payload.append((match[0], alt, loaded))
                elif ref and not ref.lower().startswith("data:"):
                    references.append(ref)
            auto_notes = "\n".join(dict.fromkeys(references))
            task_notes = "\n\n".join(part for part in (auto_notes, "\n".join(entry.notes).strip("\n")) if part)
            parent = ids[entry.parent] if entry.parent is not None else None
            tid = store.insert_task(conn, list_id, title, parent, done=entry.done, notes=task_notes, due_at=due_at)
            images = []
            for image_markup, alt, loaded in payload:
                aid = store.add_attachment(conn, tid, *loaded)
                # Keep a short marker instead of storing one more copy of a data-URI.
                marker = f"{{{{attachment:{aid}}}}}"
                original = original.replace(image_markup, marker, 1)
                images.append({"marker": marker, "id": aid, "alt": alt or "参考截图"})
            conn.execute("INSERT INTO md_original VALUES(?,?,?,?,?,?)",
                         (tid, entry.line, title, original, auto_notes, json.dumps(images, ensure_ascii=False)))
            ids.append(tid)
        conn.execute("INSERT INTO md_imports VALUES(?,?,?,?)", (list_id, clean_name, digest, str(src) if src else None))
    return {"id": list_id, "list_id": list_id, "created": True, "task_count": len(items)}


def import_text(db_path, name, markdown):
    return import_markdown(Store(db_path), name, markdown)


def export_markdown(db_path, list_id):
    store = db_path if isinstance(db_path, Store) else Store(db_path)
    with store.write() as conn:
        transfer_schema(conn)
    with store.read() as conn:
        info = conn.execute("SELECT notes FROM lists WHERE id=?", (list_id,)).fetchone()
        if info is None:
            raise NotFound("清单不存在")
        rows = conn.execute("""SELECT t.*,m.title AS original_title,m.raw,m.auto_notes,m.images
            FROM tasks t LEFT JOIN md_original m ON m.task_id=t.id WHERE t.list_id=? ORDER BY t.position,t.id""", (list_id,))
        children = defaultdict(list)
        for row in rows:
            children[row["parent_id"]].append(row)
        result = []
        stack = [(row, 0) for row in reversed(children[None])]
        while stack:
            row, depth = stack.pop()
            same_title = row["original_title"] == row["title"]
            text = row["raw"] if same_title else row["title"]
            notes = row["notes"]
            for image in json.loads(row["images"] or "[]"):
                asset = conn.execute("SELECT content,mime_type FROM attachments WHERE id=? AND task_id=?",
                                     (image["id"], row["id"])).fetchone()
                if asset is None:
                    text = text.replace(image["marker"], "")
                    continue
                data = base64.b64encode(asset["content"]).decode()
                alt = image["alt"].replace("]", "")
                inline = f"![{alt}](data:{asset['mime_type']};base64,{data})"
                text = text.replace(image["marker"], inline) if same_title else f"{text} {inline}"
            if same_title and row["auto_notes"] and (notes == row["auto_notes"] or notes.startswith(row["auto_notes"] + "\n\n")):
                notes = notes[len(row["auto_notes"]):].lstrip("\n")
            if row["due_at"]:
                text += f" <!-- due: {row['due_at']} -->"
            indent = "  " * depth
            result.append(f"{indent}- [{'x' if row['done'] else ' '}] {text}")
            if notes:
                result.extend(indent + "  " + line for line in notes.splitlines())
            stack.extend((child, depth + 1) for child in reversed(children[row["id"]]))
        if info["notes"]:
            result.extend(["", info["notes"]])
        return "\n".join(result).strip("\n") + "\n"
