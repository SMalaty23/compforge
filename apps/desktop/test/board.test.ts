/** The Structure board's view model, its layout and its inspector on the stock FC 27 data (CLAUDE.md section 7). */
import { indexes, LEVEL, nodePath } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { boardView, inspectorView, type BoardVM } from '../src/model/board.ts';
import { BOARD, cardHeight, DOTS_PER_ROW, layoutBoard } from '../src/model/board-layout.ts';
import { stockCtx } from './helpers.ts';

const ctx = stockCtx();
const board = (p: string): BoardVM => {
  const vm = boardView(ctx, p);
  if (!vm) throw new Error(`no competition at ${p}`);
  return vm;
};
const column = (vm: BoardVM, key: string) => {
  const found = vm.columns.find((c) => c.key === key);
  if (!found) throw new Error(`no column "${key}"`);
  return found;
};

describe('board', () => {
  it('Premier League: one stage, one table of 20 with a dot per place', () => {
    const vm = board('UEFA/ENGL/C13');
    expect(vm.summary).toEqual(['1 stage', '1 group', '0 lines of advancement']);
    expect(vm.columns).toHaveLength(1);
    expect(vm.columns[0]).toMatchObject({ key: 'S1', short: 'S1', name: 'League', kind: 'league', tags: ['LEAGUE'] });
    const card = vm.columns[0]!.cards[0]!;
    expect(card).toMatchObject({ key: 'S1/G1', short: 'G1', name: '', kind: 'table', slots: 20, detail: ['20 slots', '2 games a pair'], arrives: ['Premier League'], leaves: [] });
    expect(card.dots).toHaveLength(20);
    expect(card.dots[0]).toBe('champion');
    expect(card.dots.slice(17)).toEqual(['relegation', 'relegation', 'relegation']);
    expect(vm.edges).toEqual([]);
  });

  it('Championship play-offs: the stage types as written, ties with their legs, places arriving from the league', () => {
    const vm = board('UEFA/ENGL/C414');
    expect(vm.columns.map((c) => [c.key, c.name, c.tags, c.cards.length])).toEqual([
      ['S1', 'Setup Stage', ['SETUP'], 0],
      ['S2', 'Setup Stage', ['SETUP'], 0],
      ['S3', 'Eliminator Tie', ['KO1LEG', 'QUARTER'], 2],
      ['S4', 'Promotion Playoff Semi-Final', ['KO2LEGS', 'SEMI'], 2],
      ['S5', 'Promotion Playoff Final', ['KO1LEG', 'FINAL'], 1],
    ]);
    const [eliminator, semi] = [column(vm, 'S3'), column(vm, 'S4')];
    expect(eliminator.cards[0]).toMatchObject({ kind: 'tie', detail: ['2 slots', 'one leg'], arrives: ['EFL Championship (2)'] });
    expect(semi.cards.map((c) => [c.name, c.detail, c.arrives])).toEqual([
      ['3 v 6', ['2 slots', 'two legs'], ['EFL Championship']],
      ['4 v 5', ['2 slots', 'two legs'], ['EFL Championship']],
    ]);
    // One line per pair of groups: eliminator winners into the semi-finals, semi-final winners into the final.
    expect(vm.edges).toHaveLength(4);
    expect(vm.edges.every((e) => e.count === 1 && !e.drawn)).toBe(true);
  });

  it('Scottish Premiership: the split is two lines of six places each', () => {
    const vm = board('UEFA/SCOT/C50');
    expect(vm.edges.map((e) => e.count)).toEqual([6, 6]);
    expect(column(vm, 'S2').cards.map((c) => [c.name, c.kind, c.slots])).toEqual([['Championship Group', 'table', 6], ['Bottom Group', 'table', 6]]);
  });

  it('FA Cup: pots, ties and draws', () => {
    const vm = board('UEFA/ENGL/C201');
    expect(vm.summary).toEqual(['16 stages', '99 groups', '302 lines of advancement']);
    const pot = column(vm, 'S6').cards[0]!;
    expect(pot).toMatchObject({ kind: 'pot', slots: 64, arrives: ['EFL Championship', 'Premier League'] });
    // A pot draws two sides into every tie of the round after it; a tie sends one winner on.
    const fromPot = vm.edges.filter((e) => e.from === pot.id);
    expect(fromPot).toHaveLength(32);
    expect(fromPot.every((e) => e.drawn && e.count === 2)).toBe(true);
    expect(vm.edges.filter((e) => e.to === pot.id).every((e) => !e.drawn && e.count === 1)).toBe(true);
  });

  it('names a group inside a section once, and copes with a tournament that has no stages', () => {
    const mls = column(board('CCAF/UNIT/C39'), 'S4').cards[0]!;
    expect(mls.key).toBe('S4/G1/G1');
    expect(mls.name).toBe('Eastern Conference Semi-Finals');
    expect(column(board('UEFA/ENGL/C203'), 'S4').cards[0]!.name).toBe('Northern Section, Northern 1');
    const friendly = board('CCAF/C90010');
    expect(friendly.summary[0]).toBe('no stages');
    expect(friendly.columns).toHaveLength(1);
    expect(friendly.columns[0]).toMatchObject({ key: '', short: '', name: '' });
    expect(friendly.columns[0]!.cards[0]).toMatchObject({ key: 'G1', kind: 'table', slots: 8 });
  });

  it('every stock competition: every group with slots is a card once, and every line joins two cards', () => {
    const idx = indexes(ctx.model);
    let boards = 0;
    for (const node of ctx.model.nodes.values()) {
      if (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL) continue;
      const p = nodePath(ctx.model, node.id);
      const vm = board(p);
      boards++;
      const cards = vm.columns.flatMap((c) => c.cards);
      const ids = new Set(cards.map((c) => c.id));
      expect(ids.size, p).toBe(cards.length);
      for (const card of cards) {
        expect(card.slots, p).toBe(idx.standings.get(card.id)!.length);
        expect(nodePath(ctx.model, card.id), p).toBe(`${p}/${card.key}`);
      }
      // The lines add up to the advancement rows that stay inside the competition.
      const inside = [...ids].flatMap((id) => idx.advFrom.get(id) ?? []).filter((row) => ids.has(Number(row[2]))).length;
      expect(vm.edges.reduce((n, e) => n + e.count, 0), p).toBe(inside);
      for (const edge of vm.edges) expect(ids.has(edge.from) && ids.has(edge.to), p).toBe(true);
      expect(JSON.stringify(vm), p).not.toMatch(/undefined|NaN/);
    }
    expect(boards).toBe(104);
    expect(boardView(ctx, 'UEFA/ENGL')).toBeNull();
    expect(boardView(ctx, 'UEFA/NOPE')).toBeNull();
  });
});

