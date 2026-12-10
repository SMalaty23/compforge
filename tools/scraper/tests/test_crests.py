"""`world.py crests`: a country's crests from its clubs' pages, on a made-up wiki and a made-up picture
host that answer under Wikimedia's host names. No network, and no picture of any club: the pages are
Testland's (pages.py) and every picture is drawn by the test (pictures.py)."""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path
from typing import Any

from compforge_scraper import fetch, snapshot
from compforge_scraper import wikipedia as wiki
from compforge_scraper.cli import main
from compforge_scraper.crests import FOLDER, file_name
from compforge_scraper.fetch import Reply

from . import pages
from .fakes import FakeWorld, html
from .pictures import badge

MEDIA_ROBOTS_URL = f"https://{wiki.MEDIA_HOST}/robots.txt"
#: The real file closes only the archive of old versions.
MEDIA_ROBOTS = "User-agent: *\nDisallow: /wikipedia/commons/archive/\n"

HARBOUR = "wikipedia:Q9000011"
PORT = "wikipedia:Q9000012"
NORTHGATE = "wikipedia:Q9000013"
RIVERSIDE = "wikipedia:title:Riverside Athletic"

#: Harbour City's crest: a drawing of 190 x 253, shown 250 and 500 wide. 250 x 333 is taken.
HARBOUR_PICTURE = "https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour_City_crest.svg/250px-Harbour_City_crest.svg.png"
#: Port Vale Bay's: a PNG of 316 x 316, shown 250 wide and as itself. The file itself is taken.
PORT_PICTURE = "https://upload.wikimedia.org/wikipedia/en/c/cd/Port_Vale_Bay_badge.png"
#: Northgate United's: a JPEG photo, which is never asked for.
NORTHGATE_PICTURE = "https://upload.wikimedia.org/wikipedia/commons/e/ef/Northgate_United_crest.jpg"

#: Riverside Athletic's article on the Arabic Wikipedia, made up, and the crest it shows: a file of 240 x 240.
ARABIC_HOST = "ar.wikipedia.org"
ARABIC_ROBOTS_URL = f"https://{ARABIC_HOST}/robots.txt"
ARABIC_PAGE = f"https://{ARABIC_HOST}/wiki/%D8%B1%D9%8A%D9%81%D8%B1%D8%B3%D8%A7%D9%8A%D8%AF"
ARABIC_FILE_PAGE = f"https://{ARABIC_HOST}/wiki/ملف:Riverside_crest.png"
ARABIC_PICTURE = "https://upload.wikimedia.org/wikipedia/ar/1/1a/Riverside_crest.png"


def arabic_page(with_crest: bool) -> str:
    """Riverside Athletic on the Arabic Wikipedia: an infobox, with the crest at its top or without one."""
    text = pages.page("ريفرسايد", None, pages.club_infobox("ريفرسايد", [("تأسس", "2019")]))
    if not with_crest:
        return text
    cell = pages.crest_cell("Riverside_crest.png", 240, 240, "//upload.wikimedia.org/wikipedia/ar/1/1a/Riverside_crest.png" + pages.VISITS, file_page=ARABIC_FILE_PAGE)
    return pages.with_crest(text, cell)


