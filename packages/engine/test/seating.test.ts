/**
 * Who is where when a season begins (CLAUDE.md §4.5): the season-start tasks applied, with
 * where every club came from. The simulator plays from this and the screens name clubs from
 * it, so its rules are checked here on their own.
 */
import { describe, expect, it } from 'vitest';
import {
  indexes, nodeLabel, plainNames, renderText, resolveEntries, resolvePath, seatSeasonStart, slotCount, stockStart, TASK_COL,
  type Seating, type StartGroup,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import { World } from './simulate-helpers.ts';

const seat = (world: World): Seating => seatSeasonStart(world.model(), stockStart(world.model(), world.db()));
const teams = (group: StartGroup): (number | null)[] => group.seats.map((s) => s?.team ?? null);

describe('seating a league and a pot', () => {
  it('puts a league into its table and says which table place each club holds', () => {
    const world = new World();
    const league = world.league(13, 4);
    world.club(104, 13, 1).club(103, 13, 2).club(102, 13, 3).club(101, 13, 4);
    const group = seat(world).groups.get(league.group)!;
    expect(group).toMatchObject({ id: league.group, comp: league.comp, kind: 'table', blocked: null, settled: true });
    expect(teams(group)).toEqual([104, 103, 102, 101]);
    expect(group.seats.map((s) => s!.origin)).toEqual([1, 2, 3, 4].map((place) => ({ kind: 'league', league: 13, place })));
  });

  it('leaves out a club that is already in the competition, and keeps its table place on the others', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const cup = world.comp(208, 'CUP');
    const setup = world.stage(cup, 'S1', 'SETUP');
    const seeded = world.group(setup, 'G1', 1);
    const pot = world.group(setup, 'G2', 3);
    world.task(cup, 'start', 'FillWithTeam', seeded, 1, 102).task(cup, 'start', 'FillFromLeague', pot, 13);
    const seating = seat(world);
    expect(seating.groups.get(seeded)!.seats).toEqual([{ team: 102, origin: { kind: 'team' } }]);
    // 102 is in already: the pot takes 101, 103 and 104, who are 1st, 3rd and 4th of the league.
    expect(seating.groups.get(pot)!.seats).toEqual([
      { team: 101, origin: { kind: 'league', league: 13, place: 1 } },
      { team: 103, origin: { kind: 'league', league: 13, place: 3 } },
      { team: 104, origin: { kind: 'league', league: 13, place: 4 } },
    ]);
  });

  it('fills the free places only: a place that advancement fills is left for it', () => {
    const world = new World();
    const league = world.league(13, 4);
    world.clubs(13, 101, 4);
    const cup = world.comp(201, 'CUP');
    const pot = world.group(world.stage(cup, 'S1', 'SETUP'), 'G1', 3);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    // Place 2 of the pot belongs to the league's winner at the end of the season.
    world.advance(league.group, 1, pot, 2);
    const group = seat(world).groups.get(pot)!;
    expect(teams(group)).toEqual([101, null, 102]);
    expect([...group.advanced]).toEqual([1]);
    expect(group.settled).toBe(true);
  });
});

