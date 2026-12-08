/**
 * The structure analyzer (SMART.md §1, Samer's paper; src/analyze/): a job and a sentence for
 * every stage and group, read from the files alone, and who can meet whom.
 *
 * The paper's test is stock itself: "done when every stock stage gets a job (no 'unknown')".
 * The figures the last part of SMART.md gives for stock are held here too, so the paper and
 * the code cannot drift apart unseen.
 */
import { describe, expect, it } from 'vitest';
import {
  analyzeCompetition, analyzeStructure, cloneModel, describeOrigin, flowOf, JOB_ABOUT, JOB_LABEL, listNumbers, matrixKey, meetMatrix, nodePath,
  originKey, PAPER_JOBS, resolvePath, simulate, touch, TASK_COL,
  type CompetitionAnalysis, type GroupAnalysis, type Job, type Model, type Origin, type StageAnalysis,
} from '../src/index.ts';
import { loadEntryDb, stockModel } from './helpers.ts';

const stock = stockModel();
const all = analyzeStructure(stock);

const idOf = (model: Model, path: string): number => {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`nothing at ${path}`);
  return id;
};
const comp = (path: string, model: Model = stock): CompetitionAnalysis => analyzeCompetition(model, idOf(model, path));
const stage = (analysis: CompetitionAnalysis, short: string): StageAnalysis => {
  const found = analysis.stages.find((s) => s.path.endsWith(`/${short}`));
  if (!found) throw new Error(`no stage ${short} in ${analysis.path}`);
  return found;
};
const group = (analysis: CompetitionAnalysis, tail: string): GroupAnalysis => {
  const found = analysis.stages.flatMap((s) => s.groups).find((g) => g.path.endsWith(`/${tail}`));
  if (!found) throw new Error(`no group ${tail} in ${analysis.path}`);
  return found;
};
/** A sentence with the paths of the objects it names put in. */
const say = (model: Model, text: string): string => text.replace(/\{obj:(\d+)\}/g, (_, id: string) => nodePath(model, Number(id)));

