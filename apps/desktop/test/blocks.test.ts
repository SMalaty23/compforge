/**
 * Putting a competition together from blocks (CLAUDE.md section 7.5): the editing steps
 * behind the board (add, wire, move, take out) and what the board then shows. What a
 * finished board becomes in compdata is in the engine's own tests.
 */
import { blocksFromOptions, inspectBlocks, SEASON, type Block, type BlocksOptions } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { blocksFlow, takeWords } from '../src/model/blocks-flow.ts';
import { builderView } from '../src/model/builder.ts';
import { blockHeight, columnUnder, FLOW, insertColumnAt, layoutFlow } from '../src/model/flow-layout.ts';
import {
  addBlock, BLOCK_PALETTE, connect, makeBlock, moveBlock, moveWire, nextBlockId, nextWireId, removeBlock, removeWire, roomIn, setBlock, setLeague, setWire,
  type PaletteKind,
} from '../src/project/blocks.ts';
import { parseProjectState } from '../src/project/design.ts';
import { collectorSizeWords } from '../src/ui/BlocksEditor.tsx';
import { stockCtx } from './helpers.ts';
import { built, named } from './project-helpers.ts';

const ctx = stockCtx();
const DEFAULTS = { league: 50, clubs: 12 };

/** What a new "From blocks" design in Scotland starts as: the league's clubs in one table, with a champion. */
const start = (): BlocksOptions => ({
  assetId: 9005, compType: 'LEAGUE', leagueId: 50, season: SEASON.JUL, yearReal: 2026,
  blocks: [{ id: 'b1', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'b2', type: 'table', clubs: 12, games: 2 }, { id: 'b3', type: 'exit', exit: 'champion' }],
  wires: [{ id: 'w1', from: 'b1', to: 'b2' }, { id: 'w2', from: 'b2', to: 'b3', first: 1, count: 1 }],
});

/** Add a block of a palette kind, as a click on the palette does. */
const add = (o: BlocksOptions, kind: PaletteKind, column?: number): BlocksOptions => addBlock(o, makeBlock(o, kind, DEFAULTS), column);
const wires = (o: BlocksOptions): string[] => o.wires.map((w) => `${w.from}>${w.to}${w.first === undefined ? '' : ` ${w.first}+${w.count}`}`);
const order = (o: BlocksOptions): string[] => o.blocks.map((b) => b.id);

describe('a new design from blocks', () => {
  it('starts as something that already builds: a league\'s clubs in one table, with a champion', () => {
    const { state, working } = built([['blocks', 'UEFA/SCOT', named('Hand-built league')]]);
    const design = state.designs[0]!;
    expect(design.kind).toBe('blocks');
    if (design.kind !== 'blocks') return;
    expect(design.options).toEqual(start());
    expect(inspectBlocks(design.options).ok).toBe(true);
    expect(working.designs[0]).toMatchObject({ path: 'UEFA/SCOT/C9005', error: null });
    expect(working.counts.errors).toBe(0);
  });

  it('under a confederation is an empty cup that says what it still needs', () => {
    const { state, working } = built([['blocks', 'CAF']]);
    const design = state.designs[0]!;
    if (design.kind !== 'blocks') throw new Error('not blocks');
    expect(design.options.compType).toBe('CUP');
    expect(working.designs[0]!.error).toMatch(/nothing comes in yet: it has 8 places to fill/);
  });
});

describe('a saved board', () => {
  it('is read back as it was, and one whose lists are not lists is dropped', () => {
    const { state } = built([['blocks', 'UEFA/SCOT']]);
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const broken = { ...state.designs[0]!, options: { ...state.designs[0]!.options, wires: 'none' } };
    expect(parseProjectState({ version: 1, designs: [broken] }).designs).toEqual([]);
  });
});