def site_with_crests(arabic: bool = False) -> dict[str, str]:
    """Testland, where three of the four clubs of the season that is on show a crest. Riverside Athletic shows none;
    with `arabic` its page links its article on the Arabic Wikipedia."""
    site = pages.site()
    if arabic:
        river = wiki.url_for("Riverside Athletic")
        site[river] = site[river].replace("</body>", pages.language_links({"ar": ARABIC_PAGE}) + "</body>")

    def crest(title: str, cell: str) -> None:
        url = wiki.url_for(title)
        site[url] = pages.with_crest(site[url], cell)

    thumb = "//thumb.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour_City_crest.svg/{}px-Harbour_City_crest.svg.png" + pages.VISITS
    crest("Harbour City F.C.", pages.crest_cell("Harbour_City_crest.svg", 190, 253, thumb.format(250), [thumb.format(500) + " 2x"], drawing=True))
    port_thumb = "//thumb.wikimedia.org/wikipedia/en/thumb/c/cd/Port_Vale_Bay_badge.png/250px-Port_Vale_Bay_badge.png" + pages.VISITS
    crest("Port Vale Bay A.F.C.", pages.crest_cell("Port_Vale_Bay_badge.png", 316, 316, port_thumb, ["//upload.wikimedia.org/wikipedia/en/c/cd/Port_Vale_Bay_badge.png" + pages.VISITS + " 2x"]))
    north_thumb = "//thumb.wikimedia.org/wikipedia/commons/thumb/e/ef/Northgate_United_crest.jpg/250px-Northgate_United_crest.jpg" + pages.VISITS
    north = pages.crest_cell("Northgate_United_crest.jpg", 320, 320, north_thumb, ["//upload.wikimedia.org/wikipedia/commons/e/ef/Northgate_United_crest.jpg" + pages.VISITS + " 2x"])
    for title in ("Northgate United", "Northgate"):
        crest(title, north)
    return site


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class Harness(unittest.TestCase):
    """Testland crawled into a database of its own, and Wikimedia's picture host made up next to it."""

    #: Whether Riverside Athletic's page links its article on the Arabic Wikipedia.
    ARABIC = False

    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = self.dir / "data" / "world.db"
        self.world = FakeWorld(wiki.HOST, pages.ROBOTS)
        for url, text in site_with_crests(self.ARABIC).items():
            self.world.answer(url, html(text))
        seed = self.dir / "ZZ.json"
        seed.write_text(json.dumps(pages.SEED), encoding="utf-8")
        code, _out, err = self.run_cli("crawl", seed)
        self.assertEqual((code, err), (0, ""))
        # What the crawl asked for; the crests are asked for after it.
        self.crawled = len(self.world.asked)
        self.world.answer(MEDIA_ROBOTS_URL, Reply(200, {"content-type": "text/plain"}, MEDIA_ROBOTS.encode()))
        self.harbour = badge(250, 333, box=(20, 20, 230, 310))
        self.port = badge(316, 316, solid_ground=True)
        self.world.answer(HARBOUR_PICTURE, Reply(200, {"content-type": "image/png"}, self.harbour))
        self.world.answer(PORT_PICTURE, Reply(200, {"content-type": "image/png"}, self.port))

    def run_cli(self, *args: str | Path, network: dict[str, Any] | None = None) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(self.db), *map(str, args)], network=network if network is not None else self.world.network())
        return code, out.getvalue(), err.getvalue()

    def no_network(self) -> dict[str, Any]:
        def refuse(url: str, _headers: dict[str, str], _timeout: float) -> Reply:
            raise AssertionError(f"the network was asked for {url}")

        return {**self.world.network(), "transport": refuse}

    def asked(self) -> list[str]:
        return [url for _second, url, _headers in self.world.asked[self.crawled :]]

    def rows(self) -> dict[str, tuple[Any, ...]]:
        conn = sqlite3.connect(self.db)
        try:
            return {
                row[0]: row[1:]
                for row in conn.execute("SELECT club_id, crest_png, source, approved, file_page, width, height, see_through, sha256, note FROM club_assets")
            }
        finally:
            conn.close()

    def sql(self, statement: str, *values: Any) -> None:
        conn = sqlite3.connect(self.db)
        try:
            conn.execute(statement, values)
            conn.commit()
        finally:
            conn.close()


