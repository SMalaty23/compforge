# Made players from FC 27's own players: a design

Claude's design, 9 Dec 2026. Samer asked for it ("Yes, design it", after Claude checked his `preferredposition1` file in the chat), and answered its two questions the same day (§6): **Egypt stays at the Saudi Pro League's level, and a made player's abilities come from a real player of his position at his rating.** **Built on 9 Dec 2026: the last part, "As built", has what the files said when the weights were pinned, what was built and where the build goes beyond this design.** Everything marked "Claude's" can be changed.

## 1. In short

- **Today a made player is a copy of one player of the like-club** in the same position group: his abilities, his main position, his body and his rating. Only his name, number, country and face are his own. Samer picked that on 3 Dec 2026 ("Real names, Wikipedia": "Abilities and looks are copied from a like-club player in the same position"). So Egypt's 20 clubs play at the Saudi league's level, each player with one Saudi player's exact profile.
- **The design keeps everything else and changes the abilities.** Each made player gets a rating that fits his league, his club and his place in the squad. His abilities come from a real FC 27 player of his position at that rating, a different player for every made player. Every number the game derives from the abilities (overall, the six card numbers, potential) is worked out the way the files show the game does it.
- **The files say how the game rates a player** (§3): his overall is a fixed weighted sum of his attributes for his position, exact for 89 to 95% of the game's players and within 1 point for all of them. So the generator can give a player exactly the rating it means to.
- **The same project always builds the same files.** Every choice is made from the player's own id, and the players picked are kept in the project.
- **Samer's file is not used** (§5). It is a maxed-out template (every position rated 95), and the game's own players are a better source.

## 2. Today (as built, 3 and 4 Dec 2026; CLAUDE.md §4B)

- `layOverSquad` (`packages/engine/src/squad.ts`) lays the real squad list over the like-club's squad, position group by position group (GK, DF, MF, FW), in team-sheet order.
- `addClub` (`packages/engine/src/club.ts`) writes each made player as the like-player's `players` row with his own id, names, country and a generic head. Every other cell is the like-player's: the 34 attributes, `overallrating`, `potential`, `preferredposition1` to `7`, the roles, traits, skill moves, weak foot, foot, height, weight, birthdate, contract, wage and looks.
- The made club's `teams` row is the like-club's, ratings included. The dry run tilts results by `teams.overallrating` (`simulate/world.ts`), so a made club plays at its like-club's strength there too.
- Egypt is made like the Saudi Pro League: the clubs in the order of the source's newest table are laid over the Saudi clubs from the strongest down. The Saudi league's clubs are rated 60 to 78 (mean 67.8, §3.5).

## 3. What the files say (CONFIRMED from data, 9 Dec 2026, FC 27 `players.txt` and the club tables)

### 3.1 A player's overall is a weighted sum of his attributes
Fitted by least squares, per main position (`preferredposition1`), on the 20,346 players with international reputation 1:

| position (code) | players | exact | within 1 | the biggest weights |
|---|---|---|---|---|
| GK (0) | 2,261 | 91.7% | 100% | gkdiving .22, gkreflexes .21, gkhandling .21, gkpositioning .21, reactions .11, gkkicking .07 |
| RB (3) | 1,581 | 88.7% | 100% | slidingtackle .14, standingtackle .12, interceptions .11, crossing .10, reactions .08, defensiveawareness .08, stamina .08, ballcontrol .07, shortpassing .07, sprintspeed .07, acceleration .06, headingaccuracy .05 |
| CB (5) | 3,741 | 94.6% | 100% | standingtackle .18, defensiveawareness .14, interceptions .13, headingaccuracy .10, slidingtackle .10, strength .09, aggression .07, reactions .05, shortpassing .05, ballcontrol .04, jumping .03 |
| LB (7) | 1,470 | 89.3% | 100% | as RB |
| CDM (10) | 1,604 | 92.5% | 100% | shortpassing .15, interceptions .13, standingtackle .12, ballcontrol .11, longpassing .09, defensiveawareness .09, reactions .08, stamina .06, strength .05, aggression .05, slidingtackle .05, vision .04 |
| RM (12) | 1,091 | 90.9% | 100% | dribbling .15, ballcontrol .14, shortpassing .11, crossing .10, positioning .09, acceleration .08, reactions .07, vision .07, finishing .06, sprintspeed .06, longpassing .05, stamina .05 |
| CM (14) | 2,402 | 91.0% | 100% | shortpassing .17, ballcontrol .15, longpassing .13, vision .13, reactions .09, dribbling .07, positioning .06, stamina .06, standingtackle .05, interceptions .05, longshots .04 |
| LM (16) | 1,161 | 91.7% | 100% | as RM |
| CAM (18) | 1,201 | 93.6% | 100% | shortpassing .16, ballcontrol .16, vision .14, dribbling .13, positioning .09, reactions .08, finishing .07, longshots .05, acceleration .04, longpassing .04, sprintspeed .03 |
| RW (23) | 503 | 92.6% | 100% | dribbling .16, ballcontrol .15, finishing .10, positioning .10, crossing .09, shortpassing .09, reactions .07, acceleration .07, vision .06, sprintspeed .05, longshots .03 |
| ST (25) | 2,811 | 94.5% | 100% | finishing .19, positioning .13, ballcontrol .11, shotpower .10, headingaccuracy .10, reactions .08, dribbling .06, shortpassing .05, sprintspeed .05, strength .05, acceleration .04, longshots .03 |
| LW (27) | 520 | 93.3% | 100% | as RW |

