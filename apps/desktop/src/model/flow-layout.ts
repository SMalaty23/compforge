/**
 * Where the Builder's blocks sit. Pure geometry from the flow model, like the bracket and
 * the Structure board: the screen draws boxes and curves at the numbers it is given, and
 * because a block keeps its key from one rebuild to the next, the stylesheet can slide it
 * to its new place instead of redrawing the board.
 *
 * Three bands: entries above the stage they feed, the stages left to right, the exits in
 * one column on the right.
 */
import type { FlowBlock, FlowVM } from './flow.ts';

/** Sizes in pixels. The stylesheet uses the same numbers for a block's inner lines. */
export const FLOW = {
  width: 212,
  gapX: 64,
  gapY: 12,
  /** Space between the entries and the stages, where the wires come down. */
  entryGap: 36,
  border: 1,
  header: 26,
  pad: 10,
  title: 20,
  sub: 18,
  dot: 10,
  dotGap: 3,
  dotsTop: 6,
} as const;

/** A board is never drawn smaller than this: below it the block titles stop being readable. */
export const FLOW_MIN_SCALE = 0.5;

/**
 * How much to shrink a board of `width` pixels so that it fits into `room` pixels. 1 when it
 * fits as it is or when the room is not known (before the first measurement, and in tests).
 */
export function fitScale(width: number, room: number | null): number {
  if (room === null || room <= 0 || width <= room) return 1;
  return Math.max(FLOW_MIN_SCALE, Math.floor((room / width) * 100) / 100);
}

export const FLOW_DOTS_PER_ROW = Math.floor((FLOW.width - 2 * (FLOW.pad + FLOW.border) + FLOW.dotGap) / (FLOW.dot + FLOW.dotGap));

export interface FlowBox {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlowPath {
  from: string;
  to: string;
  /** SVG path in the board's own pixels. */
  path: string;
  labelX: number;
  labelY: number;
}

export interface FlowLayout {
  width: number;
  height: number;
  boxes: FlowBox[];
  paths: FlowPath[];
}

export function blockHeight(block: Pick<FlowBlock, 'dots'>): number {
  let height = 2 * FLOW.border + FLOW.header + 2 * FLOW.pad + FLOW.title + FLOW.sub;
  if (block.dots.length > 0) {
    const rows = Math.ceil(block.dots.length / FLOW_DOTS_PER_ROW);
    height += FLOW.dotsTop + rows * (FLOW.dot + FLOW.dotGap) - FLOW.dotGap;
  }
  return height;
}

export function layoutFlow(vm: FlowVM): FlowLayout {
  const stack = (list: readonly FlowBlock[]): number => list.reduce((n, b) => n + blockHeight(b) + FLOW.gapY, 0) - (list.length > 0 ? FLOW.gapY : 0);
  const byColumn = (band: FlowBlock['band']): Map<number, FlowBlock[]> => {
    const out = new Map<number, FlowBlock[]>();
    for (const b of vm.blocks) if (b.band === band) out.set(b.column, [...(out.get(b.column) ?? []), b]);
    return out;
  };
  const entries = byColumn('entry');
  const stages = byColumn('stage');
  const exits = byColumn('exit');

  const entryHeight = Math.max(0, ...[...entries.values()].map(stack));
  const stageTop = entryHeight > 0 ? entryHeight + FLOW.entryGap : 0;
  const bandHeight = Math.max(0, ...[...stages.values()].map(stack), ...[...exits.values()].map(stack));
  const columnX = (column: number): number => column * (FLOW.width + FLOW.gapX);

  const boxes: FlowBox[] = [];
  const at = new Map<string, FlowBox>();
  const place = (list: readonly FlowBlock[], top: number): void => {
    let y = top;
    for (const b of list) {
      const box: FlowBox = { key: b.key, x: columnX(b.column), y: Math.round(y), width: FLOW.width, height: blockHeight(b) };
      boxes.push(box);
      at.set(b.key, box);
      y += box.height + FLOW.gapY;
    }
  };
  // Entries sit right above the stage band; stages and exits are centred in it.
  for (const list of entries.values()) place(list, entryHeight - stack(list));
  for (const list of [...stages.values(), ...exits.values()]) place(list, stageTop + (bandHeight - stack(list)) / 2);

  const bandOf = new Map(vm.blocks.map((b) => [b.key, b.band]));
  const entryRank = new Map<string, [index: number, of: number]>();
  for (const list of entries.values()) list.forEach((b, i) => entryRank.set(b.key, [i, list.length]));

  const paths: FlowPath[] = [];
  for (const wire of vm.wires) {
    const from = at.get(wire.from);
    const to = at.get(wire.to);
    if (!from || !to) continue;
    let points: [number, number, number, number, number, number, number, number];
    if (bandOf.get(wire.from) === 'entry') {
      // Down from the entry into the top of the block it fills. Entries of one column come down side by side.
      const [index, of] = entryRank.get(wire.from) ?? [0, 1];
      const x = Math.round(from.x + (from.width * (index + 1)) / (of + 1));
      const y1 = from.y + from.height;
      const bend = Math.max(12, Math.round((to.y - y1) / 2));
      const x2 = to.x === from.x ? x : Math.round(to.x + to.width / 2);
      points = [x, y1, x, y1 + bend, x2, to.y - bend, x2, to.y];
    } else {
      const y1 = Math.round(from.y + from.height / 2);
      const y2 = Math.round(to.y + to.height / 2);
      const right = from.x + from.width;
      if (to.x > from.x) {
        const bend = Math.max(28, Math.round((to.x - right) / 2));
        points = [right, y1, right + bend, y1, to.x - bend, y2, to.x, y2];
      } else if (to.x < from.x) {
        const target = to.x + to.width;
        const bend = Math.max(28, Math.round((from.x - target) / 2));
        points = [from.x, y1, from.x - bend, y1, target + bend, y2, target, y2];
      } else {
        // Two blocks of one stage: around the right-hand side.
        const out = right + FLOW.gapX / 2;
        points = [right, y1, out, y1, out, y2, to.x + to.width, y2];
      }
    }
    const [x0, y0, xa, ya, xb, yb, x3, y3] = points;
    paths.push({
      from: wire.from,
      to: wire.to,
      path: `M${x0},${y0} C${xa},${ya} ${xb},${yb} ${x3},${y3}`,
      labelX: Math.round((x0 + 3 * xa + 3 * xb + x3) / 8),
      labelY: Math.round((y0 + 3 * ya + 3 * yb + y3) / 8),
    });
  }

  const columns = Math.max(vm.columns + (exits.size > 0 ? 1 : 0), 1);
  return {
    width: columns * (FLOW.width + FLOW.gapX) - FLOW.gapX,
    height: Math.round(stageTop + bandHeight),
    boxes,
    paths,
  };
}
