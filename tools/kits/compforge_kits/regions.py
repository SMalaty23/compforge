"""The region map: which part of the shirt every pixel of a kit's texture belongs to.

It is worked out once from two maps of the sample kit set (CLAUDE.md section 10) and from
nothing else:

* `taa` paints five kinds of surface in five flat colours: the cloth, the cuffs, the collar
  with two strips, the hem label and three fabric patches;
* `normal` is flat wherever the cloth is flat and tilts along every seam, so the seams are
  the lines that cut the cloth into front, back, sleeves and side panels.

The cloth is split by filling it from one point inside each part until a seam stops the fill.
Which point lies in which part is the one thing that is told to the tool and not read from
the files (`Layout`); Samer approves the result by eye (`check.py`) before a kit is painted.
"""

from __future__ import annotations

from dataclasses import dataclass

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from .sample import KitError

#: The parts of a shirt's texture. A region map stores a part as its place in this list.
REGIONS = (
    "outside",  # no cloth: nothing of the shirt is drawn from here
    "front",
    "back",
    "sleeve_left",  # left and right as the texture lies, not as the shirt is worn
    "sleeve_right",
    "panel_left",
    "panel_right",
    "hem",
    "cuffs",
    "collar",
    "strips",  # two strips beside the side panels; dark on the sample, like the collar and the cuffs
    "label",  # the label at the hem, with the game's own mark on it
    "patches",  # three patches of knitted fabric
)
REGION_ID = {name: index for index, name in enumerate(REGIONS)}

#: The surfaces `taa` tells apart, cloth first.
CLASSES = ("cloth", "patches", "collar", "cuffs", "label")


@dataclass(frozen=True)
class Layout:
    """What the tool is told about a sample's texture. Places are fractions of its width and height."""

    #: The flat colour `taa` paints each kind of surface in, in the order of CLASSES.
    class_colors: tuple[tuple[int, int, int], ...]
    #: A point inside each part of the cloth (two where a part is in two pieces).
    seeds: tuple[tuple[str, tuple[tuple[float, float], ...]], ...]
    #: A point inside the collar. The rest of what `taa` paints in the collar's colour is the two strips.
    collar: tuple[float, float]
    #: Straight lines that close a part where its seams leave an opening, each from one point to another.
    cuts: tuple[tuple[tuple[float, float], tuple[float, float]], ...] = ()
    #: How far a pixel of `normal` has to tilt, both directions added up, to count as a seam.
    seam: int = 3


def _at(x: int, y: int) -> tuple[float, float]:
    """A place read off the sample's maps, which are 1024 pixels wide and high."""
    return (x / 1024, y / 1024)


#: The layout of the sample set in reference/kits (Egypt, away): read off its maps on 6 Dec 2026.
SAMPLE_LAYOUT = Layout(
    class_colors=((59, 64, 38), (0, 218, 11), (178, 191, 38), (237, 255, 38), (0, 140, 45)),
    seeds=(
        ("front", (_at(512, 800),)),
        ("back", (_at(512, 256), _at(512, 467))),  # the second piece is the half moon behind the neck
        ("sleeve_left", (_at(205, 512),)),
        ("sleeve_right", (_at(819, 512),)),
        ("panel_left", (_at(307, 174),)),
        ("panel_right", (_at(717, 174),)),
        # The band along the front's lower edge is in three pieces; the fourth is the back's.
        ("hem", (_at(512, 963), _at(322, 968), _at(702, 968), _at(512, 55))),
    ),
    collar=_at(512, 522),
    # At each armpit the seams stop some twelve pixels short of each other. One cut carries the
    # sleeve's upper edge on to the armhole, the other closes the side panel's lower corner.
    cuts=(
        (_at(312, 353), _at(362, 353)),
        (_at(318, 340), _at(345, 335)),
        (_at(660, 353), _at(712, 353)),
        (_at(678, 335), _at(706, 340)),
    ),
)

_FREE = 254  # cloth no part has claimed yet, while the map is being built
_SEAM_ROUNDS = 8  # a seam is a few pixels wide: this many rounds hand all of it to the parts beside it


def _raw(image: Image.Image) -> Image.Image:
    """The numbers of a palette picture as a grey one."""
    return Image.frombytes("L", image.size, image.tobytes())


def classify(taa: Image.Image, layout: Layout) -> Image.Image:
    """Each pixel of `taa` as the kind of surface it is: its place in CLASSES."""
    colors = layout.class_colors
    if len(colors) != len(CLASSES):
        raise KitError(f"A layout names {len(CLASSES)} colours of taa, one for each of {', '.join(CLASSES)}; this one names {len(colors)}.")
    palette = Image.new("P", (1, 1))
    # A palette has 256 places; the spare ones repeat the cloth's colour and are read as cloth below.
    palette.putpalette([band for color in colors for band in color] + list(colors[0]) * (256 - len(colors)))
    nearest = taa.convert("RGB").quantize(palette=palette, dither=Image.Dither.NONE)
    kinds = _raw(nearest).point([index if index < len(colors) else 0 for index in range(256)])
    # taa also draws dotted outlines, and where two colours meet the pixel between them is a mix
    # that can come out nearest to a third. A surface is an area: what is a pixel or two wide takes
    # the kind of what lies around it.
    return kinds.filter(ImageFilter.ModeFilter(5))


