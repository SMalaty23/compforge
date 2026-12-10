"""The crests of a country's clubs, from their Wikipedia pages (CLAUDE.md sections 9 and 10, KITS.md).

Samer's answer of 6 Dec 2026: a club's crest comes from its Wikipedia page, read only when the
picture host's robots.txt and terms allow it. Wikimedia's Robot policy names upload.wikimedia.org
for pictures and asks for the file as it was uploaded or a thumbnail of a standard width; that
host's robots.txt closes only the archive of old versions.

For every club that plays in the newest season of one of the country's competitions:

  1. its page, from the cache (the crawl read it) or from the wiki;
  2. the picture at the top of its infobox, in the smallest size the page shows that is at least
     256 pixels on its longer side (wikipedia.read_crest). When the page shows none, the same article
     on the Arabic Wikipedia, which the page links (Samer, 8 Dec 2026: "Read the Arabic page");
  3. that picture from upload.wikimedia.org, through the fetcher: one request at a time, three
     seconds apart, robots.txt obeyed, a refusal stops the run;
  4. kept under crests/ next to the database, named by the club and the picture's fingerprint, and
     never written over: another picture is another file;
  5. a row in club_assets, with or without a picture, and with what the kit maker would say of it.

Nothing is put into the kit library here: that is Samer's click on the Kits screen.
"""

from __future__ import annotations

import hashlib
import os
import re
import sqlite3
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from . import wikipedia as wiki
from .fetch import Blocked, FetchError, Fetcher, Missing, NotAllowed, NotCached
from .picture import PictureError, inspect

#: The folder next to the database the pictures are kept in.
FOLDER = "crests"
#: What a crest is asked for as. A thumbnail of a drawing or of a PNG is a PNG.
KINDS = ("image/png",)
#: The languages of wikipedia.CREST_LANGUAGES by name, for what a run says.
LANGUAGE_NAMES = {"ar": "Arabic"}
#: The hosts a run may ask: the English wiki, the wikis of the other languages a crest is looked for on, and
#: the host of the pictures.
HOSTS = (wiki.HOST, *(f"{language}.wikipedia.org" for language in wiki.CREST_LANGUAGES), wiki.MEDIA_HOST)


@dataclass(frozen=True)
class Outcome:
    """What one club's crest came to."""

    club_id: str
    name: str
    #: The picture kept, as a path from the database's folder; None when there is none.
    crest_png: str | None
    #: What happened, in a sentence.
    said: str
    #: True when the kit maker would take it as a crest.
    usable: bool


@dataclass(frozen=True)
class Row:
    """A row of club_assets as a reading found it. `approved` is not in it: that is Samer's."""

    club_id: str
    crest_png: str | None
    source: str | None
    file_page: str | None
    width: int | None
    height: int | None
    see_through: int | None
    sha256: str | None
    fetched: str | None
    note: str | None


@dataclass
class Report:
    country_id: str
    outcomes: list[Outcome] = field(default_factory=list)
    #: The rows to write: one for every club that was looked at to the end.
    rows: list[Row] = field(default_factory=list)

    @property
    def usable(self) -> int:
        return sum(1 for o in self.outcomes if o.usable)


def clubs_of(conn: sqlite3.Connection, country_id: str) -> list[sqlite3.Row]:
    """The clubs that play in the newest season of a competition of the country, each once, by name."""
    return conn.execute(
        """
        SELECT DISTINCT c.club_id, c.name, c.source_url
        FROM club_competition cc
        JOIN competitions k ON k.competition_id = cc.competition_id
        JOIN clubs c ON c.club_id = cc.club_id
        WHERE k.country_id = ?
          AND cc.season_id = (SELECT MAX(season_id) FROM club_competition WHERE competition_id = cc.competition_id)
        ORDER BY c.name, c.club_id
        """,
        (country_id,),
    ).fetchall()


