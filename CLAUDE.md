# CompForge — FC 27 competition designer

Build spec for Claude Code. Owner: Samer. Personal-use modding tool for EA SPORTS FC 27 (Career Mode), part of an SPFL-style total conversion. Nothing here is for re-release.

---

## 0. How to work on this project (read first)

1. **Never guess compdata semantics.** Section 4 separates **CONFIRMED** facts (seen in the real FC 27 files) from **INFERRED** ones (best reading, not yet proven in-game). If a task depends on something INFERRED or listed in §12 *Open questions*, **stop and ask Samer** in one short question. Don't invent a rule to keep moving.
2. **Never edit the user's original compdata.** Always load → model → write to a new export folder. Keep the original files read-only.
3. **The golden test is law:** parsing the stock FC 27 files and writing them back unchanged must produce **byte-identical** files (same line endings, same trailing newline, same row order). This must pass on every commit.
4. **Generate in bulk, validate in bulk.** Never ask Samer to test changes one at a time in-game. Every change runs the validator, plus the simulator once that exists, before export.
5. Samer skims. Keep status updates short: what changed, what's next, any question. Big headers are fine.
6. Small commits, one feature each, with tests. Don't refactor the engine without the golden test passing before and after.
7. Credit honestly. Samer wants it clear what he decided vs. what you built.

Reference material in this repo:
- `reference/compdata.js` is a working prototype engine (parse → model → validate → serialize with renumbering). It is proven against the stock FC 27 files: zero validator issues, byte-identical round trip, and adding a cup correctly renumbered 5,558 lines across 10 files. **Port it to TypeScript; don't start from scratch.**
- `reference/stock/` holds the 11 stock FC 27 compdata files (golden fixtures).
- `limits.json` holds the known hard limits (§12).
- `reference/db/` holds Samer's FET database exports (teams, leagues, kits, players, language strings…), see §4B. Read-only golden fixtures too.
- **`KNOCKOUT.md`** is Samer's paper on how clubs get from a group stage into a knockout (pasted into the chat on 4 Dec 2026). Its decision: **stock templates only**, CompForge never invents such a format. Read it before touching anything with a group stage. Its last part, under its own heading, is what Claude found in the stock files.
- Design canvas with the 5 target screens: https://claude.ai/artifact/STQ7UUUf78ZDSR27vVrvfd
- Prototype viewer/builder: https://claude.ai/artifact/GcFbDPRFDWtLtB2uvojHuY

---

## 1. What we're building

A desktop app where Samer **sees football, not data**. You pick a country and see its pyramid. You open a league and see a table with coloured zones. You open a cup and see a TV-style bracket. You dry-run a whole season before launching FC. You build new competitions by dragging blocks and wiring them together. The compdata is generated underneath and is only shown when asked ("Compdata view").

Four parts, built in this order:
1. **Compdata engine** (load, model, validate, renumber, export)
2. **GUI**: World · Competition · Bracket · Simulate season · Builder
3. **Transfermarkt scraper**: all competitions, clubs and formats into a local database, then a picker for what goes into the game
4. **Kit maker**: template-based kit textures from club colours

---

## 2. Stack (DECIDED — Samer: "whatever works best")

- **Tauri 2 + React + TypeScript + Vite** for the app (Samer has shipped a Tauri 2 tool before: FCE Creator).
- **Engine in TypeScript** (`packages/engine`), pure and UI-free, with full unit tests (Vitest). The same code runs in the GUI, the CLI and the tests.
- **Python sidecar** (`tools/`) for the scraper and kit maker. It talks to the app through a **SQLite** database (`data/world.db`) and JSON files. No network calls from the UI.
- Graph/board rendering: React + SVG for edges (as in the prototype). Builder: React Flow (`@xyflow/react`) is acceptable.
- Look: dark "pitch-night" theme from the design canvas. Ground `#0d1612`, panels `#13211b`, ink `#e8efe9`, pitch green `#3fa46f`, accent coral `#ff6b4a`. Zones: UCL `#4f8cff`, UEL `#ff9f43`, UECL `#3fa46f`, promo/play-off `#c9b8ff`, relegation `#e5484d`. Fonts: Barlow Condensed (titles) + Barlow.

## 3. Repo layout

```
compforge/
  CLAUDE.md
  KNOCKOUT.md              Samer's paper: from groups into a knockout, stock templates only
  apps/desktop/            Tauri + React app
  packages/engine/         TS compdata engine (parse, model, validate, renumber, templates, simulate)
    test/golden.test.ts    stock round-trip, must be byte-identical
  tools/scraper/           Python: the real world into data/world.db (§9)
  tools/kits/              Python kit generator
  reference/compdata.js    prototype engine (port source)
  reference/stock/*.txt    stock FC 27 compdata (read-only fixtures)
  reference/db/*.txt       FET database exports (read-only fixtures)
  reference/kits/          FC 27 kit texture sample set (Egypt away, §10)
  limits.json              known hard limits
  CompForge.cmd            double-click to start the app (needs Node only)
  data/                    world.db, caches (gitignored)
  exports/                 one folder per export: compdata/ and squadfiles/ in it (§7; gitignored)
```

Starting the app:
- **`CompForge.cmd`** (double-click, or `npm start`): starts the app's dev server on this PC and opens it in a window of its own, with no terminal and no Rust. The window is an app window of Edge or Chrome on a profile kept for CompForge (`%LOCALAPPDATA%\CompForge\window`; extensions, sync and component downloads switched off). Closing the window stops the server. `CompForge.cmd #/simulate` opens on a screen, `CompForge.cmd --browser` uses a tab of the default browser. Code: `apps/desktop/scripts/launch.ts`. Samer's Desktop has a shortcut to it (`CompForge.lnk`, made 30 Nov 2026 when he asked for one; it is not in the repo).
- `npm run app`: the real desktop window (Tauri). Needs Rust.
- `npm run ui`: the dev server alone, for a browser tab on `http://localhost:1420`.
- The project that is being designed is kept in the storage of whatever shows the app, so the launcher's window, the Tauri window and a browser tab each have their own until it is exported.

The world database (M5, §9):
- `npm run scraper -- crawl EG` reads Egypt's top league from Wikipedia into `data/world.db`: the pages go into `data/cache/`, a bundle into `data/bundles/`, the bundle into the database. `npm run scraper -- crawl EG --offline` builds the same from the pages on disk, with no network.
- `npm run scraper -- load <bundle.json>` puts a bundle written by hand into `data/world.db`; `npm run scraper -- show` says what is in it. Python 3.11 or newer, standard library only. `tools/scraper/README.md` has the seed and bundle formats.
- `npx compforge world show | match | decide <club> <team id | none | auto>` (the engine's command line): what is in it against the game, a run of the matcher, one decision by hand.
- The Import screen reads it through the dev server, so it works from `CompForge.cmd` and `npm run ui`. **The Tauri window (`npm run app`) cannot read it yet**, and says so.

---

## 4. COMPDATA RULES

FC 27 competition data is **11 plain-text CSV files**: no header row, comma-separated, ASCII. **All 11 stock files use CRLF line endings and end with a trailing CRLF.** Still detect and preserve per file, because files saved by other tools may differ.

Everything hangs off **`compobj.txt`**, a tree of objects. Every other file points at compobj ids. **Change one id and every reference in every file must move with it.**

### 4.1 compobj.txt — the tree (CONFIRMED)

Columns: `id, level, short_name, long_name, parent_id`

| level | meaning | short_name pattern | long_name | parent |
|---|---|---|---|---|
| 0 | root | `FIFA` | `FIFA` | `-1` |
| 1 | confederation | `UEFA`, `CCAF`, `AFC`, `CNBL`, `CAF`, `OFC`, `CRCT` | text or blank | 0 |
| 2 | nation | 4 letters: `ENGL`, `SPAN`, `MEXI`… | `NationName_<nation_id>` | confed |
| 3 | competition | `C<asset_id>` | `TrophyName_Abbr15_<asset_id>` (or `MatchTypeIntFriendly`) | nation, confed or root |
| 4 | stage | `S1`, `S2`… (also `S4S`, `S4S2`, `S5B`, `Q5`) | localisation key like `FCE_Round_of_16`, or a single space | competition |
| 5 | group | `G1`, `G2`… (nested: `NG#`, `SG#`) | key like `FCE_Group_A`, or a single space | stage, **or another group** (nested sections, e.g. EFL Trophy, MLS conferences) |
| 6 | pre-season tournament | `C900xx` | blank | confed; children are **groups directly** (no stages) |

**CONFIRMED rules**
- **IDs are 0..N-1, sequential, no gaps, in depth-first tree order** (parent before children, children in order). The stock file is exactly DFS order. This is why adding anything renumbers everything after it.
- A blank long name is stored as a **single space** (`G1, ,8`). Preserve it.
- Competition `short_name` = `C` + asset id. Long name = `TrophyName_Abbr15_` + asset id.
- Groups hold the teams; stages hold the rules. A group's slot count comes from `standings.txt`.

### 4.2 settings.txt — key/value rules (CONFIRMED format)

Columns: `id, key, value`. A key can repeat (lists, e.g. `standings_sort` order, `info_slot_releg` per slot). **Row order matters** for repeated keys. Preserve it.

INFERRED: settings inherit downward. The root (id 0) holds global defaults (points 3/1/0, sub rules, end rules, transfer windows); nations, competitions, stages and groups override.

Keys seen in stock FC 27, grouped. Level = where they appear; L5 = group.
- **Identity:** `asset_id` (L3; the same number is the "league id" used by tasks), `comp_type` (L3: `LEAGUE` `CUP` `SUPERCUP` `PLAYOFF` `INTERCUP` `INTERQUAL` `INTERFRIENDLY`), `league_type` (`APERTURA`/`CLAUSURA`), `nation_id` (L2/L3), `confederation_id` (L1), `is_women_competition`.
- **Stage type:** `match_stagetype` (L4: `SETUP` `LEAGUE` `KO1LEG` `KO2LEGS` `FRIENDLY`), `match_matchsituation` (L4: `LEAGUE` `GROUP` `QUALIFY` `ROUNDX` `ROUND64/32/16` `QUARTER` `SEMI` `THIRDPLACE` `FINAL` `PLAYOFF`), `match_matchsituation_round`.
- **Group:** `num_games` (L5: times each pair meets; 1, 2, 3 or 4), `num_limited_games` + `schedule_matchup_behavior` (`UEFA` league phase, `BASIC`, `LIMITED_SHUFFLED_ROUND_ROBIN`, `CUSTOM` + `schedule_custom_matchup_behavior` list).
- **Table/slots (L5):** `info_slot_champ`, `info_slot_promo`, `info_slot_promo_poss` (play-off spots), `info_slot_releg`, `info_slot_releg_poss`, `info_uecl_cup_slot`. Labels: `info_label_slot_*` (`champ`, `promo`, `promo_playoff`, `releg`, `releg_playoff`, `adv_group`, `adv_playoff`, `uel`, `acl`) + `info_override_slot_labels`.
  - **CONFIRMED (Samer):** an `info_slot_*` key can also sit on a **stage** (stock: `info_slot_champ` on the stage of two super cup finals). It is there so the standings say which place is the champion and which is not, and it "can go to groups": apply a stage's `info_slot_*` rows to its groups; a group's own rows win. This is about these slot keys only, not about settings inheritance in general.
  - `info_uecl_cup_slot` (**CONFIRMED, Samer**): "the one that goes to UECL", and its value is a **count**, not a table position. Stock has `1` on three league groups (Premier League, and the Austrian and Romanian championship groups). The key does not say which place it is, so the app shows the count on the league and colours no position for it.
- **Pyramid links (L3):** `info_league_promo` (asset id of the league above), `info_league_releg` (asset id below; `0` = none), `info_prize_money_promo`, `schedule_forcecomp` (**compobj id** of the play-off comp that must run).
- **Advancement helpers:** `advance_pointskeep` / `advance_standingskeep` (**compobj id** of the earlier stage whose points or table carry over; split leagues), `advance_pointskeeppercentage`, `advance_pointskeeprounding` (`UP`/`DOWN`), `advance_randomdraw`, `advance_random_draw_event`, `advance_calccompavgs`, `advance_maxteamsassoc` (max clubs per country), `advance_maxteamsgroup` + `advance_maxteamsstageref`, `advance_teamcompdependency` (**compobj id**: UEL depends on UCL), `advance_lsp_force_stage_logic` (**compobj id**), `advance_standingsrank`, `standings_checkrank` (**compobj id**), `advance_does_not_adv_further`, `advance_2026_wc_third_place_setup`.
  - **From Samer's paper (KNOCKOUT.md §1, pasted 4 Dec 2026).** `advance_maxteamsgroup 1` with `advance_maxteamsstageref <a group stage>`, on a knockout stage or on a group, stops two clubs of one group of that stage meeting there. `advance_maxteamsassoc 1` on a group stage: the most clubs of one association in a group. `advance_does_not_adv_further 1`: a pot whose clubs drop out there, or leave for another competition. On a pot that ranks the third-placed clubs, `advance_pointskeep` or `advance_standingskeep` names the group stage it ranks them by; a new one gets `advance_pointskeep`. `advance_2026_wc_third_place_setup` is INFERRED in the paper itself (it would put the best eight third-placed clubs in the order of FIFA's table of combinations), so it stays where stock has it: 12 groups, 8 places.
