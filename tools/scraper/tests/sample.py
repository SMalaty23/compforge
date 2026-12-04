"""A made-up country for the tests: small, and nothing in it is real.

Real data only ever comes from a source Samer approved; tests must not look like one.
"""

from __future__ import annotations

import copy
from typing import Any

_CLUBS = [
    ("harbour", "Harbour City", "Harbour City Football Club", "HAR", "Port Vale Bay", "Quay Road", 21000, 1899, ["#0a3d91", "#ffffff"]),
    ("mill", "Mill Town", None, "MIL", "Mill Town", "The Loom", 9000, 1902, ["#aa1122"]),
    ("north", "Northgate United", None, None, "Northgate", None, None, 1921, []),
    ("river", "Riverside", None, "RIV", "Port Vale Bay", "Quay Road", 21000, None, ["#111111", "#f2c300", "#ffffff"]),
]


def bundle() -> dict[str, Any]:
    """A fresh copy every time, so a test can break it without spoiling the next."""
    return copy.deepcopy(
        {
            "format": "compforge-world/1",
            "source": "manual",
            "retrieved": "2026-12-03",
            "countries": [{"id": "ZZ", "name": "Testland", "confederation": "UEFA"}],
            "clubs": [
                {
                    "id": cid, "country": "ZZ", "name": name, "officialName": official, "shortName": short, "city": city,
                    "stadium": stadium, "capacity": capacity, "founded": founded, "colors": colors,
                }
                for cid, name, official, short, city, stadium, capacity, founded, colors in _CLUBS
            ],
            "competitions": [
                {
                    "id": "ZZ1", "country": "ZZ", "name": "Testland First Division", "kind": "league", "tier": 1,
                    "seasons": [
                        {
                            "season": 2025, "label": "2025/26", "finished": True,
                            "format": {"teams": 4, "games": 2, "relegation": 1, "champion": True},
                            "table": [
                                {"position": 1, "club": "mill", "played": 6, "won": 4, "drawn": 1, "lost": 1, "goalsFor": 9, "goalsAgainst": 4, "points": 13, "note": "Champions"},
                                {"position": 2, "club": "harbour", "played": 6, "won": 3, "drawn": 2, "lost": 1, "goalsFor": 8, "goalsAgainst": 5, "points": 11},
                                {"position": 3, "club": "river", "played": 6, "won": 1, "drawn": 2, "lost": 3, "goalsFor": 5, "goalsAgainst": 8, "points": 5},
                                {"position": 4, "club": "north", "played": 6, "won": 1, "drawn": 1, "lost": 4, "goalsFor": 4, "goalsAgainst": 9, "points": 4, "note": "Relegated"},
                            ],
                        },
                        {"season": 2026, "label": "2026/27", "clubs": ["harbour", "mill", "river"]},
                    ],
                },
                {
                    "id": "ZZC", "country": "ZZ", "name": "Testland Cup", "kind": "cup",
                    "seasons": [{"season": 2026, "label": "2026/27", "clubs": ["harbour", "mill", "north", "river"], "format": {"entries": [{"round": 1, "tier": 1, "clubs": 4}]}}],
                },
            ],
        }
    )
