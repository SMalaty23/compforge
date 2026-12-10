/**
 * Making a club as part of a project (CLAUDE.md §4B): the ids a new club and its players
 * take, and the `addClub` operation of a project file.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDbOperations, applyOperations, changedTables, clubSquad, columnIndex, FIRST_NEW_PLAYER_ID, FIRST_NEW_TEAM_ID, freeIds, isDbOperation, layOverSquad,
  parseProject, toInt, usedPlayerIds, usedTeamIds, validate,
  type ClubSpec, type Db, type LeagueRowSpec, type Operation,
} from '../src/index.ts';
import { loadClubDb, loadStockDb, stockModel } from './helpers.ts';

const db = loadClubDb();

/** A club made like `like`, every player under his own name. */
function madeLike(from: Db, like: number, teamId: number, firstPlayer: number, leagueId: number, tablePosition: number): ClubSpec {
  let next = firstPlayer;
  const laid = layOverSquad(clubSquad(from, like), [], { nextPlayerId: () => next++ });
  return { teamId, like, name: `Club ${teamId}`, leagueId, tablePosition, squad: laid.players.map((p) => p.spec) };
}

describe('ids for new clubs and players', () => {
  it('starts new clubs at 20000 and new players at 88151', () => {
    expect([FIRST_NEW_TEAM_ID, FIRST_NEW_PLAYER_ID]).toEqual([20000, 88151]);
  });

  it('knows every team id a table or compdata names', () => {
    const used = usedTeamIds(db, stockModel());
    // teamkits.txt alone names more teams than teams.txt has.
    expect(used.size).toBeGreaterThan(1600);
    expect(db.teamIds!.size).toBe(870);
    for (const id of db.teamIds!) expect(used.has(id)).toBe(true);
    // The largest free block (CLAUDE.md §4B): nothing from 16832 to 100080.
    expect([...used].filter((id) => id >= 16832 && id <= 100080)).toEqual([]);
    expect(used.has(16831) || used.has(100081)).toBe(true);
    // Compdata names teams that no table has: three stale ids under info_special_team_id.
    const tablesOnly = usedTeamIds(db);
    expect([...used].filter((id) => !tablesOnly.has(id)).sort((a, b) => a - b)).toEqual([315, 100765, 100767]);
  });

  it('knows every player id in use: none from 88151 to 116023', () => {
    const used = usedPlayerIds(db);
    expect(used.size).toBe(db.tables.get('players')!.rows.length);
    expect([...used].filter((id) => id >= 88151 && id <= 116023)).toEqual([]);
    expect(used.has(88150) && used.has(116024)).toBe(true);
  });

  it('hands out the lowest free ids', () => {
    expect(freeIds(usedTeamIds(db), FIRST_NEW_TEAM_ID, 3)).toEqual([20000, 20001, 20002]);
    expect(freeIds(new Set([20000, 20002, 20003]), 20000, 3)).toEqual([20001, 20004, 20005]);
    expect(freeIds(new Set<number>(), 5, 0)).toEqual([]);
    expect(freeIds(usedPlayerIds(db), FIRST_NEW_PLAYER_ID, 2)).toEqual([88151, 88152]);
  });

  it('with only the small tables loaded knows less, and says nothing wrong', () => {
    const small = usedTeamIds(loadStockDb());
    expect(small.size).toBe(870);
    expect(usedPlayerIds(loadStockDb()).size).toBe(0);
  });
});

