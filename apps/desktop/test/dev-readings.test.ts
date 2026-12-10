/**
 * The scraper's readings on the dev server (dev/readings.ts; Samer, 9 Dec 2026: the scraper is a part of CompForge,
 * on buttons). What each button would read, what a button may ask, the scraper's arguments, and one reading at a
 * time from the press of a button to its end, with how far it is, what it found, and a stop.
 *
 * Tried with a scraper that is made up here: no test starts the real one, and none reaches the network. Every
 * world.db is a new file in a temp folder.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WorldData } from '@compforge/engine';
import {
  ANOTHER_RUN, clearStaleLock, foundLine, keepBundle, NATIONAL_SEED, parseReadingAsk, progressLine, readingOffer, readings, readingSteps, refreshPlan, releaseLock, SCRAPER, StoppedError, TOOL_SEEDS,
  type RunScraper,
} from '../dev/readings.ts';
import { tempDir, writeWorld } from '../../../packages/engine/test/worlddb-helpers.ts';
import { REPO } from './helpers.ts';
import { club, competition, country, season } from './world-helpers.ts';

/** Three countries with a league each (AA has no seed, EG has the one that comes with the tools, ZZ one kept next to the file), and SN for its national team alone. */
function world(): WorldData {
  return {
    countries: [country('AA', 'Aland'), country('EG', 'Egypt', { confederation: 'CAF' }), country('ZZ', 'Testland'), country('SN', 'Senegal')],
    clubs: [club('a1', 'Alpha', 'AA'), club('e1', 'Nile', 'EG'), club('e2', 'Delta', 'EG'), club('e3', 'Gone', 'EG'), club('z1', 'Zed', 'ZZ')],
    competitions: [
      competition('LA', 'Aland League', 'AA', [season(2026, ['a1'])]),
      competition('LE', 'Egyptian League', 'EG', [season(2026, ['e1', 'e2']), season(2025, ['e1', 'e3'])]),
      competition('LZ', 'Testland League', 'ZZ', [season(2026, ['z1'])]),
    ],
  };
}

/** The world database in a folder of its own, a seed of ZZ kept next to it, and a seed of national teams of its own. */
function setUp(): { file: string; national: string } {
  const dir = tempDir();
  const file = path.join(dir, 'world.db');
  writeWorld(file, world());
  mkdirSync(path.join(dir, 'seeds'));
  writeFileSync(path.join(dir, 'seeds', 'ZZ.json'), JSON.stringify({ format: 'compforge-seed/1', source: 'wikipedia', country: { id: 'ZZ', name: 'Testland' }, leagues: [{ article: 'Testland League' }] }));
  // A file whose name is no country's code is not read. (Not "zz.json": on Windows that is ZZ.json itself.)
  writeFileSync(path.join(dir, 'seeds', 'Z1.json'), '{}');
  const national = path.join(dir, 'national.json');
  writeFileSync(national, JSON.stringify({
    format: 'compforge-national-seed/1', source: 'wikipedia',
    teams: [
      { country: 'SN', name: 'Senegal', confederation: 'CAF', article: 'Senegal national football team' },
      { country: 'SA', name: 'Saudi Arabia', confederation: 'AFC', article: 'Saudi Arabia national football team' },
      { country: 'EG', name: 'Egypt', confederation: 'CAF', article: 'Egypt national football team' },
    ],
  }));
  return { file, national };
}

const clock = (): (() => Date) => {
  let n = 0;
  return () => new Date(Date.UTC(2026, 11, 9, 10, n++));
};

/** A scraper that says its lines and ends when the test lets it, or when it is stopped. */
function fake(lines: readonly string[] = [], code = 0): { run: RunScraper; calls: string[][]; end: (code?: number) => void; say: (line: string) => void } {
  const calls: string[][] = [];
  let end = (_code?: number): void => {};
  let say = (_line: string): void => {};
  const run: RunScraper = (args, onLine, signal) => new Promise((resolve, reject) => {
    calls.push([...args]);
    for (const line of lines) onLine(line);
    say = onLine;
    end = (c) => resolve(c ?? code);
    signal?.addEventListener('abort', () => reject(new StoppedError('Stopped.')), { once: true });
  });
  return { run, calls, end: (c) => end(c), say: (line) => say(line) };
}

