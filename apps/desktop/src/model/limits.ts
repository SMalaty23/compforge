/**
 * FC 27's compdata limits as meters on a screen (the engine's limits.ts): the game budget on
 * the Import screen and the Export panel both show them.
 *
 * Samer, 9 Dec 2026: a meter turns amber with less than a tenth left, and nothing else is said
 * until a limit is passed. A passed limit is never held: the export raises it in a
 * LIVE_EDITOR_LIMITS.json of its own, and the game then needs Live Editor.
 */
import { limitUses, type GameLimit, type LimitReading, type Limits, type LimitUse, type Model } from '@compforge/engine';

/**
 * How a limit stands. `room`: more than a tenth left. `close`: less than that. `over`: passed,
 * and raised by an export. `untouched`: activeteams.txt, which CompForge passes through as it
 * is. `uncounted`: nobody knows what the game counts.
 */
export type LimitState = 'room' | 'close' | 'over' | 'untouched' | 'uncounted';

export interface LimitMeter {
  limit: GameLimit;
  /** Live Editor's name: MAX_FCEDATA_STANDINGS. */
  key: string;
  label: string;
  about: string;
  reading: LimitReading;
  /** What the game would hold with the project in it, or null when nothing is counted for it. */
  count: number | null;
  /** What the project adds to it: fewer than nothing where it takes more out than it puts in. */
  yours: number;
  /** FC 27's own number, or null while limits.json does not know it. */
  own: number | null;
  state: LimitState;
  /** What an export raises it to in LIVE_EDITOR_LIMITS.json, when it is passed. */
  raiseTo: number | null;
}

/** A limit against a model as a meter. `yours` is what the project adds to its count. */
export function meterOf(use: LimitUse, yours = 0): LimitMeter {
  const untouched = use.info.count.kind === 'rows' && use.info.count.file === 'activeteams';
  const state: LimitState = use.count === null ? 'uncounted' : use.over ? 'over' : untouched ? 'untouched' : use.close ? 'close' : 'room';
  return {
    limit: use.limit, key: use.key, label: use.info.label, about: use.info.about, reading: use.info.reading,
    count: use.count, yours, own: use.own, state, raiseTo: use.raiseTo,
  };
}

/** Every limit against a model as a meter, with what the project adds to each. */
export function limitMeters(model: Model, yours: Readonly<Partial<Record<GameLimit, number>>> = {}, limits?: Readonly<Limits>): LimitMeter[] {
  return limitUses(model, limits).map((use) => meterOf(use, yours[use.limit] ?? 0));
}

/** What a project adds to each limit: its count less stock's, for those that changed. */
export function limitsAdded(working: readonly LimitUse[], stock: readonly LimitUse[]): Partial<Record<GameLimit, number>> {
  const out: Partial<Record<GameLimit, number>> = {};
  for (const use of working) {
    const before = stock.find((s) => s.limit === use.limit)?.count;
    if (use.count === null || before === undefined || before === null || use.count === before) continue;
    out[use.limit] = use.count - before;
  }
  return out;
}

/** The meters a short list shows: the passed ones first, then the close ones, each in Live Editor's order. */
export function metersToShow(meters: readonly LimitMeter[]): { shown: LimitMeter[]; others: LimitMeter[]; uncounted: LimitMeter[] } {
  const shown = [...meters.filter((m) => m.state === 'over'), ...meters.filter((m) => m.state === 'close')];
  return {
    shown,
    others: meters.filter((m) => m.state === 'room' || m.state === 'untouched'),
    uncounted: meters.filter((m) => m.state === 'uncounted'),
  };
}
