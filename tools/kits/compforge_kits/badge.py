"""Crest and maker's logo: the three textures of each, made from a picture (KITS.md).

A kit carries its chest badge (`crest_...`) and its maker's logo (`brand_jersey_...`) as
textures of their own, which the game puts on the shirt. What the sample's files show
(CONFIRMED from data, 6 Dec 2026):

* `color` is RGBA, 256 pixels square: the badge on a see-through ground. Under the see-through
  pixels the sample keeps a colour, which counts where the game reads the texture smaller and
  mixes neighbouring pixels: a black ground there would give the badge a dark rim.
* `normal` is RGBA, blue 0 and alpha 255 in every pixel. It is flat ((127,127) for the crest,
  (128,128) for the logo) and tilts along the badge's edge, on the pixel just outside and the
  pixel just inside: red with the edge from side to side, against the way the badge gets more
  solid, 48 at a hard edge; green with the edge from top to bottom, with it, 24.
* `coeff` is RGBA, half as large, one value in every pixel.
* The logo's `color` is one colour in nearly every pixel: only its alpha draws the shape.

So a badge is made from a picture like this, which is Claude's reading of those files: the
picture fitted into the square with the sample crest's margin, its colours bled out under the
see-through pixels, the relief worked out from its alpha with the sample's signs and strengths,
and the sample's own `coeff`. A logo can be put in one colour, as the sample's is.
"""

from __future__ import annotations

import collections
from dataclasses import dataclass

from PIL import Image

from .design import Rgb
from .sample import KitError, SampleSet

#: The margin round a badge, as a share of its edge: the sample crest's flag starts 12 pixels in of 256.
MARGIN = 12 / 256
#: A picture smaller than this on its longer side is too coarse for a 256-pixel texture.
MIN_EDGE = 64
#: How far a hard edge tilts the relief, read off the sample crest.
RED_TILT = 48
GREEN_TILT = 24

_LIGHT = 235  # a pixel whose three channels are all this light or lighter is near-white
_DARK = 20  # all three this dark or darker: near-black


def pixels(image: Image.Image) -> tuple:
    """Every pixel of a picture, row by row (`get_flattened_data` where Pillow has it, which deprecates `getdata`)."""
    flattened = getattr(image, "get_flattened_data", None)
    return tuple(flattened()) if flattened is not None else tuple(image.getdata())


@dataclass(frozen=True)
class Badge:
    """A crest's or a logo's colour and relief maps, at the sample's sizes. `coeff` is the sample's file."""

    color: Image.Image
    normal: Image.Image
    #: What looks wrong in the picture without being a reason to refuse it.
    warnings: tuple[str, ...] = ()


def _flat(normal: Image.Image) -> tuple[int, int]:
    """The red and green of the sample's normal map where it is flat: the values most of its pixels have."""
    counts = collections.Counter((r, g) for r, g, *_ in pixels(normal.convert("RGBA")))
    return counts.most_common(1)[0][0]


