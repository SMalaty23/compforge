"""A crest's plain background made see-through (Samer, 9 Dec 2026: "Clear the background").

Many national teams' badges on Wikipedia are a PNG on a solid white ground, or a JPEG photo, and the
kit maker takes a crest only with a see-through background (`badge._fit`). Where a badge sits on one
plain colour, that colour around it is made see-through: every pixel of it that is joined to the
picture's edge. A white that the badge's outline encloses stays. The few pixels between the background
and the badge are unblended from the background's colour, so the badge keeps no light rim.

What is Claude's: what counts as one plain colour (`PLAIN_EDGE` of the picture's edge within
`BACKGROUND_NEAR` of one colour), that the colour has to be white (`WHITE_GROUND`), that only the
background joined to the edge goes, the soft edge (`SOFT_EDGE`), and that a large picture is brought
down to `LARGEST` first. Why white only (seen 9 Dec 2026 on the 44 solid badges of national teams):
21 of the 22 on one plain colour are on white, and the 22nd, Switzerland's, is a red shield that fills
its picture, so the red is the badge itself and clearing it leaves a white cross.
"""
from __future__ import annotations

from collections import Counter, deque
from dataclasses import dataclass

from PIL import Image, ImageChops, ImageFilter

from .sample import KitError

#: The edge of a picture is one plain colour when this much of it is near one colour.
PLAIN_EDGE = 0.97
#: How far a pixel may be from the background's colour and still be background: the most its red, green or blue differs.
BACKGROUND_NEAR = 32
#: The ground has to be white or nearly: each of its red, green and blue at least this. A colour is the badge's own.
WHITE_GROUND = 224
#: A picture with a longer side than this is brought down to it first: a crest texture is 256 pixels.
LARGEST = 1024
#: How many pixels next to the background are unblended from its colour: a smooth edge fades over about two.
SOFT_EDGE = 2


@dataclass(frozen=True)
class Cleared:
    #: The picture with its background see-through.
    image: Image.Image
    #: The background's colour, and how much of the picture it was.
    color: tuple[int, int, int]
    share: float


def has_see_through(picture: Image.Image) -> bool:
    """Whether some pixel of the picture is see-through, as the kit maker asks of a crest."""
    low, _ = picture.convert("RGBA").getchannel("A").getextrema()
    return low < 255


def _edge(width: int, height: int) -> list[int]:
    """The pixels of a picture's edge, by their index, each once."""
    top = list(range(width))
    bottom = [(height - 1) * width + x for x in range(width)] if height > 1 else []
    sides = [y * width + x for y in range(1, height - 1) for x in ((0, width - 1) if width > 1 else (0,))]
    return top + bottom + sides


def _hex(color: tuple[int, int, int]) -> str:
    return "#" + "".join(f"{c:02x}" for c in color)


def clear_background(picture: Image.Image, what: str) -> Cleared:
    """The picture with the plain colour around it made see-through. KitError when it has a see-through background
    already, or its edge is not one plain colour, or nothing would be left of it."""
    rgba = picture.convert("RGBA")
    if has_see_through(rgba):
        raise KitError(f"{what} has a see-through background already: there is nothing to clear.")
    if max(rgba.size) > LARGEST:
        scale = LARGEST / max(rgba.size)
        rgba = rgba.resize((max(1, round(rgba.size[0] * scale)), max(1, round(rgba.size[1] * scale))), Image.Resampling.LANCZOS)
    width, height = rgba.size
    rgb = rgba.convert("RGB")
    raw = rgb.tobytes()
    edge = _edge(width, height)

    def pixel(i: int) -> tuple[int, int, int]:
        return raw[3 * i], raw[3 * i + 1], raw[3 * i + 2]

    # The background's colour: the edge's most common colour, roughly, then the mean of the edge pixels of it.
    buckets = Counter(tuple(c >> 4 for c in pixel(i)) for i in edge)
    bucket = buckets.most_common(1)[0][0]
    members = [pixel(i) for i in edge if tuple(c >> 4 for c in pixel(i)) == bucket]
    color = (
        round(sum(p[0] for p in members) / len(members)),
        round(sum(p[1] for p in members) / len(members)),
        round(sum(p[2] for p in members) / len(members)),
    )

    # Which pixels are near that colour: the most red, green or blue differs, at most BACKGROUND_NEAR.
    diff = ImageChops.difference(rgb, Image.new("RGB", rgb.size, color))
    red, green, blue = diff.split()
    near = ImageChops.lighter(ImageChops.lighter(red, green), blue).point(lambda v: 255 if v <= BACKGROUND_NEAR else 0).tobytes()
    plain = sum(1 for i in edge if near[i]) / len(edge)
    if plain < PLAIN_EDGE:
        raise KitError(
            f"{what} has no see-through background, and its background is not one plain colour: {round(plain * 100)}% of its edge is near "
            f"{_hex(color)} (it takes {round(PLAIN_EDGE * 100)}%). Save it as a PNG with a transparent background."
        )
    if min(color) < WHITE_GROUND:
        raise KitError(
            f"{what} has no see-through background, and the colour around it is {_hex(color)}, not white: a crest that fills its picture "
            "with a colour of its own is not cut out of it. Save it as a PNG with a transparent background."
        )

    # The background: every pixel near that colour that is joined to the edge.
    background = bytearray(width * height)
    queue = deque(i for i in edge if near[i])
    for i in queue:
        background[i] = 1
    while queue:
        i = queue.popleft()
        x, y = i % width, i // width
        for j, inside in ((i - 1, x > 0), (i + 1, x < width - 1), (i - width, y > 0), (i + width, y < height - 1)):
            if inside and not background[j] and near[j]:
                background[j] = 1
                queue.append(j)
    share = sum(background) / len(background)
    if share >= 0.995:
        raise KitError(f"{what} is all {_hex(color)}: with its background cleared nothing would be left of it.")

    # The pixels next to the background, unblended from its colour (as "colour to alpha" does): no light rim is left.
    mask = Image.frombytes("L", (width, height), bytes(255 if b else 0 for b in background))
    ring = mask.filter(ImageFilter.MaxFilter(2 * SOFT_EDGE + 1)).tobytes()
    out = bytearray(rgba.convert("RGBA").tobytes())
    for i in range(width * height):
        if background[i]:
            out[4 * i : 4 * i + 4] = bytes((*color, 0))
            continue
        if not ring[i]:
            continue
        r, g, b = pixel(i)
        alpha = 0.0
        for value, base in ((r, color[0]), (g, color[1]), (b, color[2])):
            if value > base and base < 255:
                alpha = max(alpha, (value - base) / (255 - base))
            elif value < base and base > 0:
                alpha = max(alpha, (base - value) / base)
        if alpha <= 0:
            out[4 * i : 4 * i + 4] = bytes((*color, 0))
            continue
        unblended = [max(0, min(255, round(base + (value - base) / alpha))) for value, base in ((r, color[0]), (g, color[1]), (b, color[2]))]
        out[4 * i : 4 * i + 4] = bytes((*unblended, round(alpha * 255)))
    return Cleared(Image.frombytes("RGBA", (width, height), bytes(out)), color, share)