describe('board layout', () => {
  it('puts stages left to right and centres each column against the tallest one', () => {
    const vm = board('UEFA/ENGL/C414');
    const layout = layoutBoard(vm);
    expect(layout.columns.map((c) => c.width)).toEqual([BOARD.empty, BOARD.empty, BOARD.col, BOARD.col, BOARD.col]);
    expect(layout.columns.map((c) => c.x)).toEqual([0, 168, 336, 608, 880]);
    expect(layout.width).toBe(880 + BOARD.col);
    const y = new Map(layout.cards.map((c) => [c.id, c.y + c.height / 2]));
    const [eliminator, semi, final] = [column(vm, 'S3'), column(vm, 'S4'), column(vm, 'S5')];
    // The final sits level with the middle of the two semi-finals.
    const semis = semi.cards.map((c) => y.get(c.id)!);
    expect(y.get(final.cards[0]!.id)).toBe((semis[0]! + semis[1]!) / 2);
    expect(eliminator.cards.map((c) => y.get(c.id))).toEqual(semis);
    // A straight line where two cards are level, and every line starts on the right edge of its card.
    const first = layout.edges.find((e) => e.from === eliminator.cards[0]!.id)!;
    expect(first.back).toBe(false);
    expect(first.path).toBe(`M${336 + BOARD.col},${semis[0]} C${336 + BOARD.col + 36},${semis[0]} ${608 - 36},${semis[0]} 608,${semis[0]}`);
  });

  it('gives a card room for its dots and its chips', () => {
    const base = 2 * (BOARD.border + BOARD.pad) + BOARD.title + BOARD.detail;
    expect(cardHeight({ dots: [], arrives: [], leaves: [] })).toBe(base);
    expect(cardHeight({ dots: [], arrives: ['x'], leaves: [] })).toBe(base + BOARD.extraGap + BOARD.chip);
    expect(DOTS_PER_ROW).toBe(17);
    const dots = (n: number) => Array.from({ length: n }, () => 'neutral' as const);
    expect(cardHeight({ dots: dots(17), arrives: [], leaves: [] })).toBe(base + BOARD.extraGap + BOARD.dot);
    expect(cardHeight({ dots: dots(36), arrives: [], leaves: [] })).toBe(base + BOARD.extraGap + 3 * BOARD.dot + 2 * BOARD.dotGap);
  });

  it('uses small cards, two a row, for a stage with many groups', () => {
    const vm = board('UEFA/ENGL/C201');
    const layout = layoutBoard(vm);
    const round3 = vm.columns.findIndex((c) => c.key === 'S7');
    expect(layout.columns[round3]).toMatchObject({ mini: true, width: BOARD.wide });
    const boxes = layout.cards.filter((c) => c.column === round3);
    expect(boxes).toHaveLength(32);
    expect(new Set(boxes.map((b) => b.x)).size).toBe(2);
    expect(new Set(boxes.map((b) => b.y)).size).toBe(16);
    expect(boxes.every((b) => b.mini && b.height === BOARD.miniHeight)).toBe(true);
  });

  it('every stock board: nothing overlaps, nothing is off the board, every line has a place', () => {
    for (const node of ctx.model.nodes.values()) {
      if (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL) continue;
      const p = nodePath(ctx.model, node.id);
      const vm = board(p);
      const layout = layoutBoard(vm);
      expect(layout.cards, p).toHaveLength(vm.columns.reduce((n, c) => n + c.cards.length, 0));
      expect(layout.edges, p).toHaveLength(vm.edges.length);
      for (const box of layout.cards) {
        expect(box.x >= 0 && box.y >= BOARD.head && box.x + box.width <= layout.width && box.y + box.height <= layout.height, p).toBe(true);
      }
      const sorted = [...layout.cards].sort((a, b) => a.x - b.x || a.y - b.y);
      for (let i = 1; i < sorted.length; i++) {
        const [a, b] = [sorted[i - 1]!, sorted[i]!];
        if (a.x === b.x) expect(b.y - a.y, p).toBeGreaterThanOrEqual(a.height);
      }
      for (const edge of layout.edges) {
        expect(edge.path, p).not.toMatch(/NaN|undefined/);
        expect(edge.labelX >= 0 && edge.labelX <= layout.width + BOARD.gapX && edge.labelY >= 0 && edge.labelY <= layout.height, p).toBe(true);
      }
    }
  });

  it('draws a line to an earlier stage backwards, and dashes it', () => {
    // Stock has none, so the shape is checked on a board made by hand.
    const card = (id: number) => ({ id, key: `S/G${id}`, short: `G${id}`, name: '', kind: 'tie' as const, slots: 2, detail: [], arrives: [], leaves: [], dots: [], jobs: [], why: '' });
    const col = (id: number, cards: ReturnType<typeof card>[]) => ({ id, key: `S${id}`, short: `S${id}`, name: '', kind: 'knockout' as const, tags: [], jobs: [], why: '', cards });
    const layout = layoutBoard({
      columns: [col(1, [card(10), card(11)]), col(2, [card(20)])],
      edges: [{ from: 20, to: 10, count: 1, drawn: false }, { from: 10, to: 11, count: 1, drawn: false }],
    });
    const [back, loop] = layout.edges;
    expect(back).toMatchObject({ back: true });
    expect(back!.path.startsWith(`M${BOARD.col + BOARD.gapX},`)).toBe(true);
    expect(back!.path.endsWith(` ${BOARD.col},${layout.cards[0]!.y + layout.cards[0]!.height / 2}`)).toBe(true);
    // Inside one stage: out of the right edge and back in.
    expect(loop).toMatchObject({ back: true });
    expect(loop!.path.startsWith(`M${BOARD.col},`)).toBe(true);
  });
});

