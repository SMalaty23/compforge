/**
 * One competition played many times over (KNOCKOUT.md, Samer's paper: "run 200 seeded
 * seasons of the format and report how often a same-group rematch or an empty slot happens").
 * The counting is the engine's (`checkFormat`): it is the dry run, approximate, and it plays
 * the competition as the working model has it. This puts the names in and finds a run to show.
 */
import { checkFormat, describeFormatCheck, FORMAT_RUNS, formatCheckFound, groupStages, renderText, resolvePath } from '@compforge/engine';
import { bracketHref } from '../router.ts';
import type { Ctx } from './context.ts';
import { simNames } from './simulate.ts';

export interface FormatCheckVM {
  /** How many times it was played. */
  runs: number;
  /** The report, sentence by sentence. */
  lines: string[];
  /** True when a run found something to fix: an empty place, a draw that failed, or another problem. */
  found: boolean;
  /** True when the dry run cannot play it: a rule of the game is not known. The one line says why. */
  leftOut: boolean;
  /**
   * The first run in which two clubs of one group met again, on the Bracket screen. Null when
   * there was none, or when the runs are of a later season than the one the Bracket draws.
   */
  rematch: { seed: number; href: string } | null;
}

/** True when the competition at `path` has a group stage: what the check is for. */
export function hasGroupStage(ctx: Ctx, path: string): boolean {
  const id = resolvePath(ctx.model, path);
  return id !== undefined && groupStages(ctx.model, id).length > 0;
}

/** Play the competition at `path` `runs` times and say what that found. Null when there is nothing at `path`. */
export function formatCheckView(ctx: Ctx, path: string, runs: number = FORMAT_RUNS): FormatCheckVM | null {
  const id = resolvePath(ctx.model, path);
  if (id === undefined) return null;
  const check = checkFormat(ctx.model, ctx.db, id, { runs });
  const names = simNames(ctx, 0);
  return {
    runs: check.runs,
    lines: describeFormatCheck(check).map((line) => renderText(line, names)),
    found: formatCheckFound(check),
    leftOut: check.leftOut !== null,
    rematch: check.firstRematch !== null && check.firstSeason
      ? { seed: check.firstRematch, href: bracketHref(path, null, { seed: check.firstRematch }) }
      : null,
  };
}
