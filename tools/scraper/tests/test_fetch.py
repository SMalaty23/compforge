"""The fetcher's manners, checked against a site that exists only in the test. No network."""

from __future__ import annotations

import gzip
import json
import tempfile
import unittest
from pathlib import Path

from compforge_scraper import fetch
from compforge_scraper.fetch import Blocked, FetchError, Fetcher, Missing, NotAllowed, NotCached, Reply, Robots

from .fakes import FakeWorld, html

HOST = "pages.example"
ROBOTS_URL = f"https://{HOST}/robots.txt"

# Made up, in the shapes real files have: a robot that is shut out by name, a general group
# with an exception that is longer than the rule it is an exception to, and escaped spellings.
ROBOTS = """\
# made-up rules for the tests
User-agent: BadBot
Disallow: /

User-agent: Fetch
Disallow: /

User-agent: *
Allow: /w/api.php?action=mobileview&
Disallow: /w/
Disallow: /api/
Disallow: /wiki/Special:
Disallow: /wiki/Special%3A
Disallow: /wiki/Special:EntityData/
Allow: /wiki/Special:EntityData/*.
Disallow: /private/*.pdf$
"""


class RobotsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.robots = Robots(ROBOTS)

    def allowed(self, path: str, product: str = fetch.PRODUCT) -> bool:
        return self.robots.allowed(product, path)

    def test_an_ordinary_page_is_open_and_the_closed_folders_are_closed(self) -> None:
        self.assertTrue(self.allowed("/wiki/Harbour_City_F.C."))
        self.assertFalse(self.allowed("/w/index.php"))
        self.assertFalse(self.allowed("/api/rest_v1/page/html/Harbour"))
        self.assertFalse(self.allowed("/wiki/Special:Search"))

    def test_the_longest_rule_that_matches_decides(self) -> None:
        # Three rules match; the Allow is the longest, wherever it stands in the file.
        self.assertTrue(self.allowed("/wiki/Special:EntityData/Q79.json"))
        # Without a dot the Allow does not match, and the longest Disallow closes it.
        self.assertFalse(self.allowed("/wiki/Special:EntityData/Q79"))
        # An exception that names a query is no exception for another query.
        self.assertTrue(self.allowed("/w/api.php?action=mobileview&page=X"))
        self.assertFalse(self.allowed("/w/api.php?action=query"))

    def test_a_star_is_any_run_and_a_dollar_is_the_end(self) -> None:
        self.assertFalse(self.allowed("/private/a/b/report.pdf"))
        self.assertTrue(self.allowed("/private/a/b/report.pdf.html"))

    def test_escaped_and_plain_spellings_are_compared_as_rfc_9309_says(self) -> None:
        self.assertFalse(self.allowed("/wiki/Special%3ASearch"))
        self.assertFalse(self.allowed("/wiki/Special%3aSearch"))  # the case of an escape does not matter
        self.assertTrue(self.allowed("/wiki/2025–26_Testland_First_Division"))
        self.assertTrue(self.allowed("/wiki/2025%E2%80%9326_Testland_First_Division"))
        self.assertFalse(Robots("User-agent: *\nDisallow: /café").allowed("x", "/caf%C3%A9/menu"))
        self.assertFalse(Robots("User-agent: *\nDisallow: /a%7Eb").allowed("x", "/a~b"))  # an escape nothing needs

    def test_a_group_that_names_the_program_is_the_one_that_counts(self) -> None:
        self.assertFalse(self.allowed("/wiki/Anything", product="BadBot"))
        # A name inside the other is taken as naming it: the stricter reading.
        self.assertFalse(self.allowed("/wiki/Anything", product="data-fetcher"))
        # The name this program uses is in no such group of this file.
        self.assertTrue(self.allowed("/wiki/Anything"))
        own = Robots("User-agent: *\nDisallow: /\n\nUser-agent: football-data-reader\nDisallow: /only-this/")
        self.assertTrue(own.allowed(fetch.PRODUCT, "/wiki/Anything"))
        self.assertFalse(own.allowed(fetch.PRODUCT, "/only-this/x"))

    def test_small_things(self) -> None:
        self.assertTrue(Robots("").allowed("x", "/anything"))
        self.assertTrue(Robots("User-agent: *\nDisallow:").allowed("x", "/anything"))
        self.assertTrue(Robots("User-agent: *\nDisallow: /").allowed("x", "/robots.txt"))
        shared = Robots("User-agent: a\nUser-agent: b\nDisallow: /x\nSitemap: https://pages.example/map.xml")
        self.assertFalse(shared.allowed("a", "/x"))
        self.assertFalse(shared.allowed("b", "/x"))
        self.assertTrue(shared.allowed("c", "/x"))
        self.assertEqual(Robots("User-agent: *\nCrawl-delay: 7\nDisallow: /x").delay("anybody"), 7.0)
        self.assertIsNone(self.robots.delay(fetch.PRODUCT))

    def test_the_name_this_program_uses(self) -> None:
        # No contact and nothing about who runs it: a plain name (CLAUDE.md section 9).
        self.assertTrue(fetch.USER_AGENT.startswith(fetch.PRODUCT + "/"))
        for forbidden in ("@", "http", "www.", "Mozilla", "compforge", "CompForge"):
            self.assertNotIn(forbidden, fetch.USER_AGENT)


