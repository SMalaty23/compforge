/**
 * What the validator and a dry run of two seasons say about a project (SMART.md §3.1: after
 * an update is applied, validate and simulate). It is what the Export panel checks before it
 * writes, asked for a project that is not on screen yet.
 */
import { createCtx } from '../model/context.ts';
import { exportDryRun } from '../model/simulate.ts';
import type { ProjectState, UpdateCheck } from './design.ts';
import { exportBlocker } from './export.ts';
import { buildWorking, type Working } from './working.ts';
import type { Workspace } from '../workspace/load.ts';

/** How many findings a check keeps as sentences. */
const LINES_KEPT = 6;

export function checkProject(base: Pick<Workspace, 'model' | 'db' | 'issues' | 'counts'>, state: ProjectState): { working: Working; check: UpdateCheck } {
  const working = buildWorking(base, state);
  const lines: string[] = [];
  // What holds an export besides the validator: a club or a league that cannot be written.
  const blocker = exportBlocker(working);
  if (blocker !== null && working.counts.errors === 0) lines.push(blocker);
  for (const issue of working.issues) if (issue.sev === 'error') lines.push(issue.msg);
  const held = blocker !== null || working.counts.errors > 0;
  const dry = held ? null : exportDryRun(createCtx(working.model, working.db, working.nameOverrides));
  for (const line of dry?.lines ?? []) lines.push(line.text);
  return {
    working,
    check: {
      errors: working.counts.errors + (blocker !== null && working.counts.errors === 0 ? 1 : 0), warnings: working.counts.warnings,
      dryRun: dry ? { problems: dry.problems, warnings: dry.warnings } : null,
      lines: lines.slice(0, LINES_KEPT),
    },
  };
}
