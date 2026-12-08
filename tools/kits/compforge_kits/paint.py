"""Painting a shirt: `jersey_..._color.png` from a design (CLAUDE.md section 10).

The sample's own colour map is plain: one light grey with a dark trim. Whatever is not that
grey is shading, the fine lines the game's artists drew along the seams and the weave of the
three patches. A painted shirt keeps that shading: each pixel is the design's colour there,
made as much darker or lighter as the sample's pixel is against its own plain colour.
The hem label is not painted at all: it is the sample's, mark and all. Sponsors' logos are
painted onto the design's colours before the shading is laid over them (sponsors.py).
"""

from __future__ import annotations

import struct
from collections.abc import Sequence
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageStat
from PIL.PngImagePlugin import PngInfo

from .design import Design
from .patterns import Geometry, body_mask, measure, sleeve_mask
from .regions import REGION_ID, SAMPLE_LAYOUT, Layout, _only, _raw, build_regions, region_mask
from .sample import KitError, SampleSet
from .sponsors import Sponsor, print_on

BODY_PARTS = ("front", "back", "hem")
SLEEVES = ("sleeve_left", "sleeve_right")
PANELS = ("panel_left", "panel_right")
TRIM_PARTS = ("cuffs", "collar", "strips")

_LIGHTEST = 0.275  # a pixel of the sample that is lighter than its plain colour lightens the design by this much at most
_BLEED = 4  # how far, on the region map, a part's paint runs on into what is no cloth
_EDGE = 5  # the box, on the region map, around a pixel in which light cloth and dark trim count as meeting


def _most_common(grey: Image.Image, mask: Image.Image) -> tuple[int, float]:
    """The most common value of a grey picture where the mask is set, and the share of those pixels that have it."""
    counts = grey.histogram(mask)
    total = sum(counts)
    if total == 0:
        return (0, 0.0)
    value = max(range(256), key=lambda v: counts[v])
    return (value, counts[value] / total)


def _bleed(regions: Image.Image) -> Image.Image:
    """The region map with every part a few pixels larger, into what is no cloth.

    The game also reads the texture at a smaller size, where a pixel is several of these mixed.
    Past the edge of a part there must then be more of the part's own colour.
    """
    label = region_mask(regions, ["label"])
    work = _raw(regions)
    work.paste(0, mask=label)  # the label is not paint: nothing runs on from it
    for _ in range(_BLEED):
        work = Image.composite(work.filter(ImageFilter.MaxFilter(3)), work, _only(work, 0))
    work.paste(REGION_ID["label"], mask=label)
    return work


def _shading(stock: Image.Image, regions: Image.Image) -> tuple[Image.Image, Image.Image]:
    """How much darker or lighter than its own plain colour each pixel of the sample is, as two grey pictures.

    The first is how much of the design's colour is left where the sample is darker: 255 is all of
    it. The second is how much of the design's colour is added where the sample is lighter: 0 is
    none. A pixel of the sample's plain colour is 255 and 0, and comes out as the design's colour
    exactly, which the kit's row in teamkits names.
    """
    size = stock.size
    grey = stock.convert("L")
    parts = _raw(regions).resize(size, Image.Resampling.NEAREST)
    dark_ids = {REGION_ID[name] for name in TRIM_PARTS}
    trim = parts.point([255 if index in dark_ids else 0 for index in range(256)])
    label = _only(parts, REGION_ID["label"])
    cloth = ImageChops.invert(ImageChops.lighter(trim, label))
    cloth_grey, share = _most_common(grey, cloth)
    if share < 0.5 or cloth_grey == 0:
        raise KitError("The sample's shirt is not plain: less than half of its cloth is one colour, so its shading cannot be told from its design.")
    trim_grey, _ = _most_common(grey, trim)

    def darker(plain: int) -> list[int]:
        return [min(255, round(255 * value / max(plain, 1))) for value in range(256)]

    def lighter(plain: int) -> list[int]:
        return [round(255 * min(max(value / max(plain, 1) - 1, 0), _LIGHTEST)) for value in range(256)]

    left = grey.point(darker(cloth_grey))
    left.paste(grey.point(darker(trim_grey)), mask=trim)
    added = grey.point(lighter(cloth_grey))
    added.paste(grey.point(lighter(trim_grey)), mask=trim)
    # Where light cloth meets dark trim the sample's pixels are a mix of the two, which is an
    # edge and not shading. Those pixels, and the label, take the design's colour as it is.
    dark = region_mask(regions, [*TRIM_PARTS, "label"])
    meeting = ImageChops.multiply(dark.filter(ImageFilter.MaxFilter(_EDGE)), ImageChops.invert(dark).filter(ImageFilter.MaxFilter(_EDGE)))
    plain = ImageChops.lighter(meeting.resize(size, Image.Resampling.NEAREST), label)
    left.paste(255, mask=plain)
    added.paste(0, mask=plain)
    return (left, added)


