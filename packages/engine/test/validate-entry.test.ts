/**
 * The validator's rules about team entry (ENTRY.md §7, Samer's paper): each rule on a small
 * world that breaks it, and stock, which breaks none.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, cloneModel, entriesOf, entryRow, leagueFromOptions, nodeLabel, resolvePath, SEASON, superCupFromOptions, tablePlaces, validate,
  type Issue,
} from '../src/index.ts';
import { loadEntryDb, loadStockDb, stockModel } from './helpers.ts';
import { World } from './simulate-helpers.ts';

const entryIssues = (world: World): Issue[] => validate(world.model(), { db: world.db() }).filter((i) => i.code.startsWith('entry.'));
const codes = (world: World): string[] => entryIssues(world).map((i) => `${i.sev} ${i.code}`);

/** A cup with one pot of `places`, and a league of six clubs (101 to 106) to take them from. */
function cupWithPot(places: number): { world: World; cup: number; stage: number; pot: number; league: number } {
  const world = new World();
  const top = world.league(13, 6);
  world.clubs(13, 101, 6);
  const cup = world.comp(201, 'CUP');
  const stage = world.stage(cup, 'S1', 'SETUP');
  const pot = world.group(stage, 'G1', places);
  return { world, cup, stage, pot, league: top.comp };
}

describe('fill rows, from the rows alone', () => {
  it('a fill puts clubs into a group, not into a stage', () => {
    const { world, cup, stage, pot } = cupWithPot(6);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    expect(codes(world)).toEqual([]);
    world.task(cup, 'start', 'FillFromLeague', stage, 13);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['error entry.target']);
    expect(issues[0]!.msg).toBe('FillFromLeague on C201/S1: a fill task puts clubs into a group, and this is a stage');
    expect(issues[0]!.id).toBe(stage);
  });

  it('FillWithTeam: a place the group does not have, a place given twice, a team fixed twice', () => {
    const { world, cup, stage, pot } = cupWithPot(3);
    const other = world.group(stage, 'G2', 1);
    world.task(cup, 'start', 'FillWithTeam', pot, 1, 101);
    world.task(cup, 'start', 'FillWithTeam', pot, 2, 102);
    world.task(cup, 'start', 'FillWithTeam', pot, 3, 103);
    world.task(cup, 'start', 'FillWithTeam', other, 1, 104);
    expect(codes(world)).toEqual([]);

    world.task(cup, 'start', 'FillWithTeam', pot, 4, 105);
    world.task(cup, 'start', 'FillWithTeam', pot, 2, 106);
    world.task(cup, 'start', 'FillWithTeam', other, 1, 101);
    const issues = entryIssues(world);
    expect(issues.map((i) => i.code)).toEqual(['entry.slot', 'entry.slot-twice', 'entry.slot-twice', 'entry.team-twice']);
    expect(issues.every((i) => i.sev === 'error')).toBe(true);
    expect(issues[0]!.msg).toBe('FillWithTeam puts team 105 into place 4 of C201/S1/G1, which has 3 places');
    expect(issues[1]!.msg).toContain('Place 2 of C201/S1/G1 is given to two teams: 102 (tasks line');
    expect(issues[3]!.msg).toContain('Team 101 is fixed into two places of C201: C201/S1/G1 (tasks line');
  });

  it('a final table that is read has to be written, and kept, as far as it is read', () => {
    const build = (written: number, kept: number, asks: readonly number[]): World => {
      const { world, cup, pot, league } = cupWithPot(4);
      const table = world.model().nodes.get(league)!.children[0]!;
      const group = world.model().nodes.get(table)!.children[0]!;
      for (let place = 1; place <= written; place++) world.task(league, 'end', 'UpdateTable', league, group, place, place);
      world.lastSeason(league, [101, 102, 103, 104].slice(0, kept));
      for (const n of asks) world.task(cup, 'start', 'FillFromCompTable', pot, league, n);
      world.task(cup, 'start', 'FillFromLeague', pot, 13);
      return world;
    };
    expect(codes(build(2, 2, [2]))).toEqual([]);
    expect(entryIssues(build(0, 2, [2]))[0]).toMatchObject({
      sev: 'error', code: 'entry.table-short',
      msg: 'C201 takes 2 clubs from the final table of C13, and no UpdateTable task of C13 writes that table, so nobody is ever in it',
    });
    expect(entryIssues(build(1, 2, [2]))[0]!.msg).toBe('C201 takes 2 clubs from the final table of C13, and no UpdateTable task writes place 2 of it (it writes 1 place)');
    expect(entryIssues(build(2, 1, [2]))[0]).toMatchObject({
      file: 'initteams',
      msg: 'C201 takes 2 clubs from the final table of C13, and initteams.txt has no row for place 2 of it, so in the first season nobody comes from there',
    });
    // Two rows of one competition read on in the table (ENTRY.md §2.4): 1 and then 2 are three places.
    expect(codes(build(3, 3, [1, 2]))).toEqual([]);
    expect(entryIssues(build(2, 2, [1, 2]))[0]!.msg).toContain('takes 3 clubs from the final table of C13');
  });
});

