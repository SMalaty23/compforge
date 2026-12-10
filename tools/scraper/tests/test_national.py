"""`world.py national`: men's national teams from their articles, on a made-up wiki and a made-up picture host
that answer under Wikimedia's host names. No network, and no page or picture of any real team: the teams
are Testland's and Northland's, and every picture is drawn by the test."""

from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from typing import Any

from compforge_scraper import db, snapshot
from compforge_scraper import national as nat
from compforge_scraper import wikipedia as wiki
from compforge_scraper.cli import main
from compforge_scraper.fetch import Reply

from . import pages
from .fakes import FakeWorld, html
from .pictures import badge, jpeg

MEDIA_ROBOTS_URL = f"https://{wiki.MEDIA_HOST}/robots.txt"
MEDIA_ROBOTS = "User-agent: *\nDisallow: /wikipedia/commons/archive/\n"
TESTLAND = "wikipedia:Q9100001"
NORTHLAND = "wikipedia:Q9100002"
TESTLAND_BADGE = "https://upload.wikimedia.org/wikipedia/en/a/a1/Testland_FA_badge.png"

_POSITIONS = {"GK": "Goalkeeper", "DF": "Defender", "MF": "Midfielder", "FW": "Forward"}


def _position(code: str) -> str:
    order = ["GK", "DF", "MF", "FW"].index(code) + 1
    return f'<span style="display:none">{order}</span>{pages.link(f"{_POSITIONS[code]} (association football)", code)}'


def _born(day: str, iso: str, age: int) -> str:
    return f'<span style="display:none"> (<span class="bday">{iso}</span>) </span>{day}<span class="noprint ForceAgeToShow"> (age&#160;{age})</span>'


def _club(country: str, title: str, text: str) -> str:
    flag = (
        f'<span class="flagicon"><span class="mw-image-border" typeof="mw:File"><a href="https://en.wikipedia.org/wiki/{country}_Football_Association" '
        f'title="{country} Football Association"><img resource="https://en.wikipedia.org/wiki/File:Flag_of_{country}.svg" alt="" height="15" width="23"/></a></span></span>'
    )
    return f"{flag} {pages.link(title, text)}"


#: (number, position, the player's cell, born as words, born as ISO, age, caps, goals, the club's cell)
Player = tuple[str, str, str, str, str, int, str, str, str]


def squad_table(rows: list[Player]) -> str:
    """The list of players called up last, as the wiki's national-team templates write it."""
    head = (
        '<tr><th scope="col"><abbr title="Number">No.</abbr></th><th scope="col"><abbr title="Position">Pos.</abbr></th>'
        '<th scope="col">Player</th><th scope="col">Date of birth (age)</th><th scope="col">Caps</th><th scope="col">Goals</th><th scope="col">Club\n</th></tr>'
    )
    body = "".join(
        f'<tr class="nat-fs-player"><td>{no}</td><td>{_position(pos)}</td><th scope="row">{cell}</th><td style="text-align:left">{_born(day, iso, age)}</td>'
        f'<td>{caps}</td><td>{goals}</td><td style="text-align:left">{club}</td></tr>'
        for no, pos, cell, day, iso, age, caps, goals, club in rows
    )
    # A row that only separates the goalkeepers from the defenders, as the templates draw it.
    gap = '<tr class="nat-fs-break"><td colspan="7"></td></tr>'
    return f'<table class="sortable wikitable plainrowheaders" style="font-size:100%; width: 98%"><tbody>{head}{body[: body.find("</tr>") + 5]}{gap}{body[body.find("</tr>") + 5:]}</tbody></table>'


