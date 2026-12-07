/**
 * Where everything on the Structure board sits. Pure geometry from the view model, so the
 * lines between cards are exact without measuring the page, and the layout can be tested.
 *
 * Stages are columns, left to right. A column's cards are stacked and centred against the
 * tallest column, which makes the lines fan in and out like a flow instead of all leaning
 * one way. A stage with many groups (a cup round of 32 ties) uses small cards, two a row.
 */
import type { BoardCard, BoardVM } from './board.ts';

/** Sizes in pixels. The stylesheet uses the same numbers for the card's inner lines. */
export const BOARD = {
  /** Column width, the width of a column of small cards, and of a stage that has no groups at all. */
  col: 208,
  wide: 288,
  empty: 104,
  gapX: 64,
  /** Room above the cards for the stage's name, its tags and its jobs. */
  head: 84,
  /** Card: border, padding, the name line, the detail line, the gap between two cards. */
  border: 1,
  pad: 9,
  title: 20,
  detail: 16,
  gapY: 10,
  /** A row of zone dots, and the line of chips. */
  dot: 8,
  dotGap: 3,
  extraGap: 6,
  chip: 18,
  /** Small cards: used when a stage has at least `miniFrom` groups. */
  miniFrom: 9,
  miniHeight: 30,
  miniGapX: 8,
  miniGapY: 6,
} as const;

/** How many zone dots fit on one row of a card. */
export const DOTS_PER_ROW = Math.floor((BOARD.col - 2 * (BOARD.pad + BOARD.border) + BOARD.dotGap) / (BOARD.dot + BOARD.dotGap));

export interface CardBox {
  id: number;
  /** Index into the board's columns. */
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
  mini: boolean;
}

export interface ColumnBox {
  x: number;
  width: number;
  mini: boolean;
}

export interface EdgePath {
  from: number;
  to: number;
  /** SVG path in the board's own pixels. */
  path: string;
  /** The target is in the same column or an earlier one. */
  back: boolean;
  /** Middle of the line, for its "x8" label. */
  labelX: number;
  labelY: number;
}

export interface BoardLayout {
  width: number;
  height: number;
  columns: ColumnBox[];
  cards: CardBox[];
  edges: EdgePath[];
}

/** The height of a full card: two lines of text, then dots and chips when it has them. */
export function cardHeight(card: Pick<BoardCard, 'dots' | 'arrives' | 'leaves'> & { jobs?: readonly unknown[] }): number {
  let height = 2 * (BOARD.border + BOARD.pad) + BOARD.title + BOARD.detail;
  // The line of job chips (SMART.md §1).
  if ((card.jobs?.length ?? 0) > 0) height += BOARD.extraGap + BOARD.chip;
  if (card.dots.length > 0) {
    const rows = Math.ceil(card.dots.length / DOTS_PER_ROW);
    height += BOARD.extraGap + rows * (BOARD.dot + BOARD.dotGap) - BOARD.dotGap;
  }
  if (card.arrives.length > 0 || card.leaves.length > 0) height += BOARD.extraGap + BOARD.chip;
  return height;
}

export function layoutBoard(vm: Pick<BoardVM, 'columns' | 'edges'>): BoardLayout {
  const columns: ColumnBox[] = [];
  const stacks: { boxes: CardBox[]; height: number }[] = [];
  let x = 0;
  vm.columns.forEach((column, index) => {
    const mini = column.cards.length >= BOARD.miniFrom;
    const width = column.cards.length === 0 ? BOARD.empty : mini ? BOARD.wide : BOARD.col;
    columns.push({ x, width, mini });
    const boxes: CardBox[] = [];
    let y = 0;
    if (mini) {
      const cardWidth = (width - BOARD.miniGapX) / 2;
      column.cards.forEach((card, i) => {
        const row = Math.floor(i / 2);
        boxes.push({
          id: card.id, column: index, mini: true,
          x: x + (i % 2) * (cardWidth + BOARD.miniGapX),
          y: row * (BOARD.miniHeight + BOARD.miniGapY),
          width: cardWidth, height: BOARD.miniHeight,
        });
      });
      const rows = Math.ceil(column.cards.length / 2);
      y = rows * (BOARD.miniHeight + BOARD.miniGapY) - BOARD.miniGapY;
    } else {
      for (const card of column.cards) {
        const height = cardHeight(card);
        boxes.push({ id: card.id, column: index, mini: false, x, y, width, height });
        y += height + BOARD.gapY;
      }
      y = Math.max(0, y - BOARD.gapY);
    }
    stacks.push({ boxes, height: y });
    x += width + BOARD.gapX;
  });

  const tallest = Math.max(0, ...stacks.map((s) => s.height));
  const cards: CardBox[] = [];
  for (const stack of stacks) {
    const shift = BOARD.head + Math.round((tallest - stack.height) / 2);
    for (const box of stack.boxes) cards.push({ ...box, y: box.y + shift });
  }

  const at = new Map(cards.map((c) => [c.id, c]));
  const fanOut = new Map<number, number>();
  const fanIn = new Map<number, number>();
  for (const edge of vm.edges) {
    fanOut.set(edge.from, (fanOut.get(edge.from) ?? 0) + 1);
    fanIn.set(edge.to, (fanIn.get(edge.to) ?? 0) + 1);
  }

  const edges: EdgePath[] = [];
  for (const edge of vm.edges) {
    const from = at.get(edge.from);
    const to = at.get(edge.to);
    if (!from || !to) continue;
    const y1 = Math.round(from.y + from.height / 2);
    const y2 = Math.round(to.y + to.height / 2);
    const right = from.x + from.width;
    // The four points of the curve: out of one card, into the other.
    let points: [number, number, number, number, number, number, number, number];
    if (to.column > from.column) {
      // Out of the right edge, into the left edge of a later column.
      const bend = Math.max(36, Math.round((to.x - right) / 2));
      points = [right, y1, right + bend, y1, to.x - bend, y2, to.x, y2];
    } else if (to.column < from.column) {
      // Back to an earlier stage: out of the left edge, into the right edge.
      const target = to.x + to.width;
      const bend = Math.max(36, Math.round((from.x - target) / 2));
      points = [from.x, y1, from.x - bend, y1, target + bend, y2, target, y2];
    } else {
      // Inside one stage: a loop around the right-hand side.
      const target = to.x + to.width;
      const out = Math.max(right, target) + BOARD.gapX / 2;
      points = [right, y1, out, y1, out, y2, target, y2];
    }
    const [x0, y0, xa, ya, xb, yb, x3, y3] = points;
    // The label sits where the lines are apart: near the many ends of a fan, in the middle otherwise.
    const out = fanOut.get(edge.from) ?? 1;
    const into = fanIn.get(edge.to) ?? 1;
    const t = out > into ? 0.82 : into > out ? 0.18 : 0.5;
    const u = 1 - t;
    edges.push({
      from: edge.from,
      to: edge.to,
      back: to.column <= from.column,
      path: `M${x0},${y0} C${xa},${ya} ${xb},${yb} ${x3},${y3}`,
      labelX: Math.round(u * u * u * x0 + 3 * u * u * t * xa + 3 * u * t * t * xb + t * t * t * x3),
      labelY: Math.round(u * u * u * y0 + 3 * u * u * t * ya + 3 * u * t * t * yb + t * t * t * y3),
    });
  }

  return {
    width: Math.max(0, x - BOARD.gapX),
    height: BOARD.head + tallest,
    columns,
    cards,
    edges,
  };
}
