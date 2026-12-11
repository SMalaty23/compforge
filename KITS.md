# Kits — real kits, not generic ones

<!--
Samer's paper, as he pasted it into the chat on 6 Dec 2026 (the paste held the text twice;
it is here once). The words are his. Only the Markdown was put back by Claude: headings,
tables and lists. What Claude found when checking the paper against the sample kit set and
the game's kit table, what Samer answered to its questions, and what CompForge does with it
is in the last part, under its own heading.

Three things differ from this repo as it stood that day: the Egyptian Premier League is
league 1336 and not 9001 (Samer, 5 Dec 2026), the scraper reads Wikipedia and not
Transfermarkt (Samer, 3 Dec 2026), and the paper's last question was answered earlier on
6 Dec 2026 (shorts and socks, PNG, slots 3 and 4).
-->

Companion to CLAUDE.md §10 (which this replaces in detail). Same labels: **CONFIRMED** = proven from the sample files and DB, **INFERRED** = best reading, not yet proven in-game.

**Samer's rule (Dec 2026): every kit must look like the club's real kit.** That means:

- the real crest
- the real kit-maker logo
- the real sponsors
- the real design
- the real number and name colours

A plain coloured shirt is a failure state, not an output. If the app can't make the real thing, it says what's missing and flags the kit. It never quietly ships a generic shirt.

## 1. What the stock files tell us

### 1.1 A kit is several layers, not one picture (CONFIRMED from reference/kits/, Egypt away)

