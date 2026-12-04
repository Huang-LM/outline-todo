"""localhost-only HTTP service used by the desktop app and its embedded web UI."""

import argparse
import errno
import hashlib
import json
import logging
import mimetypes
import os
import sqlite3
import tempfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from store import MAX_ATTACHMENT, NotFound, Store, ValidationError


STATIC_ROOT = Path(__file__).resolve().parent / "static"
MAX_REQUEST_SIZE = 16 * 1024 * 1024
MAX_UPLOAD_REQUEST_SIZE = 4 * ((MAX_ATTACHMENT + 2) // 3) + 4096


class Service(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, db_path, port=0):
        self.store = Store(db_path)
        super().__init__(("127.0.0.1", port), Handler)
        port = self.server_address[1]
        self.url = f"http://127.0.0.1:{port}"
        self.hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}


class Handler(BaseHTTPRequestHandler):
    server_version = "OutlineTodo"
    sys_version = ""

    def do_GET(self):
        self._dispatch()

    def do_HEAD(self):
        self._dispatch()

    def do_POST(self):
        self._dispatch()

    def do_PATCH(self):
        self._dispatch()

    def do_DELETE(self):
        self._dispatch()

    def _dispatch(self):
        try:
            host = self.headers.get("Host", "").lower()
            origin = self.headers.get("Origin")
            if host not in self.server.hosts or (origin and origin != "http://" + host):
                self._json({"error": "仅允许本机应用访问"}, HTTPStatus.FORBIDDEN)
                return
            path = unquote(urlsplit(self.path).path)
            if self.command in ("GET", "HEAD"):
                self._get(path)
            else:
                self._mutate(path)
        except NotFound as exc:
            self._json({"error": str(exc)}, HTTPStatus.NOT_FOUND)
        except (ValidationError, ValueError) as exc:
            self._json({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except sqlite3.IntegrityError:
            self._json({"error": "这项修改与现有数据冲突"}, HTTPStatus.CONFLICT)
        except sqlite3.OperationalError:
            logging.exception("数据库操作失败")
            self._json({"error": "暂时无法读写本地数据库，请重试"}, HTTPStatus.SERVICE_UNAVAILABLE)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception:
            logging.exception("本地请求失败")
            self._json({"error": "本地操作失败，请重试"}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def _get(self, path):
        store = self.server.store
        parts = path.strip("/").split("/")
        if path == "/health":
            self._json({"app": "outline-todo"})
        elif path == "/api/state":
            payload = json.dumps(store.state(), ensure_ascii=False).encode("utf-8")
            etag = '"' + hashlib.blake2b(payload, digest_size=16).hexdigest() + '"'
            accepted = self.headers.get("If-None-Match", "").split(",")
            if any(tag.strip().removeprefix("W/") in ("*", etag) for tag in accepted):
                self._response(b"", None, HTTPStatus.NOT_MODIFIED, etag=etag)
            else:
                self._response(payload, "application/json; charset=utf-8", etag=etag)
        elif path == "/api/search-index":
            self._json(store.search_index())
        elif path == "/api/archive":
            self._json(store.archived_lists())
        elif len(parts) == 3 and parts[:2] == ["api", "attachments"]:
            attachment = store.attachment(parts[2])
            mime = attachment["mime_type"]
            inline_image = mime in {"image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"}
            disposition = "inline" if inline_image else "attachment"
            self._response(
                attachment["content"], mime if inline_image else "application/octet-stream",
                disposition=f"{disposition}; filename*=UTF-8''{quote(attachment['name'], safe='')}",
            )
        elif len(parts) == 4 and parts[:2] == ["api", "lists"] and parts[3] == "markdown":
            from transfer import export_markdown

            with store.read() as conn:
                name = store._list(conn, parts[2])["name"]
            content = export_markdown(store, parts[2])
            self._response(
                content.encode("utf-8"), "text/markdown; charset=utf-8",
                disposition="attachment; filename*=UTF-8''" + quote(name + ".md", safe=""),
            )
        elif parts[0] == "api":
            raise NotFound("接口不存在")
        else:
            # Resolve before checking containment so a linked asset cannot expose local files.
            candidate = (STATIC_ROOT / (path.lstrip("/") or "index.html")).resolve()
            if STATIC_ROOT not in candidate.parents or not candidate.is_file():
                raise NotFound("资源不存在")
            mime = mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
            if mime.startswith("text/") or candidate.suffix in (".js", ".mjs"):
                mime += "; charset=utf-8"
            content = candidate.read_bytes()
            if candidate == STATIC_ROOT / "index.html":
                content = content.replace(b'data-theme="sage"', f'data-theme="{store.theme()}"'.encode(), 1)
            self._response(content, mime)

    def _mutate(self, path):
        if not path.startswith("/api/"):
            raise NotFound("接口不存在")
        store = self.server.store
        parts = path.strip("/").split("/")
        upload = (self.command == "POST" and len(parts) == 4
                  and parts[:2] == ["api", "tasks"] and parts[3] == "attachments")
        body = self._body(MAX_UPLOAD_REQUEST_SIZE if upload else MAX_REQUEST_SIZE)
        if self.command == "PATCH" and path == "/api/preferences/theme":
            theme = body.get("theme")
            store.set_theme(theme)
            self._json({"theme": theme})
        elif self.command == "POST" and path == "/api/lists":
            self._json({"id": store.create_list(body.get("name"))}, HTTPStatus.CREATED)
        elif self.command == "PATCH" and len(parts) == 3 and parts[:2] == ["api", "lists"]:
            self._json({"id": parts[2], "name": store.rename_list(parts[2], body.get("name"))})
        elif self.command == "POST" and len(parts) == 4 and parts[:2] == ["api", "lists"] and parts[3] == "archive":
            store.set_archived(parts[2], body.get("archived"))
            self._json({"id": parts[2]})
        elif self.command == "DELETE" and len(parts) == 3 and parts[:2] == ["api", "lists"]:
            store.delete_archived_list(parts[2], body.get("name"), body.get("task_count"))
            self._json({"id": parts[2]})
        elif self.command == "POST" and len(parts) == 4 and parts[:2] == ["api", "lists"] and parts[3] == "move":
            store.move_list(parts[2], body.get("target_id"), body.get("placement"))
            self._json({"id": parts[2]})
        elif self.command == "POST" and len(parts) == 4 and parts[:2] == ["api", "lists"] and parts[3] == "clear-done":
            self._json(store.clear_done(parts[2]))
        elif self.command == "POST" and path == "/api/tasks":
            list_id, parent_id, after_id, at_start = self._destination(body)
            task_id = store.create_task(
                list_id, body.get("title"), parent_id, after_id, at_start=at_start, due_at=body.get("due_at")
            )
            self._json({"id": task_id}, HTTPStatus.CREATED)
        elif self.command == "POST" and path == "/api/tasks/paste":
            list_id, parent_id, after_id, at_start = self._destination(body)
            ids = store.paste_tasks(list_id, body.get("text"), parent_id, after_id, at_start=at_start)
            self._json({"ids": ids}, HTTPStatus.CREATED)
        elif self.command == "POST" and path == "/api/tasks/undo-paste":
            self._json(store.undo_paste(body.get("ids")))
        elif self.command == "POST" and path == "/api/tasks/restore":
            self._json(store.restore_tasks(body.get("token")))
        elif len(parts) == 3 and parts[:2] == ["api", "tasks"] and self.command == "PATCH":
            store.update_task(parts[2], **body)
            self._json({"id": parts[2]})
        elif len(parts) == 3 and parts[:2] == ["api", "tasks"] and self.command == "DELETE":
            self._json({"id": parts[2], "token": store.delete_task(parts[2])})
        elif upload:
            attachment_id = store.upload_attachment(parts[2], body.get("name"), body.get("mime_type"), body.get("data"))
            self._json({"id": attachment_id}, HTTPStatus.CREATED)
        elif len(parts) == 3 and parts[:2] == ["api", "attachments"] and self.command == "DELETE":
            store.delete_attachment(parts[2])
            self._json({"id": parts[2]})
        elif (len(parts) == 4 and parts[:2] == ["api", "tasks"]
              and parts[3] == "move" and self.command == "POST"):
            list_id, parent_id, after_id, at_start = self._destination(body)
            store.move_task(parts[2], list_id, parent_id, after_id, at_start=at_start)
            self._json({"id": parts[2]})
        elif self.command == "POST" and path == "/api/import":
            from transfer import import_text

            if not isinstance(body.get("markdown"), str):
                raise ValidationError("请提供 Markdown 文本")
            name = body.get("name")
            if not isinstance(name, str) or not name.strip():
                raise ValidationError("请输入清单名")
            self._json(import_text(store.db_path, name, body["markdown"]), HTTPStatus.CREATED)
        else:
            raise NotFound("接口不存在")

    def _destination(self, body):
        list_id = body.get("list_id")
        parent_id, after_id = body.get("parent_id"), body.get("after_id")
        if not isinstance(list_id, str) or not list_id:
            raise ValidationError("请指定目标清单")
        for value in (parent_id, after_id):
            if value is not None and (not isinstance(value, str) or not value):
                raise ValidationError("上级或插入位置无效")
        at_start = body.get("at_start", False)
        if not isinstance(at_start, bool) or (at_start and after_id is not None):
            raise ValidationError("插入位置无效")
        return list_id, parent_id, after_id, at_start

    def _body(self, max_size):
        if self.headers.get("Transfer-Encoding"):
            raise ValidationError("请求需要提供内容长度")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValidationError("请求长度无效") from None
        if length == 0 and self.command == "DELETE":
            return {}
        if self.headers.get_content_type() != "application/json":
            raise ValidationError("此请求需要 JSON 内容")
        if length < 0 or length > max_size:
            raise ValidationError("请求正文过大")
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
        except (ValueError, UnicodeDecodeError):
            raise ValidationError("JSON 内容无效") from None
        if not isinstance(body, dict):
            raise ValidationError("需要 JSON 对象")
        return body

    def _json(self, value, status=HTTPStatus.OK):
        self._response(json.dumps(value, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", status)

    def _response(self, body, content_type, status=HTTPStatus.OK, disposition=None, etag=None):
        self.send_response(status)
        if content_type:
            self.send_header("Content-Type", content_type)
        if status != HTTPStatus.NOT_MODIFIED:
            self.send_header("Content-Length", str(len(body)))
        if etag:
            self.send_header("ETag", etag)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        if disposition:
            self.send_header("Content-Disposition", disposition)
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def log_message(self, fmt, *args):
        # Request URLs can contain private task IDs. Log operational errors in _dispatch only.
        pass


def open_service(db_path, port=0, preferred_port=None):
    if preferred_port is None:
        return Service(db_path, port)
    try:
        return Service(db_path, preferred_port)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE or not preferred_port:
            raise
        return Service(db_path, 0)


def main():
    parser = argparse.ArgumentParser(description="Outline Todo 本地服务")
    parser.add_argument("--db", type=Path, required=True)
    port_options = parser.add_mutually_exclusive_group()
    port_options.add_argument("--port", type=int, default=0)
    port_options.add_argument("--preferred-port", type=int, help="优先复用上次端口，占用后改用随机端口")
    parser.add_argument("--ready-file", type=Path)
    args = parser.parse_args()
    with open_service(args.db, args.port, args.preferred_port) as service:
        if args.ready_file:
            args.ready_file.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=str(args.ready_file.parent), delete=False
            ) as marker:
                json.dump({"url": service.url}, marker)
            os.replace(marker.name, args.ready_file)
        print(service.url, flush=True)
        service.serve_forever()


if __name__ == "__main__":
    main()
