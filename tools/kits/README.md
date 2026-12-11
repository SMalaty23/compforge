# CompForge kit maker

Paints the textures of a club's real kits (CLAUDE.md §10, KITS.md). Python 3.11 or newer and
[Pillow](https://python-pillow.org/) (`python -m pip install Pillow`); nothing else, and no network.

It works from one **sample kit set** that FET exported: `reference/kits/`, the Egypt away kit. That
folder is game data and is never in the repository. The tool reads it and never changes it.

Samer's rule (KITS.md): every kit must look like the club's real kit, with the real crest, maker's
logo and sponsors. So a kit is painted only when it names all of them, from the **kit library**
(below); CompForge does not list any other kit in an export.

```
npm run kits -- regions                    where the parts of the shirt lie in the sample's texture
npm run kits -- paint <export folder>      paint every kit an export asks for
npm run kits -- preview <designs.json> --out <folder>     small pictures of designs, for the app
npm run kits -- colors <picture>           the main colours of a picture of a real kit, as JSON
npm run kits -- check <kind> <picture>     whether it takes a picture as a piece of the library, as JSON
npm run kits -- clear <picture> <out.png>  a crest on white with the white around it made see-through
```

`--sample <folder>` before the command names another sample kit set, `--library <folder>` another
kit library.

## The kit library

The pictures a real kit is made from, all in `data/kits/library/` (git leaves `data/` alone: crests
and logos belong to their owners and are for personal use only, KITS.md §2):

```
clubs/<team id> <club name>/crest.png      the club's crest, on a see-through background
clubs/<team id> <club name>/home.jpg       a picture of the real kit (png, jpg, jpeg or webp), to make the design from
makers/<name>.png                          a maker's logo, on a see-through background
sponsors/<name>.png                        a sponsor's logo, on a see-through background
```

A kit names its pieces by their place in the library, with forward slashes (`makers/Puma.png`). The
engine checks the same shapes (`isLibraryPath` in `packages/engine/src/kits.ts`), and a test holds
the two together.

Pictures go in by hand, or from the app's Kits screen (since 8 Dec 2026): a picture chosen, dropped or
pasted on a club's tile or on a kit's card is put in by the dev server under the name the library
knows it by (CLAUDE.md §7). Before it goes in, the dev server has this tool look at it:

```
npm run kits -- check crest <picture>
{"format": "PNG", "width": 316, "height": 316, "warnings": []}
```

`check <kind> <picture>`, the kind being `reference` (a picture of a real kit), `crest`, `maker` or
`sponsor`, refuses what painting a kit with it would refuse and says what looks wrong in it, as
`colors` does on stderr (`kits: ...`, exit 1):

- a picture of a kit is a PNG, a JPEG or a WebP; a crest or a logo a PNG;
- a crest or a maker's logo has a see-through background, something in it, and 64 pixels or more on
  the longer side of what is in it (the refusals of `badge.py`); a light or dark rim round it is a
  warning;
- a sponsor's logo has something in it; with no see-through background it is taken, with a warning
  that it is painted as a box with its background in it;
- a file that is no picture is refused.

Nothing is written. The app saves a file of another kind (SVG, WebP for a logo, AVIF, GIF) as a PNG
before it sends it.

## The region map

`regions` reads two maps of the sample (`jersey_..._taa.png` and `jersey_..._normal.png`) and
works out which part of the shirt every pixel belongs to: front, back, the two sleeves, the two
side panels, hem, cuffs, collar, two strips, the hem label, three patches of fabric, and what is
no cloth at all. It writes two pictures into `data/kits/`:

- `regions.png`: the map itself, a part's number on every pixel;
- `regions-check.png`: the same with names and a legend, to look at. **Samer approves the split
  by eye before a kit is painted from it** (he did, on 6 Dec 2026).

How it is done: `taa` paints cuffs, collar, label and patches in flat colours of their own, and
`normal` tilts along every seam. The cloth is filled from one point inside each part until a seam
stops the fill. Those points, and four short cuts where the seams leave the armpits open, are
the one thing the tool is told about the layout (`SAMPLE_LAYOUT` in `compforge_kits/regions.py`).
A sample with another layout is refused with a sentence that says which point did not fit.

## A design

A shirt is a pattern and up to three colours:

```json
{
  "pattern": "stripes",
  "colors": { "body": "#cc0000", "second": "#ffffff", "trim": "#111111" },
  "sleeves": "body",
  "panels": "second",
  "mirror": false
}
```

- `pattern`: `plain`, `stripes`, `hoops`, `halves`, `sash` `chevron`, `pinstripes`, `centre`, `twin`, `quarters`, `checks`, `band`, `yoke` or `cross`.
- `colors.body` is the shirt; `second` is the pattern's other colour; `trim` is cuffs, collar and
  the two strips. `second` and `trim` are the body colour when they are left out.
- `sleeves` and `panels`: `body` or `second`, the colour of the sleeves and of the side panels.
- `mirror`: the other way round, for `halves` and `sash`.

The texture is the shirt laid open over the shoulders: the front below the shoulder line, the back
above it. A pattern is drawn by distance from the middle of the shirt and from the shoulder line, so
stripes and hoops run on over the shoulders, and a sash and a chevron sit on the front.

What is painted and what is not:

- **Painted:** `jersey_<team>_<slot>_<year>_color.png`, as large as the sample's (2048 × 2048). The
  sample's own shading is carried over: the fine lines along the seams and the weave of the three
  patches. A pixel that is plain in the sample is exactly the design's colour.
- **The sample's, byte for byte:** the jersey's `normal`, `coeff` and `taa` maps and the eight
  weave tiles.
- **The sample's, pixel for pixel:** the label at the hem, inside the painted colour map.
- **Painted into the shirt:** the sponsors' logos (Samer, 6 Dec 2026: sponsors are painted into the
  jersey), before the sample's shading, so that they have the cloth's seams and weave (below).
