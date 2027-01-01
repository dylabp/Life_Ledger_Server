"""Shared round detail: optional `dists` (per-hole distances) and `info.duration_min` are kept, clamped and never required.

Run:  cd life_ledger_server && python3 -m unittest tests.test_round_detail_fields -v
Made-up data only.
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sync_server.db import SyncStore  # noqa: E402

clean = SyncStore._clean_round_detail


def _base(**extra) -> dict:
    d = {"v": 1, "pars": [3, 4, 3], "scores": [{"name": "You", "is_me": True, "hole_scores": [3, 4, 2], "total": 9}], "shots": [], "pins": {}, "unit": "ft"}
    d.update(extra)
    return d


class RoundDetailFields(unittest.TestCase):
    def test_old_payload_unchanged(self):
        out = clean(_base())
        self.assertNotIn("dists", out)
        self.assertNotIn("info", out)

    def test_dists_kept_and_clamped(self):
        out = clean(_base(dists=[310, "bad", 99999, 250]))
        self.assertEqual(out["dists"], [310, 0, 0, 250])

    def test_dists_all_unknown_dropped(self):
        self.assertNotIn("dists", clean(_base(dists=[0, 0, 0])))
        self.assertNotIn("dists", clean(_base(dists="nope")))

    def test_dists_capped_at_36(self):
        self.assertEqual(len(clean(_base(dists=[100] * 60))["dists"]), 36)

    def test_duration_kept_in_range(self):
        self.assertEqual(clean(_base(info={"duration_min": 95}))["info"]["duration_min"], 95)

    def test_duration_out_of_range_dropped(self):
        self.assertNotIn("info", clean(_base(info={"duration_min": 5000})))
        self.assertNotIn("info", clean(_base(info={"duration_min": 0})))
        self.assertNotIn("info", clean(_base(info={"duration_min": "x"})))


if __name__ == "__main__":
    unittest.main()