describe('seating from last season\'s tables', () => {
  function superCup(league: readonly number[], cupTable: readonly number[], backup: boolean): { world: World; pot: number; cup: number; top: number } {
    const world = new World();
    const top = world.league(13, 6);
    world.clubs(13, 101, 6).lastSeason(top.comp, league);
    const cup = world.comp(201, 'CUP');
    world.lastSeason(cup, cupTable);
    const comp = world.comp(228, 'SUPERCUP');
    const pot = world.group(world.stage(comp, 'S1', 'SETUP'), 'G1', 4);
    if (backup) world.task(comp, 'start', 'FillFromCompTableBackupLeague', pot, cup, 13, 2);
    else world.task(comp, 'start', 'FillFromCompTable', pot, cup, 2);
    world.task(comp, 'start', 'FillFromCompTable', pot, top.comp, 2);
    return { world, pot, cup, top: top.comp };
  }

  it('says which place of which table each club had', () => {
    const { world, pot, cup, top } = superCup([105, 106], [103, 104], false);
    expect(seat(world).groups.get(pot)!.seats).toEqual([
      { team: 103, origin: { kind: 'table', comp: cup, place: 1 } },
      { team: 104, origin: { kind: 'table', comp: cup, place: 2 } },
      { team: 105, origin: { kind: 'table', comp: top, place: 1 } },
      { team: 106, origin: { kind: 'table', comp: top, place: 2 } },
    ]);
  });

  it('a double winner: the cup\'s next club comes in, and the seat says for whom and from where', () => {
    // 103 won the cup and the league; the cup's table goes on to a third place here.
    const { world, pot, cup, top } = superCup([103, 106], [103, 104, 102], false);
    const seating = seat(world);
    expect(seating.groups.get(pot)!.seats).toEqual([
      { team: 103, origin: { kind: 'table', comp: cup, place: 1 } },
      { team: 104, origin: { kind: 'table', comp: cup, place: 2 } },
      { team: 106, origin: { kind: 'table', comp: top, place: 2 } },
      { team: 102, origin: { kind: 'instead', of: 103, named: { comp: top, place: 1 }, cup, cupPlace: 3, league: null } },
    ]);
    expect(seating.findings.map((f) => [f.sev, f.code, f.comp, f.id])).toEqual([['info', 'fallback', seating.groups.get(pot)!.comp, pot]]);
  });

  it('the cup has nobody left: the backup league\'s next club, and the seat names the league', () => {
    const { world, pot, cup, top } = superCup([103, 106, 105], [103, 104], true);
    expect(seat(world).groups.get(pot)!.seats[3]).toEqual({
      team: 105, origin: { kind: 'instead', of: 103, named: { comp: top, place: 1 }, cup, cupPlace: null, league: 13 },
    });
  });

  it('closes the group where the rule gives nobody, and says why', () => {
    const { world, pot } = superCup([103, 106, 105], [103, 104], false);
    const seating = seat(world);
    const group = seating.groups.get(pot)!;
    expect(group.settled).toBe(false);
    expect(group.blocked?.why).toBe('double-winner');
    expect(renderText(group.blocked!.text, plainNames(world.model()))).toBe('team 103 would come into C228/S1/G1 twice, and C201 has nobody left to give, and its fill names no backup league (open question 6).');
    // The clubs that were named once are in their places; the last place has nobody.
    expect(teams(group)).toEqual([103, 104, 106, null]);
    expect(seating.stopped.get(group.comp)).toBe(pot);
  });
});

describe('a task whose rule is not known', () => {
  it('stops its competition: groups seated before it are settled, the ones after it are not touched', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const europe = world.comp(223, 'CUP', 1);
    const setup = world.stage(europe, 'S1', 'SETUP');
    const before = world.group(setup, 'G1', 2);
    const byRank = world.group(setup, 'G2', 2);
    const after = world.group(setup, 'G3', 2);
    world.task(europe, 'start', 'FillWithTeam', before, 1, 101).task(europe, 'start', 'FillWithTeam', before, 2, 102);
    world.task(europe, 'start', 'FillFromTopCoefficientCountry', byRank, 1, 2, 2);
    world.task(europe, 'start', 'FillWithTeam', after, 1, 103);
    const seating = seat(world);
    expect(seating.groups.get(before)).toMatchObject({ settled: true, blocked: null });
    expect(teams(seating.groups.get(before)!)).toEqual([101, 102]);
    expect(seating.groups.get(byRank)).toMatchObject({ settled: false, blocked: { why: 'coefficient' } });
    expect(seating.groups.get(after)).toMatchObject({ settled: false, blocked: null });
    expect(teams(seating.groups.get(after)!)).toEqual([null, null]);
    expect([...seating.stopped]).toEqual([[europe, byRank]]);
    // Another competition is not held up by it.
    const league = [...seating.groups.values()].find((g) => g.kind === 'table')!;
    expect(league.settled).toBe(true);
    expect(teams(league)).toEqual([101, 102, 103, 104]);
  });

  it('leaves out the competitions that are not asked for', () => {
    const world = new World();
    const league = world.league(13, 2);
    const other = world.league(14, 2);
    world.clubs(13, 101, 2).clubs(14, 201, 2);
    const model = world.model();
    const seating = seatSeasonStart(model, stockStart(model, world.db()), (comp) => comp.id === league.comp);
    expect([...seating.groups.keys()]).toEqual([league.group]);
    expect(seating.groups.has(other.group)).toBe(false);
  });
});

