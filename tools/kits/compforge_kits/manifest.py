"""kits.json: the kits an export asks for.

CompForge writes it into an export's folder, next to the tables. Each kit is a team id, a kit
slot, a year and a design; the kit's row in teamkits.txt, in the same export, was written
from the same design, so texture and row agree. The form:

    {
      "format": "compforge-kits/1",
      "sample": {"team": 111130, "slot": 1, "year": 0},
      "kits": [
        {"team": 20000, "slot": 0, "year": 0, "name": "Al Ahly",
         "pattern": "plain", "colors": {"body": "#cc0000", "second": "#ffffff", "trim": "#ffffff"},
         "sleeves": "body", "panels": "body", "mirror": false}
      ]
    }

`sample` is the kit whose row the kits' rows were made from: the tool paints only from that
kit's textures. What else a kit says (the colours of its shorts and socks, say) is not read.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import MANIFEST_FORMAT
from .design import Design, design_from_json
from .sample import KitError, KitRef

MANIFEST_NAME = "kits.json"
#: The folder of an export the textures go into, a folder per team inside it.
KITS_DIR = "kits"

SLOT_NAMES = {0: "home", 1: "away", 2: "goalkeeper", 3: "third", 4: "fourth"}


@dataclass(frozen=True)
class KitOrder:
    kit: KitRef
    name: str
    design: Design

    @property
    def label(self) -> str:
        slot = SLOT_NAMES.get(self.kit.slot, f"kit {self.kit.slot}")
        return f"{self.name} ({slot})" if self.name else f"team {self.kit.team} ({slot})"


@dataclass(frozen=True)
class Manifest:
    sample: KitRef | None
    kits: tuple[KitOrder, ...]


def _number(data: dict[str, Any], key: str, what: str) -> int:
    value = data.get(key)
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise KitError(f"{what}: \"{key}\" has to be a whole number, not {value!r}.")
    return value


def _ref(data: Any, what: str) -> KitRef:
    if not isinstance(data, dict):
        raise KitError(f"{what} has to be an object with team, slot and year.")
    return KitRef(_number(data, "team", what), _number(data, "slot", what), _number(data, "year", what))


def parse_manifest(data: Any) -> Manifest:
    if not isinstance(data, dict) or data.get("format") != MANIFEST_FORMAT:
        found = data.get("format") if isinstance(data, dict) else None
        raise KitError(f"This is not a list of kits the tool can read: its format is {found!r}, not \"{MANIFEST_FORMAT}\".")
    listed = data.get("kits")
    if not isinstance(listed, list):
        raise KitError("The list names no kits: \"kits\" should be a list.")
    kits: list[KitOrder] = []
    seen: set[KitRef] = set()
    for index, entry in enumerate(listed):
        what = f"Kit {index + 1}"
        kit = _ref(entry, what)
        name = entry.get("name", "")
        if not isinstance(name, str):
            raise KitError(f"{what}: the name has to be text.")
        order = KitOrder(kit, name, design_from_json(entry, f"Kit {index + 1} ({name})" if name else what))
        if kit in seen:
            raise KitError(f"{order.label} is in the list twice (team {kit.team}, slot {kit.slot}, year {kit.year}).")
        seen.add(kit)
        kits.append(order)
    sample = _ref(data["sample"], "The sample") if "sample" in data else None
    return Manifest(sample, tuple(kits))


def read_manifest(path: Path) -> Manifest:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        raise KitError(f"{path} cannot be read: {error.strerror or error}.") from error
    except ValueError as error:
        raise KitError(f"{path} is not JSON: {error}.") from error
    return parse_manifest(data)
