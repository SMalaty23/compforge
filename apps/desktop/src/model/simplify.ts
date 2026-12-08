/**
 * The simplifier on the screens (SMART.md §2, Samer's paper): what could be taken out of a
 * competition with nothing changing, the check that says so, and the lines of the files
 * before and after. The finding, the taking out and the check are the engine's
 * (`simplifyPlan`); this puts the names in and lays the lines side by side.
 *
 * Nothing here changes the project. "Nothing changes" is by the dry run's reading of the
 * files, not by a test in the game, and every screen that shows it says so.
 */
import {
  DATA_FILES, EQUIVALENCE_LABEL, isLiveNode, nodePath, renderText, renumber, resolvePath, SIMPLIFY_REPLAYS, SIMPLIFY_RULE_LABEL, simplifiedCopy, simplifyPlan,
  toInt, totalLinesChanged,
  type CompNode, type EquivalenceWhat, type FileName, type SimNames, type SimplifyEffect, type SimplifyPlan, type SimplifyRule,
} from '@compforge/engine';
import type { BuiltSimplification } from '../project/working.ts';
import { nodeLine } from './compdata.ts';
import { cached, type Ctx } from './context.ts';
import { plural } from './format.ts';
import { namesIn } from './jobs.ts';
import { compName } from './names.ts';
import { isCompetition } from './structure.ts';

export interface SimplifyFinding {
  rule: SimplifyRule;
  /** "Pass-through". */
  label: string;
  /** The stage it is in, by its address inside the competition (`S3`); '' when that is the competition itself. */
  stage: string;
  /** True when CompForge offers to take it out: the rules allow it and the check found no difference. */
  offered: boolean;
  /** What it is. */
  text: string;
  /** Rows of the same kind that the files already have elsewhere (the paper's "proof pattern"). */
  proof: string[];
  /** Why it is only shown. Empty when it is offered. */
  reasons: string[];
}

/** What the simplifier has to say about one competition. */
export interface SimplifyNote {
  path: string;
  name: string;
  findings: SimplifyFinding[];
  /** What taking out everything that is offered does to the files. Null when nothing is offered. */
  effect: SimplifyEffect | null;
}

/** "13 objects and 110 lines". */
export const effectWords = (effect: Pick<SimplifyEffect, 'objects' | 'total'>): string =>
  `${plural(effect.objects.length, 'object')} and ${plural(effect.total, 'line')}`;

/** "compobj 13 · settings 1 · standings 48 · advancement 48", in the order of the files. */
export function effectFiles(effect: Pick<SimplifyEffect, 'lines'>): string {
  const order: FileName[] = ['compobj', ...DATA_FILES];
  return order.flatMap((file) => (effect.lines[file] ? [`${file} ${effect.lines[file]!.toLocaleString('en-GB')}`] : [])).join(' · ');
}

function competitionAt(ctx: Ctx, path: string): CompNode | null {
  const id = resolvePath(ctx.model, path);
  const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
  return comp && isCompetition(comp) ? comp : null;
}

function findingsOf(plan: SimplifyPlan, names: SimNames): SimplifyFinding[] {
  return plan.candidates.map((c) => ({
    rule: c.rule,
    label: SIMPLIFY_RULE_LABEL[c.rule],
    stage: c.stage === plan.competition ? '' : c.stage.slice(plan.competition.length + 1),
    offered: c.offered,
    text: renderText(c.text, names),
    proof: c.proof.map((line) => renderText(line, names)),
    reasons: c.reasons.map((line) => renderText(line, names)),
  }));
}

/**
 * What the simplifier finds in the competition at `path`, with the check made against the
 * database (no replays: those are for the panel). Null when nothing is there. Kept with the
 * data it was made from: the check of something that is offered takes about a third of a second.
 */
export function simplifyNote(ctx: Ctx, path: string): SimplifyNote | null {
  return cached(ctx, `simplify:${path}`, () => {
    const comp = competitionAt(ctx, path);
    if (!comp) return null;
    const plan = simplifyPlan(ctx.model, comp.id, { db: ctx.db, nameOverrides: ctx.nameOverrides });
    return { path, name: compName(ctx, comp), findings: findingsOf(plan, namesIn(ctx, comp)), effect: plan.effect };
  });
}

/** One part of the check, before against after. */
export interface CheckLine {
  what: EquivalenceWhat;
  /** "Who can meet whom". */
  label: string;
  /** `skipped`: nothing was compared, and the text says why. */
  state: 'ok' | 'skipped' | 'failed';
  text: string;
  /** What differs, the first few. */
  differences: string[];
}

/** A line of a file that an export would no longer write as it is. */
export interface DiffLine {
  /** Its 1-based line number in the file as it is. */
  line: number;
  /** The line as it is. */
  text: string;
  /** The line as it would be, with the ids of today; null for a line that goes. */
  becomes: string | null;
  /** For a line that changes: where its club goes now, in words. */
  gloss: string;
}

export interface DiffFile {
  file: FileName;
  /** Lines that stay and say something else: rows of advancement.txt pointed at another group. */
  changed: DiffLine[];
  /** Lines that go. */
  gone: DiffLine[];
}

/** Everything the Simplify panel shows: what goes and why, the check part by part, and the files before and after. */
export interface SimplifyPanel {
  note: SimplifyNote;
  /** The check, with replays. Empty when nothing was offered by the rules. */
  checks: CheckLine[];
  /** True when every part of the check that was made found nothing. */
  equivalent: boolean;
  /** How many times the competition was asked to be played before and after. */
  replays: number;
  /** The lines an export would no longer write as they are, file by file. Empty when nothing is offered. */
  files: DiffFile[];
  /** What an export does after that: objects that get another id, and lines that change only because ids move. */
  renumbered: { objects: number; lines: number };
  /** What the project records when it is made. Null when nothing is offered. */
  record: { competition: string; removes: string[]; objects: number; lines: number; retargeted: number } | null;
}