describe('stock, as the season starts', () => {
  const model = stockModel();
  const seating = seatSeasonStart(model, stockStart(model, loadStockDb()));
  const idx = indexes(model);
  const fills = (groupId: number): number => (idx.tasksTarget.get(groupId) ?? []).filter((r) => r[TASK_COL.when] === 'start' && (r[TASK_COL.action] ?? '').startsWith('Fill')).length;

  it('knows every group that holds clubs, and seats no club twice in one competition', () => {
    expect(seating.groups.size).toBeGreaterThan(900);
    for (const group of seating.groups.values()) expect(group.seats.length, nodeLabel(model, group.id)).toBe(slotCount(model, group.id));
    const byComp = new Map<number, number[]>();
    for (const group of seating.groups.values()) {
      byComp.set(group.comp, [...(byComp.get(group.comp) ?? []), ...group.seats.flatMap((s) => (s ? [s.team] : []))]);
    }
    for (const [comp, clubs] of byComp) expect(new Set(clubs).size, nodeLabel(model, comp)).toBe(clubs.length);
  });

  it('settles a group when all its tasks were applied, and only then', () => {
    let settledWithFills = 0;
    for (const group of seating.groups.values()) {
      if (group.blocked !== null) expect(group.settled, nodeLabel(model, group.id)).toBe(false);
      if (!seating.stopped.has(group.comp)) expect(group.settled, nodeLabel(model, group.id)).toBe(true);
      if (fills(group.id) === 0) expect(group.seats.every((s) => s === null), nodeLabel(model, group.id)).toBe(true);
      else if (group.settled) settledWithFills++;
    }
    expect(settledWithFills).toBeGreaterThan(80);
    // Every competition that was stopped names the group it stopped at.
    for (const [comp, groupId] of seating.stopped) {
      expect(seating.groups.get(groupId)?.comp).toBe(comp);
      expect(seating.groups.get(groupId)?.blocked).not.toBeNull();
    }
  });

  it('seats the Scottish Cup by the table as it stands, and the German Supercup with the cup\'s runner-up', () => {
    const pot = seating.groups.get(resolvePath(model, 'UEFA/SCOT/C219/S1/G1')!)!;
    expect(pot.settled).toBe(true);
    expect(pot.seats.map((s) => s!.origin)).toEqual(Array.from({ length: 12 }, (_, i) => ({ kind: 'league', league: 50, place: i + 1 })));
    const superCup = seating.groups.get(resolvePath(model, 'UEFA/GERM/C207/S1/G1')!)!;
    const pokal = resolvePath(model, 'UEFA/GERM/C206')!;
    const bundesliga = resolvePath(model, 'UEFA/GERM/C19')!;
    expect(superCup.seats.map((s) => s!.origin)).toEqual([
      { kind: 'table', comp: pokal, place: 1 },
      { kind: 'instead', of: superCup.seats[0]!.team, named: { comp: bundesliga, place: 1 }, cup: pokal, cupPlace: 2, league: null },
    ]);
  });
});

