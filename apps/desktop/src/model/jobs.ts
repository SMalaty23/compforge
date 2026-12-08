/**
 * What every stage and group of a competition is for (SMART.md §1, Samer's paper), for the
 * screens: the engine's analysis with the names put in. The Structure board, the Builder's
 * board and the Bracket all show the same chips and the same sentences.
 */
import {
  analyzeCompetition, compOf, JOB_ABOUT, JOB_LABEL, LEVEL, nodePath, renderText, resolvePath,
  type CompNode, type CompetitionAnalysis, type Job, type SimNames,
} from '@compforge/engine';
import { cached, type Ctx } from './context.ts';
import { compName, objectName } from './names.ts';
import { simNames } from './simulate.ts';
import { isCompetition } from './structure.ts';

export interface JobChip {
  job: Job;
  /** "Pass-through". */
  label: string;
  /** The word for a small card: "Copy". */
  short: string;
  /** What the job is, for a tooltip. */
  about: string;
}

export interface JobNote {
  chips: JobChip[];
  /** The sentence that says what it is for. */
  why: string;
}

export interface StageJobs extends JobNote {
  id: number;
  /** The stage's address inside the competition (`S3`); '' for a pre-season tournament, which has no stage. */
  key: string;
  name: string;
  groups: number;
}

export interface CompJobs {
  /** Every stage and group of the competition, by compobj id. A pre-season tournament stands for its own one stage. */
  byId: Map<number, JobNote>;
  stages: StageJobs[];
  setupStages: number;
  /** Pots that copy their clubs 1:1 into one group and do nothing else. */
  passThroughs: number;
  /** Stages and groups nothing enters or nothing leaves. */
  dead: number;
}

/** A job in a word, for a card with no room. */
const JOB_SHORT: Readonly<Record<Job, string>> = {
  entry: 'Entry',
  sorter: 'Sorter',
  splitter: 'Split',
  drawTarget: 'Drawn in',
  collector: 'Collector',
  special: 'Rule',
  passThrough: 'Copy',
  dead: 'Dead',
  played: 'Played',
  drawPot: 'Draw',
  relay: 'Relay',
  section: 'Section',
  invited: 'Game',
};

export const chipOf = (job: Job): JobChip => ({ job, label: JOB_LABEL[job], short: JOB_SHORT[job], about: JOB_ABOUT[job] });

/**
 * Names for a sentence about one competition: what is inside it goes by its address on the
 * board (`S2/G1`), with its name when the files give it one; anything else by its full name.
 */
export function namesIn(ctx: Ctx, comp: CompNode): SimNames {
  const base = simNames(ctx, 0);
  const root = nodePath(ctx.model, comp.id);
  return {
    ...base,
    object: (id) => {
      const node = ctx.model.nodes.get(id);
      if (!node || compOf(ctx.model, id)?.id !== comp.id) return base.object(id);
      if (node.id === comp.id) return compName(ctx, comp);
      const key = nodePath(ctx.model, id).slice(root.length + 1);
      const name = objectName(ctx, node);
      return name !== '' && node.level === LEVEL.GROUP ? `${key} (${name})` : key;
    },
  };
}

function build(ctx: Ctx, comp: CompNode, analysis: CompetitionAnalysis): CompJobs {
  const names = namesIn(ctx, comp);
  const root = nodePath(ctx.model, comp.id);
  const note = (item: { jobs: readonly Job[]; sentence: string }): JobNote => ({ chips: item.jobs.map(chipOf), why: renderText(item.sentence, names) });
  const byId = new Map<number, JobNote>();
  const stages: StageJobs[] = [];
  for (const stage of analysis.stages) {
    const own = note(stage);
    byId.set(stage.id, own);
    for (const group of stage.groups) byId.set(group.id, note(group));
    const node = ctx.model.nodes.get(stage.id);
    stages.push({
      ...own,
      id: stage.id,
      key: stage.id === comp.id ? '' : nodePath(ctx.model, stage.id).slice(root.length + 1),
      name: node && node.level === LEVEL.STAGE ? objectName(ctx, node) : '',
      groups: stage.groups.length,
    });
  }
  return { byId, stages, setupStages: analysis.setupStages, passThroughs: analysis.passThroughs, dead: analysis.dead };
}

/** The jobs of a competition by its path, or null when nothing is there. */
export function compJobs(ctx: Ctx, path: string): CompJobs | null {
  return cached(ctx, `jobs:${path}`, () => {
    const id = resolvePath(ctx.model, path);
    const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
    if (!comp || !isCompetition(comp)) return null;
    return build(ctx, comp, analyzeCompetition(ctx.model, comp.id));
  });
}

/** The jobs of the competition an object is in, by the object's id. */
export function jobsOf(ctx: Ctx, id: number): JobNote | null {
  const comp = compOf(ctx.model, id);
  return comp ? compJobs(ctx, nodePath(ctx.model, comp.id))?.byId.get(id) ?? null : null;
}
