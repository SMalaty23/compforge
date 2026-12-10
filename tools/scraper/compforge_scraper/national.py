"""Men's national teams, from their Wikipedia articles (CLAUDE.md section 9; Samer, 9 Dec 2026).

Samer's answers of 9 Dec 2026: every nation can get a national team ("i want to be able to make all
of them ... its a scraper"), its players are "the real squad, Wikipedia", and only men's teams are
read ("we only do mens because i dontr use the womens team"). Its crest is the federation's badge at
the top of the article's infobox, kept like a club's (crests.py) and used on his click.

A seed (seeds/national-teams.json) names each nation and its team's article. For each team asked for:

  1. its article, through the fetcher: one request at a time, three seconds apart, robots.txt obeyed,
     a refusal stops the run;
  2. what the article says (wikipedia.read_national): its FIFA code, confederation and regional union,
     the players called up last ("Current squad") and the others called up in the last twelve months
     ("Recent call-ups"), each with his number, position, date of birth, caps, goals and club;
  3. the badge at the top of its infobox, read and kept as a club's crest is (crests.py);
  4. rows for national_teams, national_squads and national_assets, written all at once by
     `write_national` once every team of the run has been read.

A team whose article is not on the wiki, or has no list, is said, and the run goes on. A list is
replaced whole when the article has one; an article that has dropped its list leaves the list read
before in place. Nothing is matched to the game here: that is the app's (packages/engine).
"""

from __future__ import annotations

import json
import re
import sqlite3
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from . import crests as crest_reader
from . import wikipedia as wiki
from .fetch import Fetcher, Missing, NotAllowed, NotCached

SEED_FORMAT = "compforge-national-seed/1"
SOURCE = "wikipedia"
#: The seed that comes with the tools.
SEED = Path(__file__).resolve().parents[1] / "seeds" / "national-teams.json"
#: The hosts a run may ask: the wiki, the wikis a crest is looked for on, and the host of the pictures.
HOSTS = crest_reader.HOSTS
#: Which list a player is on.
CURRENT, RECENT = "current", "recent"

_COUNTRY = re.compile(r"^[A-Z]{2}(-[A-Z]{3})?$")
_CONFEDERATIONS = ("AFC", "CAF", "CONCACAF", "CONMEBOL", "OFC", "UEFA")


class SeedError(Exception):
    """The seed cannot be used. The message names the place in the file."""


@dataclass(frozen=True)
class SeedTeam:
    #: As world.db writes a country: "SN", "GB-ENG".
    country: str
    name: str
    confederation: str | None
    #: The title of the team's Wikipedia article.
    article: str


def parse_seed(data: Any, where: str = "seed") -> list[SeedTeam]:
    if not isinstance(data, dict) or data.get("format") != SEED_FORMAT:
        raise SeedError(f'{where}: "format" must be "{SEED_FORMAT}"')
    if data.get("source") != SOURCE:
        raise SeedError(f'{where}: "source" must be "{SOURCE}", the one source this reads')
    raw = data.get("teams")
    if not isinstance(raw, list) or not raw:
        raise SeedError(f'{where}: "teams" must list at least one national team')
    out: list[SeedTeam] = []
    seen: set[str] = set()
    for i, team in enumerate(raw):
        at = f"{where}: teams[{i}]"
        if not isinstance(team, dict):
            raise SeedError(f"{at} must be an object")
        country = team.get("country")
        if not isinstance(country, str) or not _COUNTRY.match(country):
            raise SeedError(f'{at}: "country" must be a code such as "SN" (or "GB-ENG" for a British association)')
        if country in seen:
            raise SeedError(f"{at}: {country} is in the seed twice; a country has one men's national team")
        seen.add(country)
        name = team.get("name")
        if not isinstance(name, str) or name.strip() == "":
            raise SeedError(f'{at} needs its "name"')
        confederation = team.get("confederation")
        if confederation is not None and confederation not in _CONFEDERATIONS:
            raise SeedError(f'{at}: "confederation" must be one of {", ".join(_CONFEDERATIONS)}')
        article = team.get("article")
        if not isinstance(article, str) or article.strip() == "" or any(ch in article for ch in "?#[]{}|<>") or "://" in article:
            raise SeedError(f'{at}: "article" must be the title of the team\'s Wikipedia article')
        out.append(SeedTeam(country=country, name=name.strip(), confederation=confederation, article=article.strip()))
    return out


