"""The patterns: where on a shirt the second colour goes.

The texture is the shirt laid open over the shoulders: the back above the shoulder line, the
front below it, and the same place left to right on both. So a pattern is drawn from the
middle of the shirt sideways and from the shoulder line outwards, the same way up the back as
down the front. Stripes and hoops then run on over the shoulders, and a sash comes down the
back from the shoulder it went up to.
"""

from __future__ import annotations

from dataclasses import dataclass

from PIL import Image, ImageDraw

from .regions import bounds

#: How many stripes the front is wide, and how many hoops it is long.
STRIPES = 7
HOOPS = 9

_OVER = 2  # a pattern is drawn this many times too large and scaled down, which smooths slanted edges


@dataclass(frozen=True)
class Geometry:
    """Where the shirt lies in the texture, as fractions of the texture's width and height."""

    centre: float  # the line down the middle of the shirt
    shoulder: float  # the shoulder line: the back is above it, the front below
    width: float  # the front from side to side
    length: float  # the front from the shoulder line to its lower edge


def measure(regions: Image.Image) -> Geometry:
    """The shirt's measures, read off a region map."""
    width, height = regions.size
    front, collar = bounds(regions, ["front"]), bounds(regions, ["collar"])
    return Geometry(
        centre=(collar[0] + collar[2]) / 2 / width,
        shoulder=front[1] / height,
        width=(front[2] - front[0]) / width,
        length=(front[3] - front[1]) / height,
    )


def _sheet(size: int) -> tuple[Image.Image, ImageDraw.ImageDraw, int]:
    edge = size * _OVER
    image = Image.new("L", (edge, edge), 0)
    return image, ImageDraw.Draw(image), edge


def _bar(draw: ImageDraw.ImageDraw, left: float, top: float, right: float, bottom: float) -> None:
    """A filled box from `left` up to but not including `right` (and so for top and bottom)."""
    box = [round(left), round(top), round(right) - 1, round(bottom) - 1]
    if box[2] >= box[0] and box[3] >= box[1]:
        draw.rectangle(box, fill=255)


def body_mask(pattern: str, geometry: Geometry, size: int, mirror: bool = False) -> Image.Image | None:
    """Where the second colour goes on front, back and hem: 255 there. None for a plain shirt."""
    if pattern == "plain":
        return None
    image, draw, edge = _sheet(size)
    middle, shoulder = geometry.centre * edge, geometry.shoulder * edge
    width, length = geometry.width * edge, geometry.length * edge
    side = -1 if mirror else 1
    if pattern == "stripes":
        # The stripe down the middle is in the second colour, and every other one from there.
        stripe = width / STRIPES
        reach = int(edge / stripe) + 2
        for k in range(-reach, reach + 1, 2):
            _bar(draw, middle + (k - 0.5) * stripe, 0, middle + (k + 0.5) * stripe, edge)
    elif pattern == "pinstripes":
        for k in range(-8, 9):
            x = middle + k * width / 11
            _bar(draw, x - width * .006, 0, x + width * .006, edge)
    elif pattern == "centre":
        _bar(draw, middle - width * .16, 0, middle + width * .16, edge)
    elif pattern == "twin":
        for direction in (-1, 1):
            x = middle + direction * width * .11
            _bar(draw, x - width * .065, 0, x + width * .065, edge)
    elif pattern in ("quarters", "checks"):
        columns, rows = (2, 2) if pattern == "quarters" else (6, 8)
        w, h = width / columns, length / rows
        for i in range(-columns, columns):
            for j in range(0, rows + 2):
                if (i + j) % 2 == 0:
                    _bar(draw, middle + i*w, shoulder + j*h, middle + (i+1)*w, shoulder + (j+1)*h)
                    _bar(draw, middle + i*w, shoulder - (j+1)*h, middle + (i+1)*w, shoulder - j*h)
    elif pattern == "band":
        _bar(draw, 0, shoulder + length * .25, edge, shoulder + length * .50)
    elif pattern == "yoke":
        _bar(draw, 0, shoulder - length * .21, edge, shoulder + length * .21)
    elif pattern == "cross":
        _bar(draw, middle - width * .075, shoulder, middle + width * .075, edge)
        _bar(draw, 0, shoulder + length * .25, edge, shoulder + length * .37)
    elif pattern == "hoops":
        # The shoulders are in the body colour; every other hoop from there, down the front and up the back.
        hoop = length / HOOPS
        for n in range(1, int(edge / hoop) + 2, 2):
            _bar(draw, 0, shoulder + n * hoop, edge, shoulder + (n + 1) * hoop)
            _bar(draw, 0, shoulder - (n + 1) * hoop, edge, shoulder - n * hoop)
    elif pattern == "halves":
        if side > 0:
            _bar(draw, middle, 0, edge, edge)
        else:
            _bar(draw, 0, 0, middle, edge)
    elif pattern == "sash":
        # From one shoulder to the other hip, and the same down the back.
        top, foot, half = side * 0.30 * width, -side * 0.40 * width, 0.14 * width
        beyond = 1.3  # past the lower edge, so that the hem carries it too
        end = top + (foot - top) * beyond
        for way in (1, -1):
            y = shoulder + way * length * beyond
            draw.polygon([(middle + top - half, shoulder), (middle + top + half, shoulder), (middle + end + half, y), (middle + end - half, y)], fill=255)
    elif pattern == "chevron":
        # A V on the chest, its point down. The back has none.
        point, rise, thick = 0.44 * length, 0.30 * length, 0.11 * length
        reach = 0.8 * width
        lift = rise * reach / (0.5 * width)
        for way in (1, -1):
            x = middle + way * reach
            draw.polygon([(middle, shoulder + point), (x, shoulder + point - lift), (x, shoulder + point - lift + thick), (middle, shoulder + point + thick)], fill=255)
        draw.rectangle([0, 0, edge, round(shoulder) - 1], fill=0)
    else:  # a Design refuses any other name before it gets here
        raise ValueError(pattern)
    return image.reduce(_OVER)


def sleeve_mask(pattern: str, geometry: Geometry, size: int) -> Image.Image | None:
    """Where the second colour goes on sleeves in the body colour. Only hoops carry on round the sleeves."""
    if pattern != "hoops":
        return None
    image, draw, edge = _sheet(size)
    middle = geometry.centre * edge
    hoop = geometry.length / HOOPS * edge
    for n in range(1, int(edge / hoop) + 2, 2):
        _bar(draw, middle + n * hoop, 0, middle + (n + 1) * hoop, edge)
        _bar(draw, middle - (n + 1) * hoop, 0, middle - n * hoop, edge)
    return image.reduce(_OVER)
