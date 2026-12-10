"""Reading Wikipedia's article pages: a league, one of its seasons, a club.

Everything here works on the text of a page that is already on disk. Nothing asks the
network (fetch.py does that), so all of it can be tested and run again offline.

What is read, and from where on the page:

  - what the page is about: its title and its Wikidata item (the page's own settings);
  - the infobox: label and value rows, the "Current:" season of a league, the seasons before
    and after a season, the club's home kit;
  - a season's league tables (the tables with Pos, Team, Pld ... Pts) with the heading they
    stand under, and its list of clubs (Team, Location, Stadium, Capacity);
  - who makes a club's kit and whose name is on its shirt: a season's table of it ("Personnel
    and kits"), and a club's own list of them period by period, of which only a period that is
    still on counts;
  - a club's crest: the picture at the top of its infobox, and the sizes the page shows it in;
  - a men's national team: its FIFA code, confederation and regional union (its infobox), and the
    players called up last, under "Current squad", with their dates of birth, caps and clubs;
  - where the same article is in another language: the page's own list of languages.

It reads what the page says and adds nothing: a number it cannot read is left out.
"""

from __future__ import annotations

import html
import json
import re
import urllib.parse
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Iterator

#: The one wiki that is read. Its article pages are open to programs (CLAUDE.md section 9).
HOST = "en.wikipedia.org"
ARTICLE = f"https://{HOST}/wiki/"

#: Titles that start like this are not articles.
_NAMESPACES = frozenset(
    "file image category help template special wikipedia portal talk user draft module mediawiki media timedtext book".split()
)

_VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
#: Elements a browser puts on a line of their own.
_BLOCK = frozenset("blockquote caption dd div dl dt h1 h2 h3 h4 h5 h6 li ol p section table td th tr ul".split())
_SPACE = re.compile(r"[ \t\r\f\v   ]+")


def url_for(title: str) -> str:
    """The address of an article, spelled the way the wiki itself spells it."""
    return ARTICLE + urllib.parse.quote(title.strip().replace(" ", "_"), safe=";@$!*(),/~:")


# ---------------------------------------------------------------------------
# a small tree of the page
# ---------------------------------------------------------------------------


class Node:
    """One element of the page: its tag, its attributes, and what is inside it."""

    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag: str, attrs: dict[str, str], parent: "Node | None") -> None:
        self.tag = tag
        self.attrs = attrs
        self.children: list[Node | str] = []
        self.parent = parent

    def classes(self) -> list[str]:
        return self.attrs.get("class", "").split()

    def has_class(self, name: str) -> bool:
        return name in self.classes()

    def elements(self) -> list["Node"]:
        return [child for child in self.children if isinstance(child, Node)]

    def walk(self) -> Iterator["Node"]:
        """Every element inside this one, in the order of the page."""
        stack = list(reversed(self.elements()))
        while stack:
            node = stack.pop()
            yield node
            stack.extend(reversed(node.elements()))

    def find_all(self, tag: str, cls: str | None = None) -> Iterator["Node"]:
        for node in self.walk():
            if node.tag == tag and (cls is None or node.has_class(cls)):
                yield node

    def find(self, tag: str, cls: str | None = None) -> "Node | None":
        return next(self.find_all(tag, cls), None)

    def inside(self, tag: str) -> "Node | None":
        """The nearest element of this tag that this one is in."""
        node = self.parent
        while node is not None and node.tag != tag:
            node = node.parent
        return node

    def _hidden(self) -> bool:
        if self.tag in ("style", "script"):
            return True
        if self.tag == "sup" and (self.has_class("reference") or self.has_class("mw-ref")):
            return True  # a footnote mark
        if self.has_class("mw-editsection"):
            return True  # the "[edit]" next to a heading
        if self.has_class("navbar"):
            return True  # a template's "v t e" (view, talk, edit), which a league table can put in its "Team" head
        return "display:none" in self.attrs.get("style", "").replace(" ", "").lower()

    def text(self) -> str:
        """What a reader sees: no footnote marks, nothing hidden, and a new line where the page starts one
        (a line break, a list item, a paragraph). A line end in the page's source is a space, as in a browser."""
        parts: list[str] = []

        def collect(node: Node) -> None:
            for child in node.children:
                if isinstance(child, str):
                    parts.append(child.replace("\r", " ").replace("\n", " "))
                elif child.tag == "br":
                    parts.append("\n")
                elif not child._hidden():
                    own_line = child.tag in _BLOCK
                    if own_line:
                        parts.append("\n")
                    collect(child)
                    if own_line:
                        parts.append("\n")

        collect(self)
        lines = [_SPACE.sub(" ", line).strip() for line in "".join(parts).split("\n")]
        return "\n".join(line for line in lines if line)

    def line(self) -> str:
        """The text on one line."""
        return self.text().replace("\n", " ")