describe('what every fill row did (ENTRY.md §5.1)', () => {
  it('says whom a row seated, whom it passed over, and how many it had left when the pot was full', () => {
    const world = new World();
    world.league(13, 6);
    world.clubs(13, 101, 6);
    const cup = world.comp(201, 'CUP');
    const pot = world.group(world.stage(cup, 'S1', 'SETUP'), 'G1', 4);
    world.task(cup, 'start', 'FillWithTeam', pot, 2, 103);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    const seating = seat(world);
    const rows = seating.rows.filter((r) => r.comp === cup);
    expect(rows.map((r) => [r.rule.kind, r.state, r.reading, r.asked, r.room])).toEqual([
      ['team', 'applied', 'confirmed', 1, 4],
      ['league', 'applied', 'confirmed', null, 3],
    ]);
    expect(rows[0]!.seated).toEqual([{ place: 2, team: 103 }]);
    // The league's clubs take the free places in table order; 103 is in already, and two clubs have no place.
    expect(rows[1]!.seated).toEqual([{ place: 1, team: 101 }, { place: 3, team: 102 }, { place: 4, team: 104 }]);
    expect(rows[1]!.passed).toEqual([{ team: 103, why: 'in' }]);
    expect(rows[1]!.over).toBe(2);
    // The rows come back in the order of tasks.txt, whatever order they were applied in.
    expect(seating.rows.map((r) => r.row)).toEqual([...seating.rows.map((r) => r.row)].sort((a, b) => a - b));
  });

  it('marks a row it cannot read, the rows after it, and a row that names a place the group does not have', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const europe = world.comp(223, 'CUP', 1);
    const setup = world.stage(europe, 'S1', 'SETUP');
    const first = world.group(setup, 'G1', 2);
    const second = world.group(setup, 'G2', 2);
    world.task(europe, 'start', 'FillWithTeam', first, 3, 101);
    world.task(europe, 'start', 'FillFromTopCoefficientCountry', first, 1, 2, 2);
    world.task(europe, 'start', 'FillWithTeam', second, 1, 103);
    const rows = seat(world).rows.filter((r) => r.comp === europe);
    expect(rows.map((r) => [r.state, r.reading])).toEqual([['bad', null], ['unknown', null], ['unreached', null]]);
    expect(rows[1]!.why).toContain('country coefficient rank');
    expect(rows.every((r) => r.seated.length === 0)).toBe(true);
  });
});