def recent_table(rows: list[tuple[str, str, str, str, int, str, str, str, str]]) -> str:
    """The others called up in the last twelve months: no number, and the call-up they were last in."""
    head = (
        '<tr><th scope="col"><abbr title="Position">Pos.</abbr></th><th scope="col">Player</th><th scope="col">Date of birth (age)</th>'
        '<th scope="col">Caps</th><th scope="col">Goals</th><th scope="col">Club</th><th scope="col">Latest call-up</th></tr>'
    )
    body = "".join(
        f'<tr><td>{_position(pos)}</td><th scope="row">{cell}</th><td>{_born(day, iso, age)}</td><td>{caps}</td><td>{goals}</td><td>{club}</td><td>{last}</td></tr>'
        for pos, cell, day, iso, age, caps, goals, club, last in rows
    )
    return f'<table class="sortable wikitable plainrowheaders"><tbody>{head}{body}</tbody></table>'


def _ranked(box: str) -> str:
    """An infobox with FIFA's ranking under it, then the Elo ranking, whose rows have the same names."""
    rows = "".join(
        f'<tr><th colspan="2" class="infobox-header">{title}</th></tr>'
        + "".join(f'<tr><th scope="row" class="infobox-label">{label}</th><td class="infobox-data">{value}</td></tr>' for label, value in values)
        for title, values in [
            ("FIFA ranking", [("Current", '18 <span style="font-size:smaller;">(25 November 2026)</span>'), ("Highest", "12 (January 2026)")]),
            ("Elo ranking", [("Current", "30 (1 December 2026)")]),
        ]
    )
    return box.replace("</tbody></table>", rows + "</tbody></table>", 1)


def _kit(colours: tuple[str, str, str, str, str], name: str) -> str:
    """One kit as a national team's infobox draws it: left sleeve, shirt, right sleeve, shorts and socks, each a block of
    one colour with a picture over it, and its name under it."""
    blocks = "".join(
        f'<div style="position: absolute; width: 31px; height: 59px; background-color: {colour};color:inherit;"><img src="//upload.wikimedia.org/k.png"/></div>'
        f'<div style="position: absolute; width: 31px; height: 59px;"><img src="//upload.wikimedia.org/k.png"/></div>'
        for colour in colours
    )
    return f'<td style="padding: 0"><div><div style="position: relative;">{blocks}</div><div><b>{name} <a href="./Kit_(association_football)">colours</a></b></div></div></td>'


def _kits(box: str) -> str:
    """An infobox with its kits drawn in a table of their own, which has no role: a national team's, not a club's."""
    table = (
        '<tr><td colspan="2"><table style="width:100%; text-align:center;"><tbody><tr>'
        + _kit(("#008000", "#FFFFFF", "#008000", "#008000", "#FFFFFF"), "First")
        + _kit(("#C00000", "#C00000", "#C00000", "#C00000", "#C00000"), "Second")
        + "</tr></tbody></table></td></tr>"
    )
    return box.replace("</tbody></table>", table + "</tbody></table>", 1)


def testland_page(with_list: bool = True) -> str:
    box = _kits(_ranked(pages.infobox(
        "Testland",
        [
            ("Nickname(s)", "<i>The Gulls</i>"),
            ("Association", "Testland Football Association (TFA)"),
            ("Confederation", "CAF (Africa)"),
            ("Sub-confederation", "WAFU (West Africa)"),
            ("Head coach", "Somebody Else"),
            ("Captain", pages.link("Adam Keeper")),
            ("FIFA code", "TLD"),
        ],
    )))
    players: list[Player] = [
        ("1", "GK", pages.link("Adam Keeper") + " (captain)", "16 November 1999", "1999-11-16", 27, "6", "0", _club("Testland", "Harbour City F.C.", "Harbour City")),
        ("4", "DF", pages.link("Ben Stopper (footballer)", "Ben Stopper"), "20 June 1991", "1991-06-20", 35, "108", "2", _club("Northland", "Northgate United", "Northgate")),
        ("8", "MF", pages.link("Carl Middle"), "1 January 2004", "2004-01-01", 22, "52", "7", _club("Testland", "Port Vale Bay A.F.C.", "Port Vale Bay")),
        ("9", "FW", "Dan Striker", "6 March 2000", "2000-03-06", 26, "47", "6", "Free agent"),
    ]
    recent = [
        ("GK", pages.link("Eli Spare") + " INJ", "9 March 1998", "1998-03-09", 28, "0", "0", _club("Testland", "Quarry Town", "Quarry Town"), "v. Northland, 4 October 2026"),
        ("DF", pages.link("Fred Old") + " RET", "1 March 1992", "1992-03-01", 34, "60", "0", _club("Northland", "Northgate United", "Northgate"), "2026 World Cup"),
    ]
    lists = (
        pages.heading(2, "Players")
        + pages.heading(3, "Current squad")
        + "<p>The following players were called up for two friendlies.</p>"
        + squad_table(players)
        + pages.heading(3, "Recent call-ups")
        + recent_table(recent)
        + pages.heading(2, "Player records")
        # A table under another heading is somebody else.
        + squad_table([("1", "GK", pages.link("Old Legend"), "1 May 1960", "1960-05-01", 66, "150", "0", "Retired")])
    )
    text = pages.page("Testland national football team", "Q9100001", box + pages.heading(2, "History") + "<p>Since 1930.</p>" + (lists if with_list else ""))
    cell = pages.crest_cell("Testland_FA_badge.png", 300, 300, "//upload.wikimedia.org/wikipedia/en/a/a1/Testland_FA_badge.png" + pages.VISITS)
    return pages.with_crest(text, cell)


