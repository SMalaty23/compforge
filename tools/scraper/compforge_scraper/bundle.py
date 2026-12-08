"""A bundle: one JSON file about a part of the real world, whatever source it came from.

A crawler turns the pages it read into a bundle; Samer can also write one by hand or have
another tool make it. Loading a bundle is the only way anything gets into world.db, so
there is one place that checks the data and one shape to learn (README.md shows it).

Loading is all or nothing: a bundle with a mistake in it changes nothing. Loading the same
bundle twice leaves the database exactly as loading it once does, which is what makes
"build it again from the cache" safe. What the game side decided (fc_team_map) is never
touched here.
"""

from __future__ import annotations

import json
import re
import sqlite3
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import BUNDLE_FORMAT

KINDS = ("league", "cup", "supercup", "playoff", "other")
#: The positions a squad list knows.
POSITIONS = ("GK", "DF", "MF", "FW")

_SOURCE = re.compile(r"^[a-z][a-z0-9_-]{0,31}$")
_COUNTRY = re.compile(r"^[A-Z]{2}(-[A-Z]{3})?$")
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_SPACE = re.compile(r"\s+")

#: Keys of a season's format that are counts.
FORMAT_COUNTS = ("teams", "games", "rounds", "promotion", "promotionPlayoff", "relegation", "relegationPlayoff")


class BundleError(Exception):
    """The bundle cannot be loaded. The message names the place in the file."""


@dataclass(frozen=True)
class Country:
    id: str
    name: str
    iso2: str
    confederation: str | None
    fc_nation_id: int | None
    url: str | None


@dataclass(frozen=True)
class SquadPlayer:
    name: str
    number: int | None
    position: str | None
    nation: str | None
    source_id: str | None


@dataclass(frozen=True)
class Club:
    id: str
    source_id: str
    country: str | None
    name: str
    official_name: str | None
    short_name: str | None
    city: str | None
    stadium: str | None
    capacity: int | None
    founded: int | None
    colors: tuple[str, ...]
    url: str | None
    #: Its first-team squad in the source's order, or None when the bundle does not say.
    squad: tuple[SquadPlayer, ...] | None = None
    #: Who makes its kit: a name, "" when the bundle says nobody does, None when it does not say.
    kit_maker: str | None = None
    #: The name on the front of its shirt, said the same way.
    sponsor: str | None = None


@dataclass(frozen=True)
class TableRow:
    position: int
    club: str
    played: int | None
    won: int | None
    drawn: int | None
    lost: int | None
    goals_for: int | None
    goals_against: int | None
    points: int | None
    note: str | None


@dataclass(frozen=True)
class Season:
    season: int
    label: str
    finished: bool
    format: dict[str, Any] | None
    clubs: tuple[str, ...]
    #: stage name -> its rows; '' is the one table of a plain league.
    tables: dict[str, tuple[TableRow, ...]]


@dataclass(frozen=True)
class Competition:
    id: str
    source_id: str
    country: str | None
    name: str
    short_name: str | None
    kind: str
    tier: int | None
    women: bool
    url: str | None
    seasons: tuple[Season, ...]


@dataclass(frozen=True)
class Bundle:
    source: str
    retrieved: str | None
    countries: tuple[Country, ...]
    clubs: tuple[Club, ...]
    competitions: tuple[Competition, ...]


@dataclass
class Summary:
    countries: int = 0
    clubs: int = 0
    competitions: int = 0
    seasons: int = 0
    #: Players in the squads the bundle lists.
    players: int = 0
    #: Things that were loaded but look odd, for whoever made the bundle.
    warnings: list[str] = field(default_factory=list)

    def line(self) -> str:
        def plural(n: int, one: str, many: str) -> str:
            return f"{n} {one if n == 1 else many}"

        return (
            f"{plural(self.countries, 'country', 'countries')}, {plural(self.competitions, 'competition', 'competitions')} "
            f"with {plural(self.seasons, 'season', 'seasons')}, {plural(self.clubs, 'club', 'clubs')}"
            + (f" with {plural(self.players, 'player', 'players')}" if self.players else "")
        )