def read_seed(path: str | Path = SEED) -> list[SeedTeam]:
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        raise SeedError(f"{path} is not JSON: {e.msg} (line {e.lineno}, column {e.colno})") from e
    return parse_seed(data, str(path))


@dataclass(frozen=True)
class TeamRow:
    team_id: str
    country_id: str
    country_name: str
    confederation_of_country: str | None
    name: str
    fifa_code: str | None
    confederation: str | None
    zone: str | None
    source_id: str
    source_url: str
    fifa_rank: int | None = None
    captain: str | None = None
    #: Up to three colours of its first kit as its article draws it, the shirt first.
    colors: tuple[str, ...] = ()


@dataclass(frozen=True)
class PlayerRow:
    listed: int
    called: str
    name: str
    number: int | None
    position: str | None
    born: str | None
    caps: int | None
    goals: int | None
    club: str | None
    club_article: str | None
    source_id: str | None


@dataclass(frozen=True)
class Outcome:
    country: str
    name: str
    #: What happened, in a sentence.
    said: str
    #: Players on the list read, and on the list of recent call-ups.
    players: int = 0
    recent: int = 0
    #: True when the badge read is one the kit maker would take as a crest.
    crest: bool = False


@dataclass
class Report:
    outcomes: list[Outcome] = field(default_factory=list)
    #: Each team read, with its players; None in place of the players when the article has no list.
    teams: list[tuple[TeamRow, list[PlayerRow] | None]] = field(default_factory=list)
    crests: list[crest_reader.Row] = field(default_factory=list)

    @property
    def with_list(self) -> int:
        return sum(1 for _team, players in self.teams if players)


def _player_id(player: wiki.NationalPlayer) -> str | None:
    return None if player.article is None else f"title:{player.article}"


def _rows_of(page: wiki.NationalPage) -> list[PlayerRow] | None:
    if not page.squad and not page.recent:
        return None
    rows: list[PlayerRow] = []
    for called, players in ((CURRENT, page.squad), (RECENT, page.recent)):
        for player in players:
            rows.append(
                PlayerRow(
                    listed=len(rows) + 1, called=called, name=player.name, number=player.number, position=player.position, born=player.born,
                    caps=player.caps, goals=player.goals, club=player.club, club_article=player.club_article, source_id=_player_id(player),
                )
            )
    return rows


def read_national_teams(
    teams: list[SeedTeam],
    fetcher: Fetcher,
    db_path: str | Path,
    say: Callable[[str], None] | None = None,
    progress: Callable[[str], None] | None = None,
) -> Report:
    """Read the articles of the teams, and keep their badges under crests/. The database is not written:
    `write_national` does that once every team of a run has been read. `progress` hears the name of every
    team once it is done with (for the app's screens: how far a reading is).

    Blocked (a site refused) stops the run. A team whose article cannot be had for another reason is said,
    and the run goes on.
    """
    talk = say or (lambda _line: None)
    folder = Path(db_path).parent / crest_reader.FOLDER
    report = Report()

    def said(team: SeedTeam, line: str, **more: Any) -> None:
        # Every team ends here once: what came of it is said, and the run counts it as done.
        report.outcomes.append(Outcome(team.country, team.name, line, **more))
        talk(f"  {team.name}: {line}")
        if progress is not None:
            progress(team.name)

    for team in teams:
        url = wiki.url_for(team.article)
        try:
            page = fetcher.get(url)
        except NotCached:
            said(team, "its article is not in the cache, and this run asks the network for nothing")
            continue
        except Missing:
            said(team, f'the wiki has no article "{team.article}": the seed needs the title it has')
            continue
        except NotAllowed as e:
            said(team, f"its article may not be asked for: {e}")
            continue
        national = wiki.read_national(page.text)
        if national is None:
            said(team, "what came back is not an article page")
            continue
        facts = national.facts
        team_id = f"{SOURCE}:{facts.item}" if facts.item else f"{SOURCE}:title:{facts.title}"
        row = TeamRow(
            team_id=team_id, country_id=team.country, country_name=team.name, confederation_of_country=team.confederation,
            name=team.name, fifa_code=national.fifa_code, confederation=national.confederation or team.confederation, zone=national.zone,
            source_id=facts.item or f"title:{facts.title}", source_url=wiki.url_for(facts.title), fifa_rank=national.fifa_rank, captain=national.captain,
            colors=national.colors,
        )
        players = _rows_of(national)
        report.teams.append((row, players))
        crest_row, crest_said = crest_reader._crest_of({"club_id": team_id, "name": team.name, "source_url": url}, fetcher, folder, jpeg=True)
        if crest_row is not None:
            report.crests.append(crest_row)
        listed = f"{len(national.squad)} called up last, {len(national.recent)} more in the last twelve months" if players else "no list of players on its article"
        said(team, f"{listed}; badge: {crest_said.said}", players=len(national.squad), recent=len(national.recent), crest=crest_said.usable)
    return report


