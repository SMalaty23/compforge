/**
 * The dev server's way to the kit maker and the kit library (dev/kits-data.ts; CLAUDE.md
 * section 10, KITS.md): it runs the Python tool for the app, for pictures of a design, for the
 * colours of a picture and to paint the kits an export lists, and it reads the kit library.
 *
 * The runs of the tool here paint from a made-up kit set and a made-up kit library, drawn by
 * the tool's own tests (tools/kits/tests/made_up.py): no pixel of the game, a club or a company
 * is in them. They are skipped on a machine that has no Python with Pillow.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  crestManifest, CRESTS_DIR, CRESTS_FILE as ENGINE_CRESTS_FILE, formatCrestManifest, formatKitManifest, isLibraryPath, KIT_NUMBER_LIGHT, KITS_DIR, KITS_FILE as ENGINE_KITS_FILE, KITS_FORMAT,
  kitManifest, type ClubKits,
} from '@compforge/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  clubFolderName, CRESTS_FILE, designKey, isLibraryPlace, KITS_FILE, kitsSample, libraryFile, libraryRoot, listLibrary, MAX_DESIGNS, paintExport, parseLibraryAsk, parsePreview, pictureColors,
  previewKits, previewRoot, pythonCommand, readLibraryPicture, runTool, teamOfFolder, toolError, toolStamp, type PreviewDesign,
} from '../dev/kits-data.ts';
import { pngAddress } from '../src/workspace/kits.ts';
import { REPO } from './helpers.ts';

const scratch = mkdtempSync(path.join(os.tmpdir(), 'compforge-dev-kits-'));
const SAMPLE = path.join(scratch, 'sample');
const PICTURES = path.join(scratch, 'pictures');
const EXPORTS = path.join(scratch, 'exports');
const LIBRARY = path.join(scratch, 'library');
const REFERENCE = path.join(REPO, 'reference');
const TOOL_DIR = path.join(REPO, 'tools', 'kits');
const CLUB = '20000 Club 20000';

/** The made-up kit set and kit library of the tool's own tests, written by the tool's own code. Without Python and Pillow there are none. */
const drawn = spawnSync('python', [
  '-c',
  [
    'import sys; sys.path[:0] = [sys.argv[1], sys.argv[2]]',
    'from pathlib import Path',
    'from made_up import KIT, write_sample, write_library',
    'write_sample(Path(sys.argv[3]))',
    'write_library(Path(sys.argv[4]), sys.argv[5])',
    'print(KIT.team, KIT.slot, KIT.year)',
  ].join('\n'),
  TOOL_DIR, path.join(TOOL_DIR, 'tests'), SAMPLE, LIBRARY, CLUB,
], { encoding: 'utf8' });
const hasTool = drawn.status === 0;
const [sampleTeam = 0, sampleSlot = 0, sampleYear = 0] = hasTool ? drawn.stdout.trim().split(/\s+/).map(Number) : [];

const ENV = ['COMPFORGE_KITS_SAMPLE', 'COMPFORGE_KITS_PREVIEW', 'COMPFORGE_KITS_LIBRARY', 'COMPFORGE_PYTHON'] as const;
const before = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
beforeAll(() => {
  process.env.COMPFORGE_KITS_SAMPLE = SAMPLE;
  process.env.COMPFORGE_KITS_PREVIEW = PICTURES;
  process.env.COMPFORGE_KITS_LIBRARY = LIBRARY;
  delete process.env.COMPFORGE_PYTHON;
});
afterAll(() => {
  for (const name of ENV) {
    if (before[name] === undefined) delete process.env[name];
    else process.env[name] = before[name];
  }
  rmSync(scratch, { recursive: true, force: true });
});

