/**
 * Deleting a stock competition, on the screens (Samer, 9 Dec 2026): what goes with it, in words,
 * and what the validator and the dry run say before and after. What goes is the engine's
 * (`deletionEffect`); this puts the names in. The words are Claude's.
 *
 * Nothing here changes the project.
 */
import {
  cloneModel, deletionEffect, DATA_FILES, indexes, LEVEL, pathRowText, prepareExport, removeNode, resolvePath, setting, toInt,
  type DeletionEffect, type FileName, type Issue, type IssueCounts, type LeagueMention, type Link, type PathRow,
} from '@compforge/engine';
import type { Working } from '../project/working.ts';
import { createCtx, type Ctx } from './context.ts';
import { ordinal, plural } from './format.ts';
import { compName, leagueName } from './names.ts';
import { exportDryRun, type ExportDryRun } from './simulate.ts';
import { isCompetition } from './structure.ts';

/** A row of another competition that names the deleted one, in words. */
export interface LinkLine {
  /** What tells it apart: the row as a project names it. */
  key: string;
  row: PathRow;
  /** The competition it belongs to, with its name; the path is null when that competition is not in the files any more. */
  reader: string;
  readerPath: string | null;
  /** What the row does, after the competition's name: "takes its winner (FillFromCompTable, into S1/G1)". */
  text: string;
  /** Its file and line as the files have it now. */
  where: string;
  /** It names the competition itself, not a stage or a group of it. */
  whole: boolean;
  /** What it names in the deleted competition: '' for the competition itself, `S3/G1` for a group. */
  names: string;
}

/** The address of an object of `reader` inside it: `S1/G1`, or '' for the competition itself. */
const inside = (reader: string, at: string): string => (at === reader ? '' : at.startsWith(`${reader}/`) ? at.slice(reader.length + 1) : at);

function readerOf(ctx: Ctx, path: string): { name: string; path: string | null } {
  const id = resolvePath(ctx.model, path);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  return node && isCompetition(node) ? { name: compName(ctx, node), path } : { name: path, path: null };
}

/** "its winner", "its winner and runner-up", "the first 4 places of its final table". */
function firstPlaces(n: number | undefined): string {
  if (n === 1) return 'its winner';
  if (n === 2) return 'its winner and runner-up';
  return n === undefined || Number.isNaN(n) ? 'places of its final table' : `the first ${n} places of its final table`;
}

/** What a row of another competition does with the competition that goes, in words. */
export function linkText(ctx: Ctx, link: Link): string {
  const at = inside(link.reader, link.at);
  const there = at === '' ? '' : `, into ${at}`;
  const names = link.names === '' ? 'it' : link.names;
  switch (link.kind) {
    case 'table': {
      const fallback = link.backupLeague !== undefined ? `, with ${leagueName(ctx, link.backupLeague)} to fall back on`
        : link.ownLeague ? ', with the club\'s own league to fall back on' : '';
      return `takes ${firstPlaces(link.places)}${fallback} (${link.what}${there})`;
    }
    case 'forcecomp': return 'names it as the play-off its season leads into (schedule_forcecomp)';
    case 'dependency': return 'leaves out the clubs that are in it (advance_teamcompdependency)';
    case 'dates': return 'takes its calendar from it (schedule_use_dates_comp)';
    case 'into': {
      const who = link.position === 0 ? 'a club drawn from' : `the ${ordinal(link.position ?? 0)} of`;
      return `sends ${who} ${at === '' ? 'it' : at} into its ${names}, place ${link.slot} (advancement.txt)`;
    }
    case 'from': {
      const who = link.position === 0 ? 'a club drawn from' : `the ${ordinal(link.position ?? 0)} of`;
      return `takes ${who} its ${names} into ${at === '' ? 'it' : at}, place ${link.slot} (advancement.txt)`;
    }
    case 'setting': return `has ${link.what} naming ${names}${at === '' ? '' : ` on ${at}`} (settings.txt)`;
    default: return `has the task ${link.what} naming ${names}${there} (tasks.txt)`;
  }
}

export function linkLine(ctx: Ctx, link: Link): LinkLine {
  const reader = readerOf(ctx, link.reader);
  return {
    key: pathRowText(link.path), row: link.path, reader: reader.name, readerPath: reader.path, text: linkText(ctx, link),
    where: `${link.file}.txt, line ${link.line.toLocaleString('en-GB')}`, whole: link.names === '', names: link.names,
  };
}

const MENTION_WORDS: Readonly<Record<string, string>> = {
  info_league_promo: 'promotes clubs into its league',
  info_league_releg: 'relegates clubs into its league',
  schedule_refcomp: 'invites clubs of its league',
  FillFromLeague: 'takes clubs of its league',
  FillFromLeagueInOrder: 'takes clubs of its league',
  FillFromLeagueMaxFromCountry: 'takes the best clubs of its league',
  FillFromCompTableBackupLeague: 'falls back on its league',
  ClearLeagueStats: 'keeps the statistics of its league',
  UpdateLeagueStats: 'keeps the statistics of its league',
  UpdateMultiGroupLeagueStats: 'keeps the statistics of its league',
};

