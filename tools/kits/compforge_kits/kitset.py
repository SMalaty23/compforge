"""A painted kit's whole set of files (CLAUDE.md section 10).

Only the shirt's colour map is painted. The maps that say how the cloth is sewn and woven are
the sample's, byte for byte, under the new kit's name: the kit's row in teamkits is the sample
kit's row too, so row and textures agree. The chest badge and the maker's logo are Samer's to
supply; until he does, a painted kit carries blank ones.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from PIL import Image

from .design import Design
from .paint import Painter, save_png
from .sample import KIT_FILES, KitError, KitRef, file_name

#: The parts a painted kit carries blank.
BADGES = ("crest", "brand_jersey")


def blank_badge(image: Image.Image, texture_map: str) -> Image.Image:
    """A badge's map with nothing on it.

    Every pixel is the map's own most common one, which is what the sample has wherever its badge
    is not. For the colour map that is taken among the pixels that are fully see-through, so the
    blank badge is see-through everywhere and the shirt shows none.
    """
    rgba = image.convert("RGBA")
    counted = rgba.getcolors(rgba.size[0] * rgba.size[1]) or []
    if texture_map == "color":
        clear = [(count, pixel) for count, pixel in counted if pixel[3] == 0]
        pixel = max(clear)[1] if clear else (0, 0, 0, 0)
    else:
        pixel = max(counted)[1]
    return Image.new("RGBA", rgba.size, pixel)


def kit_folder(out: Path, kit: KitRef) -> Path:
    """Where a kit's files go: a folder for each team (Samer, 6 Dec 2026)."""
    return out / str(kit.team)


def write_kit(painter: Painter, kit: KitRef, design: Design, out: Path, again: bool = False) -> list[Path]:
    """Every file of one kit, into the team's folder under `out`. Nothing that is there is written over unless `again`."""
    sample = painter.sample
    with sample.open("jersey", "color") as stock:
        if painter.size != stock.size[0]:
            raise KitError(f"A kit is written at the sample's own size ({stock.size[0]}), not at {painter.size}.")
    folder = kit_folder(out, kit)
    targets = [(part, texture_map, folder / file_name(part, kit, texture_map)) for part, texture_map in KIT_FILES]
    if not again:
        there = [target.name for _, _, target in targets if target.exists()]
        if there:
            raise KitError(f"{folder} already holds {there[0]}{'' if len(there) == 1 else f' and {len(there) - 1} more of this kit'}. Nothing is written over; say --again to paint it again.")
    folder.mkdir(parents=True, exist_ok=True)
    for part, texture_map, target in targets:
        if part == "jersey" and texture_map == "color":
            save_png(painter.paint(design), target)
        elif part in BADGES:
            save_png(blank_badge(sample.open(part, texture_map), texture_map), target)
        else:
            shutil.copyfile(sample.path(part, texture_map), target)
    return [target for _, _, target in targets]