describe('what each button would read', () => {
  it('reads again only the countries of the file that have a league and a seed: next to the file first, then the tools\'', () => {
    const { file } = setUp();
    // SN is in the file for its national team alone: it has no league to read.
    expect(refreshPlan(file)).toEqual({ countries: ['EG', 'ZZ'], without: ['AA'] });
    expect(refreshPlan(path.join(path.dirname(file), 'nowhere.db'))).toEqual({ error: expect.stringContaining('is not there yet') });
  });

  it('offers every country the scraper knows, with its seed, the national teams and the crests of each country', () => {
    const { file, national } = setUp();
    const offer = readingOffer(file, { national, offline: false });
    expect(offer.update).toEqual({ countries: ['EG', 'ZZ'], without: ['AA'] });
    expect(offer.nationalTeams).toBe(3);
    expect(offer.offline).toBe(false);
    expect(offer.countries.map((c) => [c.id, c.name, c.confederation, c.seed, c.leagues])).toEqual([
      ['AA', 'Aland', null, null, []],
      ['EG', 'Egypt', 'CAF', 'tools', ['Egyptian Premier League']],
      ['SA', 'Saudi Arabia', 'AFC', null, []],
      ['SN', 'Senegal', 'CAF', null, []],
      ['ZZ', 'Testland', null, 'data', ['Testland League']],
    ]);
    // A crest reading looks at the clubs of each country's newest season: none has been looked for yet.
    expect(offer.crests).toEqual({ AA: { clubs: 1, looked: 0, found: 0 }, EG: { clubs: 2, looked: 0, found: 0 }, ZZ: { clubs: 1, looked: 0, found: 0 } });
    // With no file yet there is still every country of the seed of national teams to read.
    const none = readingOffer(path.join(path.dirname(file), 'nowhere.db'), { national });
    expect(none.countries.map((c) => c.id)).toEqual(['EG', 'SA', 'SN']);
    expect(none.update).toEqual({ countries: [], without: [] });
    expect(readingOffer(file, { national, offline: true }).offline).toBe(true);
    // The seed that comes with the tools knows the men's national teams of every nation with a code.
    expect(readingOffer(file).nationalTeams).toBe(212);
    expect(existsSync(NATIONAL_SEED)).toBe(true);
  });
});

describe('what a button may ask', () => {
  it('takes every kind of reading in its one shape', () => {
    expect(parseReadingAsk({ kind: 'update' })).toEqual({ kind: 'update' });
    expect(parseReadingAsk({ kind: 'find', country: 'SA' })).toEqual({ kind: 'find', country: 'SA' });
    expect(parseReadingAsk({ kind: 'country', country: 'SA', leagues: [{ article: ' Saudi Pro League ' }, { article: 'Saudi First Division League', tier: 2 }] }))
      .toEqual({ kind: 'country', country: 'SA', leagues: [{ article: 'Saudi Pro League' }, { article: 'Saudi First Division League', tier: 2 }], crests: true, again: false });
    expect(parseReadingAsk({ kind: 'country', country: 'EG', crests: false, again: true })).toEqual({ kind: 'country', country: 'EG', leagues: null, crests: false, again: true });
    expect(parseReadingAsk({ kind: 'crests', countries: ['EG', 'EG', 'GB-SCT'], again: true })).toEqual({ kind: 'crests', countries: ['EG', 'GB-SCT'], again: true });
    expect(parseReadingAsk({ kind: 'national', countries: 'all' })).toEqual({ kind: 'national', countries: 'all', again: false });
    expect(parseReadingAsk({ kind: 'national', countries: ['SN'], again: true })).toEqual({ kind: 'national', countries: ['SN'], again: true });
  });

  it('turns away anything else: a code that is no code, a league that is an address, a bundle without its file', () => {
    for (const body of [
      null, [], 'update', {}, { kind: 'show' }, { kind: 'find' }, { kind: 'find', country: 'sa' }, { kind: 'find', country: '../SA' },
      { kind: 'country', country: 'SA', leagues: [] }, { kind: 'country', country: 'SA', leagues: [{ article: 'https://en.wikipedia.org/wiki/X' }] },
      { kind: 'country', country: 'SA', leagues: [{ article: 'A|2' }] }, { kind: 'country', country: 'SA', leagues: [{ article: 'A', tier: 1.5 }] },
      { kind: 'country', country: 'SA', leagues: ['Saudi Pro League'] }, { kind: 'crests', countries: [] }, { kind: 'crests', countries: ['EG', 'x'] },
      { kind: 'national', countries: 'some' }, { kind: 'national', countries: 'all', again: 'yes' }, { kind: 'load', name: 'x.json' },
    ]) {
      expect(parseReadingAsk(body), JSON.stringify(body)).toHaveProperty('error');
    }
  });
});

