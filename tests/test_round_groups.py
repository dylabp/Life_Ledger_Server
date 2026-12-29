"""Social feed: rounds from different accounts must only merge when played in the same Collab Room.

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v

Uses a throwaway data dir (never ./data). stdlib only.
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server.db import SyncStore  # noqa: E402

DATE = "2026-12-20"
COURSE = "Pine Ridge DGC"
TS = "2026-12-20T12:00:00Z"

# Hole scores. A's card and B's own round are DIFFERENT scorecards (two people keeping their own scores).
A_ME = [3, 4, 3, 5, 4, 3, 4, 3, 4, 3, 4, 3, 5, 4, 3, 4, 3, 4]
A_TARIN = [4, 4, 4, 5, 5, 4, 4, 4, 4, 4, 4, 4, 5, 5, 4, 4, 4, 4]  # what A typed in for Tarin
B_ME = [3, 3, 3, 4, 4, 3, 3, 3, 4, 3, 3, 3, 4, 4, 3, 3, 3, 4]  # what Tarin really shot
B_SHOTS = [{"hole": 1, "stroke": 1, "lie": "tee", "disc_name": "Destroyer", "lat": 40.0001, "lng": -75.0001}]
A_SHOTS = [{"hole": 1, "stroke": 1, "lie": "tee", "disc_name": "Buzzz", "lat": 41.0001, "lng": -76.0001}]


def _round(rows: list[dict], shots: list[dict], code: str = "", total: int = 0, **extra) -> dict:
    me = next(r for r in rows if r["is_me"])
    rd = {
        "date": DATE, "course_name": COURSE, "layout": "Main 18", "holes_count": 18, "par": 54,
        "total_score": total or sum(me["hole_scores"]), "diff": 0, "is_scramble": False, "is_partial": False,
        "aces": 0, "birdies": 0,
        "players": [r["name"] for r in rows],
        "detail": {"v": 1, "pars": [3] * 18, "scores": rows, "shots": shots, "pins": {}},
    }
    if code:
        rd["collab_code"] = code
    rd.update(extra)
    return rd


def _row(name: str, hs: list[int], is_me: bool = False, member_id: int = 0) -> dict:
    r = {"name": name, "is_me": is_me, "hole_scores": hs, "total": sum(hs), "ob": 0}
    if member_id:
        r["member_id"] = member_id
    return r


class RoundGroupTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.a = self._user("tristan", "Tristan")
        self.b = self._user("tarin", "Tarin")

    # ---- helpers ----
    def _user(self, username: str, display: str) -> int:
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES (?, 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (username, TS, TS))
        uid = int(cur.lastrowid)
        self._display = getattr(self, "_display", {})
        self._display[uid] = display
        return uid

    def _publish(self, uid: int, rounds: list[dict]) -> None:
        summary = {"disc_golf": {"rounds_count": len(rounds), "recent_rounds": rounds}}
        self.conn.execute(
            "INSERT OR REPLACE INTO community_profiles (user_id, display_name, is_public, visibility_mode, summary_json, updated_at)"
            " VALUES (?, ?, 1, 'server', ?, ?)", (uid, self._display[uid], json.dumps(summary), TS))

    def _room(self, code: str, members: dict[int, str]) -> None:
        owner = next(iter(members))
        cur = self.conn.execute(
            "INSERT INTO dg_collab_rooms (room_code, owner_user_id, course_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (code, owner, COURSE, TS, TS))
        rid = int(cur.lastrowid)
        for uid, status in members.items():
            self.conn.execute(
                "INSERT INTO dg_collab_room_members (room_id, user_id, invite_status, updated_at) VALUES (?, ?, ?, ?)",
                (rid, uid, status, TS))

    def _feed_item(self, viewer: int, author: int) -> dict:
        items = self.store.build_community_feed(self.conn, viewer, "all", 60)
        mine = [i for i in items if i["kind"] in ("disc_golf_round", "ace") and i["author"]["user_id"] == author]
        self.assertEqual(len(mine), 1, f"expected one round item for author {author}, got {len(mine)}")
        return mine[0]

    def _others(self, item: dict, author: int) -> list[dict]:
        grp = (item.get("detail") or {}).get("group") or {}
        return [p for p in grp.get("players", []) if p.get("user_id") != author]

    def _assert_no_cross_merge(self, item: dict, author: int, author_card: list[dict]) -> None:
        """Every other player on the item must come from the AUTHOR's own card: scorecard only, no one else's shots/scores."""
        self.assertFalse(item.get("detail_from"), "round must not borrow another account's scorecard")
        typed = {r["name"].lower(): r["hole_scores"] for r in author_card if not r["is_me"]}
        for p in self._others(item, author):
            nm = str(p.get("name") or "").lower()
            self.assertEqual(p.get("shots"), [], f"{p.get('name')} must not carry another account's GPS shots")
            self.assertNotEqual(p.get("source"), "own", f"{p.get('name')} must be scorecard-only")
            self.assertIn(nm, typed, f"{p.get('name')} is not on the author's own card")
            self.assertEqual(p.get("hole_scores"), typed[nm], f"{p.get('name')} must use the scores from the author's own card")

    # ---- 1. the bug: separate rounds, same day + course, no room ----
    def test_separate_rounds_outside_room_stay_separate(self) -> None:
        a_card = [_row("You", A_ME, True), _row("Tarin", A_TARIN, member_id=self.b)]  # A linked their Tarin row to B's account
        b_card = [_row("You", B_ME, True), _row("Tristan", A_ME)]  # B also happened to list Tristan (name evidence, even matching scores)
        self._publish(self.a, [_round(a_card, A_SHOTS)])
        self._publish(self.b, [_round(b_card, B_SHOTS)])
        for viewer in (self.a, self.b):
            with self.subTest(viewer=viewer, author="a"):
                self._assert_no_cross_merge(self._feed_item(viewer, self.a), self.a, a_card)
            with self.subTest(viewer=viewer, author="b"):
                self._assert_no_cross_merge(self._feed_item(viewer, self.b), self.b, b_card)
        # A's own card still shows Tarin's row, as scorecard only, with the scores A typed in.
        grp = self._feed_item(self.a, self.a)["detail"]["group"]
        tarin = next(p for p in grp["players"] if p["name"].lower().startswith("tarin"))
        self.assertEqual(tarin["hole_scores"], A_TARIN)
        self.assertEqual(tarin["shots"], [])
        self.assertEqual(tarin["source"], "scorecard")

    def test_separate_rounds_outside_room_via_member_profile_view(self) -> None:
        a_card = [_row("You", A_ME, True), _row("Tarin", A_TARIN, member_id=self.b)]
        b_card = [_row("You", B_ME, True)]
        self._publish(self.a, [_round(a_card, A_SHOTS)])
        self._publish(self.b, [_round(b_card, B_SHOTS)])
        prof = self.store.get_public_community_member(self.conn, self.b, self.a)  # (conn, target, viewer): A views B
        rnd = prof["summary"]["disc_golf"]["recent_rounds"][0]
        self.assertFalse((rnd.get("detail") or {}).get("group"), "B's solo round must not gain a group from A's card")
        prof_a = self.store.get_public_community_member(self.conn, self.a, self.b)  # B views A
        self._assert_no_cross_merge({"detail": prof_a["summary"]["disc_golf"]["recent_rounds"][0]["detail"]}, self.a, a_card)

    # ---- 2. one person scoring for several named friends still works ----
    def test_solo_card_with_named_friends_still_groups(self) -> None:
        hunter = [5, 4, 5, 6, 5, 4, 5, 5, 4, 5, 4, 5, 6, 5, 4, 5, 5, 4]
        card = [_row("You", A_ME, True), _row("Hunter", hunter), _row("Tarin", A_TARIN)]
        self._publish(self.a, [_round(card, A_SHOTS)])
        grp = self._feed_item(self.b, self.a)["detail"]["group"]
        self.assertEqual(len(grp["players"]), 3)
        by = {p["name"].lower(): p for p in grp["players"]}
        self.assertEqual(by["hunter"]["hole_scores"], hunter)
        self.assertEqual(by["tarin"]["hole_scores"], A_TARIN)
        self.assertTrue(all(p["shots"] == [] for p in grp["players"] if not p["is_author"]))

    # ---- 3. same room: still merges, each player keeps their own shots ----
    def test_same_room_merges_with_each_players_own_shots(self) -> None:
        self._room("ABC123", {self.a: "joined", self.b: "joined"})
        a_card = [_row("You", A_ME, True), _row("Tarin", B_ME, member_id=self.b)]
        b_card = [_row("You", B_ME, True), _row("Tristan", A_ME)]
        self._publish(self.a, [_round(a_card, A_SHOTS, code="ABC123")])
        self._publish(self.b, [_round(b_card, B_SHOTS, code="ABC123")])
        grp = self._feed_item(self.a, self.a)["detail"]["group"]
        tarin = next(p for p in grp["players"] if p["user_id"] == self.b)
        self.assertEqual(tarin["source"], "own")
        self.assertEqual(tarin["shots"][0]["disc_name"], "Destroyer")
        self.assertTrue(next(p for p in grp["players"] if p["user_id"] == self.a)["shots"])

    # ---- 4. a code alone is not enough: both users must really be in that room ----
    def test_forged_or_unjoined_room_code_does_not_merge(self) -> None:
        for status in (None, "invited", "declined"):
            with self.subTest(b_status=status):
                self.conn.execute("DELETE FROM dg_collab_rooms")
                members = {self.a: "joined"}
                if status:
                    members[self.b] = status
                self._room("ABC123", members)
                a_card = [_row("You", A_ME, True), _row("Tarin", B_ME, member_id=self.b)]
                b_card = [_row("You", B_ME, True), _row("Tristan", A_ME)]
                self._publish(self.a, [_round(a_card, A_SHOTS, code="ABC123")])
                self._publish(self.b, [_round(b_card, B_SHOTS, code="ABC123")])
                self._assert_no_cross_merge(self._feed_item(self.a, self.a), self.a, a_card)

    def test_different_room_codes_do_not_merge(self) -> None:
        self._room("ABC123", {self.a: "joined", self.b: "joined"})
        a_card = [_row("You", A_ME, True), _row("Tarin", B_ME, member_id=self.b)]
        b_card = [_row("You", B_ME, True), _row("Tristan", A_ME)]
        self._publish(self.a, [_round(a_card, A_SHOTS, code="ABC123")])
        self._publish(self.b, [_round(b_card, B_SHOTS)])  # B's round is not from the room
        self._assert_no_cross_merge(self._feed_item(self.a, self.a), self.a, a_card)

    # ---- 5. a round with no detail of its own must not borrow a stranger's scorecard ----
    def _no_detail_round(self) -> dict:
        rd = _round([_row("You", A_ME, True)], [])
        rd.pop("detail")
        rd["players"] = []
        return rd

    def test_no_detail_round_does_not_borrow_unrelated_scorecard(self) -> None:
        b_card = [_row("You", B_ME, True), _row("Tristan", A_ME)]  # name + hole scores both "match" A
        self._publish(self.a, [self._no_detail_round()])
        self._publish(self.b, [_round(b_card, B_SHOTS)])
        item = self._feed_item(self.a, self.a)
        self.assertFalse(item.get("detail"), "must not borrow detail without a tag or a shared room")
        self.assertFalse(item.get("detail_from"))

    def test_tagged_round_still_borrows_from_its_tagger(self) -> None:
        cur = self.conn.execute(
            "INSERT INTO shared_round_tags (from_user_id, from_username, to_user_id, to_username, course_name, date, status, created_at)"
            " VALUES (?, 'tarin', ?, 'tristan', ?, ?, 'approved', ?)", (self.b, self.a, COURSE, DATE, TS))
        rd = self._no_detail_round()
        rd["from_shared_tag_id"] = int(cur.lastrowid)
        b_card = [_row("You", B_ME, True), _row("Tristan", A_ME)]
        self._publish(self.a, [rd])
        self._publish(self.b, [_round(b_card, B_SHOTS)])
        item = self._feed_item(self.a, self.a)
        self.assertTrue(item.get("detail"), "a round tagged to me by B may use B's scorecard")
        self.assertEqual(item.get("detail_from"), "Tarin")


if __name__ == "__main__":
    unittest.main()