- **Made from the library's pictures:** crest and maker's logo (`crest_*`, `brand_jersey_*`), below.
- **Shorts and socks** use the local `kit_0/home_0_0/shorts` and `kit_0/home_0_0/socks` folders with the default shirt sample.
  With no kit_0 folder, or a custom shirt sample, only shirts are painted. An incomplete kit_0 stops the export.
  Optional `colors.shorts` and `colors.socks` fall back to the shirt body. Optional `colors.shortsTrim` and
  `colors.socksTrim` fall back to the collar trim.

## Crest and maker's logo

The game puts them on the shirt itself, so each is three textures of its own. They are made the way
the sample's own are (read off its files on 6 Dec 2026; how is Claude's reading, `badge.py`):

- `color`, 256 × 256 RGBA: the picture fitted into the square with the sample crest's margin (12 of
  256 pixels), scaled with its colours weighed by their alpha so that no colour of its background
  leaks into the edge. Under every see-through pixel goes the colour of the nearest pixel that is
  not, as the sample keeps a colour there: the game reads a texture smaller too, and a black ground
  would give the badge a dark rim. A maker's logo can be put in one colour (`"maker": {"color": ...}`),
  as the sample's is: one colour, its shape drawn by its alpha.
- `normal`, 256 × 256 RGBA: blue 0 and alpha 255 everywhere, flat where the sample's is flat
  ((127,127) for the crest, (128,128) for the logo), and tilted along the badge's edge with the
  sample crest's signs and strength (48 from side to side, 24 from top to bottom).
- `coeff`: the sample's file, byte for byte (one value in every pixel).

A picture is refused, with a sentence, when it has no see-through background, when there is nothing
in it, or when it is under 64 pixels on its longer side. A rim round the shape in a light or a dark
the rest of it does not have (the trace of a white or black background it was cut out of) is said
as "Look at this", and the kit is still painted.

## Sponsors

A sponsor is on `front`, `back`, `sleeve_left` or `sleeve_right` (the sleeves as the texture lies),
`width` wide (a share of the front's width, or of a sleeve's round) with its middle `at` from the
shoulder (0) to the lower edge or the cuff (1). Left out, they are the engine's
`KIT_SPONSOR_DEFAULTS`: front 0.5 at 0.4, back 0.45 at 0.78, sleeves 0.3 at 0.5, Claude's numbers to
be set against the picture of the real kit. `color` puts the whole logo in one colour.

