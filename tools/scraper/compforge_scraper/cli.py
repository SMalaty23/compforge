"""The scraper's command line. Start it with `python tools/scraper/world.py` (or `npm run scraper --`).

    world.py load <bundle.json>...   put bundle files into data/world.db
    world.py show                    say what is in data/world.db
    world.py crawl <seed>...         read a country's leagues from Wikipedia: pages into data/cache,
                                     a bundle into data/bundles, the bundle into data/world.db
    world.py crawl <seed> --offline  the same from the pages already in the cache, with no network
    world.py crawl SA --league "Saudi Pro League"   read a country with no seed: its leagues by their
                                     articles. Once it is loaded, its seed is kept in data/seeds/SA.json
    world.py find <country>          find a country's leagues on Wikipedia's list of the top-division clubs
                                     of its confederation, and the leagues below the top one
    world.py crests <country>...     read the crests of a country's clubs from their Wikipedia pages:
                                     pictures into data/crests, a row for each club into data/world.db
    world.py crests <country> --offline   the same from the pages and pictures already in the cache
    world.py national <country>...   read men's national teams (SN, or all of the seed) from their Wikipedia
                                     articles: their players and badges into data/world.db
    world.py national all --offline  the same from the pages and pictures already in the cache
    world.py snapshots               list the snapshots kept next to the database

A seed is looked for in seeds/ next to the database first (data/seeds: the ones CompForge keeps), then in
tools/scraper/seeds (the ones that come with the tools).

A `load`, a `crawl`, a `crests` or a `national` that changes what the database says about the world
keeps a snapshot of it afterwards, in snapshots/ next to the database (snapshot.py).

Only `crawl`, `find`, `crests` and `national` reach the network, and only through fetch.py.

`--app` is for CompForge's screens, which start these commands on Samer's buttons (apps/desktop/dev):
it adds lines a program reads, `@progress <done> <total> <what>` (total 0 when it is not known yet) and,
for `find`, `@found <json>`. Everything else is said as without it.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from . import crests as crest_reader
from . import db, snapshot
from . import find as finder
from . import national as national_reader
from . import wikipedia as wiki
from .bundle import Bundle, BundleError, load_bundle, parse_bundle, read_bundle
from .crawl import SOURCE, CrawlError, Report, Seed, SeedLeague, crawl, parse_seed, read_seed, seed_json
from .fetch import FetchError, Fetcher, Page

REPO = Path(__file__).resolve().parents[3]
#: Seeds that come with the tools: `crawl EG` reads seeds/EG.json.
SEEDS = Path(__file__).resolve().parents[1] / "seeds"
#: A country's code as a seed and the database write it: two letters, or two and three ("GB-SCT").
_CODE = re.compile(r"[A-Za-z]{2}(-[A-Za-z]{3})?")
#: What `--league` takes: an article's title, and after a "|" the league's level when its page does not say it.
_LEAGUE_ARG = re.compile(r"^(?P<article>[^|]+?)\s*(?:\|\s*(?P<tier>\d{1,2}))?$")


def seeds_kept(db_path: Path) -> Path:
    """Where the seeds CompForge writes are kept: seeds/ next to the database (data/seeds)."""
    return db_path.parent / "seeds"


def seed_file_for(code: str, db_path: Path) -> Path | None:
    """The seed of a country: the one kept next to the database first, then the one that comes with the tools."""
    for folder in (seeds_kept(db_path), SEEDS):
        file = folder / f"{code.upper()}.json"
        if file.is_file():
            return file
    return None


class _Tell:
    """The lines a program reads (`--app`): how far a reading is, and what `find` found. Silent without `--app`."""

    def __init__(self, on: bool) -> None:
        self.on = on

    def progress(self, done: int, total: int, what: str) -> None:
        if self.on:
            print(f"@progress {done} {total} {' '.join(what.split())}", flush=True)

    def found(self, data: dict[str, Any]) -> None:
        if self.on:
            print("@found " + json.dumps(data, ensure_ascii=False, separators=(",", ":")), flush=True)


class _Counted:
    """A fetcher that says, for the app, every article a crawl has read: how many there are is known only as it goes."""

    def __init__(self, fetcher: Fetcher, tell: _Tell) -> None:
        self._fetcher, self._tell, self.read = fetcher, tell, 0

    def get(self, url: str) -> Page:
        page = self._fetcher.get(url)
        self.read += 1
        found = wiki.article_title(url)
        self._tell.progress(self.read, 0, found[0] if found is not None else url)
        return page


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
    parser.add_argument("--app", action="store_true", help="also say how far it is, and what find found, in lines CompForge's screens read (@progress, @found)")
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser("load", help="put bundle files into the database")
    load.add_argument("bundles", nargs="+", type=Path, help="bundle files (JSON, see tools/scraper/README.md)")
    commands.add_parser("show", help="say what is in the database")
    commands.add_parser("snapshots", help="list the snapshots kept next to the database")
    crawling = commands.add_parser("crawl", help="read a country's leagues from Wikipedia into the database")
    crawling.add_argument("seeds", nargs="+", help="seed files, or the codes of countries that have a seed in data/seeds or tools/scraper/seeds (EG)")
    crawling.add_argument(
        "--league", action="append", default=None, metavar="ARTICLE",
        help='read one country (its code) with these leagues, by the titles of their articles, top league first; "Title|2" gives a level its page '
        "does not say. The country's name and confederation come from the seed of national teams. Once it is loaded, the seed is kept in seeds/ next to the database",
    )
    crawling.add_argument("--name", default=None, help="with --league: the country's name, when the seed of national teams does not have it")
    crawling.add_argument("--confederation", default=None, help="with --league: the country's confederation (CAF, AFC ...)")
    crawling.add_argument("--offline", action="store_true", help="ask the network for nothing: build from the pages kept in the cache")
    crawling.add_argument("--refresh", action="store_true", help="ask for every page again instead of taking it from the cache")
    crawling.add_argument("--cache", type=Path, default=None, help="where pages are kept (default: cache/ next to the database)")
    crawling.add_argument("--bundles", type=Path, default=None, help="where bundles are written (default: bundles/ next to the database)")
    crawling.add_argument("--no-load", action="store_true", help="write the bundle and leave the database alone")
    finding = commands.add_parser("find", help="find a country's leagues on Wikipedia's list of the top-division clubs of its confederation")
    finding.add_argument("country", help="the country's code (SA, GB-SCT)")
    finding.add_argument("--name", default=None, help="its name, when the seed of national teams does not have it")
    finding.add_argument("--confederation", default=None, help="its confederation, when the seed of national teams does not have it")
    finding.add_argument("--offline", action="store_true", help="ask the network for nothing: take the pages kept in the cache")
    finding.add_argument("--refresh", action="store_true", help="ask for every page again instead of taking it from the cache")
    finding.add_argument("--cache", type=Path, default=None, help="where pages are kept (default: cache/ next to the database)")
    crests = commands.add_parser("crests", help="read the crests of a country's clubs from their Wikipedia pages")
    crests.add_argument("countries", nargs="+", help="the codes of countries the database has (EG)")
    crests.add_argument("--offline", action="store_true", help="ask the network for nothing: take the pages and pictures kept in the cache")
    crests.add_argument("--refresh", action="store_true", help="ask for every page and picture again instead of taking it from the cache")
    crests.add_argument("--cache", type=Path, default=None, help="where pages and pictures are kept (default: cache/ next to the database)")
    national = commands.add_parser("national", help="read men's national teams, their players and badges, from their Wikipedia articles")
    national.add_argument("countries", nargs="+", help='the codes of countries in the seed (SN, GB-SCT), or "all"')
    national.add_argument("--seed", type=Path, default=None, help="the seed of national teams (default: tools/scraper/seeds/national-teams.json)")
    national.add_argument("--offline", action="store_true", help="ask the network for nothing: take the pages and pictures kept in the cache")
    national.add_argument("--refresh", action="store_true", help="ask for every page and picture again instead of taking it from the cache")
    national.add_argument("--cache", type=Path, default=None, help="where pages and pictures are kept (default: cache/ next to the database)")
    return parser


def _load(conn: Any, file: Path, bundle: Bundle) -> None:
    summary = load_bundle(conn, bundle)
    print(f"{file.name}: {summary.line()} (source: {bundle.source})")
    for warning in summary.warnings:
        print(f"  look at this: {warning}")


class _Snapshots:
    """The snapshots around one command that loads: the database as it was, when no snapshot is equal to it,
    and the database as it is afterwards, when the command changed what it says about the world."""

    def __init__(self, conn: Any, path: Path, what: str, now: Callable[[], datetime] | None) -> None:
        self._conn, self._path, self._what, self._now = conn, path, what, now
        was = snapshot.keep(conn, path, snapshot.AS_IT_WAS, self._moment())
        if was is not None:
            print(f"Kept the database as it was before this reading: snapshot {was.id}")
        # Until `after` says which snapshot it is equal to again, it is equal to none.
        snapshot.forget(conn)

    def _moment(self) -> datetime | None:
        return self._now() if self._now is not None else None

    def after(self) -> None:
        made = snapshot.keep(self._conn, self._path, self._what, self._moment())
        if made is not None:
            print(f"Snapshot {made.id}: the database as it is now ({snapshot.folder_of(self._path)})")
        elif not snapshot.is_empty(self._conn):
            at = snapshot.current(self._conn, self._path)
            print("Nothing changed in what the database says about the world" + (f": it is as snapshot {at.id} has it." if at is not None else "."))


def _country_of(code: str, path: Path, name: str | None, confederation: str | None) -> tuple[str, str | None] | str:
    """A country's name and confederation for a seed made on the command line: as given, else as the seed of
    national teams has them, else as the country's own seed has them. A sentence when none of them names it."""
    if name is not None:
        return name.strip(), confederation
    try:
        team = next((t for t in national_reader.read_seed(national_reader.SEED) if t.country == code), None)
    except (national_reader.SeedError, OSError):
        team = None
    if team is not None:
        return team.name, confederation or team.confederation
    file = seed_file_for(code, path)
    if file is not None:
        try:
            own = read_seed(file)
            return own.country_name, confederation or own.confederation
        except (CrawlError, OSError):
            pass
    return f"The seed of national teams does not know {code}: say its name with --name (and its confederation with --confederation)."


