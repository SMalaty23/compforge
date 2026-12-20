/**
 * A league written into FET's database tables (CLAUDE.md §4B): its row in `leagues`, made
 * like an existing league's, and its clubs moved to it in `leagueteamlinks`.
 *
 * Checked against the reference tables: every stock league made again under another id is
 * its own row but for the id, and a table that is written differs from the one that was
 * read in exactly the cells that were meant.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addLeague, applyDbOperations, applyOperations, changedTables, checkLeague, columnIndex, parseProject, replaceTables, serializeTable, toInt,
  type Db, type LeagueRowSpec, type Operation, type Table,
} from '../src/index.ts';
import { DB_DIR, loadStockDb, stockModel } from './helpers.ts';

const db = loadStockDb();
const leagues = db.tables.get('leagues')!;
const links = db.tables.get('leagueteamlinks')!;
const onDisk = (name: string): string => readFileSync(path.join(DB_DIR, `${name}.txt`), 'utf8');
const lines = (t: Table): string[] => serializeTable(t).split('\r\n');

/** The teams of a league, in file order. */
function clubsOf(d: Db, league: number): number[] {
  const t = d.tables.get('leagueteamlinks')!;
  const team = columnIndex(t, 'teamid');
  const at = columnIndex(t, 'leagueid');
  return t.rows.filter((r) => toInt(r[at]) === league).map((r) => toInt(r[team]));
}

/** Egypt's top flight (asset id 9001 is reserved for it, CLAUDE.md §4.9), with 18 clubs of the Rest of World league standing in. */
const restOfWorld = clubsOf(db, 76);
const egypt: LeagueRowSpec = { leagueId: 9001, like: 350, countryId: 111, level: 1, name: 'Egypt Premier League (1)', clubs: restOfWorld.slice(0, 18) };

it('uses the new league ID even when a template has a separate assetid column', () => {
  const id = columnIndex(leagues, 'leagueid');
  const extended = { ...leagues, header: [...leagues.header, 'assetid'], rows: leagues.rows.map(r => [...r, r[id]!]) };
  const made = addLeague(replaceTables(db, [extended]), { ...egypt, like: 13, leagueId: 1336 });
  const rows = made.tables.get('leagues')!.rows;
  expect(rows.find(r => r[id] === '1336')?.at(-1)).toBe('1336');
  expect(rows.find(r => r[id] === '13')?.at(-1)).toBe('13');
});

describe('what the stock tables are', () => {
  it('leagues is in leagueid order, and every team has one row in leagueteamlinks, in artificialkey order', () => {
    const ids = leagues.rows.map((r) => toInt(r[columnIndex(leagues, 'leagueid')]));
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(ids.length).toBe(57);
    const teams = links.rows.map((r) => toInt(r[columnIndex(links, 'teamid')]));
    expect(new Set(teams).size).toBe(teams.length);
    expect(teams.length).toBe(870);
    const keys = links.rows.map((r) => toInt(r[columnIndex(links, 'artificialkey')]));
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
  });

  it('counts the clubs of each league', () => {
    expect(db.leagueSizes!.get(13)).toBe(20);
    expect(db.leagueSizes!.get(50)).toBe(12);
    expect(db.leagueSizes!.get(76)).toBe(24);
    // A league with no clubs is simply not there.
    expect(db.leagueSizes!.get(2000)).toBeUndefined();
    expect(db.leagueSizes!.get(9001)).toBeUndefined();
  });
});

