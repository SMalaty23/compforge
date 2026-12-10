"""A whole crawl, from a seed to world.db, against a site that exists only in the test. No network."""

from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from typing import Any

from compforge_scraper import fetch, snapshot
from compforge_scraper import wikipedia as wiki
from compforge_scraper.bundle import parse_bundle
from compforge_scraper.cli import SEEDS, main
from compforge_scraper.crawl import CrawlError, parse_seed, read_seed
from compforge_scraper.fetch import Reply

from . import pages
from .fakes import FakeWorld, html

ROBOTS_URL = "https://en.wikipedia.org/robots.txt"
LEAGUE_URL = wiki.url_for(pages.LEAGUE)
NOW_URL = wiki.url_for(pages.NOW)
BEFORE_URL = wiki.url_for(pages.BEFORE)
HARBOUR_URL = wiki.url_for("Harbour City F.C.")
PORT_URL = wiki.url_for("Port Vale Bay A.F.C.")
NORTHGATE_URL = wiki.url_for("Northgate United")
NORTHGATE_SHORT_URL = wiki.url_for("Northgate")
QUARRY_URL = wiki.url_for("Quarry Town")
RIVERSIDE_URL = wiki.url_for("Riverside Athletic")

#: What a crawl of Testland asks for, in this order: the league, the season that is on and the clubs it
#: lists, then the season before (the current one has no final table) and the clubs only that one names.
ASKED = [ROBOTS_URL, LEAGUE_URL, NOW_URL, HARBOUR_URL, NORTHGATE_URL, PORT_URL, RIVERSIDE_URL, BEFORE_URL, QUARRY_URL, NORTHGATE_SHORT_URL]

RELEGATED = "Relegated; Relegation to the Second Division"


def row(position: int, club: str, played: int, won: int, drawn: int, lost: int, goals_for: int, goals_against: int, points: int, note: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "position": position, "club": club, "played": played, "won": won, "drawn": drawn, "lost": lost,
        "goalsFor": goals_for, "goalsAgainst": goals_against, "points": points,
    }  # fmt: skip
    if note is not None:
        out["note"] = note
    return out


