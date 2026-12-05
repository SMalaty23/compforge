/**
 * The dry run on a group stage that leads into a knockout (KNOCKOUT.md, Samer's paper):
 * a round that rules out two clubs of one group is drawn so that no tie has two, and two
 * clubs of one group that do meet again straight after the groups are a note, not a problem.
 *
 * The small worlds are written out line by line. What stock itself does is at the end.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, cloneModel, groupsKnockoutFromOptions, keptApart, plainNames, prepareExport, renderText, resolvePath, SEASON, simFindings, simulate, slotCount,
  type SimFinding, type SimSeason,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import { World } from './simulate-helpers.ts';

const first = (world: World, seed: number): SimSeason => simulate(world.model(), world.db(), { seed, seasons: 1 }).seasons[0]!;
const of = (season: SimSeason, code: SimFinding['code']): SimFinding[] => season.findings.filter((f) => f.code === code);

/** A group stage of `groups` tables of three, each pair meeting once. Clubs are 101, 102, 103 in the first group, 104... in the next. */
function groupStage(world: World, comp: number, groups: number): { stage: number; tables: number[]; groupOf: (team: number) => number } {
  const stage = world.node(4, 'S1', comp);
  world.set(stage, 'match_stagetype', 'LEAGUE').set(stage, 'match_matchsituation', 'GROUP');
  for (let round = 1; round <= 3; round++) world.day(stage, 7 * round, round);
  const tables: number[] = [];
  for (let g = 0; g < groups; g++) {
    const table = world.group(stage, `G${g + 1}`, 3);
    world.set(table, 'num_games', 1);
    for (let place = 1; place <= 3; place++) world.task(comp, 'start', 'FillWithTeam', table, place, 101 + g * 3 + (place - 1));
    tables.push(table);
  }
  world.clubs(13, 101, groups * 3);
  return { stage, tables, groupOf: (team) => Math.floor((team - 101) / 3) };
}

/**
 * The AFC Champions League's way, small: the winners into one pot and the runners-up into
 * another, then a drawn round, each tie a winner (slot 1) against a runner-up (slot 2).
 */
function drawnAfterGroups(protect: boolean, groups = 4): { world: World; comp: number; ties: number[]; groupOf: (team: number) => number } {
  const world = new World();
  const comp = world.comp(301, 'CUP');
  const { stage, tables, groupOf } = groupStage(world, comp, groups);
  const pots = world.stage(comp, 'S2', 'SETUP');
  const winners = world.group(pots, 'G1', groups);
  const runnersUp = world.group(pots, 'G2', groups);
  tables.forEach((table, g) => world.advance(table, 1, winners, g + 1).advance(table, 2, runnersUp, g + 1));
  const round = world.stage(comp, 'S3', 'KO1LEG');
  if (protect) world.set(round, 'advance_maxteamsgroup', 1).set(round, 'advance_maxteamsstageref', stage);
  const ties = Array.from({ length: groups }, (_, k) => world.tie(round, `G${k + 1}`, [40]));
  ties.forEach((tie) => world.advance(winners, 0, tie, 1));
  ties.forEach((tie) => world.advance(runnersUp, 0, tie, 2));
  return { world, comp, ties, groupOf };
}

