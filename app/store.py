"""本地待办数据库。树结构和排序变更在同一个 SQLite 事务中提交。"""

import os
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
)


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

    def create_task(self, list_id, title, parent_id=None, after_id=None, *, at_start=False):
        with self.write() as conn:
            return self.insert_task(conn, list_id, title, parent_id, after_id, at_start=at_start)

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
            conn.execute("DELETE FROM tasks WHERE id=?", (task_id,))
            self._close_gap(conn, task)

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

    def attachment(self, attachment_id):
        with self.read() as conn:
            row = conn.execute(
                "SELECT name,mime_type,content FROM attachments WHERE id=?", (attachment_id,)
            ).fetchone()
            if row is None:
                raise NotFound("附件不存在")
            return dict(row)
