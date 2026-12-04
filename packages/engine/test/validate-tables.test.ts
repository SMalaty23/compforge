/**
 * The validator's rules about FET's tables themselves (CLAUDE.md §4B, "Referential check
 * before export"). Stock passes all of them; every other test breaks one thing in a copy
 * of a stock table and looks for exactly that.
 */
import { describe, expect, it } from 'vitest';
import {
  addClub, clubSquad, columnIndex, layOverSquad, replaceTables, validate,
  type ClubSpec, type Db, type Issue, type Table,
} from '../src/index.ts';
import { loadClubDb, loadStockDb, stockModel } from './helpers.ts';

const TABLE_RULES = /^(db|squad)\./;
const model = stockModel();

function tableIssues(db: Db): Issue[] {
  return validate(model, { db }).filter((i) => TABLE_RULES.test(i.code));
}

/** The database with one table changed: `change` gets a copy of its rows and of the header's column finder. */
function withTable(db: Db, name: string, change: (rows: string[][], at: (column: string) => number) => string[][] | void): Db {
  const table = db.tables.get(name)!;
  const rows = table.rows.slice();
  const next = change(rows, (column) => {
    const i = columnIndex(table, column);
    if (i === -1) throw new Error(`${name}: no column ${column}`);
    return i;
  });
  const changed: Table = { ...table, rows: next ?? rows };
  return replaceTables(db, [changed]);
}

const set = (row: readonly string[], at: number, value: string): string[] => row.map((cell, i) => (i === at ? value : cell));
/** The line of a row as a message writes it: the header is line 1, and thousands are set apart. */
const line = (rowIndex: number): string => (rowIndex + 2).toLocaleString('en-US');

/** A club made like one of the game, under its like-club's names. */
function again(db: Db, like: number, teamId: number, firstPlayer: number): ClubSpec {
  let next = firstPlayer;
  const laid = layOverSquad(clubSquad(db, like), [], { nextPlayerId: () => next++ });
  return { teamId, like, name: `Made like ${like}`, leagueId: 350, tablePosition: 19, squad: laid.players.map((p) => p.spec) };
}

describe('the stock tables', () => {
  const db = loadClubDb();

  it('pass every rule', () => {
    expect(tableIssues(db)).toEqual([]);
    // The same database gives the same issues with and without the tables being looked at.
    const { tables: _tables, ...lookups } = db;
    expect(validate(model, { db })).toEqual(validate(model, { db: lookups }));
  });

  it('pass with only the tables the validator always loads', () => {
    expect(tableIssues(loadStockDb())).toEqual([]);
  });

  it('have players in two teams, but never in two clubs a competition can take', () => {
    const links = db.tables.get('teamplayerlinks')!;
    const player = columnIndex(links, 'playerid');
    const count = new Map<string, number>();
    for (const row of links.rows) count.set(row[player]!, (count.get(row[player]!) ?? 0) + 1);
    // A club and a national team, a club and the free agents, several "Classic" teams.
    expect([...count.values()].filter((n) => n > 1).length).toBeGreaterThan(1000);
    expect(tableIssues(db).filter((i) => i.code === 'squad.two-clubs')).toEqual([]);
  });

  it('have 13 teams with no eleven, whose role cells in teams.txt name nobody of a squad', () => {
    const teams = db.tables.get('teams')!;
    const sheets = db.tables.get('default_teamsheets')!;
    const empty = sheets.rows.filter((r) => r[columnIndex(sheets, 'captainid')] === '-1').map((r) => r[columnIndex(sheets, 'teamid')]);
    expect(empty.length).toBe(13);
    const captains = teams.rows.filter((r) => empty.includes(r[columnIndex(teams, 'teamid')])).map((r) => r[columnIndex(teams, 'captainid')]);
    expect(new Set(captains)).toEqual(new Set(['1']));
  });
});

describe('a club CompForge made', () => {
  const db = loadClubDb();

  it('passes every rule', () => {
    const one = addClub(db, again(db, 605, 20000, 88151));
    expect(tableIssues(one)).toEqual([]);
    const two = addClub(one, again(one, 112139, 20001, 88300));
    expect(tableIssues(two)).toEqual([]);
  });
});