class CrestsTest(Harness):
    # -- the whole way ------------------------------------------------------------------------

    def test_the_crests_of_a_country_are_read_kept_and_said(self) -> None:
        code, out, err = self.run_cli("crests", "zz")
        self.assertEqual((code, err), (0, ""))
        # The pages come from the cache. The picture host's robots.txt is read first, then one picture a club.
        self.assertEqual(self.asked(), [MEDIA_ROBOTS_URL, HARBOUR_PICTURE, PORT_PICTURE])
        crests = self.world.asked[self.crawled :]
        seconds = [second for second, _url, _headers in crests]
        self.assertEqual([b - a for a, b in zip(seconds, seconds[1:])], [3.0, 3.0])
        for _second, url, headers in crests:
            self.assertEqual(headers, {"User-Agent": fetch.USER_AGENT, "Accept-Encoding": "gzip"}, url)
            self.assertNotIn("?", url)
        self.assertFalse((self.db.parent / "cache" / fetch.LOCK_NAME).exists())

        rows = self.rows()
        self.assertEqual(set(rows), {HARBOUR, PORT, NORTHGATE, RIVERSIDE})
        # Harbour City: kept, and one the kit maker takes.
        harbour = rows[HARBOUR]
        self.assertEqual(harbour[0], f"{FOLDER}/{file_name(HARBOUR, sha(self.harbour))}")
        self.assertEqual(harbour[0], f"crests/wikipedia_Q9000011-{sha(self.harbour)[:12]}.png")
        self.assertEqual((self.db.parent / harbour[0]).read_bytes(), self.harbour)
        self.assertEqual(harbour[1:], (HARBOUR_PICTURE, 0, "https://en.wikipedia.org/wiki/File:Harbour_City_crest.svg", 250, 333, 1, sha(self.harbour), None))
        # Port Vale Bay: kept, but every pixel is solid, which the kit maker refuses.
        port = rows[PORT]
        self.assertEqual((port[0], port[1], port[4:7]), (f"crests/wikipedia_Q9000012-{sha(self.port)[:12]}.png", PORT_PICTURE, (316, 316, 0)))
        self.assertIn("no see-through background", port[8])
        # Northgate United: a JPEG, not asked for. Riverside Athletic: no picture at all.
        north = rows[NORTHGATE]
        self.assertEqual((north[0], north[1], north[3]), (None, NORTHGATE_PICTURE, "https://en.wikipedia.org/wiki/File:Northgate_United_crest.jpg"))
        self.assertIn("JPEG", north[8])
        river = rows[RIVERSIDE]
        self.assertEqual((river[0], river[1]), (None, wiki.url_for("Riverside Athletic")))
        self.assertEqual(river[8], "its Wikipedia page has no picture at the top of its infobox, and it links no page in Arabic")
        self.assertEqual(sorted(p.name for p in (self.db.parent / FOLDER).iterdir()), sorted([Path(harbour[0]).name, Path(port[0]).name]))

        self.assertIn("ZZ: the crests of 4 clubs", out)
        self.assertIn("Asked the sites 3 times; 4 came from the cache", out)
        self.assertIn("ZZ: 1 of 4 clubs have a crest the kit maker takes", out)
        self.assertEqual(out.count("look at this:"), 3)

    def test_for_the_app_it_says_how_far_it_is_club_by_club(self) -> None:
        code, out, err = self.run_cli("--app", "crests", "ZZ")
        self.assertEqual((code, err), (0, ""))
        lines = [line for line in out.splitlines() if line.startswith("@")]
        # Every club once, out of the clubs of the country's newest seasons.
        self.assertEqual([line.split(" ", 3)[1:3] for line in lines], [["1", "4"], ["2", "4"], ["3", "4"], ["4", "4"]])
        self.assertEqual(sorted(line.split(" ", 3)[3] for line in lines), ["Harbour City", "Northgate United", "Port Vale Bay", "Riverside Athletic"])
        self.assertNotIn("@progress", self.run_cli("crests", "ZZ", "--offline", network=self.no_network())[1])

    def test_offline_builds_the_same_from_the_cache(self) -> None:
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        rows = self.rows()
        files = {p.name: p.read_bytes() for p in (self.db.parent / FOLDER).iterdir()}
        self.sql("DELETE FROM club_assets")
        shutil.rmtree(self.db.parent / FOLDER)

        code, out, err = self.run_cli("crests", "ZZ", "--offline", network=self.no_network())
        self.assertEqual((code, err), (0, ""))
        self.assertIn("Asked the sites 0 times", out)
        self.assertEqual(self.rows(), rows)
        self.assertEqual({p.name: p.read_bytes() for p in (self.db.parent / FOLDER).iterdir()}, files)

    def test_offline_with_nothing_in_the_cache_writes_nothing_for_those_clubs(self) -> None:
        code, out, _err = self.run_cli("crests", "ZZ", "--offline", network=self.no_network())
        self.assertEqual(code, 0)
        self.assertIn("its crest is not in the cache", out)
        # The two clubs that show no picture that can be asked for are said all the same.
        self.assertEqual(set(self.rows()), {NORTHGATE, RIVERSIDE})

    def test_a_second_run_asks_for_nothing_and_keeps_samers_word(self) -> None:
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        before = self.asked()
        self.sql("UPDATE club_assets SET approved = 1 WHERE club_id = ?", HARBOUR)
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        self.assertEqual(self.asked(), before)
        self.assertEqual(self.rows()[HARBOUR][2], 1)

        # Another picture of the crest is another file, and it is not the one he put into the kit library.
        old = self.db.parent / self.rows()[HARBOUR][0]
        newer = badge(250, 333, box=(30, 30, 220, 300))
        self.world.answer(HARBOUR_PICTURE, Reply(200, {"content-type": "image/png"}, newer))
        self.assertEqual(self.run_cli("crests", "ZZ", "--refresh")[0], 0)
        harbour = self.rows()[HARBOUR]
        self.assertEqual((harbour[0], harbour[2]), (f"crests/wikipedia_Q9000011-{sha(newer)[:12]}.png", 0))
        self.assertEqual(old.read_bytes(), self.harbour)  # the old file is still there, as it was

    # -- what it will not do ------------------------------------------------------------------

    def test_a_refusal_stops_the_run_and_nothing_is_written(self) -> None:
        self.world.answer(PORT_PICTURE, Reply(403, {"content-type": "text/html"}, b"<p>Please use the API.</p>"))
        code, _out, err = self.run_cli("crests", "ZZ")
        self.assertEqual(code, 3)
        self.assertIn("refused", err)
        self.assertIn("nothing was written into the database", err)
        self.assertIn("Please use the API.", err)
        self.assertEqual(self.rows(), {})
        self.assertEqual(self.asked().count(PORT_PICTURE), 1)  # not tried again
        # What was read before the refusal is kept in the cache: the next run goes on from there.
        self.world.answer(PORT_PICTURE, Reply(200, {"content-type": "image/png"}, self.port))
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        self.assertEqual(self.asked().count(HARBOUR_PICTURE), 1)

    def test_robots_txt_of_the_picture_host_is_obeyed(self) -> None:
        self.world.answer(MEDIA_ROBOTS_URL, Reply(200, {"content-type": "text/plain"}, b"User-agent: *\nDisallow: /wikipedia/\n"))
        code, out, _err = self.run_cli("crests", "ZZ")
        self.assertEqual(code, 0)
        self.assertEqual(self.asked(), [MEDIA_ROBOTS_URL])
        self.assertIn("robots.txt", self.rows()[HARBOUR][8])
        self.assertIn("0 of 4 clubs", out)

    def test_a_picture_host_without_robots_txt_is_not_asked(self) -> None:
        self.world.answer(MEDIA_ROBOTS_URL, Reply(301, {"location": "https://commons.example/"}, b""))
        code, _out, err = self.run_cli("crests", "ZZ")
        self.assertEqual(code, 3)
        self.assertIn("robots.txt", err)
        self.assertEqual(self.asked(), [MEDIA_ROBOTS_URL])

    def test_a_country_the_database_has_no_clubs_of(self) -> None:
        code, _out, err = self.run_cli("crests", "XX")
        self.assertEqual(code, 2)
        self.assertIn("no club of XX", err)
        self.assertEqual(self.asked(), [])

    # -- snapshots --------------------------------------------------------------------------------

    def test_a_reading_that_changes_the_crests_keeps_a_snapshot_without_samers_word(self) -> None:
        kept = len(snapshot.listing(self.db))
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        self.assertEqual(len(snapshot.listing(self.db)), kept + 1)
        conn = sqlite3.connect(self.db)
        self.addCleanup(conn.close)
        at = snapshot.current(conn, self.db)
        self.assertIsNotNone(at)
        # His word on a crest is not a fact about the world: the database is still as that snapshot has it.
        conn.execute("UPDATE club_assets SET approved = 1 WHERE club_id = ?", (HARBOUR,))
        conn.commit()
        self.assertEqual(snapshot.current(conn, self.db), at)
        # A new picture is: the next snapshot has it, and has nobody's word on any crest.
        self.world.answer(PORT_PICTURE, Reply(200, {"content-type": "image/png"}, badge(316, 316)))
        self.assertEqual(self.run_cli("crests", "ZZ", "--refresh")[0], 0)
        newest = snapshot.listing(self.db)[-1]
        self.assertNotEqual(newest.id, at.id)  # type: ignore[union-attr]
        copy = sqlite3.connect(newest.file)
        self.addCleanup(copy.close)
        self.assertEqual(copy.execute("SELECT SUM(approved) FROM club_assets").fetchone()[0], 0)
        self.assertEqual(conn.execute("SELECT approved FROM club_assets WHERE club_id = ?", (HARBOUR,)).fetchone()[0], 1)



