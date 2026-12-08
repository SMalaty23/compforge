/**
 * The dev server's way from a club's crest in the world database to its folder of the kit
 * library (dev/world-data.ts; KITS.md): the crests are listed and shown without writing a thing,
 * and a crest is put into the library as crest.png only on Samer's click, a crest.png of another
 * picture only on his second.
 *
 * The world databases are made from the scraper's own schema file, and the "pictures" are a few
 * made-up bytes: the dev server copies them and compares them, and never looks into them.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { WorldData } from '@compforge/engine';
import { readCrest } from '@compforge/engine/node';
import { crestPictureAnswer, crestsAnswer, parseCrestAsk, useCrest } from '../dev/world-data.ts';
import { writeWorld } from '../../../packages/engine/test/worlddb-helpers.ts';
import { club, competition, country, season } from './world-helpers.ts';

const scratch = mkdtempSync(path.join(os.tmpdir(), 'compforge-dev-crests-'));
let made = 0;

const PICTURE = Buffer.from('a made-up crest');
const OTHER = Buffer.from('another made-up crest');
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

  it('shows a crest and how the club\'s crest.png stands against it, and writes nothing', () => {
    const { file, library } = setUp();
    const shown = crestPictureAnswer(file, library, 'test:harbour', 20001);
    expect(shown).toEqual({ type: 'image/png', base64: PICTURE.toString('base64'), library: 'none' });
    mkdirSync(path.dirname(crestFile(library)), { recursive: true });
    writeFileSync(crestFile(library), OTHER);
    expect(crestPictureAnswer(file, library, 'test:harbour', 20001)).toMatchObject({ library: 'other' });
    writeFileSync(crestFile(library), PICTURE);
    expect(crestPictureAnswer(file, library, 'test:harbour', 20001)).toMatchObject({ library: 'same' });
    expect(readCrest(file, 'test:harbour')!.approved).toBe(false);
    // A club with no picture, and a picture that is not the one the database says it is.
    expect(crestPictureAnswer(file, library, 'test:north', 20003)).toMatchObject({ status: 404 });
    writeFileSync(path.join(path.dirname(file), ...readCrest(file, 'test:mill')!.file!.split('/')), 'changed on disk');
    expect(crestPictureAnswer(file, library, 'test:mill', 20002)).toMatchObject({ status: 409 });
  });

  it('puts a crest into the club\'s folder on a click, makes the folder when it has none, and marks it as his', () => {
    const { file, library } = setUp();
    const used = useCrest(file, library, HARBOUR);
    expect(used).toMatchObject({ place: 'clubs/20001 Harbour City/crest.png', replaced: false, crest: { approved: true, sha256: sha(PICTURE) } });
    expect(readFileSync(crestFile(library)).equals(PICTURE)).toBe(true);
    expect(readCrest(file, 'test:harbour')!.approved).toBe(true);
    expect(existsSync(`${crestFile(library)}.part`)).toBe(false);
    // Again: the picture is there already, and nothing changes.
    expect(useCrest(file, library, HARBOUR)).toMatchObject({ replaced: false });
    expect(crestPictureAnswer(file, library, 'test:harbour', 20001)).toMatchObject({ library: 'same' });
  });

  it('replaces another crest.png only on the second click', () => {
    const { file, library } = setUp();
    // The club's folder is found by its team id, whatever else its name says.
    mkdirSync(path.join(library, 'clubs', '20001 Harbour'), { recursive: true });
    writeFileSync(crestFile(library, '20001 Harbour'), OTHER);
    const first = useCrest(file, library, HARBOUR);
    expect(first).toMatchObject({ status: 409 });
    expect('error' in first && first.error).toContain('Only a second click');
    expect(readFileSync(crestFile(library, '20001 Harbour')).equals(OTHER)).toBe(true);
    expect(readCrest(file, 'test:harbour')!.approved).toBe(false);
    const second = useCrest(file, library, { ...HARBOUR, replace: true });
    expect(second).toMatchObject({ place: 'clubs/20001 Harbour/crest.png', replaced: true });
    expect(readFileSync(crestFile(library, '20001 Harbour')).equals(PICTURE)).toBe(true);
    expect(existsSync(crestFile(library))).toBe(false);
  });

  it('never puts a crest the kit maker would refuse, or one that is not there, into the library', () => {
    const { file, library } = setUp();
    const refused = useCrest(file, library, { club: 'test:mill', team: 20002, name: 'Mill Town', replace: true });
    expect(refused).toMatchObject({ status: 409 });
    expect('error' in refused && refused.error).toContain('no see-through background');
    expect(useCrest(file, library, { club: 'test:north', team: 20003, name: 'Northgate United', replace: true })).toMatchObject({ status: 404 });
    expect(useCrest(file, library, { club: 'test:nobody', team: 20004, name: 'Nobody', replace: true })).toMatchObject({ status: 404 });
    expect(existsSync(path.join(library, 'clubs', '20002 Mill Town', 'crest.png'))).toBe(false);
    expect(existsSync(path.join(library, 'clubs', '20003 Northgate United', 'crest.png'))).toBe(false);
  });
});