def _fit(picture: Image.Image, edge: int, what: str) -> Image.Image:
    """The picture on a see-through square, as large as the margin lets it be, the middle in the middle."""
    rgba = picture.convert("RGBA")
    alpha = rgba.getchannel("A")
    low, _ = alpha.getextrema()
    if low == 255:
        raise KitError(f"{what} has no see-through background: every pixel is solid, so it would show as a square on the shirt. Save it as a PNG with a transparent background.")
    box = alpha.getbbox()
    if box is None:
        raise KitError(f"{what} is see-through everywhere: there is nothing in it to put on a shirt.")
    shape = rgba.crop(box)
    longest = max(shape.size)
    if longest < MIN_EDGE:
        raise KitError(f"{what} is only {shape.size[0]}x{shape.size[1]} pixels without its see-through edge. It needs {MIN_EDGE} or more on its longer side.")
    room = edge - 2 * round(edge * MARGIN)
    scale = room / longest
    size = (max(1, round(shape.size[0] * scale)), max(1, round(shape.size[1] * scale)))
    # Scaled with the colours weighed by their alpha, so that no colour of the see-through ground leaks into the edge.
    scaled = shape.convert("RGBa").resize(size, Image.Resampling.LANCZOS).convert("RGBA")
    canvas = Image.new("RGBA", (edge, edge), (0, 0, 0, 0))
    canvas.paste(scaled, ((edge - size[0]) // 2, (edge - size[1]) // 2))
    return canvas


def _tinted(image: Image.Image, color: Rgb) -> Image.Image:
    """The shape of a picture in one colour: its alpha kept, every pixel's colour `color`."""
    one = Image.new("RGBA", image.size, (*color, 0))
    one.putalpha(image.getchannel("A"))
    return one


def _bleed(image: Image.Image) -> Image.Image:
    """Every see-through pixel given the colour of the nearest pixel that is not, alpha kept at 0."""
    width, height = image.size
    data = pixels(image)
    rgb: list[tuple[int, int, int] | None] = [p[:3] if p[3] > 0 else None for p in data]
    queue = collections.deque(i for i, c in enumerate(rgb) if c is not None)
    while queue:
        i = queue.popleft()
        x, y = i % width, i // width
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < width and 0 <= ny < height:
                j = ny * width + nx
                if rgb[j] is None:
                    rgb[j] = rgb[i]
                    queue.append(j)
    out = Image.new("RGBA", image.size)
    out.putdata([(*(c or (0, 0, 0)), p[3]) for c, p in zip(rgb, data)])
    return out


def _relief(alpha: Image.Image, flat: tuple[int, int]) -> Image.Image:
    """The normal map of a badge with this alpha: flat, and tilted along its edge as the sample crest is."""
    width, height = alpha.size
    a = pixels(alpha)

    def at(x: int, y: int) -> int:
        return a[y * width + x] if 0 <= x < width and 0 <= y < height else 0

    def clamp(v: int) -> int:
        return max(0, min(255, v))

    out = []
    for y in range(height):
        for x in range(width):
            # How much more solid the badge gets one pixel on, from -0.5 to 0.5.
            across = (at(x + 1, y) - at(x - 1, y)) / 510
            down = (at(x, y + 1) - at(x, y - 1)) / 510
            out.append((clamp(flat[0] - round(2 * RED_TILT * across)), clamp(flat[1] + round(2 * GREEN_TILT * down)), 0, 255))
    image = Image.new("RGBA", alpha.size)
    image.putdata(out)
    return image


def _halo(image: Image.Image) -> str | None:
    """A rim round the shape in a light or dark the rest of it does not have: the trace of a white or black background it was cut out of."""
    width, height = image.size
    data = pixels(image)
    solid = [p[3] >= 128 for p in data]
    rim, inside = [], []
    for i, p in enumerate(data):
        if not solid[i]:
            continue
        x, y = i % width, i // width
        edge = any(not (0 <= nx < width and 0 <= ny < height) or not solid[ny * width + nx] for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)))
        (rim if edge else inside).append(p)
    if len(rim) < 16 or not inside:
        return None
    for test, word in ((lambda p: min(p[:3]) >= _LIGHT, "light"), (lambda p: max(p[:3]) <= _DARK, "dark")):
        on_rim = sum(1 for p in rim if test(p)) / len(rim)
        within = sum(1 for p in inside if test(p)) / len(inside)
        if on_rim >= 0.5 and within < 0.15:
            return f"its edge is a {word} rim that the rest of it does not have ({on_rim:.0%} of the edge): it may have been cut out of a {'white' if word == 'light' else 'black'} background. Look at it on the shirt."
    return None


def game_crest(picture: Image.Image, edge: int, what: str) -> tuple[Image.Image, str | None]:
    """A club's crest as the game names a club's badge (l<team id>.png; Samer, 8 Dec 2026: "256x256 PNG,
    see-through"): fitted into a see-through square of `edge` pixels with the sample crest's margin and its
    colours bled out under the see-through pixels, as a kit's crest texture is. With what looks wrong in it."""
    fitted = _fit(picture, edge, what)
    halo = _halo(fitted)
    return _bleed(fitted), (f"{what}: {halo}" if halo else None)


#: The edge a picture is fitted to when it is only looked at, before it goes into the library: the sample crest's.
CHECK_EDGE = 256


def badge_check(picture: Image.Image, what: str) -> str | None:
    """Refuse a picture the kit maker cannot make a crest or a maker's logo of, as `make_badge` would (no
    see-through background, nothing in it, too small), and say what looks wrong in it, or None."""
    halo = _halo(_fit(picture, CHECK_EDGE, what))
    return f"{what}: {halo}" if halo else None


def blank_badge(sample: SampleSet, part: str) -> Badge:
    """A crest or a maker's logo with nothing on it, at the sample's sizes: see-through everywhere, its relief flat.

    A generated kit has no maker's logo, and no crest when its club's folder has none (Samer, 9 Dec
    2026: generated kits are exported with a blank maker's logo).
    """
    with sample.open(part, "color") as stock:
        size = stock.size
    with sample.open(part, "normal") as stock_normal:
        flat = _flat(stock_normal)
        normal_size = stock_normal.size
    return Badge(Image.new("RGBA", size, (0, 0, 0, 0)), Image.new("RGBA", normal_size, (*flat, 0, 255)))


def make_badge(picture: Image.Image, sample: SampleSet, part: str, what: str, color: Rgb | None = None) -> Badge:
    """The colour and relief maps of a crest (`part` "crest") or a maker's logo ("brand_jersey") made from a picture."""
    with sample.open(part, "color") as stock:
        edge = stock.size[0]
    with sample.open(part, "normal") as stock_normal:
        flat = _flat(stock_normal)
        normal_size = stock_normal.size
    fitted = _fit(picture, edge, what)
    halo = _halo(fitted) if color is None else None
    if color is not None:
        fitted = _tinted(fitted, color)
    colored = _bleed(fitted)
    alpha = colored.getchannel("A")
    if normal_size != alpha.size:
        alpha = alpha.resize(normal_size, Image.Resampling.BILINEAR)
    return Badge(colored, _relief(alpha, flat), (f"{what}: {halo}",) if halo else ())
