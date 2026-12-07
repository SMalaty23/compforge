/**
 * The Structure board (CLAUDE.md section 7): a competition as stages in columns, the groups
 * of each stage as cards, and a line wherever advancement.txt sends teams from one group to
 * another. It is the shape of the files made visible, so stage types and settings are given
 * as they are written (`KO2LEGS`, `ROUND16`); names still come from the language strings.
 *
 * Clicking a stage or a group focuses it: the inspector then lists what arrives, what
 * leaves, the object's own settings and its exact lines in every file.
 */
import {
  compOf, indexes, LEVEL, nodePath, REF_KEYS, resolvePath, setting, slotCount, subtreeIds, TASK_COL, toInt,
  type CompNode,
} from '@compforge/engine';
import { linesAbout, type CompdataFile } from './compdata.ts';
import { competitionView, type Crumb } from './competition.ts';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { ordinal, plural } from './format.ts';
import { compJobs, type JobChip } from './jobs.ts';
import { fillLabel, groupTitle, isKnockout, sourceLabel, sourceName } from './members.ts';
import { compName, objectName } from './names.ts';
import { zoneTone, type Tone } from './routes.ts';
import {
  isCompetition, isDrawn, knockoutLegs, stageKind, stageOf, stagesOf, teamGroups, type CompRef, type StageKind,
} from './structure.ts';
import { groupZones } from './zones.ts';

export type CardKind = 'table' | 'tie' | 'pot' | 'group';

export interface BoardCard {
  id: number;
  /** The card's address inside the competition (`S3/G1`), used to focus it. */
  key: string;
  short: string;
  /** The group's own name, or '' when the files give it none. */
  name: string;
  kind: CardKind;
  slots: number;
  /** "20 slots", "2 games a pair". */
  detail: string[];
  /** What comes in from outside this competition: a league, another competition's table, named clubs. */
  arrives: string[];
  /** Other competitions it sends teams to. */
  leaves: string[];
  /** One colour per slot for a table, by its zones. Empty for anything else and for very large tables. */
  dots: Tone[];
  /** What it is for (SMART.md §1): its jobs, the one that says most first, and the sentence. */
  jobs: JobChip[];
  why: string;
}

export interface BoardColumn {
  /** The stage, or the competition itself for a pre-season tournament whose groups have no stage. */
  id: number;
  key: string;
  short: string;
  /** The stage's name, or '' when the files give it none. */
  name: string;
  kind: StageKind;
  /** Its own `match_stagetype` and `match_matchsituation`, as written. */
  tags: string[];
  /** What the stage is for: its jobs and the sentence. */
  jobs: JobChip[];
  why: string;
  cards: BoardCard[];
}

export interface BoardEdge {
  from: number;
  to: number;
  /** Lines of advancement.txt behind this one line. */
  count: number;
  /** At least one of them is a draw. */
  drawn: boolean;
}

export interface BoardVM {
  ref: CompRef;
  crumbs: Crumb[];
  columns: BoardColumn[];
  /** Advancement between two groups of this competition. */
  edges: BoardEdge[];
  /** "16 stages · 106 groups · 123 lines of advancement". */
  summary: string[];
  /** "5 setup stages · 12 pass-throughs · nothing dead". */
  smart: string[];
}

/** A table shows a dot per slot up to this many. */
const MAX_DOTS = 40;

function keyOf(ctx: Ctx, comp: CompNode, node: CompNode): string {
  if (node.id === comp.id) return '';
  return nodePath(ctx.model, node.id).slice(nodePath(ctx.model, comp.id).length + 1);
}

function cardKind(ctx: Ctx, group: CompNode, column: StageKind): CardKind {
  if (column === 'setup') return 'pot';
  if (slotCount(ctx.model, group.id) === 2 && isKnockout(ctx, group)) return 'tie';
  return column === 'league' || stageKind(ctx, group) === 'league' ? 'table' : 'group';
}

function countLabels(counts: ReadonlyMap<string, number>): string[] {
  return [...counts].map(([name, n]) => (n > 1 ? `${name} (${n})` : name));
}