describe('what the rules catch', () => {
  const db = loadClubDb();

  it('an id on two rows', () => {
    const broken = withTable(db, 'teams', (rows) => { rows.push(rows[4]!.slice()); });
    const issues = tableIssues(broken);
    expect(issues.map((i) => i.code)).toEqual(['db.duplicate-id']);
    const id = db.tables.get('teams')!.rows[4]![columnIndex(db.tables.get('teams')!, 'teamid')];
    expect(issues[0]).toMatchObject({ sev: 'error', file: 'db', id: null, line: 872 });
    expect(issues[0]!.msg).toBe(`teams.txt has 1 teamid value on more than one row: ${id} (lines 6, 872)`);
  });

  it('two rows for one team in a table that has one each', () => {
    const broken = withTable(db, 'default_teamsheets', (rows) => { rows.push(rows[0]!.slice()); });
    expect(tableIssues(broken).map((i) => [i.code, i.msg.split(':')[0]])).toEqual([['db.duplicate-id', 'default_teamsheets.txt has 1 teamid value on more than one row']]);
  });

  it('leaves the formations alone that belong to no team', () => {
    const formations = db.tables.get('formations')!;
    const team = columnIndex(formations, 'teamid');
    expect(formations.rows.filter((r) => r[team] === '-1').length).toBe(29);
  });

  it('a team without its row in a table that has one for every team', () => {
    const without = (name: string): Issue[] => tableIssues(withTable(db, name, (rows, at) => rows.filter((r) => r[at('teamid')] !== '605')));
    for (const name of ['leagueteamlinks', 'teamstadiumlinks', 'defaultteamdata', 'formations', 'default_mentalities']) {
      const issues = without(name);
      expect(issues.map((i) => i.code), name).toEqual(['db.row-missing']);
      expect(issues[0]!.msg, name).toBe(`1 team of teams.txt has no row in ${name}.txt, where every team has one: Al Hilal (team 605)`);
    }
    // Without its sheet nobody is named for a job, so the role cells of teams.txt are not read either.
    expect(without('default_teamsheets').map((i) => i.code)).toEqual(['db.row-missing']);
  });

  it('a team with no home kit', () => {
    const broken = withTable(db, 'teamkits', (rows, at) => rows.filter((r) => !(r[at('teamtechid')] === '605' && r[at('teamkittypetechid')] === '0')));
    const issues = tableIssues(broken);
    expect(issues.map((i) => i.code)).toEqual(['db.row-missing']);
    expect(issues[0]!.msg).toBe('1 team of teams.txt has no home kit in teamkits.txt (a row with teamkittypetechid 0): Al Hilal (team 605)');
  });

  it('a row that names a player, a team, a league or a name that is not there', () => {
    const cases: [table: string, column: string, what: string][] = [
      ['teamplayerlinks', 'teamid', 'a team in teamid that is not in teams.txt'],
      ['leagueteamlinks', 'leagueid', 'a league in leagueid that is not in leagues.txt'],
      ['leagueteamlinks', 'prevleagueid', 'a league in prevleagueid that is not in leagues.txt'],
      ['teams', 'rivalteam', 'a team in rivalteam that is not in teams.txt'],
      ['players', 'firstnameid', 'a name in firstnameid that is not in playernames.txt'],
      ['players', 'playerjerseynameid', 'a name in playerjerseynameid that is not in playernames.txt'],
      ['players', 'nationality', 'a nation in nationality that is not in nations.txt'],
    ];
    for (const [table, column, what] of cases) {
      const broken = withTable(db, table, (rows, at) => { rows[2] = set(rows[2]!, at(column), '999999999'); });
      const issues = tableIssues(broken).filter((i) => i.code === 'db.ref-missing');
      expect(issues.length, `${table}.${column}`).toBe(1);
      expect(issues[0]!.msg, `${table}.${column}`).toBe(`${table}.txt: 1 row names ${what}: 999999999 (line 4)`);
      expect(issues[0]!.line).toBe(4);
    }
  });

  it('a squad row for a player who is not in players.txt, and the sheet that still names the player it was', () => {
    const links = db.tables.get('teamplayerlinks')!;
    const row = links.rows.findIndex((r) => r[columnIndex(links, 'teamid')] === '605');
    const was = links.rows[row]![columnIndex(links, 'playerid')]!;
    const broken = withTable(db, 'teamplayerlinks', (rows, at) => { rows[row] = set(rows[row]!, at('playerid'), '999999999'); });
    const issues = tableIssues(broken);
    // He is Al Hilal's goalkeeper: in place 0 of the sheet and of the tactics, and named for no job.
    expect(issues.map((i) => [i.code, i.msg.split(' ')[0]])).toEqual([['db.ref-missing', 'teamplayerlinks.txt:'], ['squad.outside', 'default_teamsheets.txt'], ['squad.outside', 'default_mentalities.txt']]);
    expect(issues[0]!.msg).toBe(`teamplayerlinks.txt: 1 row names a player in playerid that is not in players.txt: 999999999 (line ${line(row)})`);
    expect(issues[1]!.msg).toBe(`default_teamsheets.txt names 1 team a player who is not in its squad (teamplayerlinks.txt): Al Hilal (team 605): player ${was} in place 0`);
  });

  it('a player on a team sheet, in the tactics or named for a job who is not in the squad', () => {
    const stranger = '158023'; // a player of another club
    const sheet = tableIssues(withTable(db, 'default_teamsheets', (rows, at) => {
      const i = rows.findIndex((r) => r[at('teamid')] === '605');
      rows[i] = set(set(rows[i]!, at('playerid5'), stranger), at('captainid'), stranger);
    }));
    expect(sheet.map((i) => i.code)).toEqual(['squad.outside']);
    expect(sheet[0]!.msg).toBe(`default_teamsheets.txt names 1 team a player who is not in its squad (teamplayerlinks.txt): Al Hilal (team 605): player ${stranger} in place 5, player ${stranger} as captainid`);

    const tactics = tableIssues(withTable(db, 'default_mentalities', (rows, at) => {
      const i = rows.findIndex((r) => r[at('teamid')] === '605');
      rows[i] = set(rows[i]!, at('playerid10'), stranger);
    }));
    expect(tactics.map((i) => i.msg)).toEqual([`default_mentalities.txt names 1 team a player who is not in its squad (teamplayerlinks.txt): Al Hilal (team 605): player ${stranger} in place 10`]);

    const roles = tableIssues(withTable(db, 'teams', (rows, at) => {
      const i = rows.findIndex((r) => r[at('teamid')] === '605');
      rows[i] = set(rows[i]!, at('penaltytakerid'), stranger);
    }));
    expect(roles.map((i) => i.msg)).toEqual([`teams.txt names 1 team a player who is not in its squad (teamplayerlinks.txt): Al Hilal (team 605): player ${stranger} as penaltytakerid`]);
  });

  it('a player twice in one team', () => {
    const links = db.tables.get('teamplayerlinks')!;
    const row = links.rows.findIndex((r) => r[columnIndex(links, 'teamid')] === '605');
    const player = links.rows[row]![columnIndex(links, 'playerid')];
    const broken = withTable(db, 'teamplayerlinks', (rows, at) => { rows.push(set(rows[row]!, at('artificialkey'), '999999')); });
    const issues = tableIssues(broken);
    expect(issues.map((i) => i.code)).toEqual(['squad.twice']);
    expect(issues[0]!.msg).toBe(`teamplayerlinks.txt has a player twice in one team: player ${player} in Al Hilal (team 605) (line ${line(links.rows.length)})`);
  });

  it('a player in two clubs', () => {
    const links = db.tables.get('teamplayerlinks')!;
    const row = links.rows.findIndex((r) => r[columnIndex(links, 'teamid')] === '605');
    const player = links.rows[row]![columnIndex(links, 'playerid')];
    // The same player in Al Nassr as well.
    const broken = withTable(db, 'teamplayerlinks', (rows, at) => { rows.push(set(set(rows[row]!, at('artificialkey'), '999999'), at('teamid'), '112139')); });
    const issues = tableIssues(broken);
    expect(issues.map((i) => i.code)).toEqual(['squad.two-clubs']);
    expect(issues[0]!.msg).toBe(`1 player is in the squads of two clubs (teamplayerlinks.txt): player ${player} in Al Hilal (team 605) and ${db.tables.get('teams')!.rows.find((r) => r[columnIndex(db.tables.get('teams')!, 'teamid')] === '112139')![columnIndex(db.tables.get('teams')!, 'teamname')]} (team 112139)`);
  });

  it('names five and counts the rest', () => {
    const broken = withTable(db, 'teams', (rows, at) => rows.map((r, i) => (i < 8 ? set(r, at('rivalteam'), '999999999') : r)));
    const issues = tableIssues(broken);
    expect(issues.map((i) => i.code)).toEqual(['db.ref-missing']);
    expect(issues[0]!.msg).toBe('teams.txt: 8 rows name a team in rivalteam that is not in teams.txt: 999999999 (line 2); 999999999 (line 3); 999999999 (line 4); 999999999 (line 5); 999999999 (line 6); and 3 more');
  });

  it('checks what it can when a table is not loaded', () => {
    const small = loadStockDb();
    const broken = withTable(small, 'leagueteamlinks', (rows, at) => rows.filter((r) => r[at('teamid')] !== '605'));
    expect(tableIssues(broken).map((i) => i.msg)).toEqual(['1 team of teams.txt has no row in leagueteamlinks.txt, where every team has one: Al Hilal (team 605)']);
    // A table that lacks a column a rule reads is left alone, never thrown at.
    const teams = small.tables.get('teams')!;
    const bare: Table = { ...teams, header: ['teamname'], rows: teams.rows.map((r) => [r[columnIndex(teams, 'teamname')]!]) };
    expect(tableIssues(replaceTables(small, [bare]))).toEqual([]);
  });
});
