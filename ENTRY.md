# Team entry — every way FC 27 puts teams into a competition

<!--
Samer's paper, as he pasted it into the chat on 4 Dec 2026. The words are his. Only the
Markdown was put back by Claude: headings, tables, lists and code blocks. The bold the
catalog speaks of ("Bold = a value that is NOT a league asset id") did not come through the
paste, so no cell is bold here. What Claude found when checking the paper against the stock
files and against what CompForge already does is in the last part, under its own heading.

Two names differ from this repo: the paper's KNOCKOUT_QUALIFICATION.md is KNOCKOUT.md here,
and CLAUDE.md §0 has seven rules here. Its "rule 8" is the decision of KNOCKOUT.md: stock
templates only.
-->

Companion to CLAUDE.md and KNOCKOUT_QUALIFICATION.md. Read it before touching the Builder's Entry blocks.

Why this exists (Samer, Dec 2026): the current build only writes FillFromLeague. Stock FC 27 uses 10 different fill actions, plus a few settings and cross-competition rows. Without them CompForge can't build:

- cups with invited or fixed clubs
- super cups
- continental cups
- national-team tournaments
- anything with "cup winner, or the next team in the league if the winner is already in"

Everything below comes from the stock files in reference/stock/ and reference/db/. Labels mean the same as in CLAUDE.md:

- CONFIRMED: the column meaning is proven by the data itself (sums match, ids resolve to the right names).
- INFERRED: the best reading of runtime behaviour, not yet proven in-game.

Per CLAUDE.md §0 rule 8, new comps still clone a stock comp's entry rows. This doc tells you what each row means, so the app can show it, edit it and validate it.

## 0. TL;DR — the full catalog

tasks.txt columns: comp, when, action, target, p1, p2, p3. Every fill runs at when = start. target is always a group (level 5), usually inside a SETUP stage.

| action | p1 | p2 | p3 | stock uses | one-line meaning |
|---|---|---|---|---|---|
| FillFromLeague | league asset id | 0 | 0 | 62 | all clubs of a DB league |
| FillFromLeagueInOrder | league asset id | 0 | 0 | 12 | all clubs of a league, in table order |
| FillWithTeam | slot (1-based) | team id | 0 | 165 | one exact club / national team into one exact slot |
| FillFromCompTable | comp id (compobj) | count | 0 | 25 | top N of another comp's final table (winner first) |
| FillFromCompTableBackupLeague | comp id | backup league asset | count | 26 | cup winner(s); if already in, next team from that league |
| FillFromCompTablePosBackupSameLeague | comp id | count | 0 | 1 | like above, backup = the winner's own league |
| FillFromLeagueMaxFromCountry | league asset id | count | max per country | 19 | next N from a league, capped per nation |
| FillFromTopCoefficientCountry | country coefficient rank | count | max per country | 212 | UEFA-style: the Nth-ranked country sends N clubs |
| FillFromTopYear5CoefficientCountry | country rank (one-season coef) | count | 0 | 2 | UCL "European performance spots" |
| FillFromSpecialTeamsWithNation | count | nation id | 0 | 40 | clubs with no league in game (Brazil, Rest of World…), via teamnationlinks |

Stats tasks: ClearLeagueStats, UpdateLeagueStats, UpdateMultiGroupLeagueStats and UpdateTable (§3). Ways in without a task: advancement rows across comps, schedule_forcecomp, and info_special_team_id (§4).

Bold = a value that is NOT a league asset id. Only the compobj ids get remapped on renumber (§6).

## 1. How filling works (read this first)

