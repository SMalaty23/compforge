/**
 * Where the club in every place comes from, and who can meet whom (SMART.md §1, Samer's
 * paper: "a 'who can meet whom' matrix (confederations, same-group protection). The simplifier
 * needs that matrix to prove nothing changed").
 *
 * The flow is read from advancement.txt and the fill tasks the way the dry run reads them
 * (simulate/season.ts), with names in place of clubs: a place is "the 3rd club drawn out of
 * that pot", "the winner of that tie", "2nd of that table". A pot that hands its clubs on as
 * they were seated is looked through, because it changes nothing about who is where. So two
 * models have the same flow exactly when the dry run would seat the same club in every place
 * of every group they share, whatever the draws and the results are.
 *
 * It is the dry run's reading of the files, not a test in the game.
 */
import { compOf, indexes, nodePath, slotCount, type CompNode, type Model, type Row } from '../model.ts';
import { LEVEL, TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { isEntryRow } from '../entry.ts';
import { groupKind, isInvited, keptApart, potOrder, stageOfGroup, type GroupKind } from '../simulate/structure.ts';

export interface Origin {
  /**
   * `entry`: seated by a fill task when the season starts. `draw`: drawn out of a pot.
   * `rank`: a place of a pot that puts its clubs in order. `shuffle`: a place of a pot its
   * stage shuffles. `table`: a place of a table. `tie`: 1 the winner, 2 the loser. `game`: the
   * game itself picks who plays. `empty`: nothing brings a club. `clash`: more than one thing
   * gives the place away. `unknown`: a place the group does not have, or a group nobody can read.
   */
  kind: 'entry' | 'draw' | 'rank' | 'shuffle' | 'table' | 'tie' | 'game' | 'empty' | 'clash' | 'unknown';
  /** The group the club comes out of; for `entry`, `game`, `empty` and `clash` the group it is seated in. */
  group: number;
  /** A place of that group. For a draw: which of the pot's draw rows it is, in the order of the file, from 1. */
  at: number;
  /** For a clash: everything that gives the place away. */
  origins?: Origin[];
}

export interface Flow {
  /** Where the club that starts in a place of a group comes from. */
  slot(group: number, slot: number): Origin;
  /** Where the club that ends in a place of a group comes from. */
  place(group: number, place: number): Origin;
  /** Every place of a group, from the first. */
  slots(group: number): Origin[];
  /** The groups whose fill tasks can have seated a club that reaches this place. */
  reach(origin: Origin): number[];
}

export function flowOf(model: Model): Flow {
  const idx = indexes(model);
  const slotMemo = new Map<string, Origin | null>();
  const drawNth = new Map<Row, number>();
  const kinds = new Map<number, GroupKind | 'none'>();

  const kindOf = (id: number): GroupKind | 'none' => {
    let kind = kinds.get(id);
    if (kind === undefined) {
      const node = model.nodes.get(id);
      kind = node && node.level === LEVEL.GROUP ? groupKind(model, node) : 'none';
      kinds.set(id, kind);
    }
    return kind;
  };

  /** Which of its pot's draw rows a row is: the dry run hands the drawn clubs out in file order. */
  const nthOf = (row: Row): number => {
    if (!drawNth.has(row)) {
      let k = 0;
      for (const r of idx.advFrom.get(toInt(row[0])) ?? []) if (toInt(r[1]) === 0) drawNth.set(r, ++k);
    }
    return drawNth.get(row) ?? 0;
  };

  const place = (group: number, at: number): Origin => {
    const kind = kindOf(group);
    if (kind === 'table') return { kind: 'table', group, at };
    if (kind === 'tie') return { kind: 'tie', group, at };
    if (kind !== 'pot') return { kind: 'unknown', group, at };
    const order = potOrder(model, model.nodes.get(group)!);
    if (order === 'ranked') return { kind: 'rank', group, at };
    if (order === 'drawn') return { kind: 'shuffle', group, at };
    // Seated: the club in place n is the club that was put in place n.
    if (!(at >= 1 && at <= slotCount(model, group))) return { kind: 'unknown', group, at };
    return slot(group, at);
  };

  const ofRow = (row: Row): Origin =>
    toInt(row[1]) === 0 ? { kind: 'draw', group: toInt(row[0]), at: nthOf(row) } : place(toInt(row[0]), toInt(row[1]));

  const slot = (group: number, at: number): Origin => {
    const key = `${group}:${at}`;
    const known = slotMemo.get(key);
    if (known) return known;
    // A pot that takes its own place back, through other pots: nobody can say who is there.
    if (known === null) return { kind: 'unknown', group, at };
    slotMemo.set(key, null);
    const rows = (idx.advTo.get(group) ?? []).filter((row) => toInt(row[3]) === at);
    const fills = (idx.tasksTarget.get(group) ?? []).filter(isEntryRow);
    const named = fills.some((row) => row[TASK_COL.action] === 'FillWithTeam' && toInt(row[TASK_COL.p1]) === at);
    const origins = rows.map(ofRow);
    if (named) origins.unshift({ kind: 'entry', group, at });
    let out: Origin;
    if (origins.length === 1) {
      out = origins[0]!;
    } else if (origins.length > 1) {
      out = { kind: 'clash', group, at, origins };
    } else if (fills.length > 0) {
      out = { kind: 'entry', group, at };
    } else {
      const comp = compOf(model, group);
      out = { kind: comp && isInvited(model, comp) ? 'game' : 'empty', group, at };
    }
    slotMemo.set(key, out);
    return out;
  };

  const slots = (group: number): Origin[] => Array.from({ length: slotCount(model, group) }, (_, i) => slot(group, i + 1));

  // Which entry groups a club in a place can have come from.
  const reachGroup = new Map<string, Set<number>>();
  const reachOrigin = (origin: Origin, trail: Set<string>): Set<number> => {
    switch (origin.kind) {
      case 'entry': return new Set([origin.group]);
      case 'game': case 'empty': case 'unknown': return new Set();
      case 'clash': {
        const out = new Set<number>();
        for (const o of origin.origins ?? []) for (const g of reachOrigin(o, trail)) out.add(g);
        return out;
      }
      default: return reachOf(origin.group, origin.kind === 'draw', trail);
    }
  };
  /** Everybody who can be in a group; for a draw out of a pot that hands on as seated, only the places that do not leave by place. */
  const reachOf = (group: number, drawn: boolean, trail: Set<string>): Set<number> => {
    const key = `${group}:${drawn ? 'd' : 'a'}`;
    const known = reachGroup.get(key);
    if (known) return known;
    if (trail.has(key)) return new Set();
    trail.add(key);
    const out = new Set<number>();
    const node = model.nodes.get(group);
    const seated = drawn && node !== undefined && kindOf(group) === 'pot' && potOrder(model, node) === 'seated';
    const byPlace = new Set((idx.advFrom.get(group) ?? []).map((row) => toInt(row[1])).filter((p) => p >= 1));
    slots(group).forEach((origin, i) => {
      if (seated && byPlace.has(i + 1)) return;
      for (const g of reachOrigin(origin, trail)) out.add(g);
    });
    trail.delete(key);
    reachGroup.set(key, out);
    return out;
  };

  return {
    slot,
    place,
    slots,
    reach: (origin) => [...reachOrigin(origin, new Set())].sort((a, b) => a - b),
  };
}

/** An origin as text that stays the same when the objects are renumbered: `draw C1991/S2/G1#3`. */
export function originKey(model: Model, origin: Origin): string {
  const base = `${origin.kind} ${nodePath(model, origin.group)}#${origin.at}`;
  return origin.kind === 'clash' ? `${base} (${(origin.origins ?? []).map((o) => originKey(model, o)).sort().join(' | ')})` : base;
}

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
};

