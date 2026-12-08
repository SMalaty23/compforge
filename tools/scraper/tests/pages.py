"""Made-up article pages in the shape the wiki serves them, for the tests.

No page of any website is in here: the country, the league and the clubs do not exist. Only the
shape is real: where a page keeps its title and its Wikidata item, how an infobox, a league
table, a club's kit and its squad list are written.
"""

from __future__ import annotations

import json

from compforge_scraper import wikipedia as wiki

# Enough of a robots.txt for the crawl's addresses: articles are open, the folders of the software are not.
ROBOTS = "User-agent: *\nDisallow: /w/\nDisallow: /api/\nDisallow: /wiki/Special:\n"


def link(title: str, text: str | None = None, missing: bool = False) -> str:
    href = "https://en.wikipedia.org/wiki/" + title.replace(" ", "_") + ("?action=edit&amp;redlink=1" if missing else "")
    extra = ' class="new"' if missing else ""
    return f'<a rel="mw:WikiLink" href="{href}" title="{title}"{extra}>{text or title}</a>'


def page(title: str, item: str | None, body: str, redirected_from: str | None = None) -> str:
    """A whole article page: the settings a page carries about itself, then its text."""
    conf: dict[str, object] = {"wgBreakFrames": False, "wgNamespaceNumber": 0, "wgPageName": title.replace(" ", "_"), "wgTitle": title}
    if redirected_from is not None:
        conf["wgRedirectedFrom"] = redirected_from.replace(" ", "_")
    if item is not None:
        conf["wgWikibaseItemId"] = item
    settings = json.dumps(conf, separators=(",", ":"), ensure_ascii=False)
    return (
        f"<!DOCTYPE html><html><head><title>{title} - Wikipedia</title>"
        f"<script>(function(){{RLCONF={settings};RLSTATE={{}};}}());</script>"
        f'<link rel="canonical" href="https://en.wikipedia.org/wiki/{title.replace(" ", "_")}"></head>'
        f'<body><div class="mw-parser-output">{body}</div></body></html>'
    )


def heading(level: int, text: str) -> str:
    anchor = text.replace(" ", "_")
    return f'<div class="mw-heading mw-heading{level}"><h{level} id="{anchor}">{text}</h{level}><span class="mw-editsection">[edit]</span></div>'


def infobox(caption: str, rows: list[tuple[str, str]], wide: list[str] | None = None, classes: str = "infobox") -> str:
    body = "".join(f'<tr><th scope="row" class="infobox-label">{label}</th><td class="infobox-data">{value}</td></tr>' for label, value in rows)
    body += "".join(f'<tr><td colspan="2" class="infobox-full-data">{cell}</td></tr>' for cell in (wide or []))
    return f'<table class="{classes}"><caption class="infobox-title">{caption}</caption><tbody>{body}</tbody></table>'


def kit(label: str, sleeve: str, shirt: str, shorts: str, socks: str) -> str:
    """One kit as an infobox draws it: five blocks of colour, each with a picture laid over it."""

    def block(colour: str, where: str) -> str:
        return (
            f'<div style="position: absolute; {where} background-color: {colour};color:inherit;"><span><img src="//upload.example/pattern.png"/></span></div>'
            f'<div style="position: absolute; {where}"><span><img src="//upload.example/outline.png"/></span></div>'
        )

    blocks = (
        block(sleeve, "left: 0px; top: 0px; width: 31px; height: 59px;")
        + block(shirt, "left: 31px; top: 0px; width: 38px; height: 59px;")
        + block(sleeve, "left: 69px; top: 0px; width: 31px; height: 59px;")
        + block(shorts, "left: 0px; top: 59px; width: 100px; height: 36px;")
        + block(socks, "left: 0px; top: 95px; width: 100px; height: 40px;")
    )
    return (
        '<td style="padding:0"><div style="width: 100px; margin: 0 auto; padding: 0;">'
        f'<div style="position: relative; width: 100px; height: 135px;">{blocks}</div>'
        f'<div style="padding-top: 0.6em; text-align: center;"><b>{label}</b></div></div></td>'
    )


def kits(*drawn: str) -> str:
    return f'<td style="padding: 0; background: #fff;" colspan="2"><table role="presentation" style="width:100%"><tbody><tr>{"".join(drawn)}</tr></tbody></table></td>'


