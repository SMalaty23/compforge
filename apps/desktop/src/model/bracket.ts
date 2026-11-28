/**
 * The Bracket screen's view model (CLAUDE.md section 7.3): the knockout rounds of one
 * competition as ties that know where their sides come from and where the winner goes.
 *
 * Everything is read from confirmed facts: a knockout stage is one whose own
 * `match_stagetype` is KO1LEG or KO2LEGS; a tie is a group of two slots; position 1 of a tie
 * is the winner and position 2 the loser; advancement position 0 and a setup stage with
 * `advance_randomdraw 1` are draws. No results exist before the simulator (M4), so a side is
 * a club only when the files name it or when it holds a league place today.
 */
import {
  compOf, indexes, nodePath, resolvePath, setting, TASK_COL, toInt, type CompNode,
} from '@compforge/engine';
import { competitionView, type Crumb } from './competition.ts';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { monthSpan, ordinalRanges, plural } from './format.ts';
import { groupMembers, groupTitle, isKnockout, sourceName, type Club } from './members.ts';
import { compName, objectName } from './names.ts';
import { slotRoute } from './routes.ts';
import {
  isCompetition, knockoutLegs, leagueLabel, stageKind, stageOf, stageSchedule, stagesOf, teamGroups, type CompRef,
} from './structure.ts';
import { entryRound } from './world.ts';
import { groupZones } from './zones.ts';

/** Where one side of a tie comes from. */
export type SideFrom =
  /** A task names the club. */
  | { kind: 'club' }
  /** A place in a league or group table. */
  | { kind: 'table' }
  /** The winner or the loser of another tie of this competition. */
  | { kind: 'winner' | 'loser'; tie: number }
  /** A setup pot: drawn at random, or a fixed place in it. */
  | { kind: 'pot'; drawn: boolean }
  /** Nothing fills this slot. */
  | { kind: 'open' };

export interface BracketSide {
  club: Club | null;
  /** The club only holds the place today. */
  provisional: boolean;
  /** Where the side comes from, in words. Null when a task names the club outright. */
  source: string | null;
  from: SideFrom;
}

export interface BracketTie {
  id: number;
  /** The group's own name ("3 v 6"), else "Tie 2". */
  label: string;
  sides: BracketSide[];
  /** The tie the winner goes to and the slot it takes there, when advancement names a tie directly. */
  winnerTo: number | null;
  winnerSlot: number | null;
  /** Where the loser goes when it is not out (a play-in, a third-place match). */
  loserTo: number | null;
  /** What the winner gets, in words: the next round, "Champion", "Promoted to ...". '' when nothing is recorded. */
  winnerGets: string;
}

export interface BracketRound {
  id: number;
  /** The stage's short name (`S7`), used to address the round in the URL. */
  short: string;
  name: string;
  legs: 1 | 2 | null;
  ties: BracketTie[];
  /** "Jan", "Apr – May", or '' without schedule rows. */
  months: string;
  /** Its sides come out of a draw. */
  drawn: boolean;
  /** Every side is the loser of an earlier tie: a third-place match. It sits beside the bracket, not in it. */
  consolation: boolean;
  /** Who joins the competition at this round. */
  entering: string[];
  /** Slots of this round with no source, and slots that advancement fills twice. */
  open: number;
  doubled: number;
}

export interface BracketVM {
  ref: CompRef;
  crumbs: Crumb[];
  /** "Knockout · one leg · a draw before every round". */
  summary: string[];
  rounds: BracketRound[];
  /** Table stages of the same competition (a league phase, groups), so it is clear what comes before the knockout. */
  tables: { name: string; summary: string }[];
  /** What the last round's winner gets and which competitions take it next season. */
  winner: string[];
  /** The round the bracket opens on: the earliest one that still fits a TV bracket. */
  defaultStart: number;
}

function potIsDrawn(ctx: Ctx, pot: CompNode, position: number): boolean {
  if (position === 0) return true;
  const stage = stageOf(ctx, pot.id);
  return stage !== null && setting(ctx.model, stage.id, 'advance_randomdraw') === '1';
}

