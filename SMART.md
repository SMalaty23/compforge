# Smart engine — understand it, simplify it, keep it updated

<!--
Samer's paper, as he pasted it into the chat of another session on 6 Dec 2026. The words are
his. Only the Markdown was put back by Claude: headings, tables and lists (the numbers on the
steps of §3.1 and on the questions of §7 are part of that; the paste had lost every list
mark). What Claude found when checking the paper against the stock files and against what
CompForge already does is in the part "Checked against the stock files", under its own
heading. What was built from the paper is in the last part, "As built".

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

---

# As built (Claude, 6 Dec 2026)

Written by Claude, not by Samer: what CompForge does with §1 and §2 of the paper (milestone M5c). The rules are in CLAUDE.md: §6 has the engine, §7 the screens, §8 the dry run, §12 what Samer answered and what is open. The paper's competition numbers are object ids; this part uses the addresses of the table under "What holds".

**§3, the sync engine (M5d), was built on 7 Dec 2026:** the part "As built: §3" at the end of this file. Of §4 to §6 Samer picked on 6 Dec 2026 what is to be closed (CLAUDE.md §12): nothing of the simulator's for now; cups, sponsor and kit maker and crest pictures for the scraper; the rows each block writes, a collector block and an exit to a continental cup for the Builder. Of those, sponsor and kit maker are read since 7 Dec 2026; the Builder's three since 7 and 8 Dec 2026 (below); the others are not built yet.

**§6, the Builder's blocks: the three things Samer picked there were built on 7 and 8 Dec 2026** (the rows each block writes, a collector block, an exit to a continental cup). The part "As built: §6" at the end of this file has them.

## §1, the analyzer

- **The done-when holds.** Every stage and group of stock has a job, and none is unknown: 104 competitions, 440 stages, 1,357 groups. Samer was shown the sentences of every stage of the World Cup and of the Champions League on 6 Dec 2026 and said of both: "Yes, they read right".
- **The nine jobs are the paper's. Four more are Claude's,** for what "What the nine jobs do not cover" lists: Draw pot (a draw is made from it), Relay (it takes clubs by place and deals them on by place; stock has none), Section, Filled by the game.
- **Where a detector is not the paper's own words:**
  - *Sorter:* `standings_sort` on a pot or on its SETUP stage, since the key is on 69 groups and 3 stages.
  - *Special rule:* any of eight keys that change how clubs are placed, not the World Cup's alone.
  - *Pass-through:* the paper's definition, and a key on the pot's stage counts for the pot. That gives the 14 of the table above.
  - *Dead:* a pot nothing enters; a pot nothing leaves while no place of it is kept at season end and it has no rule key; a stage with no group that carries nothing but its type.
- **The chips and the sentences are on all three boards,** as the paper asks: the Structure view, the Builder and the Bracket.
- **The sentences are made from the files and say what is not known.** The paper's examples next to what the app says:

| the paper | the app |
|---|---|
| "Receives the 51 entrants from 5 fixed lists" | "5 pots of 2 to 27, 51 places. Each is an entry pool: 51 named teams. Each is put in order by TEAMRATING (read as overallrating of teams.txt)." |
| "Splits UEFA's 27: odd ranks 1–11 → pot A, even 2–12 → pot B, 13–27 → pot C" | on UEFA's list: "Places 1, 3, 5, 7, 9 and 11 go to S2/G1, places 2, 4, 6, 8, 10 and 12 go to S2/G2 and places 13 to 27 go to S2/G3." |
| "Each group draws 1 from pot A/B, 1 from pot C, 2 from other confederations" | on the first pot of `S3`: "4 teams are drawn into it: 1 from S2/G1, 1 from S2/G3, 1 from S2/G4 and 1 from S2/G5." |
| "Ranks the 12 third-placed teams across groups" | "Takes the teams placed 3rd in 12 groups of S4. Ranks its 12 teams by what they did in S4 (POINTS, GOALDIFF, GOALSFOR, WINS): the whole record comes along (advance_standingskeep). Places 1 to 8 go to S5B/G1. Nothing reads places 9 to 12: those teams are out." |
| "Places the best 8 thirds into the R32 with the 2026 matrix" | "Carries advance_2026_wc_third_place_setup with S4: taken to seat the best third-placed teams by FIFA's table of combinations for 2026. That is KNOCKOUT.md's reading; no test in the game has shown it and the dry run does not apply it." |
| "Copies its teams 1:1 into Group A. Does nothing else." | "Copies its 4 teams 1:1 into S4/G1 (Group A). Does nothing else." |
| "Nothing enters / nothing leaves" | "Holds no group: nothing enters it and nothing leaves it. What an empty stage does in the game is not known." |
| "12 groups of 4, single round" | "12 groups of 4, single round." |

