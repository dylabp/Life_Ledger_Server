"""Partial rounds (some holes not played) are SHOWN on the Social feed / profiles with a Partial flag,
but never count toward the profile stats or the leaderboards.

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

TS = "2026-12-20T12:00:00Z"
FULL = ",".join(["3"] * 18)
TEN = ",".join(["3"] * 10) + "," * 8  # 10 of 18 holes played


def _complete(**extra) -> dict:
    rd = {"date": "2026-12-19", "course_name": "Pine Ridge DGC", "layout": "Main 18", "holes_count": 18, "par": 54,
          "total_score": 58, "diff": 4, "is_scramble": False, "is_partial": False, "aces": 0, "birdies": 1}
    rd.update(extra)
    return rd


def _partial(**extra) -> dict:
    # 10 of 18 holes: score and "diff" are against the PLAYED par (30), so -3 here, never the fake -26 vs the full 54.
    rd = {"date": "2026-12-20", "course_name": "Sioux Park", "layout": "Main 18", "holes_count": 18, "par": 30,
          "total_score": 27, "diff": -3, "is_scramble": False, "is_partial": True, "played_holes": 10, "aces": 1, "birdies": 3}
    rd.update(extra)
    return rd


# The aggregates a client publishes: ONE complete round counts, the partial does not.
AGG = {"rounds_count": 1, "rounds_18_count": 1, "non_18_count": 0, "holes_played": 18, "avg_score": 58, "avg_diff": 4,
       "best_score": 58, "best_diff": 4, "aces": 0, "birdies": 1, "favorite_course": "Pine Ridge DGC"}


class PartialRoundTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.a = self._user("tristan")
        self.b = self._user("tarin")

    # ---- helpers ----
    def _user(self, name: str) -> int:
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES (?, 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (name, TS, TS))
        return int(cur.lastrowid)

    def _publish(self, uid: int, rounds: list[dict], agg: dict | None = None, partial_flag: int = 1) -> None:
        dg = dict(AGG if agg is None else agg)
        dg["recent_rounds"] = rounds
        self.conn.execute(
            "INSERT OR REPLACE INTO community_profiles (user_id, display_name, is_public, visibility_mode, share_disc_golf, share_dg_rounds,"
            " share_dg_partial_rounds, show_on_leaderboards, summary_json, updated_at) VALUES (?, ?, 1, 'server', 1, 1, ?, 1, ?, ?)",
            (uid, f"user{uid}", partial_flag, json.dumps({"disc_golf": dg}), TS))

    def _feed(self, author: int) -> list[dict]:
        items = self.store.build_community_feed(self.conn, self.a, "all", 60)
        return [i for i in items if i["kind"] in ("disc_golf_round", "ace") and i["author"]["user_id"] == author]

    def _board(self, metric: str, uid: int) -> int | float | None:
        ent = {e["user_id"]: e["value"] for e in self.store.get_community_leaderboards(self.conn, self.a, metric)["entries"]}
        return ent.get(uid)

    def _profile_dg(self, uid: int) -> dict:
        return json.loads(self.conn.execute("SELECT summary_json FROM community_profiles WHERE user_id = ?", (uid,)).fetchone()[0])["disc_golf"]

    def _tag(self, hole_scores: str, total: int, course: str = "Sioux Park", date: str = "2026-12-21") -> dict:
        return self.store.create_shared_round_tag(self.conn, self.a, "tristan", {
            "to_user_id": self.b, "recipient_player_name": "Tarin", "course_name": course, "date": date,
            "holes_count": 18, "course_par": 54, "hole_pars": ",".join(["3"] * 18),
            "scores": [
                {"player_name": "Tristan", "is_me": 1, "total_score": 54, "hole_scores": FULL},
                {"player_name": "Tarin", "is_recipient": 1, "total_score": total, "hole_scores": hole_scores, "aces": 1},
            ],
        })

    # ---- feed / profile ----
    def test_partial_round_is_on_the_feed_flagged_and_an_ace_stays_an_ace_card(self) -> None:
        self._publish(self.b, [_complete(), _partial()])
        items = self._feed(self.b)
        self.assertEqual(len(items), 2, "both the complete and the partial round are on the feed")
        part = next(i for i in items if i["title"] == "Sioux Park")
        full = next(i for i in items if i["title"] == "Pine Ridge DGC")
        self.assertTrue(part["stats"]["is_partial"])
        self.assertEqual(part["stats"]["played_holes"], 10)
        self.assertEqual(part["stats"]["diff"], -3, "scored against the played par, not the full 18")
        self.assertEqual(part["kind"], "ace", "a partial round with an ace is still an ace card (with the Partial badge)")
        self.assertFalse(full["stats"]["is_partial"])
        self.assertNotIn("played_holes", full["stats"])

    def test_old_unflagged_partial_is_recognised_by_played_holes(self) -> None:
        self._publish(self.b, [_partial(is_partial=False)])
        self.assertTrue(self._feed(self.b)[0]["stats"]["is_partial"])
        rounds = self.store.get_public_community_member(self.conn, self.b, self.a)["summary"]["disc_golf"]["recent_rounds"]
        self.assertTrue(rounds[0]["is_partial"], "the profile list flags it too")

    def test_author_can_switch_partial_rounds_off(self) -> None:
        self._publish(self.b, [_complete(), _partial()], partial_flag=0)
        self.assertEqual([i["title"] for i in self._feed(self.b)], ["Pine Ridge DGC"])
        rounds = self.store.get_public_community_member(self.conn, self.b, self.a)["summary"]["disc_golf"]["recent_rounds"]
        self.assertEqual([r["course_name"] for r in rounds], ["Pine Ridge DGC"])

    def test_profile_flag_defaults_on_and_saves(self) -> None:
        prof = self.store.get_community_profile(self.conn, self.b)
        self.assertTrue(prof["share_dg_partial_rounds"], "default is ON")
        saved = self.store.upsert_community_profile(self.conn, self.b, {"share_dg_partial_rounds": False})
        self.assertFalse(saved["share_dg_partial_rounds"])
        saved = self.store.upsert_community_profile(self.conn, self.b, {"display_name": "Tarin"})
        self.assertFalse(saved["share_dg_partial_rounds"], "an unrelated save must not flip it back on")

    def test_published_partial_survives_the_upsert_sanitiser_unless_off(self) -> None:
        summary = {"disc_golf": dict(AGG, recent_rounds=[_complete(), _partial()])}
        saved = self.store.upsert_community_profile(self.conn, self.b, {"is_public": True, "share_disc_golf": True, "share_dg_rounds": True, "summary": summary})
        titles = [r["course_name"] for r in saved["summary"]["disc_golf"]["recent_rounds"]]
        self.assertEqual(sorted(titles), ["Pine Ridge DGC", "Sioux Park"])
        saved = self.store.upsert_community_profile(self.conn, self.b, {"share_dg_partial_rounds": False, "summary": summary})
        titles = [r["course_name"] for r in saved["summary"]["disc_golf"]["recent_rounds"]]
        self.assertEqual(titles, ["Pine Ridge DGC"])

    # ---- boards are untouched ----
    def test_leaderboards_ignore_partial_rounds(self) -> None:
        self._publish(self.a, [_complete()])
        self._publish(self.b, [_complete(), _partial()])  # same aggregates, plus a partial round with an ace
        for metric in ("dg_rounds", "dg_best", "dg_avg", "dg_aces", "dg_birdies"):
            with self.subTest(metric=metric):
                self.assertEqual(self._board(metric, self.b), self._board(metric, self.a),
                                 "a partial round in recent_rounds must not move any board")
        self.assertEqual(self._board("dg_rounds", self.b), 1)
        self.assertEqual(self._board("dg_best", self.b), 4)
        self.assertEqual(self._board("dg_aces", self.b), 0)

    # ---- tagged rounds ----
    def test_tagged_partial_round_is_listed_but_never_counted_and_retract_keeps_the_count(self) -> None:
        self._publish(self.b, [_complete()])
        tag = self._tag(TEN, 30)
        self.assertEqual(tag["status"], "approved")
        dg = self._profile_dg(self.b)
        added = next(r for r in dg["recent_rounds"] if r.get("from_shared_tag_id") == tag["id"])
        self.assertTrue(added["is_partial"])
        self.assertEqual(added["played_holes"], 10)
        self.assertEqual(added["diff"], 0, "10 holes of 3 against the played par of 30")
        for k in ("rounds_count", "rounds_18_count", "non_18_count", "holes_played", "avg_score", "avg_diff", "best_score", "best_diff", "aces", "birdies"):
            self.assertEqual(dg[k], AGG[k], f"{k} must not change when a partial round is tagged on")
        self.assertEqual(self._board("dg_rounds", self.b), 1)

        res = self.store.retract_shared_round_tags(self.conn, self.a, [tag["id"]])
        self.assertEqual(res["retracted"], [tag["id"]])
        dg = self._profile_dg(self.b)
        self.assertEqual(dg["rounds_count"], 1, "taking back a partial round must not lower the count")
        self.assertEqual([r["course_name"] for r in dg["recent_rounds"]], ["Pine Ridge DGC"])

    def test_tagged_partial_round_is_skipped_when_the_recipient_turned_partials_off(self) -> None:
        self._publish(self.b, [_complete()], partial_flag=0)
        self._tag(TEN, 30)
        self.assertEqual([r["course_name"] for r in self._profile_dg(self.b)["recent_rounds"]], ["Pine Ridge DGC"])

    def test_tagged_complete_round_still_counts_and_ignores_partials_already_listed(self) -> None:
        self._publish(self.b, [_complete(), _partial()])
        self._tag(FULL, 54, course="Oak Hill", date="2026-12-22")
        dg = self._profile_dg(self.b)
        self.assertEqual(dg["rounds_count"], 2, "one existing complete round + the new complete one; the listed partial is not counted")
        self.assertEqual(dg["aces"], 1, "the new round's ace counts; the partial round's ace does not")
        self.assertEqual(len(dg["recent_rounds"]), 3)


if __name__ == "__main__":
    unittest.main()
