"""Reading article pages, checked on made-up pages in the wiki's own shape. No network."""

from __future__ import annotations

import unittest

from compforge_scraper import wikipedia as wiki
from compforge_scraper.wikipedia import Link, SeasonName

from . import pages


def cell(inner: str, tag: str = "td") -> wiki.Node:
    """One cell with this inside it."""
    found = wiki.parse_html(f"<table><tr><{tag}>{inner}</{tag}></tr></table>").find(tag)
    assert found is not None
    return found


class AddressTest(unittest.TestCase):
    def test_an_address_is_spelled_the_way_the_wiki_spells_it(self) -> None:
        self.assertEqual(wiki.url_for("Egyptian Premier League"), "https://en.wikipedia.org/wiki/Egyptian_Premier_League")
        self.assertEqual(wiki.url_for(" Harbour City F.C. "), "https://en.wikipedia.org/wiki/Harbour_City_F.C.")
        self.assertEqual(wiki.url_for("First Division (Testland)"), "https://en.wikipedia.org/wiki/First_Division_(Testland)")
        self.assertEqual(wiki.url_for("Tala'ea El Gaish SC"), "https://en.wikipedia.org/wiki/Tala%27ea_El_Gaish_SC")
        self.assertEqual(wiki.url_for("2025–26 Testland First Division"), "https://en.wikipedia.org/wiki/2025%E2%80%9326_Testland_First_Division")
        # A title can never put a query or a fragment into an address.
        self.assertEqual(wiki.url_for("Who? #1"), "https://en.wikipedia.org/wiki/Who%3F_%231")

    def test_a_link_to_an_article_gives_its_title(self) -> None:
        for href in (
            "https://en.wikipedia.org/wiki/Harbour_City_F.C.",
            "//en.wikipedia.org/wiki/Harbour_City_F.C.",
            "/wiki/Harbour_City_F.C.",
            "./Harbour_City_F.C.",
            "/wiki/Harbour_City_F.C.#History",
        ):
            self.assertEqual(wiki.article_title(href), ("Harbour City F.C.", False), href)
        self.assertEqual(wiki.article_title("/wiki/Tala%27ea_El_Gaish_SC"), ("Tala'ea El Gaish SC", False))
        self.assertEqual(wiki.article_title("/wiki/2025%E2%80%9326_Testland_First_Division"), ("2025–26 Testland First Division", False))
        # A colon alone does not make a title something else than an article.
        self.assertEqual(wiki.article_title("/wiki/Mission:_Possible_F.C."), ("Mission: Possible F.C.", False))

    def test_a_red_link_is_an_article_the_wiki_does_not_have(self) -> None:
        self.assertEqual(wiki.article_title("https://en.wikipedia.org/wiki/Old_Mill_F.C.?action=edit&redlink=1"), ("Old Mill F.C.", True))

    def test_what_is_not_an_article_is_no_link(self) -> None:
        for href in (
            "",
            "#cite_note-1",
            "https://example.org/wiki/Harbour_City",
            "https://en.wikipedia.org/w/index.php?title=Harbour_City",
            "https://en.wikipedia.org/wiki/File:Kit_body.png",
            "/wiki/Category:Football_clubs_in_Testland",
            "/wiki/Special:Search",
            "/wiki/Template:Infobox_football_club",
            "/wiki/",
        ):
            self.assertIsNone(wiki.article_title(href), href)

    def test_links_come_in_the_order_of_the_page(self) -> None:
        inside = cell(f'<span class="flagicon"><a href="/wiki/File:Flag.svg"><img src="x"/></a></span> {pages.HARBOUR}, {pages.OLD_MILL} <a href="https://example.org/">site</a>')
        self.assertEqual(
            wiki.links(inside),
            [Link("Harbour City F.C.", "Harbour City"), Link("Old Mill F.C.", "Old Mill", missing=True)],
        )


class PageFactsTest(unittest.TestCase):
    def test_a_page_says_its_title_and_its_item(self) -> None:
        facts = wiki.page_facts(pages.harbour_page())
        self.assertEqual(facts, wiki.PageFacts(title="Harbour City F.C.", item="Q9000011", redirected_from=None))

    def test_a_title_that_redirects_comes_back_as_the_article_it_leads_to(self) -> None:
        facts = wiki.page_facts(pages.northgate_page(redirected_from="Northgate"))
        self.assertEqual(facts, wiki.PageFacts(title="Northgate United", item="Q9000013", redirected_from="Northgate"))

    def test_an_article_can_be_without_an_item(self) -> None:
        facts = wiki.page_facts(pages.page("Riverside Athletic", None, "<p>A club.</p>"))
        self.assertEqual(facts, wiki.PageFacts(title="Riverside Athletic", item=None, redirected_from=None))
        # Something that is not an item's id is not taken for one.
        odd = pages.page("Riverside Athletic", "Q12; DROP", "<p>A club.</p>")
        self.assertIsNone(wiki.page_facts(odd).item)

    def test_a_title_with_marks_in_it_is_read_whole(self) -> None:
        facts = wiki.page_facts(pages.page('Rovers "The Blues" F.C.', "Q9000020", "<p>A club.</p>"))
        self.assertEqual(facts.title, 'Rovers "The Blues" F.C.')

    def test_what_is_not_an_article_page_says_nothing(self) -> None:
        self.assertIsNone(wiki.page_facts("<html><body><h1>Too many requests</h1></body></html>"))
        self.assertIsNone(wiki.read_club("<html><body>Please wait.</body></html>"))
        self.assertIsNone(wiki.read_season(""))
        self.assertIsNone(wiki.read_league("not a page"))


class TextTest(unittest.TestCase):
    def test_text_is_what_a_reader_sees(self) -> None:
        inside = cell(
            "Harbour&nbsp;City\n  Football   Club"
            "<sup class=\"reference\"><a href=\"#cite_note-1\">[1]</a></sup>"
            "<style>.x{color:red}</style><script>var x = 1;</script>"
            '<span style="display: none">hidden</span><span class="mw-editsection">[edit]</span>'
            '<br/><span style="font-size: 85%;">12th title</span>'
        )
        # A line end in the source is a space; a line break is a new line.
        self.assertEqual(inside.text(), "Harbour City Football Club\n12th title")
        self.assertEqual(inside.line(), "Harbour City Football Club 12th title")

    def test_a_list_gives_a_line_for_every_item(self) -> None:
        inside = cell('<div class="plainlist"><ul><li>The Gulls</li><li><i>The Harbourmen</i></li></ul></div>')
        self.assertEqual(inside.text(), "The Gulls\nThe Harbourmen")

    def test_a_page_that_is_cut_off_is_still_read(self) -> None:
        root = wiki.parse_html('<div><p>One <b>two</p><table class="wikitable"><tr><td>three</td></tr>')
        self.assertEqual(root.text(), "One two\nthree")
        # An end tag nothing opened is passed over.
        self.assertEqual(wiki.parse_html("</div><p>four</p></span>").text(), "four")