def seam_mask(normal: Image.Image, threshold: int) -> Image.Image:
    """Where `normal` tilts: 255 on a seam, 0 on flat cloth. Flat is 127 or 128 in both directions."""
    tilt = [max(127 - value, value - 128, 0) for value in range(256)]
    red, green = normal.split()[:2]
    both = ImageChops.add(red.point(tilt), green.point(tilt))
    return both.point([255 if value >= threshold else 0 for value in range(256)])


def _only(image: Image.Image, value: int) -> Image.Image:
    """255 where a grey picture has this value, 0 elsewhere."""
    return image.point([255 if index == value else 0 for index in range(256)])


def _point(layout_point: tuple[float, float], size: tuple[int, int]) -> tuple[int, int]:
    return (min(int(layout_point[0] * size[0]), size[0] - 1), min(int(layout_point[1] * size[1]), size[1] - 1))


def build_regions(normal: Image.Image, taa: Image.Image, layout: Layout = SAMPLE_LAYOUT) -> Image.Image:
    """The region map of a sample: a palette picture as large as its `taa`, a part's number on every pixel."""
    size = taa.size
    if normal.size != size:
        raise KitError(f"The sample's normal map is {normal.size[0]}x{normal.size[1]} and its taa map {size[0]}x{size[1]}. They have to be the same size.")
    classes = classify(taa, layout)
    cloth = _only(classes, 0)
    # One pixel wider, so that a seam with a pixel missing still stops the fill.
    seam = seam_mask(normal, layout.seam).filter(ImageFilter.MaxFilter(3))
    cut = ImageDraw.Draw(seam)
    for start, end in layout.cuts:
        cut.line([_point(start, size), _point(end, size)], fill=255, width=max(2, round(size[0] / 512)))

    # While the cloth is split: 0 is not known yet, 1 is outside, a part is its number + 1.
    # What is not cloth starts as not known too, so that a seam beside the collar or a cuff goes
    # to the cloth on its other side; taa's own parts are written over all of that further down.
    work = Image.new("L", size, 0)
    work.paste(_FREE, mask=cloth)
    work.paste(0, mask=ImageChops.multiply(cloth, seam))
    for name, points in layout.seeds:
        value = REGION_ID[name] + 1
        for point in points:
            xy = _point(point, size)
            at = work.getpixel(xy)
            if at == value:
                continue  # an earlier point of the same part reached it
            if at != _FREE:
                what = "outside the cloth" if cloth.getpixel(xy) == 0 else "on a seam" if at == 0 else f"in the {REGIONS[at - 1]}"
                raise KitError(f"The point that should be inside the {name} ({point[0]:.3f}, {point[1]:.3f}) lies {what}. This sample has another layout than the tool knows.")
            ImageDraw.floodfill(work, xy, value)
    work = work.point([1 if index == _FREE else index for index in range(256)])  # cloth no point reached

    # A seam belongs to the part beside it, and to the higher number where two parts meet.
    for _ in range(_SEAM_ROUNDS):
        work = Image.composite(work.filter(ImageFilter.MaxFilter(3)), work, _only(work, 0))
    regions = work.point([max(index - 1, 0) for index in range(256)])

    # The parts taa names by itself.
    for kind in ("patches", "cuffs", "label"):
        regions.paste(REGION_ID[kind], mask=_only(classes, CLASSES.index(kind)))
    collar_colour = _only(classes, CLASSES.index("collar"))
    neck = _point(layout.collar, size)
    if collar_colour.getpixel(neck) != 255:
        raise KitError(f"The point that should be inside the collar ({layout.collar[0]:.3f}, {layout.collar[1]:.3f}) is not in the collar's colour of taa. This sample has another layout than the tool knows.")
    ImageDraw.floodfill(collar_colour, neck, 128)
    regions.paste(REGION_ID["collar"], mask=_only(collar_colour, 128))
    regions.paste(REGION_ID["strips"], mask=_only(collar_colour, 255))

    picture = Image.frombytes("P", size, regions.tobytes())
    picture.putpalette([band for color in REGION_COLORS for band in color])
    return picture


#: A colour for each part, for looking at a region map. They mean nothing else.
REGION_COLORS: tuple[tuple[int, int, int], ...] = (
    (24, 30, 27),  # outside
    (79, 140, 255),  # front
    (63, 164, 111),  # back
    (255, 159, 67),  # sleeve_left
    (255, 107, 74),  # sleeve_right
    (201, 184, 255),  # panel_left
    (150, 120, 235),  # panel_right
    (240, 220, 90),  # hem
    (229, 72, 77),  # cuffs
    (235, 235, 235),  # collar
    (120, 200, 220),  # strips
    (140, 140, 140),  # label
    (70, 84, 78),  # patches
)


def region_mask(regions: Image.Image, names: tuple[str, ...] | list[str]) -> Image.Image:
    """255 on the pixels of these parts, 0 elsewhere."""
    wanted = {REGION_ID[name] for name in names}
    return _raw(regions).point([255 if index in wanted else 0 for index in range(256)])


def shares(regions: Image.Image) -> dict[str, float]:
    """How much of the texture each part takes, as a fraction of all its pixels."""
    counts = _raw(regions).histogram()
    total = regions.size[0] * regions.size[1]
    return {name: counts[index] / total for index, name in enumerate(REGIONS)}


def bounds(regions: Image.Image, names: tuple[str, ...] | list[str]) -> tuple[int, int, int, int]:
    """The box around these parts as (left, top, right, bottom), right and bottom just outside it."""
    box = region_mask(regions, names).getbbox()
    if box is None:
        raise KitError(f"The region map has no {' or '.join(names)}.")
    return box
