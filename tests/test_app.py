import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app as backend_app  # noqa: E402


class FakeSeaLion:
    def __init__(self):
        self.available_models = ["sea-lion-model"]
        self.base_url = "https://api.sea-lion.ai/v1"
        self.models_url = "https://api.sea-lion.ai/v1/models"
        self.last_articles = None
        self.last_source_note = None

    def refresh_models(self):
        return self.available_models

    def generate_answer(self, question, articles, model, source_note=""):
        self.last_articles = articles
        self.last_source_note = source_note
        return f"answer:{question}:{len(articles)}"


class AppTests(unittest.TestCase):
    def setUp(self):
        self.original_sealion = backend_app.sealion
        backend_app.sealion = FakeSeaLion()

    def tearDown(self):
        backend_app.sealion = self.original_sealion

    def test_api_search_returns_default_demo_source_and_cost(self):
        with TestClient(backend_app.app) as client:
            response = client.post("/api/search", json={"query": "hello", "model": "sea-lion-model"})

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["retrieval_used"])
        self.assertEqual(body["retrieval_status"], "success")
        self.assertEqual(body["retrieval_message"], backend_app.DEMO_RETRIEVAL_MESSAGE)
        self.assertEqual(len(body["sources"]), 1)
        self.assertEqual(body["sources"][0]["publisher"], "The Manila Times")
        self.assertEqual(body["sources"][0]["url"], backend_app.DEFAULT_DEMO_SOURCE["url"])
        self.assertEqual(body["costs"], [{"requests": 1, "estimated_license_cost": 0.003, "currency": "USD"}])

    def test_api_search_uses_matching_url_fixture_as_context(self):
        fixture_url = "https://www.manilatimes.net/2026/03/08/news/chinas-maritime-militia-presence-in-south-china-sea-hit-record-high-in-2025-says-us-based-monitor/2295415"

        with TestClient(backend_app.app) as client:
            response = client.post("/api/search", json={"query": f"summarize this - {fixture_url}", "model": "sea-lion-model"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(backend_app.sealion.last_articles), 1)
        self.assertEqual(backend_app.sealion.last_articles[0]["url"], fixture_url)
        self.assertIn("maritime militia presence", backend_app.sealion.last_articles[0]["title"])
        self.assertIn("maritime militia presence", backend_app.sealion.last_source_note)

    def test_api_config_reports_demo_mode(self):
        with TestClient(backend_app.app) as client:
            response = client.get("/api/config")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "demoRetrievalEnabled": True,
                "statusMessage": backend_app.DEMO_RETRIEVAL_MESSAGE,
            },
        )

    def test_root_serves_frontend_index(self):
        with TestClient(backend_app.app) as client:
            response = client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertIn("Licensed AI Search", response.text)

    def test_model_validation_still_applies(self):
        with TestClient(backend_app.app) as client:
            response = client.post("/api/search", json={"query": "hello", "model": "wrong-model"})

        self.assertEqual(response.status_code, 400)
        self.assertIn("not allowed to use the selected model", response.json()["detail"])


if __name__ == "__main__":
    unittest.main()
