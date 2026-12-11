/**
 * Men's national teams the game does not have, and groups of nations (Samer, 9 Dec 2026).
 *
 * Checked against the reference tables: every stock national team made again like itself (for a
 * nation that has none) is that team again but for its ids; the ids the game's language strings name
 * for missing teams; a squad from a list, matched to the game's players by birth date and name; a
 * national team written with made players, who are kept in the free agents too; the validator's rules
 * about the tables hold. No page of any website is in here: a list is made from the game's own players
 * and from made-up ones.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addNationalTeam, applyDbOperations, applyOperations, ARAB_LEAGUE, birthDay, friendlyPlaces, isDbOperation, madeTeamsWords, nationalTeamCount, nationalTeamsMade, nodePath, parseProject,
  prepareExport, projectCrests, resolvePath, slotCount, builtInGroups, checkNationalTeam, CLUB_TABLES, clubSquad, columnIndex, defaultLikeTeam, fifaCodeOf, freeAgentsTeam, isClubTable, matchListed,
  menNationalLeague, menNationalTeams, modelPool, nationalLevel, nationalPlayerIds, nationalSquad, nationalTeamNames, nationPlayers, nextFreeTeamId, rankLevel, rateSquad, serializeTable, teamIdsInStrings,
  teamsOfGroup, toInt, usedTeamIds, validate, type ClubPlayerSpec, type Db, type NationalListed, type Table,
} from '../src/index.ts';
import { isValidatorTable, loadDbDir } from '../src/node.ts';
import { DB_DIR, stockModel } from './helpers.ts';

const db: Db = loadDbDir(DB_DIR, (name) => isValidatorTable(name) || isClubTable(name) || /^(nations|teamnationlinks)$/i.test(name)).db;
const table = (name: string, from: Db = db): Table => from.tables.get(name)!;
const cell = (t: Table, row: readonly string[], column: string): string => row[columnIndex(t, column)] ?? '';
const onDisk = (name: string): string => readFileSync(path.join(DB_DIR, `${name}.txt`), 'utf8');
const rowsOf = (from: Db, name: string, column: string, id: number): string[][] => {
  const t = table(name, from);
  const at = columnIndex(t, column);
  return t.rows.filter((r) => toInt(r[at]) === id);
};
const differing = (t: Table, a: readonly string[], b: readonly string[]): string[] => t.header.filter((_, i) => a[i] !== b[i]);

const SENEGAL = 136;
const CAMEROON_TEAM = 1395;
/** The next id of a made player: each test starts it again where it needs to. */
let next = 88151;
/** Every table a national team has rows in. */
const TABLES = [...CLUB_TABLES, 'teamnationlinks'] as const;
/** `teamplayerlinks`: what a player did this season, which a team that is new starts at nothing. */
const PLAYER_COUNTERS = ['isamongtopscorers', 'isamongtopscorersinteam', 'leaguegoals', 'leaguegoalsprevmatch', 'leaguegoalsprevthreematches', 'istopscorer', 'leagueappearances', 'yellows', 'reds', 'injury'];

