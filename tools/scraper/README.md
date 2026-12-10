# tools/scraper: the real world into `data/world.db`

Part of CompForge (CLAUDE.md section 9). Python 3.11 or newer, standard library only: nothing to install.

**CompForge's screens start every reading below on a button** (Samer, 9 Dec 2026: the scraper "NEEDS TO BE APART
OF COMPFORGE"): the National teams screen, the Kits screen and the Import screen, through the app's dev server
(`apps/desktop/dev/readings.ts`). The command line stays for whoever wants it.

```
python tools/scraper/world.py crawl EG                read Egypt's leagues from Wikipedia into data/world.db
python tools/scraper/world.py crawl EG --offline      the same from the pages already on disk, with no network
python tools/scraper/world.py find SA                 find Saudi Arabia's leagues on Wikipedia's list of its confederation
python tools/scraper/world.py crawl SA --league "Saudi Pro League"   read a country with no seed; its seed is kept in data/seeds
python tools/scraper/world.py load my-country.json    put a bundle written by hand into data/world.db
python tools/scraper/world.py show                    say what is in data/world.db
python tools/scraper/world.py crests EG               read the crests of Egypt's clubs from their Wikipedia pages
python tools/scraper/world.py crests EG --offline     the same from the pages and pictures already on disk
python tools/scraper/world.py national all            read every men's national team (or: national SN DZ) from Wikipedia
python tools/scraper/world.py national all --offline  the same from the pages and pictures already on disk
python tools/scraper/world.py snapshots               list the snapshots kept in data/snapshots
npm run test:scraper                                  its tests (no network)
```

`data/` is not in git. `world.db` can be deleted and built again: `crawl --offline` makes it from the pages in
`data/cache/`, `load` from bundles, `crests --offline` gives it its crests again and `national all --offline` its
national teams. What was decided on the game
side (`fc_team_map`, section 9, and which crest Samer put into the kit library) is the one thing a rebuild does not
bring back.

## Snapshots

A `load`, a `crawl` or a `crests` that changes what `world.db` says about the world keeps a snapshot of it afterwards: a copy
of the database in a file of its own, `data/snapshots/<when>-<fingerprint>.db` (`20261207T101500Z-1a2b3c4d.db`,
the time in UTC). A reading that changes nothing keeps none. The first time, the database as it was before the
reading is kept too, so that there is something to compare with. The app compares two snapshots to list what
changed in the real world, and a project says which snapshot it was built from (CLAUDE.md section 9).

- A snapshot holds the real world and nothing of the game: the tables `fc_team_map` and `fc_team_candidates` are
  empty in it. What was decided about a club is always read from `world.db` itself.