def file_name(club_id: str, sha256: str, ext: str = "png") -> str:
    """The name a club's crest is kept under: its id made safe for a file name, and the start of the picture's fingerprint.
    A JPEG (a national team's badge, which the Kits screen clears) ends in .jpg."""
    return f"{re.sub(r'[^A-Za-z0-9]+', '_', club_id).strip('_') or 'club'}-{sha256[:12]}.{ext}"


def _keep(folder: Path, name: str, data: bytes) -> None:
    """Write a picture whole, unless it is there already. A file that is there is never written over."""
    path = folder / name
    if path.exists():
        return
    folder.mkdir(parents=True, exist_ok=True)
    part = path.with_name(name + ".part")
    part.write_bytes(data)
    os.replace(part, path)


def _crest_of(club: sqlite3.Row, fetcher: Fetcher, folder: Path, jpeg: bool = False) -> tuple[Row | None, Outcome]:
    """One club's crest: the row to write (None: nothing to write) and what happened. With `jpeg` a crest that is a
    JPEG photo is asked for too: a national team's badge, whose white the Kits screen clears (Samer, 9 Dec 2026)."""
    club_id, name, page_url = club["club_id"], club["name"], club["source_url"]

    def outcome(row: Row | None, said: str, usable: bool = False) -> tuple[Row | None, Outcome]:
        return row, Outcome(club_id, name, None if row is None else row.crest_png, said, usable)

    def nothing(said: str, source: str | None = page_url, file_page: str | None = None) -> tuple[Row | None, Outcome]:
        return outcome(Row(club_id, None, source, file_page, None, None, None, None, None, said), said)

    if not page_url or not page_url.startswith(wiki.ARTICLE):
        return outcome(None, "it has no page on the wiki in the database, so it was not looked for")
    try:
        page = fetcher.get(page_url)
    except NotCached:
        return outcome(None, "its page is not in the cache, and this run asks the network for nothing")
    except Missing:
        return nothing("its page is not on the wiki any more")
    except NotAllowed as e:
        return outcome(None, f"its page may not be asked for: {e}")

    crest = wiki.read_crest(page.text)
    # Where the crest was read: "" is the English page. A page with none sends the reader on to the same
    # article in Arabic, when it links one (Samer, 8 Dec 2026: "Read the Arabic page").
    where = ""
    looked: list[str] = []
    for language in wiki.CREST_LANGUAGES if crest is None else ():
        other = wiki.language_link(page.text, language)
        if other is None:
            continue
        other_name = LANGUAGE_NAMES.get(language, language)
        try:
            other_page = fetcher.get(other)
        except NotCached:
            return outcome(None, f"its Wikipedia page has no picture at the top of its infobox, and its {other_name} page is not in the cache, and this run asks the network for nothing")
        except (Missing, NotAllowed) as e:
            looked.append(f"its {other_name} page could not be had ({e})")
            continue
        crest = wiki.read_crest(other_page.text)
        if crest is not None:
            where = language
            break
        looked.append(f"nor has its {other_name} page")
    if crest is None:
        languages = " or ".join(LANGUAGE_NAMES.get(language, language) for language in wiki.CREST_LANGUAGES)
        why = ", " + ", ".join(looked) if looked else f", and it links no page in {languages}"
        return nothing(f"its Wikipedia page has no picture at the top of its infobox{why}")
    picture = crest.pick()
    if picture is None:
        why = "; ".join(crest.passed) or "the page shows it in no size"
        return nothing(f"its crest ({crest.file}) is shown in no size that may be asked for: {why}", file_page=crest.page)
    if picture.url.lower().endswith((".jpg", ".jpeg")) and not jpeg:
        return nothing(
            f"its crest is a JPEG photo ({crest.file}), which has no see-through background; a crest texture needs one. It was not asked for",
            source=picture.url, file_page=crest.page,
        )
    try:
        got = fetcher.get_file(picture.url, KINDS + (("image/jpeg",) if jpeg else ()))
    except NotCached:
        return outcome(None, f"its crest is not in the cache ({picture.url}), and this run asks the network for nothing")
    except Blocked:
        raise
    except (Missing, NotAllowed) as e:
        return nothing(f"its crest could not be had: {e}", source=picture.url, file_page=crest.page)
    except FetchError as e:
        return nothing(f"its crest could not be had: {e}", source=picture.url, file_page=crest.page)
    try:
        facts = inspect(got.body)
    except PictureError as e:
        return nothing(f"what {picture.url} sent is not a crest: {e}", source=picture.url, file_page=crest.page)

    sha = hashlib.sha256(got.body).hexdigest()
    name_on_disk = file_name(club_id, sha, "jpg" if facts.format == "jpeg" else "png")
    _keep(folder, name_on_disk, got.body)
    refusal = facts.refusal()
    size = f"{facts.width} x {facts.height}"
    said = f"{crest.file}, {size}" + (f", from its {LANGUAGE_NAMES.get(where, where)} Wikipedia page" if where else "") + (f"; the kit maker would refuse it: {refusal}" if refusal else "")
    row = Row(
        club_id, f"{FOLDER}/{name_on_disk}", picture.url, crest.page, facts.width, facts.height,
        1 if facts.see_through else 0, sha, got.fetched, None if refusal is None else f"The kit maker would refuse it: {refusal}.",
    )
    return outcome(row, said, usable=refusal is None)