- **The pot the paper calls "knocked out by a random draw" says so:** "A draw is made from it: 12 of its 15 teams are drawn into 12 groups of S3. 3 are never drawn: nothing takes them on."
- **Found while the sentences were written: a draw that only settles an order.** After the round of 16 the Champions League, the Europa League and the UECL each have a pot of two for every tie. A draw is made from it, but both clubs go into the one tie, so who meets whom is fixed. The sentence says so.
- **Computed for each competition,** as the paper asks: its setup stages, its pass-throughs, what is dead, the lines that would go, and the who-can-meet-whom matrix (entry pool against entry pool for every played stage, with the stage a protected draw keeps apart). The matrix has no view of its own; it is one part of the check.

## §2, the simplifier

- **The done-when holds.** The World Cup simplifies to 4 setup stages and passes the check. The Champions League and the EC Qualifiers show their pass-throughs. The golden test passes on stock as it is: the simplifier only reads the loaded files, and a simplification is an operation of a project.
- **§2.1, the World Cup, as the paper has it.** `S3` and its twelve pots go, the 48 draw rows name the twelve groups, the 48 copy rows and the 48 standings rows go, and so does the stage's one settings row. That is 13 objects and 110 lines. **The paper's "(−13 rows)" are the 13 lines of compobj.txt.** No stage is renamed.
- **§2.2, the three rules.**
  - *Pass-through collapse* is the only rule that ever takes anything out. Its proof pattern is looked up in the files each time: for the World Cup, the 72 rows that are a draw out of a pot straight into a table.
  - *Dead removal* takes nothing out. Every dead thing of stock is the empty first stage of a play-off, and nobody knows what the game does with one. Samer was asked on 6 Dec 2026 and picked "Show only".
  - *Duplicate sorter* is a suggestion only, as the paper says. Stock has none.
- **"Never simplify"** is kept by what a pass-through is (a sorter, a collector, a pot with a rule key, a fill target and anything a settings key or `UpdateTable` names is none) and by the simplifier itself (a pot splitter stays).
- **More stays than the paper's list asks for,** each with its reason on screen (CLAUDE.md §6 has all of them). Stock's two cases: the Champions League's `S11/G1` and the EC Qualifiers' `S2/G1` are pass-throughs by the paper's rule, and taking either out would leave a stage whose groups start at `G2`. Stock has no such stage, so CompForge shows them and takes neither out.
- **§2.3, the policy.**
  - *Stock competitions:* a note "Could be simplified: 13 objects and 110 lines fewer, and nothing changes." with a "Simplify..." button that opens the before and after. Nothing is ever taken out by itself. The note is the simplifier's own and no validator issue, so the validator's counts stay as they are.
  - *New competitions* are **not** built lean. Samer picked "Stock shape, Simplify button" on 6 Dec 2026: they are built like their stock originals and get the same note and button. As it turned out, no format of the Builder has anything to take out: a format copies its original from the part that is played on, and the World Cup's pots lie before its group stage. A board put together by hand can have such a pot.
  - *The equivalence check* is the paper's five (the entrants, the pots, who can meet whom, every team's path, the competition's table) and three around them: nothing else in the files changes, the validator says the same before and after, and the dry run plays the competition 20 times before and after with the same seeds and gets the same games. Anything that differs refuses the simplification, with the reason.
  - *The log* is the project's own list, which an export writes into `project.json`; there is no file called changes.log. *Undo* is one click, on the competition and in the validator's panel.
  - Added: a project records what went, and every time it is built the check is made again. A simplification that can no longer be made is not applied, says why, and holds the export until it is taken off.