def northland_page() -> str:
    box = pages.infobox("Northland", [("Confederation", "UEFA (Europe)"), ("FIFA code", "NLD")])
    return pages.page("Northland national football team", "Q9100002", box + "<p>No list of players here.</p>")


SEED = {
    "format": nat.SEED_FORMAT,
    "source": "wikipedia",
    "teams": [
        {"country": "TL", "name": "Testland", "confederation": "CAF", "article": "Testland national football team"},
        {"country": "NO", "name": "Northland", "confederation": "UEFA", "article": "Northland national football team"},
        {"country": "XX", "name": "Nowhere", "article": "Nowhere national football team"},
    ],
}


class ReadNationalTest(unittest.TestCase):
    def test_a_national_teams_article_is_read(self) -> None:
        page = wiki.read_national(testland_page())
        assert page is not None
        self.assertEqual((page.facts.item, page.name, page.fifa_code, page.confederation, page.zone), ("Q9100001", "Testland", "TLD", "CAF", "WAFU"))
        # FIFA's place, not the Elo ranking's "Current" below it.
        self.assertEqual((page.fifa_rank, page.captain), (18, "Adam Keeper"))
        # The first kit's colours, the shirt first, from the drawing a national team's infobox has in a table with no role.
        self.assertEqual(page.colors, ("#ffffff", "#008000"))
        # A club's page is read as before: only a table of the role "presentation" is its kits.
        box = wiki.infobox(wiki.parse_html(wiki._infobox_part(testland_page())))
        assert box is not None
        self.assertEqual(wiki.kit_colours(box), [])
        self.assertEqual(
            [(p.name, p.article, p.number, p.position, p.born, p.caps, p.goals, p.club, p.club_article) for p in page.squad],
            [
                ("Adam Keeper", "Adam Keeper", 1, "GK", "1999-11-16", 6, 0, "Harbour City", "Harbour City F.C."),
                ("Ben Stopper", "Ben Stopper (footballer)", 4, "DF", "1991-06-20", 108, 2, "Northgate", "Northgate United"),
                ("Carl Middle", "Carl Middle", 8, "MF", "2004-01-01", 52, 7, "Port Vale Bay", "Port Vale Bay A.F.C."),
                # No article, and no club the list links: what it writes is kept.
                ("Dan Striker", None, 9, "FW", "2000-03-06", 47, 6, "Free agent", None),
            ],
        )
        # A recent call-up keeps his name without the mark; one who has retired from the team is left out.
        self.assertEqual([(p.name, p.number, p.position, p.born) for p in page.recent], [("Eli Spare", None, "GK", "1998-03-09")])

    def test_an_article_without_a_list(self) -> None:
        page = wiki.read_national(testland_page(with_list=False))
        assert page is not None
        self.assertEqual((page.squad, page.recent), ((), ()))
        self.assertIsNone(wiki.read_national("<html>no settings</html>"))