class FetcherTest(unittest.TestCase):
    def setUp(self) -> None:
        self.cache = Path(self.enterContext(tempfile.TemporaryDirectory())) / "cache"
        self.world = FakeWorld(HOST, ROBOTS)

    def fetcher(self, **options: object) -> Fetcher:
        made = Fetcher(self.cache, hosts=[HOST], **{**self.world.network(), **options})
        self.addCleanup(made.close)
        return made

    def get(self, url: str, **options: object) -> fetch.Page:
        """One page with a fetcher of its own, closed again: the next one finds no crawl running."""
        with self.fetcher(**options) as fetcher:
            return fetcher.get(url)

    # -- the cache -------------------------------------------------------------

    def test_a_page_is_asked_for_once_and_then_comes_from_the_cache(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("<p>Harbour City</p>"))
        first = self.fetcher()
        page = first.get(url)
        self.assertEqual((page.text, page.cached, page.fetched), ("<p>Harbour City</p>", False, "2026-12-03T12:00:03Z"))
        self.assertEqual(self.world.urls(), [ROBOTS_URL, url])  # robots.txt first
        again = first.get(url)
        self.assertTrue(again.cached)
        first.close()

        second = self.fetcher()
        self.assertEqual(second.get(url).text, "<p>Harbour City</p>")
        self.assertEqual(self.world.urls(), [ROBOTS_URL, url])
        self.assertEqual((second.asked, second.from_cache), (0, 1))

    def test_offline_never_asks(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("<p>Harbour City</p>"))
        self.get(url)
        asked = len(self.world.asked)

        def no_network(*_args: object) -> Reply:
            raise AssertionError("offline must not ask")

        offline = Fetcher(self.cache, hosts=[HOST], offline=True, transport=no_network)
        self.assertEqual(offline.get(url).text, "<p>Harbour City</p>")
        with self.assertRaises(NotCached) as caught:
            offline.get(f"https://{HOST}/wiki/Never_Read")
        self.assertIn("without --offline", str(caught.exception))
        self.assertEqual(len(self.world.asked), asked)
        self.assertFalse((self.cache / fetch.LOCK_NAME).exists())

    def test_what_is_kept_on_disk(self) -> None:
        url = self.world.answer("/wiki/2025%E2%80%9326_Testland_First_Division", html("<p>table</p>"))
        self.get(url + "#League_table")  # the part after # is not part of the address
        folder = self.cache / HOST
        bodies = sorted(p.name for p in folder.glob("*.html"))
        self.assertEqual(len(bodies), 1)
        self.assertRegex(bodies[0], r"^wiki_2025_26_Testland_First_Division-[0-9a-f]{16}\.html$")
        meta = json.loads((folder / bodies[0].replace(".html", ".meta.json")).read_text(encoding="utf-8"))
        self.assertEqual((meta["url"], meta["status"], meta["body"], meta["contentType"]), (url, 200, bodies[0], "text/html"))
        self.assertEqual(list(folder.glob("*.part")), [])
        log = [json.loads(line) for line in (self.cache / fetch.LOG_NAME).read_text(encoding="utf-8").splitlines()]
        self.assertEqual([(line["url"], line["status"]) for line in log], [(ROBOTS_URL, 200), (url, 200)])

    def test_refresh_asks_again_but_once_a_run(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("old"), html("new"))
        self.get(url)
        fresh = self.fetcher(refresh=True)
        self.assertEqual(fresh.get(url).text, "new")
        self.assertEqual(fresh.get(url).text, "new")
        self.assertEqual(self.world.urls().count(url), 2)

    def test_a_page_the_site_does_not_have(self) -> None:
        url = f"https://{HOST}/wiki/No_Such_Club"
        with self.assertRaises(Missing):
            self.get(url)
        asked = len(self.world.asked)
        for options in ({}, {"offline": True}):  # it is remembered, online and offline
            with self.assertRaises(Missing) as caught:
                self.get(url, **options)
            self.assertIn("404", str(caught.exception))
        self.assertEqual(len(self.world.asked), asked)

    # -- what it will not ask for ---------------------------------------------------

    def test_addresses_it_never_asks_for(self) -> None:
        fetcher = self.fetcher()
        for url in (
            f"http://{HOST}/wiki/Harbour_City",
            "https://elsewhere.example/wiki/Harbour_City",
            f"https://{HOST}:8443/wiki/Harbour_City",
            f"https://someone@{HOST}/wiki/Harbour_City",
            f"https://{HOST}/wiki/Harbour_City?action=raw",
            f"https://{HOST}/wiki/Harbour_City?",
        ):
            with self.assertRaises(NotAllowed, msg=url):
                fetcher.get(url)
        self.assertEqual(self.world.asked, [])

    def test_robots_txt_is_obeyed(self) -> None:
        self.world.answer("/w/index.php", html("never"))
        with self.assertRaises(NotAllowed) as caught:
            self.get(f"https://{HOST}/w/index.php")
        self.assertIn("robots.txt", str(caught.exception))
        self.assertEqual(self.world.urls(), [ROBOTS_URL])

    def test_no_robots_txt_no_crawl(self) -> None:
        self.world.answers[ROBOTS_URL] = [Reply(404, {}, b"")]
        self.world.answer("/wiki/Harbour_City", html("never"))
        with self.assertRaises(Blocked) as caught:
            self.get(f"https://{HOST}/wiki/Harbour_City")
        self.assertIn("robots.txt", str(caught.exception))
        self.assertEqual(self.world.urls(), [ROBOTS_URL])

    def test_robots_txt_is_read_again_after_a_day(self) -> None:
        one = self.world.answer("/wiki/One", html("1"))
        two = self.world.answer("/wiki/Two", html("2"))
        three = self.world.answer("/wiki/Three", html("3"))
        self.get(one)
        self.world.seconds += 23 * 3600
        self.get(two)
        self.assertEqual(self.world.urls().count(ROBOTS_URL), 1)
        self.world.seconds += 2 * 3600
        self.get(three)
        self.assertEqual(self.world.urls().count(ROBOTS_URL), 2)

    def test_a_redirect_is_followed_only_to_an_address_it_could_have_asked_for(self) -> None:
        old = self.world.answer("/wiki/Harbour", Reply(301, {"location": "/wiki/Harbour_City#History"}, b""))
        new = self.world.answer("/wiki/Harbour_City", html("<p>Harbour City</p>"))
        page = self.get(old)
        self.assertEqual((page.text, page.final_url), ("<p>Harbour City</p>", new))
        self.assertEqual(self.world.urls(), [ROBOTS_URL, old, new])

        away = self.world.answer("/wiki/Away", Reply(302, {"location": "https://elsewhere.example/x"}, b""))
        closed = self.world.answer("/wiki/Closed", Reply(302, {"location": "/w/index.php"}, b""))
        query = self.world.answer("/wiki/Query", Reply(302, {"location": "/wiki/Harbour_City?x=1"}, b""))
        for url in (away, closed, query):
            with self.assertRaises(NotAllowed, msg=url):
                self.get(url)
        self.assertNotIn("https://elsewhere.example/x", self.world.urls())

    # -- how it asks -------------------------------------------------------------------

    def test_it_says_who_it_is_and_carries_nothing_else(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("x"))
        self.get(url)
        for _second, _url, headers in self.world.asked:
            self.assertEqual(headers, {"User-Agent": fetch.USER_AGENT, "Accept-Encoding": "gzip"})

    def test_one_request_at_a_time_with_a_pause(self) -> None:
        urls = [self.world.answer(f"/wiki/Club_{n}", html(str(n))) for n in range(3)]
        fetcher = self.fetcher()
        for url in urls:
            fetcher.get(url)
        seconds = [second for second, _url, _headers in self.world.asked]
        self.assertEqual(seconds, [0.0, 3.0, 6.0, 9.0])  # robots.txt, then the three pages
        # Nothing makes it faster than one request a second.
        self.assertEqual(self.fetcher(pause=0).pause, fetch.MIN_PAUSE)

    def test_the_pause_runs_from_the_end_of_an_answer(self) -> None:
        def slow(url: str, headers: dict[str, str], timeout: float) -> Reply:
            reply = self.world.transport(url, headers, timeout)
            self.world.seconds += 5.0  # the site takes five seconds over every answer
            return reply

        urls = [self.world.answer(f"/wiki/Club_{n}", html(str(n))) for n in range(2)]
        fetcher = self.fetcher(transport=slow)
        for url in urls:
            fetcher.get(url)
        # Asked at 0, answered at 5; three seconds of rest, and so on. A slow site is not asked sooner.
        self.assertEqual([second for second, _url, _headers in self.world.asked], [0.0, 8.0, 16.0])

    def test_a_crawl_delay_for_everybody_is_kept(self) -> None:
        self.world.answers[ROBOTS_URL] = [Reply(200, {"content-type": "text/plain"}, b"User-agent: *\nCrawl-delay: 10\nDisallow: /w/")]
        urls = [self.world.answer(f"/wiki/Club_{n}", html(str(n))) for n in range(2)]
        fetcher = self.fetcher()
        for url in urls:
            fetcher.get(url)
        self.assertEqual([second for second, _url, _headers in self.world.asked], [0.0, 10.0, 20.0])

    def test_gzip_is_unpacked(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("", **{"content-encoding": "gzip"}))
        self.world.answers[url] = [Reply(200, {"content-type": "text/html", "content-encoding": "gzip"}, gzip.compress("<p>café</p>".encode()))]
        self.assertEqual(self.get(url).text, "<p>café</p>")
        bad = self.world.answer("/wiki/Bad", Reply(200, {"content-type": "text/html", "content-encoding": "gzip"}, b"not gzip"))
        with self.assertRaises(FetchError):
            self.get(bad)

    # -- when the site says no or later ----------------------------------------------------

    def test_later_is_waited_out_for_as_long_as_the_site_says(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", Reply(429, {"retry-after": "120"}, b""), html("<p>ok</p>"))
        fetcher = self.fetcher()
        self.assertEqual(fetcher.get(url).text, "<p>ok</p>")
        self.assertIn(120.0, self.world.slept)
        self.assertEqual(fetcher.pause, 6.0)  # and slower for the rest of the run
        self.assertEqual(self.world.urls(), [ROBOTS_URL, url, url])

    def test_later_three_times_stops_the_crawl(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", Reply(503, {}, b""))
        with self.assertRaises(Blocked) as caught:
            self.get(url)
        self.assertIn("3 times", str(caught.exception))
        self.assertEqual(self.world.urls().count(url), 3)
        self.assertEqual([s for s in self.world.slept if s >= 30], [30.0, 60.0])
        self.assertEqual(list((self.cache / HOST).glob("wiki_Harbour*")), [])

    def test_a_wait_that_is_too_long_stops_the_crawl_at_once(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", Reply(429, {"retry-after": "3600"}, b""))
        with self.assertRaises(Blocked) as caught:
            self.get(url)
        self.assertIn("3600 seconds", str(caught.exception))
        self.assertEqual(self.world.urls().count(url), 1)
        date = self.world.answer("/wiki/Dated", Reply(429, {"retry-after": "Thu, 03 Dec 2026 14:00:00 GMT"}, b""))
        with self.assertRaises(Blocked):
            self.get(date)

    def test_a_refusal_stops_the_crawl_and_says_what_the_site_sent(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("<html><body><h1>Forbidden</h1><p>Please identify your robot.</p></body></html>", status=403))
        with self.assertRaises(Blocked) as caught:
            self.get(url)
        message = str(caught.exception)
        self.assertIn("403", message)
        self.assertIn("Forbidden Please identify your robot.", message)
        self.assertIn("nothing was worked around", message)
        self.assertEqual(self.world.urls().count(url), 1)  # not tried again
        self.assertEqual(list((self.cache / HOST).glob("wiki_Harbour*")), [])

    def test_a_line_that_drops_is_tried_again(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", TimeoutError("timed out"), html("<p>ok</p>"))
        self.assertEqual(self.get(url).text, "<p>ok</p>")
        log = [json.loads(line) for line in (self.cache / fetch.LOG_NAME).read_text(encoding="utf-8").splitlines()]
        self.assertEqual([line["status"] for line in log], [200, None, 200])
        self.assertEqual(log[1]["problem"], "timed out")

    def test_a_run_asks_for_no_more_than_its_budget(self) -> None:
        urls = [self.world.answer(f"/wiki/Club_{n}", html(str(n))) for n in range(3)]
        fetcher = self.fetcher(budget=3)
        fetcher.get(urls[0])
        fetcher.get(urls[1])
        with self.assertRaises(FetchError) as caught:
            fetcher.get(urls[2])
        self.assertIn("all it may", str(caught.exception))
        self.assertEqual(len(self.world.asked), 3)

    def test_one_crawl_at_a_time(self) -> None:
        url = self.world.answer("/wiki/Harbour_City", html("x"))
        other = self.world.answer("/wiki/Other", html("y"))
        first = self.fetcher()
        first.get(url)
        with self.assertRaises(FetchError) as caught:
            self.get(other)
        self.assertIn(fetch.LOCK_NAME, str(caught.exception))
        first.close()
        self.assertEqual(self.get(other).text, "y")

    # -- files that are not pages ------------------------------------------------------------

    # Not a real picture: bytes that are not text, so that a file kept as text would show it.
    PICTURE = b"\x89PNG\r\n\x1a\n" + bytes(range(256))

    def test_a_file_is_kept_as_the_bytes_the_site_sent(self) -> None:
        url = self.world.answer("/pictures/badge.png", Reply(200, {"content-type": "image/png"}, self.PICTURE))
        with self.fetcher() as fetcher:
            got = fetcher.get_file(url, ["image/png"])
        self.assertEqual((got.body, got.kind, got.cached, got.final_url), (self.PICTURE, "image/png", False, url))
        kept = list((self.cache / HOST).glob("pictures_badge.png-*.png"))
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0].read_bytes(), self.PICTURE)
        meta = json.loads(kept[0].with_name(kept[0].stem + ".meta.json").read_text(encoding="utf-8"))
        self.assertEqual((meta["contentType"], meta["bytes"]), ("image/png", len(self.PICTURE)))

        def no_network(*_args: object) -> Reply:
            raise AssertionError("offline must not ask")

        # The second time it comes from the cache, and offline too.
        offline = Fetcher(self.cache, hosts=[HOST], offline=True, transport=no_network)
        again = offline.get_file(url, ["image/png", "image/jpeg"])
        self.assertEqual((again.body, again.cached), (self.PICTURE, True))
        with self.assertRaises(NotCached):
            offline.get_file(f"https://{HOST}/pictures/never.png", ["image/png"])
        self.assertEqual(self.world.urls(), [ROBOTS_URL, url])

    def test_a_file_of_another_kind_is_refused_and_not_kept(self) -> None:
        url = self.world.answer("/pictures/page.png", html("<p>not a picture</p>"))
        with self.fetcher() as fetcher, self.assertRaises(FetchError) as caught:
            fetcher.get_file(url, ["image/png"])
        self.assertIn("text/html", str(caught.exception))
        self.assertEqual(list((self.cache / HOST).glob("pictures_page*")), [])
        # A file the cache holds as another kind than asked for is not handed over either.
        picture = self.world.answer("/pictures/badge.jpg", Reply(200, {"content-type": "image/jpeg"}, self.PICTURE))
        with self.fetcher() as fetcher:
            fetcher.get_file(picture, ["image/jpeg"])
            with self.assertRaises(FetchError):
                fetcher.get_file(picture, ["image/png"])

    def test_a_file_keeps_the_rules_a_page_keeps(self) -> None:
        packed = self.world.answer("/pictures/packed.png", Reply(200, {"content-type": "image/png", "content-encoding": "gzip"}, gzip.compress(self.PICTURE)))
        closed = self.world.answer("/private/scan.pdf", Reply(200, {"content-type": "application/pdf"}, b"%PDF"))
        refused = self.world.answer("/pictures/refused.png", Reply(403, {"content-type": "text/html"}, b"<p>Use the API</p>"))
        with self.fetcher() as fetcher:
            self.assertEqual(fetcher.get_file(packed, ["image/png"]).body, self.PICTURE)
            with self.assertRaises(NotAllowed):  # robots.txt closes /private/*.pdf
                fetcher.get_file(closed, ["application/pdf"])
            with self.assertRaises(NotAllowed):
                fetcher.get_file(f"https://{HOST}/pictures/badge.png?width=250", ["image/png"])
            with self.assertRaises(Blocked) as caught:
                fetcher.get_file(refused, ["image/png"])
        self.assertIn("Use the API", str(caught.exception))
        self.assertNotIn(closed, self.world.urls())


if __name__ == "__main__":
    unittest.main()
