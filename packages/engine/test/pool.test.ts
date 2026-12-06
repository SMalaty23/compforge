/**
 * A nation's pool of clubs written into teamnationlinks.txt (ENTRY.md §2.10; CLAUDE.md §4B).
 * Samer, 5 Dec 2026: CompForge writes the table whole, "so that a CAF pool is a new league
 * row plus a row for each of its clubs".
 *
 * Checked against the reference tables: every stock list, taken out of the table and written
 * again, gives the file on disk byte for byte, and a table that is written differs from the
 * one that was read in exactly the rows that were meant.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addClub, addCompetition, addLeague, addPool, applyDbOperations, applyOperations, changedTables, checkPool, clubSquad, columnIndex, isClubTable, layOverSquad, likeList,
  nationPool, parseProject, poolLists, readNations, replaceTables, resolveEntries, resolvePath, serializeTable, toInt, validate,
  type ClubSpec, type CustomSpec, type Db, type LeagueRowSpec, type Operation, type PoolClub, type PoolSpec, type Table,
} from '../src/index.ts';
import { isEntryTable, isValidatorTable, loadDbDir } from '../src/node.ts';
import { DB_DIR, loadEntryDb, loadStockDb, stockModel } from './helpers.ts';

const db = loadEntryDb();
const links = db.tables.get('teamnationlinks')!;
const leagues = db.tables.get('leagues')!;
const at = { list: columnIndex(links, 'leagueid'), team: columnIndex(links, 'teamid'), nation: columnIndex(links, 'nationid') };
const onDisk = (name: string): string => readFileSync(path.join(DB_DIR, `${name}.txt`), 'utf8');
const lines = (t: Table): string[] => serializeTable(t).split('\r\n');
const rowsOf = (d: Db): string[] => d.tables.get('teamnationlinks')!.rows.map((r) => r.join(' '));

/** The teams of a league, in file order. */
function clubsOf(d: Db, league: number): number[] {
  const t = d.tables.get('leagueteamlinks')!;
  const team = columnIndex(t, 'teamid');
  const of = columnIndex(t, 'leagueid');
  return t.rows.filter((r) => toInt(r[of]) === league).map((r) => toInt(r[team]));
}

const MOROCCO = 129;
const SOUTH_AFRICA = 140;
/** A new cup's own list: a league row made like the Libertadores' list, under Rest of World as the two Rest of World lists are. */
const LIST = 9005;
const listRow: LeagueRowSpec = { leagueId: LIST, like: 1003, countryId: 211, level: 1, name: 'CAF Champions League', clubs: [] };
/** Clubs of the game that no list has: the first of the Saudi league stand in for clubs of Morocco and South Africa. */
const saudi = clubsOf(db, 350);
const pool: PoolSpec = { list: LIST, clubs: [{ team: saudi[2]!, nation: MOROCCO }, { team: saudi[0]!, nation: MOROCCO }, { team: saudi[1]!, nation: SOUTH_AFRICA }] };
const withList = addLeague(db, listRow);

