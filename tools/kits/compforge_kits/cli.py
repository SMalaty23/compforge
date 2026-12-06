"""The kit maker's command line. Start it with `python tools/kits/kits.py` (or `npm run kits --`).

    kits.py regions                 work out where the parts of the shirt lie in the sample kit's
                                    texture, and write a picture of it to look at (data/kits)
    kits.py paint <export>          paint every kit an export asks for (its kits.json) into the
                                    export's kits folder, a folder per team
    kits.py preview <designs.json>  paint designs small, each as the flat texture and as a shirt,
                                    for the app to show

Nothing here reaches the network. The sample kit set is read and never changed.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

from .check import LEGEND, render_check
from .design import design_from_json
from .kitset import kit_folder, write_kit
from .manifest import KITS_DIR, MANIFEST_NAME, SLOT_NAMES, KitOrder, read_manifest
from .mock import shirt_views
from .paint import Painter, save_png
from .regions import SAMPLE_LAYOUT, build_regions, seam_mask, shares
from .sample import KIT_FILES, KitError, file_name, find_sample

REPO = Path(__file__).resolve().parents[3]

_KEY = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def default_sample() -> Path:
    """The sample kit set FET exported: reference/kits in the repository."""
    return REPO / "reference" / "kits"


def default_out() -> Path:
    """Where the tool keeps what it makes for looking at: data/kits in the repository."""
    return REPO / "data" / "kits"


def _utf8_output() -> None:
    # A Windows terminal is often not UTF-8, and club names are full of letters it lacks.
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="kits.py", description="CompForge: kit textures painted from a club's colours.")
    parser.add_argument("--sample", type=Path, default=None, help="the sample kit set FET exported (default: reference/kits)")
    commands = parser.add_subparsers(dest="command", required=True)
    regions = commands.add_parser("regions", help="work out where the parts of the shirt lie in the sample's texture")
    regions.add_argument("--out", type=Path, default=None, help="where the pictures go (default: data/kits)")
    paint = commands.add_parser("paint", help="paint every kit an export asks for")
    paint.add_argument("export", type=Path, help=f"an export's folder, or its {MANIFEST_NAME}")
    paint.add_argument("--out", type=Path, default=None, help=f"where the kits go (default: {KITS_DIR}/ next to {MANIFEST_NAME})")
    paint.add_argument("--again", action="store_true", help="paint kits again that are there already")
    preview = commands.add_parser("preview", help="paint designs small, for the app to show")
    preview.add_argument("designs", type=Path, help='a JSON file: {"designs": [{"key": "...", "pattern": ..., "colors": ...}]}')
    preview.add_argument("--out", type=Path, required=True, help="where the pictures go: <key>-flat.png and <key>-shirt.png")
    preview.add_argument("--size", type=int, default=512, help="the edge of the flat picture (default: 512)")
    return parser


def _regions(sample_dir: Path, out: Path) -> int:
    sample = find_sample(sample_dir)
    normal, taa = sample.open("jersey", "normal"), sample.open("jersey", "taa")
    regions = build_regions(normal, taa, SAMPLE_LAYOUT)
    out.mkdir(parents=True, exist_ok=True)
    regions.save(out / "regions.png")
    render_check(regions, seam_mask(normal, SAMPLE_LAYOUT.seam)).save(out / "regions-check.png")
    part = shares(regions)
    print(f"The region map of kit {sample.kit} ({regions.size[0]}x{regions.size[1]}):")
    for name, label, use in LEGEND:
        print(f"  {label:30} {part[name] * 100:5.1f}%   {use}")
    print(f"Written: {out / 'regions.png'}")
    print(f"To look at: {out / 'regions-check.png'}")
    return 0


def _paint(sample_dir: Path, export: Path, out: Path | None, again: bool) -> int:
    manifest_path = export / MANIFEST_NAME if export.is_dir() else export
    if not manifest_path.is_file():
        raise KitError(f"There is no {MANIFEST_NAME} at {manifest_path}. An export has one when its project paints kits.")
    manifest = read_manifest(manifest_path)
    target = out if out is not None else manifest_path.parent / KITS_DIR
    if len(manifest.kits) == 0:
        print(f"{manifest_path} asks for no kits. Nothing to paint.")
        return 0
    sample = find_sample(sample_dir)
    if manifest.sample is not None and manifest.sample != sample.kit:
        raise KitError(f"These kits were made for the sample kit {manifest.sample}, and {sample.folder} holds kit {sample.kit}. Their rows in teamkits and these textures would not agree.")
    painter = Painter(sample)
    teams: dict[int, list[KitOrder]] = {}
    for order in manifest.kits:
        teams.setdefault(order.kit.team, []).append(order)
    if not again:
        # Before anything is written: an export is painted whole or not at all.
        for order in manifest.kits:
            folder = kit_folder(target, order.kit)
            there = [name for name in (file_name(part, order.kit, texture_map) for part, texture_map in KIT_FILES) if (folder / name).exists()]
            if there:
                raise KitError(f"{order.label} is painted already: {folder / there[0]} is there. Nothing is written over; say --again to paint the kits again.")
    written = 0
    for team, orders in teams.items():
        for order in orders:
            written += len(write_kit(painter, order.kit, order.design, target, again=again))
        name = orders[0].name or f"team {team}"
        slots = ", ".join(SLOT_NAMES.get(order.kit.slot, f"kit {order.kit.slot}") for order in orders)
        print(f"  {team}  {name}: {slots}")
    print(f"Painted {len(manifest.kits)} kit{'' if len(manifest.kits) == 1 else 's'} of {len(teams)} team{'' if len(teams) == 1 else 's'} into {target} ({written} files).")
    print("Shirts only: shorts and socks need a sample set of their own, and crest and maker's logo are blank.")
    return 0


def _preview(sample_dir: Path, designs_file: Path, out: Path, size: int) -> int:
    try:
        data: Any = json.loads(designs_file.read_text(encoding="utf-8"))
    except OSError as error:
        raise KitError(f"{designs_file} cannot be read: {error.strerror or error}.") from error
    except ValueError as error:
        raise KitError(f"{designs_file} is not JSON: {error}.") from error
    listed = data.get("designs") if isinstance(data, dict) else None
    if not isinstance(listed, list):
        raise KitError(f"{designs_file} names no designs: \"designs\" should be a list.")
    if not 64 <= size <= 2048:
        raise KitError(f"A picture to look at is 64 to 2048 pixels wide, not {size}.")
    wanted = []
    for index, entry in enumerate(listed):
        key = entry.get("key") if isinstance(entry, dict) else None
        if not isinstance(key, str) or _KEY.match(key) is None:
            raise KitError(f"Design {index + 1} needs a \"key\" of letters, digits, - and _ to name its pictures by.")
        wanted.append((key, design_from_json(entry, f"Design {index + 1}")))
    if len(wanted) == 0:
        print("No designs to paint.")
        return 0
    painter = Painter(find_sample(sample_dir), size=size)
    out.mkdir(parents=True, exist_ok=True)
    for key, design in wanted:
        texture = painter.paint(design)
        save_png(texture, out / f"{key}-flat.png")
        save_png(shirt_views(painter, texture), out / f"{key}-shirt.png")
    print(f"Painted {len(wanted)} design{'' if len(wanted) == 1 else 's'} into {out}.")
    return 0


def main(argv: list[str] | None = None) -> int:
    _utf8_output()
    args = _parser().parse_args(argv)
    sample_dir = args.sample if args.sample is not None else default_sample()
    try:
        if args.command == "regions":
            return _regions(sample_dir, args.out if args.out is not None else default_out())
        if args.command == "paint":
            return _paint(sample_dir, args.export, args.out, args.again)
        if args.command == "preview":
            return _preview(sample_dir, args.designs, args.out, args.size)
    except KitError as error:
        print(f"kits: {error}", file=sys.stderr)
        return 1
    return 2