def _seed_from_leagues(args: argparse.Namespace, path: Path) -> Seed | str:
    """The seed `--league` makes: one country, its leagues in the order given. A sentence when it cannot be made."""
    if len(args.seeds) != 1 or not _CODE.fullmatch(args.seeds[0]):
        return "--league reads one country: give its code alone (world.py crawl SA --league \"Saudi Pro League\")."
    code = args.seeds[0].upper()
    country = _country_of(code, path, args.name, args.confederation)
    if isinstance(country, str):
        return country
    leagues: list[dict[str, Any]] = []
    for given in args.league:
        found = _LEAGUE_ARG.match(given.strip())
        if found is None:
            return f'"{given}" is not a league\'s article: give its title, and after a "|" its level when its page does not say it.'
        entry: dict[str, Any] = {"article": found.group("article")}
        if found.group("tier") is not None:
            entry["tier"] = int(found.group("tier"))
        leagues.append(entry)
    data = {"format": "compforge-seed/1", "source": SOURCE, "country": {"id": code, "name": country[0], "confederation": country[1]}, "leagues": leagues}
    try:
        # The same checks a seed file gets.
        return parse_seed(data, f"the seed of {code}")
    except CrawlError as e:
        return str(e)


def _keep_seed(seed: Seed, path: Path) -> Path:
    """Keep a seed made on the command line next to the database, whole or not at all: the next reading finds it."""
    file = seeds_kept(path) / f"{seed.country_id}.json"
    file.parent.mkdir(parents=True, exist_ok=True)
    part = file.with_name(file.name + ".part")
    part.write_text(json.dumps(seed_json(seed), ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    os.replace(part, file)
    return file


def _crawl(args: argparse.Namespace, path: Path, network: dict[str, Any], tell: _Tell) -> int:
    """Seeds to bundles to the database. Nothing is loaded unless every seed could be read to the end."""
    seeds: list[Seed] = []
    made_here: Seed | None = None
    if args.league:
        made = _seed_from_leagues(args, path)
        if isinstance(made, str):
            print(f"Nothing was read. {made}", file=sys.stderr)
            return 2
        seeds, made_here = [made], made
    for given in [] if made_here is not None else args.seeds:
        file: Path | None = Path(given)
        if not file.exists() and _CODE.fullmatch(given):
            file = seed_file_for(given, path)
            if file is None:
                print(f"Nothing was read. There is no seed file {given.upper()}.json in {seeds_kept(path)} or {SEEDS}.", file=sys.stderr)
                return 2
        if not file.is_file():
            print(f"Nothing was read. There is no seed file {file}.", file=sys.stderr)
            return 2
        try:
            seeds.append(read_seed(file))
        except (CrawlError, OSError) as e:
            print(f"Nothing was read. {e}", file=sys.stderr)
            return 2

    cache = args.cache if args.cache is not None else path.parent / "cache"
    bundles = args.bundles if args.bundles is not None else path.parent / "bundles"
    made: list[tuple[Path, dict[str, Any], Bundle, Report]] = []
    try:
        with Fetcher(cache, hosts=[wiki.HOST], offline=args.offline, refresh=args.refresh, say=print, **network) as fetcher:
            counted = _Counted(fetcher, tell)
            for seed in seeds:
                print(f"{seed.country_name}: reading {', '.join(league.article for league in seed.leagues)}")
                data, report = crawl(seed, counted)  # type: ignore[arg-type]  # it reads pages through get() only
                # The same check a bundle written by hand gets: a mistake of the crawl does not reach the database.
                made.append((bundles / f"{SOURCE}-{seed.country_id}.json", data, parse_bundle(data), report))
            asked, kept = fetcher.asked, fetcher.from_cache
    except FetchError as e:
        print(f"The crawl stopped, and nothing was loaded. {e}", file=sys.stderr)
        print(f"What it had read is kept in {cache}: run it again to go on from there.", file=sys.stderr)
        return 3
    except (CrawlError, BundleError) as e:
        print(f"Nothing was loaded. {e}", file=sys.stderr)
        return 2

    print(f"Asked the site {db.plural(asked, 'time')}; {db.plural(kept, 'page')} came from the cache ({cache}).")
    for file, data, _bundle, report in made:
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
        print(f"Wrote {file}")
        for note in report.notes:
            print(f"  look at this: {note}")
    if args.no_load:
        return 0
    try:
        conn = db.connect(path)
    except db.WorldDbError as e:
        print(str(e), file=sys.stderr)
        return 2
    try:
        snapshots = _Snapshots(conn, path, "crawl " + " ".join(seed.country_id for seed in seeds), network.get("now"))
        try:
            for file, _data, bundle, _report in made:
                try:
                    _load(conn, file, bundle)
                except BundleError as e:
                    print(f"{file} was not loaded. {e}", file=sys.stderr)
                    return 2
        finally:
            snapshots.after()
    finally:
        conn.close()
    if made_here is not None:
        # Kept only once it is loaded: a seed whose article was wrong never stops the next "Check for updates".
        print(f"Kept the seed of {made_here.country_name}: {_keep_seed(made_here, path)}")
    print(f"Database: {path}")
    return 0


def _crests(args: argparse.Namespace, path: Path, network: dict[str, Any], tell: _Tell) -> int:
    """The crests of the clubs of each country, from their Wikipedia pages. Nothing is written into the
    database unless every country could be read to the end; the pictures read are kept either way."""
    # Started from CompForge's screens, what to do is said as what to press there, not as a command (Samer, 9 Dec 2026).
    if not path.exists():
        print(f"{path} is not there yet. Read a country first: " + ('"Read a country" on the Import screen.' if tell.on else "world.py crawl EG"), file=sys.stderr)
        return 1
    try:
        conn = db.connect(path)
    except db.WorldDbError as e:
        print(str(e), file=sys.stderr)
        return 2
    try:
        codes = list(dict.fromkeys(code.upper() for code in args.countries))
        for code in codes:
            if not crest_reader.clubs_of(conn, code):
                first = '"Read a country" on the Import screen' if tell.on else f"world.py crawl {code}"
                print(f"Nothing was read. The database has no club of {code} in a season: read the country first ({first}).", file=sys.stderr)
                return 2
        cache = args.cache if args.cache is not None else path.parent / "cache"
        reports: list[crest_reader.Report] = []
        total = sum(len(crest_reader.clubs_of(conn, code)) for code in codes)
        done = 0

        def one_more(name: str) -> None:
            nonlocal done
            done += 1
            tell.progress(done, total, name)

        try:
            with Fetcher(cache, hosts=crest_reader.HOSTS, offline=args.offline, refresh=args.refresh, say=print, **network) as fetcher:
                for code in codes:
                    print(f"{code}: the crests of {db.plural(len(crest_reader.clubs_of(conn, code)), 'club')}")
                    reports.append(crest_reader.look_for_crests(conn, path, code, fetcher, say=print, progress=one_more))
                asked, kept = fetcher.asked, fetcher.from_cache
        except FetchError as e:
            print(f"The reading stopped, and nothing was written into the database. {e}", file=sys.stderr)
            print(f"What it had read is kept in {cache}: run it again to go on from there.", file=sys.stderr)
            return 3

        print(f"Asked the sites {db.plural(asked, 'time')}; {kept} came from the cache ({cache}).")
        snapshots = _Snapshots(conn, path, "crests " + " ".join(codes), network.get("now"))
        try:
            crest_reader.write_crests(conn, [row for report in reports for row in report.rows])
        finally:
            snapshots.after()
        folder = path.parent / crest_reader.FOLDER
        for report in reports:
            looked = len(report.outcomes)
            print(f"{report.country_id}: {report.usable} of {looked} clubs have a crest the kit maker takes, kept in {folder}.")
            for outcome in report.outcomes:
                if not outcome.usable:
                    print(f"  look at this: {outcome.name}: {outcome.said}")
        print(f"Database: {path}")
        return 0
    finally:
        conn.close()


def _national(args: argparse.Namespace, path: Path, network: dict[str, Any], tell: _Tell) -> int:
    """Men's national teams from their Wikipedia articles: their players and badges. Nothing is written into
    the database unless every article asked for could be read to the end; the pages and pictures read are
    kept either way, so a run that stopped goes on where it was."""
    try:
        seed = national_reader.read_seed(args.seed if args.seed is not None else national_reader.SEED)
    except (national_reader.SeedError, OSError) as e:
        print(f"Nothing was read. {e}", file=sys.stderr)
        return 2
    teams, unknown = national_reader.teams_asked(seed, args.countries)
    if unknown:
        print(f"Nothing was read. The seed has no national team of {', '.join(unknown)}.", file=sys.stderr)
        return 2
    cache = args.cache if args.cache is not None else path.parent / "cache"
    # A team asks for its article and its badge: the budget is what this run needs, so a mistake still cannot become a flood.
    budget = {"budget": 2 * len(teams) + 10} if "budget" not in network else {}
    try:
        with Fetcher(cache, hosts=national_reader.HOSTS, offline=args.offline, refresh=args.refresh, say=print, **budget, **network) as fetcher:
            print("Reading " + db.plural(len(teams), "men's national team", "men's national teams") + " from Wikipedia")
            done = 0

            def one_more(name: str) -> None:
                nonlocal done
                done += 1
                tell.progress(done, len(teams), name)

            report = national_reader.read_national_teams(teams, fetcher, path, say=print, progress=one_more)
            asked, kept = fetcher.asked, fetcher.from_cache
    except FetchError as e:
        print(f"The reading stopped, and nothing was written into the database. {e}", file=sys.stderr)
        print(f"What it had read is kept in {cache}: run it again to go on from there.", file=sys.stderr)
        return 3
    print(f"Asked the sites {db.plural(asked, 'time')}; {kept} came from the cache ({cache}).")
    try:
        conn = db.connect(path)
    except db.WorldDbError as e:
        print(str(e), file=sys.stderr)
        return 2
    try:
        what = "national " + ("all" if len(teams) == len(seed) else " ".join(team.country for team in teams))
        snapshots = _Snapshots(conn, path, what, network.get("now"))
        try:
            national_reader.write_national(conn, report)
        finally:
            snapshots.after()
    finally:
        conn.close()
    badges = sum(1 for outcome in report.outcomes if outcome.crest)
    # A badge on a solid ground, or a JPEG, is kept too: the Kits screen clears it when its ground is white (Samer, 9 Dec 2026).
    solid = sum(1 for row in report.crests if row.crest_png is not None and row.see_through == 0)
    more = f", {solid} more with a badge on a solid ground, which the Kits screen clears when that is white" if solid else ""
    print(f"{len(report.teams)} of {len(teams)} articles read: {report.with_list} with a list of players, {badges} with a badge the kit maker takes{more}.")
    for outcome in report.outcomes:
        if outcome.players == 0 or not outcome.crest:
            print(f"  look at this: {outcome.name}: {outcome.said}")
    print(f"Database: {path}")
    return 0


def _find(args: argparse.Namespace, path: Path, network: dict[str, Any], tell: _Tell) -> int:
    """A country's leagues as Wikipedia's list of its confederation names them (find.py). Nothing is written into
    the database: what is found is said, and the app offers it for Samer to confirm."""
    if not _CODE.fullmatch(args.country):
        print(f'Nothing was read. "{args.country}" is not a country\'s code (SA, GB-SCT).', file=sys.stderr)
        return 2
    code = args.country.upper()
    country = _country_of(code, path, args.name, args.confederation)
    if isinstance(country, str):
        print(f"Nothing was read. {country}", file=sys.stderr)
        return 2
    name, confederation = country
    cache = args.cache if args.cache is not None else path.parent / "cache"
    try:
        # The list, the top league's article, and one article for each league below it: a handful of pages at most.
        with Fetcher(cache, hosts=[wiki.HOST], offline=args.offline, refresh=args.refresh, say=print, **{"budget": 10, **network}) as fetcher:
            found = finder.find_leagues(code, name, confederation, fetcher, say=print)
            asked, kept = fetcher.asked, fetcher.from_cache
    except finder.FindError as e:
        print(f"Nothing was read. {e}", file=sys.stderr)
        return 2
    except FetchError as e:
        print(f"The reading stopped. {e}", file=sys.stderr)
        return 3
    print(f"Asked the site {db.plural(asked, 'time')}; {db.plural(kept, 'page')} came from the cache ({cache}).")
    if found.leagues:
        for league in found.leagues:
            level = f"level {league.tier}" + ("" if league.tier_said else " (its article does not say it)")
            clubs = "" if league.clubs is None else f", {db.plural(league.clubs, 'club')}"
            print(f"  {league.name}: {level}{clubs}. Its article: {league.article}")
    else:
        print(f"No league of {name} was found.")
    for note in found.notes:
        print(f"  look at this: {note}")
    seed = seed_file_for(code, path)
    if seed is not None:
        print(f"{name} has a seed already: {seed}")
    tell.found(found.as_json())
    return 0


def main(argv: list[str] | None = None, *, network: dict[str, Any] | None = None) -> int:
    """`network` is for the tests: a made-up site and clock for the fetcher instead of the real ones."""
    _utf8_output()
    args = _parser().parse_args(argv)
    path: Path = args.db if args.db is not None else default_db()
    tell = _Tell(args.app)

    if args.command == "crawl":
        return _crawl(args, path, network or {}, tell)
    if args.command == "find":
        return _find(args, path, network or {}, tell)
    if args.command == "crests":
        return _crests(args, path, network or {}, tell)
    if args.command == "national":
        return _national(args, path, network or {}, tell)

    if args.command in ("show", "snapshots") and not path.exists():
        print(f"{path} is not there yet. Fill it first: world.py crawl EG (or world.py load <bundle.json>)")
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
            snapshots = _Snapshots(conn, path, "load " + " ".join(file.name for file, _bundle in bundles), (network or {}).get("now"))
            try:
                for file, bundle in bundles:
                    try:
                        _load(conn, file, bundle)
                    except BundleError as e:
                        print(f"{file} was not loaded. {e}", file=sys.stderr)
                        return 2
            finally:
                snapshots.after()
            print(f"Database: {path}")
            return 0
        if args.command == "snapshots":
            kept = snapshot.listing(path)
            at = snapshot.current(conn, path)
            if not kept:
                print(f"No snapshot is kept yet ({snapshot.folder_of(path)}). The next load or crawl that changes the database keeps one.")
            for one in kept:
                print(f"{one.id}  {one.taken}  {one.what}" + ("  <- the database is as this one has it" if at is not None and at.id == one.id else ""))
            return 0
        for line in db.overview(conn):
            print(line)
        return 0
    finally:
        conn.close()