- These weights are fits, rounded here. The game's own weights are probably round numbers close to them. A build pins them so that every stock player's overall comes out right, or says which players it does not.
- **International reputation adds to it:** the overall minus the fitted sum is 0 (median) for reputation 2 and 3, and +1 for reputation 4 and 5. Made players have reputation 1.
- The game's players have 12 main positions, the codes above. Left and right are told apart by the foot: 2% of right-backs (3) are left-footed, 88% of left-backs (7).

### 3.2 The six card numbers are weighted sums too
`pacdiv`, `shohan`, `paskic`, `driref`, `defspe` and `phypos` are columns of `players.txt`, and they are exact sums of the attributes:

| card number | outfield players (exact; all within 1) | goalkeepers |
|---|---|---|
| `pacdiv` | sprintspeed .55, acceleration .45 (99.1%) | = gkdiving (100%) |
| `shohan` | finishing .45, shotpower .20, longshots .20, volleys .05, penalties .05, positioning .05 (99.8%) | = gkhandling (100%) |
| `paskic` | shortpassing .35, vision .20, crossing .20, longpassing .15, curve .05, freekickaccuracy .05 (99.9%) | = gkkicking (100%) |
| `driref` | dribbling .45, ballcontrol .30, agility .10, composure .05, reactions .05, balance .05 (99.9%) | = gkreflexes (100%) |
| `defspe` | standingtackle .30, defensiveawareness .30, interceptions .20, headingaccuracy .10, slidingtackle .10 (100%) | not checked |
| `phypos` | strength .50, stamina .25, aggression .20, jumping .05 (99.9%) | = gkpositioning (100%) |

