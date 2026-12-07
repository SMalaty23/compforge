/**
 * The Builder's board (CLAUDE.md section 7.5): one competition as blocks and wires.
 *
 * Blocks are the design canvas's own: entries (from a league, named clubs, a table),
 * league tables, groups, knockout rounds, two-leg ties, draws and pots, and exits
 * (promotion, play-off, relegation, the title). Wires are advancement. The board is read
 * from the compdata model like every other screen, so it shows what the files will really
 * say, and it redraws whenever the model behind it is rebuilt.
 */
import { compOf, indexes, LEVEL, resolvePath, slotCount, TASK_COL, toInt, type CompNode } from '@compforge/engine';
import type { Ctx } from './context.ts';
import { monthSpan, ordinalRanges, plural } from './format.ts';
import { compJobs, type JobChip } from './jobs.ts';
import { fillLabel, groupTitle, sourceName } from './members.ts';
import { objectName } from './names.ts';
import { slotRoute, zoneTone, type Tone } from './routes.ts';
import { isCompetition, isDrawn, knockoutLegs, leagueLabel, stageKind, stageSchedule, stagesOf, teamGroups } from './structure.ts';
import { groupZones } from './zones.ts';

export type BlockKind = 'entry' | 'table' | 'groups' | 'knockout' | 'two-leg' | 'pots' | 'exit';

export interface FlowBlock {
  key: string;
  kind: BlockKind;
  /** The small word on the block: "Entry · from league", "League table", "Exit · promotion". */
  label: string;
  title: string;
  sub: string;
  /** Colour role of an exit and of its wire; null for everything else. */
  tone: Tone | null;
  /** One colour per place of a table, by its zones. */
  dots: Tone[];
  /** Which stage column it belongs to. Exits share one column after the last stage. */
  column: number;
  band: 'entry' | 'stage' | 'exit';
  /** Address of the stage or group behind it on the Structure board, or null. */
  focus: string | null;
  /** A board that is being put together by hand: what is still wrong with this block, in a few words. */
  problem?: string | null;
  /** What the stage or table behind it is for (SMART.md §1): its jobs and the sentence. */
  jobs?: JobChip[];
  why?: string;
}

export interface FlowWire {
  from: string;
  to: string;
  tone: Tone | null;
  /** The clubs are drawn, not taken by place. */
  drawn: boolean;
  /** Lines of advancement (or fill tasks) behind the wire. */
  count: number;
  /** A board that is being put together by hand: the wire cannot work as it is. */
  broken?: boolean;
}

export interface FlowVM {
  blocks: FlowBlock[];
  wires: FlowWire[];
  /** Number of stage columns. */
  columns: number;
}

/** A league stage with more tables than this is one "Groups" block instead of a block per table. */
const TABLES_SHOWN = 3;

const EXIT_LABELS: Readonly<Partial<Record<Tone, string>>> = {
  champion: 'Exit · title',
  promotion: 'Exit · promotion',
  playoff: 'Exit · play-off',
  relegation: 'Exit · relegation',
  'relegation-playoff': 'Exit · may go down',
  neutral: 'Stay',
};