# ---------------------------------------------------------------------------
# reading: every value is checked where it is read, with its place in the message
# ---------------------------------------------------------------------------


def _fail(where: str, message: str) -> BundleError:
    return BundleError(f"{where}: {message}")


def _obj(value: Any, where: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise _fail(where, "must be an object ({...})")
    return value


def _list(value: Any, where: str) -> list[Any]:
    if value is None:
        return []
    if not isinstance(value, list):
        raise _fail(where, "must be a list ([...])")
    return value


def _text(obj: dict[str, Any], key: str, where: str, required: bool = False) -> str | None:
    value = obj.get(key)
    if value is None or value == "":
        if required:
            raise _fail(where, f'"{key}" is missing')
        return None
    if not isinstance(value, str):
        raise _fail(where, f'"{key}" must be text, got {json.dumps(value)}')
    # One line, single spaces: these names end up in tab-separated tables.
    clean = _SPACE.sub(" ", value).strip()
    if clean == "":
        if required:
            raise _fail(where, f'"{key}" is empty')
        return None
    return clean


def _need(obj: dict[str, Any], key: str, where: str) -> str:
    value = _text(obj, key, where, required=True)
    assert value is not None
    return value


def _int(obj: dict[str, Any], key: str, where: str, low: int | None = None, high: int | None = None) -> int | None:
    value = obj.get(key)
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise _fail(where, f'"{key}" must be a whole number, got {json.dumps(value)}')
    if (low is not None and value < low) or (high is not None and value > high):
        span = f"{low} to {high}" if low is not None and high is not None else (f"{low} or more" if low is not None else f"{high} or less")
        raise _fail(where, f'"{key}" must be {span}, got {value}')
    return value


def _flag(obj: dict[str, Any], key: str, where: str, default: bool = False) -> bool:
    value = obj.get(key)
    if value is None:
        return default
    if not isinstance(value, bool):
        raise _fail(where, f'"{key}" must be true or false, got {json.dumps(value)}')
    return value


def _local_id(obj: dict[str, Any], where: str) -> str:
    value = obj.get("id")
    # A source's own id is often a number (a club's number in its address).
    if isinstance(value, int) and not isinstance(value, bool):
        value = str(value)
    if not isinstance(value, str) or value.strip() == "":
        raise _fail(where, '"id" is missing')
    if value != value.strip() or any(ord(ch) < 32 for ch in value):
        raise _fail(where, f'"id" {json.dumps(value)} has spaces at its ends or a line break in it')
    return value


def _ref(value: Any, where: str) -> str:
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    if not isinstance(value, str) or value == "":
        raise _fail(where, f"must be the id of a club, got {json.dumps(value)}")
    return value


def _country_ref(obj: dict[str, Any], where: str) -> str | None:
    value = obj.get("country")
    if value is None:
        return None
    if not isinstance(value, str) or not _COUNTRY.match(value):
        raise _fail(where, f'"country" must be a country id such as "EG" or "GB-SCT", got {json.dumps(value)}')
    return value


def _colors(obj: dict[str, Any], where: str) -> tuple[str, ...]:
    out: list[str] = []
    for i, value in enumerate(_list(obj.get("colors"), f"{where}.colors")):
        if not isinstance(value, str) or not _COLOR.match(value):
            raise _fail(f"{where}.colors[{i}]", f'must be a colour such as "#c8102e", got {json.dumps(value)}')
        out.append(value.lower())
    if len(out) > 3:
        raise _fail(f"{where}.colors", f"a club has up to 3 colours, got {len(out)}")
    return tuple(out)


def _kit_name(obj: dict[str, Any], key: str, where: str) -> str | None:
    """A club's kit maker or sponsor. A name; "" when the bundle says there is nobody (the key is there, with
    empty text); None when the key is left out or null: nothing is said, so nothing is changed."""
    value = obj.get(key)
    if value is None:
        return None
    if not isinstance(value, str):
        raise _fail(where, f'"{key}" must be text, got {json.dumps(value)}')
    clean = _SPACE.sub(" ", value).strip()
    if len(clean) > 120:
        raise _fail(where, f'"{key}" is a name of up to 120 characters, got {len(clean)}')
    return clean


def _squad(obj: dict[str, Any], where: str) -> tuple[SquadPlayer, ...] | None:
    """A club's squad. None when the club has no "squad" key: nothing is said, so nothing is changed."""
    if obj.get("squad") is None:
        return None
    out: list[SquadPlayer] = []
    for i, raw in enumerate(_list(obj.get("squad"), f"{where}.squad")):
        at = f"{where}.squad[{i}]"
        player = _obj(raw, at)
        position = _text(player, "position", at)
        if position is not None and position not in POSITIONS:
            raise _fail(at, f'"position" must be one of {", ".join(POSITIONS)}, got {json.dumps(position)}')
        source_id = player.get("id")
        if isinstance(source_id, int) and not isinstance(source_id, bool):
            source_id = str(source_id)
        if source_id is not None and (not isinstance(source_id, str) or source_id.strip() == ""):
            raise _fail(at, f'"id" must be the player\'s id at the source, got {json.dumps(source_id)}')
        out.append(
            SquadPlayer(
                name=_need(player, "name", at),
                number=_int(player, "number", at, low=1, high=99),
                position=position,
                nation=_text(player, "nation", at),
                source_id=None if source_id is None else source_id.strip(),
            )
        )
    return tuple(out)


def _format(value: Any, where: str) -> dict[str, Any] | None:
    if value is None:
        return None
    fmt = dict(_obj(value, where))
    for key in FORMAT_COUNTS:
        _int(fmt, key, where, low=0)
    if "champion" in fmt:
        _flag(fmt, "champion", where)
    return fmt


def _table(rows: Any, where: str, club_id: Any) -> tuple[TableRow, ...]:
    out: list[TableRow] = []
    seen_clubs: set[str] = set()
    for i, raw in enumerate(_list(rows, where)):
        at = f"{where}[{i}]"
        row = _obj(raw, at)
        position = _int(row, "position", at, low=1)
        if position is None:
            raise _fail(at, '"position" is missing')
        club = club_id(_ref(row.get("club"), f"{at}.club"))
        if club in seen_clubs:
            raise _fail(at, f"{club} is in this table twice")
        seen_clubs.add(club)
        out.append(
            TableRow(
                position=position,
                club=club,
                played=_int(row, "played", at, low=0),
                won=_int(row, "won", at, low=0),
                drawn=_int(row, "drawn", at, low=0),
                lost=_int(row, "lost", at, low=0),
                goals_for=_int(row, "goalsFor", at, low=0),
                goals_against=_int(row, "goalsAgainst", at, low=0),
                points=_int(row, "points", at),
                note=_text(row, "note", at),
            )
        )
    out.sort(key=lambda r: r.position)
    places = [r.position for r in out]
    if places != list(range(1, len(out) + 1)):
        raise _fail(where, f"the places must run from 1 to {len(out)} with none twice and none left out, got {places}")
    return tuple(out)


def parse_bundle(data: Any) -> Bundle:
    """Check a bundle and put it in one shape. Raises BundleError with the place of the first mistake."""
    top = _obj(data, "bundle")
    if top.get("format") != BUNDLE_FORMAT:
        raise _fail("bundle", f'"format" must be "{BUNDLE_FORMAT}", got {json.dumps(top.get("format"))}')
    source = top.get("source")
    if not isinstance(source, str) or not _SOURCE.match(source):
        raise _fail("bundle", f'"source" must be a short lower-case word such as "manual", got {json.dumps(source)}')
    retrieved = _text(top, "retrieved", "bundle")
    if retrieved is not None and not _DATE.match(retrieved):
        raise _fail("bundle", f'"retrieved" must be a date such as "2026-12-03", got {json.dumps(retrieved)}')

    def full(local: str) -> str:
        return f"{source}:{local}"

    countries: list[Country] = []
    for i, raw in enumerate(_list(top.get("countries"), "countries")):
        at = f"countries[{i}]"
        obj = _obj(raw, at)
        cid = obj.get("id")
        if not isinstance(cid, str) or not _COUNTRY.match(cid):
            raise _fail(at, f'"id" must be an ISO country code such as "EG" (or "GB-SCT" for a British association), got {json.dumps(cid)}')
        if any(c.id == cid for c in countries):
            raise _fail(at, f"country {cid} is in the bundle twice")
        iso2 = _text(obj, "iso2", at) or cid[:2]
        if not re.fullmatch(r"[A-Z]{2}", iso2):
            raise _fail(at, f'"iso2" must be two capital letters, got {json.dumps(iso2)}')
        countries.append(
            Country(
                id=cid,
                name=_need(obj, "name", at),
                iso2=iso2,
                confederation=_text(obj, "confederation", at),
                fc_nation_id=_int(obj, "fcNationId", at, low=0),
                url=_text(obj, "url", at),
            )
        )

    clubs: list[Club] = []
    club_ids: set[str] = set()
    for i, raw in enumerate(_list(top.get("clubs"), "clubs")):
        at = f"clubs[{i}]"
        obj = _obj(raw, at)
        local = _local_id(obj, at)
        if full(local) in club_ids:
            raise _fail(at, f"club {local} is in the bundle twice")
        club_ids.add(full(local))
        clubs.append(
            Club(
                id=full(local),
                source_id=local,
                country=_country_ref(obj, at),
                name=_need(obj, "name", at),
                official_name=_text(obj, "officialName", at),
                short_name=_text(obj, "shortName", at),
                city=_text(obj, "city", at),
                stadium=_text(obj, "stadium", at),
                capacity=_int(obj, "capacity", at, low=0),
                founded=_int(obj, "founded", at, low=1800, high=2100),
                colors=_colors(obj, at),
                url=_text(obj, "url", at),
                squad=_squad(obj, at),
                kit_maker=_kit_name(obj, "kitMaker", at),
                sponsor=_kit_name(obj, "sponsor", at),
            )
        )

    competitions: list[Competition] = []
    comp_ids: set[str] = set()
    for i, raw in enumerate(_list(top.get("competitions"), "competitions")):
        at = f"competitions[{i}]"
        obj = _obj(raw, at)
        local = _local_id(obj, at)
        if full(local) in comp_ids:
            raise _fail(at, f"competition {local} is in the bundle twice")
        comp_ids.add(full(local))
        kind = obj.get("kind")
        if kind not in KINDS:
            raise _fail(at, f'"kind" must be one of {", ".join(KINDS)}, got {json.dumps(kind)}')
        tier = _int(obj, "tier", at, low=1)
        if kind == "league" and tier is None:
            raise _fail(at, 'a league needs its "tier" (1 is the top flight)')

        seasons: list[Season] = []
        for k, raw_season in enumerate(_list(obj.get("seasons"), f"{at}.seasons")):
            sat = f"{at}.seasons[{k}]"
            sobj = _obj(raw_season, sat)
            year = _int(sobj, "season", sat, low=1850, high=2100)
            if year is None:
                raise _fail(sat, '"season" is missing: the year the season starts in')
            if any(s.season == year for s in seasons):
                raise _fail(sat, f"season {year} is listed twice")

            tables: dict[str, tuple[TableRow, ...]] = {}
            if sobj.get("table") is not None:
                tables[""] = _table(sobj.get("table"), f"{sat}.table", full)
            for t, raw_table in enumerate(_list(sobj.get("tables"), f"{sat}.tables")):
                tat = f"{sat}.tables[{t}]"
                tobj = _obj(raw_table, tat)
                stage = _text(tobj, "stage", tat) or ""
                if stage in tables:
                    raise _fail(tat, f'there are two tables named "{stage}"' if stage else 'there are two tables with no "stage" name')
                tables[stage] = _table(tobj.get("rows"), f"{tat}.rows", full)

            listed = [full(_ref(c, f"{sat}.clubs[{n}]")) for n, c in enumerate(_list(sobj.get("clubs"), f"{sat}.clubs"))]
            if len(set(listed)) != len(listed):
                twice = sorted({c for c in listed if listed.count(c) > 1})
                raise _fail(f"{sat}.clubs", f"listed twice: {', '.join(twice)}")
            in_tables = [row.club for rows in tables.values() for row in rows]
            if not listed:
                # No list of its own: the clubs are the ones in its tables, in table order.
                listed = list(dict.fromkeys(in_tables))
            if not listed:
                raise _fail(sat, 'a season needs its "clubs" or a "table"')
            strangers = sorted(set(in_tables) - set(listed))
            if strangers:
                raise _fail(sat, f"in a table but not among the season's clubs: {', '.join(strangers)}")

            seasons.append(
                Season(
                    season=year,
                    label=_text(sobj, "label", sat) or str(year),
                    finished=_flag(sobj, "finished", sat),
                    format=_format(sobj.get("format"), f"{sat}.format"),
                    clubs=tuple(listed),
                    tables=tables,
                )
            )

        competitions.append(
            Competition(
                id=full(local),
                source_id=local,
                country=_country_ref(obj, at),
                name=_need(obj, "name", at),
                short_name=_text(obj, "shortName", at),
                kind=kind,
                tier=tier,
                women=_flag(obj, "women", at),
                url=_text(obj, "url", at),
                seasons=tuple(seasons),
            )
        )

    return Bundle(source=source, retrieved=retrieved, countries=tuple(countries), clubs=tuple(clubs), competitions=tuple(competitions))


def read_bundle(path: str | Path) -> Bundle:
    """Read and check a bundle file (UTF-8 JSON)."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        raise BundleError(f"{path} is not JSON: {e.msg} (line {e.lineno}, column {e.colno})") from e
    return parse_bundle(data)


# ---------------------------------------------------------------------------
# loading
# ---------------------------------------------------------------------------


def _check_references(conn: sqlite3.Connection, bundle: Bundle) -> None:
    """Every country and club a bundle points at is in the bundle or already in the database."""
    countries = {c.id for c in bundle.countries} | {row[0] for row in conn.execute("SELECT country_id FROM countries")}
    for club in bundle.clubs:
        if club.country is not None and club.country not in countries:
            raise BundleError(f"club {club.source_id} ({club.name}): country {club.country} is not in the bundle or the database")
    for comp in bundle.competitions:
        if comp.country is not None and comp.country not in countries:
            raise BundleError(f"competition {comp.source_id} ({comp.name}): country {comp.country} is not in the bundle or the database")
    clubs = {c.id for c in bundle.clubs} | {row[0] for row in conn.execute("SELECT club_id FROM clubs WHERE source = ?", (bundle.source,))}
    for comp in bundle.competitions:
        for season in comp.seasons:
            missing = sorted(set(season.clubs) - clubs)
            if missing:
                raise BundleError(
                    f"competition {comp.source_id} ({comp.name}), season {season.season}: "
                    f"not in the bundle's clubs or the database: {', '.join(missing)}"
                )


def _warnings(bundle: Bundle) -> list[str]:
    out: list[str] = []
    for comp in bundle.competitions:
        for season in comp.seasons:
            teams = (season.format or {}).get("teams")
            if isinstance(teams, int) and teams != len(season.clubs):
                out.append(f"{comp.name} {season.label}: the format says {teams} teams, and {len(season.clubs)} clubs are listed")
            for stage, rows in season.tables.items():
                if stage == "" and len(rows) != len(season.clubs):
                    out.append(f"{comp.name} {season.label}: the table has {len(rows)} places for {len(season.clubs)} clubs")
    return out


def load_bundle(conn: sqlite3.Connection, bundle: Bundle) -> Summary:
    """Put a checked bundle into the database, all of it or none of it."""
    _check_references(conn, bundle)
    summary = Summary(warnings=_warnings(bundle))
    with conn:  # one transaction: committed at the end, rolled back when anything fails
        for c in bundle.countries:
            conn.execute(
                "INSERT INTO countries (country_id, name, iso2, confederation, fc_nation_id, source, source_url) "
                "VALUES (?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT (country_id) DO UPDATE SET name = excluded.name, iso2 = excluded.iso2, "
                " confederation = COALESCE(excluded.confederation, confederation), "
                # What the game side found out stays unless the bundle itself says which nation it is.
                " fc_nation_id = COALESCE(excluded.fc_nation_id, fc_nation_id), "
                " source = excluded.source, source_url = COALESCE(excluded.source_url, source_url)",
                (c.id, c.name, c.iso2, c.confederation, c.fc_nation_id, bundle.source, c.url),
            )
            summary.countries += 1
        for club in bundle.clubs:
            colors = list(club.colors) + [None, None, None]
            conn.execute(
                "INSERT INTO clubs (club_id, country_id, name, official_name, short_name, city, stadium, stadium_capacity, "
                " founded, color1, color2, color3, kit_maker, sponsor, source, source_id, source_url) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT (club_id) DO UPDATE SET country_id = excluded.country_id, name = excluded.name, "
                " official_name = excluded.official_name, short_name = excluded.short_name, city = excluded.city, "
                " stadium = excluded.stadium, stadium_capacity = excluded.stadium_capacity, founded = excluded.founded, "
                " color1 = excluded.color1, color2 = excluded.color2, color3 = excluded.color3, "
                # Kit maker and sponsor stay as they are when the bundle says nothing about them: a page that
                # has dropped its table has not said that the club lost its sponsor.
                " kit_maker = COALESCE(excluded.kit_maker, kit_maker), sponsor = COALESCE(excluded.sponsor, sponsor), "
                " source_url = excluded.source_url",
                (
                    club.id, club.country, club.name, club.official_name, club.short_name, club.city, club.stadium,
                    club.capacity, club.founded, colors[0], colors[1], colors[2], club.kit_maker, club.sponsor,
                    bundle.source, club.source_id, club.url,
                ),
            )
            summary.clubs += 1
            if club.squad is not None:
                # A squad is replaced whole, so loading it again never leaves a player of the old list behind.
                conn.execute("DELETE FROM squad_players WHERE club_id = ?", (club.id,))
                conn.executemany(
                    "INSERT INTO squad_players (club_id, listed, name, number, position, nation, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    [(club.id, n, p.name, p.number, p.position, p.nation, p.source_id) for n, p in enumerate(club.squad, start=1)],
                )
                summary.players += len(club.squad)
        for comp in bundle.competitions:
            conn.execute(
                "INSERT INTO competitions (competition_id, country_id, name, short_name, kind, tier, women, source, source_id, source_url) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT (competition_id) DO UPDATE SET country_id = excluded.country_id, name = excluded.name, "
                " short_name = excluded.short_name, kind = excluded.kind, tier = excluded.tier, women = excluded.women, "
                " source_url = excluded.source_url",
                (comp.id, comp.country, comp.name, comp.short_name, comp.kind, comp.tier, int(comp.women), bundle.source, comp.source_id, comp.url),
            )
            summary.competitions += 1
            for season in comp.seasons:
                conn.execute(
                    "INSERT INTO seasons (season_id, label) VALUES (?, ?) ON CONFLICT (season_id) DO NOTHING",
                    (season.season, season.label),
                )
                key = (comp.id, season.season)
                # A season is replaced whole, so loading it again never leaves a club or a place of the old version behind.
                for table in ("club_competition", "standings", "formats", "season_state"):
                    conn.execute(f"DELETE FROM {table} WHERE competition_id = ? AND season_id = ?", key)
                conn.executemany(
                    "INSERT INTO club_competition (competition_id, season_id, club_id, listed) VALUES (?, ?, ?, ?)",
                    [(*key, club, n) for n, club in enumerate(season.clubs)],
                )
                for stage, rows in season.tables.items():
                    conn.executemany(
                        "INSERT INTO standings (competition_id, season_id, stage, position, club_id, played, won, drawn, lost, "
                        " goals_for, goals_against, points, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        [
                            (*key, stage, r.position, r.club, r.played, r.won, r.drawn, r.lost, r.goals_for, r.goals_against, r.points, r.note)
                            for r in rows
                        ],
                    )
                if season.format is not None:
                    conn.execute(
                        "INSERT INTO formats (competition_id, season_id, format) VALUES (?, ?, ?)",
                        (*key, json.dumps(season.format, ensure_ascii=False, sort_keys=True)),
                    )
                conn.execute(
                    "INSERT INTO season_state (competition_id, season_id, finished, retrieved) VALUES (?, ?, ?, ?)",
                    (*key, int(season.finished), bundle.retrieved),
                )
                summary.seasons += 1
    return summary
