"""A kit's design: the few choices a shirt is painted from (CLAUDE.md section 10).

A design is a pattern and three colours. The body colour is the shirt, the second colour is
the pattern's other colour (and the sleeves or side panels when they are switched to it), and
the trim colour is the collar, the cuffs and the two strips.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .sample import KitError

#: The patterns a shirt's body can have.
PATTERNS = ("plain", "stripes", "hoops", "halves", "sash", "chevron", "pinstripes", "centre", "twin", "quarters", "checks", "band", "yoke", "cross")
#: What the sleeves and the side panels can be painted in.
PART_COLORS = ("body", "second")

Rgb = tuple[int, int, int]

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def parse_color(text: Any, what: str) -> Rgb:
    """A colour written as `#rrggbb`."""
    if not isinstance(text, str) or _HEX.match(text) is None:
        raise KitError(f"{what} has to be a colour written as #rrggbb, not {text!r}.")
    return (int(text[1:3], 16), int(text[3:5], 16), int(text[5:7], 16))


def format_color(color: Rgb) -> str:
    return f"#{color[0]:02x}{color[1]:02x}{color[2]:02x}"


@dataclass(frozen=True)
class Design:
    pattern: str
    body: Rgb
    second: Rgb
    trim: Rgb
    sleeves: str = "body"
    panels: str = "body"
    #: The other way round, for the two patterns that have a side: halves and sash.
    mirror: bool = False
    shorts: Rgb | None = None
    socks: Rgb | None = None
    shorts_trim: Rgb | None = None
    socks_trim: Rgb | None = None

    def __post_init__(self) -> None:
        if self.pattern not in PATTERNS:
            raise KitError(f"There is no pattern {self.pattern!r}. The patterns are: {', '.join(PATTERNS)}.")
        for what, value in (("sleeves", self.sleeves), ("panels", self.panels)):
            if value not in PART_COLORS:
                raise KitError(f"The {what} are painted in the body colour or the second (\"body\", \"second\"), not {value!r}.")


def design_from_json(data: Any, what: str = "A kit") -> Design:
    """A design as kits.json writes it: `{"pattern": "stripes", "colors": {"body": "#cc0000", ...}, ...}`."""
    if not isinstance(data, dict):
        raise KitError(f"{what} has no design: it should be an object with a pattern and colours.")
    colors = data.get("colors")
    if not isinstance(colors, dict):
        raise KitError(f"{what} names no colours: \"colors\" should hold body, second and trim.")
    pattern = data.get("pattern", "plain")
    if not isinstance(pattern, str):
        raise KitError(f"{what}: the pattern has to be one of {', '.join(PATTERNS)}.")
    mirror = data.get("mirror", False)
    if not isinstance(mirror, bool):
        raise KitError(f"{what}: \"mirror\" is true or false.")
    body = parse_color(colors.get("body"), f"{what}: the body colour")
    try:
        return Design(
            pattern=pattern,
            body=body,
            # A shirt of one colour needs no second colour and no trim to be named.
            second=parse_color(colors["second"], f"{what}: the second colour") if "second" in colors else body,
            trim=parse_color(colors["trim"], f"{what}: the trim colour") if "trim" in colors else body,
            sleeves=str(data.get("sleeves", "body")),
            panels=str(data.get("panels", "body")),
            mirror=mirror,
            shorts=parse_color(colors["shorts"], what) if "shorts" in colors else None,
            socks=parse_color(colors["socks"], what) if "socks" in colors else None,
            shorts_trim=parse_color(colors["shortsTrim"], what) if "shortsTrim" in colors else None,
            socks_trim=parse_color(colors["socksTrim"], what) if "socksTrim" in colors else None,
        )
    except KitError as error:
        raise KitError(f"{what}: {error}") if not str(error).startswith(what) else error


def design_to_json(design: Design) -> dict[str, Any]:
    return {
        "pattern": design.pattern,
        "colors": {"body": format_color(design.body), "second": format_color(design.second), "trim": format_color(design.trim),
                   **{key: format_color(value) for key, value in (
                       ("shorts", design.shorts), ("socks", design.socks),
                       ("shortsTrim", design.shorts_trim), ("socksTrim", design.socks_trim)
                   ) if value is not None}},
        "sleeves": design.sleeves,
        "panels": design.panels,
        "mirror": design.mirror,
    }