describe('every stage and group of stock has a job', () => {
  const stages = all.flatMap((c) => c.stages);
  const groups = stages.flatMap((s) => s.groups);

  it('covers every competition, stage and group of the tree', () => {
    const level = (n: number): number => stock.nodeList.filter((node) => stock.nodes.get(node.id) === node && node.level === n).length;
    expect(all.length).toBe(level(3) + level(6));
    // A pre-season tournament has no stage: it stands for its own one.
    expect(stages.length).toBe(level(4) + level(6));
    expect(groups.length).toBe(level(5));
  });

  it('none is without a job, and every job is one the legend has', () => {
    const known = new Set(Object.keys(JOB_LABEL));
    expect(stages.filter((s) => s.jobs.length === 0).map((s) => s.path)).toEqual([]);
    expect(groups.filter((g) => g.jobs.length === 0).map((g) => g.path)).toEqual([]);
    for (const item of [...stages, ...groups]) for (const job of item.jobs) expect(known.has(job), `${item.path}: ${job}`).toBe(true);
    expect(Object.keys(JOB_ABOUT).sort()).toEqual([...known].sort());
    expect(PAPER_JOBS.length).toBe(9);
  });

  it('says what each is for, in a sentence that names only objects of the model', () => {
    for (const item of [...stages, ...groups]) {
      expect(item.sentence.length, item.path).toBeGreaterThan(10);
      expect(item.sentence, item.path).not.toMatch(/undefined|NaN|null|\{obj:-|\s\s/);
      for (const [, id] of item.sentence.matchAll(/\{obj:(\d+)\}/g)) expect(stock.nodes.has(Number(id)), `${item.path}: {obj:${id}}`).toBe(true);
      expect(item.sentence.endsWith('.'), `${item.path}: ${item.sentence}`).toBe(true);
    }
  });

  it('needs neither of the two jobs stock has no use for', () => {
    // A pot that deals clubs on by place and a group nothing enters: for competitions that are built.
    expect(groups.filter((g) => g.jobs.includes('relay')).length).toBe(0);
    expect(groups.filter((g) => g.jobs.includes('dead')).length).toBe(0);
  });

  it('gives a played group the job Played and a pot never', () => {
    for (const g of groups) {
      if (g.kind === 'pot') expect(g.jobs.includes('played'), g.path).toBe(false);
      if (g.kind === 'table' || g.kind === 'tie' || g.kind === 'friendly') expect(g.jobs[0], g.path).toBe('played');
      if (g.kind === 'section') expect(g.jobs[0], g.path).toBe('section');
    }
  });
});

describe('the figures of SMART.md', () => {
  const setups = (path: string): number => comp(path).setupStages;

  it('setup stages of the competitions the paper names', () => {
    expect(setups('UEFA/C223')).toBe(12); // Champions League
    expect(setups('UEFA/C224')).toBe(8); // Europa League
    expect(setups('UEFA/C226')).toBe(8); // Conference League
    expect(setups('UEFA/ENGL/C201')).toBe(8); // FA Cup
    expect(setups('UEFA/SPAN/C208')).toBe(8); // Copa del Rey
    expect(setups('CNBL/C1003')).toBe(7); // Libertadores
    expect(setups('CNBL/C1014')).toBe(7); // Sudamericana
    expect(setups('C1991')).toBe(5); // World Cup
  });

  it('14 pots are pass-throughs by the paper\'s own rule, in three competitions', () => {
    const withSome = all.filter((c) => c.passThroughs > 0).map((c) => `${c.path}: ${c.passThroughs}`);
    expect(withSome).toEqual(['C1991: 12', 'UEFA/C981: 1', 'UEFA/C223: 1']);
  });

  it('a pass-through names the group it copies into, and nothing else does', () => {
    const groups = all.flatMap((c) => c.stages).flatMap((s) => s.groups);
    for (const g of groups) expect(g.copiesInto !== null, g.path).toBe(g.jobs.includes('passThrough'));
    const wc = comp('C1991');
    expect(nodePath(stock, group(wc, 'S3/G5').copiesInto!)).toBe('C1991/S4/G5');
    expect(nodePath(stock, group(comp('UEFA/C223'), 'S11/G1').copiesInto!)).toBe('UEFA/C223/S12/G1');
  });

  it('8 stages are dead: the plain empty first stage of eight play-offs', () => {
    const dead = all.flatMap((c) => c.stages).filter((s) => s.jobs.includes('dead'));
    expect(dead.map((s) => s.path)).toEqual([
      'UEFA/ENGL/C414/S1', 'UEFA/ENGL/C360/S1', 'UEFA/ENGL/C361/S1', 'UEFA/FRAN/C451/S1',
      'UEFA/GERM/C21/S1', 'UEFA/GERM/C22/S1', 'UEFA/ITAL/C33/S1', 'UEFA/SPAN/C354/S1',
    ]);
    for (const s of dead) expect(s.sentence).toBe('Holds no group: nothing enters it and nothing leaves it. What an empty stage does in the game is not known.');
    expect(all.reduce((sum, c) => sum + c.dead, 0)).toBe(8);
    // The empty stage after it carries a key, so it is a special rule and not dead.
    expect(stage(comp('UEFA/ENGL/C414'), 'S2').jobs).toEqual(['special']);
  });
});

describe('the World Cup (C1991)', () => {
  const wc = comp('C1991');
  const jobs = (short: string): Job[] => stage(wc, short).jobs;

  it('the job of every stage', () => {
    expect(wc.stages.map((s) => s.path.split('/').pop())).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S5B', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11']);
    expect(jobs('S1')).toEqual(['entry', 'sorter']);
    expect(jobs('S2')).toEqual(['splitter', 'drawPot']);
    expect(jobs('S3')).toEqual(['passThrough', 'drawTarget']);
    expect(jobs('S4')).toEqual(['played']);
    expect(jobs('S5')).toEqual(['collector']);
    expect(jobs('S5B')).toEqual(['special']);
    for (const short of ['S6', 'S7', 'S8', 'S9', 'S10', 'S11']) expect(jobs(short)).toEqual(['played']);
    expect(wc.passThroughs).toBe(12);
    expect(wc.dead).toBe(0);
  });

  it('the sentences of its setup stages', () => {
    const text = (short: string): string => say(stock, stage(wc, short).sentence);
    expect(text('S1')).toBe('5 pots of 2 to 27, 51 places. Each is an entry pool: 51 named teams. Each is put in order by TEAMRATING (read as overallrating of teams.txt).');
    expect(text('S2')).toBe('7 pots of 2 to 15, 51 places. 3 take some of the places of C1991/S1/G4. A draw is made from each.');
    expect(text('S3')).toBe('12 pots of 4. Each has its teams drawn into it and copies them 1:1 into a group of C1991/S4. Nothing else happens here.');
    expect(text('S4')).toBe('12 groups of 4, single round.');
    expect(text('S5')).toBe('Takes the teams placed 3rd in 12 groups of C1991/S4. Ranks its 12 teams by what they did in C1991/S4 (POINTS, GOALDIFF, GOALSFOR, WINS): the whole record comes along (advance_standingskeep). Places 1 to 8 go to C1991/S5B/G1. Nothing reads places 9 to 12: those teams are out.');
    expect(text('S5B')).toContain('Carries advance_2026_wc_third_place_setup with C1991/S4');
    expect(text('S5B')).toContain('no test in the game has shown it and the dry run does not apply it');
    expect(text('S11')).toBe('One tie, one game.');
  });

  it('how UEFA\'s 27 are split, as the paper has it', () => {
    expect(say(stock, group(wc, 'S1/G4').sentence)).toBe(
      'Receives 27 named teams when the season starts. Puts its 27 teams in order by TEAMRATING (read as overallrating of teams.txt). '
      + 'Places 1, 3, 5, 7, 9 and 11 go to C1991/S2/G1, places 2, 4, 6, 8, 10 and 12 go to C1991/S2/G2 and places 13 to 27 go to C1991/S2/G3.');
    expect(say(stock, group(wc, 'S2/G3').sentence)).toBe(
      'Takes places 13 to 27 of C1991/S1/G4, which holds 27. A draw is made from it: 12 of its 15 teams are drawn into 12 groups of C1991/S3. 3 are never drawn: nothing takes them on.');
    expect(say(stock, group(wc, 'S3/G1').sentence)).toBe(
      '4 teams are drawn into it: 1 from C1991/S2/G1, 1 from C1991/S2/G3, 1 from C1991/S2/G4 and 1 from C1991/S2/G5. Copies its 4 teams 1:1 into C1991/S4/G1. Does nothing else.');
  });
});