- On the front a logo is upright. On the back, which lies upside down above the shoulder line, it
  is turned half round, so that it reads the right way seen from behind. On a sleeve it sits on
  the shoulder line (the outside of the arm), turned a quarter round, its top towards the shoulder.
- A logo is cut to its part: it never runs on to a collar, a cuff or the part beside it.
- How the game shows the back and the sleeves is not known until a kit is looked at in the game
  (CLAUDE.md §12, item 37).

## Painting an export

An export of a project that paints kits has a `kits.json` at its top:

```json
{
  "format": "compforge-kits/2",
  "sample": { "team": 111130, "slot": 1, "year": 0 },
  "kits": [
    { "team": 20000, "slot": 0, "year": 0, "name": "Al Ahly",
      "pattern": "plain", "colors": { "body": "#cc0000", "second": "#ffffff", "trim": "#ffffff" },
      "reference": "clubs/20000 Al Ahly/home.jpg",
      "crest": "clubs/20000 Al Ahly/crest.png",
      "maker": { "logo": "makers/Adidas.png", "color": "#ffffff" },
      "sponsors": [{ "logo": "sponsors/WE.png", "on": "front", "width": 0.5, "at": 0.4 }] }
  ]
}
```

It lists the real kits only, those with all their pieces, and the generated kits. A list in the
old form (`compforge-kits/1`, kits painted by rule before 6 Dec 2026's paper) is refused: export
again.

A **generated kit** (the app's kit generator; Samer, 9 Dec 2026: generated kits are exported as
kits) says `"generated": true` and names only the pieces it has: no picture of the real kit, a
`crest` only when its club's folder had one, no `maker`, no sponsor. The kit maker writes a
see-through crest and maker's logo where none is named (flat relief, the sample's `coeff`), and
says how many generated kits it painted.

`paint <export folder>` (or `paint <path of a kits.json>`) writes each kit's 38 texture files (18 for shirts alone) and one transparent 512px shirt minikit into
`kits/<lowercase team name>_<team id>/` inside the export, named by the team's own id, its kit slot (0 home, 1 away,
2 goalkeeper, 3 third, 4 fourth) and the year. Each minikit is `j<slot>_<team id>_<year>.png` in the team folder.
The textures go into `jersey/`, `shorts/` and `socks/` under the slot folder, e.g. `home_0_0/`,
`away_1_0/` or `goalie_home_2_0/`. `--out <folder>` writes somewhere else.

- `sample` is the kit the rows in `teamkits.txt` were made like. When the sample set on the machine
  is another kit, nothing is painted: rows and textures would not agree.
- An export is painted whole or not at all. Every piece is read from the library first: a picture
  that is not there or cannot be a badge stops the run with a list of what is wrong, and nothing is
  written. A kit file that is there already stops it too; `--again` paints over.
- The picture of the real kit (`reference`) is not read: it is what the design was made from. What
  number colours the game uses is recorded in teamkits.txt.

## The clubs' crests (crests.json)

An export of a project that makes clubs also has a `crests.json` at its top: every club it makes,
whether it has kits or not, and the edge of the square a crest is fitted into.

```json
{ "format": "compforge-crests/1", "edge": 256, "clubs": [{ "team": 20001, "name": "Al Ahly" }] }
```

The same `paint <export folder>` (or `paint <path of a crests.json>`, which writes the crests alone)
writes the `crest.png` of each club's folder of the kit library into `crests/` inside the export as
`l<team id>.png` (Al Ahly: `l20001.png`), the way the game names a club's badge. Samer, 8 Dec 2026:
"Only the file l<teamid>.png" and "256x256 PNG, see-through".