- Two databases say the same about the world when they have the same fingerprint: a SHA-256 over every row of the
  real-world tables. The day a season was read (`season_state.retrieved`) and a country's nation in the game
  (`countries.fc_nation_id`) are not in it, nor the day a crest was read and whether Samer approved it
  (`club_assets.fetched`, `approved`; a snapshot's copy has `approved` 0). `club_assets` counts only once it
  holds a row, so a reading made before crests keeps its fingerprint.
- `world.db` remembers which snapshot it is equal to (its `meta` table). It forgets that when a reading starts
  and says it again when the reading is done, so a reading that is cut off leaves a database that names no
  snapshot. A database that is built again from its bundles finds the snapshot that holds the same and makes
  no new file.
- Nothing here deletes a snapshot. They can be thrown away by hand: the next reading then starts a new line of
  them, and a project that was built from one that is gone is compared with the source as a whole.
- Code: `compforge_scraper/snapshot.py`.

## A crawl

`crawl` takes seeds: files, or the codes of countries that have one in `tools/scraper/seeds/` (`EG`). A seed names a
country and the Wikipedia articles of its leagues:

```json
{
  "format": "compforge-seed/1",
  "source": "wikipedia",
  "country": { "id": "EG", "name": "Egypt", "confederation": "CAF" },
  "leagues": [
    { "article": "Egyptian Premier League" }
  ]
}
```

A league can also carry `"tier"` (for a page that does not say its level), `"women": true`, and `"season"` (the title
of a season's article, for a league whose page links no current season).

A seed is looked for in `seeds/` next to the database first (`data/seeds/`: the seeds CompForge keeps), then in
`tools/scraper/seeds/` (the ones that come with the tools).

**A country with no seed** is read by its leagues: `crawl SA --league "Saudi Pro League" --league "Saudi First Division
League"`, the top league first. Its name and confederation come from the seed of national teams
(`seeds/national-teams.json`), or from `--name` and `--confederation`. `"Title|2"` gives a league's level when its
page does not say it. Once it is loaded, the seed is kept in `data/seeds/SA.json`, so "Check for updates" reads it
again; a crawl that stops keeps none, so a wrong title never holds up the next reading.

**Finding a country's leagues** (`find SA`; Samer, 9 Dec 2026: "Found, I confirm"). Wikipedia keeps one list of the
top-division clubs of each confederation ("List of top-division football clubs in AFC countries" and its five
siblings). A country has a section there headed with its name, and in it a line "Top-level league: ...". `find` reads
that list (one page for a whole confederation, kept on disk like every page), then the top league's own article, and
the league its infobox names under "Relegation to", down to the third level. It writes nothing into the database: it
says what it found, and the Import screen offers it for Samer to confirm. Where a list heads a country with another
name ("Korea Republic" for South Korea) the names are in `find.ALIASES`; a women's league is not offered. Code:
`compforge_scraper/find.py`.

**`--app`** (before the command) adds lines a program reads, for CompForge's screens: `@progress <done> <total> <what>`
for every article a crawl reads (total 0: how many there are is not known while it reads), every club whose crest was
looked for and every national team read; and, for `find`, `@found <json>` with what it found. A message that would
name a command to run says what to press on CompForge's screens instead ("Read a country" on the Import screen).
Everything else is said as without it.

From each league's page the crawl goes to the season that is on, to the one before it when the current one is not
over, and to the page of every club those seasons name. It asks for nothing else. For Egypt's top league that is 30
pages. It reads:

- **the league:** name, level, the season that is on;
- **a season:** its list of clubs (with where each plays), its league tables place by place, who won, who went down;
- **a club:** full name, short name, year founded, ground, the colours of the home kit as the page draws it, and
  its first-team squad: every player's name, shirt number, position (GK, DF, MF or FW) and country as the list
  writes them;
- **who makes a club's kit and whose name is on its shirt,** from two places (below).

What comes out is a bundle (`data/bundles/wikipedia-EG.json`, the format below), which is then loaded. Pages are kept in
`data/cache/`, so a crawl that stops goes on where it was, and a second run asks for nothing. `--refresh` asks for
every page again; `--no-load` writes the bundle and leaves the database alone; `--cache` and `--bundles` say where
those two folders are (default: next to the database).

It reads what a page says and makes nothing up:

- A club is known by its Wikidata item (`wikipedia:Q223566` in the database). An article with no item is known by its
  title (`title:...`), a club with no article by its name (`name:...`). Such an id changes the day the wiki gets an
  article or an item for the club.
- Two links that lead to one article are one club. Two articles are two clubs, also when one club was made out of
  the other: nothing is merged.
- A season is over when its page names the champions and its dates do not say it is still on. A page names the
  champions the day the title is won, so the champions alone are not enough.
- A table whose places cannot be read one by one (a place missing, a club twice) is left out.
- `city` is what the season's page gives as the club's location. That can be a district of a city.
- `colors` are the block colours of the home kit's drawing, the shirt first. A striped shirt gives the colour under
  the stripes.
- `games` (how often each pair meets) is worked out from a final table: the games played, divided by the other clubs.
- A season with several tables (a regular season, then a championship group) lists them under `format.stages`.
- A squad is the list that stands under the page's "Current squad" (or "First-team squad", "Players") heading,
  in the page's order. The lists under "Out on loan", the reserves and the youth teams are not the squad. What a
  list adds to a name in brackets (captain, on loan from a club) is left out. A number that is not 1 to 99 and a
  position that is not one of the four are left out too; the player stays. No page of a player is asked for.
- A club whose page has no such list gets no squad, and the crawl says which clubs those are.
- **Kit maker and shirt sponsor.** Two places say them, and the first one wins:
  1. the table of the season that is on that has a club column and a column for the kit's maker or the shirt's
     sponsor ("Personnel and kits": Team, Manager, Captain, Kit manufacturer, Shirt sponsor). The sponsor is the
     one on the front of the shirt; a column for the sleeve or the back is another sponsor. The table of the
     season before is not read: that is last season's kit. A row about a club that is not in the season is said
     and left out.
  2. the club's own page, where it lists its kit makers and sponsors period by period under a heading about kits
     or sponsors (Period, Kit manufacturer, Shirt sponsor). Only a period that is still on counts: "2022–",
     "2025–present", "since 2022". A period with an end ("2019–2022", "2025–26") may be over, because a page
     does not say on which day it was written. When several rows are still on and do not say the same, nothing
     is read for that column.

  A cell that says "None" or holds a dash says there is nobody; an empty cell and "TBA" say nothing. Samer picked
  the first place (6 Dec 2026); the second is Claude's addition, because the season pages of Egypt's league have
  no such table and five of its clubs' pages have the list.

Whatever does not add up is printed as a line that starts with "look at this:". Leagues only: cups are not read yet.

## Crests

`crests <country>` reads the crest of every club that plays in the newest season of a competition of the country
(CLAUDE.md sections 9 and 10, KITS.md). Samer's answer of 6 Dec 2026: from the club's Wikipedia page, read only if
the picture host's robots.txt and terms allow it.

- **The crest** is the picture at the top of the page's infobox (its `infobox-image` cell). A page that shows none
  sends the reader on to the club's article on the Arabic Wikipedia, which the page links in its list of
  languages (`wikipedia.language_link`; Samer, 8 Dec 2026: "Read the Arabic page"), and its infobox is read the
  same way. `ar.wikipedia.org` is asked by the same rules as the English wiki, its own robots.txt first. The page shows it in
  two sizes (`src`, `srcset`): a thumbnail of one of Wikimedia's standard widths (20, 40, 60, 120, 250, 330, 500,
  960, 1280, 1920, 3840; "Common thumbnail sizes" on mediawiki.org), or the file itself. The smallest of them that is
  at least 256 pixels on its longer side is taken (a crest's texture is 256 square), or the largest. An SVG is
  only ever taken as its thumbnail, which the wiki makes as a PNG. A JPEG is not asked for: a crest texture needs a
  see-through background, which a JPEG cannot have. Code: `wikipedia.read_crest`.
- **The host.** Every picture is asked of `upload.wikimedia.org`, which Wikimedia's Robot policy names for pictures
  and whose robots.txt closes only `/wikipedia/commons/archive/`, by the path the page gives and without the visit
  counters the page adds (`?utm_source=...`). The page names most thumbnails on `thumb.wikimedia.org`, which keeps
  the same paths; its robots.txt cannot be read (8 Dec 2026: the address sends a reader on to the start page of
  Wikimedia Commons), so it is never asked.
- **What is kept:** the picture in `data/crests/<club>-<the start of its SHA-256>.png`, never written over, and a
  row for every club in `club_assets` (schema version 4): the file (`crest_png`, from the database's folder), the
  address it came from (`source`), `approved`, the wiki's page of the file, its size, whether some of it is
  see-through, its SHA-256, when it was read, and a note: why there is none, or why the kit maker would refuse it.
  `picture.py` reads PNG and JPEG with the standard library and applies the kit maker's own refusals (every pixel
  solid, nothing visible, under 64 pixels).
- **`approved`** is written by the app, never by the scraper: Samer's click on "Use it as its crest" on the Kits
  screen (or "Use every crest from Wikipedia", for every team at once) copies the crest into the kit library as
  `crest.png` and marks it. A new picture of a crest starts at 0.
- A run reads every country it is given before it writes anything into the database. A refusal stops it, and
  nothing is written; the pictures read until then are in the cache, so the next run goes on from there.
- Code: `compforge_scraper/crests.py`.

## National teams

`national <country>... | all` reads men's national teams from their Wikipedia articles (Samer, 9 Dec 2026: every
nation can get one, "its a scraper"; "Real squad, Wikipedia"; "we only do mens"). The seed is
`seeds/national-teams.json` (`compforge-national-seed/1`): for every nation its code as `world.db` writes a country
(`SN`, `GB-SCT`), its English name, its confederation and the title of its team's article. It lists the 212
countries of the game's nations list that have a country code (the British four as `GB-ENG`, `GB-SCT`, `GB-WLS`,
`GB-NIR`; Curaçao as `CW`, which the game writes `AN`).

