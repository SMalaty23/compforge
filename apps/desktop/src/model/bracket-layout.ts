/**
 * Where every tie of a bracket sits on screen. Pure geometry, so it is tested without a
 * browser and the screen only has to draw boxes and lines at the numbers it is given.
 *
 * Two shapes:
 *  - "mirrored": the TV bracket. When the rounds halve down to one final (8, 4, 2, 1) the
 *    first half of each round goes on the left, the second on the right, the final in the
 *    middle. Lines are drawn only where advancement really sends a winner to a tie; where a
 *    draw sits between two rounds there is a "draw" marker instead of lines.
 *  - "ladder": everything else (play-offs with an eliminator, Liga MX with its play-in).
 *    Rounds run left to right and every tie sits beside the ties that feed it.
 */
import { halvesToFinal, mainRounds, type BracketRound, type BracketTie } from './bracket.ts';

/**
 * Box and gap sizes in pixels. Seven columns (Round of 16 down to the final and back out, as
 * on the design canvas) are 7 x 200 - 32 = 1,368 wide, which fits a screen 1,440 wide.
 */
export const CARD = { width: 168, height: 60, gapX: 32, gapY: 14, header: 34 } as const;

export interface Box {
  tie: number;
  /** Index into the rounds. */
  round: number;
  x: number;
  y: number;
  side: 'left' | 'right' | 'centre';
}

export interface Link {
  from: number;
  to: number;
  kind: 'winner' | 'loser';
  /** SVG path in the layout's own pixels. */
  path: string;
}

export interface ColumnHead {
  round: number;
  x: number;
  y: number;
}

export interface Marker {
  x: number;
  y: number;
  label: string;
}

export interface BracketLayout {
  mode: 'mirrored' | 'ladder';
  width: number;
  height: number;
  boxes: Box[];
  links: Link[];
  heads: ColumnHead[];
  /** "draw" between two rounds whose pairing is not fixed. */
  markers: Marker[];
}

const COL = CARD.width + CARD.gapX;
const ROW = CARD.height + CARD.gapY;

/**
 * A line with square corners: out of one box, across, into the other. `turn` is where
 * between the two boxes it turns (0.5 = half way); loser lines turn earlier so they do not
 * run on top of a winner line in the same gap.
 */
function elbow(x1: number, y1: number, x2: number, y2: number, turn = 0.5): string {
  const mid = Math.round(x1 + (x2 - x1) * turn);
  return `M${x1},${y1} H${mid} V${y2} H${x2}`;
}

/** Where a line enters a tie: the upper row for slot 1, the lower row for slot 2. */
function entryY(box: Box, slot: number | null): number {
  return Math.round(box.y + CARD.height * (slot === 2 ? 0.72 : slot === 1 ? 0.28 : 0.5));
}

function tieIndex(rounds: readonly BracketRound[]): Map<number, { tie: BracketTie; round: number }> {
  const out = new Map<number, { tie: BracketTie; round: number }>();
  rounds.forEach((r, i) => r.ties.forEach((tie) => out.set(tie.id, { tie, round: i })));
  return out;
}

// ---------------------------------------------------------------------------
// mirrored
// ---------------------------------------------------------------------------