- Fills run at season start, in file order (INFERRED: every comp's fill rows are grouped and ordered deliberately in stock).
- A fill adds teams into the next free slots of target, slot 1 upward. The exception is FillWithTeam, which names its slot.
- Already-placed teams are skipped (INFERRED, strong). The proof is Copa del Rey (comp 1322):
  - G3 (4 slots) gets the 4 Supercopa clubs: FillFromCompTable La Liga top 2, plus FillFromCompTableBackupLeague Copa finalists 2.
  - Then FillFromLeague 1324 ← La Liga (53), then ← Segunda (54), then FillFromLeague 1325 ← Segunda (54).
  - G1 has 18 slots, G2 has 20 and G3 has 4: 18 + 20 + 4 = 42 = 20 La Liga + 22 Segunda. La Liga's 4 Supercopa clubs are skipped, so G1 tops up from Segunda, and G2 takes the rest of Segunda. Nobody appears twice.
- A fill stops when the target is full (INFERRED). AFC Contl Cup (1655) writes rows for 4 + 4 + 4 + 2 + 1 + 2 = 17 teams into a 16-slot group, so the last row only fills what's left. The same thing lets stock write fallback rows that only matter when an earlier source came up short.
- Cross-comp skipping: advance_teamcompdependency <comp> makes this comp resolve after another. UEL depends on UCL (135) and Sudamericana on Libertadores (1727), so teams already in the parent comp are skipped (INFERRED from how the UEL coefficient rows only make sense if UCL clubs are excluded).
- The source pool must exist in the DB.
  - League asset ids are leagues.txt leagueid.
  - The clubs come from leagueteamlinks.
  - National teams and "special" clubs come from teamnationlinks (§2.10).

## 2. Every fill action in depth

### 2.1 FillFromLeague — all clubs of a league (the only one built so far)

```
818,start,FillFromLeague,820,13,0,0        Premier League comp 818 → its group 820 ← league 13 (20 clubs)
1322,start,FillFromLeague,1324,53,0,0      Copa del Rey → G1 ← La Liga (skips clubs already placed)
```

- p1 = leagues.txt leagueid (CONFIRMED: 13 = England Premier League, 53 = Spain Primera, 2149 = Indian Super League).
- Order inside the group is not by table (INFERRED). Use InOrder when order matters (seeding, byes).
- Every plain league uses it with ClearLeagueStats (start) + UpdateLeagueStats (end) + UpdateTable rows (§3).
- Builder block: Entry · whole league. Pick a league from the DB, show its club count, and warn if count ≠ slots (unless it's a deliberate spill like Copa del Rey).

### 2.2 FillFromLeagueInOrder — a league in table order

```
511,start,FillFromLeagueInOrder,513,61,0,0   FA Cup R1 pool ← League Two (24)
511,start,FillFromLeagueInOrder,526,60,0,0   R2 pool       ← League One (24) + 16 R1 winners = 40
511,start,FillFromLeagueInOrder,549,14,0,0   R3 pool (64)  ← Championship (24)
511,start,FillFromLeagueInOrder,549,13,0,0                 ← Premier League (20)  (+20 R2 winners = 64)
```

- p1 = league asset. Teams arrive best-first by last season's finish (INFERRED).
- This is how tiers enter a cup at different rounds. Use it for the Egypt Cup.
- Builder block: Entry · league by tier → round. You pick the league and the round it joins. The app checks that league clubs plus winners of the previous round equal the round's slots.

### 2.3 FillWithTeam — individual teams ⭐ (what Samer asked for)

```
1849,start,FillWithTeam,1851,1,1013,0     Argentina Apertura, Zone A, slot 1 = San Lorenzo
1849,start,FillWithTeam,1851,2,…            … 15 named clubs into Zone A, 15 into Zone B
1566,start,FillWithTeam,1568,1,<id>,0     U.S. Open Cup: 27 MLS clubs by name (stage sorted by PREVRANK)
1,start,FillWithTeam,3,3,111130,0        Men's Int. Cup (WC): CAF pot, slot 3 = Egypt national team
119,start,FillWithTeam,121,1,1318,0      EC Qualifiers: pot 1 = England, Italy, Spain, Germany…
```

- p1 = slot number, 1-based (CONFIRMED: rows run 1..n and n = the group's standings count, e.g. Zone A 15/15, U.S. Open Cup 27/27, WC CAF pot 5/5).
- p2 = team id from teams.txt (CONFIRMED by name lookup). National teams are ordinary team ids (Egypt = 111130).
- p3 = always 0.
- Stock uses it for:
  - (a) national-team tournaments: pots by confederation or seeding
  - (b) fixed groups that a table can't produce (Argentina's zones)
  - (c) cups whose entrants aren't a whole league (U.S. Open Cup's MLS list)
- ⚠️ It never updates itself. A relegated club stays in its hard-coded slot next season. Stock only uses it where nobody goes down (Argentina has no info_league_releg) or where the list is national teams.
- Builder block: Entry · pick teams. This is the team picker:
  - Search all teams.txt by name, nation or league, with crest, rating and current league.
  - Drag clubs into numbered slots, or paste a list of names/ids.
  - "Fill from league as a starting point, then edit" converts a league's current clubs into fixed rows.
  - Show each team's current league, and warn if that league has promo/releg (see validator).
  - National teams get a filter: teamnationlinks league 78 = International (men), 2136 = International Women.

### 2.4 FillFromCompTable — top N of another competition

```
132,start,FillFromCompTable,134,135,1,0    UEFA Super Cup ← UCL winner (1)
132,start,FillFromCompTable,134,234,1,0                   ← UEL winner (1)
135,start,FillFromCompTable,137,135,1,0    UCL holder gets its own slot next season
1314,start,FillFromCompTable,1316,1422,2,0 Supercopa ← La Liga top 2
85,start,FillFromCompTable,87,119,6,0      EURO pots 1–4 ← EC Qualifiers table, 6 each (4×6 = 24)
```

- p1 = compobj id of the source comp → remap on renumber (already in TASK_PARAM_REFS).
- p2 = how many, taken from the top of that comp's comp table (INFERRED, strong: Supercopa's 2 + 2 = its 4 slots; EURO's 4 × 6 = the qualifier table's 24 slots). Successive rows keep taking the next teams.
- The "comp table" is not the league standings. It is the ranking that comp's own UpdateTable rows write at season end, seeded at career start by initteams.txt (§3). No UpdateTable rows means nothing to fill from.
- Builder block: Entry · from another comp (source comp, how many). Show who's in that table right now, from initteams.

### 2.5 FillFromCompTableBackupLeague — cup winner, with a league fallback

```
234,start,FillFromCompTableBackupLeague,236,511,13,1   UEL ← FA Cup winner; if already in, next from Premier League (13)
1314,start,FillFromCompTableBackupLeague,1316,1322,53,2 Supercopa ← both Copa finalists; fallback La Liga
1727,start,FillFromCompTableBackupLeague,1729,1849,353,1 Libertadores ← Apertura champion; fallback Argentina league
```

- p1 = compobj id (remap), p2 = fallback league asset, p3 = count.
- Fallback = the best-placed club of that league who isn't already in (INFERRED).
- This is "Egypt Cup winner → CAF Confederation Cup, or the next league team".
- Builder block: Entry · cup winner (fallback: league).

### 2.6 FillFromCompTablePosBackupSameLeague

```
234,start,FillFromCompTablePosBackupSameLeague,236,313,1,0   UEL ← UECL winner; fallback from the winner's own league
```

- p1 = compobj id (remap), p2 = count. The fallback league is whichever league the winner plays in (INFERRED from the name; only 1 stock use).
- Use it when the source comp is continental (winners can come from any country).

### 2.7 FillFromLeagueMaxFromCountry — next N, capped per nation

```
1655,start,FillFromLeagueMaxFromCountry,1657,2012,4,4   Asian cup ← China Super League: 4 (cap 4)
1655,…,350,4,4 (Saudi) · 83,4,4 (Korea) · 351,2,2 (Australia)
387,start,FillFromLeagueMaxFromCountry,389,2216,2,3     UWCL league phase ← WSL: 2 (cap 3)
387,start,FillFromLeagueMaxFromCountry,390,2216,1,3     UWCL qualifying  ← WSL: 1 more (cap 3)
387,start,FillFromLeagueMaxFromCountry,390,2216,1,4     ← a 4th only if the cap allows (e.g. English holder)
```