class SeedTest(unittest.TestCase):
    def test_the_seed_that_comes_with_the_tools(self) -> None:
        teams = nat.read_seed()
        self.assertGreater(len(teams), 200)
        self.assertEqual(len({t.country for t in teams}), len(teams))
        for team in teams:
            self.assertRegex(team.article, r"national (football|soccer) team$", team.name)
        by_country = {t.country: t for t in teams}
        self.assertEqual(by_country["SN"].article, "Senegal national football team")
        self.assertEqual((by_country["GB-SCT"].name, by_country["GB-SCT"].confederation), ("Scotland", "UEFA"))
        self.assertEqual(by_country["US"].article, "United States men's national soccer team")
        # Every Arab League member is in it (the app's group "Arab").
        for code in "DZ BH KM DJ EG IQ JO KW LB LY MR MA OM PS QA SA SO SD SY TN AE YE".split():
            self.assertIn(code, by_country)

    def test_a_seed_with_a_mistake_is_refused(self) -> None:
        for broken, words in [
            ({**SEED, "format": "x"}, '"format"'),
            ({**SEED, "teams": []}, "at least one"),
            ({**SEED, "teams": [{"country": "tl", "name": "T", "article": "T national football team"}]}, '"country"'),
            ({**SEED, "teams": [{"country": "TL", "name": "T", "article": "https://x"}]}, '"article"'),
            ({**SEED, "teams": [{"country": "TL", "name": "T", "confederation": "FIFA", "article": "T"}]}, '"confederation"'),
            ({**SEED, "teams": [SEED["teams"][0], SEED["teams"][0]]}, "twice"),
        ]:
            with self.assertRaises(nat.SeedError) as caught:
                nat.parse_seed(broken)
            self.assertIn(words, str(caught.exception))

    def test_all_or_some_teams(self) -> None:
        teams = nat.parse_seed(SEED)
        self.assertEqual([t.country for t in nat.teams_asked(teams, ["all"])[0]], ["TL", "NO", "XX"])
        self.assertEqual(nat.teams_asked(teams, ["no", "tl", "ZZ"]), ([teams[0], teams[1]], ["ZZ"]))


class NationalCommandTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = self.dir / "data" / "world.db"
        self.seed = self.dir / "national.json"
        self.seed.write_text(json.dumps(SEED), encoding="utf-8")
        self.world = FakeWorld(wiki.HOST, pages.ROBOTS)
        self.world.answer(wiki.url_for("Testland national football team"), html(testland_page()))
        self.world.answer(wiki.url_for("Northland national football team"), html(northland_page()))
        self.world.answer(MEDIA_ROBOTS_URL, Reply(200, {"content-type": "text/plain"}, MEDIA_ROBOTS.encode()))
        self.badge = badge(300, 300, box=(30, 30, 270, 270))
        self.world.answer(TESTLAND_BADGE, Reply(200, {"content-type": "image/png"}, self.badge))

    def run_cli(self, *args: str | Path, network: dict[str, Any] | None = None) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(self.db), *map(str, args)], network=network if network is not None else self.world.network())
        return code, out.getvalue(), err.getvalue()

    def query(self, sql: str) -> list[tuple[Any, ...]]:
        conn = sqlite3.connect(self.db)
        try:
            return conn.execute(sql).fetchall()
        finally:
            conn.close()

    def test_for_the_app_it_says_how_far_it_is_team_by_team(self) -> None:
        code, out, err = self.run_cli("--app", "national", "all", "--seed", self.seed)
        self.assertEqual((code, err), (0, ""))
        # Every team once, when it is done with, out of all the run reads: also a team whose article is not there.
        self.assertEqual([line for line in out.splitlines() if line.startswith("@")], ["@progress 1 3 Testland", "@progress 2 3 Northland", "@progress 3 3 Nowhere"])
        # Without --app nothing of it is said.
        self.assertNotIn("@progress", self.run_cli("national", "all", "--seed", self.seed, "--offline")[1])

    def test_the_teams_are_read_written_and_said(self) -> None:
        code, out, err = self.run_cli("national", "all", "--seed", self.seed)
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(
            self.query("SELECT team_id, country_id, name, fifa_code, confederation, zone, source_id, fifa_rank, captain FROM national_teams ORDER BY team_id"),
            [(TESTLAND, "TL", "Testland", "TLD", "CAF", "WAFU", "Q9100001", 18, "Adam Keeper"), (NORTHLAND, "NO", "Northland", "NLD", "UEFA", None, "Q9100002", None, None)],
        )
        self.assertEqual(
            self.query("SELECT team_id, color1, color2, color3 FROM national_teams ORDER BY team_id"),
            [(TESTLAND, "#ffffff", "#008000", None), (NORTHLAND, None, None, None)],
        )
        self.assertEqual(
            self.query("SELECT listed, called, name, number, position, born, caps, goals, club, club_article, source_id FROM national_squads ORDER BY listed"),
            [
                (1, "current", "Adam Keeper", 1, "GK", "1999-11-16", 6, 0, "Harbour City", "Harbour City F.C.", "title:Adam Keeper"),
                (2, "current", "Ben Stopper", 4, "DF", "1991-06-20", 108, 2, "Northgate", "Northgate United", "title:Ben Stopper (footballer)"),
                (3, "current", "Carl Middle", 8, "MF", "2004-01-01", 52, 7, "Port Vale Bay", "Port Vale Bay A.F.C.", "title:Carl Middle"),
                (4, "current", "Dan Striker", 9, "FW", "2000-03-06", 47, 6, "Free agent", None, None),
                (5, "recent", "Eli Spare", None, "GK", "1998-03-09", 0, 0, "Quarry Town", "Quarry Town", "title:Eli Spare"),
            ],
        )
        # The country is written for a team the database had no country of.
        self.assertEqual(self.query("SELECT country_id, name, iso2, confederation FROM countries ORDER BY country_id"), [("NO", "Northland", "NO", "UEFA"), ("TL", "Testland", "TL", "CAF")])
        # Testland's badge is kept as a club's crest is; Northland's article shows none.
        badges = dict(self.query("SELECT team_id, crest_png IS NOT NULL FROM national_assets"))
        self.assertEqual(badges, {TESTLAND: 1, NORTHLAND: 0})
        self.assertIn("Reading 3 men's national teams from Wikipedia", out)
        self.assertIn('Nowhere: the wiki has no article "Nowhere national football team"', out)
        self.assertIn("2 of 3 articles read: 1 with a list of players, 1 with a badge the kit maker takes.", out)
        self.assertIn("look at this: Northland", out)
        conn = db.connect(self.db)
        try:
            self.assertIn("2 men's national teams, 1 with the players called up last, 1 with a badge", db.overview(conn))
        finally:
            conn.close()
        # A snapshot holds national teams, and leaves out Samer's word on a badge.
        kept = snapshot.listing(self.db)
        self.assertTrue(kept)
        self.assertEqual(kept[-1].what, "national all")

    def test_a_badge_that_is_a_jpeg_photo_is_kept_for_the_kits_screen_to_clear(self) -> None:
        # Samer, 9 Dec 2026: "Clear the background". A national team's JPEG badge is asked for and kept as it is, as a .jpg.
        address = "https://upload.wikimedia.org/wikipedia/en/b/b2/Northland_FA_badge.jpg"
        cell = pages.crest_cell("Northland_FA_badge.jpg", 300, 300, "//upload.wikimedia.org/wikipedia/en/b/b2/Northland_FA_badge.jpg" + pages.VISITS)
        self.world.answer(wiki.url_for("Northland national football team"), html(pages.with_crest(northland_page(), cell)))
        self.world.answer(address, Reply(200, {"content-type": "image/jpeg"}, jpeg(300, 300)))
        code, out, err = self.run_cli("national", "NO", "--seed", self.seed)
        self.assertEqual((code, err), (0, ""))
        ((file, source, see_through, width),) = self.query(f"SELECT crest_png, source, see_through, width FROM national_assets WHERE team_id = '{NORTHLAND}'")
        self.assertRegex(file, r"^crests/wikipedia_Q9100002-[0-9a-f]{12}\.jpg$")
        self.assertEqual((source, see_through, width), (address, 0, 300))
        self.assertTrue((self.db.parent / file).is_file())
        self.assertIn("0 with a badge the kit maker takes, 1 more with a badge on a solid ground, which the Kits screen clears when that is white", out)

    def test_offline_builds_the_same_and_a_second_run_asks_for_nothing(self) -> None:
        self.assertEqual(self.run_cli("national", "TL", "NO", "--seed", self.seed)[0], 0)
        rows = self.query("SELECT * FROM national_squads ORDER BY listed")
        asked = len(self.world.asked)
        code, out, _err = self.run_cli("national", "TL", "NO", "--seed", self.seed, "--offline", network={**self.world.network(), "transport": self._refuse})
        self.assertEqual(code, 0)
        self.assertIn("Asked the sites 0 times", out)
        self.assertEqual(self.query("SELECT * FROM national_squads ORDER BY listed"), rows)
        self.assertEqual(len(self.world.asked), asked)

    def test_an_article_that_dropped_its_list_keeps_the_list_read_before(self) -> None:
        self.assertEqual(self.run_cli("national", "TL", "--seed", self.seed)[0], 0)
        self.world.answer(wiki.url_for("Testland national football team"), html(testland_page(with_list=False)))
        self.assertEqual(self.run_cli("national", "TL", "--seed", self.seed, "--refresh")[0], 0)
        self.assertEqual(len(self.query("SELECT * FROM national_squads")), 5)

    def test_a_country_the_seed_does_not_have(self) -> None:
        code, _out, err = self.run_cli("national", "ZZ", "--seed", self.seed)
        self.assertEqual(code, 2)
        self.assertIn("The seed has no national team of ZZ", err)
        self.assertFalse(self.db.exists())

    @staticmethod
    def _refuse(url: str, _headers: dict[str, str], _timeout: float) -> Reply:
        raise AssertionError(f"the network was asked for {url}")