### 3.3 Age and potential
- Birthdates read as days from 14 Oct 1582 (Claude's reading; the ages come out right for footballers): median age 25.3 on 1 Jul 2026, 10% to 90% between 19.9 and 32.4.
- **Potential minus overall, median by age:** 16: +20, 17: +19, 18: +16, 19: +14, 20: +12, 21: +10, 22: +9, 23: +7, 24: +6, 25: +5, 26: +3, 27: +2, 28: +2, 29: +1, 30: +1, then +2 to +4 from 31 to 35.

### 3.4 Players of one position and level are not alike
Players rated 64 to 70 differ from their position's median profile at that level by 4.7 (GK), 5.7 (CB), 4.9 (CM) and 5.5 (ST) points per attribute on average. A median profile would make every made centre-back the same player. Real players keep that variety.

### 3.5 Teams and leagues
- **A team's `overallrating` is a little below the mean of its eleven's overalls** (`default_teamsheets` places 0 to 10). Over the 611 teams of the men's club leagues it is within 1 point for 513 (84%) and within 2 for 595 (97%), most often 1 below. So the game's team formula is not the plain mean; a build fits it.
- `teams` has eight ratings: `overallrating`, `attackrating`, `midfieldrating`, `defenserating` and a `matchday` twin of each.
- **Squads:** 27 players (median). Against the team's overall, its eleven are +0.7 on average, the bench (`teamplayerlinks.position` 28) −3.5 and the reserves (29) −8.6 (medians over the 611 teams).
- **How strong each league of the game is** (mean team `overallrating`, lowest to highest, clubs):

| mean | range | clubs | league |
|---|---|---|---|
| 57.7 | 55–65 | 13 | Indian Super League (2149) |
| 60.4 | 58–64 | 10 | Rep. Ireland Premier Division (65) |
| 61.5 | 58–64 | 12 | Australia A-League (351) |
| 61.8 | 60–64 | 24 | England League Two (61) |
| 63.4 | 60–66 | 16 | China Super League (2012) |
| 63.8 | 60–67 | 20 | Germany 3. Liga (2076) |
| 65.0 | 62–69 | 24 | England League One (60) |
| 65.5 | 63–70 | 16 | Romania Liga I (330) |
| 65.9 | 63–71 | 16 | Norway Eliteserien (41) |
| 66.0 | 63–69 | 16 | Sweden Allsvenskan (56) |
| 66.2 | 63–70 | 12 | Austria Bundesliga (80) |
| 66.2 | 64–71 | 18 | France Ligue 2 (17) |
| 66.2 | 63–69 | 12 | Korea K League 1 (83) |
| 66.5 | 62–74 | 12 | Scotland Premiership (50) |
| 67.0 | 62–71 | 12 | Switzerland Super League (189) |
| 67.3 | 63–72 | 12 | Denmark Superliga (1) |
| 67.3 | 64–71 | 18 | Poland Ekstraklasa (66) |
| **67.8** | **60–78** | **18** | **Saudi Pro League (350): Egypt's level today** |
| 68.2 | 66–72 | 20 | Italy Serie B (32) |
| 68.6 | 66–76 | 18 | Germany 2. Bundesliga (20) |
| 68.6 | 65–75 | 22 | Spain Segunda División (54) |
| 68.7 | 65–74 | 18 | Belgium Pro League (4) |
| 69.0 | 66–73 | 30 | USA Major League Soccer (39) |
| 69.1 | 63–77 | 18 | Holland Eredivisie (10) |
| 69.4 | 64–79 | 18 | Turkey Süper Lig (68) |
| 70.2 | 65–79 | 18 | Portugal Primeira Liga (308) |
| 70.2 | 66–76 | 30 | Argentina Primera División (353) |
| 70.4 | 66–74 | 18 | Mexico Liga MX (341) |
| 70.5 | 67–76 | 24 | England Championship (14) |
| 74.3 | 68–85 | 18 | France Ligue 1 (16) |
| 75.6 | 69–85 | 18 | Germany 1. Bundesliga (19) |
| 75.8 | 70–82 | 20 | Italy Serie A (31) |
| 76.5 | 70–85 | 20 | Spain Primera División (53) |
| 78.8 | 72–85 | 20 | England Premier League (13) |

### 3.6 Other cells
- **`players.txt` has no work-rate column** (no column name has "work" in it). Where FC 27 keeps work rates is not known.
- Weak foot (`weakfootabilitytypecode`) is 1 to 5 stars, skill moves 0 to 4, foot 1 (right) or 2 (left), height 151 to 210 (cm), weight 45 to 105 (kg).
- A player also has `role1` to `role9`, `preferredposition2` to `7`, `trait1`, `trait2`, `icontrait1`, `icontrait2`, `growthprofile`, `personality`, `modifier` (0 to 4) and `skillmoveslikelihood` (0 to 4). What most of these do is not known.

## 4. The design (Claude's)

### 4.1 Three levels of rating
1. **The league:** a level, given as a league of the game it is like, chosen for each imported league. For Egypt it is the Saudi Pro League, today's level (Samer, 9 Dec 2026; §6).
2. **The clubs:** the made clubs take that league's team ratings, strongest first, in the order the clubs are made in today (the source's newest table, top on top). When that league has another number of clubs, the ratings in between are filled in evenly. A club's rating can be typed over on the Import screen, and the typed rating stays until it is taken back.
3. **The players:** a made player's target rating is his club's rating plus what the game's squads usually have at his place: +0.7 in the eleven, −3.5 on the bench, −8.6 among the reserves (the medians of §3.5), with a small change of −2 to +2 made from his id, so that no two clubs' squads have the same shape. A further copy of a like-player (the list had more players of his position than the like-club) is a reserve.

### 4.2 His abilities: a real player of his position at his rating
- **His position** is the place he takes on the like-club's team sheet, as today: the like-player's `preferredposition1`. The squad list only says GK, DF, MF or FW. When the scraper reads each player's own page (Samer's "Ages too", 6 Dec 2026, not built), it can give his exact position from that same page.
- **The model player ("donor")** is a player of the game whose main position is his and whose overall is his target rating:
  - Only players of the men's club leagues of §3.5 are taken. No national team, free agent, "Classic" team, Create Player League, youth squad or 5v5 team.
  - Of all such players, one is picked by the made player's id, so the pick is the same every time.
  - No two made players of a project share a model player. Those leagues' 612 clubs have 16,991 players, so for one position at one rating there are between 4 (right wingers at some ratings) and more than 200 (centre-backs rated 65) to pick from.
  - When no free player has exactly that rating, the nearest is taken, and his attributes are moved to it (below).
