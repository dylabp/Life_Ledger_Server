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
_LAST_FAILED_COUNT = 0
_LAST_PUSH_ERROR = ""

SOURCE_STALE_DAYS = 30

_CATEGORY_TAB_MAP = {
    "checkin": "checkin",
    "meds": "meds",
    "bills": "bills",
    "reminders": "tasks",
    "school": "school",
    "shifts": "work",
    "gig": "work",
    "routines": "routines",
    "workouts": "workouts",
    "shopping": "shopping",
    "appointments": "more",
}


def get_scheduler_meta() -> dict[str, Any]:
    return {
        "running": bool(_STARTED and not _STOP_EVENT.is_set()),
        "last_tick_at": _LAST_TICK_AT,
        "last_tick_error": _LAST_TICK_ERROR,
        "last_sent_count": _LAST_SENT_COUNT,
        "last_failed_count": _LAST_FAILED_COUNT,
        "last_push_error": _LAST_PUSH_ERROR,
    }


_ZONE_CACHE: dict[str, Any] = {}


def _local_now(now_utc: dt.datetime, tz_name: str, tz_offset_min: int) -> dt.datetime:
    """The user's wall-clock time for a schedule row.

    With a valid IANA ``tz_name`` it follows daylight-saving changes by itself; otherwise it falls back to the uploaded
    fixed offset (JS ``getTimezoneOffset`` convention: UTC minus local, so Denver winter = +420). The result is naive.
    """
    name = str(tz_name or "").strip()
    if name:
        zone = _ZONE_CACHE.get(name)
        if zone is None and name not in _ZONE_CACHE:
            try:
                from zoneinfo import ZoneInfo
                zone = ZoneInfo(name)
            except Exception:
                zone = None
            _ZONE_CACHE[name] = zone
        if zone is not None:
            return now_utc.astimezone(zone).replace(tzinfo=None)
    return (now_utc - dt.timedelta(minutes=int(tz_offset_min or 0))).replace(tzinfo=None)


def _js_weekday_to_iso_mon0(py_weekday: int) -> int:
    # Python weekday(): Mon=0..Sun=6; JS getDay(): Sun=0..Sat=6
    return (py_weekday + 1) % 7


