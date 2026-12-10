"""A crawl: from a seed to a bundle (CLAUDE.md section 9).

A seed names a country and the Wikipedia articles of its leagues. From each league's page
the crawl goes to the season that is on now, to the one before it when the current one is
not over, and to the page of every club those two name. That is all it asks for. What it
read becomes a bundle (bundle.py), which is the one way into world.db.

Pages come through a Fetcher, so they are kept on disk: run the same crawl with an offline
fetcher and it builds the same bundle with no network.

It reads what the pages say and makes nothing up. A table whose places it cannot read
one by one is left out, and the report says so.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import BUNDLE_FORMAT
from . import wikipedia as wiki
from .fetch import Fetcher, Missing, Page

SEED_FORMAT = "compforge-seed/1"
#: The `source` of the bundles a crawl writes. A club is `wikipedia:<its Wikidata item>` in world.db.
SOURCE = "wikipedia"

_COUNTRY = re.compile(r"^[A-Z]{2}(-[A-Z]{3})?$")


class CrawlError(Exception):
    """The crawl cannot go on: the seed is wrong, or a page it stands on is not what it should be."""


@dataclass(frozen=True)
class SeedLeague:
    article: str
    #: Only for a page that does not say its level.
    tier: int | None = None
    women: bool = False
    #: Only for a page that does not link its current season: that season's article.
    season: str | None = None


@dataclass(frozen=True)
class Seed:
    country_id: str
    country_name: str
    confederation: str | None
    leagues: tuple[SeedLeague, ...]


@dataclass
class Report:
    #: The articles that were read, in the order they were needed.
    pages: list[str] = field(default_factory=list)
    #: What somebody should look at.
    notes: list[str] = field(default_factory=list)


def parse_seed(data: Any, where: str = "seed") -> Seed:
    if not isinstance(data, dict) or data.get("format") != SEED_FORMAT:
        raise CrawlError(f'{where}: "format" must be "{SEED_FORMAT}"')
    if data.get("source") != SOURCE:
        raise CrawlError(f'{where}: "source" must be "{SOURCE}", the one source a crawl reads')
    country = data.get("country")
    if not isinstance(country, dict) or not isinstance(country.get("id"), str) or not _COUNTRY.match(country["id"]):
        raise CrawlError(f'{where}: "country" needs an "id" such as "EG" (or "GB-SCT" for a British association)')
    if not isinstance(country.get("name"), str) or country["name"].strip() == "":
        raise CrawlError(f'{where}: "country" needs its "name"')
    confederation = country.get("confederation")
    if confederation is not None and not isinstance(confederation, str):
        raise CrawlError(f'{where}: "confederation" must be text')
    leagues: list[SeedLeague] = []
    raw_leagues = data.get("leagues")
    if not isinstance(raw_leagues, list) or not raw_leagues:
        raise CrawlError(f'{where}: "leagues" must list at least one league')
    for i, raw in enumerate(raw_leagues):
        at = f"{where}: leagues[{i}]"
        if not isinstance(raw, dict) or not isinstance(raw.get("article"), str) or raw["article"].strip() == "":
            raise CrawlError(f'{at} needs its "article": the title of the league\'s Wikipedia article')
        if any(ch in raw["article"] for ch in "?#[]{}|<>") or "://" in raw["article"]:
            raise CrawlError(f'{at}: "article" is a title such as "Egyptian Premier League", not an address')
        tier = raw.get("tier")
        if tier is not None and (isinstance(tier, bool) or not isinstance(tier, int) or tier < 1):
            raise CrawlError(f'{at}: "tier" must be a whole number, 1 for the top flight')
        women = raw.get("women", False)
        if not isinstance(women, bool):
            raise CrawlError(f'{at}: "women" must be true or false')
        season = raw.get("season")
        if season is not None and (not isinstance(season, str) or season.strip() == ""):
            raise CrawlError(f'{at}: "season" must be the title of a season\'s article')
        leagues.append(SeedLeague(article=raw["article"].strip(), tier=tier, women=women, season=None if season is None else season.strip()))
    return Seed(country_id=country["id"], country_name=country["name"].strip(), confederation=confederation, leagues=tuple(leagues))


def read_seed(path: str | Path) -> Seed:
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        raise CrawlError(f"{path} is not JSON: {e.msg} (line {e.lineno}, column {e.colno})") from e
    return parse_seed(data, str(path))


def seed_json(seed: Seed) -> dict[str, Any]:
    """A seed as its file has it: what `parse_seed` reads back as the same seed. A key a league does not need is
    left out (a level only for a page that does not say it, as a seed written by hand has it)."""
    country: dict[str, Any] = {"id": seed.country_id, "name": seed.country_name}
    if seed.confederation is not None:
        country["confederation"] = seed.confederation
    leagues: list[dict[str, Any]] = []
    for league in seed.leagues:
        entry: dict[str, Any] = {"article": league.article}
        if league.tier is not None:
            entry["tier"] = league.tier
        if league.women:
            entry["women"] = True
        if league.season is not None:
            entry["season"] = league.season
        leagues.append(entry)
    return {"format": SEED_FORMAT, "source": SOURCE, "country": country, "leagues": leagues}


# ---------------------------------------------------------------------------
# clubs
# ---------------------------------------------------------------------------


@dataclass
class _Club:
    id: str
    #: The article about it, when there is one.
    title: str | None
    page: wiki.ClubPage | None
    #: The words it goes by in league tables, the newest season first, and in the seasons' lists of clubs.
    table_names: list[str] = field(default_factory=list)
    list_names: list[str] = field(default_factory=list)

    def name(self) -> str:
        """The name people use. League tables are the most even about it ("Al Ahly", "Pyramids"); the head
        of a club's infobox and the title of its article often carry more ("... SC", a translation)."""
        named = self.table_names or self.list_names
        if named:
            return named[0]
        if self.page is not None and self.page.name:
            return self.page.name
        return self.title or self.id