class InfoboxTest(unittest.TestCase):
    def setUp(self) -> None:
        box = wiki.infobox(wiki.parse_html(pages.harbour_page()))
        assert box is not None
        self.box = box

    def test_rows_are_found_by_their_label(self) -> None:
        self.assertEqual(self.box.title, "Harbour City")
        self.assertEqual(self.box.words("full name"), "Harbour City Football Club")
        self.assertEqual(self.box.words("nickname"), "The Gulls")  # "Nickname(s)"
        self.assertEqual(self.box.words("stadium", "ground"), "Quay Road")
        self.assertEqual(self.box.words("capacity"), "21,000")  # without its footnote mark
        self.assertIsNone(self.box.words("chairman"))
        self.assertIsNone(self.box.value("chairman"))

    def test_the_rows_of_the_kit_drawing_are_not_rows_of_the_box(self) -> None:
        self.assertEqual(sorted(self.box.rows), ["capacity", "founded", "full name", "ground", "nickname", "short name"])
        self.assertEqual(len(self.box.wide), 1)  # the cell the kits are drawn in

    def test_the_first_line_of_a_value(self) -> None:
        box = wiki.infobox(wiki.parse_html(pages.season_before()))
        self.assertEqual(box.words("champions"), "Harbour City 12th title")
        self.assertEqual(box.first_line("champions"), "Harbour City")
        self.assertIsNone(box.first_line("runners-up"))

    def test_a_page_without_a_box(self) -> None:
        self.assertIsNone(wiki.infobox(wiki.parse_html("<p>Quarry Town is a football club.</p>")))

    def test_the_year_a_club_was_founded(self) -> None:
        self.assertEqual(wiki.year_in(self.box.value("founded")), 1899)  # from the date the page writes for machines
        self.assertEqual(wiki.year_in(cell("1921, as Northgate Works")), 1921)
        self.assertEqual(wiki.year_in(cell("24 April 1907; 119 years ago")), 1907)
        self.assertIsNone(wiki.year_in(cell("not known")))
        self.assertIsNone(wiki.year_in(cell("12345")))
        self.assertIsNone(wiki.year_in(None))

    def test_a_whole_number_in_a_text(self) -> None:
        self.assertEqual(wiki.count_in("75,000"), 75000)
        self.assertEqual(wiki.count_in("12 150"), 12150)
        self.assertEqual(wiki.count_in("14 564"), 14564)
        self.assertEqual(wiki.count_in("18.525"), 18525)
        self.assertEqual(wiki.count_in("30,000 (all-seater)"), 30000)
        self.assertEqual(wiki.count_in("20"), 20)
        self.assertEqual(wiki.count_in("1st"), 1)
        self.assertEqual(wiki.count_in("1,234,567"), 1234567)
        self.assertIsNone(wiki.count_in("about twenty"))
        self.assertIsNone(wiki.count_in(""))
        self.assertIsNone(wiki.count_in(None))


class KitTest(unittest.TestCase):
    def colours(self, *drawn: str) -> list[str]:
        text = pages.club_page("Kit Town", "Q9000030", "Kit Town", [("Founded", "1950")], pages.kits(*drawn) if drawn else None)
        box = wiki.infobox(wiki.parse_html(text))
        assert box is not None
        return wiki.kit_colours(box)

    def test_the_home_kit_gives_the_shirt_first_and_then_what_differs(self) -> None:
        # Sleeves white, shirt and shorts blue, socks white: two colours, in any spelling of them.
        self.assertEqual(self.colours(pages.kit("Home colours", "#FFFFFF", "#0A3D91", "#0a3d91", "#FFF")), ["#0a3d91", "#ffffff"])

    def test_at_most_three_colours(self) -> None:
        self.assertEqual(self.colours(pages.kit("Home colours", "#111111", "#222222", "#333333", "#444444")), ["#222222", "#111111", "#333333"])

    def test_the_home_kit_is_the_one_that_is_read(self) -> None:
        away_first = self.colours(pages.kit("Away colours", "#111111", "#F2C200", "#111111", "#F2C200"), pages.kit("Home colours", "#cc0000", "#cc0000", "#ffffff", "#cc0000"))
        self.assertEqual(away_first, ["#cc0000", "#ffffff"])
        # Kits with other labels: the first one drawn.
        self.assertEqual(self.colours(pages.kit("2026–27 kit", "#00843D", "#00843D", "#00843D", "#00843D")), ["#00843d"])

    def test_a_colour_that_is_not_written_as_a_number_is_passed_over(self) -> None:
        self.assertEqual(self.colours(pages.kit("Home colours", "#00843D", "#00843D", "black", "#00843D")), ["#00843d"])
        self.assertEqual(self.colours(pages.kit("Home colours", "red", "white", "navy", "transparent")), [])

    def test_a_club_without_a_drawing_has_no_colours(self) -> None:
        self.assertEqual(self.colours(), [])


class TableTest(unittest.TestCase):
    def test_a_cell_that_spans_is_in_every_place_it_covers(self) -> None:
        root = wiki.parse_html(
            pages.heading(2, "Results")
            + '<table class="wikitable"><tbody>'
            "<tr><th>Round</th><th colspan=\"2\">Tie</th><th>Day</th></tr>"
            '<tr><td rowspan="2">Semi-finals</td><td>A</td><td>B</td><td rowspan="3">Saturday</td></tr>'
            "<tr><td>C</td><td>D</td></tr>"
            "<tr><td>Final</td><td>A</td><td>C</td></tr>"
            "</tbody></table>"
        )
        (table,) = wiki.tables(root)
        self.assertEqual(table.headings, ["Results"])
        self.assertEqual(table.head, ["Round", "Tie", "Tie", "Day"])
        self.assertEqual(
            [[c.line() for c in row] for row in table.rows],
            [["Semi-finals", "A", "B", "Saturday"], ["Semi-finals", "C", "D", "Saturday"], ["Final", "A", "C", "Saturday"]],
        )

    def test_a_table_inside_a_table_keeps_its_rows_to_itself(self) -> None:
        root = wiki.parse_html(
            '<table class="wikitable"><tr><th>Team</th><th>Kit</th></tr>'
            "<tr><td>Harbour City</td><td><table><tr><td>blue</td><td>white</td></tr></table></td></tr></table>"
        )
        (table,) = wiki.tables(root)
        self.assertEqual(len(table.rows), 1)
        self.assertEqual([c.line() for c in table.rows[0]], ["Harbour City", "blue white"])

    def test_a_table_stands_under_the_headings_above_it(self) -> None:
        plain = '<table class="wikitable"><tr><th>A</th></tr><tr><td>1</td></tr></table>'
        root = wiki.parse_html(
            pages.heading(2, "Teams")
            + pages.heading(3, "Stadiums and locations")
            + plain
            # The older way a heading is written, with the "[edit]" inside it.
            + '<h2><span class="mw-headline" id="League_table">League table</span><span class="mw-editsection">[edit]</span></h2>'
            + plain
            + '<table class="infobox"><tr><td>not a data table</td></tr></table>'
        )
        self.assertEqual([t.headings for t in wiki.tables(root)], [["Teams", "Stadiums and locations"], ["League table"]])


