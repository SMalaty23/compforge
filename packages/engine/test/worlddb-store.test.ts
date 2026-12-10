/**
 * world.db on disk: read as plain data, and written only where it is about the game.
 * Every database here is made from the scraper's own schema file (worlddb-helpers.ts).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { countMatches, fcIndex, mappedTeam, matchWorld, type MatchRun, type WorldData, type WorldPlayer } from '../src/index.ts';
import {
  approveCrest, approveNationalCrest, crestPath, decideClub, isSnapshotId, isWorldTable, matchWorldFile, readCrest, readCrestPicture, readCrests, readNationalCrest,
  readNationalCrests, readSnapshot, readWorld, saveMatches, snapshotFile, WORLD_SCHEMA_VERSION, WorldDbError, worldSnapshots,
} from '../src/node.ts';
import { club, competition, country, loadWorldDb, SCHEMA_FILE, season, tempDir, writeWorld } from './worlddb-helpers.ts';

const dir = tempDir();
let files = 0;
const newFile = (): string => path.join(dir, `world-${++files}.db`);

/** A made-up country with a league of two seasons and a cup. */
function testland(): WorldData {
  return {
    countries: [country('ZZ', 'Testland', { confederation: 'UEFA' })],
    clubs: [
      club('harbour', 'Harbour City', 'ZZ', { officialName: 'Harbour City Football Club', shortName: 'HAR', city: 'Port Vale Bay', stadium: 'Quay Road', capacity: 21000, founded: 1899, colors: ['#0a3d91', '#ffffff'], url: 'https://example.org/harbour' }),
      club('mill', 'Mill Town', 'ZZ', { colors: ['#aa1122'] }),
      club('north', 'Northgate United', 'ZZ'),
    ],
    competitions: [
      competition('ZZ1', 'Testland First Division', 'ZZ', [
        season(2026, ['harbour', 'mill']),
        season(2025, ['mill', 'harbour', 'north'], {
          finished: true, retrieved: '2026-12-03', format: { teams: 3, games: 2, relegation: 1, champion: true, somethingElse: 'kept' },
          tables: [{ stage: '', rows: [
            { position: 1, clubId: 'test:mill', played: 4, won: 3, drawn: 0, lost: 1, goalsFor: 7, goalsAgainst: 3, points: 9, note: 'Champions' },
            { position: 2, clubId: 'test:harbour', played: 4, won: 2, drawn: 0, lost: 2, goalsFor: 5, goalsAgainst: 5, points: 6, note: null },
            { position: 3, clubId: 'test:north', played: 4, won: 1, drawn: 0, lost: 3, goalsFor: 2, goalsAgainst: 6, points: 3, note: 'Relegated' },
          ] }],
        }),
      ]),
      competition('ZZC', 'Testland Cup', 'ZZ', [season(2026, ['north', 'harbour'])], { kind: 'cup', tier: null }),
    ],
  };
}

