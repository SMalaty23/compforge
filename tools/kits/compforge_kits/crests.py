"""crests.json: the clubs whose crests an export asks for, written as the game names a club's badge.

CompForge writes it into an export's folder, next to kits.json, when the project makes clubs: every
club it makes, by team id and name, and the edge of the square a crest is fitted into. The kit
maker writes the crest.png of each club's folder of the kit library into the export's crests
folder as l<team id>.png (Samer, 8 Dec 2026: "Only the file l<teamid>.png", and "256x256 PNG,
see-through"). The form:

    {"format": "compforge-crests/1", "edge": 256, "clubs": [{"team": 20000, "name": "Al Ahly"}]}

A made club's `assetid` stays the like-club's (his answer of 3 Dec 2026, kept on 8 Dec), so the
game goes on showing the like-club's badge until that cell names the club itself: these files are
for him to import in FET.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import CRESTS_FORMAT
from .sample import KitError

CRESTS_NAME = "crests.json"
#: The folder of an export the crests go into.
CRESTS_DIR = "crests"
#: The crest of a club's folder of the kit library (KITS.md: clubs/<team id> <name>/crest.png).
CREST_FILE = "crest.png"
#: The edges a crest may be asked in.
MIN_EDGE, MAX_EDGE = 16, 4096


@dataclass(frozen=True)
class CrestOrder:
    team: int
    name: str

    @property
    def label(self) -> str:
        return f"{self.name} ({self.team})" if self.name else f"team {self.team}"


@dataclass(frozen=True)
class CrestList:
    edge: int
    clubs: tuple[CrestOrder, ...]


def crest_name(team: int) -> str:
    """The name a club's crest is written under: `l` and its team id, as the game names a club's badge."""
    return f"l{team}.png"


def parse_crests(data: Any) -> CrestList:
    found = data.get("format") if isinstance(data, dict) else None
    if not isinstance(data, dict) or found != CRESTS_FORMAT:
        raise KitError(f"This is not a list of crests the tool can read: its format is {found!r}, not \"{CRESTS_FORMAT}\".")
    edge = data.get("edge")
    if not isinstance(edge, int) or isinstance(edge, bool) or not MIN_EDGE <= edge <= MAX_EDGE:
        raise KitError(f"\"edge\" has to be a whole number of pixels from {MIN_EDGE} to {MAX_EDGE}, not {edge!r}.")
    listed = data.get("clubs")
    if not isinstance(listed, list):
        raise KitError("The list names no clubs: \"clubs\" should be a list.")
    clubs: list[CrestOrder] = []
    seen: set[int] = set()
    for index, entry in enumerate(listed):
        team = entry.get("team") if isinstance(entry, dict) else None
        if not isinstance(team, int) or isinstance(team, bool) or team <= 0:
            raise KitError(f"Club {index + 1} of the list of crests has to have a team id, a whole number above 0.")
        name = entry.get("name", "")
        if not isinstance(name, str):
            raise KitError(f"Club {index + 1} of the list of crests: \"name\" has to be text.")
        if team in seen:
            raise KitError(f"Team {team} is in the list of crests twice.")
        seen.add(team)
        clubs.append(CrestOrder(team, name))
    return CrestList(edge, tuple(clubs))


def read_crests(path: Path) -> CrestList:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        raise KitError(f"{path} cannot be read: {error.strerror or error}.") from error
    except ValueError as error:
        raise KitError(f"{path} is not JSON: {error}.") from error
    return parse_crests(data)