def club_infobox(caption: str, rows: list[tuple[str, str]], kit_cell: str | None = None) -> str:
    box = infobox(caption, rows, classes="infobox vcard")
    if kit_cell is None:
        return box
    return box.replace("</tbody></table>", f"<tr>{kit_cell}</tr></tbody></table>")


#: What the wiki adds to the address of every picture it shows: it only counts visits.
VISITS = "?utm_source=en.wikipedia.org&amp;utm_campaign=parser&amp;utm_content=thumbnail"


def crest_cell(file: str, width: int, height: int, src: str, srcset: list[str] | None = None, drawing: bool = False, file_page: str | None = None) -> str:
    """The picture at the top of a club's infobox, as the wiki writes it: one size in `src`, more in
    `srcset` ("<address> 2x"), the file's own size and kind, and a link to the file's page (on another
    wiki its namespace has another name: `file_page`)."""
    page = file_page or f"https://en.wikipedia.org/wiki/File:{file}"
    sizes = f' srcset="{", ".join(srcset)}"' if srcset else ""
    kind = "drawing" if drawing else "bitmap"
    return (
        f'<tr><td colspan="2" class="infobox-image"><span class="mw-default-size" typeof="mw:File/Frameless">'
        f'<a href="{page}" class="mw-file-description"><img resource="{page}" src="{src}" decoding="async"{sizes} '
        f'data-file-width="{width}" data-file-height="{height}" data-file-type="{kind}" class="mw-file-element"/></a></span></td></tr>'
    )


def language_links(links: dict[str, str]) -> str:
    """The list of the same article in other languages, as a page has it beside its text: language -> address."""
    items = "".join(
        f'<li class="interlanguage-link interwiki-{lang} mw-list-item"><a href="{href}" title="the article in {lang}" lang="{lang}" '
        f'hreflang="{lang}" data-language-local-name="{lang}" class="interlanguage-link-target"><span>{lang}</span></a></li>'
        for lang, href in links.items()
    )
    return f'<ul class="vector-menu-content-list">{items}</ul>'


def with_crest(text: str, cell: str) -> str:
    """A page whose first infobox has `cell` as its first row."""
    at = text.index('<table class="infobox')
    body = text.index("<tbody>", at) + len("<tbody>")
    return text[:body] + cell + text[body:]


def wikitable(head: list[str], rows: list[list[str]], classes: str = "wikitable sortable") -> str:
    top = "".join(f"<th>{cell}</th>" for cell in head)
    body = "".join("<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>" for row in rows)
    return f'<table class="{classes}"><tbody><tr>{top}</tr>{body}</tbody></table>'


#: (place, the club's cell, played, won, drawn, lost, goals for, goals against, points, what the last column says)
Row = tuple[int, str, int, int, int, int, int, int, str, "str | None"]


def league_table(rows: list[Row], last: str = "Qualification or relegation") -> str:
    """A league table as the wiki's table module writes it: the place in a cell, the club in a row head,
    a minus sign of its own, and one cell in the last column for all the rows it speaks of."""
    head = "".join(
        f'<th scope="col" width="28"><abbr title="{long}">{short}</abbr></th>' if long else f'<th scope="col" width="190">{short}</th>'
        for short, long in (
            ("Pos", "Position"), ("Team", ""), ("Pld", "Played"), ("W", "Won"), ("D", "Drawn"), ("L", "Lost"),
            ("GF", "Goals for"), ("GA", "Goals against"), ("GD", "Goal difference"), ("Pts", "Points"),
        )  # fmt: skip
    )
    head += f'<th scope="col">{last}</th>'
    out = []
    for index, (place, club, played, won, drawn, lost, goals_for, goals_against, points, note) in enumerate(rows):
        difference = goals_for - goals_against
        shown = f"+{difference}" if difference > 0 else (f"<span>−</span>{-difference}" if difference < 0 else "0")
        cells = f'<td style="text-align: center;">{place}</td><th scope="row" style="text-align: left;">{club}</th>'
        cells += "".join(f"<td>{n}</td>" for n in (played, won, drawn, lost, goals_for, goals_against))
        cells += f'<td>{shown}</td><td style="font-weight: bold;">{points}</td>'
        if note is not None and (index == 0 or rows[index - 1][9] != note):
            span = 1
            while index + span < len(rows) and rows[index + span][9] == note:
                span += 1
            cells += f'<td rowspan="{span}">{note}</td>' if span > 1 else f"<td>{note}</td>"
        out.append(f"<tr>{cells}</tr>")
    return f'<table class="wikitable" style="text-align:center;"><tbody><tr>{head}</tr>{"".join(out)}</tbody></table>'