describe('a drawn round after a group stage', () => {
  const SEEDS = Array.from({ length: 60 }, (_, k) => k + 1);
  /** In how many of the seeds some tie of the round has two clubs of one group. */
  const sameGroup = (made: ReturnType<typeof drawnAfterGroups>): number[] => SEEDS.filter((seed) => {
    const season = first(made.world, seed);
    return made.ties.some((tie) => {
      const [a, b] = season.groups.get(tie)!.seats;
      return made.groupOf(a!) === made.groupOf(b!);
    });
  });

  it('never has two clubs of one group in a tie when the round rules it out (advance_maxteamsgroup 1)', () => {
    const made = drawnAfterGroups(true);
    expect(keptApart(made.world.model(), made.world.model().nodes.get(made.ties[0]!)!)).not.toBeNull();
    expect(sameGroup(made)).toEqual([]);
    for (const seed of SEEDS.slice(0, 10)) {
      const season = first(made.world, seed);
      expect(season.comps.get(made.comp)!.status).toBe('played');
      expect(of(season, 'rematch')).toEqual([]);
      expect(of(season, 'draw.same-group')).toEqual([]);
      // Every tie is still a group winner against a runner-up.
      for (const tie of made.ties) expect(season.groups.get(tie)!.seats.every((team) => team !== null)).toBe(true);
    }
  });

  it('is still a draw: the same clubs do not always meet', () => {
    const made = drawnAfterGroups(true);
    const draws = new Set(SEEDS.slice(0, 20).map((seed) => made.ties.map((tie) => first(made.world, seed).groups.get(tie)!.seats.join('v')).join(' ')));
    expect(draws.size).toBeGreaterThan(5);
  });

  it('can have two clubs of one group in a tie without the two rows, and then says so in a note', () => {
    const made = drawnAfterGroups(false);
    expect(keptApart(made.world.model(), made.world.model().nodes.get(made.ties[0]!)!)).toBeNull();
    const seeds = sameGroup(made);
    // Four winners against four runners-up: a draw with no such tie is 9 of the 24.
    expect(seeds.length).toBeGreaterThan(SEEDS.length / 3);
    const season = first(made.world, seeds[0]!);
    const notes = of(season, 'rematch');
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((f) => f.sev === 'info' && f.comp === made.comp && made.ties.includes(f.id!))).toBe(true);
    const tie = season.groups.get(notes[0]!.id!)!;
    expect(made.groupOf(tie.seats[0]!)).toBe(made.groupOf(tie.seats[1]!));
    expect(renderText(notes[0]!.msg, plainNames(made.world.model()))).toMatch(/^team \d+ and team \d+ were both in C301\/S1\/G\d and meet again straight after the groups, in C301\/S3\/G\d\. Stock's EURO can do the same \(KNOCKOUT\.md\)\.$/);
    // It holds nothing up: the competition is played to the end.
    expect(season.comps.get(made.comp)!.status).toBe('played');
    expect(season.findings.filter((f) => f.sev !== 'info')).toEqual([]);
  });

  it('draws the unprotected round as it always did: the two rows change nothing where they are not', () => {
    // The first draw is the plain one, so a draw that already keeps the clubs apart is kept.
    const open = drawnAfterGroups(false);
    const kept = drawnAfterGroups(true);
    const clean = SEEDS.filter((seed) => !sameGroup(open).includes(seed)).slice(0, 5);
    expect(clean.length).toBe(5);
    for (const seed of clean) {
      expect(kept.ties.map((tie) => first(kept.world, seed).groups.get(tie)!.seats)).toEqual(open.ties.map((tie) => first(open.world, seed).groups.get(tie)!.seats));
    }
  });

  it('reports a draw that cannot keep the clubs of one group apart', () => {
    // Three clubs of the first group and one of the second, drawn into two ties: one tie has two of the first.
    const world = new World();
    const comp = world.comp(301, 'CUP');
    const { stage, tables } = groupStage(world, comp, 2);
    const pot = world.group(world.stage(comp, 'S2', 'SETUP'), 'G1', 4);
    world.advance(tables[0]!, 1, pot, 1).advance(tables[0]!, 2, pot, 2).advance(tables[0]!, 3, pot, 3).advance(tables[1]!, 1, pot, 4);
    const round = world.stage(comp, 'S3', 'KO1LEG');
    world.set(round, 'advance_maxteamsgroup', 1).set(round, 'advance_maxteamsstageref', stage);
    const ties = [world.tie(round, 'G1', [40]), world.tie(round, 'G2', [40])];
    world.advance(pot, 0, ties[0]!, 1).advance(pot, 0, ties[0]!, 2).advance(pot, 0, ties[1]!, 1).advance(pot, 0, ties[1]!, 2);
    for (const seed of [1, 2, 3]) {
      const season = first(world, seed);
      const found = of(season, 'draw.same-group');
      expect(found.length).toBe(1);
      expect(found[0]).toMatchObject({ sev: 'warn', comp });
      expect(ties).toContain(found[0]!.id);
      expect(renderText(found[0]!.msg, plainNames(world.model()))).toMatch(/has to keep the clubs of one group apart \(advance_maxteamsgroup\), and no draw does: .+ has two clubs of one group\.$/);
      // As few as can be: one tie, never both.
      expect(of(season, 'rematch').length).toBe(1);
      expect(season.comps.get(comp)!.status).toBe('played');
    }
  });
});