describe("the paper's readings (ENTRY.md, each marked INFERRED there)", () => {
  /** The women's Champions League, small: last season's winner, then two leagues with a cap, then one place more with a higher cap. */
  function capped(holder: number): { world: World; phase: number; qualifying: number; cup: number } {
    const world = new World();
    world.league(13, 6);
    world.clubs(13, 101, 6).country(13, 14);
    world.league(53, 4);
    world.clubs(53, 201, 4).country(53, 45);
    const cup = world.comp(301, 'INTERCUP', 1);
    world.lastSeason(cup, [holder]);
    const setup = world.stage(cup, 'S1', 'SETUP');
    const phase = world.group(setup, 'G1', 3);
    const qualifying = world.group(setup, 'G2', 3);
    world.task(cup, 'start', 'FillFromCompTable', phase, cup, 1);
    world.task(cup, 'start', 'FillFromLeagueMaxFromCountry', phase, 13, 2, 3);
    world.task(cup, 'start', 'FillFromLeagueMaxFromCountry', qualifying, 13, 1, 3);
    world.task(cup, 'start', 'FillFromLeagueMaxFromCountry', qualifying, 53, 2, 3);
    world.task(cup, 'start', 'FillFromLeagueMaxFromCountry', qualifying, 13, 1, 4);
    return { world, phase, qualifying, cup };
  }

  it('FillFromLeagueMaxFromCountry takes the next clubs of the league, and the last row is a fallback that is not needed', () => {
    const { world, phase, qualifying, cup } = capped(201);
    const seating = seat(world);
    expect(teams(seating.groups.get(phase)!)).toEqual([201, 101, 102]);
    expect(teams(seating.groups.get(qualifying)!)).toEqual([103, 202, 203]);
    expect(seating.groups.get(qualifying)!.seats[0]!.origin).toEqual({ kind: 'league', league: 13, place: 3 });
    const rows = seating.rows.filter((r) => r.comp === cup);
    expect(rows.map((r) => [r.rule.kind, r.state, r.reading, r.seated.length, r.over])).toEqual([
      ['table', 'applied', 'confirmed', 1, 0],
      ['leagueCapped', 'applied', 'paper', 2, 0],
      ['leagueCapped', 'applied', 'paper', 1, 0],
      ['leagueCapped', 'applied', 'paper', 2, 0],
      ['leagueCapped', 'applied', 'paper', 0, 1],
    ]);
    // The winner is a club of the second league: it is passed over there, and counts for its country.
    expect(rows[3]!.passed).toEqual([{ team: 201, why: 'in' }]);
    expect(seating.stopped.size).toBe(0);
  });

  it('stops at the cap of the country, and the row with the higher cap then brings the place back', () => {
    // Last season's winner is a club of the first league and has a place of its own.
    const { world, phase, qualifying, cup } = capped(103);
    const seating = seat(world);
    expect(teams(seating.groups.get(phase)!)).toEqual([103, 101, 102]);
    expect(teams(seating.groups.get(qualifying)!)).toEqual([201, 202, 104]);
    const rows = seating.rows.filter((r) => r.comp === cup);
    // Three clubs of the country are in, and the row allows three.
    expect(rows[2]!.seated).toEqual([]);
    expect(rows[2]!.passed).toEqual([{ team: 101, why: 'in' }, { team: 102, why: 'in' }, { team: 103, why: 'in' }, { team: 104, why: 'cap' }]);
    expect(rows[4]!.seated).toEqual([{ place: 3, team: 104 }]);
  });

  it('needs leagues.txt for the cap, and says so when the league is not in it', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const cup = world.comp(301, 'CUP');
    const pot = world.group(world.stage(cup, 'S1', 'SETUP'), 'G1', 2);
    world.task(cup, 'start', 'FillFromLeagueMaxFromCountry', pot, 13, 2, 2);
    const seating = seat(world);
    expect(seating.groups.get(pot)!.blocked?.why).toBe('task');
    expect(seating.rows.find((r) => r.group === pot)).toMatchObject({ state: 'unknown', reading: null });
  });

  it('a table that one competition reads more than once: each row takes the next places', () => {
    const world = new World();
    const qualifiers = world.comp(981, 'INTERQUAL', 1);
    world.lastSeason(qualifiers, [11, 12, 13, 14, 15]);
    const finals = world.comp(980, 'INTERCUP', 1);
    const setup = world.stage(finals, 'S1', 'SETUP');
    const first = world.group(setup, 'G1', 2);
    const second = world.group(setup, 'G2', 2);
    world.task(finals, 'start', 'FillFromCompTable', first, qualifiers, 2);
    world.task(finals, 'start', 'FillFromCompTable', second, qualifiers, 1);
    // As the Asian Champions League asks the Indian league for 1 and then for 2: the last club has no room.
    world.task(finals, 'start', 'FillFromCompTable', second, qualifiers, 2);
    const seating = seat(world);
    expect(teams(seating.groups.get(first)!)).toEqual([11, 12]);
    expect(teams(seating.groups.get(second)!)).toEqual([13, 14]);
    expect(seating.groups.get(second)!.seats[1]!.origin).toEqual({ kind: 'table', comp: qualifiers, place: 4 });
    const rows = seating.rows.filter((r) => r.comp === finals);
    expect(rows.map((r) => [r.reading, r.seated.length, r.over])).toEqual([['confirmed', 2, 0], ['paper', 1, 0], ['paper', 1, 1]]);
    expect(seating.stopped.size).toBe(0);
  });

  /** Two cups that hang together: the lower one depends on the upper one, and its rows come first in tasks.txt. */
  function pair(upperBlocked: boolean): { world: World; upper: number; lower: number; lowerPot: number; cup: number } {
    const world = new World();
    world.league(13, 6);
    world.clubs(13, 101, 6);
    const cup = world.comp(201, 'CUP');
    const upper = world.comp(301, 'INTERCUP', 1);
    const lower = world.comp(302, 'INTERCUP', 1);
    world.set(lower, 'advance_teamcompdependency', upper);
    const upperPot = world.group(world.stage(upper, 'S1', 'SETUP'), 'G1', 2);
    const lowerPot = world.group(world.stage(lower, 'S1', 'SETUP'), 'G1', 3);
    world.task(lower, 'start', 'FillFromCompTableBackupLeague', lowerPot, cup, 13, 1);
    world.task(lower, 'start', 'FillFromLeague', lowerPot, 13);
    if (upperBlocked) world.task(upper, 'start', 'FillFromTopCoefficientCountry', upperPot, 1, 2, 2);
    else world.task(upper, 'start', 'FillWithTeam', upperPot, 1, 101).task(upper, 'start', 'FillWithTeam', upperPot, 2, 102);
    return { world, upper, lower, lowerPot, cup };
  }

  it('leaves out the clubs of a competition this one depends on, which is seated first', () => {
    const { world, upper, lower, lowerPot, cup } = pair(false);
    // The cup's winner is in the upper competition; its runner-up is not.
    world.lastSeason(cup, [101, 105]);
    const seating = seat(world);
    expect(teams(seating.groups.get(lowerPot)!)).toEqual([105, 103, 104]);
    expect(seating.groups.get(lowerPot)!.seats[0]!.origin).toEqual({
      kind: 'instead', of: 101, named: { comp: cup, place: 1 }, cup, cupPlace: 2, league: null, parent: upper,
    });
    const rows = seating.rows.filter((r) => r.comp === lower);
    expect(rows.map((r) => [r.rule.kind, r.reading])).toEqual([['tableBackupLeague', 'paper'], ['league', 'paper']]);
    expect(rows[0]!.passed).toEqual([{ team: 101, why: 'parent' }]);
    expect(rows[1]!.passed).toEqual([{ team: 101, why: 'parent' }, { team: 102, why: 'parent' }, { team: 105, why: 'in' }]);
    expect(rows[1]!.over).toBe(1);
    const note = seating.findings.find((f) => f.comp === lower)!;
    expect(renderText(note.msg, plainNames(world.model()))).toBe("C302/S1/G1: team 101 are in C301, so the place went to team 105, the next club in last season's table of C201.");
  });

  it('the cup has nobody left for a winner that is in the other competition: the backup league gives its best-placed club', () => {
    const { world, lowerPot, cup } = pair(false);
    world.lastSeason(cup, [101, 102]);
    const origin = seat(world).groups.get(lowerPot)!.seats[0]!;
    expect(origin.team).toBe(103);
    expect(origin.origin).toMatchObject({ kind: 'instead', of: 101, cupPlace: null, league: 13 });
  });

  it('waits when the clubs of the competition it depends on are not known', () => {
    const { world, upper, lower, lowerPot, cup } = pair(true);
    world.lastSeason(cup, [101, 105]);
    const seating = seat(world);
    expect(seating.stopped.get(upper)).toBeDefined();
    expect(seating.groups.get(lowerPot)!.blocked?.why).toBe('waits');
    expect(renderText(seating.groups.get(lowerPot)!.blocked!.text, plainNames(world.model()))).toBe('The clubs of C301 do not come into C302 (advance_teamcompdependency), and who is in C301 is not known.');
    expect(seating.rows.filter((r) => r.comp === lower).map((r) => r.state)).toEqual(['unknown', 'unreached']);
  });

  it('FillFromCompTablePosBackupSameLeague: for a winner that is in already, the next club of the league it plays in', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    world.league(53, 4);
    world.clubs(53, 201, 4);
    const third = world.comp(226, 'INTERCUP', 1);
    world.lastSeason(third, [202]);
    const second = world.comp(224, 'INTERCUP', 1);
    const pot = world.group(world.stage(second, 'S1', 'SETUP'), 'G1', 3);
    world.task(second, 'start', 'FillWithTeam', pot, 1, 202);
    world.task(second, 'start', 'FillWithTeam', pot, 2, 201);
    world.task(second, 'start', 'FillFromCompTablePosBackupSameLeague', pot, third, 1);
    const seating = seat(world);
    expect(seating.groups.get(pot)!.seats[2]).toEqual({
      team: 203, origin: { kind: 'instead', of: 202, named: { comp: third, place: 1 }, cup: third, cupPlace: null, league: 53, own: true },
    });
    expect(seating.rows.find((r) => r.rule.kind === 'tableBackupOwnLeague')).toMatchObject({ state: 'applied', reading: 'paper' });
  });
});

