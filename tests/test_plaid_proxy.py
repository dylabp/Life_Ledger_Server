"""Plaid relay: Link token consent (additional_consented_products) for investments-only Items, Update Mode rules.

Why: an Item linked with products=["investments"] (Robinhood) has no transactions consent, and Plaid refuses
/transactions/sync with "client does not have user consent to access the PRODUCT_TRANSACTIONS product. Request consent
with additional_consented_products ...". The relay therefore has to be able to pass that field, and only that.

Runs against a local FAKE upstream: no real network, no real keys. All fixtures are made up.
Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server import plaid_proxy as pp  # noqa: E402


class FakePlaid(BaseHTTPRequestHandler):
    seen: list[tuple[str, dict]] = []

    def do_POST(self) -> None:  # noqa: N802
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        FakePlaid.seen.append((self.path, body))
        out = json.dumps({"link_token": "link-sandbox-test", "expiration": "2026-12-31T00:00:00Z"}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *_a) -> None:  # silence
        pass


class LinkTokenTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), FakePlaid)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.srv.shutdown()
        cls.srv.server_close()

    def create(self, body: dict) -> dict:
        FakePlaid.seen.clear()
        status, _raw, _ct = pp.forward_plaid_request(
            "/link/token/create", body, override_client_id="test_client_id", override_secret="test_secret_value",
            override_env="sandbox", _override_host="127.0.0.1", _override_port=self.port, _use_http=True,
        )
        self.assertEqual(status, 200)
        path, sent = FakePlaid.seen[-1]
        self.assertEqual(path, "/link/token/create")
        return sent

    def test_new_link_passes_extra_consent(self):
        sent = self.create({"products": ["investments"], "additional_consented_products": ["transactions"]})
        self.assertEqual(sent["products"], ["investments"])
        self.assertEqual(sent["additional_consented_products"], ["transactions"])

    def test_extra_consent_never_overlaps_products(self):
        sent = self.create({"products": ["transactions", "investments"], "additional_consented_products": ["transactions", "investments", "liabilities"]})
        self.assertEqual(sent["additional_consented_products"], ["liabilities"])
        sent = self.create({"products": ["transactions"], "additional_consented_products": ["transactions"]})
        self.assertNotIn("additional_consented_products", sent)

    def test_update_mode_drops_products_and_carries_consent(self):
        sent = self.create({"access_token": "access-sandbox-abcdef123456", "products": ["investments"], "additional_consented_products": ["transactions"]})
        self.assertEqual(sent["access_token"], "access-sandbox-abcdef123456")
        self.assertNotIn("products", sent)  # Plaid: update mode must not send products
        self.assertEqual(sent["additional_consented_products"], ["transactions"])

    def test_update_mode_without_extra_consent_is_plain_reconnect(self):
        sent = self.create({"access_token": "access-sandbox-abcdef123456"})
        self.assertNotIn("products", sent)
        self.assertNotIn("additional_consented_products", sent)

    def test_junk_values_are_dropped(self):
        sent = self.create({"products": ["investments"], "additional_consented_products": ["transactions", "bank_wire", 7, None, "TRANSACTIONS"]})
        self.assertEqual(sent["additional_consented_products"], ["transactions"])
        sent = self.create({"products": ["investments"], "additional_consented_products": "transactions"})
        self.assertNotIn("additional_consented_products", sent)

    def test_old_clients_without_the_field_behave_as_before(self):
        sent = self.create({"products": ["investments"]})
        self.assertEqual(sent["products"], ["investments"])
        self.assertNotIn("additional_consented_products", sent)

    def test_secret_is_never_echoed_into_the_client_response(self):
        status, raw, _ = pp.forward_plaid_request(
            "/link/token/create", {"products": ["investments"]}, override_client_id="test_client_id", override_secret="test_secret_value",
            override_env="sandbox", _override_host="127.0.0.1", _override_port=self.port, _use_http=True,
        )
        self.assertEqual(status, 200)
        self.assertNotIn(b"test_secret_value", raw)


if __name__ == "__main__":
    unittest.main()