function mirrored(rounds: readonly BracketRound[], start: number): BracketLayout {
  const main = mainRounds(rounds, start);
  const last = main.length - 1;
  const final = rounds[main[last]!]!.ties[0]!;

  // Order each round so that the two ties feeding one tie of the next round sit next to each other.
  const order: BracketTie[][] = [];
  const fixed: boolean[] = [];
  order[last] = [final];
  for (let k = last - 1; k >= 0; k--) {
    const ties = rounds[main[k]!]!.ties;
    const fed = order[k + 1]!.flatMap((next) => ties
      .filter((t) => t.winnerTo === next.id)
      .sort((a, b) => (a.winnerSlot ?? 0) - (b.winnerSlot ?? 0)));
    const complete = fed.length === ties.length && order[k + 1]!.every((next) => ties.filter((t) => t.winnerTo === next.id).length === 2);
    fixed[k] = complete;
    order[k] = complete ? fed : [...ties];
  }

  const perSide = Math.max(1, order[0]!.length / 2);
  const body = perSide * ROW;
  const boxes: Box[] = [];
  const heads: ColumnHead[] = [];
  const at = new Map<number, Box>();
  const place = (tie: BracketTie, round: number, x: number, y: number, side: Box['side']): void => {
    const box: Box = { tie: tie.id, round, x, y: Math.round(y), side };
    boxes.push(box);
    at.set(tie.id, box);
  };

  for (let k = 0; k < last; k++) {
    const ties = order[k]!;
    const half = ties.length / 2;
    const leftX = k * COL;
    const rightX = (2 * last - k) * COL;
    heads.push({ round: main[k]!, x: leftX, y: 0 }, { round: main[k]!, x: rightX, y: 0 });
    for (let j = 0; j < half; j++) {
      const y = CARD.header + (j + 0.5) * (body / half) - CARD.height / 2;
      place(ties[j]!, main[k]!, leftX, y, 'left');
      place(ties[half + j]!, main[k]!, rightX, y, 'right');
    }
  }
  const centreX = last * COL;
  const finalY = CARD.header + body / 2 - CARD.height / 2;
  heads.push({ round: main[last]!, x: centreX, y: 0 });
  place(final, main[last]!, centreX, finalY, 'centre');

  // Third-place matches sit under the final.
  let bottom = CARD.header + body;
  let extraY = finalY + CARD.height + CARD.header + 16;
  rounds.forEach((round, i) => {
    if (i < start || !round.consolation) return;
    heads.push({ round: i, x: centreX, y: extraY - CARD.header });
    for (const tie of round.ties) {
      place(tie, i, centreX, extraY, 'centre');
      extraY += ROW;
    }
    bottom = Math.max(bottom, extraY);
    extraY += CARD.header;
  });

  const links: Link[] = [];
  const markers: Marker[] = [];
  for (let k = 0; k < last; k++) {
    if (!fixed[k]) {
      const next = rounds[main[k + 1]!]!;
      const label = next.drawn ? 'draw' : 'pot';
      const y = CARD.header + body / 2;
      markers.push({ x: k * COL + CARD.width + CARD.gapX / 2, y, label });
      markers.push({ x: (2 * last - k) * COL - CARD.gapX / 2, y, label });
      continue;
    }
    for (const tie of order[k]!) {
      const from = at.get(tie.id)!;
      const to = at.get(tie.winnerTo!)!;
      const y1 = Math.round(from.y + CARD.height / 2);
      const y2 = entryY(to, tie.winnerSlot);
      // Into the final, the left half comes in from the left and the right half from the right.
      const path = from.side === 'left'
        ? elbow(from.x + CARD.width, y1, to.x, y2)
        : elbow(from.x, y1, to.x + CARD.width, y2);
      links.push({ from: tie.id, to: tie.winnerTo!, kind: 'winner', path });
    }
  }

  return {
    mode: 'mirrored',
    width: (2 * last + 1) * COL - CARD.gapX,
    height: Math.round(bottom),
    boxes,
    links,
    heads,
    markers,
  };
}

// ---------------------------------------------------------------------------
// ladder
// ---------------------------------------------------------------------------

/**
 * Rounds left to right. A tie sits in the vertical band of the ties whose winners it takes,
 * so winner lines never cross; a tie that takes nobody's winner (a drawn round) simply
 * stacks in its own column. Loser lines (a play-in's second chance, a third-place match)
 * are drawn on top, dashed.
 */