describe('the addClub operation', () => {
  const links = db.tables.get('leagueteamlinks')!;
  const restOfWorld = links.rows.filter((r) => r[columnIndex(links, 'leagueid')] === '76').map((r) => toInt(r[columnIndex(links, 'teamid')]));
  const league: LeagueRowSpec = { leagueId: 9001, like: 350, countryId: 111, level: 1, name: 'Egypt Premier League (1)', clubs: restOfWorld.slice(0, 2) };
  const first = madeLike(db, 605, 20000, 88151, 9001, 1);
  const second = madeLike(db, 112139, 20001, 88151 + first.squad.length, 9001, 2);
  const ops: Operation[] = [{ op: 'addLeague', spec: league }, { op: 'addClub', spec: first }, { op: 'addClub', spec: second }];

  it('is read from a project file', () => {
    const project = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations: ops })));
    expect(project.operations).toEqual(ops);
    expect(project.operations.map(isDbOperation)).toEqual([true, true, true]);
    expect(isDbOperation({ op: 'removeNode', node: 'UEFA/ENGL/C13' })).toBe(false);
    expect(() => parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'addClub' }] })).toThrow(/operations\[0\]: "spec" must be an object/);
    expect(() => parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'addThing' }] })).toThrow(/known: addNation, addLeague, addClub, addPool, addNationalTeam, addCompetition, removeNode/);
  });

  it('writes the clubs into the league that was written before them', () => {
    const { db: next, applied } = applyDbOperations(db, ops);
    expect(applied.map((a) => a.text)).toEqual([
      'wrote league 9001 "Egypt Premier League (1)" into leagues.txt, made like league 350, and moved 2 clubs to it in leagueteamlinks.txt',
      `made club 20000 "Club 20000" like team 605, with ${first.squad.length} players, in league 9001`,
      `made club 20001 "Club 20001" like team 112139, with ${second.squad.length} players, in league 9001`,
    ]);
    expect(next!.leagueSizes!.get(9001)).toBe(4);
    expect([next!.teamIds!.has(20000), next!.teamIds!.has(20001), db.teamIds!.has(20000)]).toEqual([true, true, false]);
    // Every table a club has rows in went out changed, and leagues.txt with them. No name is new, so playernames.txt is as it was.
    expect(changedTables(db, next!).map((t) => t.name).sort()).toEqual([
      'default_mentalities', 'default_teamsheets', 'defaultteamdata', 'formations', 'leagues', 'leagueteamlinks', 'players', 'teamkits', 'teamplayerlinks', 'teams', 'teamstadiumlinks',
    ]);
    // The tables with both clubs in them pass the validator's rules about them.
    expect(validate(stockModel(), { db: next! }).filter((i) => /^(db|squad)\./.test(i.code))).toEqual([]);
  });

  it('leaves compdata alone', () => {
    const model = stockModel();
    const before = model.nodes.size;
    expect(applyOperations(model, ops)).toEqual([]);
    expect(model.nodes.size).toBe(before);
  });

  it('says which operation cannot be applied, and why', () => {
    // The club before its league.
    expect(() => applyDbOperations(db, [ops[1]!, ops[0]!])).toThrow(/^operation 1 \(addClub\): league 9001 is not in leagues\.txt\. Write the league first$/);
    // The same club twice.
    expect(() => applyDbOperations(db, [ops[0]!, ops[1]!, ops[1]!])).toThrow(/^operation 3 \(addClub\): team 20000 is already in teams\.txt \(Club 20000\)$/);
    // Two clubs with the same players.
    const clash: Operation = { op: 'addClub', spec: { ...second, squad: first.squad.map((p) => ({ ...p, like: second.squad[0]!.like })) } };
    expect(() => applyDbOperations(db, [ops[0]!, ops[1]!, clash])).toThrow(/^operation 3 \(addClub\): player 1 of the squad: player 88151 is already in players\.txt\. Take another id$/);
    expect(() => applyDbOperations(undefined, ops.slice(1))).toThrow(/^operation 1 \(addClub\): it writes the teams and players tables, and no database tables are loaded$/);
    // Without the tables a club has rows in.
    expect(() => applyDbOperations(loadStockDb(), ops)).toThrow(/^operation 2 \(addClub\): a club has rows in 11 tables, and teamstadiumlinks\.txt, .* are not loaded$/);
  });

  it('changes nothing in the database it was given', () => {
    const before = new Map(db.tables);
    applyDbOperations(db, ops);
    for (const [name, table] of before) expect(db.tables.get(name), name).toBe(table);
    expect(db.tables.get('teams')!.rows.length).toBe(870);
  });
});