- **"Equivalent" is by the dry run's reading of the files:** the same club in every place of every group that stays, whatever the draws and the results are. It is not a test in the game. Whether the game plays the World Cup without `S3` as it plays stock's, only a test there can say (CLAUDE.md §12 item 43).
- **Command line:** `compforge simplify <project> [<competition>]` lists what the simplifier finds and, for one competition, the check part by part. It writes nothing.

---

# As built: §3, the sync engine (Claude, 7 Dec 2026)

Written by Claude, not by Samer: what CompForge does with §3 of the paper (milestone M5d). The rules are in CLAUDE.md: §4B has what a club that changes league gets, §6 the engine, §7 the update list on the Import screen, §9 the snapshots and the scraper, §12 what Samer answered and what is open.

**What Samer decided besides the paper** (CLAUDE.md §12): the real world is read again "Only on a button" (6 Dec 2026). On 7 Dec 2026: an update moves a club between "Imported leagues only"; what counts as set by hand is "My picks and hand changes"; the league badge on a kit's sleeve: "Leave it alone"; snapshots are "Files in data/snapshots". Everything else below is Claude's.

## The done-when

**It holds.** One refresh is made from two bundles written by hand, the two leagues of a made-up country a year apart (`apps/desktop/test/bundles/reading-1.json` and `reading-2.json`; no club in them is real). A test takes it through everything a real one goes through (`apps/desktop/test/update-bundles.test.ts`): the scraper's own loader fills a database of its own and keeps a snapshot after each reading, the dev server hands the world over, and the list is planned, applied, checked and undone.

- **The refresh:** three clubs go up and three go down, one club is renamed, one is new, one is gone, and the name on one shirt is another. A year has gone by, so both leagues also have a new final table and a new season.
- **The change list** has 14 changes: 6 clubs that changed league, 1 new club, 1 new name, 2 final tables, 1 sponsor, 1 club that is gone, 2 new seasons. 11 are automatic, 1 needs Samer (the club that is gone) and 2 are on the queue (the new club and the sponsor).
- **It applies cleanly** as one batch, and the validator has no error. **The dry run of two seasons** finds nothing to fix.
- Undone, the project is as it was, built from the first reading again.

The paper's refresh is "promote 3 clubs, rename 1, add 1 new club, change one sponsor". Three clubs cannot go up without three coming down while both leagues keep their size, and the new club takes the place of one that is gone. So the test's refresh has those too.

## §3.1, the flow

| the paper | the app |
|---|---|
| 1. Refresh: the scraper updates world.db (manually, or "check for updates" on launch). A snapshot is kept per refresh. | "Check for updates" on the Import screen, and nothing on launch: Samer picked "Only on a button". The app makes no network call, so its dev server starts the scraper. A snapshot is kept after every reading that changed the database, as a file in `data/snapshots/`; a reading that changes nothing keeps none. |
| 2. Diff: compare the new snapshot with what the project was built from. | A project records the snapshot it was built from. `diffWorld` compares that reading with the database as it is. A project that names no reading is set against the newest one it agrees with, and where there is none, against the database alone: the list then says what differs and cannot say what changed. |
| 3. Change list: grouped by type, each change showing what it touches, auto-fix or needs Samer, and a preview. | The panel "Updates": the paper's types as groups, a pill on each change (Automatic, Needs you, Queue), "What it does" in sentences that name the file, and "Show the rows it touches". |
| 4. Apply the selected changes → regenerate the affected rows → validate → simulate 2 seasons → done. Undo is per batch. | "Apply N changes" applies the ticked ones as one batch. The project is built again from its designs, then the validator and a dry run of two seasons look at it, and the batch's card says what they found. "Undo" takes the newest batch back. |