- A crest is fitted into the square the way a kit's crest texture is (`badge.game_crest`): the sample
  crest's margin, its colours weighed by their alpha when it is scaled, and its colour bled out under the
  see-through pixels. A crest.png with no see-through pixel, nothing visible, or under 64 pixels stops the
  run, and nothing is written; a rim in a light or dark the rest of it does not have is a note.
- A club's folder is found by its team id (`20001 Al Ahly`). A club with no crest.png yet is named, and
  the run goes on.
- Nothing is written over; `--again` writes the crests again.
- A made club's `assetid` is its own team id (Samer, 9 Dec 2026; from 3 to 9 Dec it was the
  like-club's), so these are the names the game looks for its badge under. The files are for him to
  import in FET.

## A crest on white (clear)

Many national teams' badges on Wikipedia are a PNG on a solid white ground, or a JPEG photo, and a crest
needs a see-through background. Samer, 9 Dec 2026: "Clear the background". `clear <picture> <out.png>`
(`clear.py`) makes the white around a badge see-through and writes it as a PNG, which the Kits screen
puts into the club's folder as its `crest.png` on his click (or with every team's, "Use every crest from
Wikipedia", where a badge the kit maker warns about waits for a second word).

- Only a white ground (each of its red, green and blue at least 224) on 97% or more of the picture's edge
  is cleared. A colour is the badge's own: Switzerland's red shield fills its picture, and clearing the
  red would leave a white cross. Anything else is refused with why, and nothing is written.
- Only the white joined to the picture's edge goes: a white inside the badge that its outline encloses
  stays. The two pixels next to the badge are unblended from the white, so no light rim is left.
- The result is checked as any crest is (`badge_check`): too small or nothing left is refused, a rim is
  said. A picture longer than 1024 pixels is brought down to that first.
- White inside a badge that a gap in its outline joins to the white around it goes too. When the background
  reaches a patch of 3% of the picture or more only through gaps narrower than 5 pixels, the kit maker says
  so ("some white inside it went see-through too"), and the Kits screen shows it before the click. Of the
  national badges it says so of Macau's (its ball's white panels, 13%) and Mauritius's (4%).
- Of the 74 national badges on a solid ground read on 9 Dec 2026 (44 PNGs and 30 JPEGs), 38 are cleared
  (21 and 17); the 36 others have no plain white edge, or are Switzerland's flag.

## Pictures for the app

`preview` takes `{"designs": [{"key": "a1", ...a design...}]}` and writes, for each design,
`<key>-flat.png` (the texture, `--size` pixels wide, 512 unless said) and `<key>-shirt.png` (the
front and the back cut out along the seams and set side by side, see-through around them). The
shirt is a flat picture of the cloth, not the game's shirt on a body; hem and side panels are not
in it.

A design may also name `crest`, `maker` and `sponsors` as kits.json does, each only when it is in
the library. The sponsors are painted into the texture; crest and logo are drawn on the shirt's
chest only (they are textures of their own in the game): the crest on the wearer's left, the logo
on the right. That place is Claude's guess; where the game puts them is not known (CLAUDE.md §12,
item 50).

## The colours of a picture

A kit is made from a picture of the real one, and no colour is made up (KITS.md §4). `colors
<picture>` reads the picture's main colours for the app to offer: the picture made small, its
see-through pixels left out, then the most common colour taken with every pixel near it (its
shade, a photo's noise), then the most common of what is left, and so on (`--count`, 6 unless
said), each with its share. A small colour between two larger ones is where they meet, and is
left out. A photo has a background, often white like many shirts' own
stripes, so nothing is taken out for it: a colour close to what most of the picture's border is
gets `"background": true` and comes after the others. A colour read from a photo is close to the
real one, not exact: shade and the edges of things mix in. How it is done is Claude's.

```json
{"colors": [{"color": "#c8102f", "share": 0.4512}, {"color": "#ffffff", "share": 0.5163, "background": true}]}
```

## Tests

`npm run test:kits` (also part of `npm test`). The tests draw a small kit set and a kit library of
their own (`tests/made_up.py`), so no picture of the game, a club or a company is needed or kept. One test class also holds the
layout against the real sample set when `reference/kits/` is on the machine, and is skipped when
it is not.
