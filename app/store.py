"""本地待办数据库。树结构和排序变更在同一个 SQLite 事务中提交。"""

import base64
import binascii
import json
import os
import re
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path


class ValidationError(ValueError):
    pass


class NotFound(ValidationError):
    pass


def _text(value, field, *, multiline=False):
    if not isinstance(value, str):
        raise ValidationError(f"{field}需要是文本")
    value = value.strip()
    if not value:
        raise ValidationError(f"请填写{field}")
    if not multiline and ("\r" in value or "\n" in value):
        raise ValidationError(f"{field}需要写在一行")
    return value


def new_id():
    return uuid.uuid4().hex


def normalize_due_at(value):
    if value is None:
        return None
    if isinstance(value, str) and len(value) == 20:
        try:
            parsed = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
            if parsed.isoformat(timespec="seconds") + "Z" == value:
                return value
        except ValueError:
            pass
    raise ValidationError("截止时间格式无效")


def normalize_task_date(value, field):
    if value is None:
        return None
    if isinstance(value, str) and len(value) == 10:
        try:
            if date.fromisoformat(value).isoformat() == value:
                return value
        except ValueError:
            pass
    raise ValidationError(f"{field}的日期格式无效")


THEMES = ("sage", "tide", "apricot", "midnight")

SCHEMA = (
    "CREATE TABLE IF NOT EXISTS preferences (name TEXT PRIMARY KEY, value TEXT NOT NULL)",
    """CREATE TABLE IF NOT EXISTS lists (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'list',
        position INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT ''
    )""",
    """CREATE TABLE IF NOT EXISTS archived_lists (
        list_id TEXT PRIMARY KEY REFERENCES lists(id) ON DELETE CASCADE,
        archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE VIEW IF NOT EXISTS active_lists AS
       SELECT * FROM lists WHERE id NOT IN (SELECT list_id FROM archived_lists)""",
    """CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        list_id TEXT NOT NULL REFERENCES lists(id),
        parent_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        position INTEGER NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        due_at TEXT,
        today_on TEXT,
        snoozed_until TEXT
    )""",
    "CREATE INDEX IF NOT EXISTS tasks_tree_idx ON tasks(list_id, parent_id, position)",
    "CREATE INDEX IF NOT EXISTS tasks_parent_idx ON tasks(parent_id)",
    """CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        name TEXT NOT NULL, mime_type TEXT NOT NULL, content BLOB NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS attachments_task_idx ON attachments(task_id)",
    """CREATE TABLE IF NOT EXISTS trash (
        token TEXT PRIMARY KEY, list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
        payload TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS trash_attachments (
        token TEXT NOT NULL REFERENCES trash(token) ON DELETE CASCADE,
        id TEXT NOT NULL, task_id TEXT NOT NULL, name TEXT NOT NULL, mime_type TEXT NOT NULL, content BLOB NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS trash_attachments_token_idx ON trash_attachments(token)",
)

TRASH_LIMIT = 30
MAX_ATTACHMENT = 12 * 1024 * 1024
MAX_PASTE_TASKS = 500
PASTE_LINE = re.compile(r"^(?:[-+*]|\d+[.)])\s+(?:\[([ xX])\](?:\s+|$))?")
MIME_TYPE = re.compile(r"[a-zA-Z0-9_.+-]+/[a-zA-Z0-9_.+-]+")
SUBTREE = """WITH RECURSIVE subtree(id, depth) AS (
    SELECT ?, 0 UNION ALL
    SELECT t.id, s.depth+1 FROM tasks t JOIN subtree s ON t.parent_id=s.id
) """
RESTORE_TASK = """INSERT INTO tasks(id,list_id,parent_id,title,done,position,notes,due_at,today_on,snoozed_until)
    VALUES(:id,:list_id,:parent_id,:title,:done,:position,:notes,:due_at,:today_on,:snoozed_until)"""


class Store:
    def __init__(self, db_path):
        self.db_path = Path(db_path).resolve()
        self.db_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        # SQLite creates new files with the process umask. Restrict new personal databases.
        try:
            fd = os.open(str(self.db_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            pass
        else:
            os.close(fd)
        with self._db() as conn:
            if conn.execute("PRAGMA journal_mode").fetchone()[0] != "wal":
                conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("BEGIN IMMEDIATE")
            for statement in SCHEMA:
                conn.execute(statement)
            task_columns = {column["name"] for column in conn.execute("PRAGMA table_info(tasks)")}
            for column in ("due_at", "today_on", "snoozed_until"):
                if column not in task_columns:
                    conn.execute(f"ALTER TABLE tasks ADD COLUMN {column} TEXT")
            conn.execute(
                "INSERT OR IGNORE INTO lists(id,name,kind,position) VALUES('quick','随手记','quick',0)"
            )
            conn.commit()

    @contextmanager
    def _db(self):
        conn = sqlite3.connect(str(self.db_path), timeout=15, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            yield conn
        finally:
            conn.close()

    @contextmanager
    def write(self):
        with self._db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                yield conn
                conn.commit()
            except BaseException:
                conn.rollback()
                raise

    @contextmanager
    def read(self):
        with self._db() as conn:
            conn.execute("PRAGMA query_only=ON")
            conn.execute("BEGIN")
            yield conn

    @staticmethod
    def _list(conn, list_id):
        row = conn.execute("SELECT * FROM lists WHERE id=?", (list_id,)).fetchone()
        if row is None:
            raise NotFound("清单不存在")
        return row

    @classmethod
    def _active_list(cls, conn, list_id):
        row = cls._list(conn, list_id)
        if conn.execute("SELECT 1 FROM archived_lists WHERE list_id=?", (list_id,)).fetchone():
            raise ValidationError("请先恢复已归档的清单")
        return row

    @staticmethod
    def _task(conn, task_id):
        row = conn.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
        if row is None:
            raise NotFound("事项不存在")
        return row

    def theme(self):
        with self.read() as conn:
            row = conn.execute("SELECT value FROM preferences WHERE name='theme'").fetchone()
            return row["value"] if row and row["value"] in THEMES else "sage"

    def set_theme(self, theme):
        if theme not in THEMES:
            raise ValidationError("请选择可用的主题")
        with self.write() as conn:
            conn.execute("""INSERT INTO preferences(name,value) VALUES ('theme',?)
                            ON CONFLICT(name) DO UPDATE SET value=excluded.value""", (theme,))

    def state(self):
        with self.read() as conn:
            lists = [dict(row) for row in conn.execute("SELECT * FROM active_lists ORDER BY position, id")]
            tasks = [dict(row) for row in conn.execute(
                """SELECT * FROM tasks WHERE list_id IN (SELECT id FROM active_lists)
                   ORDER BY list_id, parent_id, position, id"""
            )]
            by_id = {task["id"]: task for task in tasks}
            for task in tasks:
                task["done"] = bool(task["done"])
                task["attachments"] = []
            for row in conn.execute("""SELECT a.id,a.task_id,a.name FROM attachments a JOIN tasks t ON t.id=a.task_id
                                       WHERE t.list_id IN (SELECT id FROM active_lists) ORDER BY a.rowid"""):
                by_id[row["task_id"]]["attachments"].append({"id": row["id"], "name": row["name"]})
            archive_count = conn.execute("SELECT count(*) FROM archived_lists").fetchone()[0]
            return {"lists": lists, "tasks": tasks, "archive_count": archive_count}

    def search_index(self):
        with self.read() as conn:
            lists = [dict(row) for row in conn.execute("""
                SELECT l.id,l.name,l.notes,a.list_id IS NOT NULL AS archived
                FROM lists l LEFT JOIN archived_lists a ON a.list_id=l.id ORDER BY l.position,l.id""")]
            tasks = [dict(row) for row in conn.execute("""
                SELECT id,list_id,parent_id,title,done,notes
                FROM tasks ORDER BY list_id,parent_id,position,id""")]
        return {"lists": lists, "tasks": tasks}

    def archived_lists(self):
        with self.read() as conn:
            return [dict(row) for row in conn.execute("""
                SELECT l.id,l.name,COUNT(t.id) AS task_count,COALESCE(SUM(t.done),0) AS done_count
                FROM archived_lists a JOIN lists l ON l.id=a.list_id LEFT JOIN tasks t ON t.list_id=l.id
                GROUP BY l.id ORDER BY a.archived_at DESC, l.position, l.id""")]

    def set_archived(self, list_id, archived):
        if not isinstance(archived, bool):
            raise ValidationError("请选择归档或恢复")
        with self.write() as conn:
            if self._list(conn, list_id)["kind"] == "quick":
                raise ValidationError("随手记不能归档")
            if archived:
                conn.execute("INSERT OR IGNORE INTO archived_lists(list_id) VALUES (?)", (list_id,))
            else:
                conn.execute("DELETE FROM archived_lists WHERE list_id=?", (list_id,))

    def delete_archived_list(self, list_id, expected_name, expected_count):
        with self.write() as conn:
            row = self._list(conn, list_id)
            if row["kind"] == "quick" or not conn.execute(
                "SELECT 1 FROM archived_lists WHERE list_id=?", (list_id,)
            ).fetchone():
                raise ValidationError("只能永久删除已归档的个人清单")
            count = conn.execute("SELECT count(*) FROM tasks WHERE list_id=?", (list_id,)).fetchone()[0]
            if row["name"] != expected_name or type(expected_count) is not int or count != expected_count:
                raise ValidationError("清单内容已变化，请重新打开归档清单后确认删除")
            conn.execute("DELETE FROM tasks WHERE list_id=?", (list_id,))
            conn.execute("DELETE FROM lists WHERE id=?", (list_id,))

    def insert_list(self, conn, name, notes=""):
        name = _text(name, "清单名")
        if not isinstance(notes, str):
            raise ValidationError("清单备注需要是文本")
        list_id = new_id()
        conn.execute(
            """INSERT INTO lists(id,name,position,notes)
               SELECT ?,?,COALESCE(MAX(position),-1)+1,? FROM lists""",
            (list_id, name, notes),
        )
        return list_id

    def create_list(self, name):
        with self.write() as conn:
            return self.insert_list(conn, name)

    def rename_list(self, list_id, name):
        name = _text(name, "清单名")
        with self.write() as conn:
            if self._active_list(conn, list_id)["kind"] == "quick":
                raise ValidationError("只能重命名「我的清单」中的清单")
            conn.execute("UPDATE lists SET name=? WHERE id=?", (name, list_id))
        return name

    def move_list(self, list_id, target_id, placement):
        if not isinstance(target_id, str) or not target_id or placement not in ("before", "after"):
            raise ValidationError("请选择目标清单及其前后位置")
        with self.write() as conn:
            for key in (list_id, target_id):
                if self._active_list(conn, key)["kind"] == "quick":
                    raise ValidationError("随手记的位置固定")
            if list_id == target_id:
                return
            rows = list(conn.execute("SELECT id,position FROM active_lists WHERE kind <> 'quick' ORDER BY position,id"))
            order = [row["id"] for row in rows]
            order.remove(list_id)
            order.insert(order.index(target_id) + int(placement == "after"), list_id)
            conn.executemany("UPDATE lists SET position=? WHERE id=?", zip((row["position"] for row in rows), order))

    def _validate_parent(self, conn, list_id, parent_id):
        self._active_list(conn, list_id)
        if parent_id is not None and self._task(conn, parent_id)["list_id"] != list_id:
            raise ValidationError("上级事项必须位于目标清单")

    def _insertion_position(self, conn, list_id, parent_id, after_id, at_start=False):
        if at_start:
            position = 0
        elif after_id is None:
            return conn.execute(
                """SELECT COALESCE(MAX(position),-1)+1 FROM tasks
                   WHERE list_id=? AND parent_id IS ?""", (list_id, parent_id)
            ).fetchone()[0]
        else:
            anchor = self._task(conn, after_id)
            if (anchor["list_id"], anchor["parent_id"]) != (list_id, parent_id):
                raise ValidationError("插入位置必须是同一层级的事项")
            position = anchor["position"] + 1
        conn.execute(
            """UPDATE tasks SET position=position+1
               WHERE list_id=? AND parent_id IS ? AND position>=?""",
            (list_id, parent_id, position),
        )
        return position

    def insert_task(self, conn, list_id, title, parent_id=None, after_id=None, *,
                    done=False, notes="", due_at=None, at_start=False):
        title = _text(title, "事项标题")
        due_at = normalize_due_at(due_at)
        if not isinstance(done, bool) or not isinstance(notes, str):
            raise ValidationError("完成状态或事项备注格式无效")
        self._validate_parent(conn, list_id, parent_id)
        position = self._insertion_position(conn, list_id, parent_id, after_id, at_start)
        task_id = new_id()
        conn.execute(
            """INSERT INTO tasks
               (id,list_id,parent_id,title,done,position,notes,due_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            (task_id, list_id, parent_id, title, int(done), position, notes, due_at),
        )
        return task_id

    def create_task(self, list_id, title, parent_id=None, after_id=None, *, at_start=False, due_at=None):
        with self.write() as conn:
            return self.insert_task(conn, list_id, title, parent_id, after_id, at_start=at_start, due_at=due_at)

    def paste_tasks(self, list_id, text, parent_id=None, after_id=None, *, at_start=False):
        """Create one task per non-empty line, nesting by indentation."""
        if not isinstance(text, str):
            raise ValidationError("请提供要粘贴的文本")
        items = []
        for line in text.splitlines():
            body = line.strip()
            if not body:
                continue
            width = len(line[:len(line) - len(line.lstrip())].expandtabs(4))
            marker = PASTE_LINE.match(body)
            done = False
            if marker:
                done = (marker[1] or "").lower() == "x"
                body = body[marker.end():].strip()
            if body:
                items.append((width, body, done))
                if len(items) > MAX_PASTE_TASKS:
                    raise ValidationError("一次最多粘贴 500 条事项")
        if not items:
            raise ValidationError("粘贴的内容里没有事项")
        created = []
        with self.write() as conn:
            ancestors = []
            last_child = {}
            for width, title, done in items:
                while ancestors and ancestors[-1][0] >= width:
                    ancestors.pop()
                parent = ancestors[-1][1] if ancestors else parent_id
                after = last_child.get(parent, None if ancestors else after_id)
                first = not ancestors and parent not in last_child and at_start
                task_id = self.insert_task(conn, list_id, title, parent, after, done=done, at_start=first)
                last_child[parent] = task_id
                ancestors.append((width, task_id))
                created.append(task_id)
        return created

    def update_task(self, task_id, **fields):
        allowed = {"title", "done", "notes", "due_at", "today_on", "snoozed_until"}
        if not fields or not fields.keys() <= allowed:
            raise ValidationError("只能修改事项标题、完成状态、备注、截止时间和今天安排")
        if "title" in fields:
            fields["title"] = _text(fields["title"], "事项标题")
        if "done" in fields and type(fields["done"]) is not bool:
            raise ValidationError("完成状态需要是布尔值")
        if "notes" in fields and not isinstance(fields["notes"], str):
            raise ValidationError("事项备注需要是文本")
        if "due_at" in fields:
            fields["due_at"] = normalize_due_at(fields["due_at"])
        for key, label in (("today_on", "今天标记"), ("snoozed_until", "稍后处理")):
            if key in fields:
                fields[key] = normalize_task_date(fields[key], label)
        with self.write() as conn:
            self._active_list(conn, self._task(conn, task_id)["list_id"])
            assignments = ", ".join(name + "=?" for name in fields)
            conn.execute("UPDATE tasks SET " + assignments + " WHERE id=?", (*fields.values(), task_id))

    def move_task(self, task_id, list_id, parent_id=None, after_id=None, *, at_start=False):
        with self.write() as conn:
            self._validate_parent(conn, list_id, parent_id)
            task = self._task(conn, task_id)
            self._active_list(conn, task["list_id"])
            if parent_id is not None:
                cycle = conn.execute(
                    """WITH RECURSIVE ancestors(id,parent_id) AS (
                           SELECT id,parent_id FROM tasks WHERE id=?
                           UNION ALL
                           SELECT t.id,t.parent_id FROM tasks t JOIN ancestors a ON a.parent_id=t.id
                       ) SELECT 1 FROM ancestors WHERE id=? LIMIT 1""",
                    (parent_id, task_id),
                ).fetchone()
                if cycle:
                    raise ValidationError("事项不能移动到自己或自己的子任务下")
            if after_id == task_id:
                if (task["list_id"], task["parent_id"]) == (list_id, parent_id):
                    return
                raise ValidationError("不能以正在移动的事项作为插入位置")
            # Remove the source from its old order before calculating the new sibling index.
            # Using -1 here also excludes it from the target's MAX when reordering in place.
            conn.execute("UPDATE tasks SET position=-1 WHERE id=?", (task_id,))
            self._close_gap(conn, task)
            position = self._insertion_position(conn, list_id, parent_id, after_id, at_start)
            if list_id != task["list_id"]:
                conn.execute(
                    """WITH RECURSIVE subtree(id) AS (
                           SELECT ? UNION ALL
                           SELECT t.id FROM tasks t JOIN subtree s ON t.parent_id=s.id
                       ) UPDATE tasks SET list_id=? WHERE id IN (SELECT id FROM subtree)""",
                    (task_id, list_id),
                )
            conn.execute("UPDATE tasks SET parent_id=?, position=? WHERE id=?", (parent_id, position, task_id))

    @staticmethod
    def _close_gap(conn, task):
        conn.execute(
            """UPDATE tasks SET position=position-1
               WHERE list_id=? AND parent_id IS ? AND position>?""",
            (task["list_id"], task["parent_id"], task["position"]),
        )

    def delete_task(self, task_id):
        with self.write() as conn:
            task = self._task(conn, task_id)
            self._active_list(conn, task["list_id"])
            return self._trash(conn, task["list_id"], [task])

    def clear_done(self, list_id):
        """Remove only fully completed top-level trees, keeping progress on active trees."""
        with self.write() as conn:
            self._active_list(conn, list_id)
            children = {}
            for row in conn.execute("SELECT id,parent_id,position,done,list_id FROM tasks WHERE list_id=?", (list_id,)):
                children.setdefault(row["parent_id"], []).append(row)

            roots = []
            count = 0
            for root in children.get(None, []):
                subtree = [root]
                size = 0
                while subtree:
                    node = subtree.pop()
                    if not node["done"]:
                        break
                    size += 1
                    subtree.extend(children.get(node["id"], ()))
                else:
                    roots.append(root)
                    count += size
            return {"token": self._trash(conn, list_id, roots) if roots else None, "count": count}

    def undo_paste(self, ids):
        if (not isinstance(ids, list) or not 0 < len(ids) <= MAX_PASTE_TASKS
                or not all(isinstance(task_id, str) and task_id for task_id in ids) or len(set(ids)) != len(ids)):
            raise ValidationError("撤销粘贴的事项列表无效")
        with self.write() as conn:
            marks = ",".join("?" for _ in ids)
            tasks = list(conn.execute(f"SELECT * FROM tasks WHERE id IN ({marks})", ids))
            lists = {task["list_id"] for task in tasks}
            if len(tasks) != len(ids) or len(lists) != 1:
                raise ValidationError("粘贴的事项已发生变化，无法撤销")
            self._active_list(conn, lists.pop())
            pasted = set(ids)
            if any(row["id"] not in pasted for row in conn.execute(
                f"SELECT id FROM tasks WHERE parent_id IN ({marks})", ids
            )):
                raise ValidationError("粘贴的事项下有其他子项，无法撤销")
            self._delete_roots(conn, [task for task in tasks if task["parent_id"] not in pasted])
            return {"count": len(tasks)}

    def _delete_roots(self, conn, roots):
        for root in sorted(roots, key=lambda item: item["position"], reverse=True):
            conn.execute("DELETE FROM tasks WHERE id=?", (root["id"],))
            self._close_gap(conn, root)

    def _trash(self, conn, list_id, roots):
        token = new_id()
        has_originals = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='md_original'"
        ).fetchone()
        payload = {"roots": [root["id"] for root in roots], "tasks": [], "md_original": []}
        conn.execute("INSERT INTO trash(token,list_id,payload) VALUES(?,?,'{}')", (token, list_id))
        for root in roots:
            args = (root["id"],)
            payload["tasks"].extend(dict(row) for row in conn.execute(
                SUBTREE + "SELECT t.* FROM tasks t JOIN subtree s ON s.id=t.id ORDER BY s.depth,t.position,t.id",
                args,
            ))
            if has_originals:
                payload["md_original"].extend(dict(row) for row in conn.execute(
                    SUBTREE + "SELECT m.* FROM md_original m JOIN subtree s ON s.id=m.task_id", args))
            conn.execute(
                SUBTREE + """INSERT INTO trash_attachments(token,id,task_id,name,mime_type,content)
                    SELECT ?,a.id,a.task_id,a.name,a.mime_type,a.content
                    FROM attachments a JOIN subtree s ON s.id=a.task_id ORDER BY a.rowid""",
                (*args, token),
            )
        self._delete_roots(conn, roots)
        conn.execute("UPDATE trash SET payload=? WHERE token=?", (json.dumps(payload, ensure_ascii=False), token))
        conn.execute("DELETE FROM trash WHERE token NOT IN (SELECT token FROM trash ORDER BY rowid DESC LIMIT ?)",
                     (TRASH_LIMIT,))
        return token

    def restore_tasks(self, token):
        if not isinstance(token, str) or not token:
            raise ValidationError("撤销凭据无效")
        with self.write() as conn:
            row = conn.execute("SELECT list_id,payload FROM trash WHERE token=?", (token,)).fetchone()
            if row is None:
                raise NotFound("已无法撤销这次删除")
            list_id = row["list_id"]
            self._active_list(conn, list_id)
            payload = json.loads(row["payload"])
            by_id = {task["id"]: task for task in payload["tasks"]}
            root_ids = sorted(payload["roots"], key=lambda task_id: by_id[task_id]["position"])
            for root_id in root_ids:
                task = by_id[root_id]
                parent_id = task["parent_id"]
                if parent_id is not None and not conn.execute(
                    "SELECT 1 FROM tasks WHERE id=? AND list_id=?", (parent_id, list_id)
                ).fetchone():
                    task["parent_id"] = None
                siblings = (list_id, task["parent_id"])
                end = conn.execute(
                    "SELECT COALESCE(MAX(position),-1)+1 FROM tasks WHERE list_id=? AND parent_id IS ?", siblings
                ).fetchone()[0]
                position = min(task["position"], end) if task["parent_id"] == parent_id else end
                task["position"] = position
                conn.execute(
                    "UPDATE tasks SET position=position+1 WHERE list_id=? AND parent_id IS ? AND position>=?",
                    (*siblings, position),
                )
                # Insert each root before computing the next sibling slot.
                conn.execute(RESTORE_TASK, by_id.pop(root_id))
            conn.executemany(RESTORE_TASK, by_id.values())
            conn.execute(
                """INSERT INTO attachments(id,task_id,name,mime_type,content)
                   SELECT id,task_id,name,mime_type,content FROM trash_attachments WHERE token=? ORDER BY rowid""",
                (token,),
            )
            if payload["md_original"]:
                conn.executemany(
                    """INSERT INTO md_original(task_id,line_no,title,raw,auto_notes,images)
                       VALUES(:task_id,:line_no,:title,:raw,:auto_notes,:images)""",
                    payload["md_original"],
                )
            conn.execute("DELETE FROM trash WHERE token=?", (token,))
            return {"ids": root_ids}

    def add_attachment(self, conn, task_id, name, content, mime_type="application/octet-stream"):
        self._task(conn, task_id)
        name = _text(name, "附件名称")
        if not isinstance(content, bytes):
            raise ValidationError("附件内容必须是字节")
        attachment_id = new_id()
        conn.execute(
            "INSERT INTO attachments(id,task_id,name,mime_type,content) VALUES(?,?,?,?,?)",
            (attachment_id, task_id, name, mime_type, content),
        )
        return attachment_id

    def upload_attachment(self, task_id, name, mime_type, data):
        if not isinstance(mime_type, str) or not MIME_TYPE.fullmatch(mime_type):
            mime_type = "application/octet-stream"
        if not isinstance(data, str):
            raise ValidationError("附件内容无效")
        if len(data) > 4 * ((MAX_ATTACHMENT + 2) // 3):
            raise ValidationError("附件不能超过 12 MB")
        try:
            content = base64.b64decode(data, validate=True)
        except (ValueError, binascii.Error):
            raise ValidationError("附件内容无效") from None
        if not content:
            raise ValidationError("附件是空的")
        if len(content) > MAX_ATTACHMENT:
            raise ValidationError("附件不能超过 12 MB")
        with self.write() as conn:
            self._active_list(conn, self._task(conn, task_id)["list_id"])
            return self.add_attachment(conn, task_id, name, content, mime_type.lower())

    def delete_attachment(self, attachment_id):
        with self.write() as conn:
            row = conn.execute("SELECT task_id FROM attachments WHERE id=?", (attachment_id,)).fetchone()
            if row is None:
                raise NotFound("附件不存在")
            self._active_list(conn, self._task(conn, row["task_id"])["list_id"])
            conn.execute("DELETE FROM attachments WHERE id=?", (attachment_id,))

    def attachment(self, attachment_id):
        with self.read() as conn:
            row = conn.execute(
                "SELECT name,mime_type,content FROM attachments WHERE id=?", (attachment_id,)
            ).fetchone()
            if row is None:
                raise NotFound("附件不存在")
            return dict(row)