- **The list is the project set against the file.** What an update can do is worked out from where the project and the world database differ today, league by league. The change of the reading that explains a difference gives it its words and its group. It is what "Bring it up to date" did for one league, taken apart change by change and across leagues, so that a club can go from one imported league to another. That button is gone.
- **A check that finds something does not take the batch back.** The card says what was found, an error holds the export as it always does, and "Undo" is one click.
- **Undo leaves alone what was changed since.** A batch records what it did, part by part. A part goes back only while it is still as the batch left it, and the card names what stayed.
- **The project moves on to the newest reading when nothing of the list is left.** Until then what was left unticked is listed again.

## §3.2, the change types

| the paper's change | how it stands | what the app does |
|---|---|---|
| Club promoted / relegated | automatic, as in the paper | Between two leagues that are both imported (Samer). A club CompForge makes keeps its team id, its players and its names, and `leagueteamlinks` gets its new league, the league it came from and its place there, as stock has it for a club that changed league. A club of the game only changes league. |
| League size changed | needs Samer, as in the paper | The league's table gets the file's number of places, and the league is built again from it. |
| New club appears | queue, as in the paper | A club that is in the game goes into the league. A club that is not is made when the change is ticked, like the club the rule gives it and with its squad list. |
| Club renamed / new short name | automatic, as in the paper | A club CompForge makes gets its `teamname` and its names to add in FET again. |
| New season final tables | automatic, as in the paper | The places an imported league keeps (initteams), and where the clubs CompForge makes finished last season. |
| Cup winners / continental winners | | Not read: the scraper reads leagues only, and no cup is in the world database. |
| Kit / sponsor / kit-maker change | queue, as in the paper | Other colours go to `teams`, and no kit changes: since KITS.md a kit is made from the picture of the real kit, not from the club's colours (until 8 Dec 2026 the kits the rule had painted were painted by it again). Kit maker and sponsor are read and noted with the club. |
| Crest changed | | Not compared: crests are read on their own since 8 Dec 2026 ("Read the crests" on the Kits and Import screens since 9 Dec 2026; `npm run scraper -- crests`, CLAUDE.md §9), and two readings are not compared for them yet. |
| National-team entrants | | Not read (CLAUDE.md §12 item 40). |
| Club removed / dissolved | needs Samer, as in the paper | A club CompForge makes is taken out of the project whole. A club of the game goes out of the league and is where FET has it again. |

**Where a row of the table is not what the app does:**

- **Promoted / relegated.**
  - *"FillWithTeam rows that name it"* are not written again. A competition that names the club by hand keeps it, and the change says where ("It is named by hand in ...: it stays there."). Whether the club belongs there after it changed league is for Samer to say.
  - *The sleeve badge* is left alone: Samer picked "Leave it alone". In stock the badge goes with the club: the 57 clubs that changed league carry their new league's id on 161 of their 183 kits. A league CompForge writes has no badge picture in the game.
  - *"cup entry round (InOrder tier)"* follows by itself: a cup that takes whole leagues takes the club with its new league.
  - *initteams* is the final table's change, a change of its own in the same list.
  - A club that comes from or goes to a league that is not imported is listed as new or as gone.
- **League size.** The paper lists schedule rounds and dates, promotion and relegation counts, zones, play-off feeds and the 64-club cap. The app sets the table's places. The calendar's rounds come out of the size when the league is built again. Zones and play-offs are whatever the design has, and an imported league has none (CLAUDE.md §7). The validator holds the export while a league has another number of clubs than places, or more than 64.
- **New club.** There is no queue to FET: CompForge writes the club into the tables itself (CLAUDE.md §4B). To make it like another club than the rule's, the change is left unticked and the club is made on its league's panel. A new club has its like-club's kit rows until it is painted on the Kits screen: there is no kit "create" queue of its own.
- **Renamed.** The names go to `strings_to_add.txt`, as every new name does. A club of the game keeps its own name: the change is listed as one an update does not apply.
- **Kit / sponsor / kit maker.** KITS.md is not in the repo. Nothing in an export is made from a kit maker or a sponsor yet: a painted kit has a blank maker's logo and no sponsor on the shirt (CLAUDE.md §10). So such a change is noted in the project and changes no row. Both are read from two places. The first is the one Samer picked, a season page's "Personnel and kits" table. The second, a club's own page, is Claude's addition, because the season pages of Egypt's league have no such table.
- **Removed.** The paper: "the validator blocks export until it's replaced". It does: a league that lost a club has more places than clubs until another club comes or its size is changed, and a competition that names the club by hand names a team no table has.

