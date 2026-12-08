import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from unittest.mock import patch

from backend import server as app


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.data_patch = patch.object(app, "DATA_DIR", Path(cls.temp.name))
        cls.upload_patch = patch.object(app, "UPLOAD_DIR", Path(cls.temp.name) / "uploads")
        cls.db_patch = patch.object(app, "DB_PATH", Path(cls.temp.name) / "trace.sqlite3")
        cls.data_patch.start(); cls.upload_patch.start(); cls.db_patch.start()
        app.init_db()
        cls.http = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.http.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown(); cls.http.server_close(); cls.thread.join(timeout=2)
        cls.data_patch.stop(); cls.upload_patch.stop(); cls.db_patch.stop()
        cls.temp.cleanup()

    def request(self, path, body=None, headers=None):
        data = json.dumps(body).encode() if body is not None else None
        request_headers = {"Content-Type": "application/json"} if data else {}
        request_headers.update(headers or {})
        request = Request(self.base + path, data=data, headers=request_headers)
        try:
            with urlopen(request, timeout=3) as response:
                payload = response.read()
                value = json.loads(payload) if response.headers.get_content_type() == "application/json" else payload
                return response.status, value
        except HTTPError as error:
            return error.code, json.loads(error.read())

    def test_public_reports_never_include_private_details(self):
        status, response = self.request("/api/reports")
        self.assertEqual(status, 200)
        encoded = json.dumps(response)
        self.assertNotIn("teal moons", encoded)
        self.assertNotIn("answerHash", encoded)
        self.assertNotIn("distinctive", encoded)

    def test_challenge_returns_question_but_not_answer(self):
        status, response = self.request("/api/challenge?lost_id=demo-lost-wallet")
        self.assertEqual(status, 200)
        self.assertIn("question", response)
        self.assertNotIn("answer", response)

    def test_wrong_ownership_answer_is_rejected(self):
        status, response = self.request("/api/claims", {"lostId": "demo-lost-wallet", "foundId": "demo-found-match", "answer": "wrong"})
        self.assertEqual(status, 400)
        self.assertNotIn("teal", response["error"].lower())

    def test_verified_claim_requires_human_approval_then_confirmation(self):
        status, response = self.request("/api/claims", {"lostId": "demo-lost-wallet", "foundId": "demo-found-match", "answer": "teal moons"})
        self.assertEqual(status, 201)
        claim_id = response["claim"]["id"]
        self.assertTrue(response["humanApprovalRequired"])
        status, rejected = self.request(f"/api/claims/{claim_id}/confirm", {})
        self.assertEqual(status, 400)
        self.assertIn("staff-approved", rejected["error"].lower())
        status, approved = self.request(f"/api/claims/{claim_id}/approve", {"humanApproval": True})
        self.assertEqual(status, 200)
        self.assertEqual(approved["claim"]["status"], "ready_for_handover")
        status, complete = self.request(f"/api/claims/{claim_id}/confirm", {})
        self.assertEqual(status, 200)
        self.assertEqual(complete["claim"]["status"], "recovered")

    def test_staff_approval_requires_configured_server_token(self):
        status, response = self.request("/api/claims", {"lostId": "demo-lost-wallet", "foundId": "demo-found-match", "answer": "teal moons"})
        self.assertEqual(status, 201)
        claim_id = response["claim"]["id"]
        with patch.dict(app.os.environ, {"TRACE_STAFF_TOKEN": "test-staff-token"}):
            status, _ = self.request(f"/api/claims/{claim_id}/approve", {"humanApproval": True})
            self.assertEqual(status, 403)
            status, _ = self.request(
                f"/api/claims/{claim_id}/approve",
                {"humanApproval": True},
                {"Authorization": "Bearer test-staff-token"},
            )
            self.assertEqual(status, 200)

    def test_nonloopback_bind_requires_staff_token(self):
        with patch.dict(app.os.environ, {"TRACE_HOST": "0.0.0.0"}, clear=True):
            with self.assertRaises(RuntimeError):
                app.configured_address()

    def test_invalid_report_is_rejected(self):
        status, response = self.request("/api/reports", {"kind": "lost"})
        self.assertEqual(status, 400)
        self.assertIn("category", response["error"].lower())

    def test_api_rejects_non_json_content_type(self):
        status, response = self.request(
            "/api/reports",
            {"kind": "lost"},
            {"Content-Type": "text/plain"},
        )
        self.assertEqual(status, 400)
        self.assertIn("application/json", response["error"])

    def test_report_rejects_non_string_image_data(self):
        report = {"kind": "found", "category": "book", "color": "blue", "description": "Notebook", "location": "Library", "imageData": 7}
        status, response = self.request("/api/reports", report)
        self.assertEqual(status, 400)
        self.assertIn("data URL string", response["error"])

    def test_api_serves_built_frontend_for_single_service_deployment(self):
        with tempfile.TemporaryDirectory() as directory:
            dist = Path(directory)
            (dist / "index.html").write_text("<main>TRACE frontend</main>", encoding="utf-8")
            with patch.object(app, "DIST_DIR", dist):
                status, response = self.request("/")
        self.assertEqual(status, 200)
        self.assertIn(b"TRACE frontend", response)

    def test_uploaded_photos_are_private_unless_sharing_is_opted_in(self):
        image = "data:image/png;base64,iVBORw0KGgo="
        report = {"kind": "found", "category": "book", "color": "blue", "description": "Blue field notebook", "location": "West quad", "occurredAt": "2026-12-07T10:00:00+00:00", "imageData": image}
        status, private_result = self.request("/api/reports", report)
        self.assertEqual(status, 201)
        self.assertIsNone(private_result["report"]["imageUrl"])
        with app.database() as db:
            private_url = db.execute("SELECT image_url FROM reports WHERE id=?", (private_result["report"]["id"],)).fetchone()[0]
        status, _ = self.request(private_url)
        self.assertEqual(status, 404)

        status, public_result = self.request("/api/reports", {**report, "shareImage": True})
        self.assertEqual(status, 201)
        public_url = public_result["report"]["imageUrl"]
        self.assertIsNotNone(public_url)
        status, _ = self.request(public_url)
        self.assertEqual(status, 200)

    def test_failed_ownership_attempts_are_rate_limited(self):
        body = {"lostId": "demo-lost-bottle", "foundId": "demo-found-id", "answer": "incorrect"}
        results = [self.request("/api/claims", body)[0] for _ in range(6)]
        self.assertEqual(results, [400, 400, 400, 400, 400, 429])

    def test_metrics_use_ranked_candidates_from_the_seeded_fixture(self):
        with app.database() as db:
            db.execute(
                "INSERT INTO reports (id,kind,category,color,description,location,occurred_at,image_public,demo,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                ("user-found-report", "found", "umbrella", "red", "User submitted", "Quad", "2026-12-07T10:00:00+00:00", 0, 0, app.iso_now()),
            )
        status, response = self.request("/api/metrics")
        self.assertEqual(status, 200)
        self.assertEqual(response["sampleCount"], 30)
        self.assertEqual(response["top1"], 100)
        self.assertEqual(response["recallAt3"], 100)
        self.assertGreaterEqual(response["latencyMs"], 0)
        self.assertIn("not a real-world", response["note"])
        self.assertIn("traceFalsePositives", response)

    def test_investigation_writes_live_agent_trace_entries(self):
        status, _ = self.request("/api/matches?lost_id=demo-lost-wallet")
        self.assertEqual(status, 200)
        status, response = self.request("/api/dashboard")
        self.assertEqual(status, 200)
        names = {agent["agent"] for agent in response["agents"]}
        expected = {"Supervisor", "Candidate retrieval", "Evidence analyst", "Contradiction detective"}
        self.assertTrue(expected.issubset(names))

    def test_gemini_dna_fields_are_type_checked_and_bounded(self):
        result = app.validate_dna({"category": {"unexpected": True}, "colors": "black", "shape": "s" * 200, "observed": ["smooth", 4]})
        self.assertEqual(result["category"], "uncertain")
        self.assertEqual(result["colors"], [])
        self.assertEqual(len(result["shape"]), 80)
        self.assertEqual(result["observed"], ["smooth"])


if __name__ == "__main__":
    unittest.main()