#: The bundle a crawl of Testland makes.
BUNDLE: dict[str, Any] = {
    "format": "compforge-world/1",
    "source": "wikipedia",
    "retrieved": "2026-12-03",
    "countries": [{"id": "ZZ", "name": "Testland", "confederation": "UEFA"}],
    "clubs": [
        {
            "id": "Q9000011", "country": "ZZ", "name": "Harbour City", "officialName": "Harbour City Football Club", "shortName": "HAR",
            # "Bayside (Old Port)" on the season's page: the district in brackets is left off.
            "city": "Bayside", "stadium": "Quay Road", "capacity": 21000, "founded": 1899, "url": HARBOUR_URL, "colors": ["#0a3d91", "#ffffff"],
            # The list under "Current squad", both halves; the players out on loan and the academy's are not the squad.
            "squad": [
                {"name": "Adam Keeper", "number": 1, "position": "GK", "nation": "TLD", "id": "title:Adam Keeper"},
                {"name": "Ben Stopper", "number": 4, "position": "DF", "nation": "TLD"},
                {"name": "Carl Middle", "number": 8, "position": "MF", "nation": "NRD", "id": "title:Carl Middle (footballer)"},
                {"name": "Dan Forward", "position": "FW", "nation": "TLD", "id": "title:Dan Forward"},
                {"name": "Dino", "number": 10, "position": "FW", "nation": "TLD", "id": "title:Dino Example"},
                {"name": "Eli Younger", "number": 21, "nation": "TLD"},
            ],
        },
        {
            # Linked as "Northgate United" and as "Northgate", which redirects: one club. Its page heads its box
            # "Northgate United (The Gate)" and gives "NGU (or Gate)" as its short name.
            "id": "Q9000013", "country": "ZZ", "name": "Northgate United", "officialName": "Northgate United Association Football Club",
            "shortName": "NGU", "city": "Northgate", "stadium": "The Gatehouse", "capacity": 9400, "founded": 1921, "url": NORTHGATE_URL,
            "colors": ["#00843d"],
            "squad": [
                {"name": "Gil Gloves", "number": 1, "position": "GK", "nation": "TLD"},
                {"name": "Hal Striker", "number": 9, "position": "FW", "nation": "TLD", "id": "title:Hal Striker"},
            ],
        },
        {
            "id": "Q9000012", "country": "ZZ", "name": "Port Vale Bay", "officialName": "Port Vale Bay Association Football Club",
            "city": "Port Vale", "stadium": "Vale Park", "capacity": 12150, "founded": 1907, "url": PORT_URL,
        },
        # An article the wiki's data has no item for is known by its title.
        {"id": "title:Riverside Athletic", "country": "ZZ", "name": "Riverside Athletic", "city": "Riverside", "stadium": "Mill Lane", "capacity": 4000, "founded": 2019, "url": RIVERSIDE_URL},
        # A club with no article is known by its name, and by what the season's page says about it.
        {"id": "name:Old Mill F.C.", "country": "ZZ", "name": "Old Mill", "city": "Millbrook", "stadium": "The Wheel", "capacity": 2500},
        # An article with no infobox.
        {"id": "Q9000014", "country": "ZZ", "name": "Quarry Town", "city": "Quarry Hill", "stadium": "Stone Road", "capacity": 6000, "url": QUARRY_URL},
    ],
    "competitions": [
        {
            "id": "Q9000001", "country": "ZZ", "name": "Testland First Division", "kind": "league", "tier": 1, "url": LEAGUE_URL,
            "seasons": [
                {
                    "season": 2025, "label": "2025/26", "finished": True,
                    "format": {"teams": 5, "champion": True, "relegation": 2, "games": 2},
                    "clubs": ["Q9000011", "Q9000013", "name:Old Mill F.C.", "Q9000012", "Q9000014"],
                    "table": [
                        row(1, "Q9000011", 8, 6, 1, 1, 17, 6, 19, "Champions; Qualification for the Continental Cup"),
                        row(2, "Q9000012", 8, 5, 1, 2, 12, 8, 16),
                        row(3, "Q9000013", 8, 3, 2, 3, 9, 9, 10),
                        row(4, "Q9000014", 8, 2, 1, 5, 7, 13, 7, RELEGATED),
                        row(5, "name:Old Mill F.C.", 8, 1, 1, 6, 5, 14, 4, RELEGATED),
                    ],
                },
                {
                    "season": 2026, "label": "2026/27", "finished": False,
                    "format": {"teams": 4},
                    "clubs": ["Q9000011", "Q9000013", "Q9000012", "title:Riverside Athletic"],
                    "table": [
                        row(1, "Q9000012", 2, 2, 0, 0, 5, 1, 6, "Qualification for the Continental Cup"),
                        row(2, "Q9000011", 2, 1, 1, 0, 3, 2, 4),
                        row(3, "title:Riverside Athletic", 2, 0, 1, 1, 1, 3, 1),
                        row(4, "Q9000013", 2, 0, 0, 2, 1, 4, 0, "Relegation to the Second Division"),
                    ],
                },
            ],
        }
    ],
}  # fmt: skip


