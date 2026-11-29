/**
 * The Builder screen's view model (CLAUDE.md section 7.5): the project's designs, the one
 * that is open with its board and what it writes, and the lists its inspector chooses from.
 */
import { compOf, LEVEL, nodePath, resolvePath, subtreeIds, type CompNode, type FileName, type Issue } from '@compforge/engine';
import { leaguesAt, leagueTablesAt } from '../project/defaults.ts';
import { partsOf, type Design, type DesignKind, type ProjectState } from '../project/design.ts';
import type { BuiltDesign, Working } from '../project/working.ts';
import { linesAbout } from './compdata.ts';
import type { Ctx } from './context.ts';
import { flowView, type FlowVM } from './flow.ts';
import { groupTitle } from './members.ts';
import { humanizeConstant } from './format.ts';
import { compName, nationName, objectName } from './names.ts';
import { leagueLabel } from './structure.ts';

export interface Choice<T extends string | number = string> {
  value: T;
  label: string;
}

export interface FormatInfo {
  kind: DesignKind;
  label: string;
  /** One line on what it builds and which stock competition it is copied from. */
  about: string;
}

/** The formats the Builder offers, each a template copied from a stock competition (CLAUDE.md section 4.8). */
export const FORMATS: readonly FormatInfo[] = [
  { kind: 'league', label: 'League', about: 'One table. As the Premier League is built.' },
  { kind: 'aperturaClausura', label: 'Apertura / Clausura', about: 'Two tournaments a year, each a table and then rounds for the title. As Liga MX.' },
  { kind: 'splitLeague', label: 'Split league', about: 'A season, then a top and a bottom table. As the Scottish Premiership.' },
  { kind: 'playoff', label: 'Promotion play-off', about: 'Four or six clubs of a league table. As the EFL play-offs.' },
  { kind: 'relegationPlayoff', label: 'Relegation play-off', about: 'One tie between two leagues. As in Germany.' },
  { kind: 'cup', label: 'Cup', about: 'Seeded with byes (Scottish Cup) or a draw before every round (FA Cup).' },
  { kind: 'groupsKnockout', label: 'Groups, then knockout', about: 'Groups, top two go through. As the Swedish cup.' },
  { kind: 'superCup', label: 'Super cup', about: 'One game between the winners of last season. As the Community Shield.' },
  { kind: 'preseason', label: 'Pre-season tournament', about: '8 clubs, 3 games each. As the stock tournaments.' },
  { kind: 'blocks', label: 'From blocks', about: 'Put it together yourself: drag blocks onto the board and wire them. Rows as stock writes them.' },
];

/** The tie-breakers in words. The compdata value itself stays in sight as the chip's tooltip. */
const SORT_LABELS: Readonly<Record<string, string>> = {
  POINTS: 'Points',
  GOALDIFF: 'Goal difference',
  GOALSFOR: 'Goals scored',
  GOALSAWAY: 'Away goals',
  WINS: 'Wins',
  H2HPOINTS: 'Head-to-head points',
  H2HGOALDIFF: 'Head-to-head goal difference',
  H2HGOALSFOR: 'Head-to-head goals',
  H2HGOALSAWAY: 'Head-to-head away goals',
  UEFACOEF: 'UEFA coefficient',
  TEAMRATING: 'Team rating',
  PREVRANK: 'Previous rank',
  COUNTRY: 'Country',
};

export function sortLabel(rule: string): string {
  return SORT_LABELS[rule] ?? humanizeConstant(rule);
}

export interface DesignRow {
  design: Design;
  built: BuiltDesign;
  /** "Split league · Scotland". */
  where: string;
}

export interface OpenDesign {
  design: Design;
  built: BuiltDesign;
  /** "New · UEFA › Scotland · Split league". */
  crumbs: string;
  /** The competitions it made, each with what tells it apart ("Apertura", "Clausura"; empty for a single one). */
  parts: { label: string; path: string }[];
  /** The board of the first competition. A pair's second one is built the same way. */
  flow: FlowVM | null;
  /** Lines an export writes for this competition, per file (its own, and other objects' lines that point at it). */
  writes: { file: FileName; lines: number }[];
  /** What the validator says about this competition. */
  issues: Issue[];
}

export interface BuilderVM {
  rows: DesignRow[];
  open: OpenDesign | null;
  /** Where a competition can go: countries first, then confederations, then the root. */
  parents: Choice[];
  /** Every league in the database, the open design's country first. */
  leagues: (Choice<number> & { clubs: number })[];
  /** League tables under the open design's parent: where a play-off takes its clubs from. */
  tables: (Choice & { slots: number })[];
  /** Competitions under the open design's parent: what a super cup can read. */
  comps: Choice[];
  /** The whole project: lines added per file, and how much renumbering an export does. */
  project: { added: { file: FileName; lines: number }[]; renumbered: { objects: number; lines: number }; strings: number };
}

