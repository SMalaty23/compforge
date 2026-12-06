/**
 * The dev server's way to the kit maker (dev/kits-data.ts; CLAUDE.md section 10): it runs the
 * Python tool for the app, for pictures of a design and to paint the kits an export lists.
 *
 * The runs of the tool here paint from a made-up kit set, drawn by the tool's own tests
 * (tools/kits/tests/made_up.py): no pixel of the game is in it. They are skipped on a machine
 * that has no Python with Pillow.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatKitManifest, KITS_DIR, KITS_FILE as ENGINE_KITS_FILE, KITS_FORMAT, kitManifest, type ClubKits } from '@compforge/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  designKey, KITS_FILE, kitsSample, MAX_DESIGNS, paintExport, parsePreview, previewKits, previewRoot, pythonCommand, runTool, toolError, toolStamp, type PreviewDesign,
} from '../dev/kits-data.ts';
import { pngAddress } from '../src/workspace/kits.ts';
import { REPO } from './helpers.ts';

const scratch = mkdtempSync(path.join(os.tmpdir(), 'compforge-dev-kits-'));
const SAMPLE = path.join(scratch, 'sample');
const PICTURES = path.join(scratch, 'pictures');
const EXPORTS = path.join(scratch, 'exports');
const REFERENCE = path.join(REPO, 'reference');
const TOOL_DIR = path.join(REPO, 'tools', 'kits');

/** The made-up kit set of the tool's own tests, written by the tool's own code. Without Python and Pillow there is none. */
const drawn = spawnSync('python', [
  '-c',
  'import sys; sys.path[:0] = [sys.argv[1], sys.argv[2]]\nfrom pathlib import Path\nfrom made_up import KIT, write_sample\nwrite_sample(Path(sys.argv[3]))\nprint(KIT.team, KIT.slot, KIT.year)',
  TOOL_DIR, path.join(TOOL_DIR, 'tests'), SAMPLE,
], { encoding: 'utf8' });
const hasTool = drawn.status === 0;
const [sampleTeam = 0, sampleSlot = 0, sampleYear = 0] = hasTool ? drawn.stdout.trim().split(/\s+/).map(Number) : [];