def dump(path: Path) -> dict[str, list[tuple[Any, ...]]]:
    """Every row of every table."""
    conn = sqlite3.connect(path)
    try:
        names = [found[0] for found in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")]
        return {name: sorted((tuple(found) for found in conn.execute(f"SELECT * FROM {name}")), key=repr) for name in names}
    finally:
        conn.close()


class CrawlTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = self.dir / "data" / "world.db"
        self.bundle = self.dir / "data" / "bundles" / "wikipedia-ZZ.json"
        self.world = FakeWorld(wiki.HOST, pages.ROBOTS)
        for url, text in pages.site().items():
            self.world.answer(url, html(text))
        self.seed = self.seed_file(pages.SEED)

    def seed_file(self, data: Any, name: str = "ZZ.json") -> Path:
        path = self.dir / name
        path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
        return path

    def crawl(self, *args: str | Path, network: dict[str, Any] | None = None) -> tuple[int, str, str]:
        """`world.py crawl` with these arguments, on the made-up site (or on `network`)."""
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(self.db), "crawl", *map(str, args)], network=network if network is not None else self.world.network())
        return code, out.getvalue(), err.getvalue()

    def no_network(self) -> dict[str, Any]:
        """A site that must not be asked: the test fails the moment something is."""

        def refuse(url: str, _headers: dict[str, str], _timeout: float) -> Reply:
            raise AssertionError(f"the network was asked for {url}")

        return {**self.world.network(), "transport": refuse}

    def written(self) -> dict[str, Any]:
        return json.loads(self.bundle.read_text(encoding="utf-8"))

    def season(self, year: int) -> dict[str, Any]:
        return next(s for s in self.written()["competitions"][0]["seasons"] if s["season"] == year)

    # -- the whole way ------------------------------------------------------------

    def test_a_country_is_read_into_a_bundle_and_the_database(self) -> None:
        code, out, err = self.crawl(self.seed)
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(self.written(), BUNDLE)
        self.assertIn("Asked the site 10 times; 0 pages came from the cache", out)
        self.assertIn("wikipedia-ZZ.json: 1 country, 1 competition with 2 seasons, 6 clubs with 8 players (source: wikipedia)", out)
        self.assertIn('look at this: "Riverside Athletic" has no Wikidata item: it is known by its title.', out)
        self.assertIn('look at this: "Quarry Town" has no infobox: only what the season pages say about it is known.', out)
        # Of the four clubs of the season that is on, two have a squad list on their page.
        self.assertIn("look at this: No squad list was found on the page of: Port Vale Bay, Riverside Athletic.", out)
        self.assertEqual(out.count("look at this:"), 3)

        conn = sqlite3.connect(self.db)
        self.addCleanup(conn.close)
        self.assertEqual(
            [found[0] for found in conn.execute("SELECT club_id FROM clubs ORDER BY club_id")],
            ["wikipedia:Q9000011", "wikipedia:Q9000012", "wikipedia:Q9000013", "wikipedia:Q9000014", "wikipedia:name:Old Mill F.C.", "wikipedia:title:Riverside Athletic"],
        )
        self.assertEqual(
            conn.execute("SELECT competition_id, country_id, name, kind, tier FROM competitions").fetchall(),
            [("wikipedia:Q9000001", "ZZ", "Testland First Division", "league", 1)],
        )
        self.assertEqual(conn.execute("SELECT season_id, finished, retrieved FROM season_state ORDER BY season_id").fetchall(), [(2025, 1, "2026-12-03"), (2026, 0, "2026-12-03")])
        self.assertEqual(
            conn.execute("SELECT position, club_id, points FROM standings WHERE season_id = 2025 AND position <= 2 ORDER BY position").fetchall(),
            [(1, "wikipedia:Q9000011", 19), (2, "wikipedia:Q9000012", 16)],
        )
        self.assertEqual(conn.execute("SELECT color1, color2, color3 FROM clubs WHERE club_id = 'wikipedia:Q9000011'").fetchone(), ("#0a3d91", "#ffffff", None))
        # Which club of the game each one is, is not the crawl's to say.
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM fc_team_map").fetchone()[0], 0)

    def test_the_site_is_asked_politely_and_for_nothing_it_does_not_need(self) -> None:
        self.assertEqual(self.crawl(self.seed)[0], 0)
        # robots.txt first; then every page once, the red link and the seasons nobody needs never.
        self.assertEqual(self.world.urls(), ASKED)
        for _second, url, headers in self.world.asked:
            self.assertEqual(headers, {"User-Agent": fetch.USER_AGENT, "Accept-Encoding": "gzip"}, url)
            self.assertNotIn("?", url)
        # One request at a time, three seconds after the answer to the one before.
        self.assertEqual([second for second, _url, _headers in self.world.asked], [3.0 * n for n in range(len(ASKED))])
        self.assertFalse((self.db.parent / "cache" / fetch.LOCK_NAME).exists())

    def test_it_is_built_again_from_the_cache_with_no_network(self) -> None:
        self.assertEqual(self.crawl(self.seed)[0], 0)
        bundle, rows = self.bundle.read_bytes(), dump(self.db)
        self.db.unlink()
        self.bundle.unlink()

        code, out, err = self.crawl(self.seed, "--offline", network=self.no_network())
        self.assertEqual((code, err), (0, ""))
        self.assertIn("Asked the site 0 times; 9 pages came from the cache", out)
        self.assertEqual(self.bundle.read_bytes(), bundle)
        self.assertEqual(dump(self.db), rows)
        self.assertGreater(len(rows["standings"]), 0)

    def test_a_second_run_asks_for_nothing_and_changes_nothing(self) -> None:
        self.assertEqual(self.crawl(self.seed)[0], 0)
        bundle, rows = self.bundle.read_bytes(), dump(self.db)
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertEqual(self.world.urls(), ASKED)
        self.assertIn("Asked the site 0 times", out)
        self.assertEqual((self.bundle.read_bytes(), dump(self.db)), (bundle, rows))

    def test_refresh_asks_for_every_page_again(self) -> None:
        self.assertEqual(self.crawl(self.seed)[0], 0)
        # The league table has moved on since.
        self.world.answer(NOW_URL, html(pages.season_now().replace(">Mill Lane<", ">New Mill Lane<")))
        self.assertEqual(self.crawl(self.seed, "--refresh")[0], 0)
        self.assertEqual(self.world.urls(), ASKED + ASKED[1:])  # robots.txt is a day good
        riverside = next(club for club in self.written()["clubs"] if club["id"] == "title:Riverside Athletic")
        self.assertEqual(riverside["stadium"], "New Mill Lane")

    def test_offline_with_an_empty_cache_says_what_to_do(self) -> None:
        code, _out, err = self.crawl(self.seed, "--offline", network=self.no_network())
        self.assertEqual(code, 3)
        self.assertIn("is not in the cache", err)
        self.assertIn("Run the crawl once without --offline", err)
        self.assertFalse(self.db.exists())

    def test_no_load_writes_the_bundle_and_leaves_the_database_alone(self) -> None:
        code, out, _err = self.crawl(self.seed, "--no-load")
        self.assertEqual(code, 0)
        self.assertEqual(self.written(), BUNDLE)
        self.assertFalse(self.db.exists())
        self.assertNotIn("Database:", out)

    def test_where_the_cache_and_the_bundles_go_can_be_said(self) -> None:
        code, _out, _err = self.crawl(self.seed, "--cache", self.dir / "pages", "--bundles", self.dir / "out")
        self.assertEqual(code, 0)
        self.assertTrue((self.dir / "out" / "wikipedia-ZZ.json").is_file())
        self.assertTrue((self.dir / "pages" / "en.wikipedia.org").is_dir())
        self.assertTrue((self.dir / "pages" / fetch.LOG_NAME).is_file())
        self.assertFalse((self.db.parent / "cache").exists())

    def test_the_bundle_it_writes_is_one_the_loader_takes(self) -> None:
        self.assertEqual(self.crawl(self.seed, "--no-load")[0], 0)
        bundle = parse_bundle(self.written())
        self.assertEqual(bundle.source, "wikipedia")
        self.assertEqual(len(bundle.clubs), 6)

    # -- when the site says no -----------------------------------------------------

    def test_a_page_that_is_refused_stops_the_crawl_and_the_next_run_goes_on(self) -> None:
        self.world.answer(QUARRY_URL, html("<html><body>Access denied. Automated requests are not allowed.</body></html>", 403))
        code, _out, err = self.crawl(self.seed)
        self.assertEqual(code, 3)
        self.assertIn("The crawl stopped, and nothing was loaded.", err)
        self.assertIn("it said 403", err)
        self.assertIn("nothing was worked around", err)
        self.assertIn("Automated requests are not allowed", err)  # what the site sent is passed on
        self.assertIn("run it again to go on from there", err)
        # It asked once, did not try again and did not go on to the next page.
        self.assertEqual(self.world.urls(), ASKED[:9])
        self.assertFalse(self.db.exists())
        self.assertFalse(self.bundle.exists())

        # Later the site answers again: only what is still missing is asked for.
        self.world.answer(QUARRY_URL, html(pages.site()[QUARRY_URL]))
        code, out, err = self.crawl(self.seed)
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(self.world.urls()[9:], [QUARRY_URL, NORTHGATE_SHORT_URL])
        self.assertIn("Asked the site 2 times; 7 pages came from the cache", out)
        self.assertEqual(self.written(), BUNDLE)

    def test_a_site_that_says_later_is_waited_for(self) -> None:
        self.world.answer(HARBOUR_URL, html("Too many requests", 429, **{"retry-after": "120"}), html(pages.harbour_page()))
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn("said 429 and to come back in 120 seconds: waiting 120 seconds", out)
        self.assertEqual(self.world.urls().count(HARBOUR_URL), 2)
        self.assertEqual(self.world.slept[:4], [3.0, 3.0, 3.0, 120.0])
        # For the rest of the run it goes at half the speed.
        self.assertEqual(set(self.world.slept[4:]), {6.0})
        self.assertEqual(self.written(), BUNDLE)

    def test_without_robots_txt_nothing_is_asked(self) -> None:
        self.world.answer(ROBOTS_URL, html("Service unavailable", 503))
        code, _out, err = self.crawl(self.seed)
        self.assertEqual(code, 3)
        self.assertEqual(set(self.world.urls()), {ROBOTS_URL})
        self.assertFalse(self.db.exists())
        self.assertIn("The crawl stopped", err)

    def test_what_robots_txt_closes_is_not_asked(self) -> None:
        self.world.answer(ROBOTS_URL, Reply(200, {"content-type": "text/plain"}, b"User-agent: *\nDisallow: /wiki/Quarry\n"))
        code, _out, err = self.crawl(self.seed)
        self.assertEqual(code, 3)
        self.assertNotIn(QUARRY_URL, self.world.urls())
        self.assertIn("robots.txt of en.wikipedia.org closes this address to programs", err)
        self.assertFalse(self.db.exists())

    # -- seeds ---------------------------------------------------------------------

    def test_a_seed_that_is_wrong_is_said_before_anything_is_asked(self) -> None:
        wrong: list[tuple[Any, str]] = [
            ({**pages.SEED, "format": "something-else/1"}, '"format" must be "compforge-seed/1"'),
            ({**pages.SEED, "source": "elsewhere"}, '"source" must be "wikipedia"'),
            ({**pages.SEED, "country": {"id": "Testland", "name": "Testland"}}, 'needs an "id" such as "EG"'),
            ({**pages.SEED, "country": {"id": "ZZ"}}, 'needs its "name"'),
            ({**pages.SEED, "leagues": []}, "must list at least one league"),
            ({**pages.SEED, "leagues": [{"article": "https://en.wikipedia.org/wiki/Testland_First_Division"}]}, "not an address"),
            ({**pages.SEED, "leagues": [{"article": "Testland First Division?action=raw"}]}, "not an address"),
            ({**pages.SEED, "leagues": [{"article": pages.LEAGUE, "tier": 0}]}, '"tier" must be a whole number'),
            ({**pages.SEED, "leagues": [{"article": pages.LEAGUE, "women": "yes"}]}, '"women" must be true or false'),
            ("{ not json", "is not JSON"),
        ]
        for n, (data, said) in enumerate(wrong):
            code, _out, err = self.crawl(self.seed_file(data, f"wrong-{n}.json"))
            self.assertEqual(code, 2, said)
            self.assertIn("Nothing was read.", err)
            self.assertIn(said, err)
        code, _out, err = self.crawl(self.dir / "nowhere.json")
        self.assertEqual(code, 2)
        self.assertIn("There is no seed file", err)
        # A country code stands for the seed that comes with the tools, when there is one.
        code, _out, err = self.crawl("QQ")
        self.assertEqual(code, 2)
        self.assertIn("QQ.json", err)
        self.assertEqual(self.world.urls(), [])

    def test_the_seeds_that_come_with_the_tools_are_right(self) -> None:
        # A country's seed is named by its code; national-teams.json is the seed of `world.py national` (test_national.py).
        files = sorted(file for file in SEEDS.glob("*.json") if file.name != "national-teams.json")
        self.assertIn(SEEDS / "EG.json", files)
        for file in files:
            self.assertEqual(read_seed(file).country_id, file.stem)
        egypt = read_seed(SEEDS / "EG.json")
        self.assertEqual((egypt.country_name, egypt.confederation), ("Egypt", "CAF"))
        self.assertEqual([league.article for league in egypt.leagues], ["Egyptian Premier League"])

    def test_a_seed_is_read_as_written(self) -> None:
        seed = parse_seed({**pages.SEED, "leagues": [{"article": " Testland Second Division ", "tier": 2, "women": True, "season": "2026 Testland Second Division"}]})
        (league,) = seed.leagues
        self.assertEqual((league.article, league.tier, league.women, league.season), ("Testland Second Division", 2, True, "2026 Testland Second Division"))
        with self.assertRaises(CrawlError):
            parse_seed([])

    def test_several_seeds_are_loaded_together_or_not_at_all(self) -> None:
        other = self.seed_file({**pages.SEED, "country": {"id": "YY", "name": "Otherland"}, "leagues": [{"article": "Otherland League"}]}, "YY.json")
        code, _out, err = self.crawl(self.seed, other)
        self.assertEqual(code, 2)
        self.assertIn('The seed names "Otherland League" and the wiki has no such article.', err)
        self.assertFalse(self.db.exists())
        self.assertFalse(self.bundle.exists())

    # -- what a page does not say ------------------------------------------------------

    def league_with(self, rows: list[tuple[str, str]], current: bool = True) -> None:
        wide = [f"<i>Current: {pages.link(pages.NOW)}</i>"] if current else []
        self.world.answer(LEAGUE_URL, html(pages.page(pages.LEAGUE, "Q9000001", pages.infobox(pages.LEAGUE, rows, wide))))

    def test_a_league_that_does_not_say_its_level_needs_it_in_the_seed(self) -> None:
        self.league_with([("Country", "Testland")])
        code, _out, err = self.crawl(self.seed)
        self.assertEqual(code, 2)
        self.assertIn('does not say which level of the pyramid it is. Put "tier" on it in the seed.', err)
        self.assertFalse(self.db.exists())

        seed = self.seed_file({**pages.SEED, "leagues": [{"article": pages.LEAGUE, "tier": 2, "women": True}]}, "tier.json")
        self.assertEqual(self.crawl(seed)[0], 0)
        competition = self.written()["competitions"][0]
        self.assertEqual((competition["tier"], competition["women"]), (2, True))

    def test_a_league_that_links_no_current_season(self) -> None:
        self.world.answer(LEAGUE_URL, html(pages.league_page(current=False)))
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn("look at this: Testland First Division: its page links no current season, so no season was read.", out)
        self.assertEqual(self.written()["competitions"][0]["seasons"], [])
        self.assertEqual(self.written()["clubs"], [])

        # The seed can name the season. It is over, so the one before it is not read.
        seed = self.seed_file({**pages.SEED, "leagues": [{"article": pages.LEAGUE, "season": pages.BEFORE}]}, "season.json")
        code, out, _err = self.crawl(seed)
        self.assertEqual(code, 0)
        self.assertEqual([s["season"] for s in self.written()["competitions"][0]["seasons"]], [2025])
        self.assertEqual(len(self.written()["clubs"]), 5)
        self.assertNotIn(NOW_URL, self.world.urls())
        self.assertNotIn(wiki.url_for("2024–25 Testland First Division"), self.world.urls())

    def test_what_does_not_add_up_is_said(self) -> None:
        self.world.answer(LEAGUE_URL, html(pages.league_page(clubs=18)))
        seed = self.seed_file({**pages.SEED, "country": {"id": "ZZ", "name": "Elsewhere"}}, "elsewhere.json")
        code, out, _err = self.crawl(seed)
        self.assertEqual(code, 0)
        self.assertIn('look at this: Testland First Division: its page says the country is "Testland", and the seed says "Elsewhere".', out)
        self.assertIn("look at this: Testland First Division: its page says 18 clubs, and 4 are listed for 2026/27.", out)

    def test_a_club_in_the_table_and_not_in_the_list_is_in_the_season(self) -> None:
        self.world.answer(NOW_URL, html(pages.season_now(extra_row=(5, pages.QUARRY, 2, 0, 0, 2, 0, 5, "0", None))))
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn("look at this: Testland First Division 2026/27: Quarry Town is in the table and not in the season's list of clubs.", out)
        season = self.season(2026)
        self.assertEqual(season["clubs"], ["Q9000011", "Q9000013", "Q9000012", "title:Riverside Athletic", "Q9000014"])
        self.assertEqual(season["format"], {"teams": 5})
        self.assertEqual(len(season["table"]), 5)

    def test_a_table_that_cannot_be_read_place_by_place_is_left_out(self) -> None:
        # A place is missing: the fifth club is written as sixth.
        self.world.answer(NOW_URL, html(pages.season_now(extra_row=(6, pages.QUARRY, 2, 0, 0, 2, 0, 5, "0", None))))
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn("look at this: Testland First Division 2026/27: the places do not run from 1 to 5 one by one ([1, 2, 3, 4, 6]), so this table is left out.", out)
        season = self.season(2026)
        self.assertNotIn("table", season)
        self.assertEqual(season["clubs"], BUNDLE["competitions"][0]["seasons"][1]["clubs"])  # the season's own list still counts

        # A club that is in a table twice.
        self.world.answer(NOW_URL, html(pages.season_now(extra_row=(5, pages.HARBOUR, 2, 0, 0, 2, 0, 5, "0", None))))
        code, out, _err = self.crawl(self.seed, "--refresh")
        self.assertEqual(code, 0)
        self.assertIn("look at this: Testland First Division 2026/27: a club is in this table twice, so the table is left out.", out)
        self.assertNotIn("table", self.season(2026))

    def test_champions_named_before_the_last_game_do_not_make_a_final_table(self) -> None:
        # The title is won, and the page says so; its dates say the season runs to May.
        early = (
            pages.season_now()
            .replace("21 August 2026 –", "21 August 2026 – 29 May 2027")
            .replace(f'<th scope="row" style="text-align: left;">{pages.PORT}</th>', f'<th scope="row" style="text-align: left;">{pages.marked(pages.PORT, "C")}</th>')
        )
        self.assertIn("(C)", early)
        self.world.answer(NOW_URL, html(early))
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn(
            "look at this: Testland First Division 2026/27: its page names the champions, and its dates run to 2027-05-29 (read on 2026-12-03). "
            "It is taken as not over, so its table is not a final one.",
            out,
        )
        season = self.season(2026)
        self.assertEqual((season["finished"], season["format"]), (False, {"teams": 4}))
        self.assertEqual(season["table"][0]["note"], "Champions; Qualification for the Continental Cup")
        # So the season before, which has a final table, is read as well.
        self.assertEqual(self.season(2025)["finished"], True)

    # -- kit makers and sponsors -----------------------------------------------------

    def kits_of(self) -> dict[str, tuple[Any, Any]]:
        """What the written bundle says about each club's kit: (kit maker, sponsor), "no word" where a key is left out."""
        return {club["name"]: (club.get("kitMaker", "no word"), club.get("sponsor", "no word")) for club in self.written()["clubs"]}

    def test_who_makes_a_kit_and_who_is_on_the_shirt(self) -> None:
        table = pages.kit_table(
            [
                [pages.HARBOUR, "A. Coach", "Adam Keeper", "Anchor", "Bay Ferries", "Quay Bank"],
                [pages.NORTHGATE, "B. Coach", "Gil Gloves", "Gatewear", "None", ""],
                # Only the maker is said for Port Vale Bay; Riverside's row says nothing at all.
                [pages.PORT, "C. Coach", "D. Captain", "Tidewear", "TBA", ""],
                [pages.RIVERSIDE, "E. Coach", "F. Captain", "", "", ""],
                # Not a club of this season: no page is read for it.
                [pages.link("Far Away F.C.", "Far Away"), "G. Coach", "H. Captain", "Anchor", "Nobody Ltd", ""],
            ]
        )
        self.world.answer(NOW_URL, html(pages.season_now(more=table)))
        # Last season's kits are last season's: the page of the season before is not asked about them.
        self.world.answer(BEFORE_URL, html(pages.season_before(more=pages.kit_table([[pages.QUARRY, "I. Coach", "J. Captain", "Stonewear", "Old Bank", ""]]))))
        # A club's own page says it too. The season's table comes first, and the page fills in what the table leaves open.
        own = pages.kit_history([["2019–2022", "Oldwear", "Old Bank"], ["2022–", "Tidewear Classic", "Vale Shipping"]])
        self.world.answer(PORT_URL, html(pages.club_page("Port Vale Bay A.F.C.", "Q9000012", "Port Vale Bay", [("Founded", "1907")], more=own)))

        code, out, err = self.crawl(self.seed)
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(
            self.kits_of(),
            {
                "Harbour City": ("Anchor", "Bay Ferries"),
                # "" says there is nobody on the shirt.
                "Northgate United": ("Gatewear", ""),
                "Port Vale Bay": ("Tidewear", "Vale Shipping"),
                "Riverside Athletic": ("no word", "no word"),
                "Old Mill": ("no word", "no word"),
                "Quarry Town": ("no word", "no word"),
            },
        )
        self.assertIn("look at this: Testland First Division 2026/27: Far Away is in the table of kits and not among the season's clubs, so that row is left out.", out)
        self.assertNotIn(wiki.url_for("Far Away F.C."), self.world.urls())
        self.assertEqual(self.world.urls(), ASKED)

        conn = sqlite3.connect(self.db)
        self.addCleanup(conn.close)
        self.assertEqual(
            conn.execute("SELECT name, kit_maker, sponsor FROM clubs WHERE kit_maker IS NOT NULL OR sponsor IS NOT NULL ORDER BY name").fetchall(),
            [("Harbour City", "Anchor", "Bay Ferries"), ("Northgate United", "Gatewear", ""), ("Port Vale Bay", "Tidewear", "Vale Shipping")],
        )

    def test_a_sponsor_that_changes_is_a_change_and_a_table_that_goes_is_not(self) -> None:
        def table(sponsor: str) -> str:
            return pages.kit_table([[pages.HARBOUR, "A. Coach", "Adam Keeper", "Anchor", sponsor, ""]])

        self.world.answer(NOW_URL, html(pages.season_now(more=table("Bay Ferries"))))
        self.assertEqual(self.crawl(self.seed)[0], 0)
        self.assertEqual(self.kits_of()["Harbour City"], ("Anchor", "Bay Ferries"))

        self.world.answer(NOW_URL, html(pages.season_now(more=table("Quay Bank"))))
        self.assertEqual(self.crawl(self.seed, "--refresh")[0], 0)
        self.assertEqual(self.kits_of()["Harbour City"], ("Anchor", "Quay Bank"))

        # The page drops its table: the bundle says nothing, and the database keeps what it had.
        self.world.answer(NOW_URL, html(pages.season_now()))
        self.assertEqual(self.crawl(self.seed, "--refresh")[0], 0)
        self.assertEqual(self.kits_of()["Harbour City"], ("no word", "no word"))
        conn = sqlite3.connect(self.db)
        self.addCleanup(conn.close)
        self.assertEqual(conn.execute("SELECT kit_maker, sponsor FROM clubs WHERE name = 'Harbour City'").fetchone(), ("Anchor", "Quay Bank"))

    # -- snapshots ---------------------------------------------------------------------

    def test_a_crawl_that_changes_the_world_keeps_a_snapshot(self) -> None:
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        (first,) = snapshot.listing(self.db)
        self.assertEqual(first.what, "crawl ZZ")
        self.assertIn(f"Snapshot {first.id}: the database as it is now", out)
        self.assertEqual(first.file.parent, self.db.parent / "snapshots")

        # The same pages again, from the cache and from the site: nothing changed, no snapshot.
        for args in ((), ("--refresh",)):
            code, out, _err = self.crawl(self.seed, *args)
            self.assertEqual(code, 0)
            self.assertIn(f"Nothing changed in what the database says about the world: it is as snapshot {first.id} has it.", out)
        self.assertEqual(snapshot.listing(self.db), [first])

        # The table has moved on: one more.
        self.world.answer(NOW_URL, html(pages.season_now(extra_row=(5, pages.QUARRY, 2, 0, 0, 2, 0, 5, "0", None))))
        self.assertEqual(self.crawl(self.seed, "--refresh")[0], 0)
        self.assertEqual([kept.what for kept in snapshot.listing(self.db)], ["crawl ZZ", "crawl ZZ"])
        self.assertEqual(snapshot.listing(self.db)[0], first)

    def test_a_crawl_that_loads_nothing_keeps_nothing(self) -> None:
        self.assertEqual(self.crawl(self.seed, "--no-load")[0], 0)
        self.assertEqual(snapshot.listing(self.db), [])

    def test_a_season_page_the_wiki_does_not_have(self) -> None:
        del self.world.answers[NOW_URL]
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn(f'look at this: Testland First Division: the wiki has no article "{pages.NOW}".', out)
        self.assertEqual(self.written()["competitions"][0]["seasons"], [])
        # That the page is not there is remembered: a second run does not ask again.
        asked = len(self.world.urls())
        self.assertEqual(self.crawl(self.seed)[0], 0)
        self.assertEqual(len(self.world.urls()), asked)

    def test_a_club_page_the_wiki_does_not_have_is_known_by_name(self) -> None:
        # Linked as if it had an article, and it has none (deleted since the season page was written).
        del self.world.answers[PORT_URL]
        code, out, _err = self.crawl(self.seed)
        self.assertEqual(code, 0)
        self.assertIn('look at this: "Port Vale Bay A.F.C." is linked as a club and the wiki has no such article: it is known by its name only.', out)
        port = next(club for club in self.written()["clubs"] if club["name"] == "Port Vale Bay")
        self.assertEqual(port, {"id": "name:Port Vale Bay A.F.C.", "country": "ZZ", "name": "Port Vale Bay", "city": "Port Vale", "stadium": "Vale Park", "capacity": 12150})
        self.assertEqual(self.season(2026)["table"][0]["club"], "name:Port Vale Bay A.F.C.")


if __name__ == "__main__":
    unittest.main()
