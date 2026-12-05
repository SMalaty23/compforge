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
  addCompetition, addLeague, blockOutputs, blocksFromOptions, blockSlots, cloneModel, columnIndex, inspectBlocks, pairOf, prepareExport, resolvePath, SEASON, WEEKDAY,
  type Block, type BlocksOptions, type BlockWire, type CustomSpec, type Db, type KnockoutPairing, type Model,
} from '../src/index.ts';
import { loadStockDb, pick, randInt, rng, stockModel } from './helpers.ts';
import { rebuildIn, signature } from './templates-helpers.ts';

const stock = stockModel();

let wireNumber = 0;
/** A wire: `first` and `count` are left out for an entry, or to take everything. */
const wire = (from: string, to: string, first?: number, count?: number): BlockWire => ({
  id: `w${++wireNumber}`, from, to, ...(first === undefined ? {} : { first }), ...(count === undefined ? {} : { count }),
});

/** What the files say about who plays whom: slots, advancement and tasks, with ids written as paths. */
const shape = (model: Model, path: string): object => {
  const { standings, advancement, tasks } = signature(model, [path]);
  return { standings, advancement, tasks };
};
const kinds = (spec: CustomSpec): string[] => spec.stages.map((s) => (s.type === 'knockout' ? `${s.situation}${s.legs === 2 ? ' x2' : ''}` : s.type));