describe('national teams: what the files have', () => {
  it('has 51 men\'s national teams in league 78, and the free agents of league 382', () => {
    expect(menNationalLeague(db)).toBe(78);
    const teams = menNationalTeams(db);
    expect(teams).toHaveLength(51);
    expect(teams.find((t) => t.teamId === CAMEROON_TEAM)).toMatchObject({ nation: 103, name: 'Cameroon', confederation: 3 });
    expect(freeAgentsTeam(db)).toBe(111592);
    // Every player of a men's national team plays for it: 51 teams of 26.
    expect(nationalPlayerIds(db).size).toBe(51 * 26);
  });

  it('finds the ids the language strings name for teams the game does not have', () => {
    const used = usedTeamIds(db, stockModel());
    const id = (nation: number, names: string[], code: string | null): number | undefined => teamIdsInStrings(db, used, names, code)[0]?.teamId;
    expect(id(SENEGAL, ['Senegal'], 'SEN')).toBe(1667);
    expect(id(97, ['Algeria'], 'ALG')).toBe(111448);
    expect(id(168, ['Kuwait'], 'KUW')).toBe(111392);
    // By the FIFA code and a shared word: "IR Iran", "Cabo Verde", "DPR Korea", "Kyrgyz Republic".
    expect(teamIdsInStrings(db, used, ['Iran'], 'IRN')[0]).toEqual({ teamId: 111115, text: 'IR Iran', by: 'code' });
    expect(id(104, ['Cape Verde Islands', 'Cape Verde'], 'CPV')).toBe(111456);
    expect(id(166, ['Korea DPR', 'North Korea'], 'PRK')).toBe(111549);
    expect(id(169, ['Kyrgyzstan'], 'KGZ')).toBe(111514);
    // The men's team, never the women's of the same name (113001, 131142 are in the women's block).
    expect(id(155, ['China PR'], 'CHN')).toBe(1413);
    expect(id(72, ['Costa Rica'], 'CRC')).toBe(1383);
    // A team id that a table still uses is not offered: teamkits.txt has rows of an old Canada (111455).
    expect(teamIdsInStrings(db, used, ['Canada'], 'CAN')).toEqual([]);
    // Nothing is made up for a nation the strings do not name.
    expect(teamIdsInStrings(db, used, ['Sudan'], 'SDN')).toEqual([]);
  });

  it('offers the next free team id that works, for a nation the strings name no team for', () => {
    // Samer, 10 Dec 2026: "if it doesnt have a national teams id just tell should it pick the free one".
    const used = usedTeamIds(db, stockModel());
    // From 20000, where the clubs CompForge makes are numbered: stock uses none of it.
    expect(nextFreeTeamId(db, used)).toBe(20000);
    // An id in use is passed over, and so is one the strings name a team under: the team would take that team's names.
    expect(nextFreeTeamId(db, new Set([...used, 20000, 20001]))).toBe(20002);
    const named: Db = { ...db, strings: new Map([...(db.strings ?? []), ['TeamName_20002', 'Somebody FC']]) };
    expect(nextFreeTeamId(named, new Set([...used, 20000, 20001]))).toBe(20003);
    // From another number. Stock's strings name Algeria's old team 111448, which no table has: it is passed over.
    expect(nextFreeTeamId(db, used, 90000)).toBe(90000);
    const after = nextFreeTeamId(db, used, 111448);
    expect(after).toBeGreaterThan(111448);
    expect(used.has(after) || db.strings!.has(`TeamName_${after}`)).toBe(false);
  });

  it('takes a national team\'s names from the strings when they have them', () => {
    expect(nationalTeamNames(db, 1667, 'Senegal', 'SEN')).toEqual({ names: { full: 'Senegal', abbr15: 'Senegal', abbr10: 'Senegal', abbr3: 'SEN' }, inStrings: true });
    expect(nationalTeamNames(db, 90001, 'Sudan', 'SDN')).toEqual({ names: { full: 'Sudan', abbr15: 'Sudan', abbr10: 'Sudan', abbr3: 'SDN' }, inStrings: false });
    expect(fifaCodeOf(db, SENEGAL)).toBe('SEN');
    expect(fifaCodeOf(db, 42)).toBe('SCO');
    expect(fifaCodeOf(db, 85)).toBe('CUW');
  });

  it('turns a date of birth into the day players.txt keeps', () => {
    const players = table('players');
    // Every player's birth date is a day from 14 October 1582: the first stock player's comes back as itself.
    const first = players.rows[0]!;
    const day = toInt(cell(players, first, 'birthdate'));
    const iso = new Date(Date.UTC(1582, 9, 14) + day * 86_400_000).toISOString().slice(0, 10);
    expect(birthDay(iso)).toBe(day);
    expect(birthDay(null)).toBeNaN();
    expect(birthDay('16 November 1999')).toBeNaN();
  });
});

/** A list made of the game's own players of a nation, as a list would write them, and made-up ones. */
function listOf(nation: number, count: number, more: NationalListed[] = []): NationalListed[] {
  const players = nationPlayers(db, nation).sort((a, b) => b.overall - a.overall).slice(0, count);
  const iso = (day: number): string => new Date(Date.UTC(1582, 9, 14) + day * 86_400_000).toISOString().slice(0, 10);
  const group = (p: (typeof players)[number]): NationalListed['position'] => p.group;
  return [
    ...players.map((p, i): NationalListed => ({ name: p.shown, number: i + 1, position: group(p), born: iso(p.born), caps: 50 - i, called: 'current', club: null })),
    ...more,
  ];
}

