/**
 * The dev server's side of the Import screen (dev/world-data.ts): it reads `data/world.db`,
 * looks every club up in the game, and writes one thing only: a decision, with what the
 * matcher found. Every world.db here is a new file in a temp folder.
 *
 * "Check for updates" is tried with a scraper that is made up here: no test starts the real
 * one, and none reaches the network.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { WorldData } from '@compforge/engine';
import { readWorld, WORLD_SCHEMA_VERSION } from '@compforge/engine/node';
import { decide, loadGame, parseDecision, refreshArgs, refresher, refreshPlan, snapshotAnswer, worldAnswer, worldFile, type RunScraper } from '../dev/world-data.ts';
import { tempDir, writeWorld } from '../../../packages/engine/test/worlddb-helpers.ts';
import { DB_DIR, REPO } from './helpers.ts';
import { club, competition, country, sampleWorld, season } from './world-helpers.ts';

const game = loadGame(DB_DIR);
const dir = tempDir();
const { nation, first, second } = sampleWorld();
let files = 0;

/** A country of the game with one of its clubs under its own name, a second team of it, and a club nobody knows. Nothing is looked up yet. */
function newWorld(): string {
  const world: WorldData = {
    countries: [country('AA', nation.name, { iso2: nation.iso2 })],
    clubs: [
      club('known', first.name, 'AA', { city: first.city, founded: first.founded }),
      club('second-team', `${first.name} II`, 'AA', { city: first.city, founded: first.founded }),
      club('made-up', 'Zzyzx Qwertyuiop', 'AA', { city: 'Xanadu', founded: 1901 }),
    ],
    competitions: [competition('L1', 'Top league', 'AA', [season(2026, ['known', 'second-team', 'made-up'])])],
  };
  const file = path.join(dir, `dev-${++files}.db`);
  writeWorld(file, world);
  return file;
}

const statusOf = (world: WorldData, id: string): unknown => world.clubs.find((c) => c.id === id)?.match?.status;