class LeagueTableTest(unittest.TestCase):
    def test_a_final_table_is_read_place_by_place(self) -> None:
        page = wiki.read_season(pages.season_before())
        (table,) = page.tables
        self.assertEqual(table.stage, "")  # the page has one league table
        self.assertEqual([row.position for row in table.rows], [1, 2, 3, 4, 5])
        first = table.rows[0]
        self.assertEqual(first.club, Link("Harbour City F.C.", "Harbour City"))
        self.assertEqual(first.name, "Harbour City")
        self.assertEqual(
            (first.played, first.won, first.drawn, first.lost, first.goals_for, first.goals_against, first.points),
            (8, 6, 1, 1, 17, 6, 19),
        )
        self.assertEqual(first.marks, ("C",))
        self.assertEqual(first.note, "Champions; Qualification for the Continental Cup")
        # A footnote mark on the points is not part of the number, and a row the last column says nothing about has no note.
        self.assertEqual(table.rows[2].points, 10)
        self.assertIsNone(table.rows[1].note)
        self.assertIsNone(table.rows[2].note)
        # One cell of the last column speaks for both relegated clubs.
        self.assertEqual([row.note for row in table.rows[3:]], ["Relegated; Relegation to the Second Division"] * 2)
        self.assertEqual([row.marks for row in table.rows[3:]], [("R",), ("R",)])
        # A club the wiki has no article about is still in its place, by name.
        self.assertEqual(table.rows[4].club, Link("Old Mill F.C.", "Old Mill", missing=True))
        self.assertEqual(table.rows[4].name, "Old Mill")

    def test_only_league_tables_are_league_tables(self) -> None:
        # The page also has its list of clubs, a table of managers and one of goal scorers.
        page = wiki.read_season(pages.season_now())
        self.assertEqual(len(wiki.tables(wiki.parse_html(pages.season_now()))), 4)
        (table,) = page.tables
        self.assertEqual([row.name for row in table.rows], ["Port Vale Bay", "Harbour City", "Riverside Athletic", "Northgate United"])
        self.assertEqual([row.points for row in table.rows], [6, 4, 1, 0])
        self.assertEqual(
            [row.note for row in table.rows],
            ["Qualification for the Continental Cup", None, None, "Relegation to the Second Division"],
        )
        self.assertEqual([row.marks for row in table.rows], [()] * 4)

    def test_points_below_zero_and_a_club_that_is_only_a_name(self) -> None:
        row: pages.Row = (1, "Works Team", 4, 0, 0, 4, 1, 9, "<span>−</span>3", None)
        (table,) = wiki.league_tables(wiki.tables(wiki.parse_html(pages.league_table([row]))))
        self.assertEqual(table.rows[0].points, -3)
        self.assertIsNone(table.rows[0].club)
        self.assertEqual(table.rows[0].name, "Works Team")

    def test_a_line_that_is_not_a_place_is_passed_over(self) -> None:
        table = pages.wikitable(
            ["Pos", "Team", "Pld", "Pts"],
            [["1", pages.HARBOUR, "2", "6"], ["—", "Relegation zone", "", ""], ["2", pages.PORT, "2", "3"]],
        )
        (found,) = wiki.league_tables(wiki.tables(wiki.parse_html(table)))
        self.assertEqual([(row.position, row.name) for row in found.rows], [(1, "Harbour City"), (2, "Port Vale Bay")])
        # Columns the table does not have are not made up.
        self.assertIsNone(found.rows[0].won)
        self.assertIsNone(found.rows[0].goals_for)

    def test_a_templates_view_talk_edit_links_are_not_part_of_a_head(self) -> None:
        # A league table drawn by a template of its own has the template's "v t e" in its "Team" head.
        navbar = (
            '<div class="navbar plainlinks hlist navbar-mini" style="float:right"><ul class="navbar-brackets">'
            + "".join(
                f'<li class="nv-{part}"><a href="https://en.wikipedia.org/wiki/{page}" title="{page}"><abbr title="{what} this template">{letter}</abbr></a></li>'
                for part, page, what, letter in (
                    ("view", "Template:Testland table", "View", "v"),
                    ("talk", "Template talk:Testland table", "Discuss", "t"),
                    ("edit", "Special:EditPage/Template:Testland table", "Edit", "e"),
                )
            )
            + "</ul></div>"
        )
        table = pages.wikitable(["Pos", "Team" + navbar, "Pld", "Pts"], [["1", pages.HARBOUR, "2", "6"], ["2", pages.PORT, "2", "3"]])
        found = wiki.tables(wiki.parse_html(table))
        self.assertEqual(found[0].head, ["Pos", "Team", "Pld", "Pts"])
        (league,) = wiki.league_tables(found)
        self.assertEqual([(row.position, row.name) for row in league.rows], [(1, "Harbour City"), (2, "Port Vale Bay")])

    def split_season(self, *sections: tuple[int, str]) -> list[str]:
        """The stages of a page that has a league table under each of these headings."""
        rows: list[pages.Row] = [(1, pages.HARBOUR, 2, 2, 0, 0, 4, 0, "6", None), (2, pages.PORT, 2, 0, 0, 2, 0, 4, "0", None)]
        body = "".join(pages.heading(level, text) if text else pages.league_table(rows) for level, text in sections)
        return [table.stage for table in wiki.league_tables(wiki.tables(wiki.parse_html(body)))]

    def test_several_tables_are_named_by_the_heading_they_stand_under(self) -> None:
        table = (0, "")
        self.assertEqual(
            self.split_season((2, "Regular season"), (3, "League table"), table, (2, "Championship play-offs"), (3, "Table"), table),
            ["Regular season", "Championship play-offs"],
        )
        # Two under one heading are told apart by a number.
        self.assertEqual(self.split_season((2, "Group stage"), table, table), ["Group stage", "Group stage (2)"])
        # A heading that says no more than "table" is still better than nothing.
        self.assertEqual(self.split_season((2, "League table"), table, table), ["League table", "League table (2)"])
        self.assertEqual(self.split_season(table, table), ["Table", "Table (2)"])
        # One table needs no name, whatever it stands under.
        self.assertEqual(self.split_season((2, "Regular season"), table), [""])


