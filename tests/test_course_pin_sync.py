"""Shared course pins & tees: concurrent players, admin keep/revert, stale devices and "share mine as newest".

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
All names and coordinates are made up.
"""
from __future__ import annotations

import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server.db import SyncStore  # noqa: E402

TS = "2026-12-20T12:00:00Z"
COURSE = "Maple Hollow DGC"
PARS = ",".join(["3"] * 9)
# 0.0001 degrees of latitude is about 11 m: well over the 3 m jitter threshold
LAT, LNG = 40.00000, -100.00000
STEP = 0.0001


def pin(lat, lng, **extra):
    return {"lat": lat, "lng": lng, "par": 3, **extra}


class CoursePinSyncTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.a = self._user("player_a")
        self.b = self._user("player_b")

    def _user(self, name: str) -> int:
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES (?, 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (name, TS, TS))
        return int(cur.lastrowid)

    def _push(self, who: int, name: str, pins: dict, **extra) -> dict:
        body = {"name": COURSE, "layout": "Main 9", "holes_count": 9, "hole_pars": PARS, "hole_pins_json": pins, "delta": True, **extra}
        return self.store.upsert_shared_course(self.conn, who, name, body)

    def _course(self) -> dict:
        return next(c for c in self.store.list_shared_courses(self.conn) if c["name"] == COURSE)

    # ---- basics -------------------------------------------------------------------------------------------------

    def test_add_then_move_is_logged_and_jitter_is_not(self):
        self._push(self.a, "player_a", {"1": {"pins": {"A": pin(LAT, LNG)}, "tee_lat": LAT - STEP, "tee_lng": LNG}})
        c = self._course()
        self.assertEqual(c["hole_pins"]["1"]["pins"]["A"]["lat"], LAT)
        # 1 m of GPS noise: not a move
        res = self._push(self.b, "player_b", {"1": {"pins": {"A": pin(LAT + 0.00001, LNG)}}})
        self.assertEqual(res["moves"], 0)
        self.assertEqual(self._course()["hole_pins"]["1"]["pins"]["A"]["lat"], LAT)
        # a real move is applied and queued for the admin exactly once
        res = self._push(self.b, "player_b", {"1": {"pins": {"A": pin(LAT + STEP, LNG)}}})
        self.assertEqual(res["moves"], 1)
        self.assertEqual(self._course()["hole_pins"]["1"]["pins"]["A"]["lat"], LAT + STEP)
        self.assertEqual(self.store.count_open_course_changes(self.conn), 1)

    def test_no_change_push_does_not_bump_version_or_author(self):
        first = self._push(self.a, "player_a", {"1": {"pins": {"A": pin(LAT, LNG)}}})
        again = self._push(self.b, "player_b", {"1": {"pins": {"A": pin(LAT, LNG)}}})
        self.assertEqual(again["version"], first["version"])
        self.assertEqual(again["updated_by_name"], "player_a")

    def test_push_without_pars_keeps_course_pars(self):
        self._push(self.a, "player_a", {"1": {"pins": {"A": pin(LAT, LNG)}}}, hole_pars="3,3,4,3,3,5,3,3,3")
        res = self.store.upsert_shared_course(self.conn, self.b, "player_b", {
            "name": COURSE, "layout": "Main 9", "holes_count": 9, "course_par": 27,
            "hole_pins_json": {"2": {"pins": {"A": pin(LAT, LNG + STEP)}}}, "delta": True})
        self.assertEqual(res["hole_pars"], "3,3,4,3,3,5,3,3,3")
        self.assertEqual(res["course_par"], 30)

    # ---- concurrency ----------------------------------------------------------------------------------------------

    def test_two_players_saving_different_pins_at_the_same_moment_both_survive(self):
        self._push(self.a, "player_a", {"1": {"pins": {"A": pin(LAT, LNG)}}})
        errors: list[BaseException] = []
        barrier = threading.Barrier(6)

        def worker(uid: int, uname: str, hole: str) -> None:
            conn = self.store.connect()
            try:
                barrier.wait(timeout=10)
                self.store.upsert_shared_course(conn, uid, uname, {
                    "name": COURSE, "layout": "Main 9", "holes_count": 9, "hole_pars": PARS, "delta": True,
                    "hole_pins_json": {hole: {"pins": {"A": pin(LAT + int(hole) * STEP, LNG)}}}})
            except BaseException as exc:  # pragma: no cover - reported below
                errors.append(exc)
            finally:
                conn.close()

        threads = [threading.Thread(target=worker, args=((self.a if i % 2 else self.b), ("player_a" if i % 2 else "player_b"), str(i + 2))) for i in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=30)
        self.assertEqual(errors, [])
        pins = self._course()["hole_pins"]
        for hole in ("2", "3", "4", "5", "6", "7"):
            self.assertIn(hole, pins, f"hole {hole} was lost by a concurrent save")
            self.assertEqual(pins[hole]["pins"]["A"]["lat"], LAT + int(hole) * STEP)

    # ---- admin keep / revert and stale devices -----------------------------------------------------------------------

    def test_admin_revert_sticks_and_the_stale_device_is_told(self):
        self._push(self.a, "player_a", {"3": {"pins": {"A": pin(LAT, LNG)}}})
        self._push(self.b, "player_b", {"3": {"pins": {"A": pin(LAT + STEP, LNG)}}})
        change = self.store.list_course_changes(self.conn, "open")[0]
        self.store.resolve_course_change(self.conn, int(change["id"]), "revert", "admin")
        self.assertEqual(self._course()["hole_pins"]["3"]["pins"]["A"]["lat"], LAT)
        # player_b's phone has not caught up and sends the same spot again
        res = self._push(self.b, "player_b", {"3": {"pins": {"A": pin(LAT + STEP, LNG)}}})
        self.assertEqual(res["hole_pins"]["3"]["pins"]["A"]["lat"], LAT, "the admin's decision must stick")
        self.assertEqual(res["ignored"], [{"hole": "3", "kind": "pin", "key": "A"}])
        self.assertEqual(self.store.count_open_course_changes(self.conn), 0)

    def test_member_undo_and_admin_keep(self):
        self._push(self.a, "player_a", {"4": {"pins": {"B": pin(LAT, LNG)}}})
        self._push(self.b, "player_b", {"4": {"pins": {"B": pin(LAT + STEP, LNG)}}})
        change = self.store.list_course_changes(self.conn, "open")[0]
        self.assertIsNone(self.store.undo_course_change(self.conn, int(change["id"]), self.a, "player_a"), "only the mover can undo")
        self.assertIsNotNone(self.store.undo_course_change(self.conn, int(change["id"]), self.b, "player_b"))
        self.assertEqual(self._course()["hole_pins"]["4"]["pins"]["B"]["lat"], LAT)

    # ---- "share my version as the newest" ----------------------------------------------------------------------------

    def test_replace_all_is_logged_for_admin_and_never_drops_other_holes(self):
        self._push(self.a, "player_a", {"1": {"pins": {"A": pin(LAT, LNG)}}, "2": {"pins": {"A": pin(LAT, LNG + STEP)}}})
        mine = {"1": {"pins": {"A": pin(LAT + STEP, LNG)}}}  # my copy only knows hole 1
        res = self.store.upsert_shared_course(self.conn, self.b, "player_b", {
            "name": COURSE, "layout": "Main 9", "holes_count": 9, "hole_pars": PARS, "hole_pins_json": mine, "replace_all": True})
        self.assertEqual(res["hole_pins"]["1"]["pins"]["A"]["lat"], LAT + STEP)
        self.assertIn("2", res["hole_pins"], "server-only holes must survive")
        self.assertEqual(self.store.count_open_course_changes(self.conn), 1, "the move is queued for the admin")

    # ---- solo isolation ---------------------------------------------------------------------------------------------

    def test_a_players_pin_choice_never_changes_the_course_default(self):
        self._push(self.a, "player_a", {"5": {"active": "A", "pins": {"A": pin(LAT, LNG), "B": pin(LAT, LNG + STEP)}}})
        self._push(self.b, "player_b", {"5": {"active": "B", "active_tee": "Long", "pins": {"B": pin(LAT, LNG + STEP)}}})
        h5 = self._course()["hole_pins"]["5"]
        self.assertEqual(h5["active"], "A")


if __name__ == "__main__":
    unittest.main()
