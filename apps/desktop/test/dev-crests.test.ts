/**
 * The dev server's way from a club's crest in the world database to its folder of the kit
 * library (dev/world-data.ts; KITS.md): the crests are listed and shown without writing a thing,
 * and a crest is put into the library as crest.png only on Samer's click, a crest.png of another
 * picture only on his second. A crest with no see-through background goes in with the white around it
 * cleared by the kit maker (Samer, 9 Dec 2026: "Clear the background").
 *
 * The world databases are made from the scraper's own schema file, and the "pictures" are a few
 * made-up bytes: the dev server copies them and compares them, and never looks into them. Clearing is
 * a stand-in there; the last part runs the kit maker itself on a picture drawn for it.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { WorldData } from '@compforge/engine';
import { readCrest } from '@compforge/engine/node';
import { clearWithKitMaker, crestPictureAnswer, crestsAnswer, parseCrestAsk, putCrest, useCrest, type ClearCrest, type CrestAsk } from '../dev/world-data.ts';
import { writeWorld } from '../../../packages/engine/test/worlddb-helpers.ts';
import { club, competition, country, season } from './world-helpers.ts';

const scratch = mkdtempSync(path.join(os.tmpdir(), 'compforge-dev-crests-'));
let made = 0;

const PICTURE = Buffer.from('a made-up crest');
const OTHER = Buffer.from('another made-up crest');
const CLEARED = Buffer.from('a made-up crest with its white cleared');
/** Stand-ins for the kit maker's `clear`: one that clears the white, one that refuses as it does when the edge is not one colour. */
const clears: ClearCrest = async () => ({ bytes: CLEARED, color: '#ffffff', share: 0.61, warnings: [] });
const refuses: ClearCrest = async () => ({ refused: 'The crest has no see-through background, and its background is not one plain colour: 80% of its edge is near #ffffff (it takes 97%).' });
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/**
 * A world database of three clubs: Harbour City has a crest the kit maker takes, Mill Town one it
 * would refuse, and Northgate United none. And an empty kit library next to it.
 */
function setUp(): { file: string; library: string } {
  const dir = path.join(scratch, `case-${++made}`);
  mkdirSync(path.join(dir, 'crests'), { recursive: true });
  const file = path.join(dir, 'world.db');
  const world: WorldData = {
    countries: [country('ZZ', 'Testland')],
    clubs: [club('harbour', 'Harbour City', 'ZZ'), club('mill', 'Mill Town', 'ZZ'), club('north', 'Northgate United', 'ZZ')],
    competitions: [competition('ZZ1', 'Testland First Division', 'ZZ', [season(2026, ['harbour', 'mill', 'north'])])],
  };
  writeWorld(file, world);
  const db = new DatabaseSync(file);
  const add = db.prepare(`INSERT INTO club_assets (club_id, crest_png, source, approved, file_page, width, height, see_through, sha256, fetched, note)
    VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`);
  const keep = (id: string, bytes: Buffer): string => {
    const name = `crests/test_${id}-${sha(bytes).slice(0, 12)}.png`;
    writeFileSync(path.join(dir, ...name.split('/')), bytes);
    return name;
  };
  add.run('test:harbour', keep('harbour', PICTURE), 'https://upload.wikimedia.org/wikipedia/en/a/ab/Harbour.png', 'https://en.wikipedia.org/wiki/File:Harbour.png', 316, 316, 1, sha(PICTURE), '2026-12-08T10:00:00Z', null);
  add.run('test:mill', keep('mill', OTHER), 'https://upload.wikimedia.org/wikipedia/en/c/cd/Mill.png', null, 316, 316, 0, sha(OTHER), '2026-12-08T10:00:03Z',
    'The kit maker would refuse it: it has no see-through background (every pixel of it is solid), so it would show as a square on the shirt.');
  add.run('test:north', null, 'https://en.wikipedia.org/wiki/Northgate_United', null, null, null, null, null, null, 'its Wikipedia page has no picture at the top of its infobox');
  db.close();
  const library = path.join(dir, 'library');
  return { file, library };
}

const HARBOUR = { club: 'test:harbour', team: 20001, name: 'Harbour City', replace: false };
const crestFile = (library: string, folder = '20001 Harbour City'): string => path.join(library, 'clubs', folder, 'crest.png');