describe('the scraper\'s arguments', () => {
  const name = (code: string): string => ({ EG: 'Egypt', SA: 'Saudi Arabia', SN: 'Senegal', ZZ: 'Testland' } as Record<string, string>)[code] ?? code;
  const base = (file: string): string[] => [SCRAPER, '--db', file, '--app'];

  it('names the file, the command and nothing but checked codes and titles', () => {
    const file = 'C:\\data\\world.db';
    expect(SCRAPER).toBe(path.join(REPO, 'tools', 'scraper', 'world.py'));
    expect(TOOL_SEEDS).toBe(path.join(REPO, 'tools', 'scraper', 'seeds'));
    expect(readingSteps({ kind: 'update' }, file, name, { offline: false, countries: ['EG', 'ZZ'] })).toEqual({
      what: 'Egypt and Testland again', countries: ['EG', 'ZZ'], steps: [{ stage: 'the leagues', unit: 'pages', args: [...base(file), 'crawl', 'EG', 'ZZ', '--refresh'] }],
    });
    const country = readingSteps({ kind: 'country', country: 'SA', leagues: [{ article: 'Saudi Pro League' }, { article: 'Saudi First Division League', tier: 2 }], crests: true, again: false }, file, name, { offline: false });
    expect(country.what).toBe('Saudi Arabia\'s leagues, then its clubs\' crests');
    expect(country.steps).toEqual([
      { stage: 'Saudi Arabia\'s leagues', unit: 'pages', args: [...base(file), 'crawl', 'SA', '--league', 'Saudi Pro League', '--league', 'Saudi First Division League|2'] },
      { stage: 'its clubs\' crests', unit: 'clubs', args: [...base(file), 'crests', 'SA'] },
    ]);
    // A country read again by its seed asks for every page again.
    expect(readingSteps({ kind: 'country', country: 'EG', leagues: null, crests: false, again: true }, file, name, { offline: false }).steps)
      .toEqual([{ stage: 'Egypt\'s leagues', unit: 'pages', args: [...base(file), 'crawl', 'EG', '--refresh'] }]);
    expect(readingSteps({ kind: 'find', country: 'SA' }, file, name, { offline: false })).toMatchObject({ what: 'Saudi Arabia\'s leagues on Wikipedia', steps: [{ args: [...base(file), 'find', 'SA'] }] });
    expect(readingSteps({ kind: 'crests', countries: ['EG'], again: true }, file, name, { offline: false })).toMatchObject({ what: 'the crests of Egypt\'s clubs again', steps: [{ unit: 'clubs', args: [...base(file), 'crests', 'EG', '--refresh'] }] });
    expect(readingSteps({ kind: 'national', countries: 'all', again: false }, file, name, { offline: false })).toMatchObject({ what: 'the men\'s national teams', countries: [], steps: [{ unit: 'teams', args: [...base(file), 'national', 'all'] }] });
    expect(readingSteps({ kind: 'national', countries: ['SN', 'EG'], again: true }, file, name, { offline: false }))
      .toMatchObject({ what: 'the national teams of Senegal and Egypt again', countries: ['SN', 'EG'], steps: [{ args: [...base(file), 'national', 'SN', 'EG', '--refresh'] }] });
    expect(readingSteps({ kind: 'load', name: 'two.json' }, file, name, { offline: false, bundle: 'C:\\data\\bundles\\loaded\\x.json' }).steps)
      .toEqual([{ stage: 'the bundle', unit: 'pages', args: [SCRAPER, '--db', file, 'load', 'C:\\data\\bundles\\loaded\\x.json'] }]);
  });

  it('asks the network for nothing with the switch for trying the buttons', () => {
    const file = 'world.db';
    expect(readingSteps({ kind: 'update' }, file, name, { offline: true, countries: ['EG'] }).steps[0]!.args.slice(-2)).toEqual(['EG', '--offline']);
    expect(readingSteps({ kind: 'national', countries: 'all', again: true }, file, name, { offline: true }).steps[0]!.args.slice(-2)).toEqual(['all', '--offline']);
    expect(readingSteps({ kind: 'country', country: 'SA', leagues: [{ article: 'X' }], crests: true, again: false }, file, name, { offline: true }).steps.map((s) => s.args.at(-1))).toEqual(['--offline', '--offline']);
  });

  it('reads the lines the scraper says for the app', () => {
    expect(progressLine('@progress 45 212 Senegal', 'teams')).toEqual({ done: 45, total: 212, item: 'Senegal', unit: 'teams' });
    expect(progressLine('@progress 3 0 2026–27 Egyptian Premier League', 'pages')).toEqual({ done: 3, total: null, item: '2026–27 Egyptian Premier League', unit: 'pages' });
    expect(progressLine('@progress 3 0', 'pages')).toEqual({ done: 3, total: null, item: null, unit: 'pages' });
    expect(progressLine('  read https://en.wikipedia.org/wiki/X', 'pages')).toBeNull();
    expect(foundLine('@found {"country":"SA","leagues":[]}')).toEqual({ country: 'SA', leagues: [] });
    expect(foundLine('@found {broken')).toBeNull();
    expect(foundLine('found something')).toBeNull();
  });
});