describe('what the stock table is', () => {
  it('has three columns, one row for a team, in teamid order', () => {
    expect(links.header).toEqual(['leagueid', 'teamid', 'nationid']);
    expect(links.rows.length).toBe(174);
    const teams = links.rows.map((r) => toInt(r[at.team]));
    expect(teams).toEqual([...teams].sort((a, b) => a - b));
    expect(new Set(teams).size).toBe(teams.length);
  });

  it('has six lists, each a league of leagues.txt: two of national teams, three of men\'s clubs, one of women\'s', () => {
    expect(poolLists(db)).toEqual([
      { list: 76, name: 'Rest of World Men', women: false, international: false, rows: 38 },
      { list: 78, name: 'International', women: false, international: true, rows: 51 },
      { list: 1003, name: 'CONMEBOL Libertadores', women: false, international: false, rows: 26 },
      { list: 1014, name: 'CONMEBOL Sudamericana', women: false, international: false, rows: 26 },
      { list: 2136, name: 'International Women', women: true, international: true, rows: 18 },
      { list: 2226, name: 'Rest of World Women', women: true, international: false, rows: 15 },
    ]);
    // Every list is a league, and every nation a row of nations.txt.
    const nations = new Set(db.tables.get('nations')!.rows.map((r) => r[columnIndex(db.tables.get('nations')!, 'nationid')]));
    for (const row of links.rows) {
      expect(db.leagueIds!.has(toInt(row[at.list]))).toBe(true);
      expect(nations.has(row[at.nation])).toBe(true);
    }
    expect(poolLists(loadStockDb())).toEqual([]);
  });

  it('names two teams no table has, and no club of Africa', () => {
    expect(links.rows.filter((r) => !db.teamIds!.has(toInt(r[at.team]))).map((r) => r.join(' '))).toEqual(['76 130000 211', '76 130001 211']);
    const nations = db.tables.get('nations')!;
    const caf = new Set(nations.rows.filter((r) => r[columnIndex(nations, 'confederation')] === '3').map((r) => r[columnIndex(nations, 'nationid')]));
    expect(caf.size).toBe(54);
    // The five African rows are national teams (list 78): Cameroon, Congo DR, Egypt, Ghana, Morocco.
    expect(links.rows.filter((r) => caf.has(r[at.nation])).map((r) => r[at.list])).toEqual(['78', '78', '78', '78', '78']);
  });

  it('lists every team that plays in the league of a list; only list 76 has clubs that play elsewhere', () => {
    for (const { list, rows } of poolLists(db)) {
      const listed = new Set(links.rows.filter((r) => toInt(r[at.list]) === list).map((r) => toInt(r[at.team])));
      const playing = clubsOf(db, list);
      expect(playing.every((team) => listed.has(team)), `list ${list}`).toBe(true);
      // 24 of list 76's 38 play in league 76; 12 play in a real league and two are in no table.
      expect(rows - playing.length, `list ${list}`).toBe(list === 76 ? 14 : 0);
    }
  });

  it('gives the men\'s three lists one row in leagues.txt but for id, name, level and country', () => {
    const cells = (list: number): string[] => leagues.rows.find((r) => toInt(r[columnIndex(leagues, 'leagueid')]) === list)!
      .filter((_, i) => !['leagueid', 'leaguename', 'level', 'countryid'].includes(leagues.header[i]!));
    expect(cells(1003)).toEqual(cells(76));
    expect(cells(1014)).toEqual(cells(76));
    expect(lines(leagues).filter((l) => ['76', '1003', '2226'].includes(l.split('\t')[5]!))).toEqual([
      '0\t4\t211\t2\t2\t76\t2\t2\tRest of World Men\t0\t0\t0\t0',
      '0\t1\t225\t2\t2\t1003\t2\t2\tCONMEBOL Libertadores\t0\t0\t0\t0',
      '0\t1\t211\t2\t2\t2226\t2\t2\tRest of World Women\t0\t1\t0\t0',
    ]);
  });
});

describe('likeList: the stock list a new list is made like', () => {
  it('is a list of clubs of the same kind, a competition\'s own first', () => {
    expect(likeList(db, false)).toBe(76);
    expect(likeList(db, false, (list) => list === 1003 || list === 1014)).toBe(1003);
    expect(likeList(db, true)).toBe(2226);
    // Never a list of national teams, whatever is said to be a competition's own.
    expect(likeList(db, true, (list) => list === 2136)).toBe(2226);
    expect(likeList(loadStockDb(), false)).toBeNull();
  });
});