def run_scheduler_tick(store, now_utc: dt.datetime | None = None) -> int:
    """Evaluate all enabled push_schedules once and dispatch due pings."""
    global _LAST_TICK_AT, _LAST_TICK_ERROR, _LAST_SENT_COUNT, _LAST_FAILED_COUNT, _LAST_PUSH_ERROR
    if now_utc is None:
        now_utc = dt.datetime.now(dt.timezone.utc)
    _LAST_TICK_AT = now_utc.isoformat(timespec="seconds")
    if not webpush_mod.is_installed():
        _LAST_SENT_COUNT = 0
        _LAST_FAILED_COUNT = 0
        _LAST_PUSH_ERROR = "pywebpush not installed on server"
        return 0
    sent_total = 0
    failed_total = 0
    last_err = ""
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
            max_global = int(limits.get("push_max_global_day", 500))
            max_per_user = int(limits.get("push_max_per_user_day", 40))
            max_bytes = int(limits.get("push_max_payload_bytes") or 512)

            if global_sent_today >= max_global:
                _LAST_SENT_COUNT = 0
                return 0

            # Housekeeping: one-off pings for dates well in the past can never fire again.
            stale_cut = (now_utc.date() - dt.timedelta(days=3)).isoformat()
            conn.execute("DELETE FROM push_schedules WHERE on_date <> '' AND on_date < ?", (stale_cut,))

            # A source (phone/desktop) that has not re-uploaded for a month is treated as gone: its recurring pings
            # would otherwise keep announcing things that changed long ago. Legacy rows (no timestamp) stay as before.
            fresh_cut = (now_utc - dt.timedelta(days=SOURCE_STALE_DAYS)).isoformat(timespec="seconds")
            rows = conn.execute(
                """SELECT ps.*
                   FROM push_schedules ps
                   JOIN users u ON u.id = ps.user_id
                   WHERE ps.enabled = 1 AND u.status = 'approved'
                     AND (COALESCE(ps.updated_at, '') = '' OR ps.updated_at >= ?)""",
                (fresh_cut,),
            ).fetchall()

            # The same ping can exist in both a phone list and a desktop list. It is ONE ping: remember which
            # (user, category, time, text, date, zone) groups already went out today and never send a group twice.
            def _gkey(rw: Any) -> tuple[Any, ...]:
                return (int(rw["user_id"]), str(rw["category"] or ""), str(rw["hhmm"] or ""), str(rw["label"] or ""),
                        str(rw["on_date"] or ""), str(rw["tz_name"] or "") or int(rw["tz_offset_min"] or 0))

            sent_groups: set[tuple[Any, ...]] = set()
            for rw in rows:
                ld = _local_now(now_utc, str(rw["tz_name"] or ""), int(rw["tz_offset_min"] or 0)).date().isoformat()
                if str(rw["last_sent_local_date"] or "") == ld:
                    sent_groups.add(_gkey(rw))
            for r in rows:
                if global_sent_today >= max_global:
                    break
                row = dict(r)
                uid = int(row["user_id"])
                if usage_today.get(uid, 0) >= max_per_user:
                    continue
                local_dt = _local_now(now_utc, str(row.get("tz_name") or ""), int(row.get("tz_offset_min") or 0))
                local_date = local_dt.date().isoformat()
                if str(row.get("last_sent_local_date") or "") == local_date:
                    continue
                # One-off (data-dependent) pings fire only on their own local date; recurring ones use the weekday list.
                on_date = str(row.get("on_date") or "").strip()
                if on_date and on_date != local_date:
                    continue
                target_hhmm = str(row.get("hhmm") or "").strip()
                if len(target_hhmm) != 5 or target_hhmm[2] != ":":
                    continue
                try:
                    t_h, t_m = int(target_hhmm[:2]), int(target_hhmm[3:5])
                except ValueError:
                    continue
                # Fire inside a 5-minute grace window so a brief restart/lag never drops a reminder
                cur_mins = local_dt.hour * 60 + local_dt.minute
                tgt_mins = t_h * 60 + t_m
                delta_mins = cur_mins - tgt_mins
                if delta_mins < 0 or delta_mins > 5:
                    continue
                try:
                    days = json.loads(row.get("days_json") or "[]")
                    if not isinstance(days, list):
                        days = []
                except Exception:
                    days = []
                js_day = _js_weekday_to_iso_mon0(local_dt.weekday())
                if not on_date and days and js_day not in [int(x) for x in days if str(x).isdigit()]:
                    continue

                cat = str(row.get("category") or "rem").strip().lower()
                tab = _CATEGORY_TAB_MAP.get(cat, "today")
                payload = {
                    "title": str(row.get("label") or "LifeLedger Reminder")[:80],
                    "body": str(row.get("body") or "Tap to open LifeLedger.")[:200],
                    "tab": tab,
                    "url": f"/m/#tab={tab}",
                    "tag": f"ll-sched-{cat}",
                    "renotify": True,
                }
                gk = _gkey(r)
                if gk in sent_groups:
                    # Same ping already delivered today from another list: just remember it here, send nothing.
                    conn.execute(
                        "UPDATE push_schedules SET last_sent_local_date = ? WHERE id = ? AND COALESCE(last_sent_local_date, '') <> ?",
                        (local_date, int(row["id"]), local_date),
                    )
                    continue
                # Claim today's slot BEFORE sending: a re-upload of the schedule list (or a second tick) that lands
                # mid-send must never see this ping as unsent. If the row vanished or was already claimed, skip.
                claimed = conn.execute(
                    "UPDATE push_schedules SET last_sent_local_date = ? WHERE id = ? AND COALESCE(last_sent_local_date, '') <> ?",
                    (local_date, int(row["id"]), local_date),
                ).rowcount
                if not claimed:
                    continue
                res = webpush_mod.send_push_to_user(conn, store.data_dir, uid, payload, max_payload_bytes=max_bytes)
                sent_n = int(res.get("sent") or 0)
                fail_n = int(res.get("failed") or 0)
                wire_b = int(res.get("wire_bytes") or 0)
                if res.get("last_error"):
                    last_err = str(res.get("last_error"))[:200]
                store.record_push_usage(conn, uid, sent_n, fail_n, wire_b, day_utc=day_utc)
                # Keep the claim on success or if the user has no active subscriptions (avoids retry storm);
                # release it only when every delivery attempt failed so the next tick (inside the grace window) retries.
                if sent_n == 0 and fail_n > 0:
                    conn.execute(
                        "UPDATE push_schedules SET last_sent_local_date = '' WHERE id = ? AND last_sent_local_date = ?",
                        (int(row["id"]), local_date),
                    )
                if not (sent_n == 0 and fail_n > 0):
                    sent_groups.add(gk)
                if sent_n > 0:
                    sent_total += sent_n
                    global_sent_today += sent_n
                    usage_today[uid] = usage_today.get(uid, 0) + sent_n
                if fail_n > 0:
                    failed_total += fail_n
            _LAST_TICK_ERROR = ""
            _LAST_SENT_COUNT = sent_total
            _LAST_FAILED_COUNT = failed_total
            if last_err:
                _LAST_PUSH_ERROR = last_err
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
