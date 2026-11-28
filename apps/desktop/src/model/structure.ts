/**
 * Reading the compobj tree the way the screens need it: which stage is a league table and
 * which a knockout round, the groups that hold teams, a competition's league id.
 *
 * Only an object's OWN settings are read. Whether settings inherit downward is INFERRED
 * (CLAUDE.md section 4.2), so nothing here relies on it.
 */
import {
  indexes, LEVEL, nodePath, setting, settingsAll, slotCount, subtreeIds, TASK_COL, TASKS, toInt,
  type CompNode,
} from '@compforge/engine';
import type { Ctx } from './context.ts';
import { humanizeConstant } from './format.ts';
import { compName, leagueName } from './names.ts';

export type StageKind = 'setup' | 'league' | 'knockout' | 'friendly' | 'other';

/**
 * What a stage (or a group that carries its own `match_stagetype`) is.
 * Stock league stages often have no `match_stagetype` at all; every one of those 41 says
 * `match_matchsituation LEAGUE` itself, which is what is read here.
 */
export function stageKind(ctx: Ctx, node: CompNode): StageKind {
  const type = setting(ctx.model, node.id, 'match_stagetype');
  if (type === 'SETUP') return 'setup';
  if (type === 'KO1LEG' || type === 'KO2LEGS') return 'knockout';
  if (type === 'FRIENDLY') return 'friendly';
  if (type === 'LEAGUE') return 'league';
  const situation = setting(ctx.model, node.id, 'match_matchsituation');
  if (type === undefined && (situation === 'LEAGUE' || situation === 'GROUP')) return 'league';
  return 'other';
}

/** 1 or 2 for a knockout stage, from its own `match_stagetype`. */
export function knockoutLegs(ctx: Ctx, node: CompNode): 1 | 2 | null {
  const type = setting(ctx.model, node.id, 'match_stagetype');
  return type === 'KO1LEG' ? 1 : type === 'KO2LEGS' ? 2 : null;
}

/** The stage (level 4) an object sits in. Null for groups directly under a pre-season tournament. */
export function stageOf(ctx: Ctx, id: number): CompNode | null {
  let node = ctx.model.nodes.get(id);
  for (let guard = 0; node && guard < 16; guard++) {
    if (node.level === LEVEL.STAGE) return node;
    if (node.level !== LEVEL.GROUP) return null;
    node = ctx.model.nodes.get(node.parent);
  }
  return null;
}

/**
 * Whether a team leaving `group` at `position` is drawn rather than taken by its place: advancement
 * position 0, or any place of a group whose stage shuffles first (`advance_randomdraw 1`). CLAUDE.md 4.4, 4.8.
 */
export function isDrawn(ctx: Ctx, group: CompNode, position: number): boolean {
  if (position === 0) return true;
  const stage = stageOf(ctx, group.id);
  return stage !== null && setting(ctx.model, stage.id, 'advance_randomdraw') === '1';
}

/** The stages of a competition, in order. A pre-season tournament (level 6) has none. */
export function stagesOf(ctx: Ctx, comp: CompNode): CompNode[] {
  return comp.children.map((id) => ctx.model.nodes.get(id)).filter((n): n is CompNode => n?.level === LEVEL.STAGE);
}

/** Every group under an object that holds teams (has standings rows), in tree order. Container groups are skipped. */
export function teamGroups(ctx: Ctx, id: number): CompNode[] {
  return subtreeIds(ctx.model, id)
    .map((g) => ctx.model.nodes.get(g))
    .filter((n): n is CompNode => n?.level === LEVEL.GROUP && slotCount(ctx.model, n.id) > 0);
}

export interface ScheduleStats {
  /** Lines in schedule.txt for these objects. */
  rows: number;
  /** Distinct `round` numbers: matchdays for a league stage. */
  rounds: number;
  firstDay: number | null;
  lastDay: number | null;
}

