"""What CompForge's screens start (Samer, 9 Dec 2026: the scraper is a part of CompForge, on buttons): a country's
leagues found on Wikipedia's list of its confederation (`find`), a country read with no seed (`crawl --league`),
its seed kept next to the database once it is loaded, and the lines a program reads (`--app`).

On a made-up wiki: the list page below is in the shape of the real ones (a section headed with a country's name,
and in it a line "Top-level league: ..."), and its leagues and clubs are Testland's (pages.py).
"""

from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from typing import Any

from compforge_scraper import find as finder
from compforge_scraper import wikipedia as wiki
from compforge_scraper.cli import main
from compforge_scraper.crawl import read_seed, seed_json
from compforge_scraper.fetch import Reply

from . import pages
from .fakes import FakeWorld, html

SECOND = "Testland Second Division"


def league_list(confederation: str, sections: str, under: bool = False) -> str:
    """A confederation's list of top-division clubs. `under`: the countries one level down, as the UEFA list has them."""
    title = finder.LIST_TITLE.format(confederation)
    body = pages.heading(2, "Contents") + "<p>Lists of clubs.</p>"
    if under:
        body += pages.heading(2, "Full list by country")
    body += sections + pages.heading(2, "See also") + "<ul><li>" + pages.link("Association football") + "</li></ul>"
    return pages.page(title, "Q9200001", body)


def section(name: str, top: str, level: int = 2) -> str:
    """A country's section: its heading, its lines, and a table of clubs (whose links are no leagues)."""
    lines = f"<ul><li>Country: {name}</li><li>Football association: {pages.link(f'{name} Football Association')}</li><li>Top-level league: {top}</li></ul>"
    table = pages.wikitable(["Club", "City"], [[pages.link("Harbour City F.C.", "Harbour City"), "Harbour"]])
    return pages.heading(level, name) + lines + table


def second_division() -> str:
    rows = [
        ("Country", "Testland"),
        ("Number of clubs", "16"),
        ("Level on pyramid", "2"),
        ("Promotion to", pages.link(pages.LEAGUE)),
        ("Relegation to", pages.link("Testland Third Division", missing=True)),
    ]
    return pages.page(SECOND, "Q9000002", pages.infobox(SECOND, rows))


class AppTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = self.dir / "data" / "world.db"
        self.world = FakeWorld(wiki.HOST, pages.ROBOTS)
        for url, text in pages.site().items():
            self.world.answer(url, html(text))
        self.world.answer(wiki.url_for(SECOND), html(second_division()))
        # Testland as the UEFA list has a country: under "Full list by country", with its men's and women's leagues
        # one under the other and a line about a language that is no league.
        women = pages.link("Testland Women's League")
        nested = (
            "<ul>"
            f"<li>{pages.link(pages.LEAGUE)} (men)<ul><li>{pages.link('Testish language', 'Testish')}: Testlandligaen</li></ul></li>"
            f"<li>{women} (women)</li>"
            "</ul>"
        )
        self.uefa = league_list("UEFA", section("Northland", pages.link("Northland Premier League"), 3) + section("Testland", nested, 3), under=True)
        self.world.answer(wiki.url_for(finder.LIST_TITLE.format("UEFA")), html(self.uefa))

    def run_cli(self, *args: str | Path, network: dict[str, Any] | None = None) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(self.db), *map(str, args)], network=network if network is not None else self.world.network())
        return code, out.getvalue(), err.getvalue()

    def no_network(self) -> dict[str, Any]:
        def refuse(url: str, _headers: dict[str, str], _timeout: float) -> Reply:
            raise AssertionError(f"the network was asked for {url}")

        return {**self.world.network(), "transport": refuse}

    def found(self, out: str) -> dict[str, Any]:
        lines = [line for line in out.splitlines() if line.startswith("@found ")]
        self.assertEqual(len(lines), 1, out)
        return json.loads(lines[0][len("@found ") :])

    # -- find -----------------------------------------------------------------

    def test_a_countrys_top_league_is_found_on_its_list_and_the_leagues_below_on_their_articles(self) -> None:
        code, out, err = self.run_cli("--app", "find", "ZZ", "--name", "Testland", "--confederation", "UEFA")
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(
            self.found(out),
            {
                "country": "ZZ", "name": "Testland", "confederation": "UEFA",
                "list": "List of top-division football clubs in UEFA countries", "section": "Testland",
                "leagues": [
                    {"article": pages.LEAGUE, "name": pages.LEAGUE, "tier": 1, "tierSaid": True, "clubs": 4, "via": "list"},
                    {"article": SECOND, "name": SECOND, "tier": 2, "tierSaid": True, "clubs": 16, "via": "below"},
                ],
                "notes": [
                    "Not offered, a women's league: Testland Women's League. CompForge imports men's leagues.",
                    "Testland Second Division names Testland Third Division below it, and the wiki has no article about it.",
                ],
            },
        )  # fmt: skip
        # The list, then each league's article; one at a time, three seconds apart, robots.txt first.
        self.assertEqual(
            self.world.urls(),
            [self.world.robots_url, wiki.url_for(finder.LIST_TITLE.format("UEFA")), wiki.url_for(pages.LEAGUE), wiki.url_for(SECOND)],
        )
        self.assertEqual([second for second, _url, _headers in self.world.asked], [0.0, 3.0, 6.0, 9.0])
        self.assertIn("Testland First Division: level 1, 4 clubs. Its article: Testland First Division", out)
        # Nothing is written into the database: what is found is only offered.
        self.assertFalse(self.db.exists())

    def test_a_second_country_of_the_confederation_asks_the_site_for_nothing_more_than_its_leagues(self) -> None:
        self.assertEqual(self.run_cli("find", "ZZ", "--name", "Testland", "--confederation", "UEFA")[0], 0)
        code, out, _err = self.run_cli("--app", "find", "ZZ", "--name", "Testland", "--confederation", "UEFA", "--offline", network=self.no_network())
        self.assertEqual(code, 0)
        self.assertEqual([league["article"] for league in self.found(out)["leagues"]], [pages.LEAGUE, SECOND])
        self.assertIn("Asked the site 0 times; 3 pages came from the cache", out)

    def test_a_country_is_found_under_the_name_its_list_gives_it(self) -> None:
        # The seed of national teams calls KR "South Korea" (AFC); its list heads it "Korea Republic".
        afc = league_list("AFC", section("Korea Republic", pages.link(pages.LEAGUE)))
        self.world.answer(wiki.url_for(finder.LIST_TITLE.format("AFC")), html(afc))
        code, out, err = self.run_cli("--app", "find", "KR")
        self.assertEqual((code, err), (0, ""))
        said = self.found(out)
        self.assertEqual((said["name"], said["confederation"], said["section"]), ("South Korea", "AFC", "Korea Republic"))
        self.assertEqual(said["leagues"][0]["article"], pages.LEAGUE)

    def test_what_cannot_be_found_is_said(self) -> None:
        code, out, _err = self.run_cli("--app", "find", "QQ", "--name", "Nowhere", "--confederation", "UEFA")
        self.assertEqual(code, 0)
        said = self.found(out)
        self.assertEqual(said["leagues"], [])
        self.assertEqual(said["notes"], ['"List of top-division football clubs in UEFA countries" has no section headed "Nowhere". Type the league\'s article instead.'])
        # No confederation with a list: nothing is asked of the site at all.
        asked = len(self.world.asked)
        code, _out, err = self.run_cli("find", "QQ", "--name", "Nowhere")
        self.assertEqual(code, 2)
        self.assertIn("has no confederation that Wikipedia keeps a list of top-division clubs for", err)
        code, _out, err = self.run_cli("find", "QQ")
        self.assertEqual(code, 2)
        self.assertIn("The seed of national teams does not know QQ", err)
        self.assertEqual(len(self.world.asked), asked)

    def test_a_top_league_whose_article_cannot_be_had_is_still_offered_by_the_lists_word(self) -> None:
        self.assertEqual(self.run_cli("find", "ZZ", "--name", "Testland", "--confederation", "UEFA")[0], 0)
        (next(self.db.parent.joinpath("cache", wiki.HOST).glob("wiki_Testland_First_Division-*.meta.json"))).unlink()
        code, out, _err = self.run_cli("--app", "find", "ZZ", "--name", "Testland", "--confederation", "UEFA", "--offline", network=self.no_network())
        self.assertEqual(code, 0)
        said = self.found(out)
        self.assertEqual(said["leagues"], [{"article": pages.LEAGUE, "name": pages.LEAGUE, "tier": 1, "tierSaid": False, "clubs": None, "via": "list"}])

    def test_the_line_is_read_as_the_lists_write_it(self) -> None:
        # One line with several leagues, each a women's one by its name or by "(women)" right after it (the USA, Canada,
        # Austria); a line headed "Top professional leagues:" (Mexico) or "League:" (San Marino); and a red link.
        one_line = section(
            "Westland",
            f"{pages.link('Westland Major League')} (men), {pages.link('Westland Women’s League', 'National Women’s League')} (women) "
            f"and {pages.link('Westland Super League')} (women), {pages.link('Westland Frauen Liga')}",
        )
        self.assertEqual(
            [(league.title, league.women) for league in finder.top_leagues(one_line)],
            [("Westland Major League", False), ("Westland Women’s League", True), ("Westland Super League", True), ("Westland Frauen Liga", True)],
        )
        for label in ("Top professional leagues", "League", "Top-level leagues"):
            text = pages.heading(2, "Eastland") + f"<ul><li>Football association: {pages.link('Eastland FA')}</li><li>{label}: {pages.link('Eastland League')} (men)</li></ul>"
            self.assertEqual([league.title for league in finder.top_leagues(text)], ["Eastland League"], label)
        # A line that is no league's: the association, a ranking.
        text = pages.heading(2, "Eastland") + f"<ul><li>Football association: {pages.link('Eastland FA')}</li><li>League ranking: 4th</li></ul>"
        self.assertEqual(finder.top_leagues(text), [])
        red = pages.heading(2, "Eastland") + f"<ul><li>Top-level league: {pages.link('Eastland Premier', missing=True)}</li></ul>"
        self.assertEqual(finder.top_leagues(red), [])

    def test_a_section_is_read_to_its_end_and_no_further(self) -> None:
        part = finder.country_section(self.uefa, "Northland")
        assert part is not None
        self.assertEqual(part[1], "Northland")
        self.assertEqual([league.title for league in finder.top_leagues(part[0])], ["Northland Premier League"])
        self.assertIsNone(finder.country_section(self.uefa, "Southland"))
        # Accents and case do not keep a country from its heading.
        self.assertEqual(finder.names_for("Ivory Coast"), {"ivory coast", "cote d ivoire"})

    # -- crawl --league -------------------------------------------------------

    def test_a_country_with_no_seed_is_read_by_its_leagues_and_its_seed_is_kept(self) -> None:
        code, out, err = self.run_cli("crawl", "ZZ", "--league", pages.LEAGUE, "--name", "Testland", "--confederation", "UEFA")
        self.assertEqual((code, err), (0, ""))
        kept = self.db.parent / "seeds" / "ZZ.json"
        self.assertIn(f"Kept the seed of Testland: {kept}", out)
        self.assertEqual(json.loads(kept.read_text(encoding="utf-8")), pages.SEED)
        conn = sqlite3.connect(self.db)
        self.addCleanup(conn.close)
        self.assertEqual(conn.execute("SELECT name, tier FROM competitions").fetchall(), [(pages.LEAGUE, 1)])
        # The next reading of ZZ finds the seed next to the database, with no word about its leagues.
        code, out, err = self.run_cli("crawl", "ZZ", "--offline", network=self.no_network())
        self.assertEqual((code, err), (0, ""))
        self.assertIn(f"Testland: reading {pages.LEAGUE}", out)

    def test_a_seed_next_to_the_database_comes_before_the_one_that_comes_with_the_tools(self) -> None:
        kept = self.db.parent / "seeds" / "EG.json"
        kept.parent.mkdir(parents=True)
        kept.write_text(json.dumps({**pages.SEED, "country": {"id": "EG", "name": "Testland"}}), encoding="utf-8")
        code, out, err = self.run_cli("crawl", "EG", "--no-load")
        self.assertEqual((code, err), (0, ""))
        self.assertIn(f"Testland: reading {pages.LEAGUE}", out)

    def test_a_league_that_cannot_be_read_leaves_no_seed_behind(self) -> None:
        code, _out, err = self.run_cli("crawl", "ZZ", "--league", "Testland Fourth Division", "--name", "Testland")
        self.assertEqual(code, 2)
        self.assertIn('The seed names "Testland Fourth Division" and the wiki has no such article.', err)
        self.assertFalse((self.db.parent / "seeds").exists())

    def test_a_level_is_given_after_a_bar_and_kept_with_the_seed(self) -> None:
        code, _out, err = self.run_cli("crawl", "ZZ", "--league", f"{pages.LEAGUE} | 1", "--name", "Testland", "--confederation", "UEFA")
        self.assertEqual((code, err), (0, ""))
        seed = read_seed(self.db.parent / "seeds" / "ZZ.json")
        self.assertEqual([(league.article, league.tier) for league in seed.leagues], [(pages.LEAGUE, 1)])
        self.assertEqual(seed_json(seed)["leagues"], [{"article": pages.LEAGUE, "tier": 1}])

    def test_leagues_are_given_for_one_country_and_as_titles(self) -> None:
        for args, words in (
            (["ZZ", "EG", "--league", pages.LEAGUE], "--league reads one country"),
            (["ZZ", "--league", "https://en.wikipedia.org/wiki/X", "--name", "Testland"], "is a title such as"),
            (["ZZ", "--league", "A|B", "--name", "Testland"], "is not a league's article"),
            (["QQ", "--league", pages.LEAGUE], "The seed of national teams does not know QQ"),
        ):
            code, _out, err = self.run_cli("crawl", *args)
            self.assertEqual(code, 2, args)
            self.assertIn(words, err)
        self.assertEqual(self.world.asked, [])

    def test_for_the_app_what_to_do_is_what_to_press_not_a_command(self) -> None:
        code, _out, err = self.run_cli("--app", "crests", "ZZ")
        self.assertEqual(code, 1)
        self.assertIn('is not there yet. Read a country first: "Read a country" on the Import screen.', err)
        self.assertNotIn("world.py", err)
        # On the command line the command is said, as before.
        self.assertIn("Read a country first: world.py crawl EG", self.run_cli("crests", "ZZ")[2])
        self.assertEqual(self.run_cli("crawl", "ZZ", "--league", pages.LEAGUE, "--name", "Testland")[0], 0)
        code, _out, err = self.run_cli("--app", "crests", "QQ")
        self.assertEqual(code, 2)
        self.assertIn('read the country first ("Read a country" on the Import screen).', err)

    def test_for_the_app_a_crawl_says_every_article_it_has_read(self) -> None:
        code, out, err = self.run_cli("--app", "crawl", "ZZ", "--league", pages.LEAGUE, "--name", "Testland", "--confederation", "UEFA")
        self.assertEqual((code, err), (0, ""))
        lines = [line for line in out.splitlines() if line.startswith("@")]
        # How many there are is not known while it reads: the total is 0.
        self.assertEqual(lines[0], f"@progress 1 0 {pages.LEAGUE}")
        self.assertEqual([line.split(" ")[1:3] for line in lines], [[str(n), "0"] for n in range(1, len(lines) + 1)])
        self.assertIn(f"@progress 2 0 {pages.NOW}", lines)
        # A page every time one was read: the red link and the page the wiki does not have are not counted.
        self.assertEqual(len(lines), sum(1 for line in out.splitlines() if line.startswith("  read ")) - 1)


if __name__ == "__main__":
    unittest.main()