/** An origin in words, with placeholders for `renderText`: `drawn out of {obj:9}`. */
export function describeOrigin(origin: Origin): string {
  const g = `{obj:${origin.group}}`;
  switch (origin.kind) {
    case 'entry': return `seated in ${g} when the season starts`;
    case 'draw': return `drawn out of ${g}`;
    case 'rank': return `${ordinal(origin.at)} of ${g} once it is put in order`;
    case 'shuffle': return `${ordinal(origin.at)} of ${g} after it is shuffled`;
    case 'table': return `${ordinal(origin.at)} of ${g}`;
    case 'tie': return `the ${origin.at === 1 ? 'winner' : 'loser'} of ${g}`;
    case 'game': return 'picked by the game';
    case 'empty': return 'nobody: nothing fills the place';
    case 'clash': return `given away ${(origin.origins ?? []).length} times: ${(origin.origins ?? []).map(describeOrigin).join('; ')}`;
    default: return `place ${origin.at} of ${g}, which nobody can read`;
  }
}

// ---------------------------------------------------------------------------
// who can meet whom
// ---------------------------------------------------------------------------

export interface MeetStage {
  /** A stage games are played in. */
  stage: number;
  /**
   * `meets[i][j]`: the files allow a club out of pool i and a club out of pool j in one group
   * of this stage. `false` means never. `meets[i][i]` is about two clubs of one pool.
   */
  meets: boolean[][];
  /** The stage whose groups two clubs of one tie here may not share (`advance_maxteamsgroup`), or null. */
  apart: number | null;
}