describe('adding blocks', () => {
  it('gives every block and wire the next free number', () => {
    expect(nextBlockId(start())).toBe('b4');
    expect(nextWireId(start())).toBe('w3');
    expect(nextBlockId({ ...start(), blocks: [] })).toBe('b1');
  });

  it('sizes a new block from what is on the board', () => {
    const o = start();
    expect(makeBlock(o, 'entryLeague', DEFAULTS)).toEqual({ id: 'b4', type: 'entryLeague', league: 50, clubs: 12 });
    expect(makeBlock(o, 'table', DEFAULTS)).toEqual({ id: 'b4', type: 'table', clubs: 12, games: 2 });
    // After a table the next knockout block is a final; after a round of four ties it is one of two.
    expect(makeBlock(o, 'knockout', DEFAULTS)).toEqual({ id: 'b4', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' });
    expect(makeBlock(o, 'twoLeg', DEFAULTS)).toMatchObject({ type: 'knockout', legs: 2 });
    const four = addBlock(o, { id: 'q', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' });
    expect(makeBlock(four, 'knockout', DEFAULTS)).toMatchObject({ ties: 2, pairing: 'inOrder' });
    // A pot takes the clubs of the entries that are not wired yet.
    const loose = add({ ...o, wires: [] }, 'entryClubs');
    expect(makeBlock(loose, 'pot', DEFAULTS)).toMatchObject({ type: 'pot', clubs: 12, drawn: false });
    expect(makeBlock(o, 'pot', DEFAULTS)).toMatchObject({ clubs: 16 });
    expect(makeBlock(o, 'relegation', DEFAULTS)).toEqual({ id: 'b4', type: 'exit', exit: 'relegation' });
  });

  it('puts a stage where it is dropped, and keeps entries and exits out of the stage order', () => {
    const first = add(start(), 'pot', 0);
    expect(order(first)).toEqual(['b1', 'b4', 'b2', 'b3']);
    const last = add(first, 'knockout');
    expect(order(last)).toEqual(['b1', 'b4', 'b2', 'b3', 'b5']);
    expect(order(add(last, 'knockout', 1))).toEqual(['b1', 'b4', 'b6', 'b2', 'b3', 'b5']);
    expect(order(add(last, 'champion', 0))).toEqual(['b1', 'b4', 'b2', 'b3', 'b5', 'b6']);
  });

  it('wires the next round of a bracket by itself', () => {
    let o = addBlock(start(), { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' });
    expect(wires(o)).toEqual(['b1>b2', 'b2>b3 1+1']);
    o = add(o, 'knockout');
    // Half the ties, and the winners of the round before it.
    expect(o.blocks.at(-1)).toMatchObject({ type: 'knockout', ties: 1, pairing: 'inOrder' });
    expect(wires(o).at(-1)).toBe('sf>b4 1+2');
  });

  it('offers a league table in a league and groups in a cup', () => {
    const offered = (type: 'LEAGUE' | 'CUP'): string[] => BLOCK_PALETTE.filter((i) => i.only === undefined || i.only === type).map((i) => i.kind);
    expect(offered('LEAGUE')).toEqual(['entryLeague', 'entryClubs', 'table', 'knockout', 'twoLeg', 'pot', 'champion', 'promotion', 'relegation', 'continental']);
    // The other ways in go into a pot, and stock has them in cups only (ENTRY.md §5.2).
    expect(offered('CUP')).toEqual([
      'entryLeague', 'entryClubs', 'entryTable', 'entryCupWinner', 'entryOwnLeague', 'entryCapped', 'entryNation',
      'groups', 'knockout', 'twoLeg', 'pot', 'collector', 'champion', 'promotion', 'relegation', 'continental',
    ]);
  });
});

describe('a collector on a board (Samer, 7 Dec 2026: any size)', () => {
  /** A cup: 24 clubs into a drawn pot, six groups of four, a round of 16 that takes the top two of each group. */
  const cup = (): BlocksOptions => ({
    assetId: 9005, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
    blocks: [
      { id: 'e', type: 'entryLeague', league: 14, clubs: 24 }, { id: 'pot', type: 'pot', clubs: 24, drawn: true },
      { id: 'g', type: 'groups', groups: 6, size: 4, games: 1 }, { id: 'r16', type: 'knockout', ties: 8, legs: 1, pairing: 'seeded' },
    ],
    wires: [{ id: 'w1', from: 'e', to: 'pot' }, { id: 'w2', from: 'pot', to: 'g', first: 1, count: 24 }, { id: 'w3', from: 'g', to: 'r16', first: 1, count: 12 }],
  });

  it('is sized from the last group stage, lands straight after it, and is wired by one whole rank', () => {
    const o = add(cup(), 'collector');
    // One club of every group, and it stands between the groups and the round.
    expect(o.blocks.find((b) => b.type === 'collector')).toEqual({ id: 'b1', type: 'collector', clubs: 6 });
    expect(order(o)).toEqual(['e', 'pot', 'g', 'b1', 'r16']);
    expect(makeBlock(start(), 'collector', DEFAULTS)).toMatchObject({ type: 'collector', clubs: 4 });
    // The first place of every group that nothing takes yet: the third, when the top two play on.
    const into = connect(o, 'g', 'b1');
    expect(wires(into.options).at(-1)).toBe('g>b1 13+6');
    // Its best clubs go on, as many as the round has room for.
    const on = connect(into.options, 'b1', 'r16');
    expect(wires(on.options).at(-1)).toBe('b1>r16 1+4');
    expect(inspectBlocks(on.options).blocks.b1).toMatchObject({ slots: 6, filled: 6, taken: 4, problems: [] });
    // Only a group stage is wired into it.
    expect(connect(o, 'pot', 'b1').why).toBe('a collector ranks one place of every group: wire a group stage into it');
    expect(connect(o, 'e', 'b1').why).toBe('the clubs of an entry go into a league table or a pot');
    const full = { ...o, wires: [...o.wires, { id: 'w9', from: 'g', to: 'r16', first: 13, count: 12 }] };
    expect(connect(full, 'g', 'b1').why).toBe('every place of its groups is already wired on');
  });

  it('is named on the board by what it ranks, with how many of its clubs go on', () => {
    const o = connect(connect(add(cup(), 'collector'), 'g', 'b1').options, 'b1', 'r16').options;
    const shown = (x: BlocksOptions): string => {
      const b = blocksFlow(ctx, x).vm.blocks.find((v) => v.key === 'b1')!;
      return `${b.label}: ${b.title} (${b.sub})${b.problem ? ` ! ${b.problem}` : ''}`;
    };
    expect(shown(o)).toBe('Collector: Third-placed clubs (6 clubs · the best 4 go on)');
    expect(shown(add(cup(), 'collector'))).toBe('Collector: Collector (6 clubs) ! nothing comes in yet: it has 6 places to fill');
    const collector: Block = { id: 'c', type: 'collector', clubs: 6 };
    expect([takeWords(collector, 1, 4), takeWords(collector, 1, 1), takeWords(collector, 2, 1), takeWords(collector, 2, 3)])
      .toEqual(['the best 4', 'the best', 'the 2nd best', 'the 2nd – 4th best']);
    expect(collectorSizeWords(6, 4)).toBe('The best 4 of 6 is the size the EURO has.');
    expect(collectorSizeWords(3, 2)).toContain('The best 2 of 3 is a size stock does not have');
    expect(collectorSizeWords(12, 8)).toContain('advance_2026_wc_third_place_setup');
    expect(collectorSizeWords(3, 3)).toBe('All of its clubs go on: it only puts them in order.');
  });
});

describe('wiring two blocks', () => {
  const withFinals = (): BlocksOptions => {
    let o = addBlock(start(), { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' });
    o = addBlock(o, { id: 'third', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' });
    return { ...o, wires: o.wires.filter((w) => w.to !== 'third') };
  };

  it('takes the clubs nothing takes yet, as many as the target has room for', () => {
    const o = withFinals();
    const a = connect(o, 'b2', 'sf');
    expect(a).toMatchObject({ wire: 'w3', why: null });
    expect(wires(a.options).at(-1)).toBe('b2>sf 1+4');
    expect(roomIn(a.options, 'sf')).toBe(0);
    // The winners first; wired again, the same round gives what is left: its losers.
    const b = connect(a.options, 'sf', 'third');
    expect(wires(b.options).at(-1)).toBe('sf>third 1+2');
    const final = addBlock(b.options, { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' });
    expect(wires(connect(final, 'sf', 'f').options).at(-1)).toBe('sf>f 3+2');
    // A second wire from the table carries on after the first.
    const more = connect(setBlock(a.options, 'sf', (x) => ({ ...x, ties: 4 }) as Block), 'b2', 'sf');
    expect(wires(more.options).at(-1)).toBe('b2>sf 5+4');
  });

  it('gives an exit the places its kind is about', () => {
    let o = start();
    const exit = (kind: PaletteKind): string => {
      o = add(o, kind);
      const made = connect(o, 'b2', o.blocks.at(-1)!.id);
      o = made.options;
      return wires(o).at(-1)!;
    };
    // Promotion starts at the top (the champion's place can be a promotion place too, as in stock), relegation at the bottom.
    expect(exit('promotion')).toBe('b2>b4 1+2');
    expect(exit('relegation')).toBe('b2>b5 10+3');
    // More of the same carries on from there: the play-off below the promoted, "may go down" above the relegated.
    o = setBlock(add(o, 'promotion'), 'b6', (b) => ({ ...b, exit: 'promotionPlayoff' }) as Block);
    expect(wires(connect(o, 'b2', 'b6').options).at(-1)).toBe('b2>b6 3+4');
    o = setBlock(add(connect(o, 'b2', 'b6').options, 'relegation'), 'b7', (b) => ({ ...b, exit: 'relegationPlayoff' }) as Block);
    expect(wires(connect(o, 'b2', 'b7').options).at(-1)).toBe('b2>b7 9+1');
    // Of a knockout round: the winners for the title, the losers for relegation.
    const ko = addBlock(start(), { id: 'f', type: 'knockout', ties: 1, legs: 2, pairing: 'seeded' });
    expect(wires(connect(ko, 'f', 'b3').options).at(-1)).toBe('f>b3 1+1');
    const down = add(ko, 'relegation');
    expect(wires(connect(down, 'f', 'b4').options).at(-1)).toBe('f>b4 2+1');
  });

  it('moves an entry instead of wiring it twice', () => {
    const o = add(start(), 'pot', 0);
    const moved = connect(o, 'b1', 'b4');
    expect(wires(moved.options).filter((w) => w.startsWith('b1>'))).toEqual(['b1>b4']);
  });

  it('says why two blocks cannot be wired, and changes nothing', () => {
    const o = withFinals();
    const no = (from: string, to: string): string | null => {
      const result = connect(o, from, to);
      expect(result.options).toBe(o);
      expect(result.wire).toBeNull();
      return result.why;
    };
    expect(no('b3', 'b2')).toBe('nothing comes out of an exit');
    expect(no('b2', 'b1')).toBe('nothing goes into an entry');
    expect(no('b2', 'b2')).toBe('a block cannot feed itself');
    expect(no('b1', 'sf')).toBe('the clubs of an entry go into a league table or a pot');
    expect(no('sf', 'b2')).toBe('clubs move from left to right: wire an earlier block to a later one');
    expect(no('b2', 'nope')).toBe('one of the two blocks is not on the board');
    const full = connect(connect(o, 'sf', 'third').options, 'sf', 'third').options;
    expect(connect(full, 'sf', 'third').why).toBe('everything it gives is already wired on');
  });
});

describe('changing a board', () => {
  it('takes a block out with every wire that touches it', () => {
    expect(wires(removeBlock(start(), 'b2'))).toEqual([]);
    expect(order(removeBlock(start(), 'b3'))).toEqual(['b1', 'b2']);
    expect(wires(removeWire(start(), 'w2'))).toEqual(['b1>b2']);
  });

  it('moves a stage among the stages only', () => {
    const o = add(add(start(), 'knockout'), 'pot');
    expect(order(o)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5']);
    // The pot to the front: the stages change order, the entry and the exit stay where they are in the list.
    expect(order(moveBlock(o, 'b5', 0))).toEqual(['b1', 'b5', 'b3', 'b2', 'b4']);
    expect(order(moveBlock(o, 'b2', 9))).toEqual(['b1', 'b4', 'b3', 'b5', 'b2']);
    expect(moveBlock(o, 'b5', 2)).toBe(o);
    expect(moveBlock(o, 'b1', 1)).toBe(o);
  });

  it('takes the entry along when the competition is played in another league', () => {
    const other = add(start(), 'entryLeague');
    const cup = setBlock(other, 'b4', (b) => ({ ...b, league: 13, clubs: 20 }) as Block);
    const moved = setLeague(cup, 14, 24);
    expect(moved.leagueId).toBe(14);
    // The entry of the old league (50) now brings the Championship's 24; the one from the Premier League is not touched.
    expect(moved.blocks.filter((b) => b.type === 'entryLeague')).toEqual([
      { id: 'b1', type: 'entryLeague', league: 14, clubs: 24 }, { id: 'b4', type: 'entryLeague', league: 13, clubs: 20 },
    ]);
    // The table still has 12 places, and the board says so rather than changing it by itself.
    expect(blocksFlow(ctx, moved).vm.blocks.find((b) => b.key === 'b2')!.problem).toBe('24 clubs come in and it has room for 12');
    // A league the database does not know keeps the number of clubs the entry had.
    expect(setLeague(start(), 9005, 0).blocks[0]).toEqual({ id: 'b1', type: 'entryLeague', league: 9005, clubs: 12 });
  });

  it('changes what a wire takes, and the order wires fill a block in', () => {
    const o = addBlock(start(), { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' });
    let w = connect(o, 'b2', 'f').options;
    w = setWire(w, 'w3', { first: 2, count: 1 });
    w = connect(w, 'b2', 'f').options;
    expect(wires(w).slice(2)).toEqual(['b2>f 2+1', 'b2>f 1+1']);
    // 2nd v 1st becomes 1st v 2nd.
    const swapped = moveWire(w, 'w4', -1);
    expect(wires(swapped).slice(2)).toEqual(['b2>f 1+1', 'b2>f 2+1']);
    expect(moveWire(w, 'w3', -1)).toBe(w);
    expect(moveWire(w, 'nope', 1)).toBe(w);
    expect(blocksFromOptions({ ...swapped, wires: [...swapped.wires.filter((x) => x.id !== 'w2'), { id: 'w9', from: 'f', to: 'b3', first: 1, count: 1 }] }).stages[1]!.groups[0]!.from)
      .toEqual([{ stage: 0, group: 0, position: 1 }, { stage: 0, group: 0, position: 2 }]);
  });
});

describe('the board of a hand-built competition', () => {
  /** A table whose top four play semi-finals and a final, with the bottom two going down, half wired. */
  const board = (): BlocksOptions => {
    let o = addBlock(start(), { id: 'sf', type: 'knockout', ties: 2, legs: 2, pairing: 'seeded' });
    o = add(o, 'knockout');
    o = connect(o, 'b2', 'sf').options;
    o = add(o, 'relegation');
    o = connect(setBlock(o, 'b5', (b) => ({ ...b, league: 14 }) as Block), 'b2', 'b5').options;
    return o;
  };

  it('draws every block and wire of the design, finished or not', () => {
    const { vm, report, links, open } = blocksFlow(ctx, board());
    expect(vm.columns).toBe(3);
    expect(vm.blocks.map((b) => `${b.key} ${b.band}@${b.column} ${b.label}: ${b.title} (${b.sub})`)).toEqual([
      'b1 entry@0 Entry · from league: Scottish Prem (12 clubs)',
      'b2 stage@0 League table: League (12 clubs · 22 matchdays)',
      'b3 exit@3 Exit · title: Champion (1st)',
      'sf stage@1 Two-leg tie: Semi-finals (2 ties · two legs)',
      'b4 stage@2 Knockout round: Final (1 tie)',
      'b5 exit@3 Exit · relegation: Relegated to EFL Championship (10th – 12th)',
    ]);
    expect(links.map((l) => `${l.from}>${l.to} x${l.wires.length}`)).toEqual(['b1>b2 x1', 'b2>b3 x1', 'sf>b4 x1', 'b2>sf x1', 'b2>b5 x1']);
    expect(vm.wires.map((w) => `${w.from}>${w.to} ${w.count} ${w.tone ?? '-'}`)).toEqual(['b1>b2 12 -', 'b2>b3 1 champion', 'sf>b4 2 -', 'b2>sf 4 -', 'b2>b5 3 relegation']);
    // The places of the table by what becomes of them: the champion, three more that play on, three that go down.
    expect(vm.blocks[1]!.dots).toEqual(['champion', 'knockout', 'knockout', 'knockout', 'neutral', 'neutral', 'neutral', 'neutral', 'neutral', 'relegation', 'relegation', 'relegation']);
    expect(report.ok).toBe(true);
    expect(open).toBe(0);
    expect(vm.blocks.every((b) => !b.problem)).toBe(true);
  });

  it('says on the block what is still missing', () => {
    const o = { ...board(), wires: board().wires.filter((w) => w.to !== 'sf') };
    const { vm, open } = blocksFlow(ctx, o);
    expect(vm.blocks.find((b) => b.key === 'sf')!.problem).toBe('nothing comes in yet: it has 4 places to fill');
    expect(open).toBe(1);
    // The line under the numbers makes the block one line taller.
    const broken = vm.blocks.find((b) => b.key === 'sf')!;
    expect(blockHeight(broken)).toBe(blockHeight({ dots: [], problem: null }) + FLOW.sub);
    // And a wire that cannot work is marked.
    const bad = blocksFlow(ctx, { ...board(), wires: [...board().wires, { id: 'w99', from: 'b4', to: 'sf', first: 1, count: 1 }] });
    expect(bad.vm.wires.find((w) => w.from === 'b4' && w.to === 'sf')!.broken).toBe(true);
    expect(bad.report.wires.w99!.problems).toEqual(['clubs move from left to right: its source must come before its target']);
    expect(bad.open).toBe(1);
  });

  it('puts an entry over the block it fills, and a loose one over the first table or pot', () => {
    const o = add(add(start(), 'pot', 0), 'entryClubs');
    const { vm } = blocksFlow(ctx, o);
    expect(vm.blocks.find((b) => b.key === 'b1')).toMatchObject({ band: 'entry', column: 1 });
    expect(vm.blocks.find((b) => b.key === 'b5')).toMatchObject({ band: 'entry', column: 0, title: '0 named clubs', sub: 'none yet', problem: 'no club is named yet' });
    const laid = layoutFlow(vm);
    const box = (key: string) => laid.boxes.find((b) => b.key === key)!;
    expect(box('b1').x).toBe(box('b2').x);
    expect(box('b1').y).toBeLessThan(box('b2').y);
  });

  it('names what a wire carries in football words', () => {
    const table: Block = { id: 't', type: 'table', clubs: 20, games: 2 };
    const round: Block = { id: 'k', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' };
    const final: Block = { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' };
    const groups: Block = { id: 'g', type: 'groups', groups: 4, size: 4, games: 1 };
    expect(takeWords(table, 3, 6)).toBe('3rd – 8th');
    expect(takeWords(table, 1, 1)).toBe('1st');
    expect(takeWords(round, 1, 4)).toBe('the winners');
    expect(takeWords(round, 5, 4)).toBe('the losers');
    expect(takeWords(round, 2, 1)).toBe('winner of tie 2');
    expect(takeWords(round, 4, 2)).toBe('winner of tie 4 and loser of tie 1');
    expect(takeWords(final, 1, 1)).toBe('the winner');
    expect(takeWords(final, 2, 1)).toBe('the loser');
    expect(takeWords(groups, 1, 4)).toBe('the group winners');
    expect(takeWords(groups, 1, 8)).toBe('top 2 of each group');
    expect(takeWords(groups, 5, 4)).toBe('2nd of each group');
    expect(takeWords(groups, 3, 2)).toBe('2 clubs from number 3 of the groups');
    expect(takeWords({ id: 'e', type: 'entryLeague', league: 50, clubs: 12 }, 1, 12)).toBe('12 clubs');
  });

  it('knows which column a point of the board is in, and which gap it would drop into', () => {
    const step = FLOW.width + FLOW.gapX;
    expect([0, FLOW.width, step - 1, step, 2 * step + 50, 99999].map((x) => columnUnder(x, 3))).toEqual([0, 0, 1, 1, 2, 2]);
    // Left half of a block: before it. Right half: after it.
    expect([0, FLOW.width / 2 - 40, FLOW.width / 2 + 40, step + 10, 3 * step, 99999].map((x) => insertColumnAt(x, 3))).toEqual([0, 0, 1, 1, 3, 3]);
  });

  it('is what the Builder shows for the design, with what it writes once it is finished', () => {
    const { state, working, ctx: wctx } = built([['blocks', 'UEFA/SCOT', named('Hand-built league')]]);
    const { open, rows } = builderView(wctx, state, working, 'd1');
    expect(rows[0]!.where).toBe('From blocks · Scotland');
    expect(open!.crumbs).toBe('New · European FA › Scotland · From blocks');
    expect(open!.writes.find((w) => w.file === 'compobj')).toEqual({ file: 'compobj', lines: 3 });
    expect(open!.issues.map((i) => i.code)).toEqual(['name.missing']);
  });
});

describe('wires that skip a stage', () => {
  it('dip under the blocks in their way, so they do not look like those blocks\' own wires', () => {
    // A table, semi-finals, a final; the table also sends its bottom place past both rounds to an exit.
    let o = addBlock(start(), { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' });
    o = add(o, 'knockout');
    o = connect(o, 'b2', 'sf').options;
    const { vm } = blocksFlow(ctx, { ...o, wires: [...o.wires.filter((w) => w.to !== 'b3'), { id: 'w9', from: 'b2', to: 'b3', first: 1, count: 1 }] });
    const laid = layoutFlow(vm);
    const box = (key: string) => laid.boxes.find((b) => b.key === key)!;
    const wire = (from: string, to: string) => laid.paths.find((p) => p.from === from && p.to === to)!;

    const long = wire('b2', 'b3');
    const lowestBlock = Math.max(box('sf').y + box('sf').height, box('b4').y + box('b4').height);
    // Its lowest point (the middle of the curve) is below both rounds, and the board is tall enough to show it.
    expect(long.labelY).toBeGreaterThan(lowestBlock + 10);
    expect(laid.height).toBeGreaterThanOrEqual(long.labelY + 14);
    expect(long.path).toMatch(/^M-?\d+,-?\d+ C-?\d+,-?\d+ -?\d+,-?\d+ -?\d+,-?\d+$/);
    // Neighbours are wired straight across, at the height of the blocks.
    const short = wire('b2', 'sf');
    expect(short.labelY).toBeLessThan(lowestBlock);
    // With nothing skipped the board is only as tall as its blocks.
    const plain = layoutFlow(blocksFlow(ctx, start()).vm);
    expect(plain.height).toBe(plain.stageTop + plain.stageHeight);
  });
});

describe('an entry by any fill task (ENTRY.md §5.2)', () => {
  /** What a new "From blocks" design under a confederation starts as: a pot of eight into four ties. */
  const cup = (): BlocksOptions => ({
    assetId: 9005, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
    blocks: [{ id: 'b1', type: 'pot', clubs: 8, drawn: false }, { id: 'b2', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' }],
    wires: [{ id: 'w1', from: 'b1', to: 'b2', first: 1, count: 8 }],
  });
  const WAYS = { league: 350, clubs: 18, comp: 'UEFA/ENGL/C201', nation: 111 };

  it('is on the palette under the paper\'s names, in a cup only', () => {
    const entries = BLOCK_PALETTE.filter((i) => i.swatch === 'entry');
    expect(entries.map((i) => [i.label, i.only ?? 'both'])).toEqual([
      ['Entry · from league', 'both'],
      ['Entry · pick teams', 'both'],
      ['Entry · from another competition (top N)', 'CUP'],
      ['Entry · cup winner, fallback league', 'CUP'],
      ['Entry · continental winner, fallback own league', 'CUP'],
      ['Entry · top N of league, cap per nation', 'CUP'],
      ['Entry · clubs of a nation (no league)', 'CUP'],
    ]);
    for (const item of entries.slice(2)) expect(item.about, item.kind).toContain('Goes into a pot.');
  });

  it('starts as a fill of its kind: the holder first, then another competition\'s table', () => {
    const o = cup();
    expect(makeBlock(o, 'entryClubs', WAYS)).toEqual({ id: 'b3', type: 'entryClubs', teams: [] });
    // A competition that has no holder yet reads its own table.
    const holder = makeBlock(o, 'entryTable', WAYS);
    expect(holder).toEqual({ id: 'b3', type: 'entryRule', fill: { comp: '.', places: 1 } });
    expect(makeBlock(addBlock(o, holder), 'entryTable', WAYS)).toEqual({ id: 'b4', type: 'entryRule', fill: { comp: 'UEFA/ENGL/C201', places: 1 } });
    expect(makeBlock(o, 'entryCupWinner', WAYS)).toEqual({ id: 'b3', type: 'entryRule', fill: { comp: 'UEFA/ENGL/C201', places: 1, backupLeague: 350 } });
    expect(makeBlock(o, 'entryOwnLeague', WAYS)).toEqual({ id: 'b3', type: 'entryRule', fill: { comp: 'UEFA/ENGL/C201', places: 1, backupOwnLeague: true } });
    expect(makeBlock(o, 'entryCapped', WAYS)).toEqual({ id: 'b3', type: 'entryRule', fill: { league: 350, top: 2, cap: 2 } });
    expect(makeBlock(o, 'entryNation', WAYS)).toEqual({ id: 'b3', type: 'entryRule', fill: { nation: 111, clubs: 1 } });
    // Where nothing can be read yet, the competition is left to be picked.
    expect(makeBlock(o, 'entryCupWinner', DEFAULTS)).toMatchObject({ fill: { comp: '', places: 1, backupLeague: 50 } });
    expect(makeBlock(o, 'entryNation', DEFAULTS)).toMatchObject({ fill: { nation: 0, clubs: 1 } });
  });

  it('goes into a pot and into nothing else', () => {
    const o = addBlock(cup(), makeBlock(cup(), 'entryCapped', WAYS));
    const wired = connect(o, 'b3', 'b1');
    expect(wired.why).toBeNull();
    expect(wires(wired.options)).toEqual(['b1>b2 1+8', 'b3>b1']);
    expect(connect(o, 'b3', 'b2').why).toBe('the clubs of an entry go into a league table or a pot');
    // A league table is filled from its league or with named clubs: stock has no other row into one.
    const league = addBlock(start(), { id: 'r', type: 'entryRule', fill: { league: 350, top: 2, cap: 2 } });
    expect(connect(league, 'r', 'b2')).toMatchObject({ wire: null, why: 'the clubs of this entry go into a pot: a league table is filled from its league or with named clubs' });
    expect(blocksFlow(ctx, { ...league, wires: [...league.wires, { id: 'w9', from: 'r', to: 'b2' }] }).report.wires.w9!.problems)
      .toEqual(['the clubs of this entry go into a pot: a league table is filled from its league or with named clubs']);
  });

  it('takes the places it asks for, and none when it is a fallback', () => {
    const capped: Block = { id: 'r', type: 'entryRule', fill: { league: 350, top: 4, cap: 4 } };
    const spare: Block = { ...capped, spare: true };
    expect(takeWords(capped, 1, 4)).toBe('4 clubs');
    expect(takeWords({ id: 'h', type: 'entryRule', fill: { comp: '.', places: 1 } }, 1, 1)).toBe('1 club');
    expect(takeWords(spare, 1, 0)).toBe('A fallback');
    // The pot counts what the entries bring: a fallback leaves its room as it is.
    const o = connect(addBlock({ ...cup(), wires: [] }, capped), 'r', 'b1').options;
    expect(roomIn(o, 'b1')).toBe(4);
    const withSpare = connect(addBlock(o, { ...spare, id: 's' }), 's', 'b1').options;
    expect(roomIn(withSpare, 'b1')).toBe(4);
  });
});