describe('fill rows, with the database', () => {
  it('a nation that nations.txt does not have, and one with fewer clubs than the row asks for', () => {
    const { world, cup, pot } = cupWithPot(3);
    world.nationRow(54).nationRow(55).nationRow(56);
    // Two men's club lists, a women's list and a list of national teams (leagues.txt says which is which).
    world.country(13, 14).country(1003, 225).country(1014, 225).country(2226, 211, { women: true }).country(78, 75, { international: true });
    world.special(1003, 901, 54).special(1003, 902, 54).special(1014, 903, 54);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 3, 54);
    expect(codes(world)).toEqual([]);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 1, 55);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 1, 99);
    // Nation 56 has a women's club and a national team, and a men's cup takes neither (CONFIRMED, Samer, 5 Dec 2026).
    world.special(2226, 904, 56).special(78, 905, 56);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 1, 56);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['warn entry.pool-short', 'error entry.nation', 'warn entry.pool-short']);
    expect(issues[0]!.msg).toBe("FillFromSpecialTeamsWithNation on C201/S1/G1 asks for 1 club of nation 55, and the men's club lists of teamnationlinks.txt have 0 of that nation");
    expect(issues[1]!.msg).toBe('FillFromSpecialTeamsWithNation on C201/S1/G1 asks for clubs of nation 99, which is not in nations.txt');
    expect(issues[2]!.msg).toBe("FillFromSpecialTeamsWithNation on C201/S1/G1 asks for 1 club of nation 56, and the men's club lists of teamnationlinks.txt have 0 of that nation");
  });

  it("a women's competition is held to the women's list", () => {
    const { world, cup, pot } = cupWithPot(1);
    world.set(cup, 'is_women_competition', 'true');
    world.nationRow(56).country(13, 14).country(1003, 225).country(2226, 211, { women: true });
    world.special(2226, 904, 56).special(1003, 906, 56);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 1, 56);
    expect(codes(world)).toEqual([]);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 2, 56);
    expect(entryIssues(world).map((i) => i.msg)).toEqual([
      "FillFromSpecialTeamsWithNation on C201/S1/G1 asks for 2 clubs of nation 56, and the women's club lists of teamnationlinks.txt have 1 of that nation",
    ]);
  });

  it('without leagues.txt nothing says what a list is, and a pool is not judged', () => {
    const { world, cup, pot } = cupWithPot(1);
    world.nationRow(55).special(1003, 901, 54);
    world.task(cup, 'start', 'FillFromSpecialTeamsWithNation', pot, 1, 55);
    expect(codes(world)).toEqual([]);
  });

  it('a club named by FillWithTeam that plays in a league clubs go down from', () => {
    const { world, cup, pot, league } = cupWithPot(2);
    world.task(cup, 'start', 'FillWithTeam', pot, 1, 101).task(cup, 'start', 'FillWithTeam', pot, 2, 102);
    expect(codes(world)).toEqual([]);
    const table = world.model().nodes.get(world.model().nodes.get(league)!.children[0]!)!.children[0]!;
    world.set(table, 'info_slot_releg', 6);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['warn entry.fixed-mover']);
    expect(issues[0]!.msg).toBe('C201 names 2 clubs by FillWithTeam that play in a league clubs go up or down from (league 13). The rows never change: a club that changes division is still named next season.');
    expect(issues[0]!.id).toBe(cup);
  });
});

