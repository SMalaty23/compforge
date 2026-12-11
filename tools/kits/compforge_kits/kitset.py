"""A real kit's whole set of files (CLAUDE.md section 10, KITS.md).

The shirt's colour map is painted, with the sponsors' logos in it. The crest and the maker's
logo are made from the club's and the maker's pictures (badge.py). The maps that say how the
cloth is sewn and woven, and the badges' `coeff` maps, are the sample's, byte for byte, under
the new kit's name: the kit's row in teamkits is the sample kit's row too, so row and textures
agree. A kit without its crest or its maker's logo is not written at all: Samer's rule is that
a kit looks like the real one or is not made.
"""

from __future__ import annotations

import re
import shutil
from collections.abc import Sequence
from pathlib import Path

from .badge import Badge
from .design import Design
from .minikit import mini_name, minikit
from .paint import Painter, save_png
from .sample import KIT_FILES, KitError, KitRef, file_name
from .sponsors import Sponsor

#: The two parts a kit makes from pictures, besides the shirt.
BADGES = ("crest", "brand_jersey")


def kit_folder(out: Path, kit: KitRef, name: str = "") -> Path:
    """Where a kit's files go: a folder for each team (Samer, 6 Dec 2026)."""
    # A manifest comes from the user. A team name must always remain a single Windows path component.
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name).strip(" .")[:90].rstrip(" .")
    if safe and safe.split(".")[0].upper() in {"CON", "PRN", "AUX", "NUL", *(f"{p}{i}" for p in ("COM", "LPT") for i in range(1, 10))}:
        safe = "_" + safe
    return out / f"{safe.lower() or 'team'}_{kit.team}"


def texture_path(folder: Path, kit: KitRef, part: str, texture_map: str) -> Path:
    """Group material, badge and weave maps with the garment they belong to."""
    slot = {0: "home", 1: "away", 2: "goalie_home", 3: "third", 4: "fourth"}.get(kit.slot, "kit")
    garment = "shorts" if part.endswith("shorts") else "socks" if part.endswith("socks") else "jersey"
    return folder / f"{slot}_{kit.slot}_{kit.year}" / garment / file_name(part, kit, texture_map)


def write_kit(
    painter: Painter,
    kit: KitRef,
    design: Design,
    out: Path,
    *,
    name: str = "",
    crest: Badge,
    maker: Badge,
    sponsors: Sequence[Sponsor] = (),
    again: bool = False,
) -> list[Path]:
    """Every file of one kit, into the team's folder under `out`. Nothing that is there is written over unless `again`."""
    sample = painter.sample
    with sample.open("jersey", "color") as stock:
        if painter.size != stock.size[0]:
            raise KitError(f"A kit is written at the sample's own size ({stock.size[0]}), not at {painter.size}.")
    folder = kit_folder(out, kit, name)
    mini = folder / mini_name(kit)
    targets = [(part, texture_map, texture_path(folder, kit, part, texture_map)) for part, texture_map in KIT_FILES]
    if not again:
        there = [target.name for _, _, target in targets if target.exists()]
        if mini.exists():
            there.append(mini.name)
        if there:
            raise KitError(f"{folder} already holds {there[0]}{'' if len(there) == 1 else f' and {len(there) - 1} more of this kit'}. Nothing is written over; say --again to paint it again.")
    badges = {"crest": crest, "brand_jersey": maker}
    targets[0][2].parent.mkdir(parents=True, exist_ok=True)
    for part, texture_map, target in targets:
        if part == "jersey" and texture_map == "color":
            texture = painter.paint(design, sponsors)
            save_png(texture, target)
            save_png(minikit(painter, texture, crest.color, maker.color), mini)
        elif part in BADGES and texture_map == "color":
            save_png(badges[part].color, target)
        elif part in BADGES and texture_map == "normal":
            save_png(badges[part].normal, target)
        else:
            shutil.copyfile(sample.path(part, texture_map), target)
    return [target for _, _, target in targets] + [mini]
