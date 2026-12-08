# Knockout qualification — how FC 27 gets teams from groups into knockouts

<!--
Samer's paper, as he pasted it into the chat on 4 Dec 2026. The words are his. Only the
Markdown was put back by Claude: headings, tables, lists and code blocks. What Claude found
when checking it against the stock files is in the last part, under its own heading.
-->

Companion to CLAUDE.md. Every pattern below is taken from the stock FC 27 compdata (ids are stock ids before any renumbering). Use these as the templates. Don't invent keys; §6 lists the one key from older tools that turned out not to exist.

Notation: from_group#position → to_group@slot (advancement.txt). #0 = random draw from that pot (CONFIRMED by Samer).

## ⚠️ DECISION (Samer, Dec 2026): STOCK TEMPLATES ONLY

CompForge never invents a knockout-qualification format. It clones one EA already ships in stock FC 27, because those are proven to work in-game and need no testing.

| your competition looks like… | clone this stock comp | section |
|---|---|---|
| 6 groups → top 2 + best 4 thirds (AFCON, Asian Cup, Arab Cup…) | EURO, comp 85 | 5a |
| 12 groups → top 2 + best 8 thirds | World Cup, comp 1 | 5b |
| top 2 per group → draw (winners vs runners-up) | AFC CL, comp 1655 | 2 |
| winners / runners-up / thirds split into pots, thirds to another comp | Libertadores 1727 + Sudamericana 1786 | 3, 4 |
| league phase → direct / play-off / out | UCL, comp 135 | 6 |
| top 2 per group, fixed bracket | fixed rows (A1 v B2, B1 v A2…) — zero rematch risk by construction | 1 |

Rules for Claude Code:

- Pick the matching row, copy that comp's stages, groups, settings, advancement and tasks, then resize (team counts, group count) only where the template allows it.
- If a requested format matches no row, stop and ask Samer to pick the nearest stock format. Don't build a new one.
- Section 5c and the three open tests in §8 are OPTIONAL / LATER. Nothing in the app depends on them.
- Rare rematch accepted: if the stock EURO can pair a third with its own group winner, the clone can too. That's the same as the real game. Show it as [I] info, not a warning.

## 1. The building blocks