- **What he takes from the model player:** the 34 attributes, skill moves and their likelihood, weak foot, foot, traits (`trait1`, `trait2`, `icontrait1`, `icontrait2`), roles (`role1` to `role9`), other positions (`preferredposition2` to `7`), height and weight. Together these are how a player plays, and they belong together: a strong centre-back is also a tall one.
- **Moved to his rating:** every attribute that carries weight for his position (§3.1, weight .03 or more) moves by the same number of points until the position's sum gives his target rating exactly. Each attribute stays between 1 and 99.
- **Worked out from his attributes:** `overallrating` (the sum of §3.1), the six card numbers (§3.2), and `potential`, which is his rating plus the median for his age (§3.3), never below his rating.
- **What stays as today:** his name, number, country and generic face; his birthdate (until the scraper reads it); his contract, wage, release clause and join date; his looks. `growthprofile`, `personality` and `modifier` stay the like-player's too, because nobody knows what they do (§7).
- International reputation is 1. That is the like-players' value in most cases anyway: 20,346 of the 21,623 players have it.

### 4.3 The club's ratings
- The made club's eight team ratings (§3.5) are worked out from its made squad, by formulas read off the 611 stock teams in the build. The overall is close to the mean of the eleven; the attack, midfield and defence ratings have not been measured yet. Where no formula fits the stock teams to within 1 point for 9 in 10 of them, the build says so.
- So the dry run plays the made league at its new level.

### 4.4 The same files every time
- Every choice comes from the made player's id or the club's id, never from the clock.
- **The model player is kept in the project** with the made player, like his own id. A made player keeps his model player through every build, a title update included. When a title update takes the model player out of the files, a new one is picked and the screen says so.
- `compforge export` builds the same files from an export's `project.json`, byte for byte, as today.

### 4.5 In the app
- **Import screen:** the level of each imported league ("Ratings like: Saudi Pro League") and each made club's rating, which can be typed over.
- **A made club's squad,** on the Import screen where the made club unfolds: every player with his position, rating, potential, age and "plays like <model player>, <his club>".
- The Kits screen is not touched.

### 4.6 The validator and the dry run
- New rules, each checked to hold in stock before it is turned on: [E] an attribute outside 1 to 99; [W] an `overallrating` more than 1 from the sum of §3.1 for the player's position; [W] a card number more than 1 from its sum.
- The dry run is as it is. It reads `teams.overallrating`, which the generator now writes.

### 4.7 Tests
- The fitted sums reproduce every stock player's overall and card numbers (or the build lists the exceptions).
- A made player of every position and of ratings 50 to 85 comes out at his target exactly.
- Two builds of one project give the same files; a made player keeps his model player.
- The golden test is untouched: nothing of this changes the loaded files.

## 5. Samer's file (`preferredposition1`, pasted 9 Dec 2026) is not used

Checked against `players.txt` the same day:
- 43 of its 45 fields are columns of `players.txt`; its two work rates are not. Its 28 positions are FIFA's position list.
- It is a maxed-out template: every position is rated 95, and defenders get attacking skills (its centre-back has 70 finishing and 85 crossing). Its sweeper, a defender's position, has exactly its centre-forward's numbers.
- Scaled down in proportion to a 67, it misses the game's real 64–70 players of the same position by 4 to 7 points per attribute on average (centre-backs: long shots +22, crossing +20; goalkeepers: stamina +35).
- Its weak foot runs 0 to 4, the table's 1 to 5. None of the game's 21,623 players has one of its `trait1` values.
- It is not anywhere in `Downloads`, and nothing in it says which program reads it.

## 6. Samer's decisions

