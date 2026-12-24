"""Background Web Push reminder scheduler for LifeLedger Sync Server.

Fires user-opted-in scheduled ping notifications (unencrypted times + optional
short labels ONLY — never vault data, balances, or keys) through APNs/FCM even
when the user's iPhone PWA has been swiped closed.

Enforces admin-configurable daily & global rate limits and logs usage/bandwidth.
"""

from __future__ import annotations

import datetime as dt
import json
import threading
import time
from typing import Any

from . import webpush as webpush_mod

_SCHED_LOCK = threading.Lock()
_STARTED = False
_STOP_EVENT = threading.Event()
_LAST_TICK_AT = ""
_LAST_TICK_ERROR = ""
_LAST_SENT_COUNT = 0


def get_scheduler_meta() -> dict[str, Any]:
    return {
        "running": bool(_STARTED and not _STOP_EVENT.is_set()),
        "last_tick_at": _LAST_TICK_AT,
        "last_tick_error": _LAST_TICK_ERROR,
        "last_sent_count": _LAST_SENT_COUNT,
    }


def _js_weekday_to_iso_mon0(py_weekday: int) -> int:
    # Python weekday(): Mon=0..Sun=6; JS getDay(): Sun=0..Sat=6
    return (py_weekday + 1) % 7


def run_scheduler_tick(store, now_utc: dt.datetime | None = None) -> int:
    """Evaluate all enabled push_schedules once and dispatch due pings."""
    global _LAST_TICK_AT, _LAST_TICK_ERROR, _LAST_SENT_COUNT
    if now_utc is None:
        now_utc = dt.datetime.now(dt.timezone.utc)
    _LAST_TICK_AT = now_utc.isoformat(timespec="seconds")
    if not webpush_mod.is_installed():
        _LAST_SENT_COUNT = 0
        return 0
    sent_total = 0
    try:
        conn = store.connect()
        try:
            limits = store.get_push_limits(conn)
            if not limits.get("push_scheduler_enabled", True):
                _LAST_SENT_COUNT = 0
                return 0
            day_utc = now_utc.date().isoformat()
            usage_today = store.get_push_usage_today_map(conn, day_utc)
            global_sent_today = sum(usage_today.values())
            max_global = int(limits.get("push_max_global_day") or 500)
            max_per_user = int(limits.get("push_max_per_user_day") or 40)
            max_bytes = int(limits.get("push_max_payload_bytes") or 512)

            if global_sent_today >= max_global:
                _LAST_SENT_COUNT = 0
                return 0

            rows = conn.execute(
                """SELECT ps.*
                   FROM push_schedules ps
                   JOIN users u ON u.id = ps.user_id
                   WHERE ps.enabled = 1 AND u.status = 'approved'"""
            ).fetchall()
            for r in rows:
                if global_sent_today >= max_global:
                    break
                row = dict(r)
                uid = int(row["user_id"])
                if usage_today.get(uid, 0) >= max_per_user:
                    continue
                tz_off_min = int(row.get("tz_offset_min") or 0)
                # tz_offset_min follows JS Date.getTimezoneOffset() (UTC - local, e.g. Denver MST = +420)
                local_dt = now_utc - dt.timedelta(minutes=tz_off_min)
                local_date = local_dt.date().isoformat()
                local_hhmm = local_dt.strftime("%H:%M")
                if str(row.get("hhmm") or "").strip() != local_hhmm:
                    continue
                if str(row.get("last_sent_local_date") or "") == local_date:
                    continue
                try:
                    days = json.loads(row.get("days_json") or "[]")
                    if not isinstance(days, list):
                        days = []
                except Exception:
                    days = []
                js_day = _js_weekday_to_iso_mon0(local_dt.weekday())
                if days and js_day not in [int(x) for x in days if str(x).isdigit()]:
                    continue

                payload = {
                    "title": str(row.get("label") or "LifeLedger Reminder")[:80],
                    "body": str(row.get("body") or "Tap to open LifeLedger.")[:200],
                    "tab": "checkin" if row.get("category") in ("checkin", "gig", "bills") else ("meds" if row.get("category") == "meds" else "today"),
                    "url": "/m/#tab=checkin",
                    "tag": f"ll-sched-{row.get('category') or 'rem'}",
                    "renotify": True,
                }
                res = webpush_mod.send_push_to_user(conn, store.data_dir, uid, payload, max_payload_bytes=max_bytes)
                sent_n = int(res.get("sent") or 0)
                fail_n = int(res.get("failed") or 0)
                wire_b = int(res.get("wire_bytes") or 0)
                store.record_push_usage(conn, uid, sent_n, fail_n, wire_b, day_utc=day_utc)
                conn.execute(
                    "UPDATE push_schedules SET last_sent_local_date = ? WHERE id = ?",
                    (local_date, int(row["id"])),
                )
                if sent_n > 0:
                    sent_total += sent_n
                    global_sent_today += sent_n
                    usage_today[uid] = usage_today.get(uid, 0) + sent_n
            _LAST_TICK_ERROR = ""
            _LAST_SENT_COUNT = sent_total
        finally:
            conn.close()
    except Exception as exc:
        _LAST_TICK_ERROR = str(exc)[:180]
    return sent_total


def start_scheduler(store) -> None:
    """Start the background push reminder thread once per server process."""
    global _STARTED
    with _SCHED_LOCK:
        if _STARTED:
            return
        _STARTED = True
        _STOP_EVENT.clear()

        def _loop() -> None:
            while not _STOP_EVENT.is_set():
                run_scheduler_tick(store)
                _STOP_EVENT.wait(30.0)

        t = threading.Thread(target=_loop, name="ll-push-scheduler", daemon=True)
        t.start()