| layer | file | what's in it | made by us? |
|---|---|---|---|
| Design | `jersey_<team>_<type>_0_color.png` 2048² | base colour, trims, panels and patterns on the UV layout. No crest and no kit-maker logo baked in, just a dark placeholder blob where the crest goes and the FC hem label | yes, per kit |
| Crest | `crest_<team>_<type>_0_color/normal/coeff.png` 256/256/128 | the chest badge with alpha (Egypt's stock crest is the flag) | yes, per club |
| Kit maker | `brand_jersey_<team>_<type>_0_color/normal/coeff.png` | the manufacturer logo with alpha (Egypt = Puma cat) | yes, from a brand library |
| Seams/material | `jersey_…_normal`, `_coeff`, `_taa` | stitching, regions, unknown TAA mask | copy from a template |
| Fabric | `weave_jersey_…_array_000–003` | weave tiles | copy from a template |

So the game places the crest and the logo itself. We supply them as separate textures, and we never paint them into the design.

### 1.2 teamkits.txt carries the rest (CONFIRMED columns; 4,054 stock kits)

| field(s) | meaning | stock evidence |
|---|---|---|
| `teamtechid`, `teamkittypetechid`, `year` | team, slot, season | slots 0 home 1520, 1 away 964, 2 GK 1400, 3 third 92, 4–7 extras 76 |
| `isgeneric` | 0 = real kit | 4,053 of 4,054 are 0. Stock has basically no generic kits, so ours mustn't be generic either |
| `hasadvertisingkit` | kit carries a sponsor | 598 kits = 1 (Everton, Man City, Middlesbrough…). INFERRED: sponsors are part of the design texture and this flag tells the game they're there |
| `jerseyrightsleevebadge` | league patch = league asset id | 13 PL, 14 Championship, 60/61 L1/L2, 353 Argentina, 54 Segunda… |
| `jerseyleftsleevebadge` | second patch (competition / league) | 350 Saudi, 2012 China, 2149 India, 83 Korea, 39, 68, 4… |
| `chestbadge` | extra chest badge (champions / special) | 80, 351, 500308… (meaning of each id INFERRED) |
| `numberfonttype`, `jerseynamefonttype`, `shortsnumberfonttype` | number and name fonts | many fonts (260, 1, 23, 267…), club-specific |
| `jerseynumbercolor{prim,sec,ter}{r,g,b}`, `jerseynamecolor*`, `jerseynameoutline*`, `shortsnumbercolor*` | number and name colours | per kit |
| `teamcolor{prim,sec,tert}{r,g,b}` + `…percent` | dominant colours and their share | Egypt away: 221,221,221 at 93%, red 6%, … must match the texture |
| `jerseycollargeometrytype`, `jerseyshapestyle`, `jerseyfit`, `jerseytemplateindex`, `shortstemplateindex`, `sockstemplateindex`, `shortstyle` | the 3D shape (collar, cut) and the shorts/socks templates | collar 0 / 7 / 8 / 11 / 19 most common |
| `captainarmband`, `armbandtype` | armband | |

**Egyptian Premier League patch:** the sleeve badge is a league asset id. New kits for 9001 clubs set `jerseyrightsleevebadge = 9001`, which needs a 9001 league badge asset in the game. Where that lives is open question Q3.

## 2. Where each real piece comes from

| piece | primary source | fallback | stored in world.db |
|---|---|---|---|
| Crest | Transfermarkt club page crest (the scraper already visits it); HQ PNG with alpha | Samer drops a PNG | `club_assets(crest_png, source, approved)` |
| Kit maker per season | Transfermarkt / kit DB field if the scraper finds it | Samer picks from the brand list | `kits(maker)` |
| Kit-maker logo | brand library in `assets/brands/`. Seed it by extracting every `brand_jersey_*` texture from stock FC 27 kits (Adidas, Nike, Puma, Umbro, Kappa…), so the logos are already game-ready | Samer adds a PNG | `brands(name, png)` |
| Sponsors (chest, sleeve, back) | sponsor names from the scraper where available; logos in `assets/sponsors/` | Samer drops PNGs; mono-white / mono-black variants generated | `kits(sponsor_chest, sponsor_sleeve, sponsor_back)` |
| Design | a reference image per kit (front, ideally back): Samer drops it, or a kit-reference source he chooses | nothing. No reference = kit flagged "needs reference", never generic | `kits(ref_front, ref_back)` |
| Number/name font & colours | the club's existing stock FC 27 kit if it has one; otherwise picked from the reference | closest stock font | `kits(font, number_rgb…)` |
| League patch | league asset id of the club's league | none | derived |

Copyright/terms: crests, logos and kit photos belong to their owners. This is personal use only (CLAUDE.md §1). Don't redistribute the asset library, and respect each site's terms when scraping.

## 3. The big shortcut: don't remake what FC 27 already has

Most clubs in stock FC 27 already have real, licensed kits. The kit maker has three jobs, in this order:

1. **Keep:** the club exists in stock with a real kit → copy its textures and teamkits rows as they are (re-id if the team id changes). Zero work.
2. **Update:** the stock kit is last season's → rebuild only the design layer (and sponsor/maker if they changed). Keep the stock crest, fonts and shape.
3. **Create:** clubs with no stock kit (the whole Egyptian league, other new clubs) → full pipeline (§4).

The Kits screen shows each club's status: Stock ✓ / Needs update / Needs creating / Missing piece (crest, sponsor, reference…).

## 4. Create pipeline (per club, per slot)

1. **Kit recipe** (JSON, editable in the Kits screen), built from the reference image:
   - `base`: colour (or gradient)
   - `pattern`: one of plain / stripes (count, width, colours) / hoops / halves / quarters / sash / chevron / pinstripe / sublimated pattern image (tiled or placed, for modern kits with prints)
   - `sleeves`: colour, cuff trim (colour and width)
   - `collar`: colour, trim, `jerseycollargeometrytype`
   - `side_panels`, `shoulder_stripes` (3-stripe or brand tape)
   - `sponsors`: logo, position (chest / sleeve / back), size, mono or full colour
   - `maker`, `crest`
   - `numbers`: font, colours, outline
2. **Colour help:** extract dominant colours from the reference (k-means), then Samer confirms or edits. No colour is ever made up.
3. **Render `jersey_color` at 2048²** onto the approved UV region map (built once from the stock seams; Samer signs it off by eye).
   - Sponsors are composited into the front-torso, sleeve or back regions at real-world proportions, if Q1 confirms they're baked into the design.
   - Leave the crest placeholder area as stock does.
4. **Crest & maker textures:**
   - Resize to 256² RGBA with clean alpha (no halo).
   - `normal` = flat (128,128,255) with a subtle edge from the alpha; `coeff` copied from the template.
   - Brand logos come from the library, already game-ready.
5. **Copy** `normal`, `coeff`, `taa` and weave files from the template kit (the closest stock kit by collar/shape).
6. **Write teamkits:**
   - Clone the template row.
   - Set team, slot, year and `isgeneric=0`.
   - `hasadvertisingkit` = sponsors present.
   - Sleeve badges = league ids; fonts and colours from the recipe.
   - `teamcolor*` and the percents computed from the rendered pixels, not typed. That's how the match check stays green.
7. **Validate** (§6), then show the side-by-side: reference photo | our render on the shirt mock | flat UV.

Batch mode runs steps 1–7 for a whole league. Kits with a missing reference or asset stop at the right step and go to the "needs" queue.

## 5. Kits screen (replaces the generic mock in canvas artboard 6)

- **Left:** league → clubs, each with a status chip (Stock ✓ / Update / Create / Missing).
- **Centre:**
  - reference image on the left, our render on the right, same size, with a toggle for flat UV
  - the crest and maker logo rendered where the game puts them, so Samer sees the full shirt
- **Right:**
  - slots Home 0 / Away 1 / GK 2 / Third 3
  - the recipe editor (base, pattern, sleeves, collar, sponsors, numbers)
  - crest / maker / sponsor wells showing the actual logos (drag a PNG to replace)
  - colour chips with "from reference" markers
  - the teamkits row preview
  - checks
- **Bottom strip:** the whole league as real-looking shirts with crest + sponsor. Generate all only works on clubs that have their pieces; the rest are listed as "missing X".

## 6. Checks (validator)

- [E] Kit with no crest, no maker logo, or no design reference (`isgeneric` would effectively be a lie).
- [E] `hasadvertisingkit=1` but no sponsor logo, or a sponsor logo present with the flag at 0.
- [E] `teamcolor*` don't match the rendered texture (computed, so this should never fire unless someone edits by hand).
- [E] Crest or logo PNG without alpha, wrong size, or with a visible halo (alpha edge check).
- [E] Missing any of the 18 files for a kit, or wrong names (`part_team_type_year_map.png`).
- [W] Number colour too close to the shirt colour (unreadable numbers): contrast < 3:1.
- [W] Home and away too similar (clash) for the same club; GK kit clashes with both outfield kits.
- [W] Sleeve badge league id ≠ the club's league (wrong patch after promotion/relegation).
- [I] Stock kit kept unchanged.

## 7. Questions for Samer (ask, don't guess)

1. **Sponsors:** are they painted into `jersey_color`, or separate textures like the crest? Please send one club kit file set that has a sponsor (any PL club, e.g. Everton home). That one sample answers it.
2. **Crest for national teams:** keep the stock style (Egypt = flag), or use the real federation badge?
3. **League patch:** where does the game get the sleeve badge picture for a league id (needed for 9001)? Is it a texture you can add with FET?
4. **Kit references:** will you drop reference images yourself, or should the scraper pull them from a kit site you pick?
5. Still open from before: shorts/socks texture sets, PNG vs DDS in FET, how slots 3–7 (third / special kits) are used.

**Milestone:** M6 (CLAUDE.md §11). It needs the scraper (crests, sponsors, kit makers) and the team picker from M5b.

---

# Checked against the stock files (Claude, 6 Dec 2026)

Everything from here on is Claude's: what the sample kit set (`reference/kits/`, Egypt away) and the game's kit table (`reference/db/teamkits.txt`) say about the paper, what Samer answered to its questions, and what follows from both. Counts of "the game's teams" are over the 2,686 kit rows of the 870 teams of `teams.txt`; the table has 4,054 rows.

## What holds

- **The layers and the 18 files** (§1.1): as the paper has them. Nothing is on the chest of the jersey's own texture, so crest and maker's logo are placed by the game.
- **The slots** (§1.2): 1,520 / 964 / 1,400 / 92, and 76 rows of slots 4 to 7 (11, 63, 1, 1). Slots 8 and 9 have one row each. Slots 5 to 9 are only on teams that are not in `teams.txt`.
- **`isgeneric`:** `0` in 4,053 rows, `1` in one. The sample kit's row has `0`, so every row CompForge writes has it.
- **`year`:** `0` in all 4,054 rows.
- **The right sleeve names the team's own league** in 1,621 of the 2,686 rows (`13` on 74 Premier League rows, `14` on all 72 of the Championship).
- **Fonts are many:** 104 number fonts, 72 name fonts, 101 fonts for the shorts' number. A league can have one for all its clubs: all 54 rows of the Saudi league have `51`, `6` and `51`.
- **Collars:** 27 values; `0` in 1,560 rows, then `7` (532), `11` and `8` (126 each), `19` (97). `jerseyshapestyle` and `jerseyfit` are `0` in every row of the game's teams.

## Where the files say something else

- **The dark shape in the middle of the jersey's texture is the collar, not a place for the crest.** It lies on the shoulder line between front and back, and the sample's `taa` map marks it as collar (CLAUDE.md §10 has the region map Samer approved). The texture has nothing that says where the crest goes. Where the game puts crest and logo, and how large, is in none of these files.
- **The sample row's second colour is dark, not red:** `teamcolorprim` (221,221,221) at 93%, `teamcolorsec` (30,30,30) at 6%, `teamcolortert` (222,222,222) at 99%. The texture is 93.9% that grey and 6.1% dark trim and label.
- **`hasadvertisingkit` is not "this kit has a sponsor".** It is `1` on 597 rows of the game's teams: the kits of 221 teams (228 home, 225 away, 112 goalkeeper, 32 third). In the Premier League that is four clubs (Bournemouth, Everton, Manchester City, Tottenham), 16 of 78 rows, though every club of that league wears a sponsor. MLS has one such club, Liga MX has the flag on all 54 rows, the Saudi league on none. What the flag marks is not known. (Claude's guess: a kit that also exists in a second version without its advertising. `jerseyrestriction`, `1` on 332 rows, does not go with it: 72 rows have both.) **So a kit CompForge writes keeps the sample row's `0`, and the paper's check about the flag is not built.**
- **The `taa` map is known now:** a map of the surfaces (cloth, cuffs, collar, hem label, patches), five flat colours. It is still copied unchanged.
- **Normal maps of crest and logo are not (128,128,255).** In the sample both have blue `0` and alpha `255` in every pixel. Flat is (127,127) for the crest and (128,128) for the logo; the crest tilts only along the flag's edges, the logo around the cat. CompForge writes them that way.
- **A maker's logo is not game-ready for every kit.** The sample's logo is one colour, (173,154,121), in nearly every pixel, see-through or not; only its alpha draws the cat. So the colour of a logo belongs to the kit it is on, and a brand library keeps shapes.
- **The left sleeve is the league's own patch for some leagues, not a second patch.** MLS, Korea, China, India and the Saudi league (51 of 54 rows) have their league on the left sleeve and `0` on the right. Belgium, Turkey and Switzerland have it on the left or on both, Ireland on both, Argentina on the right or on both. 107 rows have a patch on both sleeves.
- **Some leagues wear the league on the chest:** `chestbadge 80` on all 36 rows of the Austrian league, `351` on 33 of the A-League's 36. National teams, the NWSL and the A-League have no sleeve patch.
- **The Egyptian Premier League is league 1336** (Samer, 5 Dec 2026), not 9001.
- **The scraper reads Wikipedia** (Samer, 3 Dec 2026), not Transfermarkt, and it reads no pictures.