describe('one reading at a time', () => {
  it('follows a reading from the press of the button to its end: how far it is, and the scraper\'s lines', async () => {
    const { file, national } = setUp();
    const scraper = fake(['Egypt: reading Egyptian Premier League', '@progress 1 0 Egyptian Premier League']);
    const reading = readings(() => file, scraper.run, { national, now: clock(), offline: false });
    expect(reading.state()).toEqual({ kind: null, step: 'idle', what: '', countries: [], stage: null, progress: null, lines: [], started: null, ended: null, message: null });

    const started = reading.start({ kind: 'update' }, '#/import/EG');
    expect(started).toMatchObject({
      kind: 'update', step: 'running', what: 'Egypt and Testland again', countries: ['EG', 'ZZ'], stage: null, started: '2026-12-09T10:00:00.000Z', from: '#/import/EG',
      lines: ['Egypt: reading Egyptian Premier League'], progress: { done: 1, total: null, item: 'Egyptian Premier League', unit: 'pages' },
    });
    expect(scraper.calls).toEqual([[SCRAPER, '--db', file, '--app', 'crawl', 'EG', 'ZZ', '--refresh']]);
    scraper.say('@progress 2 0 2026–27 Egyptian Premier League');
    scraper.say('Snapshot 20261209T100500Z-cccccccc: the database as it is now');
    expect(reading.state()).toMatchObject({ step: 'running', progress: { done: 2 }, lines: ['Egypt: reading Egyptian Premier League', 'Snapshot 20261209T100500Z-cccccccc: the database as it is now'] });

    scraper.end();
    await reading.settled();
    expect(reading.state()).toMatchObject({ step: 'done', ended: '2026-12-09T10:01:00.000Z', message: null });
  });

  it('runs one reading at a time: another is turned away with a sentence until it has ended', async () => {
    const { file, national } = setUp();
    const scraper = fake();
    const reading = readings(() => file, scraper.run, { national, now: clock() });
    reading.start({ kind: 'national', countries: 'all', again: false });
    expect(reading.start({ kind: 'update' })).toEqual({ error: 'The scraper is reading the men\'s national teams. One reading runs at a time: wait for it to end, or stop it.', status: 409 });
    expect(scraper.calls).toHaveLength(1);
    scraper.end();
    await reading.settled();
    expect(reading.start({ kind: 'crests', countries: ['EG'], again: false })).toMatchObject({ kind: 'crests', step: 'running', what: 'the crests of Egypt\'s clubs' });
    expect(scraper.calls).toHaveLength(2);
    scraper.end();
    await reading.settled();
  });

  it('reads a country\'s leagues, then its crests, and says what it found', async () => {
    const { file, national } = setUp();
    const scraper = fake();
    const reading = readings(() => file, scraper.run, { national, now: clock() });
    const found = { country: 'SA', name: 'Saudi Arabia', confederation: 'AFC', list: 'List', section: 'Saudi Arabia', leagues: [], notes: [] };
    reading.start({ kind: 'find', country: 'SA' });
    scraper.say(`@found ${JSON.stringify(found)}`);
    scraper.end();
    await reading.settled();
    expect(reading.state()).toMatchObject({ kind: 'find', step: 'done', what: 'Saudi Arabia\'s leagues on Wikipedia', found, lines: [] });

    reading.start({ kind: 'country', country: 'SA', leagues: [{ article: 'Saudi Pro League' }], crests: true, again: false });
    expect(reading.state()).toMatchObject({ stage: 'Saudi Arabia\'s leagues' });
    scraper.end();
    // The second run starts once the first has ended.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reading.state()).toMatchObject({ step: 'running', stage: 'its clubs\' crests', progress: null });
    scraper.say('@progress 3 18 Al Hilal');
    expect(reading.state().progress).toEqual({ done: 3, total: 18, item: 'Al Hilal', unit: 'clubs' });
    scraper.end();
    await reading.settled();
    expect(reading.state()).toMatchObject({ step: 'done', stage: null });
    expect(scraper.calls.map((c) => c[4])).toEqual(['find', 'crawl', 'crests']);
  });

  it('stops at the first part that fails, and says what was read before it', async () => {
    const { file, national } = setUp();
    const scraper = fake();
    const reading = readings(() => file, scraper.run, { national, now: clock() });
    reading.start({ kind: 'country', country: 'SA', leagues: [{ article: 'Saudi Pro League' }], crests: true, again: false });
    scraper.say('Nothing was loaded. The seed names "Saudi Pro League" and the wiki has no such article.');
    scraper.end(2);
    await reading.settled();
    expect(reading.state()).toMatchObject({ step: 'failed', message: 'Nothing was loaded. The seed names "Saudi Pro League" and the wiki has no such article.' });
    expect(scraper.calls).toHaveLength(1);

    reading.start({ kind: 'country', country: 'SA', leagues: [{ article: 'Saudi Pro League' }], crests: true, again: false });
    scraper.end(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    scraper.end(3);
    await reading.settled();
    expect(reading.state()).toMatchObject({
      step: 'failed',
      message: 'The reading stopped, and nothing was loaded. What it had read is kept, so the next reading goes on from there. What was read before it is in the world database: Saudi Arabia\'s leagues.',
    });
  });

  it('is stopped on Samer\'s word, and says that nothing of that part was written', async () => {
    const { file, national } = setUp();
    const scraper = fake(['@progress 40 212 Ghana']);
    const reading = readings(() => file, scraper.run, { national, now: clock() });
    reading.start({ kind: 'national', countries: 'all', again: true });
    expect(reading.stop()).toMatchObject({ step: 'running' });
    await reading.settled();
    expect(reading.state()).toMatchObject({
      step: 'failed', stopped: true, progress: { done: 40, total: 212 },
      message: 'The pages read so far are kept on this PC, so the next reading goes on from there; nothing of this part was written into the world database.',
    });
    // Nothing runs, so a stop does nothing.
    expect(reading.stop()).toMatchObject({ step: 'failed' });
  });

  it('takes away the cache lock of a scraper it stopped, and one whose process is gone, and no other', () => {
    const file = path.join(tempDir(), 'world.db');
    const lock = path.join(path.dirname(file), 'cache', 'crawl.lock');
    mkdirSync(path.dirname(lock));
    const args = [SCRAPER, '--db', file, '--app', 'national', 'all'];
    // The lock of another process stays: a reading started on the command line, say.
    writeFileSync(lock, '4242 2026-12-09T10:00:00Z\n');
    expect(releaseLock(args, 77)).toBe(false);
    expect(existsSync(lock)).toBe(true);
    // The lock of the process that was stopped goes.
    expect(releaseLock(args, 4242)).toBe(true);
    expect(existsSync(lock)).toBe(false);
    expect(releaseLock(args, 4242)).toBe(false);
    // Before a reading: a lock whose process runs stays, and one whose process is gone goes.
    writeFileSync(lock, '4242 2026-12-09T10:00:00Z\n');
    expect(clearStaleLock(file, () => true)).toBe(false);
    expect(existsSync(lock)).toBe(true);
    expect(clearStaleLock(file, (pid) => pid !== 4242)).toBe(true);
    expect(existsSync(lock)).toBe(false);
    // This very process runs.
    writeFileSync(lock, `${process.pid} now\n`);
    expect(clearStaleLock(file)).toBe(false);
  });

  it('says why a reading could not be started, with no command to type', () => {
    const { file, national } = setUp();
    const scraper = fake();
    const nothing = path.join(tempDir(), 'world.db');
    writeWorld(nothing, { countries: [country('AA', 'Aland')], clubs: [], competitions: [competition('LA', 'Aland League', 'AA', [season(2026, [])])] });
    const empty = readings(() => nothing, scraper.run, { national });
    const refused = empty.start({ kind: 'update' });
    expect(refused).toEqual({ error: expect.stringContaining('Read a country on the Import screen first ("Read a country").'), status: 409 });
    expect(JSON.stringify(refused)).not.toContain('npm');
    const reading = readings(() => file, scraper.run, { national });
    expect(reading.start({ kind: 'country', country: 'SA', leagues: null, crests: true, again: false })).toEqual({ error: 'There is no seed of SA: find its leagues first, or give them.', status: 409 });
    expect(scraper.calls).toEqual([]);
  });

  it('says why a reading stopped: in the scraper\'s own words, by its exit code, or that Python is not there', async () => {
    const { file, national } = setUp();
    const silent = fake([], 1);
    const one = readings(() => file, silent.run, { national });
    one.start({ kind: 'national', countries: ['SN'], again: false });
    silent.end();
    await one.settled();
    expect(one.state()).toMatchObject({ step: 'failed', message: 'The scraper ended with code 1, and nothing was loaded.' });

    const two = readings(() => file, () => Promise.reject(new Error('The scraper is a Python tool, and "python" was not found.')), { national });
    two.start({ kind: 'update' });
    await two.settled();
    expect(two.state()).toMatchObject({ step: 'failed', message: 'The scraper is a Python tool, and "python" was not found.' });

    // Another run holds the cache: the screen says so, and not the scraper's own words, which say to delete a file.
    const busy = fake(['The crawl stopped, and nothing was loaded. C:\\data\\cache\\crawl.lock is there, so another crawl is running or one was stopped hard. One crawl at a time: delete the file if none is running.'], 3);
    const three = readings(() => file, busy.run, { national });
    three.start({ kind: 'update' });
    busy.end();
    await three.settled();
    expect(three.state()).toMatchObject({ step: 'failed', message: ANOTHER_RUN });
    expect(three.state().message).not.toContain('delete');
  });

  it('keeps the newest lines of a scraper that says many, and says when it reads the pages on this PC', async () => {
    const { file, national } = setUp();
    const many = Array.from({ length: 55 }, (_, i) => `page ${i + 1}`);
    const scraper = fake(many);
    const reading = readings(() => file, scraper.run, { national, offline: true });
    expect(reading.state()).toMatchObject({ step: 'idle', offline: true });
    expect(reading.start({ kind: 'update' })).toMatchObject({ lines: many.slice(-40), offline: true });
    expect(scraper.calls[0]!.at(-1)).toBe('--offline');
    scraper.end();
    await reading.settled();
  });
});

describe('a bundle written by hand', () => {
  it('is kept next to the world database under a name of its own, and never over another', () => {
    const file = path.join(tempDir(), 'world.db');
    const at = new Date(Date.UTC(2026, 11, 9, 10, 0, 0));
    const one = keepBundle(file, '../My Country!.json', new TextEncoder().encode('{"a":1}'), at);
    const two = keepBundle(file, '../My Country!.json', new TextEncoder().encode('{"a":2}'), at);
    expect(path.dirname(one)).toBe(path.join(path.dirname(file), 'bundles', 'loaded'));
    expect([path.basename(one), path.basename(two)]).toEqual(['20261209T100000Z-My-Country.json', '20261209T100000Z-My-Country-2.json']);
    expect(readFileSync(one, 'utf8')).toBe('{"a":1}');
    expect(readdirSync(path.dirname(one)).sort()).toEqual(['20261209T100000Z-My-Country-2.json', '20261209T100000Z-My-Country.json']);
  });
});