export function flowView(ctx: Ctx, path: string): FlowVM | null {
  const id = resolvePath(ctx.model, path);
  const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!comp || !isCompetition(comp)) return null;
  const idx = indexes(ctx.model);
  const jobs = compJobs(ctx, path);
  const keyIn = (node: CompNode): string => {
    const parts: string[] = [];
    for (let n: CompNode | undefined = node; n && n.id !== comp.id; n = ctx.model.nodes.get(n.parent)) parts.unshift(n.short);
    return parts.join('/');
  };

  const blocks: FlowBlock[] = [];
  /** group id -> key of the block that stands for it. */
  const blockOf = new Map<number, string>();
  const columnOf = new Map<string, number>();

  // --- stages -------------------------------------------------------------
  const stages = stagesOf(ctx, comp);
  const holders = (stages.length > 0 ? stages : [comp]).map((stage) => ({ stage, groups: teamGroups(ctx, stage.id) })).filter((s) => s.groups.length > 0);
  holders.forEach(({ stage, groups }, column) => {
    const isStage = stage.level === LEVEL.STAGE;
    // A pre-season tournament's group carries the stage type itself.
    const kind = isStage ? stageKind(ctx, stage) : stageKind(ctx, groups[0]!);
    const name = isStage ? objectName(ctx, stage) || stage.short : '';
    const schedule = stageSchedule(ctx, stage);
    const months = schedule.firstDay !== null && schedule.lastDay !== null ? monthSpan(schedule.firstDay, schedule.lastDay) : '';
    const clubs = groups.reduce((n, g) => n + slotCount(ctx.model, g.id), 0);
    const add = (block: Omit<FlowBlock, 'column' | 'band' | 'tone'> & { tone?: Tone | null }, members: readonly CompNode[], about: CompNode): void => {
      const note = jobs?.byId.get(about.id);
      blocks.push({ tone: null, ...block, jobs: note?.chips, why: note?.why, column, band: 'stage' });
      columnOf.set(block.key, column);
      for (const g of members) blockOf.set(g.id, block.key);
    };

    if (kind === 'setup') {
      const drawn = groups.some((g) => isDrawn(ctx, g, 1));
      add({
        key: `pots:${keyIn(stage)}`, kind: 'pots', label: 'Draw / pots', title: name || (drawn ? 'Draw' : 'Pot'),
        sub: [plural(clubs, 'club'), groups.length > 1 && plural(groups.length, 'pot'), drawn && 'drawn'].filter(Boolean).join(' · '),
        dots: [], focus: keyIn(stage),
      }, groups, stage);
    } else if (kind === 'knockout') {
      const legs = knockoutLegs(ctx, stage);
      add({
        key: `ko:${keyIn(stage)}`, kind: legs === 2 ? 'two-leg' : 'knockout', label: legs === 2 ? 'Two-leg tie' : 'Knockout round', title: name,
        sub: [plural(groups.length, 'tie'), legs === 2 && 'two legs', months].filter(Boolean).join(' · '),
        dots: [], focus: keyIn(stage),
      }, groups, stage);
    } else if (groups.length <= TABLES_SHOWN) {
      for (const group of groups) {
        const title = objectName(ctx, group) || name || 'Table';
        add({
          key: `table:${keyIn(group)}`, kind: 'table', label: 'League table', title,
          sub: [plural(slotCount(ctx.model, group.id), 'club'), schedule.rounds > 0 && plural(schedule.rounds, 'matchday'), months].filter(Boolean).join(' · '),
          dots: groupZones(ctx, group).map(zoneTone), focus: keyIn(group),
        }, [group], group);
      }
    } else {
      const sizes = new Set(groups.map((g) => slotCount(ctx.model, g.id)));
      add({
        key: `groups:${keyIn(stage)}`, kind: 'groups', label: 'Groups', title: name || 'Groups',
        sub: [sizes.size === 1 ? `${groups.length} groups of ${[...sizes][0]}` : `${groups.length} groups, ${plural(clubs, 'club')}`, months].filter(Boolean).join(' · '),
        dots: [], focus: keyIn(stage),
      }, groups, stage);
    }
  });

  // --- wires between stages -------------------------------------------------
  const wires = new Map<string, FlowWire>();
  const wire = (from: string, to: string, tone: Tone | null, drawn: boolean): void => {
    const key = `${from}>${to}`;
    const w = wires.get(key) ?? { from, to, tone, drawn: false, count: 0 };
    w.count++;
    if (drawn) w.drawn = true;
    wires.set(key, w);
  };
  /** Table places that come in from another competition, by the block they land in. */
  const fromOutside = new Map<string, { source: CompNode; target: string; places: number[] }>();
  for (const [groupId, key] of blockOf) {
    const group = ctx.model.nodes.get(groupId)!;
    for (const row of idx.advFrom.get(groupId) ?? []) {
      const to = blockOf.get(toInt(row[2]));
      if (to !== undefined && to !== key) wire(key, to, null, isDrawn(ctx, group, toInt(row[1])));
    }
    for (const row of idx.advTo.get(groupId) ?? []) {
      const source = ctx.model.nodes.get(toInt(row[0]));
      if (!source || blockOf.has(source.id)) continue;
      const k = `${source.id}>${key}`;
      const entry = fromOutside.get(k) ?? { source, target: key, places: [] };
      entry.places.push(toInt(row[1]));
      fromOutside.set(k, entry);
    }
  }

  // --- entries ----------------------------------------------------------------
  const entry = (key: string, label: string, title: string, sub: string, target: string): void => {
    if (!blocks.some((b) => b.key === key)) {
      blocks.push({ key, kind: 'entry', label, title, sub, tone: null, dots: [], column: columnOf.get(target) ?? 0, band: 'entry', focus: null });
    }
    wire(key, target, null, false);
  };
  const named = new Map<string, number>();
  for (const row of idx.tasks.get(comp.id) ?? []) {
    const action = row[TASK_COL.action] ?? '';
    if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
    const target = blockOf.get(toInt(row[TASK_COL.target]));
    if (target === undefined) continue;
    if (action === 'FillWithTeam') {
      named.set(target, (named.get(target) ?? 0) + 1);
    } else if (action === 'FillFromLeague' || action === 'FillFromLeagueInOrder') {
      const league = toInt(row[TASK_COL.p1]);
      const clubs = ctx.links.get(league)?.length ?? 0;
      entry(`entry:league:${league}>${target}`, 'Entry · from league', leagueLabel(ctx, league), clubs > 0 ? `${plural(clubs, 'club')} in the database` : 'no clubs in the database yet', target);
    } else if (action === 'FillFromLeagueMaxFromCountry') {
      // Not the whole league: its next clubs, while its country has fewer than the cap in the competition (ENTRY.md §2.7).
      const league = toInt(row[TASK_COL.p1]);
      entry(`entry:capped:${league}:${row[TASK_COL.p2]}:${row[TASK_COL.p3]}>${target}`, 'Entry · top N of league, cap per nation', leagueLabel(ctx, league), `the next ${row[TASK_COL.p2]}, at most ${row[TASK_COL.p3]} of its country`, target);
    } else {
      const table = action === 'FillFromCompTable' || action === 'FillFromCompTableBackupLeague';
      entry(`entry:${action}:${row[TASK_COL.p1]}:${row[TASK_COL.p2]}:${row[TASK_COL.p3]}>${target}`, table ? 'Entry · from a table' : 'Entry', fillLabel(ctx, row) ?? action, action, target);
    }
  }
  for (const [target, count] of named) entry(`entry:clubs>${target}`, 'Entry · fixed clubs', plural(count, 'named club'), 'FillWithTeam', target);
  for (const { source, target, places } of fromOutside.values()) {
    const other = compOf(ctx.model, source.id);
    entry(`entry:table:${source.id}>${target}`, 'Entry · from a table', `${ordinalRanges(places)} of ${sourceName(ctx, source, comp)}`, other && other.id !== comp.id ? 'by advancement' : groupTitle(ctx, source), target);
  }

  // --- exits --------------------------------------------------------------------
  const exitColumn = holders.length;
  for (const [groupId, key] of blockOf) {
    const block = blocks.find((b) => b.key === key)!;
    if (block.kind === 'pots' || block.kind === 'groups') continue;
    const zones = groupZones(ctx, ctx.model.nodes.get(groupId)!);
    const exits = new Map<string, { tone: Tone; text: string; places: number[] }>();
    let stay: number[] = [];
    for (const zone of zones) {
      // A place that moves on inside this competition is a wire, not an exit.
      if (zone.advances.some((a) => a.sameComp)) continue;
      const tone = zoneTone(zone);
      if (tone === 'neutral') {
        stay.push(zone.position);
        continue;
      }
      const text = slotRoute(ctx, comp, zone).text;
      const k = `${tone}|${text}`;
      const e = exits.get(k) ?? { tone, text, places: [] };
      e.places.push(zone.position);
      exits.set(k, e);
    }
    // In a knockout tie the loser is out; only what the winner gets is an exit.
    if (block.kind === 'knockout' || block.kind === 'two-leg') stay = [];
    if (exits.size === 0) continue;
    for (const [k, e] of exits) {
      const exitKey = `exit:${k}@${key}`;
      blocks.push({
        key: exitKey, kind: 'exit', label: EXIT_LABELS[e.tone] ?? 'Exit', title: e.text || 'Leaves the competition',
        sub: block.kind === 'table' ? `${ordinalRanges(e.places)} · ${plural(e.places.length, 'club')}` : 'the winner',
        tone: e.tone, dots: [], column: exitColumn, band: 'exit', focus: null,
      });
      wires.set(`${key}>${exitKey}`, { from: key, to: exitKey, tone: e.tone, drawn: false, count: e.places.length });
    }
    // Who stays is only worth a block when somebody leaves: with a title and nothing else, the rest is everyone.
    const moves = [...exits.values()].some((e) => e.tone !== 'champion');
    if (stay.length > 0 && moves) {
      const exitKey = `exit:stay@${key}`;
      blocks.push({
        key: exitKey, kind: 'exit', label: 'Stay', title: 'Stay in the league', sub: `${ordinalRanges(stay)} · ${plural(stay.length, 'club')}`,
        tone: 'neutral', dots: [], column: exitColumn, band: 'exit', focus: null,
      });
      wires.set(`${key}>${exitKey}`, { from: key, to: exitKey, tone: 'neutral', drawn: false, count: stay.length });
    }
  }

  return { blocks, wires: [...wires.values()], columns: holders.length };
}