describe('inspector', () => {
  it('a tie: what arrives in each slot, where the winner goes, its settings and its lines', () => {
    const vm = inspectorView(ctx, 'UEFA/ENGL/C414', 'S3/G1')!;
    expect(vm).toMatchObject({ key: 'S3/G1', level: 'group', code: 'S3 / G1', name: 'Eliminator Tie, tie 1', facts: ['2 slots'] });
    expect(vm.arrives).toEqual([
      { text: 'Slot 1: 5th of EFL Championship', key: null },
      { text: 'Slot 2: 8th of EFL Championship', key: null },
    ]);
    expect(vm.leaves).toEqual([{ text: 'Winner: 3 v 6, slot 2', key: 'S4/G1' }]);
    expect(vm.settings).toEqual([{ key: 'num_games', value: '1', refers: null }]);
    expect(vm.files.map((f) => [f.file, f.lines.length])).toEqual([['compobj', 1], ['settings', 1], ['standings', 2], ['advancement', 3]]);
    // The two lines that send the league places here belong to the league's group.
    expect(vm.files.find((f) => f.file === 'advancement')!.lines.map((l) => [l.text, l.pointsHere])).toEqual([
      ['823,5,834,1', true], ['823,8,834,2', true], ['834,1,837,2', false],
    ]);
  });

  it('says what a setting that holds an object id points at', () => {
    const championship = inspectorView(ctx, 'UEFA/SCOT/C50', 'S2/G1')!;
    expect(championship.name).toBe('Championship Group');
    expect(championship.settings.find((s) => s.key === 'advance_standingskeep')).toEqual({ key: 'advance_standingskeep', value: '1308', refers: 'First Stage' });
    expect(championship.settings.find((s) => s.key === 'info_slot_champ')).toEqual({ key: 'info_slot_champ', value: '1', refers: null });
    expect(championship.arrives[0]).toEqual({ text: 'Slot 1: 1st of First Stage', key: 'S1/G1' });
    expect(championship.leaves).toEqual([]);
  });

  it('a pot: tasks first, then advancement by slot; a long list is cut and says so', () => {
    const pot = inspectorView(ctx, 'UEFA/ENGL/C201', 'S6/G1')!;
    expect(pot.facts).toEqual(['64 slots']);
    expect(pot.arrives.slice(0, 3).map((l) => l.text)).toEqual([
      'FillFromLeagueInOrder: EFL Championship',
      'FillFromLeagueInOrder: Premier League',
      'Slot 45: Winner of Round 2, tie 1',
    ]);
    expect(pot.arrives).toHaveLength(12);
    expect(pot.moreArrives).toBe(2 + 20 - 12);
    // The stage shuffles its pot, so no line out of it is a fixed place.
    expect(pot.leaves[0]).toEqual({ text: 'Drawn: Round 3, tie 1, slot 1', key: 'S7/G1' });
    expect(pot.moreLeaves).toBe(64 - 12);
  });

  it('a stage: its own settings and lines, and its flows counted by the stage at the other end', () => {
    const stage = inspectorView(ctx, 'UEFA/ENGL/C414', 'S4')!;
    expect(stage).toMatchObject({ level: 'stage', code: 'S4', name: 'Promotion Playoff Semi-Final', facts: ['2 groups', '4 slots', '4 lines of schedule'] });
    expect(stage.arrives).toEqual([
      { text: 'EFL Championship: 2 lines', key: null },
      { text: 'Eliminator Tie: 2 lines', key: 'S3' },
    ]);
    expect(stage.leaves).toEqual([{ text: 'Promotion Playoff Final: 2 lines', key: 'S5' }]);
    expect(stage.settings.map((s) => s.key)).toContain('match_stagetype');
    expect(stage.files.find((f) => f.file === 'compobj')!.lines).toHaveLength(1);
  });

  it('is null for nothing picked, for something that is not there and for another competition\'s object', () => {
    expect(inspectorView(ctx, 'UEFA/ENGL/C414', null)).toBeNull();
    expect(inspectorView(ctx, 'UEFA/ENGL/C414', '')).toBeNull();
    expect(inspectorView(ctx, 'UEFA/ENGL/C414', 'S9/G1')).toBeNull();
    expect(inspectorView(ctx, 'UEFA/ENGL', 'C414')).toBeNull();
    expect(inspectorView(ctx, 'UEFA/NOPE', 'S1')).toBeNull();
  });
});