export interface MeetMatrix {
  /** The entry pools: every group a fill task seats clubs in that a club of this competition can come out of, in tree order. */
  pools: number[];
  /** The played stages of the competition, in order. */
  stages: MeetStage[];
}

/** The played groups of a competition by stage, in tree order; a pre-season tournament counts as its own stage. */
function playedGroups(model: Model, comp: CompNode): { stage: number; groups: CompNode[] }[] {
  const out = new Map<number, CompNode[]>();
  const walk = (id: number, depth: number): void => {
    const node = model.nodes.get(id);
    if (!node || depth > 12) return;
    if (node.level === LEVEL.GROUP && slotCount(model, node.id) > 0) {
      const kind = groupKind(model, node);
      if (kind === 'table' || kind === 'tie') {
        const stage = stageOfGroup(model, node.id)?.id ?? comp.id;
        out.set(stage, [...(out.get(stage) ?? []), node]);
      }
    }
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(comp.id, 0);
  return [...out.entries()].map(([stage, groups]) => ({ stage, groups }));
}

/** Who can meet whom in every played stage of a competition, pool against pool. */
export function meetMatrix(model: Model, compId: number, flow: Flow = flowOf(model)): MeetMatrix {
  const comp = model.nodes.get(compId);
  if (!comp) return { pools: [], stages: [] };
  const played = playedGroups(model, comp);
  const reaches = new Map<number, number[][]>();
  const pools = new Set<number>();
  for (const { groups } of played) {
    for (const group of groups) {
      const perSlot = flow.slots(group.id).map((origin) => flow.reach(origin));
      reaches.set(group.id, perSlot);
      for (const slot of perSlot) for (const pool of slot) pools.add(pool);
    }
  }
  // Tree order: the order the objects have in the file.
  const order = [...pools].sort((a, b) => a - b);
  const at = new Map(order.map((pool, i) => [pool, i]));
  const stages: MeetStage[] = played.map(({ stage, groups }) => {
    const meets = order.map(() => order.map(() => false));
    let apart: number | null = null;
    for (const group of groups) {
      if (groupKind(model, group) === 'tie') apart ??= keptApart(model, group);
      const perSlot = reaches.get(group.id)!;
      for (let s = 0; s < perSlot.length; s++) {
        for (let t = 0; t < perSlot.length; t++) {
          if (s === t) continue;
          for (const p of perSlot[s]!) for (const q of perSlot[t]!) meets[at.get(p)!]![at.get(q)!] = true;
        }
      }
    }
    return { stage, meets, apart };
  });
  return { pools: order, stages };
}

/** The matrix as text that stays the same when the objects are renumbered, for comparing two models. */
export function matrixKey(model: Model, matrix: MeetMatrix): string {
  const path = (id: number): string => nodePath(model, id);
  return JSON.stringify({
    pools: matrix.pools.map(path),
    stages: matrix.stages.map((s) => ({ stage: path(s.stage), apart: s.apart === null ? null : path(s.apart), meets: s.meets.map((row) => row.map((v) => (v ? 1 : 0)).join('')) })),
  });
}