describe('addLeague: the row in leagues', () => {
  it('every stock league, made again under another id, is its own row but for the id', () => {
    const at = { id: columnIndex(leagues, 'leagueid'), country: columnIndex(leagues, 'countryid'), level: columnIndex(leagues, 'level'), name: columnIndex(leagues, 'leaguename') };
    for (const row of leagues.rows) {
      const made = addLeague(db, { leagueId: 99000, like: toInt(row[at.id]), countryId: toInt(row[at.country]), level: toInt(row[at.level]), name: row[at.name]!, clubs: [] });
      const rows = made.tables.get('leagues')!.rows;
      expect(rows.length).toBe(leagues.rows.length + 1);
      // 99000 is above every stock id, so it is the last row.
      expect(rows.at(-1)).toEqual(row.map((cell, i) => (i === at.id ? '99000' : cell)));
      expect(rows.slice(0, -1)).toEqual(leagues.rows);
    }
  });

  it('writes Egypt like the Saudi league, with its own id, country, level and name', () => {
    const made = addLeague(db, egypt);
    const header = leagues.header.join('\t');
    expect(header).toBe('leaguetype\tlevel\tcountryid\tiscompetitionscarfenabled\tisbannerenabled\tleagueid\tiscompetitionpoleflagenabled\tiscompetitioncrowdcardsenabled\tleaguename\tleaguetimeslice\tiswomencompetition\tiswithintransferwindow\tisinternationalleague');
    const saudi = lines(leagues).find((l) => l.split('\t')[5] === '350')!;
    expect(saudi).toBe('0\t1\t183\t2\t2\t350\t2\t2\tSaudi Pro League (1)\t7\t0\t0\t0');
    const text = serializeTable(made.tables.get('leagues')!);
    // One line more than the file on disk, and every other line is the file's own.
    const added = text.split('\r\n').filter((l) => !lines(leagues).includes(l));
    expect(added).toEqual(['0\t1\t111\t2\t2\t9001\t2\t2\tEgypt Premier League (1)\t7\t0\t0\t0']);
    expect(text.replace(`${added[0]}\r\n`, '')).toBe(onDisk('leagues'));
    expect(made.leagueIds!.has(9001)).toBe(true);
    expect(db.leagueIds!.has(9001)).toBe(false);
  });

  it('puts the row where its id belongs', () => {
    const idsOf = (d: Db): number[] => d.tables.get('leagues')!.rows.map((r) => toInt(r[columnIndex(leagues, 'leagueid')]));
    const between = idsOf(addLeague(db, { ...egypt, leagueId: 15, clubs: [] }));
    expect(between.slice(0, 7)).toEqual([1, 4, 10, 13, 14, 15, 16]);
    expect(idsOf(addLeague(db, { ...egypt, leagueId: 2, clubs: [] })).slice(0, 3)).toEqual([1, 2, 4]);
    expect(idsOf(addLeague(db, { ...egypt, clubs: [] })).at(-1)).toBe(9001);
  });

  it('trims the name', () => {
    const made = addLeague(db, { ...egypt, name: '  Egypt Premier League (1) ', clubs: [] });
    expect(made.tables.get('leagues')!.rows.at(-1)![columnIndex(leagues, 'leaguename')]).toBe('Egypt Premier League (1)');
  });
});

describe('addLeague: the clubs in leagueteamlinks', () => {
  const made = addLeague(db, egypt);

  it('moves each club: its row stays where it is and only its leagueid changes', () => {
    const before = lines(links);
    const after = lines(made.tables.get('leagueteamlinks')!);
    expect(after.length).toBe(before.length);
    const league = columnIndex(links, 'leagueid');
    const team = columnIndex(links, 'teamid');
    const changed = after.flatMap((line, i) => (line === before[i] ? [] : [{ was: before[i]!.split('\t'), is: line.split('\t') }]));
    expect(changed.length).toBe(18);
    for (const { was, is } of changed) {
      expect(was[league]).toBe('76');
      expect(is[league]).toBe('9001');
      expect(is.filter((cell, i) => cell !== was[i]).length).toBe(1);
      expect(egypt.clubs).toContain(toInt(is[team]));
    }
    // The file is still in artificialkey order, as stock is.
    const keys = made.tables.get('leagueteamlinks')!.rows.map((r) => toInt(r[columnIndex(links, 'artificialkey')]));
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
  });

  it('counts them in their new league and no longer in the old one', () => {
    expect(clubsOf(made, 9001)).toEqual(egypt.clubs);
    expect(made.leagueSizes!.get(9001)).toBe(18);
    expect(made.leagueSizes!.get(76)).toBe(6);
    expect(made.leagueSizes!.get(13)).toBe(20);
  });

  it('leaves the loaded database as it was read from disk', () => {
    expect(db.tables.get('leagues')).toBe(leagues);
    expect(db.tables.get('leagueteamlinks')).toBe(links);
    expect(serializeTable(leagues)).toBe(onDisk('leagues'));
    expect(serializeTable(links)).toBe(onDisk('leagueteamlinks'));
    expect(db.leagueSizes!.get(76)).toBe(24);
    // The tables that were not written are the very same objects, the strings too.
    expect(made.tables.get('teams')).toBe(db.tables.get('teams'));
    expect(made.strings).toBe(db.strings);
    expect(changedTables(db, made).map((t) => t.name)).toEqual(['leagues', 'leagueteamlinks']);
    expect(changedTables(db, addLeague(db, { ...egypt, clubs: [] })).map((t) => t.name)).toEqual(['leagues']);
    expect(changedTables(db, db)).toEqual([]);
  });
});