describe('addPool: the rows in teamnationlinks', () => {
  it('every stock list, taken out and written again, is the file on disk', () => {
    for (const { list } of poolLists(db)) {
      // The two rows of list 76 that name no team stay: a row CompForge writes names a team.
      const taken = links.rows.filter((r) => toInt(r[at.list]) === list && db.teamIds!.has(toInt(r[at.team])));
      const cut = replaceTables(db, [{ ...links, rows: links.rows.filter((r) => !taken.includes(r)) }]);
      expect(cut.tables.get('teamnationlinks')!.rows.length).toBe(174 - taken.length);
      // Given last first: the rows are put where their team ids belong.
      const clubs: PoolClub[] = taken.map((r) => ({ team: toInt(r[at.team]), nation: toInt(r[at.nation]) })).reverse();
      const made = addPool(cut, { list, clubs });
      expect(serializeTable(made.tables.get('teamnationlinks')!), `list ${list}`).toBe(onDisk('teamnationlinks'));
    }
  });

  it('writes a new list: a league row and a row for each club, and nothing else', () => {
    const made = addPool(withList, pool);
    const added = rowsOf(made).filter((r) => !rowsOf(db).includes(r));
    expect(added).toEqual([...pool.clubs].sort((a, b) => a.team - b.team).map((c) => `${LIST} ${c.team} ${c.nation}`));
    expect(rowsOf(made).filter((r) => !added.includes(r))).toEqual(rowsOf(db));
    // In teamid order, as stock is.
    const teams = made.tables.get('teamnationlinks')!.rows.map((r) => toInt(r[at.team]));
    expect(teams).toEqual([...teams].sort((a, b) => a - b));
    // Byte for byte: the file on disk with three lines more.
    let text = serializeTable(made.tables.get('teamnationlinks')!);
    for (const row of added) text = text.replace(`${row.split(' ').join('\t')}\r\n`, '');
    expect(text).toBe(onDisk('teamnationlinks'));
    // The list is a league like the Libertadores' list, under Rest of World.
    expect(lines(made.tables.get('leagues')!).filter((l) => !lines(leagues).includes(l))).toEqual(['0\t1\t211\t2\t2\t9005\t2\t2\tCAF Champions League\t0\t0\t0\t0']);
    expect(changedTables(db, made).map((t) => t.name).sort()).toEqual(['leagues', 'teamnationlinks']);
    expect(poolLists(made).find((l) => l.list === LIST)).toEqual({ list: LIST, name: 'CAF Champions League', women: false, international: false, rows: 3 });
  });

  it('never changes the database it is given', () => {
    const before = serializeTable(links);
    const made = addPool(withList, pool);
    expect(serializeTable(links)).toBe(before);
    expect(withList.tables.get('teamnationlinks')).toBe(links);
    expect(made.tables.get('teamnationlinks')).not.toBe(links);
    // Every other table is the very one that was passed in.
    for (const [name, table] of withList.tables) if (name !== 'teamnationlinks') expect(made.tables.get(name)).toBe(table);
  });

  it('gives the database back as it is for a pool with no club', () => {
    expect(addPool(withList, { list: LIST, clubs: [] })).toBe(withList);
  });

  it('says what to change when a pool cannot be written', () => {
    const cases: [PoolSpec, RegExp, Db?][] = [
      [pool, /list 9005 is not a league of leagues\.txt\. A list is a league there, so its row is written first/, db],
      [{ list: LIST, clubs: [{ team: 987654, nation: MOROCCO }] }, /team 987654 is not in teams\.txt/],
      [{ list: LIST, clubs: [{ team: saudi[0]!, nation: 9999 }] }, /nation 9999 is not in nations\.txt/],
      // Olympiacos are listed for Greece in the game's own Rest of World list.
      [{ list: LIST, clubs: [{ team: 280, nation: MOROCCO }] }, /team 280 already has a row in teamnationlinks\.txt \(list 76, nation 22\); a team has one row/],
      [{ list: LIST, clubs: [{ team: saudi[0]!, nation: MOROCCO }, { team: saudi[0]!, nation: SOUTH_AFRICA }] }, /team \d+ is listed twice/],
      [{ list: 0, clubs: [] }, /the list must be a league id, got 0/],
      [{ list: LIST, clubs: [{ team: saudi[0]! } as unknown as PoolClub] }, /needs the id of the nation it counts for/],
      [{ list: LIST, clubs: [7 as unknown as PoolClub] }, /is not a club of a pool/],
      [{ list: LIST, clubs: 'all' as unknown as PoolClub[] }, /"clubs" must be a list/],
    ];
    for (const [spec, message, given] of cases) {
      expect(() => addPool(given ?? withList, spec)).toThrow(message);
      expect(() => checkPool(given ?? withList, spec)).toThrow(/^addPool: /);
    }
    // A second pool cannot take a club of the first.
    const made = addPool(withList, pool);
    expect(() => addPool(made, { list: LIST, clubs: [pool.clubs[0]!] })).toThrow(/already has a row in teamnationlinks\.txt \(list 9005, nation 129\)/);
    expect(() => checkPool(withList, pool)).not.toThrow();
  });

  it('needs the tables it reads, and a table of the three columns it knows', () => {
    expect(() => addPool(loadStockDb(), pool)).toThrow(/teamnationlinks\.txt is not loaded/);
    const wider = replaceTables(withList, [{ ...links, header: [...links.header, 'grouping'], rows: links.rows.map((r) => [...r, '0']) }]);
    expect(() => addPool(wider, pool)).toThrow(/has a column this version does not know \(grouping\); what a new row needs there is not known/);
    const noNations = { ...withList, tables: new Map([...withList.tables].filter(([name]) => name !== 'nations')) };
    expect(() => addPool(noNations, pool)).toThrow(/nations\.txt is not loaded/);
  });
});