## What the stock files add

- **The crest's three maps** (the sample's, a flag): `color` is 256 × 256 RGBA with the flag in a box from (12,51) to (244,205); 45.5% of its pixels are fully see-through, and those carry (134,134,134). `normal` is 256 × 256 RGBA. `coeff` is 128 × 128 RGBA, one value in every pixel: (52,51,0,0).
- **The logo's three maps:** `color` 256 × 256 RGBA, 17.6% of it opaque; `normal` 256 × 256 RGBA; `coeff` 128 × 128 RGBA, (77,51,0,0) in every pixel.
- **A few rows name a patch that is no league:** `500013` on 4 Premier League rows, `800019`, `500050`, `800053`, `500350` on 3 Saudi rows, `2168` on rows of the two CONMEBOL lists. What they are is not known (Claude's guess: a champion's patch).
- **The sample row beyond its colours:** fonts `1`, `1`, `1`; every number and name colour (12,12,12); collar `0`; `jerseytemplateindex 0`; `sockstemplateindex 3`; no sleeve patch, no chest badge; a number on the chest; armband `79`, type `1`.

## What M6 had built that morning, and what the paper changes

On 6 Dec 2026, before the paper came, the kit maker was built for shirts (CLAUDE.md §10): a shirt painted from a pattern and colours, three kits a club by rule (the away and the goalkeeper kit made up), crest and logo blank, and an export that painted every such kit.

