import base64
import tempfile
import unittest
from pathlib import Path

from store import NotFound, Store, ValidationError
from transfer import export_markdown, import_markdown


class FeatureTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Store(Path(tmp.name) / "tasks.sqlite3")
        self.list_id = self.store.create_list("清单")

    def test_delete_and_restore_preserves_subtree_attachment_and_markdown(self):
        imported = import_markdown(self.store, "计划", "- [ ] [查看说明](https://example.com)\n  - [x] 子项\n")
        list_id = imported["list_id"]
        root, child = [task["id"] for task in self.store.state()["tasks"] if task["list_id"] == list_id]
        self.store.update_task(root, notes="第一行\n第二行")
        data = base64.b64encode(b"image").decode()
        attachment = self.store.upload_attachment(child, "图.png", "image/png", data)
        before = self.store.state()
        markdown = export_markdown(self.store, list_id)

        token = self.store.delete_task(root)
        self.assertEqual(self.store.state()["tasks"], [])
        with self.assertRaises(NotFound):
            self.store.attachment(attachment)
        self.assertEqual(self.store.restore_tasks(token), {"ids": [root]})
        self.assertEqual(self.store.state(), before)
        self.assertEqual(export_markdown(self.store, list_id), markdown)
        self.assertEqual(self.store.attachment(attachment)["content"], b"image")
        with self.assertRaises(NotFound):
            self.store.restore_tasks(token)

    def test_clear_done_removes_only_complete_top_level_trees_and_restores_order(self):
        first, active, partial, last_but_one, last = [
            self.store.create_task(self.list_id, title) for title in ("甲", "乙", "丙", "丁", "戊")
        ]
        active_child = self.store.create_task(self.list_id, "乙的已完成子项", active)
        partial_child = self.store.create_task(self.list_id, "丙的未完成子项", partial)
        last_child = self.store.create_task(self.list_id, "戊的已完成子项", last)
        for task_id in (first, partial, last_but_one, last, active_child, last_child):
            self.store.update_task(task_id, done=True)
        before = self.store.state()

        result = self.store.clear_done(self.list_id)
        self.assertEqual(result["count"], 4)
        self.assertEqual({task["id"] for task in self.store.state()["tasks"]},
                         {active, partial, active_child, partial_child})
        self.assertEqual(self.store.clear_done(self.list_id), {"token": None, "count": 0})
        self.assertEqual(self.store.restore_tasks(result["token"]), {"ids": [first, last_but_one, last]})
        self.assertEqual(self.store.state(), before)

    def test_restore_falls_back_to_top_level_when_parent_is_gone(self):
        parent = self.store.create_task(self.list_id, "父项")
        child = self.store.create_task(self.list_id, "子项", parent)
        token = self.store.delete_task(child)
        self.store.delete_task(parent)
        self.store.restore_tasks(token)
        restored = self.store.state()["tasks"][0]
        self.assertEqual((restored["id"], restored["parent_id"], restored["position"]), (child, None, 0))

    def test_permanent_list_deletion_purges_deleted_subtrees_and_attachments(self):
        task = self.store.create_task(self.list_id, "事项")
        self.store.upload_attachment(task, "图.png", "image/png", "eA==")
        token = self.store.delete_task(task)
        self.store.set_archived(self.list_id, True)
        with self.assertRaises(ValidationError):
            self.store.restore_tasks(token)
        self.store.delete_archived_list(self.list_id, "清单", 0)
        with self.assertRaises(NotFound):
            self.store.restore_tasks(token)
        with self.store.read() as conn:
            self.assertEqual(conn.execute("SELECT count(*) FROM trash_attachments").fetchone()[0], 0)

    def test_paste_and_undo_are_atomic_and_protect_children_outside_paste(self):
        anchor = self.store.create_task(self.list_id, "前项")
        existing = self.store.create_task(self.list_id, "后项")
        before = self.store.state()
        ids = self.store.paste_tasks(self.list_id, "- 甲\n  - [x] 甲的子项\n    1. 孙项\n* 乙", after_id=anchor)
        tasks = {task["id"]: task for task in self.store.state()["tasks"]}
        self.assertEqual(len(ids), 4)
        self.assertEqual([tasks[task_id]["parent_id"] for task_id in ids], [None, ids[0], ids[1], None])
        self.assertTrue(tasks[ids[1]]["done"])
        self.assertEqual([tasks[task_id]["position"] for task_id in (anchor, ids[0], ids[3], existing)],
                         [0, 1, 2, 3])

        self.store.move_task(existing, self.list_id, ids[0])
        with_extra_child = self.store.state()
        with self.assertRaises(ValidationError):
            self.store.undo_paste(ids)
        self.assertEqual(self.store.state(), with_extra_child)
        self.store.move_task(existing, self.list_id)
        self.assertEqual(self.store.undo_paste(ids), {"count": 4})
        self.assertEqual(self.store.state(), before)

    def test_paste_has_a_limit_and_inserts_under_parent(self):
        parent = self.store.create_task(self.list_id, "父项")
        existing = self.store.create_task(self.list_id, "原来的子项", parent)
        before = self.store.state()
        for invalid in ("  \n", "太多\n" * 501, None):
            with self.assertRaises(ValidationError):
                self.store.paste_tasks(self.list_id, invalid)
        self.assertEqual(self.store.state(), before)
        ids = self.store.paste_tasks(self.list_id, "甲\n乙", parent, at_start=True)
        rows = [task for task in self.store.state()["tasks"] if task["parent_id"] == parent]
        self.assertEqual([task["id"] for task in rows], [*ids, existing])


if __name__ == "__main__":
    unittest.main()