describe('addLeague: what it refuses', () => {
  const refuse = (change: Partial<LeagueRowSpec>, pattern: RegExp, from: Db = db): void => {
    expect(() => checkLeague(from, { ...egypt, ...change })).toThrow(pattern);
    expect(() => addLeague(from, { ...egypt, ...change })).toThrow(pattern);
  };

  it('says what is wrong with the league', () => {
    refuse({ leagueId: 13 }, /league 13 is already in leagues\.txt \(England Premier League \(1\)\)/);
    refuse({ leagueId: 0 }, /the league id must be a whole number from 1/);
    refuse({ like: 12345 }, /there is no league 12345 in leagues\.txt to make it like/);
    refuse({ level: 0 }, /the level must be 1 \(the top flight\) or more/);
    refuse({ countryId: -1 }, /the country must be a nation id/);
    refuse({ name: '   ' }, /needs a name/);
    refuse({ name: 'Egypt\tPremier' }, /a tab or a line break/);
  });

  it('says what is wrong with the clubs', () => {
    refuse({ clubs: [restOfWorld[0]!, restOfWorld[0]!] }, /is listed twice/);
    refuse({ clubs: [20000] }, /team 20000 has no row in leagueteamlinks\.txt, so there is nothing to move/);
    refuse({ clubs: [1.5] }, /1\.5 is not a team id/);
  });

  it('needs the tables it writes', () => {
    const noLinks = replaceTables(db, []);
    noLinks.tables.delete('leagueteamlinks');
    refuse({}, /leagueteamlinks\.txt is not loaded/, noLinks);
    expect(() => addLeague(noLinks, { ...egypt, clubs: [] })).not.toThrow();
    const noLeagues = replaceTables(db, []);
    noLeagues.tables.delete('leagues');
    refuse({}, /leagues\.txt is not loaded, so there is no row to copy/, noLeagues);
  });

  it('changes nothing when it refuses', () => {
    expect(() => addLeague(db, { ...egypt, clubs: [...egypt.clubs, 20000] })).toThrow();
    expect(serializeTable(db.tables.get('leagueteamlinks')!)).toBe(onDisk('leagueteamlinks'));
    expect(db.leagueIds!.has(9001)).toBe(false);
  });
});

describe('addLeague as a project operation', () => {
  const second: LeagueRowSpec = { leagueId: 9002, like: 350, countryId: 111, level: 2, name: 'Egypt Second Division (2)', clubs: restOfWorld.slice(18, 22) };
  const ops: Operation[] = [{ op: 'addLeague', spec: egypt }, { op: 'addLeague', spec: second }];

  it('is read from a project file', () => {
    const project = parseProject({ version: 2, compdata: 'stock', operations: ops });
    expect(project.operations).toEqual(ops);
    expect(() => parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'addLeague' }] })).toThrow(/operations\[0\]: "spec" must be an object/);
    expect(() => parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'addThing' }] })).toThrow(/known: addNation, addLeague, addClub, addPool, addNationalTeam, addCompetition, removeNode/);
  });

  it('writes the database and leaves compdata alone', () => {
    const { db: next, applied } = applyDbOperations(db, ops);
    expect(applied.map((a) => a.text)).toEqual([
      'wrote league 9001 "Egypt Premier League (1)" into leagues.txt, made like league 350, and moved 18 clubs to it in leagueteamlinks.txt',
      'wrote league 9002 "Egypt Second Division (2)" into leagues.txt, made like league 350, and moved 4 clubs to it in leagueteamlinks.txt',
    ]);
    expect(next!.leagueSizes!.get(9001)).toBe(18);
    expect(next!.leagueSizes!.get(9002)).toBe(4);
    expect(next!.leagueSizes!.get(76)).toBe(2);
    expect(changedTables(db, next!).map((t) => t.name)).toEqual(['leagues', 'leagueteamlinks']);

    const model = stockModel();
    const before = model.nodes.size;
    expect(applyOperations(model, ops)).toEqual([]);
    expect(model.nodes.size).toBe(before);
  });

  it('a project that writes nothing gives the database back as it is', () => {
    expect(applyDbOperations(db, []).db).toBe(db);
    expect(applyDbOperations(undefined, []).db).toBeUndefined();
  });

  it('refuses a club in two leagues, and a league with no database to write it to', () => {
    const twice: Operation[] = [{ op: 'addLeague', spec: egypt }, { op: 'addLeague', spec: { ...second, clubs: [egypt.clubs[3]!] } }];
    expect(() => applyDbOperations(db, twice)).toThrow(new RegExp(`operation 2 \\(addLeague\\): team ${egypt.clubs[3]} is already put in league 9001 by an earlier operation; a club plays in one league`));
    expect(() => applyDbOperations(undefined, ops)).toThrow(/operation 1 \(addLeague\): it writes the leagues table, and no database tables are loaded/);
    expect(() => applyDbOperations(db, [{ op: 'addLeague', spec: { ...egypt, like: 9 } }])).toThrow(/operation 1 \(addLeague\): there is no league 9 in leagues\.txt to make it like/);
  });
});