#: The head of a season's table of kits, as the wiki's season pages write it.
KIT_HEAD = ["Team", "Manager", "Captain", "Kit manufacturer", "Shirt sponsor (chest)", "Shirt sponsor (sleeve)"]


def kit_table(rows: list[list[str]], head: list[str] | None = None) -> str:
    """A season's "Personnel and kits": who manages each club, who makes its kit, whose name is on the shirt."""
    return heading(3, "Personnel and kits") + wikitable(head or KIT_HEAD, rows)


def kit_history(rows: list[list[str]], head: list[str] | None = None, title: str = "Kit suppliers and shirt sponsors") -> str:
    """A club's own list of its kit makers and sponsors, period by period."""
    return heading(2, title) + wikitable(head or ["Period", "Kit manufacturer", "Shirt sponsor"], rows, classes="wikitable")


def marked(club: str, letter: str) -> str:
    return f'{club} <span style="font-weight:bold">({letter})</span>'


def note_mark(number: int) -> str:
    return f'<sup class="mw-ref reference"><a href="#cite_note-{number}"><span class="mw-reflink-text">[{number}]</span></a></sup>'


# ---------------------------------------------------------------------------
# Testland: one league, two seasons, six clubs
# ---------------------------------------------------------------------------

LEAGUE = "Testland First Division"
NOW = "2026–27 Testland First Division"
BEFORE = "2025–26 Testland First Division"

HARBOUR = link("Harbour City F.C.", "Harbour City")
PORT = link("Port Vale Bay A.F.C.", "Port Vale Bay")
NORTHGATE = link("Northgate United")
#: The same club under a title that redirects to its article.
NORTHGATE_SHORT = link("Northgate")
QUARRY = link("Quarry Town")
#: A club the wiki has no article about.
OLD_MILL = link("Old Mill F.C.", "Old Mill", missing=True)
RIVERSIDE = link("Riverside Athletic")


def league_page(clubs: int = 4, current: bool = True) -> str:
    rows = [
        ("Founded", "1901"),
        ("Country", "Testland"),
        ("Confederation", link("Union of Example Football Associations", "UEFA")),
        ("Number of clubs", f'<a href="#Clubs">{clubs}</a>'),
        ("Level on pyramid", link("Testland football league system", "1st")),
        (f'{link("Promotion and relegation", "Relegation")} to', link("Testland Second Division")),
    ]
    wide = [f"<i>Current: {link(NOW)}</i>"] if current else []
    return page(LEAGUE, "Q9000001", infobox(f"{LEAGUE}<br/>TFD", rows, wide) + "<p>The top flight of Testland.</p>")


def season_now(extra_row: Row | None = None, more: str = "") -> str:
    box = infobox(
        link(LEAGUE),
        [("Season", "2026–27"), ("Dates", "21 August 2026 –"), ("Matches", "4")],
        [f'<div style="float: left;">← {link(BEFORE, "2025–26")} </div><div style="float: right;">{link("2027–28 Testland First Division", "2027–28", missing=True)} → </div>'],
    )
    clubs = wikitable(
        ["Team", "Location", f"Stadium{note_mark(1)}", "Capacity"],
        [
            [HARBOUR, f'{link("Bayside")} (Old Port)', link("Quay Road"), "21,000"],
            [NORTHGATE, "Northgate", link("The Gatehouse"), "9,400"],
            [PORT, link("Port Vale"), "Vale Park", "12,150"],
            [RIVERSIDE, "Riverside", "Mill Lane", "4,000"],
        ],
    )
    rows: list[Row] = [
        (1, PORT, 2, 2, 0, 0, 5, 1, "6", "Qualification for the Continental Cup"),
        (2, HARBOUR, 2, 1, 1, 0, 3, 2, "4", None),
        (3, RIVERSIDE, 2, 0, 1, 1, 1, 3, "1", None),
        (4, NORTHGATE, 2, 0, 0, 2, 1, 4, "0", "Relegation to the Second Division"),
    ]
    if extra_row is not None:
        rows.append(extra_row)
    return page(
        NOW,
        "Q9000003",
        box
        + heading(2, "Teams")
        + heading(3, "Stadiums and locations")
        + clubs
        + more
        + heading(3, "Managerial changes")
        + wikitable(["Team", "Outgoing manager", "Date"], [[HARBOUR, "A. Coach", "1 September 2026"]])
        + heading(2, "League table")
        + league_table(rows)
        + heading(2, "Statistics")
        + heading(3, "Top scorers")
        + wikitable(["Rank", "Player", "Club", "Goals"], [["1", "A. Striker", PORT, "3"]]),
    )


