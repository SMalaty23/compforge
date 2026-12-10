/**
 * A club written into FET's database tables (CLAUDE.md §4B): a copy of a club that exists,
 * with ids of its own in every table that is keyed by a team, and a squad of copied players.
 *
 * Checked against the reference tables: a stock club made again like itself is that club
 * again but for the ids and the cells that are meant to differ, and every table that is
 * written differs from the one that was read in exactly the rows that were added.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addClub, changedTables, checkClub, CLUB_TABLES, clubSquad, columnIndex, isClubTable, layOverSquad, missingClubTables, positionGroup, replaceTables, serializeTable, toInt,
  type ClubSpec, type Db, type Table,
} from '../src/index.ts';
import { DB_DIR, loadClubDb } from './helpers.ts';

const db = loadClubDb();
const table = (name: string, from: Db = db): Table => from.tables.get(name)!;
const cell = (t: Table, row: readonly string[], column: string): string => row[columnIndex(t, column)] ?? '';
const ints = (t: Table, column: string): number[] => t.rows.map((r) => toInt(r[columnIndex(t, column)]));
const inOrder = (xs: readonly number[]): boolean => xs.every((x, i) => i === 0 || xs[i - 1]! <= x);
const onDisk = (name: string): string => readFileSync(path.join(DB_DIR, `${name}.txt`), 'utf8');

/** The rows of a table that belong to a team or a player. */
function rowsOf(from: Db, name: string, column: string, id: number): string[][] {
  const t = table(name, from);
  const at = columnIndex(t, column);
  return t.rows.filter((r) => toInt(r[at]) === id);
}

/** The columns in which two rows of a table differ. */
function differing(t: Table, a: readonly string[], b: readonly string[]): string[] {
  return t.header.filter((_, i) => a[i] !== b[i]);
}

const TAKERS = ['captainid', 'penaltytakerid', 'freekicktakerid', 'leftfreekicktakerid', 'rightfreekicktakerid', 'leftcornerkicktakerid', 'rightcornerkicktakerid', 'longkicktakerid'];
const COUNTERS = [
  'nummatchesplayed', 'homewins', 'homedraws', 'homelosses', 'homegf', 'homega', 'awaywins', 'awaydraws', 'awaylosses', 'awaygf', 'awayga',
  'points', 'teamform', 'teamshortform', 'teamlongform', 'lastgameresult', 'highestpossible', 'highestprobable',
];
const FLAGS = ['yettowin', 'unbeatenleague', 'unbeatenhome', 'unbeatenaway'];
const PLAYER_COUNTERS = ['isamongtopscorers', 'isamongtopscorersinteam', 'leaguegoals', 'leaguegoalsprevmatch', 'leaguegoalsprevthreematches', 'istopscorer', 'leagueappearances', 'yellows', 'reds', 'injury'];
const HEAD = ['hashighqualityhead', 'headclasscode', 'headvariation', 'facepsdlayer0', 'facepsdlayer1', 'headassetid'];
const SLOTS = Array.from({ length: 52 }, (_, i) => `playerid${i}`);

const AL_HILAL = 605;
const NEW_TEAM = 20000;
const NEW_PLAYER = 88151;

/** A club made like `like` with every player of it under his own name: the like-club again, under new ids. */
function again(like: number, teamId = NEW_TEAM, firstPlayer = NEW_PLAYER): ClubSpec {
  const team = rowsOf(db, 'teams', 'teamid', like)[0]!;
  const link = rowsOf(db, 'leagueteamlinks', 'teamid', like)[0]!;
  let next = firstPlayer;
  const laid = layOverSquad(clubSquad(db, like), [], { nextPlayerId: () => next++ });
  return {
    teamId,
    like,
    name: cell(table('teams'), team, 'teamname'),
    leagueId: toInt(cell(table('leagueteamlinks'), link, 'leagueid')),
    tablePosition: toInt(cell(table('leagueteamlinks'), link, 'currenttableposition')),
    champion: cell(table('leagueteamlinks'), link, 'champion') === '1',
    squad: laid.players.map((p) => p.spec),
  };
}

