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
import { deflateSync } from 'node:zlib';
import {
  addToLibrary, clubFolderName, CRESTS_FILE, designKey, isLibraryPlace, KITS_FILE, kitsSample, libraryFile, libraryRoot, listLibrary, MAX_DESIGNS, paintExport, parseLibraryAdd,
  parseLibraryAsk, parsePreview, pictureColors, previewKits, previewRoot, pythonCommand, readLibraryPicture, runTool, teamOfFolder, toolError, toolStamp,
  type CheckPicture, type PreviewDesign,
} from '../dev/kits-data.ts';
import { libraryAddQuery, MAX_LIBRARY_PICTURE, pictureKind, pngAddress, type LibraryAdd } from '../src/workspace/kits.ts';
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

/** A PNG of one colour with no see-through pixel, written here: what the kit maker refuses as a crest or a logo. */
function solidPng(width: number, height: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer): number => {
    let c = 0xffffffff;
    for (const b of bytes) c = table[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // 8 bits a channel
  head[9] = 2; // red, green and blue: no alpha
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 200)]);
  return Buffer.concat([PNG, chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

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

describe('a picture Samer gives the Kits screen, into the library', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const WEBP = Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 ', 'latin1')]);
  const PICTURE = Buffer.concat([PNG, Buffer.from('a made-up picture', 'latin1')]);
  const NILE: LibraryAdd = { kind: 'reference', team: 20001, club: 'Nile City', slot: 'home' };
  const CREST: LibraryAdd = { kind: 'crest', team: 20001, club: 'Nile City' };
  const FOLDER = path.join('clubs', '20001 Nile City');
  /** The kit maker's look, made up: what it was asked to look at, as what. */
  const looked: string[] = [];
  const fine: CheckPicture = async (kind, file) => {
    looked.push(`${kind} ${path.basename(file)} ${pictureKind(readFileSync(file))}`);
    return { width: 300, height: 400, warnings: [] };
  };
  let n = 0;
  const fresh = (): string => path.join(scratch, `add-${(n += 1)}`);

  it('reads what a picture is to be from the address the app asks with', () => {
    const adds: LibraryAdd[] = [NILE, { ...NILE, slot: 'goalkeeper' }, CREST, { kind: 'maker', name: 'Puma' }, { kind: 'sponsor', name: 'Nile Bank' }];
    for (const add of adds) expect(parseLibraryAdd(new URLSearchParams(libraryAddQuery(add, null)))).toEqual({ add, replace: null });
    expect(parseLibraryAdd(new URLSearchParams(libraryAddQuery(NILE, 'clubs/20001 Nile City/home.jpg')))).toEqual({ add: NILE, replace: 'clubs/20001 Nile City/home.jpg' });
    // A logo's name may come with its ".png"; nothing a file name cannot hold.
    expect(parseLibraryAdd(new URLSearchParams('kind=maker&name=Puma.png'))).toEqual({ add: { kind: 'maker', name: 'Puma' }, replace: null });
    for (const bad of [
      'kind=maker&name=a/b', 'kind=maker&name=', 'kind=sponsor&name=x.', 'kind=sponsor&name=a:b', 'kind=reference&team=20001&slot=shorts', 'kind=reference&team=x&slot=home',
      'kind=crest', 'kind=kit&team=20001', 'kind=crest&team=20001&replace=../outside.png', 'kind=crest&team=20001&replace=clubs/x/notes.txt',
    ]) {
      expect(parseLibraryAdd(new URLSearchParams(bad)), bad).toHaveProperty('error');
    }
  });

  it('tells the three kinds of picture the library takes by their first bytes', () => {
    expect([pictureKind(PICTURE), pictureKind(JPEG), pictureKind(WEBP), pictureKind(Buffer.from('GIF89a', 'latin1')), pictureKind(new Uint8Array())]).toEqual(['png', 'jpg', 'webp', null, null]);
  });

  it('puts a picture in under the name the library knows it by, in the club\'s folder, which is made when it has none', async () => {
    const root = fresh();
    looked.length = 0;
    expect(await addToLibrary(root, NILE, null, JPEG, fine)).toEqual({ place: 'clubs/20001 Nile City/home.jpg', replaced: null, width: 300, height: 400, warnings: [] });
    expect(readFileSync(path.join(root, FOLDER, 'home.jpg'))).toEqual(JPEG);
    // A picture of a kit keeps its own kind of file; a crest and a logo are PNGs.
    expect((await addToLibrary(root, { ...NILE, slot: 'away' }, null, WEBP, fine)).place).toBe('clubs/20001 Nile City/away.webp');
    expect((await addToLibrary(root, CREST, null, PICTURE, fine)).place).toBe('clubs/20001 Nile City/crest.png');
    expect((await addToLibrary(root, { kind: 'maker', name: 'Puma' }, null, PICTURE, fine)).place).toBe('makers/Puma.png');
    expect((await addToLibrary(root, { kind: 'sponsor', name: 'Nile Bank' }, null, PICTURE, fine)).place).toBe('sponsors/Nile Bank.png');
    // A club's folder is the one its team id starts, whatever name it has.
    mkdirSync(path.join(root, 'clubs', '20002 Old Name'));
    expect((await addToLibrary(root, { kind: 'reference', team: 20002, club: 'New Name', slot: 'third' }, null, JPEG, fine)).place).toBe('clubs/20002 Old Name/third.jpg');
    // The kit maker looked at each before it went in, as what it was to be; nothing half-written is left.
    expect(looked).toEqual(['reference picture.jpg jpg', 'reference picture.webp webp', 'crest picture.png png', 'maker picture.png png', 'sponsor picture.png png', 'reference picture.jpg jpg']);
    expect(readdirSync(path.join(root, FOLDER)).sort()).toEqual(['away.webp', 'crest.png', 'home.jpg']);
    expect(readdirSync(path.join(root, 'clubs')).sort()).toEqual(['20001 Nile City', '20002 Old Name']);
    expect(listLibrary(root).makers.map((f) => f.place)).toEqual(['makers/Puma.png']);
  });

  it('refuses what is not a picture the library takes, and writes nothing', async () => {
    const root = fresh();
    await expect(addToLibrary(root, NILE, null, Buffer.from('GIF89a...', 'latin1'), fine)).rejects.toMatchObject({
      status: 415, message: 'A picture of a kit goes into the library as a PNG, a JPEG or a WebP, and this is none of those.',
    });
    await expect(addToLibrary(root, CREST, null, JPEG, fine)).rejects.toMatchObject({ status: 415, message: 'A crest goes into the library as a PNG on a see-through background, and this is a JPEG.' });
    await expect(addToLibrary(root, { kind: 'sponsor', name: 'Bank' }, null, WEBP, fine)).rejects.toMatchObject({ status: 415 });
    await expect(addToLibrary(root, NILE, null, new Uint8Array(), fine)).rejects.toMatchObject({ status: 400 });
    await expect(addToLibrary(root, NILE, null, new Uint8Array(MAX_LIBRARY_PICTURE + 1), fine)).rejects.toMatchObject({ status: 413 });
    expect(existsSync(root)).toBe(false);
  });

  it('writes over a picture only when the call names it: his second click', async () => {
    const root = fresh();
    const home = 'clubs/20001 Nile City/home.jpg';
    await addToLibrary(root, NILE, null, JPEG, fine);
    const again = Buffer.concat([JPEG, Buffer.from('another', 'latin1')]);
    await expect(addToLibrary(root, NILE, null, again, fine)).rejects.toMatchObject({ status: 409, message: `${home} is there already. Only a second click puts another picture in its place.` });
    expect(readFileSync(path.join(root, FOLDER, 'home.jpg'))).toEqual(JPEG);
    expect(await addToLibrary(root, NILE, home, again, fine)).toMatchObject({ place: home, replaced: home });
    expect(readFileSync(path.join(root, FOLDER, 'home.jpg'))).toEqual(again);
    // In place of a picture of another kind of file it has a name of its own, and the one it replaces goes.
    expect(await addToLibrary(root, NILE, home, PICTURE, fine)).toMatchObject({ place: 'clubs/20001 Nile City/home.png', replaced: home });
    expect(readdirSync(path.join(root, FOLDER))).toEqual(['home.png']);
    // Only in place of a picture of the same kit, and of one that is there.
    await addToLibrary(root, { ...NILE, slot: 'away' }, null, JPEG, fine);
    await expect(addToLibrary(root, NILE, 'clubs/20001 Nile City/away.jpg', JPEG, fine)).rejects.toMatchObject({ status: 400 });
    await expect(addToLibrary(root, NILE, home, JPEG, fine)).rejects.toMatchObject({ status: 409, message: `${home} is not in the kit library any more, so nothing was put in its place.` });
    // A crest or a logo only in place of the one of its name. A name in other letters is the same file on Windows: it is written over under its own name.
    await addToLibrary(root, { kind: 'maker', name: 'Puma' }, null, PICTURE, fine);
    await expect(addToLibrary(root, { kind: 'maker', name: 'PUMA' }, null, PICTURE, fine)).rejects.toMatchObject({ status: 409, message: 'makers/Puma.png is there already. Only a second click puts another picture in its place.' });
    expect(await addToLibrary(root, { kind: 'maker', name: 'PUMA' }, 'makers/Puma.png', PICTURE, fine)).toMatchObject({ place: 'makers/Puma.png', replaced: 'makers/Puma.png' });
    await expect(addToLibrary(root, { kind: 'maker', name: 'Adidas' }, 'makers/Puma.png', PICTURE, fine)).rejects.toMatchObject({ status: 400 });
    expect(readdirSync(path.join(root, 'makers'))).toEqual(['Puma.png']);
    expect(readdirSync(path.join(root, FOLDER)).sort()).toEqual(['away.jpg', 'home.png']);
  });

  it('puts in nothing the kit maker refuses, and a picture it could not look at with a warning', async () => {
    const root = fresh();
    const refuses: CheckPicture = async () => {
      throw Object.assign(new Error('The crest has no see-through background: every pixel is solid.'), { refused: true });
    };
    await expect(addToLibrary(root, CREST, null, PICTURE, refuses)).rejects.toMatchObject({ status: 422, message: 'The crest has no see-through background: every pixel is solid.' });
    expect(readdirSync(path.join(root, FOLDER))).toEqual([]);
    const cannot: CheckPicture = async () => {
      throw new Error('The kit maker is a Python tool, and "python" was not found.');
    };
    expect(await addToLibrary(root, CREST, null, PICTURE, cannot)).toEqual({
      place: 'clubs/20001 Nile City/crest.png', replaced: null, width: null, height: null,
      warnings: ['The kit maker could not look at it, so it is not checked: The kit maker is a Python tool, and "python" was not found.'],
    });
    const rim: CheckPicture = async () => ({ width: 120, height: 120, warnings: ['The crest: its edge is a dark rim.'] });
    expect((await addToLibrary(root, CREST, 'clubs/20001 Nile City/crest.png', PICTURE, rim)).warnings).toEqual(['The crest: its edge is a dark rim.']);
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
  it('exports the league names under its own ID without needing kits or crests', async () => {
    const folder = 'compforge-20261220-133600';
    const dir = path.join(EXPORTS, folder);
    const ref = path.join(scratch, 'example-reference');
    mkdirSync(path.join(dir, 'compdata'), { recursive: true });
    mkdirSync(path.join(ref, 'db'), { recursive: true });
    const header = 'stringid\tsourcetext\thashid\r\n';
    writeFileSync(path.join(ref, 'db/LanguageStrings1.txt'), header + 'TrophyName_13\tEngland\t42\r\n');
    writeFileSync(path.join(ref, 'db/LanguageStrings2.txt'), header);
    writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ nameOverrides: { TrophyName_Abbr15_1336: 'Test league' } }));
    writeFileSync(path.join(dir, 'compdata/compobj.txt'), '1,3,C1336,TrophyName_Abbr15_1336,0\r\n');
    const report = await paintExport(folder, EXPORTS, ref);
    expect(report).toContain('Missing Test league');
    expect(readFileSync(path.join(dir, 'LanguageStrings1.txt'), 'utf8')).toBe(header + 'TrophyName_13\tEngland\t42\r\n');
    expect(readFileSync(path.join(dir, 'LanguageStrings2.txt'), 'utf8')).toContain('TrophyName_1336\tTest league\t0\r\n');
  });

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

  it('has the kit maker look at a picture before it goes in, and refuses what painting a kit with it would refuse', async () => {
    const root = path.join(scratch, 'add-looked-at');
    const crest = readFileSync(path.join(LIBRARY, 'clubs', CLUB, 'crest.png'));
    expect(await addToLibrary(root, { kind: 'crest', team: 20001, club: 'Nile City' }, null, crest)).toEqual({
      place: 'clubs/20001 Nile City/crest.png', replaced: null, width: 120, height: 120, warnings: [],
    });
    expect(await addToLibrary(root, { kind: 'reference', team: 20001, club: 'Nile City', slot: 'home' }, null, readFileSync(path.join(LIBRARY, 'clubs', CLUB, 'home.jpg')))).toMatchObject({
      place: 'clubs/20001 Nile City/home.jpg', width: 40, height: 60, warnings: [],
    });
    await expect(addToLibrary(root, { kind: 'maker', name: 'Box' }, null, solidPng(200, 120))).rejects.toMatchObject({
      status: 422, message: expect.stringContaining("The maker's logo has no see-through background"),
    });
    expect(existsSync(path.join(root, 'makers', 'Box.png'))).toBe(false);
    // A sponsor's logo with no see-through background is painted as a box: it goes in, and that is said.
    const box = await addToLibrary(root, { kind: 'sponsor', name: 'Box' }, null, solidPng(200, 120));
    expect(box).toMatchObject({ place: 'sponsors/Box.png', width: 200, height: 120 });
    expect(box.warnings).toEqual(["The sponsor's logo has no see-through background, so it is painted as a box with its background in it. A PNG with a transparent background shows the logo alone."]);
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
    expect(report).toContain(`Painted 4 kits of 2 teams into ${path.join(folder, KITS_DIR)} (76 files).`);
    expect(readdirSync(folder).sort()).toEqual([KITS_DIR, KITS_FILE]);
    expect(readdirSync(path.join(folder, KITS_DIR)).sort()).toEqual(['canal town_20002', 'nile city_20000']);
    const team = path.join(folder, KITS_DIR, 'nile city_20000');
    expect(readdirSync(team).sort()).toEqual(['away_1_0', 'home_0_0', 'j0_20000_0.png', 'j1_20000_0.png']);
    expect(readdirSync(path.join(team, 'home_0_0', 'jersey'))).toHaveLength(18);
    expect(readdirSync(path.join(team, 'away_1_0', 'jersey'))).toContain('jersey_20000_1_0_color.png');
    // The seam map is the sample's own, byte for byte; the crest is the club's, not the sample's.
    expect(readFileSync(path.join(team, 'home_0_0', 'jersey', 'jersey_20000_0_0_normal.png')).equals(readFileSync(path.join(SAMPLE, `jersey_${sampleTeam}_${sampleSlot}_${sampleYear}_normal.png`)))).toBe(true);
    expect(readFileSync(path.join(team, 'home_0_0', 'jersey', 'crest_20000_0_0_color.png')).equals(readFileSync(path.join(SAMPLE, `crest_${sampleTeam}_${sampleSlot}_${sampleYear}_color.png`)))).toBe(false);

    // A second time nothing is painted over, and the tool's own words say why.
    const painted = statSync(path.join(team, 'home_0_0', 'jersey', 'jersey_20000_0_0_color.png')).mtimeMs;
    await expect(paintExport('compforge-20261206-120000', EXPORTS, REFERENCE)).rejects.toThrow(/Nile City \(home\) is painted already: .+ Nothing is written over; say --again to paint the kits again\./);
    expect(statSync(path.join(team, 'home_0_0', 'jersey', 'jersey_20000_0_0_color.png')).mtimeMs).toBe(painted);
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
