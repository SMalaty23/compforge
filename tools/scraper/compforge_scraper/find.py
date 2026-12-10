"""A country's leagues found on Wikipedia, for a country that has no seed yet (CLAUDE.md section 9).

Samer, 9 Dec 2026, asked how CompForge should read a country with no seed: "Found, I confirm". So a
country's top league is found here, offered on the Import screen, and read only once he confirms it.

Wikipedia keeps one list of the top-division clubs of each confederation ("List of top-division football
clubs in CAF countries" and its five siblings: LIST_TITLE). A country has a section there headed with its
name (the UEFA list heads it one level lower), and in it a line "Top-level league: <the league's
article>". That line is read: one page for a whole confederation, kept on disk like every page, so a second
country of the same confederation asks the site for nothing more. Then the top league's own article: its
name, its level and its number of clubs, and the league it names under "Relegation to", which is offered as
the league below it, and so on down to MAX_TIERS. Every page comes through the fetcher, by its rules.

What is Claude's (10 Dec 2026), read off the six lists of that day: the names a list heads a country with
where they are not the seed's (ALIASES), that a women's league is not offered (CompForge imports men's
leagues), and that a league whose article does not say its level is given the level the lists and the
"Relegation to" lines give it. Nothing here decides anything: it is offered, and Samer confirms or types.
"""

from __future__ import annotations

import html
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Callable

from . import wikipedia as wiki
from .fetch import Fetcher, Missing, NotAllowed, NotCached

LIST_TITLE = "List of top-division football clubs in {} countries"
#: The confederations that have such a list, as the seeds write them.
CONFEDERATIONS = ("AFC", "CAF", "CONCACAF", "CONMEBOL", "OFC", "UEFA")
#: How many levels of a pyramid are offered: the top league, and the leagues below it one by one.
MAX_TIERS = 3

#: The names a list heads a country with where they are not the seed's (read off the six lists, 10 Dec 2026).
ALIASES: dict[str, tuple[str, ...]] = {
    "Brunei": ("Brunei Darussalam",),
    "Cape Verde": ("Cabo Verde",),
    "China": ("China, People's Republic of", "China PR", "People's Republic of China"),
    "Chinese Taipei": ("Taiwan",),
    "Czech Republic": ("Czechia",),
    "DR Congo": ("Democratic Republic of the Congo", "Congo DR"),
    "Eswatini": ("Swaziland",),
    "Ivory Coast": ("Côte d'Ivoire",),
    "Kyrgyzstan": ("Kyrgyz Republic",),
    "North Korea": ("Democratic People Republic of Korea", "Democratic People's Republic of Korea", "Korea DPR"),
    "Republic of Ireland": ("Ireland",),
    "South Korea": ("Korea Republic", "Republic of Korea"),
    "Turkey": ("Türkiye",),
    "United States": ("USA", "United States of America"),
}

_HEADING = re.compile(r"<h([2-4])\b[^>]*>(.*?)</h\1>", re.IGNORECASE | re.DOTALL)
_TAG = re.compile(r"<[^>]+>")
#: The line that names a country's top league. The lists write it "Top-level league:", "Top-level leagues:",
#: "Top professional leagues:" (Mexico) and "League:" (San Marino).
_TOP_LINE = re.compile(r"^(?:top(?:[- ]level| professional)?\s+)?leagues?\s*:", re.IGNORECASE)
#: Words that mark a women's league in a league's name.
_WOMEN = re.compile(r"\bwom[ae]n(?:'s)?\b|\bladies\b|\bfemenin|\bf[ée]minin|\bfrauen\b|\bputri\b|\bfemra\b", re.IGNORECASE)
#: What a line says right after a league to mark it a women's one: "USL Super League (women)".
_AFTER_WOMEN = re.compile(r"\s*\((?:women|female|ladies)\)", re.IGNORECASE)


class FindError(Exception):
    """Nothing can be looked for: the message says why."""


@dataclass(frozen=True)
class FoundLeague:
    #: The article's own title, as a seed names it.
    article: str
    name: str
    tier: int
    #: True when the league's article says its level; else the level comes from the list or from the league above.
    tier_said: bool
    clubs: int | None = None
    #: How it was found: "list" (the confederation's list), "below" (the league above names it), or "seed".
    via: str = "list"


@dataclass
class Found:
    country: str
    name: str
    confederation: str | None
    #: The list that was read, and the heading of the country's section on it (None when it has none).
    list_title: str | None = None
    section: str | None = None
    leagues: list[FoundLeague] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def as_json(self) -> dict[str, object]:
        return {
            "country": self.country,
            "name": self.name,
            "confederation": self.confederation,
            "list": self.list_title,
            "section": self.section,
            "leagues": [
                {"article": f.article, "name": f.name, "tier": f.tier, "tierSaid": f.tier_said, "clubs": f.clubs, "via": f.via}
                for f in self.leagues
            ],
            "notes": list(self.notes),
        }


def _norm(words: str) -> str:
    """Words as they are compared: no accents, no case, no punctuation, "&" as "and"."""
    plain = unicodedata.normalize("NFKD", html.unescape(words))
    plain = "".join(ch for ch in plain if not unicodedata.combining(ch)).casefold().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", plain).strip()


def names_for(name: str) -> set[str]:
    """Every name a list may head a country with, as compared."""
    return {_norm(name), *(_norm(other) for other in ALIASES.get(name, ()))}


