"""The main colours of a picture of a real kit (KITS.md section 4, "Colour help").

A kit is made from a picture of the real one, and no colour is made up: the colours the app
offers for a kit are the ones read here from its picture, and Samer picks among them.

How (Claude's method): the picture is made small and its see-through pixels are left out. The
most common colour is taken with every pixel near it (its shade, a photo's noise), then the
most common colour of what is left, and so on, each with its share of the picture. A small
colour that lies between two larger ones is where they meet (anti-aliasing, blur) and is left
out. A photo has a background, often white like many shirts' own stripes, so nothing is taken
out for it: a colour close to what most of the picture's border is, is marked as maybe the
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
#: Colours this close to the most common one left (the straight distance between them, of 441) are counted as it: its shade and a photo's noise.
GROUP = 40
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
    # The pixels counted in small boxes of colour, each with the sum of its pixels for their mean.
    boxes: dict[tuple[int, int, int], list[int]] = {}
    for r, g, b in solid:
        box = boxes.setdefault((r >> 3, g >> 3, b >> 3), [0, 0, 0, 0])
        box[0] += r
        box[1] += g
        box[2] += b
        box[3] += 1
    mean = lambda box: (box[0] / box[3], box[1] / box[3], box[2] / box[3])  # noqa: E731
    # The most common colour left, with every box near it: one colour of the kit, its shade and noise with it.
    found: list[tuple[Rgb, float]] = []
    while boxes and len(found) < count:
        top = mean(max(boxes.values(), key=lambda box: box[3]))
        near = [key for key, box in boxes.items() if _distance(mean(box), top) < GROUP]  # type: ignore[arg-type]
        total = [sum(boxes[key][i] for key in near) for i in range(4)]
        found.append((tuple(round(total[i] / total[3]) for i in range(3)), total[3] / len(solid)))  # type: ignore[arg-type]
        for key in near:
            del boxes[key]
    kept = [(color, share) for color, share in found if share >= LEAST and not _a_mix(color, share, found)]
    colors = [PictureColor(color, share, background is not None and _distance(color, background) < NEAR_BORDER) for color, share in kept]
    return sorted(colors, key=lambda c: (c.background, -c.share))


#: A colour this small that lies this close to the straight line between two larger colours is where they meet, not a colour of its own.
MIX_SHARE = 0.05
MIX_NEAR = 22


def _a_mix(color: Rgb, share: float, found: list[tuple[Rgb, float]]) -> bool:
    """A small colour that is the edge between two larger ones: anti-aliasing, or a photo's blur."""
    if share >= MIX_SHARE:
        return False
    larger = [c for c, s in found if s > share and c != color]
    for i, a in enumerate(larger):
        for b in larger[i + 1 :]:
            ab = [y - x for x, y in zip(a, b)]
            length = sum(v * v for v in ab)
            if length == 0:
                continue
            t = max(0.0, min(1.0, sum((c - x) * v for c, x, v in zip(color, a, ab)) / length))
            if 0.1 < t < 0.9 and _distance(color, tuple(x + t * v for x, v in zip(a, ab))) < MIX_NEAR:  # type: ignore[arg-type]
                return True
    return False
