"""A simple shirt to look at, made of the painted texture itself.

The texture is the shirt laid open over the shoulders, so the half below the shoulder line
is the front as it lies flat, sleeves out, and the half above it is the back upside down.
The mock is those two halves cut out along the seams and set side by side, the back turned
round so that it is seen from behind. It is a flat picture of the cloth, not the game's shirt
on a body. The side panels, which lie beside the back in the texture, are not in it.
"""

from __future__ import annotations

from PIL import Image

from .paint import Painter
from .regions import region_mask

_FRONT = ("front", "sleeve_left", "sleeve_right", "cuffs", "collar")
_BACK = ("back", "sleeve_left", "sleeve_right", "cuffs", "collar")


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