class ClubListTest(unittest.TestCase):
    def test_a_seasons_own_list_of_clubs(self) -> None:
        page = wiki.read_season(pages.season_now())
        self.assertEqual([entry.name for entry in page.clubs], ["Harbour City", "Northgate United", "Port Vale Bay", "Riverside Athletic"])
        first = page.clubs[0]
        self.assertEqual(first.club, Link("Harbour City F.C.", "Harbour City"))
        self.assertEqual((first.location, first.stadium, first.capacity), ("Bayside (Old Port)", "Quay Road", 21000))
        self.assertEqual(page.clubs[2].capacity, 12150)

    def test_a_club_without_an_article_is_listed_by_name(self) -> None:
        page = wiki.read_season(pages.season_before())
        entry = page.clubs[2]
        self.assertEqual(entry.club, Link("Old Mill F.C.", "Old Mill", missing=True))
        self.assertEqual((entry.name, entry.location, entry.stadium, entry.capacity), ("Old Mill", "Millbrook", "The Wheel", 2500))

    def test_a_league_table_is_not_a_list_of_clubs(self) -> None:
        body = pages.league_table([(1, pages.HARBOUR, 2, 2, 0, 0, 4, 0, "6", None)]) + pages.wikitable(["Club", "Manager"], [[pages.HARBOUR, "A. Coach"]])
        self.assertEqual(wiki.club_list(wiki.tables(wiki.parse_html(body))), [])
        # A list needs no more than the club and where it plays.
        listed = wiki.club_list(wiki.tables(wiki.parse_html(pages.wikitable(["Club", "Ground"], [[pages.HARBOUR, "Quay Road"]]))))
        self.assertEqual([(entry.name, entry.location, entry.stadium, entry.capacity) for entry in listed], [("Harbour City", None, "Quay Road", None)])

    def test_a_club_column_headed_team_name(self) -> None:
        body = pages.wikitable(["Team name", "Acronym", "Location", "Stadium", "Capacity"], [[pages.HARBOUR, "HCF", "Bayside", "Quay Road", "21,000"]])
        listed = wiki.club_list(wiki.tables(wiki.parse_html(body)))
        self.assertEqual(
            [(entry.club, entry.name, entry.location, entry.stadium, entry.capacity) for entry in listed],
            [(Link("Harbour City F.C.", "Harbour City"), "Harbour City", "Bayside", "Quay Road", 21000)],
        )


class SeasonTest(unittest.TestCase):
    def test_the_name_of_a_season(self) -> None:
        for text in ("2025–26", "2025-26", "2025/26", "2025–2026", "2025–26 Testland First Division", " 2025 – 26 "):
            self.assertEqual(wiki.season_name(text), SeasonName(2025, "2025/26"), text)
        self.assertEqual(wiki.season_name("2026"), SeasonName(2026, "2026"))
        self.assertEqual(wiki.season_name("2026 Testland First Division"), SeasonName(2026, "2026"))
        self.assertEqual(wiki.season_name("1899–1900"), SeasonName(1899, "1899/00"))
        for text in ("Season 2025", "20255", "First Division", "", None):
            self.assertIsNone(wiki.season_name(text), text)

    def test_the_days_a_text_names(self) -> None:
        self.assertEqual(wiki.days_in("8 August 2025 – 29 May 2026"), ["2025-08-08", "2026-05-29"])
        self.assertEqual(wiki.days_in("August 8, 2025 – May 29, 2026"), ["2025-08-08", "2026-05-29"])
        # A month with no day is taken to its end.
        self.assertEqual(wiki.days_in("August 2025 – May 2026"), ["2025-08-31", "2026-05-31"])
        self.assertEqual(wiki.days_in("21 August 2026 –"), ["2026-08-21"])
        self.assertEqual(wiki.days_in("from late summer"), [])
        self.assertEqual(wiki.days_in(None), [])

    def test_a_season_that_is_over(self) -> None:
        page = wiki.read_season(pages.season_before())
        self.assertEqual(page.facts.item, "Q9000002")
        self.assertEqual(page.season, SeasonName(2025, "2025/26"))
        self.assertEqual(page.competition, Link(pages.LEAGUE, pages.LEAGUE))
        self.assertEqual(page.champions, (Link("Harbour City F.C.", "Harbour City"),))
        self.assertEqual(page.relegated, (Link("Quarry Town", "Quarry Town"), Link("Old Mill F.C.", "Old Mill", missing=True)))
        self.assertEqual(page.promoted, ())
        self.assertEqual(page.previous, Link("2024–25 Testland First Division", "2024–25"))
        self.assertEqual(page.following, Link(pages.NOW, "2026–27"))
        self.assertEqual((page.ends, page.open_ended), ("2026-05-29", False))
        self.assertTrue(page.names_champions)
        self.assertTrue(page.over_by("2026-05-29"))
        self.assertTrue(page.over_by("2026-12-03"))

    def test_a_season_that_is_on(self) -> None:
        page = wiki.read_season(pages.season_now())
        self.assertEqual(page.season, SeasonName(2026, "2026/27"))
        self.assertEqual(page.champions, ())
        self.assertEqual(page.previous, Link(pages.BEFORE, "2025–26"))
        self.assertEqual(page.following, Link("2027–28 Testland First Division", "2027–28", missing=True))
        self.assertEqual((page.ends, page.open_ended), ("2026-08-21", True))
        self.assertFalse(page.names_champions)
        self.assertFalse(page.over_by("2027-12-03"))

    def test_champions_who_are_named_early_do_not_end_a_season(self) -> None:
        # The title is won in April and the page says so at once; the last game is on 29 May.
        page = wiki.read_season(pages.season_before())
        self.assertTrue(page.names_champions)
        self.assertFalse(page.over_by("2026-04-20"))
        self.assertFalse(page.over_by("2026-05-28"))
        # The same with no end written yet.
        open_ended = wiki.read_season(pages.season_before().replace("8 August 2025 – 29 May 2026", "8 August 2025 – present"))
        self.assertEqual((open_ended.ends, open_ended.open_ended), ("2025-08-08", True))
        self.assertFalse(open_ended.over_by("2026-12-03"))
        # A page that gives no dates at all: the champions are all there is to go by.
        undated = wiki.read_season(pages.season_before().replace("8 August 2025 – 29 May 2026", "see below"))
        self.assertEqual((undated.ends, undated.open_ended), (None, False))
        self.assertTrue(undated.over_by("2026-04-20"))

    def test_a_c_in_the_table_names_the_champions_too(self) -> None:
        text = pages.season_before().replace('<th scope="row" class="infobox-label">Champions</th>', '<th scope="row" class="infobox-label">Top goalscorer</th>')
        page = wiki.read_season(text)
        self.assertEqual(page.champions, ())
        self.assertTrue(page.names_champions)
        self.assertTrue(page.over_by("2026-12-03"))

    def test_the_title_names_the_season_when_the_box_does_not(self) -> None:
        page = wiki.read_season(pages.page(pages.NOW, "Q9000003", "<p>The season has not started.</p>"))
        self.assertEqual(page.season, SeasonName(2026, "2026/27"))
        self.assertEqual((page.clubs, page.tables, page.previous, page.competition), ((), (), None, None))
        self.assertIsNone(wiki.read_season(pages.page("Testland Cup", "Q9000040", "<p>A cup.</p>")).season)


