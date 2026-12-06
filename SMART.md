# Smart engine — understand it, simplify it, keep it updated

<!--
Samer's paper, as he pasted it into the chat of another session on 6 Dec 2026. The words are
his. Only the Markdown was put back by Claude: headings, tables and lists (the numbers on the
steps of §3.1 and on the questions of §7 are part of that; the paste had lost every list
mark). What Claude found when checking the paper against the stock files and against what
CompForge already does is in the last part, under its own heading.

Three names differ from this repo: the paper's TEAM_ENTRY.md is ENTRY.md here, its
KNOCKOUT_QUALIFICATION.md is KNOCKOUT.md, and KITS.md is not in the repo (the kit maker, M6,
was built from CLAUDE.md §10).
-->

Companion to CLAUDE.md, TEAM_ENTRY.md, KNOCKOUT_QUALIFICATION.md and KITS.md. Same labels (CONFIRMED / INFERRED).

Samer (Dec 2026): nothing should be generic. The app must:

- understand what every piece of a competition does
- spot waste, e.g. "the World Cup doesn't need that many setup stages"
- keep everything updated as the real world changes

This doc turns that into rules Claude Code can build and test.

## 0. Generic-audit: what was too vague, and where it's fixed

| area | what was generic | fixed in |
|---|---|---|
| Team entry | only FillFromLeague | TEAM_ENTRY.md (all 10 fill actions, team picker, resolver) |
| Kits | pattern + colours = plain shirts | KITS.md (real crest, maker, sponsors, reference-matched) |
| Knockouts | "best thirds" hand-waved | KNOCKOUT_QUALIFICATION.md (stock templates only) |
| Structure | app shows stages but doesn't know why they exist | this doc §1–2 (analyzer + simplifier) |
| Updates | scraper fills world.db once, nothing flows on | this doc §3 (sync engine) |
| Simulator | "ratings-weighted random results" | this doc §4 |
| Scraper | "all of Transfermarkt", fields loosely listed | this doc §5 |
| Builder | block names only | this doc §6 (each block → exact rows) |

Rule for every future section: name the exact files, columns, keys and ids involved, show one stock example, and give a done-when test. Anything less is generic.

## 1. Structure analyzer — every stage and group gets a job

The engine classifies every stage and group from the data alone. The UI shows a job chip and a one-sentence "why it exists" on every card in the Structure view, Builder and Bracket.

| job | how to detect it (all from compdata) | auto sentence |
|---|---|---|
| Entry pool | target of fill tasks | "Receives the 51 entrants from 5 fixed lists" |
| Sorter | SETUP stage with standings_sort (TEAMRATING, PREVRANK, POINTS…) | "Ranks teams by rating so later rows can take 'the best N'" |
| Pot splitter | SETUP groups fed by position ranges of one source group | "Splits UEFA's 27: odd ranks 1–11 → pot A, even 2–12 → pot B, 13–27 → pot C" |
| Draw target | receives #0 (random) advancement rows | "Each group draws 1 from pot A/B, 1 from pot C, 2 from other confederations" |
| Collector | has advance_pointskeep / advance_standingskeep | "Ranks the 12 third-placed teams across groups" |
| Special rule | has a rule key like advance_2026_wc_third_place_setup | "Places the best 8 thirds into the R32 with the 2026 matrix" |
| Pass-through | every outgoing row has position = slot, all to one target group; no settings, no sort, not a fill target, nothing references it | "Copies its teams 1:1 into Group A. Does nothing else." ⚠️ simplifiable |
| Dead | no rows in, or no rows out (and not a final/played stage) | "Nothing enters / nothing leaves" ⚠️ error or simplifiable |
| Played | LEAGUE, KO1LEG, KO2LEGS stage | "12 groups of 4, single round" |

Also computed per comp: setup-stage count, pass-through count, rows that would disappear if simplified, and a "who can meet whom" matrix (confederations, same-group protection). The simplifier needs that matrix to prove nothing changed.

Stock numbers (CONFIRMED, computed from reference/stock/):

- Setup stages per comp: UCL 12 · UEL 8 · UECL 8 · FA Cup 8 · Copa del Rey 8 · Libertadores 7 · Sudamericana 7 · World Cup 5.
- 30 pass-through setup groups across 12 comps: World Cup 12, UCL 4, comp 1602 3, comps 864 and 950 2 each, and 1 in each of 7 others.

