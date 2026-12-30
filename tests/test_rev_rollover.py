"""Sync revisions keep working past r9999 -> r10000 (they are integers, never strings).

Run:  cd life_ledger_server && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server.db import SyncStore  # noqa: E402

TS = "2026-12-29T12:00:00Z"


class RevisionRolloverTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.store = SyncStore(self._tmp.name)
        self.conn = self.store.connect()
        self.addCleanup(self.conn.close)
        cur = self.conn.execute(
            "INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)"
            " VALUES ('rollover', 's', 'h', 1, 'user', 'approved', 1000000, ?, ?)", (TS, TS))
        self.uid = int(cur.lastrowid)

    def _blob(self, rev: int) -> None:
        self.conn.execute(
            """INSERT INTO sync_blobs (user_id, rev, device_id, key_epoch, schema_version, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at)
               VALUES (?, ?, 'dev', 1, 19, 'iv', 'aad', 'ct', 'sha', 2, ?)""",
            (self.uid, rev, TS))

    def _revs(self) -> list[int]:
        return [int(r[0]) for r in self.conn.execute(
            "SELECT rev FROM sync_blobs WHERE user_id = ? ORDER BY rev ASC", (self.uid,)).fetchall()]

    def test_latest_is_numeric_across_the_digit_boundary(self) -> None:
        for r in range(9990, 10001):
            self._blob(r)
        # The same queries the push and "latest" handlers use.
        self.assertEqual(int(self.conn.execute("SELECT COALESCE(MAX(rev), 0) FROM sync_blobs WHERE user_id = ?", (self.uid,)).fetchone()[0]), 10000)
        top = self.conn.execute("SELECT rev FROM sync_blobs WHERE user_id = ? ORDER BY rev DESC LIMIT 1", (self.uid,)).fetchone()
        self.assertEqual(int(top["rev"]), 10000)
        kinds = {r[0] for r in self.conn.execute("SELECT typeof(rev) FROM sync_blobs WHERE user_id = ?", (self.uid,)).fetchall()}
        self.assertEqual(kinds, {"integer"})

    def test_next_rev_after_9999_is_10000(self) -> None:
        self._blob(9999)
        cur_rev = int(self.conn.execute("SELECT COALESCE(MAX(rev), 0) FROM sync_blobs WHERE user_id = ?", (self.uid,)).fetchone()[0])
        self.assertEqual(cur_rev + 1, 10000)
        self._blob(cur_rev + 1)
        self.assertEqual(self._revs(), [9999, 10000])

    def test_prune_drops_numerically_oldest_not_string_oldest(self) -> None:
        for r in range(9990, 10001):
            self._blob(r)
        dropped = self.store.prune_user_revisions(self.conn, self.uid, 5)
        self.assertEqual(dropped, 6)
        self.assertEqual(self._revs(), [9996, 9997, 9998, 9999, 10000])

    def test_why_strings_would_break(self) -> None:
        # Documents the hazard: as text, r10000 sorts before r9999. Revisions must stay integers.
        self.assertTrue("r10000" < "r9999")
        self.assertTrue(10000 > 9999)


if __name__ == "__main__":
    unittest.main()