def look_for_crests(
    conn: sqlite3.Connection,
    db_path: str | Path,
    country_id: str,
    fetcher: Fetcher,
    say: Callable[[str], None] | None = None,
    progress: Callable[[str], None] | None = None,
) -> Report:
    """Read the crests of a country's clubs, and keep the pictures under crests/. The database is not written:
    `write_crests` does that once every country of a run has been read. `progress` hears the name of every club
    once it has been looked at (for the app's screens: how far a reading is).

    Blocked (a site refused) stops the run. A club whose page or picture cannot be had for another reason gets
    a row that says so, and the run goes on.
    """
    talk = say or (lambda _line: None)
    folder = Path(db_path).parent / FOLDER
    report = Report(country_id)
    for club in clubs_of(conn, country_id):
        row, outcome = _crest_of(club, fetcher, folder)
        report.outcomes.append(outcome)
        talk(f"  {outcome.name}: {outcome.said}")
        if progress is not None:
            progress(outcome.name)
        if row is not None:
            report.rows.append(row)
    return report


#: The tables a crest's row goes into, each with the column that names whose crest it is: a club's, or a
#: national team's (national.py; the badge of its federation).
ASSET_TABLES = {"club_assets": "club_id", "national_assets": "team_id"}


def write_crests(conn: sqlite3.Connection, rows: list[Row], table: str = "club_assets", key: str = "club_id") -> None:
    """Write the rows a reading found, all at once. A crest that is the same picture as before keeps Samer's
    approval; another picture, or none, starts unapproved. A national team's badge goes into national_assets,
    under its team (`Row.club_id` holds whose it is)."""
    if ASSET_TABLES.get(table) != key:
        raise ValueError(f"crests are written into {', '.join(ASSET_TABLES)}, not {table}.{key}")
    with conn:
        for row in rows:
            conn.execute(
                f"""
                INSERT INTO {table} ({key}, crest_png, source, approved, file_page, width, height, see_through, sha256, fetched, note)
                VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT ({key}) DO UPDATE SET
                  crest_png = excluded.crest_png, source = excluded.source,
                  approved = CASE WHEN {table}.sha256 IS excluded.sha256 AND excluded.sha256 IS NOT NULL THEN {table}.approved ELSE 0 END,
                  file_page = excluded.file_page, width = excluded.width, height = excluded.height,
                  see_through = excluded.see_through, sha256 = excluded.sha256, fetched = excluded.fetched, note = excluded.note
                """,
                (row.club_id, row.crest_png, row.source, row.file_page, row.width, row.height, row.see_through, row.sha256, row.fetched, row.note),
            )