| block | what it is | how it's made |
|---|---|---|
| Group stage | groups that play matches | stage LEAGUE + match_matchsituation GROUP; each group has standings slots + num_games |
| Collector | a group that plays no matches. It just ranks teams pulled from other groups | a group inside a SETUP stage, with advance_pointskeep = the group-stage id (Samer: default to pointskeep for third-place collectors; advance_standingskeep also exists, e.g. WC 2026), plus a standings_sort list |
| Pot | a SETUP group that holds teams for a draw | SETUP stage, often advance_randomdraw 1; feeds out with #0 |
| Draw into ties | KO ties filled randomly from pots | KO stage with advance_random_draw_event 1; advancement rows pot#0 → tie@1/@2 |
| Fixed bracket | KO ties filled from exact positions | advancement rows with real positions (#1, #2…) |
| Same-group protection | stop two teams from the same group meeting | on the KO stage (or group): advance_maxteamsgroup 1 + advance_maxteamsstageref <group-stage id> |
| Same-country protection | max clubs per association in a group | advance_maxteamsassoc 1 on the group stage |
| Dead end | teams that drop out here (or leave to another comp) | collector group with advance_does_not_adv_further 1 |

## 2. Top N per group, straight into a draw (AFC Champions League, comp 1655)

4 groups of 4 → winners pot + runners-up pot → QF draw, no same-group ties.

```
S2 groups 1659..1662 (GROUP)
  1659#1 → 1664@1 … 1662#1 → 1664@4        (winners pot, S3 SETUP)
  1659#2 → 1665@1 … 1662#2 → 1665@4        (runners-up pot)
S4 QF (KO1LEG, advance_maxteamsgroup 1, advance_maxteamsstageref 1658)
  1664#0 → 1667@1, 1665#0 → 1667@2  (×4 ties)    winner vs runner-up, random
```

Use for: any "top 2 per group → QF/R16" cup.

## 3. Winners / runners-up / thirds sorted into pots (Libertadores, comp 1727)

8 groups of 4. One SETUP stage splits every group by finishing position:

```
S3 SETUP (advance_standingskeep 1748 = the group stage)
  G1 1758 ← all 8 winners       (8 slots)
  G2 1759 ← all 8 runners-up    (8 slots)
  G3 1760 ← all 8 thirds        (advance_does_not_adv_further 1 → they go to Sudamericana)
S4 R16 (KO2LEGS, advance_maxteamsgroup 1, maxteamsstageref 1748)
  1759#0 → tie@1, 1758#0 → tie@2   (×8)     runner-up vs winner, random, no same-group
```

Group-stage settings label it for the UI: info_cup_advgroup_slot 1,2 · info_cup_ko_othercomp_slot 3 · info_cup_ko_slot 4.

## 4. Thirds dropping into ANOTHER competition (Sudamericana, comp 1786)

The comp sets advance_teamcompdependency 1727 (Libertadores must resolve first).

```
S6 groups 1802..1809: winners → R16 pots directly; runners-up → 1811 (S7 pot G1)
Libertadores 1760#1..#8 → 1812 (S7 pot G2)          ← cross-competition rows
S8 KO playoff: 1811#0 vs 1812#0 (×8), winners → R16 vs group winners
```

## 5. Best third-placed teams

### 5a. EURO pattern: generic, works for any group count (EURO, comp 85)

6 groups of 4. Top 2 go through, plus the best 4 of 6 thirds.

```
S3 SETUP (98)
  G1 99 = collector, 6 slots
     settings: advance_pointskeep 91 (the group stage), standings_sort POINTS, GOALDIFF, GOALSFOR, WINS
  92#3 → 99@1 … 97#3 → 99@6                  every group's 3rd → collector
S4 R16 — FIXED bracket by collector rank:
  93#1 (Grp B winner) vs 99#1   (best third)
  95#1 (Grp D winner) vs 99#2
  92#1 (Grp A winner) vs 99#3
  94#1 (Grp C winner) vs 99#4
  (99#5, 99#6 have no row → eliminated)
  other ties: winners/runners-up fixed, e.g. 92#2 vs 94#2, 93#2 vs 97#1 …
```

Caveat: a rank-based fixed bracket can pair a third with its own group's winner (e.g. best third from Group B lands on Group B's winner). FC 27's EURO accepts that risk. The simulator should flag it as a warning [W] "group rematch in R16", not an error.

### 5b. World Cup 2026 pattern: special key, 12 groups / best 8 (World Cup, comp 1)

```
S4 groups 30..41 (12 groups of 4)
S5 SETUP (42) → G1 43 = collector, 12 slots
     settings: advance_standingskeep 29, standings_sort POINTS, GOALDIFF, GOALSFOR, WINS
  30#3 → 43@1 … 41#3 → 43@12
S5B SETUP (44) → G1 45 = best 8, 8 slots
     settings: advance_2026_wc_third_place_setup 29       ← special
  43#1..#8 → 45@1..8
S6 R32: group winners vs 45#k in fixed ties, e.g.
  34#1 vs 45#4 · 38#1 vs 45#6 · 30#1 vs 45#1 · 41#1 vs 45#8 · 33#1 vs 45#3 · 36#1 vs 45#5 · 31#1 vs 45#2 · 40#1 vs 45#7
```

advance_2026_wc_third_place_setup is INFERRED to re-order group 45 using FIFA's combination table (which thirds face which winners depends on which groups the thirds came from). The name suggests it's built for exactly 12 groups / 8 thirds.

