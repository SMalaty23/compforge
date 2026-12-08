"""Sponsors: their logos painted into the shirt's own texture (Samer, 6 Dec 2026: "Painted into the jersey").

A sponsor is on the front, the back or one of the sleeves. Where on that part, and how large,
the kit says (`width`, `at`); the defaults are the engine's (`KIT_SPONSOR_DEFAULTS` in
packages/engine/src/kits.ts) and are Claude's numbers, to be set against the picture of the
real kit. How the texture lies is read off the region map Samer approved:

* the front is below the shoulder line, upright; a logo there is upright;
* the back is above the shoulder line, upside down, so that a logo there is turned half round
  and reads the right way seen from behind (the shirt mock turns the back round the same way);
* a sleeve lies on its side, the armhole towards the middle and the cuff at the outer edge, the
  shoulder line along it. A logo there is turned a quarter round so that its top points to the
  shoulder, and sits on the shoulder line, which is the outside of the arm.

How the game shows the back and the sleeves is not known until a painted kit is looked at in
the game (CLAUDE.md section 12, item 37).

A logo is painted onto the design's flat colours before the sample's shading is laid over, so
it has the same seams and weave as the cloth under it, and it is cut to its part: it never runs
on to a collar, a cuff or the part beside it.
"""

from __future__ import annotations

from dataclasses import dataclass

from PIL import Image, ImageChops

from .design import Rgb
from .regions import bounds, region_mask

#: Where a sponsor can be. The sleeves are named as the texture lies, not as the shirt is worn.
PLACES = ("front", "back", "sleeve_left", "sleeve_right")
#: The narrowest a logo can be, as a share of its part.
MIN_WIDTH = 0.05
#: Where a sponsor is and how wide when the kit does not say: the engine's KIT_SPONSOR_DEFAULTS.
DEFAULTS = {"front": (0.5, 0.4), "back": (0.45, 0.78), "sleeve_left": (0.3, 0.5), "sleeve_right": (0.3, 0.5)}


@dataclass(frozen=True)
class Sponsor:
    """A sponsor's logo where it goes on a shirt."""

    picture: Image.Image
    on: str
    width: float  # a share of the part: front and back from side to side, a sleeve round the arm
    at: float  # how far its middle is from the shoulder (a sleeve: from the armhole), 0 to 1
    color: Rgb | None = None  # the whole logo in this colour; None keeps its own colours


def scaled_logo(picture: Image.Image, width: int, color: Rgb | None) -> Image.Image:
    """The logo's visible part, `width` pixels wide, in one colour when one is given."""
    rgba = picture.convert("RGBA")
    box = rgba.getchannel("A").getbbox()
    if box is not None:
        rgba = rgba.crop(box)
    if color is not None:
        one = Image.new("RGBA", rgba.size, (*color, 0))
        one.putalpha(rgba.getchannel("A"))
        rgba = one
    height = max(1, round(rgba.size[1] * width / rgba.size[0]))
    return rgba.convert("RGBa").resize((max(1, width), height), Image.Resampling.LANCZOS).convert("RGBA")


def place(regions: Image.Image, size: int, shoulder: float, sponsor: Sponsor) -> tuple[Image.Image, tuple[int, int], Image.Image]:
    """The logo as it is painted, where its top left corner goes, and the mask of the part it is cut to; all at `size`."""
    scale = size / regions.size[0]
    line = shoulder * size
    if sponsor.on in ("front", "back"):
        front = [v * scale for v in bounds(regions, ["front"])]
        across = front[2] - front[0]
        middle = (front[0] + front[2]) / 2
        logo = scaled_logo(sponsor.picture, round(sponsor.width * across), sponsor.color)
        if sponsor.on == "front":
            y = line + sponsor.at * (front[3] - line)
        else:
            back = [v * scale for v in bounds(regions, ["back"])]
            y = line - sponsor.at * (line - back[1])
            logo = logo.transpose(Image.Transpose.ROTATE_180)
        centre = (middle, y)
    else:
        sleeve = [v * scale for v in bounds(regions, [sponsor.on])]
        round_arm = sleeve[3] - sleeve[1]
        length = sleeve[2] - sleeve[0]
        logo = scaled_logo(sponsor.picture, round(sponsor.width * round_arm), sponsor.color)
        if sponsor.on == "sleeve_left":
            # The armhole is on the right of the left sleeve: the logo's top points there.
            logo = logo.transpose(Image.Transpose.ROTATE_270)
            x = sleeve[2] - sponsor.at * length
        else:
            logo = logo.transpose(Image.Transpose.ROTATE_90)
            x = sleeve[0] + sponsor.at * length
        centre = (x, line)
    corner = (round(centre[0] - logo.size[0] / 2), round(centre[1] - logo.size[1] / 2))
    part = region_mask(regions, [sponsor.on]).resize((size, size), Image.Resampling.BILINEAR)
    return logo, corner, part


def print_on(flat: Image.Image, regions: Image.Image, shoulder: float, sponsors: tuple[Sponsor, ...] | list[Sponsor]) -> Image.Image:
    """The design's flat colours with the sponsors' logos on them, each cut to its part."""
    if not sponsors:
        return flat
    size = flat.size[0]
    out = flat.convert("RGBA")
    for sponsor in sponsors:
        logo, corner, part = place(regions, size, shoulder, sponsor)
        layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        layer.paste(logo, corner)
        alpha = Image.new("L", (size, size), 0)
        alpha.paste(logo.getchannel("A"), corner)
        layer.putalpha(ImageChops.multiply(alpha, part))
        out = Image.alpha_composite(out, layer)
    return out.convert("RGB")
