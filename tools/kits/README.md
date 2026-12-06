# CompForge kit maker

Paints kit textures from a club's colours (CLAUDE.md §10). Python 3.11 or newer and
[Pillow](https://python-pillow.org/) (`python -m pip install Pillow`); nothing else, and no network.

It works from one **sample kit set** that FET exported: `reference/kits/`, the Egypt away kit. That
folder is game data and is never in the repository. The tool reads it and never changes it.

```
npm run kits -- regions      where the parts of the shirt lie in the sample's texture
```

## The region map

`regions` reads two maps of the sample (`jersey_..._taa.png` and `jersey_..._normal.png`) and
works out which part of the shirt every pixel belongs to: front, back, the two sleeves, the two
side panels, hem, cuffs, collar, two strips, the hem label, three patches of fabric, and what is
no cloth at all. It writes two pictures into `data/kits/`:

- `regions.png`: the map itself, a part's number on every pixel;
- `regions-check.png`: the same with names and a legend, to look at. **Samer approves the split
  by eye before a kit is painted from it.**

How it is done: `taa` paints cuffs, collar, label and patches in flat colours of their own, and
`normal` tilts along every seam. The cloth is filled from one point inside each part until a seam
stops the fill. Those points, and four short cuts where the seams leave the armpits open, are
the one thing the tool is told about the layout (`SAMPLE_LAYOUT` in `compforge_kits/regions.py`).
A sample with another layout is refused with a sentence that says which point did not fit.

## Tests

`npm run test:kits` (also part of `npm test`). The tests draw a small kit set of their own
(`tests/made_up.py`), so no picture of the game is needed or kept. One test class also holds the
layout against the real sample set when `reference/kits/` is on the machine, and is skipped when
it is not.