**Five kinds the paper's table does not have.** Three are groups of the list: a new season (automatic), a founding year (automatic), and what was decided about clubs since the project was built (automatic). Two are changes of the reading that an update does not apply, said under the list: a league the source has now and had not, and a squad list that changed. A club CompForge makes keeps the players it was made with (CLAUDE.md §12 item 44).

## §3.3, the rules

- **"Nothing changes without a visible diff."** Every change has "Show the rows it touches", and the list has "Show the rows of the N ticked changes". The project is built as the change would leave it, and what an export would write is set against what it writes now: a compdata file line by line, a table row by row with the cells that change, and the names to add. The rows are in the panel and not in Compdata view, as the paper has it: Compdata view shows the lines of one competition as they are, and most rows an update touches are rows of the tables.
- **"Updates never overwrite Samer's manual edits without asking."** A project has no hand-edited rows, so Samer was asked what counts: his picks and hand changes. How each is kept:
  - a rival he picked stays when a club changes league, on both sides;
  - the place of last season he picked for a club is left alone by a new final table, and a change of its own, which needs him, offers the file's place;
  - a kit he changed or added by hand stays when a club's colours change, and that change then needs him;
  - a club he put into a league by hand is not among the clubs the import brought, and no update touches it;
  - a league's size always needs him, and says what he set.
- **"Every applied batch is versioned (project history)."** The project keeps its newest 20 batches, each with when it was applied, the two readings, its changes in words and what the checks said, and its log gets a line for every batch that is applied or undone. Both are written into `project.json`. "What changed since last week" is the panel's "History".

## Not built, or not tried

- Cup winners, crests and national-team entrants: no reading brings them.
- A club between an imported league and a league of the game: Samer picked "Imported leagues only".
- A made club's players following its squad list, and refusing a change for good so that it is not listed again (CLAUDE.md §12 items 44 and 45).
- Taking an older batch back once the newest one was undone. The batches keep what that takes; the panel has no button for it.
- The Tauri window: it cannot read the world database.
- Samer has not tried the panel in his own window, and nothing an update writes has been imported in FET or seen in the game (CLAUDE.md §12 items 46 to 48).

---

# As built: §6, the Builder's blocks (Claude, 8 Dec 2026)

Written by Claude, not by Samer: what CompForge does with §6 of the paper, the table "Builder blocks → exact rows". The rules are in CLAUDE.md: §6 has the engine, §7 the Builder, §5 the validator's one new warning, §12 what Samer answered and what is open.

**What Samer decided besides the paper** (CLAUDE.md §12). On 6 Dec 2026 he picked three gaps from a list made against this section: "Rows for each block", "Collector block" and "Exit to a continental cup". On 7 Dec 2026: a collector on a board may be "Any size", and for the continental exit "Exit adds the way in".

## The table, row by row

It is about the format "From blocks", where a competition is put together by hand. The other formats of the Builder copy a stock competition whole.

