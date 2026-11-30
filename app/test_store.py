"""Persistence, tree mutation, transaction and localhost HTTP regression tests."""

import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from pathlib import Path

from server import Service, open_service
from store import NotFound, Store, ValidationError


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.path = Path(self.scratch.name) / "db.sqlite3"
        self.db = Store(self.path)
        self.quick = "quick"
        self.list = self.db.create_list("阅读")

    def titles(self, list_id, parent=None):
        items = self.db.state()["tasks"]
        current = sorted(
            [item for item in items if (item["list_id"], item["parent_id"]) == (list_id, parent)],
            key=lambda item: item["position"],
        )
        self.assertEqual([item["position"] for item in current], list(range(len(current))))
        return [item["title"] for item in current]

    def test_insert_after_and_reorder(self):
        a = self.db.create_task(self.list, "需求一")
        b = self.db.create_task(self.list, "需求二")
        c = self.db.create_task(self.list, "需再跟进", after_id=a)
        self.assertEqual(self.titles(self.list), ["需求一", "需再跟进", "需求二"])
        self.db.move_task(a, self.list, after_id=b)
        self.assertEqual(self.titles(self.list), ["需再跟进", "需求二", "需求一"])
        self.db.move_task(c, self.list)
        self.assertEqual(self.titles(self.list), ["需求二", "需求一", "需再跟进"])
        self.db.move_task(c, self.list, after_id=c)
        self.assertEqual(self.titles(self.list), ["需求二", "需求一", "需再跟进"])

    def test_indent_outdent_and_cycle_rollback(self):
        a = self.db.create_task(self.list, "需求")
        b = self.db.create_task(self.list, "关注点")
        sub = self.db.create_task(self.list, "确认人", b)
        self.db.move_task(b, self.list, a)
        self.assertEqual(self.titles(self.list, a), ["关注点"])
        before = self.db.state()
        with self.assertRaises(ValidationError):
            self.db.move_task(a, self.list, sub)
        with self.assertRaises(ValidationError):
            self.db.move_task(b, self.list, b)
        with self.assertRaises(ValidationError):
            self.db.move_task(sub, self.list, after_id=b)
        self.assertEqual(self.db.state(), before)
        self.db.move_task(b, self.list, after_id=a)
        self.assertEqual(self.titles(self.list), ["需求", "关注点"])
        self.assertEqual(self.titles(self.list, b), ["确认人"])

    def test_move_tree_between_lists_preserves_ids_links_attachments(self):
        destination = self.db.create_task(self.list, "酒店")
        with self.db.write() as conn:
            root = self.db.insert_task(conn, self.quick, "读书笔记", notes="https://example.com/book")
            child = self.db.insert_task(conn, self.quick, "内部跟进", root, notes="保留原笔记")
            grandchild = self.db.insert_task(conn, self.quick, "验收", child, done=True)
            attachment = self.db.add_attachment(conn, grandchild, "图片.png", b"image", "image/png")
        adjacent = self.db.create_task(self.quick, "其它新单")
        self.db.move_task(root, self.list, destination)
        self.assertEqual(self.titles(self.quick), ["其它新单"])
        self.assertEqual(self.titles(self.list, destination), ["读书笔记"])
        items = {item["id"]: item for item in Store(self.path).state()["tasks"]}
        self.assertEqual(items[root]["notes"], "https://example.com/book")
        self.assertEqual(items[child]["notes"], "保留原笔记")
        self.assertTrue(items[grandchild]["done"])
        self.assertEqual(items[grandchild]["list_id"], self.list)
        self.assertEqual(items[grandchild]["attachments"], [{"id": attachment, "name": "图片.png"}])
        self.assertEqual(items[adjacent]["list_id"], self.quick)
        self.db.delete_task(root)
        self.assertEqual(self.titles(self.list, destination), [])
        with self.assertRaises(NotFound):
            self.db.attachment(attachment)

    def test_constraints_and_updates(self):
        task = self.db.create_task(self.list, "原名")
        self.db.update_task(task, title=" 修改后 ", done=True, notes="详情\n第二行")
        with self.assertRaises(ValidationError):
            self.db.update_task(task, list_id=self.quick)
        with self.assertRaises(ValidationError):
            self.db.update_task(task, done=1)
        with self.assertRaises(ValidationError):
            self.db.create_task(self.quick, "无效父项", parent_id=task)
        with self.assertRaises(ValidationError):
            self.db.create_task(self.list, "")
        with self.assertRaises(NotFound):
            self.db.update_task("missing", done=True)
        before = self.db.state()
        with self.assertRaises(ValidationError), self.db.write() as conn:
            self.db.insert_task(conn, self.list, "第一条")
            self.db.insert_task(conn, self.list, "")
        self.assertEqual(self.db.state(), before)
        self.assertEqual(self.titles(self.list), ["修改后"])

    def test_today_and_snooze_keep_the_deadline(self):
        task_id = self.db.create_task(self.list, "准备材料")
        deadline = "2026-12-04T09:00:00Z"
        self.db.update_task(task_id, due_at=deadline, today_on="2026-12-04", snoozed_until="2026-12-07")
        for value in ("2026-02-30", "20261204", "", 12):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                self.db.update_task(task_id, snoozed_until=value)
        self.db.move_task(task_id, self.quick)
        task = Store(self.path).state()["tasks"][0]
        self.assertEqual((task["list_id"], task["due_at"], task["today_on"], task["snoozed_until"]),
                         (self.quick, deadline, "2026-12-04", "2026-12-07"))
        self.db.update_task(task_id, snoozed_until=None, today_on=None)
        task = self.db.state()["tasks"][0]
        self.assertEqual((task["due_at"], task["today_on"], task["snoozed_until"]), (deadline, None, None))

    def test_concurrent_sibling_appends_and_reads(self):
        def append(index):
            task_id = self.db.create_task(self.list, str(index))
            self.db.update_task(task_id, done=True)
            self.db.state()
        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(append, range(27)))
        self.assertEqual(set(self.titles(self.list)), {str(i) for i in range(27)})


class HTTPTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.service = Service(Path(self.scratch.name) / "db.sqlite3")
        t = threading.Thread(target=self.service.serve_forever, daemon=True)
        t.start()
        self.addCleanup(self.scratch.cleanup)
        self.addCleanup(self.service.server_close)
        self.addCleanup(self.service.shutdown)

    def req(self, verb, path, data=None, headers=None):
        conn = HTTPConnection("127.0.0.1", self.service.server_port, timeout=3)
        try:
            merged = {"Content-Type": "application/json"}
            merged.update(headers or {})
            conn.request(verb, path, body=json.dumps(data).encode() if data is not None else None, headers=merged)
            res = conn.getresponse()
            raw = res.read()
            return res.status, json.loads(raw) if "application/json" in res.getheader("Content-Type", "") else raw
        finally:
            conn.close()

    def test_normal_http_entrypoints(self):
        self.assertEqual(self.req("GET", "/health"), (200, {"app": "outline-todo"}))
        status, item = self.req("POST", "/api/lists", {"name": "周计划"})
        self.assertEqual(status, 201)
        list_id = item["id"]
        status, task = self.req("POST", "/api/tasks", {"list_id": list_id, "title": "跟进 CR"})
        self.assertEqual(status, 201)
        task_id = task["id"]
        self.assertEqual(self.req("PATCH", "/api/tasks/" + task_id, {"done": True})[0], 200)
        self.assertEqual(self.req("POST", "/api/tasks/" + task_id + "/move", {"list_id": "quick"})[0], 200)
        ticket = self.req("GET", "/api/state")[1]["tasks"][0]
        self.assertEqual((ticket["list_id"], ticket["done"]), ("quick", True))
        self.assertEqual(self.req("DELETE", "/api/tasks/" + task_id)[0], 200)
        self.assertEqual(self.req("GET", "/api/state")[1]["tasks"], [])
        self.assertEqual(self.req("POST", "/api/tasks", {"title": "缺清单"})[0], 400)
        self.assertEqual(self.req("GET", "/api/attachments/missing")[0], 404)

    def test_theme_is_restored_before_first_paint_and_invalid_choices_do_not_overwrite_it(self):
        self.assertIn(b'data-theme="sage"', self.req("GET", "/")[1])
        self.assertEqual(self.req("PATCH", "/api/preferences/theme", {"theme": "midnight"}),
                         (200, {"theme": "midnight"}))
        for value in ("other", None, {}):
            self.assertEqual(self.req("PATCH", "/api/preferences/theme", {"theme": value})[0], 400)
        self.assertEqual(Store(self.service.store.db_path).theme(), "midnight")
        for path in ("/", "/index.html"):
            self.assertIn(b'data-theme="midnight"', self.req("GET", path)[1])

    def test_preferred_port_reuse_and_occupied_fallback(self):
        path = Path(self.scratch.name) / "db.sqlite3"
        occupied = self.service.server_port
        with open_service(path, preferred_port=occupied) as fallback:
            self.assertNotEqual(fallback.server_port, occupied)
            reusable = fallback.server_port
        with open_service(path, preferred_port=reusable) as reopened:
            self.assertEqual(reopened.server_port, reusable)
        with self.assertRaises(OSError):
            open_service(path, port=occupied)

    def test_rename_list_keeps_its_contents_and_rejects_empty_names(self):
        store = self.service.store
        list_id = store.create_list("原名")
        parent = store.create_task(list_id, "父项")
        store.create_task(list_id, "子项", parent)
        tasks_before = store.state()["tasks"]
        url = "/api/lists/" + list_id
        self.assertEqual(self.req("PATCH", url, {"name": "  新名称  "}),
                         (200, {"id": list_id, "name": "新名称"}))
        for invalid in (" ", "有\n换行", None):
            self.assertEqual(self.req("PATCH", url, {"name": invalid})[0], 400)
        self.assertEqual(self.req("PATCH", "/api/lists/missing", {"name": "名称"})[0], 404)
        self.assertEqual(self.req("PATCH", "/api/lists/quick", {"name": "名称"})[0], 400)
        state = Store(store.db_path).state()
        self.assertEqual(state["tasks"], tasks_before)
        self.assertEqual(next(row["name"] for row in state["lists"] if row["id"] == list_id), "新名称")

    def test_list_reorder_persists_and_keeps_quick_fixed(self):
        store = self.service.store
        a, b, c = [store.create_list(name) for name in ("甲", "乙", "丙")]
        task = store.create_task(c, "待办")
        def move(source, target, placement):
            return self.req("POST", "/api/lists/" + source + "/move",
                            {"target_id": target, "placement": placement})[0]
        self.assertEqual(move(c, a, "before"), 200)
        self.assertEqual(move(a, b, "after"), 200)
        for source, target, placement, status in (
            (a, "quick", "after", 400), ("quick", a, "before", 400),
            (b, "missing", "before", 404), (c, a, "inside", 400)
        ):
            self.assertEqual(move(source, target, placement), status)
        data = Store(store.db_path).state()
        self.assertEqual([row["id"] for row in data["lists"]], ["quick", c, b, a])
        self.assertEqual([(t["id"], t["list_id"]) for t in data["tasks"]], [(task, c)])

    def test_search_index_preserves_task_location_across_moves_and_archiving(self):
        store = self.service.store
        lists = [store.create_list(name) for name in ("甲", "乙")]
        parent = store.create_task(lists[1], "需求")
        with store.write() as conn:
            task = store.insert_task(conn, "quick", "核对结果", notes="CR 回归")
        store.move_task(task, lists[1], parent)
        store.set_archived(lists[1], True)
        status, data = self.req("GET", "/api/search-index")
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in data["lists"] if item["archived"]], [lists[1]])
        hit = next(item for item in data["tasks"] if item["id"] == task)
        self.assertEqual((hit["id"], hit["list_id"], hit["parent_id"], hit["notes"]),
                         (task, lists[1], parent, "CR 回归"))
        store.delete_archived_list(lists[1], "乙", 2)
        self.assertEqual(self.req("GET", "/api/search-index")[1]["tasks"], [])

    def test_archive_restore_and_delete_a_tree(self):
        store = self.service.store
        a, b, c = [store.create_list(name) for name in ("甲", "乙", "丙")]
        root = store.create_task(b, "需求")
        child = store.create_task(b, "检查点", root)
        store.update_task(child, done=True)
        with store.write() as conn:
            attachment = store.add_attachment(conn, child, "说明.txt", b"notes")
        before = store.state()["tasks"]
        path = "/api/lists/" + b
        confirmation = {"name": "乙", "task_count": 2}
        self.assertEqual(self.req("DELETE", path, confirmation)[0], 400)
        self.assertEqual(self.req("POST", "/api/lists/quick/archive", {"archived": True})[0], 400)
        self.assertEqual(self.req("DELETE", "/api/lists/quick", {"name": "随手记", "task_count": 0})[0], 400)
        self.assertEqual(self.req("POST", path+"/archive", {"archived": True})[0], 200)
        self.assertEqual(store.state()["tasks"], [])
        self.assertEqual(self.req("GET", "/api/archive")[1], [{"id": b, "name": "乙", "task_count": 2, "done_count": 1}])
        self.assertEqual(self.req("POST", "/api/tasks", {"list_id": b, "title": "过期操作"})[0], 400)
        self.assertEqual(self.req("PATCH", "/api/tasks/"+child, {"title": "过期操作"})[0], 400)
        store.move_list(c, a, "before")
        self.assertEqual(self.req("POST", path+"/archive", {"archived": False})[0], 200)
        self.assertEqual([item["id"] for item in store.state()["lists"]], ["quick", c, b, a])
        self.assertEqual(store.state()["tasks"], before)
        self.assertEqual(store.attachment(attachment)["content"], b"notes")
        store.set_archived(b, True)
        self.assertEqual(self.req("DELETE", path, dict(confirmation, task_count=1))[0], 400)
        self.assertEqual(self.req("DELETE", path, confirmation)[0], 200)
        self.assertEqual(self.req("GET", "/api/attachments/"+attachment)[0], 404)
        self.assertEqual(Store(store.db_path).archived_lists(), [])
        self.assertEqual(store.state()["archive_count"], 0)

    def test_child_at_start_stays_first_when_saved_or_moved(self):
        store = self.service.store
        group = store.create_list("需求")
        parent = store.create_task(group, "父项")
        earlier = store.create_task(group, "已有子项", parent)
        destination = {"list_id": group, "parent_id": parent, "at_start": True}
        status, new = self.req("POST", "/api/tasks", dict(destination, title="新子项"))
        self.assertEqual(status, 201)
        moved = store.create_task(group, "通过 Tab 缩进")
        self.assertEqual(self.req("POST", "/api/tasks/" + moved + "/move", destination)[0], 200)
        children = [row for row in store.state()["tasks"] if row["parent_id"] == parent]
        self.assertEqual([(r["position"], r["id"]) for r in children],
                         [(0, moved), (1, new["id"]), (2, earlier)])
        self.assertEqual(self.req("POST", "/api/tasks", dict(destination, title="冲突位置", after_id=earlier))[0], 400)

    def test_localhost_boundaries(self):
        self.assertEqual(self.req("GET", "/api/state", headers={"Host": "other.test"})[0], 403)
        self.assertEqual(self.req("POST", "/api/lists", {"name": "test"}, {"Origin": "https://other.test"})[0], 403)
        self.assertEqual(self.req("POST", "/api/lists", {"name": "test"}, {"Content-Type": "text/plain"})[0], 400)
        self.assertEqual(self.req("GET", "/../store.py")[0], 404)
        self.assertEqual(len(self.req("GET", "/api/state")[1]["lists"]), 1)


if __name__ == "__main__":
    unittest.main()