class LeaguePageTest(unittest.TestCase):
    def test_a_league_says_where_it_stands_and_which_season_is_on(self) -> None:
        page = wiki.read_league(pages.league_page())
        self.assertEqual(page.facts, wiki.PageFacts(pages.LEAGUE, "Q9000001", None))
        self.assertEqual(
            (page.name, page.country, page.confederation, page.clubs, page.tier),
            ("Testland First Division", "Testland", "UEFA", 4, 1),
        )
        self.assertEqual(page.current, Link(pages.NOW, pages.NOW))
        self.assertEqual(page.relegation_to, Link("Testland Second Division", "Testland Second Division"))
        self.assertIsNone(page.promotion_to)

    def test_a_league_between_two_seasons_links_none(self) -> None:
        self.assertIsNone(wiki.read_league(pages.league_page(current=False)).current)

    def test_what_a_title_adds_in_brackets_is_not_part_of_the_name(self) -> None:
        page = wiki.read_league(pages.page("First Division (Testland)", "Q9000050", "<p>A league.</p>"))
        self.assertEqual(page.name, "First Division")
        self.assertEqual((page.country, page.clubs, page.tier, page.current), (None, None, None, None))


#: Harbour City's first team as its page lists it: both halves of the list, and nobody from the lists below it.
HARBOUR_SQUAD = (
    wiki.SquadPlayer("Adam Keeper", "Adam Keeper", 1, "GK", "TLD"),
    wiki.SquadPlayer("Ben Stopper", None, 4, "DF", "TLD"),
    wiki.SquadPlayer("Carl Middle", "Carl Middle (footballer)", 8, "MF", "NRD"),
    wiki.SquadPlayer("Dan Forward", "Dan Forward", None, "FW", "TLD"),
    wiki.SquadPlayer("Dino", "Dino Example", 10, "FW", "TLD"),
    wiki.SquadPlayer("Eli Younger", None, 21, None, "TLD"),
)


def squad_page(body: str) -> str:
    return pages.page("Some Club", "Q9000099", body)


class SquadTest(unittest.TestCase):
    def test_the_first_team_is_read_in_the_order_of_the_page(self) -> None:
        squad = wiki.read_squad(pages.harbour_page())
        self.assertEqual(squad, HARBOUR_SQUAD)
        # What the list adds in brackets (captain, on loan from a club) is not part of a name.
        self.assertEqual([p.name for p in squad][:1] + [p.name for p in squad][3:4], ["Adam Keeper", "Dan Forward"])
        # A player the wiki has no article about is in the squad, with no article.
        self.assertIsNone(squad[5].article)
        # The lists under "Out on loan" and "Youth academy" are not the first team.
        self.assertNotIn("Lent Out", [p.name for p in squad])
        self.assertNotIn("Young Hopeful", [p.name for p in squad])

    def test_a_list_right_under_the_section(self) -> None:
        self.assertEqual(
            wiki.read_squad(pages.northgate_page()),
            (wiki.SquadPlayer("Gil Gloves", None, 1, "GK", "TLD"), wiki.SquadPlayer("Hal Striker", "Hal Striker", 9, "FW", "TLD")),
        )

    def test_a_page_with_no_list_has_no_squad(self) -> None:
        self.assertEqual(wiki.read_squad(squad_page("<p>Quarry Town is a football club.</p>")), ())
        # A list of players who are somewhere else is no squad either.
        loaned = pages.heading(2, "Players") + pages.heading(3, "Out on loan") + pages.squad_table([("30", "GK", "TLD", pages.player("Lent Out"))])
        self.assertEqual(wiki.read_squad(squad_page(loaned)), ())
        # Nor is the squad of another year, however the table is drawn.
        former = pages.heading(2, "Former players") + pages.squad_table([("9", "FW", "TLD", pages.player("Old Hand"))])
        self.assertEqual(wiki.read_squad(squad_page(former)), ())

    def test_what_a_cell_does_not_say_is_left_out(self) -> None:
        rows = [
            ("0", "GK", "TLD", pages.player("Nil Number")),
            ("100", "DF", "TLD", pages.player("Big Number")),
            ("7", "Winger", "TLD", pages.player("Wide Man")),
            ("", "mf", "TLD", pages.player("Lower Case")),
        ]
        # A list written by hand, with other words in its head and no column for the country.
        plain = (
            '<table class="wikitable football-squad"><tbody><tr><th>Number</th><th>Position</th><th>Name</th></tr>'
            "<tr><td>3</td><td>DF</td><td>Plain Row (vice-captain)</td></tr></tbody></table>"
        )
        squad = wiki.read_squad(squad_page(pages.heading(2, "Current squad") + pages.squad_table(rows) + plain))
        self.assertEqual(
            squad,
            (
                wiki.SquadPlayer("Nil Number", None, None, "GK", "TLD"),
                wiki.SquadPlayer("Big Number", None, None, "DF", "TLD"),
                wiki.SquadPlayer("Wide Man", None, 7, None, "TLD"),
                wiki.SquadPlayer("Lower Case", None, None, "MF", "TLD"),
                wiki.SquadPlayer("Plain Row", None, 3, "DF", None),
            ),
        )

    def test_a_player_the_page_lists_twice_is_in_the_squad_once(self) -> None:
        rows = [("5", "DF", "TLD", pages.player("Sam Twice")), ("5", "DF", "TLD", pages.player("Sam Twice")), ("15", "DF", "TLD", pages.player("Sam Twice"))]
        squad = wiki.read_squad(squad_page(pages.heading(2, "Squad") + pages.squad_table(rows)))
        # Two players can share a name; one player cannot wear a number twice.
        self.assertEqual([(p.name, p.number) for p in squad], [("Sam Twice", 5), ("Sam Twice", 15)])

    def test_a_table_that_is_not_a_list_of_players_is_passed_over(self) -> None:
        staff = '<table class="wikitable football-squad"><tbody><tr><th>Position</th><th>Staff</th></tr><tr><td>Manager</td><td>Ann Coach</td></tr></tbody></table>'
        body = pages.heading(2, "Players") + staff + pages.squad_table([("1", "GK", "TLD", pages.player("Gil Gloves"))])
        self.assertEqual([p.name for p in wiki.read_squad(squad_page(body))], ["Gil Gloves"])

    def test_the_list_is_found_in_a_long_page(self) -> None:
        long_page = pages.harbour_page().replace("</body>", "<p>" + "history " * 150_000 + "</p></body>")
        self.assertGreater(len(long_page), 1_000_000)
        self.assertEqual(wiki.read_squad(long_page), HARBOUR_SQUAD)