const ENV = ['COMPFORGE_KITS_SAMPLE', 'COMPFORGE_KITS_PREVIEW', 'COMPFORGE_PYTHON'] as const;
const before = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
beforeAll(() => {
  process.env.COMPFORGE_KITS_SAMPLE = SAMPLE;
  process.env.COMPFORGE_KITS_PREVIEW = PICTURES;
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
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('what the dev server takes for a preview', () => {
  it('is a list of designs, each written out whole so that one design is one name', () => {
    const asked = parsePreview({ designs: [{ pattern: 'plain', colors: { body: '#CC0000', trim: '#FFFFFF', shorts: '#ffffff', number: '#0c0c0c' } }, STRIPES] });
    // A colour that is left out is the body colour; capitals are not another colour; shorts and numbers are not painted.
    expect(asked).toEqual({ designs: [RED, STRIPES] });
    expect(parsePreview({ designs: [] })).toEqual({ designs: [] });
    expect(parsePreview({ designs: [{ pattern: 'sash', colors: { body: '#000000' }, mirror: true, sleeves: 'second' }] })).toEqual({
      designs: [{ pattern: 'sash', colors: { body: '#000000', second: '#000000', trim: '#000000' }, sleeves: 'second', panels: 'body', mirror: true }],
    });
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
    expect(parsePreview({ designs: Array.from({ length: MAX_DESIGNS + 1 }, () => RED) })).toEqual({ error: `at most ${MAX_DESIGNS} designs at once, got ${MAX_DESIGNS + 1}` });
    expect(parsePreview({ designs: Array.from({ length: MAX_DESIGNS }, () => RED) })).toHaveProperty('designs');
  });

  it('names the pictures of a design by the design, the tool and the sample kit set', () => {
    const key = designKey(RED, 'stamp');
    expect(key).toMatch(/^[0-9a-f]{24}$/);
    expect(designKey({ ...RED, colors: { ...RED.colors } }, 'stamp')).toBe(key);
    expect(designKey(RED, 'another stamp')).not.toBe(key);
    expect(designKey(RED, 'stamp', 256)).not.toBe(key);
    for (const other of [STRIPES, { ...RED, mirror: true }, { ...RED, sleeves: 'second' as const }, { ...RED, panels: 'second' as const }, { ...RED, colors: { ...RED.colors, trim: '#fffffe' } }]) {
      expect(designKey(other, 'stamp'), JSON.stringify(other)).not.toBe(key);
    }
    // The stamp follows the sample set that is painted from.
    expect(kitsSample()).toBe(SAMPLE);
    expect(toolStamp().endsWith(`|${SAMPLE}`)).toBe(true);
    expect(previewRoot()).toBe(PICTURES);
  });

  it('spells the name of the list of kits as the engine does', () => {
    expect(KITS_FILE).toBe(ENGINE_KITS_FILE);
    expect(KITS_FILE).toBe('kits.json');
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
    await expect(paintExport('no-kits', EXPORTS, REFERENCE)).rejects.toThrow(`${path.join(EXPORTS, 'no-kits', 'kits.json')} is not there: this export lists no kits to paint`);
  });
});

describe.skipIf(!hasTool)('the kit maker, run by the dev server on a made-up kit set', () => {
  it('paints a design once and keeps its pictures', async () => {
    const answer = await previewKits([RED, STRIPES, RED]);
    expect(answer.pictures).toHaveLength(3);
    for (const picture of answer.pictures) {
      for (const png of [picture.flat, picture.shirt]) expect(Buffer.from(png, 'base64').subarray(0, 8).equals(PNG)).toBe(true);
      expect(pngAddress(picture.flat).startsWith('data:image/png;base64,iVBOR')).toBe(true);
    }
    // The same design is the same pictures, and another design is another.
    expect(answer.pictures[2]).toEqual(answer.pictures[0]);
    expect(answer.pictures[1]!.flat).not.toBe(answer.pictures[0]!.flat);
    // Two designs, two pictures of each, under the design's own name.
    const stamp = toolStamp();
    expect(readdirSync(PICTURES).sort()).toEqual([RED, STRIPES].flatMap((d) => [`${designKey(d, stamp)}-flat.png`, `${designKey(d, stamp)}-shirt.png`]).sort());

    // Asked again, nothing is painted: the pictures are read from where they are kept, even with no tool to run.
    const kept = statSync(path.join(PICTURES, `${designKey(RED, stamp)}-flat.png`)).mtimeMs;
    process.env.COMPFORGE_PYTHON = 'compforge-no-such-python';
    try {
      expect(await previewKits([STRIPES, RED])).toEqual({ pictures: [answer.pictures[1], answer.pictures[0]] });
      // A design that was not painted yet needs the tool.
      await expect(previewKits([{ ...RED, mirror: true }])).rejects.toThrow('was not found');
    } finally {
      delete process.env.COMPFORGE_PYTHON;
    }
    expect(statSync(path.join(PICTURES, `${designKey(RED, stamp)}-flat.png`)).mtimeMs).toBe(kept);
  });

  it('hands on what the tool says about a design it cannot paint', async () => {
    await expect(previewKits([{ ...RED, pattern: 'tartan' }])).rejects.toThrow(/tartan/);
  });

  it('paints the kits an export lists into its kits folder, a folder for each team, and never over them', async () => {
    const kits = (colors: ClubKits['kits'][number]['colors']): ClubKits => ({
      like: { team: sampleTeam, slot: sampleSlot, year: sampleYear },
      kits: [{ slot: 0, pattern: 'hoops', colors }, { slot: 1, pattern: 'plain', colors: { body: '#ffffff', trim: colors.body } }],
    });
    const manifest = kitManifest([
      { teamId: 20000, name: 'Nile City', kits: kits({ body: '#cc0000', second: '#ffffff' }) },
      { teamId: 20001, name: 'Delta Stars' },
      { teamId: 20002, name: 'Canal Town', kits: kits({ body: '#1f9d55', second: '#101010' }) },
    ])!;
    expect(manifest.format).toBe(KITS_FORMAT);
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
    // The seam map is the sample's own, byte for byte.
    expect(readFileSync(path.join(folder, KITS_DIR, '20000', 'jersey_20000_0_0_normal.png')).equals(readFileSync(path.join(SAMPLE, `jersey_${sampleTeam}_${sampleSlot}_${sampleYear}_normal.png`)))).toBe(true);

    // A second time nothing is painted over, and the tool's own words say why.
    const painted = statSync(path.join(folder, KITS_DIR, '20000', 'jersey_20000_0_0_color.png')).mtimeMs;
    await expect(paintExport('compforge-20261206-120000', EXPORTS, REFERENCE)).rejects.toThrow(/Nile City \(home\) is painted already: .+ Nothing is written over; say --again to paint the kits again\./);
    expect(statSync(path.join(folder, KITS_DIR, '20000', 'jersey_20000_0_0_color.png')).mtimeMs).toBe(painted);
    expect(existsSync(path.join(SAMPLE, `jersey_${sampleTeam}_${sampleSlot}_${sampleYear}_color.png`))).toBe(true);
  });
});