const MADE_UP: NationalListed[] = [
  { name: 'Adam Keeper', number: 40, position: 'GK', born: '1999-11-16', caps: 6, called: 'current', club: 'Harbour City' },
  { name: 'Ben Stopper', number: 41, position: 'DF', born: '1991-06-20', caps: 108, called: 'current', club: 'Northgate' },
  { name: 'Carl Middle', number: null, position: 'MF', born: '2004-01-01', caps: 52, called: 'recent', club: 'Port Vale Bay' },
];

describe('national teams: matching a list to the game', () => {
  it('finds the game\'s players by birth date and name, and nobody for a player the game does not have', () => {
    const list = listOf(SENEGAL, 5, MADE_UP);
    const found = matchListed(list, nationPlayers(db, SENEGAL));
    const top = nationPlayers(db, SENEGAL).sort((a, b) => b.overall - a.overall).slice(0, 5).map((p) => p.playerId);
    expect(found).toEqual([...top, null, null, null]);
  });

  it('does not take a namesake born on another day, and takes a made club\'s player by his name alone', () => {
    const [one] = nationPlayers(db, SENEGAL).sort((a, b) => b.overall - a.overall);
    const listed: NationalListed = { name: one!.shown, number: 1, position: one!.group, born: '1950-01-01', caps: 1, called: 'current', club: null };
    expect(matchListed([listed], nationPlayers(db, SENEGAL))).toEqual([null]);
    expect(matchListed([listed], nationPlayers(db, SENEGAL, new Set([one!.playerId])))).toEqual([one!.playerId]);
  });
});

describe('national teams: the squad', () => {
  const nextPlayerId = (): number => next++;

  it('lays a list over the like-team\'s sheet: the game\'s players where it has them, the rest made', () => {
    next = 88151;
    const list = listOf(SENEGAL, 20, MADE_UP);
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list, nextPlayerId });
    // 22 called up last; one recent call-up tops it up; the game's best of the nation stand in for nobody.
    expect(squad.members).toHaveLength(23);
    expect(squad.members.filter((m) => m.from === 'game')).toEqual([]);
    expect(squad.members.filter((m) => !m.existing).map((m) => m.name).sort()).toEqual(['Adam Keeper', 'Ben Stopper', 'Carl Middle']);
    // Made players get their real names, the nation and their date of birth.
    const keeper = squad.squad.find((p) => p.playerId === squad.members.find((m) => m.name === 'Adam Keeper')!.playerId)!;
    expect(keeper).toMatchObject({ name: { first: 'Adam', last: 'Keeper' }, nationality: SENEGAL, born: birthDay('1999-11-16') });
    expect(keeper.existing).toBeUndefined();
    // The game's players are themselves.
    for (const p of squad.squad.filter((s) => s.existing)) expect(p.name).toBeUndefined();
    expect(squad.notes.join(' ')).toContain('3 players of the list are not in the game');
    // Every place of the like-team's eleven and bench has a player of the list.
    expect(squad.members.filter((m) => m.plays)).toHaveLength(23);
  });

  it('tops a short list up with the nation\'s best players of the game, and says so', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 0, [MADE_UP[0]!]), nextPlayerId });
    expect(squad.members.length).toBeGreaterThanOrEqual(23);
    expect(squad.members.filter((m) => m.from === 'game').length).toBe(squad.members.length - 1);
    expect(squad.notes.join(' ')).toContain('stand in');
  });

  it('refuses a nation that has too few players for an eleven and a bench', () => {
    // Sudan: no player of the game, and a list of three.
    expect(() => nationalSquad(db, { like: CAMEROON_TEAM, nation: 141, list: MADE_UP, nextPlayerId })).toThrow('short');
  });

  /** A filler's name, made from his id, so a test can tell who is who. */
  const fillers = { name: (id: number) => ({ first: 'Made', last: `Up${id}` }) };

  it('makes that nation with fillers: its eleven and bench, then up to 26 (Samer, 10 Dec 2026)', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: 141, list: MADE_UP, nextPlayerId, fillers });
    expect(squad.members).toHaveLength(26);
    // The three of its list are in; the 23 others are fillers.
    expect(squad.members.filter((m) => m.from !== 'filler').map((m) => m.name).sort()).toEqual(['Adam Keeper', 'Ben Stopper', 'Carl Middle']);
    const filled = squad.members.filter((m) => m.from === 'filler');
    expect(filled).toHaveLength(23);
    // Every place of the like-team's eleven and bench has a player, its goalkeepers' places goalkeepers.
    const like = clubSquad(db, CAMEROON_TEAM);
    const sheet = like.filter((m) => m.slot >= 0 && m.slot < 23);
    expect(squad.members.filter((m) => m.plays)).toHaveLength(23);
    expect(squad.members.filter((m) => m.plays && m.group === 'GK')).toHaveLength(sheet.filter((m) => m.group === 'GK').length);
    // The three past the eleven and bench are of the positions of the like-team's three reserves.
    expect(squad.members.filter((m) => !m.plays).map((m) => m.group).sort()).toEqual(like.filter((m) => m.slot >= 23).map((m) => m.group).sort());
    // A filler is a made player of the nation, with his like-player's date of birth, and is marked.
    for (const p of squad.squad.filter((s) => s.filler)) {
      expect(p).toMatchObject({ nationality: 141, filler: true, name: { first: 'Made', last: `Up${p.playerId}` } });
      expect(p.existing).toBeUndefined();
      expect(p.born).toBeUndefined();
    }
    // Fillers come after the players of the list: the list's goalkeeper takes the first goalkeeper's place.
    const keeper = squad.squad.find((p) => p.name?.last === 'Keeper')!;
    expect(sheet.find((m) => m.playerId === keeper.like)!.slot).toBe(0);
    expect(squad.notes.at(-1)).toBe('23 fillers, made-up players of the nation, stand where the list has nobody: 20 for places of its eleven and bench, 3 to fill the squad up to 26.');

    // Written: the fillers are kept in the free agents too, as its other made players are (Samer: "National teams' fillers").
    const teamId = nextFreeTeamId(db, usedTeamIds(db));
    const made = addNationalTeam(db, { teamId, like: CAMEROON_TEAM, nation: 141, name: 'Sudan', squad: squad.squad });
    const free = new Set(rowsOf(made, 'teamplayerlinks', 'teamid', 111592).map((r) => toInt(cell(table('teamplayerlinks'), r, 'playerid'))));
    expect(squad.squad.every((p) => free.has(p.playerId))).toBe(true);
    expect(validate(stockModel(), { db: made }).filter((i) => i.sev !== 'info')).toEqual([]);
  });

  it('fills a list of 23 up to 26 with fillers, after the recent call-ups and before nobody else', () => {
    next = 88151;
    const without = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId });
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId, fillers });
    expect(without.members).toHaveLength(23);
    expect(squad.members).toHaveLength(26);
    // The 23 are the same players in the same places; the three fillers are reserves.
    expect(squad.members.filter((m) => m.from !== 'filler').map((m) => [m.name, m.number, m.plays])).toEqual(without.members.map((m) => [m.name, m.number, m.plays]));
    expect(squad.members.filter((m) => m.from === 'filler').every((m) => !m.plays)).toBe(true);
    // A list as long as the squad gets none.
    next = 88151;
    const full = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 26), nextPlayerId, fillers });
    expect(full.members.filter((m) => m.from === 'filler')).toEqual([]);
  });
});