describe('the dev server and the world database', () => {
  it('reads data/world.db unless told otherwise', () => {
    const before = process.env.COMPFORGE_WORLD;
    try {
      delete process.env.COMPFORGE_WORLD;
      expect(worldFile()).toBe(path.join(REPO, 'data', 'world.db'));
      process.env.COMPFORGE_WORLD = path.join(dir, 'elsewhere.db');
      expect(worldFile()).toBe(path.join(dir, 'elsewhere.db'));
    } finally {
      if (before === undefined) delete process.env.COMPFORGE_WORLD;
      else process.env.COMPFORGE_WORLD = before;
    }
  });

  it('hands the world over with every club looked up, and writes nothing for that', () => {
    const file = newWorld();
    const answer = worldAnswer(file, game);
    if (answer.state !== 'ready') throw new Error(answer.message);
    expect(answer.file).toBe(file);
    expect(answer.world.countries[0]).toMatchObject({ id: 'AA', fcNationId: nation.nationId });
    expect(answer.world.clubs.find((c) => c.id === 'test:known')?.match).toMatchObject({ status: 'auto', teamId: first.teamId });
    expect(answer.world.clubs.find((c) => c.id === 'test:second-team')?.match).toMatchObject({ status: 'review', teamId: first.teamId });
    expect(statusOf(answer.world, 'test:made-up')).toBe('none');
    expect(answer.world.clubs.find((c) => c.id === 'test:second-team')?.candidates[0]).toMatchObject({ teamId: first.teamId });
    // Looking is free: the file is as the scraper left it.
    const onDisk = readWorld(file);
    expect(onDisk.clubs.every((c) => c.match === null && c.candidates.length === 0)).toBe(true);
    expect(onDisk.countries[0]?.fcNationId).toBe(null);
  });

  it('says what to do when there is no file, and why when the file is not one it can read', () => {
    const missing = worldAnswer(path.join(dir, 'nowhere.db'), game);
    expect(missing).toMatchObject({ state: 'none', file: path.join(dir, 'nowhere.db') });
    expect(missing.state === 'none' && missing.message).toContain('is not there yet. Fill it first: npm run scraper -- crawl EG (or npm run scraper -- load <bundle.json>)');

    const text = path.join(dir, 'notes.db');
    writeFileSync(text, 'this is not a database\n'.repeat(40));
    const notOne = worldAnswer(text, game);
    expect(notOne.state === 'none' && notOne.message).toContain('is not a world database');

    const older = newWorld();
    const db = new DatabaseSync(older);
    db.exec('PRAGMA user_version = 99');
    db.close();
    const other = worldAnswer(older, game);
    expect(other.state === 'none' && other.message).toContain(`is version 99 of the world database, and this CompForge reads version ${WORLD_SCHEMA_VERSION}`);
  });

  it('writes a decision, with what the matcher found, and takes it back', () => {
    const file = newWorld();
    const said = decide(file, game, 'test:made-up', second.teamId);
    if ('error' in said || said.state !== 'ready') throw new Error(JSON.stringify(said));
    expect(said.world.clubs.find((c) => c.id === 'test:made-up')?.match).toEqual({ status: 'confirmed', teamId: second.teamId, score: null, why: null });
    // The file now says the same as the answer: the decision and the matcher's run.
    const onDisk = readWorld(file);
    expect(onDisk).toEqual(said.world);
    expect(statusOf(onDisk, 'test:known')).toBe('auto');
    expect(statusOf(onDisk, 'test:second-team')).toBe('review');

    const no = decide(file, game, 'test:second-team', null);
    expect('error' in no ? null : no.state === 'ready' && statusOf(no.world, 'test:second-team')).toBe('rejected');
    // A reading afterwards keeps both decisions.
    const read = worldAnswer(file, game);
    expect(read.state === 'ready' && [statusOf(read.world, 'test:made-up'), statusOf(read.world, 'test:second-team')]).toEqual(['confirmed', 'rejected']);

    const back = decide(file, game, 'test:second-team', 'auto');
    expect('error' in back ? null : back.state === 'ready' && statusOf(back.world, 'test:second-team')).toBe('review');
  });

  it('turns away a team id the game does not have, and a club the file does not have', () => {
    const file = newWorld();
    expect(decide(file, game, 'test:made-up', 999_999_999)).toEqual({ error: 'the game has no club with team id 999999999' });
    expect(decide(file, game, 'test:nobody', null)).toEqual({ error: expect.stringContaining('no club test:nobody') });
    expect(decide(path.join(dir, 'nowhere.db'), game, 'test:known', null)).toEqual({ error: expect.stringContaining('is not there yet') });
    // Nothing was written by any of it.
    expect(readWorld(file).clubs.every((c) => c.match === null)).toBe(true);
  });

  it('takes a decision only in its one shape', () => {
    expect(parseDecision({ club: 'test:known', decision: 77 })).toEqual({ club: 'test:known', decision: 77 });
    expect(parseDecision({ club: 'test:known', decision: null })).toEqual({ club: 'test:known', decision: null });
    expect(parseDecision({ club: 'test:known', decision: 'auto' })).toEqual({ club: 'test:known', decision: 'auto' });
    for (const body of [null, 'x', [], {}, { club: 'a' }, { club: '', decision: null }, { club: 7, decision: null }, { club: 'x'.repeat(201), decision: null },
      { club: 'a', decision: 0 }, { club: 'a', decision: -3 }, { club: 'a', decision: 1.5 }, { club: 'a', decision: '77' }, { club: 'a', decision: 'none' }]) {
      expect(parseDecision(body), JSON.stringify(body)).toHaveProperty('error');
    }
  });
});

// ---------------------------------------------------------------------------
// the readings that are kept, and "Check for updates"
// ---------------------------------------------------------------------------

const EARLIER = '20261201T100000Z-aaaaaaaa';
const NEWEST = '20261207T100000Z-bbbbbbbb';

/** A world database in a folder of its own, so that the snapshots next to it are its own. */
function ownWorld(world: WorldData): string {
  const file = path.join(tempDir(), 'world.db');
  writeWorld(file, world);
  return file;
}

/** A snapshot file as the scraper keeps one: a world database that says in its meta table which snapshot it is. */
function keep(file: string, id: string, world: WorldData, taken: string): void {
  const kept = path.join(path.dirname(file), 'snapshots', `${id}.db`);
  mkdirSync(path.dirname(kept), { recursive: true });
  writeWorld(kept, world);
  const raw = new DatabaseSync(kept);
  const set = raw.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries({ snapshot: id, 'snapshot.taken': taken, 'snapshot.what': 'load a bundle', 'snapshot.digest': 'x' })) set.run(key, value);
  raw.close();
}

