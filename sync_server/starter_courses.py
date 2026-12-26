"""Verified regional starter Disc Golf courses (Rapid City SD, Sioux Falls SD, Casper WY)
seeded additively into `shared_courses` when `auto_import_starter_courses` is enabled (ON by default).

Coordinates are real verified PDGA 1st-tee or park entrance/area pins only — no fabricated
per-hole coordinates. Friends can drop remaining tees/pins on site and push updates cleanly.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any


def _pins_json(hole1_lat: float, hole1_lng: float, label: str = "Hole 1 / Park") -> str:
    return json.dumps({
        "1": {
            "tee_lat": hole1_lat,
            "tee_lng": hole1_lng,
            "active": "A",
            "pins": {},
            "source": label,
        }
    })


STARTER_COURSES: list[dict[str, Any]] = [
    {
        "name": "Jackson Park",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(44.069922, -103.267719, "PDGA 1st Tee"),
        "distance_unit": "ft",
        "location": "Rapid City, SD",
        "notes": "Hole 1 Tee GPS verified (PDGA). Typical layout plays Par 56 depending on rotating pin positions (A/B/C/D/E). Drop remaining tees/pins on satellite map or live.",
    },
    {
        "name": "Robbinsdale Park",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(44.056640, -103.204150, "Park GPS (631 E Oakland St)"),
        "distance_unit": "ft",
        "location": "Rapid City, SD (631 E Oakland St)",
        "notes": "Park GPS pin set (631 E Oakland St). Adjust individual hole tees/pins on the satellite map or during a live round.",
    },
    {
        "name": "Tuthill Park",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(43.512300, -96.702333, "PDGA 1st Tee"),
        "distance_unit": "ft",
        "location": "Sioux Falls, SD",
        "notes": "Hole 1 Tee GPS verified (PDGA). Rolling hills & valley shots near Big Sioux River. Par varies by layout (54–58).",
    },
    {
        "name": "Spencer Park",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(43.512886, -96.714804, "PDGA Parking / Entrance"),
        "distance_unit": "ft",
        "location": "Sioux Falls, SD (3401 S Cliff Ave)",
        "notes": "Parking/course entrance GPS verified (PDGA). Adjust individual tee/pin GPS once on site.",
    },
    {
        "name": "Tomar Park",
        "layout": "Main 9",
        "pin_config": "A",
        "holes_count": 9,
        "course_par": 27,
        "hole_pars": ",".join(["3"] * 9),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(43.509000, -96.732000, "PDGA Course Area"),
        "distance_unit": "ft",
        "location": "Sioux Falls, SD (Twin Oaks Rd & Lotta St)",
        "notes": "9-hole technical wooded course along Big Sioux River (PDGA area pin). Drop individual tees/pins on satellite map or live.",
    },
    {
        "name": "Big Sioux Recreation Area",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(43.573050, -96.594380, "Park GPS"),
        "distance_unit": "ft",
        "location": "Brandon / Sioux Falls, SD (410 Brandon Blvd)",
        "notes": "State park entrance/park pin set (SD park entry required). Concrete tees with A/B pins — drop exact hole GPS on site.",
    },
    {
        "name": "Casper Main Course",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(42.865407, -106.308308, "PDGA 1st Tee"),
        "distance_unit": "ft",
        "location": "Casper, WY (North Platte Park, 1700/1800 E K St)",
        "notes": "Hole 1 Tee GPS verified (PDGA) at North Platte Park. Mix of par 3s & 4s — adjust hole pars on the fly or via UDisc import.",
    },
    {
        "name": "Bullsnake Alley",
        "layout": "Main 18",
        "pin_config": "A",
        "holes_count": 18,
        "course_par": 54,
        "hole_pars": ",".join(["3"] * 18),
        "hole_distances": "",
        "hole_labels": "",
        "hole_notes_json": "{}",
        "hole_pins_json": _pins_json(42.864626, -106.305637, "PDGA Complex Parking"),
        "distance_unit": "ft",
        "location": "Casper, WY (North Platte Park, 1700/1800 E K St)",
        "notes": "North Platte Park complex GPS verified (PDGA). Technical 18-hole layout adjacent to Casper Main Course.",
    },
]


def _norm_course(raw: str) -> str:
    import re
    s = re.sub(r"[^a-z0-9\s]+", " ", str(raw or "").lower())
    s = " ".join(s.split())
    for suf in ("disc golf course", "disc golf complex", "disc golf park", "disc golf area", "disc golf", "dgc"):
        if s.endswith(" " + suf):
            s = s[: -(len(suf) + 1)].strip()
            break
    return s


def seed_starter_community_courses(conn: sqlite3.Connection, now_ts: str) -> int:
    """Additively seed verified regional starter courses into shared_courses (never overwrites or duplicates)."""
    existing_keys = {
        _norm_course(r[0])
        for r in conn.execute("SELECT name FROM shared_courses").fetchall()
        if _norm_course(r[0])
    }
    added = 0
    for c in STARTER_COURSES:
        ck = f"{c['name'].strip().lower()}||{c['layout'].strip().lower()}"
        nk = _norm_course(c["name"])
        if nk in existing_keys:
            continue
        exists = conn.execute("SELECT 1 FROM shared_courses WHERE course_key = ?", (ck,)).fetchone()
        if exists:
            existing_keys.add(nk)
            continue
        conn.execute(
            """INSERT INTO shared_courses (
                course_key, name, layout, pin_config, holes_count, course_par,
                hole_pars, hole_distances, hole_labels, hole_notes_json, hole_pins_json,
                distance_unit, location, notes, updated_by_user_id, updated_by_name,
                version, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'LifeLedger Starter', 1, ?)""",
            (
                ck, c["name"], c["layout"], c["pin_config"], c["holes_count"], c["course_par"],
                c["hole_pars"], c["hole_distances"], c["hole_labels"], c["hole_notes_json"],
                c["hole_pins_json"], c["distance_unit"], c["location"], c["notes"], now_ts,
            ),
        )
        existing_keys.add(nk)
        added += 1
    if added:
        conn.commit()
    return added
