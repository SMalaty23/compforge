"""The kit maker's command line. Start it with `python tools/kits/kits.py` (or `npm run kits --`).

    kits.py regions                 work out where the parts of the shirt lie in the sample kit's
                                    texture, and write a picture of it to look at (data/kits)
    kits.py paint <export>          paint every kit an export asks for (its kits.json) into the
                                    export's kits folder, a folder per team, with the crests,
                                    makers' logos and sponsors of the kit library; and write the
                                    crest of every club its crests.json lists into its crests
                                    folder as l<team id>.png
    kits.py preview <designs.json>  paint designs small, each as the flat texture and as a shirt,
                                    for the app to show
    kits.py colors <picture>        the main colours of a picture of a real kit, as JSON, for the
                                    app to offer (no colour of a kit is made up)
    kits.py check <kind> <picture>  whether the kit maker takes a picture as a piece of the kit
                                    library (reference, crest, maker or sponsor), as JSON: what
                                    the Kits screen asks before a picture it is given goes in
    kits.py clear <picture> <out>   a crest on one plain colour (a national team's badge on white,
                                    say) with that colour around it made see-through, as a PNG;
                                    what the Kits screen puts in when a crest from Wikipedia has
                                    no see-through background

Nothing here reaches the network. The sample kit set and the kit library are read and never
changed.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

from PIL import Image

from .badge import Badge, badge_check, blank_badge, game_crest, make_badge
from .check import LEGEND, render_check
from .clear import clear_background, inside_warning
from .colors import COUNT, main_colors
from .design import Rgb, design_from_json, format_color, parse_color
from .kitset import kit_folder, texture_path, write_kit
from .crests import CREST_FILE, CRESTS_DIR, CRESTS_NAME, CrestList, CrestOrder, crest_name, read_crests
from .library import KINDS, club_folder, library_file, open_picture
from .manifest import KITS_DIR, MANIFEST_NAME, SLOT_NAMES, KitOrder, SponsorOrder, place_from_json, read_manifest, sponsors_from_json
from .mock import shirt_views, with_badges
from .paint import Painter, save_png
from .minikit import mini_name
from .lower import LOWER_FILES, LowerSet
from .regions import SAMPLE_LAYOUT, build_regions, seam_mask, shares
from .sample import KIT_FILES, KitError, SampleSet, find_sample
from .sponsors import Sponsor

REPO = Path(__file__).resolve().parents[3]

_KEY = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def default_sample() -> Path:
    """The sample kit set FET exported: reference/kits in the repository."""
    return REPO / "reference" / "kits"


def default_out() -> Path:
    """Where the tool keeps what it makes for looking at: data/kits in the repository."""
    return REPO / "data" / "kits"


def default_library() -> Path:
    """The kit library: the crests, makers' logos, sponsors' logos and pictures of real kits (data/kits/library)."""
    return REPO / "data" / "kits" / "library"


class Pieces:
    """The pictures of the kit library, each read once, and the badges made from them."""

    def __init__(self, library: Path, sample: SampleSet) -> None:
        self.library = library
        self.sample = sample
        self._pictures: dict[str, Image.Image] = {}
        self._badges: dict[tuple[str, str, Rgb | None], Badge] = {}
        self.warnings: list[str] = []

    def picture(self, place: str, kind: str, what: str) -> Image.Image:
        if place not in self._pictures:
            self._pictures[place] = open_picture(library_file(self.library, place, kind, what), what)
        return self._pictures[place]

    def badge(self, place: str, part: str, what: str, color: Rgb | None = None) -> Badge:
        key = (place, part, color)
        if key not in self._badges:
            badge = make_badge(self.picture(place, "crest" if part == "crest" else "maker", what), self.sample, part, what, color)
            self._badges[key] = badge
            self.warnings.extend(badge.warnings)
        return self._badges[key]

    def sponsors(self, listed: tuple[SponsorOrder, ...], what: str) -> list[Sponsor]:
        return [
            Sponsor(self.picture(s.logo, "sponsor", f"{what}: the logo of sponsor {i + 1}"), s.on, s.width, s.at, s.color)
            for i, s in enumerate(listed)
        ]


def _utf8_output() -> None:
    # A Windows terminal is often not UTF-8, and club names are full of letters it lacks.
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="kits.py", description="CompForge: kit textures painted from a club's colours.")
    parser.add_argument("--sample", type=Path, default=None, help="the sample kit set FET exported (default: reference/kits)")
    parser.add_argument("--library", type=Path, default=None, help="the kit library: crests, makers' and sponsors' logos (default: data/kits/library)")
    commands = parser.add_subparsers(dest="command", required=True)
    regions = commands.add_parser("regions", help="work out where the parts of the shirt lie in the sample's texture")
    regions.add_argument("--out", type=Path, default=None, help="where the pictures go (default: data/kits)")
    paint = commands.add_parser("paint", help="paint every kit an export asks for, and write its clubs' crests")
    paint.add_argument("export", type=Path, help=f"an export's folder, or its {MANIFEST_NAME} or its {CRESTS_NAME}")
    paint.add_argument("--out", type=Path, default=None, help=f"where the kits go (default: {KITS_DIR}/ next to {MANIFEST_NAME})")
    paint.add_argument("--again", action="store_true", help="paint kits again that are there already")
    preview = commands.add_parser("preview", help="paint designs small, for the app to show")
    preview.add_argument("designs", type=Path, help='a JSON file: {"designs": [{"key": "...", "pattern": ..., "colors": ..., and crest, maker and sponsors when it has them}]}')
    preview.add_argument("--out", type=Path, required=True, help="where the pictures go: <key>-flat.png and <key>-shirt.png")
    preview.add_argument("--size", type=int, default=512, help="the edge of the flat picture (default: 512)")
    colors = commands.add_parser("colors", help="the main colours of a picture of a real kit")
    colors.add_argument("picture", type=Path, help="a picture of a kit: png, jpg or webp")
    colors.add_argument("--count", type=int, default=COUNT, help=f"how many colours at most (default: {COUNT})")
    check = commands.add_parser("check", help="whether the kit maker takes a picture as a piece of the kit library")
    check.add_argument("kind", choices=sorted(KINDS), help="what the picture is to be: reference (a picture of a real kit), crest, maker or sponsor")
    check.add_argument("picture", type=Path, help="the picture")
    clear = commands.add_parser("clear", help="a crest on one plain colour, with that colour around it made see-through")
    clear.add_argument("picture", type=Path, help="the crest: png, jpg or webp, with no see-through background")
    clear.add_argument("out", type=Path, help="where the crest with its background cleared goes, as a PNG")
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


def _lists(export: Path) -> tuple[Path | None, Path | None]:
    """The lists an export asks the kit maker for: kits.json and crests.json in its folder, or the one list given."""
    if export.is_dir():
        kits, crests = export / MANIFEST_NAME, export / CRESTS_NAME
        return (kits if kits.is_file() else None, crests if crests.is_file() else None)
    if export.name == CRESTS_NAME:
        return (None, export if export.is_file() else None)
    return (export if export.is_file() else None, None)


def _crests(library: Path, listed: CrestList, target: Path, again: bool) -> tuple[list[tuple[CrestOrder, Image.Image]], list[CrestOrder], list[str], list[str]]:
    """The crests to write, the clubs with no crest.png in the library, what stops it, and what to look at.
    Every crest is made before anything is written."""
    made: list[tuple[CrestOrder, Image.Image]] = []
    without: list[CrestOrder] = []
    problems: list[str] = []
    warnings: list[str] = []
    for club in listed.clubs:
        folder = club_folder(library, club.team)
        if folder is None or not (folder / CREST_FILE).is_file():
            without.append(club)
            continue
        what = f"{club.label}: the crest"
        try:
            image, warning = game_crest(open_picture(folder / CREST_FILE, what), listed.edge, what)
        except KitError as error:
            problems.append(str(error))
            continue
        if not again and (target / crest_name(club.team)).exists():
            problems.append(f"{club.label}: its crest is written already: {target / crest_name(club.team)} is there. Nothing is written over; say --again to write the crests again.")
            continue
        made.append((club, image))
        if warning is not None:
            warnings.append(warning)
    return made, without, problems, warnings


def _paint(sample_dir: Path, library: Path, export: Path, out: Path | None, again: bool) -> int:
    manifest_path, crests_path = _lists(export)
    if manifest_path is None and crests_path is None:
        raise KitError(
            f"There is no {MANIFEST_NAME} or {CRESTS_NAME} at {export}. An export has {MANIFEST_NAME} when its project paints kits, "
            f"and {CRESTS_NAME} when it makes clubs."
        )
    # The clubs' crests (crests.json): made before anything is written, kits or crests.
    crests_target = crests_path.parent / CRESTS_DIR if crests_path is not None else None
    crests: list[tuple[CrestOrder, Image.Image]] = []
    without: list[CrestOrder] = []
    crest_warnings: list[str] = []
    if crests_path is not None and crests_target is not None:
        crests, without, crest_problems, crest_warnings = _crests(library, read_crests(crests_path), crests_target, again)
        if crest_problems:
            shown = "\n  ".join(crest_problems[:12])
            more = f"\n  ... and {len(crest_problems) - 12} more" if len(crest_problems) > 12 else ""
            raise KitError(f"Nothing was painted: {len(crest_problems)} crest{'' if len(crest_problems) == 1 else 's'} cannot be written from the kit library ({library}):\n  {shown}{more}")

    def write_crests() -> None:
        if crests_path is None or crests_target is None:
            return
        for club, image in crests:
            save_png(image, crests_target / crest_name(club.team))
        if crests:
            names = ", ".join(crest_name(club.team) for club, _image in crests[:3]) + (", ..." if len(crests) > 3 else "")
            edge = crests[0][1].size[0]
            print(f"Wrote the crests of {len(crests)} club{'' if len(crests) == 1 else 's'} into {crests_target} ({names}), {edge}x{edge} on a see-through ground, for FET.")
        if without:
            print(f"No {CREST_FILE} in the kit library ({library}) for: {', '.join(club.label for club in without)}.")
        for warning in crest_warnings:
            print(f"Look at this: {warning}")

    if manifest_path is None:
        write_crests()
        return 0
    manifest = read_manifest(manifest_path)
    # A separate shirt sample (for example a test fixture) must not pull in local game files.
    home = REPO / "kit_0" / "home_0_0"
    lower = LowerSet.load(home) if sample_dir.resolve() == default_sample().resolve() and home.parent.exists() else None
    files = KIT_FILES + LOWER_FILES if lower else KIT_FILES
    target = out if out is not None else manifest_path.parent / KITS_DIR
    if len(manifest.kits) == 0:
        print(f"{manifest_path} asks for no kits. Nothing to paint.")
        write_crests()
        return 0
    sample = find_sample(sample_dir)
    if manifest.sample is not None and manifest.sample != sample.kit:
        raise KitError(f"These kits were made for the sample kit {manifest.sample}, and {sample.folder} holds kit {sample.kit}. Their rows in teamkits and these textures would not agree.")
    # Every piece is read before anything is written: an export is painted whole or not at all.
    pieces = Pieces(library, sample)
    problems: list[str] = []
    ready: dict[KitOrder, tuple[Badge, Badge, list[Sponsor]]] = {}
    for order in manifest.kits:
        try:
            # A generated kit with no crest or no maker's logo gets a see-through one (Samer, 9 Dec 2026).
            ready[order] = (
                pieces.badge(order.crest, "crest", f"{order.label}: the crest") if order.crest is not None else blank_badge(sample, "crest"),
                pieces.badge(order.maker, "brand_jersey", f"{order.label}: the maker's logo", order.maker_color)
                if order.maker is not None else blank_badge(sample, "brand_jersey"),
                pieces.sponsors(order.sponsors, order.label),
            )
        except KitError as error:
            problems.append(str(error))
    if problems:
        shown = "\n  ".join(problems[:12])
        more = f"\n  ... and {len(problems) - 12} more" if len(problems) > 12 else ""
        raise KitError(f"Nothing was painted: {len(problems)} kit{'' if len(problems) == 1 else 's'} cannot be made from the kit library ({library}):\n  {shown}{more}")
    painter = Painter(sample)
    teams: dict[int, list[KitOrder]] = {}
    for order in manifest.kits:
        teams.setdefault(order.kit.team, []).append(order)
    names = {team: next((o.name for o in orders if o.name), "") for team, orders in teams.items()}
    if not again:
        # Before anything is written: an export is painted whole or not at all.
        for order in manifest.kits:
            folder = kit_folder(target, order.kit, names[order.kit.team])
            paths = [texture_path(folder, order.kit, part, kind) for part, kind in files]
            there = [path for path in paths if path.exists()]
            if (folder / mini_name(order.kit)).exists():
                there.append(folder / mini_name(order.kit))
            if there:
                raise KitError(f"{order.label} is painted already: {there[0]} is there. Nothing is written over; say --again to paint the kits again.")
    written = 0
    for team, orders in teams.items():
        for order in orders:
            crest, maker, sponsors = ready[order]
            written += len(write_kit(painter, order.kit, order.design, target, name=names[team], crest=crest, maker=maker, sponsors=sponsors, again=again))
            if lower:
                written += len(lower.write(kit_folder(target, order.kit, names[order.kit.team]), order.kit, order.design, crest, maker))
        name = orders[0].name or f"team {team}"
        slots = ", ".join(SLOT_NAMES.get(order.kit.slot, f"kit {order.kit.slot}") for order in orders)
        print(f"  {team}  {name}: {slots}")
    print(f"Painted {len(manifest.kits)} kit{'' if len(manifest.kits) == 1 else 's'} of {len(teams)} team{'' if len(teams) == 1 else 's'} into {target} ({written} files).")
    print("Each team folder includes a transparent shirt minikit for each slot (j<slot>_<team>_<year>.png).")
    made_up = sum(1 for order in manifest.kits if order.generated)
    if made_up > 0:
        print(f"{made_up} of them {'is a generated kit' if made_up == 1 else 'are generated kits'}: no picture of the real kit, a see-through maker's logo, and a see-through crest where the club's folder has none.")
    print("Shirts, shorts and socks written for every kit." if lower else "Shirts only: no matching kit_0 home sample is installed.")
    for warning in pieces.warnings:
        print(f"Look at this: {warning}")
    write_crests()
    return 0


def _preview_pieces(entry: dict[str, object], what: str) -> tuple[str | None, str | None, Rgb | None, tuple[SponsorOrder, ...]]:
    """The pieces a design to look at names, each of them only when it is there."""
    crest = place_from_json(entry["crest"], "crest", f"{what}: the crest") if "crest" in entry else None
    maker = entry.get("maker")
    logo: str | None = None
    color: Rgb | None = None
    if maker is not None:
        if not isinstance(maker, dict):
            raise KitError(f"{what}: \"maker\" has to be an object with its logo.")
        logo = place_from_json(maker.get("logo"), "maker", f"{what}: the maker's logo")
        color = parse_color(maker["color"], f"{what}: the colour of the maker's logo") if "color" in maker else None
    sponsors = sponsors_from_json(entry["sponsors"], what) if "sponsors" in entry else ()
    return crest, logo, color, sponsors


def _preview(sample_dir: Path, library: Path, designs_file: Path, out: Path, size: int) -> int:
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
        what = f"Design {index + 1}"
        wanted.append((key, design_from_json(entry, what), _preview_pieces(entry, what), what))
    if len(wanted) == 0:
        print("No designs to paint.")
        return 0
    sample = find_sample(sample_dir)
    painter = Painter(sample, size=size)
    pieces = Pieces(library, sample)
    # Every picture is read before anything is painted.
    loaded = []
    for key, design, (crest, logo, color, listed), what in wanted:
        loaded.append((
            key,
            design,
            pieces.picture(crest, "crest", f"{what}: the crest") if crest else None,
            pieces.picture(logo, "maker", f"{what}: the maker's logo") if logo else None,
            color,
            pieces.sponsors(listed, what),
        ))
    out.mkdir(parents=True, exist_ok=True)
    for key, design, crest_picture, logo_picture, color, sponsors in loaded:
        texture = painter.paint(design, sponsors)
        save_png(texture, out / f"{key}-flat.png")
        save_png(shirt_views(painter, with_badges(painter, texture, crest_picture, logo_picture, color)), out / f"{key}-shirt.png")
    print(f"Painted {len(wanted)} design{'' if len(wanted) == 1 else 's'} into {out}.")
    return 0


def _colors(picture: Path, count: int) -> int:
    if not 1 <= count <= 16:
        raise KitError(f"1 to 16 colours are read from a picture, not {count}.")
    found = main_colors(open_picture(picture, "The picture"), count)
    print(json.dumps({"colors": [{"color": format_color(c.color), "share": round(c.share, 4), **({"background": True} if c.background else {})} for c in found]}))
    return 0


#: How a piece of each kind is called in a sentence, and the kinds of file it can be (the library's ends: KINDS).
_CHECKED = {
    "reference": ("The picture of the kit", ("PNG", "JPEG", "WEBP")),
    "crest": ("The crest", ("PNG",)),
    "maker": ("The maker's logo", ("PNG",)),
    "sponsor": ("The sponsor's logo", ("PNG",)),
}


def _check(kind: str, picture: Path) -> int:
    """Whether the kit maker takes a picture as a piece of the kit library: refused as painting a kit with it
    would refuse it, with what looks wrong in it. Nothing is written."""
    what, formats = _CHECKED[kind]
    try:
        with Image.open(picture) as raw:
            found = raw.format
    except OSError as error:
        raise KitError(f"{what} ({picture}) cannot be read as a picture: {error}") from error
    if found not in formats:
        takes = ", ".join({"WEBP": "WebP"}.get(f, f) for f in formats)
        raise KitError(f"{what} is a {found or 'picture of a kind it does not know'} file; the kit library takes it as {takes}.")
    image = open_picture(picture, what)
    warnings: list[str] = []
    if kind in ("crest", "maker"):
        warning = badge_check(image, what)
        if warning:
            warnings.append(warning)
    elif kind == "sponsor":
        low, high = image.convert("RGBA").getchannel("A").getextrema()
        if high == 0:
            raise KitError(f"{what} is see-through everywhere: there is nothing in it to put on a shirt.")
        if low == 255:
            warnings.append(f"{what} has no see-through background, so it is painted as a box with its background in it. A PNG with a transparent background shows the logo alone.")
    print(json.dumps({"format": found, "width": image.size[0], "height": image.size[1], "warnings": warnings}))
    return 0


def _clear(picture: Path, out: Path) -> int:
    """A crest with no see-through background, on one plain colour: that colour around it made see-through
    (Samer, 9 Dec 2026), and checked as a crest of the kit library is. Written whole or not at all."""
    what = "The crest"
    cleared = clear_background(open_picture(picture, what), what)
    # What the kit maker would refuse in it now, it refuses, and what looks wrong in it is said: white inside it that went
    # too, and a rim.
    warnings = [w for w in (inside_warning(cleared, what), badge_check(cleared.image, what)) if w]
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(out.name + ".part")
    try:
        cleared.image.save(part, "PNG")
        part.replace(out)
    finally:
        part.unlink(missing_ok=True)
    color = "#" + "".join(f"{c:02x}" for c in cleared.color)
    print(json.dumps({"color": color, "share": round(cleared.share, 4), "width": cleared.image.size[0], "height": cleared.image.size[1], "warnings": warnings}))
    return 0


def main(argv: list[str] | None = None) -> int:
    _utf8_output()
    args = _parser().parse_args(argv)
    sample_dir = args.sample if args.sample is not None else default_sample()
    library = args.library if args.library is not None else default_library()
    try:
        if args.command == "regions":
            return _regions(sample_dir, args.out if args.out is not None else default_out())
        if args.command == "paint":
            return _paint(sample_dir, library, args.export, args.out, args.again)
        if args.command == "preview":
            return _preview(sample_dir, library, args.designs, args.out, args.size)
        if args.command == "colors":
            return _colors(args.picture, args.count)
        if args.command == "check":
            return _check(args.kind, args.picture)
        if args.command == "clear":
            return _clear(args.picture, args.out)
    except KitError as error:
        print(f"kits: {error}", file=sys.stderr)
        return 1
    return 2