const RED: PreviewDesign = { pattern: 'plain', colors: { body: '#cc0000', second: '#cc0000', trim: '#ffffff' }, sleeves: 'body', panels: 'body', mirror: false };
const STRIPES: PreviewDesign = { pattern: 'stripes', colors: { body: '#ffffff', second: '#cc0000', trim: '#101010' }, sleeves: 'body', panels: 'second', mirror: false };
const DRESSED: PreviewDesign = {
  ...RED, crest: `clubs/${CLUB}/crest.png`, maker: { logo: 'makers/Maker.png', color: '#ffffff' }, sponsors: [{ logo: 'sponsors/Sponsor.png', on: 'front', width: 0.5, at: 0.4 }],
};
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('what the dev server takes for a preview', () => {
  it('is a list of designs, each written out whole so that one design is one name, with its pieces when it has them', () => {
    const asked = parsePreview({ designs: [{ pattern: 'plain', colors: { body: '#CC0000', trim: '#FFFFFF', shorts: '#ffffff', number: '#0c0c0c' } }, STRIPES] });
    // A colour that is left out is the body colour; capitals are not another colour; shorts and numbers are not painted.
    expect(asked).toEqual({ designs: [RED, STRIPES] });
    expect(parsePreview({ designs: [] })).toEqual({ designs: [] });
    expect(parsePreview({ designs: [{ pattern: 'sash', colors: { body: '#000000' }, mirror: true, sleeves: 'second' }] })).toEqual({
      designs: [{ pattern: 'sash', colors: { body: '#000000', second: '#000000', trim: '#000000' }, sleeves: 'second', panels: 'body', mirror: true }],
    });
    expect(parsePreview({ designs: [{ ...DRESSED, maker: { logo: 'makers/Maker.png', color: '#FFFFFF' } }] })).toEqual({ designs: [DRESSED] });
  });

  it('is nothing else', () => {
    for (const body of [null, [], 'x', {}, { designs: 'all' }, { designs: [null] }, { designs: [{ pattern: 'plain' }] }]) {
      expect(parsePreview(body), JSON.stringify(body)).toHaveProperty('error');
    }
    const bad = (design: object): unknown => parsePreview({ designs: [{ pattern: 'plain', colors: { body: '#cc0000' }, ...design }] });
    expect(bad({ pattern: 'Plain; rm -rf' })).toEqual({ error: 'design 1: "pattern" has to be the name of a pattern' });
    expect(bad({ pattern: '../x' })).toHaveProperty('error');
    expect(bad({ colors: { body: 'red' } })).toEqual({ error: 'design 1: a colour is written as #rrggbb, and the body colour has to be there' });
    expect(bad({ colors: { second: '#ffffff' } })).toHaveProperty('error');
    expect(bad({ colors: { body: '#cc0000', trim: 7 } })).toHaveProperty('error');
    expect(bad({ sleeves: 'third' })).toEqual({ error: 'design 1: sleeves and panels are "body" or "second"' });
    expect(bad({ mirror: 'yes' })).toEqual({ error: 'design 1: "mirror" is true or false' });
    expect(bad({ crest: '../../secret.png' })).toEqual({ error: 'design 1: the crest is not a place in the kit library' });
    expect(bad({ crest: 'makers/Maker.png' })).toHaveProperty('error');
    expect(bad({ maker: { logo: 'makers/Maker.png', color: 'white' } })).toHaveProperty('error');
    expect(bad({ sponsors: [{ logo: 'sponsors/Sponsor.png', on: 'chest' }] })).toEqual({ error: 'design 1, sponsor 1: a logo of the kit library and where it is' });
    expect(bad({ sponsors: [{ logo: 'sponsors/Sponsor.png', on: 'front', width: 3 }] })).toHaveProperty('error');
    expect(parsePreview({ designs: Array.from({ length: MAX_DESIGNS + 1 }, () => RED) })).toEqual({ error: `at most ${MAX_DESIGNS} designs at once, got ${MAX_DESIGNS + 1}` });
    expect(parsePreview({ designs: Array.from({ length: MAX_DESIGNS }, () => RED) })).toHaveProperty('designs');
  });

  it('names the pictures of a design by the design, its pieces as they are on disk, the tool and the sample kit set', () => {
    const key = designKey(RED, 'stamp');
    expect(key).toMatch(/^[0-9a-f]{24}$/);
    expect(designKey({ ...RED, colors: { ...RED.colors } }, 'stamp')).toBe(key);
    expect(designKey(RED, 'another stamp')).not.toBe(key);
    expect(designKey(RED, 'stamp', 256)).not.toBe(key);
    for (const other of [STRIPES, DRESSED, { ...RED, mirror: true }, { ...RED, sleeves: 'second' as const }, { ...RED, panels: 'second' as const }, { ...RED, colors: { ...RED.colors, trim: '#fffffe' } }]) {
      expect(designKey(other, 'stamp'), JSON.stringify(other)).not.toBe(key);
    }
    // The stamp follows the sample set that is painted from.
    expect(kitsSample()).toBe(SAMPLE);
    expect(toolStamp().endsWith(`|${SAMPLE}`)).toBe(true);
    expect(previewRoot()).toBe(PICTURES);
    expect(libraryRoot()).toBe(LIBRARY);
  });

  it('spells the name of the list of kits and the places of the kit library as the engine does', () => {
    expect(KITS_FILE).toBe(ENGINE_KITS_FILE);
    expect(KITS_FILE).toBe('kits.json');
    expect(CRESTS_FILE).toBe(ENGINE_CRESTS_FILE);
    const places = [
      'clubs/20000 Al Ahly/home.webp', 'clubs/20000 Al Ahly/crest.png', 'clubs/20000 Al Ahly/home.gif', 'clubs/home.png', 'clubs/a/b/home.png', 'clubs/../x/home.png',
      'makers/Puma.png', 'makers/Puma.jpg', 'sponsors/WE.png', 'sponsors/a/WE.png', 'clubs/a:b/x.png', 'clubs/a./x.png', 7,
    ];
    for (const place of places) {
      for (const kind of ['reference', 'crest', 'maker', 'sponsor'] as const) {
        expect(isLibraryPlace(place, [kind]), `${String(place)} ${kind}`).toBe(isLibraryPath(place, kind));
      }
    }
  });
});