describe('the Champions League (UEFA/C223)', () => {
  const ucl = comp('UEFA/C223');

  it('the job of every setup stage', () => {
    const setup = ucl.stages.filter((s) => s.type === 'SETUP').map((s) => `${s.path.split('/').pop()}: ${s.jobs.join('+')}`);
    expect(setup).toEqual([
      'S1: entry+drawPot', 'S2: sorter', 'S3: splitter+drawPot', 'S4: sorter+drawTarget', 'S5: splitter+drawPot', 'S8: sorter',
      'S9: splitter+drawPot', 'S11: sorter', 'S13: splitter+drawPot', 'S15: splitter+drawPot', 'S17: drawPot', 'S19: drawPot',
    ]);
  });

  it('says what it cannot know: the coefficient is in no file', () => {
    expect(say(stock, group(ucl, 'S2/G1').sentence)).toBe(
      'Takes places 1 to 8 of UEFA/C223/S1/G4. Puts its 8 clubs in order by UEFACOEF (a number no file has, so CompForge cannot work the order out). '
      + 'Places 1 to 4 go to UEFA/C223/S3/G1 and places 5 to 8 go to UEFA/C223/S3/G2.');
    expect(group(ucl, 'S1/G2').sentence).toContain('29 rows by country coefficient rank (a rank no file has)');
    expect(group(ucl, 'S1/G2').sentence).toContain('the rows ask for 45 and it has 28 places, so the later rows are spares');
  });

  it('its one pass-through is the holder\'s pot before the league phase', () => {
    const pot = group(ucl, 'S11/G1');
    expect(pot.jobs).toEqual(['passThrough']);
    expect(say(stock, pot.sentence)).toBe('Takes place 1 of UEFA/C223/S1/G1. Copies its 1 club 1:1 into UEFA/C223/S12/G1. Does nothing else.');
    // Its stage is not a pass-through: the other pot of the stage puts 35 clubs in order.
    expect(stage(ucl, 'S11').jobs).toEqual(['sorter']);
  });

  it('the league phase and what hangs on it', () => {
    expect(say(stock, stage(ucl, 'S12').sentence)).toBe('A table of 36, 8 games each. Carries advance_lsp_force_stage_logic with UEFA/C223/S15. What the key does is not known.');
    expect(stage(ucl, 'S12').jobs).toEqual(['played', 'special']);
    expect(say(stock, group(ucl, 'S13/G1').sentence)).toBe(
      'Takes places 9 and 10 of UEFA/C223/S12/G1, which holds 36. A draw is made from it: its 2 clubs are drawn into 2 groups of UEFA/C223/S14.');
  });

  it('after the round of 16 a draw only settles which of the two has which slot', () => {
    expect(say(stock, stage(ucl, 'S17').sentence)).toBe(
      '4 pots of 2, 8 places. A draw is made from each (advance_randomdraw), but each gives both its clubs to one tie of UEFA/C223/S18: '
      + 'the draw only settles which of the two has which slot there.');
    expect(say(stock, group(ucl, 'S17/G1').sentence)).toBe(
      'Takes the winners of 2 ties of UEFA/C223/S16. A draw is made from it, but both clubs go into UEFA/C223/S18/G1: '
      + 'the draw only settles which of the two has which slot there.');
    expect(say(stock, stage(ucl, 'S18').sentence)).toBe(
      '4 ties, two legs each. Each tie takes the clubs of one pot of UEFA/C223/S17: who meets whom is fixed, and the draw only settles which of the two has which slot.');
    expect(say(stock, group(ucl, 'S18/G1').sentence)).toBe(
      'A tie of two, over two legs. Both its clubs come out of UEFA/C223/S17/G1, whose draw is for this tie alone: '
      + 'who meets whom is fixed, and the draw only settles which of the two has which slot.');
    // The jobs stay the paper's: a pot a draw is made from, a tie clubs are drawn into.
    expect(group(ucl, 'S17/G1').jobs).toEqual(['drawPot']);
    expect(group(ucl, 'S18/G1').jobs).toEqual(['played', 'drawTarget']);
    // The round of 16 is a draw between pots: each tie takes one club out of each of two.
    expect(say(stock, stage(ucl, 'S16').sentence)).toBe('8 ties, two legs each. Its clubs are drawn into it.');
    expect(say(stock, group(ucl, 'S16/G1').sentence)).toBe(
      'A tie of two, over two legs. 2 clubs are drawn into it: 1 from UEFA/C223/S15/G5 and 1 from UEFA/C223/S15/G1.');
  });
});