def season_before(more: str = "") -> str:
    box = infobox(
        link(LEAGUE),
        [
            ("Season", "2025–26"),
            ("Dates", "8 August 2025 – 29 May 2026"),
            ("Champions", f'{HARBOUR}<br/><span style="font-size: 85%;">12th title</span>'),
            ("Relegated", f"{QUARRY}<br/>{OLD_MILL}"),
        ],
        [f'<div style="float: left;">← {link("2024–25 Testland First Division", "2024–25")} </div><div style="float: right;">{link(NOW, "2026–27")} → </div>'],
    )
    clubs = wikitable(
        ["Team", "Location", "Stadium", "Capacity"],
        [
            [HARBOUR, "Bayside", link("Quay Road"), "21,000"],
            [NORTHGATE, "Northgate", link("The Gatehouse"), "9,400"],
            [OLD_MILL, "Millbrook", "The Wheel", "2,500"],
            [PORT, link("Port Vale"), "Vale Park", "12,150"],
            [QUARRY, "Quarry Hill", "Stone Road", "6,000"],
        ],
    )
    table = league_table(
        [
            (1, marked(HARBOUR, "C"), 8, 6, 1, 1, 17, 6, "19", "Qualification for the Continental Cup"),
            (2, PORT, 8, 5, 1, 2, 12, 8, "16", None),
            (3, NORTHGATE_SHORT, 8, 3, 2, 3, 9, 9, f"10{note_mark(2)}", None),
            (4, marked(QUARRY, "R"), 8, 2, 1, 5, 7, 13, "7", "Relegation to the Second Division"),
            (5, marked(OLD_MILL, "R"), 8, 1, 1, 6, 5, 14, "4", "Relegation to the Second Division"),
        ]
    )
    return page(BEFORE, "Q9000002", box + heading(2, "Teams") + heading(3, "Stadiums and locations") + clubs + more + heading(2, "League table") + table)


def club_page(
    title: str, item: str | None, caption: str, rows: list[tuple[str, str]], kit_cell: str | None = None, redirected_from: str | None = None, more: str = ""
) -> str:
    return page(title, item, club_infobox(caption, rows, kit_cell) + f"<p>{caption} is a football club.</p>" + more, redirected_from)


#: (the number as the list writes it, the position, the country's code, the player's cell)
SquadRow = tuple[str, str, str, str]

_POSITION_WORDS = {"GK": "Goalkeeper", "DF": "Defender", "MF": "Midfielder", "FW": "Forward"}


def player(name: str, article: str | None = None, note: str | None = None, missing: bool = False) -> str:
    """A player's cell: his name (linked when the wiki has an article about him) and what the list adds in brackets."""
    named = f'<span class="fn">{link(article, name, missing) if article is not None else name}</span>'
    return named if note is None else f"{named} <i>({note})</i>"


def squad_table(rows: list[SquadRow]) -> str:
    """One half of a squad list as the wiki's squad templates write it."""
    head = (
        '<tr><th scope="col"><abbr title="Number">No.</abbr></th><th scope="col"><abbr title="Position">Pos.</abbr> </th>'
        '<th scope="col">Nation</th><th scope="col">Player</th></tr>'
    )
    out = []
    for number, position, nation, cell in rows:
        where = f'<a rel="mw:WikiLink" href="https://en.wikipedia.org/wiki/{_POSITION_WORDS.get(position, position)}_(association_football)"><abbr title="{_POSITION_WORDS.get(position, position)}">{position}</abbr></a>'
        flag = (
            '<span style="white-space:nowrap"><span class="flagicon"><span class="mw-image-border" typeof="mw:File"><span>'
            f'<img resource="https://en.wikipedia.org/wiki/File:Flag_of_{nation}.svg" alt="" height="15" width="23"/></span></span>'
            f'<span typeof="mw:Entity">&nbsp;</span></span>{link(f"{nation} Football Association", nation)}</span>'
        )
        out.append(
            f'<tr class="vcard agent">\n\n<td style="text-align: center">{number}</td>\n<td style="text-align: center">{where}</td>\n'
            f'<td style="padding-right:15px;">{flag}</td>\n<td style="padding-right:15px;">{cell}</td></tr>'
        )
    return f'<table class="wikitable football-squad nogrid" style="display:inline-table;">\n<caption></caption>\n<tbody>{head}{"".join(out)}</tbody></table>'