class _Clubs:
    """Who is who: one club under every title and name the pages use for it."""

    def __init__(self, fetcher: Fetcher, report: Report) -> None:
        self._fetcher = fetcher
        self._report = report
        self._by_title: dict[str, str] = {}
        self.clubs: dict[str, _Club] = {}
        self.fetched: list[str] = []

    def of(self, link: wiki.Link | None, name: str, *, in_table: bool) -> str:
        """The id of the club a link (or, with no link, a name) stands for. Its page is read the first time."""
        if link is None or link.missing:
            # No article: the name is all there is to know it by.
            key = "name:" + (link.title if link is not None else name)
            self.clubs.setdefault(key, _Club(id=key, title=None, page=None))
            self._named(key, link.text if link is not None else name, in_table)
            return key
        if link.title not in self._by_title:
            self._by_title[link.title] = self._read(link.title)
        key = self._by_title[link.title]
        self._named(key, link.text, in_table)
        return key

    def known(self, link: wiki.Link | None, name: str) -> str | None:
        """The id of a club that was met before, by its link or by its name. No page is read for it."""
        if link is None or link.missing:
            key = "name:" + (link.title if link is not None else name)
            return key if key in self.clubs else None
        return self._by_title.get(link.title)

    def _named(self, key: str, name: str, in_table: bool) -> None:
        names = self.clubs[key].table_names if in_table else self.clubs[key].list_names
        if name and name not in names:
            names.append(name)

    def _read(self, title: str) -> str:
        try:
            fetched = self._fetcher.get(wiki.url_for(title))
        except Missing:
            self._report.notes.append(f'"{title}" is linked as a club and the wiki has no such article: it is known by its name only.')
            key = "name:" + title
            self.clubs.setdefault(key, _Club(id=key, title=None, page=None))
            return key
        self._report.pages.append(title)
        self.fetched.append(fetched.fetched)
        page = wiki.read_club(fetched.text)
        if page is None:
            raise CrawlError(f'"{title}" did not come back as an article page.')
        # The article's own title and item: two links that lead to one article are one club.
        key = page.facts.item or ("title:" + page.facts.title)
        if page.facts.item is None:
            self._report.notes.append(f'"{page.facts.title}" has no Wikidata item: it is known by its title.')
        if key not in self.clubs:
            self.clubs[key] = _Club(id=key, title=page.facts.title, page=page)
            if page.name is None:
                self._report.notes.append(f'"{page.facts.title}" has no infobox: only what the season pages say about it is known.')
        self._by_title[page.facts.title] = key
        return key