The paper is later and is Samer's rule, so it stands where the two differ. What has to change:

- **No kit by rule.** A kit is made from a reference picture of the real kit. The away and goalkeeper kits that were made up have to go: no colour is made up.
- **No blank crest or logo.** A kit without its club's crest or its maker's logo is not to be written. (Earlier that day Samer had picked "Blank ones" for a painted kit until he supplies them.)
- **An export writes only the kits that have all their pieces** and says what is missing for the others.
- **The row's colours come from the painted pixels,** not from the design's arithmetic.

The last part of this file, "As built", says how far that has come.

What stays: the region map, the patterns, the painter, the file set, the row made like the sample kit's with the like-club's chest number and armband, `kits/` with a folder for each team.

## The paper's questions (§7), and Samer's answers (6 Dec 2026)

Asked in the chat with choices to pick from; the words in quotes are the choice he picked. CLAUDE.md §12 has the choices he did not pick.

1. **Sponsors: "Painted into the jersey".** The sponsor is part of `jersey_color`, so CompForge puts sponsor logos into the shirt it paints. (He answered from what he knows; no sample set with a sponsor was read.)
2. **National teams: "Real federation badge".** Nothing waits for it: only clubs CompForge makes get kits so far.
3. **League patch: "Yes, right sleeve".** He can add the patch picture of a new league in FET, and the row names the league on the right sleeve (`jerseyrightsleevebadge 1336` for Egypt). Where the game keeps that picture was not asked.
4. **Kit references: "I drop them in a folder".**
5. Answered earlier that day: shorts and socks have texture sets of their own, FET takes PNG, slots 3 and 4 are the third and fourth kit.