def founded(day: str, iso: str) -> str:
    """A founding date as the wiki writes it: the words, how long ago, and the date for machines, hidden."""
    return f'{day}<span class="noprint">; 127 years ago</span><span style="display:none"> (<span class="bday dtstart published updated">{iso}</span>)</span>'


def harbour_page() -> str:
    return club_page(
        "Harbour City F.C.",
        "Q9000011",
        "Harbour City",
        [
            ("Full<span> </span>name", "Harbour City Football Club"),
            ("Nickname(s)", "<i>The Gulls</i>"),
            ("Short<span> </span>name", "HAR"),
            ("Founded", founded("3 May 1899", "1899-05-03")),
            ("Ground", link("Quay Road")),
            ("Capacity", f"21,000{note_mark(1)}"),
        ],
        kits(kit("Home colours", "#FFFFFF", "#0A3D91", "#0a3d91", "#FFF"), kit("Away colours", "#111111", "#F2C200", "#111111", "#F2C200")),
        more=heading(2, "Players")
        + heading(3, "Current squad")
        + f"<p>As of 1 December 2026{note_mark(4)}</p>"
        # The list comes in two halves, side by side.
        + squad_table(
            [
                ("1", "GK", "TLD", player("Adam Keeper", "Adam Keeper", link("Captain (association football)", "captain"))),
                ("4", "DF", "TLD", player("Ben Stopper")),
                ("8", "MF", "NRD", player("Carl Middle", "Carl Middle (footballer)")),
            ]
        )
        + squad_table(
            [
                # No number yet, and here on loan: he is in the squad all the same.
                ("—", "FW", "TLD", player("Dan Forward", "Dan Forward", f"on loan from {PORT}")),
                # Known by one name, which is not the title of his article.
                ("10", "FW", "TLD", player("Dino", "Dino Example")),
                # No article about him, and a position the list does not use elsewhere.
                ("21", "AM", "TLD", player("Eli Younger", "Eli Younger", missing=True)),
            ]
        )
        + heading(3, "Out on loan")
        + squad_table([("30", "GK", "TLD", player("Lent Out", "Lent Out", f"at {QUARRY} until 30 June 2027"))])
        + heading(3, "Youth academy")
        + squad_table([("41", "DF", "TLD", player("Young Hopeful"))])
        + heading(2, "Honours")
        + "<p>Twelve league titles.</p>",
    )


def northgate_page(redirected_from: str | None = None) -> str:
    return club_page(
        "Northgate United",
        "Q9000013",
        "Northgate United (The Gate)",
        [("Full name", "Northgate United Association Football Club"), ("Short name", "NGU (or Gate)"), ("Founded", "1921, as Northgate Works"), ("Ground", "The Gatehouse")],
        kits(kit("Home colours", "#00843D", "#00843D", "black", "#00843D")),
        redirected_from,
        # A squad list right under the section's heading.
        more=heading(2, "Players") + squad_table([("1", "GK", "TLD", player("Gil Gloves")), ("9", "FW", "TLD", player("Hal Striker", "Hal Striker"))]),
    )


def site() -> dict[str, str]:
    """Every page of Testland by its address."""
    pages = {
        LEAGUE: league_page(),
        NOW: season_now(),
        BEFORE: season_before(),
        "Harbour City F.C.": harbour_page(),
        "Port Vale Bay A.F.C.": club_page(
            "Port Vale Bay A.F.C.", "Q9000012", "Port Vale Bay", [("Full name", "Port Vale Bay Association Football Club"), ("Founded", "1907"), ("Capacity", "12 150")]
        ),
        "Northgate United": northgate_page(),
        "Northgate": northgate_page(redirected_from="Northgate"),
        # An article with no infobox, and one the wiki's data has no item for.
        "Quarry Town": page("Quarry Town", "Q9000014", "<p>Quarry Town is a football club.</p>"),
        "Riverside Athletic": club_page("Riverside Athletic", None, "Riverside Athletic", [("Founded", "2019")]),
    }
    return {wiki.url_for(title): text for title, text in pages.items()}


SEED = {
    "format": "compforge-seed/1",
    "source": "wikipedia",
    "country": {"id": "ZZ", "name": "Testland", "confederation": "UEFA"},
    "leagues": [{"article": LEAGUE}],
}