function placeLabel(ctx: Ctx, path: string): string {
  if (path === '') return 'International';
  const id = resolvePath(ctx.model, path);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!node) return path;
  if (node.level === LEVEL.NATION) return nationName(ctx, node);
  return objectName(ctx, node) || node.short;
}

function parents(ctx: Ctx): Choice[] {
  const nodes = [...ctx.model.nodes.values()];
  const nations = nodes.filter((n) => n.level === LEVEL.NATION)
    .map((n) => ({ value: nodePath(ctx.model, n.id), label: nationName(ctx, n) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const confeds = nodes.filter((n) => n.level === LEVEL.CONFED).map((n) => ({ value: nodePath(ctx.model, n.id), label: `${n.short} (confederation)` }));
  return [...nations, ...confeds, { value: '', label: 'International (the root)' }];
}

export function builderView(ctx: Ctx, state: ProjectState, working: Working, openId: string | null): BuilderVM {
  const builtById = new Map(working.designs.map((b) => [b.id, b]));
  const formatLabel = new Map(FORMATS.map((f) => [f.kind, f.label]));
  const rows: DesignRow[] = state.designs.map((design) => ({
    design,
    built: builtById.get(design.id) ?? { id: design.id, path: null, paths: [], error: 'not built' },
    where: `${formatLabel.get(design.kind) ?? design.kind} · ${placeLabel(ctx, design.parent)}`,
  }));

  const row = rows.find((r) => r.design.id === openId) ?? null;
  let open: OpenDesign | null = null;
  if (row) {
    const { design, built } = row;
    const comps = built.paths.map((p) => ctx.model.nodes.get(resolvePath(ctx.model, p) ?? -1)).filter((n): n is CompNode => n !== undefined);
    const compIds = new Set(comps.map((c) => c.id));
    const inside = new Set(comps.flatMap((c) => subtreeIds(ctx.model, c.id)));
    const trail = design.parent === '' ? ['International'] : design.parent.split('/').map((_, i, parts) => placeLabel(ctx, parts.slice(0, i + 1).join('/')));
    const labels = partsOf(design).map((p) => p.label);
    open = {
      design,
      built,
      crumbs: ['New', trail.join(' › '), formatLabel.get(design.kind) ?? design.kind].join(' · '),
      parts: built.paths.map((path, i) => ({ label: labels[i] ?? '', path })),
      flow: built.path === null ? null : flowView(ctx, built.path),
      writes: comps.length > 0 ? linesAbout(ctx, inside).map((f) => ({ file: f.file, lines: f.lines.length })) : [],
      issues: working.issues.filter((issue) => issue.id !== null && (inside.has(issue.id) || compIds.has(compOf(ctx.model, issue.id)?.id ?? -1))),
    };
  }

  const home = row?.design.parent ?? '';
  const local = new Set(leaguesAt(ctx, home).map((l) => l.id));
  const leagues = [...ctx.leagues.values()]
    .map((l) => ({ value: l.id, label: `${leagueLabel(ctx, l.id)} (${l.id})`, clubs: ctx.links.get(l.id)?.length ?? 0, here: local.has(l.id), level: l.level }))
    .sort((a, b) => Number(b.here) - Number(a.here) || (a.here ? a.level - b.level : a.label.localeCompare(b.label)))
    .map(({ value, label, clubs }) => ({ value, label, clubs }));

  const tables = leagueTablesAt(ctx, home).map((t) => {
    const group = ctx.model.nodes.get(resolvePath(ctx.model, t.path)!)!;
    return { value: t.path, label: `${compName(ctx, t.comp)}: ${groupTitle(ctx, group)} (${t.slots} places)`, slots: t.slots };
  });

  const homeNode = ctx.model.nodes.get(resolvePath(ctx.model, home) ?? -1);
  const comps = (homeNode?.children ?? [])
    .map((c) => ctx.model.nodes.get(c))
    .filter((n): n is CompNode => n !== undefined && n.level === LEVEL.COMP)
    // A super cup cannot read itself.
    .filter((n) => !(row && partsOf(row.design).some((p) => n.short === `C${p.number}`)))
    .map((n) => ({ value: nodePath(ctx.model, n.id), label: compName(ctx, n) }));

  return {
    rows,
    open,
    parents: parents(ctx),
    leagues,
    tables,
    comps,
    project: { added: working.added, renumbered: working.renumbered, strings: working.strings.length },
  };
}