describe('the kit library', () => {
  it('names a club\'s folder by its team id and its name, and knows the team id again', () => {
    expect(clubFolderName(20000, 'Al Ahly')).toBe('20000 Al Ahly');
    expect(clubFolderName(20001, 'Club: "A/B" FC.')).toBe('20001 Club A B FC');
    expect(clubFolderName(20002, '???')).toBe('20002');
    expect([teamOfFolder('20000 Al Ahly'), teamOfFolder('20000'), teamOfFolder('Al Ahly 20000'), teamOfFolder('20000-x')]).toEqual([20000, 20000, null, null]);
  });

  it('is listed, with a folder made for a club that has none, and nothing else written', () => {
    const root = path.join(scratch, 'listed');
    mkdirSync(path.join(root, 'clubs', '20001 Old Name'), { recursive: true });
    writeFileSync(path.join(root, 'clubs', '20001 Old Name', 'home.jpg'), 'x');
    writeFileSync(path.join(root, 'clubs', '20001 Old Name', 'notes.txt'), 'x');
    const library = listLibrary(root, [{ team: 20000, name: 'Al Ahly' }, { team: 20001, name: 'New Name' }]);
    expect(readdirSync(path.join(root, 'clubs')).sort()).toEqual(['20000 Al Ahly', '20001 Old Name']);
    expect(library.root).toBe(root);
    expect(library.clubs.map((c) => [c.team, c.folder, c.files.map((f) => f.place)])).toEqual([
      [20000, 'clubs/20000 Al Ahly', []],
      [20001, 'clubs/20001 Old Name', ['clubs/20001 Old Name/home.jpg']],
    ]);
    expect(library.clubs[1]!.files[0]).toMatchObject({ size: 1 });
    expect([library.makers, library.sponsors]).toEqual([[], []]);
    expect(parseLibraryAsk({ clubs: [{ team: 20000, name: 'Al Ahly' }] })).toEqual({ clubs: [{ team: 20000, name: 'Al Ahly' }] });
    expect(parseLibraryAsk({ clubs: [{ team: '20000', name: 'Al Ahly' }] })).toHaveProperty('error');
    expect(parseLibraryAsk({})).toHaveProperty('error');
  });

  it('hands out a picture by its place, and nothing outside the library', () => {
    const root = path.join(scratch, 'pictures-of-library');
    mkdirSync(path.join(root, 'makers'), { recursive: true });
    writeFileSync(path.join(root, 'makers', 'Puma.png'), PNG);
    writeFileSync(path.join(scratch, 'outside.png'), PNG);
    expect(readLibraryPicture(root, 'makers/Puma.png')).toEqual({ type: 'image/png', base64: PNG.toString('base64') });
    expect(readLibraryPicture(root, 'makers/Adidas.png')).toEqual({ error: `makers/Adidas.png is not in the kit library (${root})` });
    for (const place of ['../outside.png', 'makers/../../outside.png', 'makers\\..\\..\\outside.png', path.join(scratch, 'outside.png'), 7]) {
      expect(readLibraryPicture(root, place), String(place)).toHaveProperty('error');
    }
    expect(libraryFile(root, 'makers/Puma.png')).toEqual({ path: path.join(root, 'makers', 'Puma.png') });
  });
});

