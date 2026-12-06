"""A picture of a region map to look at: every part in a colour of its own, with its name.

Samer approves the split by eye before a kit is painted from it (CLAUDE.md section 10), so
the picture says in words what each part is taken to be and what a painted kit does with it.
"""

from __future__ import annotations

from PIL import Image, ImageDraw, ImageFont

from .regions import REGION_COLORS, REGION_ID, REGIONS, region_mask, shares

#: What the picture says about each part: its name, and what a painted kit does with it.
LEGEND: tuple[tuple[str, str, str], ...] = (
    ("front", "Front", "body colour and the pattern"),
    ("back", "Back", "body colour and the pattern"),
    ("sleeve_left", "Sleeve, left in the picture", "body colour, or the second"),
    ("sleeve_right", "Sleeve, right in the picture", "body colour, or the second"),
    ("panel_left", "Side panel", "body colour, or the second"),
    ("panel_right", "Side panel", "body colour, or the second"),
    ("hem", "Hem", "as the body"),
    ("cuffs", "Cuffs", "trim colour"),
    ("collar", "Collar", "trim colour"),
    ("strips", "Two strips", "trim colour, as on the sample"),
    ("label", "Hem label", "kept as the sample has it"),
    ("patches", "Three patches of fabric", "body colour"),
    ("outside", "No cloth", "body colour, as on the sample"),
)

#: The names written onto the map itself, for the parts that are in one piece and large enough.
_ON_MAP = (("front", "FRONT"), ("back", "BACK"), ("sleeve_left", "SLEEVE"), ("sleeve_right", "SLEEVE"), ("panel_left", "SIDE"), ("panel_right", "SIDE"), ("collar", "COLLAR"))

_GROUND = (13, 22, 18)
_INK = (232, 239, 233)
_MUTED = (150, 168, 158)


def _font(size: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    try:
        return ImageFont.load_default(size)
    except TypeError:  # an older Pillow has one size only
        return ImageFont.load_default()


def render_check(regions: Image.Image, seams: Image.Image | None = None, width: int = 1024) -> Image.Image:
    """The region map `width` pixels wide with a legend beside it. `seams` draws the sample's seams over it."""
    scale = width / regions.size[0]
    height = round(regions.size[1] * scale)
    flat = regions.convert("RGB")
    if seams is not None:
        flat = Image.composite(Image.new("RGB", flat.size, (0, 0, 0)), flat, seams.point([value // 3 for value in range(256)]))
    shown = flat.resize((width, height), Image.Resampling.BILINEAR if scale < 1 else Image.Resampling.NEAREST)

    panel = max(420, round(width * 0.42))
    picture = Image.new("RGB", (width + panel, height), _GROUND)
    picture.paste(shown, (0, 0))
    draw = ImageDraw.Draw(picture)

    on_map = _font(max(12, round(width / 44)))
    for name, text in _ON_MAP:
        box = region_mask(regions, [name]).getbbox()
        if box is None:
            continue
        x, y = (box[0] + box[2]) / 2 * scale, (box[1] + box[3]) / 2 * scale
        if name == "front":
            y += (box[3] - box[1]) * scale * 0.12  # clear of the collar
        if name == "back":
            y -= (box[3] - box[1]) * scale * 0.12
        draw.text((x, y), text, font=on_map, fill=(10, 16, 13), anchor="mm")

    title, body, small = _font(max(18, round(width / 36))), _font(max(13, round(width / 60))), _font(max(11, round(width / 72)))
    left = width + 28
    draw.text((left, 26), "Region map of the jersey", font=title, fill=_INK)
    draw.text((left, 26 + title.size * 1.5 if hasattr(title, "size") else 60), "Each part, and what a painted kit does with it", font=small, fill=_MUTED)
    part = shares(regions)
    top = 26 + (title.size * 3.2 if hasattr(title, "size") else 96)
    step = (height - top - 20) / len(LEGEND)
    chip = min(26, step * 0.5)
    for row, (name, label, use) in enumerate(LEGEND):
        y = top + row * step
        draw.rectangle([left, y, left + chip, y + chip], fill=REGION_COLORS[REGION_ID[name]], outline=_MUTED)
        draw.text((left + chip + 14, y - 3), label, font=body, fill=_INK)
        draw.text((left + chip + 14, y - 3 + (body.size * 1.35 if hasattr(body, "size") else 18)), f"{use}  ·  {part[name] * 100:.1f}% of the texture", font=small, fill=_MUTED)
    return picture


__all__ = ["LEGEND", "REGIONS", "render_check"]