- p1 = league asset, p2 = count, p3 = maximum teams from that nation in this whole comp (INFERRED: later rows with a higher cap read as conditional extra spots).
- This is the CAF Champions League row for each league: ← Egyptian Premier League (9001): 2, cap 2.
- Builder block: Entry · top N of league (cap per nation).

### 2.8 FillFromTopCoefficientCountry — UEFA-style allocation

```
135,start,FillFromTopCoefficientCountry,138,1,4,4   UCL league phase ← country ranked 1: 4 clubs (cap 4)
… rank 5: 3 (cap 4) · rank 6: 2 (cap 3) · ranks 7–10: 1 (cap 2) · ranks 11–27: 1 (cap 1)
135,…,140,5,1,4                                    qualifying ← rank 5's 4th club
234,start,FillFromTopCoefficientCountry,236,1,1,3   UEL ← rank 1's next club (cap 3)
```

- p1 = country rank by coefficient (not a nation id), p2 = count, p3 = cap per nation (INFERRED, same reading as 2.7).
- UCL writes 84 of these rows; many are fallbacks that only fill if the group still has room.
- The coefficient itself isn't in the files we have. The game computes it (stages sorted standings_sort=UEFACOEF). It only works for UEFA nations.
- Don't use it for CAF/CONMEBOL/AFC. Those use 2.7 or 2.10. Clone, don't edit, unless Samer changes UEFA allocation.

### 2.9 FillFromTopYear5CoefficientCountry

```
135,start,FillFromTopYear5CoefficientCountry,138,1,1,0   UCL ← 1 extra club for the country ranked 1 this season
135,…,138,2,1,0                                          ← and for rank 2
```

- p1 = rank, p2 = count. This is UCL's two "European performance spots" (INFERRED from the real rule). UCL only.

### 2.10 FillFromSpecialTeamsWithNation — clubs without a league

```
1727,start,FillFromSpecialTeamsWithNation,1729,5,54,0   Libertadores group stage ← 5 Brazilian clubs
1727,start,FillFromSpecialTeamsWithNation,1730,1,54,0   qualifying              ← the 6th Brazilian club
1727,…,1729,2,55,0 (Chile) · 56 Colombia · 57 Ecuador · 58 Paraguay · 59 Peru · 60 Uruguay · 61 Venezuela · 53 Bolivia
387,start,FillFromSpecialTeamsWithNation,389,1,27,0     UWCL ← 1 Italian club (Juventus/Roma women)
```

- p1 = count, p2 = nation id (nations.txt: 54 = Brazil, 27 = Italy). CONFIRMED by names.
- The pool is teamnationlinks.txt (leagueid, teamid, nationid). It holds the clubs whose country has no league in the game, grouped under special leagues:

| teamnationlinks league | what it is |
|---|---|
| 1003 CONMEBOL Libertadores | 6 BR, 4 COL, 3 ECU, 3 PER, 2 each others |
| 1014 CONMEBOL Sudamericana | 7 BR, 3 CHI, 3 VEN, 3 URU… |
| 76 Rest of World Men | Slavia, Sparta, AEK, Olympiacos, PAOK, Dynamo Kyiv, Shakhtar… |
| 2226 Rest of World Women | Juventus, Roma, Benfica, Ajax women… |
| 78 International / 2136 International Women | national teams |

- Proof: Libertadores asks for 5 + 1 Brazilians, and league 1003 links exactly 6 Brazilian clubs (CONFIRMED match). Colombia asks 2 + 1 + 1 and has 4.
- Which special league is searched: INFERRED to be the one tied to the comp (1003 ↔ Libertadores asset 1003, 1014 ↔ Sudamericana asset 1014), or the women's pool for a women's comp. Open question Q2.
- This is how CAF clubs from nations with no league get into the CAF Champions League: Morocco, Tunisia, Algeria, South Africa… if Samer doesn't build their leagues. Their clubs go into teamnationlinks under a new special league for the CAF comp.
- Builder block: Entry · clubs of a nation (no league). Pick a nation and a count. Show that nation's pool from teamnationlinks, and let Samer add or remove clubs from the pool (writes teamnationlinks rows, §5).

## 3. The comp table and the stats tasks

```
1,end,UpdateTable,1,83,1,1       comp table slot 1 ← final (group 83) winner
1,end,UpdateTable,1,83,2,2       slot 2 ← final runner-up
1,end,UpdateTable,1,81,1,3       slot 3 ← group 81 position 1 …
1422,end,UpdateTable,1422,1424,1,1   La Liga table slot 1 ← league group 1424 position 1 …
```

- UpdateTable: target = the comp itself (compobj id, remap), p1 = group id (remap), p2 = position in that group (1-based), p3 = comp-table slot (1-based). CONFIRMED structure.
- initteams.txt = the comp table before the first season (comp, index 0-based, teamid; index 0 = slot 1 = champion). CONFIRMED by counts: 119 has 24 initteams and 24 UpdateTable rows; FA Cup 2/2; Indian Super League 3/3; UCL 1/1.
- So FillFromCompTable X ← comp Y, 2 = "Y's slots 1–2", which is initteams in season 1 and UpdateTable results after that.
- Rule: any comp that something fills from must have UpdateTable rows and initteams rows covering at least that many slots.
- ClearLeagueStats (start, target = league stage, p1 = league asset), UpdateLeagueStats (end, same) and UpdateMultiGroupLeagueStats (end, the S2 of split leagues / play-offs) keep the DB league tables in sync. Clone them with any league.

## 4. Ways in that aren't fill tasks