- Value is a compobj id → remap on renumber (already in CLAUDE.md's REF_KEYS).
- Don't use it for other formats until tested in-game (§7). For AFCON, Asian Cup, Arab Cup (6 groups → best 4) use 5a.

### 5c. No-rematch version (OPTIONAL / LATER — not used by default, see DECISION at top) — Samer's rule: "keep track of who played who so they don't play each other again"

Fixed rank slots (5a) can't know which group a third comes from, so they can't prevent rematches. Instead, draw the first KO round with the same-group protection FC 27 already uses in AFC (§2) and Libertadores (§3):

```
S3 SETUP: collector (advance_pointskeep = group stage, standings_sort …)
           ← every group's #3
S4 SETUP pots:  P1 ← group winners · P2 ← runners-up · P3 ← collector #1..#k (best thirds)
S5 first KO round (advance_random_draw_event 1,
                   advance_maxteamsgroup 1, advance_maxteamsstageref = the GROUP STAGE id)
   P1#0 vs P3#0 (k ties) · P1#0 vs P2#0 / P2#0 vs P2#0 for the rest
```

Every tie is a draw, and maxteamsgroup 1 + stageref tells the engine that teams from the same group can't meet.

- Test once in-game (§8 Q4): does the protection still recognise a third's original group after it has passed through a collector? AFC/Libertadores only prove it for teams coming straight from the groups.
- If it doesn't, the fallback is 5a plus the simulator warning.

### Choosing between them

| format | use |
|---|---|
| 12 groups, best 8 thirds (WC 2026) | 5b (clone WC) |
| 6 groups, best 4 thirds | 5a (clone EURO) |
| any other best-thirds count (4 groups/best 2, 8 groups/best 4…) | no stock template → ask Samer to switch to a stock format |
| 5c | only if Samer later tests it and asks for it |

## 6. League phase → direct / play-off / out (Champions League, comp 135)

36 teams, one table (group 179, schedule_matchup_behavior UEFA, num_limited_games 8).

```
1st–8th   → R16 seed pots:  179#1,#2 → 199 · #3,#4 → 200 · #5,#6 → 201 · #7,#8 → 202
9th–24th  → KO-playoff pots in pairs: #9,#10 → 181 · #11,#12 → 182 … #23,#24 → 188
KO playoff (S14, KO2LEGS): draws pair pots mirror-wise
   181#0 vs 188#0 (9/10 v 23/24) · 182#0 vs 187#0 · 183#0 vs 186#0 · 184#0 vs 185#0   (×2 ties each)
Playoff winners → R16 pots 203..206, then R16 draws: 203 v 199 · 204 v 202 · 205 v 201 · 206 v 200
25th–36th → out
```

Labels on the stage: info_cup_advgroup_slot 1–8, info_cup_ko_playoff_slot 9–24, info_cup_ko_slot 25–36 (INFERRED: "knocked out"). Plus advance_lsp_force_stage_logic 198 (the R16 pot stage; compobj id → remap).

## 7. Validator / simulator rules for knockout qualification

- [E] Teams arriving at a KO stage ≠ number of tie slots (count every row into the stage, including #0 draws: each draw row fills exactly one slot).
- [E] Collector without advance_standingskeep/advance_pointskeep pointing at a real group stage.
- [E] Collector feeds out more positions than it has slots (e.g. 99#5 when only 4 thirds are meant to qualify is fine only if a tie exists for it).
- [E] advance_2026_wc_third_place_setup used on anything other than 12 groups → 8 (until §8 Q1 says otherwise).
- [I] Same-group rematch possible in the first KO round because the cloned stock template (5a EURO) allows it. Info only, same as the real game.
- [E] Knockout-qualification structure that doesn't match a stock template (DECISION at top).
- Builder: track who played who. For every KO pairing it creates, record which group each side came from. Never wire a fixed tie between two slots that can only come from the same group (e.g. Group A winner vs Group A runner-up in R16).
- [W] Pot sizes in a draw don't match (pot A has 8, pot B has 6).
- [I] Collector rows with no outgoing advancement = eliminated teams; show them as "out" in the Bracket screen.
- Simulator: run 200 seeded seasons of the format and report how often a same-group rematch or an empty slot happens.

## 8. Questions

Answered by Samer:

- advance_pointskeep / advance_standingskeep on collectors are for the third-place ranking. Default to advance_pointskeep.
- Advancement must track who played who, so teams don't meet again (→ 5c + the builder rule in §7).

Note: both keys also appear outside third-place collectors in stock. Don't strip them there: split leagues carry points into the championship/relegation groups (Scotland 1310 advance_pointskeep 1308; Austria/Romania with advance_pointskeeppercentage 50), and Libertadores' pot stage uses advance_standingskeep 1748. The "default to pointskeep" rule is for new third-place collectors.

- Stock templates only — no in-game sim testing needed (DECISION at top).

OPTIONAL / LATER (nerd tests, nothing depends on them):

- Does advance_2026_wc_third_place_setup work for 6 groups → best 4? Until tested, use 5c / 5a.
- In 5a, is the collector purely by rank (stock suggests yes)?
- Does same-group protection (advance_maxteamsgroup + stageref) still apply to teams that passed through a collector (5c)?

## Correction to older FCE Creator work

info_label_slot_adv_best (used for "best 3rd" in FCE Creator v7) does not appear anywhere in FC 27's stock settings. Labels FC 27 actually uses: info_label_slot_adv_group, info_label_slot_adv_playoff, info_cup_advgroup_slot, info_cup_ko_playoff_slot, info_cup_ko_slot, info_cup_ko_othercomp_slot. If the current build writes info_label_slot_adv_best, swap it for the collector pattern above.

---

# Checked against the stock files (Claude, 4 Dec 2026)

Everything from here on is Claude's, not Samer's. It is what the stock files in `reference/stock/` say, read on 4 Dec 2026. What CompForge builds from the paper is in CLAUDE.md (§5, §6, §7, §8).

## What holds

Every id, every advancement row and every key of the paper that was looked up is in stock as the paper has it.

| the paper's comp | in the tree | the game calls it |
|---|---|---|
| 1 | `C1991`, under the root | Men's Int. Cup |
| 85 | `UEFA/C980` | European Champ. |
| 135 | `UEFA/C223` | UEFA Champions League |
| 1655 | `AFC/C3005` | Asia Contl Cup |
| 1727 | `CNBL/C1003` | Libertadores |
| 1786 | `CNBL/C1014` | Sudamericana |

The numbers are object ids of the stock files and move when anything is added before them. The paths do not.

- `info_label_slot_adv_best` is not in stock, and nothing in CompForge writes it.
- The note in §8 holds: Scotland's stage 1310 has `advance_pointskeep 1308`, Austria (comp 440) and Romania (comp 1276) have `advance_pointskeeppercentage 50`, and the Libertadores' pot stage 1757 has `advance_standingskeep 1748`.
- How often the keys are in stock: `advance_maxteamsgroup` 4 rows (2 on stages, 2 on groups), `advance_maxteamsstageref` 4, `advance_maxteamsassoc` 3, `advance_does_not_adv_further` 2, `advance_2026_wc_third_place_setup` 1, `advance_lsp_force_stage_logic` 4, `advance_pointskeep` 10, `advance_standingskeep` 7, `advance_random_draw_event` 73, `advance_randomdraw` 50, `info_cup_advgroup_slot` 30, `info_cup_ko_playoff_slot` 56, `info_cup_ko_slot` 43, `info_cup_ko_othercomp_slot` 1, `info_label_slot_adv_group` 162, `info_label_slot_adv_playoff` 56.

## What a clone needs besides what the paper lists

Read off the same competitions. A template that copies one of them writes these rows too.

**AFC Champions League (§2).**
- The two pots are groups of a SETUP stage with a blank name and no settings.
- The group winner is in slot 1 of a tie, the runner-up in slot 2. It is one game, so the winner is at home (CLAUDE.md §4.4).
- The quarter-final stage carries `advance_random_draw_event 1` besides the two protection keys.
- The semi-finals fold: tie 1 v tie 4, tie 2 v tie 3.
- Before the groups: one pot of 16, dealt row by row (places 1 to 4 are the first club of groups A to D, 5 to 8 the second).

**Libertadores (§3).**
- `advance_standingskeep 1748` is on the pot stage, not on its three pots.
- The runner-up is in slot 1 and the group winner in slot 2, over two legs. By CLAUDE.md §4.4 the group winner is then at home in the first leg, which is the other way round from real life. It is what stock says.
- The round of 16 also carries `advance_random_draw_event 1`.

**EURO (§5a).** The round of 16 in full, slot 1 v slot 2:

| tie | slot 1 | slot 2 |
|---|---|---|
| 1 | A 2nd | C 2nd |
| 2 | B 1st | best third |
| 3 | D 1st | 2nd-best third |
| 4 | A 1st | 3rd-best third |
| 5 | B 2nd | F 1st |
| 6 | F 2nd | E 2nd |
| 7 | C 1st | 4th-best third |
| 8 | E 1st | D 2nd |

- The quarter-finals are tie 1 v 2, 3 v 4, 5 v 6, 7 v 8; the semi-finals the same way.
- The collector's rows (`advance_pointskeep` and the four `standings_sort` rows) are on the group, and its stage has a blank name.
- Fixture rows are on every group and on every tie, not on the stages.

**World Cup (§5b).**
- The stage of the best eight has the short name `S5B`; the stages after it are `S6` to `S11`.
- The round of 32 has 16 ties. The eight with a third-placed club are as the paper lists them; the other eight are A2 v B2, F1 v C2, C1 v F2, E2 v I2, K2 v L2, H1 v J2, J1 v H2 and D2 v G2.
- After the semi-finals there is a third-place game (`S10`, the two losers) before the final (`S11`).
- Eight places are written to the competition's table at season end: the final's two, the third-place game's two, and the four losers of the quarter-finals.

## Group stages in stock that the paper does not name

Stock has 13 stages with `match_matchsituation GROUP`. Six are the paper's. The other seven:

| competition | what it is |
|---|---|
| `UEFA/SWED/C220` Sveriges Cup | 4 groups of 4, top two, **fixed bracket**: A1 v D2, A2 v D1, B1 v C2, B2 v C1. The two clubs of a group are in different halves: they can meet again only in the final. CompForge's "Groups, then knockout" format has been a copy of this one since M3. |
| `C2136` Women's Intl. Cup | 4 groups of 4, top two, **fixed bracket**: A1 v B2, B1 v A2, C1 v D2, D1 v C2. This is the bracket the paper's table names. The semi-finals are tie 1 v tie 2 and tie 3 v tie 4, so the two clubs of a group can meet again in the semi-final. |
| `UEFA/ENGL/C203` EFL Trophy | 16 groups of 3, top two into four section pots, drawn into Round 2. Here `advance_maxteamsgroup 1` and `advance_maxteamsstageref` sit on two nested groups (level 5), not on a stage. |
| `UEFA/C224` Europa League, `UEFA/C226` UECL | League phases of 36 like the Champions League's (§6). |
| `UEFA/C227` UWCL | A league phase of 18: places 1 to 4 into the quarter-final draw, 5 to 12 into a play-off. |
| `UEFA/C981` EC Qualifiers | One group of 5; nothing goes out of it by advancement. |

## Where the paper does not agree with itself

Noted, not changed.

1. §5a's caveat calls the rematch a warning [W]. The DECISION at the top and §7 call it info [I]. CompForge reports it as info.
2. The opening says "§6 lists the one key" that does not exist. §6 is the league phase; the key is in the closing "Correction" section.
3. §7 points at "§8 Q1" and §5c at "§8 Q4". The paste has three optional tests and no numbers. Read here as: Q1 is the first of the three (the World Cup key for 6 groups) and "Q4" is the last (protection after a collector).
4. §8 says "use 5c / 5a" until the World Cup key is tested, while 5c is optional and later. Read here as: use 5a.
5. §5a is headed "generic, works for any group count", and "Choosing between them" allows it for 6 groups and best 4 only. CompForge follows the table: 6 groups.

## How often the rematch happens in the dry run

The paper calls the rematch of §5a rare. Played 200 times in CompForge's dry run (CLAUDE.md §8; approximate, not FC's engine), it is not:

| what was played | runs with a rematch, of 200 |
|---|---|
| a copy of the EURO made in the Builder (6 groups of 4) | 111 and 114 in two trials |
| a copy of the World Cup made in the Builder (12 groups of 4) | 104 |
| the stock World Cup, `C1991` | 88 |
| the stock EURO, `UEFA/C980` (played since 5 Dec 2026, see the last part) | 114 |
| the Swedish cup, `C2136`, the EFL Trophy, the stock AFC Champions League (since 5 Dec 2026), and copies that cross over, pair up or draw | 0 |

- Why: four ties of the round of 16 each take a third-placed club by its rank, and by the files that club can come from any of the six groups. If every order of the best four is as likely, 179 of the 360 orders have at least one tie of a third-placed club against the winner of its own group.
- The dry run does not apply `advance_2026_wc_third_place_setup`, so for the World Cup and its copy the game may pair differently and the count with it.
- On 4 Dec 2026 the dry run could not play the stock EURO (its four pots each read the qualifiers' table) or the stock AFC Champions League (its `FillFromLeagueMaxFromCountry` task had not been read). Since the paper on team entry (ENTRY.md) it plays both, by that paper's readings: see the last part.
- Whether the game takes the third-placed clubs purely by rank is the second of the paper's optional tests (§8). Nothing waits for it: the paper accepts the rematch.

---

# The two formats that were left (Claude, 5 Dec 2026)

Rows 4 and 5 of the paper's table were not built on 4 Dec 2026. Asked that day whether to build them, Samer said "Yes, build them". They were built on 5 Dec 2026. This part is Claude's: what was copied, what a copy has besides what the paper lists, and what the dry run says. The Builder's side is in CLAUDE.md §7.

## The pair: third-placed clubs that drop into another competition (§3, §4)

`packages/engine/src/templates/cuppair.ts`. Stock has it once, as the Libertadores (`CNBL/C1003`) and the Sudamericana (`CNBL/C1014`). Both are copied from their group stages on.

- **One size, and nothing is resized:** eight groups of four in each cup, each pair twice. A group's fixtures are a list in the files (`schedule_custom_matchup_behavior`) and it is a list for four clubs. The pots before the upper cup's semi-finals and final each name the stage two rounds back, which a smaller bracket does not have. And stock has no second pair to read a rule off.
- **The upper cup after its round of 16:** quarter-finals out of a draw, then semi-finals and a final out of pots whose places are read one by one (4th v 1st and 3rd v 2nd; then 2nd v 1st).
- **The lower cup:** its runners-up play a play-off against the eight clubs that came down. The winners are drawn against the group winners in the round of 16. Every round after that is drawn out of one pot.
- **Stage names:** the Libertadores' group stage is `S2` and its fifth stage; the Sudamericana's is `S6` and its fourth. A copy keeps both.
- **Not known, copied as it is:** what the pots before the semi-finals and the final are ranked by in the game. Each carries `advance_standingskeep` with a knockout stage.
- **Checked:** both stock competitions are taken out of the files and built again row for row from their group stages on, with the eight rows that cross from one to the other. No other competition of stock sends clubs on out of a pot that does not go further.

## The league phase (§6)

`packages/engine/src/templates/leaguephase.ts`. Stock has it four times in two shapes, and all four are copied from their league stage on.

| size | the top | the play-off | out | copied from |
|---|---|---|---|---|
| 36 clubs, 8 games each | 1st to 8th wait in the round of 16 | 9th to 24th, from the outside in (9th and 10th against 23rd and 24th) | 25th to 36th | Champions League `UEFA/C223`, Europa League `UEFA/C224` |
| 36 clubs, 6 games each | the same | the same | the same | Conference League `UEFA/C226` |
| 18 clubs, 6 games each | 1st to 4th wait in the quarter-finals | 5th to 12th, a club of 9th to 12th against one of 5th to 8th | 13th to 18th | UWCL `UEFA/C227` |

- **Nothing is resized.** Who meets whom after the table is a list in the files, and how the game makes the fixture list of such a table (`schedule_matchup_behavior UEFA`) is known for these sizes only, because stock has no other.
- **The paper names the Champions League.** That the other three are copied too, and that the 18-club shape is offered, is Claude's reading of "clone one EA already ships".
- **Where the four differ** a copy takes its original's rows: whether a round's ties come out of a draw, whether a stage of pots is shuffled, how many final places are kept for next season (the Champions League and the UWCL 1, the Conference League 2; the Europa League keeps 2 as well, and a copy of its size is a copy of the Champions League). What the two switches change in the game is not known.
- **Checked:** each of the four is taken out of the files and built again row for row from its league stage on.

## What the dry run says (5 Dec 2026)

Approximate, not FC's engine (CLAUDE.md §8). 200 runs each unless said.

| what was played | two clubs of one group met again | a place stayed empty |
|---|---|---|
| a pair made in the Builder, the upper cup | never | never |
| the same pair, the lower cup | never | never |
| a league phase made in the Builder (20 runs) | no group stage to ask it of | never |
| the stock EURO, `UEFA/C980`, played as 2028/29 | 114 runs (57%), 156 ties in all | never |
| the stock AFC Champions League, `AFC/C3005` | never | never |
| the stock Libertadores, `CNBL/C1003` (since later that day, below) | never | never |
| the stock Sudamericana, `CNBL/C1014` (the same) | never | never |
| the stock UWCL, `UEFA/C227` (the same) | no group stage to ask it of | never |

- A copy of the upper cup carries `advance_does_not_adv_further` and a league phase `advance_lsp_force_stage_logic`. The dry run applies neither and says so in a note.
- A pair or a league phase adds no note of the validator's: stock's 7 stay 7.
- **The stock EURO and the stock AFC Champions League are played now.** ENTRY.md reads a table that one competition asks more than once as "each row takes the next places" and `FillFromLeagueMaxFromCountry` as "the next clubs of a league, up to a number for its country". Both readings are the paper's INFERRED ones.
- **Three of the six stock originals of the two new formats are played since later on 5 Dec 2026: the UWCL, the Libertadores and the Sudamericana.** They take clubs of a nation out of teamnationlinks.txt. Samer said that day which lists such a row searches ("Every list of its kind") and allowed the dry run a reading of its own for which of a nation's clubs come first ("Own list first"); the last part of ENTRY.md has both. Each was played to the end in all 200 runs. The stock Libertadores carries `advance_does_not_adv_further` and the stock UWCL `advance_lsp_force_stage_logic`, which the dry run does not apply, as in the copies.
- **The three UEFA cups for men are still not played.** They take clubs by coefficient rank, which is in no file (CLAUDE.md §12 item 5).

---

# A collector on a board, in any size (Claude, 7 Dec 2026)

Written by Claude, not by Samer. **The decision at the top of this paper, stock templates only, is lifted for one thing.** On 7 Dec 2026 Samer was asked what a collector block on a board may be, and picked "Any size" (CLAUDE.md §12 item 41). The other choices were "The two stock sizes" and "Wait".

- **What it is:** the pot of §5a, as a block of the format "From blocks". It takes one place of every group of a group stage (the third-placed clubs), ranks them, and hands on its best n. It is written as the EURO's pot: `advance_pointskeep` naming the group stage, and POINTS, GOALDIFF, GOALSFOR, WINS. `advance_standingskeep`, the key the World Cup's pot has, is a choice.
- **What changed in the validator (§7):** the best clubs of one place in a size stock does not have are a warning now (`ko.collector-size`), no longer an error. A pot that does not hand on its best clubs, or does not take one place of every group, is still an error (`ko.no-stock-format`). Stock itself is as before: no error, no warning.
- **What did not change:** the formats of the Builder copy stock competitions and nothing else ("Groups, then knockout" still offers the best third-placed clubs with 6 or 12 groups). A board still refuses a tie between two clubs of one group, a draw that can put two of them together, and a pot that holds the clubs of several groups and ranks nothing. §5b's key is still only where stock has it: a board does not write it, so the best 8 of 12 on a board has the warning.
- **The rematch of §5a is there in any size.** A third-placed club comes by its rank, so it can meet the winner of its own group. The validator notes it and "Play it 200 times" counts it. In a trial of three groups with the best two third-placed clubs, the dry run had it in some of 12 runs and not in all.
- **Not known, and only a test in the game can say:** whether the game ranks such a pot in a size it does not ship.
