"""The kit maker's command line. Start it with `python tools/kits/kits.py` (or `npm run kits --`).

    kits.py regions    work out where the parts of the shirt lie in the sample kit's texture,
                       and write a picture of it to look at (data/kits/regions-check.png)

Nothing here reaches the network. The sample kit set is read and never changed.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .check import LEGEND, render_check
from .regions import SAMPLE_LAYOUT, build_regions, seam_mask, shares
from .sample import KitError, find_sample

REPO = Path(__file__).resolve().parents[3]


def default_sample() -> Path:
    """The sample kit set FET exported: reference/kits in the repository."""
    return REPO / "reference" / "kits"


def default_out() -> Path:
    """Where the tool keeps what it makes for looking at: data/kits in the repository."""
    return REPO / "data" / "kits"


def _utf8_output() -> None:
    # A Windows terminal is often not UTF-8.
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


def main(argv: list[str] | None = None) -> int:
    _utf8_output()
    args = _parser().parse_args(argv)
    sample_dir = args.sample if args.sample is not None else default_sample()
    try:
        if args.command == "regions":
            return _regions(sample_dir, args.out if args.out is not None else default_out())
    except KitError as error:
        print(f"kits: {error}", file=sys.stderr)
        return 1
    return 2
