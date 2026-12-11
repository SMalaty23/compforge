"""kits.json: the kits an export asks for.

CompForge writes it into an export's folder, next to the tables. It lists the real kits only:
those that have all their pieces (KITS.md). Each is a team id, a kit slot, a year, a design and
its pieces, each piece a place in the kit library; the kit's row in teamkits.txt, in the same
export, was written from the same design, so texture and row agree. The form:

    {
      "format": "compforge-kits/2",
      "sample": {"team": 111130, "slot": 1, "year": 0},
      "kits": [
        {"team": 20000, "slot": 0, "year": 0, "name": "Al Ahly",
         "pattern": "plain", "colors": {"body": "#cc0000", "second": "#ffffff", "trim": "#ffffff"},
         "sleeves": "body", "panels": "body", "mirror": false,
         "reference": "clubs/20000 Al Ahly/home.jpg",
         "crest": "clubs/20000 Al Ahly/crest.png",
         "maker": {"logo": "makers/Adidas.png", "color": "#ffffff"},
         "sponsors": [{"logo": "sponsors/WE.png", "on": "front", "width": 0.5, "at": 0.4}]}
      ]
    }

`sample` is the kit whose row the kits' rows were made from: the tool paints only from that
kit's textures. The picture of the real kit is not read: it is what the design was made from.
The colours of shorts and socks are read with the design. Number colours are in teamkits.txt.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import MANIFEST_FORMAT
from .design import Design, Rgb, design_from_json, parse_color
from .library import KINDS, is_library_path
from .sample import KitError, KitRef
from .sponsors import DEFAULTS, MIN_WIDTH, PLACES

MANIFEST_NAME = "kits.json"
#: The folder of an export the textures go into, a folder per team inside it.
KITS_DIR = "kits"

SLOT_NAMES = {0: "home", 1: "away", 2: "goalkeeper", 3: "third", 4: "fourth"}

#: The form the kit maker read until Samer's rule of 6 Dec 2026, when kits were painted by rule.
OLD_FORMAT = "compforge-kits/1"


@dataclass(frozen=True)
class SponsorOrder:
    logo: str
    on: str
    width: float
    at: float
    color: Rgb | None = None


@dataclass(frozen=True)
class KitOrder:
    kit: KitRef
    name: str
    design: Design
    #: The picture of the real kit, the crest and the maker's logo. Every kit names all three but a
    #: generated one (Samer, 9 Dec 2026), which names a crest only when its club's folder had one.
    reference: str | None = None
    crest: str | None = None
    maker: str | None = None
    maker_color: Rgb | None = None
    sponsors: tuple[SponsorOrder, ...] = ()
    #: Made by the app's kit generator, not from a picture of the real kit.
    generated: bool = False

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


def place_from_json(value: Any, kind: str, what: str) -> str:
    if not is_library_path(value, kind):
        raise KitError(f"{what} {value!r} is not a place in the kit library; write it as {KINDS[kind].shape}.")
    return str(value)


def _share(data: dict[str, Any], key: str, least: float, default: float, what: str) -> float:
    value = data.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not least <= value <= 1:
        raise KitError(f"{what}: \"{key}\" is a number from {least:g} to 1, not {value!r}.")
    return float(value)


def sponsors_from_json(listed: Any, what: str) -> tuple[SponsorOrder, ...]:
    if not isinstance(listed, list):
        raise KitError(f"{what}: \"sponsors\" has to be a list; an empty one says that the kit has none.")
    out = []
    for index, entry in enumerate(listed):
        who = f"{what}, sponsor {index + 1}"
        if not isinstance(entry, dict):
            raise KitError(f"{who} has to be an object with its logo and where it is.")
        logo = place_from_json(entry.get("logo"), "sponsor", f"{who}: the logo")
        on = entry.get("on")
        if on not in PLACES:
            raise KitError(f"{who} is on {on!r}; a sponsor is on one of {', '.join(PLACES)}.")
        width, at = DEFAULTS[on]
        color = parse_color(entry["color"], f"{who}: the colour") if "color" in entry else None
        out.append(SponsorOrder(logo, on, _share(entry, "width", MIN_WIDTH, width, who), _share(entry, "at", 0, at, who), color))
    return tuple(out)


def _order(entry: Any, index: int) -> KitOrder:
    what = f"Kit {index + 1}"
    kit = _ref(entry, what)
    name = entry.get("name", "")
    if not isinstance(name, str):
        raise KitError(f"{what}: the name has to be text.")
    named = f"{what} ({name})" if name else what
    design = design_from_json(entry, named)
    generated = entry.get("generated", False)
    if not isinstance(generated, bool):
        raise KitError(f"{named}: \"generated\" is true or false, not {generated!r}.")
    maker = entry.get("maker")
    if generated:
        # A generated kit names only what it has: a crest when its club's folder had one, maybe a maker's logo.
        if maker is not None and not isinstance(maker, dict):
            raise KitError(f"{named}: \"maker\" has to be an object with its logo.")
        return KitOrder(
            kit=kit,
            name=name,
            design=design,
            reference=place_from_json(entry["reference"], "reference", f"{named}: the picture of the real kit") if "reference" in entry else None,
            crest=place_from_json(entry["crest"], "crest", f"{named}: the crest") if "crest" in entry else None,
            maker=place_from_json(maker.get("logo"), "maker", f"{named}: the maker's logo") if maker is not None else None,
            maker_color=parse_color(maker["color"], f"{named}: the colour of the maker's logo") if maker is not None and "color" in maker else None,
            sponsors=sponsors_from_json(entry["sponsors"], named) if "sponsors" in entry else (),
            generated=True,
        )
    if not isinstance(maker, dict):
        raise KitError(f"{named} names no maker's logo: \"maker\" has to be an object with its logo.")
    return KitOrder(
        kit=kit,
        name=name,
        design=design,
        reference=place_from_json(entry.get("reference"), "reference", f"{named}: the picture of the real kit"),
        crest=place_from_json(entry.get("crest"), "crest", f"{named}: the crest"),
        maker=place_from_json(maker.get("logo"), "maker", f"{named}: the maker's logo"),
        maker_color=parse_color(maker["color"], f"{named}: the colour of the maker's logo") if "color" in maker else None,
        sponsors=sponsors_from_json(entry.get("sponsors"), named),
    )


def parse_manifest(data: Any) -> Manifest:
    found = data.get("format") if isinstance(data, dict) else None
    if found == OLD_FORMAT:
        raise KitError(
            f"This list is in the old form ({OLD_FORMAT}): its kits were painted by rule and name no crest, maker's logo or picture of the real kit. "
            "Since 6 Dec 2026 a kit is painted only when it has all of them (KITS.md). Export again from CompForge."
        )
    if not isinstance(data, dict) or found != MANIFEST_FORMAT:
        raise KitError(f"This is not a list of kits the tool can read: its format is {found!r}, not \"{MANIFEST_FORMAT}\".")
    listed = data.get("kits")
    if not isinstance(listed, list):
        raise KitError("The list names no kits: \"kits\" should be a list.")
    kits: list[KitOrder] = []
    seen: set[KitRef] = set()
    for index, entry in enumerate(listed):
        if not isinstance(entry, dict):
            raise KitError(f"Kit {index + 1} has to be an object with team, slot and year.")
        order = _order(entry, index)
        if order.kit in seen:
            raise KitError(f"{order.label} is in the list twice (team {order.kit.team}, slot {order.kit.slot}, year {order.kit.year}).")
        seen.add(order.kit)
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
