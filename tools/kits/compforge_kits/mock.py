"""A simple shirt to look at, made of the painted texture itself.

The texture is the shirt laid open over the shoulders, so the half below the shoulder line
is the front as it lies flat, sleeves out, and the half above it is the back upside down.
The mock is those two halves cut out along the seams and set side by side, the back turned
round so that it is seen from behind. It is a flat picture of the cloth, not the game's shirt
on a body. The side panels, which lie beside the back in the texture, are not in it.

Crest and maker's logo are textures of their own, which the game puts on the shirt; they are
not in the painted texture. The mock draws them on the chest so that the whole kit can be
looked at, where shirts usually have them: the crest on the wearer's left, the logo on the
right. That place is Claude's guess. Where the game puts them is not known (CLAUDE.md
section 12, item 50).
"""

from __future__ import annotations

from PIL import Image

from .design import Rgb
from .paint import Painter
from .regions import region_mask
from .sponsors import scaled_logo

_FRONT = ("front", "sleeve_left", "sleeve_right", "cuffs", "collar")
_BACK = ("back", "sleeve_left", "sleeve_right", "cuffs", "collar")

#: Where crest and logo are drawn on the front: how far the middle is sideways from the shirt's
#: middle (a share of its width; on the texture the wearer's left is on the right), how far down
#: from the shoulder line (a share of its length), and how wide (a share of its width).
CREST_AT = (0.2, 0.16, 0.15)
MAKER_AT = (-0.2, 0.16, 0.11)


def with_badges(painter: Painter, texture: Image.Image, crest: Image.Image | None = None, maker: Image.Image | None = None, maker_color: Rgb | None = None) -> Image.Image:
    """A copy of the texture with crest and maker's logo drawn on the chest, for looking at only."""
    if crest is None and maker is None:
        return texture
    size = texture.width
    geometry = painter.geometry
    out = texture.convert("RGBA")
    for picture, (side, down, wide), color in ((crest, CREST_AT, None), (maker, MAKER_AT, maker_color)):
        if picture is None:
            continue
        logo = scaled_logo(picture, round(wide * geometry.width * size), color)
        x = (geometry.centre + side * geometry.width) * size
        y = (geometry.shoulder + down * geometry.length) * size
        layer = Image.new("RGBA", out.size, (0, 0, 0, 0))
        layer.paste(logo, (round(x - logo.size[0] / 2), round(y - logo.size[1] / 2)))
        out = Image.alpha_composite(out, layer)
    return out.convert("RGB")


def _half(painter: Painter, texture: Image.Image, names: tuple[str, ...], front: bool) -> Image.Image:
    size = painter.size
    shoulder = round(painter.geometry.shoulder * size)
    mask = region_mask(painter.regions, names).resize((size, size), Image.Resampling.BILINEAR)
    # Only this side of the shoulder line.
    mask.paste(0, (0, 0, size, shoulder) if front else (0, shoulder, size, size))
    cut = texture.convert("RGBA")
    cut.putalpha(mask)
    box = mask.getbbox()
    if box is not None:
        cut = cut.crop(box)
    # The back lies upside down above the shoulder line: half a turn sets it upright, seen from behind.
    return cut if front else cut.transpose(Image.Transpose.ROTATE_180)


def shirt_views(painter: Painter, texture: Image.Image) -> Image.Image:
    """The front and the back of a painted shirt side by side, on nothing (see-through around them)."""
    front, back = _half(painter, texture, _FRONT, True), _half(painter, texture, _BACK, False)
    gap = max(8, painter.size // 32)
    views = Image.new("RGBA", (front.width + gap + back.width, max(front.height, back.height)), (0, 0, 0, 0))
    views.paste(front, (0, 0))
    views.paste(back, (front.width + gap, 0))
    return views