class Painter:
    """A sample kit set, read once, and every shirt painted onto it."""

    def __init__(self, sample: SampleSet, layout: Layout = SAMPLE_LAYOUT, size: int | None = None) -> None:
        stock = sample.open("jersey", "color").convert("RGB")
        if stock.size[0] != stock.size[1]:
            raise KitError(f"The sample's colour map is {stock.size[0]}x{stock.size[1]}. It has to be square.")
        #: The edge of what is painted: the sample's own size, or smaller for a picture to look at.
        self.size = stock.size[0] if size is None else size
        if self.size != stock.size[0]:
            stock = stock.resize((self.size, self.size), Image.Resampling.LANCZOS)
        self.sample = sample
        self.stock = stock
        self.regions = build_regions(sample.open("jersey", "normal"), sample.open("jersey", "taa"), layout)
        self.geometry: Geometry = measure(self.regions)
        painted = Image.frombytes("P", self.regions.size, _bleed(self.regions).tobytes())
        self._body = self._soft(painted, BODY_PARTS)
        self._sleeves = self._soft(painted, SLEEVES)
        self._panels = self._soft(painted, PANELS)
        self._trim = self._soft(painted, TRIM_PARTS)
        self._label = self._soft(self.regions, ("label",))
        self._left, added = _shading(stock, self.regions)
        self._added = Image.merge("RGB", (added, added, added))
        self._black = Image.new("RGB", (self.size, self.size), (0, 0, 0))

    def _soft(self, regions: Image.Image, names: tuple[str, ...]) -> Image.Image:
        """These parts at the size that is painted, with an edge that is not a staircase."""
        return region_mask(regions, names).resize((self.size, self.size), Image.Resampling.BILINEAR)

    def _second(self, design: Design) -> Image.Image:
        """Where the design's second colour goes: 255 there."""
        second = Image.new("L", (self.size, self.size), 0)
        pattern = body_mask(design.pattern, self.geometry, self.size, design.mirror)
        if pattern is not None:
            second = ImageChops.multiply(pattern, self._body)
        if design.sleeves == "second":
            second = ImageChops.lighter(second, self._sleeves)
        else:
            rings = sleeve_mask(design.pattern, self.geometry, self.size)
            if rings is not None:
                second = ImageChops.lighter(second, ImageChops.multiply(rings, self._sleeves))
        if design.panels == "second":
            second = ImageChops.lighter(second, self._panels)
        return second

    def flat(self, design: Design) -> Image.Image:
        """The design's colours where they go, with no shading and no label."""
        flat = Image.new("RGB", (self.size, self.size), design.body)
        flat.paste(design.second, mask=self._second(design))
        flat.paste(design.trim, mask=self._trim)
        return flat

    def paint(self, design: Design, sponsors: Sequence[Sponsor] = ()) -> Image.Image:
        """The shirt's colour map, with the sponsors' logos painted into it."""
        flat = print_on(self.flat(design), self.regions, self.geometry.shoulder, list(sponsors))
        shirt = ImageChops.add(Image.composite(flat, self._black, self._left), ImageChops.multiply(flat, self._added))
        shirt.paste(self.stock, mask=self._label)
        return shirt

    def shares(self, design: Design) -> dict[str, float]:
        """How much of the texture is in each of the design's colours, and how much is the label."""

        def share(mask: Image.Image) -> float:
            return ImageStat.Stat(mask).mean[0] / 255

        not_label = ImageChops.invert(self._label)
        trim = ImageChops.multiply(self._trim, not_label)
        second = ImageChops.multiply(ImageChops.multiply(self._second(design), ImageChops.invert(self._trim)), not_label)
        parts = {"second": share(second), "trim": share(trim), "label": share(self._label)}
        return {"body": 1 - sum(parts.values()), **parts}


def _png_info() -> PngInfo:
    """What FET's own files say about themselves: sRGB, with the gamma that goes with it."""
    info = PngInfo()
    info.add(b"sRGB", b"\x00")
    info.add(b"gAMA", struct.pack(">I", 45455))
    return info


def save_png(image: Image.Image, path: Path) -> None:
    """A texture as a PNG file that says what the sample's files say."""
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "PNG", pnginfo=_png_info(), dpi=(72, 72))
