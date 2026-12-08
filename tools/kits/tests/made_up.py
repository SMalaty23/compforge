"""A made-up kit set for the tests: drawn here from boxes and lines, with no pixel of the game in it.

Its parts lie roughly where the real sample has them, so the layout the tool is told about
(`SAMPLE_LAYOUT`) fits it: a back above a front, a sleeve at each side, a side panel at each
upper corner, and the same five flat colours in `taa`. Places are written as on a map 1024
pixels wide and drawn at whatever size is asked for. Its crest and logo maps are like the real
sample's in kind (a see-through ground with one colour under it, a flat relief, one value in
`coeff`), smaller.

The made-up kit library holds a made-up crest, a maker's logo and a sponsor's logo, drawn
here from boxes: no club's or company's picture is in the repository.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

from compforge_kits.regions import SAMPLE_LAYOUT
from compforge_kits.sample import BADGE_MAPS, WEAVE_MAPS, KitRef, SampleSet, file_name

#: The kit the made-up set says it is.
KIT = KitRef(4242, 1, 0)

CLOTH, PATCHES, COLLAR, CUFFS, LABEL = SAMPLE_LAYOUT.class_colors
#: The made-up shirt's colours: a light body and a dark trim, as the real sample has them.
BASE = (222, 221, 222)
TRIM = (30, 31, 30)
MARK = (150, 150, 150)

FLAT = (127, 127, 0, 255)
TILT = (170, 100, 0, 255)

#: The made-up badge maps: an edge for colour and relief, half as much for coeff, as in the game.
BADGE_EDGE = 64
#: Per part: the colour under the see-through pixels, where the relief is flat, and the one value of coeff.
BADGE_MAPS_OF = {
    "crest": ((134, 134, 134, 0), (127, 127, 0, 255), (52, 51, 0, 0)),
    "brand_jersey": ((173, 154, 121, 0), (128, 128, 0, 255), (77, 51, 0, 0)),
}

_MIRROR = 1026  # the left half's places, seen from the other side


def _mirror(points: list[tuple[int, int]]) -> list[tuple[int, int]]:
    return [(_MIRROR - x, y) for x, y in points]


def _box(left: int, top: int, right: int, bottom: int) -> list[tuple[int, int]]:
    return [(left, top), (right, top), (right, bottom), (left, bottom), (left, top)]


def seams(gaps: bool = False) -> list[list[tuple[int, int]]]:
    """Every seam as a line through points. With `gaps`, the armpits are left open as on the real sample."""
    sleeve_top = [(28, 352), (322, 352)] if gaps else [(28, 352), (357, 352)]
    panel_foot = [(248, 325), (325, 338)] if gaps else [(248, 325), (325, 338), (340, 335)]
    left = [
        sleeve_top,
        [(357, 352), (378, 395), (378, 615), (350, 660), (28, 660), (28, 352)],  # armhole, lower edge, cuff
        panel_foot,
        [(248, 325), (248, 20), (330, 20), (372, 68), (372, 300), (340, 335), (357, 352)],  # the side panel
        [(350, 660), (338, 700), (338, 955)],  # the front's side
    ]
    middle = [
        [(378, 505), (455, 505)],
        [(568, 505), (648, 505)],  # the shoulders, either side of the neck
        [(372, 68), (654, 68)],
        [(372, 42), (654, 42), (654, 68)],
        [(372, 42), (372, 68)],  # the back's hem
        _box(310, 955, 716, 983),
        [(340, 955), (340, 983)],
        [(686, 955), (686, 983)],  # the front's hem, in three pieces
        _box(470, 457, 556, 484),  # the half moon behind the neck
    ]
    return [*left, *(_mirror(line) for line in left), *middle]


#: What taa paints in a flat colour of its own: (colour, left, top, right, bottom).
CLASS_BOXES: tuple[tuple[tuple[int, int, int], int, int, int, int], ...] = (
    (PATCHES, 0, 0, 176, 350),
    (PATCHES, 848, 0, 1024, 350),
    (PATCHES, 0, 668, 304, 855),
    (CUFFS, 0, 352, 28, 668),
    (CUFFS, 998, 352, 1024, 668),
    (COLLAR, 216, 5, 248, 343),
    (COLLAR, 778, 5, 810, 343),
    (LABEL, 373, 972, 650, 1022),
)
NECK = (455, 483, 568, 562)


def _scaled(points: list[tuple[int, int]], scale: float) -> list[tuple[int, int]]:
    return [(round(x * scale), round(y * scale)) for x, y in points]


def draw_maps(size: int = 512, gaps: bool = False) -> dict[str, Image.Image]:
    """The made-up jersey's four maps. `color` is twice as large as the others, as in the game."""
    scale = size / 1024
    taa = Image.new("RGBA", (size, size), (*CLOTH, 0))
    normal = Image.new("RGBA", (size, size), FLAT)
    color = Image.new("RGB", (size * 2, size * 2), BASE)
    paint_taa, paint_normal, paint_color = ImageDraw.Draw(taa), ImageDraw.Draw(normal), ImageDraw.Draw(color)

    for kind, left, top, right, bottom in CLASS_BOXES:
        box = _scaled([(left, top), (right, bottom)], scale)
        paint_taa.rectangle([box[0], (box[1][0] - 1, box[1][1] - 1)], fill=(*kind, 0))
        big = _scaled([(left, top), (right, bottom)], scale * 2)
        if kind in (CUFFS, COLLAR, LABEL):
            paint_color.rectangle([big[0], (big[1][0] - 1, big[1][1] - 1)], fill=TRIM)
        elif kind == PATCHES:
            paint_color.rectangle([big[0], (big[1][0] - 1, big[1][1] - 1)], fill=(206, 205, 206))
    neck = _scaled([(NECK[0], NECK[1]), (NECK[2], NECK[3])], scale)
    paint_taa.ellipse(neck, fill=(*COLLAR, 0))
    paint_color.ellipse(_scaled([(NECK[0], NECK[1]), (NECK[2], NECK[3])], scale * 2), fill=TRIM)
    paint_normal.ellipse(neck, outline=TILT)
    # The game's mark on the label, which a painted kit has to keep.
    paint_color.rectangle(_scaled([(490, 990), (534, 1008)], scale * 2), fill=MARK)

    for line in seams(gaps):
        paint_normal.line(_scaled(line, scale), fill=TILT, width=1)
        paint_color.line(_scaled(line, scale * 2), fill=(205, 204, 205), width=1)
    return {"taa": taa, "normal": normal, "color": color, "coeff": Image.new("RGB", (size, size), (77, 51, 27))}