class SchemaTest(unittest.TestCase):
    def test_a_file_of_version_4_gets_the_national_tables(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "world.db"
            conn = sqlite3.connect(path)
            conn.execute("CREATE TABLE countries (country_id TEXT PRIMARY KEY, name TEXT NOT NULL, iso2 TEXT, confederation TEXT, fc_nation_id INTEGER, source TEXT NOT NULL, source_url TEXT) WITHOUT ROWID")
            conn.execute("PRAGMA user_version = 4")
            conn.commit()
            conn.close()
            conn = db.connect(path)
            try:
                tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
                self.assertTrue({"national_teams", "national_squads", "national_assets"} <= tables)
                self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], 5)
            finally:
                conn.close()

    def test_a_national_teams_table_without_rank_captain_and_colours_gets_them(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "world.db"
            conn = db.connect(path)
            conn.close()
            conn = sqlite3.connect(path)
            conn.execute("DROP TABLE national_assets")
            conn.execute("DROP TABLE national_squads")
            conn.execute("DROP TABLE national_teams")
            conn.execute("CREATE TABLE national_teams (team_id TEXT PRIMARY KEY, country_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, fifa_code TEXT, confederation TEXT, zone TEXT, source TEXT NOT NULL, source_id TEXT NOT NULL, source_url TEXT) WITHOUT ROWID")
            conn.commit()
            conn.close()
            conn = db.connect(path)
            try:
                columns = [row[1] for row in conn.execute("PRAGMA table_info(national_teams)")]
                self.assertEqual(columns[-5:], ["fifa_rank", "captain", "color1", "color2", "color3"])
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
