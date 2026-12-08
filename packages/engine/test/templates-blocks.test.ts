/**
 * A competition put together from blocks and wires (CLAUDE.md §7.5).
 *
 * The check against stock: two real competitions are laid out as blocks, and the ties,
 * the slots and the tasks that come out are the ones in the stock files, line for line
 * (the Scottish Cup, with its byes; Liga MX's Apertura, with its play-in). Then what the
 * board says while it is not finished, and random boards that must all export cleanly.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, addLeague, blockOutputs, blocksFromOptions, blockSlots, cloneModel, columnIndex, continentalWays, inspectBlocks, nodePath, pairOf, prepareExport, renumber, resolveEntries,
  resolvePath, SEASON, stockStart, validate, WEEKDAY,
  type Block, type BlocksOptions, type BlockWire, type ContinentalLabel, type CustomSpec, type Db, type ExitBlock, type KnockoutPairing, type Model,
} from '../src/index.ts';
import { euroBoard, ligaMxAperturaBoard, NEW_LEAGUE, randomCup, randomLeague, scottishCupBoard, threeGroupsBoard, wire } from './boards.ts';
import { loadEntryDb, loadStockDb, pick, randInt, rng, stockModel } from './helpers.ts';
import { rebuildIn, signature, type Signature } from './templates-helpers.ts';

const stock = stockModel();

/** What the files say about who plays whom: slots, advancement and tasks, with ids written as paths. */
const shape = (model: Model, path: string): object => {
  const { standings, advancement, tasks } = signature(model, [path]);
  return { standings, advancement, tasks };
};
const kinds = (spec: CustomSpec): string[] => spec.stages.map((s) => (s.type === 'knockout' ? `${s.situation}${s.legs === 2 ? ' x2' : ''}` : s.type));

describe('stock competitions laid out as blocks', () => {
  it('gives the Scottish Cup (C219): the bottom eight play a first round, the top four wait', () => {
    // The board itself is in boards.ts, where other tests take it from.
    const { path, options } = scottishCupBoard();
    expect(inspectBlocks(options).ok).toBe(true);
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['setup', 'ROUNDX', 'QUARTER', 'SEMI', 'FINAL']);
    expect(shape(rebuildIn(stock, [path], [spec]), path)).toEqual(shape(stock, path));
  });

  it('gives the Liga MX Apertura (C85): play-in, eighth seed, and the bracket in stock\'s own order', () => {
    const { path, options } = ligaMxAperturaBoard();
    const report = inspectBlocks(options);
    expect(report.ok).toBe(true);
    expect(['playin', 'eighth', 'qf', 'sf', 'f'].map((id) => report.blocks[id]!.situation)).toEqual(['ROUNDX', 'ROUNDX', 'QUARTER', 'SEMI', 'FINAL']);
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['league', 'ROUNDX', 'ROUNDX', 'QUARTER x2', 'SEMI x2', 'FINAL x2']);
    // The ten places that play on are labelled on the table, and only the champion is kept, as in stock.
    expect(spec.stages[0]!.groups[0]!.settings).toEqual(Array.from({ length: 10 }, (_, i) => ['info_label_slot_adv_group', i + 1]));
    expect(spec.record).toEqual({ stage: 5, group: 0, places: 1 });
    expect(shape(rebuildIn(stock, [path], [spec]), path)).toEqual(shape(stock, path));
  });

  it('deals a pot into groups the way the Swedish cup (C220) does', () => {
    const options: BlocksOptions = {
      assetId: 220, compType: 'CUP', season: SEASON.JAN, yearReal: 2026,
      blocks: [
        { id: 'league', type: 'entryLeague', league: 56, clubs: 16 },
        { id: 'pot', type: 'pot', clubs: 16, drawn: false },
        { id: 'groups', type: 'groups', groups: 4, size: 4, games: 1 },
        { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' },
        { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' },
        { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' },
      ],
      wires: [wire('league', 'pot'), wire('pot', 'groups'), wire('groups', 'qf', 1, 8), wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2)],
    };
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['setup', 'groups', 'QUARTER', 'SEMI', 'FINAL']);
    const path = 'UEFA/SWED/C220';
    const made = signature(rebuildIn(stock, [path], [spec]), [path]);
    const want = signature(stock, [path]);
    expect(made.standings).toEqual(want.standings);
    // Pot to groups: the same 16 lines.
    const dealt = (rows: string[]): string[] => rows.filter((r) => r.includes('/S1/G1,'));
    expect(dealt(made.advancement)).toEqual(dealt(want.advancement));
    expect(dealt(made.advancement)).toHaveLength(16);
    // Groups to quarter-finals: the same four pairs (a winner against the runner-up of the mirrored group), in another order.
    const pairs = (rows: string[]): string[] => {
      const byTie = new Map<string, string[]>();
      for (const r of rows.filter((x) => x.includes('/S2/') && x.includes('/S3/'))) {
        const [from, position, to] = r.split(',');
        byTie.set(to!, [...(byTie.get(to!) ?? []), `${from!.slice(-2)}#${position}`]);
      }
      return [...byTie.values()].map((p) => p.sort().join(' v ')).sort();
    };
    expect(pairs(made.advancement)).toEqual(pairs(want.advancement));
    expect(pairs(made.advancement)).toEqual(['G1#1 v G4#2', 'G1#2 v G4#1', 'G2#1 v G3#2', 'G2#2 v G3#1']);
    // The two places of a group that play on are labelled on the stage, as stock does.
    expect(spec.stages[1]!.settings).toEqual([['info_label_slot_adv_group', 1], ['info_label_slot_adv_group', 2]]);
  });
});