describe('world.db: reading', () => {
  it('gives back what the scraper wrote, newest season first', () => {
    const file = newFile();
    const world = testland();
    writeWorld(file, world);
    const read = readWorld(file);
    expect(read.countries).toEqual(world.countries);
    // Clubs come by name.
    expect(read.clubs).toEqual([...world.clubs].sort((a, b) => a.name.localeCompare(b.name)));
    // A country's leagues come first, then its cups.
    expect(read.competitions.map((c) => c.id)).toEqual(['test:ZZ1', 'test:ZZC']);
    expect(read.competitions).toEqual(world.competitions);
    expect(read.competitions[0]!.seasons.map((s) => s.season)).toEqual([2026, 2025]);
    expect(read.competitions[0]!.seasons[1]!.format).toEqual({ teams: 3, games: 2, relegation: 1, champion: true, somethingElse: 'kept' });
  });

  it('orders a country: men before women, leagues from the top down, then play-offs and cups', () => {
    const file = newFile();
    const world = testland();
    world.competitions.push(
      competition('ZZW', 'Testland Women', 'ZZ', [season(2026, ['mill'])], { women: true }),
      competition('ZZ2', 'Testland Second Division', 'ZZ', [season(2026, ['north'])], { tier: 2 }),
      competition('ZZS', 'Testland Super Cup', 'ZZ', [season(2026, ['mill', 'harbour'])], { kind: 'supercup', tier: null }),
      competition('ZZP', 'Testland Play-off', 'ZZ', [season(2026, ['north'])], { kind: 'playoff', tier: null }),
    );
    writeWorld(file, world);
    expect(readWorld(file).competitions.map((c) => c.id)).toEqual(['test:ZZ1', 'test:ZZ2', 'test:ZZP', 'test:ZZC', 'test:ZZS', 'test:ZZW']);
  });

  it('says so when the file is not there, is not a world database, or is from another version', () => {
    const missing = path.join(dir, 'nowhere.db');
    expect(() => readWorld(missing)).toThrow(WorldDbError);
    // What to press on CompForge's screens, not a command (Samer, 9 Dec 2026: the scraper is a part of CompForge).
    expect(() => readWorld(missing)).toThrow(/is not there yet: nothing has been read from the real world into it\. CompForge reads it on its screens/);
    expect(() => readWorld(missing)).not.toThrow(/npm run/);
    expect(existsSync(missing)).toBe(false);

    const text = path.join(dir, 'not-a-db.db');
    writeFileSync(text, 'this is not SQLite');
    expect(() => readWorld(text)).toThrow(WorldDbError);

    const newer = newFile();
    writeWorld(newer, testland());
    const raw = new DatabaseSync(newer);
    raw.exec(`PRAGMA user_version = ${WORLD_SCHEMA_VERSION + 1}`);
    raw.close();
    expect(() => readWorld(newer)).toThrow(`is version ${WORLD_SCHEMA_VERSION + 1} of the world database, and this CompForge reads version ${WORLD_SCHEMA_VERSION}`);
    expect(() => readWorld(newer)).not.toThrow(/brings it up to date/);
    expect(() => saveMatches(newer, { nations: [], clubs: [] })).toThrow(WorldDbError);

    // A file from before the squads: the scraper adds what is missing when it opens it, and the message says so.
    const older = newFile();
    writeWorld(older, testland());
    const old = new DatabaseSync(older);
    old.exec('DROP TABLE squad_players');
    old.exec('PRAGMA user_version = 1');
    old.close();
    expect(() => readWorld(older)).toThrow(WorldDbError);
    expect(() => readWorld(older)).toThrow(`is version 1 of the world database, and this CompForge reads version ${WORLD_SCHEMA_VERSION}. Any reading of the scraper brings it up to date first`);
  });

  it('reads who makes a kit and who is on the shirt: a name, nobody, or not said', () => {
    const file = newFile();
    const world = testland();
    Object.assign(world.clubs[0]!, { kitMaker: 'Anchor', sponsor: 'Bay Ferries' });
    // '' says there is nobody on the shirt; null says the source does not say.
    Object.assign(world.clubs[1]!, { kitMaker: 'Loomwear', sponsor: '' });
    writeWorld(file, world);
    const kit = new Map(readWorld(file).clubs.map((c) => [c.id, [c.kitMaker, c.sponsor]]));
    expect(kit.get('test:harbour')).toEqual(['Anchor', 'Bay Ferries']);
    expect(kit.get('test:mill')).toEqual(['Loomwear', '']);
    expect(kit.get('test:north')).toEqual([null, null]);
  });

  it('reads a file of version 2 as it is: it says nothing about kit makers and sponsors', () => {
    const file = newFile();
    writeWorld(file, testland());
    const raw = new DatabaseSync(file);
    raw.exec('ALTER TABLE clubs DROP COLUMN kit_maker');
    raw.exec('ALTER TABLE clubs DROP COLUMN sponsor');
    raw.exec('PRAGMA user_version = 2');
    raw.close();
    const read = readWorld(file);
    expect(read.clubs.map((c) => [c.name, c.kitMaker, c.sponsor])).toEqual([['Harbour City', null, null], ['Mill Town', null, null], ['Northgate United', null, null]]);
    expect(read.competitions).toEqual(testland().competitions);
    // What is about the game is written into it like into any other, and it stays version 2.
    decideClub(file, 'test:north', null);
    expect(readWorld(file).clubs.find((c) => c.id === 'test:north')!.match).toMatchObject({ status: 'rejected' });
    const again = new DatabaseSync(file);
    expect((again.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(2);
    again.close();
  });

  it('gives a club its squad in the order the source lists it', () => {
    const file = newFile();
    const world = testland();
    const squad: WorldPlayer[] = [
      { name: 'Adam Keeper', number: 1, position: 'GK', nation: 'TLD', sourceId: 'title:Adam Keeper' },
      { name: 'Dan Forward', number: null, position: 'FW', nation: 'NRD', sourceId: null },
      { name: 'Ben Stopper', number: 4, position: null, nation: null, sourceId: null },
    ];
    world.clubs[0]!.squad = squad;
    writeWorld(file, world);
    const read = readWorld(file);
    expect(read.clubs.find((c) => c.id === 'test:harbour')!.squad).toEqual(squad);
    // A club the source lists no squad for has an empty one.
    expect(read.clubs.find((c) => c.id === 'test:mill')!.squad).toEqual([]);
  });

  it('reads the very schema file the scraper makes the database from', () => {
    const sql = readFileSync(SCHEMA_FILE, 'utf8');
    for (const table of ['countries', 'competitions', 'seasons', 'clubs', 'squad_players', 'club_competition', 'formats', 'standings', 'season_state', 'fc_team_map', 'fc_team_candidates', 'club_assets']) {
      expect(sql, table).toContain(`CREATE TABLE IF NOT EXISTS ${table} (`);
    }
  });
});

describe('world.db: crests', () => {
  // Not a picture: the store does not look into it, only at its fingerprint.
  const PICTURE = Buffer.from('a made-up crest');
  const SHA = createHash('sha256').update(PICTURE).digest('hex');
  const FILE = `crests/test_harbour-${SHA.slice(0, 12)}.png`;

  /** Testland, with Harbour City's crest read and kept, and Northgate United's looked for and not found. */
  function withCrests(): string {
    const file = newFile();
    writeWorld(file, testland());
    const db = new DatabaseSync(file);
    const add = db.prepare(`INSERT INTO club_assets (club_id, crest_png, source, approved, file_page, width, height, see_through, sha256, fetched, note)
      VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`);
    add.run('test:harbour', FILE, 'https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour.svg/250px-Harbour.svg.png', 'https://en.wikipedia.org/wiki/File:Harbour.svg', 250, 333, 1, SHA, '2026-12-08T10:00:00Z', null);
    add.run('test:north', null, 'https://example.org/north', null, null, null, null, null, null, 'its Wikipedia page has no picture at the top of its infobox');
    db.close();
    mkdirSync(path.join(path.dirname(file), 'crests'), { recursive: true });
    writeFileSync(path.join(path.dirname(file), ...FILE.split('/')), PICTURE);
    return file;
  }

  it('gives every club its crest, and null where nobody has looked for one', () => {
    const file = withCrests();
    const crests = readCrests(file);
    expect(crests.map((c) => [c.club, c.name, c.country])).toEqual([['test:harbour', 'Harbour City', 'ZZ'], ['test:mill', 'Mill Town', 'ZZ'], ['test:north', 'Northgate United', 'ZZ']]);
    expect(crests[0]!.crest).toEqual({
      file: FILE, source: 'https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Harbour.svg/250px-Harbour.svg.png', page: 'https://en.wikipedia.org/wiki/File:Harbour.svg',
      width: 250, height: 333, seeThrough: true, sha256: SHA, fetched: '2026-12-08T10:00:00Z', note: null, approved: false,
    });
    expect(crests[1]!.crest).toBeNull();
    expect(crests[2]!.crest).toMatchObject({ file: null, seeThrough: null, note: 'its Wikipedia page has no picture at the top of its infobox', approved: false });
    expect(readCrest(file, 'test:harbour')).toEqual(crests[0]!.crest);
    expect(readCrest(file, 'test:mill')).toBeNull();
  });

  it('reads a file older than version 4 as one with no crests', () => {
    const file = newFile();
    writeWorld(file, testland());
    const raw = new DatabaseSync(file);
    raw.exec('DROP TABLE club_assets');
    raw.exec('PRAGMA user_version = 3');
    raw.close();
    expect(readCrests(file).map((c) => c.crest)).toEqual([null, null, null]);
    expect(readCrest(file, 'test:harbour')).toBeNull();
    expect(() => approveCrest(file, 'test:harbour', SHA)).toThrow(WorldDbError);
    expect(readWorld(file).clubs).toHaveLength(3);
  });

  it('makes a path only out of what the scraper writes', () => {
    const file = withCrests();
    expect(crestPath(file, { file: FILE })).toBe(path.join(path.dirname(file), 'crests', `test_harbour-${SHA.slice(0, 12)}.png`));
    // A national team's badge that is a JPEG photo is kept as a .jpg (Samer, 9 Dec 2026: its white is cleared on the Kits screen).
    expect(crestPath(file, { file: `crests/wikipedia_Q1-${SHA.slice(0, 12)}.jpg` })).toBe(path.join(path.dirname(file), 'crests', `wikipedia_Q1-${SHA.slice(0, 12)}.jpg`));
    for (const bad of [null, '../world.db', 'crests/../world.db', 'crests/a.png', `snapshots/test_harbour-${SHA.slice(0, 12)}.png`, `/crests/x-${SHA.slice(0, 12)}.png`, 'crests\\x-' + SHA.slice(0, 12) + '.png', `crests/x-${SHA.slice(0, 12)}.jpeg`, `crests/x-${SHA.slice(0, 12)}.gif`]) {
      expect(() => crestPath(file, { file: bad }), String(bad)).toThrow(WorldDbError);
    }
  });

  it('hands over the picture only while it is the one the database says it is', () => {
    const file = withCrests();
    const crest = readCrest(file, 'test:harbour')!;
    expect(readCrestPicture(file, crest).equals(PICTURE)).toBe(true);
    writeFileSync(crestPath(file, crest), 'another picture');
    expect(() => readCrestPicture(file, crest)).toThrow('is not the picture the world database says it is');
  });

  it("marks Samer's word on this very picture, and on no other", () => {
    const file = withCrests();
    expect(() => approveCrest(file, 'test:harbour', 'f'.repeat(64))).toThrow('is not that picture any more');
    expect(() => approveCrest(file, 'test:north', SHA)).toThrow(WorldDbError);
    expect(readCrest(file, 'test:harbour')!.approved).toBe(false);
    expect(approveCrest(file, 'test:harbour', SHA)).toMatchObject({ file: FILE, approved: true });
    expect(readCrests(file).find((c) => c.club === 'test:harbour')!.crest!.approved).toBe(true);
    // The rest of the file is as it was.
    expect(readWorld(file).clubs).toEqual(readWorld(withCrests()).clubs);
  });
});

describe('world.db: what the game side writes', () => {
  const run: MatchRun = {
    nations: [{ countryId: 'ZZ', nationId: 111 }, { countryId: 'not-in-the-file', nationId: 14 }],
    clubs: [
      { clubId: 'test:harbour', match: { status: 'auto', teamId: 1, score: 0.951, why: 'same name; same country' }, candidates: [{ teamId: 1, score: 0.951, why: 'same name; same country' }, { teamId: 2, score: 0.4, why: 'similar name' }] },
      { clubId: 'test:mill', match: { status: 'review', teamId: 5, score: 0.6, why: 'similar name' }, candidates: [{ teamId: 5, score: 0.6, why: 'similar name' }] },
      { clubId: 'test:north', match: { status: 'none', teamId: null, score: null, why: null }, candidates: [] },
      { clubId: 'test:gone', match: { status: 'none', teamId: null, score: null, why: null }, candidates: [] },
    ],
  };

  it('writes a matcher run, and nothing when the file already says the same', () => {
    const file = newFile();
    writeWorld(file, testland());
    expect(saveMatches(file, run)).toEqual({ clubs: 3, countries: 1 });
    const read = readWorld(file);
    expect(read.countries[0]!.fcNationId).toBe(111);
    const byId = new Map(read.clubs.map((c) => [c.id, c]));
    expect(byId.get('test:harbour')!.match).toEqual(run.clubs[0]!.match);
    expect(byId.get('test:harbour')!.candidates).toEqual(run.clubs[0]!.candidates);
    expect(byId.get('test:mill')!.match).toEqual(run.clubs[1]!.match);
    expect(byId.get('test:north')!.match).toEqual({ status: 'none', teamId: null, score: null, why: null });
    expect(countMatches(read.clubs)).toEqual({ clubs: 3, matched: 1, review: 1, missing: 1, unmatched: 0 });
    expect(mappedTeam(byId.get('test:harbour')!)).toBe(1);
    expect(mappedTeam(byId.get('test:mill')!)).toBe(null);

    expect(saveMatches(file, run)).toEqual({ clubs: 0, countries: 0 });
    expect(readWorld(file)).toEqual(read);

    // A later run that sees it differently replaces the row and the review list.
    const later: MatchRun = { nations: [{ countryId: 'ZZ', nationId: 14 }], clubs: [{ clubId: 'test:harbour', match: { status: 'review', teamId: 2, score: 0.5, why: 'similar name' }, candidates: [{ teamId: 2, score: 0.5, why: 'similar name' }] }] };
    expect(saveMatches(file, later)).toEqual({ clubs: 1, countries: 0 });
    const again = readWorld(file);
    expect(again.clubs.find((c) => c.id === 'test:harbour')!.match).toEqual(later.clubs[0]!.match);
    expect(again.clubs.find((c) => c.id === 'test:harbour')!.candidates).toEqual(later.clubs[0]!.candidates);
    // The nation a country already has is kept.
    expect(again.countries[0]!.fcNationId).toBe(111);
  });

  it('keeps what was decided by hand', () => {
    const file = newFile();
    writeWorld(file, testland());
    saveMatches(file, run);
    decideClub(file, 'test:harbour', null);
    decideClub(file, 'test:north', 77);
    const decided = new Map(readWorld(file).clubs.map((c) => [c.id, c.match]));
    expect(decided.get('test:harbour')).toEqual({ status: 'rejected', teamId: null, score: null, why: null });
    expect(decided.get('test:north')).toEqual({ status: 'confirmed', teamId: 77, score: null, why: null });

    // The matcher comes again with its own view: the two decisions stand, the review lists are refreshed.
    expect(saveMatches(file, run)).toEqual({ clubs: 0, countries: 0 });
    const after = new Map(readWorld(file).clubs.map((c) => [c.id, c]));
    expect(after.get('test:harbour')!.match?.status).toBe('rejected');
    expect(after.get('test:harbour')!.candidates.length).toBe(2);
    expect(after.get('test:north')!.match).toEqual({ status: 'confirmed', teamId: 77, score: null, why: null });

    // Taking a decision back leaves the club to the next run.
    decideClub(file, 'test:harbour', 'auto');
    expect(readWorld(file).clubs.find((c) => c.id === 'test:harbour')!.match).toBe(null);
    expect(saveMatches(file, run)).toEqual({ clubs: 1, countries: 0 });
    expect(readWorld(file).clubs.find((c) => c.id === 'test:harbour')!.match?.status).toBe('auto');

    expect(() => decideClub(file, 'test:nobody', 1)).toThrow(/no club test:nobody/);
    expect(() => decideClub(file, 'test:mill', 0)).toThrow(/is not a team id/);
    expect(() => decideClub(file, 'test:mill', 1.5)).toThrow(WorldDbError);
  });

  it('looks a file up in the game and writes what it found', () => {
    const db = loadWorldDb();
    const fc = fcIndex(db);
    // Two clubs of the game under their own names in their own country, and one nobody knows.
    const [a, b] = fc.clubs.filter((c) => !c.women && c.nationId !== null && c.city !== null && c.founded !== null);
    const nation = fc.nations.find((n) => n.nationId === a!.nationId)!;
    const world: WorldData = {
      countries: [country('AA', nation.name, { iso2: nation.iso2 })],
      clubs: [
        club('a', a!.name, 'AA', { city: a!.city, founded: a!.founded }),
        club('made-up', 'Zzyzx Qwertyuiop', 'AA'),
      ],
      competitions: [competition('L', 'A league', 'AA', [season(2026, ['a', 'made-up'])])],
    };
    expect(b).toBeDefined();
    const file = newFile();
    writeWorld(file, world);
    expect(readWorld(file).clubs.every((c) => c.match === null)).toBe(true);

    const first = matchWorldFile(file, db);
    expect(first.saved).toEqual({ clubs: 2, countries: 1 });
    expect(first.world.countries[0]!.fcNationId).toBe(nation.nationId);
    const byId = new Map(first.world.clubs.map((c) => [c.id, c]));
    expect(byId.get('test:a')!.match).toMatchObject({ status: 'auto', teamId: a!.teamId });
    expect(byId.get('test:made-up')!.match?.status).toBe('none');
    expect(first.world).toEqual(readWorld(file));

    // The same game and the same world: nothing to write, and the pure matcher agrees with the file.
    const second = matchWorldFile(file, db);
    expect(second.saved).toEqual({ clubs: 0, countries: 0 });
    expect(second.world).toEqual(first.world);
    const pure = matchWorld(first.world, fc);
    expect(pure.clubs.map((r) => r.match)).toEqual(first.world.clubs.map((c) => c.match));
  });

  it('names the tables of the export the matcher needs', () => {
    for (const name of ['teams', 'leagues', 'leagueteamlinks', 'nations', 'LanguageStrings1', 'languagestrings2']) expect(isWorldTable(name), name).toBe(true);
    for (const name of ['players', 'teamkits', 'stadiums', 'playernames']) expect(isWorldTable(name), name).toBe(false);
  });
});

describe('world.db: snapshots', () => {
  /** A snapshot file as the scraper keeps one: a world database that says in its meta table which snapshot it is. */
  function keep(file: string, id: string, world: WorldData, said: Record<string, string> = {}): string {
    const kept = path.join(path.dirname(file), 'snapshots', `${id}.db`);
    mkdirSync(path.dirname(kept), { recursive: true });
    writeWorld(kept, world);
    const raw = new DatabaseSync(kept);
    const set = raw.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries({ snapshot: id, 'snapshot.taken': '2026-12-07T12:00:00Z', 'snapshot.what': 'load testland.json', 'snapshot.digest': 'x', ...said })) set.run(key, value);
    raw.close();
    return kept;
  }
  const pointAt = (file: string, id: string): void => {
    const raw = new DatabaseSync(file);
    raw.prepare("INSERT INTO meta (key, value) VALUES ('snapshot', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(id);
    raw.close();
  };
  const FIRST = '20261207T120000Z-1a2b3c4d';
  const SECOND = '20261208T093000Z-9f8e7d6c';

  it('lists the snapshots next to the file, the oldest first, and says which one the file is equal to', () => {
    const file = path.join(tempDir(), 'world.db');
    writeWorld(file, testland());
    expect(worldSnapshots(file)).toEqual({ current: null, kept: [] });

    keep(file, SECOND, testland(), { 'snapshot.taken': '2026-12-08T09:30:00Z', 'snapshot.what': 'crawl ZZ' });
    keep(file, FIRST, testland());
    expect(worldSnapshots(file)).toEqual({
      current: null,
      kept: [{ id: FIRST, taken: '2026-12-07T12:00:00Z', what: 'load testland.json' }, { id: SECOND, taken: '2026-12-08T09:30:00Z', what: 'crawl ZZ' }],
    });
    pointAt(file, SECOND);
    expect(worldSnapshots(file).current).toBe(SECOND);
    // A snapshot the file names and that is gone is not the one it is equal to.
    pointAt(file, '20270101T000000Z-00000000');
    expect(worldSnapshots(file).current).toBeNull();
  });

  it('passes over what is not a snapshot', () => {
    const file = path.join(tempDir(), 'world.db');
    writeWorld(file, testland());
    const kept = keep(file, FIRST, testland());
    const folder = path.dirname(kept);
    writeFileSync(path.join(folder, 'notes.db'), 'not a database');
    writeFileSync(path.join(folder, '20261209T120000Z-00000000.db'), 'not a database either');
    // A copy under another name says it is another snapshot than its name does.
    writeFileSync(path.join(folder, '20261210T120000Z-11111111.db'), readFileSync(kept));
    writeFileSync(path.join(folder, `${SECOND}.part`), readFileSync(kept));
    expect(worldSnapshots(file).kept.map((s) => s.id)).toEqual([FIRST]);
    // No world database at all: nothing is listed as the one it is equal to, and nothing throws.
    expect(worldSnapshots(path.join(folder, '..', 'nowhere.db')).current).toBeNull();
  });

  it('reads the world as a snapshot has it', () => {
    const file = path.join(tempDir(), 'world.db');
    const now = testland();
    now.clubs[0]!.name = 'Harbour Town';
    writeWorld(file, now);
    keep(file, FIRST, testland());
    expect(readSnapshot(file, FIRST).clubs.map((c) => c.name)).toEqual(['Harbour City', 'Mill Town', 'Northgate United']);
    expect(readWorld(file).clubs.map((c) => c.name)).toEqual(['Harbour Town', 'Mill Town', 'Northgate United']);
    expect(() => readSnapshot(file, SECOND)).toThrow(`Snapshot ${SECOND} is not there any more`);
  });

  it('never makes a path out of anything but a snapshot id', () => {
    const file = path.join(tempDir(), 'world.db');
    expect(isSnapshotId(FIRST)).toBe(true);
    for (const bad of ['', 'world', '../world', `${FIRST}.db`, `../${FIRST}`, `${FIRST}/..`, '20261207T120000Z-1A2B3C4D', '20261207T120000Z-1a2b3c4']) {
      expect(isSnapshotId(bad), bad).toBe(false);
      expect(() => snapshotFile(file, bad), bad).toThrow(WorldDbError);
      expect(() => readSnapshot(file, bad), bad).toThrow('is not the id of a snapshot');
    }
    expect(snapshotFile(file, FIRST)).toBe(path.join(path.dirname(file), 'snapshots', `${FIRST}.db`));
  });
});

describe('world.db: national teams', () => {
  /** Testland with its national team: two players called up last, one recent call-up, and a badge. */
  function withNationalTeam(): string {
    const file = newFile();
    writeWorld(file, testland());
    const db = new DatabaseSync(file);
    db.prepare(`INSERT INTO national_teams (team_id, country_id, name, fifa_code, confederation, zone, source, source_id, source_url, fifa_rank, captain, color1, color2)
      VALUES ('wikipedia:Q9100001', 'ZZ', 'Testland', 'TLD', 'CAF', 'WAFU', 'wikipedia', 'Q9100001', 'https://en.wikipedia.org/wiki/Testland_national_football_team', 18, 'Adam Keeper', '#ffffff', '#008000')`).run();
    const add = db.prepare(`INSERT INTO national_squads (team_id, listed, called, name, number, position, born, caps, goals, club, club_article, source_id)
      VALUES ('wikipedia:Q9100001', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    add.run(2, 'current', 'Ben Stopper', 4, 'DF', '1991-06-20', 108, 2, 'Northgate', 'Northgate United', 'title:Ben Stopper');
    add.run(1, 'current', 'Adam Keeper', 1, 'GK', '1999-11-16', 6, 0, 'Harbour City', 'Harbour City F.C.', 'title:Adam Keeper');
    add.run(3, 'recent', 'Eli Spare', null, 'GK', '1998-03-09', 0, 0, null, null, null);
    db.prepare(`INSERT INTO national_assets (team_id, crest_png, source, approved, file_page, width, height, see_through, sha256, fetched, note)
      VALUES ('wikipedia:Q9100001', 'crests/wikipedia_Q9100001-0123456789ab.png', 'https://upload.wikimedia.org/x.png', 0, NULL, 300, 300, 1, 'abc', '2026-12-09T10:00:00Z', NULL)`).run();
    db.close();
    return file;
  }

  it('gives every national team its players in the order of its article, the ones called up last first', () => {
    const world = readWorld(withNationalTeam());
    expect(world.nationalTeams).toEqual([{
      id: 'wikipedia:Q9100001', countryId: 'ZZ', name: 'Testland', fifaCode: 'TLD', confederation: 'CAF', zone: 'WAFU',
      url: 'https://en.wikipedia.org/wiki/Testland_national_football_team', fifaRank: 18, captain: 'Adam Keeper', colors: ['#ffffff', '#008000'],
      squad: [
        { called: 'current', name: 'Adam Keeper', number: 1, position: 'GK', born: '1999-11-16', caps: 6, goals: 0, club: 'Harbour City', clubArticle: 'Harbour City F.C.', sourceId: 'title:Adam Keeper' },
        { called: 'current', name: 'Ben Stopper', number: 4, position: 'DF', born: '1991-06-20', caps: 108, goals: 2, club: 'Northgate', clubArticle: 'Northgate United', sourceId: 'title:Ben Stopper' },
        { called: 'recent', name: 'Eli Spare', number: null, position: 'GK', born: '1998-03-09', caps: 0, goals: 0, club: null, clubArticle: null, sourceId: null },
      ],
    }]);
  });

  it('reads a table of national teams without colours as one that says nothing about them', () => {
    const file = withNationalTeam();
    const raw = new DatabaseSync(file);
    raw.exec('ALTER TABLE national_teams DROP COLUMN color3; ALTER TABLE national_teams DROP COLUMN color2; ALTER TABLE national_teams DROP COLUMN color1');
    raw.close();
    expect(readWorld(file).nationalTeams?.map((t) => [t.name, t.fifaRank, t.colors])).toEqual([['Testland', 18, []]]);
  });

  it('reads a file older than version 5 as one that says nothing about national teams', () => {
    const file = newFile();
    writeWorld(file, testland());
    const raw = new DatabaseSync(file);
    raw.exec('DROP TABLE national_assets; DROP TABLE national_squads; DROP TABLE national_teams; PRAGMA user_version = 4');
    raw.close();
    expect(readWorld(file).nationalTeams).toBeUndefined();
    expect(readNationalCrests(file)).toEqual([]);
    expect(readNationalCrest(file, 'wikipedia:Q9100001')).toBeNull();
  });

  it("gives every national team its badge, and marks Samer's word on this very picture", () => {
    const file = withNationalTeam();
    expect(readNationalCrests(file).map((c) => [c.club, c.name, c.country, c.crest?.file])).toEqual([['wikipedia:Q9100001', 'Testland', 'ZZ', 'crests/wikipedia_Q9100001-0123456789ab.png']]);
    expect(() => approveNationalCrest(file, 'wikipedia:Q9100001', 'another')).toThrow('is not that picture any more');
    expect(approveNationalCrest(file, 'wikipedia:Q9100001', 'abc').approved).toBe(true);
    expect(readNationalCrest(file, 'wikipedia:Q9100001')?.approved).toBe(true);
  });
});