describe('the crests of the world database on the dev server', () => {
  it('lists every club with its crest, and says why there are none', () => {
    const { file } = setUp();
    const answer = crestsAnswer(file);
    expect(answer.state).toBe('ready');
    if (answer.state !== 'ready') return;
    expect(answer.clubs.map((c) => [c.club, c.crest?.file === null ? 'none' : c.crest?.seeThrough])).toEqual([['test:harbour', true], ['test:mill', false], ['test:north', 'none']]);
    const missing = crestsAnswer(path.join(scratch, 'not-there.db'));
    expect(missing.state === 'none' && missing.message).toContain('is not there yet');
  });

  it('takes a club, the team id it was made as, and for a click its name and whether to replace', () => {
    expect(parseCrestAsk({ club: 'test:harbour', team: 20001 })).toEqual({ club: 'test:harbour', team: 20001, name: '20001', replace: false });
    expect(parseCrestAsk({ ...HARBOUR, replace: true })).toEqual({ ...HARBOUR, replace: true });
    for (const bad of [null, [], 'test:harbour', { team: 20001 }, { club: '', team: 20001 }, { club: 'test:harbour', team: -1 }, { club: 'test:harbour', team: 1.5 }, { ...HARBOUR, replace: 'yes' }, { ...HARBOUR, name: 7 }]) {
      expect(parseCrestAsk(bad), JSON.stringify(bad)).toHaveProperty('error');
    }
  });

  it('shows a crest and how the club\'s crest.png stands against it, and writes nothing', async () => {
    const { file, library } = setUp();
    const shown = await crestPictureAnswer(file, library, 'test:harbour', 20001, refuses);
    expect(shown).toEqual({ type: 'image/png', base64: PICTURE.toString('base64'), library: 'none' });
    mkdirSync(path.dirname(crestFile(library)), { recursive: true });
    writeFileSync(crestFile(library), OTHER);
    expect(await crestPictureAnswer(file, library, 'test:harbour', 20001, refuses)).toMatchObject({ library: 'other' });
    writeFileSync(crestFile(library), PICTURE);
    expect(await crestPictureAnswer(file, library, 'test:harbour', 20001, refuses)).toMatchObject({ library: 'same' });
    expect(readCrest(file, 'test:harbour')!.approved).toBe(false);
    // A club with no picture, and a picture that is not the one the database says it is.
    expect(await crestPictureAnswer(file, library, 'test:north', 20003, refuses)).toMatchObject({ status: 404 });
    writeFileSync(path.join(path.dirname(file), ...readCrest(file, 'test:mill')!.file!.split('/')), 'changed on disk');
    expect(await crestPictureAnswer(file, library, 'test:mill', 20002, clears)).toMatchObject({ status: 409 });
  });

  it('puts a crest into the club\'s folder on a click, makes the folder when it has none, and marks it as his', async () => {
    const { file, library } = setUp();
    const used = await useCrest(file, library, HARBOUR, refuses);
    expect(used).toMatchObject({ place: 'clubs/20001 Harbour City/crest.png', replaced: false, crest: { approved: true, sha256: sha(PICTURE) } });
    expect(readFileSync(crestFile(library)).equals(PICTURE)).toBe(true);
    expect(readCrest(file, 'test:harbour')!.approved).toBe(true);
    expect(existsSync(`${crestFile(library)}.part`)).toBe(false);
    // Again: the picture is there already, and nothing changes.
    expect(await useCrest(file, library, HARBOUR, refuses)).toMatchObject({ replaced: false });
    expect(await crestPictureAnswer(file, library, 'test:harbour', 20001, refuses)).toMatchObject({ library: 'same' });
  });

  it('replaces another crest.png only on the second click', async () => {
    const { file, library } = setUp();
    // The club's folder is found by its team id, whatever else its name says.
    mkdirSync(path.join(library, 'clubs', '20001 Harbour'), { recursive: true });
    writeFileSync(crestFile(library, '20001 Harbour'), OTHER);
    const first = await useCrest(file, library, HARBOUR, refuses);
    expect(first).toMatchObject({ status: 409 });
    expect('error' in first && first.error).toContain('Only a second click');
    expect(readFileSync(crestFile(library, '20001 Harbour')).equals(OTHER)).toBe(true);
    expect(readCrest(file, 'test:harbour')!.approved).toBe(false);
    const second = await useCrest(file, library, { ...HARBOUR, replace: true }, refuses);
    expect(second).toMatchObject({ place: 'clubs/20001 Harbour/crest.png', replaced: true });
    expect(readFileSync(crestFile(library, '20001 Harbour')).equals(PICTURE)).toBe(true);
    expect(existsSync(crestFile(library))).toBe(false);
  });

  it('never puts a crest the kit maker would refuse, or one that is not there, into the library', async () => {
    const { file, library } = setUp();
    const refused = await useCrest(file, library, { club: 'test:mill', team: 20002, name: 'Mill Town', replace: true }, refuses);
    expect(refused).toMatchObject({ status: 409 });
    expect('error' in refused && refused.error).toContain('its background is not one plain colour');
    expect(await useCrest(file, library, { club: 'test:north', team: 20003, name: 'Northgate United', replace: true }, clears)).toMatchObject({ status: 404 });
    expect(await useCrest(file, library, { club: 'test:nobody', team: 20004, name: 'Nobody', replace: true }, clears)).toMatchObject({ status: 404 });
    expect(existsSync(path.join(library, 'clubs', '20002 Mill Town', 'crest.png'))).toBe(false);
    expect(existsSync(path.join(library, 'clubs', '20003 Northgate United', 'crest.png'))).toBe(false);
  });

  it('shows a crest on white with its white cleared, and puts that in on the click (Samer, 9 Dec 2026)', async () => {
    const { file, library } = setUp();
    // Mill Town's crest has no see-through background: the screen is shown what would go in, and what was cleared.
    const shown = await crestPictureAnswer(file, library, 'test:mill', 20002, clears);
    expect(shown).toEqual({ type: 'image/png', base64: CLEARED.toString('base64'), library: 'none', cleared: { color: '#ffffff', share: 0.61, warnings: [] } });
    // Where it cannot be cleared, the picture as it is and the kit maker's words why.
    const not = await crestPictureAnswer(file, library, 'test:mill', 20002, refuses);
    expect(not).toMatchObject({ base64: OTHER.toString('base64'), refused: expect.stringContaining('not one plain colour') });
    // A crest with a see-through background is never cleared.
    expect(await crestPictureAnswer(file, library, 'test:harbour', 20001, async () => { throw new Error('cleared'); })).toMatchObject({ base64: PICTURE.toString('base64') });

    const used = await useCrest(file, library, { club: 'test:mill', team: 20002, name: 'Mill Town', replace: false }, clears);
    expect(used).toMatchObject({ place: 'clubs/20002 Mill Town/crest.png', replaced: false, crest: { approved: true, sha256: sha(OTHER) } });
    expect(readFileSync(path.join(library, 'clubs', '20002 Mill Town', 'crest.png')).equals(CLEARED)).toBe(true);
    expect(await crestPictureAnswer(file, library, 'test:mill', 20002, clears)).toMatchObject({ library: 'same' });
  });
});