describe('stock competitions laid out as blocks', () => {
  it('gives the Scottish Cup (C219): the bottom eight play a first round, the top four wait', () => {
    const options: BlocksOptions = {
      assetId: 219, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'league', type: 'entryLeague', league: 50, clubs: 12 },
        { id: 'pot', type: 'pot', clubs: 12, drawn: false },
        { id: 'r1', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' },
        { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'halves' },
        { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' },
        { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' },
        { id: 'title', type: 'exit', exit: 'champion' },
      ],
      wires: [
        wire('league', 'pot'),
        // Places 5 to 12 of the pot, first against last: 5 v 12, 6 v 11...
        wire('pot', 'r1', 5, 8),
        // Places 1 to 4 wait, each for the winner of the tie with its number.
        wire('pot', 'qf', 1, 4), wire('r1', 'qf', 1, 4),
        wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1),
      ],
    };
    expect(inspectBlocks(options).ok).toBe(true);
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['setup', 'ROUNDX', 'QUARTER', 'SEMI', 'FINAL']);
    const path = 'UEFA/SCOT/C219';
    expect(shape(rebuildIn(stock, [path], [spec]), path)).toEqual(shape(stock, path));
  });

  it('gives the Liga MX Apertura (C85): play-in, eighth seed, and the bracket in stock\'s own order', () => {
    const options: BlocksOptions = {
      assetId: 85, compType: 'LEAGUE', leagueId: 341, season: { firstDay: 202, lastDay: 357 }, yearReal: 2026,
      blocks: [
        { id: 'liga', type: 'entryLeague', league: 341, clubs: 18 },
        { id: 'table', type: 'table', clubs: 18, games: 1 },
        { id: 'playin', type: 'knockout', ties: 2, legs: 1, pairing: 'inOrder' },
        { id: 'eighth', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
        { id: 'qf', type: 'knockout', ties: 4, legs: 2, pairing: 'seeded' },
        { id: 'sf', type: 'knockout', ties: 2, legs: 2, pairing: 'inOrder' },
        { id: 'f', type: 'knockout', ties: 1, legs: 2, pairing: 'inOrder' },
        { id: 'title', type: 'exit', exit: 'champion' },
      ],
      wires: [
        wire('liga', 'table'),
        wire('table', 'playin', 7, 4),
        // The loser of 7 v 8 (a round gives its winners first, then its losers), then the winner of 9 v 10.
        wire('playin', 'eighth', 3, 1), wire('playin', 'eighth', 2, 1),
        // Stock's quarter-finals are 1 v eighth seed, 4 v 5, 2 v seventh seed, 3 v 6: first against last of this list.
        wire('table', 'qf', 1, 1), wire('table', 'qf', 4, 1), wire('table', 'qf', 2, 2), wire('table', 'qf', 6, 1),
        wire('playin', 'qf', 1, 1), wire('table', 'qf', 5, 1), wire('eighth', 'qf', 1, 1),
        wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1),
      ],
    };
    const report = inspectBlocks(options);
    expect(report.ok).toBe(true);
    expect(['playin', 'eighth', 'qf', 'sf', 'f'].map((id) => report.blocks[id]!.situation)).toEqual(['ROUNDX', 'ROUNDX', 'QUARTER', 'SEMI', 'FINAL']);
    const spec = blocksFromOptions(options);
    expect(kinds(spec)).toEqual(['league', 'ROUNDX', 'ROUNDX', 'QUARTER x2', 'SEMI x2', 'FINAL x2']);
    // The ten places that play on are labelled on the table, and only the champion is kept, as in stock.
    expect(spec.stages[0]!.groups[0]!.settings).toEqual(Array.from({ length: 10 }, (_, i) => ['info_label_slot_adv_group', i + 1]));
    expect(spec.record).toEqual({ stage: 5, group: 0, places: 1 });
    const path = 'CCAF/MEXI/C85';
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
    expect(says(seated, 'hat')).toEqual(['a pot that is not drawn cannot hold the clubs of several groups: wire the groups straight into the round']);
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

describe('boards made at random', () => {
  const db = loadStockDb();

  /** The leagues a random cup takes its clubs from, with the clubs each has in stock. */
  const LEAGUES = [{ id: 13, clubs: 20 }, { id: 14, clubs: 24 }, { id: 50, clubs: 12 }, { id: 60, clubs: 24 }];

  /** A cup: clubs into a pot (drawn or not), maybe groups, then knockout rounds down to a final, maybe with a third-place game. */
  function randomCup(rand: () => number, assetId: number): BlocksOptions {
    const blocks: Block[] = [];
    const wires: BlockWire[] = [];
    let n = 0;
    const link = (from: string, to: string, first?: number, count?: number): void => void wires.push({ id: `w${++n}`, from, to, ...(first === undefined ? {} : { first, count: count! }) });
    const rounds = randInt(rand, 1, 4);
    let clubs = 2 ** rounds;
    const withGroups = rounds >= 2 && rand() < 0.4;
    const groupSize = withGroups ? randInt(rand, 3, 4) : 0;
    const groups = withGroups ? clubs / 2 : 0;
    const entrants = withGroups ? groups * groupSize : clubs;
    const named = rand() < 0.3 ? randInt(rand, 1, Math.min(3, entrants - 1)) : 0;
    // A pot may not have a place nobody comes into (ENTRY.md §7), so the clubs come from a league that has that many,
    // and from two when no league has. The named clubs are of the Premier League, so that league is not asked as well.
    const need = entrants - named;
    const fits = LEAGUES.filter((l) => l.clubs >= need && !(named > 0 && l.id === 13));
    const second = fits.length === 0 ? need - 24 : 0;
    blocks.push({ id: 'league', type: 'entryLeague', league: fits.length === 0 ? 14 : pick(rand, fits).id, clubs: need - second });
    if (second > 0) blocks.push({ id: 'league2', type: 'entryLeague', league: 60, clubs: second });
    if (named > 0) blocks.push({ id: 'named', type: 'entryClubs', teams: [1, 2, 5].slice(0, named) });
    const drawn = rand() < 0.5;
    blocks.push({ id: 'pot', type: 'pot', clubs: entrants, drawn });
    link('league', 'pot');
    if (second > 0) link('league2', 'pot');
    if (named > 0) link('named', 'pot');
    let previous = 'pot';
    let give = entrants;
    if (withGroups) {
      blocks.push({ id: 'groups', type: 'groups', groups, size: groupSize, games: randInt(rand, 1, 2) });
      link('pot', 'groups');
      previous = 'groups';
      give = clubs;
    }
    for (let r = 0; r < rounds; r++) {
      const ties = clubs / 2;
      const id = `ko${r}`;
      const pairing = pick(rand, ['seeded', 'halves', 'inOrder'] as const);
      // Straight after the groups the first half against the second is every winner against its own runner-up, which a board refuses.
      blocks.push({ id, type: 'knockout', ties, legs: rand() < 0.3 ? 2 : 1, pairing: withGroups && r === 0 && pairing === 'halves' ? 'seeded' : pairing });
      link(previous, id, 1, give);
      if (ties === 1 && r > 0 && rand() < 0.4) {
        blocks.splice(blocks.length - 1, 0, { id: 'third', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' });
        link(previous, 'third', 3, 2);
      }
      previous = id;
      clubs = ties;
      give = ties;
    }
    blocks.push({ id: 'title', type: 'exit', exit: 'champion' });
    link(previous, 'title', 1, 1);
    return { assetId, compType: 'CUP', blocks, wires, season: pick(rand, [SEASON.JUL, SEASON.JAN]), yearReal: 2026 };
  }

  /** The league a random league is played in. It is new, so the test can give it as many clubs as the table has places. */
  const NEW_LEAGUE = 9500;
  const restOfWorld = db.tables.get('leagueteamlinks')!.rows.filter((r) => r[columnIndex(db.tables.get('leagueteamlinks')!, 'leagueid')] === '76')
    .map((r) => Number(r[columnIndex(db.tables.get('leagueteamlinks')!, 'teamid')]));
  /** The database with that league in it, `clubs` clubs of the Rest of World league standing in. */
  const withLeague = (clubs: number): Db => addLeague(db, { leagueId: NEW_LEAGUE, like: 50, countryId: 42, level: 2, name: 'Scotland Random (2)', clubs: restOfWorld.slice(0, clubs) });

  /** A league: one table with zones, and sometimes its top 2, 4 or 8 playing for the title. */
  function randomLeague(rand: () => number, assetId: number): BlocksOptions {
    const clubs = randInt(rand, 8, 20);
    const blocks: Block[] = [{ id: 'clubs', type: 'entryLeague', league: NEW_LEAGUE, clubs }, { id: 'table', type: 'table', clubs, games: randInt(rand, 1, 2) }];
    const wires: BlockWire[] = [{ id: 'w0', from: 'clubs', to: 'table' }];
    let n = 0;
    const link = (from: string, to: string, first: number, count: number): void => void wires.push({ id: `w${++n}`, from, to, first, count });
    const finals = pick(rand, [0, 0, 2, 4, 8]);
    let previous = 'table';
    for (let size = finals; size >= 2; size /= 2) {
      const id = `ko${size}`;
      blocks.push({ id, type: 'knockout', ties: size / 2, legs: rand() < 0.5 ? 2 : 1, pairing: 'seeded' });
      link(previous, id, 1, size);
      previous = id;
    }
    blocks.push({ id: 'title', type: 'exit', exit: 'champion' });
    link(previous, 'title', 1, 1);
    const down = randInt(rand, 0, 3);
    if (down > 0) {
      blocks.push({ id: 'down', type: 'exit', exit: 'relegation', league: 14 });
      link('table', 'down', clubs - down + 1, down);
    }
    return { assetId, compType: 'LEAGUE', leagueId: NEW_LEAGUE, blocks, wires, season: pick(rand, [SEASON.JUL, SEASON.JAN]), yearReal: 2026 };
  }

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