function fillLabel(ctx: Ctx, row: readonly string[]): string | null {
  const action = row[TASK_COL.action] ?? '';
  const p1 = toInt(row[TASK_COL.p1]);
  switch (action) {
    case 'FillFromLeague':
    case 'FillFromLeagueInOrder':
    case 'FillFromLeagueMaxFromCountry':
      return leagueLabel(ctx, p1);
    case 'FillFromCompTable':
    case 'FillFromCompTableBackupLeague': {
      const source = ctx.model.nodes.get(p1);
      const n = toInt(row[action === 'FillFromCompTable' ? TASK_COL.p2 : TASK_COL.p3]);
      const name = source ? compName(ctx, source) : `#${row[TASK_COL.p1]}`;
      return n === 1 ? `1st of ${name} last season` : `first ${n} of ${name} last season`;
    }
    case 'FillFromCompTablePosBackupSameLeague': {
      const source = ctx.model.nodes.get(p1);
      return `from the ${source ? compName(ctx, source) : `#${row[TASK_COL.p1]}`} table`;
    }
    case 'FillFromTopCoefficientCountry':
    case 'FillFromTopYear5CoefficientCountry':
      return 'clubs by country coefficient rank';
    case 'FillFromSpecialTeamsWithNation':
      return 'special teams';
    default:
      return null;
  }
}

/** Who joins at each round: the season-start fills whose teams first play there. Keyed by stage id. */
function entries(ctx: Ctx, comp: CompNode): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const named = new Map<number, number>();
  const add = (stageId: number, label: string): void => {
    const list = out.get(stageId) ?? [];
    if (!list.includes(label)) list.push(label);
    out.set(stageId, list);
  };
  for (const row of indexes(ctx.model).tasks.get(comp.id) ?? []) {
    const action = row[TASK_COL.action] ?? '';
    if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
    const target = ctx.model.nodes.get(toInt(row[TASK_COL.target]));
    const round = target ? entryRound(ctx, target) : null;
    if (!round) continue;
    if (action === 'FillWithTeam') {
      named.set(round.id, (named.get(round.id) ?? 0) + 1);
      continue;
    }
    const label = fillLabel(ctx, row);
    if (label !== null) add(round.id, label);
  }
  for (const [stageId, count] of named) add(stageId, plural(count, 'named club'));
  return out;
}

function tieOf(ctx: Ctx, comp: CompNode, group: CompNode, index: number, tieIds: ReadonlySet<number>): BracketTie & { tablePlaces: Map<number, number[]> } {
  const idx = indexes(ctx.model);
  const resolved = groupMembers(ctx, group);
  const tablePlaces = new Map<number, number[]>();
  const sides = resolved.members.map((member, i): BracketSide => {
    const row = (idx.advTo.get(group.id) ?? []).find((r) => toInt(r[3]) === i + 1);
    if (!row) {
      const filled = member.club !== null || member.source !== null;
      return { club: member.club, provisional: member.provisional, source: member.source, from: filled ? { kind: 'club' } : { kind: 'open' } };
    }
    const from = ctx.model.nodes.get(toInt(row[0]));
    const position = toInt(row[1]);
    if (!from) return { club: null, provisional: false, source: member.source, from: { kind: 'open' } };
    if (tieIds.has(from.id) && (position === 1 || position === 2)) {
      return { club: null, provisional: false, source: member.source, from: { kind: position === 1 ? 'winner' : 'loser', tie: from.id } };
    }
    const stage = stageOf(ctx, from.id);
    if (stage !== null && stageKind(ctx, stage) === 'setup') {
      const drawn = potIsDrawn(ctx, from, position);
      // A pot that is shuffled before it is read hands out no fixed place, so "3rd of the pot" would mislead.
      return { club: null, provisional: false, source: drawn ? `Drawn from ${groupTitle(ctx, from)}` : member.source, from: { kind: 'pot', drawn } };
    }
    const places = tablePlaces.get(from.id) ?? [];
    places.push(position);
    tablePlaces.set(from.id, places);
    return { club: member.club, provisional: member.provisional, source: member.source, from: { kind: 'table' } };
  });

  const [first, second] = groupZones(ctx, group);
  const target = (zone: typeof first): { tie: number; slot: number } | null => {
    const direct = zone?.advances.find((a) => tieIds.has(a.toGroup));
    return direct ? { tie: direct.toGroup, slot: direct.slot } : null;
  };
  const winner = target(first);
  return {
    id: group.id,
    label: objectName(ctx, group) || `Tie ${index + 1}`,
    sides,
    winnerTo: winner?.tie ?? null,
    winnerSlot: winner?.slot ?? null,
    loserTo: target(second)?.tie ?? null,
    winnerGets: first ? slotRoute(ctx, comp, first).text : '',
    tablePlaces,
  };
}