Done when every stock stage gets a job (no "unknown"), and the auto sentences for the World Cup (comp 1) and UCL (135) read correctly to Samer.

## 2. Simplifier — remove waste only when it's proven safe

### 2.1 The World Cup, honestly (comp 1)

| stage | job | keep? |
|---|---|---|
| S1 (2–7) | Entry pool + sorter: 5 confederation lists (CAF 5, AFC 9, CONCACAF 2, UEFA 27, CONMEBOL 8), sorted by TEAMRATING | keep. The pots depend on this ranking |
| S2 (8–15) | Pot splitter: UEFA → A (odd 1–11), B (even 2–12), C (13–27); one pot per other confed | keep. This is how confederations stay apart |
| S3 (16–28) | Draw target + pass-through: 12 groups of 4 get #0 draws, then copy 1:1 into S4 Groups A–L | ❌ removable |
| S5 (42–43) | Collector: 12 thirds, standingskeep 29 | keep |
| S5B (44–45) | Special rule: advance_2026_wc_third_place_setup 29 → best 8 | keep |

So Samer is right that there's waste, but it's 1 of the 5 setup stages, not most of them.

Removing S3 means:

- the 48 draw rows target Groups A–L (30–41) directly
- the 48 copy rows are deleted
- 13 compobj rows are deleted, along with S3's 48 standings rows
- everything after renumbers

Nothing else points into 16–28 (CONFIRMED: no settings or tasks reference them).

Why it's safe: drawing #0 straight into a played group is already a stock pattern. The EURO (comp 85) does exactly that, and 72 stock #0 rows target LEAGUE groups (CONFIRMED). That's the kind of proof the simplifier needs.

What's actually fake in the stock World Cup (the generic part the sync engine fixes, §3):

- CAF is a fixed list of 5 (Cameroon, Morocco, Egypt, Ghana, DR Congo).
- The last 3 of UEFA's 15-team pot C are knocked out by a random draw, not by qualifying.

### 2.2 Simplification rules (each needs a stock proof pattern)