- **What is read** (`wikipedia.read_national`): the team's FIFA code, confederation and regional union from the
  infobox ("CAF", "WAFU", without the words in brackets), and the two lists under "Players": the players called up
  last ("Current squad") and the others called up in the last twelve months ("Recent call-ups"), each with his
  number (the first list only), position, date of birth (the date the page keeps for machines), caps, goals and
  club (the words, and the article it links; the club's flag is left out). A recent call-up marked as retired from
  the team (RET) is left out, and the other marks (INJ, PRE, SUS, WD ...) are taken off the name.
- **Its badge** is read and kept as a club's crest is (`crests.py`, below), into `national_assets`. One thing differs
  (Samer, 9 Dec 2026: "Clear the background"): a badge that is a JPEG photo is asked for too and kept as
  `crests/<team>-<fingerprint>.jpg`. Such a badge, and a PNG on a solid ground, has `see_through` 0: the Kits screen
  has the kit maker clear the white around it (`kits.py clear`) before it goes into the kit library.
- **What is kept** (schema version 5): `national_teams` (one a country), `national_squads` (`called` is `current`
  or `recent`) and `national_assets`. A list is replaced whole when the article has one; an article that has
  dropped its list keeps the list read before.
- A run asks for two things a team, its article and its badge, so its request budget is twice the teams asked for
  (the fetcher's own is 300, which a run of every team would pass). Every team is read before anything is
  written; a refusal stops the run and nothing is written. An article that is not on the wiki is said ("the seed
  needs the title it has"), and the run goes on.
- Nothing is matched to the game here: the app finds which of the listed players the game has (CLAUDE.md §4B).
- Code: `compforge_scraper/national.py`.

## Who may touch the network

One module: `compforge_scraper/fetch.py`. Everything else works on what it kept on disk. The source is Wikipedia
and Wikidata, which Samer approved on 3 Dec 2026 (CLAUDE.md section 9). Of that, a crawl reads only article pages of
the English Wikipedia (`https://en.wikipedia.org/wiki/<Article>`): its robots.txt closes the APIs to programs and
leaves the articles open. `crests` also asks `upload.wikimedia.org` for the pictures those pages show, each as the
bytes the site sent (`Fetcher.get_file`), and the Arabic Wikipedia (`ar.wikipedia.org`) for the article of a club
whose English page shows no crest. `national` reads national teams' articles of the English Wikipedia and their
badges the same way, and `find` its lists of top-division clubs and the articles of the leagues they name. The
fetcher

- asks only the hosts a crawl names, only over https, and never an address with a query in it;
- reads the host's robots.txt first and obeys it (a copy is good for a day);
- makes one request at a time, 3 seconds after the answer to the one before, and lets one crawl run at a time;
- says who it is with a plain name and no contact in it: `football-data-reader/0.1 (personal use; one request at a time)`;
- waits when the site says "later" (429 or 5xx: as long as `Retry-After` says, three tries at most), and stops the
  crawl when the site refuses (403 and the like). It reports that and works around nothing;
- keeps every page and picture in `data/cache/`, with a line for every request in `data/cache/requests.jsonl`.

The tests never touch the network: the fetcher takes its transport and its clock from outside.

## A bundle

Everything enters `world.db` as a bundle: one JSON file about a part of the real world. A crawl writes bundles
from the pages it read; a bundle can also be written by hand. Loading is all or nothing, and loading the same
bundle twice changes nothing.

```json
{
  "format": "compforge-world/1",
  "source": "manual",
  "retrieved": "2026-12-03",
  "countries": [
    { "id": "ZZ", "name": "Testland", "confederation": "UEFA" }
  ],
  "clubs": [
    { "id": "harbour", "country": "ZZ", "name": "Harbour City", "officialName": "Harbour City Football Club",
      "shortName": "HAR", "city": "Port Vale Bay", "stadium": "Quay Road", "capacity": 21000, "founded": 1899,
      "colors": ["#0a3d91", "#ffffff"], "kitMaker": "Anchor", "sponsor": "Bay Ferries",
      "squad": [
        { "name": "Adam Keeper", "number": 1, "position": "GK", "nation": "TLD" }
      ] }
  ],
  "competitions": [
    { "id": "ZZ1", "country": "ZZ", "name": "Testland First Division", "kind": "league", "tier": 1,
      "seasons": [
        { "season": 2025, "label": "2025/26", "finished": true,
          "format": { "teams": 4, "games": 2, "relegation": 1, "champion": true },
          "table": [
            { "position": 1, "club": "harbour", "played": 6, "won": 4, "drawn": 1, "lost": 1,
              "goalsFor": 9, "goalsAgainst": 4, "points": 13, "note": "Champions" }
          ] },
        { "season": 2026, "label": "2026/27", "clubs": ["harbour"] }
      ] }
  ]
}
```

- `source`: a short lower-case word. A club's id in the database is `<source>:<id>`, so two sources never collide.
- A country's `id` is its ISO code (`EG`); the four British associations are `GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`.
- `kind`: `league`, `cup`, `supercup`, `playoff` or `other`. A league needs its `tier` (1 is the top flight).
- `season`: the year the season starts in. `finished: true` says the table is the final one; a final table is what
  fills last season's places of a new competition (`initteams.txt`, CLAUDE.md section 4.7).
- A season lists its `clubs`, or has a `table` (then the clubs are the ones in the table). A season with several
  tables uses `"tables": [{ "stage": "Championship group", "rows": [...] }]`.
- `format` holds what is known about how it is played: `teams`, `games` (times each pair meets), `rounds`,
  `champion`, `promotion`, `promotionPlayoff`, `relegation`, `relegationPlayoff`, and for a cup
  `entries` (`[{ "round": 1, "tier": 3, "clubs": 24 }]`). Anything else in it is kept as it came.
- `colors`: up to three, the main one first, as `#rrggbb`.
- `squad`: the club's first team in the source's order. A player needs his `name`; `number` (1 to 99),
  `position` (`GK`, `DF`, `MF` or `FW`), `nation` (as the source writes it: Wikipedia has three-letter codes) and
  `id` (the player's id at the source) are there when known. A club's squad is replaced whole by a bundle that
  lists one, emptied by `"squad": []`, and left as it is by a bundle that says nothing about it.

- `kitMaker`, `sponsor`: who makes the club's kit and whose name is on the front of its shirt now. Text is a name;
  `""` says there is nobody (a shirt with no sponsor); a key that is left out, or `null`, says nothing, and the
  database then keeps what it has. So a page that has dropped its table does not take a club's sponsor away.

The tables are in `compforge_scraper/schema.sql`, with a comment on each. `world.db` is at schema version 4
(version 2 had no kit maker and no sponsor, version 3 no `club_assets`); an older file gets what it lacks the next
time the scraper opens it.
