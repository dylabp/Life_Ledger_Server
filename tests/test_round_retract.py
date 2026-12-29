"""A round I shared to a friend can be taken back later, even after I deleted my own copy.

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server.db import SyncStore  # noqa: E402

TS = "2026-12-20T12:00:00Z"
HS = "3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3"


class RoundRetractTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        self.a = self._user("tristan")
        self.b = self._user("tarin")

    def _user(self, name: str) -> int:
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES (?, 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (name, TS, TS))
        return int(cur.lastrowid)

    def _share(self) -> dict:
        return self.store.create_shared_round_tag(self.conn, self.a, "tristan", {
            "to_user_id": self.b, "recipient_player_name": "Tarin", "course_name": "Pine Ridge DGC", "date": "2026-12-20",
            "holes_count": 18, "course_par": 54, "hole_pars": ",".join(["3"] * 18),
            "scores": [
                {"player_name": "Tristan", "is_me": 1, "total_score": 54, "hole_scores": HS},
                {"player_name": "Tarin", "is_recipient": 1, "total_score": 60, "hole_scores": HS},
            ],
        })

    def _rounds_on_feed(self, author: int) -> list[dict]:
        items = self.store.build_community_feed(self.conn, self.a, "all", 60)
        return [i for i in items if i["kind"] in ("disc_golf_round", "ace") and i["author"]["user_id"] == author]

    def test_shared_round_shows_on_recipients_feed_and_can_be_taken_back(self) -> None:
        tag = self._share()
        self.assertEqual(tag["status"], "approved", "tags are auto-approved by default, so the copy is on their profile at once")
        self.assertEqual(len(self._rounds_on_feed(self.b)), 1)

        # The sender's sent list is how the app finds it again (this is what the new "Take back" / "Remove my copy" uses).
        sent = self.store.list_sent_round_tags(self.conn, self.a)
        self.assertEqual([(t["id"], t["to_user_id"], t["status"]) for t in sent], [(tag["id"], self.b, "approved")])

        res = self.store.retract_shared_round_tags(self.conn, self.a, [tag["id"]])
        self.assertEqual(res["retracted"], [tag["id"]])
        self.assertEqual(self._rounds_on_feed(self.b), [], "gone from the friend's Social profile immediately")
        self.assertEqual(self.store.list_sent_round_tags(self.conn, self.a)[0]["status"], "retracted")
        # The friend's app sees it as retracted and removes its own copy the next time it syncs.
        self.assertEqual([t["id"] for t in self.store.list_retracted_round_tags(self.conn, self.b)], [tag["id"]])

    def test_only_the_sender_can_take_a_share_back(self) -> None:
        tag = self._share()
        res = self.store.retract_shared_round_tags(self.conn, self.b, [tag["id"]])  # the recipient tries to retract the sender's tag
        self.assertEqual(res["retracted"], [])
        self.assertEqual(len(self._rounds_on_feed(self.b)), 1)

    def test_taking_back_twice_is_harmless(self) -> None:
        tag = self._share()
        self.store.retract_shared_round_tags(self.conn, self.a, [tag["id"]])
        self.assertEqual(self.store.retract_shared_round_tags(self.conn, self.a, [tag["id"]])["retracted"], [])


if __name__ == "__main__":
    unittest.main()