function cardOf(ctx: Ctx, comp: CompNode, group: CompNode, column: CompNode, columnKind: StageKind): BoardCard {
  const idx = indexes(ctx.model);
  const note = compJobs(ctx, nodePath(ctx.model, comp.id))?.byId.get(group.id);
  const slots = slotCount(ctx.model, group.id);
  const kind = cardKind(ctx, group, columnKind);

  const detail = [plural(slots, 'slot')];
  const games = toInt(setting(ctx.model, group.id, 'num_games'));
  const legs = kind === 'tie' ? knockoutLegs(ctx, column) : null;
  if (legs !== null) detail.push(legs === 1 ? 'one leg' : 'two legs');
  // `num_games` is how many times each pair meets (CLAUDE.md section 4.2).
  else if (kind === 'table' && games >= 1) detail.push(`${plural(games, 'game')} a pair`);

  const arrives: string[] = [];
  let named = 0;
  for (const row of idx.tasksTarget.get(group.id) ?? []) {
    const action = row[TASK_COL.action] ?? '';
    if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
    if (action === 'FillWithTeam') {
      named++;
      continue;
    }
    const label = fillLabel(ctx, row) ?? action;
    if (!arrives.includes(label)) arrives.push(label);
  }
  if (named > 0) arrives.push(plural(named, 'named club'));
  const fromOutside = new Map<string, number>();
  for (const row of idx.advTo.get(group.id) ?? []) {
    const other = compOf(ctx.model, toInt(row[0]));
    if (other && other.id !== comp.id) fromOutside.set(compName(ctx, other), (fromOutside.get(compName(ctx, other)) ?? 0) + 1);
  }
  arrives.push(...countLabels(fromOutside));

  const toOutside = new Map<string, number>();
  for (const row of idx.advFrom.get(group.id) ?? []) {
    const other = compOf(ctx.model, toInt(row[2]));
    if (other && other.id !== comp.id) toOutside.set(compName(ctx, other), (toOutside.get(compName(ctx, other)) ?? 0) + 1);
  }

  const parent = ctx.model.nodes.get(group.parent);
  const section = parent?.level === LEVEL.GROUP ? objectName(ctx, parent) : '';
  const own = objectName(ctx, group);
  return {
    id: group.id,
    key: keyOf(ctx, comp, group),
    short: group.short,
    // MLS names a conference's section and the ties inside it alike; once is enough.
    name: [section, own].filter((s, i, all) => s !== '' && all.indexOf(s) === i).join(', '),
    kind,
    slots,
    detail,
    arrives,
    leaves: countLabels(toOutside),
    dots: kind === 'table' && slots <= MAX_DOTS ? groupZones(ctx, group).map(zoneTone) : [],
    jobs: note?.chips ?? [],
    why: note?.why ?? '',
  };
}

function columnOf(ctx: Ctx, comp: CompNode, stage: CompNode): BoardColumn {
  const isStage = stage.level === LEVEL.STAGE;
  const kind = isStage ? stageKind(ctx, stage) : 'other';
  const tags = isStage
    ? [setting(ctx.model, stage.id, 'match_stagetype'), setting(ctx.model, stage.id, 'match_matchsituation')].filter((t): t is string => t !== undefined && t !== '')
    : [];
  // A pre-season tournament's groups hang off the competition itself; only its direct groups are its cards.
  const groups = teamGroups(ctx, stage.id);
  const note = compJobs(ctx, nodePath(ctx.model, comp.id))?.byId.get(stage.id);
  return {
    id: stage.id,
    key: keyOf(ctx, comp, stage),
    short: isStage ? stage.short : '',
    name: isStage ? objectName(ctx, stage) : '',
    kind,
    tags,
    jobs: note?.chips ?? [],
    why: note?.why ?? '',
    cards: groups.map((g) => cardOf(ctx, comp, g, stage, kind)),
  };
}

/** The analyzer's counts for a competition, in words. */
function smartSummary(ctx: Ctx, path: string): string[] {
  const jobs = compJobs(ctx, path);
  if (!jobs) return [];
  return [
    jobs.setupStages === 0 ? 'no setup stage' : plural(jobs.setupStages, 'setup stage'),
    jobs.passThroughs === 0 ? 'no pass-through' : plural(jobs.passThroughs, 'pass-through'),
    jobs.dead === 0 ? 'nothing dead' : `${jobs.dead} dead`,
  ];
}