describe('national teams: written into the tables', () => {
  it('makes every stock national team again like itself: its own rows but for its ids', () => {
    const teams = menNationalTeams(db);
    for (const like of teams) {
      const teamId = 90000;
      const own = rowsOf(db, 'teamplayerlinks', 'teamid', like.teamId);
      const squad: ClubPlayerSpec[] = own.map((r) => ({
        like: toInt(cell(table('teamplayerlinks'), r, 'playerid')), playerId: toInt(cell(table('teamplayerlinks'), r, 'playerid')),
        number: toInt(cell(table('teamplayerlinks'), r, 'jerseynumber')), existing: true,
      }));
      const made = addNationalTeam(db, { teamId, like: like.teamId, nation: SENEGAL, name: like.name, squad });
      const where = `${like.name} (${like.teamId})`;
      for (const [name, column, ids] of [
        ['teams', 'teamid', ['teamid', 'assetid']], ['leagueteamlinks', 'teamid', ['teamid', 'artificialkey']], ['teamstadiumlinks', 'teamid', ['teamid']],
        ['default_teamsheets', 'teamid', ['teamid']], ['defaultteamdata', 'teamid', ['teamid']], ['formations', 'teamid', ['teamid', 'formationid']],
        ['default_mentalities', 'teamid', ['teamid', 'mentalityid']],
      ] as const) {
        const [a] = rowsOf(db, name, column, like.teamId);
        const [b] = rowsOf(made, name, column, teamId);
        expect(differing(table(name), a!, b!).filter((c) => !(ids as readonly string[]).includes(c)), `${where}: ${name}`).toEqual([]);
      }
      const kitsBefore = rowsOf(db, 'teamkits', 'teamtechid', like.teamId);
      const kitsAfter = rowsOf(made, 'teamkits', 'teamtechid', teamId);
      expect(kitsAfter.map((r, i) => differing(table('teamkits'), kitsBefore[i]!, r).filter((c) => c !== 'teamtechid' && c !== 'teamkitid')), where).toEqual(kitsBefore.map(() => []));
      // Each player's row is his row of the like-team but for its keys and what he did this season, which a new team starts at nothing.
      const links = table('teamplayerlinks');
      const linksAfter = new Map(rowsOf(made, 'teamplayerlinks', 'teamid', teamId).map((r) => [cell(links, r, 'playerid'), r]));
      expect(linksAfter.size, where).toBe(own.length);
      const meant = new Set(['teamid', 'artificialkey', ...PLAYER_COUNTERS]);
      expect(own.map((r) => differing(links, r, linksAfter.get(cell(links, r, 'playerid'))!).filter((c) => !meant.has(c))), where).toEqual(own.map(() => []));
      expect(rowsOf(made, 'teamnationlinks', 'teamid', teamId)).toEqual([['78', String(teamId), String(SENEGAL)]]);
      // Nobody is made, so nobody goes to the free agents and no player row is added.
      expect(table('players', made), where).toBe(table('players'));
    }
  });

  it('adds nothing but its own rows: taken out again, every table is the file on disk, byte for byte', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const made = addNationalTeam(db, { teamId: 1667, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad: squad.squad, fifaRank: 18 });
    const added: Record<string, number> = {};
    for (const name of TABLES) {
      const before = new Set(table(name).rows);
      const after = table(name, made);
      const kept = after.rows.filter((r) => before.has(r));
      added[name] = after.rows.length - kept.length;
      expect(serializeTable({ ...after, rows: kept }), name).toBe(onDisk(name));
    }
    // 23 links of the team and 3 of the free agents; 3 made players and their 9 names that stock does not have.
    expect(added).toEqual({
      teams: 1, leagueteamlinks: 1, teamstadiumlinks: 1, teamkits: 3, formations: 1, default_mentalities: 1, default_teamsheets: 1, defaultteamdata: 1,
      teamplayerlinks: 26, players: 3, playernames: added.playernames, teamnationlinks: 1,
    });
    // Its own id and name, league 78 at its FIFA ranking, the like-team's ranking points.
    const team = rowsOf(made, 'teams', 'teamid', 1667)[0]!;
    expect([cell(table('teams'), team, 'assetid'), cell(table('teams'), team, 'teamname')]).toEqual(['1667', 'Senegal']);
    const link = rowsOf(made, 'leagueteamlinks', 'teamid', 1667)[0]!;
    const likeLink = rowsOf(db, 'leagueteamlinks', 'teamid', CAMEROON_TEAM)[0]!;
    expect([cell(table('leagueteamlinks'), link, 'leagueid'), cell(table('leagueteamlinks'), link, 'currenttableposition'), cell(table('leagueteamlinks'), link, 'points')])
      .toEqual(['78', '18', cell(table('leagueteamlinks'), likeLink, 'points')]);
    // Its made players are in the free agents too, as stock keeps Qatar's: number 99, in reserve.
    const fa = rowsOf(made, 'teamplayerlinks', 'teamid', 111592).filter((r) => !new Set(table('teamplayerlinks').rows).has(r));
    expect(fa.map((r) => [cell(table('teamplayerlinks'), r, 'jerseynumber'), cell(table('teamplayerlinks'), r, 'position')])).toEqual([['99', '29'], ['99', '29'], ['99', '29']]);
    // Its ratings are its own eleven's, not the like-team's.
    expect(cell(table('teams'), team, 'overallrating')).not.toBe('');
  });

  it('keeps the validator\'s rules about the tables', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const made = addNationalTeam(db, { teamId: 1667, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad: squad.squad });
    const issues = validate(stockModel(), { db: made }).filter((i) => i.sev !== 'info');
    expect(issues).toEqual([]);
  });

  it('rates its made players like real players and leaves the game\'s players as they are', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const level = nationalLevel(db, CAMEROON_TEAM, squad.squad);
    const rated = rateSquad(db, { like: CAMEROON_TEAM, squad: squad.squad }, level, { pool: modelPool(db), used: nationalPlayerIds(db) });
    expect(rated.squad.filter((p) => p.existing).every((p) => p.model === undefined && p.rating === undefined)).toBe(true);
    expect(rated.squad.filter((p) => !p.existing).every((p) => p.model !== undefined && p.rating !== undefined)).toBe(true);
    const made = addNationalTeam(db, { teamId: 1667, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad: rated.squad });
    expect(validate(stockModel(), { db: made }).filter((i) => i.sev !== 'info')).toEqual([]);
    const players = table('players', made);
    for (const p of rated.squad.filter((s) => !s.existing)) {
      const row = rowsOf(made, 'players', 'playerid', p.playerId)[0]!;
      expect(toInt(cell(players, row, 'overallrating'))).toBe(p.rating);
    }
  });

  it('says what is wrong and writes nothing', () => {
    const squad: ClubPlayerSpec[] = [];
    expect(() => checkNationalTeam(db, { teamId: 1667, like: 605, nation: SENEGAL, name: 'Senegal', squad })).toThrow('is not a men\'s national team of the game');
    expect(() => checkNationalTeam(db, { teamId: 1667, like: CAMEROON_TEAM, nation: 103, name: 'Cameroon', squad })).toThrow('has a men\'s national team already');
    expect(() => checkNationalTeam(db, { teamId: 1395, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad })).toThrow('already in teams.txt');
  });

  it('rates made players around the middle of its players of the game, and picks a like-team of its confederation', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const level = nationalLevel(db, CAMEROON_TEAM, squad.squad);
    expect(level).toBeGreaterThan(60);
    expect(nationalLevel(db, CAMEROON_TEAM, [])).toBe(71);
    // CAF's lowest rated without a level (Cameroon 71); the nearest with one (Egypt 74 for 74).
    expect(defaultLikeTeam(db, SENEGAL, null)).toBe(CAMEROON_TEAM);
    expect(defaultLikeTeam(db, SENEGAL, 74)).toBe(111130);
    // Never a team that is left out (a project's own): the next nearest.
    expect(defaultLikeTeam(db, SENEGAL, 74, new Set([111130]))).not.toBe(111130);
  });

  it('reads a level off FIFA\'s ranking by the game\'s own national teams', () => {
    // League 78's table places read like FIFA's ranking: the line through the 51 teams' ratings against them.
    const top = rankLevel(db, 1)!;
    const twentieth = rankLevel(db, 20)!;
    const hundredth = rankLevel(db, 100)!;
    // Stock's line: 87 for the first, 77 for the 20th, 71 for the 100th. The game has no team below the 118th, so a weaker
    // team's level is the line drawn on (69 for the 150th): a reading, to be typed over where it is too strong.
    expect([top, twentieth, hundredth, rankLevel(db, 150)]).toEqual([87, 77, 71, 69]);
    expect(rankLevel(db, 0)).toBeNull();
  });
});