Two questions the paper did not have, asked because the files or the repo raised them:

- **Where the crests come from** (the paper names Transfermarkt): **"The club's Wikipedia page"**, read only if the picture host's robots.txt and terms allow it.
- **What an export does with a made club whose real kit is not ready: "Export it unpainted, say so".** The club keeps the kit rows of the club it is made like, as before M6, and the Export panel lists what is missing.

## Still open

- What `hasadvertisingkit` marks (above).
- Where the game puts the crest and the logo on the shirt, and how large.
- Which sleeve patch ids above 500000 are.
- A maker's logo for every maker (Samer exports one `brand_jersey` set per maker from FET, or drops a PNG), and which maker and sponsors each club has.
- Templates with another collar: there is one sample set, with collar `0`.
- "Keep" and "Update" (§3) for clubs of the game: CompForge writes nothing for a club that is in the game, so its stock kit is kept by doing nothing. Updating one needs that kit's own texture set from FET.

---

# As built (Claude, 8 Dec 2026)

What CompForge does with the paper now. CLAUDE.md §10 ("Real kits") and §7 have the same with the code's names. What is Samer's is the paper and his answers above; how each part is done is Claude's, and is said where it is a reading.

## A kit is written only when it is whole

A kit of a made club names its pieces: the picture of the real kit it was made from, the club's crest, the maker's logo (and its one colour, when it has one), its sponsors (an empty list says that it has none), and the colour of its numbers and names. With all of them it is **real**: its row is written into `teamkits.txt` and the kit maker paints its 18 files. Without one of them it is a **draft**: it is kept with the club and written nowhere, and the club wears the kit of the club it is made like in that slot (Samer: "Export it unpainted, say so"). The Kits screen, the Export panel and the command line say what each draft still needs.

That a draft is a kit not yet written and not an error, and that the number colour is one of the pieces, is Claude's reading of the paper's "flags the kit" and "the real number and name colours".

## The kit library

`data/kits/library/`, under `data/`, which git leaves alone (§2: the pictures belong to their owners):

```
clubs/<team id> <club name>/crest.png     the club's crest, a PNG on a see-through background
clubs/<team id> <club name>/home.jpg      a picture of each real kit: home, away, goalkeeper (keeper, gk), third, fourth; png, jpg or webp
makers/<name>.png                         a maker's logo, on a see-through background
sponsors/<name>.png                       a sponsor's logo, on a see-through background
```

The app makes a folder for each made club when it reads the library. Samer drops the pictures in (his answer to question 4).

**Or puts them in from the Kits screen (8 Dec 2026).** Samer: "make it easier to put the kits in the library yk like a button". So the club's folder on the Kits screen has a tile for its crest and for each of its five kits, and a kit's card has "Add a maker's logo from a file..." and "Add a sponsor's logo from a file...". A picture is chosen with the button, dropped onto the tile, or pasted into it (Ctrl+V), and the dev server puts it in under the name the library knows it by: `home.jpg` (the file's own kind), `crest.png`, `makers/<name>.png`. Rules, all Claude's:

- Nothing is written over without a second click. A picture for a tile that has one is shown beside it first ("Put it in place of home.jpg"), and so is a logo of a name the library has. A picture of a kit that goes in place of one of another kind of file has a name of its own (`home.png` for `home.jpg`), the old one goes, and the kits that showed it show the new one.
- The kit maker looks at it first (`kits.py check`) and refuses what painting a kit with it would refuse: a crest or a maker's logo with no see-through background, nothing in it, or too small; a file that is no picture. A sponsor's logo with no see-through background goes in with a warning that it is painted as a box.
- A logo as SVG or WebP, or a photo of another kind the browser can show, is saved as a PNG by the browser first. A picture dragged out of a web page is an address, and nothing is fetched: the screen says to save it, or copy it and paste it.
- A maker's logo added on a kit's card becomes that kit's maker's logo; a sponsor's logo goes onto its front.

## How a kit is made

1. **Start it from its picture.** "Start the home kit from home.jpg" makes a plain kit in the picture's two first colours that are not its background, with the picture and `crest.png` as its pieces. The colours are read by the kit maker (`npm run kits -- colors <picture>`): the most common colour with every pixel near it, then the next, and so on; a small colour between two larger ones is their edge and is left out; a colour like the picture's border is marked as maybe its background and comes last. No colour is made up (§4.2 of the paper): every colour of the kit can be picked among the ones read, and says "from the picture" when it is one of them. A colour read from a photo is close to the real one, not exact.
2. **Set the rest against the picture**, which is shown beside our render: the pattern, the colours, the maker's logo, the sponsors, the colour of the numbers. Then the kit is real.
3. **Export.** The real kits go into `kits.json` (format `compforge-kits/2`, with their pieces), their rows into `teamkits.txt`, and the kit maker paints them.

The kits the rule painted on the morning of 6 Dec 2026 are drafts: they have no picture of the real kit. A draft whose slot has a picture in the folder can be started again from it.

## Crest and maker's logo

Each is three textures, made the way the sample's own are (read off its files; how is Claude's):