Asked in the chat on 9 Dec 2026, with choices to pick from (the words in quotes are the choice he picked):
1. **How strong a made league like Egypt's should be** (each made club takes the team ratings of the league picked, strongest first, in the order the clubs are made in): **"Like Saudi Pro League"**, today's level, with clubs rated 60 to 78. The other choices were "Like Scottish Prem" (62 to 74), "Like France Ligue 2" (64 to 71) and "Like China Super League" (60 to 66). None was marked as recommended. So Egypt's club ratings stay as they are today; each can still be typed over on the Import screen (§4.1), and what changes is the players.
2. **Where a made player's abilities come from:** **"Real player at his level"**, the choice Claude recommended (§4.2). The other choice was "His like-player, moved". This replaces the part of his pick of 3 Dec 2026 ("Real names, Wikipedia") that said abilities are copied from a like-club player; the names, numbers, positions and countries of the squad list stay.

Taken without asking, and open to change: the squad shape of §4.1 (the game's usual, not the like-club's own); the model player's height and weight until the scraper reads the real ones; the exact position and birthdate from each player's own page when "Ages too" is built.

## 7. Not known

- Whether the game works a player's overall out again from his attributes or shows the stored one. The generator writes both, and they agree.
- The game's team-rating formula (§3.5: not the plain mean of the eleven).
- Where FC 27 keeps work rates; what each bit of the traits and the roles means; what `growthprofile`, `personality` and `modifier` do.
- The birthdate's day 0 (§3.3) is Claude's reading.
- The exact weights of §3.1: they are fits, to be pinned in the build.
- Only an import in FET and a look in the game can say that made players play as their ratings say.

## As built (9 Dec 2026)

Built the same day, in a session started from another one. Samer's are the two answers of §6; everything else below is Claude's, and every rule says so. Code: `packages/engine/src/ratings.ts`, `made-players.ts`, `validate-players.ts`, `club.ts` (`addClub`); `apps/desktop/src/project/clubs.ts`, `project/design.ts`, `project/working.ts`, `ui/MakeClubs.tsx`.

### What the files say, pinned (CONFIRMED from data, 9 Dec 2026)

**A player's overall is exact, not a fit.** §3.1's weights were least-squares fits, exact for 89 to 95%. Pinned, they are whole percent that add up to 100 for every position, rounded half up, plus a whole point or two for four kinds of position. That gives the overall of **20,341 of the 20,346 players of international reputation 1**:

| formula | positions | weights (percent) | bonus |
|---|---|---|---|
| GK | 0 | gkdiving 21, gkhandling 21, gkpositioning 21, gkreflexes 21, reactions 11, gkkicking 5 | +1 |
| full-back | 3, 7 | slidingtackle 14, interceptions 12, standingtackle 11, crossing 9, reactions 8, stamina 8, defensiveawareness 8, ballcontrol 7, sprintspeed 7, shortpassing 7, acceleration 5, headingaccuracy 4 | +2 |
| CB | 5 (and 4, 6) | standingtackle 17, defensiveawareness 14, interceptions 13, strength 10, headingaccuracy 10, slidingtackle 10, aggression 7, shortpassing 5, reactions 5, ballcontrol 4, jumping 3, sprintspeed 2 | 0 |
| CDM | 10 (and 9, 11) | shortpassing 14, interceptions 14, standingtackle 12, ballcontrol 10, longpassing 10, defensiveawareness 9, reactions 7, stamina 6, aggression 5, slidingtackle 5, strength 4, vision 4 | +1 |
| wide midfielder | 12, 16 | dribbling 15, ballcontrol 13, shortpassing 11, crossing 10, positioning 8, reactions 7, acceleration 7, vision 7, sprintspeed 6, finishing 6, stamina 5, longpassing 5 | +1 |
| CM | 14 (and 13, 15) | shortpassing 17, ballcontrol 14, vision 13, longpassing 13, reactions 8, dribbling 7, positioning 6, stamina 6, standingtackle 5, interceptions 5, longshots 4, finishing 2 | 0 |
| CAM | 18 (and 17, 19) | shortpassing 16, ballcontrol 15, vision 14, dribbling 13, positioning 9, reactions 7, finishing 7, longshots 5, acceleration 4, longpassing 4, sprintspeed 3, agility 3 | 0 |
| winger | 23, 27 | dribbling 16, ballcontrol 14, finishing 10, crossing 9, positioning 9, shortpassing 9, reactions 7, acceleration 7, sprintspeed 6, vision 6, longshots 4, agility 3 | 0 |
| ST | 25 (and 24, 26) | finishing 18, positioning 13, headingaccuracy 10, shotpower 10, ballcontrol 10, reactions 8, dribbling 7, strength 5, sprintspeed 5, shortpassing 5, acceleration 4, longshots 3, volleys 2 | 0 |