class ClubPageTest(unittest.TestCase):
    def test_a_club_page(self) -> None:
        self.assertEqual(
            wiki.read_club(pages.harbour_page()),
            wiki.ClubPage(
                facts=wiki.PageFacts("Harbour City F.C.", "Q9000011", None),
                name="Harbour City",
                official_name="Harbour City Football Club",
                short_name="HAR",
                founded=1899,
                stadium="Quay Road",
                capacity=21000,
                colors=("#0a3d91", "#ffffff"),
                squad=HARBOUR_SQUAD,
            ),
        )

    def test_a_club_page_says_only_what_it_says(self) -> None:
        page = wiki.read_club(pages.northgate_page())
        # The words are the page's own; tidying them for the database is the crawl's business.
        self.assertEqual((page.name, page.short_name), ("Northgate United (The Gate)", "NGU (or Gate)"))
        self.assertEqual((page.founded, page.stadium, page.capacity, page.colors), (1921, "The Gatehouse", None, ("#00843d",)))

    def test_an_article_without_a_box_is_still_a_club(self) -> None:
        page = wiki.read_club(pages.page("Quarry Town", "Q9000014", "<p>Quarry Town is a football club.</p>"))
        self.assertEqual(page, wiki.ClubPage(wiki.PageFacts("Quarry Town", "Q9000014", None), None, None, None, None, None, None, ()))

    def test_the_box_is_found_in_a_long_page(self) -> None:
        # A table before the box, and a megabyte of article after it.
        before = '<table class="ambox"><tr><td>This article needs more sources.</td></tr></table>'
        long_page = pages.harbour_page().replace('<table class="infobox', before + '<table class="infobox', 1).replace("</body>", "<p>" + "history " * 150_000 + "</p></body>")
        self.assertGreater(len(long_page), 1_000_000)
        self.assertEqual(wiki.read_club(long_page), wiki.read_club(pages.harbour_page()))


