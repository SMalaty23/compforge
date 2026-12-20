"""Finish the FET language tables and competition logos in a validated export."""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sqlite3
import sys
import unicodedata
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

from compforge_scraper.fetch import Blocked, FetchError, Fetcher
from compforge_scraper.picture import PictureError, inspect
from compforge_scraper.wikipedia import read_crest

ROOT = Path(__file__).resolve().parents[2]
HEADER = "stringid\tsourcetext\thashid"
# Public articles only. Never send a user's arbitrary project names to a search service.
ARTICLES = {
    "Egyptian_Premier_League": ["Egyptian PL", "Egyptian League"],
    "Algerian_Ligue_Professionnelle_1": ["Algerian Ligue 1"],
    "Tunisian_Ligue_Professionnelle_1": ["Tunisian Ligue 1"],
    "Botola": ["Botola Pro", "Morocco Botola Pro"],
    "CAF_Champions_League": ["CAF CL"],
    "Africa_Cup_of_Nations": ["AFCON", "African Cup of Nations"],
    "Copa_Am%C3%A9rica": ["Copa America", "CONMEBOL Copa America"],
    "CONCACAF_Gold_Cup": ["Gold Cup"],
    "UEFA_Nations_League": ["Nations League"],
    "AFC_Asian_Cup": ["Asian Cup"],
    "UEFA_Euro_2028": ["EURO", "EURO 2028", "UEFA EURO", "Euros", "European Championship"],
    "2030_FIFA_World_Cup": ["World Cup", "FIFA World Cup", "World Cup 2030", "FIFA World Cup 2030"],
    "FIFA_Arab_Cup": ["Arab Cup"],
}


def normal(name):
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFKD", name.casefold()))