export function boardView(ctx: Ctx, path: string): BoardVM | null {
  return cached(ctx, `board:${path}`, () => {
    const id = resolvePath(ctx.model, path);
    const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
    const competition = competitionView(ctx, path);
    if (!comp || !isCompetition(comp) || !competition) return null;

    const stages = stagesOf(ctx, comp);
    const columns = (stages.length > 0 ? stages : [comp]).map((s) => columnOf(ctx, comp, s));
    const onBoard = new Set(columns.flatMap((c) => c.cards.map((card) => card.id)));

    const idx = indexes(ctx.model);
    const edges = new Map<string, BoardEdge>();
    let rows = 0;
    for (const from of onBoard) {
      const group = ctx.model.nodes.get(from)!;
      for (const row of idx.advFrom.get(from) ?? []) {
        const to = toInt(row[2]);
        if (!onBoard.has(to)) continue;
        rows++;
        const edge = edges.get(`${from}>${to}`) ?? { from, to, count: 0, drawn: false };
        edge.count++;
        if (isDrawn(ctx, group, toInt(row[1]))) edge.drawn = true;
        edges.set(`${from}>${to}`, edge);
      }
    }

    return {
      ref: competition.ref,
      crumbs: competition.crumbs,
      columns,
      edges: [...edges.values()],
      summary: [
        stages.length > 0 ? plural(stages.length, 'stage') : 'no stages',
        plural(onBoard.size, 'group'),
        `${plural(rows, 'line')} of advancement`,
      ],
      smart: smartSummary(ctx, path),
    };
  });
}

// ---------------------------------------------------------------------------
// the inspector
// ---------------------------------------------------------------------------

export interface FlowLine {
  text: string;
  /** The board address of the other end, when it is on this board. */
  key: string | null;
}

export interface SettingLine {
  key: string;
  value: string;
  /** What a compobj-id value points at ("Champ Play-Offs", "First Stage"), or null for any other value. */
  refers: string | null;
}

export interface InspectorVM {
  id: number;
  key: string;
  level: 'stage' | 'group';
  /** "S3 · Round 1" or "S3 / G1 · Group A". */
  code: string;
  name: string;
  facts: string[];
  /** What it is for: its jobs and the sentence. */
  jobs: JobChip[];
  why: string;
  arrives: FlowLine[];
  leaves: FlowLine[];
  /** Flow lines left out of the two lists because there are too many to read. */
  moreArrives: number;
  moreLeaves: number;
  settings: SettingLine[];
  /** The object's own lines and the lines of other objects that point at it. */
  files: CompdataFile[];
}

/** A list in the inspector shows this many lines before it says "and n more". */
const FLOW_LINES = 12;

/** What a compobj id stands for, in words: the competition, or a stage or group with its competition when that is another one. */
function describeObject(ctx: Ctx, viewer: CompNode, id: number): string | null {
  const node = ctx.model.nodes.get(id);
  if (!node) return null;
  if (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL) return compName(ctx, node);
  if (node.level === LEVEL.GROUP) return sourceName(ctx, node, viewer);
  const name = objectName(ctx, node) || node.short;
  const comp = compOf(ctx.model, node.id);
  return comp && comp.id !== viewer.id ? `${compName(ctx, comp)}, ${name}` : name;
}