describe('the button that puts every team\'s crest in, team by team (Samer, 10 Dec 2026)', () => {
  const MILL: CrestAsk = { club: 'test:mill', team: 20002, name: 'Mill Town', replace: false };
  const millCrest = (library: string): string => path.join(library, 'clubs', '20002 Mill Town', 'crest.png');
  const SAID = 'The crest: some white inside it went see-through too, about 13% of the picture in one patch, because a gap in its outline joins it to the white around it. Look at it before it goes in.';
  /** The kit maker clears the white, and says to look at it. */
  const warns: ClearCrest = async () => ({ bytes: CLEARED, color: '#ffffff', share: 0.61, warnings: [SAID] });

  it('takes "look" besides "replace", and nothing else', () => {
    expect(parseCrestAsk({ ...HARBOUR, look: true })).toEqual({ ...HARBOUR, look: true });
    expect(parseCrestAsk({ ...HARBOUR, look: false })).toEqual(HARBOUR);
    expect(parseCrestAsk({ ...HARBOUR, look: 'yes' })).toHaveProperty('error');
  });

  it('answers with what came of a team, and a team it passes over is an answer and no error', async () => {
    const { file, library } = setUp();
    expect(await putCrest(file, library, HARBOUR, refuses)).toMatchObject({
      outcome: 'in', place: 'clubs/20001 Harbour City/crest.png', replaced: false, cleared: false, crest: { approved: true, sha256: sha(PICTURE) },
    });
    expect(readFileSync(crestFile(library)).equals(PICTURE)).toBe(true);
    // Asked again, it is its crest.png already.
    expect(await putCrest(file, library, HARBOUR, refuses)).toMatchObject({ outcome: 'same', place: 'clubs/20001 Harbour City/crest.png', crest: { approved: true } });
    // None on its page, none read, refused by the kit maker: said, with nothing written.
    expect(await putCrest(file, library, { club: 'test:north', team: 20003, name: 'Northgate United', replace: false }, clears)).toEqual({
      outcome: 'none', why: 'its Wikipedia page has no picture at the top of its infobox',
    });
    expect(await putCrest(file, library, { club: 'test:nobody', team: 20004, name: 'Nobody', replace: false }, clears)).toEqual({
      outcome: 'none', why: 'no crest has been read for it from Wikipedia yet',
    });
    expect(await putCrest(file, library, MILL, refuses)).toEqual({ outcome: 'refused', why: expect.stringContaining('its background is not one plain colour') });
    expect(existsSync(millCrest(library))).toBe(false);
    expect(existsSync(path.join(library, 'clubs', '20003 Northgate United', 'crest.png'))).toBe(false);
  });

  it('puts a crest to look at in only with "look", and shows it cleared until then', async () => {
    const { file, library } = setUp();
    expect(await putCrest(file, library, MILL, warns)).toEqual({ outcome: 'look', warnings: [SAID], picture: CLEARED.toString('base64') });
    expect(existsSync(millCrest(library))).toBe(false);
    expect(readCrest(file, 'test:mill')!.approved).toBe(false);
    expect(await putCrest(file, library, { ...MILL, look: true }, warns)).toMatchObject({ outcome: 'in', cleared: true, replaced: false, crest: { approved: true } });
    expect(readFileSync(millCrest(library)).equals(CLEARED)).toBe(true);
    // Once it is in, it is its crest.png, looked at or not.
    expect(await putCrest(file, library, MILL, warns)).toMatchObject({ outcome: 'same' });
  });

  it('never writes over another crest.png without "replace", and asks about that before a crest to look at', async () => {
    const { file, library } = setUp();
    mkdirSync(path.dirname(crestFile(library)), { recursive: true });
    writeFileSync(crestFile(library), OTHER);
    expect(await putCrest(file, library, HARBOUR, refuses)).toEqual({ outcome: 'other', place: 'clubs/20001 Harbour City/crest.png' });
    expect(readFileSync(crestFile(library)).equals(OTHER)).toBe(true);
    expect(readCrest(file, 'test:harbour')!.approved).toBe(false);
    expect(await putCrest(file, library, { ...HARBOUR, replace: true }, refuses)).toMatchObject({ outcome: 'in', replaced: true });
    expect(readFileSync(crestFile(library)).equals(PICTURE)).toBe(true);
    // A crest to look at whose folder has another crest.png: "other" first; with "replace" alone it waits to be looked at.
    mkdirSync(path.dirname(millCrest(library)), { recursive: true });
    writeFileSync(millCrest(library), OTHER);
    expect(await putCrest(file, library, MILL, warns)).toMatchObject({ outcome: 'other' });
    expect(await putCrest(file, library, { ...MILL, look: true }, warns)).toMatchObject({ outcome: 'other' });
    expect(await putCrest(file, library, { ...MILL, replace: true }, warns)).toMatchObject({ outcome: 'look' });
    expect(readFileSync(millCrest(library)).equals(OTHER)).toBe(true);
    expect(await putCrest(file, library, { ...MILL, replace: true, look: true }, warns)).toMatchObject({ outcome: 'in', replaced: true, cleared: true });
    expect(readFileSync(millCrest(library)).equals(CLEARED)).toBe(true);
  });

  it('is what the click on one team does, with the same words where it refuses', async () => {
    const { file, library } = setUp();
    // The click is on a crest Samer has looked at: one the kit maker says to look at goes in.
    expect(await useCrest(file, library, MILL, warns)).toMatchObject({ place: 'clubs/20002 Mill Town/crest.png', replaced: false, crest: { approved: true } });
    expect(readFileSync(millCrest(library)).equals(CLEARED)).toBe(true);
  });
});

