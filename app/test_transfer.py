"""Markdown import and export regression tests."""
import base64
import tempfile
import unittest
from pathlib import Path

from store import Store
from transfer import export_markdown, import_markdown, import_text, outline


class TransferTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.store = Store(self.directory / "tasks.sqlite3")

    def test_tree_round_trip_and_exactly_once_import(self):
        source = "- [ ] **阅读计划**\n  - [X] 子任务\n    - [ ] 核对`chapter`\n  - [ ] 同级\n\n\t说明\n\n- [x] More https://example.org/a\n\n本周笔记\n\n尾注"
        created = import_text(self.store.db_path, "本周.md", source)
        self.assertFalse(import_text(self.store.db_path, "本周.md", source)["created"])
        state = self.store.state()
        by_title = {row["title"]: row for row in state["tasks"]}
        self.assertEqual(by_title["核对chapter"]["parent_id"], by_title["子任务"]["id"])
        self.assertTrue(by_title["子任务"]["done"])
        self.assertEqual(by_title["同级"]["parent_id"], by_title["阅读计划"]["id"])
        self.assertEqual(by_title["同级"]["notes"], "说明")
        self.assertEqual(by_title["More"]["notes"], "https://example.org/a")
        self.assertEqual(state["lists"][1]["notes"], "本周笔记\n\n尾注")
        exported = export_markdown(self.store, created["id"])
        self.assertEqual(exported.count("https://example.org/a"), 1)
        self.assertIn("    - [ ] 核对`chapter`", exported)
        self.store.update_task(by_title["More"]["id"], title="修改标题")
        self.assertIn("修改标题\n  https://example.org/a", export_markdown(self.store, created["id"]))
        self.assertTrue(import_text(self.store.db_path, "另外一份.md", source)["created"])

    def test_reader_keeps_fenced_code_in_notes(self):
        entries, notes = outline("- [ ] 真实任务\n\n```md\n- [x] 原样代码\n```\n")
        self.assertEqual(len(entries), 1)
        self.assertIn("- [x] 原样代码", notes)

    def test_deadline_round_trip(self):
        deadline = "2026-12-04T09:00:00Z"
        first = import_text(self.store.db_path, "原清单",
                            f"- [ ] **检查资料** <!-- due: {deadline} -->\n  保留备注")
        exported = export_markdown(self.store, first["id"])
        restored = import_text(self.store.db_path, "还原清单", exported)
        self.assertEqual(exported.count("<!-- due:"), 1)
        task = next(t for t in self.store.state()["tasks"] if t["list_id"] == restored["id"])
        self.assertEqual((task["title"], task["notes"], task["due_at"]), ("检查资料", "保留备注", deadline))

    def test_attachment_round_trip_and_web_import_cannot_read_local_files(self):
        blob = b"\x89PNG\r\n\x1a\n" + b"example"
        (self.directory / "图 1.png").write_bytes(blob)
        source = self.directory / "笔记.md"
        content = "- [ ] <img src=\"图%201.png\" alt=\"页面截图\" />"
        src = import_markdown(self.store, source.name, content, source_path=source)
        t = self.store.state()["tasks"][0]
        self.assertEqual(t["title"], "页面截图")
        self.assertEqual(self.store.attachment(t["attachments"][0]["id"])["content"], blob)
        exported = export_markdown(self.store, src["id"])
        self.assertIn(base64.b64encode(blob).decode(), exported)
        web = import_text(self.store.db_path, "网页导入", content)
        other = import_text(self.store.db_path, "带附件的导出件", exported)
        tasks = {t["list_id"]: t for t in self.store.state()["tasks"]}
        self.assertFalse(tasks[web["id"]]["attachments"])
        self.assertEqual(len(tasks[other["id"]]["attachments"]), 1)
        self.assertEqual(self.store.attachment(tasks[other["id"]]["attachments"][0]["id"])["content"], blob)
        self.assertFalse(import_markdown(self.store, source.name, content + "\n- [ ] 修改", source_path=source)["created"])