describe('a pool in a project', () => {
  const operations: Operation[] = [{ op: 'addLeague', spec: listRow }, { op: 'addPool', spec: pool }];

  it('is read from a project file and applied after its list\'s league row', () => {
    const project = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations })));
    expect(project.operations).toEqual(operations);
    const { db: made, applied } = applyDbOperations(db, project.operations);
    expect(applied.map((a) => a.text)).toEqual([
      'wrote league 9005 "CAF Champions League" into leagues.txt, made like league 1003',
      'wrote 3 clubs into teamnationlinks.txt under list 9005',
    ]);
    expect(serializeTable(made!.tables.get('teamnationlinks')!)).toBe(serializeTable(addPool(withList, pool).tables.get('teamnationlinks')!));
    // It is the database's, not compdata's.
    const model = stockModel();
    expect(applyOperations(model, project.operations)).toEqual([]);
  });

  it('says which operation cannot be applied', () => {
    expect(() => applyDbOperations(db, [operations[1]!])).toThrow(/^operation 1 \(addPool\): list 9005 is not a league of leagues\.txt/);
    expect(() => applyDbOperations(undefined, operations.slice(1))).toThrow(/operation 1 \(addPool\): it writes the teamnationlinks table, and no database tables are loaded/);
    expect(() => parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'addPool' }] })).toThrow(/operations\[0\]: "spec" must be an object/);
  });

  it('passes the validator, and a table that breaks its rules does not', () => {
    const model = stockModel();
    const tableIssues = (d: Db): string[] => validate(model, { db: d }).filter((i) => i.code.startsWith('db.')).map((i) => `${i.sev} ${i.code}: ${i.msg}`);
    expect(tableIssues(db)).toEqual([]);
    expect(tableIssues(addPool(withList, pool))).toEqual([]);
    const broken = (change: (rows: string[][]) => string[][]): string[] => tableIssues(replaceTables(db, [{ ...links, rows: change(links.rows.slice()) }]));
    // A team on two rows, a list that is no league, a nation that is not there.
    expect(broken((rows) => [...rows, ['76', '280', '22']])).toEqual([
      'error db.duplicate-id: teamnationlinks.txt has 1 teamid value on more than one row: 280 (lines 8, 176)',
    ]);
    expect(broken((rows) => [['9005', ...rows[0]!.slice(1)], ...rows.slice(1)])).toEqual([
      'error db.ref-missing: teamnationlinks.txt: 1 row names a league in leagueid that is not in leagues.txt: 9005 (line 2)',
    ]);
    expect(broken((rows) => [[rows[0]![0]!, rows[0]![1]!, '9999'], ...rows.slice(1)])).toEqual([
      'error db.ref-missing: teamnationlinks.txt: 1 row names a nation in nationid that is not in nations.txt: 9999 (line 2)',
    ]);
  });
});