describe('a draw that only settles an order', () => {
  const groups = all.flatMap((c) => c.stages.flatMap((s) => s.groups.map((g) => ({ comp: c.path, ...g }))));
  const tally = (list: readonly { comp: string }[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const g of list) out[g.comp] = (out[g.comp] ?? 0) + 1;
    return out;
  };

  it('stock has it for ties in the three UEFA cups with a league phase: six pots and six ties each', () => {
    const said = groups.filter((g) => g.sentence.includes('the draw only settles which of the two has which slot'));
    expect(tally(said.filter((g) => g.kind === 'pot'))).toEqual({ 'UEFA/C223': 6, 'UEFA/C224': 6, 'UEFA/C226': 6 });
    expect(tally(said.filter((g) => g.kind === 'tie'))).toEqual({ 'UEFA/C223': 6, 'UEFA/C224': 6, 'UEFA/C226': 6 });
  });

  it('a pot that is drawn whole into another pot has its order drawn there, which can still pair the clubs', () => {
    const cup = comp('CCAF/UNIT/C234');
    expect(say(stock, group(cup, 'S1/G1').sentence)).toContain(
      'A draw is made from it, but all 27 clubs go into CCAF/UNIT/C234/S2/G1: the draw settles their order there, not who is there.');
    expect(say(stock, group(cup, 'S2/G1').sentence)).toMatch(
      /^All 27 of its clubs come out of CCAF\/UNIT\/C234\/S1\/G1, whose draw is for this group alone: the draw settles their order, not who is in it\. Places 1 to 22 go to 11 ties of /);
    // Some of a pot's clubs: the rest come in by place.
    expect(say(stock, group(comp('UEFA/C227'), 'S3/G1').sentence)).toBe(
      '14 of its 18 clubs come out of UEFA/C227/S1/G1, whose draw is for this group alone: the draw settles their order, not who is in it. '
      + 'Takes the winners of 4 ties of UEFA/C227/S2. Puts its 18 clubs in order by TEAMRATING (read as overallrating of teams.txt). Places 1 to 18 go to UEFA/C227/S4/G1.');
    const said = groups.filter((g) => g.sentence.includes('the draw settles their order'));
    expect(tally(said)).toEqual({ 'UEFA/C981': 2, 'UEFA/C223': 2, 'UEFA/C227': 2, 'CCAF/UNIT/C234': 2, 'CNBL/C1003': 1, 'CNBL/C1014': 1 });
  });

  it('a draw that leaves a club over, or deals a pot out to several groups, is a draw of who goes where', () => {
    for (const g of groups) {
      if (!g.sentence.includes('A draw is made from it:')) continue;
      expect(g.sentence, g.path).not.toMatch(/settles/);
    }
    expect(groups.filter((g) => g.sentence.includes('A draw is made from it:')).length).toBeGreaterThan(100);
  });
});