describe('fill rows, resolved', () => {
  it('places nobody comes to', () => {
    const { world, cup, stage, pot } = cupWithPot(8);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['error entry.empty']);
    expect(issues[0]!.msg).toBe('C201/S1/G1 has 8 places and its fill tasks bring 6 clubs: 2 places have nobody when the season starts');
    // A place advancement fills is not empty.
    const earlier = world.group(stage, 'G2', 2);
    world.task(cup, 'start', 'FillWithTeam', earlier, 1, 901).task(cup, 'start', 'FillWithTeam', earlier, 2, 902);
    world.advance(earlier, 1, pot, 7).advance(earlier, 2, pot, 8);
    expect(codes(world)).toEqual([]);
  });

  it('a group no fill task names has to get its clubs by advancement', () => {
    const { world, cup, stage, pot } = cupWithPot(2);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['error entry.empty']);
    expect(issues[0]!.msg).toBe('C201/S1/G1 has 2 places and no fill task: nobody comes into it when the season starts');
    expect(issues[0]!.id).toBe(pot);
    const earlier = world.group(stage, 'G2', 2);
    world.task(cup, 'start', 'FillWithTeam', earlier, 1, 901).task(cup, 'start', 'FillWithTeam', earlier, 2, 902);
    world.advance(earlier, 1, pot, 1);
    expect(entryIssues(world).map((i) => i.msg)).toEqual(['C201/S1/G1 has 2 places and no fill task, with 1 place filled by advancement: 1 place has nobody when the season starts']);
    world.advance(earlier, 2, pot, 2);
    expect(codes(world)).toEqual([]);
  });

  it('leaves the competitions the game fills itself alone: a friendly, a pre-season tournament', () => {
    const world = new World();
    const friendly = world.comp(900, 'INTERFRIENDLY');
    const games = world.node(4, 'S1', friendly);
    world.set(games, 'match_stagetype', 'FRIENDLY');
    world.group(games, 'G1', 8);
    // A pre-season tournament is a level of its own, with its groups straight under it (CLAUDE.md section 4.1).
    const summer = world.node(6, 'C90001', world.model().rootId);
    world.slots(world.node(5, 'G1', summer), 8);
    expect(codes(world)).toEqual([]);
  });

  it('counts what the rows ask for at most where a rule is not known', () => {
    const { world, cup, pot } = cupWithPot(8);
    world.task(cup, 'start', 'FillFromTopCoefficientCountry', pot, 1, 4, 4);
    world.task(cup, 'start', 'FillFromTopCoefficientCountry', pot, 2, 3, 4);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['error entry.empty']);
    expect(issues[0]!.msg).toBe('C201/S1/G1 has 8 places to fill and its fill tasks ask for 7 clubs at most');
    // As stock does it: more is asked for than there are places, the last rows being spares.
    world.task(cup, 'start', 'FillFromTopCoefficientCountry', pot, 3, 2, 4);
    expect(codes(world)).toEqual([]);
  });

  it('a row that can never seat anybody', () => {
    const { world, cup, pot } = cupWithPot(2);
    world.task(cup, 'start', 'FillWithTeam', pot, 1, 101).task(cup, 'start', 'FillWithTeam', pot, 2, 102);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    const issues = entryIssues(world);
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['warn entry.dead']);
    expect(issues[0]!.msg).toBe('FillFromLeague on C201/S1/G1 can never seat anybody: every place is taken before it, by advancement or by rows that name their teams');
  });

  it('a spare row after a league is not dead: the league can come up short', () => {
    const { world, cup, pot } = cupWithPot(6);
    world.league(14, 4);
    world.clubs(14, 201, 4);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    world.task(cup, 'start', 'FillFromLeague', pot, 14);
    expect(codes(world)).toEqual([]);
  });

  it('leaves a league table to the older rule about a league and its clubs', () => {
    const world = new World();
    world.league(13, 6);
    world.clubs(13, 101, 4);
    expect(codes(world)).toEqual([]);
  });
});