export interface MentionLine {
  reader: string;
  readerPath: string | null;
  text: string;
}

export function mentionLine(ctx: Ctx, mention: LeagueMention): MentionLine {
  const reader = readerOf(ctx, mention.reader);
  return { reader: reader.name, readerPath: reader.path, text: `${MENTION_WORDS[mention.what] ?? 'names its league'} (${mention.what})` };
}

/** "compobj 116 · settings 154 · standings 394", in the order of the files. */
export function linesWords(lines: Partial<Record<FileName, number>>): string {
  const order: FileName[] = ['compobj', ...DATA_FILES];
  return order.flatMap((file) => (lines[file] ? [`${file} ${lines[file]!.toLocaleString('en-GB')}`] : [])).join(' · ');
}

/** "116 objects and 1,021 lines". */
export const effectWords = (effect: Pick<DeletionEffect, 'objects' | 'own'>): string => `${plural(effect.objects.length, 'object')} and ${plural(effect.own, 'line')}`;

/** What deleting one stock competition would take with it, for the Delete and Replace panels. */
export interface DeletionPanel {
  path: string;
  name: string;
  /** Its parent's path, its level and the number in its short name: where a design in its place goes, and what it is called. */
  parent: string;
  level: number;
  number: number;
  /** Its `comp_type` (`LEAGUE`, `CUP`, `SUPERCUP`, `PLAYOFF`...), or '' when it has none. */
  compType: string;
  effect: DeletionEffect;
  /** "compobj 116 · settings 154 · ..." */
  files: string;
  links: LinkLine[];
  /** Its league, when its asset id is a league of the database: the league stays with its clubs (Samer, 9 Dec 2026), and these rows still name it. */
  league: { id: number; name: string; clubs: number; mentions: MentionLine[] } | null;
  /** Last season's places, champion first (initteams.txt). */
  lastSeason: number[];
}

/** The stock competition at `path` with what deleting it takes, or null when no competition is there. */
export function deletionPanel(ctx: Ctx, path: string): DeletionPanel | null {
  const id = resolvePath(ctx.model, path);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (id === undefined || !node || (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL)) return null;
  const effect = deletionEffect(ctx.model, id);
  const cut = path.lastIndexOf('/');
  const league = effect.assetId !== null && ctx.leagues.has(effect.assetId)
    ? { id: effect.assetId, name: leagueName(ctx, effect.assetId), clubs: ctx.links.get(effect.assetId)?.length ?? 0, mentions: effect.mentions.map((m) => mentionLine(ctx, m)) }
    : null;
  const last: number[] = [];
  for (const row of indexes(ctx.model).initteams.get(id) ?? []) {
    const place = toInt(row[1]);
    if (place >= 0) last[place] = toInt(row[2]);
  }
  return {
    path, name: compName(ctx, node), parent: cut === -1 ? '' : path.slice(0, cut), level: node.level, number: toInt(node.short.slice(1)),
    compType: setting(ctx.model, id, 'comp_type') ?? '',
    effect, files: linesWords(effect.lines), links: effect.links.map((l) => linkLine(ctx, l)), league,
    lastSeason: Array.from(last, (team) => (team === undefined || Number.isNaN(team) ? -1 : team)),
  };
}

/** True for a competition of the loaded files at `path`: not one the project builds. Only those can be deleted. */
export function isStockCompetition(ctx: Ctx, working: Pick<Working, 'designs'>, path: string): boolean {
  const id = resolvePath(ctx.model, path);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!node || (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL)) return false;
  return !working.designs.some((d) => d.paths.includes(path));
}

/** What the validator and the dry run say before and after a deletion. */
export interface DeletionChecks {
  validator: { before: IssueCounts; after: IssueCounts; added: Issue[] };
  dryRun: { before: ExportDryRun; after: ExportDryRun; added: ExportDryRun['lines'] };
}

const issueKey = (issue: Issue): string => `${issue.code}|${issue.msg}`;

/**
 * The project as it is against the project without the competition at `path`: the validator's
 * errors and warnings, and the dry run of two seasons (run 1, the one the Export panel plays).
 * What is new is listed. It takes a moment, so a panel asks for it once it is on screen.
 */
export function deletionChecks(ctx: Ctx, path: string, now: { issues: readonly Issue[]; counts: IssueCounts }): DeletionChecks | null {
  const id = resolvePath(ctx.model, path);
  if (id === undefined) return null;
  const trial = cloneModel(ctx.model);
  removeNode(trial, id);
  const after = prepareExport(trial, { db: ctx.db, nameOverrides: Object.fromEntries(ctx.nameOverrides) });
  const known = new Set(now.issues.map(issueKey));
  const before = exportDryRun(ctx);
  const later = exportDryRun(createCtx(after.model, ctx.db, ctx.nameOverrides));
  const seen = new Set(before.lines.map((l) => l.text));
  return {
    validator: {
      before: now.counts,
      after: { errors: after.errors, warnings: after.warnings, infos: after.infos },
      added: after.issues.filter((i) => i.sev !== 'info' && !known.has(issueKey(i))),
    },
    dryRun: { before, after: later, added: later.lines.filter((l) => !seen.has(l.text)) },
  };
}
