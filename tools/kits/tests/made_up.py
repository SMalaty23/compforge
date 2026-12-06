"""A made-up kit set for the tests: drawn here from boxes and lines, with no pixel of the game in it.

Its parts lie roughly where the real sample has them, so the layout the tool is told about
(`SAMPLE_LAYOUT`) fits it: a back above a front, a sleeve at each side, a side panel at each
upper corner, and the same five flat colours in `taa`. Places are written as on a map 1024
pixels wide and drawn at whatever size is asked for.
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
    for part, tint in (("crest", (200, 30, 30, 255)), ("brand_jersey", (20, 20, 20, 255))):
        for texture_map in BADGE_MAPS:
            edge = 8 if texture_map == "coeff" else 16
            Image.new("RGBA", (edge, edge), tint).save(folder / file_name(part, kit, texture_map))
    for layer, texture_map in enumerate(WEAVE_MAPS):
        Image.new("RGBA", (8, 8), (90 + layer, 120, 140, 255)).save(folder / file_name("weave_jersey", kit, texture_map))
    return SampleSet(folder, kit)