describe('a collector: the pot that ranks one place of every group (Samer, 7 Dec 2026: any size)', () => {
  it('gives the EURO (C980) from its group stage on: the pot of third-placed clubs and every tie after it', () => {
    const { path, options } = euroBoard();
    expect(inspectBlocks(options).ok).toBe(true);
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['setup', 'groups', 'setup', 'ROUND16', 'QUARTER', 'SEMI', 'FINAL']);
    const made = signature(rebuildIn(stock, [path], [spec]), [path]);
    const want = signature(stock, [path]);

    // The pot and its stage: the same objects, the same settings, the same places.
    for (const at of [`${path}/S3`, `${path}/S3/G1`]) {
      expect(made.objects[at], at).toBe(want.objects[at]);
      expect(made.settings[at], at).toEqual(want.settings[at]);
      expect(made.standings[at], at).toBe(want.standings[at]);
    }
    expect(made.objects[`${path}/S3`]).toBe('4 S3 " "');
    expect(made.settings[`${path}/S3/G1`]).toEqual([
      `advance_pointskeep,@${path}/S2`, 'standings_sort,POINTS', 'standings_sort,GOALDIFF', 'standings_sort,GOALSFOR', 'standings_sort,WINS',
    ]);
    expect(made.standings[`${path}/S3/G1`]).toBe(6);

    // Every club that moves from the groups on: into the pot, out of it, round by round to the final. Stock's 42 lines.
    const fromGroupsOn = (rows: string[]): string[] => rows.filter((r) => !r.startsWith(`@${path}/S1/`));
    expect(fromGroupsOn(made.advancement)).toEqual(fromGroupsOn(want.advancement));
    expect(fromGroupsOn(made.advancement)).toHaveLength(6 + 16 + 8 + 4 + 2);
    // The pot's best four go on, each against a group winner; nothing reads its places 5 and 6.
    expect(made.advancement.filter((r) => r.startsWith(`@${path}/S3/G1,`))).toEqual([
      `@${path}/S3/G1,1,@${path}/S4/G2,2`, `@${path}/S3/G1,2,@${path}/S4/G3,2`, `@${path}/S3/G1,3,@${path}/S4/G4,2`, `@${path}/S3/G1,4,@${path}/S4/G7,2`,
    ]);

    // The third place of a group is not labelled as one that plays on: only its best clubs do, and stock labels no such place.
    expect(spec.stages[1]!.settings).toEqual([['info_label_slot_adv_group', 1], ['info_label_slot_adv_group', 2]]);
  });

  it('builds in a size stock does not have, which the validator then asks to be tried in the game', () => {
    const options = threeGroupsBoard();
    expect(inspectBlocks(options).ok).toBe(true);
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['setup', 'groups', 'setup', 'QUARTER', 'SEMI', 'FINAL']);
    const model = cloneModel(stock);
    addCompetition(model, resolvePath(model, 'UEFA/SCOT')!, spec);
    renumber(model);
    const at = 'UEFA/SCOT/C9300';
    const sig = signature(model, [at]);
    expect(sig.settings[`${at}/S3/G1`]![0]).toBe(`advance_pointskeep,@${at}/S2`);
    expect(sig.standings[`${at}/S3/G1`]).toBe(3);
    expect(sig.advancement.filter((r) => r.includes('/S3/G1,'))).toEqual([
      `@${at}/S2/G1,3,@${at}/S3/G1,1`, `@${at}/S2/G2,3,@${at}/S3/G1,2`, `@${at}/S2/G3,3,@${at}/S3/G1,3`,
      `@${at}/S3/G1,1,@${at}/S4/G1,2`, `@${at}/S3/G1,2,@${at}/S4/G2,2`,
    ]);

    const stockNotes = new Set(validate(stock).map((i) => i.msg));
    const issues = validate(model).filter((i) => !stockNotes.has(i.msg) && i.code.startsWith('ko.'));
    expect(issues.map((i) => `${i.sev} ${i.code}`)).toEqual(['warn ko.collector-size', 'info ko.out', 'info ko.rematch']);
    expect(issues[0]!.msg).toBe(
      'C9300/S3/G1 hands on 2 of the 3 clubs it takes from the groups of C9300/S2. Stock picks the best clubs across groups in two sizes only: '
      + 'the best 4 of 6 (the EURO) and the best 8 of 12 (the World Cup). Nobody has seen the game play it this way, so try it in the game');
    expect(issues[1]!.msg).toBe('C9300/S3/G1: nothing reads place 3, so that club is out');
    expect(issues[2]!.msg).toContain('C9300/S4: 2 ties take a club by its rank among clubs of several groups');
  });

  it('carries the points over, or the whole record when it is told to (the World Cup\'s pot)', () => {
    const keyOf = (o: BlocksOptions): unknown => blocksFromOptions(o).stages[2]!.groups[0]!.settings![0];
    expect(keyOf(threeGroupsBoard())).toEqual(['advance_pointskeep', { stage: 1 }]);
    const record = threeGroupsBoard(9300, (o) => { o.blocks[3] = { id: 'thirds', type: 'collector', clubs: 3, keep: 'record' }; });
    expect(keyOf(record)).toEqual(['advance_standingskeep', { stage: 1 }]);
    expect(inspectBlocks(threeGroupsBoard(9300, (o) => { o.blocks[3] = { id: 'thirds', type: 'collector', clubs: 3, keep: 'goals' as never }; })).blocks.thirds!.problems)
      .toEqual(['it ranks its clubs by their points or by their whole record']);
  });

  it('counts as a pot does: as many places as groups, and its places from the best down', () => {
    const block: Block = { id: 'c', type: 'collector', clubs: 6 };
    expect([blockSlots(block), blockOutputs(block)]).toEqual([6, 6]);
    const report = inspectBlocks(threeGroupsBoard());
    expect(report.blocks.thirds).toMatchObject({ stage: 2, slots: 3, filled: 3, outputs: 3, taken: 2, problems: [] });
  });

  it('says what is wrong with one: what comes in, and what goes on', () => {
    const says = (change: Parameters<typeof threeGroupsBoard>[1], id = 'thirds'): string[] => inspectBlocks(threeGroupsBoard(9300, change)).blocks[id]!.problems;
    const wireSays = (change: Parameters<typeof threeGroupsBoard>[1], id: string): string[] => inspectBlocks(threeGroupsBoard(9300, change)).wires[id]!.problems;
    const rewire = (o: { wires: BlockWire[] }, from: string, to: string, next: BlockWire[]): void => {
      const at = o.wires.findIndex((w) => w.from === from && w.to === to);
      o.wires.splice(at, o.wires.filter((w) => w.from === from && w.to === to).length === 0 ? 0 : 1, ...next);
    };

    // Two places of the groups, or half a place.
    expect(says((o) => rewire(o, 'groups', 'thirds', [{ id: 'x', from: 'groups', to: 'thirds', first: 6, count: 3 }]))).toEqual([
      'it takes one place of every group, one club from each: wire one whole rank of the 3 groups into it, and nothing else',
    ]);
    expect(says((o) => rewire(o, 'groups', 'thirds', [{ id: 'x', from: 'groups', to: 'thirds', first: 7, count: 2 }]))).toEqual([
      '2 of its 3 places are filled',
      'it takes one place of every group, one club from each: wire one whole rank of the 3 groups into it, and nothing else',
    ]);
    // Only a group stage feeds it.
    expect(wireSays((o) => { o.wires.push({ id: 'x', from: 'pot', to: 'thirds', first: 1, count: 1 }); }, 'x'))
      .toEqual(['a collector ranks one place of every group: its clubs come from a group stage']);
    expect(wireSays((o) => { o.wires.push({ id: 'x', from: 'league', to: 'thirds' }); }, 'x')).toEqual(['the clubs of an entry go into a league table or a pot (put a pot in between)']);
    // Its best places go on: from the first, with no gap.
    expect(says((o) => { o.wires = o.wires.filter((w) => w.from !== 'thirds'); })).toEqual(['none of its clubs goes on yet: wire its best places into a round']);
    expect(says((o) => { o.wires = o.wires.map((w) => (w.from === 'thirds' && w.first === 1 ? { ...w, first: 3 } : w)); }))
      .toEqual(['it hands on its best clubs: the places that go on are 1 to n, with no gap']);
    // Every place may go on: then it only ranks them.
    const all = threeGroupsBoard(9300, (o) => {
      o.blocks.splice(4, 0, { id: 'extra', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' });
      o.wires.push({ id: 'x1', from: 'thirds', to: 'extra', first: 3, count: 1 }, { id: 'x2', from: 'groups', to: 'extra', first: 10, count: 1 });
    });
    expect(inspectBlocks(all).blocks.thirds!.problems).toEqual([]);
    // No exit takes its places, and a league has no group stage to rank.
    expect(wireSays((o) => { o.wires.push({ id: 'x', from: 'thirds', to: 'title', first: 1, count: 1 }); }, 'x')).toEqual(['an exit takes places of a league table or of a knockout round']);
    expect(inspectBlocks({ ...threeGroupsBoard(), compType: 'LEAGUE', leagueId: 50 }).blocks.thirds!.problems).toContain('it ranks clubs of a group stage, and a league has none');
    expect(says((o) => { o.blocks[3] = { id: 'thirds', type: 'collector', clubs: 1 }; })[0]).toBe('it ranks one club of every group, so it needs at least 2 places');
  });

  it('lets a club that comes by its rank meet anybody, as the EURO does, and still holds a draw and a pot to the rules', () => {
    const says = (change: Parameters<typeof threeGroupsBoard>[1], id: string): string[] => inspectBlocks(threeGroupsBoard(9300, change)).blocks[id]!.problems;
    // A1 v the best third-placed club, which can be A's own: accepted (KNOCKOUT.md), and noted by the validator.
    expect(says(() => {}, 'qf')).toEqual([]);
    // The two best third-placed clubs against each other: two clubs of two groups, whatever their ranks.
    const swap = (o: { wires: BlockWire[] }): void => {
      const into = o.wires.filter((w) => w.to === 'qf');
      const rest = o.wires.filter((w) => w.to !== 'qf');
      // thirds 1 v thirds 2, A1 v B2, B1 v C2, C1 v A2
      o.wires = [...rest, into[1]!, into[3]!, into[0]!, { id: 'y1', from: 'groups', to: 'qf', first: 5, count: 1 }, into[2]!, { id: 'y2', from: 'groups', to: 'qf', first: 6, count: 1 },
        { id: 'y3', from: 'groups', to: 'qf', first: 3, count: 2 }];
    };
    expect(inspectBlocks(threeGroupsBoard(9300, swap)).ok).toBe(true);
    // Two exact places of one group are still refused.
    expect(says((o) => {
      const into = o.wires.filter((w) => w.to === 'qf');
      o.wires = [...o.wires.filter((w) => w.to !== 'qf'), into[0]!, { id: 'y1', from: 'groups', to: 'qf', first: 4, count: 1 }, into[2]!, into[1]!,
        { id: 'y2', from: 'groups', to: 'qf', first: 3, count: 1 }, into[3]!, { id: 'y3', from: 'groups', to: 'qf', first: 5, count: 2 }];
    }, 'qf')[0]).toMatch(/^tie 1 is between two clubs of one group \(place 1 of group A and place 2\)/);

    // A pot that is not drawn does not hold what a collector ranked; a hat with them in it is a draw across groups.
    const through = (drawn: boolean) => (o: { blocks: Block[]; wires: BlockWire[] }): void => {
      o.blocks.splice(4, 0, { id: 'hat', type: 'pot', clubs: 2, drawn });
      o.wires = o.wires.flatMap((w) => (w.from === 'thirds' ? (w.first === 1 ? [{ id: 'h1', from: 'thirds', to: 'hat', first: 1, count: 2 }, { ...w, from: 'hat' }] : [{ ...w, from: 'hat' }]) : [w]));
    };
    expect(says(through(false), 'hat')).toEqual(['a pot that is not drawn cannot hold clubs that a collector ranked: wire the collector straight into the round']);
    expect(says(through(true), 'hat')).toEqual([]);
    expect(says(through(true), 'qf')[0]).toMatch(/^its draw can put two clubs of one group together/);
  });
});

