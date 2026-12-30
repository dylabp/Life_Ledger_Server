"""Shopping price-lookup relay (Kroger + Open Prices): validation, trimming, secrecy, auth, rate limit, opt-in.

Everything runs against a local FAKE upstream: no real network, no real keys. All fixtures are made up.

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import base64
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server import price_proxy as pp  # noqa: E402
from sync_server.app import make_handler  # noqa: E402
from sync_server.db import SyncStore  # noqa: E402

KROGER_LOC = {"data": [
    {"locationId": "01400943", "chain": "KROGER", "name": "Test Kroger", "address": {"addressLine1": "1 Main St", "city": "Testville", "state": "OH", "zipCode": "45202"}},
    {"name": "no id, skipped"},
]}
KROGER_PRODUCTS = {"data": [
    {"productId": "0001111041700", "upc": "0001111041700", "brand": "Test Brand", "description": "Test Whole Milk",
     "items": [{"size": "1 gal", "price": {"regular": 3.99, "promo": 2.99}}]},
    {"productId": "0001111000001", "upc": "0001111000001", "brand": "Test", "description": "Regular only",
     "items": [{"size": "12 ct", "price": {"regular": 4.5, "promo": 0}}]},
    {"productId": "0001111000002", "upc": "0001111000002", "description": "Seasonal, no price", "items": [{"size": "1 ea"}]},
    {"productId": "0001111000003", "description": "no items"},
]}
OPEN_PRICES = {"items": [
    {"price": 3.5, "currency": "USD", "date": "2026-12-01", "owner": "someone_private", "proof": {"file_path": "x.jpg"},
     "price_is_discounted": True, "location": {"osm_name": "Test Market", "osm_address_city": "Testville"}},
    {"price": 3.1, "currency": "EUR", "date": "2026-11-01", "location": {"osm_name": "Euro Shop"}},
    {"price": 0, "currency": "USD", "date": "2026-10-01"},
]}


class FakeUpstream(BaseHTTPRequestHandler):
    log: list[tuple[str, str, dict]] = []
    token_calls = 0
    reject_first_bearer = False

    def log_message(self, *a) -> None:  # silence
        pass

    def _send(self, status: int, payload) -> None:
        raw = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self) -> None:
        n = int(self.headers.get("Content-Length") or 0)
        form = parse_qs(self.rfile.read(n).decode())
        if self.path == "/v1/connect/oauth2/token":
            want = "Basic " + base64.b64encode(b"testid:testsecret").decode()
            if self.headers.get("Authorization") != want or form.get("grant_type") != ["client_credentials"]:
                return self._send(401, {"error": "invalid_client"})
            FakeUpstream.token_calls += 1
            return self._send(200, {"access_token": f"tok{FakeUpstream.token_calls}", "expires_in": 1800})
        self._send(404, {})

    def do_GET(self) -> None:
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        FakeUpstream.log.append((u.path, self.headers.get("Authorization", ""), q))
        if u.path.startswith("/v1/"):
            if FakeUpstream.reject_first_bearer and FakeUpstream.token_calls == 1:
                return self._send(401, {"error": "expired"})
            if not self.headers.get("Authorization", "").startswith("Bearer tok"):
                return self._send(401, {})
            if u.path == "/v1/locations":
                return self._send(200, KROGER_LOC)
            if u.path == "/v1/products":
                return self._send(200, KROGER_PRODUCTS)
        if u.path == "/api/v1/prices":
            return self._send(200, OPEN_PRICES)
        self._send(404, {})


class Unit(unittest.TestCase):
    def test_validators(self) -> None:
        self.assertEqual(pp.clean_zip("45202"), "45202")
        self.assertEqual(pp.clean_zip("45202-1234"), "45202")
        for bad in ("4520", "abcde", "452021", "", None, "45202abc"):
            self.assertEqual(pp.clean_zip(bad), "", bad)
        self.assertEqual(pp.clean_term("  2% Milk <script>  "), "2% Milk script")
        self.assertEqual(pp.clean_term("a"), "")
        self.assertEqual(len(pp.clean_term("x" * 500)), 80)
        self.assertEqual(pp.clean_location_id("01400943"), "01400943")
        for bad in ("../x", "a b", "", "x" * 40, "0140;DROP"):
            self.assertEqual(pp.clean_location_id(bad), "", bad)
        self.assertEqual(pp.clean_code("0725439803595"), "0725439803595")
        for bad in ("abc", "123", "1234567890123456", "12345678a"):
            self.assertEqual(pp.clean_code(bad), "", bad)
        self.assertEqual((pp.clean_limit("x"), pp.clean_limit(99), pp.clean_limit(0)), (6, 12, 1))

    def test_kroger_normalizers_trim_and_skip(self) -> None:
        stores = pp.normalize_kroger_locations(KROGER_LOC)
        self.assertEqual(stores, [{"id": "01400943", "name": "Test Kroger", "chain": "KROGER", "address": "1 Main St", "city": "Testville", "state": "OH", "zip": "45202"}])
        prod = pp.normalize_kroger_products(KROGER_PRODUCTS)
        self.assertEqual([p["price"] for p in prod["results"]], [2.99, 4.5])     # promo beats regular only when lower
        self.assertEqual(prod["results"][0]["regular"], 3.99)
        self.assertEqual(prod["no_price"], 2)                                      # counted, never guessed
        self.assertEqual(pp.normalize_kroger_products(None), {"results": [], "no_price": 0})
        self.assertEqual(pp.normalize_kroger_locations("junk"), [])

    def test_open_prices_normalizer_drops_private_and_foreign_data(self) -> None:
        rows = pp.normalize_open_prices(OPEN_PRICES)
        self.assertEqual(rows, [{"price": 3.5, "currency": "USD", "date": "2026-12-01", "store": "Test Market", "city": "Testville", "discounted": True}])
        self.assertNotIn("someone_private", json.dumps(rows))

    def test_public_info_never_contains_the_secret(self) -> None:
        with mock.patch.dict(os.environ, {"KROGER_CLIENT_ID": "testid", "KROGER_CLIENT_SECRET": "topsecretvalue"}):
            for admin in (False, True):
                blob = json.dumps(pp.get_public_price_info(None, include_admin_fields=admin))
                self.assertNotIn("topsecretvalue", blob)
            self.assertTrue(pp.get_public_price_info(None, include_admin_fields=True)["kroger"]["secret_set"])
            self.assertNotIn("client_id", pp.get_public_price_info(None)["kroger"])   # id is admin-only

    def test_everything_is_off_without_config(self) -> None:
        with mock.patch.dict(os.environ, {"KROGER_CLIENT_ID": "", "KROGER_CLIENT_SECRET": "", "PRICE_PROXY_OPENPRICES": "0"}):
            cfg = pp.get_price_config(None)
            self.assertFalse(cfg["kroger_enabled"] or cfg["openprices_enabled"])
            self.assertEqual(pp.kroger_locations(cfg, "45202")[0], 503)
            self.assertEqual(pp.kroger_products(cfg, "milk", "01400943")[0], 503)
            self.assertEqual(pp.open_prices(cfg, "0725439803595")[0], 503)


class _Env(unittest.TestCase):
    """Real SyncHandler + a fake Kroger/Open Prices upstream."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        cls.fake = ThreadingHTTPServer(("127.0.0.1", 0), FakeUpstream)
        threading.Thread(target=cls.fake.serve_forever, daemon=True).start()
        fp = cls.fake.server_address[1]
        pp._BASE_OVERRIDE.update({pp.KROGER_HOST: ("127.0.0.1", fp, True), pp.OPEN_PRICES_HOST: ("127.0.0.1", fp, True)})
        cls.store = SyncStore(cls._tmp.name)
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(cls.store, auto_first_admin=True))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        cls.call("POST", "/sync/v1/auth/register", {"username": "price_admin", "password": "correct horse battery"})
        cls.token = cls.call("POST", "/sync/v1/auth/login", {"username": "price_admin", "password": "correct horse battery", "device_name": "test"})[1]["token"]

    @classmethod
    def tearDownClass(cls) -> None:
        pp._BASE_OVERRIDE.clear()
        for s in (cls.srv, cls.fake):
            s.shutdown()
            s.server_close()
        cls._tmp.cleanup()

    @classmethod
    def call(cls, method: str, path: str, body: dict | None = None, token: str | None = None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req = urllib.request.Request(cls.base + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def get(self, path: str, token: str | None = "default"):
        return self.call("GET", path, None, self.token if token == "default" else token)

    def setUp(self) -> None:
        FakeUpstream.log.clear()
        FakeUpstream.token_calls = 0
        FakeUpstream.reject_first_bearer = False
        pp.clear_token_cache()
        with self.store.connect() as c:
            c.execute("DELETE FROM server_settings WHERE key = 'price_proxy_config_json'")
            c.commit()
        env = {"KROGER_CLIENT_ID": "", "KROGER_CLIENT_SECRET": "", "PRICE_PROXY_OPENPRICES": "0"}
        p = mock.patch.dict(os.environ, env)
        p.start()
        self.addCleanup(p.stop)


class HandlerOff(_Env):
    def test_requires_sign_in(self) -> None:
        self.assertEqual(self.get("/sync/v1/prices/info", token=None)[0], 401)
        self.assertEqual(self.get("/sync/v1/prices/kroger/locations?zip=45202", token=None)[0], 401)

    def test_off_by_default_and_nothing_reaches_upstream(self) -> None:
        code, info = self.get("/sync/v1/prices/info")
        self.assertEqual(code, 200)
        self.assertFalse(info["any_enabled"])
        self.assertEqual(self.get("/sync/v1/prices/kroger/locations?zip=45202")[0], 503)
        self.assertEqual(self.get("/sync/v1/prices/kroger/products?term=milk&locationId=01400943")[0], 503)
        self.assertEqual(self.get("/sync/v1/prices/openprices?code=0725439803595")[0], 503)
        self.assertEqual(FakeUpstream.log, [])
        self.assertEqual(self.get("/sync/v1/prices/nope")[0], 404)


class HandlerOn(_Env):
    def setUp(self) -> None:
        super().setUp()
        p = mock.patch.dict(os.environ, {"KROGER_CLIENT_ID": "testid", "KROGER_CLIENT_SECRET": "testsecret", "PRICE_PROXY_OPENPRICES": "1"})
        p.start()
        self.addCleanup(p.stop)

    def test_kroger_flow_trims_responses_and_caches_the_token(self) -> None:
        code, locs = self.get("/sync/v1/prices/kroger/locations?zip=45202")
        self.assertEqual((code, locs["stores"][0]["id"]), (200, "01400943"))
        code, prod = self.get("/sync/v1/prices/kroger/products?term=whole%20milk&locationId=01400943")
        self.assertEqual(code, 200)
        self.assertEqual([r["price"] for r in prod["results"]], [2.99, 4.5])
        self.assertEqual(prod["no_price"], 2)
        self.assertEqual(FakeUpstream.token_calls, 1, "second call must reuse the cached OAuth token")
        path, auth, q = [e for e in FakeUpstream.log if e[0] == "/v1/products"][0]
        self.assertEqual((q["filter.term"], q["filter.locationId"]), ("whole milk", "01400943"))
        self.assertNotIn("topsecret", json.dumps(prod) + json.dumps(locs))

    def test_product_id_lookup_is_zero_padded(self) -> None:
        self.get("/sync/v1/prices/kroger/products?productId=1111041700&locationId=01400943")
        q = [e for e in FakeUpstream.log if e[0] == "/v1/products"][0][2]
        self.assertEqual(q["filter.productId"], "0001111041700")
        self.assertNotIn("filter.term", q)

    def test_expired_token_is_refreshed_once(self) -> None:
        FakeUpstream.reject_first_bearer = True
        code, prod = self.get("/sync/v1/prices/kroger/products?term=milk&locationId=01400943")
        self.assertEqual(code, 200)
        self.assertEqual(FakeUpstream.token_calls, 2)

    def test_bad_input_is_rejected_before_any_upstream_call(self) -> None:
        for path in ("/sync/v1/prices/kroger/locations?zip=abc",
                     "/sync/v1/prices/kroger/products?term=milk",                          # no store picked
                     "/sync/v1/prices/kroger/products?term=a&locationId=01400943",
                     "/sync/v1/prices/kroger/products?term=milk&locationId=..%2Fx",
                     "/sync/v1/prices/kroger/products?productId=abc&locationId=01400943",
                     "/sync/v1/prices/openprices?code=notabarcode"):
            self.assertEqual(self.get(path)[0], 400, path)
        self.assertEqual([e for e in FakeUpstream.log if e[0].startswith("/v1/products") or e[0] == "/api/v1/prices"], [])

    def test_open_prices_hints(self) -> None:
        code, res = self.get("/sync/v1/prices/openprices?code=0725439803595")
        self.assertEqual(code, 200)
        self.assertEqual([p["store"] for p in res["prices"]], ["Test Market"])
        q = [e for e in FakeUpstream.log if e[0] == "/api/v1/prices"][0][2]
        self.assertEqual((q["product_code"], q["currency"]), ("0725439803595", "USD"))
        self.assertNotIn("someone_private", json.dumps(res))

    def test_bad_keys_are_a_clean_error_not_a_crash(self) -> None:
        with mock.patch.dict(os.environ, {"KROGER_CLIENT_SECRET": "wrong"}):
            code, res = self.get("/sync/v1/prices/kroger/locations?zip=45202")
        self.assertEqual(code, 502)
        self.assertIn("rejected", res["error"])
        self.assertNotIn("wrong", json.dumps(res))


class HandlerRateLimit(_Env):
    """Its own class = its own server and limiter, so exhausting the window here can't affect other tests."""

    def test_per_user_rate_limit(self) -> None:
        with mock.patch.dict(os.environ, {"PRICE_PROXY_OPENPRICES": "1"}):
            codes = [self.get("/sync/v1/prices/openprices?code=0725439803595")[0] for _ in range(63)]
        self.assertEqual(codes[:3], [200, 200, 200])
        self.assertEqual(codes.count(200), 60)
        self.assertEqual(codes[60:], [429, 429, 429])


class AdminOverride(_Env):
    def test_admin_save_enables_without_restart_and_never_echoes_the_secret(self) -> None:
        code, res = self.call("PUT", "/sync/v1/admin/price-proxy", {"kroger_client_id": "testid", "kroger_client_secret": "testsecret", "openprices_enabled": True}, self.token)
        self.assertEqual(code, 200)
        self.assertTrue(res["kroger"]["enabled"] and res["kroger"]["secret_set"] and res["openprices"]["enabled"])
        self.assertNotIn("testsecret", json.dumps(res))
        self.assertEqual(self.get("/sync/v1/prices/kroger/locations?zip=45202")[0], 200)
        # saving again with a blank secret keeps the stored one
        self.call("PUT", "/sync/v1/admin/price-proxy", {"kroger_client_id": "testid"}, self.token)
        pp.clear_token_cache()
        self.assertEqual(self.get("/sync/v1/prices/kroger/locations?zip=45202")[0], 200)
        code, adm = self.get("/sync/v1/admin/price-proxy")
        self.assertEqual((code, adm["kroger"]["client_id"]), (200, "testid"))
        self.assertNotIn("testsecret", json.dumps(adm))
        # switching Kroger off turns it off again
        self.call("PUT", "/sync/v1/admin/price-proxy", {"kroger_enabled": False}, self.token)
        self.assertEqual(self.get("/sync/v1/prices/kroger/locations?zip=45202")[0], 503)

    def test_admin_endpoints_need_admin(self) -> None:
        self.assertEqual(self.call("GET", "/sync/v1/admin/price-proxy")[0], 401)
        self.assertEqual(self.call("PUT", "/sync/v1/admin/price-proxy", {"openprices_enabled": True})[0], 401)


if __name__ == "__main__":
    unittest.main()