describe('two clubs of one group in the first knockout round', () => {
  /** Two groups of three, the top two through to semi-finals that are written tie by tie. */
  function fixed(pairs: readonly [[number, number], [number, number]][], viaPot = false): { world: World; comp: number; ties: number[]; final: number; tables: number[] } {
    const world = new World();
    const comp = world.comp(301, 'CUP');
    const { tables } = groupStage(world, comp, 2);
    let from = (group: number, place: number): [number, number] => [tables[group]!, place];
    if (viaPot) {
      // A pot that hands its clubs on as they were seated: A1, A2, B1, B2.
      const pot = world.group(world.stage(comp, 'S2', 'SETUP'), 'G1', 4);
      tables.forEach((table, g) => world.advance(table, 1, pot, g * 2 + 1).advance(table, 2, pot, g * 2 + 2));
      from = (group, place) => [pot, group * 2 + place];
    }
    const semis = world.stage(comp, viaPot ? 'S3' : 'S2', 'KO1LEG');
    const ties = pairs.map((pair, k) => {
      const tie = world.tie(semis, `G${k + 1}`, [40]);
      pair.forEach(([group, place], slot) => world.advance(...from(group, place), tie, slot + 1));
      return tie;
    });
    const final = world.tie(world.stage(comp, viaPot ? 'S4' : 'S3', 'KO1LEG'), 'G1', [50]);
    world.advance(ties[0]!, 1, final, 1).advance(ties[1]!, 1, final, 2);
    return { world, comp, ties, final, tables };
  }
  /** A1 v B2 and B1 v A2. */
  const CROSSED: [[number, number], [number, number]][] = [[[0, 1], [1, 2]], [[1, 1], [0, 2]]];
  /** A1 v A2 and B1 v B2. */
  const SAME: [[number, number], [number, number]][] = [[[0, 1], [0, 2]], [[1, 1], [1, 2]]];

  it('is not noted when the ties cross the groups', () => {
    const { world, comp } = fixed(CROSSED);
    const season = first(world, 1);
    expect(season.comps.get(comp)!.status).toBe('played');
    expect(of(season, 'rematch')).toEqual([]);
  });

  it('is noted for every tie that pairs a group with itself, by name', () => {
    const { world, comp, ties, tables } = fixed(SAME);
    const season = first(world, 1);
    const notes = of(season, 'rematch');
    expect(notes.map((f) => [f.sev, f.comp, f.id])).toEqual(ties.map((tie) => ['info', comp, tie]));
    const names = plainNames(world.model());
    const group = (id: number): string => renderText(`{obj:${id}}`, names);
    expect(renderText(notes[0]!.msg, names)).toContain(`were both in ${group(tables[0]!)} and meet again straight after the groups, in ${group(ties[0]!)}`);
    expect(renderText(notes[1]!.msg, names)).toContain(`were both in ${group(tables[1]!)}`);
    // The dry run plays what the files say: it is the validator that refuses such a bracket.
    expect(season.comps.get(comp)!.status).toBe('played');
  });

  it('is noted through a pot as well: a pot passes on where a club last played', () => {
    const through = fixed(SAME, true);
    expect(of(first(through.world, 1), 'rematch').map((f) => f.id)).toEqual(through.ties);
    const crossed = fixed(CROSSED, true);
    expect(of(first(crossed.world, 1), 'rematch')).toEqual([]);
  });

  it('is about the first knockout round only: the final between two clubs of one group is no note', () => {
    // The winners of A1 v B2 and of B1 v A2 can both be of group A. Over some seeds they are.
    const { world, final } = fixed(CROSSED);
    let seen = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const season = first(world, seed);
      const [a, b] = season.groups.get(final)!.seats;
      if (Math.floor((a! - 101) / 3) === Math.floor((b! - 101) / 3)) seen++;
      expect(of(season, 'rematch')).toEqual([]);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('is not about a league: the top two of one table in a final are no rematch', () => {
    const world = new World();
    const league = world.league(13, 4);
    world.clubs(13, 101, 4);
    const final = world.tie(world.stage(league.comp, 'S2', 'KO1LEG'), 'G1', [80]);
    world.advance(league.group, 1, final, 1).advance(league.group, 2, final, 2);
    const season = first(world, 1);
    expect(season.groups.get(final)!.seats.every((team) => team !== null)).toBe(true);
    expect(of(season, 'rematch')).toEqual([]);
  });
});

describe('stock: after a group stage', () => {
  const model = stockModel();
  const db = loadStockDb();
  const names = plainNames(model);
  const at = (path: string): number => resolvePath(model, path)!;

  it('draws the EFL Trophy\'s round of 32 with no two clubs of one group in a tie, in both seasons', () => {
    const trophy = at('UEFA/ENGL/C203');
    const groupStageId = at('UEFA/ENGL/C203/S2');
    const sections = [at('UEFA/ENGL/C203/S4/G1'), at('UEFA/ENGL/C203/S4/G2')];
    for (const section of sections) expect(keptApart(model, model.nodes.get(section)!)).toBe(groupStageId);
    for (const seed of [1, 2, 3]) {
      const sim = simulate(model, db, { seed });
      for (const season of sim.seasons) {
        expect(season.comps.get(trophy)!.status).toBe('played');
        // Which group of the group stage every club sat in.
        const groupOf = new Map<number, number>();
        for (const group of season.groups.values()) {
          if (group.comp === trophy && group.kind === 'table' && model.nodes.get(group.id)!.parent === groupStageId) {
            for (const team of group.seats) if (team !== null) groupOf.set(team, group.id);
          }
        }
        // Every place of the group stage has a club (in stock: sixteen groups of three).
        expect(groupOf.size).toBe(model.nodes.get(groupStageId)!.children.reduce((sum, group) => sum + slotCount(model, group), 0));
        let ties = 0;
        for (const section of sections) {
          for (const tie of model.nodes.get(section)!.children) {
            const [a, b] = season.groups.get(tie)!.seats;
            expect(groupOf.get(a!), renderText(`{obj:${tie}}`, names)).toBeDefined();
            expect(groupOf.get(a!), renderText(`{obj:${tie}}`, names)).not.toBe(groupOf.get(b!));
            ties++;
          }
        }
        // The winner and the runner-up of every group: as many ties as groups.
        expect(ties).toBe(model.nodes.get(groupStageId)!.children.length);
        expect(season.findings.filter((f) => f.comp === trophy && (f.code === 'rematch' || f.code === 'draw.same-group'))).toEqual([]);
      }
    }
  });

  it('has no rematch and no draw that fails anywhere in the two seasons of stock', () => {
    const found = simFindings(simulate(model, db, { seed: 1 })).filter((f) => f.code === 'rematch' || f.code === 'draw.same-group');
    expect(found.map((f) => renderText(f.msg, names))).toEqual([]);
  });

  it('notes the rematches a copy of the EURO can have, as the paper says it may', () => {
    // The 24 clubs of the Championship in six groups of four, the best four third-placed clubs with them.
    const working = cloneModel(model);
    addCompetition(working, resolvePath(working, 'UEFA/ENGL')!, groupsKnockoutFromOptions({
      assetId: 9300, enter: [{ league: 14, clubs: 24 }], groups: 6, groupSize: 4, games: 1, season: SEASON.JUL, through: 'bestThirds',
    }));
    // What an export would write: renumbered, and nothing for the validator to refuse.
    const designed = prepareExport(working);
    expect(designed.errors).toBe(0);
    const comp = resolvePath(designed.model, 'UEFA/ENGL/C9300')!;
    let withRematch = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const season = simulate(designed.model, db, { seed, seasons: 1 }).seasons[0]!;
      expect(season.comps.get(comp)!.status).toBe('played');
      const mine = season.findings.filter((f) => f.comp === comp);
      expect(mine.filter((f) => f.sev !== 'info')).toEqual([]);
      if (mine.some((f) => f.code === 'rematch')) withRematch++;
    }
    expect(withRematch).toBeGreaterThan(0);
    expect(withRematch).toBeLessThan(12);
  });
});