describe('what the blocks give and take', () => {
  it('counts places and clubs per kind of block', () => {
    const blocks: Block[] = [
      { id: 'a', type: 'table', clubs: 20, games: 2 }, { id: 'b', type: 'groups', groups: 4, size: 5, games: 1 },
      { id: 'c', type: 'knockout', ties: 8, legs: 2, pairing: 'seeded' }, { id: 'd', type: 'pot', clubs: 64, drawn: true },
      { id: 'e', type: 'entryLeague', league: 13, clubs: 20 }, { id: 'f', type: 'entryClubs', teams: [1, 2, 3] }, { id: 'g', type: 'exit', exit: 'champion' },
    ];
    expect(blocks.map(blockSlots)).toEqual([20, 20, 16, 64, 0, 0, 0]);
    // A knockout round gives its 8 winners, then its 8 losers.
    expect(blocks.map(blockOutputs)).toEqual([20, 20, 16, 64, 20, 3, 0]);
  });

  it('pairs a round three ways', () => {
    const ties = (pairing: KnockoutPairing): string[] => Array.from({ length: 4 }, (_, t) => pairOf(pairing, 4, t).map((n) => n + 1).join(' v '));
    expect(ties('seeded')).toEqual(['1 v 8', '2 v 7', '3 v 6', '4 v 5']);
    expect(ties('halves')).toEqual(['1 v 5', '2 v 6', '3 v 7', '4 v 8']);
    expect(ties('inOrder')).toEqual(['1 v 2', '3 v 4', '5 v 6', '7 v 8']);
  });
});