/** Two pictures drawn for the kit maker: a red disc on white, and one whose edge is half blue. Without Python and Pillow there are none. */
const drawnCrests = path.join(scratch, 'drawn');
const drawn = spawnSync('python', [
  '-c',
  [
    'import sys',
    'from pathlib import Path',
    'from PIL import Image, ImageDraw',
    'out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)',
    'disc = Image.new("RGB", (200, 200), (255, 255, 255)); ImageDraw.Draw(disc).ellipse((30, 30, 170, 170), fill=(200, 16, 32)); disc.save(out / "on-white.png")',
    'ImageDraw.Draw(disc).rectangle((0, 0, 99, 199), fill=(0, 60, 160)); disc.save(out / "mixed.png")',
  ].join('\n'),
  drawnCrests,
], { encoding: 'utf8' });

describe.skipIf(drawn.status !== 0)('the kit maker clearing a crest for the dev server', () => {
  it('clears the white around a badge into a PNG, and refuses an edge that is not one colour', async () => {
    const cleared = await clearWithKitMaker(path.join(drawnCrests, 'on-white.png'));
    expect('refused' in cleared).toBe(false);
    if ('refused' in cleared) return;
    expect(cleared.bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(cleared.color).toBe('#ffffff');
    expect(cleared.share).toBeGreaterThan(0.4);
    const mixed = await clearWithKitMaker(path.join(drawnCrests, 'mixed.png'));
    expect(mixed).toMatchObject({ refused: expect.stringContaining('its background is not one plain colour') });
  });
});