describe('what the nine jobs do not cover', () => {
  it('a section holds groups and no clubs', () => {
    const sections = all.flatMap((c) => c.stages).flatMap((s) => s.groups).filter((g) => g.kind === 'section');
    expect(sections.length).toBe(6);
    for (const s of sections) expect(s.places).toBe(0);
    // The EFL Trophy has four of them; two carry the keys that keep the clubs of one group apart.
    const efl = sections.filter((s) => s.path.startsWith('UEFA/ENGL/C203/'));
    expect(efl.length).toBe(4);
    expect(efl.filter((s) => s.jobs.includes('special')).length).toBe(2);
  });

  it('a group the game fills itself says so', () => {
    const invited = all.flatMap((c) => c.stages).flatMap((s) => s.groups).filter((g) => g.jobs.includes('invited'));
    expect(invited.length).toBe(13);
    for (const g of invited) expect(g.sentence).toContain('Nothing in the files fills it: the game picks who plays.');
  });

  it('a pot that only deals clubs on by place is a relay', () => {
    // The holder's pot of the Champions League, with its one place sent to another slot than its own.
    const model = cloneModel(stock);
    const pot = idOf(model, 'UEFA/C223/S11/G1');
    const big = idOf(model, 'UEFA/C223/S11/G2');
    model.rows.advancement = model.rows.advancement.map((row) => {
      if (Number(row[0]) === pot) return [row[0]!, row[1]!, row[2]!, '36'];
      if (Number(row[0]) === big && row[3] === '36') return [row[0]!, row[1]!, row[2]!, '1'];
      return row;
    });
    touch(model);
    const relay = group(comp('UEFA/C223', model), 'S11/G1');
    expect(relay.jobs).toEqual(['relay']);
    expect(relay.copiesInto).toBeNull();
    expect(say(model, relay.sentence)).toBe('Takes place 1 of UEFA/C223/S1/G1. Place 1 goes to UEFA/C223/S12/G1.');
  });

  it('a pot nothing enters, and a pot nothing leaves, are dead', () => {
    const model = cloneModel(stock);
    const caf = idOf(model, 'C1991/S1/G1');
    model.rows.tasks = model.rows.tasks.filter((row) => Number(row[TASK_COL.target]) !== caf);
    const pot = idOf(model, 'C1991/S2/G7');
    model.rows.advancement = model.rows.advancement.filter((row) => Number(row[0]) !== pot);
    touch(model);
    const wc = comp('C1991', model);
    expect(group(wc, 'S1/G1').jobs[0]).toBe('dead');
    expect(group(wc, 'S1/G1').sentence).toContain('Nothing enters it.');
    expect(group(wc, 'S2/G7').jobs[0]).toBe('dead');
    expect(group(wc, 'S2/G7').sentence).toContain('Nothing leaves it.');
    expect(wc.dead).toBe(2);
  });
});