def _player(player: wiki.SquadPlayer) -> dict[str, Any]:
    """A player of a squad list as a bundle has him: what the list says, and nothing where it says nothing."""
    entry: dict[str, Any] = {"name": player.name}
    for key, value in (("number", player.number), ("position", player.position), ("nation", player.nation)):
        if value is not None:
            entry[key] = value
    if player.article is not None:
        entry["id"] = "title:" + player.article
    return entry


def _place(words: str | None) -> str | None:
    """Words without what is added in brackets at their end: "Port Said (Al Dawahy)" is "Port Said"."""
    if words is None:
        return None
    return re.sub(r"\s*\([^)]*\)\s*$", "", words).strip() or None


# ---------------------------------------------------------------------------
# seasons
# ---------------------------------------------------------------------------


def _games(rows: list[dict[str, Any]]) -> int | None:
    """How often each pair met, worked out from the games played: only when every club played the same
    number and it is a whole number of rounds."""
    played = {row.get("played") for row in rows}
    if len(rows) < 2 or len(played) != 1 or None in played:
        return None
    games, rest = divmod(next(iter(played)), len(rows) - 1)
    return games if rest == 0 and games >= 1 else None


def _season(
    page: wiki.SeasonPage, clubs: _Clubs, report: Report, name: str, read_on: str
) -> tuple[dict[str, Any], list[tuple[str, wiki.ListedClub]], dict[str, wiki.KitDeal]]:
    """A season as a bundle has it, its own list of clubs with where each plays, and what its page says
    about its clubs' kits. `read_on` is the day its page was read ("2026-12-03"): a season is over or not
    on a day."""
    assert page.season is not None
    label = f"{name} {page.season.label}"
    listed: list[tuple[str, wiki.ListedClub]] = []
    for entry in page.clubs:
        key = clubs.of(entry.club, entry.name, in_table=False)
        if all(key != k for k, _e in listed):
            listed.append((key, entry))
    order = [key for key, _entry in listed]

    tables: list[tuple[str, list[dict[str, Any]]]] = []
    for table in page.tables:
        what = f"{label}, {table.stage}" if table.stage else label
        rows: list[dict[str, Any]] = []
        for row in table.rows:
            key = clubs.of(row.club, row.name, in_table=True)
            entry: dict[str, Any] = {"position": row.position, "club": key}
            for field_name, value in (
                ("played", row.played), ("won", row.won), ("drawn", row.drawn), ("lost", row.lost),
                ("goalsFor", row.goals_for), ("goalsAgainst", row.goals_against), ("points", row.points), ("note", row.note),
            ):  # fmt: skip
                if value is not None:
                    entry[field_name] = value
            rows.append(entry)
        places = [row["position"] for row in rows]
        if places != list(range(1, len(rows) + 1)):
            report.notes.append(f"{what}: the places do not run from 1 to {len(rows)} one by one ({places}), so this table is left out.")
            continue
        if len({row["club"] for row in rows}) != len(rows):
            report.notes.append(f"{what}: a club is in this table twice, so the table is left out.")
            continue
        tables.append((table.stage, rows))
        for row in rows:
            if row["club"] not in order:
                if listed:
                    report.notes.append(f"{what}: {clubs.clubs[row['club']].name()} is in the table and not in the season's list of clubs.")
                order.append(row["club"])
    if not order:
        raise CrawlError(f'"{page.facts.title}" names no clubs: no list of clubs and no league table could be read.')

    finished = page.over_by(read_on)
    if page.names_champions and not finished:
        until = "have no end yet" if page.ends is None or page.open_ended else f"run to {page.ends}"
        report.notes.append(f"{label}: its page names the champions, and its dates {until} (read on {read_on}). It is taken as not over, so its table is not a final one.")
    fmt: dict[str, Any] = {"teams": len(order)}
    if finished:
        fmt["champion"] = True
    marked = {row["club"] for _stage, rows in tables for row in rows if "Relegated" in str(row.get("note", "")).split("; ")}
    if page.relegated:
        fmt["relegation"] = len(page.relegated)
    elif finished and marked:
        fmt["relegation"] = len(marked)
    if page.promoted:
        fmt["promotion"] = len(page.promoted)
    if len(tables) == 1 and finished:
        games = _games(tables[0][1])
        if games is not None:
            fmt["games"] = games
    if len(tables) > 1:
        stages = []
        for stage, rows in tables:
            said: dict[str, Any] = {"name": stage, "teams": len(rows)}
            games = _games(rows) if finished else None
            if games is not None:
                said["games"] = games
            stages.append(said)
        fmt["stages"] = stages

    season: dict[str, Any] = {"season": page.season.year, "label": page.season.label, "finished": finished, "format": fmt, "clubs": order}
    if len(tables) == 1 and tables[0][0] == "":
        season["table"] = tables[0][1]
    elif tables:
        season["tables"] = [{"stage": stage, "rows": rows} for stage, rows in tables]

    # The kit table speaks of the season's own clubs. A row about anybody else is said and left out:
    # no page is read for a club only this table names.
    wears: dict[str, wiki.KitDeal] = {}
    for deal in page.kits:
        key = clubs.known(deal.club, deal.name)
        if key is None or key not in order:
            report.notes.append(f"{label}: {deal.name} is in the table of kits and not among the season's clubs, so that row is left out.")
        else:
            wears.setdefault(key, deal)
    return season, listed, wears