describe('what the kit maker says when it stops', () => {
  it('is its own sentence, without its name in front', () => {
    expect(toolError('kits: There is no kits.json at C:\\x\\kits.json. An export has one when its project paints kits.\r\n', ''))
      .toBe('There is no kits.json at C:\\x\\kits.json. An export has one when its project paints kits.');
    expect(toolError('Traceback (most recent call last):\n  File "kits.py", line 3\nModuleNotFoundError: No module named \'PIL\'\n', ''))
      .toBe('The kit maker needs Pillow, the Python image library. Install it with: python -m pip install pillow');
    expect(toolError('Traceback (most recent call last):\n  File "x.py", line 1\nValueError: bad\n', '')).toBe('ValueError: bad');
    expect(toolError('', '')).toBe('The kit maker stopped without saying why.');
  });

  it('says so when there is no Python to run it', async () => {
    process.env.COMPFORGE_PYTHON = 'compforge-no-such-python';
    try {
      expect(pythonCommand()).toBe('compforge-no-such-python');
      await expect(runTool(['regions'], 10_000)).rejects.toThrow('The kit maker is a Python tool, and "compforge-no-such-python" was not found.');
    } finally {
      delete process.env.COMPFORGE_PYTHON;
    }
    expect(pythonCommand()).toBe('python');
  });
});

describe('painting the kits of an export', () => {
  it('takes the folder of an export and nothing else, and wants its list of kits', async () => {
    for (const folder of ['', '..', 'a/b', 'a\\b', 'C:x', 'a b']) {
      await expect(paintExport(folder, EXPORTS, REFERENCE), JSON.stringify(folder)).rejects.toThrow(`"${folder}" is not an export folder name`);
    }
    await expect(paintExport('x', REFERENCE, REFERENCE)).rejects.toThrow('is inside the reference data, which is never written to');
    mkdirSync(path.join(EXPORTS, 'no-kits'), { recursive: true });
    await expect(paintExport('no-kits', EXPORTS, REFERENCE)).rejects.toThrow(
      `${path.join(EXPORTS, 'no-kits', 'kits.json')} is not there, nor crests.json: this export lists no kits to paint and no crests to write`,
    );
  });
});