- The weights are the ones FIFA has used for years. The bonuses are new to Claude; the files show them (a linear fit with a free constant, made to miss as few players as it can, gives +1.01 for goalkeepers and +1.88 for full-backs; whole points give every player).
- **The five players it does not give:** 27251, 27254, 27263 and 27264, placeholders of team 114019 ("FIFA Twist", not a club league), every attribute 1 (one of them 27) and rated 1 where the sums give 2 or 3; and 259480, an attacking midfielder rated 83 whose sum is 82 (rounded from 81.63).
- **A higher reputation carries 0 to 4 points more,** which nothing in the files explains: reputation 2, 240 players +0 and one +1; reputation 3, 656 +0, 106 +1, 2 +2; reputation 4, 53 +0, 117 +1, 2 +2; reputation 5, 22 +0, 73 +1, 4 +2, one +4. A made player has reputation 1.
- **The six card numbers are exact for every one of the 21,623 players** with §3.2's weights. A goalkeeper's fifth number (`defspe`, his speed; §3.2 had "not checked") is 40% sprint speed and 60% acceleration, rounded half up; an outfield player's pace is 55 and 45.
- **Every attribute of stock is 1 to 97.**

**Potential by age** is read off the 16,983 players of the 34 men's club leagues, where the model players come from, not all players as §3.3 has it: 16: +20, 17: +19, 18: +17, 19: +15, 20: +12, 21: +11, 22: +9, 23: +7, 24: +6, 25: +5, 26: +3, 27 to 32: +2, 33 and 34: +3, 35: +4, 36 and 37: +5, 38 and 39: +6, 40: +7 (the median, the lower middle one of an even number; a younger player counts as 16, an older one as 40). Against §3.3 it is one more at 18, 19 and 21, and +2 where §3.3 has +1 at 29 and 30. An age is counted in whole years on 1 July 2026 from the birthdate as days from 14 Oct 1582 (§3.3's reading). No player of stock has a potential below his overall.

**The pool:** 16,983 players of 611 teams (§4.2 has 16,991 and 612; §3.5 has 611). A men's club league is one of leagues.txt that is not a women's or an international one, of a nation with a country code in nations.txt: the 34 of §3.5's table. At each end it has players of every position rated 47 to 49 and 87 to 90.

**A team's ratings are not in the files** (§7 said so). What was found:
- The matchday twin is the same as the plain rating in all 611 club teams.
- **The overall is built from the three lines:** from the stored attack, midfield and defence, (defence × defenders + midfield × midfielders + attack × attackers + goalkeeper) / 11, with the formation's own `defenders`, `midfielders` and `attackers` (halves where a place is shared, as a holding midfielder is), rounded, gives the overall exactly for 418 teams and within 1 point for 604 (98.9%).
- **What the lines are made of is what is not known.** The best of many readings tried (means of the overalls by line, weighted by kind of place, rounded either way; the best players of a line; least squares on attributes) is the plain one: a line's rating is the mean overall of its places, rounded down (the back is places 1 to 8, midfield 9 to 19, up front 20 to 27).

So `teamRatings` reads them that way, and the overall from those lines. **How well it fits the 611 teams** (exactly, and within 1 point): overall 291 (47.6%) and 556 (91.0%); defence 365 (59.7%) and 576 (94.3%); midfield 295 (48.3%) and 553 (90.5%); **attack 324 (53.0%) and 471 (77.1%): within 1 point for fewer than 9 teams in 10, which §4.3 asked the build to say.** The doc's plain mean of the eleven, rounded, was within 1 for 84%. Nothing waits for it: a made club's overall comes out at its rating by construction (below), and the dry run reads only the overall.

### What was built