# ---------------------------------------------------------------------------
# the crawl
# ---------------------------------------------------------------------------


def crawl(seed: Seed, fetcher: Fetcher) -> tuple[dict[str, Any], Report]:
    """Read what a seed names and give it back as a bundle (a dict, ready for bundle.parse_bundle)."""
    report = Report()
    clubs = _Clubs(fetcher, report)
    fetched: list[str] = []
    competitions: list[dict[str, Any]] = []
    #: club id -> what the newest season's list says about it
    where: dict[str, wiki.ListedClub] = {}
    #: club id -> what the page of its league's newest season says about its kit
    wears: dict[str, wiki.KitDeal] = {}

    def article(title: str) -> Page:
        page = fetcher.get(wiki.url_for(title))
        report.pages.append(title)
        fetched.append(page.fetched)
        return page

    for wanted in seed.leagues:
        try:
            league = wiki.read_league(article(wanted.article).text)
        except Missing:
            raise CrawlError(f'The seed names "{wanted.article}" and the wiki has no such article.') from None
        if league is None:
            raise CrawlError(f'"{wanted.article}" did not come back as an article page.')
        if league.country is not None and league.country.lower() != seed.country_name.lower():
            report.notes.append(f'{league.name}: its page says the country is "{league.country}", and the seed says "{seed.country_name}".')
        tier = wanted.tier if wanted.tier is not None else league.tier
        if tier is None:
            raise CrawlError(f'"{league.facts.title}" does not say which level of the pyramid it is. Put "tier" on it in the seed.')

        first = wanted.season or (league.current.title if league.current is not None and not league.current.missing else None)
        seasons: list[dict[str, Any]] = []
        if first is None:
            report.notes.append(f"{league.name}: its page links no current season, so no season was read. Name one in the seed (\"season\").")
        else:
            titles = [first]
            while titles and len(seasons) < 2:
                title = titles.pop(0)
                try:
                    got = article(title)
                except Missing:
                    report.notes.append(f'{league.name}: the wiki has no article "{title}".')
                    continue
                page = wiki.read_season(got.text)
                if page is None or page.season is None:
                    report.notes.append(f'{league.name}: "{title}" does not say which season it is, so it was not read.')
                    continue
                if any(s["season"] == page.season.year for s in seasons):
                    continue
                season, listed, kits = _season(page, clubs, report, league.name, got.fetched[:10])
                if not seasons:
                    # Only the newest season says what a club wears now: the one before it is last year's kit.
                    for key, deal in kits.items():
                        wears.setdefault(key, deal)
                seasons.append(season)
                for key, entry in listed:
                    where.setdefault(key, entry)  # the newest season is read first, and it is the one that counts
                # The season before is read only when this one has no final table yet.
                if not season["finished"] and len(seasons) == 1 and page.previous is not None and not page.previous.missing:
                    titles.append(page.previous.title)
            if seasons and league.clubs is not None and league.clubs != len(seasons[0]["clubs"]):
                report.notes.append(
                    f"{league.name}: its page says {league.clubs} clubs, and {len(seasons[0]['clubs'])} are listed for {seasons[0]['label']}."
                )

        competition: dict[str, Any] = {
            "id": league.facts.item or ("title:" + league.facts.title),
            "country": seed.country_id,
            "name": league.name,
            "kind": "league",
            "tier": tier,
            "url": wiki.url_for(league.facts.title),
            "seasons": sorted(seasons, key=lambda s: s["season"]),
        }
        if wanted.women:
            competition["women"] = True
        if league.facts.item is None:
            report.notes.append(f'"{league.facts.title}" has no Wikidata item: it is known by its title.')
        competitions.append(competition)

    out_clubs: list[dict[str, Any]] = []
    #: The clubs of each league's newest season: the ones a missing squad list is worth a word about.
    newest = {key for competition in competitions for key in (competition["seasons"][-1]["clubs"] if competition["seasons"] else [])}
    without: list[str] = []
    for key, club in clubs.clubs.items():
        page = club.page
        listed_as = where.get(key)
        entry: dict[str, Any] = {"id": key, "country": seed.country_id, "name": club.name()}
        values = {
            "officialName": page.official_name if page is not None else None,
            "shortName": _place(page.short_name) if page is not None else None,
            "city": _place(listed_as.location) if listed_as is not None else None,
            "stadium": (listed_as.stadium if listed_as is not None else None) or (page.stadium if page is not None else None),
            "capacity": (listed_as.capacity if listed_as is not None else None) or (page.capacity if page is not None else None),
            "founded": page.founded if page is not None and page.founded is not None and 1800 <= page.founded <= 2100 else None,
            "url": wiki.url_for(club.title) if club.title is not None else None,
        }
        entry.update({k: v for k, v in values.items() if v is not None})
        if page is not None and page.colors:
            entry["colors"] = list(page.colors)
        # Kit maker and sponsor: the season's table first, then the club's own page. "" says there is
        # nobody; a key that is left out says nothing, and the loader then leaves what it has.
        deal = wears.get(key)
        for name, by_season, by_page in (
            ("kitMaker", deal.maker if deal is not None else None, page.kit_maker if page is not None else None),
            ("sponsor", deal.sponsor if deal is not None else None, page.sponsor if page is not None else None),
        ):
            said = by_season if by_season is not None else by_page
            if said is not None:
                entry[name] = said
        if page is not None and page.squad:
            entry["squad"] = [_player(player) for player in page.squad]
        elif key in newest:
            without.append(club.name())
        out_clubs.append(entry)
    if without:
        report.notes.append(f"No squad list was found on the page of: {', '.join(without)}.")

    fetched.extend(clubs.fetched)
    country: dict[str, Any] = {"id": seed.country_id, "name": seed.country_name}
    if seed.confederation:
        country["confederation"] = seed.confederation
    bundle: dict[str, Any] = {
        "format": BUNDLE_FORMAT,
        "source": SOURCE,
        "retrieved": max(fetched)[:10] if fetched else None,
        "countries": [country],
        "clubs": out_clubs,
        "competitions": competitions,
    }
    return bundle, report
