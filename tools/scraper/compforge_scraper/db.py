"""data/world.db: open it, make it, and say what is in it.

The schema is one file, schema.sql, next to this one. The engine's TypeScript side reads
the same tables (packages/engine/src/world/store.ts) and has a test that builds a database
from that very file, so the two cannot drift apart unnoticed.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

from . import SCHEMA_VERSION

SCHEMA_FILE = Path(__file__).with_name("schema.sql")

#: Tables an overview counts, in the order it lists them.
TABLES = (
    "countries",
    "competitions",
    "seasons",
    "clubs",
    "club_competition",
    "formats",
    "standings",
    "squad_players",
    "club_assets",
    "fc_team_map",
    "national_teams",
    "national_squads",
)


class WorldDbError(Exception):
    """The database cannot be used as it is. The message says what to do."""


def schema_sql() -> str:
    return SCHEMA_FILE.read_text(encoding="utf-8")


#: Columns a table has gained since it was first made: (table, column, its type). schema.sql makes a new
#: file with them; a file that is older gets them added at the end of its table.
ADDED_COLUMNS = (
    ("clubs", "kit_maker", "TEXT"),
    ("clubs", "sponsor", "TEXT"),
    ("national_teams", "fifa_rank", "INTEGER"),
    ("national_teams", "captain", "TEXT"),
    ("national_teams", "color1", "TEXT"),
    ("national_teams", "color2", "TEXT"),
    ("national_teams", "color3", "TEXT"),
)


def _add_columns(conn: sqlite3.Connection) -> None:
    for table, column, kind in ADDED_COLUMNS:
        have = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
        if have and column not in have:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")


def connect(path: str | Path) -> sqlite3.Connection:
    """Open world.db, making the file and its tables when they are not there.

    ":memory:" gives a database that lives only as long as the connection (the tests use it).
    """
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise WorldDbError(
                f"{path} was made by a newer CompForge (schema {version}, this one knows {SCHEMA_VERSION}). "
                "Update CompForge, or build the database again from the cache."
            )
        conn.executescript(schema_sql())
        _add_columns(conn)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        conn.commit()
    except BaseException:
        conn.close()
        raise
    return conn


def plural(n: int, one: str, many: str | None = None) -> str:
    """ "1 club", "2 clubs", "1 country", "3 countries"."""
    return f"{n} {one if n == 1 else (many or one + 's')}"


def counts(conn: sqlite3.Connection) -> dict[str, int]:
    """How many rows each table holds."""
    return {table: conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in TABLES}


def overview(conn: sqlite3.Connection) -> list[str]:
    """What is in the database, as lines for a terminal: countries, then their competitions."""
    lines: list[str] = []
    totals = counts(conn)
    crests = conn.execute("SELECT COUNT(*) FROM club_assets WHERE crest_png IS NOT NULL").fetchone()[0]
    lines.append(
        f"{plural(totals['countries'], 'country', 'countries')}, {plural(totals['competitions'], 'competition')}, "
        f"{plural(totals['clubs'], 'club')}, {totals['fc_team_map']} of them looked up in the game"
        + (f", {crests} with a crest" if crests else "")
    )
    if totals["national_teams"]:
        listed = conn.execute("SELECT COUNT(DISTINCT team_id) FROM national_squads WHERE called = 'current'").fetchone()[0]
        badges = conn.execute("SELECT COUNT(*) FROM national_assets WHERE crest_png IS NOT NULL").fetchone()[0]
        teams = plural(totals["national_teams"], "men's national team", "men's national teams")
        lines.append(f"{teams}, {listed} with the players called up last" + (f", {badges} with a badge" if badges else ""))
    # A country the database knows only for its national team is counted in the line above.
    countries = conn.execute(
        "SELECT country_id, name, fc_nation_id FROM countries c "
        "WHERE EXISTS (SELECT 1 FROM competitions k WHERE k.country_id = c.country_id) "
        "OR NOT EXISTS (SELECT 1 FROM national_teams n WHERE n.country_id = c.country_id) ORDER BY name"
    ).fetchall()
    for country in countries:
        nation = "" if country["fc_nation_id"] is None else f" (nation id {country['fc_nation_id']})"
        lines.append(f"{country['name']} [{country['country_id']}]{nation}")
        competitions = conn.execute(
            "SELECT competition_id, name, kind, tier FROM competitions WHERE country_id = ? "
            "ORDER BY kind != 'league', tier, name",
            (country["country_id"],),
        ).fetchall()
        for comp in competitions:
            seasons = conn.execute(
                "SELECT s.season_id, s.label, "
                " (SELECT COUNT(*) FROM club_competition c WHERE c.competition_id = ? AND c.season_id = s.season_id) AS clubs, "
                " (SELECT COUNT(*) FROM standings t WHERE t.competition_id = ? AND t.season_id = s.season_id) AS places "
                "FROM seasons s WHERE EXISTS (SELECT 1 FROM club_competition c WHERE c.competition_id = ? AND c.season_id = s.season_id) "
                "ORDER BY s.season_id",
                (comp["competition_id"], comp["competition_id"], comp["competition_id"]),
            ).fetchall()
            tier = "" if comp["tier"] is None else f", tier {comp['tier']}"
            said = "; ".join(
                f"{season['label']}: {plural(season['clubs'], 'club')}" + (f", table of {season['places']}" if season["places"] else "")
                for season in seasons
            )
            lines.append(f"  {comp['name']} ({comp['kind']}{tier}) [{comp['competition_id']}]" + (f": {said}" if said else ""))
    return lines
