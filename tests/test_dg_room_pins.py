"""Collab room pins & tees: anyone adds, only the room owner (leader) moves or picks, nothing loops, scores are untouched.

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
All names and coordinates are made up.
"""
from __future__ import annotations

import json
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
LAT, LNG = 40.00000, -100.00000
STEP = 0.0001  # about 11 m


def pin(lat, lng, **extra):
    return {"lat": lat, "lng": lng, "par": 3, **extra}


class DgRoomPinTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.owner = self._user("player_a")
        self.member = self._user("player_b")
        self.third = self._user("player_c")

    def _user(self, name: str) -> int:
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES (?, 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (name, TS, TS))
        return int(cur.lastrowid)

    def _room(self, pins: dict | None = None, course: str = COURSE) -> int:
        room = self.store.create_dg_collab_room(self.conn, self.owner, "player_a", {
            "course_name": course, "layout": "Main 9", "holes_count": 9, "hole_pars": PARS,
            "hole_pins_json": pins or {}, "invited_user_ids": [self.member, self.third]})
        rid = int(room["id"])
        for uid, nm in ((self.member, "player_b"), (self.third, "player_c")):
            self.store.join_dg_collab_room(self.conn, rid, uid, nm)
        self.store.start_dg_collab_room(self.conn, rid, self.owner)
        return rid

    def _push(self, rid: int, uid: int, pins: dict, **extra) -> dict:
        return self.store.submit_dg_collab_score(self.conn, rid, uid, {"hole_pins_json": json.dumps(pins), **extra})

    def _pins(self, rid: int) -> dict:
        return json.loads(self.store.get_dg_collab_room(self.conn, rid, self.owner)["hole_pins_json"])

    # ---- leader rules -------------------------------------------------------------------------------------------

    def test_owner_move_is_applied_and_member_move_is_not(self):
        rid = self._room({"1": {"active": "A", "pins": {"A": pin(LAT, LNG)}}})
        self._push(rid, self.member, {"1": {"pins": {"A": pin(LAT + STEP, LNG)}}})
        self.assertEqual(self._pins(rid)["1"]["pins"]["A"]["lat"], LAT, "a member cannot move the leader's pin")
        self._push(rid, self.owner, {"1": {"pins": {"A": pin(LAT - STEP, LNG)}}})
        self.assertEqual(self._pins(rid)["1"]["pins"]["A"]["lat"], LAT - STEP, "the leader can")

    def test_anyone_can_add_a_missing_pin_or_tee_but_not_replace_it(self):
        rid = self._room({"2": {"active": "A", "pins": {"A": pin(LAT, LNG)}}})
        self._push(rid, self.member, {"2": {"pins": {"B": pin(LAT, LNG + STEP)}, "tee_lat": LAT - STEP, "tee_lng": LNG,
                                            "tees": {"Long": {"lat": LAT - 2 * STEP, "lng": LNG}}}})
        h2 = self._pins(rid)["2"]
        self.assertEqual(h2["pins"]["B"]["lng"], LNG + STEP)
        self.assertEqual(h2["tee_lat"], LAT - STEP)
        self.assertEqual(h2["tees"]["Long"]["lat"], LAT - 2 * STEP)
        self._push(rid, self.third, {"2": {"pins": {"B": pin(LAT + 5 * STEP, LNG)}, "tees": {"Long": {"lat": LAT, "lng": LNG}}}})
        h2 = self._pins(rid)["2"]
        self.assertEqual(h2["pins"]["B"]["lng"], LNG + STEP, "first spot stays unless the leader moves it")
        self.assertEqual(h2["tees"]["Long"]["lat"], LAT - 2 * STEP)

    def test_only_the_owner_picks_which_pin_and_tee_is_in_play(self):
        rid = self._room({"3": {"active": "A", "pins": {"A": pin(LAT, LNG), "B": pin(LAT, LNG + STEP)},
                                "tees": {"Main": {"lat": LAT - STEP, "lng": LNG}, "Long": {"lat": LAT - 2 * STEP, "lng": LNG}}}})
        self._push(rid, self.member, {"3": {"active": "B", "active_tee": "Long"}})
        h3 = self._pins(rid)["3"]
        self.assertEqual(h3["active"], "A")
        self.assertNotEqual(h3.get("active_tee"), "Long")
        self._push(rid, self.owner, {"3": {"active": "B", "active_tee": "Long"}})
        h3 = self._pins(rid)["3"]
        self.assertEqual((h3["active"], h3["active_tee"]), ("B", "Long"))
        # a pin that does not exist cannot be made active
        self._push(rid, self.owner, {"3": {"active": "H"}})
        self.assertEqual(self._pins(rid)["3"]["active"], "B")

    def test_the_same_push_twice_changes_nothing_so_polling_cannot_loop(self):
        rid = self._room({"4": {"active": "A", "pins": {"A": pin(LAT, LNG)}}})
        body = {"4": {"active": "A", "pins": {"A": pin(LAT + STEP, LNG)}}}
        self._push(rid, self.owner, body)
        first = self.store.get_dg_collab_room(self.conn, rid, self.owner)
        self._push(rid, self.owner, body)
        second = self.store.get_dg_collab_room(self.conn, rid, self.owner)
        self.assertEqual(first["hole_pins_json"], second["hole_pins_json"])

    def test_pin_pushes_never_touch_scores(self):
        rid = self._room({"1": {"pins": {"A": pin(LAT, LNG)}}})
        self.store.submit_dg_collab_score(self.conn, rid, self.member, {"self_scores": [3, 4, None, None, None, None, None, None, None]})
        self._push(rid, self.member, {"1": {"pins": {"B": pin(LAT, LNG + STEP)}}})
        self._push(rid, self.owner, {"1": {"pins": {"A": pin(LAT + STEP, LNG)}}})
        me = next(m for m in self.store.get_dg_collab_room(self.conn, rid, self.member)["members"] if m["is_me"])
        self.assertEqual(me["self_scores"][:2], [3, 4])

    def test_concurrent_members_adding_different_pins_are_all_kept(self):
        rid = self._room({"1": {"pins": {"A": pin(LAT, LNG)}}})
        barrier = threading.Barrier(3)
        errors: list[BaseException] = []

        def worker(uid: int, hole: str) -> None:
            conn = self.store.connect()
            try:
                barrier.wait(timeout=10)
                self.store.submit_dg_collab_score(conn, rid, uid, {"hole_pins_json": json.dumps({hole: {"pins": {"A": pin(LAT + int(hole) * STEP, LNG)}}})})
            except BaseException as exc:  # pragma: no cover
                errors.append(exc)
            finally:
                conn.close()

        threads = [threading.Thread(target=worker, args=(u, h)) for u, h in ((self.owner, "2"), (self.member, "3"), (self.third, "4"))]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=30)
        self.assertEqual(errors, [])
        self.assertTrue({"1", "2", "3", "4"} <= set(self._pins(rid)))

    def test_two_rooms_on_the_same_course_do_not_share_state(self):
        r1 = self._room({"1": {"pins": {"A": pin(LAT, LNG)}}})
        r2 = self._room({"1": {"pins": {"A": pin(LAT, LNG)}}})
        self._push(r1, self.owner, {"1": {"pins": {"A": pin(LAT + STEP, LNG)}}})
        self.assertEqual(self._pins(r2)["1"]["pins"]["A"]["lat"], LAT)

    # ---- the shared course -----------------------------------------------------------------------------------------

    def _enable_community(self):
        self.conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('community_enabled', '1')")
        self.assertTrue(self.store.get_settings(self.conn)["community_enabled"])

    def _shared(self):
        rows = [c for c in self.store.list_shared_courses(self.conn) if c["name"] == COURSE]
        return rows[0] if rows else None

    def test_old_apps_still_fill_the_shared_course_but_never_move_it_or_touch_its_pars(self):
        self._enable_community()
        self.store.upsert_shared_course(self.conn, self.owner, "player_a", {
            "name": COURSE, "layout": "Main 9", "holes_count": 9, "hole_pars": "3,3,4,3,3,5,3,3,3",
            "hole_pins_json": {"1": {"pins": {"A": pin(LAT, LNG)}}}})
        rid = self._room({"1": {"pins": {"A": pin(LAT, LNG)}}})  # the room was created with different (temporary) pars
        self.conn.execute("UPDATE dg_collab_rooms SET hole_pars = ? WHERE id = ?", ("3,3,3,3,3,3,3,3,3", rid))
        # no client_course_sync flag = an older app: new pins reach the course, a leader move does not
        self._push(rid, self.owner, {"1": {"pins": {"A": pin(LAT + STEP, LNG)}}, "2": {"pins": {"A": pin(LAT, LNG + STEP)}}})
        c = self._shared()
        self.assertIn("2", c["hole_pins"], "a pin the course lacked is added")
        self.assertEqual(c["hole_pins"]["1"]["pins"]["A"]["lat"], LAT, "a room move is not written onto the shared course")
        self.assertEqual(c["hole_pars"], "3,3,4,3,3,5,3,3,3")
        self.assertEqual(c["course_par"], 30)

    def test_current_apps_manage_the_course_themselves_so_the_room_never_writes_it(self):
        self._enable_community()
        rid = self._room({"1": {"pins": {"A": pin(LAT, LNG)}}})
        self._push(rid, self.owner, {"2": {"pins": {"A": pin(LAT, LNG + STEP)}}}, client_course_sync=True)
        self.assertIsNone(self._shared(), "no shared course is created or changed by a round that saves it at the finish prompt")


if __name__ == "__main__":
    unittest.main()