def sources(world):
    pages = {}
    if world.is_file():
        try:
            with closing(sqlite3.connect(world.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
                for name, url in conn.execute("SELECT name,source_url FROM competitions WHERE source='wikipedia'"):
                    if url and url.startswith("https://en.wikipedia.org/wiki/"):
                        key = normal(name)
                        if key in pages and pages[key] != url:
                            pages[key] = None  # ambiguous
                        else:
                            pages[key] = url
        except sqlite3.Error:
            pass  # a new or older world can still use the known articles
    for title, aliases in ARTICLES.items():
        for name in [title, *aliases]:
            pages[normal(name)] = "https://en.wikipedia.org/wiki/" + title
    return pages


# Edition-independent descriptions avoid promising a specific format after a rebuild.
DESCRIPTIONS = {
    "Egyptian_Premier_League": "Compete for the league title in Egypt's top division.",
    "Algerian_Ligue_Professionnelle_1": "Challenge for Algeria's top-flight title.",
    "Tunisian_Ligue_Professionnelle_1": "Take on Tunisia's top clubs for the national league title.",
    "Botola": "Compete for Morocco's national championship in Botola Pro.",
    "CAF_Champions_League": "Lead your club to the top of African football.",
    "Africa_Cup_of_Nations": "Guide your national team to the African title.",
    "Copa_Am%C3%A9rica": "Compete for South America's continental trophy.",
    "CONCACAF_Gold_Cup": "Win the Concacaf championship with your national team.",
    "UEFA_Nations_League": "Lead your national team through the European leagues.",
    "AFC_Asian_Cup": "Compete to become champions of Asia.",
    "UEFA_Euro_2028": "Lead your national team to the European Championship title.",
    "2030_FIFA_World_Cup": "Take your national team to the top of world football.",
    "FIFA_Arab_Cup": "Compete for the Arab Cup against teams from Africa and Asia.",
}


def text(file):
    raw = file.read_bytes()
    return raw.decode("utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig")


def table(file):
    lines = text(file).split("\n")
    if lines[0].rstrip("\r").lower() != HEADER:
        raise ValueError(f"Unexpected language header in {file.name}")
    rows = []
    for line in lines[1:]:
        if not line.strip():
            continue
        key, value, h = line.rstrip("\r").split("\t")
        if not key.strip() or not -2147483648 <= int(h or 0) <= 2147483647:
            raise ValueError(f"Invalid language row in {file.name}")
        rows.append([key, value, h or "0"])
    return rows


def competitions(path):
    for line in text(path).splitlines():
        _, level, short, key, _ = line.split(",")
        if level == "3" and re.fullmatch(r"C[0-9]+", short):
            yield short[1:], key


def language(folder, db, overrides, stock):
    paths = [db / f"LanguageStrings{i}.txt" for i in (1, 2)]
    complete = all(p.is_file() for p in paths)
    tables = [table(p) if p.is_file() else [] for p in paths]
    existing = {r[0]: r for rows in tables for r in rows}
    requested = {key: v.strip() for key, v in overrides.items() if v.strip()}
    known = dict(competitions(stock))
    settings = folder / "compdata/settings.txt"
    league_nodes = set()
    if settings.exists():
        league_nodes = {line.split(",", 1)[0] for line in text(settings).splitlines()
                        if line.endswith(",comp_type,LEAGUE")}
    league_ids = {cols[2][1:] for cols in (line.split(",") for line in text(folder / "compdata/compobj.txt").splitlines())
                  if cols[0] in league_nodes and cols[1] == "3"}
    descriptions = {normal(alias): DESCRIPTIONS[title] for title, aliases in ARTICLES.items()
                    for alias in [title, *aliases]}
    selected = {}
    for i, _ in competitions(folder / "compdata/compobj.txt"):
        keys = [f"TrophyName_Abbr15_{i}", f"TrophyName_{i}", f"LeagueName_{i}", f"LeagueName_Abbr15_{i}"]
        explicit = next((requested[k] for k in keys if k in requested), None)
        if not explicit and i in known:
            continue
        name = explicit or next((existing[k][1] for k in keys if k in existing and existing[k][1].strip()), None)
        if not name:
            continue
        selected[i] = name
        labels = [*keys, f"TrophyName_{i}_TILE", f"TrophyName_Abbr15_{i}_TILE"]
        if i in league_ids:
            labels.append(f"TXT_LEAGUE_{i}")
        for k in labels:
            if explicit or k not in existing or not existing[k][1].strip():
                requested.setdefault(k, name)
        for k in [f"TrophyName_{i}_DESC", f"TrophyName_Abbr15_{i}_DESC", f"TOURNAMENT_DESC_{i}"]:
            if k not in existing or not existing[k][1].strip():
                requested.setdefault(k, descriptions.get(normal(name), name))
    added, changed = [], []
    for k, value in requested.items():
        if not k.strip() or any(c in k + value for c in "\r\n\t"):
            raise ValueError("A language string has a blank key, tab or line break")
        if k not in existing:
            added.append([k, value, "0"])
        elif existing[k][1] != value:
            # Never replace an unrelated stock team or other existing string.
            if not existing[k][1].strip() or k.startswith(("LeagueName_", "TrophyName_", "TXT_LEAGUE_")):
                changed.append(k)
                existing[k][1] = value
    tables[1].extend(added)
    if max(map(len, tables)) > 65535:
        raise ValueError("Too many rows for a FET language table")
    return selected, tables if complete else [], added, changed


def png(data):
    if inspect(data).format != "png":
        raise PictureError("Expected a PNG")
    return data


def logo(fetcher, url):
    crest = read_crest(fetcher.get(url).text)
    if not crest or not crest.pick():
        raise ValueError("No usable logo in the competition infobox")
    picture = crest.pick()
    if urlsplit(picture.url).hostname != "upload.wikimedia.org":
        raise ValueError("Unexpected image host")
    return png(fetcher.get_file(picture.url, ("image/png",)).body), crest.page


def write_table(file, rows, mode):
    with file.open(mode, encoding="utf8", newline="") as stream:
        stream.write(HEADER + "\r\n")
        for row in rows:
            stream.write("\t".join(row) + "\r\n")


def finish(folder, db, overrides, world, stock, again=False, offline=False):
    selected, tables, added, changed = language(folder, db, overrides, stock)
    if not (selected or added or changed):
        return ""
    if folder.resolve() == db.resolve() or (ROOT / "reference").resolve() in folder.resolve().parents:
        raise ValueError("Cannot write into the source database")
    for target in ["LanguageStrings1.txt", "LanguageStrings2.txt", "competition-assets.json", "league-logos"]:
        if (folder / target).is_symlink() or (folder / target).resolve().parent != folder.resolve():
            raise ValueError("Export targets must stay in the export folder")
    mode = "w" if again else "x"
    for n, rows in enumerate(tables, 1):
        write_table(folder / f"LanguageStrings{n}.txt", rows, mode)
    pages = sources(world)
    report = {"added": len(added), "additions": {k: v for k, v, _ in added},
              "updated": changed, "fullTables": bool(tables), "logos": {}}
    leagues = folder / "squadfiles/leagues.txt"
    league_names = {}
    if leagues.is_file():
        for row in csv.DictReader(text(leagues).splitlines(), delimiter="\t"):
            league_names[row["leagueid"]] = re.sub(r"\s*\(\d+\)$", "", row["leaguename"])
    skipped = []
    stopped = False
    with Fetcher(world.parent / "cache", hosts=["en.wikipedia.org", "upload.wikimedia.org"], offline=offline) as f:
        for i, name in selected.items():
            url = pages.get(normal(name)) or pages.get(normal(league_names.get(i, "")))
            entry = report["logos"][i] = {"name": name, "article": url}
            local = world.parent / "league-logos" / f"l{i}.png"
            try:
                if local.is_file():
                    data, source = png(local.read_bytes()), "local"
                elif not url:
                    raise ValueError("No matching article in the imported leagues or competition list")
                elif stopped:
                    raise ValueError("Wikipedia paused requests")
                else:
                    data, source = logo(f, url)
            except (FetchError, ValueError, PictureError, OSError) as exc:
                stopped |= isinstance(exc, Blocked)
                entry["missing"] = str(exc)
                skipped.append(name)
                continue
            dest = folder / "league-logos" / f"l{i}.png"
            dest.parent.mkdir(exist_ok=True)
            if dest.is_symlink():
                raise ValueError("A logo cannot be written through a symbolic link")
            with dest.open(mode + "b") as file:
                file.write(data)
            entry.update(file=dest.relative_to(folder).as_posix(), source=source)
    with (folder / "competition-assets.json").open(mode, encoding="utf8") as file:
        json.dump(report, file, ensure_ascii=False, indent=2)
    summary = (f"LanguageStrings1.txt and LanguageStrings2.txt ready for FET ({len(added)} added, {len(changed)} updated)."
               if tables else "Missing source language tables. Only the available string additions can be exported.")
    if selected:
        summary += f" Competition logos in league-logos: {len(selected)-len(skipped)} of {len(selected)}."
    if skipped:
        summary += " Missing " + ", ".join(skipped[:5]) + ". See competition-assets.json."
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--db", type=Path, default=ROOT / "reference/db")
    parser.add_argument("--stdin", action="store_true")
    parser.add_argument("--again", action="store_true")
    args = parser.parse_args()
    try:
        names = (json.load(sys.stdin) if args.stdin else
                 json.loads(text(args.folder / "project.json")).get("nameOverrides", {}))
        print(finish(args.folder, args.db, names, Path(os.environ.get("COMPFORGE_WORLD", ROOT / "data/world.db")),
                     ROOT / "reference/stock/compobj.txt", args.again, os.getenv("COMPFORGE_REFRESH_OFFLINE") == "1"))
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
