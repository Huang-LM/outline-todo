import base64
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

from server import Service
from store import MAX_ATTACHMENT


class ServerFeatureTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.service = Service(Path(tmp.name) / "tasks.sqlite3")
        self.addCleanup(self.service.server_close)
        thread = threading.Thread(target=self.service.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.service.shutdown)
        self.port = self.service.server_address[1]

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=8)
        self.addCleanup(conn.close)
        headers = dict(headers or {})
        payload = None
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        conn.request(method, path, payload, headers)
        response = conn.getresponse()
        data = response.read()
        conn.close()
        if "application/json" in response.getheader("Content-Type", "") and data:
            data = json.loads(data)
        return response, data

    def test_state_revalidates_and_due_date_is_created_atomically(self):
        first, body = self.request("GET", "/api/state")
        self.assertEqual(first.status, 200)
        self.assertEqual(body["lists"][0]["id"], "quick")
        etag = first.getheader("ETag")
        self.assertTrue(etag)
        for method in ("GET", "HEAD"):
            cached, body = self.request(method, "/api/state", headers={"If-None-Match": '"other", W/' + etag})
            self.assertEqual(cached.status, 304)
            self.assertEqual(cached.getheader("ETag"), etag)
            self.assertIsNone(cached.getheader("Content-Length"))
            self.assertEqual(body, b"")

        values = {"list_id": "quick", "title": "新事项", "due_at": "2026-12-05T08:00:00Z"}
        response, _ = self.request("POST", "/api/tasks", dict(values, due_at="明天"))
        self.assertEqual(response.status, 400)
        response, result = self.request("POST", "/api/tasks", values)
        self.assertEqual(response.status, 201)
        response, body = self.request("GET", "/api/state", headers={"If-None-Match": etag})
        self.assertEqual(response.status, 200)
        self.assertNotEqual(response.getheader("ETag"), etag)
        self.assertEqual([(task["id"], task["due_at"]) for task in body["tasks"]],
                         [(result["id"], values["due_at"])])

    def test_public_paste_and_restore_routes(self):
        response, body = self.request("POST", "/api/tasks/paste", {"list_id": "quick", "text": "甲\n  - [x] 乙"})
        self.assertEqual(response.status, 201)
        root, child = body["ids"]
        response, _ = self.request("PATCH", "/api/tasks/" + child, {"notes": "可编辑的备注"})
        self.assertEqual(response.status, 200)
        response, body = self.request("DELETE", "/api/tasks/" + root)
        self.assertEqual(response.status, 200)
        response, body = self.request("POST", "/api/tasks/restore", {"token": body["token"]})
        self.assertEqual((response.status, body), (200, {"ids": [root]}))
        response, body = self.request("POST", "/api/tasks/undo-paste", {"ids": [root, child]})
        self.assertEqual((response.status, body), (200, {"count": 2}))
        response, body = self.request("POST", "/api/lists/quick/clear-done", {})
        self.assertEqual((response.status, body), (200, {"token": None, "count": 0}))

    def test_maximum_attachment_size_and_download(self):
        task_id = self.service.store.create_task("quick", "事项")
        content = b"x" * MAX_ATTACHMENT
        route = "/api/tasks/" + task_id + "/attachments"
        values = {"name": "图.png", "mime_type": "image/png", "data": base64.b64encode(content).decode()}
        response, body = self.request("POST", route, values)
        self.assertEqual(response.status, 201)
        attachment = "/api/attachments/" + body["id"]
        response, data = self.request("GET", attachment)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.getheader("Content-Type"), "image/png")
        self.assertEqual(data, content)
        values["data"] = base64.b64encode(content + b"x").decode()
        response, _ = self.request("POST", route, values)
        self.assertEqual(response.status, 400)
        response, _ = self.request("DELETE", attachment)
        self.assertEqual(response.status, 200)
        response, _ = self.request("GET", attachment)
        self.assertEqual(response.status, 404)


if __name__ == "__main__":
    unittest.main()
