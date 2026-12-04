# tools/scraper: the real world into `data/world.db`

Part of CompForge (CLAUDE.md section 9). Python 3.11 or newer, standard library only: nothing to install.

```
python tools/scraper/world.py load my-country.json    put a bundle into data/world.db
python tools/scraper/world.py show                    say what is in data/world.db
npm run test:scraper                                  its tests (no network)
```

`data/` is not in git. `world.db` can be deleted and built again by loading the bundles again.
What was decided about a club on the game side (`fc_team_map`, section 9) is the one thing a rebuild does not bring back.

## Who may touch the network

One module: `compforge_scraper/fetch.py`. Everything else works on what it kept on disk. The source is Wikipedia
and Wikidata, which Samer approved on 3 Dec 2026 (CLAUDE.md section 9). The fetcher

- asks only the hosts a crawl names, only over https, and never an address with a query in it;
- reads the host's robots.txt first and obeys it (a copy is good for a day);
- makes one request at a time, 3 seconds apart, and lets one crawl run at a time;
- says who it is with a plain name and no contact in it: `football-data-reader/0.1 (personal use; one request at a time)`;
- waits when the site says "later" (429 or 5xx: as long as `Retry-After` says, three tries at most), and stops the
  crawl when the site refuses (403 and the like). It reports that and works around nothing;
- keeps every page in `data/cache/`, with a line for every request in `data/cache/requests.jsonl`.

The tests never touch the network: the fetcher takes its transport and its clock from outside.

## A bundle

Everything enters `world.db` as a bundle: one JSON file about a part of the real world. A crawler writes bundles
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
      "colors": ["#0a3d91", "#ffffff"] }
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

The tables are in `compforge_scraper/schema.sql`, with a comment on each.
