/**
 * Who is where when a season begins (CLAUDE.md §4.5): the season-start tasks applied, with
 * where every club came from. The simulator plays from this and the screens name clubs from
 * it, so its rules are checked here on their own.
 */
import { describe, expect, it } from 'vitest';
import {
  indexes, nodeLabel, plainNames, renderText, resolvePath, seatSeasonStart, slotCount, stockStart, TASK_COL,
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