export function inspectorView(ctx: Ctx, path: string, focus: string | null): InspectorVM | null {
  if (focus === null || focus === '') return null;
  const compId = resolvePath(ctx.model, path);
  const comp = compId === undefined ? undefined : ctx.model.nodes.get(compId);
  const id = resolvePath(ctx.model, `${path}/${focus}`);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!comp || !isCompetition(comp) || !node || (node.level !== LEVEL.STAGE && node.level !== LEVEL.GROUP)) return null;
  if (compOf(ctx.model, node.id)?.id !== comp.id) return null;

  const idx = indexes(ctx.model);
  const keyIn = (other: number): string | null => {
    const target = ctx.model.nodes.get(other);
    return target && compOf(ctx.model, other)?.id === comp.id ? keyOf(ctx, comp, target) : null;
  };

  const facts: string[] = [];
  const arrives: FlowLine[] = [];
  const leaves: FlowLine[] = [];
  if (node.level === LEVEL.GROUP) {
    const slots = slotCount(ctx.model, node.id);
    facts.push(plural(slots, 'slot'));
    for (const row of idx.tasksTarget.get(node.id) ?? []) {
      const action = row[TASK_COL.action] ?? '';
      if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
      const label = action === 'FillWithTeam' ? `slot ${row[TASK_COL.p1]}: team ${row[TASK_COL.p2]}` : fillLabel(ctx, row);
      arrives.push({ text: label === null ? action : `${action}: ${label}`, key: null });
    }
    const into = [...(idx.advTo.get(node.id) ?? [])].sort((a, b) => toInt(a[3]) - toInt(b[3]));
    for (const row of into) {
      const from = ctx.model.nodes.get(toInt(row[0]));
      if (!from) continue;
      arrives.push({ text: `Slot ${row[3]}: ${sourceLabel(ctx, from, toInt(row[1]), comp)}`, key: keyIn(from.id) });
    }
    // By place, first place first; draws (position 0) after the places.
    const out = [...(idx.advFrom.get(node.id) ?? [])].sort((a, b) => (toInt(a[1]) || Infinity) - (toInt(b[1]) || Infinity));
    for (const row of out) {
      const to = ctx.model.nodes.get(toInt(row[2]));
      if (!to) continue;
      const position = toInt(row[1]);
      // A stage that shuffles first hands out no fixed place, whatever position the line names.
      const who = isDrawn(ctx, node, position) ? 'Drawn' : slots === 2 && isKnockout(ctx, node) && position <= 2 ? (position === 1 ? 'Winner' : 'Loser') : ordinal(position);
      leaves.push({ text: `${who}: ${sourceName(ctx, to, comp)}, slot ${row[3]}`, key: keyIn(to.id) });
    }
  } else {
    const groups = teamGroups(ctx, node.id);
    facts.push(plural(groups.length, 'group'), plural(groups.reduce((n, g) => n + slotCount(ctx.model, g.id), 0), 'slot'));
    const schedule = idx.schedule.get(node.id)?.length ?? 0;
    if (schedule > 0) facts.push(`${plural(schedule, 'line')} of schedule`);
    // A stage's flows are its groups' advancement, counted by the stage (or the competition) at the other end.
    const inside = new Set(groups.map((g) => g.id));
    const tally = (rows: (group: number) => readonly (readonly string[])[], column: 0 | 2): FlowLine[] => {
      const ends = new Map<number, { node: CompNode; lines: number }>();
      for (const group of inside) {
        for (const row of rows(group)) {
          const other = ctx.model.nodes.get(toInt(row[column]));
          if (!other || inside.has(other.id)) continue;
          const otherComp = compOf(ctx.model, other.id);
          const end = otherComp && otherComp.id !== comp.id ? otherComp : stageOf(ctx, other.id) ?? other;
          const entry = ends.get(end.id) ?? { node: end, lines: 0 };
          entry.lines++;
          ends.set(end.id, entry);
        }
      }
      return [...ends.values()].map(({ node: end, lines }) => ({
        text: `${describeObject(ctx, comp, end.id) ?? end.short}: ${plural(lines, 'line')}`,
        key: keyIn(end.id),
      }));
    };
    arrives.push(...tally((group) => idx.advTo.get(group) ?? [], 0));
    leaves.push(...tally((group) => idx.advFrom.get(group) ?? [], 2));
  }

  const settings = (idx.settings.get(node.id) ?? []).map((row): SettingLine => {
    const key = row[1] ?? '';
    const value = row[2] ?? '';
    return { key, value, refers: REF_KEYS.has(key) ? describeObject(ctx, comp, toInt(value)) : null };
  });

  const stage = node.level === LEVEL.STAGE ? node : null;
  const code = keyOf(ctx, comp, node).split('/').join(' / ');
  return {
    id: node.id,
    key: keyOf(ctx, comp, node),
    level: node.level === LEVEL.STAGE ? 'stage' : 'group',
    code,
    name: stage ? objectName(ctx, stage) : groupTitle(ctx, node),
    facts,
    jobs: compJobs(ctx, path)?.byId.get(node.id)?.chips ?? [],
    why: compJobs(ctx, path)?.byId.get(node.id)?.why ?? '',
    arrives: arrives.slice(0, FLOW_LINES),
    leaves: leaves.slice(0, FLOW_LINES),
    moreArrives: Math.max(0, arrives.length - FLOW_LINES),
    moreLeaves: Math.max(0, leaves.length - FLOW_LINES),
    settings,
    files: linesAbout(ctx, new Set(node.level === LEVEL.STAGE ? [node.id] : subtreeIds(ctx.model, node.id))),
  };
}