- Advancement across comps (KNOCKOUT_QUALIFICATION.md §4): Libertadores thirds 1760#1..8 → Sudamericana pot. These are rows in advancement.txt whose target group belongs to another comp.
- schedule_forcecomp <comp> on a league (Championship 821 → play-off comp 830): the play-off comp is filled by advancement from the league.
- info_special_team_id <teamid>, repeated on the UEL/UECL setup groups (236, 315): 12 ids, mostly Rest-of-World clubs (Slavia, Sparta, AEK, Olympiacos, PAOK, Panathinaikos, Dynamo Kyiv, Shakhtar, Plzeň). Three of them (315, 100765, 100767) aren't in our teams.txt. INFERRED: clubs whose nation has no league but who may qualify. These are team ids, so they are not remapped.
- uefa_/conmebol_/women_uefa_seeded_slots_special_teams on the confederation rows: seeding helpers. Clone with the confed; don't edit.

## 5. What the app must do

### 5.1 Engine

- Model every action above as a typed EntryRule (union type), not a raw task row. Each rule knows its source kind:

| source kind | stored as |
|---|---|
| league | asset id |
| comp | compobj id |
| team | team id |
| nation | nation id |
| coefficient rank | rank number |

- It also knows its count, cap and fallback.
- Rules are an ordered list per comp, because order matters (§1). Serialize back in that order, byte-identical for stock.
- Round-trip every stock fill row unchanged (golden test). Unknown future actions: keep them as raw rows and show them as "unknown entry rule". Never drop one.
- Resolver (resolveEntries(model, db, season)): simulate §1 against the DB and initteams, and return who lands in which slot plus every skip, fallback and overflow. The Builder preview, the validator and the simulator all use it.

### 5.2 Builder — Entry palette (replaces the single "Entry · from league")

| block | writes |
|---|---|
| Whole league | FillFromLeague |
| League by tier → round | FillFromLeagueInOrder |
| Pick teams | FillWithTeam × n |
| From another comp (top N) | FillFromCompTable |
| Cup winner, fallback league | FillFromCompTableBackupLeague |
| Continental winner, fallback own league | FillFromCompTablePosBackupSameLeague |
| Top N of league, cap per nation | FillFromLeagueMaxFromCountry |
| Clubs of a nation (no league) | FillFromSpecialTeamsWithNation (+ teamnationlinks rows) |
| UEFA coefficient allocation | FillFromTopCoefficientCountry / …Year5…. Clone-only, shown read-only with an "edit anyway" toggle |

Each block shows:

- its live resolved teams (crests, names)
- a slots meter (filled / target slots)
- order handles: drag to reorder within the comp, with a note that order matters

Overflow rows are marked "fallback, used only if earlier rows come up short".

### 5.3 Team picker (for Pick teams and pools)

- Search by name, short name, id, nation or league. Filter to clubs, national teams or women's teams.
- Each result shows the crest (if available), the current league, the nation and the overall rating.
- Multi-select → drop into slots in order. Paste a list (names or ids, one per line); unmatched names get a fuzzy-match review.
- "Seed from league" converts a league's clubs into a fixed list for editing.
- New clubs made through CompForge (§4B of CLAUDE.md, ids 20000+) appear here as soon as they exist in the project.

### 5.4 Writes on export

- tasks.txt fill rows (ordered).
- teamnationlinks.txt rows for special pools (DB export, same golden rules as other DB tables).
- initteams.txt rows for any comp other comps fill from. Default to last season's real table from the scraper, editable.
- UpdateTable rows for those comps (clone the stock shape: league → positions 1..n; cup → final winner, runner-up…).

## 6. Renumbering (engine already partly does this)

| column | remap? |
|---|---|
| comp, target (every action) | yes, compobj ids |
| p1 of FillFromCompTable, FillFromCompTableBackupLeague, FillFromCompTablePosBackupSameLeague | yes |
| p1 of UpdateTable (group) | yes |
| p1 of FillFromLeague*, FillFromLeagueMaxFromCountry, stats tasks (league asset) | no |
| p2 of FillWithTeam (team id), p2 of FillFromSpecialTeamsWithNation (nation id), p1 of coefficient rows (rank) | no |
| info_special_team_id value (team id) | no |

## 7. Validator rules