class KitDealTest(unittest.TestCase):
    """Who makes a club's kit and whose name is on its shirt: a season's table of it, and a club's own list."""

    def deals(self, more: str) -> list[tuple[str, str | None, str | None]]:
        page = wiki.read_season(pages.season_now(more=more))
        return [(deal.name, deal.maker, deal.sponsor) for deal in page.kits]

    def test_a_season_page_without_such_a_table_says_nothing(self) -> None:
        self.assertEqual(wiki.read_season(pages.season_now()).kits, ())
        self.assertEqual(wiki.read_season(pages.season_before()).kits, ())

    def test_a_seasons_table_of_kits(self) -> None:
        table = pages.kit_table(
            [
                [pages.HARBOUR, "A. Coach", "Adam Keeper", pages.link("Anchor Sportswear", "Anchor"), f"Bay Ferries{pages.note_mark(3)}", "Quay Bank"],
                # Nobody on the shirt, said in words and said with a dash.
                [pages.NORTHGATE, "B. Coach", "Gil Gloves", "Gatewear", "None", "—"],
                [pages.PORT, "C. Coach", "D. Captain", "Anchor", "—", ""],
                # Not known yet: nothing is said, which is not the same as nobody.
                [pages.RIVERSIDE, "E. Coach", "F. Captain", "TBA", "", ""],
            ]
        )
        page = wiki.read_season(pages.season_now(more=table))
        self.assertEqual(
            [(deal.name, deal.maker, deal.sponsor) for deal in page.kits],
            # The sponsor is the one on the chest; the sleeve's is another column. Riverside's row says nothing, so it is not a row.
            [("Harbour City", "Anchor", "Bay Ferries"), ("Northgate United", "Gatewear", ""), ("Port Vale Bay", "Anchor", "")],
        )
        self.assertEqual(page.kits[0].club, Link("Harbour City F.C.", "Harbour City"))
        # The season's other tables are read as before.
        self.assertEqual([c.name for c in page.clubs], ["Harbour City", "Northgate United", "Port Vale Bay", "Riverside Athletic"])
        self.assertEqual(len(page.tables), 1)

    def test_heads_the_wiki_also_uses(self) -> None:
        row = [[pages.HARBOUR, "Anchor", "Bay Ferries"]]
        for head in (["Team", "Kit maker", "Main shirt sponsor"], ["Club", "Kit supplier", "Shirt sponsor(s)"], ["Team", "Manufacturer", "Main sponsor"]):
            self.assertEqual(self.deals(pages.kit_table(row, head)), [("Harbour City", "Anchor", "Bay Ferries")], head)
        # One of the two columns is enough.
        self.assertEqual(self.deals(pages.kit_table([[pages.HARBOUR, "Anchor"]], ["Team", "Kit manufacturer"])), [("Harbour City", "Anchor", None)])
        self.assertEqual(self.deals(pages.kit_table([[pages.HARBOUR, "Bay Ferries"]], ["Team", "Shirt sponsor"])), [("Harbour City", None, "Bay Ferries")])
        # A column that mixes the two cannot be read one by one, and a sponsor of the sleeve alone is not the shirt's.
        self.assertEqual(self.deals(pages.kit_table([[pages.HARBOUR, "Anchor / Bay Ferries"]], ["Team", "Kit manufacturer and shirt sponsor"])), [])
        self.assertEqual(self.deals(pages.kit_table([[pages.HARBOUR, "Quay Bank"]], ["Team", "Shirt sponsor (sleeve)"])), [])
        # Several names in a cell are kept, one after the other; a long remark is not a name.
        self.assertEqual(self.deals(pages.kit_table([[pages.HARBOUR, "Anchor", "Bay Ferries<br/>Quay Bank"]], ["Team", "Kit manufacturer", "Shirt sponsor"]))[0][2], "Bay Ferries, Quay Bank")
        self.assertEqual(self.deals(pages.kit_table([[pages.HARBOUR, "Anchor", "word " * 30]], ["Team", "Kit manufacturer", "Shirt sponsor"])), [("Harbour City", "Anchor", None)])

    def test_a_head_of_two_rows(self) -> None:
        table = (
            '<table class="wikitable"><tbody>'
            '<tr><th rowspan="2">Team</th><th rowspan="2">Kit manufacturer</th><th colspan="2">Shirt sponsors</th></tr>'
            "<tr><th>Front</th><th>Sleeve</th></tr>"
            f"<tr><td>{pages.HARBOUR}</td><td>Anchor</td><td>Bay Ferries</td><td>Quay Bank</td></tr>"
            f"<tr><td>{pages.PORT}</td><td>Tidewear</td><td>None</td><td>Quay Bank</td></tr>"
            "</tbody></table>"
        )
        self.assertEqual(self.deals(pages.heading(3, "Personnel and kits") + table), [("Harbour City", "Anchor", "Bay Ferries"), ("Port Vale Bay", "Tidewear", "")])

    def test_a_league_table_is_not_a_table_of_kits(self) -> None:
        # The list of clubs and the league table have a club column too, and say nothing about kits.
        self.assertEqual(wiki.kit_deals(wiki.tables(wiki.parse_html(pages.season_before()))), [])

    def club(self, more: str) -> tuple[str | None, str | None]:
        page = wiki.read_club(pages.club_page("Harbour City F.C.", "Q9000011", "Harbour City", [("Founded", "1899")], more=more))
        return (page.kit_maker, page.sponsor)

    def test_a_clubs_own_list_gives_the_period_that_is_still_on(self) -> None:
        self.assertEqual(self.club(pages.kit_history([["1990–2019", "Oldwear", "Old Bank"], ["2019–2022", "Anchor", "None"], ["2022–", "Anchor", "Bay Ferries"]])), ("Anchor", "Bay Ferries"))
        for period in ("2022–present", "2022–Present", "2022 – present", "2022-", "2022—", "Since 2022", "2022–0000", "2021–22–present"):
            self.assertEqual(self.club(pages.kit_history([["2019–2022", "Oldwear", "Old Bank"], [period, "Anchor", "Bay Ferries"]])), ("Anchor", "Bay Ferries"), period)
        # The newest period first.
        self.assertEqual(self.club(pages.kit_history([["2022–", "Anchor", "Bay Ferries"], ["2019–2022", "Oldwear", "Old Bank"]])), ("Anchor", "Bay Ferries"))
        # No sponsor is said, and a cell that is empty says nothing.
        self.assertEqual(self.club(pages.kit_history([["2022–", "Anchor", "None"]])), ("Anchor", ""))
        self.assertEqual(self.club(pages.kit_history([["2022–", "Anchor", ""]])), ("Anchor", None))

    def test_a_period_with_an_end_is_not_read(self) -> None:
        # The page does not say on which day it was written, so a season with an end may be over.
        for period in ("2019–2022", "2025–26", "2025–2026", "2026", "present"):
            self.assertEqual(self.club(pages.kit_history([[period, "Anchor", "Bay Ferries"]])), (None, None), period)
        self.assertEqual(self.club(""), (None, None))

    def test_other_shapes_of_a_clubs_list(self) -> None:
        # The sponsor of the sleeve is another column; only the maker; a maker's cell that runs over several periods.
        head = ["Period", "Kit manufacturer", "Shirt main sponsor", "Shirt sponsor (sleeve)"]
        self.assertEqual(self.club(pages.kit_history([["2021–", "Anchor", "Bay Ferries", "None"]], head, "Kit manufacturers and shirt sponsors")), ("Anchor", "Bay Ferries"))
        self.assertEqual(self.club(pages.kit_history([["2023–", "Anchor", ""]], ["Period", "Kit manufacturer", "Notes"], "Kit manufacturers")), ("Anchor", None))
        spanned = (
            pages.heading(2, "Kit")
            + '<table class="wikitable"><tbody><tr><th>Years</th><th>Kit manufacturer</th><th>Shirt sponsor</th></tr>'
            '<tr><td>2015–2020</td><td rowspan="2">Anchor</td><td>Old Bank</td></tr><tr><td>2020–present</td><td>Bay Ferries</td></tr></tbody></table>'
        )
        self.assertEqual(self.club(spanned), ("Anchor", "Bay Ferries"))
        # A table that is not under a heading about kits is not looked at.
        elsewhere = pages.heading(2, "Managers") + pages.wikitable(["Period", "Kit manufacturer", "Shirt sponsor"], [["2022–", "Anchor", "Bay Ferries"]])
        self.assertEqual(self.club(elsewhere), (None, None))

    def test_rows_that_are_on_and_disagree_say_nothing(self) -> None:
        both = pages.kit_history([["2022–", "Anchor", "Bay Ferries"], ["2024–", "Anchor", "Quay Bank"]])
        self.assertEqual(self.club(both), ("Anchor", None))

    def test_the_list_is_found_in_a_long_page(self) -> None:
        history = pages.kit_history([["2022–", "Anchor", "Bay Ferries"]])
        long_page = pages.harbour_page().replace("</body>", history + pages.heading(2, "History") + "<p>" + "history " * 150_000 + "</p></body>")
        self.assertGreater(len(long_page), 1_000_000)
        page = wiki.read_club(long_page)
        self.assertEqual((page.kit_maker, page.sponsor, page.squad), ("Anchor", "Bay Ferries", HARBOUR_SQUAD))


# A made-up crest of Harbour City, in the places the wiki keeps its pictures: an SVG drawing 190 x 253,
# shown 250 and 500 pixels wide on the host a page names its thumbnails on.
THUMB = "//thumb.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour_City_crest.svg/{}px-Harbour_City_crest.svg.png" + pages.VISITS
UPLOAD = "https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour_City_crest.svg/{}px-Harbour_City_crest.svg.png"


