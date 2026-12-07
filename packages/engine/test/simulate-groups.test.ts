/**
 * The dry run on a group stage that leads into a knockout (KNOCKOUT.md, Samer's paper):
 * a round that rules out two clubs of one group is drawn so that no tie has two, and two
 * clubs of one group that do meet again straight after the groups are a note, not a problem.
 *
 * The small worlds are written out line by line. What stock itself does is at the end.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, blocksFromOptions, checkFormat, cloneModel, FORMAT_RUNS, groupsKnockoutFromOptions, groupStages, keptApart, LEVEL, nodePath, plainNames, prepareExport, renderText,
  resolvePath, SEASON, setting, simFindings, simulate, slotCount, unreadPlaces, validate,
  type SimFinding, type SimSeason,
} from '../src/index.ts';
import { threeGroupsBoard } from './boards.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import { drawnAfterGroups, groupStage, World } from './simulate-helpers.ts';

const first = (world: World, seed: number): SimSeason => simulate(world.model(), world.db(), { seed, seasons: 1 }).seasons[0]!;
const of = (season: SimSeason, code: SimFinding['code']): SimFinding[] => season.findings.filter((f) => f.code === code);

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

describe('one format, played many times (KNOCKOUT.md: "run 200 seeded seasons of the format")', () => {
  it('plays it 200 times unless told otherwise', () => {
    expect(FORMAT_RUNS).toBe(200);
    const made = drawnAfterGroups(true);
    const check = checkFormat(made.world.model(), made.world.db(), made.comp);
    expect(check).toEqual({
      runs: 200, seed: 1, year: 2026, firstSeason: true, played: 200, leftOut: null, rematchRuns: 0, rematches: 0, emptyRuns: 0, drawRuns: 0, otherRuns: 0,
      firstRematch: null, firstEmpty: null, examples: [], notApplied: [],
    });
  });

  it('counts the runs with a rematch, and they are the dry run\'s own seasons seed by seed', () => {
    const made = drawnAfterGroups(false);
    const model = made.world.model();
    const db = made.world.db();
    const check = checkFormat(model, db, made.comp, { runs: 40 });
    const perSeed = Array.from({ length: 40 }, (_, k) => simulate(model, db, { seed: k + 1, seasons: 1 }).seasons[0]!.findings.filter((f) => f.code === 'rematch').length);
    expect(check.runs).toBe(40);
    expect(check.played).toBe(40);
    expect(check.rematchRuns).toBe(perSeed.filter((n) => n > 0).length);
    expect(check.rematches).toBe(perSeed.reduce((sum, n) => sum + n, 0));
    expect(check.rematchRuns).toBeGreaterThan(10);
    expect(check.firstRematch).toBe(perSeed.findIndex((n) => n > 0) + 1);
    expect([check.emptyRuns, check.drawRuns, check.otherRuns, check.firstEmpty]).toEqual([0, 0, 0, null]);
    // A rematch is a note: it is no example of something to fix.
    expect(check.examples).toEqual([]);
  });

  it('is the same count again for the same seeds, and starts where it is told to', () => {
    const made = drawnAfterGroups(false);
    const model = made.world.model();
    const db = made.world.db();
    expect(checkFormat(model, db, made.comp, { runs: 25, seed: 7 })).toEqual(checkFormat(model, db, made.comp, { runs: 25, seed: 7 }));
    const later = checkFormat(model, db, made.comp, { runs: 25, seed: 7 });
    expect(later.seed).toBe(7);
    expect(later.firstRematch === null || later.firstRematch >= 7).toBe(true);
    expect(checkFormat(model, db, made.comp, { runs: 0 }).runs).toBe(1);
    expect(checkFormat(model, db, made.comp, { runs: 2.9 }).runs).toBe(2);
  });

  it('counts a draw that cannot keep the clubs of one group apart, with what the dry run said', () => {
    const world = new World();
    const comp = world.comp(301, 'CUP');
    const { stage, tables } = groupStage(world, comp, 2);
    const pot = world.group(world.stage(comp, 'S2', 'SETUP'), 'G1', 4);
    world.advance(tables[0]!, 1, pot, 1).advance(tables[0]!, 2, pot, 2).advance(tables[0]!, 3, pot, 3).advance(tables[1]!, 1, pot, 4);
    const round = world.stage(comp, 'S3', 'KO1LEG');
    world.set(round, 'advance_maxteamsgroup', 1).set(round, 'advance_maxteamsstageref', stage);
    const ties = [world.tie(round, 'G1', [40]), world.tie(round, 'G2', [40])];
    world.advance(pot, 0, ties[0]!, 1).advance(pot, 0, ties[0]!, 2).advance(pot, 0, ties[1]!, 1).advance(pot, 0, ties[1]!, 2);
    const check = checkFormat(world.model(), world.db(), comp, { runs: 10 });
    expect(check).toMatchObject({ runs: 10, played: 10, drawRuns: 10, rematchRuns: 10, rematches: 10, emptyRuns: 0, otherRuns: 0, firstRematch: 1 });
    expect(check.examples.length).toBe(1);
    expect(renderText(check.examples[0]!, plainNames(world.model()))).toContain('has to keep the clubs of one group apart');
  });

  it('counts a place that stays empty', () => {
    // Two groups of three and semi-finals, but nobody is sent into the second place of the second tie.
    const world = new World();
    const comp = world.comp(301, 'CUP');
    const { tables } = groupStage(world, comp, 2);
    const semis = world.stage(comp, 'S2', 'KO1LEG');
    const ties = [world.tie(semis, 'G1', [40]), world.tie(semis, 'G2', [40])];
    world.advance(tables[0]!, 1, ties[0]!, 1).advance(tables[1]!, 2, ties[0]!, 2).advance(tables[1]!, 1, ties[1]!, 1);
    const check = checkFormat(world.model(), world.db(), comp, { runs: 5 });
    expect(check).toMatchObject({ runs: 5, played: 0, leftOut: null, emptyRuns: 5, firstEmpty: 1, rematchRuns: 0, drawRuns: 0 });
    expect(check.examples.length).toBeGreaterThan(0);
    expect(check.examples.map((msg) => renderText(msg, plainNames(world.model()))).join(' ')).toMatch(/C301\/S2\/G2/);
  });

  it('plays the competitions its clubs come out of, and nothing else', () => {
    // A final between the top two of a league, in a competition of its own; and a second league nobody asked about.
    const world = new World();
    const league = world.league(13, 4);
    world.clubs(13, 101, 4);
    world.league(14, 4);
    world.clubs(14, 201, 4);
    const playoff = world.comp(301, 'PLAYOFF');
    const final = world.tie(world.stage(playoff, 'S1', 'KO1LEG'), 'G1', [80]);
    world.advance(league.group, 1, final, 1).advance(league.group, 2, final, 2);
    expect(checkFormat(world.model(), world.db(), playoff, { runs: 3 })).toMatchObject({ runs: 3, played: 3, leftOut: null, emptyRuns: 0, rematchRuns: 0 });
  });

  it('plays a competition that is not due in the first year in the first year it is', () => {
    const made = drawnAfterGroups(true);
    made.world.set(made.comp, 'schedule_year_start', 2028).set(made.comp, 'schedule_year_offset', 4);
    expect(checkFormat(made.world.model(), made.world.db(), made.comp, { runs: 3 })).toMatchObject({ runs: 3, year: 2028, firstSeason: false, played: 3, leftOut: null });
  });

  it('says why when a rule of the game is not known, after one run', () => {
    // A table with no num_games: how its fixture list is made is not known (CLAUDE.md §12 item 16).
    const world = new World();
    const comp = world.comp(301, 'LEAGUE');
    const table = world.group(world.stage(comp, 'S1', 'LEAGUE'), 'G1', 4);
    world.clubs(301, 101, 4);
    world.task(comp, 'start', 'FillFromLeague', table, 301);
    const check = checkFormat(world.model(), world.db(), comp, { runs: 50 });
    expect(check).toMatchObject({ runs: 1, played: 0, rematchRuns: 0, emptyRuns: 0 });
    expect(renderText(check.leftOut!, plainNames(world.model()))).toMatch(/num_games/);
  });

  it('knows a competition from anything else', () => {
    const made = drawnAfterGroups(true);
    const model = made.world.model();
    expect(checkFormat(model, made.world.db(), made.ties[0]!)).toMatchObject({ runs: 0, played: 0, leftOut: 'There is no such competition.' });
    expect(checkFormat(model, made.world.db(), 99999)).toMatchObject({ runs: 0, leftOut: 'There is no such competition.' });
  });
});

describe('what a group stage is', () => {
  it('is a stage of GROUP games with two or more tables', () => {
    const made = drawnAfterGroups(true);
    const model = made.world.model();
    expect(groupStages(model, made.comp).map((stage) => stage.short)).toEqual(['S1']);
    // One group is a table, not a group stage.
    const one = drawnAfterGroups(true, 1);
    expect(groupStages(one.world.model(), one.comp)).toEqual([]);
    // A league's table is none either.
    const world = new World();
    const league = world.league(13, 4);
    expect(groupStages(world.model(), league.comp)).toEqual([]);
    expect(groupStages(model, 99999)).toEqual([]);
  });
});

describe('stock: after a group stage', () => {
  const model = stockModel();
  const db = loadStockDb();
  const names = plainNames(model);
  const at = (path: string): number => {
    const id = resolvePath(model, path);
    if (id === undefined) throw new Error(`nothing at ${path}`);
    return id;
  };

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

  it('has its group stages in cups and international competitions, never in a league', () => {
    const withGroups = [...model.nodes.values()].filter((n) => n.level === LEVEL.COMP && groupStages(model, n.id).length > 0);
    expect(withGroups.length).toBeGreaterThan(5);
    for (const comp of withGroups) expect(setting(model, comp.id, 'comp_type'), comp.short).not.toBe('LEAGUE');
    // The originals the templates are copied from are all among them.
    for (const path of ['UEFA/SWED/C220', 'C2136', 'AFC/C3005', 'UEFA/C980', 'C1991', 'UEFA/ENGL/C203']) {
      expect(groupStages(model, at(path)).length, path).toBe(1);
    }
    expect(groupStages(model, at('UEFA/ENGL/C13'))).toEqual([]);
  });

  it('has two pots whose last places nothing reads: the third-placed clubs of the EURO and of the World Cup', () => {
    const pots = [...model.nodes.values()].filter((n) => unreadPlaces(model, n.id).length > 0);
    expect(pots.map((pot) => [nodePath(model, pot.id), unreadPlaces(model, pot.id)])).toEqual([
      ['C1991/S5/G1', [9, 10, 11, 12]],
      ['UEFA/C980/S3/G1', [5, 6]],
    ]);
    // They are the pots the validator notes as "out", and no other.
    expect(validate(model).filter((issue) => issue.code === 'ko.out').map((issue) => issue.id)).toEqual(pots.map((pot) => pot.id));
    // A pot every place of which is read, a pot that is drawn from, a table, a tie and a stage have none.
    for (const path of ['C1991/S5B/G1', 'UEFA/ENGL/C201/S2/G1', 'UEFA/ENGL/C13/S1/G1', 'UEFA/C980/S7/G1', 'UEFA/C980/S3']) {
      expect(unreadPlaces(model, at(path)), path).toEqual([]);
    }
    expect(unreadPlaces(model, 999999)).toEqual([]);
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

    // The same, counted: and the first run with a rematch is the dry run with that seed.
    const check = checkFormat(designed.model, db, comp, { runs: 12 });
    expect(check).toMatchObject({ runs: 12, year: 2026, firstSeason: true, played: 12, leftOut: null, rematchRuns: withRematch, emptyRuns: 0, drawRuns: 0, otherRuns: 0, notApplied: [] });
    const shown = simulate(designed.model, db, { seed: check.firstRematch!, seasons: 1 }).seasons[0]!;
    expect(shown.findings.some((f) => f.comp === comp && f.code === 'rematch')).toBe(true);
  });

  it('plays a board with a collector in a size stock does not have: three groups, the best two third-placed clubs', () => {
    // Samer, 7 Dec 2026: a collector on a board may be any size. Twelve Scottish clubs in three groups of four.
    for (const keep of ['points', 'record'] as const) {
      const working = cloneModel(model);
      const board = threeGroupsBoard(9300, (o) => { o.blocks[3] = { id: 'thirds', type: 'collector', clubs: 3, keep }; });
      addCompetition(working, resolvePath(working, 'UEFA/SCOT')!, blocksFromOptions(board));
      const designed = prepareExport(working);
      // The size is a warning of the validator, and nothing is an error.
      expect(designed.errors, keep).toBe(0);
      expect(designed.issues.filter((i) => i.sev !== 'info').map((i) => i.code), keep).toEqual(['ko.collector-size']);
      const comp = resolvePath(designed.model, 'UEFA/SCOT/C9300')!;
      const id = (path: string): number => resolvePath(designed.model, `UEFA/SCOT/C9300/${path}`)!;
      let withRematch = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const what = `${keep}, seed ${seed}`;
        const season = simulate(designed.model, db, { seed, seasons: 1 }).seasons[0]!;
        expect(season.comps.get(comp)!.status, what).toBe('played');
        const mine = season.findings.filter((f) => f.comp === comp);
        expect(mine.filter((f) => f.sev !== 'info'), what).toEqual([]);
        if (mine.some((f) => f.code === 'rematch')) withRematch++;

        // The pot holds the third-placed club of every group and hands them on best first.
        const thirds = ['S2/G1', 'S2/G2', 'S2/G3'].map((g) => season.groups.get(id(g))!.table![2]!);
        const pot = season.groups.get(id('S3/G1'))!;
        expect([...pot.seats].sort(), what).toEqual(thirds.map((row) => row.team).sort());
        const ranked = pot.order.map((team) => thirds.find((row) => row.team === team)!);
        for (let k = 1; k < ranked.length; k++) {
          const [a, b] = [ranked[k - 1]!, ranked[k]!];
          // The dry run reads advance_pointskeep as the points alone and advance_standingskeep as the whole record (SIM_NOTES).
          const by = keep === 'points'
            ? [b.points - a.points]
            : [b.points - a.points, (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst), b.goalsFor - a.goalsFor, b.won - a.won];
          expect(by.find((d) => d !== 0) ?? 0, `${what}: place ${k + 1} of the pot`).toBeLessThanOrEqual(0);
        }
        // Its best two play on, each in the second place of a quarter-final; the third is out.
        expect(season.groups.get(id('S4/G1'))!.seats, what).toEqual([season.groups.get(id('S2/G1'))!.order[0], pot.order[0]]);
        expect(season.groups.get(id('S4/G2'))!.seats, what).toEqual([season.groups.get(id('S2/G2'))!.order[0], pot.order[1]]);
        const playsOn = new Set(['S4/G1', 'S4/G2', 'S4/G3', 'S4/G4'].flatMap((g) => season.groups.get(id(g))!.seats));
        expect(playsOn.has(pot.order[2]!), what).toBe(false);
        expect(playsOn.size, what).toBe(8);
      }
      // A third-placed club comes by its rank, so it can meet the winner of its own group: in some runs, not in all.
      expect(withRematch, keep).toBeGreaterThan(0);
      expect(withRematch, keep).toBeLessThan(12);
      // "Play it 200 times" counts the same, and nothing else is ever wrong.
      const check = checkFormat(designed.model, db, comp, { runs: 12 });
      expect(check, keep).toMatchObject({ runs: 12, year: 2026, firstSeason: true, played: 12, leftOut: null, rematchRuns: withRematch, emptyRuns: 0, drawRuns: 0, otherRuns: 0, notApplied: [] });
      expect(unreadPlaces(designed.model, id('S3/G1')), keep).toEqual([3]);
    }
  });

  it('plays the World Cup in 2030, and says that its own key for the third-placed clubs is not applied', () => {
    const worldCup = at('C1991');
    const check = checkFormat(model, db, worldCup, { runs: 20 });
    expect(check).toMatchObject({ runs: 20, year: 2030, firstSeason: false, played: 20, leftOut: null, emptyRuns: 0, drawRuns: 0, otherRuns: 0 });
    expect(check.notApplied).toEqual(['advance_2026_wc_third_place_setup']);
    // Read without that key, a third-placed club can meet the winner of its own group.
    expect(check.rematchRuns).toBeGreaterThan(0);
  });

  it('plays the EURO in 2028 with the 24 its qualifiers left, and counts its rematches', () => {
    // The qualifiers are played in 2026 first: the files have nobody in their table. The four
    // pots then each take the next six of it (ENTRY.md §2.4, the paper's reading).
    const check = checkFormat(model, db, at('UEFA/C980'), { runs: 20 });
    expect(check).toMatchObject({ runs: 20, year: 2028, firstSeason: false, played: 20, leftOut: null, emptyRuns: 0, drawRuns: 0, otherRuns: 0, notApplied: [] });
    // A third-placed club comes into its tie by rank alone, so it can meet the winner of its own group.
    expect(check.rematchRuns).toBeGreaterThan(0);
    expect(check.rematchRuns).toBeLessThan(20);
  });

  it('plays the Asian Champions League, whose draw keeps the two clubs of a group apart', () => {
    // Its clubs come by FillFromLeagueMaxFromCountry, read as ENTRY.md §2.7 has it.
    expect(checkFormat(model, db, at('AFC/C3005'), { runs: 20 })).toMatchObject({
      runs: 20, year: 2026, played: 20, leftOut: null, rematchRuns: 0, emptyRuns: 0, drawRuns: 0, otherRuns: 0,
    });
  });

  it('leaves out what the dry run leaves out: the Champions League, whose clubs come by coefficient rank', () => {
    const check = checkFormat(model, db, at('UEFA/C223'), { runs: 20 });
    expect(check).toMatchObject({ runs: 1, year: 2026, played: 0, rematchRuns: 0 });
    expect(check.leftOut).toContain('country coefficient rank');
  });

  it('finds nothing in the EFL Trophy: its draw keeps the clubs of a group apart', () => {
    expect(checkFormat(model, db, at('UEFA/ENGL/C203'), { runs: 20 })).toMatchObject({
      runs: 20, year: 2026, played: 20, leftOut: null, rematchRuns: 0, emptyRuns: 0, drawRuns: 0, otherRuns: 0,
    });
  });
});
