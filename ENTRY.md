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