- `color`, 256 × 256 RGBA: the picture fitted into the square with the sample crest's margin (12 of 256), scaled with its colours weighed by their alpha, so that its old background does not leak into its edge. Under every see-through pixel goes the colour of the nearest pixel that is not, as the sample keeps a colour there. A maker's logo can be one colour, as the sample's is (one colour, its shape drawn by its alpha).
- `normal`, 256 × 256 RGBA: blue 0, alpha 255, flat where the sample's is flat, and tilted along the edge with the sample crest's signs and strength: red ±48 from side to side, green ±24 from top to bottom.
- `coeff`: the sample's file, byte for byte.

A picture is refused when it has no see-through background, has nothing in it, or is under 64 pixels on its longer side (the paper's check of alpha and size). A rim round it in a light or dark the rest of it does not have is said as "Look at this" (the paper's halo check, as a note: a crest can have a white rim of its own). The crest and logo are not in the shirt's texture; the app's pictures draw them on the chest, the crest on the wearer's left, the logo on the right, which is Claude's guess (CLAUDE.md §12 item 50).

## Crests from Wikipedia (8 Dec 2026)

Samer's answer: a club's crest comes from its Wikipedia page, read only if the picture host's robots.txt and terms allow it. CLAUDE.md §9 has the reading and §7 the screen; in short:

- "Read the crests of Egypt's clubs" on the Kits screen (since 9 Dec 2026; on the command line `npm run scraper -- crests EG`) reads the picture at the top of each club's infobox, for every club of the country's newest seasons. A club whose English page has none is looked for on its Arabic Wikipedia page, which the English page links (Samer, 8 Dec 2026: "Read the Arabic page"). Of the sizes the page shows (a thumbnail of a standard width, or the file itself), it takes the smallest that is at least 256 pixels on its longer side, the size of a crest's texture. It asks `upload.wikimedia.org` for it, the host Wikimedia's Robot policy names for pictures (its robots.txt closes only the archive of old versions), by the path the page gives. The page names most thumbnails on `thumb.wikimedia.org`, whose robots.txt cannot be read, so that host is never asked. One request at a time, robots.txt obeyed, a refusal stops the run.
- The pictures are kept in `data/crests/` and each club has a row in `world.db` (`club_assets`, the paper's `crest_png`, `source`, `approved`, with the file's page on the wiki, its size and whether some of it is see-through). A crest the kit maker would refuse (every pixel solid, nothing visible, under 64 pixels) is noted as such; a JPEG is not asked for.
- The Kits screen shows a made club's crest in its folder with **"Use it as its crest"**, which copies it into the folder as `crest.png` and marks it approved. Nothing goes there without that click, a `crest.png` of another picture is replaced only on a second click, and a crest the kit maker would refuse is not offered. From there it is a crest like any other: a kit started afterwards names it, and the kit maker makes its three textures.
- Since 10 Dec 2026 **"Use every crest from Wikipedia"** does that click for every team of the project in one go (Samer: "make sure that there is a button that uses every team['s] crest.png available"). It lists every team it passed over with why; a `crest.png` of another picture is replaced only with one more button ("Replace these N crest.png", two clicks), and a badge the kit maker says to look at is shown and put in only with "Put these N in too" (two clicks). Then every kit that named no crest takes its team's `crest.png`. CLAUDE.md §7 has the whole of it, and §12 his three answers.
- Egypt, 8 Dec 2026: all 20 made clubs have a crest the kit maker takes. Asyut Petroleum's comes from its Arabic page (`Asyut.png`); its English page has none.
- **An export writes every made club's crest as the game names a club's badge, `l<team id>.png`** (Samer, 8 Dec 2026: "Only the file l<teamid>.png" and "256×256 PNG, see-through"). `crests.json` lists the made clubs, and the kit maker's `paint` writes the crest.png of each that the library has into the export's `crests/` folder, fitted into a see-through square of 256 the way a kit's crest texture is. Since 9 Dec 2026 a made club's `assetid` is its own team id (Samer's word that day; CLAUDE.md §4B), so these are the names the game looks for its badge under. Until then it was the like-club's, and the game showed the like-club's badge.

What is Claude's: the size rule, asking `upload.wikimedia.org` for a thumbnail the page names on `thumb.wikimedia.org`, the file names, the table's other columns, and where the crest is on the screen and its words.

## Sponsors

Painted into the shirt (Samer's answer to question 1), on the front, the back or a sleeve, as wide and as far down as the kit says. Left out: front 0.5 of the shirt's width at 0.4 of the way down, back 0.45 at 0.78, a sleeve 0.3 of its round at the middle (Claude's numbers). On the front a logo is upright; on the back it is turned half round, since the back lies upside down on the texture; on a sleeve it sits on the shoulder line, the outside of the arm, turned a quarter with its top to the shoulder. A logo can be put in one colour, and is cut to its part. It is painted before the sample's shading, so it has the cloth's seams and weave. How the game shows the back and the sleeves is not known until a kit is looked at in the game.

## The row

The sample kit's row with the kit's colours, the club's league on the right sleeve (Samer's answer to question 3: `jerseyrightsleevebadge 1336` for Egypt), and chest number and armband of the club it is made like. Left sleeve, chest badge, `isgeneric` and `hasadvertisingkit` stay the sample's `0` (what the last one marks is not known: CLAUDE.md §12 item 49). Its colours are still worked out from the design, not measured from the painted pixels, so a sponsor is not counted in them.

## The paper's checks (§6)

| check | as built |
|---|---|
| [E] no crest, maker's logo or reference | the kit is a draft and is not written; the screen, the Export panel and the command line say what it needs |
| [E] advertising flag against sponsors | not built: the flag is not "has a sponsor" (above) |
| [E] `teamcolor*` against the texture | not built: the row's colours come from the design, not from the pixels |
| [E] crest or logo without alpha, wrong size, halo | the kit maker refuses no alpha, nothing visible and under 64 pixels; a rim is a note |
| [E] one of the 18 files missing or misnamed | the kit maker writes all 18 under their names, or nothing |
| [W] number colour too close to the shirt | not built |
| [W] home and away alike, keeper like both | not built |
| [W] sleeve badge not the club's league | cannot happen: the row is written with the club's league |
| [I] stock kit kept unchanged | CompForge writes no kit for a club of the game |

Also held: an export whose real kit names a picture that is not in the library (its row would have no textures). The command line does not look in the library; the kit maker then refuses to paint.

## Generated kits (Samer, 9 Dec 2026)

Samer asked for kits generated in a batch: "randomly generate kits with different types of patterns for each one like batch and when they export make sure each kit is in its different type like home away gk and generate kits the away shouldnt be the same colors as the home". That goes against the paper's rule for kits (a kit is made from a picture of the real kit, and no colour is made up), so he was asked, and answered:

- **Generated kits are exported as kits** ("Export them as kits"): each in its own slot (home 0, away 1, goalkeeper 2), with the club's crest when its folder of the kit library has `crest.png`, a blank maker's logo and no sponsor. The other choices were "Export only with a crest" and "Keep them as drafts".
- **Their colours are the club's own** ("The club's own colours"): the home kit in the colours of Wikipedia's drawing of its kit (the world database), or the colours read from its crest; the away and goalkeeper kits in other colours, unlike the home kit. The other choice was "Fully random".

How it is built (Claude's, where his words do not say):

- A kit can be marked **generated**. It needs nothing but the colour of its numbers, and is written on export like a real kit: the sample kit's row in its slot, the club's league on the right sleeve. In kits.json it says `"generated": true` and names only the pieces it has; the kit maker writes a see-through crest and maker's logo where none is named.
- **The generator** makes, for every made club (or one club), the home, away and goalkeeper kits:
  - home in the club's own colours: the first is the shirt, the next one unlike it the second colour (white or near-black when there is none), a third the shorts; a club with no colours known, and no crest to read them from, gets home colours picked from a palette;
  - away: neither of its two colours is one of the home kit's (at least 110 apart, the straight distance between two colours, of 441);
  - goalkeeper: a bright colour, or black or grey, unlike both outfield kits;
  - each kit of a club with a pattern of its own, picked at random among the six; sleeves, side panels, collar and cuffs, and halves or a sash the other way round, picked at random too;
  - the colour of the numbers readable on the shirt.
- **What it never touches:** a kit started from a picture of the real kit, or one that names any other piece. It replaces the kits it made and kits that name no piece at all (the kits the rule of 6 Dec 2026 painted), or none but their team's `crest.png` (since 10 Dec 2026: "Use every crest from Wikipedia" gives such a kit its crest). A generated kit can be changed by hand like any kit, and started again from a picture of the real kit when one is put in.
- On the Kits screen: "Generate kits for all N clubs" and, on a club, "Generate its kits"; once there are generated kits, a second click makes them anew. A batch waits until the colours of the crests it needs are read. A generated kit says "Generated: written on export" and how it was made. The Export panel says how many of the kits in kits.json are generated.

Checked (9 Dec 2026): by tests (the generator over 300 seeds: home in the club's colours, away unlike home, goalkeeper unlike both, three patterns), and in a browser pane on a dev server of Claude's own (port 1437) with the trial project of 6 Dec: 60 kits of the 20 clubs generated in one click and exported, every club with slots 0, 1 and 2, all six patterns used, no club with two kits of one pattern, no away colour closer than 112.7 to a home colour of its club, every row's main colour one of its kit's, 54 texture files a club; the command line gave the same 26 files byte for byte. **Not seen in FET or in the game.**

## Automatic export (11 Dec 2026)

Samer asked for the PNG files on every export. The launcher, native window and command line now wait for the Python painter after writing the lists. A failed render leaves an incomplete export. Fix the reported problem and retry in a new folder. Python 3.11+ and Pillow are required when there are lists. A team with no crest picture is reported and skipped for standalone badges. Generated shirts can still have a transparent crest. Kits without a finished design keep the existing rules above. The CLI uses a kit-library folder beside project.json when present. COMPFORGE_KITS_LIBRARY takes precedence on all paths.

## Full kit textures (11 Dec 2026)

Samer supplied the local kit_0 folder. CompForge takes the 20 shorts and socks maps from kit_0/home_0_0, the complete sample. The away sample has fewer maps. The existing shirt sample still provides the 18 shirt files. All slots use the same layout, with their own team id, slot and year. No original textures or hotspot files are modified or committed.

The painter colours the neutral fabric and dark accent panels separately, resizes the shirt badges to the shorts sample sizes and preserves the other maps byte for byte. The sock colour follows the shirt by default and both trims follow the shirt trim. These are texture choices. No new database columns or template IDs are assumed. The Kits screen shows a colour sketch. In-game fit is unverified.

Eight more patterns are available in the picker and generator. Pinstripes, centre stripe, twin stripes, quarters and checkerboard cover both faces. The chest band and cross are front only. The yoke covers the shoulders. The shirt coverage test measures all 14 patterns against the sample.

## Team folders and minikits (11 Dec 2026)

Samer supplied the folder layout. For example, `kits/egypt_111130/` holds `home_0_0`, `away_1_0` and `goalie_home_2_0`, each split into `jersey`, `shorts` and `socks`. Team names are lowercase with spaces and accents preserved and invalid filename characters replaced. Third and fourth use `third_3_0` and `fourth_4_0` by convention.

The team folder also gets one transparent front view per slot, e.g. `j0_111130_0.png`. The 512px square and sleeve silhouette are CompForge design choices, using the shirt print and the preview badge positions. In-game appearance is unverified.

## Not built yet

- The row's colours measured from the painted pixels.
- A printed pattern, shoulder stripes, the width and number of stripes, cuff widths.
- Number fonts, collars and templates other than the sample's.
- Keeping or updating the kits of clubs of the game (§3 of the paper).
- A national team's federation badge (Samer's answer to question 2; nothing waits for it).
- Kit previews and library editing in the Tauri window.

## Checked

By tests that draw their own pictures (no picture of the game, a club or a company is in the repo): engine 837, app 690, kit maker 91. By a run on the real sample set with made-up pictures (the files are as large and in the modes the sample's are). In a browser pane on a dev server of Claude's own, with the trial project of 6 Dec and made-up pictures in one club's folder: a kit started from its picture, made real and exported, its crest, logo and sponsor painted; the app and the command line gave the same 25 files byte for byte. **Nothing of it has been imported in FET or seen in the game.**

Putting pictures in from the Kits screen (8 Dec 2026): by tests (app 928, kit maker 104), and in a browser pane on a dev server of Claude's own (port 1433) with the same trial project and made-up pictures, taken out again afterwards. A JPEG chosen for the home kit went in as `home.jpg`. A PNG dropped in place of `away.jpg` went in as `away.png` on the second click, and the away kit then showed it. A picture pasted into the goalkeeper tile went in. A solid square was refused as a crest, and `crest.png` stayed as it was. An SVG maker's logo went in as a PNG of 1024 × 341 with its see-through parts and became the home kit's. A sponsor's logo went onto the away kit's front. A picture dragged out of a page was refused, with the reason. **Samer has not tried it in his own window.**