describe('national teams in a project file', () => {
  it('is an operation of its own, applied with the tables, whose crest the kit maker writes', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const spec = { teamId: 1667, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad: squad.squad };
    const project = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations: [{ op: 'addNationalTeam', spec }] })));
    expect(isDbOperation(project.operations[0]!)).toBe(true);
    const { db: after, applied } = applyDbOperations(db, project.operations);
    expect(applied[0]!.text).toBe('made national team 1667 "Senegal" of nation 136 like team 1395, with 23 players, 3 of them made for it');
    expect(after!.teamIds!.has(1667)).toBe(true);
    expect(projectCrests(project.operations)?.clubs.map((c) => c.team)).toEqual([1667]);
    expect(() => applyDbOperations(undefined, project.operations)).toThrow('operation 1 (addNationalTeam): it writes the teams and players tables');
    // What an export says about it calls it a national team, not a made club.
    expect(nationalTeamsMade(project.operations)).toBe(1);
    expect(madeTeamsWords(0, nationalTeamsMade(project.operations))).toBe('1 national team');
  });

  it('gives the men\'s international friendly a place for each national team it makes, and leaves stock as it is (Samer, 9 Dec 2026)', () => {
    // Stock: the men's friendly (C900) has a place for each of the 51 men's national teams, the women's (C901) for each of the 18.
    const stock = stockModel();
    const fits = friendlyPlaces(stock, db).map((f) => [nodePath(stock, f.competition), f.women, f.before, f.after, f.teams]);
    expect(fits).toEqual([['C900', false, 51, 51, 51], ['C901', true, 18, 18, 18]]);
    expect([nationalTeamCount(db, false), nationalTeamCount(db, true)]).toEqual([51, 18]);

    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const operations = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations: [{ op: 'addNationalTeam', spec: { teamId: 1667, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad: squad.squad } }] }))).operations;
    const { db: after } = applyDbOperations(db, operations);
    const model = stockModel();
    applyOperations(model, operations, { db: after });
    const men = resolvePath(model, 'C900/S1/G1')!;
    const women = resolvePath(model, 'C901/S1/G1')!;
    expect([slotCount(model, men), slotCount(model, women)]).toEqual([52, 18]);
    // Its new place goes on from the last: positions 0 to 51, with no gap.
    expect(model.rows.standings.filter((r) => toInt(r[0]) === men).map((r) => toInt(r[1]))).toEqual(Array.from({ length: 52 }, (_, i) => i));
    expect(model.rows.standings.length).toBe(stock.rows.standings.length + 1);
    // Written out, it stands right after the friendly's other places.
    const written = prepareExport(model, { db: after });
    const lines = written.files!.standings!.split('\r\n');
    const where = lines.indexOf(`${resolvePath(written.model, 'C900/S1/G1')},51`);
    expect(lines[where - 1]).toBe(`${resolvePath(written.model, 'C900/S1/G1')},50`);
    expect(written.errors).toBe(0);

    // Without a national team of its own a project leaves the friendlies alone, and with the friendly taken out there is nothing to fit.
    const plain = stockModel();
    applyOperations(plain, [{ op: 'removeNode', node: 'UEFA/ENGL/C201' }], { db: after });
    expect(slotCount(plain, resolvePath(plain, 'C900/S1/G1')!)).toBe(51);
    const gone = stockModel();
    applyOperations(gone, [{ op: 'removeNode', node: 'C900' }, ...operations], { db: after });
    expect(resolvePath(gone, 'C900')).toBeUndefined();
    expect(slotCount(gone, resolvePath(gone, 'C901/S1/G1')!)).toBe(18);
  });

  it('says the teams a project makes in words', () => {
    expect(madeTeamsWords(20, 0)).toBe('20 made clubs');
    expect(madeTeamsWords(0, 48)).toBe('48 national teams');
    expect(madeTeamsWords(20, 48)).toBe('20 made clubs and 48 national teams');
    expect(madeTeamsWords(0, 0)).toBe('');
  });
});

