"""The main colours of a picture of a real kit (KITS.md section 4, "Colour help").

A kit is made from a picture of the real one, and no colour is made up: the colours the app
offers for a kit are the ones read here from its picture, and Samer picks among them.

How (Claude's method): the picture is made small, its see-through pixels are left out, and the
rest is cut down to a few colours by Pillow's median cut, each with its share of the picture.
A photo has a background, often white like many shirts' own stripes, so nothing is taken out
for it: a colour close to what most of the picture's border is, is marked as maybe the
background, and comes after the others.
"""

from __future__ import annotations

import collections
from dataclasses import dataclass

from PIL import Image

from .badge import pixels
from .design import Rgb
from .sample import KitError

#: The picture is read at this size: enough for its colours, quick for any photo.
SMALL = 160
#: How many colours are read.
COUNT = 6
#: Colours this close to each other (the straight distance between them, of 441) are one.
SAME = 28
#: A colour this close to the border's is marked as maybe the background.
NEAR_BORDER = 40
#: Less of the picture than this is not worth offering. A collar can be little more.
LEAST = 0.008


@dataclass(frozen=True)
class PictureColor:
    color: Rgb
    share: float
    background: bool = False


def _distance(a: Rgb, b: Rgb) -> float:
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5


def _border(image: Image.Image) -> Rgb | None:
    """What most of the picture's edge is, when one colour is most of it: a photo's background."""
    width, height = image.size
    data = pixels(image)
    edge = [data[y * width + x][:3] for y in range(height) for x in range(width) if x < 2 or y < 2 or x >= width - 2 or y >= height - 2]
    if not edge:
        return None
    buckets = collections.Counter(tuple(c // 16 for c in p) for p in edge)
    bucket, count = buckets.most_common(1)[0]
    if count / len(edge) < 0.5:
        return None
    members = [p for p in edge if tuple(c // 16 for c in p) == bucket]
    return tuple(round(sum(p[i] for p in members) / len(members)) for i in range(3))  # type: ignore[return-value]


def main_colors(picture: Image.Image, count: int = COUNT) -> list[PictureColor]:
    """The picture's main colours, the most first; a colour that may be the background after the others."""
    rgba = picture.convert("RGBA")
    rgba.thumbnail((SMALL, SMALL))
    solid = [p[:3] for p in pixels(rgba) if p[3] >= 128]
    if not solid:
        raise KitError("The picture is see-through everywhere: there is no colour in it to read.")
    background = _border(rgba) if len(solid) == rgba.size[0] * rgba.size[1] else None
    strip = Image.new("RGB", (len(solid), 1))
    strip.putdata(solid)
    cut = strip.quantize(colors=count, method=Image.Quantize.MEDIANCUT)
    palette = cut.getpalette() or []
    found: list[tuple[Rgb, float]] = []
    for amount, index in sorted(cut.getcolors() or [], reverse=True):
        color: Rgb = (palette[3 * index], palette[3 * index + 1], palette[3 * index + 2])
        share = amount / len(solid)
        for i, (known, had) in enumerate(found):
            if _distance(known, color) < SAME:
                found[i] = (known, had + share)
                break
        else:
            found.append((color, share))
    colors = [PictureColor(color, share, background is not None and _distance(color, background) < NEAR_BORDER) for color, share in found if share >= LEAST]
    return sorted(colors, key=lambda c: (c.background, -c.share))
