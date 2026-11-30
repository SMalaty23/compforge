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
  apps/desktop/            Tauri + React app
  packages/engine/         TS compdata engine (parse, model, validate, renumber, templates, simulate)
    test/golden.test.ts    stock round-trip, must be byte-identical
  tools/scraper/           Python Transfermarkt scraper → data/world.db
  tools/kits/              Python kit generator
  reference/compdata.js    prototype engine (port source)
  reference/stock/*.txt    stock FC 27 compdata (read-only fixtures)
  reference/db/*.txt       FET database exports (read-only fixtures)
  reference/kits/          FC 27 kit texture sample set (Egypt away, §10)
  limits.json              known hard limits
  CompForge.cmd            double-click to start the app (needs Node only)
  data/                    world.db, caches (gitignored)
  exports/                 generated compdata sets (gitignored)
```

Starting the app:
- **`CompForge.cmd`** (double-click, or `npm start`): starts the app's dev server on this PC and opens it in a window of its own, with no terminal and no Rust. The window is an app window of Edge or Chrome on a profile kept for CompForge (`%LOCALAPPDATA%\CompForge\window`; extensions, sync and component downloads switched off). Closing the window stops the server. `CompForge.cmd #/simulate` opens on a screen, `CompForge.cmd --browser` uses a tab of the default browser. Code: `apps/desktop/scripts/launch.ts`.
- `npm run app`: the real desktop window (Tauri). Needs Rust.
- `npm run ui`: the dev server alone, for a browser tab on `http://localhost:1420`.
- The project that is being designed is kept in the storage of whatever shows the app, so the launcher's window, the Tauri window and a browser tab each have their own until it is exported.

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
  - **Two legs are not settled (§12).** The English play-offs and the German relegation play-offs have the club that is at home first in real life in slot 1 (League One: 6th in slot 1, 3rd in slot 2). Liga MX's title rounds have the better-placed club in slot 1 (4th v 5th), who in real life is at home second, and the Championship's two-leg semi-finals have 3rd and 4th in slot 1 too. No setting tells the two apart.
  - Seen in the data (M4), and it may be part of the answer: **a round number is not always the order of play.** Ties that carry their own schedule rows can have round 1 on the later day: in the UEFA knockout play-off (C223/S14) ties `G1` to `G3` have round 1 on day 416 and round 2 on 422, and `G4` has round 1 on 422 and round 2 on 416 (`G5` to `G8`: 415 and 423). Where the rows are on the stage (the Championship semi-finals, Liga MX), round 1 is always the earlier day. Whether "round 1" means "slot 1 at home" is not known.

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
- Still open about these fills (§12): which club comes in when a table names one that is already in (stock: Bayern are first in both the Bundesliga and the DFB-Pokal tables that feed the Supercup), i.e. what exactly the backup league supplies; whether several groups of one competition that each ask the same table for n (the four EURO pots of 6 each ask the qualifiers for `6`) each take the next n; and the one `FillFromCompTablePosBackupSameLeague` row.
- **`FillFromLeague` p2** is `0` everywhere in stock except MLS, where the two conference groups use `1` and `2`. Samer thinks the clubs follow the group's name and id inside the league; that is not confirmed, and no column of the DB exports splits the 30 clubs 15/15 (`leagueteamlinks.grouping` is `0` in every row). `currenttableposition` runs 1 to 15 twice in MLS (and in Argentina's league, 353), so a club's table place is kept per conference, but nothing says which conference a club is in. Open (§12).
- **European places are not on the leagues.** The UEFA cups fill league places with `FillFromTopCoefficientCountry rank, count, x`. Which rank a country holds is not in compdata or in the DB exports. Open (§12).

Notes from the stock data (M4, found while building the simulator; read off the files, and said so where it is only a reading):
- **A league fill leaves out a club that is already in the competition.** The Copa del Rey (C208) first seats four clubs from last season's tables (pot `S1/G3`), then fills a pot of 18 with `FillFromLeague 53` (20 clubs) and `FillFromLeague 54` (22 clubs), and a pot of 20 with `FillFromLeague 54` again. 16 + 2 fill the first pot and 20 are left for the second: the numbers only fit when every club comes once. Which two of the 22 go into the first pot is not known (§12 item 8).
- **A fill takes the next free places and leaves alone a place that advancement fills.** The FA Cup's Round 2 pot has 40 places: `FillFromLeagueInOrder` brings 24 clubs, advancement fills places 25 to 40.
- **A pot can have fewer places than its league has clubs** with plain `FillFromLeague`: the Belgian cup takes 16 of 18, the DFB-Pokal 10 of the 20 of the 3. Liga. Which ones is not known (§12 item 8).
- **The pots of the UEFA cups are asked for more clubs than they hold**, if the second number of `FillFromTopCoefficientCountry` is a count as the table above has it: 45 for 28 places (UCL), 54 for 16 and 35 for 14 (UEL), 31 for 19 (UECL). The later rows read like spares for when an earlier row names a club that is already in. INFERRED.
- **Some tables have no `num_games`:** the two MLS conferences, Argentina's two zones in both tournaments, and the A-League (12 clubs, 26 rounds). How their fixture lists are made is not known (§12 item 16).

### 4.6 schedule.txt — fixtures calendar (format CONFIRMED, meaning partly INFERRED)
Columns: `id, day, round, min_games, max_games, time`. `id` is usually a **stage** (6,436 rows), sometimes a **group** (1,006 rows, e.g. World Cup groups). `time` is `HHMM`.
- **Day numbers (CONFIRMED from data):** `day` counts days on one continuous calendar (range 13–625 in stock). Weekday = `day % 7` with **6 = Saturday, 0 = Sunday, 5 = Friday**: Premier League rows are 93× Saturday and 65× Sunday, and the PL opener (day 236) is a Friday night. January-start leagues (MLS, K League) use the **same** counting.
- **Day 0 (CONFIRMED):** Samer saw the Premier League start on **Sun 23 Aug 2026**. In stock, PL round 1 is day 236 (one Friday 20:00 game), 237 (Saturday) and 238 (Sunday). So day 238 = 23 Aug 2026, which makes **day 0 = Sunday 28 Dec 2025** for the 2026/27 season. That agrees with the weekday rule above.
- INFERRED general rule: day 0 = the Sunday on or before 1 Jan of the season-start year. Re-check it if the game rolls into the next season and days look shifted.
- Generated fixtures should land on the weekdays the real league uses (weekends, plus midweek rounds where the stock schedule has them).

Notes from the stock data (M4):
- **One calendar for everything (CONFIRMED from data):** the days of every competition are on the same axis. January-start leagues run from about day 25 to 357, July-start ones from about 191 to 539, the EURO qualifiers to day 625.
- **Which year a competition is played (INFERRED):** the root says `schedule_year_start 2026` and `schedule_year_offset 1`; the World Cup (C1991) `2030` and `4`, the EURO (C980) `2028` and `4`, its qualifiers (C981) `2026` and `4`, the women's cup C2136 `2027`. Read as the first year and the years between two editions.
- **Several leagues have more rounds in schedule.txt than a round robin needs** (Denmark 23 for 22, Norway, Sweden and Romania 33 for 30, Korea 37 for 33). What the spare rounds are for is not known.
- **A cup round on a league day (CONFIRMED from data):** the FA Cup's third round is on days 377 and 378, and League One and League Two each have round 24 on day 377. That league line says `6,12`: six to twelve games. So the minimum looks like room for league games that give way to the cup. Where such a game goes is not known (§12 item 19).

### 4.7 The other files
- **compids.txt:** one compobj id per line, **every level-3 and level-6 competition**. CONFIRMED: all 93 level-3 comps are listed. Remap.
- **objectives.txt:** `group_id, OBJECTIVE, position`. Board objectives (`CHAMPION`, `PROMOTION`, `AVOID_RELEGATION`, `MID_TABLE`, `REACH_QUARTER_FINALS`, …; 18 types). Remap col 0.
  - **CONFIRMED (Samer):** these are the objectives for the teams by where they stand in the table through the season. They are targets, not qualification rules: `PRIMARY_REGIONAL_CUP_SLOT 4` on the Premier League group does not say that the top 4 qualify for anything. Do not derive European places from them.
- **initteams.txt (CONFIRMED, Samer):** `comp_id, index, team_id` = **previous season's final standings**. Index 0 = champion, 1 = runner-up, and so on (`-1` = empty). Remap col 0. New competitions get this filled from the scraper's last-season table.
  - This is the table `FillFromCompTable` reads at season start (CONFIRMED, Samer; §4.5).
  - CONFIRMED from data: stock lists only the places other competitions read (Premier League 11 rows, a cup its 2 finalists, the EURO qualifiers 24 empty rows), so it cannot seat a whole league table. The clubs of a league come from `leagueteamlinks` (§4B).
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

Notes from the stock data (M3 gaps: Apertura/Clausura and competitions built from blocks; all CONFIRMED from data):
- **An Apertura carries two `asset_id` rows:** its own, then the id of the league both tournaments are played in (C85: `85` then `341`; C152: `152` then `353`). The Clausura has one. Every fill and every league-statistics task of both uses the league's id. So that league has no competition of its own, and the game has three name strings: `TrophyName_Abbr15_85`, `_84` and `_341` ("Liga BBVA MX AP", "Liga BBVA MX CL", "Liga BBVA MX"). What the second `asset_id` row is for is not known (§12).
- **Both tournaments are whole competitions:** a table, then the title rounds as knockout stages inside the same competition, `UpdateTable` reading only the champion from the final. All four carry `schedule_internationaldependency NONE` and `rule_numyellowstored 3`.
- **Liga MX and Argentina differ:** Liga MX has one table of 18 and clears the league statistics before both tournaments; Argentina has two zones of 15 filled by `FillWithTeam`, with no `num_games` row, and clears the statistics only before the Apertura. How Argentina's 16 rounds are made from two zones of 15 is not known, so the Builder offers Liga MX's shape only.
- **Tables are in leagues, groups in cups.** A league table (`match_matchsituation LEAGUE`, no `match_stagetype`: 41 stages) is only found in `LEAGUE` competitions; a group stage (`LEAGUE` / `GROUP`: 13) only in cups and international competitions.
- **A league's clubs are filled into a table or a pot,** never straight into a tie or a group (all `FillFromLeague` and `FillFromLeagueInOrder` rows).
- **The third-place game** is a one-tie `KO1LEG` stage with `THIRDPLACE`, played by position 2 of the two semi-final ties (the World Cup, C1991, and the French women's league, C2218).
- **`info_label_slot_adv_group`** sits on the group of a league table (103 rows) and on the stage of a group stage (32).
- **On a knockout tie** the zone rows are `info_slot_champ 1` (45), `info_slot_promo 1` (8) and `info_slot_releg 2` (3), always on the group of a `FINAL` stage.

### 4.9 Names come from the language DB (CONFIRMED)
- Display names live in `LanguageStrings1.txt` + `LanguageStrings2.txt` (columns `stringid, sourcetext, hashid`). FET split the export because of a **65,536-line cap**: file 1 is exactly 65,536 lines. **Treat the two as one table.**
- Keys: `TrophyName_Abbr15_<asset_id>` (competition, 177 present, e.g. `TrophyName_Abbr15_201` = "Emirates FA Cup"), `LeagueName_*`, `NationName_<nation_id>` (e.g. `NationName_111` = Egypt), stage/group keys like `FCE_Round_of_16`, `FCE_Group_A`, `TeamName_<teamid>` + `TeamName_Abbr15_/Abbr10_/Abbr3_<teamid>`, `StadiumName_*`.
- The GUI must read names from here, never from a hard-coded list. Samer: some strings aren't accurate, so allow a **local name override** in the project file. That fixes display only, not the game.
- A **new competition** needs a new `TrophyName_Abbr15_<asset_id>` string. A **new league** needs two more: `LeagueName_<leagueid>` and `LeagueName_Abbr15_<leagueid>` (CONFIRMED from data: every league of stock that has a competition has both; the Premier League's three strings all read "Premier League"). CompForge lists all of them in `strings_to_add.txt`. "Abbr15" is not a hard limit: stock has longer texts ("ROSHN Saudi League", 18 characters). **New stage labels** reuse existing `FCE_*` keys where one fits.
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
- **Weather times look like UTC (INFERRED from data):** Saudi Arabia's January sunset is `1415` (17:15 in Riyadh), Mexico's `2345`, Australia's `1000`. Times are written as numbers with no leading zeros (`45` is 00:45, `0` midnight).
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

**Writing a new league (CONFIRMED approach, Samer: "it should write the rows"):** CompForge writes a league that the database does not have into FET's tables itself. Samer does not add it in FET first.
1. **`leagues`: one row, made like an existing league's** (the same rule as for nations). Its own cells are `leagueid`, `countryid` (the nation id), `level` and `leaguename` (stock: country, league, level, as in "England Premier League (1)"). Every other cell is the liked league's, because what they do is not known: `leaguetimeslice` (0 to 13 in stock), the scarf / banner / pole-flag / crowd-card switches, and `leaguetype` and `iswithintransferwindow` (`0` in all 57 rows). Stock keeps the table in `leagueid` order; the new row goes where its id belongs.
2. **`leagueteamlinks`: stock has exactly one row per team** (870 teams, 870 rows), in `artificialkey` order. So a club that plays in a new league is **moved**: its row stays where it is and only its `leagueid` cell changes. Its table place, its form and its last-season cells (`currenttableposition`, `prevleagueid`, `previousyeartableposition`, `champion`, points, wins and the rest) stay as FET exported them. What the game makes of those for a club in a new league is not known (§12).
3. **Names:** `TrophyName_Abbr15_<id>`, `LeagueName_<id>` and `LeagueName_Abbr15_<id>` go into `strings_to_add.txt` (§4.9).
4. **No other table names a league.** `nations.top_tier` is a flag (`1` for nine nations, Brazil among them with no league), and `teamnationlinks.leagueid` is only for national and special teams.
5. **Until new clubs can be made (M5), a new league is filled with clubs that are already in the game.** No Egyptian club is in the database. The Rest of World league (76: 24 clubs) has no league competition of its own, so clubs can be taken from it without leaving a stock table short.
6. **The export writes the two tables whole**, as `leagues.txt` and `leagueteamlinks.txt` next to the compdata, in FET's own form (tab-separated, header row, CRLF). Every row the project did not touch is byte for byte as FET exported it. Whether FET takes a whole table back from that form is not confirmed (§12).

---

## 5. Validator rules (engine must implement; severity in brackets)

Structure: [E] ids sequential 0..N-1 · [E] unique ids · [E] parent exists · [E] stage parent is a comp · [E] group parent is stage/group/level-6 · [W] file order ≠ DFS (export will renumber).
References: [E] every id column in every file points at an existing object · [E] every remapped settings value exists · [E] every remapped task param exists.
Advancement: [E] slot > target group's standings count · [E] position > source group's team count · [W] same target slot filled twice.
Standings: [W] positions not 0..n-1.
Competitions: [I] comp missing from compids · [W] non-SETUP stage with no schedule rows (itself or its groups).
Limits: [E] any league group with more than **64** slots (activeteams.txt hard limit, CONFIRMED) · [E] competition with no `TrophyName_Abbr15_<asset>` string (W if a local override exists) · [E] league asset id missing from `leagues.txt` · [E] compdata team id missing from `teams` · [E] a league that a fill task takes clubs from has no clubs in `leagueteamlinks` · [E] the table of a `LEAGUE` competition that one `FillFromLeague` (second parameter `0`) fills has another number of places than its league has clubs. (Both hold in stock. A cup is not held to a league's size: the Belgian cup takes 16 of the league's 18. MLS, with second parameters `1` and `2`, is not checked.)
Add as we learn: [E] team-count mismatch for cups and pots (teams sent in ≠ slots; league tables are checked, see Limits), [E] asset id reused, [W] KO stage with an odd number of teams and no bye rule, [E] promo/releg counts don't balance across tiers (§8).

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
- Tests: golden round-trip; renumber after insert/delete keeps the validator clean; every template validates; property tests over random specs.
- CLI: `compforge validate <dir>`, `compforge export <project> <outdir>`, `compforge simulate <project>` (M4, §8).

## 7. GUI screens (match the design canvas)

Global: top nav (World · Competition · Bracket · Simulate season · Builder), validator status (errors/warnings, click to jump), **Export to FET** (refuses while errors exist; confirms when there are warnings).

1. **World:** confed → nation sidebar with search; empty nations flagged ("build it"). Nation pyramid: tiers stacked with team-count dots coloured by zone, promo/releg arrows with counts between tiers, cups column with tier-entry bars, Europe strip on top. Click opens a comp. **Done when** England, Spain, Scotland and Mexico render correctly from stock data.
2. **Competition:** league table (fan view) with zones from `info_slot_*`; "Where the season leads" panel built from advancement + play-off comps; feeds-in panel. Toggle **Compdata view** shows the exact lines grouped by file. Groups/split leagues show one table per group.
3. **Bracket:** KO stages as a TV bracket; "road so far" strip of every round with entry tiers; draws marked; "Redraw" uses the simulator.
4. **Simulate season:** week stepper and timeline with markers; live mini panels; a **"What the dry run caught"** list (§8). Runs fully offline in the engine.
5. **Builder:** block palette (Entry from league, Entry fixed clubs, League table, Groups, Knockout round, Two-leg tie, Draw/pots, Exit promotion, Exit continental); wires = advancement; inspector (clubs, legs, tiebreakers, zones); a "writes on export" counter. The board must **live-rebuild with animation** as settings change. That's the "see it being built" feel Samer asked for.
Also keep the prototype's **stage-column board** (stages as columns, groups as cards, animated edges) as the "Structure" sub-view of Competition.

How M3 built the Builder and the export (Claude's design; change it if it is not what Samer wants):
- **Format-first.** You pick a format (a template of §6), set it up in the inspector, and the board is drawn from the compdata the engine builds from it; it moves as settings change.
- **From blocks** (M3 gaps) is the format that is put together by hand. Blocks come from a palette by a click or by dragging them onto the board; a wire is pulled from the dot on a block to another block; a stage is dragged sideways to move it; a block or a wire is picked to change it, and Delete takes it out. Its board is drawn from the design itself, so it is on screen while unfinished, with what is missing written on each block. Rules it keeps, all from stock (§4.8): tables in leagues and groups in cups; entries go into a table or a pot; a wire takes a run of a block's clubs (a table's places; a round's winners, then its losers; groups rank by rank) into the next free places of its target; a knockout round pairs first against last, first half against second, or as they come. **Not offered:** an exit to a continental competition (§12 item 5), clubs taken from another competition's table (the play-off formats do that), fixed clubs straight into groups.
- **Apertura / Clausura** (M3 gaps) is one design that makes two competitions. It needs a league that has no competition of its own (§4.8).
- **A country is built from the World screen** (M3 gaps): a nation that is only in the database gets a Build panel (code, which existing nation it is made like, season start, weather). It is built before the competitions, so the Builder can put a league under it.
- **The board fits its place:** it is drawn smaller when it is too wide, down to half size, and "Use the whole window" folds the side panels away. A wire that skips a stage dips under the blocks in its way.
- **A project is the stock data plus a list of designs** (`apps/desktop/src/project/`). Every screen shows the working model (stock + designs, already renumbered and validated), so a designed competition has a pyramid place, tables, a bracket and a Structure board. The project lives in the app's own storage until it is exported.
- **Export to FET** writes the 11 compdata files, `strings_to_add.txt` (§4.9) and `project.json` into a new folder `exports/compforge-<yyyymmdd>-<hhmmss>/`. It never overwrites a file and never writes inside `reference/`. `compforge export <that project.json> <out> --accept-warnings` builds the same files again. When the project writes a league (§4B), `leagues.txt` and `leagueteamlinks.txt` go out with them, for import in FET.
- **A league the database does not have** (after the M3 gaps; Samer: CompForge writes it): a design that is played in one (a league, a split league, an Apertura/Clausura, a league from blocks) gets a panel under its settings: which league its row is made like, its level, its name in FET's table, and its clubs. Clubs are found by name, or the clubs of a league are taken in one go; the panel says where each comes from. Claude's defaults: made like a league of its own country (for a new country, like the top league of the country it was made like), level 1 or one below the league above, named as stock names its leagues. Every screen reads the database with these leagues in it, so a new league has its pyramid place and a table with its clubs.
- New asset ids are handed out from **9002** (9001 stays reserved, §4.9); new pre-season tournaments from C90012.

## 8. Season simulator (engine)

Approximate, not FC's real engine. Say so in the UI. Fill groups via tasks, play fixtures with ratings-weighted random results (seeded RNG for repeatable runs), apply advancement, draws, play-offs and end-of-season tasks, then roll into next season. Checks to report: every comp finished; every slot filled exactly once; no club in two places at once; tier sizes stay balanced after promo/releg; cup winner/Europe fallbacks; fixture clashes on the same day for one club. Two seasons in a row must also pass.

How M4 built it (Claude's design; change it if it is not what Samer wants). Code: `packages/engine/src/simulate/`, screen: `apps/desktop/src/ui/Simulate.tsx`.
- **A season is played in the order the files describe.** The season-start tasks seat clubs; a group that has all its clubs is played (a pot hands its clubs on, a table plays a round robin, a tie its one or two games); advancement moves clubs on by place or by draw; the season-end tasks write the final tables (`UpdateTable`) and the league order; the promotion and relegation places move clubs between leagues. The second season starts from what the first one left. A competition is played whole or not at all.
- **It makes up no rule of the game (§0.1).** Where a rule is not known the competition is left out and the season says why, as a sentence and as a word (`SimComp.why`): coefficient ranks (item 5), the MLS conferences (item 7), pot places after `FillFromLeague` (item 8), a double winner (item 6), a table without `num_games` (item 16), tasks nobody has read yet. Pre-season tournaments and friendlies are left to the game, which picks who plays.
- **Two stand-ins can be switched on,** off unless asked for, and reported every time they are used: pot places by table order (item 8), and the next club of the table, or the best-placed club of the backup league, for a double winner (item 6). With both on, stock plays about three in four of its competitions; without, about three in five.
- **What it reads its own way** is listed in `SIM_NOTES` and shown on the screen: results are random numbers tilted by `overallrating`; a fixture list is a plain round robin; settings are taken from the object or what it sits in (points for a win, tie-breakers, end rules); `advance_standingskeep` carries the whole record and `advance_pointskeep` the points; slot 1 is at home first over two legs; no away-goals rule; draws are plain random.
- **Promotion and relegation (INFERRED, item 15):** a club in an `info_slot_promo` place goes to its competition's `info_league_promo` league, one in an `info_slot_releg` place to `info_league_releg`. Stock agrees with it: over two seasons every league keeps its size, with about 48 clubs changing league each season.
- **What the dry run reports:** a place nobody fills or two things fill, more clubs than places, a club in a group twice, advancement that takes a place a group does not have, a competition that cannot be played to the end, a league that changes size, a round with no line or too few rounds or lines in schedule.txt, a round played before its clubs are known, a club with two games on one day. Stock gives no error; its only warnings are the FA Cup's third round on a League One and League Two day (§4.6).
- **Calendar:** a game goes on the first line of its round that has room, and on another line of the round when one of its clubs already plays that day.
- **The screen** (§7.4): the engine plays both seasons once and the screen looks into the result, so a week of a run is an address (`#/simulate?season=2&week=14&seed=7&standins=pots,winners&scope=UEFA/SCOT`). The weeks are those of the country on screen. The panels show its tables as they stood at the end of the week, where each cup is, the week's games, and who goes up and down. Below: what the dry run caught, with a tick for every check that found nothing; what was left out, grouped by why; the two stand-ins as switches.
- **Command line:** `compforge simulate <project> [--seed n] [--seasons n] [--stand-ins] [--all] [--json]` plays what an export would write and exits 1 when the dry run finds a problem.
- **Redraw on the Bracket screen** (§7.3): `#/bracket/<competition>?run=3` draws the first season of dry run 3 onto the bracket. Every tie then shows the two clubs the simulator had in it, their goals over the tie (the kicks of a shoot-out in brackets) and the winner. "Draw and play it" is run 1, "Redraw" the next run, "Clear the run" takes it off again. It is the same run as on the Simulate season screen for that seed and those stand-ins. A competition the simulator left out says why, and offers the stand-in when one answers it. Without `run` the bracket shows the structure only, as before.
- **Not done yet:** the simulator in front of an export (§0.4: a decision for Samer, item 17); cup-winner and Europe fallbacks beyond the double-winner stand-in (items 5 and 6).
- **Checked on the project's own stock (29 Nov 2026):** M4 was first written against an older export (2 Nov 2026: 1,926 objects), because a fresh clone has no game files. Once `reference/` was complete again and matched the checksum manifest, the whole suite passed as it stood, the M4 tests included. The simulator's stock tests work their figures out from whatever is loaded, so a title update that moves a count does not turn them red. Stock without stand-ins: 63 of the 104 competitions are played in 2026/27, 61 in 2027/28 (the women's cup C2136 is due in 2027 and is left out: its pot takes 16 of 18 clubs, item 8).

## 9. Transfermarkt scraper (Python, `tools/scraper`)

Goal: **all of Transfermarkt** into `data/world.db`. That's countries, competitions (tier, format, number of teams, promo/releg counts, cup entry rounds), clubs (name, short name, colours, stadium, country, TM id), and optionally squads. **The game will not hold all of it.** The app shows a **"game budget" meter** and Samer picks which leagues get imported.
- Polite crawling: on-disk cache, resumable, rate-limited with backoff, a clear user agent. No parallel hammering. Respect robots.txt and the site's terms. If a page blocks, stop and report; don't escalate evasion without asking Samer.
- Schema: `countries, competitions, seasons, clubs, club_competition(season), formats(json)`, plus `fc_team_map(tm_club_id → fc_team_id | NULL)`.
- Mapping to FC: compdata only references **team ids**. Existing FC clubs are matched by name/city to `teams` (manual review for fuzzy matches). Clubs that don't exist are **created through FET's database tables** (§4B, CONFIRMED).
- The scraper also stores each league's **last-season final table** (feeds `initteams.txt`, §4.7) and kit colours (feeds §10).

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
- the two slots of a tie: "look at the World Cup". Slot 1 is the first-named, home side of a one-game tie (§4.4; two legs are still open, item 14)

**Still OPEN — ask, don't guess:**
1. **Hard limits** other than 64 teams per league: unknown. Keep them in `limits.json` (known: `maxTeamsPerLeague: 64`; everything else `null`). When testing hits one, record it and tell Samer.
2. **weather.txt:** order of p2/p3/p5 (Samer's notes list one fewer field than the files have).
3. **Bulk strings:** can FET import a list of new strings at once (and hash them), or must each be added by hand? This decides how `strings_to_add.txt` is delivered (§4.9).
4. **Kits:** shorts/socks textures? PNG vs DDS import? Template/material index for generated kits? Kit slots 3+?
5. **European places on a league table:** where do they come from? Compdata hands them out by country coefficient rank (`FillFromTopCoefficientCountry`), and the rank is in none of the files we have. objectives.txt is not a source (§4.7). Until this is known the app leaves those places uncoloured.
6. **Comp-table fills, the cases beyond "first n"** (§4.5): which club does the game put in when a table names one that is already in (double winners; what the backup league supplies)? Do several groups of one competition that each ask the same table for n (the four EURO pots) each take the next n? What does `FillFromCompTablePosBackupSameLeague` do?
7. **`FillFromLeague` p2** (MLS: `1` and `2`): what decides which clubs go to which conference group (§4.5)? The database keeps a table place per conference (1 to 15 twice) but no column that names the conference.
8. **Places in a pot that is not drawn** (M2): is a club's place in a setup pot the order the fill tasks put it in? Stock reads such places directly: the Supercopa semi-finals are pot places 1 v 4 and 3 v 2 (the fills are Copa first two, then LaLiga first two, which would give the real pairings), and the Scottish Cup sends pot places 1–4 straight to the quarter-finals after one `FillFromLeague`. For `FillFromLeague` (not `InOrder`), what order is that? Until this is known the Bracket shows "1st of Setup Stage" in those ties and no club. (A pot whose every team goes into one tie needs no answer: the tie is played by the pot's teams whatever their order.)
9. **A club that moves to a new league** (was "new leagues and FET's database"; Samer: CompForge writes the rows, §4B): only its `leagueid` changes. Should its table place (`currenttableposition`), its form and its last-season cells be reset, and to what? Stock gives no clean answer: in leagues that have not kicked off the places are not alphabetical and not always 1 to n. New clubs, and so a league of clubs that are not in the game yet, are M5.
10. **Calendar of a generated competition** (M3): the dates come from a rule of Claude's, not from a real league. One row per round that holds all its games (min = max = the games of the round, the shape stock uses for last rounds: Premier League round 38 is one day with 10 games), on Saturdays at 15:00 across the season (days 230–510 for an August start, 55–307 for a January start), with Wednesdays at 19:45 added only when there are more rounds than Saturdays. A cup's final is on the last Saturday of the season and each earlier round four weeks before the next (closer when they do not fit); a play-off starts in the midweek after its league's last round; a super cup is the last Sunday before its source competitions start. Added with the M3 gaps: an Apertura or Clausura counts its title rounds back from the last Sunday of its window (windows read off Liga MX and Argentina), one game every Sunday and Thursday, with the table's rounds on the Saturdays before; a competition from blocks puts every round of every stage, in stage order, on Saturdays across the season. Good enough until the scraper brings real calendars, or should it copy the weekdays of a chosen stock league?
11. **Importing the tables** (after the M3 gaps; the nation code this item asked about is answered, §4.10): does FET take a whole table back from the text form it exports, so that the `leagues.txt` and `leagueteamlinks.txt` of an export go straight in?
12. **Weather times** (M3 gaps): are sunset and dark written in UTC? It looks so (§4.10). A new nation can move both by minutes: Egypt made like Saudi Arabia would be +60 if they are.
13. **Apertura/Clausura** (M3 gaps): what is the second `asset_id` row on the Apertura for? Samer thinks it is because the Apertura has two leagues, its own and the league of the whole year (his reading, not confirmed). Does a new pair need the league's own `TrophyName_Abbr15_<league>` string? CompForge writes both, as stock does for Liga MX and Argentina.
14. **The two slots of a two-leg tie** (M3 gaps; one game is answered: slot 1 is at home, §4.4): over two legs, is slot 1 at home in the first leg or in the second? Stock has it both ways (§4.4). A competition from blocks puts the first-counted club of a pair in slot 1; the stock-copied formats write what stock writes.
15. **Promotion and relegation** (M4): is it the `info_slot_promo` and `info_slot_releg` places that move a club, to the competition's `info_league_promo` and `info_league_releg` league? The simulator reads it so, and stock balances exactly under that reading (§8). What happens to a club in a relegation place of a league with `info_league_releg 0`?
16. **Tables with no `num_games`** (M4): MLS, Argentina's zones and the A-League. How are their fixture lists made? Until this is known the simulator leaves them out.
17. **The dry run in front of an export** (M4): should a problem the simulator finds hold an export, as a validator error does, or only be shown? §0.4 says every change runs the simulator before export. It is not wired in yet, because the simulator is approximate and a wrong block would be worse than none.
18. **Which year a competition is played** (M4): are `schedule_year_start` and `schedule_year_offset` the first year and the years between two editions (§4.6)?
19. **A cup round on a league day** (M4): the FA Cup's third round and a League One and League Two round share a Saturday (§4.6). Does the game move the league game, and to when? The simulator reports it as a warning. Is that worth a warning for a competition Samer designs, or should it be a note?