describe('what the stock tables are', () => {
  it('has the club tables, and each in the order addClub keeps', () => {
    expect(missingClubTables(db)).toEqual([]);
    expect(CLUB_TABLES.every((name) => isClubTable(name))).toBe(true);
    expect(isClubTable('Players')).toBe(true);
    expect(isClubTable('leagues')).toBe(false);
    expect(isClubTable('stadiums')).toBe(false);
    for (const [name, column] of [
      ['teams', 'teamid'], ['leagueteamlinks', 'artificialkey'], ['teamstadiumlinks', 'teamid'], ['formations', 'formationid'], ['default_mentalities', 'mentalityid'],
      ['default_teamsheets', 'teamid'], ['defaultteamdata', 'teamid'], ['teamplayerlinks', 'artificialkey'], ['players', 'playerid'], ['playernames', 'nameid'],
    ] as const) {
      expect(inOrder(ints(table(name), column)), `${name} by ${column}`).toBe(true);
    }
    const kits = table('teamkits');
    const kitKeys = kits.rows.map((r) => toInt(cell(kits, r, 'teamtechid')) * 100 + toInt(cell(kits, r, 'teamkittypetechid')));
    expect(inOrder(kitKeys)).toBe(true);
  });

  it('gives every team one row in each table that is keyed by a team, and its own id as asset id', () => {
    const teams = ints(table('teams'), 'teamid');
    expect(teams.length).toBe(870);
    expect(table('teams').rows.every((r) => cell(table('teams'), r, 'assetid') === cell(table('teams'), r, 'teamid'))).toBe(true);
    for (const name of ['leagueteamlinks', 'teamstadiumlinks', 'formations', 'default_mentalities', 'default_teamsheets', 'defaultteamdata']) {
      const counts = new Map<number, number>();
      for (const id of ints(table(name), 'teamid')) counts.set(id, (counts.get(id) ?? 0) + 1);
      expect(teams.every((id) => counts.get(id) === 1), name).toBe(true);
    }
  });

  it('has room for new clubs from 20000 and for new players from 88151', () => {
    const teamIds = new Set([
      ...ints(table('teams'), 'teamid'), ...ints(table('teamkits'), 'teamtechid'), ...ints(table('leagueteamlinks'), 'teamid'), ...ints(table('teamstadiumlinks'), 'teamid'),
      ...ints(table('teamplayerlinks'), 'teamid'), ...ints(table('formations'), 'teamid'),
    ]);
    expect([...teamIds].filter((id) => id >= 16832 && id <= 100080)).toEqual([]);
    const playerIds = new Set([...ints(table('players'), 'playerid'), ...ints(table('teamplayerlinks'), 'playerid')]);
    expect([...playerIds].filter((id) => id >= 88151 && id <= 116023)).toEqual([]);
  });

  it('names a generic head the same way for every player who has one', () => {
    const players = table('players');
    const generic = players.rows.filter((r) => cell(players, r, 'hashighqualityhead') === '0' && cell(players, r, 'headclasscode') === '1');
    expect(generic.length).toBe(17420);
    for (const column of ['headvariation', 'facepsdlayer0', 'facepsdlayer1']) expect(generic.every((r) => cell(players, r, column) === '0'), column).toBe(true);
    expect(generic.every((r) => cell(players, r, 'headassetid') === cell(players, r, 'playerid'))).toBe(true);
    // No name is in the table twice, and name 0 is the empty one.
    const names = table('playernames').rows.map((r) => cell(table('playernames'), r, 'name'));
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe('');
    expect(cell(table('playernames'), table('playernames').rows[0]!, 'nameid')).toBe('0');
  });
});