/** The rounds, in stage order. A knockout stage whose groups are not all two-team ties is left to the Competition screen. */
function roundsOf(ctx: Ctx, comp: CompNode): BracketRound[] {
  const stages = stagesOf(ctx, comp)
    .filter((s) => stageKind(ctx, s) === 'knockout')
    .map((stage) => ({ stage, groups: teamGroups(ctx, stage.id) }))
    .filter((s) => s.groups.length > 0 && s.groups.every((g) => indexes(ctx.model).standings.get(g.id)?.length === 2 && isKnockout(ctx, g)));
  const tieIds = new Set(stages.flatMap((s) => s.groups.map((g) => g.id)));
  const joining = entries(ctx, comp);
  const idx = indexes(ctx.model);

  return stages.map(({ stage, groups }): BracketRound => {
    const ties = groups.map((g, i) => tieOf(ctx, comp, g, i, tieIds));
    const schedule = stageSchedule(ctx, stage);
    const entering = [...(joining.get(stage.id) ?? [])];
    // Table places that enter here: "3rd – 4th of EFL Championship".
    const places = new Map<number, number[]>();
    for (const tie of ties) {
      for (const [groupId, list] of tie.tablePlaces) places.set(groupId, [...(places.get(groupId) ?? []), ...list]);
    }
    // Twelve World Cup groups that each send their top two are said once, not twelve times.
    const byStage = new Map<string, { stage: CompNode | null; places: string; groups: CompNode[] }>();
    for (const [groupId, list] of places) {
      const from = ctx.model.nodes.get(groupId)!;
      const fromStage = stageOf(ctx, from.id);
      const range = ordinalRanges(list);
      const key = `${fromStage?.id ?? from.id}|${range}`;
      const entry = byStage.get(key) ?? { stage: fromStage, places: range, groups: [] };
      entry.groups.push(from);
      byStage.set(key, entry);
    }
    for (const { stage: fromStage, places: range, groups: fromGroups } of byStage.values()) {
      if (fromGroups.length >= 3 && fromStage) {
        const stageName = objectName(ctx, fromStage) || fromStage.short;
        const other = compOf(ctx.model, fromStage.id);
        const where = other && other.id !== comp.id ? `${compName(ctx, other)}, ${stageName}` : stageName;
        entering.push(`${range} of each of the ${fromGroups.length} groups of ${where}`);
      } else {
        for (const from of fromGroups) entering.push(`${range} of ${sourceName(ctx, from, comp)}`);
      }
    }

    let open = 0;
    let doubled = 0;
    for (const group of groups) {
      const filledByTask = (idx.tasksTarget.get(group.id) ?? []).some((r) => (r[TASK_COL.action] ?? '').startsWith('Fill'));
      for (const slot of [1, 2]) {
        const sources = (idx.advTo.get(group.id) ?? []).filter((r) => toInt(r[3]) === slot).length;
        if (sources === 0 && !filledByTask) open++;
        if (sources > 1) doubled++;
      }
    }

    const all = ties.flatMap((t) => t.sides);
    return {
      id: stage.id,
      short: stage.short,
      name: objectName(ctx, stage) || stage.short,
      legs: knockoutLegs(ctx, stage),
      ties: ties.map(({ tablePlaces: _places, ...tie }) => tie),
      months: schedule.firstDay !== null && schedule.lastDay !== null ? monthSpan(schedule.firstDay, schedule.lastDay) : '',
      drawn: all.some((s) => s.from.kind === 'pot' && s.from.drawn),
      consolation: all.length > 0 && all.every((s) => s.from.kind === 'loser'),
      entering,
      open,
      doubled,
    };
  });
}

/** A TV bracket shows at most this many ties in its first round (four a side). */
const TIES_ON_SCREEN = 8;
/** A competition with no more ties than this is shown whole. */
const SMALL_BRACKET = 16;

/** The rounds that make up the bracket proper, from `start` on: third-place matches sit beside it. */
export function mainRounds(rounds: readonly BracketRound[], start: number): number[] {
  return rounds.map((_, i) => i).filter((i) => i >= start && !rounds[i]!.consolation);
}

/** True when the rounds from `start` halve down to a single final: 8, 4, 2, 1. */
export function halvesToFinal(rounds: readonly BracketRound[], start: number): boolean {
  const counts = mainRounds(rounds, start).map((i) => rounds[i]!.ties.length);
  if (counts.length === 0 || counts[counts.length - 1] !== 1) return false;
  return counts.every((count, i) => i === counts.length - 1 || count === 2 * counts[i + 1]!);
}

