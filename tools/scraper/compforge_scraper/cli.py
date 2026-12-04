"""The scraper's command line. Start it with `python tools/scraper/world.py` (or `npm run scraper --`).

    world.py load <bundle.json>...   put bundle files into data/world.db
    world.py show                    say what is in data/world.db

Nothing here reaches the network.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from . import db
from .bundle import BundleError, load_bundle, read_bundle

REPO = Path(__file__).resolve().parents[3]


def default_db() -> Path:
    """data/world.db in the repository, or wherever COMPFORGE_WORLD says."""
    set_by_user = os.environ.get("COMPFORGE_WORLD", "")
    return Path(set_by_user) if set_by_user else REPO / "data" / "world.db"


def _utf8_output() -> None:
    # A Windows terminal is often not UTF-8, and club names are full of letters it lacks.
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="world.py", description="CompForge: the real world into data/world.db.")
    parser.add_argument("--db", type=Path, default=None, help="the database file (default: data/world.db, or COMPFORGE_WORLD)")
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser("load", help="put bundle files into the database")
    load.add_argument("bundles", nargs="+", type=Path, help="bundle files (JSON, see tools/scraper/README.md)")
    commands.add_parser("show", help="say what is in the database")
    return parser


def main(argv: list[str] | None = None) -> int:
    _utf8_output()
    args = _parser().parse_args(argv)
    path: Path = args.db if args.db is not None else default_db()

    if args.command == "show" and not path.exists():
        print(f"{path} is not there yet. Load a bundle first: world.py load <bundle.json>")
        return 1

    try:
        conn = db.connect(path)
    except db.WorldDbError as e:
        print(str(e), file=sys.stderr)
        return 2
    try:
        if args.command == "load":
            # Every file is checked before the first one is loaded, so a mistake in the last changes nothing.
            try:
                bundles = [(file, read_bundle(file)) for file in args.bundles]
            except (BundleError, OSError) as e:
                print(f"Nothing was loaded. {e}", file=sys.stderr)
                return 2
            for file, bundle in bundles:
                try:
                    summary = load_bundle(conn, bundle)
                except BundleError as e:
                    print(f"{file} was not loaded. {e}", file=sys.stderr)
                    return 2
                print(f"{file.name}: {summary.line()} (source: {bundle.source})")
                for warning in summary.warnings:
                    print(f"  look at this: {warning}")
            print(f"Database: {path}")
            return 0
        for line in db.overview(conn):
            print(line)
        return 0
    finally:
        conn.close()