/** A league of 12 with a top-four final phase and a third-place game: small enough to break in every way. */
const league = (change: (o: { blocks: Block[]; wires: BlockWire[] } & Omit<BlocksOptions, 'blocks' | 'wires'>) => void = () => {}): BlocksOptions => {
  const o = {
    assetId: 9300, compType: 'LEAGUE' as BlocksOptions['compType'], leagueId: 50, season: SEASON.JUL, yearReal: 2026,
    blocks: [
      { id: 'clubs', type: 'entryLeague', league: 50, clubs: 12 },
      { id: 'table', type: 'table', clubs: 12, games: 2 },
      { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' },
      { id: 'third', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
      { id: 'final', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
      { id: 'title', type: 'exit', exit: 'champion' },
      { id: 'down', type: 'exit', exit: 'relegation', league: 14 },
    ] as Block[],
    wires: [
      { id: 'w1', from: 'clubs', to: 'table' },
      { id: 'w2', from: 'table', to: 'sf', first: 1, count: 4 },
      { id: 'w3', from: 'sf', to: 'third', first: 3, count: 2 },
      { id: 'w4', from: 'sf', to: 'final', first: 1, count: 2 },
      { id: 'w5', from: 'final', to: 'title', first: 1, count: 1 },
      { id: 'w6', from: 'table', to: 'down', first: 11, count: 2 },
    ] as BlockWire[],
  };
  change(o);
  return o;
};

describe('a board of blocks', () => {
  it('knows which round is which from where the winners go', () => {
    const report = inspectBlocks(league());
    expect(report.ok).toBe(true);
    expect(report.blocks.sf).toMatchObject({ stage: 1, slots: 4, filled: 4, outputs: 4, taken: 4, situation: 'SEMI', problems: [] });
    // One tie played by the two losers of the semi-finals is the third-place game; the last one-tie round is the final.
    expect(report.blocks.third!.situation).toBe('THIRDPLACE');
    expect(report.blocks.final!.situation).toBe('FINAL');
    expect(report.blocks.table).toMatchObject({ stage: 0, slots: 12, filled: 12, taken: 4 });
    expect(report.blocks.clubs).toMatchObject({ stage: null, outputs: 12, taken: 12 });
    expect(report.wires.w3).toEqual({ first: 3, clubs: 2, drawn: false, problems: [] });
    // Told otherwise, a round is what it is told.
    expect(inspectBlocks(league((o) => { o.blocks[3] = { ...o.blocks[3]!, round: 'ROUNDX' } as Block; })).blocks.third!.situation).toBe('ROUNDX');
  });

  it('becomes a league with its title rounds: fills, zones, labels and what is kept', () => {
    const spec = blocksFromOptions(league());
    expect(spec).toMatchObject({ kind: 'custom', assetId: 9300, compType: 'LEAGUE', leagueId: 50, relegatesTo: 14, record: { stage: 3, group: 0, places: 1 } });
    expect(kinds(spec)).toEqual(['league', 'SEMI', 'THIRDPLACE', 'FINAL']);
    const table = spec.stages[0]!.groups[0]!;
    expect(table).toMatchObject({ slots: 12, games: 2, fill: [{ league: 50 }], zones: { relegation: [11, 12] } });
    expect(table.from).toBeUndefined();
    expect(table.settings).toEqual([1, 2, 3, 4].map((p) => ['info_label_slot_adv_group', p]));
    expect(table.objectives).toEqual([{ type: 'AVOID_RELEGATION', position: 10 }]);
    expect(spec.stages[0]!.yearReal).toBe(2026);
    // 1 v 4 and 2 v 3; the losers meet for third place, the winners in the final.
    const from = (stage: number): string[] => spec.stages[stage]!.groups.map((g) => (g.from ?? []).map((s) => `${s!.stage}.${s!.group}#${s!.position}`).join(' v '));
    expect(from(1)).toEqual(['0.0#1 v 0.0#4', '0.0#2 v 0.0#3']);
    expect(from(2)).toEqual(['1.0#2 v 1.1#2']);
    expect(from(3)).toEqual(['1.0#1 v 1.1#1']);
    expect(spec.stages[3]!.groups[0]!.zones).toEqual({ champion: [1] });
    expect(spec.stages[3]!.groups[0]!.objectives).toEqual([{ type: 'CHAMPION', position: 1 }, { type: 'REACH_FINALS', position: 0 }]);
  });

  it('gets a calendar in stage order: the table\'s rounds, then one date per knockout game', () => {
    const spec = blocksFromOptions(league());
    const days = spec.stages.map((s) => (s.rounds ?? []).map((r) => r[0]!.day));
    expect(days.map((d) => d.length)).toEqual([22, 1, 1, 1]);
    const flat = days.flat();
    expect(flat.every((d, i) => i === 0 || d > flat[i - 1]!)).toBe(true);
    expect(flat.every((d) => d % 7 === WEEKDAY.SAT)).toBe(true);
    expect(flat[0]).toBe(230);
    expect(flat.at(-1)).toBe(510);
    expect(spec.stages.map((s) => s.rounds?.[0]?.[0]?.max)).toEqual([6, 2, 1, 1]);
  });

  it('marks a round that is fed from a shuffled pot as drawn, and fills that pot in order', () => {
    const cup: BlocksOptions = {
      assetId: 9301, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'e', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'n', type: 'entryClubs', teams: [1, 2, 5, 7] },
        { id: 'pot', type: 'pot', clubs: 16, drawn: true }, { id: 'r16', type: 'knockout', ties: 8, legs: 1, pairing: 'inOrder' },
        { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'inOrder' },
      ],
      wires: [wire('e', 'pot'), wire('n', 'pot'), wire('pot', 'r16'), wire('r16', 'qf', 1, 8)],
    };
    const report = inspectBlocks(cup);
    expect(report.ok).toBe(true);
    expect(Object.values(report.wires).map((w) => w.drawn)).toEqual([false, false, true, false]);
    const spec = blocksFromOptions(cup);
    expect(spec.stages[0]).toMatchObject({ type: 'setup', drawn: true });
    // The league's clubs take the first twelve places of the pot, the named clubs the next four.
    expect(spec.stages[0]!.groups[0]!.fill).toEqual([{ league: 50, inOrder: true }, { teams: [1, 2, 5, 7], firstSlot: 13 }]);
    expect(spec.stages[1]).toMatchObject({ type: 'knockout', drawn: true });
    expect(spec.stages[2]!.drawn).toBeUndefined();
    // No final yet (the last round has four ties), so nothing is kept for next season.
    expect(spec.record).toBeUndefined();
    expect(kinds(spec)).toEqual(['setup', 'ROUNDX', 'ROUNDX']);
  });

  it('says what is not finished, block by block, and will not be built until it is', () => {
    const first = (o: BlocksOptions, id: string): string | undefined => inspectBlocks(o).blocks[id]?.problems[0];
    expect(first(league((o) => { o.wires = o.wires.filter((w) => w.id !== 'w2'); }), 'sf')).toBe('nothing comes in yet: it has 4 places to fill');
    expect(first(league((o) => { o.wires[1] = { ...o.wires[1]!, count: 3 }; }), 'sf')).toBe('3 of its 4 places are filled');
    expect(first(league((o) => { o.wires[1] = { ...o.wires[1]!, count: 6 }; }), 'sf')).toBe('6 clubs come in and it has room for 4');
    expect(first(league((o) => { o.wires.push({ id: 'w9', from: 'table', to: 'final', first: 4, count: 1 }); }), 'table')).toBe('number 4 of what it gives goes to two places');
    expect(first(league((o) => { o.wires.push({ id: 'w9', from: 'table', to: 'down', first: 12, count: 1 }); }), 'table')).toBe('number 12 of what it gives has two meanings');
    expect(first(league((o) => { o.wires = o.wires.filter((w) => w.id !== 'w1'); }), 'clubs')).toBe('it is not wired to a table or a pot yet');
    expect(first(league((o) => { o.wires = o.wires.filter((w) => w.id !== 'w5'); }), 'title')).toBe('nothing is wired into it yet');
    expect(first(league((o) => { o.blocks[1] = { id: 'table', type: 'table', clubs: 1, games: 9 }; }), 'table')).toBe('a table needs at least 2 clubs');
    expect(first(league((o) => { o.blocks.push({ id: 'g', type: 'groups', groups: 2, size: 4, games: 1 }); }), 'g')).toBe('a league has tables, not groups: no stock league has a group stage');
    expect(first(league((o) => { o.compType = 'CUP'; }), 'table')).toBe('a cup has groups, not a league table: no stock cup has one');
    expect(first(league((o) => { o.blocks[0] = { id: 'clubs', type: 'entryClubs', teams: [] }; }), 'clubs')).toBe('no club is named yet');

    const wireSays = (o: BlocksOptions, id: string): string | undefined => inspectBlocks(o).wires[id]?.problems[0];
    expect(wireSays(league((o) => { o.wires[0] = { id: 'w1', from: 'clubs', to: 'sf' }; }), 'w1')).toBe('the clubs of an entry go into a league table or a pot (put a pot in between)');
    expect(wireSays(league((o) => { o.wires[3] = { id: 'w4', from: 'final', to: 'sf', first: 1, count: 1 }; }), 'w4')).toBe('clubs move from left to right: its source must come before its target');
    expect(wireSays(league((o) => { o.wires[1] = { ...o.wires[1]!, first: 10 }; }), 'w2')).toBe('it asks for 4 from number 10 on, and its source gives 12');
    expect(wireSays(league((o) => { o.wires[1] = { ...o.wires[1]!, to: 'nope' }; }), 'w2')).toBe('one of its ends is not on the board');
    expect(wireSays(league((o) => { o.wires.push({ id: 'w9', from: 'title', to: 'final' }); }), 'w9')).toBe('nothing comes out of an exit');
    expect(wireSays(league((o) => { o.wires.push({ id: 'w9', from: 'table', to: 'clubs', first: 5, count: 1 }); }), 'w9')).toBe('nothing goes into an entry');

    expect(inspectBlocks(league((o) => { delete o.leagueId; })).problems).toEqual(['a league competition must say which league of the database it is played in']);
    expect(inspectBlocks(league((o) => { o.blocks = []; o.wires = []; })).problems).toContain('there is no stage yet: add a league table, groups, a knockout round or a pot');
    expect(inspectBlocks(league((o) => { o.blocks.push({ id: 'up', type: 'exit', exit: 'relegationPlayoff', league: 60 }); o.wires.push({ id: 'w9', from: 'table', to: 'up', first: 10, count: 1 }); })).problems)
      .toEqual(['its relegation exits name different leagues']);

    // Building says the first thing that is wrong, with where it is.
    expect(() => blocksFromOptions(league((o) => { o.wires[1] = { ...o.wires[1]!, count: 3 }; }))).toThrow(/block 3 \(knockout\): 3 of its 4 places are filled/);
    expect(() => blocksFromOptions(league((o) => { o.wires[0] = { id: 'w1', from: 'clubs', to: 'sf' }; }))).toThrow(/block 1 \(entryLeague\): it is not wired to a table or a pot yet/);
    expect(() => blocksFromOptions(league((o) => { delete o.leagueId; }))).toThrow(/must say which league of the database/);
  });

  it('out of a group stage makes a fixed bracket only, and never a tie between two clubs of one group (KNOCKOUT.md)', () => {
    /** Four groups of four, the top two of each into the quarter-finals. `between` puts something between the groups and the round. */
    const cup = (pairing: KnockoutPairing, between: { blocks?: Block[]; wires: BlockWire[] } = { wires: [{ id: 'k1', from: 'groups', to: 'qf', first: 1, count: 8 }] }): BlocksOptions => ({
      assetId: 9300, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'league', type: 'entryLeague', league: 56, clubs: 16 },
        { id: 'pot', type: 'pot', clubs: 16, drawn: true },
        { id: 'groups', type: 'groups', groups: 4, size: 4, games: 1 },
        ...(between.blocks ?? []),
        { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing },
        { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'halves' },
        { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
      ],
      wires: [
        { id: 'e1', from: 'league', to: 'pot' }, { id: 'e2', from: 'pot', to: 'groups' }, ...between.wires,
        { id: 'r1', from: 'qf', to: 'sf', first: 1, count: 4 }, { id: 'r2', from: 'sf', to: 'f', first: 1, count: 2 },
      ],
    });
    const says = (o: BlocksOptions, id: string): string[] => inspectBlocks(o).blocks[id]!.problems;

    // Winners first, then runners-up: first against last and as they come keep the clubs of a group apart.
    expect(inspectBlocks(cup('seeded')).ok).toBe(true);
    expect(inspectBlocks(cup('inOrder')).ok).toBe(true);
    // The first half against the second is every winner against its own runner-up.
    expect(says(cup('halves'), 'qf')).toEqual([
      'tie 1 is between two clubs of one group (place 1 of group A and place 2): two clubs of a group do not meet again in the first knockout round. Pair the round another way',
    ]);
    expect(() => blocksFromOptions(cup('halves'))).toThrow(/block 4 \(knockout\): tie 1 is between two clubs of one group/);
    // The rule is about the first round after the groups: the semi-finals above are paired that way, and nobody minds.
    expect(says(cup('seeded'), 'sf')).toEqual([]);

    // A draw out of the clubs of the groups: stock has one such draw, and it is not this one.
    const drawn = cup('inOrder', {
      blocks: [{ id: 'hat', type: 'pot', clubs: 8, drawn: true }],
      wires: [{ id: 'k1', from: 'groups', to: 'hat', first: 1, count: 8 }, { id: 'k2', from: 'hat', to: 'qf' }],
    });
    expect(says(drawn, 'qf')).toEqual([
      'its draw can put two clubs of one group together. Stock draws after a group stage in one way: the winners out of one pot against the runners-up out of another (the AFC Champions League). That is the format "Groups, then knockout" with a draw',
    ]);
    expect(says(drawn, 'hat')).toEqual([]);
    // The winners straight in and the runners-up out of a hat: a winner can still draw its own runner-up.
    const half = cup('halves', {
      blocks: [{ id: 'hat', type: 'pot', clubs: 4, drawn: true }],
      wires: [{ id: 'k1', from: 'groups', to: 'qf', first: 1, count: 4 }, { id: 'k2', from: 'groups', to: 'hat', first: 5, count: 4 }, { id: 'k3', from: 'hat', to: 'qf' }],
    });
    expect(says(half, 'qf')[0]).toMatch(/^its draw can put two clubs of one group together/);

    // A pot that is not drawn hands its clubs on by place. With the clubs of several groups stock only has that where the pot ranks them.
    const seated = cup('seeded', {
      blocks: [{ id: 'hat', type: 'pot', clubs: 8, drawn: false }],
      wires: [{ id: 'k1', from: 'groups', to: 'hat', first: 1, count: 8 }, { id: 'k2', from: 'hat', to: 'qf' }],
    });
    expect(says(seated, 'hat')).toEqual(['a pot that is not drawn cannot hold the clubs of several groups: wire the groups straight into the round, or rank one place of every group in a collector']);
    expect(inspectBlocks(seated).ok).toBe(false);

    // One group is a table of its own: its top two may meet again, as in a league's play-off.
    const oneGroup: BlocksOptions = {
      assetId: 9300, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'league', type: 'entryLeague', league: 56, clubs: 4 }, { id: 'pot', type: 'pot', clubs: 4, drawn: true },
        { id: 'groups', type: 'groups', groups: 1, size: 4, games: 2 }, { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
      ],
      wires: [{ id: 'e1', from: 'league', to: 'pot' }, { id: 'e2', from: 'pot', to: 'groups' }, { id: 'k1', from: 'groups', to: 'f', first: 1, count: 2 }],
    };
    expect(inspectBlocks(oneGroup).ok).toBe(true);
  });

  it('lets a place be the champion\'s and a promotion place at once, as stock does', () => {
    const o = league((x) => {
      x.blocks.push({ id: 'top', type: 'exit', exit: 'champion' }, { id: 'up', type: 'exit', exit: 'promotion', league: 13 });
      x.wires.push({ id: 'w7', from: 'table', to: 'top', first: 1, count: 1 }, { id: 'w8', from: 'table', to: 'up', first: 1, count: 2 });
    });
    expect(inspectBlocks(o).ok).toBe(true);
    const spec = blocksFromOptions(o);
    expect(spec.stages[0]!.groups[0]!.zones).toEqual({ champion: [1], promotion: [1, 2], relegation: [11, 12] });
    expect(spec).toMatchObject({ promotesTo: 13, relegatesTo: 14 });
    expect(spec.stages[0]!.groups[0]!.objectives).toEqual([{ type: 'CHAMPION', position: 1 }, { type: 'PROMOTION', position: 2 }, { type: 'AVOID_RELEGATION', position: 10 }]);
  });
});