class CrestTest(unittest.TestCase):
    def crest(self, cell: str) -> wiki.Crest | None:
        return wiki.read_crest(pages.with_crest(pages.harbour_page(), cell))

    def test_the_picture_at_the_top_of_the_infobox_in_the_sizes_the_page_shows(self) -> None:
        crest = self.crest(pages.crest_cell("Harbour_City_crest.svg", 190, 253, THUMB.format(250), [THUMB.format(500) + " 2x"], drawing=True))
        assert crest is not None
        self.assertEqual((crest.file, crest.page, crest.width, crest.height, crest.drawing), ("Harbour_City_crest.svg", "https://en.wikipedia.org/wiki/File:Harbour_City_crest.svg", 190, 253, True))
        # Asked of the host the Robot policy names, by the same path, and without what only counts visits.
        self.assertEqual(crest.pictures, (wiki.Picture(UPLOAD.format(250), 250, 333, False), wiki.Picture(UPLOAD.format(500), 500, 666, False)))
        self.assertEqual(crest.passed, ())
        # 250 x 333 is large enough for a texture of 256: the smaller one is taken.
        self.assertEqual(crest.pick(), crest.pictures[0])
        # A wide crest is not: 250 x 105 is smaller than the texture on both sides, so the next size is taken.
        wide = self.crest(pages.crest_cell("Harbour_City_crest.svg", 512, 215, THUMB.format(250), [THUMB.format(500) + " 2x"], drawing=True))
        assert wide is not None
        self.assertEqual((wide.pick().width, wide.pick().height), (500, 210))  # type: ignore[union-attr]

    def test_a_small_file_is_shown_as_itself(self) -> None:
        # A PNG of 316 x 316: the page shows a thumbnail 250 wide, and for twice the size the file itself.
        original = "//upload.wikimedia.org/wikipedia/en/c/cd/Harbour_City_badge.png" + pages.VISITS.replace("thumbnail", "thumbnail_unscaled")
        thumb = "//thumb.wikimedia.org/wikipedia/en/thumb/c/cd/Harbour_City_badge.png/250px-Harbour_City_badge.png" + pages.VISITS
        crest = self.crest(pages.crest_cell("Harbour_City_badge.png", 316, 316, thumb, [original + " 2x"]))
        assert crest is not None
        self.assertEqual(
            crest.pictures,
            (
                wiki.Picture("https://upload.wikimedia.org/wikipedia/en/thumb/c/cd/Harbour_City_badge.png/250px-Harbour_City_badge.png", 250, 250, False),
                wiki.Picture("https://upload.wikimedia.org/wikipedia/en/c/cd/Harbour_City_badge.png", 316, 316, True),
            ),
        )
        self.assertTrue(crest.pick().original)  # type: ignore[union-attr]
        # A file smaller than the texture on both sides is shown as itself only, and taken as it is.
        tiny = self.crest(pages.crest_cell("Harbour_City_badge.png", 200, 180, original))
        assert tiny is not None
        self.assertEqual([(p.width, p.height, p.original) for p in tiny.pictures], [(200, 180, True)])
        self.assertEqual(tiny.pick(), tiny.pictures[0])

    def test_what_is_never_asked_for(self) -> None:
        crest = self.crest(
            pages.crest_cell(
                "Harbour_City_crest.svg", 190, 253,
                # A thumbnail of a width that is no standard size: Wikimedia refuses it.
                "//thumb.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour_City_crest.svg/220px-Harbour_City_crest.svg.png",
                [
                    # An address that asks for something besides counting visits.
                    "//upload.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour_City_crest.svg/500px-Harbour_City_crest.svg.png?width=500 2x",
                    # Another host altogether.
                    "//pictures.example/Harbour_City_crest.png 3x",
                    # The drawing itself.
                    "//upload.wikimedia.org/wikipedia/en/a/ab/Harbour_City_crest.svg 4x",
                ],
                drawing=True,
            )
        )
        assert crest is not None
        self.assertEqual(crest.pictures, ())
        self.assertIsNone(crest.pick())
        self.assertEqual(len(crest.passed), 4)
        for words in ("no standard size", "asks for something (width)", "not an address of Wikimedia's pictures", "the drawing itself (SVG)"):
            self.assertTrue(any(words in why for why in crest.passed), words)

    def test_no_picture_in_the_infobox(self) -> None:
        self.assertIsNone(wiki.read_crest(pages.harbour_page()))
        self.assertIsNone(wiki.read_crest(pages.page("Quarry Town", "Q9000014", "<p>No infobox at all.</p>")))
        # A picture of a table inside the box (the kits) is not the crest.
        kit_picture = '<tr><td><table><tr><td class="infobox-image"><img src="//upload.wikimedia.org/wikipedia/commons/1/1a/Kit_body.png" data-file-width="38" data-file-height="59"/></td></tr></table></td></tr>'
        self.assertIsNone(self.crest(kit_picture))

    def test_the_same_article_in_another_language(self) -> None:
        arabic = "https://ar.wikipedia.org/wiki/%D9%86%D8%A7%D8%AF%D9%8A"
        page = pages.harbour_page().replace("</body>", pages.language_links({"fr": "https://fr.wikipedia.org/wiki/Harbour", "ar": arabic}) + "</body>")
        self.assertEqual(wiki.language_link(page, "ar"), arabic)
        self.assertEqual(wiki.language_link(page, "fr"), "https://fr.wikipedia.org/wiki/Harbour")
        self.assertIsNone(wiki.language_link(page, "de"))
        self.assertIsNone(wiki.language_link(pages.harbour_page(), "ar"))
        # Written without its scheme, it is an https address all the same; its fragment is not part of it.
        self.assertEqual(wiki.language_link(pages.language_links({"ar": "//ar.wikipedia.org/wiki/X#Top"}), "ar"), "https://ar.wikipedia.org/wiki/X")
        # Anything but an article of that language's wiki is not taken: another host, a query, a link that is not in the list.
        for href in ("https://ar.example/wiki/X", "https://ar.wikipedia.org/w/index.php?title=X", "https://ar.wikipedia.org/wiki/X?action=edit"):
            self.assertIsNone(wiki.language_link(pages.language_links({"ar": href}), "ar"), href)
        self.assertIsNone(wiki.language_link(f'<a href="{arabic}" hreflang="ar">in Arabic</a>', "ar"))

    def test_media_address(self) -> None:
        self.assertEqual(
            wiki.media_address("//thumb.wikimedia.org/wikipedia/commons/thumb/1/11/Crest.png/250px-Crest.png?utm_source=x&utm_content=y"),
            ("https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Crest.png/250px-Crest.png", "250px-Crest.png"),
        )
        self.assertEqual(wiki.media_address("https://upload.wikimedia.org/wikipedia/en/8/87/Club_%282020%29.png"), ("https://upload.wikimedia.org/wikipedia/en/8/87/Club_%282020%29.png", "Club_(2020).png"))
        self.assertIsInstance(wiki.media_address("http://upload.wikimedia.org/wikipedia/en/8/87/Club.png"), str)
        self.assertIsInstance(wiki.media_address("//upload.wikimedia.org/static/images/logo.png"), str)


if __name__ == "__main__":
    unittest.main()