/**
 * The panel for the competition at `path`: the plan again with the check played `replays`
 * times, and what is offered taken out of a copy to lay next to the files as they are. It is
 * made when the panel is opened: the replays take a moment.
 */
export function simplifyPanel(ctx: Ctx, path: string, replays: number = SIMPLIFY_REPLAYS): SimplifyPanel | null {
  const comp = competitionAt(ctx, path);
  if (!comp) return null;
  const model = ctx.model;
  const names = namesIn(ctx, comp);
  // The project's local names go with it, so the check's validator says what the validator in the top bar says.
  const plan = simplifyPlan(model, comp.id, { db: ctx.db, nameOverrides: ctx.nameOverrides, replays });
  const note: SimplifyNote = { path, name: compName(ctx, comp), findings: findingsOf(plan, names), effect: plan.effect };
  const checks: CheckLine[] = (plan.check?.checks ?? []).map((check) => ({
    what: check.what,
    label: EQUIVALENCE_LABEL[check.what],
    state: check.skipped ? 'skipped' : check.ok ? 'ok' : 'failed',
    text: renderText(check.text, names),
    differences: check.differences.map((line) => renderText(line, names)),
  }));
  const panel: SimplifyPanel = {
    note, checks, equivalent: plan.check?.equivalent ?? false, replays, files: [], renumbered: { objects: 0, lines: 0 }, record: null,
  };
  if (!plan.effect) return panel;

  const copy = simplifiedCopy(model, plan);
  const becomes = new Map(copy.retargets.map((r) => [r.before, r.after]));
  const tree: DiffLine[] = [];
  model.nodeList.forEach((node, i) => {
    if (isLiveNode(model, node) && !copy.model.nodes.has(node.id)) tree.push({ line: i + 1, text: nodeLine(node), becomes: null, gloss: '' });
  });
  if (tree.length > 0) panel.files.push({ file: 'compobj', changed: [], gone: tree });
  for (const file of DATA_FILES) {
    // A row that was not touched is the very same row in the copy.
    const stays = new Set(copy.model.rows[file]);
    const changed: DiffLine[] = [];
    const gone: DiffLine[] = [];
    model.rows[file].forEach((row, i) => {
      if (stays.has(row)) return;
      const now = becomes.get(row);
      if (now) changed.push({ line: i + 1, text: row.join(','), becomes: now.join(','), gloss: `into ${names.object(toInt(now[2]))}, place ${now[3]}` });
      else gone.push({ line: i + 1, text: row.join(','), becomes: null, gloss: '' });
    });
    if (changed.length > 0 || gone.length > 0) panel.files.push({ file, changed, gone });
  }
  // The copy is ours: renumbering it says what an export would renumber.
  const renumbering = renumber(copy.model);
  panel.renumbered = { objects: renumbering.nodesRenumbered, lines: totalLinesChanged(renumbering) };
  panel.record = {
    competition: plan.competition, removes: [...plan.effect.objects], objects: plan.effect.objects.length, lines: plan.effect.total, retargeted: plan.effect.retargeted,
  };
  return panel;
}

export interface OverviewItem {
  path: string;
  name: string;
  /** A sentence about it. */
  text: string;
}

/** The simplifier across the whole of the data, for one list (the validator's panel). */
export interface SimplifyOverview {
  /** Competitions the project has simplified. `error` says why one could not be made again. */
  made: (OverviewItem & { error: string | null })[];
  /** Competitions something could be taken out of. */
  offered: OverviewItem[];
  /** Competitions with findings that are only shown. */
  shown: OverviewItem[];
}

/** "13 objects and 110 lines taken out, and 48 rows of advancement.txt pointed at another group." */
export function madeWords(effect: SimplifyEffect): string {
  return `${effectWords(effect)} taken out${effect.retargeted > 0 ? `, and ${plural(effect.retargeted, 'row')} of advancement.txt pointed at another group` : ''}.`;
}

/**
 * Every competition the simplifier has something to say about, and what the project has
 * simplified. It looks at every competition, and checks the ones something is offered in:
 * about half a second for the stock data, so it is made when somebody asks for the list.
 */
export function simplifyOverview(ctx: Ctx, simplified: readonly BuiltSimplification[]): SimplifyOverview {
  // What the project has simplified is part of what the list says, so it is part of the key.
  return cached(ctx, `simplify-overview:${JSON.stringify(simplified.map((one) => [one.competition, one.error]))}`, () => {
    const out: SimplifyOverview = { made: [], offered: [], shown: [] };
    for (const one of simplified) {
      const comp = competitionAt(ctx, one.competition);
      out.made.push({
        path: one.competition,
        name: comp ? compName(ctx, comp) : one.competition,
        text: one.effect ? madeWords(one.effect) : 'It cannot be made any more.',
        error: one.error,
      });
    }
    for (const node of ctx.model.nodeList) {
      if (!isLiveNode(ctx.model, node) || !isCompetition(node)) continue;
      const note = simplifyNote(ctx, nodePath(ctx.model, node.id));
      if (!note || note.findings.length === 0) continue;
      if (note.effect) out.offered.push({ path: note.path, name: note.name, text: `${effectWords(note.effect)} fewer.` });
      else out.shown.push({ path: note.path, name: note.name, text: plural(note.findings.length, 'finding') });
    }
    return out;
  });
}