def write_national(conn: sqlite3.Connection, report: Report) -> None:
    """Write what a run read, all at once. A country has one men's national team: a team that is another
    article than before takes the place of the one read before, with its list and badge. A list is replaced
    whole; a team whose article has no list keeps the list read before. A badge that is the same picture as
    before keeps Samer's word on it."""
    with conn:
        for team, players in report.teams:
            conn.execute(
                "INSERT INTO countries (country_id, name, iso2, confederation, source) VALUES (?, ?, ?, ?, ?) ON CONFLICT (country_id) DO NOTHING",
                (team.country_id, team.country_name, team.country_id[:2], team.confederation_of_country, SOURCE),
            )
            for (old,) in conn.execute("SELECT team_id FROM national_teams WHERE country_id = ? AND team_id <> ?", (team.country_id, team.team_id)).fetchall():
                conn.execute("DELETE FROM national_squads WHERE team_id = ?", (old,))
                conn.execute("DELETE FROM national_assets WHERE team_id = ?", (old,))
                conn.execute("DELETE FROM national_teams WHERE team_id = ?", (old,))
            conn.execute(
                """
                INSERT INTO national_teams (team_id, country_id, name, fifa_code, confederation, zone, source, source_id, source_url, fifa_rank, captain,
                  color1, color2, color3)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (team_id) DO UPDATE SET
                  country_id = excluded.country_id, name = excluded.name, fifa_code = excluded.fifa_code, confederation = excluded.confederation,
                  zone = excluded.zone, source = excluded.source, source_id = excluded.source_id, source_url = excluded.source_url,
                  fifa_rank = excluded.fifa_rank, captain = excluded.captain,
                  color1 = excluded.color1, color2 = excluded.color2, color3 = excluded.color3
                """,
                (
                    team.team_id, team.country_id, team.name, team.fifa_code, team.confederation, team.zone, SOURCE, team.source_id, team.source_url,
                    team.fifa_rank, team.captain, *(list(team.colors) + [None, None, None])[:3],
                ),
            )
            if players is None:
                continue
            conn.execute("DELETE FROM national_squads WHERE team_id = ?", (team.team_id,))
            conn.executemany(
                """
                INSERT INTO national_squads (team_id, listed, called, name, number, position, born, caps, goals, club, club_article, source_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (team.team_id, p.listed, p.called, p.name, p.number, p.position, p.born, p.caps, p.goals, p.club, p.club_article, p.source_id)
                    for p in players
                ],
            )
        crest_reader.write_crests(conn, report.crests, table="national_assets", key="team_id")


def teams_asked(seed: list[SeedTeam], codes: list[str]) -> tuple[list[SeedTeam], list[str]]:
    """The teams of the seed a run asks for: every one for "all", else the countries named, in the seed's order.
    The second list is the codes the seed does not have."""
    wanted = [code.upper() for code in codes]
    if "ALL" in wanted:
        return list(seed), []
    have = {team.country for team in seed}
    return [team for team in seed if team.country in wanted], [code for code in dict.fromkeys(wanted) if code not in have]