describe('a continental exit: places that lead into another competition (Samer, 7 Dec 2026: "Exit adds the way in")', () => {
  /** The league of twelve with its top two and the winner of its final leading into a cup that is somewhere else. */
  const leading = (change: Parameters<typeof league>[0] = () => {}): BlocksOptions => league((o) => {
    o.blocks.push({ id: 'cont', type: 'exit', exit: 'continental', into: 'UEFA/C9310' });
    o.wires.push({ id: 'w7', from: 'table', to: 'cont', first: 1, count: 2 }, { id: 'w8', from: 'final', to: 'cont', first: 1, count: 1 });
    change(o);
  });
  /** A cup of eight clubs: a pot, quarter-finals, semi-finals and a final, with an exit on it. */
  const cup = (exit: Partial<Extract<Block, { type: 'exit' }>>, from: BlockWire, more: Partial<BlocksOptions> = {}): BlocksOptions => ({
    assetId: 9305, compType: 'CUP', season: SEASON.JUL, yearReal: 2026, ...more,
    blocks: [
      { id: 'e', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'pot', type: 'pot', clubs: 12, drawn: false },
      { id: 'r1', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' }, { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'halves' },
      { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'inOrder' }, { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
      { id: 'cont', type: 'exit', exit: 'continental', into: 'UEFA/C9310', ...exit },
    ],
    wires: [
      wire('e', 'pot'), wire('pot', 'r1', 5, 8), wire('pot', 'qf', 1, 4), wire('r1', 'qf', 1, 4), wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), from,
    ],
  });

  it('writes a label next to its places in its own competition, and nothing else (Samer, 8 Dec 2026: "Write the label")', () => {
    const o = leading();
    expect(inspectBlocks(o).ok).toBe(true);
    expect(inspectBlocks(o).blocks.cont).toMatchObject({ stage: null, filled: 3, problems: [] });
    // In the files: every line of the competition is a line the board has without the exit, and the labels come on top.
    const built = (options: BlocksOptions): Signature => {
      const model = cloneModel(stock);
      addCompetition(model, resolvePath(model, 'UEFA/SCOT')!, blocksFromOptions(options));
      return signature(model, ['UEFA/SCOT/C9300']);
    };
    const isLabel = (row: string): boolean => /^info_label_slot_(acl|uel),/.test(row);
    /** The settings of every object, the rows that `keep` says yes to, objects with none left out. */
    const only = (s: Signature, keep: (row: string) => boolean): Record<string, string[]> => Object.fromEntries(
      Object.entries(s.settings).map(([p, rows]): [string, string[]] => [p, (rows ?? []).filter(keep)]).filter(([, rows]) => rows.length > 0),
    );
    const unlabelled = (s: Signature): Signature => ({ ...s, settings: only(s, (r) => !isLabel(r)) });
    const labels = (s: Signature): Record<string, string[]> => only(s, isLabel);
    expect(unlabelled(built(o))).toEqual(built(league()));
    // Its places of the table get `acl`, the winner of the final `uel`: what stock writes for the same places. The table's
    // place 1 is no champion's place here (the title is the final's), so it gets the label too.
    expect(labels(built(o))).toEqual({ 'UEFA/SCOT/C9300/S1/G1': ['info_label_slot_acl,1', 'info_label_slot_acl,2'], 'UEFA/SCOT/C9300/S4/G1': ['info_label_slot_uel,1'] });
    // Either label, or none, when the exit says so.
    const as = (label: ContinentalLabel): Record<string, string[]> => labels(built(leading((x) => { (x.blocks[x.blocks.length - 1] as ExitBlock).label = label; })));
    expect(as('uel')).toEqual({ 'UEFA/SCOT/C9300/S1/G1': ['info_label_slot_uel,1', 'info_label_slot_uel,2'], 'UEFA/SCOT/C9300/S4/G1': ['info_label_slot_uel,1'] });
    expect(as('acl')).toEqual({ 'UEFA/SCOT/C9300/S1/G1': ['info_label_slot_acl,1', 'info_label_slot_acl,2'], 'UEFA/SCOT/C9300/S4/G1': ['info_label_slot_acl,1'] });
    expect(as('none')).toEqual({});
    expect(built(leading((x) => { (x.blocks[x.blocks.length - 1] as ExitBlock).label = 'none'; }))).toEqual(built(league()));
    // A cup, with the winner of its final: the label on the final's tie, after its other rows.
    const won = cup({ backupLeague: 50 }, wire('f', 'cont', 1, 1));
    expect(inspectBlocks(won).ok).toBe(true);
    const final = blocksFromOptions(won).stages.at(-1)!.groups[0]!;
    expect(final.settings).toEqual([['info_label_slot_uel', 1]]);
    expect({ ...final, settings: undefined }).toEqual({ ...blocksFromOptions({ ...won, blocks: won.blocks.filter((b) => b.id !== 'cont'), wires: won.wires.filter((w) => w.to !== 'cont') }).stages.at(-1)!.groups[0]!, settings: undefined });
  });

  it('writes the label rows stock has for the same places: the Saudi league\'s table and the Romanian cup\'s final', () => {
    /** The settings rows of a group, as `key,value`. */
    const rowsOf = (model: Model, path: string): string[] => model.rows.settings.filter((r) => r[0] === String(resolvePath(model, path))).map((r) => `${r[1]},${r[2]}`);
    // The ROSHN Saudi League (C350): one table of 18 that meet twice, its champion, and its top four into the AFC Champions League.
    const saudi: BlocksOptions = {
      assetId: 9306, compType: 'LEAGUE', leagueId: 350, season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'clubs', type: 'entryLeague', league: 350, clubs: 18 }, { id: 'table', type: 'table', clubs: 18, games: 2 },
        { id: 'title', type: 'exit', exit: 'champion' }, { id: 'asia', type: 'exit', exit: 'continental', into: 'AFC/C3005' },
      ],
      wires: [wire('clubs', 'table'), wire('table', 'title', 1, 1), wire('table', 'asia', 1, 4)],
    };
    // The Romanian cup's final (C1004): its winner is the champion and leads into the Europa League.
    const won = cup({ into: 'UEFA/C224', backupLeague: 50 }, wire('f', 'cont', 1, 1), { assetId: 9307 });
    const romania: BlocksOptions = { ...won, blocks: [...won.blocks, { id: 'title', type: 'exit', exit: 'champion' }], wires: [...won.wires, wire('f', 'title', 1, 1)] };
    const model = cloneModel(stock);
    expect(inspectBlocks(saudi).ok).toBe(true);
    expect(inspectBlocks(romania).ok).toBe(true);
    const a = addCompetition(model, resolvePath(model, 'AFC/SARB')!, blocksFromOptions(saudi));
    const b = addCompetition(model, resolvePath(model, 'UEFA/ROMA')!, blocksFromOptions(romania));
    // The same rows, in the same order: the place 1 is the champion's, with its own label alone; 2 to 4 are labelled acl.
    expect(rowsOf(model, `${nodePath(model, a.comp)}/S1/G1`)).toEqual(rowsOf(stock, 'AFC/SARB/C350/S1/G1'));
    expect(rowsOf(stock, 'AFC/SARB/C350/S1/G1')).toEqual(['num_games,2', 'info_slot_champ,1', 'info_label_slot_champ,1', 'info_label_slot_acl,2', 'info_label_slot_acl,3', 'info_label_slot_acl,4']);
    expect(rowsOf(model, `${nodePath(model, b.comp)}/S5/G1`)).toEqual(rowsOf(stock, 'UEFA/ROMA/C1004/S6/G1'));
    expect(rowsOf(stock, 'UEFA/ROMA/C1004/S6/G1')).toEqual(['num_games,1', 'info_slot_champ,1', 'info_label_slot_uel,1']);
    // What the exit says about them.
    expect(continentalWays(saudi, 'X/C1')).toMatchObject([{ of: 'table', places: [1, 2, 3, 4], label: 'info_label_slot_acl', labelled: [2, 3, 4] }]);
    expect(continentalWays(romania, 'X/C1')).toMatchObject([{ of: 'final', places: [1], label: 'info_label_slot_uel', labelled: [1] }]);
  });

  it('names the row that brings its clubs into the other competition', () => {
    // Places of the table: the league's next clubs, as many as there are places, and no more of its country (ENTRY.md §2.7: "2, cap 2").
    // The winner of the final: the first place of this competition's table, and the league it is played in to fall back on.
    expect(continentalWays(leading(), 'UEFA/SCOT/C9300').map(({ exit, ...way }) => ({ ...way, exit: exit.id }))).toEqual([
      { exit: 'cont', of: 'table', source: 'table', places: [1, 2], fill: { league: 50, top: 2, cap: 2 }, label: 'info_label_slot_acl', labelled: [1, 2] },
      { exit: 'cont', of: 'final', source: 'final', places: [1], fill: { comp: 'UEFA/SCOT/C9300', places: 1, backupLeague: 50 }, label: 'info_label_slot_uel', labelled: [1] },
    ]);
    expect(continentalWays(leading((o) => { (o.blocks[o.blocks.length - 1] as ExitBlock).label = 'none'; }), 'X/C1')).toMatchObject([{ label: null, labelled: [] }, { label: null, labelled: [] }]);
    // Another league to fall back on, when the exit names one.
    const other = leading((o) => { o.blocks[o.blocks.length - 1] = { id: 'cont', type: 'exit', exit: 'continental', into: 'UEFA/C9310', backupLeague: 14 }; });
    expect(continentalWays(other, 'X/C1')[1]!.fill).toEqual({ comp: 'X/C1', places: 1, backupLeague: 14 });
    // Places further down are a row of their own: it asks for as many clubs, and who comes is the other competition's business.
    const third = leading((o) => { o.wires = o.wires.filter((w) => w.id !== 'w8').map((w) => (w.id === 'w7' ? { ...w, first: 3, count: 1 } : w)); });
    expect(continentalWays(third, 'X/C1')).toMatchObject([{ of: 'table', places: [3], fill: { league: 50, top: 1, cap: 1 } }]);
    // Two runs of one table into one exit are one row.
    const apart = leading((o) => { o.wires = o.wires.filter((w) => w.id !== 'w8').map((w) => (w.id === 'w7' ? { ...w, count: 1 } : w)); o.wires.push({ id: 'w9', from: 'table', to: 'cont', first: 3, count: 1 }); });
    expect(continentalWays(apart, 'X/C1')).toMatchObject([{ of: 'table', places: [1, 3], fill: { league: 50, top: 2, cap: 2 } }]);
    // Two exits into two competitions: a way each, in the order of the blocks.
    const two = leading((o) => {
      o.wires = o.wires.filter((w) => w.id !== 'w8');
      o.blocks.push({ id: 'lower', type: 'exit', exit: 'continental', into: 'UEFA/C9311' });
      o.wires.push({ id: 'w9', from: 'table', to: 'lower', first: 3, count: 1 });
    });
    expect(inspectBlocks(two).ok).toBe(true);
    expect(continentalWays(two, 'X/C1').map((way) => [way.exit.into, way.places, way.fill])).toEqual([
      ['UEFA/C9310', [1, 2], { league: 50, top: 2, cap: 2 }], ['UEFA/C9311', [3], { league: 50, top: 1, cap: 1 }],
    ]);
    // A cup: the winner of its final, and the league the exit names. Without one the row cannot be said yet.
    expect(continentalWays(cup({ backupLeague: 50 }, wire('f', 'cont', 1, 1)), 'UEFA/SCOT/C9305')).toMatchObject([
      { of: 'final', source: 'f', places: [1], fill: { comp: 'UEFA/SCOT/C9305', places: 1, backupLeague: 50 } },
    ]);
    expect(continentalWays(cup({}, wire('f', 'cont', 1, 1)), 'UEFA/SCOT/C9305')).toMatchObject([{ of: 'final', fill: null }]);
    // A board with no such exit, or one that is wired to nothing it can take, has no way.
    expect(continentalWays(league(), 'X/C1')).toEqual([]);
    expect(continentalWays(cup({ backupLeague: 50 }, wire('sf', 'cont', 1, 2)), 'X/C1')).toEqual([]);
  });

  it('says what is wrong with one', () => {
    const says = (o: BlocksOptions, id = 'cont'): string[] => inspectBlocks(o).blocks[id]!.problems;
    const wireSays = (o: BlocksOptions, id: string): string[] => inspectBlocks(o).wires[id]!.problems;
    expect(says(leading((o) => { o.blocks[o.blocks.length - 1] = { id: 'cont', type: 'exit', exit: 'continental' }; }))).toEqual(['pick the competition its places lead into']);
    expect(says(leading((o) => { o.wires = o.wires.filter((w) => w.to !== 'cont'); }))).toEqual(['nothing is wired into it yet']);
    expect(says(leading((o) => { o.blocks[o.blocks.length - 1] = { id: 'cont', type: 'exit', exit: 'continental', into: 'UEFA/C9310', backupLeague: 0 }; })))
      .toEqual(['the league to fall back on must be a league id']);
    expect(says(leading((o) => { (o.blocks[o.blocks.length - 1] as ExitBlock).label = 'caf' as ContinentalLabel; })))
      .toEqual(['the label is acl, uel or none: the two stock has, or no label']);
    // Of a knockout round only the winner of the final: not the loser, not a semi-final.
    const notTheWinner = 'of a knockout round, a continental place is the winner of the final';
    expect(wireSays(leading((o) => { o.wires[o.wires.length - 1] = { id: 'w8', from: 'final', to: 'cont', first: 2, count: 1 }; }), 'w8')).toEqual([notTheWinner]);
    expect(wireSays(leading((o) => { o.wires[o.wires.length - 1] = { id: 'w8', from: 'final', to: 'cont', first: 1, count: 2 }; }), 'w8')).toEqual([notTheWinner]);
    expect(wireSays(leading((o) => { o.wires[o.wires.length - 1] = { id: 'w8', from: 'sf', to: 'cont', first: 1, count: 2 }; }), 'w8')).toEqual([notTheWinner]);
    expect(wireSays(leading((o) => { o.wires[o.wires.length - 1] = { id: 'w8', from: 'third', to: 'cont', first: 1, count: 1 }; }), 'w8')).toEqual([notTheWinner]);
    // A place leads into one continental competition, whatever else it means.
    const twice = leading((o) => {
      o.blocks.push({ id: 'again', type: 'exit', exit: 'continental', into: 'UEFA/C9311' });
      o.wires.push({ id: 'w9', from: 'table', to: 'again', first: 2, count: 2 });
    });
    expect(says(twice, 'table')).toEqual(['number 2 of what it gives leads into two continental competitions']);
    const andMore = leading((o) => {
      o.blocks.push({ id: 'top', type: 'exit', exit: 'champion' }, { id: 'up', type: 'exit', exit: 'promotion', league: 13 });
      o.wires.push({ id: 'w9', from: 'table', to: 'top', first: 1, count: 1 }, { id: 'w10', from: 'table', to: 'up', first: 1, count: 2 });
    });
    expect(inspectBlocks(andMore).ok).toBe(true);
    expect(blocksFromOptions(andMore).stages[0]!.groups[0]!.zones).toEqual({ champion: [1], promotion: [1, 2], relegation: [11, 12] });
    // The winner is read from the competition's own table next season, so it has to keep a place.
    expect(says(leading((o) => { o.recordPlaces = 0; }))).toEqual([
      'this competition keeps no place of its final for next season, so no other competition can read its winner: keep at least 1',
    ]);
    expect(says(cup({ backupLeague: 50 }, wire('f', 'cont', 1, 1), { recordPlaces: 0 }))).toEqual([
      'this competition keeps no place of its final for next season, so no other competition can read its winner: keep at least 1',
    ]);
    // A cup is played in no league, so the league to fall back on has to be picked.
    expect(says(cup({}, wire('f', 'cont', 1, 1)))).toEqual(['pick the league whose next club comes in when the winner is in that competition already']);
    // Groups and pots give no continental place.
    expect(wireSays(cup({ backupLeague: 50 }, { id: 'wx', from: 'pot', to: 'cont', first: 1, count: 2 }), 'wx')).toEqual(['an exit takes places of a league table or of a knockout round']);
  });

  it('the rows it names seat the top of the league and the winner of its final in the other competition', () => {
    const db = loadEntryDb();
    const table = stockStart(stock, db).leagues.get(50)!;
    const outsider = stockStart(stock, db).leagues.get(13)![0]!;
    /** The league with `winner` as last season's champion, and a cup under UEFA whose pot its two ways and one named club fill. */
    const seated = (winner: number): { team: number; from: string }[][] => {
      const model = cloneModel(stock);
      const o = leading();
      const home = addCompetition(model, resolvePath(model, 'UEFA/SCOT')!, { ...blocksFromOptions(o), lastSeason: [winner] });
      const ways = continentalWays(o, nodePath(model, home.comp));
      const taking: BlocksOptions = {
        assetId: 9310, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
        blocks: [
          ...ways.map((way, i): Block => ({ id: `in${i}`, type: 'entryRule', fill: way.fill! })), { id: 'named', type: 'entryClubs', teams: [outsider] },
          { id: 'pot', type: 'pot', clubs: 4, drawn: false }, { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' },
          { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
        ],
        wires: [...ways.map((_, i) => wire(`in${i}`, 'pot')), wire('named', 'pot'), wire('pot', 'sf'), wire('sf', 'f', 1, 2)],
      };
      const made = addCompetition(model, resolvePath(model, 'UEFA')!, blocksFromOptions(taking));
      // The cup is where the exit says its places lead.
      expect(nodePath(model, made.comp)).toBe(ways[0]!.exit.into);
      const seating = resolveEntries(model, db);
      const rows = seating.rows.filter((row) => row.comp === made.comp);
      expect(rows.map((row) => row.state)).toEqual(['applied', 'applied', 'applied']);
      const pot = seating.groups.get(rows[0]!.group)!;
      return rows.map((row) => row.seated.map((s) => {
        const origin = pot.seats[s.place - 1]!.origin;
        return { team: s.team, from: origin.kind === 'league' ? `league ${origin.league} place ${origin.place}` : origin.kind === 'instead' ? `in for ${origin.of}, league ${origin.league}` : origin.kind };
      }));
    };
    // The league's first two as the season starts, and last season's winner of the final.
    expect(seated(table[4]!)).toEqual([
      [{ team: table[0], from: 'league 50 place 1' }, { team: table[1], from: 'league 50 place 2' }],
      [{ team: table[4], from: 'table' }],
      [{ team: outsider, from: 'team' }],
    ]);
    // A winner that is in already by its league place gives its place to the league's best-placed club that is not in
    // (CONFIRMED, Samer, 5 Dec 2026): the next of last season's final table of the league's own competition, here the
    // Scottish Premiership's, and after its kept places the league's table as the season starts.
    const lastSeason = stockStart(stock, db).tables.get(resolvePath(stock, 'UEFA/SCOT/C50')!)!.filter((t): t is number => t !== null);
    const next = [...lastSeason, ...table].find((t) => t !== table[0] && t !== table[1])!;
    expect(table).toContain(next);
    expect(seated(table[0]!)).toEqual([
      [{ team: table[0], from: 'league 50 place 1' }, { team: table[1], from: 'league 50 place 2' }],
      [{ team: next, from: `in for ${table[0]}, league 50` }],
      [{ team: outsider, from: 'team' }],
    ]);
  });
});

describe('boards made at random', () => {
  const db = loadStockDb();

  const restOfWorld = db.tables.get('leagueteamlinks')!.rows.filter((r) => r[columnIndex(db.tables.get('leagueteamlinks')!, 'leagueid')] === '76')
    .map((r) => Number(r[columnIndex(db.tables.get('leagueteamlinks')!, 'teamid')]));
  /** The database with that league in it, `clubs` clubs of the Rest of World league standing in. */
  const withLeague = (clubs: number): Db => addLeague(db, { leagueId: NEW_LEAGUE, like: 50, countryId: 42, level: 2, name: 'Scotland Random (2)', clubs: restOfWorld.slice(0, clubs) });

  it('all build, fill every place exactly once and export with nothing but their name missing', () => {
    const rand = rng(20261128);
    for (let i = 0; i < 60; i++) {
      const options = i % 2 === 0 ? randomCup(rand, 9400 + i) : randomLeague(rand, 9400 + i);
      const what = `board ${i}: ${options.blocks.map((b) => b.type).join(', ')}`;
      const report = inspectBlocks(options);
      expect(report.ok, `${what}\n${JSON.stringify(report, null, 1)}`).toBe(true);
      const model = cloneModel(stock);
      const made = addCompetition(model, resolvePath(model, 'UEFA/SCOT')!, blocksFromOptions(options));
      // Every place of every stage is taken by exactly one club: a fill task or one line of advancement.
      const filled = new Map<number, number>();
      for (const row of model.rows.advancement) filled.set(Number(row[2]), (filled.get(Number(row[2])) ?? 0) + 1);
      for (const stage of made.stages) {
        for (const group of model.nodes.get(stage)!.children) {
          const slots = model.rows.standings.filter((r) => Number(r[0]) === group).length;
          const fills = model.rows.tasks.filter((r) => Number(r[3]) === group && r[2]!.startsWith('Fill'));
          const byTask = fills.reduce((sum, r) => sum + (r[2] === 'FillWithTeam' ? 1 : (options.blocks.find((b) => b.type === 'entryLeague' && b.league === Number(r[4])) as { clubs: number }).clubs), 0);
          expect((filled.get(group) ?? 0) + byTask, `${what}: group ${group}`).toBe(slots);
        }
      }
      // A league's table is as big as its league (the validator holds it to that), so a random league gets a league of its size.
      const entry = options.blocks.find((b) => b.type === 'entryLeague') as { league: number; clubs: number };
      const names = { [`TrophyName_Abbr15_${options.assetId}`]: 'Random' };
      const result = prepareExport(model, { db: options.compType === 'LEAGUE' ? withLeague(entry.clubs) : db, nameOverrides: names });
      // Clubs that are named play in the Premier League, which clubs go down from: the rows would still name them (ENTRY.md §7).
      const fixed = options.blocks.some((b) => b.type === 'entryClubs');
      expect(result.issues.filter((x) => x.sev !== 'info').map((x) => `${x.sev} ${x.code}`), what).toEqual([...(fixed ? ['warn entry.fixed-mover'] : []), 'warn name.missing']);
      // With one club fewer in the league, that is the one thing wrong; with the league not written at all, it is not there to fill from.
      if (options.compType === 'LEAGUE') {
        const errors = (from: Db): string[] => prepareExport(model, { db: from, nameOverrides: names }).issues.filter((x) => x.sev === 'error').map((x) => x.code);
        expect(errors(withLeague(entry.clubs - 1)), what).toEqual(['league.clubs']);
        expect(errors(db), what).toEqual(['league.missing']);
      }
    }
  });
});