| the paper | a board |
|---|---|
| League table: compobj (stage + group), settings (match_matchsituation=LEAGUE, standings_sort…, info_slot_*), standings slots, schedule, Clear/UpdateLeagueStats + UpdateTable tasks | as the paper has it. `info_slot_*` is written for the places its exits stand for |
| Groups: LEAGUE stage + N groups, num_games, standings, schedule | as the paper has it |
| Knockout round: KO1LEG/KO2LEGS stage, 2-slot groups, match_endrule…, advancement winners → next round | as the paper has it. The rows that take its clubs on are the round's own |
| Draw / pots: SETUP stage + pot groups, #0 advancement, advance_random_draw_event, advance_maxteamsgroup + advance_maxteamsstageref when protection is needed | the first three, with `advance_randomdraw` on the pot's own stage. A board never writes the two protection keys: a draw that would need them is refused (KNOCKOUT.md), and the protected draw is a way of the format "Groups, then knockout" |
| Collector (thirds): SETUP group with advance_pointskeep (default, Samer) + standings_sort | built 7 Dec 2026, in any size (below) |
| Exit promotion / relegation: info_league_promo/releg, play-off comp + schedule_forcecomp when needed | `info_league_promo` or `info_league_releg`. A play-off is a design of its own (the two play-off formats), and it is the one that writes `schedule_forcecomp` on its league |
| Exit continental: entry rules in the continental comp (TEAM_ENTRY.md) | built 8 Dec 2026 (below) |
| Entry blocks: TEAM_ENTRY.md §5.2 | the seven entry blocks a board has since 5 Dec 2026 |

## The rows each block writes

- **The paper's line holds on a board:** "Each block's inspector shows exactly these keys, with the stock value it was cloned from." A picked block lists its lines file by file with their line numbers, grouped by the stock competition the same row is in, or a row like it where the value is the board's own.
- **Every line is one block's or the competition's own,** so the lists add up to the whole competition, none twice and none missing: 115 lines for the Scottish Cup laid out as blocks, 157 for the Liga MX Apertura.
- **"The stock value it was cloned from" is looked up, not remembered.** A row is searched for in the loaded files each time: first in the competitions a board's rows were copied from, then everywhere else. Every line of those two boards is in stock, the same but for the ids, all but the days of the calendar, which are CompForge's own rule.
- **"Writes on export counts them live"** as before. The competition's own form now says how the count splits by block.
- **Where the table does not say whose a line is, it is Claude's:** `info_slot_*` is the table's or the tie's and not the exit's (the paper has it under "League table"); an advancement row is the block's that the club leaves; a draw's `advance_random_draw_event` is the pot's, though it is written on the round.

## The collector

- **The paper's line is what it writes:** a SETUP group with `advance_pointskeep` naming the group stage and `standings_sort` rows, which is the EURO's pot. The World Cup's key, `advance_standingskeep`, is a choice.
- **Any size** (Samer, 7 Dec 2026). KNOCKOUT.md kept such a pot to the two sizes stock has. On a board it now takes one place of every group of a group stage and hands on its best n. The validator warns about a size stock does not have, where it refused one before: nobody has seen the game play it.
- **The rematch stays as KNOCKOUT.md accepts it:** a club that comes by its rank can meet a club of its own group again. With three groups and the best two third-placed clubs, the dry run had it in some of 12 runs and not in all.
- **Not written:** the World Cup's own stage and key for the best 8 of 12. The format "Groups, then knockout" copies the World Cup whole.

## The continental exit

- **The paper's line:** "entry rules in the continental comp". In its own competition the exit writes only a label next to its places (below). It names a continental competition of the project, and a button adds the row to that competition's ways in: the league's top n with a cap of n (ENTRY.md §2.7), or the winner of the final with a league to fall back on (ENTRY.md §2.5).
- **Never by itself:** the row is added when Samer presses the button. The form then names the clubs it brings as the files stand.
- **The league's own page** says where its top places lead, for every league a row with a cap reads, stock's own included.
- **A label next to its places** (Samer, 8 Dec 2026: "Write the label"): `acl` or `uel`, the two stock has, or none. Unless another is picked, it is the one stock writes for the same places: `acl` for a league table's places, `uel` for a cup's winner. The champion's place keeps its own label alone, as on stock's three Asian tables. The game has no text for an African cup (CLAUDE.md §4.8), and what it does with a label beyond showing it is not known (§12 item 42).
- **Not possible:** places in the game's own UEFA cups, which go by coefficient rank (CLAUDE.md §12 item 5).

## Not built, or not tried

- A continental exit for a design that is no board. An imported league is of the format "League"; its row is added on the cup's own list.
- Taking the row out of the other competition when its exit is taken off the board.
- Nothing of the three has been imported in FET or seen in the game, and Samer has not said that he tried them in his own window.