describe('stock, row by row', () => {
  const model = stockModel();
  const seating = seatSeasonStart(model, stockStart(model, loadStockDb()));
  const at = (path: string): number => resolvePath(model, path)!;

  it('has an outcome for every fill row, and applies every row of a competition it did not stop', () => {
    expect(seating.rows.length).toBe(model.rows.tasks.filter((r) => r[TASK_COL.when] === 'start' && (r[TASK_COL.action] ?? '').startsWith('Fill')).length);
    for (const row of seating.rows) {
      if (!seating.stopped.has(row.comp)) expect(row.state, `tasks line ${row.row + 1}`).toBe('applied');
      else expect(['applied', 'unknown', 'unreached'], `tasks line ${row.row + 1}`).toContain(row.state);
      expect(row.reading === null, `tasks line ${row.row + 1}`).toBe(row.state !== 'applied');
    }
    // Nothing in stock is a row the validator would report.
    expect(seating.rows.filter((r) => r.state === 'bad')).toEqual([]);
  });

  it('is what resolveEntries gives: the one resolver the validator, the dry run and the screens read (ENTRY.md §5.1)', () => {
    const resolved = resolveEntries(model, loadStockDb());
    expect(resolved.rows).toEqual(seating.rows);
    expect([...resolved.stopped]).toEqual([...seating.stopped]);
    expect([...resolved.groups.keys()]).toEqual([...seating.groups.keys()]);
    // Given a start of its own it resolves that season: with nobody in any league, no league row seats anybody.
    const empty = resolveEntries(model, loadStockDb(), { leagues: new Map(), tables: new Map() });
    expect(empty.rows.filter((r) => r.rule.kind === 'league' && r.seated.length > 0)).toEqual([]);
  });

  it('seats the Asian Champions League: four leagues up to their caps, then two of the three the Indian league keeps', () => {
    const pot = seating.groups.get(at('AFC/C3005/S1/G1'))!;
    expect(pot.settled).toBe(true);
    expect(pot.seats.every((s) => s !== null)).toBe(true);
    const rows = seating.rows.filter((r) => r.group === pot.id);
    expect(rows.map((r) => [r.rule.kind, r.reading, r.asked, r.seated.length, r.over])).toEqual([
      ['leagueCapped', 'paper', 4, 4, 0],
      ['leagueCapped', 'paper', 4, 4, 0],
      ['leagueCapped', 'paper', 4, 4, 0],
      ['leagueCapped', 'paper', 2, 2, 0],
      ['table', 'confirmed', 1, 1, 0],
      ['table', 'paper', 2, 1, 1],
    ]);
    const india = at('AFC/INDI/C2149');
    expect(pot.seats.slice(14).map((s) => s!.origin)).toEqual([{ kind: 'table', comp: india, place: 1 }, { kind: 'table', comp: india, place: 2 }]);
  });

  it('reads a row by the paper only where stock leaves it no other way', () => {
    const paper = seating.rows.filter((r) => r.reading === 'paper');
    // The capped league rows, and the table rows that come after another row of the same table.
    expect(new Set(paper.map((r) => r.rule.kind))).toEqual(new Set(['leagueCapped', 'table']));
    expect(paper.filter((r) => r.rule.kind === 'table').map((r) => nodeLabel(model, r.group))).toEqual(['C3005/S1/G1']);
  });

  it('stops the EURO at its first pot: the files have nobody in the qualifiers table yet', () => {
    // Once the qualifiers are played, its four pots each take the next six (the format check does that).
    const euro = at('UEFA/C980');
    expect(seating.stopped.get(euro)).toBe(at('UEFA/C980/S1/G1'));
    expect(seating.groups.get(at('UEFA/C980/S1/G1'))!.blocked?.why).toBe('empty-table');
    expect(seating.rows.filter((r) => r.comp === euro).map((r) => r.state)).toEqual(['unknown', 'unreached', 'unreached', 'unreached']);
  });
});