- **Sorting:** `standings_sort` list (`POINTS` `GOALDIFF` `GOALSFOR` `GOALSAWAY` `WINS` `H2HPOINTS` `H2HGOALDIFF` `H2HGOALSFOR` `H2HGOALSAWAY` `UEFACOEF` `TEAMRATING` `PREVRANK` `COUNTRY`), `standings_use_shadow_table`.
- **Schedule:** `schedule_seasonstartmonth`, `schedule_year_start`, `schedule_year_offset`, `schedule_year_real`, `schedule_year_real_version`, `schedule_internationaldependency` (`MEN`/`WOMEN`/`NONE`), `schedule_checkconflict`, `schedule_stage_draw_date`, `schedule_redo_matchups`, `schedule_use_dates_comp` (**compobj id**), `schedule_refcomp` (L6, **league asset ids**), `schedule_preseason_invite_date`, `schedule_push_jan_season_year`.
- **Rules:** `rule_*` (subs, bench, yellows stored, bans, `rule_suspension` = **compobj id**, usually the nation's own id), `rule_fixedmatchesdates`, `rule_allowadditionalsub`, `match_endrule*` (`END` `ET` `PENS` `AGG`), `match_matchimportance`, `match_canusefancards`, `match_celebrationlevel`, `match_stadium`.
- **Money:** `info_prize_money`, `info_prize_money_drop`.
- **Seeding:** `uefa_seeded_slots`, `uefa_seeded_slots_special_teams`, `women_uefa_*`, `conmebol_*`, `info_special_team_id` (team ids).

**Keys whose VALUE is a compobj id and must be remapped on renumber (CONFIRMED by the stock files validating):**
`rule_suspension, advance_standingskeep, advance_pointskeep, schedule_forcecomp, advance_teamcompdependency, advance_lsp_force_stage_logic, advance_maxteamsstageref, standings_checkrank, advance_standingsrank, schedule_use_dates_comp, advance_2026_wc_third_place_setup`

**Keys whose value is an asset/league id (NOT remapped):** `info_league_promo`, `info_league_releg`, `schedule_refcomp`, `asset_id`.

**Unknown keys:** preserve them verbatim, never drop them. If a new key shows up, add it to the catalog and ask whether its value is an id.

### 4.3 standings.txt — group slots (CONFIRMED)
Columns: `group_id, position`. Position is **0-based** and contiguous (`820,0` … `820,19` = 20 slots). Row count per group = how many teams the group holds.

### 4.4 advancement.txt — who goes where (CONFIRMED format)
Columns: `from_group, position, to_group, slot`.
- `position` and `slot` are **1-based** (unlike standings).
- Both ends are **groups** (level 5), including across competitions (e.g. Championship group 823 positions 5/8 → play-off comp eliminator group 834).
- **CONFIRMED (Samer):** `position = 0` means "draw a random team from this group/pot". It appears 934 times, always from pot-like SETUP groups into draw groups (World Cup, EURO, UEFA pots). The Bracket screen shows these as draws, and the simulator picks randomly with a seeded RNG.
- Example, FC 27 Championship play-offs: `823,5,834,1  823,8,834,2` (5 v 8), `823,6,835,1  823,7,835,2` (6 v 7), `823,3,837,1`, `823,4,838,1` (3rd and 4th wait in the semis).
- **CONFIRMED (Samer):** in a two-team knockout group, position 1 is the winner and position 2 is the loser. (Stock uses both: Liga MX sends position 2 of the 7 v 8 play-in tie to the "8th Seed" match.)
- **Which slot of a tie is which (CONFIRMED from data; Samer: "look at the World Cup"):** in a **one-game tie, slot 1 is the home side.** The World Cup's ties (C1991) are the real match list of 2026, each written with the first-named club in slot 1: every group winner is in slot 1, the runner-up or third-placed club in slot 2 (round of 32, group `G1`: runners-up of A v B; `G2`: winners of E v a third-placed club). The one-game play-offs agree: the Championship eliminators have 5th and 6th in slot 1 (v 8th and 7th), the Liga MX play-in 7th and 9th, and its "8th Seed" game the loser of 7 v 8.
  - **Two legs (CONFIRMED, Samer, 30 Nov 2026): the club in slot 2 is at home in the first leg, the club in slot 1 in the return.** So slot 1 is the better seat both ways: at home in a one-game tie, at home second over two legs. Liga MX's title rounds (4th v 5th: the 4th in slot 1) and the Championship's two-leg semi-finals (3rd and 4th in slot 1) are then played as in real life. The League One and League Two play-offs and the German relegation play-offs have the lower club in slot 1 (League One: 6th in slot 1, 3rd in slot 2), so in the game they are the other way round from real life. That is what stock says; CompForge changes none of it.
  - Seen in the data (M4): **a round number is not always the order of play.** Ties that carry their own schedule rows can have round 1 on the later day: in the UEFA knockout play-off (C223/S14) ties `G1` to `G3` have round 1 on day 416 and round 2 on 422, and `G4` has round 1 on 422 and round 2 on 416 (`G5` to `G8`: 415 and 423). Where the rows are on the stage (the Championship semi-finals, Liga MX), round 1 is always the earlier day. Whether "the first leg" is round 1 or the game on the earlier day is not known for those ties (§12 item 22). The simulator takes round 1 (INFERRED). Samer was asked on 2 Dec 2026 and is not sure.

### 4.5 tasks.txt — what runs at season start/end (CONFIRMED format)
Columns: `comp_id, when(start|end), action, target_id, p1, p2, p3`.

| action | target level | params | id params to remap |
|---|---|---|---|
| `FillFromLeague` | group | p1 = league asset id | — |
| `FillFromLeagueInOrder` | group | p1 = league asset id | — |
| `FillFromLeagueMaxFromCountry` | group | p1 league asset, p2, p3 (counts; ask) | — |
| `FillWithTeam` | group | p1 = slot, p2 = team id | — |
| `FillFromCompTable` | group | p1 = **comp id**, p2 = n: the **first n teams** of that competition's **initteams** rows (CONFIRMED, Samer) | p1 |
| `FillFromCompTableBackupLeague` | group | p1 = **comp id**, p2 = backup league asset, p3 = n: the first n teams of that competition's initteams rows (CONFIRMED, Samer) | p1 |
| `FillFromCompTablePosBackupSameLeague` | group | p1 = **comp id** | p1 |
| `FillFromTopCoefficientCountry` / `FillFromTopYear5CoefficientCountry` | group | country rank, count, league tier | — |
| `FillFromSpecialTeamsWithNation` | group | count, nation | — |
| `ClearLeagueStats` / `UpdateLeagueStats` / `UpdateMultiGroupLeagueStats` | **stage** | p1 = league asset id | — |
| `UpdateTable` | **comp** | p1 = **group id**, p2 = position, p3 = slot in history table | p1 |

`comp_id` and `target_id` are always remapped.

Notes from the stock data (M1):
- **Comp-table fills take the first n teams (CONFIRMED, Samer).** He first said the number "references the nth team from initteams"; asked about the Supercopa pot (4 slots, filled by `FillFromCompTable` LaLiga `2` and `FillFromCompTableBackupLeague` Copa `2`) he confirmed that `2` means the first two teams. So the Supercopa is last season's Copa winner and runner-up plus LaLiga's top two, and the Community Shield is the first team of the FA Cup table and the first of the Premier League table. A second fill from the same table into the same group adds only the places the first did not take (stock: the Indian league is asked for `1`, then `2`, for two clubs).
- **A club that two tables name (CONFIRMED, Samer, 30 Nov 2026).** Asked about a double winner in a super cup he said: the cup's runner-up takes the place. Stock has the case: Bayern are first in both the DFB-Pokal and the Bundesliga tables that fill the Supercup (C207), so it is Bayern against the cup's runner-up. Asked about the Supercopa (C225) when a Copa finalist is also in LaLiga's top two he said: LaLiga's next club. The Copa's fill is the one that names a backup league (`FillFromCompTableBackupLeague` Copa, league 53, `2`), and the Copa's table holds only its two finalists. Put together (the putting together is Claude's): **the cup's next club that is not in; when the cup has nobody left, the best-placed club of the backup league that is not in.** "Best-placed" is read from last season's final table of the league's own competition (INFERRED; LaLiga's lists 10 places).
- **The club that comes in takes the next free place of the group, after the clubs that were named once (CONFIRMED, Samer, 2 Dec 2026).** He was given the Supercopa with Barcelona winning the Copa (against Athletic) and LaLiga (Real Madrid 2nd, Atlético 3rd), and picked Atlético as Barcelona's semi-final. The pot is then Barcelona, Athletic, Real Madrid, Atlético, and its places 1 v 4 and 3 v 2 meet: Barcelona v Atlético, Real Madrid v Athletic.
- Seen in the data: the other six super cups are two plain `FillFromCompTable` rows each, a cup's table and a league's (two cups' for the UEFA Super Cup, C232, and for C1015). Of the 26 `FillFromCompTableBackupLeague` rows 22 are for Europe: the Europa League and Conference League pots take the first club of a domestic cup's table with that country's league as backup (FA Cup, league 13, `1`).
- Still open about these fills (§12 item 6): whether several groups of one competition that each ask the same table for n (the four EURO pots of 6 each ask the qualifiers for `6`) each take the next n; the one `FillFromCompTablePosBackupSameLeague` row; and a club that two tables name where neither is a cup's, or where the cup has nobody left and its fill names no backup league.
- **`FillFromLeague` p2** is `0` everywhere in stock except MLS, where the two conference groups use `1` and `2`. Samer thinks the clubs follow the group's name and id inside the league; that is not confirmed, and no column of the DB exports splits the 30 clubs 15/15 (`leagueteamlinks.grouping` is `0` in every row). `currenttableposition` runs 1 to 15 twice in MLS (and in Argentina's league, 353), so a club's table place is kept per conference, but nothing says which conference a club is in. Open (§12).
- **European places are not on the leagues.** The UEFA cups fill league places with `FillFromTopCoefficientCountry rank, count, x`. Which rank a country holds is not in compdata or in the DB exports. Open (§12).

Notes from the stock data (M4, found while building the simulator; read off the files, and said so where it is only a reading):
- **A league fill leaves out a club that is already in the competition.** The Copa del Rey (C208) first seats four clubs from last season's tables (pot `S1/G3`), then fills a pot of 18 with `FillFromLeague 53` (20 clubs) and `FillFromLeague 54` (22 clubs), and a pot of 20 with `FillFromLeague 54` again. 16 + 2 fill the first pot and 20 are left for the second: the numbers only fit when every club comes once. The two of the 22 that go into the first pot are the top two of that league's table, by the rule below.
- **A fill takes the next free places and leaves alone a place that advancement fills.** The FA Cup's Round 2 pot has 40 places: `FillFromLeagueInOrder` brings 24 clubs, advancement fills places 25 to 40.
- **A league fill seats its clubs in table order (CONFIRMED, Samer, 30 Nov 2026):** the top club of the table takes the first free place. That settles the pots whose places are read one by one: the Scottish Cup (C219) sends pot places 1 to 4 straight to the quarter-finals, so the top four of the table wait there, in the home slot, and 5th to 12th play the first round (5 v 12 down to 8 v 9).
- **A pot can have fewer places than its league has clubs** with plain `FillFromLeague`: the Belgian cup takes 16 of 18, the DFB-Pokal 10 of the 20 of the 3. Liga. **CONFIRMED (Samer): the top of the table comes.**
- **Which table (CONFIRMED, Samer, 2 Dec 2026): the table as it stands when the season starts,** not last season's final table. In the files that is `currenttableposition` of `leagueteamlinks`: the live table where a league has kicked off (Scotland after one round: St. Mirren 1st, so St. Mirren, St. Johnstone, Aberdeen and Motherwell have the Scottish Cup's byes). Of the 37 leagues with no game played, 19 have places 1 to n, close to alphabetical (Premier League: Arsenal, Aston Villa, Bournemouth ... Tottenham), and 18 do not have places 1 to n at all. (`previousyeartableposition`, last season's place, is not what is read; it is not a clean 1 to n either: three clubs of the 3. Liga have 17.)
- Not known about that order (§12 item 20): what order a league's table has in the game when a later season starts (the simulator carries the final table of the season before over, INFERRED), and what `FillFromLeagueInOrder` adds if plain `FillFromLeague` is in table order already.
- **The pots of the UEFA cups are asked for more clubs than they hold**, if the second number of `FillFromTopCoefficientCountry` is a count as the table above has it: 45 for 28 places (UCL), 54 for 16 and 35 for 14 (UEL), 31 for 19 (UECL). The later rows read like spares for when an earlier row names a club that is already in. INFERRED.
- **Some tables have no `num_games`:** the two MLS conferences, Argentina's two zones in both tournaments, and the A-League (12 clubs, 26 rounds). How their fixture lists are made is not known (§12 item 16). Samer was asked whether the simulator should make such a list up, and said no: leave them out.

### 4.6 schedule.txt — fixtures calendar (format CONFIRMED, meaning partly INFERRED)
Columns: `id, day, round, min_games, max_games, time`. `id` is usually a **stage** (6,436 rows), sometimes a **group** (1,006 rows, e.g. World Cup groups). `time` is `HHMM`.
- **Day numbers (CONFIRMED from data):** `day` counts days on one continuous calendar (range 13–625 in stock). Weekday = `day % 7` with **6 = Saturday, 0 = Sunday, 5 = Friday**: Premier League rows are 93× Saturday and 65× Sunday, and the PL opener (day 236) is a Friday night. January-start leagues (MLS, K League) use the **same** counting.
- **Day 0 (CONFIRMED):** Samer saw the Premier League start on **Sun 23 Aug 2026**. In stock, PL round 1 is day 236 (one Friday 20:00 game), 237 (Saturday) and 238 (Sunday). So day 238 = 23 Aug 2026, which makes **day 0 = Sunday 28 Dec 2025** for the 2026/27 season. That agrees with the weekday rule above.
- INFERRED general rule: day 0 = the Sunday on or before 1 Jan of the season-start year. Re-check it if the game rolls into the next season and days look shifted.
- Generated fixtures should land on the weekdays the real league uses (weekends, plus midweek rounds where the stock schedule has them).

Notes from the stock data (M4):
- **One calendar for everything (CONFIRMED from data):** the days of every competition are on the same axis. January-start leagues run from about day 25 to 357, July-start ones from about 191 to 539, the EURO qualifiers to day 625.
- **Which year a competition is played (CONFIRMED, Samer, 30 Nov 2026):** `schedule_year_start` is the first year and `schedule_year_offset` the years between two editions. The root says `2026` and `1`; the World Cup (C1991) `2030` and `4`, the EURO (C980) `2028` and `4`, its qualifiers (C981) `2026` and `4`, the women's cup C2136 `2027`.
- **Several leagues have more rounds in schedule.txt than a round robin needs** (Denmark 23 for 22, Norway, Sweden and Romania 33 for 30, Korea 37 for 33). What the spare rounds are for is not known.
- **A cup round on a league day (CONFIRMED from data):** the FA Cup's third round is on days 377 and 378, and League One and League Two each have round 24 on day 377. That league line says `6,12`: six to twelve games. So the minimum looks like room for league games that give way to the cup. Where such a game goes is not known. Samer: a club with two games on one day is worth a note, not a warning (§8).

### 4.7 The other files
- **compids.txt:** one compobj id per line, **every level-3 and level-6 competition**. CONFIRMED: all 93 level-3 comps are listed. Remap.
- **objectives.txt:** `group_id, OBJECTIVE, position`. Board objectives (`CHAMPION`, `PROMOTION`, `AVOID_RELEGATION`, `MID_TABLE`, `REACH_QUARTER_FINALS`, …; 18 types). Remap col 0.
  - **CONFIRMED (Samer):** these are the objectives for the teams by where they stand in the table through the season. They are targets, not qualification rules: `PRIMARY_REGIONAL_CUP_SLOT 4` on the Premier League group does not say that the top 4 qualify for anything. Do not derive European places from them.
- **initteams.txt (CONFIRMED, Samer):** `comp_id, index, team_id` = **previous season's final standings**. Index 0 = champion, 1 = runner-up, and so on (`-1` = empty). Remap col 0. New competitions get this filled from the scraper's last-season table.
  - This is the table `FillFromCompTable` reads at season start (CONFIRMED, Samer; §4.5).
  - CONFIRMED from data: stock lists only the places other competitions read (Premier League 11 rows, a cup its 2 finalists, the EURO qualifiers 24 empty rows), so it cannot seat a whole league table. The clubs of a league come from `leagueteamlinks` (§4B).
  - CONFIRMED from data (M5): **every place an `UpdateTable` task writes has an initteams row.** The task's third parameter is the place in the competition's table counted from 1; initteams counts from 0. Of the 65 competitions with either, 59 have as many rows as tasks, 5 have more rows (Premier League 11 for 9, LaLiga 10 for 9), one has a row and no task, and none has a task without a row. A place nobody is known for is a `-1` row: the EURO qualifiers keep 24 places and have 24 of them. **CONFIRMED (Samer, 3 Dec 2026): the game works without the row.**
- **weather.txt:** keyed by root, confed or nation compobj id (remap col 0), 12 rows per nation (one per month). Stock rows have **9 columns**: `obj_id, month, p1, p2, p3, p4, p5, sunset_time, dark_time` (`HHMM`).
  - Samer's notes: dry, rain, snow, plus one unknown (maybe overcast), then sunset time and dark-night time. Those notes describe 8 fields; the files have 9 (five percentages).
  - Seen in the data: p1–p5 always sum to 100. p1 peaks in summer (dry/sunny). p4 is nonzero only in winter months (snow). The exact order of p2/p3/p5 is **INFERRED**.
  - For a new nation, copy the 12 rows of the most similar-climate nation and adjust. Never invent a column.
- **activeteams.txt (CONFIRMED, Samer):** rows `0..63` define how many teams can be in a league at once. **Hard limit: 64 teams per league.** Pass the file through untouched. The validator flags any league group with more than 64 slots as an error.

### 4.8 Common real patterns (use as templates, all CONFIRMED in stock)
- **Plain league** (Premier League, comp 818): comp → S1 (`LEAGUE`) → G1 (`num_games 2`, 20 standings). Tasks: `FillFromLeague` (G1), `ClearLeagueStats` (S1), `UpdateLeagueStats` (S1), `UpdateTable` per history slot.
- **League + play-off comp** (Championship 821 + C414 830): the league sets `schedule_forcecomp` → the play-off comp; the play-off comp is `PLAYOFF` with SETUP stages + `advance_calccompavgs`, then KO stages; advancement crosses comps.
- **Split league** (Scotland 1307, Austria 440, Belgium 475, Denmark 497, Korea 1709): S1 regular season, S2 with Championship/Relegation groups using `advance_pointskeep`/`advance_standingskeep` (+ percentage + rounding).
- **Apertura/Clausura** (Mexico 1529/1547, Argentina 1849/1872): two LEAGUE comps with `league_type`, each with its own play-off tree.
- **Domestic cup with draws** (FA Cup 511): alternating SETUP stages (`advance_randomdraw 1`) and KO stages (`advance_random_draw_event 1`), entry by tier via `FillFromLeagueInOrder` into different early stages.
- **UEFA league phase** (UCL 135, UEL 234, UECL 313): qualifying KO2LEGS, LEAGUE stage with `schedule_matchup_behavior UEFA` + `num_limited_games 8`, slot labels, knockout play-off pots, R16 pots, `advance_lsp_force_stage_logic`.
- **Pre-season tournament** (level 6, C900xx): groups directly under the comp, `schedule_refcomp` + `LIMITED_SHUFFLED_ROUND_ROBIN`.

Notes from the stock data (M3, found while copying these into templates; all CONFIRMED from data):
- **A league can name more than one play-off.** `schedule_forcecomp` repeats: the 2. Bundesliga (C20) names C21 and C22. The 3. Liga (C2076) carries the same two rows; why is not known.
- **A play-off competition opens with SETUP stages that hold no groups.** 8 of the 11 have two, the second with `advance_calccompavgs 1`; Austria (C81), Denmark (C216) and Romania (C5060) have one, with that key. The knockout stages follow.
- **`schedule.txt` times are plain numbers** with no leading zeros (`0`, `30`, `300`, `1500`). Min/max games are not exact counts (Championship rounds say `13,13` for 12 games).
- **All 11 pre-season tournaments have one shape:** 8 clubs, `num_limited_games 3`, `LIMITED_SHUFFLED_ROUND_ROBIN`.
- **Objectives on knockout rounds, the usual rows:** the group of a `FINAL` stage has `CHAMPION 1` and `REACH_FINALS 0` (35 of each); `SEMI` groups `REACH_SEMI_FINALS 0` (69), `QUARTER` groups `REACH_QUARTER_FINALS 0` (124), `ROUND16` groups `REACH_ROUND_OF_16 0` (104).
- **`standings_sort` sits on competitions (73 rows), stages (117) and groups (153).** The Premier League's six rows are on its stage `S1`.
- **A league has relegation places only when it names a league below** (found in M5). All 8 leagues with `info_slot_releg` rows name one in `info_league_releg`; League Two says `0` and has no such row. (The Scottish Premiership has one `info_slot_releg_poss` place and names no league below.) So a league that is imported with nothing below it gets no relegation place, whatever happens in real life.
- **A split league keeps its first places from its championship group** (found in M5, 4 Dec 2026). The `UpdateTable` tasks of Scotland (C50), Austria (C80) and Denmark (C1) read places 1 to 6 of the competition's table from the championship group `S2/G1` (6 clubs); Korea's (C83) read places 1 to 4 from its `S2/G1` (6 clubs). No place is read from a relegation group or from the regular season. It is the same reading Samer picked for a real season that was split (§9).
- **Belgium (C4) is not a split league in this stock:** one stage, one table of 18, each pair twice, and its places 1 to 6 are read from that table. The list of split leagues above still names it.

Notes from the stock data (M3 gaps: Apertura/Clausura and competitions built from blocks; all CONFIRMED from data):
- **An Apertura carries two `asset_id` rows:** its own, then the id of the league both tournaments are played in (C85: `85` then `341`; C152: `152` then `353`). The Clausura has one. Every fill and every league-statistics task of both uses the league's id. So that league has no competition of its own, and the game has three name strings: `TrophyName_Abbr15_85`, `_84` and `_341` ("Liga BBVA MX AP", "Liga BBVA MX CL", "Liga BBVA MX"). What the second `asset_id` row is for is not known (§12).
- **Both tournaments are whole competitions:** a table, then the title rounds as knockout stages inside the same competition, `UpdateTable` reading only the champion from the final. All four carry `schedule_internationaldependency NONE` and `rule_numyellowstored 3`.
- **Liga MX and Argentina differ:** Liga MX has one table of 18 and clears the league statistics before both tournaments; Argentina has two zones of 15 filled by `FillWithTeam`, with no `num_games` row, and clears the statistics only before the Apertura. How Argentina's 16 rounds are made from two zones of 15 is not known, so the Builder offers Liga MX's shape only.
- **Tables are in leagues, groups in cups.** A league table (`match_matchsituation LEAGUE`, no `match_stagetype`: 41 stages) is only found in `LEAGUE` competitions; a group stage (`LEAGUE` / `GROUP`: 13) only in cups and international competitions.
- **A league's clubs are filled into a table or a pot,** never straight into a tie or a group (all `FillFromLeague` and `FillFromLeagueInOrder` rows).
- **The third-place game** is a one-tie `KO1LEG` stage with `THIRDPLACE`, played by position 2 of the two semi-final ties (the World Cup, C1991, and the French women's league, C2218).
- **`info_label_slot_adv_group`** sits on the group of a league table (103 rows) and on the stage of a group stage (32).
- **On a knockout tie** the zone rows are `info_slot_champ 1` (45), `info_slot_promo 1` (8) and `info_slot_releg 2` (3), always on the group of a `FINAL` stage.
Notes from the stock data (found while checking KNOCKOUT.md, 4 Dec 2026; all CONFIRMED from data; the last part of KNOCKOUT.md has every row):
- **Stock has 13 stages of `GROUP` games, and these ways out of them:** a fixed bracket that crosses over (Swedish cup, C220: A1 v D2, B1 v C2); a fixed bracket of groups in pairs (C2136: A1 v B2, B1 v A2); a winners' pot and a runners-up pot, drawn against each other with two clubs of one group kept apart (AFC Champions League, C3005); section pots drawn the same way (EFL Trophy, C203: 16 groups of 3, the two keys on two nested groups and not on a stage); the top two and the best third-placed clubs (EURO, C980: 4 of 6; World Cup, C1991: 8 of 12, through a stage of their own, `S5B`); pots by place, with the third-placed clubs going to another competition (Libertadores, C1003, and Sudamericana, C1014); league phases (C223, C224, C226, C227); and one group nothing leaves by advancement (the EURO qualifiers, C981).
- **A third-placed club is ranked in a pot, and the pot's places are read one by one** (EURO: `S3/G1`, six places, of which 1 to 4 are read; World Cup: `S5/G1`, twelve places, 1 to 8 read). The places nothing reads are the clubs that are out.
- **In the EURO's round of 16 four ties are a group winner against a rank of that pot** (B1 v the best third-placed club, D1 v the second, A1 v the third, C1 v the fourth). Nothing in the files says which group that club may come from.

### 4.9 Names come from the language DB (CONFIRMED)
- Display names live in `LanguageStrings1.txt` + `LanguageStrings2.txt` (columns `stringid, sourcetext, hashid`). FET split the export because of a **65,536-line cap**: file 1 is exactly 65,536 lines. **Treat the two as one table.**
- Keys: `TrophyName_Abbr15_<asset_id>` (competition, 177 present, e.g. `TrophyName_Abbr15_201` = "Emirates FA Cup"), `LeagueName_*`, `NationName_<nation_id>` (e.g. `NationName_111` = Egypt), stage/group keys like `FCE_Round_of_16`, `FCE_Group_A`, `TeamName_<teamid>` + `TeamName_Abbr15_/Abbr10_/Abbr3_<teamid>`, `StadiumName_*`.
- The GUI must read names from here, never from a hard-coded list. Samer: some strings aren't accurate, so allow a **local name override** in the project file. That fixes display only, not the game.
- A **new competition** needs a new `TrophyName_Abbr15_<asset_id>` string. A **new league** needs two more: `LeagueName_<leagueid>` and `LeagueName_Abbr15_<leagueid>` (CONFIRMED from data: every league of stock that has a competition has both; the Premier League's three strings all read "Premier League"). CompForge lists all of them in `strings_to_add.txt`. "Abbr15" is not a hard limit: stock has longer texts ("ROSHN Saudi League", 18 characters). **New stage labels** reuse existing `FCE_*` keys where one fits.
- A **new club** needs four: `TeamName_<teamid>`, `TeamName_Abbr15_<teamid>`, `TeamName_Abbr10_<teamid>` and `TeamName_Abbr3_<teamid>` (§4B). Seen in the data (4 Dec 2026): of the 870 teams, 855 to 857 have each of the four. The three-letter name has two to four characters (765 of 856 have three): capital letters, with a digit in 13 (`B04`, `S04`) and a slash in one. No two clubs of a league share one; only two of the three free-agent teams of league 382 are both `FA`. Stock leaves a leading "Al" out of it (Al Hilal is `HIL`). The 15-character name is longer than 15 for 60 teams (the longest has 29), the 10-character name longer than 10 for 75 (the longest has 13).
- **Adding strings (CONFIRMED, Samer): new rows go into `LanguageStrings2.txt`, formatted exactly like the existing rows.** Rules from the stock files:
  - three tab-separated columns `stringid, sourcetext, hashid`; UTF-8, no BOM, CRLF.
  - Rows across file1 + file2 are **sorted ascending by `hashid`** (a signed 32-bit int) and every `hashid` is unique. Insert new rows in sorted position, not at the end.
  - Keep file 1 at its 65,536-line cap. New rows go to file 2 even if their hash sorts earlier. Ask Samer if a new row's hash would fall before file 2's first hash.
  - **`hashid` is generated by FET, not by us (CONFIRMED).** Samer added "Egyptian Premier League" in FET by hand, and FET gave it `hashid 1126293094` (it sorts into file 2). Neither that hash nor the stock rows match any algorithm tested (crc32 incl. MPEG-2/BZIP2, FNV-1/1a 32/64, djb2, sdbm, Java hashCode, Jenkins one-at-a-time, Murmur2/3, Adler, MD5 prefix; raw/lower/upper case; UTF-8/UTF-16; on stringid and on text).
  - **Rule: never compute or invent a `hashid`.** CompForge exports new strings as a `strings_to_add.txt` (`stringid`, `sourcetext`, one per line, same encoding/line endings) for Samer to add in FET. FET assigns the hash and sorts the row. Afterwards, re-import LanguageStrings1+2 so the app sees the real hashes.
  - Reserved by Samer's test: asset id **9001** = Egyptian Premier League (`TrophyName_Abbr15_9001`). Use it for that league; don't reallocate it.

### 4.10 Adding a nation (e.g. Egypt — CAF currently has zero nations)
Samer's rule: **look at the existing nations and copy what they have.** Concretely:
1. Diff three existing nations of similar shape (`SARB` 1715, `AUST` 421, `SCOT` 1288). List every row in every file that hangs off the nation id. Build the new nation from that list. Don't add a key that none of them use without asking.
2. compobj: level-2 row `<4-letter code>, NationName_<nation_id>, parent = confed` (Egypt: `nationid 111`, confederation 3 = CAF in `nations.txt`).
3. settings on the nation: at minimum `nation_id`, `rule_suspension` = the nation's own compobj id, `schedule_seasonstartmonth`; plus whatever the reference nations carry (yellow-card rules, `schedule_internationaldependency`, seeding keys for UEFA/CONMEBOL only).
4. weather: 12 rows (§4.7).
5. Its leagues must also exist in **`leagues.txt`** (DB, §4B): `leagueid` = the comp's `asset_id`, `countryid` = nation id, `level` = tier. Without that, `FillFromLeague` has nothing to fill from.

What the 27 stock nations have (M3 gaps; CONFIRMED from data, and what `addNation` copies):
- Only three files point at a nation: `compobj`, `settings` and `weather`.
- Under every confederation the children come in one order: its own competitions, then its nations, then its pre-season tournaments (UEFA: 7, 18, 6). A new nation is put after the last nation. (A competition designed under a confederation is still added at the end, after the pre-season tournaments; whether the order matters to the game is not known.)
- Every nation has `nation_id` and `rule_suspension` = its own object id.
- `schedule_seasonstartmonth` is on every nation outside UEFA (`JUL` or `JAN`). In UEFA it is only on the three that start in January (Ireland, Norway, Sweden), because the UEFA object itself says `JUL`.
- Seeding rows are on UEFA nations (`uefa_seeded_slots` ×4 on all 18, `women_uefa_seeded_slots` ×2 on four) and on Argentina (`conmebol_seeded_slots` ×2). What the numbers mean is not known; a new nation copies them only from a nation of its own confederation.
- Some nations carry a rule: `rule_numyellowstored` 3 or 4 (12 nations), `schedule_internationaldependency NONE` (USA, China), red-card bans (Denmark).
- Every nation with a competition has 12 weather rows. The Creation Centre (`CRCY`) has none.
- **Weather times are UTC (CONFIRMED, Samer, 30 Nov 2026; it also shows in the data):** Saudi Arabia's January sunset is `1415` (17:15 in Riyadh), Mexico's `2345`, Australia's `1000`. So a new nation made like one further east needs later times: Egypt made like Saudi Arabia, about +60 minutes. Times are written as numbers with no leading zeros (`45` is 00:45, `0` midnight).
- Stock codes are mostly the first four letters of the English name (ENGL, SPAN, MEXI, SCOT), with exceptions (SARB, UNIT, ASTR, CHNA). **CONFIRMED (Samer):** the game does read the code, and it is a label. `EGYP` for Egypt.

---

## 4B. FET DATABASE TABLES (team side, read from `reference/db/`)

Format (CONFIRMED): tab-separated, **header row**, UTF-8 with no BOM, CRLF. The same golden round-trip rule as compdata applies: load → save unchanged → byte-identical.

| table | key | what it holds / why we touch it |
|---|---|---|
| `teams` | `teamid` | 110 columns: name, colours (`teamcolor1r/g/b`…), ratings, prestige, `rivalteam`, `cityid`, lat/long, `favoriteteamsheetid`… 870 teams, ids 1–132891 |
| `leagues` | `leagueid` | `leagueid` = comp `asset_id`; `countryid`, `level`, `leaguename`, `iswomencompetition`, `isinternationalleague` |
| `leagueteamlinks` | `artificialkey` | team ↔ league for the current season, plus `previousyeartableposition`, `prevleagueid`, `currenttableposition`, `champion`, form/stats columns |
| `teamnationlinks` | — | only national / special / CONMEBOL-placeholder teams (leagues 76, 78, 1003, 1014, 2136, 2226). Normal clubs get their country from their league |
| `nations` | `nationid` | `confederation`, `isocountrycode`, name (Egypt = 111, CAF) |
| `teamstadiumlinks` | `teamid` | team → `stadiumid` (generic stadiums are shared across many clubs) |
| `stadiums` | `stadiumid` | 181 stadiums, 88 columns |
| `teamkits` | `teamkitid` | 72 columns per kit; `teamtechid` = team, `teamkittypetechid` = kit slot (**CONFIRMED: 0 = home, 1 = away, 2 = GK**; 3+ seen in stock, meaning unconfirmed), `year`, colours (`teamcolorprim/sec/ter r,g,b`), templates, fonts, badges. Kit ids are shared with textures (§10) |
| `formations`, `default_mentalities`, `default_teamsheets`, `defaultteamdata` | `teamid` | **one row per team**: tactics, line-up, set-piece takers (player ids) |
| `teamplayerlinks` | `artificialkey` | squad: team ↔ player, `jerseynumber`, `position` |
| `players` | `playerid` | 152 columns (attributes, appearance, contract…); names via `firstnameid`/`lastnameid`/`commonnameid`/`playerjerseynameid` → `playernames` |
| `playernames` | `nameid` | name strings (43k) |
| `editedplayernames` | `playerid` | name overrides (empty in stock) |
| `LanguageStrings1/2` | `stringid` | §4.9 |

**Creating a new club (CONFIRMED approach, Samer: "through FET's db"):**
1. Clone a template club of similar level from the same country (or nearest). New `teamid`, new names, colours from the scraper, stadium link.
2. Every table keyed by team gets a row: `teams`, `leagueteamlinks`, `teamstadiumlinks`, `teamkits` (all kit slots the template has), `formations`, `default_mentalities`, `default_teamsheets`, `defaultteamdata`, `teamplayerlinks` (+ `players`/`playernames` for the squad), plus `TeamName_*` strings.
3. **Referential check** before export: no player in two squads; every teamsheet/mentality/set-piece player id is in that team's squad; every `teamid` that compdata references (`FillWithTeam`, `info_special_team_id`, initteams) exists in `teams`.
4. **Team id range for new clubs (CONFIRMED rule, Samer: "use the biggest free space").** Scanning every table that holds a team id (teams, teamkits, leagueteamlinks, teamstadiumlinks, teamplayerlinks, defaultteamdata, formations, plus compdata FillWithTeam / info_special_team_id / initteams), the largest unused block is **16832–100080**. Allocate new clubs from **20000 upward** (margin on both ends). Before each export, check that the id is unused in *every* table: `teamkits` alone references 1,633 team ids, more than the 870 teams.

**Making a club, as built (3 and 4 Dec 2026).** Samer decided, each picked in the app on 3 Dec 2026: the players get the **real names of the club's squad list on Wikipedia**; **player ids from 88151** (stock has none from 88151 to 116023); **`assetid` stays the like-club's**; **a generic face** (`hashighqualityhead 0`, `headclasscode 1`, as all 17,420 generic-face players of stock have them; what the two cells mean is Claude's reading). Everything else below is Claude's design; change it if it is not what Samer wants. Code: `packages/engine/src/club.ts`, `squad.ts`, `fifa.ts`, `validate-tables.ts`, `worlddb/make.ts`; `apps/desktop/src/project/clubs.ts`, `src/ui/MakeClubs.tsx`.
- **`addClub` (engine):** a club is the like-club's rows with new ids in the 11 tables a club has rows in (`teams`, `leagueteamlinks`, `teamstadiumlinks`, `teamkits`, `formations`, `default_mentalities`, `default_teamsheets`, `defaultteamdata`, `teamplayerlinks`, `players`, `playernames`). Its own cells: `teamid`, `teamname`, colours and `foundationyear` when the source gives them, `rivalteam` when given, the captain and set-piece takers pointed at its own players; in `leagueteamlinks` its league (also as `prevleagueid`), `currenttableposition`, this season's counters at 0, `champion`. A new row goes where its id belongs. The loaded database is never changed. A stock club made again like itself has the like-club's cells everywhere but the ids, and taking the rows out again gives the files byte for byte. Project operation `addClub` (applied by `applyDbOperations`, after its league).
- **The squad (`layOverSquad`):** position by position (GK, DF, MF, FW) the list's players are laid over the like-club's in team-sheet order; a place of the eleven or bench nobody is left for takes a spare player of a neighbouring position (never a goalkeeper's place); a place still open keeps the like-club's player under his own name when the sheet needs him; further players of a position are second copies and reserves. A club with no list is the like-club's whole squad under their own names. A name is split as the game keeps names ("El Shenawy" stays together; a nickname in quotes is the common name). A country goes FIFA code → ISO → `nations.isocountrycode` (the game's own three letters are not FIFA's).
- **Names (`clubNames`):** `TeamName_<id>` and `_Abbr15_` are the source's name; `_Abbr10_` its first whole words that fit; `_Abbr3_` the source's three letters or the first three of the name without "Al"/"El", changed until no club of the league shares them. They go to `strings_to_add.txt` and can be written differently in FET.
- **In the app (Import screen, "Clubs that are not in the game"):** each club is made like a club of the league its own league's row is made like (Egypt: the Saudi league). Default: the league's clubs in the order of the source's newest table, laid over that league's clubs from the strongest down (`overallrating`). `currenttableposition` is its place in that table. Team ids are the lowest free from 20000, player ids from 88151; they never change once a club is made. A made club is kept whole in the project (`Design.clubs`), so a project builds without `world.db`. The nine tables only a club needs (about 12 MB) are read when a club is first made.
- **What stays the like-club's:** stadium, city, kits and crest (`assetid`), ratings, tactics; its players' abilities and looks; colours and founding year when the source has none; its rival, until one is picked for it or a club of its own league gives it one (below); **last season's place (`previousyeartableposition`) when the source has no final order of last season, or the club was not in it and takes nobody's place (below).**
- **Last season's place (4 Dec 2026):** a made club's `previousyeartableposition` is its place in the final order of the source's newest finished season (§9: one table, or a split season group after group). Place 1 also sets `champion`. "Bring it up to date" on the Import screen (§7) gives a club that is already made the place the source has for it today: its ids, players, names and rival are not touched, so nothing is taken out and made again. Code: `withLastPlace`, `hasLastPlace`.
- **A club that takes another club's place of last season (4 Dec 2026).** **CONFIRMED (Samer, "Yes, give them"): El Sharkia Enppi and Montakhab El Suez Petrojet, the two clubs that came out of a merger, take the places of ENPPI (6th) and Petrojet (12th).** The source does not say which club came out of which, so it is **picked by hand**: open a made club that has no place of its own on the Import screen and pick the club whose place it takes (`MadeClub.lastAs` in the project; `setLastAs`, `lastOfMade`). The rest is Claude's:
  - a place can be taken from a club that finished last season in the league, is not in the league now, is not in the game and is not a club CompForge makes; one place goes to one club;
  - the club's own place wins when the source has one (the pick is kept and counts again when it has none);
  - when the place is one the league keeps (initteams), the club that takes it is written there;
  - the place is all it takes: `prevleagueid` stays its own league, and only place 1 sets `champion`;
  - a pick changes that one club and nothing else, whether or not the league is up to date, and it goes when its club is taken out.
- **Rivals (4 Dec 2026).** Samer asked for real rivals. Nothing the scraper reads names one (of the 20 club pages in the cache, 4 write about a rivalry, as running text), so a rival is **picked by hand**: open a made club on the Import screen and pick among the clubs of its league. The rule is Claude's (`rivalRule`):
  1. the club that was picked for it (`MadeClub.rival` in the project): a club CompForge makes for the league or a club of the game, never itself;
  2. else the made club of the league that picked this club: a rivalry goes both ways until somebody says otherwise;
  3. else the made club that is made like its like-club's rival;
  4. else nothing of its own: the like-club's rival stays, a club of the league it was made like.
  A pick is dropped when its club is taken out. `spec.rival` is what is written into `teams.rivalteam`; `MadeClub.rival` is only the pick.
  Seen in the data: every `rivalteam` of stock names a team of `teams`, never the club itself. For 712 of the 870 teams the rival is in the club's own league (Saudi league 18 of 18, Premier League 18 of 20). For 452 the rival's rival is the club itself (Saudi league 8, Premier League 14), so one-way rivalries are common in stock.
- **Validator rules about the tables (all [E], all hold in stock):** an id is on one row (`db.duplicate-id`); every team has its row in the one-row-per-team tables and a home kit (`db.row-missing`); a row names a player, team, league, name or nation that exists (`db.ref-missing`); no player twice in a team (`squad.twice`); a player on a team sheet, in the eleven or named for a job is in that squad (`squad.outside`); no player in two clubs a competition can take (`squad.two-clubs`). `compforge validate <dir> --clubs` reads the club tables too. Not checked, because nobody knows whether the game needs it: 18 to 38 players, a full eleven, 7 to 12 on the bench, no number twice, kits 0 to 2 (all true of the 701 stock teams a competition fills from).
- **Seen in the data (CONFIRMED from data; counted again on 4 Dec 2026):**
  - Rows in stock: `teams` 870; `leagueteamlinks`, `default_mentalities`, `default_teamsheets` and `defaultteamdata` 870 each; `teamstadiumlinks` 878; `formations` 899; `teamkits` 4,054; `teamplayerlinks` 23,594; `players` 21,623; `playernames` 43,066; `leagues` 57; `nations` 219.
  - Every team has exactly one row in `leagueteamlinks`, `teamstadiumlinks`, `default_teamsheets`, `defaultteamdata`, `formations` and `default_mentalities`. `formations` has 29 more rows that belong to no team (`teamid -1`). `teamkits` names 763 teams that are not in `teams`, and `teamstadiumlinks` has 8 rows of such teams.
  - Kits of the 870 teams: all have slot 0, 856 slot 1, 859 slot 2, 91 slot 3 and 10 slot 4. `year` is `0` on all 4,054 rows.
  - `teams.assetid` is the team's own id in all 870 rows, `teams.favoriteteamsheetid` is `-1` in all, and `default_mentalities.sourceformationid` is `0` in all.
  - A player who is in several teams is in his club and in a national team (leagues 78 and 2136, the only two with `isinternationalleague 1`), in his club and among the free agents (league 382), or in a "Classic" team (league 2255). `teamplayerlinks.position` 28 is a substitute and 29 a reserve; lower numbers are places in the eleven.
  - Player ids run from 27 to 279966, with none from 88151 to 116023.
  - A new row key is the next after the highest in its table. The first new ones on stock: `leagueteamlinks.artificialkey` 897, `formationid` 907, `mentalityid` 870, `teamkitid` 18985, `teamplayerlinks.artificialkey` 23594, `nameid` 43066. Whether any of them has a limit is not known (§12 item 1).
  - Compdata names three team ids no table has (315, 100765 and 100767, all under `info_special_team_id`). The validator reports them as notes.
- **Egypt, made on 4 Dec 2026 from the real `world.db`:** all 20 clubs, team ids 20000 to 20019, 623 players (ids 88151 to 88773). 17 clubs have a squad list, so 519 players have their real names. Smouha, Montakhab El Suez Petrojet and El Sharkia Enppi have none and are the like-club's players under their own names (94 players). Abou Qir's list has 14 players, so 9 of the like-club's stay, and one stays at National Bank of Egypt. Validator: no error, one warning (`TrophyName_Abbr15_9001` is not in FET yet). Dry run of two seasons: nothing to fix. An export is 25 files (11 compdata, 12 tables, `strings_to_add.txt` with 83 names, `project.json`), sorted into two folders since later that day (§7); the command line builds the same files byte for byte from that `project.json`. (The trial export of that day, `exports/compforge-20261204-002016/`, is no longer on disk.)
- **Egypt's last season, brought up to date (4 Dec 2026, a run of the app's code on the real `world.db` and a project made the day before):** the league's four kept places are Zamalek, Pyramids, Al Ahly and Ceramica Cleopatra. 15 of the 20 made clubs get their own place of 2025/26 (Zamalek 1st and champion, Pyramids 2nd, Al Ahly 3rd ... Al Ittihad 17th). Five were not in that season: El Qanah, Asyut Petroleum and Abou Qir came up, and Montakhab El Suez Petrojet and El Sharkia Enppi are new clubs to the wiki (§9). With the two picks made (same run, and in a browser pane), El Sharkia Enppi has 6th and Montakhab El Suez Petrojet 12th; the three that came up keep the like-club's (§12 item 27). Ids, players, names and rivals did not change; validator and dry run as before. With Al Ahly's rival picked as Zamalek, `teams.txt` has Al Ahly → Zamalek and Zamalek → Al Ahly.
- **In Samer's own project (4 Dec 2026):** he was asked to reload, press "Bring it up to date" on Import > Egypt if he had not, and make the two picks (El Sharkia Enppi as ENPPI, Montakhab El Suez Petrojet as Petrojet). His answer: "Done, it works". His project lives in his window's storage, so nobody else has seen it.
- **What his export of 13:20 that day holds** (`exports/compforge-20261204-132057/project.json`, read in outline): Egypt, the Egyptian Premier League as league and asset id **1336** (not 9001) with the 20 made clubs, and a cup of his own, "Egypt Cup" (asset id 9002). 84 names to add. Validator: no error, two warnings (the two competitions' names are not in FET yet); dry run: nothing to fix. Why 1336 was not asked, and §4.9 still has 9001 as the id that was reserved.
- **Checked:** by tests, by a run of the app's own code on the real data without a window, and by Samer in his own window (4 Dec 2026, after closing and reopening CompForge: "Done, it works"). Last season's places, the rival pick and the place a club takes were checked by tests, on the real data and by Claude in a browser pane on the running app (4 Dec 2026). Samer confirmed the two place picks in his own window the same day ("Done, it works"); he has not said anything about a rival pick yet. **Not tried yet: the export in FET and in the game.**
- **Not done yet / to ask:** rivals read from a source, and a rival from another league (it can only be written into the project file by hand; §12 item 25); last season's cells of a club that came up from a league the game does not have (§12 item 27); a made club's `currenttableposition` does not follow a later crawl, and a made club that leaves the source's season is not taken out; reusing a player who is already in the game (he is copied); kits, crests, stadiums, cities and ratings of a made club; a like-club from any league; the Tauri window.

**Writing a new league (CONFIRMED approach, Samer: "it should write the rows"):** CompForge writes a league that the database does not have into FET's tables itself. Samer does not add it in FET first.
1. **`leagues`: one row, made like an existing league's** (the same rule as for nations). Its own cells are `leagueid`, `countryid` (the nation id), `level` and `leaguename` (stock: country, league, level, as in "England Premier League (1)"). Every other cell is the liked league's, because what they do is not known: `leaguetimeslice` (0 to 13 in stock), the scarf / banner / pole-flag / crowd-card switches, and `leaguetype` and `iswithintransferwindow` (`0` in all 57 rows). Stock keeps the table in `leagueid` order; the new row goes where its id belongs.
2. **`leagueteamlinks`: stock has exactly one row per team** (870 teams, 870 rows), in `artificialkey` order. So a club that plays in a new league is **moved**: its row stays where it is and only its `leagueid` cell changes. Its table place, its form and its last-season cells (`currenttableposition`, `prevleagueid`, `previousyeartableposition`, `champion`, points, wins and the rest) stay as FET exported them. **CONFIRMED (Samer, 30 Nov 2026): leave them as they are.**
3. **Names:** `TrophyName_Abbr15_<id>`, `LeagueName_<id>` and `LeagueName_Abbr15_<id>` go into `strings_to_add.txt` (§4.9).
4. **No other table names a league.** `nations.top_tier` is a flag (`1` for nine nations, Brazil among them with no league), and `teamnationlinks.leagueid` is only for national and special teams.
5. **A new league is filled with clubs that are already in the game, and with clubs CompForge makes (below "Making a club, as built").** No Egyptian club is in the database. The Rest of World league (76: 24 clubs) has no league competition of its own, so clubs can be taken from it without leaving a stock table short.
6. **The export writes the two tables whole**, as `leagues.txt` and `leagueteamlinks.txt` in the export's `squadfiles/` folder (§7), in FET's own form (tab-separated, header row, CRLF). Every row the project did not touch is byte for byte as FET exported it. **CONFIRMED (Samer, 30 Nov 2026): FET takes a whole table back from that form.**

---

## 5. Validator rules (engine must implement; severity in brackets)

Structure: [E] ids sequential 0..N-1 · [E] unique ids · [E] parent exists · [E] stage parent is a comp · [E] group parent is stage/group/level-6 · [W] file order ≠ DFS (export will renumber).
References: [E] every id column in every file points at an existing object · [E] every remapped settings value exists · [E] every remapped task param exists.
Advancement: [E] slot > target group's standings count · [E] position > source group's team count · [W] same target slot filled twice.
Standings: [W] positions not 0..n-1.
Competitions: [I] comp missing from compids · [W] non-SETUP stage with no schedule rows (itself or its groups).
Limits: [E] any league group with more than **64** slots (activeteams.txt hard limit, CONFIRMED) · [E] competition with no `TrophyName_Abbr15_<asset>` string (W if a local override exists) · [E] league asset id missing from `leagues.txt` · [E] compdata team id missing from `teams` · [E] a league that a fill task takes clubs from has no clubs in `leagueteamlinks` · [E] the table of a `LEAGUE` competition that one `FillFromLeague` (second parameter `0`) fills has another number of places than its league has clubs. (Both hold in stock. A cup is not held to a league's size: the Belgian cup takes 16 of the league's 18. MLS, with second parameters `1` and `2`, is not checked.)
Database tables, each rule checked when the tables it reads are loaded (§4B; all hold in stock): [E] an id on two rows (`db.duplicate-id`) · [E] a team without its row in a table that has one per team, or without a home kit (`db.row-missing`) · [E] a row that names a player, team, league, name or nation that does not exist (`db.ref-missing`) · [E] a player twice in one team (`squad.twice`) · [E] a player on a team sheet, in the tactics eleven or named for a job who is not in that team's squad (`squad.outside`) · [E] a player in two clubs a competition can take (`squad.two-clubs`).
From a group stage into a knockout (KNOCKOUT.md §7, Samer's paper; built 4 Dec 2026; all hold in stock; code `validate-knockout.ts`). The rules are about stages of `GROUP` games with two or more tables: [E] a knockout round has a place nobody comes into, or another number of clubs coming in than it has places (`ko.teams`; a round whose ties a fill task seats is not counted) · [E] a pot that ranks clubs of several groups while nothing says by what: `advance_pointskeep` or `advance_standingskeep` naming the stage they come from (`ko.collector-keep`) · [E] the best clubs across groups in a size stock does not have; stock has the best 4 of 6, and the best 8 of 12 through a stage of their own that carries the World Cup's key (`ko.no-stock-format`) · [E] `advance_2026_wc_third_place_setup` on anything but 12 groups and 8 places (`ko.wc-key`) · [E] a tie of the first knockout round that can only be between two clubs of one group (`ko.same-group`) · [E] a draw that can put two clubs of one group together, without `advance_maxteamsgroup 1` and `advance_maxteamsstageref` (`ko.draw-unprotected`) · [W] two pots that are drawn against each other hold different numbers (`ko.pot-sizes`) · [I] a club comes into a tie by its rank among clubs of several groups, so it can meet a club of its own group again (`ko.rematch`) · [I] places of such a pot that nothing reads: those clubs are out (`ko.out`).
- **What is Samer's and what is Claude's.** The rules are the paper's. How each is recognised in the files is Claude's: a "collector" is a pot that is not drawn from, takes clubs from two or more tables and hands them on by place. Two readings are Claude's too: `ko.draw-unprotected` is the paper's "structure that doesn't match a stock template" said for draws, and a fixed bracket from exact group places counts as stock's in any pairing (the paper: "zero rematch risk by construction"). The paper's "collector feeds out more positions than it has slots" is the older advancement rule (position > source group's team count).
- **Stock has notes now, and still no error and no warning:** 7 with the database, 4 without. The four new ones are the EURO's and the World Cup's: `ko.out` (places 5 and 6 of `UEFA/C980/S3/G1`, places 9 to 12 of `C1991/S5/G1`) and `ko.rematch` (4 ties of the EURO's round of 16, 8 of the World Cup's round of 32). The other three are the team ids no table has (§4B). A note never holds an export.
Add as we learn: [E] team-count mismatch for pots (teams sent in ≠ slots; league tables are checked, see Limits, and knockout rounds by `ko.teams`), [E] asset id reused, [W] KO stage with an odd number of teams and no bye rule, [E] promo/releg counts don't balance across tiers (§8).

## 6. Engine requirements

- `parse(files) → Model`, `serialize(model) → files`, `validate(model) → Issue[]`, `renumber()` (DFS order, remap everything per §4), `addCompetition(parent, spec)`, `removeNode(id)` (cascades every row that points into the subtree), `diff(a, b)`.
- Model keeps **unknown columns and keys** (compobj `extra` columns, unknown settings) and **original row order**.
- Templates (§4.8) as typed specs: League, League + play-offs (FC 27 3rd–8th format and the classic 3rd–6th), Split league, Apertura/Clausura, Cup with draws (byes or preliminary round for non-power-of-2 counts), Groups + KO, Pre-season tournament.
  - Built in M3 (`packages/engine/src/templates/`): `league`, `splitLeague`, `playoff` (`eliminator` = the FC 27 six-club format, `semis` = the classic four), `relegationPlayoff`, `cup` (`draw` like the FA Cup, `seeded` with byes like the Scottish Cup), `groupsKnockout`, `superCup`, `preseason`. Each is checked by taking the stock competition it is copied from out of the model, building it again from a spec and comparing every row. `options.ts` turns a few choices (clubs, games, zones, season) into a full spec with a calendar.
  - Added with the M3 gaps:
    - `custom` (`templates/custom.ts`): a competition spelled out stage by stage (league, groups, knockout, setup), with who fills every place. Checked by rebuilding Liga MX's two tournaments, Argentina's two, the Premier League and the Community Shield.
    - `halfSeasonFromOptions` (`options.ts`): one tournament of an **Apertura/Clausura** year as a `custom` spec, copied from Liga MX: play-in as in Liga MX, or the top 8, 4 or 2 straight into the same bracket. With stock's dates put in, it rebuilds C85 and C84 row for row.
    - `blocksFromOptions` / `inspectBlocks` (`templates/blocks.ts`): a board of blocks and wires (§7.5) becomes a `custom` spec; `inspectBlocks` says per block and per wire what is filled and what is wrong. The Scottish Cup and the Liga MX Apertura laid out as blocks give stock's slots, advancement and tasks line for line.
    - `addNation` (`nation.ts`): a nation made like an existing one (§4.10). Each of the 26 stock nations with weather, made again like itself, gets exactly its own rows. Project operation `addNation`.
  - Added after Samer's answers to the M3 gaps:
    - `addLeague` (`league.ts`): a league written into FET's tables (§4B). Each of the 57 stock leagues, made again under another id, is its own row but for the id; a table that is written differs from the one that was read in exactly the cells that were meant. The loaded database is never changed: a new one comes back that shares what was not touched. Project operation `addLeague`. It changes the database, not compdata, so `applyDbOperations` applies it and `applyOperations` skips it; `compforge export` checks the export against the project's own database and writes the tables it changed (`changedTables`).
  - Added in M5 for making clubs (§4B):
    - `addClub` (`club.ts`): a club written into the 11 tables a club has rows in, like a club of the game. A stock club made again like itself has the like-club's cells everywhere but the ids, and taking its rows out again gives the files on disk byte for byte. Project operation `addClub`: it changes the database, so `applyDbOperations` applies it, after the operation that writes its league.
    - `layOverSquad` and `splitName` (`squad.ts`), `nationOfFifaCode` (`fifa.ts`), `clubFromWorld` and `clubNames` (`worlddb/make.ts`): a club of the world database as what `addClub` takes.
    - `validate-tables.ts`: the validator's rules about the tables themselves (§5).
    - `finalOrder` (`worlddb/types.ts`): the order a season of the world database ended in, from one table or from a split season's groups (§9).
  - Added for KNOCKOUT.md (4 Dec 2026; Samer's decision there: **stock templates only**):
    - `groupsCup` (`templates/groups.ts`) and `groupsKnockoutFromOptions({ through })` (`options.ts`): the ways from a group stage into a knockout, each the rows of one stock competition from its group stage on. `crossed` (the Swedish cup, C220; the `groupsKnockout` template since M3), `paired` (C2136), `draw` (the AFC Champions League, C3005, with its two keys), `bestThirds` with 6 groups (the EURO, C980) and with 12 (the World Cup, C1991, with its stage `S5B`, its key and a game for third place). Checked by taking C2136, the EURO and the World Cup out of stock and building them again row for row, and the AFC Champions League from its group stage on.
    - **What may be resized is Claude's reading of the paper's "only where the template allows it"** (`GROUP_COUNTS`): the clubs per group everywhere; the number of groups where the rows follow a rule (`crossed`, `paired`, `draw`: 2, 4, 8 or 16) and not where they are a list (`bestThirds`: 6 or 12, anything else is refused). Stock itself has each of the three with 4 groups.
    - `custom` gained two things for the World Cup: a stage with a short name of its own (`S5B`), and final places read from more than one group.
    - `blocksFromOptions` refuses what stock does not have after a group stage (§7).
    - `unreadPlaces`, `keptApart`, `groupStages` (`simulate/structure.ts`): the places of a ranking pot that nothing reads; the stage whose groups the two clubs of a tie may not share; the group stages of a competition. The validator, the dry run and the screens read the same three.
    - `checkFormat`, `describeFormatCheck`, `formatCheckFound` (`simulate/format.ts`): one competition played many times over (§8).
    - **Not built:** the Libertadores and Sudamericana pair (third-placed clubs that drop into another competition) and the Champions League's league phase, the fourth and fifth rows of the paper's table.
- Tests: golden round-trip; renumber after insert/delete keeps the validator clean; every template validates; property tests over random specs.
- CLI: `compforge validate <dir> [--clubs]` (`--clubs` also reads and checks the tables a club has rows in), `compforge export <project> <outdir>` (validates, plays the dry run, then writes, sorted into the same two folders as the app's export: §7, §8), `compforge simulate <project>` (M4, §8), `compforge simulate <project> --format <competition path> [--runs n]` (one competition played many times, §8). `export` and `simulate` read the club tables by themselves when the project makes clubs. An export is checked again with `compforge validate <export>/compdata --db <export>/squadfiles [--clubs]`.

## 7. GUI screens (match the design canvas)

Global: top nav (World · Competition · Bracket · Simulate season · Builder · Import), validator status (errors/warnings, click to jump), **Export to FET** (refuses while errors exist; confirms when there are warnings; plays the dry run first and asks when it found something, §8).

1. **World:** confed → nation sidebar with search; empty nations flagged ("build it"). Nation pyramid: tiers stacked with team-count dots coloured by zone, promo/releg arrows with counts between tiers, cups column with tier-entry bars, Europe strip on top. Click opens a comp. **Done when** England, Spain, Scotland and Mexico render correctly from stock data.
2. **Competition:** league table (fan view) with zones from `info_slot_*`; "Where the season leads" panel built from advancement + play-off comps; feeds-in panel. Toggle **Compdata view** shows the exact lines grouped by file. Groups/split leagues show one table per group.
3. **Bracket:** KO stages as a TV bracket; "road so far" strip of every round with entry tiers; draws marked; "Redraw" uses the simulator. Without a run a club is in a tie where the files name it, where the season starts with it in the pot place the tie reads (§8), or, marked as such, where it holds a league place today.
4. **Simulate season:** week stepper and timeline with markers; live mini panels; a **"What the dry run caught"** list (§8). Runs fully offline in the engine.
5. **Builder:** block palette (Entry from league, Entry fixed clubs, League table, Groups, Knockout round, Two-leg tie, Draw/pots, Exit promotion, Exit continental); wires = advancement; inspector (clubs, legs, tiebreakers, zones); a "writes on export" counter. The board must **live-rebuild with animation** as settings change. That's the "see it being built" feel Samer asked for.
6. **Import** (M5; not on the design canvas, Claude's layout): the world database (§9) set against the game. Countries on the left; a country's competitions; the open one with its clubs, each with the club of the game it is, might be, or is not; the **game budget**; and, for a league, what importing it into the Builder makes.
Also keep the prototype's **stage-column board** (stages as columns, groups as cards, animated edges) as the "Structure" sub-view of Competition.

How M3 built the Builder and the export (Claude's design; change it if it is not what Samer wants):
- **Format-first.** You pick a format (a template of §6), set it up in the inspector, and the board is drawn from the compdata the engine builds from it; it moves as settings change.
- **From blocks** (M3 gaps) is the format that is put together by hand. Blocks come from a palette by a click or by dragging them onto the board; a wire is pulled from the dot on a block to another block; a stage is dragged sideways to move it; a block or a wire is picked to change it, and Delete takes it out. Its board is drawn from the design itself, so it is on screen while unfinished, with what is missing written on each block. Rules it keeps, all from stock (§4.8): tables in leagues and groups in cups; entries go into a table or a pot; a wire takes a run of a block's clubs (a table's places; a round's winners, then its losers; groups rank by rank) into the next free places of its target; a knockout round pairs first against last, first half against second, or as they come. **Not offered:** an exit to a continental competition (§12 item 5), clubs taken from another competition's table (the play-off formats do that), fixed clubs straight into groups.
- **Apertura / Clausura** (M3 gaps) is one design that makes two competitions. It needs a league that has no competition of its own (§4.8).
- **A country is built from the World screen** (M3 gaps): a nation that is only in the database gets a Build panel (code, which existing nation it is made like, season start, weather). It is built before the competitions, so the Builder can put a league under it.
- **The board fits its place:** it is drawn smaller when it is too wide, down to half size, and "Use the whole window" folds the side panels away. A wire that skips a stage dips under the blocks in its way.
- **A project is the stock data plus a list of designs** (`apps/desktop/src/project/`). Every screen shows the working model (stock + designs, already renumbered and validated), so a designed competition has a pyramid place, tables, a bracket and a Structure board. The project lives in the app's own storage until it is exported.
- **Export to FET** writes into a new folder `exports/compforge-<yyyymmdd>-<hhmmss>/`, and the files in it are sorted (**Samer, 4 Dec 2026: "sort the exports into compdata and squadfiles"**): the 11 compdata files in its `compdata/` folder, the database tables the project changed in its `squadfiles/` folder, each under the name FET exported it with. `strings_to_add.txt` (§4.9) and `project.json` stay at the top of the export's folder. It never overwrites a file and never writes inside `reference/`. `compforge export <that project.json> <out> --accept-warnings` builds the same files again, in the same two folders. When the project writes a league (§4B), `leagues.txt` and `leagueteamlinks.txt` go out, for import in FET. When it makes clubs, the other tables a club has rows in go out too: 12 tables in all, about 13 MB, of which `players.txt` is 9 MB. A project that changes no table gets no `squadfiles/` folder. Opening the Export panel plays the dry run of what would be written (§8); what it finds is listed above the button, which then reads "Export anyway".
  - **What is Samer's and what is Claude's:** the two folders and their names are his words. That they are inside each export's folder, and that the names to add and the project file stay at its top, was Claude's choice. **CONFIRMED (Samer, 4 Dec 2026):** shown the layout in the chat, he said it is the sorting he wanted ("Yes, that's it"; §12).
  - **How it is built:** the engine names the two folders (`EXPORT_DIRS`, `exportCompdataFile`, `exportTableFile` in `packages/engine/src/export.ts`); the app's plan (`planExport`) and the command line use them. The app's two writers, the dev server (`apps/desktop/dev/reference-data.ts`) and the desktop window (`src-tauri/src/lib.rs`), take a file at the top of the export's folder or in one of the two folders, one folder deep, and nowhere else. Each of them spells the two names out for itself, and a test holds all three together. The command line refuses to write into the folder it reads from, also when that folder would be one of the export's two.
  - **A running dev server and its own code (seen 4 Dec 2026, on Samer's open window):** a change to `apps/desktop/dev/*.ts` reaches the running server within seconds, with no word on screen. It did not while the file imported a name the engine had only just gained: the server went on with its old code. Claude's reading of why, with the server's log not read: Node keeps the engine the server started with, so the restart fails until CompForge is closed and opened again. That is why the dev server spells the two folder names out.
  - **Checked (4 Dec 2026):** by tests; by an export from the running app in a browser pane (the Egypt project of §4B: 11 files in `compdata/`, 12 in `squadfiles/`, two at the top); and the command line built the same 24 files in the same places, byte for byte, from that export's `project.json`. Samer's own export of that day (`exports/compforge-20261204-132057/`, 25 files in one folder) was sorted by moving its files into the two folders: no byte changed, and the command line builds the same 24 files from its `project.json`. **The desktop window's Rust code was changed too and has not been compiled: this PC has no Rust.** Not tried: importing from the two folders in FET.
- **A league the database does not have** (after the M3 gaps; Samer: CompForge writes it): a design that is played in one (a league, a split league, an Apertura/Clausura, a league from blocks) gets a panel under its settings: which league its row is made like, its level, its name in FET's table, and its clubs. Clubs are found by name, or the clubs of a league are taken in one go; the panel says where each comes from. Claude's defaults: made like a league of its own country (for a new country, like the top league of the country it was made like), level 1 or one below the league above, named as stock names its leagues. Every screen reads the database with these leagues in it, so a new league has its pyramid place and a table with its clubs.
- New asset ids are handed out from **9002** (9001 stays reserved, §4.9); new pre-season tournaments from C90012.

How M5 built the Import screen and the import (Claude's design; change it if it is not what Samer wants). Code: `apps/desktop/src/model/import.ts`, `src/project/import.ts`, `src/ui/Import.tsx`, `dev/world-data.ts`.
- **Address:** `#/import`, `#/import/EG`, `#/import/EG/<competition id>`. Without a competition the country's first one is open, which is its top league.
- **A country says where it stands in the game:** in the compdata tree (stock, or built in this project), only in the database ("build it", with a link to the World screen's Build panel), or not in the game at all.
- **Every club has one of three answers:** in the game (the matcher is sure, or Samer said so), to review (the clubs it might be are listed with why, and a club can be found by name), not in the game. A row unfolds to say which club it is, that it is not in the game, or to take that back. Only a decision is written to `world.db`; reading the file writes nothing.
- **Game budget.** One limit is known (§12 item 1): 64 clubs in a league. The open league is a meter against it. Leagues, teams, competitions and compobj objects are counted (stock + what the project adds) and say "limit not known"; each becomes a meter by itself when `limits.json` gets a number.
- **Import a league** makes a league design (the `league` template, §6) under the country, played in a league of its own that CompForge writes with `addLeague` (§4B). The panel says first what it would make. Only what is known goes in:
  - **Clubs that are in the game go into the league; every other club is flagged, never invented.** The table keeps the source's number of places, so the validator holds the export until every place has a club, one of the game or one CompForge makes (`league.clubs`, `league.empty`). The Builder lists the flagged clubs on the design ("From the world database"). Clubs the game does not have are made on the same screen, each like a club of the game (§4B).
  - A club that goes in leaves the league it is in now (§4B: a club has one row). The panel says how many leave which league.
  - **Last season:** the first places of the newest finished season's final table go to initteams, a club that is not in the game as `-1`, one row for every place the league keeps (§4.7). A season that was split is read group after group, the championship group first (§9), and the panel says so. A season whose tables give no one order (two zones side by side) is not read, so all its kept places start empty.
  - **No place goes up or down.** That takes a league above or below in the game that gives or takes as many clubs (§4.8), so it is left to the Builder. The panel shows what the source says.
  - Taken without the source saying so, and said on the panel: each pair meets twice; level 1 when the source gives no tier.
  - **Asset id 9001 goes to the men's first tier of Egypt (nation 111) and to nothing else** (§4.9). Everything else gets the next free id from 9002.
- **Not imported, with the reason on the panel:** anything that is not a league; a women's league (the template writes a men's league); a league of a country that is not in the tree yet; fewer than 2 or more than 64 clubs; **a league at a tier the game already has in that country** (changing the clubs of a stock league is not built).
- **A league that is already in the project** links to its design. When a club is decided later, "Bring it up to date" changes the design's clubs and last season by exactly what changed in the world database; a club put in by hand, the format and the name stay. The panel lists what would change, sentence by sentence (4 Dec 2026): how many clubs are in the game now, another season or club count in the file, last season's first places, and how many made clubs have another place of last season in the file. A made club gets that place and keeps its ids, players, names and rival (§4B).
- **Clubs that are not in the game** (4 Dec 2026; the rules are in §4B): a league that is in the project has a panel under the import panel.
  - It lists every club that is not in the game with its place in the table, the club of the game it would be made like (a choice of the like-league's clubs, strongest first) and what the source gives for it: the players on its squad list, colours, founding year.
  - "Make these N clubs" makes them. The squads of the game (about 12 MB) are read first when they are not in memory yet; a project that makes clubs reads them when the app starts.
  - A club that still has to be reviewed can be made once it is said that it is not in the game.
  - What was made is listed with its team id, its like-club, its rival, its players and what is not as the source has it. "Take it out" and "Take them all out" undo it.
  - A made club unfolds to its rival and its place of last season. The rival is a choice of the clubs of its league; the first line of the choice is what it has while nobody picks, with who says so (§4B).
  - A made club the source has no place of last season for also has a choice of the clubs that have left the league, to take the place of one (§4B). While the league is not up to date, a made club says what the file has for it and what the project has.
  - A made club counts in its league (the Builder's league form and its "From the world database" note say so), is not flagged any more, takes its kept place of last season when the source's final table has it, and stays made whatever is said about it afterwards.
  - The export is held while a made club cannot be written into the tables.
- **Not done yet:** a split league or an Apertura/Clausura from the source (it is imported as one table), cups, women's leagues, promotion and relegation across imported tiers, the Tauri window.
How KNOCKOUT.md is in the app (4 Dec 2026). The paper is Samer's (stock templates only; its §7 lists what the Builder, the Bracket and the simulator do). The layout and the words on screen are Claude's; change them if they are not what Samer wants.
- **Builder, "Groups, then knockout": a choice "Into the knockout"** with the ways stock has and no other: "Top two, crossed over", "Top two, groups in pairs", "Top two, then a draw", "Top two and the best third-placed". The numbers of groups on offer are the way's own (2, 4, 8, 16; or 6 and 12). Changing the way takes its nearest number of groups and deals the clubs out again. Under the form: what happens after the groups, in words, and "Copied from" with a link to the bracket of the stock competition. So a format that matches no stock competition cannot be asked for in the Builder; when the files hold one anyway, the validator says `ko.no-stock-format` (§5).
- **Builder, "Play it 200 times":** under the board of every built design that has a group stage. It plays that competition 200 times in the dry run (§8) and says in sentences how often two clubs of one group met again straight after the groups and whether a place ever stayed empty, with a link to the first such run on the Bracket screen. The report goes when the design changes.
- **Builder, "From blocks":** out of a group stage a board makes a fixed bracket and nothing else. A round that pairs two clubs of one group is refused (first half against second, straight after the groups, is every winner against its own runner-up); so is a draw out of a pot that holds the clubs of several groups (stock's one such draw is a way of the format above), and a pot that is not drawn and holds the clubs of several groups (stock only has that where the pot ranks them). The rule is the paper's ("track who played who"); how a board recognises it is Claude's.
- **Bracket, "Out:"** on the card of the round they miss: the clubs that are out without losing a tie, as "5th – 6th of the 6 clubs placed 3rd in their groups" (the EURO; the World Cup: 9th – 12th of the 12). With a dry run on the bracket the clubs are named first. `BracketRound.out`, `BracketRun.out`.
- **Simulate season:** a rematch is in the list of notes, and "No two clubs of one group met again straight after the groups" is a tick when a competition with a group stage was played and there was none.
- **Checked (4 Dec 2026):** by tests, and by Claude in a browser pane on the running app: a copy of the EURO made in the Builder from the Championship's 24 clubs, played 200 times, then its bracket and the Simulate season screen. Samer was shown it in the chat (what the app does now, the counts of the 200 runs, what is not built, two screenshots) and said it is what he wanted from the paper ("Yes, that's it"; §12). He has not said that he tried it in his own window.

## 8. Season simulator (engine)

Approximate, not FC's real engine. Say so in the UI. Fill groups via tasks, play fixtures with ratings-weighted random results (seeded RNG for repeatable runs), apply advancement, draws, play-offs and end-of-season tasks, then roll into next season. Checks to report: every comp finished; every slot filled exactly once; no club in two places at once; tier sizes stay balanced after promo/releg; cup winner/Europe fallbacks; fixture clashes on the same day for one club. Two seasons in a row must also pass.

How M4 built it (Claude's design; change it if it is not what Samer wants). Code: `packages/engine/src/simulate/`, screen: `apps/desktop/src/ui/Simulate.tsx`.
- **A season is played in the order the files describe.** The season-start tasks seat clubs; a group that has all its clubs is played (a pot hands its clubs on, a table plays a round robin, a tie its one or two games); advancement moves clubs on by place or by draw; the season-end tasks write the final tables (`UpdateTable`) and the league order; the promotion and relegation places move clubs between leagues. The second season starts from what the first one left. A competition is played whole or not at all.
- **It makes up no rule of the game (§0.1).** Where a rule is not known the competition is left out and the season says why, as a sentence and as a word (`SimComp.why`): coefficient ranks (item 5), the MLS conferences (item 7), a table without `num_games` (item 16), several groups that read one table and a club named twice where the rule gives nobody (item 6), tasks nobody has read yet. Pre-season tournaments and friendlies are left to the game, which picks who plays.
- **No stand-ins any more.** M4 had two switches for rules that were not known: pot places by table order, and the next club for a double winner. Samer's answers of 30 Nov 2026 made both of them rules (§4.5), so the switches, `--stand-ins` and `&standins=` are gone. The first is as the stand-in had it. The second is not: the cup's runner-up comes in, where the stand-in took the next club of the table that named the club twice. A place that goes to another club this way is reported as a note (`fallback`).
- **What it reads its own way** is listed in `SIM_NOTES` and shown on the screen: results are random numbers tilted by `overallrating`; a fixture list is a plain round robin; when a later season starts, a league's table order is the final table of the season before (item 20; the first season is seated by `currenttableposition`, which is confirmed); the best-placed club of a backup league is the next of last season's final table; over two legs the first leg is round 1 (item 22; Samer is not sure); settings are taken from the object or what it sits in (points for a win, tie-breakers, end rules); `advance_standingskeep` carries the whole record and `advance_pointskeep` the points; no away-goals rule; draws are plain random.
- **Promotion and relegation (CONFIRMED, Samer, 30 Nov 2026):** a club in an `info_slot_promo` place goes to its competition's `info_league_promo` league, one in an `info_slot_releg` place to `info_league_releg`. Stock agrees with it: over two seasons every league keeps its size, with 44 and 48 clubs changing league.
- **What the dry run reports:** a place nobody fills or two things fill, more clubs than places, a club in a group twice, advancement that takes a place a group does not have, a competition that cannot be played to the end, a league that changes size, a round with no line or too few rounds or lines in schedule.txt, a round played before its clubs are known. As notes only (Samer): a club with two games on one day, and a place that went to another club. Stock gives no error and no warning. Its notes: FA Cup rounds on League One, League Two and Championship days (§4.6), the double winners (Bayern and Lombardia FC in 2026/27, from stock's own tables; whoever wins both in the dry run after that), and one competition that carries a setting the simulator does not apply.
- **The dry run in front of an export (Samer, 30 Nov 2026: "warn, then let me export").** `compforge export` plays two seasons of what it is about to write. A problem or a warning of the dry run holds the export the way a validator warning does (exit 3, nothing written) until `--accept-warnings`; it never refuses one, because the simulator is approximate. Notes do not hold it. Without the database the dry run is skipped and the export says so. In the app, opening the Export to FET panel plays run 1 (the run the Simulate season screen opens on); the panel lists the first three findings with a link to the rest, and the button reads "Export anyway". Checked on a design the validator passes: a second league competition for the Championship's clubs, with promotion and relegation of its own, gives 7 problems (the Championship would have 22 clubs next season).
- **Calendar:** a game goes on the first line of its round that has room, and on another line of the round when one of its clubs already plays that day.
- **The screen** (§7.4): the engine plays both seasons once and the screen looks into the result, so a week of a run is an address (`#/simulate?season=2&week=14&seed=7&scope=UEFA/SCOT`). The weeks are those of the country on screen. The panels show its tables as they stood at the end of the week, where each cup is, the week's games, and who goes up and down. Below: what the dry run caught, with a tick for every check that found nothing and the notes after them; what was left out, grouped by why.
- **Command line:** `compforge simulate <project> [--seed n] [--seasons n] [--all] [--json]` plays what an export would write and exits 1 when the dry run finds a problem.
- **Redraw on the Bracket screen** (§7.3): `#/bracket/<competition>?run=3` draws the first season of dry run 3 onto the bracket. Every tie then shows the two clubs the simulator had in it, their goals over the tie (the kicks of a shoot-out in brackets) and the winner. "Draw and play it" is run 1, "Redraw" the next run, "Clear the run" takes it off again. It is the same run as on the Simulate season screen for that seed. A competition the simulator left out says why. Without `run` the bracket shows the structure only, as before.
- **One seating for the dry run and the screens** (`simulate/seating.ts`, `seatSeasonStart`): the season-start tasks are applied in one place, with where every club came from (a league's table place, a place of last season's table, or in for a club that was named twice). The simulator plays from it, and `apps/desktop/src/model/members.ts` names clubs from it, so the Competition and Bracket screens show the same clubs the dry run starts with. A task whose rule is not known closes its group and stops its competition there; the screens then describe that group fill by fill, as before, and seat nobody. Moving the tasks out of the simulator changed no result: the two stock seasons are the same game for game.
- **What the screens name without a run (2 Dec 2026):** a tie that reads a place of a pot shows the club the tasks seated there, when the pot hands its clubs on as they were seated (`potOrder`: not drawn, not ranked by a `standings_sort` list or an earlier stage). The Scottish Cup has Celtic v Falkirk in round 1 and St. Mirren waiting in the quarter-finals, each with its place ("5th of Scottish Prem as the season starts"); the Supercopa has its four clubs in the semi-finals; the German Supercup has the cup's runner-up in for Bayern, with a line that says why. These clubs are firm, not "holds the place today": the pot is seated when the season starts. A test checks every club a screen names as certain, anywhere in stock, against where the dry run has it. The World screen lists no clubs of a cup, so nothing changed there.
- **Not done yet:** Europe (item 5).
From a group stage into a knockout (4 Dec 2026; KNOCKOUT.md, Samer's paper). The rules are his; how the dry run does it is Claude's.
- **A draw that has to keep the clubs of one group apart does** (`advance_maxteamsgroup 1` with `advance_maxteamsstageref`): the draw is made again until no tie has two, so every draw that keeps them apart is as likely as any other. How the game itself makes such a draw is not known (`SIM_NOTES`). When no draw can keep them apart, the dry run says so as a warning (`draw.same-group`), which holds an export like any other warning of the dry run. `advance_maxteamsassoc` is not applied.
- **Two clubs of one group that meet again straight after the groups are a note** (`rematch`), as the paper's decision says ("Show it as [I] info, not a warning"; its §5a still says warning). A note does not hold an export.
- **One format, played 200 times** (the paper's §7; `checkFormat`): the one competition and the competitions its clubs come out of, 200 runs with seeds 1 to 200, each from the files as they are, in the first year the competition is due. For a competition of the first season, the run with seed n is the first season of dry run n, so the Bracket screen can show it. It counts the runs with a rematch, the runs in which a place stayed empty or it could not be played to the end, the runs in which a protected draw failed, and the runs with anything else to fix. What is Claude's: that only the one competition is played (a whole season 200 times takes minutes), and all of the above about which year and which seeds.
- **Command line:** `compforge simulate <project> --format <competition path> [--runs n] [--seed n] [--json]`, the path as in the app's address (`UEFA/ENGL/C203`, `C1991`). It exits 1 when a run found something to fix that is not a note, and 0 otherwise, also when the dry run cannot play the competition.
- **What it found on stock (seeds 1 to 200):** the Swedish cup, C2136 and the EFL Trophy never have a rematch and never an empty place. The World Cup (played as 2030/31) has a rematch in 88 of the 200 runs (44%), 121 ties in all, with `advance_2026_wc_third_place_setup` not applied, so the game may pair differently there. The dry run cannot play the EURO (§12 item 6: its four pots each read the qualifiers' table) or the AFC Champions League (nobody has read its `FillFromLeagueMaxFromCountry` task yet). In two whole seasons of stock there is no rematch and no draw that fails.
- **What it found on copies made in the Builder:** `crossed`, `paired` and `draw`: never a rematch. A copy of the EURO (6 groups of 4 from the Championship): a rematch in 111 and in 114 of 200 runs in two trials (56%, 57%); a copy of the World Cup (12 groups of 4 from the Championship and League One): 104 of 200 (52%). No place stayed empty anywhere.
- **So by the files as the dry run reads them a rematch is not rare.** The paper calls it rare. Four ties of the EURO's round of 16 each take a third-placed club by rank, and that club is about as likely to come from any of the six groups: one run in two has at least one such tie (179 of 360 orders, if every order is as likely). Whether the game does anything about it is the paper's own open test (§12 item 28). Nothing waits for it: the paper accepts the rematch.
- **Checked on the project's own stock (29 Nov 2026):** M4 was first written against an older export (2 Nov 2026: 1,926 objects), because a fresh clone has no game files. Once `reference/` was complete again and matched the checksum manifest, the whole suite passed as it stood, the M4 tests included. The simulator's stock tests work their figures out from whatever is loaded, so a title update that moves a count does not turn them red. Stock then, without stand-ins: 63 of the 104 competitions were played in 2026/27, 61 in 2027/28.
- **After Samer's answers (1 Dec 2026):** 77 of the 104 are played in each of the two seasons, 24 are left out and 3 are not due (the World Cup and the EURO in both; the women's cup C2136 in 2026/27, the EURO qualifiers in 2027/28). The 24: 13 that the game fills itself (pre-season tournaments, friendlies), 5 with a task nobody has read, 3 tables without `num_games`, 2 by coefficient rank, and MLS.

## 9. Transfermarkt scraper (Python, `tools/scraper`)

Goal: **all of Transfermarkt** into `data/world.db`. That's countries, competitions (tier, format, number of teams, promo/releg counts, cup entry rounds), clubs (name, short name, colours, stadium, country, TM id), and optionally squads. **The game will not hold all of it.** The app shows a **"game budget" meter** and Samer picks which leagues get imported.
- Polite crawling: on-disk cache, resumable, rate-limited with backoff, a clear user agent. No parallel hammering. Respect robots.txt and the site's terms. If a page blocks, stop and report; don't escalate evasion without asking Samer.
- Schema: `countries, competitions, seasons, clubs, club_competition(season), formats(json)`, plus `fc_team_map(tm_club_id → fc_team_id | NULL)`.
- Mapping to FC: compdata only references **team ids**. Existing FC clubs are matched by name/city to `teams` (manual review for fuzzy matches). Clubs that don't exist are **created through FET's database tables** (§4B, CONFIRMED).
- The scraper also stores each league's **last-season final table** (feeds `initteams.txt`, §4.7) and kit colours (feeds §10).

How M5 built it so far (Claude's design; change it if it is not what Samer wants). Code: `tools/scraper/`, `packages/engine/src/worlddb/`.
- **The source is Wikipedia + Wikidata (CONFIRMED, Samer, 3 Dec 2026).** He approves a source before a scraping script is written. What was found that day:
  - **Transfermarkt:** its robots.txt and terms could not be read. The fetch tool Claude has is not allowed to open the site (nor the Internet Archive's copy), and nothing was tried to get around that.
  - **Wikipedia / Wikidata:** read. Wikidata's data is public domain (CC0), Wikipedia's text is CC BY-SA. Wikimedia's Robot policy (as edited 16 March 2026) asks a program to honor every line of robots.txt, to say who it is in its User-Agent, to ask for gzip, and to wait as long as a 429 says (`Retry-After`). Dumps exist for big jobs.
  - **What robots.txt leaves open to a program:** article pages (`en.wikipedia.org/wiki/<Article>`, with no query) and Wikidata's entity files (`www.wikidata.org/wiki/Special:EntityData/<Q…>.json`). Closed: `/w/` and `/api/` (the Action API, the REST API, raw wikitext) and, on query.wikidata.org, `/sparql`. So a crawl reads article pages and nothing else. Entity files are open to it too and are not read yet: an article page carries the id of its Wikidata item.
  - **Who the scraper says it is (CONFIRMED, Samer, 3 Dec 2026): a generic name with no contact,** `football-data-reader/0.1 (personal use; one request at a time)`. Wikimedia asks for a way to reach whoever runs a program. If it refuses this one, the crawl stops and Samer is asked again.
- **`world.db` does not know where its data came from.** A country is its ISO code (`EG`; `GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`). A competition or a club is `<source>:<its id there>`, so two sources never collide and the source can change. A season is the year it starts in. The tables are §9's, plus `standings` (a season's tables, place by place), `season_state` (is the table final) and `fc_team_candidates` (the review list). They are defined once, in `tools/scraper/compforge_scraper/schema.sql`.
- **Everything enters as a bundle:** one JSON file about a part of the real world (`"format": "compforge-world/1"`). A crawl writes bundles; Samer can write one by hand. Loading is all or nothing, and loading the same bundle twice changes nothing. So `world.db` can be deleted and built again with no network, from the bundles or from the pages in the cache (`crawl --offline`). The one thing a rebuild does not bring back is what was decided by hand about a club.
- **Matching (`matchWorld`, pure).** A club is taken as in the game by itself (`auto`) only when its name and something else agree: its country, its city, the year it was founded. What only looks alike goes on a review list (`review`); nothing alike is `none`. Samer's own word (`confirmed`, `rejected`) is never changed by a run. Only `auto` and `confirmed` count as "in the game".
- **Who writes what:** the scraper writes the real world; `compforge world match` and the app write `fc_team_map` and `fc_team_candidates`; nothing else. The app makes no network call (§2): its dev server reads the file (`GET /__world`, which looks every club up in memory and writes nothing) and writes a decision (`POST /__world/decide`).
- **Tests use made-up clubs or the game's own clubs under their own names.** No page of any website is in the repo.
- **The crawl** (`fetch.py`, `wikipedia.py`, `crawl.py`; `npm run scraper -- crawl EG`):
  - **A seed** (`tools/scraper/seeds/EG.json`) names a country and the Wikipedia articles of its leagues. From a league's page the crawl goes to the season that is on, to the one before it when the current one is not over, and to the page of every club those name. It asks for nothing else.
  - **`fetch.py` is the one module that reaches the network.** One request at a time, 3 seconds after the answer to the one before. It reads robots.txt first and obeys it, asks only https addresses of the hosts a crawl names and never one with a query, and sends two headers: who it is and `Accept-Encoding: gzip`. A 429 or 5xx is waited out as long as `Retry-After` says (three tries, then it stops). A refusal (403 and the like) stops the crawl with nothing loaded and is reported with what the site sent; nothing is worked around. Every page is kept in `data/cache/` with a line per request in `requests.jsonl`, so a crawl that stopped goes on where it was and a second run asks for nothing.
  - **What is read:** a league's name, level and current season; a season's list of clubs with where each plays, its league tables place by place, its champions and who went down; a club's full name, short name, founding year, ground and the colours of its home kit as the page draws it.
  - **A club is its Wikidata item** (`wikipedia:Q223566` is Al Ahly). An article with no item is known by its title (`title:...`), a club with no article by its name (`name:...`); such an id changes when the wiki gets an article or an item. Two links that lead to one article are one club. Two articles are two clubs: nothing is merged.
  - **A season is over** when its page names the champions and its dates do not say it is still on. The champions alone are not enough: a page names them the day the title is won.
  - **It makes nothing up.** A table whose places cannot be read one by one is left out. What does not add up is printed ("look at this: ..."). `city` is the location the season's page gives, which can be a district (Al Ahly: "Gezira"). The colours are the blocks of the kit drawing, so a striped shirt gives the colour under the stripes. How often each pair meets is worked out from a final table.
- **The final order of a season (`finalOrder`, engine; 4 Dec 2026).** One table is the order as it is. **A season that was split is read group after group: the championship group's places first, then the relegation group's (CONFIRMED, Samer, 4 Dec 2026;** he was asked about Egypt's 2025/26 and also offered the regular season's table and leaving the places empty). How such a season is recognised is Claude's: one table every club is in, and at least two more tables that divide its clubs between them, each a run of that table (the top group has its first clubs). More than two groups are read the same way. Anything else has no one order and nothing is made up for it: two zones side by side, two groups with no table of the whole season, a group only some of the clubs play in, groups that are not runs of the table, a club or a place named twice. It feeds the kept places of an imported league (§7) and a made club's place of last season (§4B). The scraper and `world.db` are unchanged: the three tables are kept as the source has them.
- **Egypt, read on 3 Dec 2026** (the files say 4 Dec: they keep UTC). 31 requests in ten minutes, every one answered, so the generic name was accepted. In `world.db`: the Egyptian Premier League (tier 1) with two seasons and 26 clubs.
  - 2026/27 is on: 20 clubs, a table after 8 games.
  - 2025/26 is over, and it was a split season: a regular season of 21 clubs that met once, then a championship group of 7 and a relegation group of 14. So it has three tables ("Regular season", "Championship play-offs", "Relegation play-offs"). Read group after group (above), its final order is Zamalek, Pyramids, Al Ahly, Ceramica Cleopatra, Al Masry, ENPPI, Smouha, then the relegation group from Wadi Degla (8th) to Ismaily (21st).
  - Four clubs that look like two: ENPPI and El Sharkia Enppi, Petrojet and Montakhab El Suez Petrojet. The wiki has the second of each pair as a new club, made in 2026 out of the football sides of two clubs, with an article and an item of its own. They are four clubs in `world.db`.
  - **None of the 26 is in the game** (`compforge world match`), as §4B says. Imported, the league is asset id 9001 with 20 places and no club, and the validator holds the export.
- **Squads (3 Dec 2026):** the crawl also reads the first-team list under a club page's "Current squad" heading (name, number, position, country; no player's page is asked for; loans and youth teams are not the squad). `world.db` keeps it in `squad_players` (schema version 2; an older file gets the table when the scraper next opens it, and an app that was started before must be closed and opened again to read it). 17 of Egypt's 20 clubs have a list.
- **Not done yet:** cups; the tiers below the top one and other countries (each needs a seed); Wikidata's entity files. Clubs that are not in the game are made in the app (§4B).

## 10. Kit maker (Python, `tools/kits`, build last)

**Sample set (CONFIRMED, in `reference/kits/`):** Egypt national team (`teamid 111130`) **away** kit. File names are `<part>_<teamid>_<kittype>_<year>_<map>.png`, where kittype is 0/1/2 = home/away/GK and `year` matches `teamkits.year` (0 here). The DB row for it (`teamkitid 4667`, `teamcolorprim 221,221,221`) matches the texture's base colour, so the **texture and the `teamkits` row must agree**.

| part | map | size / mode | what it is |
|---|---|---|---|
| `jersey` | `color` | **2048×2048 RGB** | the design itself: UV layout with torso front/back, both sleeves, collar, side panels, hem label (FC logo) |
| `jersey` | `normal` | 1024×1024 RGBA | seams/stitching normal map (design-independent) |
| `jersey` | `coeff` | 1024×1024 RGB | material/region coefficients; the dark-red blocks mark sleeve/panel regions (exact channel meaning INFERRED) |
| `jersey` | `taa` | 1024×1024 RGBA | near-white with alpha 0–4. Purpose unknown; **copy it unchanged** |
| `crest` | `color` / `normal` / `coeff` | 256² RGBA / 256² / 128² | chest badge (here the Egypt flag) with alpha |
| `brand_jersey` | `color` / `normal` / `coeff` | 256² RGBA / 256² / 128² | kit-maker logo |
| `weave_jersey` | `coeff_array_000–003`, `normal_array_000–003` | 128² RGBA tiles | fabric weave layers (design-independent) |

Generator plan:
1. **Region map once:** build a UV mask of the jersey regions (torso, sleeves, cuffs, collar, side panels, hem) from the stock `normal`/`coeff` seams. Samer approves it by eye.
2. **Per kit:** paint `jersey_color` at 2048² from a pattern (plain, stripes, hoops, halves, sash, chevron, sleeves/panels in a second colour) + club colours from `world.db`. Reuse the stock `normal`, `coeff`, `taa` and weave files unchanged, and the crest + brand logo that Samer supplies.
3. Write the matching `teamkits` row (clone the template kit's row, set colours, `teamtechid`, `teamkittypetechid`, `year`).
4. Preview in the app as a flat UV view plus a simple shirt mock. Batch everything, then let Samer touch up the big clubs by hand.

Still open (§12): whether shorts/socks have their own texture sets, whether FET imports PNG directly or needs DDS, and which `jerseytemplateindex`/`renderingmaterialtype` a generated kit should use. Personal use only.

## 11. Milestones

- **M0** Port engine to TS + golden test + validator + CLI.
- **M1** App shell + World + Competition (read-only, stock data).
- **M2** Bracket + Structure board + Compdata view.
- **M3** Builder + templates + export (validator-gated).
- **M4** Simulator + dry-run checks.
- **M5** Scraper → world.db + game-budget picker → "import a league" flow into Builder.
- **M6** Kit maker.
Each milestone ends with: tests green, golden test green, a short summary for Samer, and one screenshot.

## 12. Questions log

**Answered by Samer (now CONFIRMED above):**
- advancement position 0 = random draw from the pot (§4.4)
- initteams = previous season standings, index 0 = champion (§4.7)
- weather = dry / rain / snow / unknown, then sunset and dark-night times (§4.7; field count still differs, see open item 2)
- activeteams = max 64 teams in a league (§4.7, §5)
- competition names are in the language DB, sometimes inaccurate (§4.9)
- new nations: copy what existing nations have (§4.10)
- new clubs are created through FET's DB tables (§4B)
- stack: your call (§2)

- schedule day 0: PL starts Sun 23 Aug 2026 → day 0 = Sun 28 Dec 2025 (§4.6)
- team ids for new clubs: largest free block, use 20000+ (§4B)
- new strings go into LanguageStrings2, formatted exactly like the existing rows (§4.9)
- kit slots 0 home / 1 away / 2 GK; sample kit set received (§10)
- string hashes come from FET (test row: Egyptian Premier League → 1126293094); we never compute them (§4.9)

- knockout ties: position 1 = winner, position 2 = loser (§4.4)
- objectives.txt = what the board asks of a team by table place; targets, not qualification rules (§4.7)
- a stage's `info_slot_*` rows can go to its groups (§4.2)
- `FillFromCompTable` and `FillFromCompTableBackupLeague` read the first n teams of the competition's initteams rows (§4.5, §4.7)
- `info_uecl_cup_slot` = "the one that goes to UECL"; its value is a count, not a table position (§4.2)

- new leagues: CompForge writes the `leagues` and `leagueteamlinks` rows itself (§4B)
- a nation's four-letter code: the game reads it, and it is a label; EGYP for Egypt (§4.10)
- the two slots of a tie: "look at the World Cup". Slot 1 is the first-named, home side of a one-game tie (§4.4)

Asked in the app on 30 Nov 2026, each with choices to pick from (the words in quotes are the choice he picked):
- the dry run in front of an export: "Warn, then let me export" (§8; was item 17)
- can FET import a whole table from its text export: "Yes, whole tables" (§4B; was item 11)
- a moved club's old table place, points, form and last-season cells: "Leave them as they are" (§4B; was item 9)
- a shortcut to start the app: "Yes, on the Desktop" (§3)
- a two-leg tie, who is at home in the first leg: "The club in slot 2" (§4.4; was item 14)
- promotion and relegation by the `info_slot_promo` / `info_slot_releg` places, to `info_league_promo` / `info_league_releg`: "Yes, that's it" (§8; was item 15)
- pot places after `FillFromLeague`: "By league table order" (§4.5; was item 8)
- weather sunset and dark times in UTC: "Yes, UTC" (§4.10; was item 12)
- a double winner in a super cup: "The cup's runner-up" (§4.5; part of item 6)
- a club with two games on one day: "As a note" (§8; was item 19)
- should the simulator make up fixture lists for tables with no `num_games`: "No, leave them out" (§4.5; item 16 stays open)
- `schedule_year_start` / `schedule_year_offset` = first year / years between editions: "Yes" (§4.6; was item 18)
- a pot smaller than its league: "The top of the table" (§4.5; was item 8)
- the Supercopa when a Copa finalist is also in LaLiga's top two: "LaLiga's next club" (§4.5; part of item 6)

Asked in the app on 2 Dec 2026, the same way (three questions the answers above had raised):
- which table a pot is seated by when a season starts: "The table as it stands" (§4.5; was item 20)
- the Supercopa with Barcelona winning the Copa and LaLiga, who Barcelona meet in the semi-final: "Atletico", so the club that comes in takes the next free place (§4.5; was item 21)
- which game is the first leg where round 1 is on the later day: "Not sure" (§4.4; item 22 stays open)

Asked in the app on 3 Dec 2026, the same way:
- the source for the scraper: "Wikipedia + Wikidata" (§9; was item 23)
- what the scraper may say about who is asking (Wikimedia asks for a way to reach whoever runs a program): "Generic name, no contact" (§9)
- does the game need an initteams row for every place a league keeps: "No, it works without" (§4.7; was item 24)
- should the 20 Egyptian clubs be made through FET's tables: "Yes, make them" (§4B)
- the names of a made club's players: "Real names, Wikipedia" (§4B)
- player ids of made clubs: "88151 upward" (§4B)
- `assetid` of a made club: "The like-club's id" (§4B)
- the face of a made player: "A generic face" (§4B)

Asked in the chat on 4 Dec 2026, with two answers to pick from:
- after closing and reopening CompForge, did making the clubs on Import > Egypt work in his own window: "Done, it works" (§4B)
- fix the made clubs' rivals and last-season places next: "Yes, go on" (§4B; items 25 and 26)
- should the two clubs that came out of a merger (El Sharkia Enppi, Montakhab El Suez Petrojet) take ENPPI's (6th) and Petrojet's (12th) places of last season: "Yes, give them" (§4B; part of item 27)
- after a reload, did the two picks work in his own window (El Sharkia Enppi as ENPPI, Montakhab El Suez Petrojet as Petrojet): "Done, it works" (§4B)
- is an export sorted the way he wanted (shown in the chat: `compdata/` and `squadfiles/` inside each export's folder, `strings_to_add.txt` and `project.json` at its top, and a screenshot of the Export panel): "Yes, that's it" (§7). The other choice was "Change it".
- is what was built from the knockout paper what he wanted: "Yes, that's it" (§5 to §8). The other choice was "Change it". Shown in the chat with the question: the four ways in the Builder's "Into the knockout", "Play it 200 times", the Bracket's "Out:", the validator's rules and stock's 7 notes, the blocks' rule; that the dry run has a rematch in about half of its runs where the paper says rare; that the Libertadores pair and the league phase are not built; a list of what is Claude's and not his (how each rule is recognised, which group counts can be resized, how the protected draw is made, the words on screen); and two screenshots. He has not said that he tried it in his own window.

Asked in the app on 4 Dec 2026, with choices to pick from:
- Egypt's 2025/26 ended in a championship group of 7 and a relegation group of 14; which order counts as last season's final table: "Championship group first" (§9; was item 26). The other choices were the regular season's table and leaving the places empty.

Told in the chat on 4 Dec 2026 (an instruction, not an answer):
- "I NEED U TO SORT THE EXPORTS INTO COMPDATA AND SQUADFILES": an export's files go into two folders, `compdata/` and `squadfiles/` (§7). Built the same day. That the two folders are inside each export's folder, and that `strings_to_add.txt` and `project.json` stay at its top, was Claude's choice; asked afterwards, he said it is the sorting he wanted (above).
Pasted into the chat on 4 Dec 2026 (a paper, with no words of his own beside it):
- **KNOCKOUT.md**, "Knockout qualification — how FC 27 gets teams from groups into knockouts. Companion to CLAUDE.md." What it decides is Samer's: **stock templates only** (CompForge copies a way from groups into a knockout that EA ships and never makes one up; when a format matches none, he is asked to pick the nearest); the rematch the EURO's shape allows is accepted and shown as info; a new pot of third-placed clubs gets `advance_pointskeep`; a board never wires a tie between two clubs of one group; its §5c and its three tests are optional and for later.
- That the paper was to be put into effect was Claude's reading of a message that was only the paper. Built the same day: the paper in the repo with what the stock files say about it (KNOCKOUT.md), the templates (§6), the validator's rules (§5), the Builder, the Bracket and the Simulate screen (§7), the dry run and the 200 runs (§8). **CONFIRMED (Samer, 4 Dec 2026):** asked afterwards, he said it is what he wanted from the paper (above, among the answers of that day).

**Still OPEN — ask, don't guess** (an answered item keeps its number, because code and messages point at the numbers):
1. **Hard limits** other than 64 teams per league: unknown. Keep them in `limits.json` (known: `maxTeamsPerLeague: 64`; everything else `null`). When testing hits one, record it and tell Samer.
2. **weather.txt:** order of p2/p3/p5 (Samer's notes list one fewer field than the files have).
3. **Bulk strings:** can FET import a list of new strings at once (and hash them), or must each be added by hand? This decides how `strings_to_add.txt` is delivered (§4.9).
4. **Kits:** shorts/socks textures? PNG vs DDS import? Template/material index for generated kits? Kit slots 3+?
5. **European places on a league table:** where do they come from? Compdata hands them out by country coefficient rank (`FillFromTopCoefficientCountry`), and the rank is in none of the files we have. objectives.txt is not a source (§4.7). Until this is known the app leaves those places uncoloured.
6. **Comp-table fills, the cases beyond "first n"** (§4.5). Answered 30 Nov 2026: a double winner's place goes to the cup's runner-up, and to the backup league's next club when the cup has nobody left. Still open: do several groups of one competition that each ask the same table for n (the four EURO pots) each take the next n? What does `FillFromCompTablePosBackupSameLeague` do? Who comes in when neither table that names the club is a cup's, or the cup has nobody left and its fill names no backup league?
7. **`FillFromLeague` p2** (MLS: `1` and `2`): what decides which clubs go to which conference group (§4.5)? The database keeps a table place per conference (1 to 15 twice) but no column that names the conference.
8. ANSWERED 30 Nov 2026 (**places in a pot that is not drawn**): a league's clubs go in by table order, and a pot that is smaller than its league takes the top of the table (§4.5). What is left of it is item 20.
9. ANSWERED 30 Nov 2026 (**a club that moves to a new league**): only its `leagueid` changes; its other cells are left as they are (§4B). New clubs, and so a league of clubs that are not in the game yet, are M5.
10. **Calendar of a generated competition** (M3): the dates come from a rule of Claude's, not from a real league. One row per round that holds all its games (min = max = the games of the round, the shape stock uses for last rounds: Premier League round 38 is one day with 10 games), on Saturdays at 15:00 across the season (days 230–510 for an August start, 55–307 for a January start), with Wednesdays at 19:45 added only when there are more rounds than Saturdays. A cup's final is on the last Saturday of the season and each earlier round four weeks before the next (closer when they do not fit); a play-off starts in the midweek after its league's last round; a super cup is the last Sunday before its source competitions start. Added with the M3 gaps: an Apertura or Clausura counts its title rounds back from the last Sunday of its window (windows read off Liga MX and Argentina), one game every Sunday and Thursday, with the table's rounds on the Saturdays before; a competition from blocks puts every round of every stage, in stage order, on Saturdays across the season. Good enough until the scraper brings real calendars, or should it copy the weekdays of a chosen stock league?
11. ANSWERED 30 Nov 2026 (**importing the tables**): FET takes a whole table back from the text form it exports (§4B).
12. ANSWERED 30 Nov 2026 (**weather times**): sunset and dark are written in UTC (§4.10).
13. **Apertura/Clausura** (M3 gaps): what is the second `asset_id` row on the Apertura for? Samer thinks it is because the Apertura has two leagues, its own and the league of the whole year (his reading, not confirmed). Does a new pair need the league's own `TrophyName_Abbr15_<league>` string? CompForge writes both, as stock does for Liga MX and Argentina.
14. ANSWERED 30 Nov 2026 (**the two slots of a two-leg tie**): the club in slot 2 is at home in the first leg (§4.4). What is left of it is item 22.
15. **Promotion and relegation** (M4). Answered 30 Nov 2026: the `info_slot_promo` and `info_slot_releg` places move a club to the competition's `info_league_promo` and `info_league_releg` league (§8). Still open: what happens to a club in a relegation place of a league with `info_league_releg 0`?
16. **Tables with no `num_games`** (M4): MLS, Argentina's zones and the A-League. How are their fixture lists made? Asked 30 Nov 2026: the simulator is not to make one up, so it keeps leaving them out. How the game does it is still not known.
17. ANSWERED 30 Nov 2026 (**the dry run in front of an export**): it warns, and then the export can be made (§8).
18. ANSWERED 30 Nov 2026 (**which year a competition is played**): `schedule_year_start` is the first year, `schedule_year_offset` the years between two editions (§4.6).
19. ANSWERED 30 Nov 2026 (**a cup round on a league day**): the simulator reports it as a note (§8). Whether the game moves the league game, and to when, is still not known; nothing waits for it.
20. **Which table is "the league's table order" when a season starts** (after the answers of 30 Nov 2026; §4.5). Answered 2 Dec 2026: the table as it stands, `currenttableposition`, not last season's final table. Still open: what order a league's table has in the game when a later season starts (a fresh table; the simulator carries the final table of the season before over), and what `FillFromLeagueInOrder` adds, if plain `FillFromLeague` is in table order already.
21. ANSWERED 2 Dec 2026 (**which place the club that comes in for a double winner takes**): the next free place, after the clubs that were named once (§4.5). It only matters where pot places are read one by one: the Supercopa's semi-finals are pot places 1 v 4 and 3 v 2.
22. **Which game is "the first leg"** (after the answers; §4.4) in a tie whose round 1 is on the later day (the UEFA knockout play-off): round 1, or the game that is played first? The simulator takes round 1. Asked 2 Dec 2026: Samer is not sure, so it stays open. Nothing waits for it: in stock such ties are only in C223 and C227, which the simulator does not play.
23. ANSWERED 3 Dec 2026 (**the source for the scraper**): Wikipedia and Wikidata, read the way their robots.txt leaves open (§9).
24. ANSWERED 3 Dec 2026 (**initteams rows for the places a league keeps**): the game works without them (§4.7). An imported league still writes one for each (`-1` where no club is known), as stock does; a league made by hand in the Builder writes none.
25. **A made club's rival** (4 Dec 2026; §4B): `rivalteam` followed the like-clubs', so Al Ahly's rival was ZED and not Zamalek. Samer said to fix it ("Yes, go on"); how was not asked. Built the same day: a rival is picked by hand in the app, because nothing the scraper reads names one. Still open: should rivals be read from somewhere, and may a rival be a club of another league (stock: 158 of 870 are)?
26. ANSWERED 4 Dec 2026 (**last season's places when the season ended in several tables**): the championship group's places first, then the relegation group's (§9). How such a season is recognised in the source's tables, and that more than two groups are read the same way, is Claude's.
27. **Last season's cells of a made club that was not in the league last season** (4 Dec 2026; §4B). Egypt has five. Answered the same day for the two that came out of a merger (El Sharkia Enppi, Montakhab El Suez Petrojet): each takes the place of the club it came out of, ENPPI's 6th and Petrojet's 12th. Still open: El Qanah, Asyut Petroleum and Abou Qir came up from a league that is not in the game or in `world.db`. Each has its like-club's `previousyeartableposition` and its own league as `prevleagueid`. In stock a promoted club has the league it came from and its place there (the three that came up to the Premier League: `prevleagueid 14`, places 1, 2 and 6). What should the three have?
28. **A third-placed club against the winner of its own group** (4 Dec 2026; KNOCKOUT.md §8, the paper's three tests, which it calls optional and for later; §8 here). By the files the EURO's round of 16 takes the third-placed clubs by rank alone, and the dry run then has a rematch in about half of its runs, where the paper says rare. Still open: is the pot purely by rank in the game; does `advance_2026_wc_third_place_setup` work for 6 groups and 4 places; does the protection of a draw (`advance_maxteamsgroup`) still know a club's group after the club has passed through such a pot. Only a test in the game can say. Nothing waits for it.
29. **The formats of the paper that are not built** (4 Dec 2026; §6): the Libertadores and Sudamericana pair, and the Champions League's league phase. Nothing that has been asked for needs either. They are built when Samer wants one.
