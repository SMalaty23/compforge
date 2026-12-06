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