function ladder(rounds: readonly BracketRound[], start: number): BracketLayout {
  const shown = rounds.map((_, i) => i).filter((i) => i >= start);
  const column = new Map(shown.map((r, c) => [r, c]));
  const index = tieIndex(rounds);
  const visible = (id: number | null): boolean => id !== null && column.has(index.get(id)?.round ?? -1);

  const children = new Map<number, BracketTie[]>();
  for (const r of shown) {
    for (const tie of rounds[r]!.ties) {
      if (!visible(tie.winnerTo)) continue;
      const list = children.get(tie.winnerTo!) ?? [];
      list.push(tie);
      children.set(tie.winnerTo!, list);
    }
  }
  for (const list of children.values()) list.sort((a, b) => (a.winnerSlot ?? 0) - (b.winnerSlot ?? 0));

  const size = new Map<number, number>();
  const measure = (tie: BracketTie): number => {
    const kids = children.get(tie.id) ?? [];
    const rows = Math.max(1, kids.reduce((n, k) => n + measure(k), 0));
    size.set(tie.id, rows);
    return rows;
  };

  const rowOf = new Map<number, number>();
  const used = new Map<number, number>();
  const columnsOf = (tie: BracketTie, into: Set<number>): Set<number> => {
    into.add(column.get(index.get(tie.id)!.round)!);
    for (const kid of children.get(tie.id) ?? []) columnsOf(kid, into);
    return into;
  };
  const place = (tie: BracketTie, top: number): void => {
    const rows = size.get(tie.id)!;
    rowOf.set(tie.id, top + rows / 2 - 0.5);
    let offset = top;
    for (const kid of children.get(tie.id) ?? []) {
      place(kid, offset);
      offset += size.get(kid.id)!;
    }
  };

  // Roots are the ties whose winner goes nowhere on screen: the final first, then earlier rounds.
  for (const r of [...shown].reverse()) {
    for (const tie of rounds[r]!.ties) {
      if (visible(tie.winnerTo)) continue;
      const rows = measure(tie);
      const cols = columnsOf(tie, new Set());
      const top = Math.max(0, ...[...cols].map((c) => used.get(c) ?? 0));
      place(tie, top);
      for (const c of cols) used.set(c, top + rows);
    }
  }

  const tallest = Math.max(1, ...used.values());
  const linked = new Set<number>();
  for (const r of shown) {
    for (const tie of rounds[r]!.ties) {
      for (const target of [tie.winnerTo, tie.loserTo]) {
        if (!visible(target)) continue;
        linked.add(column.get(r)!);
        linked.add(column.get(index.get(target!)!.round)!);
      }
    }
  }

  const boxes: Box[] = [];
  const at = new Map<number, Box>();
  const heads: ColumnHead[] = [];
  for (const r of shown) {
    const c = column.get(r)!;
    heads.push({ round: r, x: c * COL, y: 0 });
    // A column with no lines to its neighbours (a drawn round) is centred against the tallest one.
    const shift = linked.has(c) ? 0 : (tallest - (used.get(c) ?? 0)) / 2;
    for (const tie of rounds[r]!.ties) {
      const box: Box = { tie: tie.id, round: r, x: c * COL, y: Math.round(CARD.header + (rowOf.get(tie.id)! + shift) * ROW), side: 'left' };
      boxes.push(box);
      at.set(tie.id, box);
    }
  }

  const links: Link[] = [];
  const markers: Marker[] = [];
  for (const r of shown) {
    for (const tie of rounds[r]!.ties) {
      const from = at.get(tie.id)!;
      const y1 = Math.round(from.y + CARD.height / 2);
      if (visible(tie.winnerTo)) {
        const to = at.get(tie.winnerTo!)!;
        links.push({ from: tie.id, to: to.tie, kind: 'winner', path: elbow(from.x + CARD.width, y1, to.x, entryY(to, tie.winnerSlot)) });
      }
      if (visible(tie.loserTo)) {
        const to = at.get(tie.loserTo!)!;
        const slot = index.get(to.tie)!.tie.sides.findIndex((s) => s.from.kind === 'loser' && s.from.tie === tie.id) + 1;
        links.push({ from: tie.id, to: to.tie, kind: 'loser', path: elbow(from.x + CARD.width, y1 + 8, to.x, entryY(to, slot === 0 ? null : slot), 0.28) });
      }
    }
  }
  // A "draw" marker in front of every round that is drawn, when the round before it is on screen.
  shown.forEach((r, c) => {
    if (c === 0 || !rounds[r]!.drawn) return;
    markers.push({ x: c * COL - CARD.gapX / 2, y: CARD.header + (tallest * ROW) / 2, label: 'draw' });
  });

  return {
    mode: 'ladder',
    width: shown.length * COL - CARD.gapX,
    height: Math.round(CARD.header + tallest * ROW),
    boxes,
    links,
    heads,
    markers,
  };
}

/** Lay out the rounds from `start` on. An out-of-range start is clamped. */
export function layoutBracket(rounds: readonly BracketRound[], start: number): BracketLayout {
  if (rounds.length === 0) return { mode: 'ladder', width: 0, height: 0, boxes: [], links: [], heads: [], markers: [] };
  const from = Math.min(Math.max(0, start), rounds.length - 1);
  const main = mainRounds(rounds, from);
  // A lone final is a "bracket" of one box; the mirrored shape needs at least a round before it.
  if (main.length >= 2 && halvesToFinal(rounds, from)) return mirrored(rounds, from);
  return ladder(rounds, from);
}