describe('clubSquad: a club as the model for a new one', () => {
  const squad = clubSquad(db, AL_HILAL);

  it('lists the players in the order of the team sheet', () => {
    expect(squad.length).toBe(32);
    expect(squad.slice(0, 11).map((m) => m.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(inOrder(squad.map((m) => m.slot))).toBe(true);
    expect(squad[0]).toMatchObject({ playerId: 209981, slot: 0, needed: true, group: 'GK', number: 37, overall: 82 });
    // The eleven and the bench are needed; a reserve is not.
    expect(squad.filter((m) => m.needed).length).toBe(23);
    expect(squad.filter((m) => m.needed).every((m) => m.slot < 23)).toBe(true);
    expect(squad.every((m) => m.name !== '' && m.group !== null)).toBe(true);
  });

  it('reads the four groups off the position codes', () => {
    expect([0, 1, 8, 9, 19, 20, 27, 28, 29, -1].map(positionGroup)).toEqual(['GK', 'DF', 'DF', 'MF', 'MF', 'FW', 'FW', null, null, null]);
    const count = (g: string): number => squad.filter((m) => m.group === g).length;
    expect(count('GK') + count('DF') + count('MF') + count('FW')).toBe(32);
    expect(count('GK')).toBeGreaterThanOrEqual(2);
  });

  it('is empty for a club with no players, and says which tables it needs', () => {
    expect(clubSquad(db, 987654)).toEqual([]);
    const few = replaceTables(db, []);
    few.tables.delete('players');
    expect(() => clubSquad(few, AL_HILAL)).toThrow(/players\.txt is not loaded/);
  });
});

describe('addClub: a stock club made again like itself', () => {
  // Every seventh club of the game, and all eighteen of the Saudi league (the like-clubs for Egypt).
  const saudi = rowsOf(db, 'leagueteamlinks', 'leagueid', 350).map((r) => toInt(cell(table('leagueteamlinks'), r, 'teamid')));
  const clubs = [...new Set([...ints(table('teams'), 'teamid').filter((_, i) => i % 7 === 0), ...saudi])];

  it('is that club again but for its ids', () => {
    expect(saudi.length).toBe(18);
    for (const like of clubs) {
      const spec = again(like);
      const made = addClub(db, spec);
      const copy = new Map(spec.squad.map((p) => [p.like, p.playerId]));
      const mapped = (value: string): string => String(copy.get(toInt(value)) ?? value);
      const where = `club ${like}`;

      // teams: its id, and the captain and the takers are its own players
      const teams = table('teams');
      const wasTeam = rowsOf(db, 'teams', 'teamid', like)[0]!;
      const isTeam = rowsOf(made, 'teams', 'teamid', NEW_TEAM)[0]!;
      expect(differing(teams, wasTeam, isTeam).filter((c) => c !== 'teamid' && c !== 'assetid' && !TAKERS.includes(c)), where).toEqual([]);
      for (const taker of TAKERS) expect(cell(teams, isTeam, taker), `${where} ${taker}`).toBe(mapped(cell(teams, wasTeam, taker)));
      // Its own id, as every stock team has (Samer, 9 Dec 2026).
      expect(cell(teams, isTeam, 'assetid'), where).toBe(String(NEW_TEAM));

      // leagueteamlinks: the next key, and nothing played
      const links = table('leagueteamlinks');
      const wasLink = rowsOf(db, 'leagueteamlinks', 'teamid', like)[0]!;
      const isLink = rowsOf(made, 'leagueteamlinks', 'teamid', NEW_TEAM)[0]!;
      const allowed = ['artificialkey', 'teamid', 'prevleagueid', ...COUNTERS, ...FLAGS];
      expect(differing(links, wasLink, isLink).filter((c) => !allowed.includes(c)), where).toEqual([]);
      expect(cell(links, isLink, 'artificialkey'), where).toBe('897');
      expect(cell(links, isLink, 'prevleagueid'), where).toBe(cell(links, isLink, 'leagueid'));
      expect(COUNTERS.every((c) => cell(links, isLink, c) === '0'), where).toBe(true);
      if (cell(links, wasLink, 'nummatchesplayed') === '0') expect(FLAGS.map((f) => cell(links, isLink, f)), where).toEqual(FLAGS.map((f) => cell(links, wasLink, f)));
      else expect(FLAGS.map((f) => cell(links, isLink, f)), where).toEqual(['1', '1', '1', '1']);

      // one row per team, the like-club's with the new id
      for (const name of ['teamstadiumlinks', 'defaultteamdata']) {
        expect(differing(table(name), rowsOf(db, name, 'teamid', like)[0]!, rowsOf(made, name, 'teamid', NEW_TEAM)[0]!), `${where} ${name}`).toEqual(['teamid']);
      }
      const isFormation = rowsOf(made, 'formations', 'teamid', NEW_TEAM)[0]!;
      expect(differing(table('formations'), rowsOf(db, 'formations', 'teamid', like)[0]!, isFormation).sort(), where).toEqual(['formationid', 'teamid']);
      expect(cell(table('formations'), isFormation, 'formationid'), where).toBe('907');

      // tactics and the team sheet: the same places, held by the copies
      const mentalities = table('default_mentalities');
      const wasMentality = rowsOf(db, 'default_mentalities', 'teamid', like)[0]!;
      const isMentality = rowsOf(made, 'default_mentalities', 'teamid', NEW_TEAM)[0]!;
      expect(cell(mentalities, isMentality, 'mentalityid'), where).toBe('870');
      for (const column of mentalities.header) {
        if (column === 'mentalityid' || column === 'teamid') continue;
        expect(cell(mentalities, isMentality, column), `${where} ${column}`).toBe(/^playerid\d+$/.test(column) ? mapped(cell(mentalities, wasMentality, column)) : cell(mentalities, wasMentality, column));
      }
      const sheets = table('default_teamsheets');
      const wasSheet = rowsOf(db, 'default_teamsheets', 'teamid', like)[0]!;
      const isSheet = rowsOf(made, 'default_teamsheets', 'teamid', NEW_TEAM)[0]!;
      for (const column of sheets.header) {
        if (column === 'teamid' || SLOTS.slice(23).includes(column)) continue;
        expect(cell(sheets, isSheet, column), `${where} ${column}`).toBe(SLOTS.includes(column) || TAKERS.includes(column) ? mapped(cell(sheets, wasSheet, column)) : cell(sheets, wasSheet, column));
      }
      // Every player is on the sheet once, in the order of the squad.
      const onSheet = SLOTS.map((s) => toInt(cell(sheets, isSheet, s))).filter((id) => id >= NEW_PLAYER);
      expect(onSheet, where).toEqual(spec.squad.map((p) => p.playerId));

      // kits: the like-club's, under new ids
      const kits = table('teamkits');
      const wasKits = rowsOf(db, 'teamkits', 'teamtechid', like);
      const isKits = rowsOf(made, 'teamkits', 'teamtechid', NEW_TEAM);
      expect(isKits.length, where).toBe(wasKits.length);
      isKits.forEach((kit, i) => {
        expect(differing(kits, wasKits[i]!, kit).sort(), where).toEqual(['teamkitid', 'teamtechid']);
        expect(cell(kits, kit, 'teamkitid'), where).toBe(String(18985 + i));
      });

      // the squad: a link row and a player row for everybody
      const squads = table('teamplayerlinks');
      const wasSquad = new Map(rowsOf(db, 'teamplayerlinks', 'teamid', like).map((r) => [toInt(cell(squads, r, 'playerid')), r]));
      const isSquad = rowsOf(made, 'teamplayerlinks', 'teamid', NEW_TEAM);
      expect(isSquad.map((r) => toInt(cell(squads, r, 'playerid'))), where).toEqual(spec.squad.map((p) => p.playerId));
      const players = table('players');
      const playerRows = new Map(table('players', made).rows.map((r) => [toInt(cell(players, r, 'playerid')), r]));
      isSquad.forEach((row, i) => {
        const p = spec.squad[i]!;
        const was = wasSquad.get(p.like)!;
        const linkAllowed = ['artificialkey', 'teamid', 'playerid', 'jerseynumber', ...PLAYER_COUNTERS];
        expect(differing(squads, was, row).filter((c) => !linkAllowed.includes(c)), where).toEqual([]);
        expect(cell(squads, row, 'artificialkey'), where).toBe(String(23594 + i));
        expect(cell(squads, row, 'jerseynumber'), where).toBe(String(p.number));
        expect(PLAYER_COUNTERS.every((c) => cell(squads, row, c) === '0'), where).toBe(true);
        const likePlayer = playerRows.get(p.like)!;
        const player = playerRows.get(p.playerId)!;
        expect(differing(players, likePlayer, player).filter((c) => c !== 'playerid' && !HEAD.includes(c)), where).toEqual([]);
        expect(HEAD.map((c) => cell(players, player, c)), where).toEqual(['0', '1', '0', '0', '0', String(p.playerId)]);
      });
      // Nobody has a new name, so the names are left alone.
      expect(made.tables.get('playernames'), where).toBe(db.tables.get('playernames'));
    }
  });

  it('keeps every table in the order stock has it, and adds nothing but its own rows', () => {
    const spec = again(AL_HILAL);
    const made = addClub(db, spec);
    for (const [name, column] of [
      ['teams', 'teamid'], ['leagueteamlinks', 'artificialkey'], ['teamstadiumlinks', 'teamid'], ['formations', 'formationid'], ['default_mentalities', 'mentalityid'],
      ['default_teamsheets', 'teamid'], ['defaultteamdata', 'teamid'], ['teamplayerlinks', 'artificialkey'], ['players', 'playerid'],
    ] as const) {
      expect(inOrder(ints(table(name, made), column)), `${name} by ${column}`).toBe(true);
    }
    const kits = table('teamkits', made);
    expect(inOrder(kits.rows.map((r) => toInt(cell(kits, r, 'teamtechid')) * 100 + toInt(cell(kits, r, 'teamkittypetechid'))))).toBe(true);
    // Take the new rows out again and every table is the file on disk, byte for byte.
    const added: Record<string, number> = {};
    for (const name of CLUB_TABLES) {
      const before = new Set(table(name).rows);
      const after = table(name, made);
      const kept = after.rows.filter((r) => before.has(r));
      added[name] = after.rows.length - kept.length;
      expect(serializeTable({ ...after, rows: kept }), name).toBe(onDisk(name));
    }
    expect(added).toEqual({
      teams: 1, leagueteamlinks: 1, teamstadiumlinks: 1, teamkits: 3, formations: 1, default_mentalities: 1, default_teamsheets: 1, defaultteamdata: 1,
      teamplayerlinks: 32, players: 32, playernames: 0,
    });
    expect(changedTables(db, made).map((t) => t.name).sort()).toEqual([...CLUB_TABLES].filter((n) => n !== 'playernames').sort());
  });

  it('leaves the loaded database as it was read from disk', () => {
    addClub(db, again(AL_HILAL));
    for (const name of CLUB_TABLES) expect(serializeTable(table(name)), name).toBe(onDisk(name));
    expect(db.teamIds!.has(NEW_TEAM)).toBe(false);
  });

  it('counts the club in its league and knows its id', () => {
    const made = addClub(db, again(AL_HILAL));
    expect(made.teamIds!.has(NEW_TEAM)).toBe(true);
    expect(made.leagueSizes!.get(350)).toBe(19);
    expect(db.leagueSizes!.get(350)).toBe(18);
  });
});

describe('addClub: a club of its own', () => {
  const base = again(AL_HILAL);
  /** Three numbers nobody of Al Hilal wears. */
  const free = Array.from({ length: 99 }, (_, i) => i + 1).filter((n) => !base.squad.some((p) => p.number === n)).slice(0, 3);
  /** Al Ahly, like Al Hilal: the first three players have names of their own, the rest stay as they are. */
  const spec: ClubSpec = {
    ...base,
    name: 'Al Ahly',
    leagueId: 350,
    tablePosition: 19,
    lastPosition: 2,
    champion: true,
    colors: ['#c8102e', '#ffffff'],
    founded: 1907,
    rival: 112139,
    squad: base.squad.map((p, i) => {
      if (i === 0) return { ...p, number: free[0]!, name: { first: 'Mohamed', last: 'El Shenawy' }, nationality: 111 };
      if (i === 1) return { ...p, number: free[1]!, name: { first: 'Zizo', last: 'Zizo', common: 'Zizo' }, nationality: 111 };
      if (i === 2) return { ...p, number: free[2]!, name: { first: 'Ahmed', last: 'Qqqzz', jersey: 'A. Qqqzz' } };
      return p;
    }),
  };
  const made = addClub(db, spec);

  it('writes its own name, colours, year, rival and places', () => {
    const teams = table('teams');
    const was = rowsOf(db, 'teams', 'teamid', AL_HILAL)[0]!;
    const is = rowsOf(made, 'teams', 'teamid', NEW_TEAM)[0]!;
    expect(differing(teams, was, is).filter((c) => !TAKERS.includes(c)).sort()).toEqual([
      'assetid', 'foundationyear', 'teamcolor1b', 'teamcolor1g', 'teamcolor1r', 'teamid', 'teamname',
    ]);
    expect(['teamname', 'foundationyear', 'rivalteam', 'assetid'].map((c) => cell(teams, is, c))).toEqual(['Al Ahly', '1907', '112139', String(NEW_TEAM)]);
    expect(['teamcolor1r', 'teamcolor1g', 'teamcolor1b', 'teamcolor2r', 'teamcolor2g', 'teamcolor2b'].map((c) => cell(teams, is, c))).toEqual(['200', '16', '46', '255', '255', '255']);
    // The third colour was not given: it is still the like-club's.
    expect(['teamcolor3r', 'teamcolor3g', 'teamcolor3b'].map((c) => cell(teams, is, c))).toEqual(['1', '1', '153']);
    const links = table('leagueteamlinks');
    const link = rowsOf(made, 'leagueteamlinks', 'teamid', NEW_TEAM)[0]!;
    expect(['leagueid', 'prevleagueid', 'currenttableposition', 'previousyeartableposition', 'champion'].map((c) => cell(links, link, c))).toEqual(['350', '350', '19', '2', '1']);
  });

  it('has the league it finished last season in, when it came up or went down', () => {
    // Stock has it so: a club that changed league keeps the league it came from and its place there.
    const promoted = addClub(db, { ...spec, lastLeagueId: 14, lastPosition: 1, champion: true });
    const links = table('leagueteamlinks');
    const link = rowsOf(promoted, 'leagueteamlinks', 'teamid', NEW_TEAM)[0]!;
    expect(['leagueid', 'prevleagueid', 'previousyeartableposition', 'champion'].map((c) => cell(links, link, c))).toEqual(['350', '14', '1', '1']);
    // Nothing else of the club is another: the two files differ in that one cell.
    const own = rowsOf(made, 'leagueteamlinks', 'teamid', NEW_TEAM)[0]!;
    expect(differing(links, own, link).sort()).toEqual(['previousyeartableposition', 'prevleagueid']);
  });

  it('uses a name the table has and gives a new name the next id', () => {
    const names = table('playernames', made);
    const added = names.rows.slice(table('playernames').rows.length).map((r) => r.join('|'));
    // "Mohamed", "El Shenawy", "Zizo" and "Ahmed" are names of stock; the two others are new.
    expect(added).toEqual(['43066|900000|Qqqzz', '43067|900000|A. Qqqzz']);
    const idOf = (text: string): string => cell(names, names.rows.find((r) => cell(names, r, 'name') === text)!, 'nameid');
    const players = table('players', made);
    const player = (id: number): string[] => players.rows.find((r) => toInt(cell(players, r, 'playerid')) === id)!;
    const namesOf = (id: number): string[] => ['firstnameid', 'lastnameid', 'commonnameid', 'playerjerseynameid'].map((c) => cell(players, player(id), c));
    expect(namesOf(spec.squad[0]!.playerId)).toEqual([idOf('Mohamed'), idOf('El Shenawy'), '0', idOf('El Shenawy')]);
    expect(namesOf(spec.squad[1]!.playerId)).toEqual([idOf('Zizo'), idOf('Zizo'), idOf('Zizo'), idOf('Zizo')]);
    expect(namesOf(spec.squad[2]!.playerId)).toEqual([idOf('Ahmed'), '43066', '0', '43067']);
    // A player with no name of his own has the like-player's.
    expect(namesOf(spec.squad[3]!.playerId)).toEqual(namesOf(spec.squad[3]!.like));
    expect(cell(players, player(spec.squad[0]!.playerId), 'nationality')).toBe('111');
    expect(cell(players, player(spec.squad[2]!.playerId), 'nationality')).toBe(cell(players, player(spec.squad[2]!.like), 'nationality'));
    expect(inOrder(ints(names, 'nameid'))).toBe(true);
  });

  it('gives every player a generic head, whatever the like-player has', () => {
    const players = table('players', made);
    const keeper = players.rows.find((r) => toInt(cell(players, r, 'playerid')) === 209981)!;
    expect(['hashighqualityhead', 'headclasscode', 'headassetid'].map((c) => cell(players, keeper, c))).toEqual(['1', '0', '209981']);
    const copy = players.rows.find((r) => toInt(cell(players, r, 'playerid')) === spec.squad[0]!.playerId)!;
    expect(['hashighqualityhead', 'headclasscode', 'headassetid'].map((c) => cell(players, copy, c))).toEqual(['0', '1', String(spec.squad[0]!.playerId)]);
    // His looks and his abilities are the like-player's.
    expect(['headtypecode', 'skintonecode', 'overallrating', 'height', 'preferredposition1'].map((c) => cell(players, copy, c)))
      .toEqual(['headtypecode', 'skintonecode', 'overallrating', 'height', 'preferredposition1'].map((c) => cell(players, keeper, c)));
  });

  it('makes a second copy of a like-player a reserve', () => {
    const extra = { like: base.squad[0]!.like, playerId: 99000, number: 99, name: { first: 'Second', last: 'Keeper' } };
    const withExtra = addClub(db, { ...spec, squad: [...spec.squad, extra] });
    const squads = table('teamplayerlinks');
    const rows = rowsOf(withExtra, 'teamplayerlinks', 'teamid', NEW_TEAM);
    expect(rows.length).toBe(33);
    expect(['playerid', 'position', 'jerseynumber'].map((c) => cell(squads, rows.at(-1)!, c))).toEqual(['99000', '29', '99']);
    expect(cell(squads, rows[0]!, 'position')).toBe('0');
    const sheets = table('default_teamsheets');
    const sheet = rowsOf(withExtra, 'default_teamsheets', 'teamid', NEW_TEAM)[0]!;
    expect(SLOTS.map((s) => toInt(cell(sheets, sheet, s))).filter((id) => id !== -1).at(-1)).toBe(99000);
    expect(cell(sheets, sheet, 'playerid0')).toBe(String(spec.squad[0]!.playerId));
  });

  it('makes one club after another, each with keys of its own', () => {
    const second = again(112139, 20001, 88300);
    const both = addClub(made, { ...second, name: 'Zamalek', rival: NEW_TEAM });
    expect(rowsOf(both, 'teams', 'teamid', 20001).length).toBe(1);
    expect(cell(table('leagueteamlinks'), rowsOf(both, 'leagueteamlinks', 'teamid', 20001)[0]!, 'artificialkey')).toBe('898');
    expect(cell(table('formations'), rowsOf(both, 'formations', 'teamid', 20001)[0]!, 'formationid')).toBe('908');
    expect(cell(table('default_mentalities'), rowsOf(both, 'default_mentalities', 'teamid', 20001)[0]!, 'mentalityid')).toBe('871');
    const kitIds = ints(table('teamkits', both), 'teamkitid');
    expect(new Set(kitIds).size).toBe(kitIds.length);
    const keys = ints(table('teamplayerlinks', both), 'artificialkey');
    expect(new Set(keys).size).toBe(keys.length);
    expect(ints(table('teams', both), 'teamid').filter((id) => id >= 20000 && id < 30000)).toEqual([20000, 20001]);
  });
});

describe('addClub: what it refuses', () => {
  const base = again(AL_HILAL);
  const refuse = (change: Partial<ClubSpec>, pattern: RegExp, from: Db = db): void => {
    expect(() => checkClub(from, { ...base, ...change })).toThrow(pattern);
    expect(() => addClub(from, { ...base, ...change })).toThrow(pattern);
  };
  const withPlayer = (i: number, change: object): ClubSpec['squad'] => base.squad.map((p, n) => (n === i ? { ...p, ...change } : p));

  it('says what is wrong with the club', () => {
    refuse({ teamId: 1 }, /team 1 is already in teams\.txt \(Arsenal\)/);
    refuse({ teamId: 0 }, /the team id must be a whole number from 1/);
    refuse({ like: 987654 }, /there is no club 987654 in teams\.txt to make it like/);
    refuse({ name: '  ' }, /the name of the club is empty/);
    refuse({ name: 'Al\tAhly' }, /a tab or a line break/);
    refuse({ leagueId: 9001 }, /league 9001 is not in leagues\.txt\. Write the league first/);
    refuse({ tablePosition: 0 }, /the place in the table must be 1 or more/);
    refuse({ lastPosition: 0 }, /last season's place must be 1 or more/);
    refuse({ lastLeagueId: 0 }, /last season's league must be a league id/);
    refuse({ lastLeagueId: 9001 }, /league 9001, where it finished last season, is not in leagues\.txt\. Write the league first/);
    refuse({ colors: ['red'] }, /"red" is not a colour; write it as #rrggbb/);
    refuse({ colors: ['#111111', '#222222', '#333333', '#444444'] }, /a club has three colours, got 4/);
    // An id that teams.txt does not have can still be in use: teamkits names 1,633 teams.
    const kitOnly = ints(table('teamkits'), 'teamtechid').find((id) => !db.teamIds!.has(id))!;
    refuse({ teamId: kitOnly }, new RegExp(`team id ${kitOnly} is already used in teamkits\\.txt\\. Take another id`));
  });

  it('says what is wrong with the squad', () => {
    refuse({ squad: withPlayer(0, { like: 1 }) }, /player 1 of the squad: 1 is not a player of club 605, so he cannot be copied from it/);
    refuse({ squad: withPlayer(1, { playerId: base.squad[0]!.playerId }) }, /player 2 of the squad: player id 88151 is in the squad twice/);
    refuse({ squad: withPlayer(0, { playerId: 209981 }) }, /player 209981 is already in players\.txt\. Take another id/);
    refuse({ squad: withPlayer(0, { number: 0 }) }, /the shirt number must be 1 to 99/);
    refuse({ squad: withPlayer(1, { number: base.squad[0]!.number }) }, /number 37 is already worn by player 88151 of the squad/);
    refuse({ squad: withPlayer(0, { name: { first: 'Mohamed', last: ' ' } }) }, /player 1 of the squad: his last name is empty/);
    refuse({ squad: withPlayer(0, { nationality: -1 }) }, /the country must be a nation id/);
    // Everybody of the like-club's eleven and bench has to be there, or the team sheet has a hole.
    refuse({ squad: base.squad.slice(1) }, /player 209981 of club 605 is in its eleven, and nobody of the squad is a copy of him/);
    refuse({ squad: base.squad.filter((_, i) => i !== 15) }, /is on its bench, and nobody of the squad is a copy of him/);
    // A reserve can be left out.
    expect(() => checkClub(db, { ...base, squad: base.squad.slice(0, 23) })).not.toThrow();
    // More players than a team sheet holds.
    const many = Array.from({ length: 21 }, (_, i) => ({ like: base.squad[30]!.like, playerId: 99000 + i, number: 70 + i }));
    refuse({ squad: [...base.squad.slice(0, 32), ...many].map((p, i) => ({ ...p, number: i + 1 })) }, /a team sheet has room for 52 players \(the eleven, 12 on the bench and 29 more\), and this squad has 30 in reserve/);
  });

  it('needs every table a club has rows in', () => {
    const few = replaceTables(db, []);
    few.tables.delete('players');
    few.tables.delete('teamkits');
    refuse({}, /a club has rows in 11 tables, and teamkits\.txt, players\.txt are not loaded/, few);
    expect(missingClubTables(few)).toEqual(['teamkits', 'players']);
  });

  it('changes nothing when it refuses', () => {
    expect(() => addClub(db, { ...base, squad: base.squad.slice(1) })).toThrow();
    for (const name of CLUB_TABLES) expect(db.tables.get(name), name).toBe(table(name));
    expect(serializeTable(table('teams'))).toBe(onDisk('teams'));
  });
});
