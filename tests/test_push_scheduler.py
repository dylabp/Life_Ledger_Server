"""Scheduled phone pings must never repeat: re-uploads keep "already sent today", one-off dated pings fire only
on their date, a failed delivery is retried, and alert pushes honor the daily caps.

Everything is made up and runs against a scratch DB with the real send function mocked (no network, no pywebpush).

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import datetime as dt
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

from sync_server import push_scheduler as sched  # noqa: E402
from sync_server import webpush as wp  # noqa: E402
from sync_server.app import make_handler  # noqa: E402
from sync_server.db import SyncStore  # noqa: E402

TS = "2026-12-29T12:00:00Z"
TUE_0901 = dt.datetime(2026, 12, 29, 9, 1, tzinfo=dt.timezone.utc)  # a Tuesday


class _SyncThread:
    """Runs the target immediately so async dispatch can be asserted on."""

    def __init__(self, target=None, daemon=None, **_kw):
        self._target = target

    def start(self) -> None:
        if self._target:
            self._target()


class PushSchedulerTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES ('pinger', 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (TS, TS))
        self.uid = int(cur.lastrowid)
        self.sent: list[dict] = []
        self.send_result = {"sent": 1, "failed": 0, "wire_bytes": 100}
        self._patches = [
            mock.patch.object(wp, "is_installed", return_value=True),
            mock.patch.object(wp, "send_push_to_user", side_effect=self._fake_send),
        ]
        for p in self._patches:
            p.start()
            self.addCleanup(p.stop)

    def _fake_send(self, conn, data_dir, uid, payload, max_payload_bytes=512):
        self.sent.append(dict(payload))
        return dict(self.send_result)

    def _put(self, items):
        return self.store.replace_push_schedules(self.conn, self.uid, items)

    def _item(self, **kw):
        base = {"key": "meds:1:09:00", "label": "Take Aspirin", "body": "1 tab", "category": "meds", "hhmm": "09:00",
                "days": [0, 1, 2, 3, 4, 5, 6], "tz_offset_min": 0, "enabled": True}
        base.update(kw)
        return base

    def test_second_tick_does_not_resend(self) -> None:
        self._put([self._item()])
        self.assertEqual(sched.run_scheduler_tick(self.store, TUE_0901), 1)
        self.assertEqual(sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=30)), 0)
        self.assertEqual(len(self.sent), 1)

    def test_reupload_after_send_keeps_sent_mark(self) -> None:
        self._put([self._item(body="1 tab")])
        sched.run_scheduler_tick(self.store, TUE_0901)
        # The app re-uploads (text changed, e.g. a count went from 3 to 2): same key => same ping, already sent today.
        self._put([self._item(label="Take Aspirin (2 left)", body="changed")])
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=40))
        self.assertEqual(len(self.sent), 1)

    def test_new_key_is_a_new_ping(self) -> None:
        self._put([self._item()])
        sched.run_scheduler_tick(self.store, TUE_0901)
        self._put([self._item(), self._item(key="meds:2:09:00", label="Take Vitamin D")])
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=40))
        self.assertEqual([p["title"] for p in self.sent], ["Take Aspirin", "Take Vitamin D"])

    def test_missing_key_falls_back_to_category_time_label(self) -> None:
        it = self._item()
        it.pop("key")
        self._put([it])
        sched.run_scheduler_tick(self.store, TUE_0901)
        self._put([it])
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=40))
        self.assertEqual(len(self.sent), 1)

    def test_reupload_during_send_does_not_cause_a_second_send(self) -> None:
        self._put([self._item()])

        def _send_and_reupload(conn, data_dir, uid, payload, max_payload_bytes=512):
            self.sent.append(dict(payload))
            # A second connection (the HTTP handler) swaps the list while the scheduler is mid-send.
            c2 = self.store.connect()
            try:
                self.store.replace_push_schedules(c2, self.uid, [self._item()])
            finally:
                c2.close()
            return {"sent": 1, "failed": 0, "wire_bytes": 100}

        with mock.patch.object(wp, "send_push_to_user", side_effect=_send_and_reupload):
            sched.run_scheduler_tick(self.store, TUE_0901)
            sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=30))
        self.assertEqual(len(self.sent), 1)

    def test_total_failure_is_retried_inside_grace_window(self) -> None:
        self._put([self._item()])
        self.send_result = {"sent": 0, "failed": 1, "wire_bytes": 0, "last_error": "boom"}
        sched.run_scheduler_tick(self.store, TUE_0901)
        self.send_result = {"sent": 1, "failed": 0, "wire_bytes": 100}
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=30))
        self.assertEqual(len(self.sent), 2)
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=60))
        self.assertEqual(len(self.sent), 2)

    def test_outside_grace_window_never_fires(self) -> None:
        self._put([self._item()])
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(minutes=10))
        self.assertEqual(self.sent, [])

    def test_on_date_fires_only_on_its_date_and_ignores_weekdays(self) -> None:
        self._put([self._item(key="bills:09:00", category="bills", label="2 Bills Due", on_date="2026-12-30", days=[0])])
        sched.run_scheduler_tick(self.store, TUE_0901)  # 12-29: not its date yet
        self.assertEqual(self.sent, [])
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(days=1))  # 12-30 (a Wednesday, days=[0] would block)
        self.assertEqual([p["title"] for p in self.sent], ["2 Bills Due"])
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(days=1, seconds=30))
        self.assertEqual(len(self.sent), 1)

    def test_same_key_different_dates_are_separate_pings(self) -> None:
        self._put([
            self._item(key="bills:09:00", category="bills", on_date="2026-12-29"),
            self._item(key="bills:09:00", category="bills", on_date="2026-12-30"),
        ])
        self.assertEqual(len(self.store.list_push_schedules(self.conn, self.uid)), 2)

    def test_stale_dated_rows_are_cleaned_up(self) -> None:
        self._put([self._item(key="old", on_date="2026-12-20"), self._item(key="new", on_date="2026-12-29")])
        sched.run_scheduler_tick(self.store, TUE_0901)
        keys = {r["sched_key"] for r in self.store.list_push_schedules(self.conn, self.uid)}
        self.assertEqual(keys, {"new"})

    def test_bad_on_date_is_dropped_to_recurring(self) -> None:
        saved = self._put([self._item(on_date="not-a-date")])
        self.assertEqual(saved[0]["on_date"], "")

    def test_too_many_schedules_leaves_existing_untouched(self) -> None:
        self._put([self._item()])
        with self.assertRaises(ValueError):
            self._put([self._item(key=f"k{i}") for i in range(500)])
        self.assertEqual(len(self.store.list_push_schedules(self.conn, self.uid)), 1)

    def _put_src(self, items, source):
        return self.store.replace_push_schedules(self.conn, self.uid, items, source=source)

    def test_phone_and_desktop_lists_do_not_wipe_each_other(self) -> None:
        self._put_src([self._item(key="meds:1:09:00")], "phone")
        self._put_src([self._item(key="daily-checkin", category="checkin", label="Check-In", hhmm="20:00")], "desktop")
        rows = self.store.list_push_schedules(self.conn, self.uid)
        self.assertEqual(sorted(r["source"] for r in rows), ["desktop", "phone"])
        # the phone uploads again: the desktop's row is untouched
        self._put_src([self._item(key="meds:1:09:00", label="Take Aspirin 2")], "phone")
        self.assertEqual(sorted(r["source"] for r in self.store.list_push_schedules(self.conn, self.uid)), ["desktop", "phone"])

    def test_same_ping_in_both_lists_is_sent_once(self) -> None:
        self._put_src([self._item(key="meds:1:09:00")], "phone")
        self._put_src([self._item(key="meds|09:00")], "desktop")  # same category, time and text, different key
        sched.run_scheduler_tick(self.store, TUE_0901)
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=30))
        self.assertEqual(len(self.sent), 1)
        self.assertTrue(all(r["last_sent_local_date"] == "2026-12-29" for r in self.store.list_push_schedules(self.conn, self.uid)))

    def test_other_source_reupload_does_not_resend(self) -> None:
        self._put_src([self._item(key="meds:1:09:00")], "phone")
        sched.run_scheduler_tick(self.store, TUE_0901)
        # the desktop now uploads the same ping with a brand-new key (last_sent starts empty there)
        self._put_src([self._item(key="meds|09:00")], "desktop")
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=30))
        self.assertEqual(len(self.sent), 1)

    def test_different_text_in_the_other_list_is_a_different_ping(self) -> None:
        self._put_src([self._item(key="a")], "phone")
        self._put_src([self._item(key="b", label="Something else")], "desktop")
        sched.run_scheduler_tick(self.store, TUE_0901)
        self.assertEqual(len(self.sent), 2)

    def test_source_aware_upload_replaces_legacy_rows_but_legacy_clients_still_work(self) -> None:
        self._put_src([self._item(key="old")], "")  # an older client with no source
        self._put_src([self._item(key="new")], "phone")
        self.assertEqual([r["sched_key"] for r in self.store.list_push_schedules(self.conn, self.uid)], ["new"])
        self._put_src([self._item(key="x")], "")
        self._put_src([self._item(key="y")], "")
        self.assertEqual(sorted(r["sched_key"] for r in self.store.list_push_schedules(self.conn, self.uid)), ["new", "y"])

    def test_source_that_stopped_uploading_goes_quiet_after_a_month(self) -> None:
        self._put_src([self._item(key="meds:1:09:00")], "desktop")
        self.conn.execute("UPDATE push_schedules SET updated_at = '2026-10-01T00:00:00+00:00'")
        sched.run_scheduler_tick(self.store, TUE_0901)
        self.assertEqual(self.sent, [])
        self._put_src([self._item(key="meds:1:09:00")], "desktop")  # the app is opened again
        sched.run_scheduler_tick(self.store, TUE_0901 + dt.timedelta(seconds=30))
        self.assertEqual(len(self.sent), 1)

    def test_clear_one_source_leaves_the_other(self) -> None:
        self._put_src([self._item(key="a")], "phone")
        self._put_src([self._item(key="b", label="B")], "desktop")
        self.assertEqual(self.store.clear_push_schedules(self.conn, self.uid, "phone"), 1)
        self.assertEqual([r["source"] for r in self.store.list_push_schedules(self.conn, self.uid)], ["desktop"])
        self.assertEqual(self.store.clear_push_schedules(self.conn, self.uid), 1)

    def test_source_name_is_sanitized(self) -> None:
        saved = self._put_src([self._item()], "Phone; DROP TABLE users")
        self.assertEqual(saved[0]["source"], "phonedroptableusers"[:16])

    def test_server_upgrade_keeps_sent_mark_for_a_legacy_reupload(self) -> None:
        # A row as an older server stored it: no key yet. The migration backfills the key an old client re-upload resolves to.
        self.conn.execute(
            "INSERT INTO push_schedules (user_id, label, body, category, hhmm, days_json, tz_offset_min, enabled, last_sent_local_date, created_at, sched_key)"
            " VALUES (?, 'Old ping', 'b', 'meds', '09:00', '[0,1,2,3,4,5,6]', 0, 1, '2026-12-29', ?, '')", (self.uid, TS))
        reopened = SyncStore(self._tmp.name)  # re-runs the migrations, like a server restart after the upgrade
        c2 = reopened.connect()
        try:
            out = reopened.replace_push_schedules(c2, self.uid, [{"label": "Old ping", "body": "b", "category": "meds", "hhmm": "09:00", "days": [0, 1, 2, 3, 4, 5, 6]}])
        finally:
            c2.close()
        self.assertEqual(out[0]["last_sent_local_date"], "2026-12-29")

    def test_zone_name_follows_daylight_saving(self) -> None:
        # Uploaded in winter (Denver = UTC-7, offset 420); in July Denver is UTC-6, so 09:00 local = 15:00 UTC.
        self._put_src([self._item(key="meds:1:09:00", tz_offset_min=420, tz_name="America/Denver")], "phone")
        summer_wrong = dt.datetime(2026, 7, 14, 16, 1, tzinfo=dt.timezone.utc)  # what the old fixed offset would have used
        summer_right = dt.datetime(2026, 7, 14, 15, 1, tzinfo=dt.timezone.utc)
        sched.run_scheduler_tick(self.store, summer_wrong)
        self.assertEqual(self.sent, [])
        sched.run_scheduler_tick(self.store, summer_right)
        self.assertEqual(len(self.sent), 1)

    def test_without_zone_name_the_offset_is_used(self) -> None:
        self._put_src([self._item(key="meds:1:09:00", tz_offset_min=420)], "phone")
        sched.run_scheduler_tick(self.store, dt.datetime(2026, 7, 14, 16, 1, tzinfo=dt.timezone.utc))
        self.assertEqual(len(self.sent), 1)

    def test_bad_zone_names_are_dropped_and_fall_back_to_offset(self) -> None:
        for bad in ("Not/AZone", "../../etc/passwd", "x" * 200, "America/Denver; DROP", 12):
            saved = self._put_src([self._item(key="k", tz_offset_min=420, tz_name=bad)], "phone")
            self.assertEqual(saved[0]["tz_name"], "", bad)
        good = self._put_src([self._item(key="k", tz_offset_min=420, tz_name="Europe/London")], "phone")
        self.assertEqual(good[0]["tz_name"], "Europe/London")

    def test_per_user_daily_cap_blocks_scheduler(self) -> None:
        self.store.update_push_limits(self.conn, {"push_max_per_user_day": 1})
        self.store.record_push_usage(self.conn, self.uid, 1, 0, 100, day_utc="2026-12-29")
        self._put([self._item()])
        sched.run_scheduler_tick(self.store, TUE_0901)
        self.assertEqual(self.sent, [])


class AlertPushCapTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES ('boss', 's', 'h', 1, 'admin', 'approved', 1000000, ?, ?)", (TS, TS))
        self.uid = int(cur.lastrowid)
        self.conn.execute(
            "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at, last_ok_at, last_error)"
            " VALUES (?, 'https://push.example.com/abc123456', 'p' || hex(randomblob(10)), 'a' || hex(randomblob(6)), '', ?, '', '')",
            (self.uid, TS))
        self.calls: list[int] = []

        def _fake_rows(conn, data_dir, rows, payload, max_payload_bytes=512):
            self.calls.append(len(rows))
            return {"ok": True, "sent": len(rows), "failed": 0, "pruned": 0, "payload_len": 100,
                    "per_user_sent": {int(r["user_id"]): 1 for r in rows}, "per_user_failed": {}}

        for p in (
            mock.patch.object(wp, "_WEBPUSH_AVAILABLE", True),
            mock.patch.object(wp, "_send_to_rows", side_effect=_fake_rows),
            mock.patch.object(wp.threading, "Thread", _SyncThread),
        ):
            p.start()
            self.addCleanup(p.stop)

    def _dispatch(self, **kw):
        wp.dispatch_push_async(self.store, "admins", {"title": "t", "body": "b"}, **kw)

    def test_alert_push_is_recorded_in_daily_usage(self) -> None:
        self._dispatch()
        self.assertEqual(self.calls, [1])
        self.assertEqual(self.store.get_push_usage_today_map(self.conn).get(self.uid), 1)

    def test_per_user_cap_stops_alert_pushes(self) -> None:
        self.store.update_push_limits(self.conn, {"push_max_per_user_day": 1})
        self._dispatch()
        self._dispatch()
        self.assertEqual(self.calls, [1])

    def test_critical_alerts_bypass_the_cap_but_are_counted(self) -> None:
        self.store.update_push_limits(self.conn, {"push_max_per_user_day": 1})
        self._dispatch()
        self._dispatch(critical=True)
        self.assertEqual(self.calls, [1, 1])
        self.assertEqual(self.store.get_push_usage_today_map(self.conn).get(self.uid), 2)

    def test_global_cap_stops_alert_pushes(self) -> None:
        self.store.update_push_limits(self.conn, {"push_max_global_day": 0})
        self._dispatch()
        self.assertEqual(self.calls, [])


class ScheduleApiTests(unittest.TestCase):
    """Over real HTTP: the capability flag, the round trip, and a re-upload that must keep today's sent mark."""

    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        cls.store = SyncStore(cls._tmp.name)
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(cls.store, auto_first_admin=True))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        cls.call("POST", "/sync/v1/auth/register", {"username": "ping_user", "password": "correct horse battery"})
        cls.token = cls.call("POST", "/sync/v1/auth/login", {"username": "ping_user", "password": "correct horse battery", "device_name": "t"})[1]["token"]

    @classmethod
    def tearDownClass(cls) -> None:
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

    def setUp(self) -> None:
        self.call("DELETE", "/sync/v1/push/schedules", None, self.token)  # tests share one DB: start from nothing

    def test_status_advertises_dated_schedules(self) -> None:
        code, res = self.call("GET", "/sync/v1/push/status", None, self.token)
        self.assertEqual(code, 200)
        self.assertIs(res.get("dated_schedules"), True)

    def test_round_trip_and_reupload_keeps_sent_mark(self) -> None:
        item = {"key": "reminders", "label": "2 Reminders Due", "body": "x", "category": "reminders", "hhmm": "09:00",
                "days": [0, 1, 2, 3, 4, 5, 6], "tz_offset_min": 0, "enabled": True, "on_date": "2026-12-29"}
        code, res = self.call("PUT", "/sync/v1/push/schedules", {"schedules": [item]}, self.token)
        self.assertEqual(code, 200)
        self.assertEqual(res["schedules"][0]["on_date"], "2026-12-29")
        self.assertEqual(res["schedules"][0]["sched_key"], "reminders")
        conn = self.store.connect()
        try:
            conn.execute("UPDATE push_schedules SET last_sent_local_date = '2026-12-29'")
        finally:
            conn.close()
        item2 = dict(item, label="1 Reminder Due")  # the count changed, the ping is still the same ping
        code, res = self.call("PUT", "/sync/v1/push/schedules", {"schedules": [item2]}, self.token)
        self.assertEqual(code, 200)
        self.assertEqual(res["schedules"][0]["last_sent_local_date"], "2026-12-29")
        self.assertEqual(res["schedules"][0]["label"], "1 Reminder Due")
        code, res = self.call("GET", "/sync/v1/push/schedules", None, self.token)
        self.assertEqual(len(res["schedules"]), 1)

    def test_http_source_scoping_and_scoped_delete(self) -> None:
        self.call("DELETE", "/sync/v1/push/schedules", None, self.token)
        a = {"key": "a", "label": "A", "body": "b", "category": "meds", "hhmm": "09:00", "days": [1], "tz_offset_min": 0, "enabled": True}
        b = dict(a, key="b", label="B", category="bills")
        self.assertEqual(self.call("PUT", "/sync/v1/push/schedules", {"source": "phone", "schedules": [a]}, self.token)[0], 200)
        code, res = self.call("PUT", "/sync/v1/push/schedules", {"source": "desktop", "schedules": [b]}, self.token)
        self.assertEqual(sorted(r["source"] for r in res["schedules"]), ["desktop", "phone"])
        code, res = self.call("DELETE", "/sync/v1/push/schedules?source=desktop", None, self.token)
        self.assertEqual((code, res["removed"]), (200, 1))
        code, res = self.call("GET", "/sync/v1/push/schedules", None, self.token)
        self.assertEqual([r["source"] for r in res["schedules"]], ["phone"])

    def test_old_client_payload_without_key_or_date_still_works(self) -> None:
        legacy = {"label": "Daily Routines", "body": "b", "category": "routines", "hhmm": "18:30", "days": [1], "tz_offset_min": 420, "enabled": True}
        code, res = self.call("PUT", "/sync/v1/push/schedules", {"schedules": [legacy]}, self.token)
        self.assertEqual(code, 200)
        self.assertEqual(res["schedules"][0]["on_date"], "")
        self.assertTrue(res["schedules"][0]["sched_key"])


if __name__ == "__main__":
    unittest.main()