class _Builder(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Node("#root", {}, None)
        self._at = self.root

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = Node(tag, {name: (value or "") for name, value in attrs}, self._at)
        self._at.children.append(node)
        if tag not in _VOID:
            self._at = node

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._at.children.append(Node(tag, {name: (value or "") for name, value in attrs}, self._at))

    def handle_endtag(self, tag: str) -> None:
        node: Node | None = self._at
        while node is not None and node.tag != tag:
            node = node.parent
        if node is not None and node.parent is not None:  # an end tag with no start is passed over
            self._at = node.parent

    def handle_data(self, data: str) -> None:
        self._at.children.append(data)


def parse_html(text: str) -> Node:
    builder = _Builder()
    builder.feed(text)
    builder.close()
    return builder.root


# ---------------------------------------------------------------------------
# links and the page itself
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Link:
    #: The article it points at, as a title ("Al Ahly SC").
    title: str
    #: The words that are linked ("Al Ahly").
    text: str
    #: The wiki has no such article (a red link).
    missing: bool = False


def article_title(href: str) -> tuple[str, bool] | None:
    """The article an address points at and whether it is a red link, or None when it is not an article."""
    if href.startswith("//"):
        href = "https:" + href
    for start in (ARTICLE, "/wiki/", "./"):
        if href.startswith(start):
            rest = href[len(start) :]
            break
    else:
        return None
    rest = rest.split("#", 1)[0]
    rest, _mark, query = rest.partition("?")
    title = urllib.parse.unquote(rest).replace("_", " ").strip()
    if title == "" or title.split(":", 1)[0].strip().lower() in _NAMESPACES and ":" in title:
        return None
    return title, "redlink=1" in query


def links(node: Node) -> list[Link]:
    """The article links inside an element, in the order of the page."""
    out: list[Link] = []
    for anchor in ([node] if node.tag == "a" else []) + list(node.find_all("a")):
        found = article_title(anchor.attrs.get("href", ""))
        if found is not None:
            out.append(Link(title=found[0], text=anchor.line(), missing=found[1] or anchor.has_class("new")))
    return out


def _links_in(node: Node | None) -> list[Link]:
    return [] if node is None else links(node)


@dataclass(frozen=True)
class PageFacts:
    #: The article's own title, which is not the one that was asked for when that one redirects.
    title: str
    #: Its Wikidata item ("Q223566"), when it has one.
    item: str | None
    redirected_from: str | None


def _setting(text: str, key: str) -> str | None:
    match = re.search(r'"%s":("(?:[^"\\]|\\.)*")' % re.escape(key), text)
    if match is None:
        return None
    try:
        value = json.loads(match.group(1))
    except ValueError:
        return None
    return value if isinstance(value, str) and value != "" else None


def page_facts(text: str) -> PageFacts | None:
    """What a page says it is about, from the settings every article page carries. None: not an article page."""
    name = _setting(text, "wgPageName")
    if name is None:
        return None
    item = _setting(text, "wgWikibaseItemId")
    redirected = _setting(text, "wgRedirectedFrom")
    return PageFacts(
        title=name.replace("_", " "),
        item=item if item is not None and re.fullmatch(r"Q\d+", item) else None,
        redirected_from=None if redirected is None else redirected.replace("_", " "),
    )


# ---------------------------------------------------------------------------
# the infobox
# ---------------------------------------------------------------------------


def _label(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("(s)", "")).strip(" :").lower()


@dataclass
class Infobox:
    #: The heading of the box: a club's or a competition's name.
    title: str
    #: label in lower case ("full name") -> the cell with its value
    rows: dict[str, Node] = field(default_factory=dict)
    #: The cells that run the whole width: where a league says "Current:", a season its neighbours, a club its kits.
    wide: list[Node] = field(default_factory=list)
    table: Node | None = None

    def value(self, *labels: str) -> Node | None:
        for label in labels:
            if label in self.rows:
                return self.rows[label]
        return None

    def words(self, *labels: str) -> str | None:
        cell = self.value(*labels)
        if cell is None:
            return None
        return cell.line() or None

    def first_line(self, *labels: str) -> str | None:
        cell = self.value(*labels)
        if cell is None:
            return None
        text = cell.text()
        return text.split("\n", 1)[0] if text else None


def infobox(root: Node) -> Infobox | None:
    """The first infobox of a page."""
    table = next((t for t in root.find_all("table") if t.has_class("infobox")), None)
    if table is None:
        return None
    caption = table.find("caption")
    box = Infobox(title=(caption.text().split("\n", 1)[0] if caption is not None else ""), table=table)
    for row in table.find_all("tr"):
        if row.inside("table") is not table:
            continue  # a row of a table inside the box (the kits)
        cells = [c for c in row.elements() if c.tag in ("th", "td")]
        if len(cells) == 2 and cells[0].tag == "th":
            label = _label(cells[0].line())
            if label and label not in box.rows:
                box.rows[label] = cells[1]
        elif len(cells) == 1:
            box.wide.append(cells[0])
    return box


_YEAR = re.compile(r"\b(1[89]\d\d|20\d\d)\b")
_NUMBER = re.compile(r"\d{1,3}(?:[,.  ]\d{3})+|\d+")


def year_in(cell: Node | None) -> int | None:
    """The year a "Founded" cell names: the machine-readable date when the page has one, else the first year."""
    if cell is None:
        return None
    dated = next((n for n in cell.walk() if n.has_class("bday")), None)
    for text in ([dated_text(dated)] if dated is not None else []) + [cell.line()]:
        match = _YEAR.search(text)
        if match is not None:
            return int(match.group(1))
    return None


def dated_text(node: Node) -> str:
    return "".join(child if isinstance(child, str) else dated_text(child) for child in node.children)


def count_in(text: str | None) -> int | None:
    """The first whole number in a text: "75,000", "14 564", "20"."""
    if not text:
        return None
    match = _NUMBER.search(text)
    return None if match is None else int(re.sub(r"\D", "", match.group(0)))


_COLOR = re.compile(r"background(?:-color)?\s*:\s*(#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?)\s*(?:;|$)")


def _hex(value: str) -> str:
    value = value.lower()
    return "#" + "".join(ch * 2 for ch in value[1:]) if len(value) == 4 else value


_HOME_KIT = ("home colours", "home colors", "first colours", "first colors")


def kit_colours(box: Infobox, *, any_table: bool = False) -> list[str]:
    """Up to three colours of the home kit as the infobox draws it: the shirt first, then what differs.

    The drawing is a left sleeve, a shirt, a right sleeve, shorts and socks, each a block of one
    colour with a pattern laid over it. Only the blocks' colours are read, so a striped shirt gives
    the colour under its stripes. A colour that is not written as #rrggbb is passed over.

    A club's infobox draws its kits in a table of the role "presentation". A national team's draws
    them in a table with no role, each kit in a cell with its name under it ("First colours"):
    `any_table` takes the first table that has such a cell.
    """
    if box.table is None:
        return []
    tables = list(box.table.find_all("table"))
    kits = next((t for t in tables if t.attrs.get("role") == "presentation"), None)
    if kits is None and any_table:
        kits = next((t for t in tables if any(c.line().lower().startswith(_HOME_KIT) for c in t.find_all("td"))), None)
    if kits is None:
        return []
    cells = list(kits.find_all("td"))
    home = next((c for c in cells if c.line().lower().startswith(_HOME_KIT)), None)
    home = home or (cells[0] if cells else None)
    if home is None:
        return []
    blocks = []
    for div in home.find_all("div"):
        match = _COLOR.search(div.attrs.get("style", ""))
        if match is not None:
            blocks.append(_hex(match.group(1)))
    if len(blocks) == 5:  # sleeve, shirt, sleeve, shorts, socks
        blocks = [blocks[1], blocks[0], blocks[2], blocks[3], blocks[4]]
    return list(dict.fromkeys(blocks))[:3]


# ---------------------------------------------------------------------------
# tables
# ---------------------------------------------------------------------------


@dataclass
class Table:
    #: The headings the table stands under, the nearest last: ["Regular season", "League table"].
    headings: list[str]
    #: The words of the column heads, as written.
    head: list[str]
    #: The rows under the head; every row has a cell for every column (a cell that spans rows is in each of them).
    rows: list[list[Node]]


def _grid(table: Node) -> list[list[Node]]:
    """The cells of a table laid out as a grid, so that a cell that spans rows or columns is in every place it covers."""
    grid: list[list[Node]] = []
    carried: dict[int, tuple[int, Node]] = {}  # column -> (rows still to cover, the cell)
    for row in table.find_all("tr"):
        if row.inside("table") is not table:
            continue
        out: list[Node] = []
        column = 0
        cells = [c for c in row.elements() if c.tag in ("th", "td")]

        def fill_carried() -> None:
            nonlocal column
            while column in carried:
                left, cell = carried[column]
                out.append(cell)
                if left <= 1:
                    del carried[column]
                else:
                    carried[column] = (left - 1, cell)
                column += 1

        for cell in cells:
            fill_carried()
            try:
                down = max(1, int(cell.attrs.get("rowspan", "1") or 1))
                across = max(1, min(50, int(cell.attrs.get("colspan", "1") or 1)))
            except ValueError:
                down, across = 1, 1
            for _n in range(across):
                out.append(cell)
                if down > 1:
                    carried[column] = (down - 1, cell)
                column += 1
        fill_carried()
        grid.append(out)
    return grid


def tables(root: Node) -> list[Table]:
    """Every data table of a page (class "wikitable") with the headings above it."""
    out: list[Table] = []
    headings: dict[int, str] = {}
    for node in root.walk():
        if node.tag in ("h2", "h3", "h4", "h5"):
            level = int(node.tag[1])
            for deeper in [n for n in headings if n >= level]:
                del headings[deeper]
            headings[level] = node.line()
        elif node.tag == "table" and node.has_class("wikitable"):
            grid = _grid(node)
            if not grid:
                continue
            out.append(Table(headings=[headings[n] for n in sorted(headings)], head=[c.line() for c in grid[0]], rows=grid[1:]))
    return out


# -- league tables -------------------------------------------------------------

#: What the head of a column is called -> what it holds.
_COLUMNS = {
    "pos": "position", "pos.": "position", "position": "position", "#": "position",
    "team": "club", "club": "club",
    "pld": "played", "p": "played", "played": "played", "mp": "played", "gp": "played",
    "w": "won", "d": "drawn", "l": "lost",
    "gf": "goals_for", "f": "goals_for", "ga": "goals_against", "a": "goals_against",
    "pts": "points", "points": "points",
}  # fmt: skip

#: The letters a table puts after a club, as the tables' own keys spell them out.
MARKS = {"C": "Champions", "R": "Relegated", "P": "Promoted"}

_GENERIC_HEADINGS = frozenset(["league table", "table", "tables", "standings", "final table", "final standings", "league standings"])


@dataclass(frozen=True)
class TableRow:
    position: int
    club: Link | None
    #: The words in the club's cell when nothing is linked.
    name: str
    played: int | None
    won: int | None
    drawn: int | None
    lost: int | None
    goals_for: int | None
    goals_against: int | None
    points: int | None
    #: The letters after the club: ("C",), ("R",).
    marks: tuple[str, ...]
    #: What the last column says about the place, and what the letters stand for.
    note: str | None


@dataclass(frozen=True)
class LeagueTable:
    #: The heading it stands under; "" when the page has one league table.
    stage: str
    rows: tuple[TableRow, ...]


def _whole(text: str) -> int | None:
    text = text.replace("−", "-").replace("–", "-").replace(" ", "")
    return int(text) if re.fullmatch(r"[+-]?\d+", text) else None


def _league_table(table: Table) -> tuple[TableRow, ...] | None:
    columns: dict[str, int] = {}
    note_column: int | None = None
    for index, head in enumerate(table.head):
        key = _COLUMNS.get(head.strip().lower())
        if key is not None and key not in columns:
            columns[key] = index
        elif re.search(r"qualification|relegation|promotion|^notes?$", head, re.IGNORECASE):
            note_column = index
    if not {"position", "club", "played", "points"} <= set(columns):
        return None

    def number(cells: list[Node], key: str) -> int | None:
        index = columns.get(key)
        return None if index is None or index >= len(cells) else _whole(cells[index].line())

    rows: list[TableRow] = []
    for cells in table.rows:
        if len(cells) <= max(columns.values()):
            continue
        position = _whole(cells[columns["position"]].line())
        if position is None or position < 1:
            continue  # a line across the table, not a place
        club_cell = cells[columns["club"]]
        linked = links(club_cell)
        words = club_cell.line()
        marks = tuple(re.findall(r"\(([A-Z])\)", words))
        name = re.sub(r"\s*\([A-Z]\)", "", words).strip()
        said = [MARKS[m] for m in marks if m in MARKS]
        if note_column is not None and note_column < len(cells) and cells[note_column] is not club_cell:
            about = cells[note_column].line()
            if about:
                said.append(about)
        rows.append(
            TableRow(
                position=position,
                club=linked[0] if linked else None,
                name=name,
                played=number(cells, "played"),
                won=number(cells, "won"),
                drawn=number(cells, "drawn"),
                lost=number(cells, "lost"),
                goals_for=number(cells, "goals_for"),
                goals_against=number(cells, "goals_against"),
                points=number(cells, "points"),
                marks=marks,
                note="; ".join(dict.fromkeys(said)) or None,
            )
        )
    return tuple(rows) if rows else None


def league_tables(found: list[Table]) -> list[LeagueTable]:
    """The league tables among a page's tables, each named by the heading it stands under."""
    out: list[tuple[str, tuple[TableRow, ...]]] = []
    for table in found:
        rows = _league_table(table)
        if rows is None:
            continue
        named = [h for h in table.headings if h.strip().lower() not in _GENERIC_HEADINGS]
        out.append((named[-1] if named else (table.headings[-1] if table.headings else ""), rows))
    if len(out) == 1:
        return [LeagueTable(stage="", rows=out[0][1])]
    result: list[LeagueTable] = []
    used: dict[str, int] = {}
    for stage, rows in out:
        stage = stage or "Table"
        used[stage] = used.get(stage, 0) + 1
        result.append(LeagueTable(stage=stage if used[stage] == 1 else f"{stage} ({used[stage]})", rows=rows))
    return result


# -- the list of a season's clubs ---------------------------------------------------


@dataclass(frozen=True)
class ListedClub:
    club: Link | None
    name: str
    #: Where the page says the club is. It can be a district ("Gezira") and not the city.
    location: str | None
    stadium: str | None
    capacity: int | None


def club_list(found: list[Table]) -> list[ListedClub]:
    """A season's own list of its clubs: the first table with a club column and a stadium or location column."""
    for table in found:
        heads = [h.strip().lower() for h in table.head]

        def column(*names: str) -> int | None:
            return next((i for i, h in enumerate(heads) if h in names), None)

        club = column("team", "club", "team name", "club name")
        place = column("location", "city", "home city", "town", "home town")
        stadium = column("stadium", "ground", "venue", "home ground")
        capacity = column("capacity")
        if club is None or (place is None and stadium is None) or "pts" in heads or "pld" in heads:
            continue
        out: list[ListedClub] = []
        for cells in table.rows:
            if len(cells) <= club:
                continue
            linked = links(cells[club])
            name = cells[club].line()
            if name == "":
                continue

            def words(index: int | None) -> str | None:
                return None if index is None or index >= len(cells) else (cells[index].line() or None)

            out.append(ListedClub(club=linked[0] if linked else None, name=name, location=words(place), stadium=words(stadium), capacity=count_in(words(capacity))))
        if out:
            return out
    return []


# -- who makes a club's kit, and whose name is on the shirt ---------------------------

#: A cell that says there is nobody, and a cell that says nothing (both in lower case).
_NO_ONE = frozenset(["none", "no sponsor", "no shirt sponsor", "no main sponsor", "unsponsored", "—", "–", "-", "−"])
_NOT_SAID = frozenset(["", "tba", "tbd", "tbc", "to be announced", "to be confirmed", "to be determined", "?", "unknown", "n/a"])
#: The longest text that is still taken as a name. A longer cell is a remark.
_NAME_LENGTH = 80

_MAKER_HEAD = re.compile(r"\b(kit|shirt|apparel)\s+(manufacturer|maker|supplier|brand|provider)s?\b|^\s*(manufacturer|supplier|outfitter)s?\s*$", re.IGNORECASE)
_SPONSOR_HEAD = re.compile(r"sponsor", re.IGNORECASE)
#: A sponsor's column that is not the front of the shirt.
_OTHER_SPONSOR = re.compile(r"sleeve|back|rear|short|sock|other|secondary|additional|training", re.IGNORECASE)


def _named_in(cell: Node | None) -> str | None:
    """What a cell about a kit says: a name; "" when it says there is nobody; None when it says nothing."""
    if cell is None:
        return None
    words = ", ".join(cell.text().split("\n")).strip()
    low = words.lower()
    if low in _NOT_SAID or len(words) > _NAME_LENGTH:
        return None
    return "" if low in _NO_ONE else words


def _heads(table: Table) -> tuple[list[str], list[list[Node]]]:
    """The column heads of a table and the rows under them, with a second row of heads folded into the first:
    "Shirt sponsor" over "Chest" and "Sleeve" is "Shirt sponsor Chest" and "Shirt sponsor Sleeve"."""
    heads = list(table.head)
    rows = table.rows
    if rows and len(rows[0]) == len(heads) and all(cell.tag == "th" for cell in rows[0]):
        below = [cell.line() for cell in rows[0]]
        if below != heads:
            heads = [top if under in (top, "") else f"{top} {under}".strip() for top, under in zip(heads, below)]
            rows = rows[1:]
    return heads, rows


def _kit_columns(heads: list[str]) -> tuple[int | None, int | None]:
    """Which column names the kit's maker and which the sponsor on the front of the shirt."""
    maker = next((i for i, h in enumerate(heads) if _MAKER_HEAD.search(h) and not _SPONSOR_HEAD.search(h)), None)
    sponsor = next((i for i, h in enumerate(heads) if _SPONSOR_HEAD.search(h) and not _MAKER_HEAD.search(h) and not _OTHER_SPONSOR.search(h)), None)
    return maker, sponsor


@dataclass(frozen=True)
class KitDeal:
    club: Link | None
    #: The words in the club's cell.
    name: str
    #: Who makes the kit: a name, "" when the page says nobody does, None when it does not say.
    maker: str | None
    #: The name on the front of the shirt, read the same way.
    sponsor: str | None


def kit_deals(found: list[Table]) -> list[KitDeal]:
    """A season's own table of who makes each club's kit and whose name is on its shirt ("Personnel and kits"):
    the first table with a club column and a column for the kit's maker or for the shirt's sponsor."""
    for table in found:
        heads, rows = _heads(table)
        low = [h.strip().lower() for h in heads]
        club = next((i for i, h in enumerate(low) if h in ("team", "club")), None)
        maker, sponsor = _kit_columns(heads)
        if club is None or (maker is None and sponsor is None) or "pts" in low or "pld" in low:
            continue
        out: list[KitDeal] = []
        for cells in rows:
            if len(cells) <= club:
                continue
            name = cells[club].line()
            if name == "":
                continue

            def said(index: int | None) -> str | None:
                return None if index is None or index >= len(cells) else _named_in(cells[index])

            linked = links(cells[club])
            deal = KitDeal(club=linked[0] if linked else None, name=name, maker=said(maker), sponsor=said(sponsor))
            if deal.maker is not None or deal.sponsor is not None:
                out.append(deal)
        if out:
            return out
    return []


# ---------------------------------------------------------------------------
# what the three kinds of page say
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SeasonName:
    #: The year the season starts in.
    year: int
    #: "2025/26", or "2026" for a season inside one year.
    label: str


def season_name(text: str | None) -> SeasonName | None:
    """ "2025–26", "2025-26", "2025/26" or "2026" at the start of a text."""
    if not text:
        return None
    match = re.match(r"\s*((?:18|19|20)\d\d)(?:\s*[–−/-]\s*(\d{2}|\d{4}))?(?!\d)", text)
    if match is None:
        return None
    year = int(match.group(1))
    return SeasonName(year=year, label=f"{year}/{match.group(2)[-2:]}" if match.group(2) else str(year))


_MONTHS = "january february march april may june july august september october november december".split()
_DATED = re.compile(
    r"\b(?:(?P<day>\d{1,2})\s+)?(?P<month>%s)\s+(?:(?P<day_after>\d{1,2}),\s*)?(?P<year>(?:18|19|20)\d\d)\b" % "|".join(_MONTHS),
    re.IGNORECASE,
)
_OPEN_END = re.compile(r"[–—−-]\s*(?:present|ongoing|tbd|tba|\?+)?\s*$", re.IGNORECASE)


def days_in(text: str | None) -> list[str]:
    """The days a text names, each as "2026-05-29": "29 May 2026", "May 29, 2026". A month with no day
    ("May 2026") is taken to its end, written "2026-05-31"."""
    out: list[str] = []
    for match in _DATED.finditer(text or ""):
        day = int(match.group("day") or match.group("day_after") or 31)
        if 1 <= day <= 31:
            out.append(f"{int(match.group('year')):04d}-{_MONTHS.index(match.group('month').lower()) + 1:02d}-{day:02d}")
    return out


@dataclass(frozen=True)
class LeaguePage:
    facts: PageFacts
    name: str
    country: str | None
    confederation: str | None
    clubs: int | None
    #: "Level on pyramid": 1 is the top flight.
    tier: int | None
    current: Link | None
    relegation_to: Link | None
    promotion_to: Link | None


def read_league(text: str) -> LeaguePage | None:
    facts = page_facts(text)
    if facts is None:
        return None
    box = infobox(parse_html(_infobox_part(text)))
    name = re.sub(r"\s*\([^)]*\)$", "", facts.title)
    if box is None:
        return LeaguePage(facts, name, None, None, None, None, None, None, None)
    current = next((links(cell) for cell in box.wide if cell.line().lower().startswith("current")), [])
    below = box.value("relegation to")
    above = box.value("promotion to")
    return LeaguePage(
        facts=facts,
        name=name,
        country=box.first_line("country"),
        confederation=box.first_line("confederation"),
        clubs=count_in(box.words("number of clubs", "number of teams")),
        tier=count_in(box.words("level on pyramid", "levels on pyramid")),
        current=current[0] if current else None,
        relegation_to=(_links_in(below) or [None])[0],
        promotion_to=(_links_in(above) or [None])[0],
    )


@dataclass(frozen=True)
class SeasonPage:
    facts: PageFacts
    season: SeasonName | None
    #: The competition the season is of, as its infobox links it.
    competition: Link | None
    champions: tuple[Link, ...]
    relegated: tuple[Link, ...]
    promoted: tuple[Link, ...]
    previous: Link | None
    following: Link | None
    clubs: tuple[ListedClub, ...]
    tables: tuple[LeagueTable, ...]
    #: The last day the infobox's "Dates" name ("2026-05-29"), when they name one.
    ends: str | None = None
    #: The dates stop at a dash: "21 August 2026 –".
    open_ended: bool = False
    #: Who makes each club's kit and whose name is on its shirt, when the page has a table that says so.
    kits: tuple[KitDeal, ...] = ()

    @property
    def names_champions(self) -> bool:
        """The page says who won: in the infobox, or with a (C) in a table."""
        return bool(self.champions) or any("C" in row.marks for table in self.tables for row in table.rows)

    def over_by(self, day: str) -> bool:
        """Whether the season was over on a day ("2026-12-03"), which is the day the page was read.

        It is when the page names its champions and its dates do not say it is still on. The champions
        alone are not enough: a page names them the day the title is won, which can be weeks before
        the last game, and the table of that day is not the final one.
        """
        if not self.names_champions or self.open_ended:
            return False
        return self.ends is None or self.ends <= day


def read_season(text: str) -> SeasonPage | None:
    facts = page_facts(text)
    if facts is None:
        return None
    root = parse_html(text)
    box = infobox(root)
    season = season_name(box.words("season") if box is not None else None) or season_name(facts.title)
    previous = following = competition = None
    ends: str | None = None
    open_ended = False
    champions: list[Link] = []
    relegated: list[Link] = []
    promoted: list[Link] = []
    if box is not None and box.table is not None:
        caption = box.table.find("caption")
        competition = (links(caption) or [None])[0] if caption is not None else None
        champions = _links_in(box.value("champions", "champion", "winners"))
        relegated = _links_in(box.value("relegated"))
        promoted = _links_in(box.value("promoted"))
        dates = box.words("dates", "date", "duration")
        if dates is not None:
            ends = max(days_in(dates), default=None)
            open_ended = _OPEN_END.search(dates) is not None
        for cell in box.wide:
            for link in links(cell):
                other = season_name(link.text) or season_name(link.title)
                if other is None or season is None:
                    continue
                if other.year < season.year and previous is None:
                    previous = link
                elif other.year > season.year and following is None:
                    following = link
    found = tables(root)
    return SeasonPage(
        facts=facts,
        season=season,
        competition=competition,
        champions=tuple(champions),
        relegated=tuple(relegated),
        promoted=tuple(promoted),
        previous=previous,
        following=following,
        clubs=tuple(club_list(found)),
        tables=tuple(league_tables(found)),
        ends=ends,
        open_ended=open_ended,
        kits=tuple(kit_deals(found)),
    )


# -- a club's squad ------------------------------------------------------------

#: The headings a club's own first-team list stands under, in lower case. A list under any other
#: heading (out on loan, the youth academy, the reserves) is somebody else.
_SQUAD_HEADINGS = frozenset(["current squad", "first-team squad", "first team squad", "current first-team squad", "first team", "squad", "players"])
_SQUAD_COLUMNS = {
    "no.": "number", "no": "number", "number": "number", "#": "number",
    "pos.": "position", "pos": "position", "position": "position",
    "nation": "nation", "nat.": "nation", "nat": "nation", "nationality": "nation",
    "player": "player", "name": "player",
}  # fmt: skip
#: The four positions a squad list knows.
POSITIONS = ("GK", "DF", "MF", "FW")


@dataclass(frozen=True)
class SquadPlayer:
    #: The name as the list writes it: "Mohamed El Shenawy".
    name: str
    #: The article about the player, when the list links one that exists.
    article: str | None
    #: The number on the shirt, when the list gives one.
    number: int | None
    #: "GK", "DF", "MF" or "FW", when the list uses one of them.
    position: str | None
    #: The country as the list writes it, which is its three-letter code: "EGY".
    nation: str | None


def _squad_part(text: str) -> str:
    """The part of a page that holds its squad lists, with the headings they stand under. A club's page can
    be over a megabyte; its squad lists are not."""
    first = text.find("football-squad")
    if first < 0:
        return ""
    table = text.rfind("<table", 0, first)
    if table < 0:
        return ""
    # From the section the first list is in, so that the heading of a list is the one right above it.
    section = text.rfind("<h2", 0, table)
    start = section if section >= 0 else table
    last = text.rfind("football-squad")
    end = text.find("</table>", last)
    return text[start:] if end < 0 else text[start : end + len("</table>")]


def read_squad(text: str) -> tuple[SquadPlayer, ...]:
    """A club's first-team squad as its page lists it, in the page's order. Empty when the page has no such list."""
    part = _squad_part(text)
    if part == "":
        return ()
    out: list[SquadPlayer] = []
    seen: set[tuple[str, int | None]] = set()
    for table in tables(parse_html(part)):
        if not table.headings or _label(table.headings[-1]) not in _SQUAD_HEADINGS:
            continue
        columns: dict[str, int] = {}
        for index, head in enumerate(table.head):
            key = _SQUAD_COLUMNS.get(_label(head))
            if key is not None and key not in columns:
                columns[key] = index
        if "player" not in columns or not ({"number", "position"} & set(columns)):
            continue
        for cells in table.rows:
            if len(cells) <= max(columns.values()):
                continue
            cell = cells[columns["player"]]
            named = cell.find("span", "fn") or cell
            # What comes after the name in brackets is about the player (captain, on loan from a club), not his name.
            name = re.sub(r"\s*\(.*$", "", named.line()).strip()
            if name == "":
                continue
            linked = [found for found in links(named) if not found.missing and found.text.strip() != ""]
            article = linked[0].title if linked and name.startswith(linked[0].text.strip()) else None
            number = _whole(cells[columns["number"]].line()) if "number" in columns else None
            if number is not None and not 0 < number < 100:
                number = None
            position = cells[columns["position"]].line().strip().upper() if "position" in columns else ""
            nation = cells[columns["nation"]].line().strip() if "nation" in columns else ""
            if (name, number) in seen:
                continue
            seen.add((name, number))
            out.append(
                SquadPlayer(
                    name=name,
                    article=article,
                    number=number,
                    position=position if position in POSITIONS else None,
                    nation=nation if 0 < len(nation) <= 40 else None,
                )
            )
    return tuple(out)


# -- a national team -------------------------------------------------------------
#
# A men's national team's article lists the players called up last under the heading "Current squad",
# in one table: number, position, player, date of birth (age), caps, goals, club (the club's country as
# a flag). Its infobox gives the team's FIFA code, its confederation and its regional union.

_NATIONAL_COLUMNS = {
    "no.": "number", "no": "number", "number": "number", "#": "number",
    "pos.": "position", "pos": "position", "position": "position",
    "player": "player", "name": "player",
    "date of birth (age)": "born", "date of birth": "born", "born": "born",
    "caps": "caps", "goals": "goals", "club": "club",
}  # fmt: skip
_ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


@dataclass(frozen=True)
class NationalPlayer:
    #: The name as the list writes it: "Kalidou Koulibaly".
    name: str
    #: The article about the player, when the list links one that exists.
    article: str | None
    number: int | None
    #: "GK", "DF", "MF" or "FW", when the list uses one of them.
    position: str | None
    #: His date of birth as the list gives it for machines: "1991-06-20".
    born: str | None
    caps: int | None
    goals: int | None
    #: His club as the list writes it ("Al-Hilal"), and the article it links ("Al Hilal SFC").
    club: str | None
    club_article: str | None


@dataclass(frozen=True)
class NationalPage:
    facts: PageFacts
    #: The heading of its infobox ("Senegal"), when it has one.
    name: str | None
    #: "SEN", as the infobox gives it.
    fifa_code: str | None
    #: The confederation and the regional union, as the infobox names them before their brackets: "CAF", "WAFU".
    confederation: str | None
    zone: str | None
    #: Its place in FIFA's ranking as the infobox gives it now ("Current" under "FIFA ranking"), and its captain.
    fifa_rank: int | None = None
    captain: str | None = None
    #: Up to three colours of its first kit as the infobox draws it, the shirt first (`kit_colours`).
    colors: tuple[str, ...] = ()
    #: The players called up last, in the page's order. Empty when the page has no such list.
    squad: tuple[NationalPlayer, ...] = ()
    #: The others called up in the last twelve months ("Recent call-ups"), in the page's order.
    recent: tuple[NationalPlayer, ...] = ()


def _cell_link(cell: Node) -> Link | None:
    """The article a cell links, leaving out the link of a flag (it names a football association)."""
    for anchor in cell.find_all("a"):
        if any(node.has_class("flagicon") for node in _ancestors(anchor, cell)):
            continue
        found = article_title(anchor.attrs.get("href", ""))
        if found is not None and not found[1] and not anchor.has_class("new") and anchor.line().strip() != "":
            return Link(title=found[0], text=anchor.line())
    return None


def _ancestors(node: Node, stop: Node) -> Iterator[Node]:
    at = node.parent
    while at is not None and at is not stop:
        yield at
        at = at.parent


#: The marks a list of recent call-ups puts after a name: injured, preliminary squad, suspended, withdrew, and the like.
_CALL_UP_MARK = re.compile(r"\s+(?:INJ|PRE|RET|SUS|WD|COV|ILL|OTH|DEC|U\d\d)\b.*$")
#: A player who has retired from the national team (RET) is not called up again.
_RETIRED = re.compile(r"\s+RET\b")


def read_national_squad(text: str, heading: str = "current squad") -> tuple[NationalPlayer, ...]:
    """The players a national team's article lists under a heading, in the page's order: "current squad", the
    players called up last, or "recent call-ups", the others called up in the last twelve months (a player who
    has retired from the team is left out). Empty when the page has no such list."""
    out: list[NationalPlayer] = []
    seen: set[tuple[str, str | None]] = set()
    for table in tables(parse_html(text)):
        if not table.headings or _label(table.headings[-1]) != heading:
            continue
        columns: dict[str, int] = {}
        for index, head in enumerate(table.head):
            key = _NATIONAL_COLUMNS.get(_label(head))
            if key is not None and key not in columns:
                columns[key] = index
        if "player" not in columns or "position" not in columns:
            continue
        for cells in table.rows:
            if len(cells) <= max(columns.values()):
                continue
            cell = cells[columns["player"]]
            if _RETIRED.search(cell.line()):
                continue
            # What comes after the name in brackets says something about him ("captain"), not his name; so do the marks.
            name = _CALL_UP_MARK.sub("", re.sub(r"\s*\(.*$", "", cell.line())).strip()
            if name == "":
                continue
            linked = _cell_link(cell)
            number = _whole(cells[columns["number"]].line()) if "number" in columns else None
            if number is not None and not 0 < number < 100:
                number = None
            position = cells[columns["position"]].line().strip().upper()
            born: str | None = None
            if "born" in columns:
                day = next((n for n in cells[columns["born"]].walk() if n.has_class("bday")), None)
                found = _ISO_DAY.search(dated_text(day) if day is not None else "")
                born = found.group(0) if found else None
            caps = _whole(cells[columns["caps"]].line()) if "caps" in columns else None
            goals = _whole(cells[columns["goals"]].line()) if "goals" in columns else None
            club_cell = cells[columns["club"]] if "club" in columns else None
            club_link = _cell_link(club_cell) if club_cell is not None else None
            club = club_cell.line().strip() if club_cell is not None else ""
            if (name, born) in seen:
                continue
            seen.add((name, born))
            out.append(
                NationalPlayer(
                    name=name,
                    article=linked.title if linked is not None and name.startswith(linked.text.strip()) else None,
                    number=number,
                    position=position if position in POSITIONS else None,
                    born=born,
                    caps=caps if caps is not None and caps >= 0 else None,
                    goals=goals if goals is not None and goals >= 0 else None,
                    club=club if 0 < len(club) <= 80 else None,
                    club_article=club_link.title if club_link is not None else None,
                )
            )
        if out:
            break  # the first list under the heading is the squad; another one under it is somebody else
    return tuple(out)


def _before_bracket(text: str | None) -> str | None:
    if text is None:
        return None
    head = re.sub(r"\s*\(.*$", "", text).strip()
    return head or None


def read_national(text: str) -> NationalPage | None:
    """A national team's article: its FIFA code, confederation, regional union and the players called up last."""
    facts = page_facts(text)
    if facts is None:
        return None
    box = infobox(parse_html(_infobox_part(text)))
    code = box.words("fifa code") if box is not None else None
    code = code.strip().upper() if code is not None and re.fullmatch(r"\s*[A-Za-z]{3}\s*", code) else None
    part = _national_part(text)
    captain = _before_bracket(box.first_line("captain")) if box is not None else None
    return NationalPage(
        facts=facts,
        name=(box.title.strip() or None) if box is not None else None,
        fifa_code=code,
        confederation=_before_bracket(box.words("confederation")) if box is not None else None,
        zone=_before_bracket(box.words("sub-confederation")) if box is not None else None,
        squad=read_national_squad(part),
        recent=read_national_squad(part, "recent call-ups"),
        fifa_rank=_fifa_rank(box),
        captain=captain if captain is not None and 0 < len(captain) <= 80 else None,
        colors=tuple(kit_colours(box, any_table=True)) if box is not None else (),
    )


def _fifa_rank(box: Infobox | None) -> int | None:
    """The place under "FIFA ranking" that the infobox calls "Current". The Elo ranking below it has rows of the same
    names, so the rows are read in their order and only the FIFA part counts."""
    if box is None or box.table is None:
        return None
    under_fifa = False
    for row in box.table.find_all("tr"):
        if row.inside("table") is not box.table:
            continue
        cells = [c for c in row.elements() if c.tag in ("th", "td")]
        if len(cells) == 1:
            under_fifa = _label(cells[0].line()) == "fifa ranking"
        elif under_fifa and len(cells) == 2 and _label(cells[0].line()) == "current":
            found = re.match(r"\s*(\d{1,3})\b", cells[1].line())
            return int(found.group(1)) if found else None
    return None


def _national_part(text: str) -> str:
    """The part of a national team's page from its "Current squad" heading to the next heading above it (its
    "Recent call-ups" stand under the same one): a page can be a megabyte and a half, its lists a few dozen
    kilobytes. "" when the page has no such heading."""
    found = re.search(r'<h([23])\b[^>]*id="Current_squad"', text)
    if found is None:
        return ""
    start = text.rfind("<div", 0, found.start())
    start = start if start >= 0 and found.start() - start < 200 else found.start()
    level = int(found.group(1))
    after = re.compile(r"<h([2-%d])\b" % (level - 1)) if level > 2 else re.compile(r"<h2\b")
    end = after.search(text, found.end())
    return text[start : end.start() if end is not None else len(text)]


@dataclass(frozen=True)
class ClubPage:
    facts: PageFacts
    #: The name the infobox is headed with: "Al Ahly".
    name: str | None
    official_name: str | None
    short_name: str | None
    founded: int | None
    stadium: str | None
    capacity: int | None
    colors: tuple[str, ...]
    #: Its first-team squad as the page lists it. Empty when the page has no such list.
    squad: tuple[SquadPlayer, ...] = ()
    #: Who makes its kit now, by the page's own list of kit makers and sponsors period by period: a name,
    #: "" when the page says nobody does, None when it does not say.
    kit_maker: str | None = None
    #: The name on the front of its shirt now, read the same way.
    sponsor: str | None = None


# -- a club's kit maker and sponsor, period by period ----------------------------------------

_HEADING = re.compile(r"<h([2-5])\b[^>]*>(.*?)</h\1>", re.IGNORECASE | re.DOTALL)
_TAG = re.compile(r"<[^>]+>")
#: A heading such a list can stand under.
_KIT_HEADING = re.compile(r"\bkits?\b|sponsor|manufactur|supplier", re.IGNORECASE)
_PERIOD_HEADS = frozenset(["period", "periods", "years", "year", "season", "seasons", "dates"])
_DASH = "–—−-"
#: What a period that is still on has after its last dash. One page writes a missing end as "0000".
_NO_END = frozenset(["", "present", "now", "current", "date", "today", "0000"])
#: A part of a page that is longer than this is not read: such a list is a few thousand characters.
_KIT_PART = 300_000


def _kit_parts(text: str) -> list[str]:
    """The parts of a page under a heading about kits or sponsors, each from its heading to the next heading
    of its own level or above. A club's page can be over a megabyte; these parts are not."""
    found = [(match.start(), int(match.group(1)), _TAG.sub("", match.group(2))) for match in _HEADING.finditer(text)]
    parts: list[str] = []
    for index, (start, level, words) in enumerate(found):
        if not _KIT_HEADING.search(words):
            continue
        end = next((at for at, other, _words in found[index + 1 :] if other <= level), len(text))
        if end - start <= _KIT_PART:
            parts.append(text[start:end])
    return parts


def _running(period: str) -> bool:
    """Whether a period is still on: it names a year, and after its last dash it names no end
    ("2022–", "2025–present"), or it says "since 2022". "2024–25" is a season with an end."""
    words = period.strip().lower()
    if re.fullmatch(r"(since|from)\s+(1[89]\d\d|20\d\d)", words):
        return True
    match = re.search(rf"[{_DASH}]\s*([^{_DASH}]*)$", words)
    if match is None:
        return False
    return _YEAR.search(words[: match.start()]) is not None and match.group(1).strip() in _NO_END


def read_kit(text: str) -> tuple[str | None, str | None]:
    """Who makes a club's kit and whose name is on the front of its shirt now, as the club's own page lists
    them period by period: (maker, sponsor), each a name, "" when the page says there is nobody, None when
    it does not say.

    Only a period that is still on counts. A period with an end ("2019–2022", "2024–25") is the past, or
    may be: the page does not say on which day it was written. When several rows are still on and do not
    say the same, nothing is read for that column.
    """
    for part in _kit_parts(text):
        for table in tables(parse_html(part)):
            heads, rows = _heads(table)
            period = next((i for i, h in enumerate(heads) if _label(h) in _PERIOD_HEADS), None)
            maker, sponsor = _kit_columns(heads)
            if period is None or (maker is None and sponsor is None):
                continue
            on = [cells for cells in rows if len(cells) > period and _running(cells[period].line())]

            def said(index: int | None) -> str | None:
                if index is None or not on:
                    return None
                values = {_named_in(cells[index]) if index < len(cells) else None for cells in on}
                return next(iter(values)) if len(values) == 1 else None

            result = (said(maker), said(sponsor))
            if result != (None, None):
                return result
    return (None, None)


def _infobox_part(text: str) -> str:
    """The part of a page that holds its first infobox. A club's page can be over a megabyte; its infobox is not."""
    at = text.find('class="infobox')
    if at < 0:
        return ""
    start = text.rfind("<table", 0, at)
    if start < 0:
        return ""
    depth = 0
    for match in re.finditer(r"<table\b|</table>", text[start:]):
        depth += 1 if match.group(0) != "</table>" else -1
        if depth == 0:
            return text[start : start + match.end()]
    return text[start:]


def read_club(text: str) -> ClubPage | None:
    facts = page_facts(text)
    if facts is None:
        return None
    squad = read_squad(text)
    kit_maker, sponsor = read_kit(text)
    box = infobox(parse_html(_infobox_part(text)))
    if box is None:
        return ClubPage(facts, None, None, None, None, None, None, (), squad, kit_maker, sponsor)
    return ClubPage(
        squad=squad,
        kit_maker=kit_maker,
        sponsor=sponsor,
        facts=facts,
        name=box.title or None,
        official_name=box.first_line("full name"),
        short_name=box.first_line("short name"),
        founded=year_in(box.value("founded")),
        stadium=box.first_line("ground", "stadium", "home ground"),
        capacity=count_in(box.words("capacity")),
        colors=tuple(kit_colours(box)),
    )


# ---------------------------------------------------------------------------
# a club's crest
# ---------------------------------------------------------------------------

#: The host Wikimedia keeps the pictures of its pages on. Its robots.txt closes only the archive of old
#: versions (/wikipedia/commons/archive/), and Wikimedia's Robot policy names it for pictures.
MEDIA_HOST = "upload.wikimedia.org"
#: The host a page names most of its thumbnails on, with the same paths as MEDIA_HOST. Its robots.txt
#: cannot be read (8 Dec 2026: the address sends a reader on to the start page of Wikimedia Commons),
#: so nothing is asked of it: the same picture is asked of MEDIA_HOST, by the same path.
THUMB_HOST = "thumb.wikimedia.org"
#: Wikimedia's standard widths of a thumbnail ("Common thumbnail sizes" on mediawiki.org, as edited on
#: 20 October 2026). A thumbnail of another width is refused, and the Robot policy asks for one of these
#: or for the file as it was uploaded.
THUMB_STEPS = frozenset((20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840))
#: A crest is a texture 256 pixels square (CLAUDE.md section 10). The picture taken is the smallest the
#: page shows that is at least this large on its longer side, so that it is never made larger.
CREST_EDGE = 256

_THUMB_NAME = re.compile(r"^(\d+)px-(.+)$")

#: The other wikis a crest is looked for on, in this order, when a club's English page shows none (Samer,
#: 8 Dec 2026: "Read the Arabic page"). Only their article pages are read, by the same rules.
CREST_LANGUAGES = ("ar",)
_ANCHOR = re.compile(r"<a\b[^>]*>", re.IGNORECASE)
_ATTRIBUTE = re.compile(r'([\w-]+)="([^"]*)"')


def language_link(text: str, language: str) -> str | None:
    """The address of the same article on the wiki of another language, as the page's own list of languages
    gives it ("ar": https://ar.wikipedia.org/wiki/...), or None when the page names none."""
    host = f"{language}.wikipedia.org"
    for tag in _ANCHOR.findall(text):
        attributes = {name.lower(): html.unescape(value) for name, value in _ATTRIBUTE.findall(tag)}
        if attributes.get("hreflang") != language or "interlanguage-link-target" not in attributes.get("class", "").split():
            continue
        href = attributes.get("href", "")
        if href.startswith("//"):
            href = "https:" + href
        parts = urllib.parse.urlsplit(href)
        if parts.scheme == "https" and parts.netloc == host and parts.path.startswith("/wiki/") and not parts.query:
            return urllib.parse.urldefrag(href).url
    return None


@dataclass(frozen=True)
class Picture:
    """One size a page shows a picture in."""

    #: Its address on MEDIA_HOST, with no query.
    url: str
    width: int
    height: int
    #: The file as it was uploaded, not a thumbnail made from it.
    original: bool

    @property
    def longer(self) -> int:
        return max(self.width, self.height)


@dataclass(frozen=True)
class Crest:
    """The picture at the top of a club's infobox: its crest, in the sizes the page shows it in."""

    #: The file's name on the wiki: "Al_Ahly_SC_logo.svg".
    file: str
    #: The wiki's page of the file, which says who made it and under which licence.
    page: str | None
    #: The file's own size, as the page says it.
    width: int
    height: int
    #: An SVG drawing. The page shows it as PNG thumbnails.
    drawing: bool
    #: The sizes that may be asked for, the smallest first.
    pictures: tuple[Picture, ...]
    #: The sizes that may not, each with why.
    passed: tuple[str, ...] = ()

    def pick(self, edge: int = CREST_EDGE) -> Picture | None:
        """The smallest size whose longer side is at least `edge`; the largest when none is that large."""
        if not self.pictures:
            return None
        return next((p for p in self.pictures if p.longer >= edge), self.pictures[-1])


def _whole_number(value: str | None) -> int | None:
    return int(value) if value is not None and value.isdigit() and int(value) > 0 else None


def media_address(src: str) -> tuple[str, str] | str:
    """The address of a picture on MEDIA_HOST, with the path the page gives, and the last part of that path:
    or, as a text, why it is not asked for. A query that only counts visits ("utm_source=...") is left off;
    any other query is a reason."""
    if src.startswith("//"):
        src = "https:" + src
    parts = urllib.parse.urlsplit(src)
    if parts.scheme != "https" or parts.netloc.lower() not in (MEDIA_HOST, THUMB_HOST):
        return f"{src}: not an address of Wikimedia's pictures"
    if parts.query:
        other = [key for key, _value in urllib.parse.parse_qsl(parts.query, keep_blank_values=True) if not key.startswith("utm_")]
        if other:
            return f"{src}: its address asks for something ({', '.join(other)}), which is never asked for"
    if not parts.path.startswith("/wikipedia/"):
        return f"{src}: not a picture of a wiki"
    return f"https://{MEDIA_HOST}{parts.path}", urllib.parse.unquote(parts.path.rsplit("/", 1)[-1])


def _sizes(img: Node) -> list[str]:
    """The addresses an <img> gives: its src, then each of its srcset."""
    out = [img.attrs.get("src", "")]
    for entry in img.attrs.get("srcset", "").split(","):
        address = entry.strip().split(" ", 1)[0]
        if address:
            out.append(address)
    return [a for a in out if a]


def read_crest(text: str) -> Crest | None:
    """The picture at the top of a club's infobox, or None when the infobox has none.

    It is the first picture of the box's image cell, as the wiki's infobox of a football club places
    the crest there. Only the sizes the page itself shows are listed (its src and srcset), each asked of
    MEDIA_HOST: a thumbnail of a standard width, or the file as it was uploaded. A drawing (SVG) is only
    ever taken as a thumbnail, which the wiki makes as a PNG.
    """
    part = _infobox_part(text)
    if not part:
        return None
    root = parse_html(part)
    table = next((t for t in root.find_all("table") if t.has_class("infobox")), None)
    if table is None:
        return None
    cell = next((c for c in table.find_all("td", "infobox-image") if c.inside("table") is table), None)
    img = None if cell is None else cell.find("img")
    if img is None:
        return None
    width = _whole_number(img.attrs.get("data-file-width"))
    height = _whole_number(img.attrs.get("data-file-height"))
    drawing = img.attrs.get("data-file-type", "") == "drawing"
    resource = img.attrs.get("resource", "")
    if not resource:
        anchor = img.parent if img.parent is not None and img.parent.tag == "a" else None
        resource = "" if anchor is None else anchor.attrs.get("href", "")
    if resource.startswith("//"):
        resource = "https:" + resource
    file = urllib.parse.unquote(resource.rsplit("File:", 1)[1]) if "File:" in resource else None

    pictures: dict[str, Picture] = {}
    passed: list[str] = []
    for src in _sizes(img):
        found = media_address(src)
        if isinstance(found, str):
            passed.append(found)
            continue
        url, last = found
        file = file or last
        thumb = _THUMB_NAME.match(last) if "/thumb/" in url else None
        if thumb is not None:
            step = int(thumb.group(1))
            if step not in THUMB_STEPS:
                passed.append(f"{url}: a thumbnail {step} pixels wide, which is no standard size: it would be refused")
            elif width is None or height is None:
                passed.append(f"{url}: the page does not say how large the file is")
            else:
                pictures[url] = Picture(url, step, max(1, round(step * height / width)), original=False)
        elif drawing or last.lower().endswith(".svg"):
            passed.append(f"{url}: the drawing itself (SVG), which only a thumbnail turns into a picture")
        elif width is None or height is None:
            passed.append(f"{url}: the page does not say how large the file is")
        else:
            pictures[url] = Picture(url, width, height, original=True)
    if file is None or width is None or height is None:
        return None if not pictures and not passed else Crest(file or "", resource or None, width or 0, height or 0, drawing, (), tuple(passed))
    ordered = tuple(sorted(pictures.values(), key=lambda p: (p.longer, p.width, p.url)))
    return Crest(file=file, page=resource or None, width=width, height=height, drawing=drawing, pictures=ordered, passed=tuple(passed))