describe.skipIf(!hasTool)('the kit maker, run by the dev server on a made-up kit set and library', () => {
  it('paints a design once and keeps its pictures, and again when a picture of the library changed', async () => {
    const answer = await previewKits([RED, STRIPES, RED, DRESSED]);
    expect(answer.pictures).toHaveLength(4);
    for (const picture of answer.pictures) {
      for (const png of [picture.flat, picture.shirt]) expect(Buffer.from(png, 'base64').subarray(0, 8).equals(PNG)).toBe(true);
      expect(pngAddress(picture.flat).startsWith('data:image/png;base64,iVBOR')).toBe(true);
    }
    // The same design is the same pictures, and another design is another. The sponsor is in the texture, crest and logo on the shirt.
    expect(answer.pictures[2]).toEqual(answer.pictures[0]);
    expect(answer.pictures[1]!.flat).not.toBe(answer.pictures[0]!.flat);
    expect(answer.pictures[3]!.flat).not.toBe(answer.pictures[0]!.flat);
    expect(answer.pictures[3]!.shirt).not.toBe(answer.pictures[0]!.shirt);
    const stamp = toolStamp();
    expect(readdirSync(PICTURES).sort()).toEqual([RED, STRIPES, DRESSED].flatMap((d) => [`${designKey(d, stamp)}-flat.png`, `${designKey(d, stamp)}-shirt.png`]).sort());

    // Asked again, nothing is painted: the pictures are read from where they are kept, even with no tool to run.
    const kept = statSync(path.join(PICTURES, `${designKey(RED, stamp)}-flat.png`)).mtimeMs;
    process.env.COMPFORGE_PYTHON = 'compforge-no-such-python';
    try {
      expect(await previewKits([STRIPES, RED])).toEqual({ pictures: [answer.pictures[1], answer.pictures[0]] });
      // A design that was not painted yet needs the tool, and so does one whose crest changed on disk.
      await expect(previewKits([{ ...RED, mirror: true }])).rejects.toThrow('was not found');
      const crest = path.join(LIBRARY, 'clubs', CLUB, 'crest.png');
      utimesSync(crest, new Date(), new Date(Date.now() + 60_000));
      await expect(previewKits([DRESSED])).rejects.toThrow('was not found');
    } finally {
      delete process.env.COMPFORGE_PYTHON;
    }
    expect(statSync(path.join(PICTURES, `${designKey(RED, stamp)}-flat.png`)).mtimeMs).toBe(kept);
  });

  it('hands on what the tool says about a design it cannot paint', async () => {
    await expect(previewKits([{ ...RED, pattern: 'tartan' }])).rejects.toThrow(/tartan/);
    await expect(previewKits([{ ...RED, crest: `clubs/${CLUB}/gone.png` }])).rejects.toThrow(/the crest is not in the kit library/);
  });

  it('reads the colours of a picture of the library', async () => {
    const colors = await pictureColors(`clubs/${CLUB}/home.jpg`);
    expect(colors[0]!.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(colors[0]!.share).toBeGreaterThan(0.5);
    await expect(pictureColors('../outside.png')).rejects.toThrow('is not a place in the kit library');
  });

  it('paints the kits an export lists into its kits folder, a folder for each team, and never over them', async () => {
    const pieces = { reference: `clubs/${CLUB}/home.jpg`, crest: `clubs/${CLUB}/crest.png`, maker: 'makers/Maker.png', sponsors: [{ logo: 'sponsors/Sponsor.png', on: 'front' as const }] };
    const kits = (colors: ClubKits['kits'][number]['colors']): ClubKits => ({
      like: { team: sampleTeam, slot: sampleSlot, year: sampleYear },
      kits: [
        { slot: 0, pattern: 'hoops', colors: { number: KIT_NUMBER_LIGHT, ...colors }, pieces },
        { slot: 1, pattern: 'plain', colors: { body: '#ffffff', trim: colors.body, number: '#0c0c0c' }, pieces: { ...pieces, sponsors: [] } },
        // A draft: not listed, not painted.
        { slot: 2, pattern: 'plain', colors: { body: '#ffd700' } },
      ],
    });
    const manifest = kitManifest([
      { teamId: 20000, name: 'Nile City', kits: kits({ body: '#cc0000', second: '#ffffff' }) },
      { teamId: 20001, name: 'Delta Stars' },
      { teamId: 20002, name: 'Canal Town', kits: kits({ body: '#1f9d55', second: '#101010' }) },
    ])!;
    expect(manifest.format).toBe(KITS_FORMAT);
    expect(manifest.kits).toHaveLength(4);
    const folder = path.join(EXPORTS, 'compforge-20261206-120000');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, KITS_FILE), formatKitManifest(manifest));

    const report = await paintExport('compforge-20261206-120000', EXPORTS, REFERENCE);
    expect(report).toContain('20000  Nile City: home, away');
    expect(report).toContain('20002  Canal Town: home, away');
    expect(report).toContain(`Painted 4 kits of 2 teams into ${path.join(folder, KITS_DIR)} (72 files).`);
    expect(readdirSync(folder).sort()).toEqual([KITS_DIR, KITS_FILE]);
    expect(readdirSync(path.join(folder, KITS_DIR)).sort()).toEqual(['20000', '20002']);
    const files = readdirSync(path.join(folder, KITS_DIR, '20000'));
    expect(files).toHaveLength(36);
    expect(files).toEqual(expect.arrayContaining(['jersey_20000_0_0_color.png', 'jersey_20000_1_0_color.png', 'jersey_20000_0_0_normal.png', 'crest_20000_0_0_color.png']));
    // The seam map is the sample's own, byte for byte; the crest is the club's, not the sample's.
    expect(readFileSync(path.join(folder, KITS_DIR, '20000', 'jersey_20000_0_0_normal.png')).equals(readFileSync(path.join(SAMPLE, `jersey_${sampleTeam}_${sampleSlot}_${sampleYear}_normal.png`)))).toBe(true);
    expect(readFileSync(path.join(folder, KITS_DIR, '20000', 'crest_20000_0_0_color.png')).equals(readFileSync(path.join(SAMPLE, `crest_${sampleTeam}_${sampleSlot}_${sampleYear}_color.png`)))).toBe(false);

    // A second time nothing is painted over, and the tool's own words say why.
    const painted = statSync(path.join(folder, KITS_DIR, '20000', 'jersey_20000_0_0_color.png')).mtimeMs;
    await expect(paintExport('compforge-20261206-120000', EXPORTS, REFERENCE)).rejects.toThrow(/Nile City \(home\) is painted already: .+ Nothing is written over; say --again to paint the kits again\./);
    expect(statSync(path.join(folder, KITS_DIR, '20000', 'jersey_20000_0_0_color.png')).mtimeMs).toBe(painted);
    expect(existsSync(path.join(SAMPLE, `jersey_${sampleTeam}_${sampleSlot}_${sampleYear}_color.png`))).toBe(true);
  });

  it('writes the crests an export lists, with no kit to paint, as l and the team id (Samer, 8 Dec 2026)', async () => {
    const folder = path.join(EXPORTS, 'compforge-20261208-120000');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, CRESTS_FILE), formatCrestManifest(crestManifest([{ teamId: 20000, name: 'Nile City' }, { teamId: 20009, name: 'No crest yet' }])!));
    const report = await paintExport('compforge-20261208-120000', EXPORTS, REFERENCE);
    expect(report).toContain(`Wrote the crests of 1 club into ${path.join(folder, CRESTS_DIR)} (l20000.png), 256x256 on a see-through ground, for FET.`);
    expect(report).toContain('for: No crest yet (20009).');
    expect(readdirSync(folder).sort()).toEqual([CRESTS_DIR, CRESTS_FILE]);
    expect(readdirSync(path.join(folder, CRESTS_DIR))).toEqual(['l20000.png']);
    const png = readFileSync(path.join(folder, CRESTS_DIR, 'l20000.png'));
    // A PNG of 256 x 256: its header says so.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([256, 256]);
  });
});