describe('listNumbers', () => {
  it('runs of three or more are ranges', () => {
    expect(listNumbers([1, 3, 5, 7, 9, 11])).toBe('1, 3, 5, 7, 9 and 11');
    expect(listNumbers([13, 14, 15, 16])).toBe('13 to 16');
    expect(listNumbers([4, 1, 2, 3, 9])).toBe('1 to 4 and 9');
    expect(listNumbers([9, 10])).toBe('9 and 10');
    expect(listNumbers([5])).toBe('5');
    expect(listNumbers([])).toBe('');
  });
});

describe('where the club in a place comes from', () => {
  const flow = flowOf(stock);
  const key = (path: string, slot: number): string => originKey(stock, flow.slot(idOf(stock, path), slot));

  it('looks through a pot that hands its clubs on as they were seated', () => {
    // Group A of the World Cup takes the four clubs drawn into the pot before it.
    expect([1, 2, 3, 4].map((slot) => key('C1991/S4/G1', slot))).toEqual([
      'draw C1991/S2/G1#1', 'draw C1991/S2/G3#1', 'draw C1991/S2/G4#1', 'draw C1991/S2/G5#1',
    ]);
    expect(key('C1991/S3/G1', 1)).toBe('draw C1991/S2/G1#1');
    // A pot that puts its clubs in order is not looked through.
    expect(key('C1991/S2/G1', 2)).toBe('rank C1991/S1/G4#3');
    expect(key('C1991/S1/G4', 27)).toBe('entry C1991/S1/G4#27');
  });

  it('names tables, ties and ranked pots by their places', () => {
    expect(key('C1991/S5/G1', 1)).toBe('table C1991/S4/G1#3');
    expect(key('C1991/S5B/G1', 8)).toBe('rank C1991/S5/G1#8');
    // The final takes the winners of the semi-finals (S9; S10 is the game for third place).
    expect(key('C1991/S11/G1', 1)).toMatch(/^tie C1991\/S9\/G\d+#1$/);
    // The third-place game takes the two losers of the semi-finals.
    const third = stock.nodeList.find((n) => nodePath(stock, n.id).startsWith('C1991/') && n.level === 4 && stock.rows.settings.some((row) => Number(row[0]) === n.id && row[2] === 'THIRDPLACE'))!;
    const tie = third.children[0]!;
    expect(flow.slots(tie).map((o) => `${o.kind} ${o.at}`)).toEqual(['tie 2', 'tie 2']);
  });

  it('says what nothing fills, and what the game fills', () => {
    const friendly = idOf(stock, 'C900/S1/G1');
    expect(flow.slot(friendly, 1).kind).toBe('game');
    const model = cloneModel(stock);
    const caf = idOf(model, 'C1991/S1/G1');
    model.rows.tasks = model.rows.tasks.filter((row) => Number(row[TASK_COL.target]) !== caf);
    touch(model);
    expect(flowOf(model).slot(caf, 1).kind).toBe('empty');
    expect(describeOrigin(flowOf(model).slot(caf, 1))).toBe('nobody: nothing fills the place');
    expect(describeOrigin(flow.slot(idOf(stock, 'C1991/S4/G1'), 1))).toMatch(/^drawn out of \{obj:\d+\}$/);
  });

  it('is what the dry run does: every club of a played season sits where its origin says', () => {
    const season = simulate(stock, loadEntryDb(), { seed: 3, seasons: 1 }).seasons[0]!;
    let checked = 0;
    for (const g of season.groups.values()) {
      if (season.comps.get(g.comp)?.status !== 'played') continue;
      const drawn = new Map<number, Set<number>>();
      g.seats.forEach((team, i) => {
        const origin: Origin = flow.slot(g.id, i + 1);
        const where = `${nodePath(stock, g.id)} #${i + 1}: ${originKey(stock, origin)}`;
        const from = season.groups.get(origin.group);
        if (origin.kind === 'entry') {
          expect(team, where).not.toBeNull();
        } else if (origin.kind === 'draw') {
          expect(from!.order.includes(team!), where).toBe(true);
          const seen = drawn.get(origin.group) ?? new Set<number>();
          expect(seen.has(origin.at), where).toBe(false);
          drawn.set(origin.group, seen.add(origin.at));
        } else {
          expect(['table', 'tie', 'rank', 'shuffle'], where).toContain(origin.kind);
          expect(from!.order[origin.at - 1], where).toBe(team);
        }
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(3000);
  });
});

describe('who can meet whom', () => {
  it('the World Cup: confederations stay apart in the groups, but for UEFA', () => {
    const wc = idOf(stock, 'C1991');
    const matrix = meetMatrix(stock, wc);
    expect(matrix.pools.map((id) => nodePath(stock, id))).toEqual(['C1991/S1/G1', 'C1991/S1/G2', 'C1991/S1/G3', 'C1991/S1/G4', 'C1991/S1/G5']);
    const groups = matrix.stages.find((s) => nodePath(stock, s.stage) === 'C1991/S4')!;
    // CAF, AFC, CONCACAF, UEFA, CONMEBOL: the lists as stock has them (SMART.md §2.1).
    expect(groups.meets.map((row) => row.map((v) => (v ? 'x' : '.')).join(''))).toEqual([
      '.x.xx',
      'x.xxx',
      '.x.x.',
      'xxxxx',
      'xx.x.',
    ]);
    // Two teams of one list are never in one group, but two of UEFA's.
    expect(groups.meets.map((row, i) => row[i])).toEqual([false, false, false, true, false]);
    expect(groups.apart).toBeNull();
    // From the round of 32 on anybody can meet anybody.
    const r32 = matrix.stages.find((s) => nodePath(stock, s.stage) === 'C1991/S6')!;
    expect(r32.meets.every((row) => row.every(Boolean))).toBe(true);
  });

  it('is symmetric, and names the stage a protected draw keeps apart', () => {
    const afc = meetMatrix(stock, idOf(stock, 'AFC/C3005'));
    for (const s of afc.stages) s.meets.forEach((row, i) => row.forEach((v, j) => expect(v).toBe(s.meets[j]![i])));
    const protectedStages = afc.stages.filter((s) => s.apart !== null);
    expect(protectedStages.length).toBe(1);
    expect(stock.nodes.get(protectedStages[0]!.apart!)!.level).toBe(4);
  });

  it('is the same text for the same model, whatever the ids are', () => {
    const wc = idOf(stock, 'C1991');
    expect(matrixKey(stock, meetMatrix(stock, wc))).toBe(matrixKey(stock, meetMatrix(cloneModel(stock), wc)));
    expect(matrixKey(stock, meetMatrix(stock, wc))).toContain('"pools":["C1991/S1/G1"');
  });
});
