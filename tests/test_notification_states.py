"""Server-side read/dismiss state for notifications, and push subscriptions that follow the signed-in device.

Regression: read/dismissed lived only in each phone's localStorage, so clearing storage, a reinstall or a second device
made every old alert unread and alert again; a signed-out phone kept receiving the previous account's pushes.

Everything is made up and runs on a scratch DB (no network).

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server import webpush as wp  # noqa: E402
from sync_server.app import make_handler  # noqa: E402
from sync_server.db import SyncStore  # noqa: E402

TS = "2026-12-29T12:00:00Z"
FUTURE = "2099-01-01T00:00:00Z"


def _add_user(conn, name: str, role: str = "user") -> int:
    cur = conn.execute(
        "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
        " VALUES (?, 's', 'h', 1, ?, 'approved', 1000000, ?, ?)", (name, role, TS, TS))
    return int(cur.lastrowid)


def _add_session(conn, uid: int, tag: str, revoked: str = "", expires: str = FUTURE) -> int:
    cur = conn.execute(
        "INSERT INTO sessions (user_id, device_id, device_name, token_hash, created_at, last_seen_at, expires_at, revoked_at)"
        " VALUES (?, ?, 'dev', ?, ?, ?, ?, ?)", (uid, f"dev-{tag}", f"hash-{tag}", TS, TS, expires, revoked))
    return int(cur.lastrowid)


class StateTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.a = _add_user(self.conn, "alice")
        self.b = _add_user(self.conn, "bob")
        self.adm = _add_user(self.conn, "boss", "admin")

    def _note(self, title="Hello", message="World", **kw) -> int:
        kw.setdefault("audience", "all")
        return int(self.store.create_notification(self.conn, title, message, **kw)["id"])

    def _list(self, uid, role="user"):
        return self.store.list_notifications_for_user(self.conn, uid, role)

    def test_new_alert_is_unread_and_counted(self) -> None:
        self._note()
        rows = self._list(self.a)
        self.assertEqual(len(rows), 1)
        self.assertFalse(rows[0]["read"])
        self.assertEqual(self.store.count_unread_notifications(self.conn, self.a, "user"), 1)

    def test_read_is_per_user(self) -> None:
        nid = self._note()
        self.store.mark_notifications(self.conn, self.a, "user", "read", ids=[nid])
        self.assertTrue(self._list(self.a)[0]["read"])
        self.assertFalse(self._list(self.b)[0]["read"])
        self.assertEqual(self.store.count_unread_notifications(self.conn, self.a, "user"), 0)
        self.assertEqual(self.store.count_unread_notifications(self.conn, self.b, "user"), 1)

    def test_dismiss_hides_only_for_that_user_and_implies_read(self) -> None:
        nid = self._note()
        self.store.mark_notifications(self.conn, self.a, "user", "dismiss", ids=[nid])
        self.assertEqual(self._list(self.a), [])
        self.assertEqual(len(self._list(self.b)), 1)
        self.assertEqual(self.store.count_unread_notifications(self.conn, self.a, "user"), 0)

    def test_dismiss_all(self) -> None:
        self._note("One", "1")
        self._note("Two", "2")
        n = self.store.mark_notifications(self.conn, self.a, "user", "dismiss", all_=True)
        self.assertEqual(n, 2)
        self.assertEqual(self._list(self.a), [])
        self.assertEqual(len(self._list(self.b)), 2)

    def test_marking_is_idempotent(self) -> None:
        nid = self._note()
        self.assertEqual(self.store.mark_notifications(self.conn, self.a, "user", "read", ids=[nid]), 1)
        self.assertEqual(self.store.mark_notifications(self.conn, self.a, "user", "read", ids=[nid]), 0)

    def test_identical_duplicates_are_dismissed_together(self) -> None:
        first = self._note("Probe", "same text")
        self._note("Probe", "same text")
        self.assertEqual(len(self._list(self.a)), 1)  # shown once
        self.store.mark_notifications(self.conn, self.a, "user", "dismiss", ids=[first])
        self.assertEqual(self._list(self.a), [], "the hidden duplicate must not pop up as a 'new' alert")

    def test_cannot_touch_alerts_the_user_cannot_see(self) -> None:
        adm_only = self._note("Admins", "secret", audience="admins")
        self.assertEqual(self._list(self.a), [])
        self.assertEqual(self.store.mark_notifications(self.conn, self.a, "user", "dismiss", ids=[adm_only]), 0)
        self.assertEqual(len(self._list(self.adm, "admin")), 1, "admin's alert is untouched")

    def test_targeted_alert_only_for_its_user(self) -> None:
        self._note("For Bob", "x", audience="user", target_user_id=self.b)
        self.assertEqual(self._list(self.a), [])
        self.assertEqual(len(self._list(self.b)), 1)

    def test_replacing_a_notice_keeps_its_id_and_makes_it_unread_again(self) -> None:
        first = self._note("👏 New kudos", "Ann gave kudos", audience="user", target_user_id=self.a, category="social_kudos", replace_existing_for_user=True)
        self.store.mark_notifications(self.conn, self.a, "user", "dismiss", ids=[first])
        self.assertEqual(self._list(self.a), [])
        second = self._note("👏 New kudos", "Ann and 2 others gave kudos", audience="user", target_user_id=self.a, category="social_kudos", replace_existing_for_user=True)
        self.assertEqual(second, first, "same row, so every device's state stays attached to one id")
        rows = self._list(self.a)
        self.assertEqual(len(rows), 1)
        self.assertFalse(rows[0]["read"])
        self.assertIn("2 others", rows[0]["message"])
        n = self.conn.execute("SELECT COUNT(*) FROM admin_notifications WHERE category = 'social_kudos'").fetchone()[0]
        self.assertEqual(n, 1)

    def test_state_rows_do_not_outlive_their_notification(self) -> None:
        nid = self._note("Old", "old")
        self.store.mark_notifications(self.conn, self.a, "user", "read", ids=[nid])
        self.conn.execute("DELETE FROM admin_notifications WHERE id = ?", (nid,))
        self._note("Fresh", "fresh")  # creating a notification purges orphaned state
        left = self.conn.execute("SELECT COUNT(*) FROM notification_states WHERE notification_id = ?", (nid,)).fetchone()[0]
        self.assertEqual(left, 0)

    def test_bad_action_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            self.store.mark_notifications(self.conn, self.a, "user", "explode", all_=True)


class SubscriptionBindingTests(unittest.TestCase):
    EP = "https://push.example.com/endpoint-abc-123456"
    KEYS = {"p256dh": "p" * 40, "auth": "a" * 20}

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.a = _add_user(self.conn, "alice")
        self.b = _add_user(self.conn, "bob")
        patcher = mock.patch.object(wp, "_is_safe_push_endpoint", return_value=(True, ""))
        patcher.start()
        self.addCleanup(patcher.stop)

    def _sub(self, endpoint=None, **keys):
        return {"endpoint": endpoint or self.EP, "keys": dict(self.KEYS, **keys)}

    def test_signed_out_session_stops_receiving_pushes(self) -> None:
        sid = _add_session(self.conn, self.a, "1")
        wp.save_subscription(self.conn, self.a, self._sub(), "ua", session_id=sid)
        self.assertEqual(len(wp.list_subscriptions_for_user(self.conn, self.a)), 1)
        self.conn.execute("UPDATE sessions SET revoked_at = ? WHERE id = ?", (TS, sid))
        self.assertEqual(wp.list_subscriptions_for_user(self.conn, self.a), [])
        self.assertEqual(wp.count_subscriptions(self.conn, self.a), 0)

    def test_expired_session_stops_receiving_pushes(self) -> None:
        sid = _add_session(self.conn, self.a, "1", expires="2020-01-01T00:00:00Z")
        wp.save_subscription(self.conn, self.a, self._sub(), "ua", session_id=sid)
        self.assertEqual(wp.list_subscriptions_for_user(self.conn, self.a), [])

    def test_legacy_subscription_without_session_keeps_working(self) -> None:
        wp.save_subscription(self.conn, self.a, self._sub(), "ua")
        self.assertEqual(len(wp.list_subscriptions_for_user(self.conn, self.a)), 1)

    def test_logout_cleanup_removes_only_that_sessions_devices(self) -> None:
        s1, s2 = _add_session(self.conn, self.a, "1"), _add_session(self.conn, self.a, "2")
        wp.save_subscription(self.conn, self.a, self._sub(), "ua", session_id=s1)
        wp.save_subscription(self.conn, self.a, self._sub(endpoint="https://push.example.com/other-device-999"), "ua", session_id=s2)
        self.assertEqual(wp.delete_subscriptions_for_session(self.conn, s1), 1)
        self.assertEqual(len(wp.list_subscriptions_for_user(self.conn, self.a)), 1)

    def test_same_phone_new_account_moves_with_the_same_keys(self) -> None:
        wp.save_subscription(self.conn, self.a, self._sub(), "ua", session_id=_add_session(self.conn, self.a, "1"))
        sb = _add_session(self.conn, self.b, "2")
        wp.save_subscription(self.conn, self.b, self._sub(), "ua", session_id=sb)
        self.assertEqual(wp.list_subscriptions_for_user(self.conn, self.a), [])
        self.assertEqual(len(wp.list_subscriptions_for_user(self.conn, self.b)), 1)

    def test_known_endpoint_with_different_keys_is_refused(self) -> None:
        wp.save_subscription(self.conn, self.a, self._sub(), "ua")
        with self.assertRaises(ValueError):
            wp.save_subscription(self.conn, self.b, self._sub(p256dh="z" * 40), "ua")
        self.assertEqual(len(wp.list_subscriptions_for_user(self.conn, self.a)), 1)

    def test_resubscribe_rebinds_to_the_new_session(self) -> None:
        s1, s2 = _add_session(self.conn, self.a, "1"), _add_session(self.conn, self.a, "2")
        wp.save_subscription(self.conn, self.a, self._sub(), "ua", session_id=s1)
        self.assertTrue(wp.is_endpoint_bound_to_session(self.conn, self.a, self.EP, s1))
        self.assertFalse(wp.is_endpoint_bound_to_session(self.conn, self.a, self.EP, s2))
        wp.save_subscription(self.conn, self.a, self._sub(), "ua", session_id=s2)
        self.assertTrue(wp.is_endpoint_bound_to_session(self.conn, self.a, self.EP, s2))
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0], 1)

    def test_payload_carries_the_notification_id_only_when_given(self) -> None:
        sent: list[str] = []
        with mock.patch.object(wp, "_WEBPUSH_AVAILABLE", True), \
                mock.patch.object(wp, "ensure_vapid_keys", return_value={"private_pem": "x", "public_key": "y"}), \
                mock.patch.object(wp, "Vapid", None), \
                mock.patch.object(wp, "webpush", side_effect=lambda **kw: sent.append(kw["data"])):
            row = {"id": 1, "user_id": self.a, "endpoint": self.EP, "p256dh": "p" * 40, "auth": "a" * 20}
            wp._send_to_rows(self.conn, self._tmp.name, [row], {"title": "t", "body": "b", "nid": 42})
            wp._send_to_rows(self.conn, self._tmp.name, [row], {"title": "t", "body": "b"})
        self.assertEqual(json.loads(sent[0]).get("nid"), 42)
        self.assertNotIn("nid", json.loads(sent[1]))


class NotificationApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        cls.store = SyncStore(cls._tmp.name)
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(cls.store, auto_first_admin=True))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        cls.call("POST", "/sync/v1/auth/register", {"username": "state_admin", "password": "correct horse battery"})
        cls.token = cls.call("POST", "/sync/v1/auth/login", {"username": "state_admin", "password": "correct horse battery", "device_name": "t"})[1]["token"]
        cls._patch = mock.patch.object(wp, "_is_safe_push_endpoint", return_value=(True, ""))
        cls._patch.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._patch.stop()
        cls.srv.shutdown()
        cls.srv.server_close()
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

    def _announce(self, title: str) -> int:
        code, res = self.call("POST", "/sync/v1/admin/notifications", {"title": title, "message": "body " + title, "audience": "all"}, self.token)
        self.assertEqual(code, 201)
        return int(res["notification"]["id"])

    def test_get_returns_unread_count_and_read_flag(self) -> None:
        n1 = self._announce("api one")
        code, res = self.call("GET", "/sync/v1/notifications", None, self.token)
        self.assertEqual(code, 200)
        self.assertIs(res["state_sync"], True)
        row = next(n for n in res["notifications"] if n["id"] == n1)
        self.assertIs(row["read"], False)
        before = res["unread_count"]
        code, res = self.call("POST", "/sync/v1/notifications/read", {"ids": [n1]}, self.token)
        self.assertEqual(code, 200)
        self.assertEqual(res["unread_count"], before - 1)
        code, res = self.call("GET", "/sync/v1/notifications", None, self.token)
        self.assertIs(next(n for n in res["notifications"] if n["id"] == n1)["read"], True)

    def test_dismiss_removes_it_from_the_list(self) -> None:
        n1 = self._announce("api dismiss me")
        code, res = self.call("POST", "/sync/v1/notifications/dismiss", {"ids": [n1]}, self.token)
        self.assertEqual(code, 200)
        _, res = self.call("GET", "/sync/v1/notifications", None, self.token)
        self.assertNotIn(n1, [n["id"] for n in res["notifications"]])

    def test_dismiss_all_and_bad_requests(self) -> None:
        self._announce("api bulk a")
        self._announce("api bulk b")
        self.assertEqual(self.call("POST", "/sync/v1/notifications/read", {}, self.token)[0], 400)
        self.assertEqual(self.call("POST", "/sync/v1/notifications/dismiss", {"ids": [1]}, None)[0], 401)
        code, res = self.call("POST", "/sync/v1/notifications/dismiss", {"all": True}, self.token)
        self.assertEqual(code, 200)
        self.assertEqual(res["unread_count"], 0)
        _, res = self.call("GET", "/sync/v1/notifications", None, self.token)
        self.assertEqual(res["notifications"], [])

    def test_status_reports_this_device_only_after_subscribing_in_this_session(self) -> None:
        ep = "https://push.example.com/api-device-777777"
        q = f"/sync/v1/push/status?endpoint={ep}"
        self.assertIs(self.call("GET", q, None, self.token)[1]["this_device_subscribed"], False)
        sub = {"subscription": {"endpoint": ep, "keys": {"p256dh": "p" * 40, "auth": "a" * 20}}}
        code, res = self.call("POST", "/sync/v1/push/subscribe", sub, self.token)
        self.assertEqual(code, 200)
        self.assertIs(self.call("GET", q, None, self.token)[1]["this_device_subscribed"], True)
        self.assertNotIn("this_device_subscribed", self.call("GET", "/sync/v1/push/status", None, self.token)[1])

    def test_logout_drops_the_devices_subscription(self) -> None:
        tok = self.call("POST", "/sync/v1/auth/login", {"username": "state_admin", "password": "correct horse battery", "device_name": "phone2"})[1]["token"]
        ep = "https://push.example.com/api-device-888888"
        self.call("POST", "/sync/v1/push/subscribe", {"subscription": {"endpoint": ep, "keys": {"p256dh": "q" * 40, "auth": "b" * 20}}}, tok)
        self.assertEqual(self.call("POST", "/sync/v1/auth/logout", {}, tok)[0], 200)
        n = self.store.connect().execute("SELECT COUNT(*) FROM push_subscriptions WHERE endpoint = ?", (ep,)).fetchone()[0]
        self.assertEqual(n, 0)


if __name__ == "__main__":
    unittest.main()