/** schedule.txt rows of a stage and of the groups under it (rows sit on either, CLAUDE.md section 4.6). */
export function scheduleStats(ctx: Ctx, ids: readonly number[]): ScheduleStats {
  const idx = indexes(ctx.model);
  const rounds = new Set<string>();
  let rows = 0;
  let firstDay: number | null = null;
  let lastDay: number | null = null;
  for (const id of ids) {
    for (const row of idx.schedule.get(id) ?? []) {
      rows++;
      rounds.add(row[2] ?? '');
      const day = toInt(row[1]);
      if (Number.isNaN(day)) continue;
      if (firstDay === null || day < firstDay) firstDay = day;
      if (lastDay === null || day > lastDay) lastDay = day;
    }
  }
  return { rows, rounds: rounds.size, firstDay, lastDay };
}

export function stageSchedule(ctx: Ctx, stage: CompNode): ScheduleStats {
  return scheduleStats(ctx, subtreeIds(ctx.model, stage.id));
}

// ---------------------------------------------------------------------------
// competitions
// ---------------------------------------------------------------------------

export interface CompRef {
  id: number;
  /** Stable address (`UEFA/ENGL/C13`). Selection state uses this, because ids change on renumber. */
  path: string;
  short: string;
  name: string;
  /** `comp_type`, or `PRESEASON` for a level-6 tournament, or `` when the competition does not say. */
  type: string;
  typeLabel: string;
  women: boolean;
}

const TYPE_LABELS: Readonly<Record<string, string>> = {
  LEAGUE: 'League',
  CUP: 'Cup',
  SUPERCUP: 'Super cup',
  PLAYOFF: 'Play-off',
  INTERCUP: 'International cup',
  INTERQUAL: 'International qualifiers',
  INTERFRIENDLY: 'International friendly',
  PRESEASON: 'Pre-season tournament',
};

export function compType(ctx: Ctx, comp: CompNode): string {
  if (comp.level === LEVEL.SPECIAL) return 'PRESEASON';
  return setting(ctx.model, comp.id, 'comp_type') ?? '';
}

export function compRef(ctx: Ctx, comp: CompNode): CompRef {
  const type = compType(ctx, comp);
  return {
    id: comp.id,
    path: nodePath(ctx.model, comp.id),
    short: comp.short,
    name: compName(ctx, comp),
    type,
    typeLabel: TYPE_LABELS[type] ?? (type === '' ? 'Competition' : humanizeConstant(type)),
    women: setting(ctx.model, comp.id, 'is_women_competition') === 'true',
  };
}

export function isCompetition(node: CompNode | undefined): node is CompNode {
  return node?.level === LEVEL.COMP || node?.level === LEVEL.SPECIAL;
}

/**
 * The league id (leagues.txt) a league competition plays: one of its `asset_id` rows when
 * that is a league, otherwise the one league its own tasks name. The Apertura and Clausura
 * competitions (C84, C85, C152, C153) have asset ids that are not leagues and fill from the
 * real league id (341, 353).
 */
export function compLeagueId(ctx: Ctx, comp: CompNode): number | null {
  for (const cell of settingsAll(ctx.model, comp.id, 'asset_id')) {
    const asset = toInt(cell);
    if (ctx.leagues.has(asset)) return asset;
  }
  const used = new Set<number>();
  for (const row of indexes(ctx.model).tasks.get(comp.id) ?? []) {
    const spec = TASKS[row[TASK_COL.action] ?? ''];
    for (const col of spec?.leagueParams ?? []) {
      const league = toInt(row[col]);
      if (!Number.isNaN(league)) used.add(league);
    }
  }
  return used.size === 1 ? [...used][0]! : null;
}

/** The competition whose league id is `leagueId`, if there is exactly one way to read that. */
export function compsOfLeague(ctx: Ctx, leagueId: number): CompNode[] {
  const out: CompNode[] = [];
  for (const node of ctx.model.nodes.values()) {
    if (node.level !== LEVEL.COMP || compType(ctx, node) !== 'LEAGUE') continue;
    if (compLeagueId(ctx, node) === leagueId) out.push(node);
  }
  return out;
}

/**
 * What to call a league where a competition is meant: the competition that plays it when
 * there is exactly one (so the pyramid, the cups and the tables all use the same name),
 * otherwise the league's own string (two competitions share Liga MX).
 */
export function leagueLabel(ctx: Ctx, leagueId: number): string {
  const comps = compsOfLeague(ctx, leagueId);
  return comps.length === 1 ? compName(ctx, comps[0]!) : leagueName(ctx, leagueId);
}