class ArabicPageTest(Harness):
    """Samer, 8 Dec 2026: a club whose English page shows no crest takes the one of its Arabic page ("Read the Arabic page")."""

    ARABIC = True

    def setUp(self) -> None:
        super().setUp()
        self.world.answer(ARABIC_ROBOTS_URL, Reply(200, {"content-type": "text/plain"}, pages.ROBOTS.encode()))
        self.crest = badge(240, 240, box=(10, 10, 230, 230))
        self.world.answer(ARABIC_PICTURE, Reply(200, {"content-type": "image/png"}, self.crest))

    def test_a_club_whose_page_shows_no_crest_takes_the_one_of_its_arabic_page(self) -> None:
        self.world.answer(ARABIC_PAGE, html(arabic_page(with_crest=True)))
        code, out, err = self.run_cli("crests", "ZZ")
        self.assertEqual((code, err), (0, ""))
        # The Arabic wiki's robots.txt, then its article, then the crest from the picture host. Nothing else of it.
        self.assertEqual(self.asked(), [MEDIA_ROBOTS_URL, HARBOUR_PICTURE, PORT_PICTURE, ARABIC_ROBOTS_URL, ARABIC_PAGE, ARABIC_PICTURE])
        river = self.rows()[RIVERSIDE]
        self.assertEqual(river[0], f"crests/wikipedia_title_Riverside_Athletic-{sha(self.crest)[:12]}.png")
        self.assertEqual(river[1:8], (ARABIC_PICTURE, 0, ARABIC_FILE_PAGE, 240, 240, 1, sha(self.crest)))
        self.assertIsNone(river[8])
        self.assertIn("Riverside Athletic: Riverside_crest.png, 240 x 240, from its Arabic Wikipedia page", out)
        self.assertIn("ZZ: 2 of 4 clubs have a crest the kit maker takes", out)
        # Offline, the same from the cache.
        self.sql("DELETE FROM club_assets")
        self.assertEqual(self.run_cli("crests", "ZZ", "--offline", network=self.no_network())[0], 0)
        self.assertEqual(self.rows()[RIVERSIDE][0], river[0])

    def test_an_arabic_page_without_one_is_said(self) -> None:
        self.world.answer(ARABIC_PAGE, html(arabic_page(with_crest=False)))
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        self.assertEqual(self.rows()[RIVERSIDE][8], "its Wikipedia page has no picture at the top of its infobox, nor has its Arabic page")
        self.assertNotIn(ARABIC_PICTURE, self.asked())

    def test_offline_with_the_arabic_page_not_on_disk_writes_nothing_for_the_club(self) -> None:
        code, out, _err = self.run_cli("crests", "ZZ", "--offline", network=self.no_network())
        self.assertEqual(code, 0)
        self.assertIn("its Arabic page is not in the cache", out)
        self.assertNotIn(RIVERSIDE, self.rows())

    def test_the_arabic_wiki_keeps_its_robots_txt(self) -> None:
        self.world.answer(ARABIC_ROBOTS_URL, Reply(200, {"content-type": "text/plain"}, b"User-agent: *\nDisallow: /wiki/\n"))
        self.world.answer(ARABIC_PAGE, html(arabic_page(with_crest=True)))
        self.assertEqual(self.run_cli("crests", "ZZ")[0], 0)
        self.assertNotIn(ARABIC_PAGE, self.asked())
        self.assertIn("robots.txt", self.rows()[RIVERSIDE][8])


if __name__ == "__main__":
    unittest.main()