describe('a table CompForge builds', () => {
  const zones = { champion: true, promotion: 0, promotionPlayoff: 0, relegation: 0, relegationPlayoff: 0 };
  const league = (recordPlaces: number) => leagueFromOptions({ assetId: 9120, leagueId: 13, teams: 20, games: 2, zones, recordPlaces, season: SEASON.JUL, yearReal: 2026 });
  const withSuperCup = (recordPlaces: number): { issues: string[]; places: number } => {
    const m = cloneModel(stockModel());
    const england = resolvePath(m, 'UEFA/ENGL')!;
    const made = addCompetition(m, england, league(recordPlaces));
    addCompetition(m, england, superCupFromOptions(m, { assetId: 9121, from: [{ comp: 'UEFA/ENGL/C9120', places: 2 }], day: 220 }));
    const issues = validate(m, { db: loadStockDb() }).filter((i) => i.code.startsWith('entry.')).map((i) => `${i.sev} ${i.code}: ${i.msg}`);
    return { issues, places: tablePlaces(m, resolvePath(m, 'UEFA/ENGL/C9120') ?? made.comp) };
  };

  it('can be read by another competition: every place it keeps has its row, with nobody in it yet', () => {
    expect(withSuperCup(4)).toEqual({ issues: [], places: 4 });
    expect(withSuperCup(2)).toEqual({ issues: [], places: 2 });
  });

  it('cannot be read past the places it keeps', () => {
    expect(withSuperCup(1)).toEqual({
      issues: ['error entry.table-short: C9121 takes 2 clubs from the final table of C9120, and no UpdateTable task writes place 2 of it (it writes 1 place)'],
      places: 1,
    });
    expect(withSuperCup(0)).toEqual({
      issues: ['error entry.table-short: C9121 takes 2 clubs from the final table of C9120, and no UpdateTable task of C9120 writes that table, so nobody is ever in it'],
      places: 0,
    });
  });

  it('counts the places stock keeps', () => {
    const stock = stockModel();
    const places = (path: string): number => tablePlaces(stock, resolvePath(stock, path)!);
    // The Premier League keeps 9 places and has 11 rows; the FA Cup its two finalists; the Championship play-off none.
    expect([places('UEFA/ENGL/C13'), places('UEFA/ENGL/C201'), places('UEFA/ENGL/C414')]).toEqual([9, 2, 0]);
  });
});

describe('stock', () => {
  it('breaks none of the rules about team entry', () => {
    for (const db of [loadStockDb(), loadEntryDb()]) {
      const issues = validate(stockModel(), { db });
      expect(issues.filter((i) => i.code.startsWith('entry.'))).toEqual([]);
      expect(issues.filter((i) => i.sev !== 'info')).toEqual([]);
    }
  });

  it('has the nations its rows name, each with as many clubs as the row asks for', () => {
    const db = loadEntryDb();
    expect([...db.tables.keys()].sort()).toContain('teamnationlinks');
    const stock = stockModel();
    const rows = entriesOf(stock).filter((e) => e.rule.kind === 'nation');
    expect(rows.length).toBe(40);
    // One of them asked for a nation nobody has, then for more clubs than its nation has in the list.
    const entry = rows[0]!;
    if (entry.rule.kind !== 'nation') throw new Error('not a nation row');
    const change = (rule: typeof entry.rule): string[] => {
      const model = cloneModel(stock);
      model.rows.tasks[entry.row] = entryRow(entry.comp, entry.target, rule);
      return validate(model, { db }).filter((i) => i.code.startsWith('entry.')).map((i) => `${i.sev} ${i.code}`);
    };
    expect(change(entry.rule)).toEqual([]);
    expect(change({ ...entry.rule, nation: 9999 })).toEqual(['error entry.nation']);
    // It is the women's Champions League's first Italian club. Asked for 99, the row takes both
    // Italian clubs of the women's list, and the pot the second one is for is a place short.
    expect(nodeLabel(stock, entry.target)).toBe('C227/S1/G1');
    expect(change({ ...entry.rule, count: 99 })).toEqual(['warn entry.pool-short', 'error entry.empty']);
  });
});