- [E] Fill target isn't a group (level 5/6-child).
- [E] FillWithTeam slot > target's standings count, or two rows fill the same slot.
- [E] FillWithTeam team id not in teams.txt (or in the project's new clubs).
- [E] The same team is fixed into two slots of one comp.
- [E] League asset not in leagues.txt, or league has 0 clubs in leagueteamlinks.
- [E] Nation id not in nations.txt; [W] that nation's pool in teamnationlinks is smaller than the count.
- [E] FillFromCompTable* source comp has no UpdateTable rows, or fewer initteams rows than the count.
- [E] Resolver: target group not full after all rules (empty slots), unless a later advancement row fills them.
- [W] Resolver: rows that can never fill anything (dead fallbacks), shown as info if stock has the same row.
- [W] FillWithTeam club whose current league has promo/releg. It may be in the wrong division next season.
- [W] The same club can enter two comps that run on the same dates (resolver + schedule).
- [I] Coefficient rows edited (clone-only by default).

## 8. Simulator

Run the resolver at every season start, in dependency order (advance_teamcompdependency, then file order). Use the simulated UpdateTable results to update comp tables for season 2. Check:

- every slot is filled
- no club is in two places at once
- every fallback resolves
- the cup-winner-already-qualified case is handled (force it in a test season)

## 9. Recipes for Samer's mod (clone sources in brackets)

| comp | entry rules |
|---|---|
| Egyptian Premier League (asset 9001) [PL 818] | FillFromLeague ← 9001 + Clear/UpdateLeagueStats + UpdateTable 1..n |
| Egypt Cup [FA Cup 511] | FillFromLeagueInOrder per tier into its entry round (lower tiers early, 9001 last). The Egyptian 2nd/3rd tier asset ids don't exist yet, so ask |
| Egyptian Super Cup [Community Shield 508] | stock Shield = FillFromCompTable ← league comp, 1 + FillFromCompTable ← cup comp, 1. For the double-winner case, swap the cup row for FillFromCompTableBackupLeague ← Egypt Cup, 9001, 1 (Supercopa-style), and the league runner-up plays |
| CAF Champions League [AFC 1655 / Libertadores 1727] | per CAF league built: FillFromLeagueMaxFromCountry ← league, 2, 2. Per CAF nation without a league: FillFromSpecialTeamsWithNation ← count, nation with clubs in teamnationlinks. Holder: FillFromCompTable ← itself, 1 |
| CAF Confederation Cup [Sudamericana 1786] | advance_teamcompdependency = CAF CL. Cup winners via FillFromCompTableBackupLeague, then league rows capped |
| AFCON [EURO 85 + EC Qualifiers 119] | qualifier comp with FillWithTeam pots of CAF national teams (Egypt 111130 …), with UpdateTable → 24 comp-table slots. AFCON pots ← FillFromCompTable ← qualifier, 6 × 4. Knockouts per KNOCKOUT_QUALIFICATION.md 5a |
| Invitational / friendly cup with fixed clubs [U.S. Open Cup 1566] | FillWithTeam × n, with the team picker |

## 10. Questions for Samer (ask, don't guess)

1. In-game, does a fill really skip clubs already placed and stop when the group is full? (Copa del Rey's numbers say yes. One test season of a Copa clone settles it.)
2. FillFromSpecialTeamsWithNation: does it search only the special league tied to the comp's asset (1003 ↔ Libertadores), or every teamnationlinks row of that nation?
3. Can FET add teamnationlinks rows (and a new special league for CAF), the same way it adds strings?
4. Egypt's 2nd/3rd tier and Egypt Cup asset ids: reserve them now (like 9001)?
5. Which CAF nations get a real league vs a special-teams pool?

Milestone: this is M5b — Team entry. It goes after the scraper (M5), because the picker needs world.db, and before kits (M6).

---

# Checked against the stock files (Claude, 5 Dec 2026)

Everything from here on was written by Claude, not by Samer. It is what the files in `reference/stock/` and `reference/db/` say, read on 5 Dec 2026, and where the paper differs from answers Samer gave earlier. What CompForge builds from the paper is in CLAUDE.md (§4.5, §4B, §5, §6, §7, §8).

Samer answered the paper's questions later that day. His answers are at the end, in his words, and each section they changed says so.

## What holds

Every count of the catalog (§0) is the count in stock: 62, 12, 165, 25, 26, 1, 19, 212, 2 and 40 rows, 564 in all. Every one runs at `start`, every target is a group, no other action begins with `Fill`, and the last number of `FillWithTeam` is `0` in all 165 rows.

The paper's competition numbers are object ids of the stock files. They move when anything is added before them; the paths do not.

| the paper's comp | in the tree | the game calls it |
|---|---|---|
| 1 | `C1991`, under the root | Men's Int. Cup |
| 85 | `UEFA/C980` | European Champ. |
| 119 | `UEFA/C981` | EC Qualifiers |
| 132 | `UEFA/C232` | UEFA Super Cup |
| 135 | `UEFA/C223` | UEFA Champions League |
| 234 | `UEFA/C224` | UEFA Europa League |
| 313 | `UEFA/C226` | UECL |
| 387 | `UEFA/C227` | UWCL |
| 508 | `UEFA/ENGL/C228` | FA Community Shield |
| 511 | `UEFA/ENGL/C201` | Emirates FA Cup |
| 818 | `UEFA/ENGL/C13` | Premier League |
| 1314 | `UEFA/SPAN/C225` | Supercopa |
| 1322 | `UEFA/SPAN/C208` | Copa de España |
| 1422 | `UEFA/SPAN/C53` | LALIGA EA SPORTS |
| 1566 | `CCAF/UNIT/C234` | U.S. Open Cup |
| 1655 | `AFC/C3005` | Asia Contl Cup |
| 1727 | `CNBL/C1003` | Libertadores |
| 1786 | `CNBL/C1014` | Sudamericana |
| 1849 | `CNBL/ARGE/C152` | Torneo Apertura |

- **The sums of §1.** The Copa's three pots have 4, 18 and 20 places, 42 in all, and the two leagues 20 and 22 clubs. The Asian cup's pot has 16 places and its six rows ask for 17.
- **The places of §2.3.** Argentina's two zones have 15 rows for 15 places each, in both tournaments. The U.S. Open Cup has 27 for 27. The World Cup's five pots have 5, 9, 2, 27 and 8 rows for as many places.
- **The tables of §3.** Each of these has as many initteams rows as `UpdateTable` tasks: the EC Qualifiers 24, the FA Cup 2, the Indian league 3, the Champions League 1, the World Cup 8.
- **The pool of §2.10.** List 1003 of teamnationlinks has 6 Brazilian clubs and 4 Colombian ones, and the Libertadores asks for 5 + 1 and for 2 + 1 + 1.
- **`info_special_team_id` (§4).** 12 rows on each of the two groups, and three of the ids (315, 100765, 100767) are in no table.
- **The cap of §2.7** fits the Libertadores to the club. Its Argentine clubs are the Sudamericana's holder (Racing Club, by the table row), one by each of the two champions' rows, 3 by the capped row, 1 in the qualifying pot and 1 by a spare row: 8, and the cap those rows carry is 8.

## Where the paper and Samer's earlier answers differ

Three readings. In each, the paper marks its own INFERRED and the earlier answer is CONFIRMED in CLAUDE.md §4.5, so CompForge follows the answer.

| the paper | Samer's answer | CompForge |
|---|---|---|
| §2.1: the order inside the group is not by table | 30 Nov 2026: a league's clubs go into a pot "By league table order" | table order, for `FillFromLeague` too |
| §2.2: best-first by last season's finish | 2 Dec 2026: "The table as it stands" when the season starts (`currenttableposition`) | the table as it stands |
| §2.5, and the Super Cup recipe of §9: when the cup winner is in already, the league's next club comes ("the league runner-up plays") | 30 Nov 2026, asked about a super cup: "The cup's runner-up". Asked about the Supercopa when a Copa finalist is also in LaLiga's top two: "LaLiga's next club" | the cup's next club first; the backup league when the cup has nobody left. The putting together is Claude's |

The third one matters. A row that names a backup league and asks for one club gives two different clubs by the two readings: the cup's runner-up, or the league's next club. Stock has 24 such rows (the Europa League's 18, the Conference League's 4 and the Libertadores' 2) and the paper's Egyptian Super Cup would be one. Samer is asked (CLAUDE.md §12).

Stock's own first season has the case, and there the paper's reading is the one that gives a club. The Libertadores takes the champion of Argentina's Apertura and the champion of its Clausura, each with league 353 as the backup. In initteams both tables are the same 14 clubs with Rosario Central first, so the second row names a club that is in already. Neither table is a cup's, so "the cup's runner-up" names nobody, and CompForge's rule stopped there. By the paper the place goes to the league's next club.

**Answered on 5 Dec 2026.** Samer was asked about the third one again and picked "The league's next club", which is the paper's reading. Since then a row that names a backup league gives the place of a club that is in already to that league's best-placed club that is not in. A plain `FillFromCompTable` row keeps his answers of 30 Nov 2026. The table above is as it stood when he was asked.

In stock's Libertadores the dry run now seats Vélez Sarsfield for Rosario Central. League 353 has no competition of its own and counts its table places twice, once in each zone, so "the league's next club" is taken as the first club of its table as the season starts that is not in, and of two clubs with one place the one that comes first in the file. The Apertura's own table would name Boca Juniors. Which of the two the game takes is not known (CLAUDE.md §12 item 6).

The opening says the build "only writes FillFromLeague". When the paper came, the templates wrote four of the ten wherever the stock competition they copy has them: `FillFromLeague`, `FillFromLeagueInOrder`, `FillWithTeam` and `FillFromCompTable`. What the Builder let Samer choose was a league or named clubs. The other six were not written at all.

## What the stock files add

**Which kind of group a fill task names.**

| action | a pot (a group of a SETUP stage) | the group of a league table | the tie of a final |
|---|---|---|---|
| `FillFromLeague` | 22 | 40 | |
| `FillFromLeagueInOrder` | 12 | | |
| `FillWithTeam` | 105 | 60 (Argentina's zones) | |
| `FillFromCompTable` | 17 | | 8 (the super cups) |
| the other six | 300 | | |

- 111 groups of 80 competitions have fill rows.
- **13 groups have places and neither a fill task nor advancement:** the 11 pre-season tournaments (8 places each) and the two friendlies (`C900/S1/G1` with 51 places, `C901/S1/G1` with 18). The game fills those itself.
- **The holder.** Three competitions read the first place of their own table: the Champions League (`S1/G1`), the UWCL (`S1/G1`) and the Libertadores (`S1/G1`).
- **Dependencies** (`advance_teamcompdependency`): the Europa League names the Champions League; the Conference League names both; the Sudamericana names the Libertadores.
- **The "84 rows" of §2.8** are 82 `FillFromTopCoefficientCountry` rows and the two `FillFromTopYear5CoefficientCountry` rows of §2.9, which fill the pot `UEFA/C223/S1/G2`. The Europa League has 71 coefficient rows and the Conference League 59.
- **`FillWithTeam` names teams of three leagues only:** the men's national teams (league 78: 78 rows), Argentina (353: 60) and MLS (39: 27). No club of them goes up or down.
- **A table one competition reads more than once** is in stock twice: the EURO's four pots (6 each of the qualifiers' 24 places) and the Asian cup (the Indian league for `1`, then for `2`; the league keeps 3 places and the pot has room for two of the three clubs).
- **A fill row needs a table that is kept.** 64 of the 104 competitions have `UpdateTable` tasks, 50 of them for two places or more. The Premier League keeps 9, the FA Cup 2, the Carabao Cup 1 and the Championship's play-off none.

## teamnationlinks.txt, and the paper's question 2

The file has three columns (`leagueid`, `teamid`, `nationid`) and 174 rows, in `teamid` order. No team is in it twice.

| list | teams | what plays in it |
|---|---|---|
| 78 | 51 | men's national teams |
| 76 | 38 | Rest of World, men |
| 1003 | 26 | the Libertadores' clubs |
| 1014 | 26 | the Sudamericana's clubs |
| 2136 | 18 | women's national teams |
| 2226 | 15 | Rest of World, women |

- **A list is a league.** Each of the six is a row of leagues.txt, and every team of lists 1003, 1014 and 2226 plays in that league by leagueteamlinks. Of list 76's 38 rows, 24 are teams of league 76 and 12 play in a real league (four Welsh clubs in England, three Canadian ones in MLS, two from New Zealand in the A-League, and Vaduz, Derry City and FC Andorra). Two name a team no table has (130000 and 130001).
- **The list is not always the competition's asset id.** 1003 and 1014 are the two cups' own ids. The UWCL's asset id is 227 and its clubs are in list 2226.

**What the two CONMEBOL cups ask for, beside the lists.** Spare rows are the rows after the ones that fill the pot.

| nation | the Libertadores asks for | list 1003 has | the Sudamericana asks for | list 1014 has |
|---|---|---|---|---|
| Bolivia | 2 | 2 | 2 | 2 |
| Brazil | 5 + 1, and 1 spare | 6 | 6, and 1 spare | 7 |
| Chile | 2 + 1 | **2** | 2 | **3** |
| Colombia | 2 + 1, and 1 spare | 4 | 2, and 1 spare | 2 |
| Ecuador | 2 + 1 | 3 | 2 | 2 |
| Paraguay | 2 | 2 | 2 | 2 |
| Peru | 2 + 1 | 3 | 2 | 2 |
| Uruguay | 2 + 1 | **2** | 2 | **3** |
| Venezuela | 2 + 1 | **2** | 2 | **3** |

- For Chile, Uruguay and Venezuela the Libertadores asks for three clubs and its own list has two; the Sudamericana's list has one more than that cup asks for. Over both lists every nation has exactly the clubs the two cups ask for.
- The seventh Brazilian of list 1014 is Botafogo, the Libertadores' holder in initteams. It comes into the Libertadores by the table row.
- **Counted three ways** (counts only, since the order inside a pool is not known; the Argentine rows counted as bringing what they ask for):
  - only the cup's own list: the Libertadores' qualifying pot gets 7 clubs for its 8 places. The other three pots are full.
  - lists 1003 and 1014 read together, the Libertadores first: all four pots are full (28, 8, 12 and 16).
  - with list 76 as well: the same.
- **The UWCL** asks for clubs of nine nations, and list 2226 has exactly as many for eight of them (Italy 2, Sweden 2, and one each of the Czech Republic, Iceland, Norway, Portugal, Scotland and Switzerland). It has two Dutch clubs for one asked.
- **So neither answer of question 2 fits as it is worded.** "Only the special league tied to the comp's asset" leaves the Libertadores one club short, and is not how the UWCL finds list 2226. "Every teamnationlinks row of that nation" would bring men's clubs into the women's cup: the Czech Republic has three clubs in list 76. What fits every number is: the clubs of that nation in the lists of the competition's kind, the men's lists or the women's. Whether the game does that, only Samer or a test in the game can say.
- **Samer, 5 Dec 2026: "Every list of its kind".** That is the reading that fits every number, and CompForge reads a nation row that way since.

## What CompForge does with each action

The resolver (`resolveEntries`, CLAUDE.md §8) applies the rows as below. "How sure" is `confirmed` where Samer has said what the game does, and `paper` where it is this paper's INFERRED reading and the numbers of stock fit it. `own` is a reading of the dry run's own, where no file says and nobody knows; there is one, and Samer allowed it. Two rows of the table changed with his answers of 5 Dec 2026 and say so.

| action | how sure | what happens |
|---|---|---|
| `FillFromLeague`, `FillFromLeagueInOrder` | confirmed | the league's clubs by its table as the season starts, into the next free places; a club that is in already does not come again; the row stops when the group is full. With a second number (MLS) it stops the competition: CLAUDE.md §12 item 7 |
| `FillWithTeam` | confirmed | the team into the place the row names |
| `FillFromCompTable` | confirmed | the first n of last season's final table. A table the competition has read already gives its next places (paper). A club that is in already gives its place to the cup's next club, and to the backup league of the cup's own fill when the cup has nobody left (Samer, 30 Nov 2026) |
| `FillFromCompTableBackupLeague` | confirmed | the same first n; a club that is in already gives its place to the backup league's best-placed club that is not in (Samer, 5 Dec 2026; before that, the cup's next club was asked first) |
| `FillFromCompTablePosBackupSameLeague` | paper | the same; for a club that is in already, the best-placed club of the league that club plays in |
| `FillFromLeagueMaxFromCountry` | paper | the next n clubs of the league that are not in, while the league's nation has fewer than the cap in the whole competition |
| the two coefficient actions | paper for the columns | the competition stops there: no file says which rank a country holds (CLAUDE.md §12 item 5) |
| `FillFromSpecialTeamsWithNation` | confirmed for the lists, paper for the columns, own for the order | the next n clubs of the nation that are not in, out of every list of the competition's kind (Samer, 5 Dec 2026; before that, the competition stopped there). When the nation has more clubs than the row takes: the clubs of the competition's own list first, then the other lists', in the order of the file. That order is the dry run's own, and such a row says so |

The clubs of a competition this one depends on are left out by every row (§1, paper).

## What is not built

- **Special pools** (§2.10, §5.4) were not built when this part was first written: CompForge wrote no teamnationlinks rows, and it waited for questions 2 and 3. Both were answered on 5 Dec 2026 and pools were built later that day ("Pools, as built", below). Still not built: making a club for a pool, and taking a club out of one of the game's own lists.
- **Coefficient rows by hand.** They come with a copy of a stock competition's rows and are shown read-only until "Edit anyway", as §5.2 says.
- Two rules of §7 are not validator rules. A club in two competitions on one day is what the dry run reports, and Samer said on 30 Nov 2026 that this is a note. "Coefficient rows edited" is the Builder's own business: the validator has no rows to compare with.

## The paper's questions (§10)

1. **Skipping and stopping in the game:** open. Only a test season in the game can say. The numbers of stock fit it (the Copa, the Asian cup), and the dry run does both. Asked on 5 Dec 2026 whether such a season has been played, Samer said: "Not yet".
2. **Which list a nation row searches:** counted above; neither worded answer fits. Samer, 5 Dec 2026: "Every list of its kind".
3. **teamnationlinks rows and a new special league through FET:** CompForge already wrote whole tables for FET (CLAUDE.md §4B), leagues.txt among them. Samer, 5 Dec 2026: "Yes, write it". Whether FET and the game take a new list is still not known (CLAUDE.md §12 item 36).
4. **Asset ids for Egypt's lower tiers and cup:** his own export of 4 Dec 2026 has the league as 1336, not 9001, and a cup of his as 9002. Samer, 5 Dec 2026: "1336, then 9002 to 9004".
5. **Which CAF nations get a league:** Samer's to decide. Asked on 5 Dec 2026: "Decide later".

## Samer's answers (5 Dec 2026)

Asked in the chat, each with choices to pick from. The words in quotes are the choice he picked. CLAUDE.md §12 has every question as it was asked and the choices he did not pick.

| asked | his answer | what CompForge does since |
|---|---|---|
| Question 1: has a test season of a Copa del Rey clone been played in the game yet | "Not yet" | reads "a fill skips and stops" off the files, as before |
| Question 2: which clubs of teamnationlinks a nation row searches | "Every list of its kind" | the men's club lists for a men's competition, the women's list for a women's, never the national teams |
| Question 3: may CompForge write teamnationlinks.txt whole, like the other tables, "so that a CAF pool is a new league row plus a row for each of its clubs" | "Yes, write it" | writes a pool: the list's row in leagues.txt and a row for each club in teamnationlinks.txt |
| Question 4: which asset ids are Egypt's | "1336, then 9002 to 9004" | the league is 1336, Egypt Cup 9002, the second tier 9003, the third 9004; 9001 is kept for nothing |
| Question 5: which CAF nations get a real league, and which only a pool | "Decide later" | nothing yet; making clubs for a pool waits for it |
| §2.5 against his answer of 30 Nov 2026: a row "cup winner, fallback league", when the cup winner is in already | "The league's next club" | the backup league's best-placed club that is not in; a plain row keeps the cup's runner-up |
| A nation row can ask for fewer clubs than the nation has, and no file says which come first: what should the dry run do | "Own list first" | the clubs of the competition's own list first, then the other lists', in the order of the file; said on screen as the dry run's own reading |
| Is what was built from the paper what he wanted | "Yes, that's it" | he said it before pools were built, and has not said that he tried any of it in his own window |

One number in the fifth question was short. It said that Brazil has 13 clubs in the lists. That is the two CONMEBOL lists (6 and 7); Bahia is in list 76, so Brazil has 14 in the lists a men's cup searches.

## What his answers changed in the dry run

- **The Libertadores, the Sudamericana and the UWCL are seated and played.** 81 of stock's 104 competitions are played in each of the two seasons, where it was 78. No error and no warning.
- **Who the nation rows bring.** Of stock's 40 nation rows, 21 took fewer clubs than they could pick from, so which clubs they brought is the dry run's own order. 4 passed over a club that is in the Libertadores (§1 of the paper, INFERRED). 15 had no choice to make.
  - For every CONMEBOL nation the Libertadores first takes the clubs of its own list, 1003. Chile, Uruguay and Venezuela have two there for three asked, so the third is the first club of list 1014 in the order of the file. The Sudamericana then passes that club over and takes the other two of its list.
  - Brazil: the Libertadores takes the six of list 1003 by its two rows, Botafogo comes as the holder by the table row, and the Sudamericana takes the other six of list 1014. Both spare rows find their pot full. Bahia, in list 76, comes into neither.
  - Colombia: the Libertadores takes three of the four of list 1003, the Sudamericana the two of list 1014, and both spare rows find their pot full. The fourth club of list 1003 and the one Colombian club of list 76 come into neither.
  - The UWCL: three of its eleven nation rows had two clubs to pick from (two Italian, two Swedish and two Dutch clubs, all in list 2226). Its first pot has 14 places and its rows ask for 17, so the last three of them find it full: Scotland's, Switzerland's and a league row. Those two clubs do not come in.
- **The Libertadores' second Argentine champion** is Vélez Sarsfield in for Rosario Central (above).
- **Played 200 times each** (seeds 1 to 200, as 2026/27): no place ever stayed empty, each was played to the end every time, and in the Libertadores and the Sudamericana no two clubs of one group met again straight after the groups.
- **The validator's warning** about a nation with too few clubs (`entry.pool-short`) counts the lists the competition searches. Stock has no such row.

## Pools, as built (5 Dec 2026)

The rules are in CLAUDE.md §4B, the screen in its §7. In short:

- A club that a competition adds for a nation goes under **the competition's own list**: the list whose id is the competition's asset id, as 1003 and 1014 are the two CONMEBOL cups'. The dry run takes those clubs first.
- The list is a league, so it gets **a row in leagues.txt**, made like list 1003 (2226 for women's clubs): level 1, and as its country the nation that stands for the competition's confederation (CONMEBOL 225, AFC 226), else Rest of World (211). CAF has no such nation, so a CAF cup's list is under Rest of World.
- Each club gets **a row in teamnationlinks.txt** (list, team, nation), where its team id belongs. A team has one row, so a club that is in one of the game's lists cannot be added to another.
- An export writes both tables whole, and the list's two names (`LeagueName_<list>`, `LeagueName_Abbr15_<list>`) go to `strings_to_add.txt`.
- In the Builder a row "Clubs of a nation (no league)" shows the nation's pool as the dry run reads it and takes the clubs to add.

That a pool is a new special league for the competition, with a teamnationlinks row for each club, is the paper's (§2.10). That CompForge writes it is Samer's answer. The list's id, what its row in leagues.txt holds and which teams can be added are Claude's reading of "look at what exists and copy it". **Not known:** whether a club of a pool has to play in the league of its list (stock has both), what a list's country and level do, and whether FET and the game take a new list. **Not built:** making a club for a pool. No African club is in the game, so a CAF pool can only be tried with clubs of other nations standing in until clubs are made for it, and that waits for question 5.

## An exit that adds a way in (8 Dec 2026)

The paper has the row a league or a cup needs in a continental competition (§2.5: "Egypt Cup winner → CAF Confederation Cup, or the next league team"; §2.7: "This is the CAF Champions League row for each league") and puts both on the cup's side, as entry blocks. Since 8 Dec 2026 they can also be asked for from the other side. Samer picked "Exit adds the way in" on 7 Dec 2026 (CLAUDE.md §12 item 42; its §7 has the screen).

- A board has a block "Exit · continental" for the top places of a league table or the winner of the final. It names a continental competition of the project. In its own competition it writes only a label next to its places (since 8 Dec 2026; CLAUDE.md §6).
- Its form says which row that competition needs: `FillFromLeagueMaxFromCountry` league, n, n for n places of a table, and `FillFromCompTableBackupLeague` this competition, league, 1 for the winner. A button adds the row to that competition's "Who enters", in front of the rows that bring a whole league. Nothing is added without the button.
- Once the row is there, the form names the clubs it brings, as the resolver seats them.
- That the cap is the number of places is Claude's, read off the paper's own example ("2, cap 2") and the AFC Champions League's four rows. A cap that Samer sets by hand on the row is kept.
- The readings are the paper's INFERRED ones, as before: a row with a cap takes the league's next clubs that are not in, and the clubs of a competition this one depends on are left out. So places below the top only come out as wired in the lower cup of a pair.