- **The engine** (`ratings.ts`): the formulas above as data, `overallOf`, `cardNumbersOf`, `POTENTIAL_GAP` and `potentialFor`, `ageOn`, `moveToRating` (§4.2: the attributes of 3 percent or more, all by the same number of points, as few as it takes; a point moves the sum by less than a point of rating, so a number of points always hits the target, unless the attributes run into 1 or 99, when the lighter ones move one at a time), `teamRatings`, and the short names of the position codes.
- **The pick** (`made-players.ts`): `modelPool` (the players of the men's club leagues by position and by what their attributes give, without the clubs the project makes, which can play in a league that counts: Egypt's is written as one); `pickModel`; `leagueRatings` and `filledIn` (§4.1); `placeTarget`; `rateSquad`; `refreshModels`.
- **`addClub`:** a player with a model (`ClubPlayerSpec.model` and `rating`) takes §4.2's cells from the model (`MODEL_CELLS`), has his attributes moved to his rating, and his overall, card numbers and potential worked out; his international reputation is 1. Everything else is the like-player's, as before. The club's eight ratings are worked out from its eleven. A squad without models is written as before, ratings and all.
- **The validator** (`validate-players.ts`, §4.6): [E] `player.attribute`, [W] `player.overall`, [W] `player.card`. Each holds in stock. **The overall rule holds only when it is scoped:** to players of reputation 1 or 2 rated above 1. Otherwise stock has 11 warnings: the nine players of reputation 3 to 5 with 2 or 4 points more, and two of the placeholders.
- **The project** (`project/clubs.ts`): a design that makes clubs has a level (`Design.level`); a made club has the rating its players are rated for (`MadeClub.rating`) and whether Samer typed it (`ratingTyped`).
- **The Import screen** (`ui/MakeClubs.tsx`): "Ratings like" with the 34 leagues, the figures it gives the clubs, a rating to type over on every made club ("Rate it so", "Take it back"), and, when a club is opened, its players: number, name, position, place, rating, potential, age, and "plays like" a player of the game and his club, with the model's own rating where his abilities were moved. A project made before 9 Dec 2026 has a button that rates its clubs: "Rate the players of these 20 clubs like ROSHN Saudi League".

### Claude's, beyond the design

- **The level** is a league of the game; a design that has none picked is rated like the league its own row in leagues.txt is made like. That is the Saudi Pro League for Egypt, which is Samer's answer. The choices are the 34 men's club leagues but those the project writes, the weakest first.
- **Filled in evenly** is in whole hundredths of a place, rounded half up. Egypt's 20 from the Saudi league's 18: 78, 76, 75, 75, 74, 71, 69, 68, 67, 67, 67, 66, 65, 64, 63, 63, 63, 63, 61, 60.
- **A target** is the club's rating plus the place's median (+0.70, −3.50, −8.60) plus a change of −2.00 to +2.00 from a 32-bit mix of the player's id, rounded half up and kept between 40 and 92. A further copy of a like-player is a reserve, as §4.1 says.
- **The club comes out at its rating:** after that, the eleven's targets are nudged a point at a time, the player furthest below his mark first (or above it), until the club's overall worked out from them is its rating. The attack, midfield and defence are whatever the eleven give.
- **Every made player gets a model,** the like-club's players who stay under their own names (a club with no squad list, a place the list has nobody for) included, so that every player is at his target.
- **The pick by id** is a score for every free candidate from the made player's id, the highest winning ("rendezvous" hashing). So a pick does not move when other made players take other candidates: rated again for the same rating, a club gets the very same players. The first build counted from the id modulo the number of free players; in a browser pane that gave a club whose rating was typed and taken back some other players, and it was changed.
- **When the rating stays, the players stay:** rating a club again keeps a player's model while his target is the same and the model is still free.
- **When ratings change:** when clubs are made (only the new ones), on the button, when the level changes (every club whose rating was not typed and that is rated already), and when a rating is typed or taken back. Nothing else changes a club's players. A club made later is rated by its place in the order the clubs were made in; the others keep theirs. So an update of the real world (SMART.md §3) still never changes a club's players.
- **A title update:** a model that players.txt no longer has, or who plays another position than the like-player now, is replaced when the project is built, picked the same way at the same rating. The build says so per club (`BuiltClub.remodelled`), and the export writes the new pick. The project keeps naming the old one until its club is rated again.
- **Not touched:** `growthprofile`, `personality` and `modifier` stay the like-player's, as §4.2 has it; so do birthdate, contract, wage, release clause, join date and looks.

### Egypt, from a copy of Samer's newest export (9 Dec 2026)

`exports/compforge-20261208-161229/project.json`, read and never written. Run with the app's own code on the worktree's reference data. Before anything was rated, the copy built his export's `players.txt`, `teams.txt` and `teamplayerlinks.txt` byte for byte. Then all 20 clubs were rated like the Saudi league:

| club | rating | attack | midfield | defence | players | their ratings |
|---|---|---|---|---|---|---|
| Pyramids | 78 | 80 | 78 | 79 | 32 | 68–80 |
| Al Ahly | 76 | 77 | 77 | 76 | 36 | 67–79 |
| Zamalek | 75 | 74 | 75 | 76 | 35 | 65–78 |
| Ceramica Cleopatra | 75 | 75 | 75 | 75 | 33 | 64–78 |
| Al Ittihad | 74 | 73 | 75 | 73 | 28 | 65–76 |
| Modern Sport | 71 | 71 | 72 | 71 | 32 | 61–74 |
| Al Mokawloon Al Arab | 69 | 71 | 69 | 69 | 28 | 59–71 |
| National Bank of Egypt | 68 | 67 | 68 | 69 | 29 | 58–71 |
| Smouha | 67 | 68 | 67 | 67 | 32 | 56–68 |
| ZED | 67 | 68 | 67 | 68 | 36 | 57–69 |
| Montakhab El Suez Petrojet | 67 | 67 | 67 | 67 | 34 | 57–69 |
| Al Masry | 66 | 68 | 66 | 66 | 32 | 57–69 |
| El Qanah | 65 | 68 | 65 | 66 | 31 | 54–68 |
| Tala'ea El Gaish | 64 | 65 | 63 | 65 | 30 | 54–66 |
| Wadi Degla | 63 | 64 | 63 | 63 | 32 | 53–65 |
| El Sharkia Enppi | 63 | 64 | 64 | 64 | 28 | 54–65 |
| Ghazl El Mahalla | 63 | 63 | 63 | 64 | 32 | 53–65 |
| Asyut Petroleum | 63 | 66 | 63 | 63 | 30 | 53–66 |
| Abou Qir | 61 | 62 | 61 | 62 | 23 | 56–64 |
| El Gouna | 60 | 61 | 60 | 60 | 30 | 50–62 |

- Every club's overall in teams.txt is its rating. All 623 players are at their targets, each with a model player of his own (623 different ones).
- Validator: no error, two warnings, the two his export has (the names of the league and of the cup are not in FET yet). `compforge validate --clubs` on the export: no error, no warning, stock's 7 notes, over 22,246 players.
- Dry run of two seasons: nothing to fix.
- The export (27 files) was rebuilt by `npm run compforge -- export <its project.json>`: the 26 files the command line writes, byte for byte.

### Checked

By tests (engine: `ratings.test.ts`, `made-players.test.ts`, `validate-players.test.ts`; app: `ratings.test.ts` and the Import screen's), by the run above, and in a browser pane on a dev server of Claude's own (port 1436) with a copy of the same project: the button rated the 20 clubs; Al Ahly typed 80 and taken back was the same club again, model players and all; Ligue 2 as the level rated 19 clubs again (the 20th's figure did not change); an opened club listed its squad. The port's storage was emptied afterwards; Samer's window and project were not touched.

**Not tried:** the files in FET and the made players in the game. **Not done:** each player's exact position and birthdate from his own page ("Ages too", not built); work rates (no column has them).

## As built: fillers (10 Dec 2026)

Samer asked for filler players that day ("also let it so if the teamm doesnt have a enough five it filler players") and answered four questions (CLAUDE.md §4B "Fillers" and §12): names mixed from real players of the team's country, 27 a club and 26 a national team, a button for clubs made before, and a national team's fillers among the free agents. What it means for ratings is Claude's, and follows this paper:

- **A filler is rated like every made player** (§4.1, §4.2): his target is his team's rating plus the usual for his place and his change of −2 to +2, and his abilities come from a model player of his like-player's main position at that rating, never one another made player of the project has. A filler in the eleven is nudged with the others until the club's overall is its rating.
- **Fillers that fill a squad up to its size are reserves** (−8.6): a club's are laid over the like-club's players it has no copy of yet, in the order of its sheet, then over further copies; a national team's over the like-team's reserves. So they never change the eleven, and the eleven's targets stay as they were.
- **A club made before gets its fillers on the button** ("Give these N clubs fillers"): a like-club player under his own name keeps his id, place, target and model player, and only gets a filler's name and the club's country; the fillers that come in are rated for the rating the club has, which is not worked out again (a club made earlier can have another rating than its place in the level's order gives today). A national team made before is filled the same way ("Fill it up to 26 with fillers"), around its level.
- **His age** is his like-player's, so his potential is his rating plus the usual for that age (§3.3), as for every made player whose birth date the source does not give (CLAUDE.md §12 item 70).
- **Checked** by tests and on a copy of Samer's project of 9 Dec 2026 (CLAUDE.md §4B): after the button, Abou Qir's 27 are rated 61 to 64 in the eleven, 56 to 59 on the bench and 51 to 53 in reserve for its 61, each with a model player of his own; Senegal's three fillers are rated 68 to 70 around its level. **Not tried in FET or in the game** (CLAUDE.md §12 item 69).