describe('a cup that takes the clubs of a pool', () => {
  /** A cup under CAF whose pot takes two clubs of Morocco, one of South Africa and two of Greece. Its asset id is its list's id. */
  const cup: CustomSpec = {
    kind: 'custom', assetId: LIST, compType: 'CUP',
    stages: [{ type: 'setup', groups: [{ slots: 8, fill: [{ nation: MOROCCO, clubs: 2 }, { nation: SOUTH_AFRICA, clubs: 2 }, { nation: 22, clubs: 2 }] }] }],
  };
  const model = stockModel();
  const { comp } = addCompetition(model, resolvePath(model, 'CAF')!, cup);
  const greece = links.rows.filter((r) => r[at.nation] === '22' && r[at.list] === '76').map((r) => toInt(r[at.team]));
  const seated = (d: Db): { nation: number; teams: number[]; over: number; reading: string | null }[] =>
    resolveEntries(model, d).rows.filter((r) => r.comp === comp && r.rule.kind === 'nation')
      .map((r) => ({ nation: r.rule.kind === 'nation' ? r.rule.nation : NaN, teams: r.seated.map((s) => s.team), over: (r.asked ?? 0) - r.seated.length, reading: r.reading }));

  it('finds nobody of a nation no list has, and the clubs of the game\'s own lists', () => {
    expect(seated(db)).toEqual([
      { nation: MOROCCO, teams: [], over: 2, reading: 'confirmed' },
      { nation: SOUTH_AFRICA, teams: [], over: 2, reading: 'confirmed' },
      // Four Greek clubs are in list 76, and the row takes two: which two is the dry run's own order.
      { nation: 22, teams: greece.slice(0, 2), over: 0, reading: 'own' },
    ]);
    expect(greece.length).toBe(4);
  });

  it('takes the clubs of its own list, in the order of the file', () => {
    const made = addPool(withList, pool);
    const morocco = pool.clubs.filter((c) => c.nation === MOROCCO).map((c) => c.team).sort((a, b) => a - b);
    expect(seated(made)).toEqual([
      { nation: MOROCCO, teams: morocco, over: 0, reading: 'confirmed' },
      { nation: SOUTH_AFRICA, teams: [saudi[1]!], over: 1, reading: 'confirmed' },
      { nation: 22, teams: greece.slice(0, 2), over: 0, reading: 'own' },
    ]);
    // The order the clubs are taken in: its own list first, whatever the team ids are.
    const book = readNations(addPool(made, { list: LIST, clubs: [{ team: saudi[3]!, nation: 22 }] }))!;
    expect(nationPool(model, book, comp, 22).map((r) => r.list)).toEqual([LIST, 76, 76, 76, 76]);
    // The validator says which nation's pool is short, and nothing else is new.
    const short = validate(model, { db: made }).filter((i) => i.code === 'entry.pool-short').map((i) => i.msg);
    expect(short.length).toBe(1);
    expect(short[0]).toMatch(/asks for 2 clubs of nation 140, and the men's club lists of teamnationlinks\.txt have 1 of that nation/);
  });
});

describe('a club made for a pool', () => {
  it('plays in the league of its list and has its row there: league row, club, pool, in that order', () => {
    const whole = loadDbDir(DB_DIR, (name) => isValidatorTable(name) || isEntryTable(name) || isClubTable(name)).db;
    const like = saudi[0]!;
    let next = 88151;
    const laid = layOverSquad(clubSquad(whole, like), [], { nextPlayerId: () => next++ });
    const club: ClubSpec = { teamId: 20000, like, name: 'Wydad Stand-in', leagueId: LIST, tablePosition: 1, squad: laid.players.map((p) => p.spec) };
    const operations: Operation[] = [
      { op: 'addLeague', spec: listRow },
      { op: 'addClub', spec: club },
      { op: 'addPool', spec: { list: LIST, clubs: [{ team: 20000, nation: MOROCCO }] } },
    ];
    const { db: made } = applyDbOperations(whole, operations);
    expect(clubsOf(made!, LIST)).toEqual([20000]);
    expect(rowsOf(made!).filter((r) => r.startsWith(`${LIST} `))).toEqual([`${LIST} 20000 ${MOROCCO}`]);
    expect(validate(stockModel(), { db: made! }).filter((i) => i.sev === 'error')).toEqual([]);
    // The other way round the club is not there yet.
    expect(() => applyDbOperations(whole, [operations[0]!, operations[2]!, operations[1]!])).toThrow(/operation 2 \(addPool\): team 20000 is not in teams\.txt/);
    expect(() => addClub(whole, club)).toThrow(/league 9005 is not in leagues\.txt/);
  });
});