/** The world database says which snapshot it is equal to. */
function pointAt(file: string, id: string): void {
  const raw = new DatabaseSync(file);
  raw.prepare("INSERT INTO meta (key, value) VALUES ('snapshot', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(id);
  raw.close();
}

/** The world of the tests above as it was a reading earlier: one club had another name, and one was not there yet. */
function before(): WorldData {
  return {
    countries: [country('AA', nation.name, { iso2: nation.iso2 })],
    clubs: [
      club('known', first.name, 'AA', { city: first.city, founded: first.founded }),
      club('made-up', 'Zzyzx Qwerty', 'AA', { city: 'Xanadu', founded: 1901 }),
      club('gone-since', second.name, 'AA', { city: second.city, founded: second.founded }),
    ],
    competitions: [competition('L1', 'Top league', 'AA', [season(2025, ['known', 'made-up', 'gone-since'])])],
  };
}

function today(): WorldData {
  return {
    countries: [country('AA', nation.name, { iso2: nation.iso2 })],
    clubs: [
      club('known', first.name, 'AA', { city: first.city, founded: first.founded }),
      club('made-up', 'Zzyzx Qwertyuiop', 'AA', { city: 'Xanadu', founded: 1901 }),
    ],
    competitions: [competition('L1', 'Top league', 'AA', [season(2026, ['known', 'made-up'])])],
  };
}

describe('the dev server and the readings that are kept', () => {
  it('hands the kept snapshots over with the world, and says which one the file is equal to', () => {
    const file = ownWorld(today());
    const none = worldAnswer(file, game);
    expect(none.state === 'ready' && none.snapshots).toEqual({ current: null, kept: [] });

    keep(file, EARLIER, before(), '2026-12-01T10:00:00Z');
    keep(file, NEWEST, today(), '2026-12-07T10:00:00Z');
    pointAt(file, NEWEST);
    const answer = worldAnswer(file, game);
    expect(answer.state === 'ready' && answer.snapshots).toEqual({
      current: NEWEST,
      kept: [{ id: EARLIER, taken: '2026-12-01T10:00:00Z', what: 'load a bundle' }, { id: NEWEST, taken: '2026-12-07T10:00:00Z', what: 'load a bundle' }],
    });
    // A decision is answered with them too, so the screen does not lose them.
    const said = decide(file, game, 'test:made-up', null);
    expect('error' in said ? null : said.state === 'ready' && said.snapshots?.current).toBe(NEWEST);
  });

  it('reads the world as a snapshot has it, with what is known about its clubs today laid over it', () => {
    const file = ownWorld(today());
    keep(file, EARLIER, before(), '2026-12-01T10:00:00Z');
    // Samer has said since that the made-up club is not in the game.
    decide(file, game, 'test:made-up', null);

    const answer = snapshotAnswer(file, game, EARLIER);
    if ('error' in answer) throw new Error(answer.error);
    const { world } = answer;
    // The real world is the snapshot's: the old name, the old season, the club that is gone since.
    expect(world.clubs.map((c) => c.name).sort()).toEqual([first.name, 'Zzyzx Qwerty', second.name].sort());
    expect(world.competitions[0]!.seasons.map((s) => s.season)).toEqual([2025]);
    // What is decided about a club is today's, under whatever name the club had then.
    expect(world.clubs.find((c) => c.id === 'test:made-up')?.match).toEqual({ status: 'rejected', teamId: null, score: null, why: null });
    expect(world.clubs.find((c) => c.id === 'test:known')?.match).toMatchObject({ status: 'auto', teamId: first.teamId });
    // A club the file no longer has is looked up as the matcher finds it: nothing is decided about it any more.
    expect(world.clubs.find((c) => c.id === 'test:gone-since')?.match).toMatchObject({ status: 'auto', teamId: second.teamId });
    expect(world.countries[0]).toMatchObject({ id: 'AA', fcNationId: nation.nationId });
    // Reading a snapshot writes nothing: neither into it nor into the file.
    expect(readWorld(path.join(path.dirname(file), 'snapshots', `${EARLIER}.db`)).clubs.every((c) => c.match === null)).toBe(true);
    expect(readWorld(file).clubs.map((c) => c.name).sort()).toEqual([first.name, 'Zzyzx Qwertyuiop'].sort());
  });

  it('says why when a snapshot cannot be read, and makes a path out of nothing but a snapshot id', () => {
    const file = ownWorld(today());
    expect(snapshotAnswer(file, game, NEWEST)).toEqual({ error: expect.stringContaining(`Snapshot ${NEWEST} is not there any more`) });
    for (const bad of ['', '..', '../world', `${NEWEST}.db`, 'world']) {
      expect(snapshotAnswer(file, game, bad), bad).toEqual({ error: `"${bad}" is not the id of a snapshot` });
    }
    keep(file, EARLIER, before(), '2026-12-01T10:00:00Z');
    expect(snapshotAnswer(path.join(path.dirname(file), 'nowhere.db'), game, EARLIER)).toEqual({ error: expect.stringContaining('is not there yet') });
  });
});

describe('"Check for updates" on the dev server', () => {
  /** A world of three countries, and a folder of seeds that names two of them. */
  function seeded(): { file: string; seeds: string } {
    const world = today();
    const file = ownWorld({ ...world, countries: [...world.countries, country('EG', 'Egypt'), country('GB-ENG', 'England')] });
    const seeds = path.join(path.dirname(file), 'seeds');
    mkdirSync(seeds);
    for (const id of ['EG', 'GB-ENG', 'FR']) writeFileSync(path.join(seeds, `${id}.json`), '{}');
    return { file, seeds };
  }
  const clock = (): (() => Date) => {
    let n = 0;
    return () => new Date(Date.UTC(2026, 11, 7, 10, n++));
  };
  /** A scraper that says its lines and ends when the test lets it. */
  function fake(lines: readonly string[], code = 0): { run: RunScraper; calls: string[][]; end: () => void } {
    const calls: string[][] = [];
    let end = (): void => {};
    const run: RunScraper = (args, onLine) => new Promise((resolve) => {
      calls.push([...args]);
      for (const line of lines) onLine(line);
      end = () => resolve(code);
    });
    return { run, calls, end: () => end() };
  }

  it('plans a reading: the countries of the file that have a seed, and the ones that have none', () => {
    const { file, seeds } = seeded();
    // FR has a seed and is not in the file: it is not read. AA is in the file and has no seed: it stays as it is.
    expect(refreshPlan(file, seeds)).toEqual({ countries: ['EG', 'GB-ENG'], without: ['AA'] });
    expect(refreshPlan(path.join(path.dirname(file), 'nowhere.db'), seeds)).toEqual({ error: expect.stringContaining('is not there yet') });
    // The seeds that come with the scraper name Egypt.
    expect(refreshPlan(file)).toEqual({ countries: ['EG'], without: ['AA', 'GB-ENG'] });
  });

  it('never makes a file name out of anything but a country code', () => {
    const world = today();
    const file = ownWorld({ ...world, countries: [...world.countries, country('../EG', 'Elsewhere', { iso2: 'EG' }), country('eg', 'Lower case', { iso2: 'EG' })] });
    const seeds = path.join(path.dirname(file), 'seeds', 'inner');
    mkdirSync(seeds, { recursive: true });
    writeFileSync(path.join(path.dirname(seeds), 'EG.json'), '{}');
    writeFileSync(path.join(seeds, 'eg.json'), '{}');
    expect(refreshPlan(file, seeds)).toEqual({ countries: [], without: ['../EG', 'AA', 'eg'] });
  });

  it('asks the scraper for the file and the countries, with every page asked for again', () => {
    const args = refreshArgs('C:\\data\\world.db', ['EG', 'GB-ENG'], false);
    expect(args.slice(1)).toEqual(['--db', 'C:\\data\\world.db', 'crawl', 'EG', 'GB-ENG', '--refresh']);
    expect(args[0]).toBe(path.join(REPO, 'tools', 'scraper', 'world.py'));
    // The switch for trying the button: the pages on disk, and nothing from the network.
    expect(refreshArgs('world.db', ['EG'], true).slice(-2)).toEqual(['EG', '--offline']);
  });

  it('says before any reading which countries one would read', () => {
    const { file, seeds } = seeded();
    const reading = refresher(() => file, fake([]).run, { seeds });
    expect(reading.state()).toEqual({ step: 'idle', countries: ['EG', 'GB-ENG'], without: ['AA'], lines: [], started: null, ended: null, message: null });
    // Without a file there is nothing to name, and nothing fails.
    const nowhere = refresher(() => path.join(path.dirname(file), 'nowhere.db'), fake([]).run, { seeds });
    expect(nowhere.state()).toEqual({ step: 'idle', countries: [], without: [], lines: [], started: null, ended: null, message: null });
    expect(refresher(() => file, fake([]).run, { seeds, offline: true }).state()).toMatchObject({ step: 'idle', offline: true });
  });

  it('follows a reading from the press of the button to its end', async () => {
    const { file, seeds } = seeded();
    const scraper = fake(['EG: reading the league', 'Snapshot 20261207T101500Z-cccccccc: the database as it is now (C:\\somewhere\\data\\snapshots)']);
    const reading = refresher(() => file, scraper.run, { seeds, now: clock(), offline: false });

    const started = reading.start();
    expect(started).toEqual({
      step: 'running', countries: ['EG', 'GB-ENG'], without: ['AA'], started: '2026-12-07T10:00:00.000Z', ended: null, message: null,
      lines: ['EG: reading the league', 'Snapshot 20261207T101500Z-cccccccc: the database as it is now (C:\\somewhere\\data\\snapshots)'],
    });
    expect(scraper.calls).toEqual([[path.join(REPO, 'tools', 'scraper', 'world.py'), '--db', file, 'crawl', 'EG', 'GB-ENG', '--refresh']]);
    expect(reading.state().step).toBe('running');

    scraper.end();
    await reading.settled();
    expect(reading.state()).toEqual({ ...started, step: 'done', ended: '2026-12-07T10:01:00.000Z' });
    // The state is kept: a page that is opened again still says how the last reading went.
    expect(reading.state().step).toBe('done');
  });

  it('runs one reading at a time, and can be pressed again when one has ended', async () => {
    const { file, seeds } = seeded();
    const scraper = fake(['a line']);
    const reading = refresher(() => file, scraper.run, { seeds, now: clock() });
    const first = reading.start();
    expect(reading.start().started).toBe(first.started);
    expect(scraper.calls).toHaveLength(1);
    scraper.end();
    await reading.settled();
    expect(reading.start().step).toBe('running');
    expect(scraper.calls).toHaveLength(2);
    scraper.end();
    await reading.settled();
  });

  it('says why a reading stopped: in the scraper\'s own words, or by its exit code', async () => {
    const { file, seeds } = seeded();
    const refused = fake(['EG: a page was refused (403)', 'The crawl stopped, and nothing was loaded.'], 3);
    const one = refresher(() => file, refused.run, { seeds, now: clock() });
    one.start();
    refused.end();
    await one.settled();
    expect(one.state()).toMatchObject({
      step: 'failed', message: 'The crawl stopped, and nothing was loaded.', ended: '2026-12-07T10:01:00.000Z',
      lines: ['EG: a page was refused (403)', 'The crawl stopped, and nothing was loaded.'],
    });

    const silent = fake([], 3);
    const two = refresher(() => file, silent.run, { seeds });
    two.start();
    silent.end();
    await two.settled();
    expect(two.state()).toMatchObject({ step: 'failed', message: 'The crawl stopped, and nothing was loaded. What it had read is kept, so the next reading goes on from there.' });

    const odd = fake(['Traceback'], 1);
    const three = refresher(() => file, odd.run, { seeds });
    three.start();
    odd.end();
    await three.settled();
    expect(three.state()).toMatchObject({ step: 'failed', message: 'The scraper ended with code 1, and nothing was loaded.', lines: ['Traceback'] });

    // A scraper that cannot be started at all: Python is not there.
    const four = refresher(() => file, () => Promise.reject(new Error('The scraper is a Python tool, and "python" was not found.')), { seeds });
    four.start();
    await four.settled();
    expect(four.state()).toMatchObject({ step: 'failed', message: 'The scraper is a Python tool, and "python" was not found.' });
  });

  it('starts nothing when no country has a seed, or when there is no file', () => {
    const file = ownWorld(today());
    const scraper = fake([]);
    const seeds = path.join(path.dirname(file), 'no-seeds');
    const reading = refresher(() => file, scraper.run, { seeds, now: clock() });
    expect(reading.start()).toMatchObject({
      step: 'failed', countries: [], without: ['AA'],
      message: 'The scraper has no seed for any country of the world database, so there is nothing it can read again. '
        + 'A country that came in as a bundle written by hand is brought up to date by loading a newer bundle: npm run scraper -- load <bundle.json>',
    });
    const nowhere = refresher(() => path.join(path.dirname(file), 'nowhere.db'), scraper.run, { seeds });
    expect(nowhere.start()).toMatchObject({ step: 'failed', message: expect.stringContaining('is not there yet') });
    expect(scraper.calls).toEqual([]);
  });

  it('keeps the newest lines of a scraper that says many', async () => {
    const { file, seeds } = seeded();
    const many = Array.from({ length: 55 }, (_, i) => `page ${i + 1}`);
    const scraper = fake(many);
    const reading = refresher(() => file, scraper.run, { seeds });
    expect(reading.start().lines).toEqual(many.slice(-40));
    scraper.end();
    await reading.settled();
    expect(reading.state().lines).toEqual(many.slice(-40));
  });
});