| rule | removes | proof pattern in stock |
|---|---|---|
| S1 Pass-through collapse | a pass-through group: incoming rows retarget to its target, its outgoing rows are deleted, and a stage left empty is deleted too | EURO draws directly into played groups |
| S2 Dead removal | groups/stages with nothing in or nothing out (not played finals) | n/a (they can't do anything) |
| S3 Duplicate sorter | two consecutive sorters with the same sort keys and the same teams | the first sort is overwritten (INFERRED); suggest only |

Never simplify: sorters feeding position ranges, pot splitters, collectors, special-rule groups, fill targets, anything referenced by a settings key (advance_maxteamsstageref, standings_checkrank, advance_teamcompdependency…), or anything referenced by UpdateTable.

### 2.3 Policy

- Stock comps: shown as [I] could be simplified (−13 rows) with a Simplify button that opens a before/after diff. Never applied automatically. Stock works, so Samer decides.
- New comps from templates: built lean from the start, using only rules that have a stock proof pattern.
- Equivalence check before applying (required): run the resolver and the analyzer on the before and after versions. These must be identical:
  - the entrants
  - the pots
  - the who-can-meet-whom matrix
  - every team's knockout path
  - the comp table (UpdateTable)
- If anything differs, the simplification is refused, with the reason shown.
- Every simplification is logged in the project (changes.log), and undo is one click.

Done when: the World Cup simplifies to 4 setup stages and passes equivalence; UCL and the cups show their pass-throughs; the golden test still passes for unsimplified stock.

## 3. Sync engine — the project stays updated

The real world changes (promotions, new clubs, kits, sponsors, crests, qualifiers). The app pulls those changes in as a reviewable update list. Never silent, never a full rebuild.

### 3.1 Flow

1. Refresh: the scraper updates world.db (manually, or "check for updates" on launch). A snapshot is kept per refresh.
2. Diff: compare the new snapshot with what the project was built from.
3. Change list: grouped by type, each change showing what it touches, auto-fix or needs Samer, and a preview.
4. Apply the selected changes → regenerate the affected rows → validate → simulate 2 seasons → done. Undo is per batch.

### 3.2 Change types → what gets updated

| change | touches | auto? |
|---|---|---|
| Club promoted / relegated | leagueteamlinks, initteams (new table order), FillWithTeam rows that name it, kit sleeve badge (jerseyrightsleevebadge), cup entry round (InOrder tier) | auto, with a preview |
| League size changed (e.g. 18 → 20) | group standings slots, schedule rounds and dates, promo/releg counts and info_slot_* zones, play-off feeds, the 64-team activeteams cap | needs Samer (format decision) |
| New club appears | FET club-creation queue (§4B), kit "create" queue, team picker | queue, Samer approves |
| Club renamed / new short name | language strings (via FET), team picker | auto |
| New season final tables | initteams for every league and every comp others fill from | auto |
| Cup winners / continental winners | initteams of cups (feeds super cups and FillFromCompTable*) | auto |
| Kit / sponsor / kit-maker change | kit update queue (KITS.md §3) | queue |
| Crest changed | crest textures for all of that club's kits | queue (side-by-side) |
| National-team entrants (WC/AFCON/EURO qualified teams) | FillWithTeam pot lists (e.g. CAF's fixed 5 → the real qualifiers) | needs Samer (slot counts may change) |
| Club removed / dissolved | every row that names it; the validator blocks export until it's replaced | needs Samer |

### 3.3 Rules

- Nothing changes without a visible diff. Every row the update touches is shown in Compdata view.
- Updates never overwrite Samer's manual edits without asking. Rows Samer edited by hand are marked pinned, and a change that hits a pinned row becomes "needs Samer".
- Every applied batch is versioned (project history), so "what changed since last week" is one click.

Done when one simulated refresh (promote 3 clubs, rename 1, add 1 new club, change one sponsor) produces the right change list, applies cleanly, and the two-season sim passes.

## 4. Simulator — specific, not "random results"

- Strength: teams.txt overallrating, attackrating, midfieldrating, defenserating (CONFIRMED columns). New clubs use the scraper's squad value → rating mapping, or Samer's number.
- Match model: Poisson goals from attack vs defence, with home advantage on (neutral for one-leg finals or tournament comps with no home side). Calibrate to a realistic draw rate of about 25% and around 2.7 goals per game, with a test over 10k seeded matches.
- Rules from settings: num_games, legs (KO1LEG / KO2LEGS), match_endruleko1leg (PENS / extra time), away goals off unless a setting says so, tiebreak order from standings_sort (POINTS, GOALDIFF, GOALSFOR, H2H…).
- Calendar: real dates from schedule.txt (day 0 = Sun 28 Dec 2025), so the "same club on the same day" check is real.
- Order: fill tasks via the TEAM_ENTRY.md resolver → play rounds in date order → advancement (draws seeded) → end tasks (UpdateTable, stats) → season rollover → season 2.
- Report: everything in CLAUDE.md §8, plus:
  - empty slots with the rule that should have filled them
  - fallback rows that fired
  - simplifier equivalence results
  - per comp: champion, promoted, relegated, qualified for which continental comp
- A seeded run reproduces exactly.

## 5. Scraper — exact fields

| table | fields |
|---|---|
| countries | TM id, name, confederation, FC nationid (mapped) |
| competitions | TM id, name, country, tier, type (league / cup / super cup / continental), teams, format notes, promo/releg counts, play-off spots, cup entry round per tier, FC asset id (mapped / reserved like 9001) |
| seasons | competition, season, final table (pos, club, P W D L GF GA Pts), cup winner + runner-up |
| clubs | TM id, name, short name, city, founded, colours (text), stadium (name, capacity), crest URL + local PNG, kit maker, main sponsor, FC teamid (mapped / new 20000+) |
| club_competition | club, competition, season |
| squads (optional, Q in §7) | players, positions, ages, values |
| fc_team_map | TM club → FC teamid / NULL + match confidence + reviewed flag |

Crests, sponsors and kit makers feed KITS.md. Final tables feed initteams. Everything is snapshotted per refresh for the sync diff (§3).

## 6. Builder blocks → exact rows (no block without this)

| block | writes |
|---|---|
| League table | compobj (stage + group), settings (match_matchsituation=LEAGUE, standings_sort…, info_slot_*), standings slots, schedule, Clear/UpdateLeagueStats + UpdateTable tasks |
| Groups | LEAGUE stage + N groups, num_games, standings, schedule |
| Knockout round | KO1LEG/KO2LEGS stage, 2-slot groups, match_endrule…, advancement winners → next round |
| Draw / pots | SETUP stage + pot groups, #0 advancement, advance_random_draw_event, advance_maxteamsgroup + advance_maxteamsstageref when protection is needed |
| Collector (thirds) | SETUP group with advance_pointskeep (default, Samer) + standings_sort |
| Exit promotion / relegation | info_league_promo/releg, play-off comp + schedule_forcecomp when needed |
| Exit continental | entry rules in the continental comp (TEAM_ENTRY.md) |
| Entry blocks | TEAM_ENTRY.md §5.2 |

Each block's inspector shows exactly these keys, with the stock value it was cloned from. "Writes on export" counts them live.

## 7. Questions for Samer

1. Squads: should the scraper bring real players (huge, players.txt + links), or only clubs and competitions for now?
2. Sync: refresh on demand only, or check automatically on launch?
3. Simplifier: OK to build new comps lean by default (stock comps untouched unless you press Simplify)?
4. World Cup entrants: should sync replace the fixed lists with real qualifiers, even if that changes slot counts (e.g. CAF 5 → 9)?

Milestones (Samer is at M5): M5c structure analyzer + simplifier, M5d sync engine. §4 simulator details are a retrofit of M4, and §6 is a retrofit of M3. Check the existing code against them first and list the gaps for Samer before changing anything.

---

# Checked against the stock files (Claude, 6 Dec 2026)

Everything from here on was written by Claude, not by Samer. It is what the files in `reference/stock/` and `reference/db/` say, read on 6 Dec 2026, and where the paper differs from what Samer decided earlier or from what CompForge does. What CompForge builds from the paper is in CLAUDE.md (§5 to §9).

## What holds

The paper's competition numbers are object ids of the stock files. They move when anything is added before them; the paths do not.

| the paper's comp | in the tree | the game calls it |
|---|---|---|
| 1 | `C1991`, under the root | Men's Int. Cup |
| 85 | `UEFA/C980` | European Champ. |
| 135 | `UEFA/C223` | UEFA Champions League |
| 864 | `UEFA/FRAN/C204` | Coupe de France |
| 950 | `UEFA/GERM/C206` | DFB-Pokal |
| 1602 | `CCAF/UNIT/C39` | MLS |

- **Setup stages for each competition (§1).** All eight numbers are stock's: Champions League 12, Europa League 8, UECL 8, FA Cup 8, Copa del Rey 8, Libertadores 7, Sudamericana 7, World Cup 5. Stock has 147 SETUP stages in 49 competitions, with 296 groups in them. Four competitions with five or more are not in the paper's list: the Carabao Cup (`UEFA/ENGL/C202`) has 8, the Coupe de France and the DFB-Pokal 6 each, the EFL Trophy 5.
- **The World Cup's table (§2.1), row for row.**
  - `S1` is object 2 with the five lists 3 to 7: CAF 5, AFC 9, CONCACAF 2, UEFA 27, CONMEBOL 8, each filled by `FillWithTeam`, 51 teams in all. `standings_sort TEAMRATING` is on the stage.
  - `S2` is object 8 with the seven pots 9 to 15. UEFA's list goes to three of them: places 1, 3, 5, 7, 9 and 11 to pot 9, the even places 2 to 12 to pot 10, places 13 to 27 to pot 11. Every other list goes to a pot of its own, place for place.
  - `S3` is object 16 with the twelve groups 17 to 28. Each gets four `#0` rows: one from pot 9 or 10, one from pot 11, two from two of the other four pots. Then `17#1..4` go to `30@1..4`, and so on to `28` and `41`.
  - `S5/G1` (43) has `advance_standingskeep 29`, twelve places and eight of them read. `S5B/G1` (45) has `advance_2026_wc_third_place_setup 29` and eight places.
- **What removing S3 takes (§2.1).** 13 objects, 48 standings rows and 48 advancement rows go, and 48 draw rows get another target, as the paper says. One row more goes that it does not list: the stage's own settings row (`match_stagetype SETUP`). Nothing else names 16 to 28: no task, no value of a settings key, no schedule row, no objectives row.
- **Draws straight into a table (§2.1).** 72 of stock's 934 `#0` rows go into a table: 24 in the EURO, whose four pots are drawn into its six groups, and 48 in the EFL Trophy. The other `#0` rows go into pots (228) and into ties (634).
- **What is "fake" (§2.1).** CAF's list is Cameroon, Morocco, Egypt, Ghana and Congo DR. Pot 11 has 15 places and 12 draw rows leave it, so three of its clubs are never drawn. Which three is the draw's to say, not "the last 3".

## The 30 pass-throughs

The count does not come out of the paper's own definition.

| the test | groups | competitions |
|---|---|---|
| a SETUP group, every row out has position = slot, all into one group, every place leaves, no settings on the group | 34 | 12 |
| the same, with the World Cup's four entry lists left out | 30 | 12 |
| and it is not a fill target (the paper's own words) | 17 | 4 |
| and its stage carries no rule key | 14 | 3 |

- **The paper's 30** is the second row: World Cup 12, Champions League 4, MLS 3, Coupe de France 2, DFB-Pokal 2, and one each in the EC Qualifiers, the UECL, the FA Cup, the German and the Italian super cup, the Libertadores and the Sudamericana.
- **13 of the 30 are entry pools.** A fill task seats their clubs, and the paper's own list (§2.2, "Never simplify") has fill targets on it. They are the Champions League's `S1/G1` (the holder), `S1/G2` and `S1/G4`, one pot of the UECL (object 316), the FA Cup's `S1/G1` (League Two's 24), two each in the Coupe de France and the DFB-Pokal, the one pot of each super cup, and one each in the Libertadores and the Sudamericana.
- **MLS's three** (`S5/G1`, `S5/G2`, `S7/G1`) are pots of two between its rounds. Their stages carry `advance_standingsrank` with the regular season's stage. That reads like "order the two by their place in the table", which decides who is at home. Nobody has said what the key does, and the dry run does not apply it. They are not offered for removal.
- **The 14 that are left:** the World Cup's twelve, the EC Qualifiers' `S2/G1` (five clubs drawn out of three pots, handed on to the one group) and the Champions League's `S11/G1` (one place, the holder on his way into the league table).
- **Only the World Cup's twelve leave a stage empty.** Taking out one of the other two leaves a stage whose groups are `G2`, or `G2` and `G3`. Stock has no stage like that: the groups of every stage are `G1` to `Gn` in order (the EFL Trophy's sections are `NG1` to `NG8` and `SG1` to `SG8`). Whether the game minds is not known.
- **A gap in the stages' names is stock's own.** The Champions League has no `S7`, the U.S. Open Cup no `S3`, the Sudamericana no `S2` and no `S5`, and Denmark's play-off (`C216`) is `S1` and `S4`. So the World Cup without `S3` keeps the names of its other stages.

## "Sorter": what the files have

- The paper's detector is "SETUP stage with standings_sort". The key is on 3 SETUP stages and on 69 groups of SETUP stages. The three stages are the World Cup's `S1` (`TEAMRATING`), the U.S. Open Cup's `S1` (`PREVRANK`) and the Sudamericana's `S3` (`COUNTRY`).
- On groups: `TEAMRATING` on 55, `UEFACOEF` on 8, `COUNTRY` and `PREVRANK` on a few, and the two pots of third-placed clubs with a list (`POINTS`, `GOALDIFF`, ...).
- 38 of the 55 `TEAMRATING` pots are in a stage that also says `advance_randomdraw 1`: the Copa del Rey's pots of two, each drawn out of a bigger pot and handed on as place 2 v place 1. So the key there orders the two clubs of a tie that was drawn.
- **What the game does with the key on a pot is not confirmed.** The dry run ranks a pot by it (CLAUDE.md §8). `COUNTRY` and `PREVRANK` are not ranks a file gives, and `UEFACOEF` is in no file (CLAUDE.md §12 item 5). A sentence on a card says "ordered by ...", and says so when the order is one CompForge cannot work out.

## "Dead": what the files have

- **19 SETUP stages have no group.** All are the opening stages of the eleven play-off competitions (CLAUDE.md §4.8). Eleven carry `advance_calccompavgs 1`, which is a rule key. Eight carry nothing but `match_stagetype SETUP`: nothing goes in, nothing comes out, nothing names them, and they have no schedule rows. Three play-offs do without one (Austria, Denmark, Romania). What an empty stage does in the game is not known.
- **13 groups have places and nothing that fills them:** the 11 pre-season tournaments and the two friendlies. The game fills those itself (CLAUDE.md §4.5), so they are not dead.
- **Two pots have nothing going out,** both in the EC Qualifiers (`S2/G2`, six places, and `S3/G1`, sixteen). `UpdateTable` reads every place of both: with the group's two they are the 24 places the EURO's pots take. They are not dead either.
- Every other group of stock has rows in and rows out, or is played.

## What the nine jobs do not cover

- **A pot that only holds clubs for a draw.** 139 of the 296 pots are left by `#0` rows alone, and 17 more are in a stage with `advance_randomdraw 1` and are read by place. Such a pot need not be an entry pool, a sorter or a pass-through: it is what a draw is made from (the FA Cup's "Round 1 draw", the World Cup's seven pots). The paper has "Draw target" for where a draw lands and no job for where it comes from.
- **A group that only holds other groups.** Six groups have no places of their own: the sections of the EFL Trophy (`C203/S4/G1` and `G2`, `S6/G1` and `G2`) and the two conferences of MLS's `S4`. The EFL Trophy's carry the two keys that keep clubs of one group apart.
- **The 13 groups the game fills itself** (above).

Each gets a job of its own in the analyzer, and CLAUDE.md says that those are Claude's.

## Where the paper differs from what was decided or built

Noted here and put to Samer. Until he says otherwise, the earlier answer stands.

1. **§5 says Transfermarkt and TM ids.** Samer decided on 3 Dec 2026 that the source is Wikipedia and Wikidata (CLAUDE.md §9). Crest pictures, sponsors, kit makers, stadium capacity and squad values are not read today. Each new thing to fetch needs his word on the source first.
2. **§5 says "reserved like 9001".** Since 5 Dec 2026 Egypt's asset ids are 1336 and 9002 to 9004, and 9001 is kept for nothing (CLAUDE.md §4.9).
3. **§2.3 says new competitions are built lean.** Today every template is proven by taking its stock original out and building it again row for row, and KNOCKOUT.md decided "stock templates only". A lean template is no longer its original row for row. It is the paper's own question 3.
4. **§4 describes a simulator that is not the one that was built.** The dry run tilts its results by `overallrating` alone, plays what the files describe in the order of the files, and leaves out what nobody knows. A club CompForge makes has its like-club's ratings. The paper says to list the gaps before anything is changed.
5. **§1 and §2.1 take `advance_2026_wc_third_place_setup` as known.** CLAUDE.md §4.2 has it INFERRED, from KNOCKOUT.md, and the dry run does not apply it. A card says what the key is taken to do and that no test in the game has shown it.
6. **§1's sentence for a sorter** says "ranks teams by rating". See "Sorter" above.
7. **KITS.md is not in the repo.** The kit maker (M6) was built from CLAUDE.md §10.

## The World Cup's lists and the game's national teams (for question 4)

- The game has 51 men's national teams: list 78 of `teamnationlinks`. **The World Cup's five lists are those 51, every one.** By the confederation `nations` gives them: UEFA 27, CONMEBOL 8, AFC 8, CAF 5, CONCACAF 2 (Mexico and the United States), OFC 1 (New Zealand, which is in the AFC list).
- So CAF's "fixed 5" are all the African national teams the game has. The nine places CAF had in 2026 would take four national teams that are not in the game, and CONCACAF's six would take four more.
- The game's World Cup is first played in 2030 (`schedule_year_start 2030`, every four years; CLAUDE.md §4.6). Who qualifies for that one is not known to anybody yet.
- The pots are a list of rows, not a rule: UEFA's 27 are split 6, 6 and 15, and each of the twelve groups names the two pots its third and fourth club come from. CAF's pot feeds five groups. Another number of clubs in a list is another draw, and stock has one World Cup to copy.