def country_section(text: str, name: str) -> tuple[str, str] | None:
    """The part of a list page under the country's heading, to the next heading of its level or above, and the
    heading's words. None when no heading of the page is the country's name."""
    wanted = names_for(name)
    heads = [(m.start(), int(m.group(1)), html.unescape(_TAG.sub("", m.group(2))).strip()) for m in _HEADING.finditer(text)]
    for index, (start, level, words) in enumerate(heads):
        if _norm(words) not in wanted:
            continue
        end = next((at for at, other, _w in heads[index + 1 :] if other <= level), len(text))
        return text[start:end], words
    return None


@dataclass(frozen=True)
class ListedLeague:
    title: str
    text: str
    women: bool


def _pieces(item: wiki.Node) -> list[tuple[wiki.Link, str]]:
    """The article links of a list item in their order, each with the words that follow it up to the next link
    ("Major League Soccer" with " (men), "). A list inside the item is left out: its items are read on their own."""
    out: list[tuple[wiki.Link, str]] = []

    def walk(node: wiki.Node) -> None:
        for child in node.children:
            if isinstance(child, str):
                if out:
                    out[-1] = (out[-1][0], out[-1][1] + child)
            elif child._hidden() or child.tag in ("ul", "ol"):
                continue
            elif child.tag == "a" and wiki.links(child):
                out.append((wiki.links(child)[0], ""))
            else:
                walk(child)

    walk(item)
    return out


def top_leagues(section: str) -> list[ListedLeague]:
    """The leagues the section's top-league line names, in its order: the links of the line, or of each item of
    its own list when it has one. A league is a women's one by its name or by "(women)" right after it. A link to a
    language ("Arabic language") is not a league, and neither is a red link (the wiki has no such article, so there
    is nothing to read)."""
    root = wiki.parse_html(section)
    line = next((li for li in root.find_all("li") if li.inside("table") is None and _TOP_LINE.match(li.line())), None)
    if line is None:
        return []
    items = [li for li in line.find_all("li")] or [line]
    out: list[ListedLeague] = []
    for item in items:
        for link, after in _pieces(item):
            if link.missing or link.title.endswith(" language") or any(o.title == link.title for o in out):
                continue
            women = bool(_WOMEN.search(f"{link.title} {link.text}") or _AFTER_WOMEN.match(after))
            out.append(ListedLeague(title=link.title, text=link.text, women=women))
    return out


def find_leagues(
    country: str,
    name: str,
    confederation: str | None,
    fetcher: Fetcher,
    say: Callable[[str], None] | None = None,
) -> Found:
    """The country's top league as its confederation's list names it, and the leagues below it as each league's
    article names the next one. Raises FindError when the country has no confederation that has a list."""
    talk = say or (lambda _line: None)
    found = Found(country=country, name=name, confederation=confederation)
    if confederation not in CONFEDERATIONS:
        raise FindError(
            f"{name} has no confederation that Wikipedia keeps a list of top-division clubs for"
            f" ({', '.join(CONFEDERATIONS)}), so nothing can be found. Type its league's article instead."
        )
    title = LIST_TITLE.format(confederation)
    found.list_title = title
    try:
        page = fetcher.get(wiki.url_for(title))
    except Missing:
        found.notes.append(f'The wiki has no article "{title}" any more. Type the league\'s article instead.')
        return found
    except NotCached:
        found.notes.append(f'"{title}" is not kept on this PC, and this reading asks the network for nothing.')
        return found
    part = country_section(page.text, name)
    if part is None:
        found.notes.append(f'"{title}" has no section headed "{name}". Type the league\'s article instead.')
        return found
    section, heading = part
    found.section = heading
    listed = top_leagues(section)
    if not listed:
        found.notes.append(f'The section "{heading}" of "{title}" names no top-level league with an article.')
        return found
    women = [league for league in listed if league.women]
    men = [league for league in listed if not league.women]
    if women:
        found.notes.append(
            "Not offered, a women's league: " + ", ".join(league.text or league.title for league in women)
            + ". CompForge imports men's leagues."
        )
    if not men:
        return found
    if len(men) > 1:
        found.notes.append(
            f'"{heading}" names {len(men)} top-level leagues: ' + ", ".join(league.text or league.title for league in men)
            + ". The first is offered; type another's article to read it instead."
        )
    talk(f"{name}: the top league is {men[0].title}, by \"{title}\"")

    # Down the pyramid: each league's article names the one below it ("Relegation to").
    wanted: str | None = men[0].title
    tier = 1
    via = "list"
    seen: set[str] = set()
    while wanted is not None and tier <= MAX_TIERS and wanted not in seen:
        seen.add(wanted)
        try:
            got = fetcher.get(wiki.url_for(wanted))
        except Missing:
            found.notes.append(f'The wiki has no article "{wanted}".')
            break
        except (NotCached, NotAllowed) as e:
            found.notes.append(f'"{wanted}" could not be read: {e}')
            if via == "list":
                # The list's own word is enough to offer it: the crawl reads its article when it is confirmed.
                found.leagues.append(FoundLeague(article=wanted, name=men[0].text or wanted, tier=1, tier_said=False, via=via))
            break
        league = wiki.read_league(got.text)
        if league is None:
            found.notes.append(f'"{wanted}" did not come back as an article page.')
            break
        said = league.tier
        if said is not None and said != tier:
            # The page's own word on its level stands; the one below it counts from there.
            found.notes.append(f'{league.name}: its article says it is level {said} of the pyramid.')
            tier = said
        found.leagues.append(
            FoundLeague(article=league.facts.title, name=league.name, tier=tier, tier_said=said is not None, clubs=league.clubs, via=via)
        )
        below = league.relegation_to
        if below is None:
            break
        if below.missing:
            found.notes.append(f"{league.name} names {below.text or below.title} below it, and the wiki has no article about it.")
            break
        if _WOMEN.search(below.title):
            break
        wanted, tier, via = below.title, tier + 1, "below"
    return found