/** The round the bracket opens on. */
export function defaultStart(rounds: readonly BracketRound[]): number {
  const total = rounds.reduce((n, r) => n + r.ties.length, 0);
  if (total <= SMALL_BRACKET) return 0;
  for (let i = 0; i < rounds.length; i++) {
    if (!rounds[i]!.consolation && rounds[i]!.ties.length <= TIES_ON_SCREEN && halvesToFinal(rounds, i)) return i;
  }
  // Nothing halves cleanly: open on the last few rounds so the screen is not a wall of early ties.
  let start = rounds.length - 1;
  let shown = 0;
  while (start > 0 && shown + rounds[start - 1]!.ties.length <= SMALL_BRACKET) {
    shown += rounds[start - 1]!.ties.length;
    start--;
  }
  return Math.max(0, start);
}

export function bracketView(ctx: Ctx, path: string): BracketVM | null {
  return cached(ctx, `bracket:${path}`, () => {
    const id = resolvePath(ctx.model, path);
    const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
    const competition = competitionView(ctx, path);
    if (!comp || !isCompetition(comp) || !competition) return null;

    const rounds = roundsOf(ctx, comp);
    const main = rounds.filter((r) => !r.consolation);
    const summary: string[] = [];
    if (rounds.length > 0) {
      summary.push(plural(main.length, 'knockout round'));
      const legs = new Set(main.map((r) => r.legs));
      summary.push(legs.size === 1 ? (legs.has(2) ? 'two legs' : 'one leg') : 'one and two legs');
      const drawn = main.filter((r) => r.drawn).length;
      if (drawn === main.length) summary.push(main.length === 1 ? 'drawn' : 'a draw before every round');
      else if (drawn > 0) summary.push(`a draw before ${plural(drawn, 'round')}`);
    }

    const winner: string[] = [];
    const final = main[main.length - 1]?.ties[0];
    if (final && final.winnerGets !== '') winner.push(final.winnerGets);
    // The competitions that read this one's final table next season (FillFromCompTable, first n teams).
    for (const card of competition.leads.flatMap((s) => s.cards)) {
      if (card.range !== 'Final table') continue;
      winner.push(card.count === '' ? card.to : `${card.to} (${card.count} of the final table)`);
    }

    return {
      ref: competition.ref,
      crumbs: competition.crumbs,
      summary,
      rounds,
      tables: competition.stages.filter((s) => s.tables.length > 0).map((s) => ({ name: s.name, summary: s.summary })),
      winner,
      defaultStart: defaultStart(rounds),
    };
  });
}

/** Whether a competition has anything to show on the Bracket screen. */
export function hasBracket(ctx: Ctx, path: string): boolean {
  return (bracketView(ctx, path)?.rounds.length ?? 0) > 0;
}

/**
 * The competition the Bracket tab opens on: the remembered one when it has knockout rounds,
 * else the first cup under the same nation or confederation, else the first competition in
 * the tree that has any.
 */
export function defaultBracketPath(ctx: Ctx, remembered: string | null, worldKey: string | null): string | null {
  if (remembered !== null && hasBracket(ctx, remembered)) return remembered;
  const withRounds = (nodes: Iterable<CompNode>): string | null => {
    for (const node of nodes) {
      if (!isCompetition(node)) continue;
      const p = nodePath(ctx.model, node.id);
      if (hasBracket(ctx, p)) return p;
    }
    return null;
  };
  // Look next to the remembered competition first, then under the nation or confederation that is open in World.
  const rememberedId = remembered === null ? undefined : resolvePath(ctx.model, remembered);
  const worldId = worldKey === null || worldKey.startsWith('db:') || worldKey.startsWith('~') ? undefined : resolvePath(ctx.model, worldKey);
  const parentId = rememberedId !== undefined ? compOf(ctx.model, rememberedId)?.parent : worldId;
  const parent = parentId === undefined ? undefined : ctx.model.nodes.get(parentId);
  if (parent) {
    const siblings = parent.children.map((c) => ctx.model.nodes.get(c)).filter((n): n is CompNode => n !== undefined);
    const found = withRounds(siblings);
    if (found !== null) return found;
  }
  return withRounds(ctx.model.nodes.values());
}

/** Used by the round cards: "16 teams". */
export function roundTeams(round: BracketRound): string {
  return plural(round.ties.length * 2, 'team');
}
