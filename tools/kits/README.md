# CompForge kit maker

Paints kit textures from a club's colours (CLAUDE.md §10). Python 3.11 or newer and
[Pillow](https://python-pillow.org/) (`python -m pip install Pillow`); nothing else, and no network.

It works from one **sample kit set** that FET exported: `reference/kits/`, the Egypt away kit. That
folder is game data and is never in the repository. The tool reads it and never changes it.

```
npm run kits -- regions                    where the parts of the shirt lie in the sample's texture
npm run kits -- paint <export folder>      paint every kit an export asks for
npm run kits -- preview <designs.json> --out <folder>     small pictures of designs, for the app
```

`--sample <folder>` before the command names another sample kit set.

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

- `pattern`: `plain`, `stripes`, `hoops`, `halves`, `sash` or `chevron`.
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
- **Blank:** crest and maker's logo (`crest_*`, `brand_jersey_*`): see-through, with no relief.
  They are Samer's to supply.
- **Not made at all:** shorts and socks. They have texture sets of their own, and the tool has no
  sample of either yet.

## Painting an export

An export of a project that paints kits has a `kits.json` at its top:

```json
{
  "format": "compforge-kits/1",
  "sample": { "team": 111130, "slot": 1, "year": 0 },
  "kits": [
    { "team": 20000, "slot": 0, "year": 0, "name": "Al Ahly",
      "pattern": "plain", "colors": { "body": "#cc0000", "second": "#ffffff", "trim": "#ffffff" } }
  ]
}
```

`paint <export folder>` (or `paint <path of a kits.json>`) writes each kit's 18 files into
`kits/<team id>/` inside the export, named by the team's own id, its kit slot (0 home, 1 away,
2 goalkeeper, 3 third, 4 fourth) and the year. `--out <folder>` writes somewhere else.

- `sample` is the kit the rows in `teamkits.txt` were made like. When the sample set on the machine
  is another kit, nothing is painted: rows and textures would not agree.
- An export is painted whole or not at all. A kit file that is there already stops the run before
  anything is written; `--again` paints over.
- What else a kit's entry says is not read.

## Pictures for the app

`preview` takes `{"designs": [{"key": "a1", ...a design...}]}` and writes, for each design,
`<key>-flat.png` (the texture, `--size` pixels wide, 512 unless said) and `<key>-shirt.png` (the
front and the back cut out along the seams and set side by side, see-through around them). The
shirt is a flat picture of the cloth, not the game's shirt on a body; hem and side panels are not
in it.

## Tests

`npm run test:kits` (also part of `npm test`). The tests draw a small kit set of their own
(`tests/made_up.py`), so no picture of the game is needed or kept. One test class also holds the
layout against the real sample set when `reference/kits/` is on the machine, and is skipped when
it is not.