def write_sample(folder: Path, kit: KitRef = KIT, size: int = 512, gaps: bool = False) -> SampleSet:
    """A whole made-up kit set in a folder, every file a kit has."""
    folder.mkdir(parents=True, exist_ok=True)
    for texture_map, image in draw_maps(size, gaps).items():
        image.save(folder / file_name("jersey", kit, texture_map))
    for part, (ground, flat, coeff) in BADGE_MAPS_OF.items():
        color = Image.new("RGBA", (BADGE_EDGE, BADGE_EDGE), ground)
        color.paste((200, 30, 30, 255), (8, 16, 56, 48))
        maps = {"color": color, "normal": Image.new("RGBA", (BADGE_EDGE, BADGE_EDGE), flat), "coeff": Image.new("RGBA", (BADGE_EDGE // 2, BADGE_EDGE // 2), coeff)}
        for texture_map in BADGE_MAPS:
            maps[texture_map].save(folder / file_name(part, kit, texture_map))
    for layer, texture_map in enumerate(WEAVE_MAPS):
        Image.new("RGBA", (8, 8), (90 + layer, 120, 140, 255)).save(folder / file_name("weave_jersey", kit, texture_map))
    return SampleSet(folder, kit)


# ---------------------------------------------------------------------------
# a made-up kit library
# ---------------------------------------------------------------------------

#: The colours of the made-up pictures.
SHIELD = (200, 16, 47)
BAND = (255, 255, 255)
INK = (20, 20, 20)


def crest_picture(edge: int = 120, rim: tuple[int, int, int] | None = None) -> Image.Image:
    """A made-up crest: a red shield with a white band, on a see-through ground. With `rim`, a rim of that colour round it."""
    image = Image.new("RGBA", (edge, edge), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    box = (round(edge * 0.2), round(edge * 0.1), round(edge * 0.8) - 1, round(edge * 0.9) - 1)
    if rim is not None:
        draw.rectangle((box[0] - 3, box[1] - 3, box[2] + 3, box[3] + 3), fill=(*rim, 255))
    draw.rectangle(box, fill=(*SHIELD, 255))
    draw.rectangle((box[0], round(edge * 0.45), box[2], round(edge * 0.55)), fill=(*BAND, 255))
    return image


def logo_picture(width: int = 160, height: int = 60, top: tuple[int, int, int] = INK, bottom: tuple[int, int, int] | None = None) -> Image.Image:
    """A made-up logo: a bar on a see-through ground, its lower half in `bottom` when that is given (to tell which way up it is)."""
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rectangle((4, 4, width - 5, height - 5), fill=(*top, 255))
    if bottom is not None:
        draw.rectangle((4, height // 2, width - 5, height - 5), fill=(*bottom, 255))
    return image


#: The made-up club's folder in the library.
CLUB = "20000 Club 20000"


def write_library(folder: Path, club: str = CLUB) -> Path:
    """A made-up kit library: a club's crest and a picture of its home kit, a maker's logo, a sponsor's logo."""
    (folder / "clubs" / club).mkdir(parents=True, exist_ok=True)
    (folder / "makers").mkdir(parents=True, exist_ok=True)
    (folder / "sponsors").mkdir(parents=True, exist_ok=True)
    crest_picture().save(folder / "clubs" / club / "crest.png")
    Image.new("RGB", (40, 60), (200, 0, 0)).save(folder / "clubs" / club / "home.jpg")
    logo_picture(120, 80).save(folder / "makers" / "Maker.png")
    logo_picture(200, 60, (250, 250, 250), (30, 30, 200)).save(folder / "sponsors" / "Sponsor.png")
    return folder


def pieces(club: str = CLUB, **more: object) -> dict[str, object]:
    """The pieces of a kit as kits.json names them, all in the made-up library."""
    return {
        "reference": f"clubs/{club}/home.jpg",
        "crest": f"clubs/{club}/crest.png",
        "maker": {"logo": "makers/Maker.png"},
        "sponsors": [{"logo": "sponsors/Sponsor.png", "on": "front", "width": 0.5, "at": 0.4}],
        **more,
    }
