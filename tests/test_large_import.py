import json
import unittest
from unittest.mock import patch

from api import index as exporter


class CanvasResponse:
    def __init__(self, data, status=200):
        self.data = data
        self.status_code = status
        self.ok = 200 <= status < 400

    def json(self):
        return self.data


class LargeImportTests(unittest.TestCase):
    def setUp(self):
        self.client = exporter.app.test_client()
        with self.client.session_transaction() as session:
            session["unlocked"] = True
        self.headers = {"X-Requested-With": "fetch"}
        self.creds = {"base": "https://canvas.example", "token": "test-secret"}
        self.preflight = {
            "id": 7,
            "pre_attachment": {
                "upload_url": "https://canvas.example/upload",
                "upload_params": {
                    "key": "signed-key",
                    "success_action_redirect": "https://canvas.example/api/v1/files/42/create_success?uuid=test",
                },
            },
        }
        self.credential_patch = patch.object(exporter, "get_creds", return_value=self.creds)
        self.post_patch = patch.object(exporter.requests, "post", return_value=CanvasResponse(self.preflight))
        self.credential_patch.start()
        self.post_patch.start()
        self.addCleanup(self.credential_patch.stop)
        self.addCleanup(self.post_patch.stop)

    def start_import(self, size):
        return self.client.post("/api/import_start", headers=self.headers,
                                json={"course_id": "12", "name": "course.imscc", "size": size})

    def test_direct_upload_threshold_and_maximum(self):
        small = self.start_import(exporter.PROXY_FILE_LIMIT)
        self.assertEqual(small.status_code, 200)
        self.assertNotIn("direct_upload", small.json)
        for size in (exporter.PROXY_FILE_LIMIT + 1, exporter.IMPORT_FILE_LIMIT):
            with self.subTest(size=size):
                response = self.start_import(size)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json["direct_upload"]["params"]["key"], "signed-key")
                self.assertNotIn(self.creds["token"], response.json["upload_token"])
        self.assertEqual(self.start_import(exporter.IMPORT_FILE_LIMIT + 1).status_code, 400)

    def test_confirmation_uses_canvas_redirect_from_encrypted_preflight(self):
        token = self.start_import(exporter.PROXY_FILE_LIMIT + 1).json["upload_token"]
        with patch.object(exporter, "canvas_call", return_value=CanvasResponse({})) as call:
            response = self.client.post("/api/import_confirm", headers=self.headers, json={"upload_token": token})
        self.assertTrue(response.json["confirmed"])
        self.assertEqual(call.call_args.args[2], self.preflight["pre_attachment"]["upload_params"]["success_action_redirect"])

    def test_confirmation_rejects_invalid_token_and_external_redirect(self):
        invalid = self.client.post("/api/import_confirm", headers=self.headers, json={"upload_token": "invalid"})
        self.assertEqual(invalid.status_code, 400)
        state = {"creds_id": exporter.import_creds_id(self.creds), "params": {
            "success_action_redirect": "https://other.example/api/v1/files/42/create_success?uuid=test"}}
        token = exporter.FERNET.encrypt(json.dumps(state).encode()).decode()
        with patch.object(exporter, "canvas_call") as call:
            response = self.client.post("/api/import_confirm", headers=self.headers, json={"upload_token": token})
        self.assertEqual(response.status_code, 400)
        call.assert_not_called()

    def test_storage_without_redirect_requires_migration_state_check(self):
        state = {"creds_id": exporter.import_creds_id(self.creds), "params": {}}
        token = exporter.FERNET.encrypt(json.dumps(state).encode()).decode()
        response = self.client.post("/api/import_confirm", headers=self.headers, json={"upload_token": token})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json["confirmed"])


if __name__ == "__main__":
    unittest.main()
