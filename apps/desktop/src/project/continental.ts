/**
 * A continental exit of a board, and the way in it asks of the competition its places lead
 * into (CLAUDE.md section 7; Samer, 7 Dec 2026: "Exit adds the way in").
 *
 * The exit writes nothing in its own competition. What brings its clubs into the other one is
 * a row of that competition's "Who enters": the league's next clubs with a cap for its country
 * (ENTRY.md §2.7), or the winner of the final with a league to fall back on (ENTRY.md §2.5).
 * Which row that is, is the engine's word (`continentalWays`). This module finds the
 * competitions of the project an exit can lead into, says whether one has the row, and puts it
 * there. Nothing is put into another design unless Samer presses the button: that part is
 * Claude's, as are the rules about where a new row goes.
 */
import type { FillSpec } from '@compforge/engine';
import { partsOf, pathsOf, updateDesign, wayInList, withWayInList, type Design, type ProjectState } from './design.ts';

/** A competition of the project that a continental exit can lead into. */
export interface ContinentalTarget {
  /** The design it is a competition of, and which one (a pair of cups makes two). */
  design: string;
  part: number;
  /** Where it sits: `CAF/C9010`. */
  path: string;
  /** Its local name; '' while it has none. */
  name: string;
  /** How it keeps its ways in: a list a row can be added to, or the entry blocks of its own board. */
  ways: 'list' | 'board';
}

/** A competition under a nation is a domestic one: a nation's path is its confederation's and its own code. */
const underNation = (parent: string): boolean => parent.includes('/');

/**
 * The competitions of the project a continental exit can lead into: every competition that sits
 * under a confederation or under the root, is another design's than `self`, and takes its clubs
 * by ways in that can be changed. A league phase, a group cup and each cup of a pair keep a
 * list; a cup put together from blocks has entry blocks.
 */
export function continentalTargets(state: ProjectState, self: string): ContinentalTarget[] {
  const out: ContinentalTarget[] = [];
  for (const design of state.designs) {
    if (design.id === self || underNation(design.parent)) continue;
    const board = design.kind === 'blocks' && design.options.compType === 'CUP';
    let parts: ReturnType<typeof partsOf>;
    let paths: string[];
    try {
      parts = partsOf(design);
      paths = pathsOf(design);
    } catch {
      // A design that is not in the shape its kind expects leads nowhere; the Builder says what is wrong with it.
      continue;
    }
    parts.forEach((part, i) => {
      if (!board && wayInList(design, i) === null) return;
      out.push({ design: design.id, part: i, path: paths[i]!, name: part.name, ways: board ? 'board' : 'list' });
    });
  }
  return out;
}

/** The competition of the project at a path, when a continental exit can lead into it. */
export function continentalTarget(state: ProjectState, self: string, into: string | undefined): ContinentalTarget | null {
  if (into === undefined || into === '') return null;
  return continentalTargets(state, self).find((t) => t.path === into) ?? null;
}

const isCapped = (fill: FillSpec): fill is Extract<FillSpec, { top: number }> => 'top' in fill;
const isTable = (fill: FillSpec): fill is Extract<FillSpec, { comp: string }> => 'comp' in fill;
const isWholeLeague = (fill: FillSpec): boolean => 'league' in fill && !('top' in fill);

/** Whether a competition's ways in hold the row an exit asks for. */
export type WayInState =
  /** It is there: the list brings what the exit says. */
  | { kind: 'there'; index: number }
  | { kind: 'missing' }
  /** One row of its kind is there and says something else: another number of clubs, another league to fall back on. */
  | { kind: 'differs'; index: number; has: FillSpec }
  /** Several rows of its kind are there, and together they say something else. Which of them to change is not the exit's to say. */
  | { kind: 'several'; rows: number };

/**
 * Whether `fills` hold the row `want`.
 *
 * A row with a cap is looked for by its league: the rows for that league bring what the exit
 * says when together they ask for as many clubs. A row that reads a final table is looked for
 * by its competition: it is there when a row takes that competition's first place and falls
 * back on the same league.
 */
export function wayInState(fills: readonly FillSpec[], want: FillSpec): WayInState {
  if (isCapped(want)) {
    const rows = fills.map((fill, index) => ({ fill, index })).filter((r) => isCapped(r.fill) && r.fill.league === want.league);
    if (rows.length === 0) return { kind: 'missing' };
    if (rows.reduce((n, r) => n + (r.fill as Extract<FillSpec, { top: number }>).top, 0) === want.top) return { kind: 'there', index: rows[0]!.index };
    return rows.length === 1 ? { kind: 'differs', index: rows[0]!.index, has: rows[0]!.fill } : { kind: 'several', rows: rows.length };
  }
  if (isTable(want)) {
    const rows = fills.map((fill, index) => ({ fill, index })).filter((r) => isTable(r.fill) && r.fill.comp === want.comp);
    if (rows.length === 0) return { kind: 'missing' };
    const same = rows.find((r) => {
      const fill = r.fill as Extract<FillSpec, { comp: string }>;
      return fill.places === want.places && fill.backupLeague === want.backupLeague && (fill.backupOwnLeague === true) === (want.backupOwnLeague === true);
    });
    if (same) return { kind: 'there', index: same.index };
    return rows.length === 1 ? { kind: 'differs', index: rows[0]!.index, has: rows[0]!.fill } : { kind: 'several', rows: rows.length };
  }
  return { kind: 'missing' };
}

/**
 * Where a new row goes in a list of ways in. Every row but named teams takes the next free
 * places, in order, so a row at the end of a full list brings nobody. A new row therefore goes
 * in front of the first row that brings a whole league, which takes whatever is left. A row
 * with a cap also goes in front of the first row that falls back on its league: the cap counts
 * every club of the country that is in, so a cup winner that came in first would take one of
 * the league's places.
 */
function placeOf(fills: readonly FillSpec[], want: FillSpec): number {
  const whole = fills.findIndex(isWholeLeague);
  const fallsBack = isCapped(want) ? fills.findIndex((f) => isTable(f) && f.backupLeague === want.league) : -1;
  const before = [whole, fallsBack].filter((i) => i !== -1);
  return before.length > 0 ? Math.min(...before) : fills.length;
}

/**
 * `fills` with the row `want` in them: added where there is none, and one row that says
 * something else changed to it. A row with a cap that is changed keeps a cap Samer gave it by
 * hand, as long as that is not below the number of clubs. Lists that hold the row already, or
 * several rows of its kind, are left as they are.
 */
export function withWayIn(fills: readonly FillSpec[], want: FillSpec): FillSpec[] {
  const state = wayInState(fills, want);
  if (state.kind === 'missing') {
    const at = placeOf(fills, want);
    return [...fills.slice(0, at), want, ...fills.slice(at)];
  }
  if (state.kind !== 'differs') return [...fills];
  const has = state.has;
  const next: FillSpec = isCapped(want) && isCapped(has) && has.cap !== has.top ? { ...want, cap: Math.max(has.cap, want.top) } : want;
  return fills.map((fill, i) => (i === state.index ? next : fill));
}

/** The project with the row `want` among the ways in of the competition an exit leads into. A board's ways in are not a list: it is left as it is. */
export function addWayIn(state: ProjectState, target: ContinentalTarget, want: FillSpec): ProjectState {
  return updateDesign(state, target.design, (design: Design) => {
    const fills = wayInList(design, target.part);
    return fills === null ? design : withWayInList(design, target.part, withWayIn(fills, want));
  });
}