describe('groups of nations', () => {
  it('has every confederation by itself and the Arab League\'s 22', () => {
    const groups = builtInGroups(db);
    expect(groups.map((g) => g.id)).toEqual(['conf:UEFA', 'conf:CAF', 'conf:AFC', 'conf:CONMEBOL', 'conf:CONCACAF', 'conf:OFC', 'arab', 'all']);
    expect(new Set(groups.find(g => g.id === 'all')!.nations).size).toBe(212);
    const caf = groups.find((g) => g.id === 'conf:CAF')!;
    expect(caf.name).toBe('CAF (Africa)');
    expect(caf.nations).toHaveLength(54);
    const arab = groups.find((g) => g.id === 'arab')!;
    expect(ARAB_LEAGUE).toHaveLength(22);
    expect(arab.nations).toHaveLength(22);
    // The national teams of a group are those the game has: Africa's five, the Arab League's four.
    expect(teamsOfGroup(db, caf).sort()).toEqual([1395, 111111, 111130, 111462, 111545].sort());
    expect(teamsOfGroup(db, arab).sort()).toEqual([111111, 111114, 111130, 111527].sort());
  });

  it('takes a national team the project makes into its group', () => {
    next = 88151;
    const squad = nationalSquad(db, { like: CAMEROON_TEAM, nation: SENEGAL, list: listOf(SENEGAL, 20, MADE_UP), nextPlayerId: () => next++ });
    const made = addNationalTeam(db, { teamId: 1667, like: CAMEROON_TEAM, nation: SENEGAL, name: 'Senegal', squad: squad.squad });
    const caf = builtInGroups(made).find((g) => g.id === 'conf:CAF')!;
    expect(teamsOfGroup(made, caf)).toContain(1667);
  });
});
