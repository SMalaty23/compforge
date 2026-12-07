/**
 * The Bracket screen's view model (CLAUDE.md section 7.3): the knockout rounds of one
 * competition as ties that know where their sides come from and where the winner goes.
 *
 * Everything is read from confirmed facts: a knockout stage is one whose own
 * `match_stagetype` is KO1LEG or KO2LEGS; a tie is a group of two slots; position 1 of a tie
 * is the winner and position 2 the loser; advancement position 0 and a setup stage with
 * `advance_randomdraw 1` are draws. Without a dry run there are no results, so a side is a
 * club only when the files name it, when the season-start tasks seat it in the pot place the
 * tie reads (a league's clubs go into a pot by the table as it stands: CONFIRMED, Samer), or
 * when it holds a league place today.
 */
import {
  compOf, indexes, nodePath, resolvePath, TASK_COL, toInt, unreadPlaces, type CompNode, type Row,
} from '@compforge/engine';
import { competitionView, type Crumb } from './competition.ts';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { monthSpan, ordinalRanges, plural } from './format.ts';
import { jobsOf, type JobChip } from './jobs.ts';
import { fillLabel, groupMembers, groupTitle, isKnockout, sourceLabel, sourceName, type Club, type Member } from './members.ts';
import { compName, objectName } from './names.ts';
import { slotRoute } from './routes.ts';
import {
  isCompetition, isDrawn, knockoutLegs, stageKind, stageOf, stageSchedule, stagesOf, teamGroups, type CompRef,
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
  /** What fits in the box: the club, or a few words about where the side comes from ("Winner of tie 2"). */
  short: string;
  /** Something the tooltip should add, e.g. that only the order of the two sides is drawn. */
  note: string | null;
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

/**
 * Clubs that are out before a round without losing a tie (KNOCKOUT.md, Samer's paper): a pot
 * ranks clubs of several groups, the best of them go on, and nothing reads its other places.
 */
export interface BracketOut {
  /** The pot, by its compobj id. */
  pot: number;
  /** Its places that nothing reads, counted from 1. */
  places: number[];
  /** "5th – 6th of the 6 clubs placed 3rd in their groups". */
  text: string;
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
  /** Who is out before it without playing a tie: the places nothing reads of a pot that feeds it. */
  out: BracketOut[];
  /** Slots of this round with no source, and slots that advancement fills twice. */
  open: number;
  doubled: number;
  /** What the round is for (SMART.md §1): its jobs and the sentence. */
  jobs: JobChip[];
  why: string;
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

function sideOf(club: Club | null, provisional: boolean, source: string | null, from: SideFrom): BracketSide {
  const short = club ? club.name : from.kind === 'pot' && from.drawn ? 'To be drawn' : source ?? 'Open slot';
  return { club, provisional, source, short, note: null, from };
}

function inSetupStage(ctx: Ctx, group: CompNode): boolean {
  const stage = stageOf(ctx, group.id);
  return stage !== null && stageKind(ctx, stage) === 'setup';
}

/**
 * A pot is see-through when every team in it goes into one and the same tie: whatever the
 * draw or the order, that tie is played by exactly the pot's teams. Stock does this in the
 * UEFA cups, where a quarter-final takes both of its sides from a pot that holds the two
 * winners below it. Only the order of the two is drawn there, so the path is fixed.
 */
interface SeeThrough {
  tie: number;
  drawn: boolean;
  /** Pot slot to the tie slot its team takes (both 1-based). When drawn, the pot's own order is used. */
  slotOf: Map<number, number>;
}

function seeThrough(ctx: Ctx, pot: CompNode, tieIds: ReadonlySet<number>): SeeThrough | null {
  const idx = indexes(ctx.model);
  const out = idx.advFrom.get(pot.id) ?? [];
  const slots = idx.standings.get(pot.id)?.length ?? 0;
  if (slots === 0 || out.length !== slots) return null;
  const tie = toInt(out[0]![2]);
  if (!tieIds.has(tie) || out.some((r) => toInt(r[2]) !== tie)) return null;
  const tieSlots = out.map((r) => toInt(r[3]));
  if (new Set(tieSlots).size !== tieSlots.length) return null;
  const drawn = out.some((r) => isDrawn(ctx, pot, toInt(r[1])));
  const slotOf = new Map<number, number>();
  if (drawn) {
    [...tieSlots].sort((a, b) => a - b).forEach((slot, i) => slotOf.set(i + 1, slot));
  } else {
    for (const r of out) slotOf.set(toInt(r[1]), toInt(r[3]));
    if (slotOf.size !== slots || [...slotOf.keys()].some((p) => !(p >= 1 && p <= slots))) return null;
  }
  return { tie, drawn, slotOf };
}

interface TieParts {
  /** Table places that feed this tie, by source group. */
  tablePlaces: Map<number, number[]>;
  /** Pots that feed this tie and how many of its sides each one fills. */
  pots: Map<number, number>;
}

function tieOf(ctx: Ctx, comp: CompNode, group: CompNode, index: number, tieIds: ReadonlySet<number>): BracketTie & TieParts {
  const idx = indexes(ctx.model);
  const resolved = groupMembers(ctx, group);
  const tablePlaces = new Map<number, number[]>();
  const pots = new Map<number, number>();

  /**
   * One side: `member` is what the slot resolves to, `row` the advancement row that fills it.
   * `inside` is the see-through pot the slot was reached through, if any.
   */
  const side = (member: Member | undefined, row: Row | undefined, inside: CompNode | null): BracketSide => {
    if (!row) {
      const filled = member !== undefined && (member.club !== null || member.source !== null);
      return sideOf(member?.club ?? null, member?.provisional ?? false, member?.source ?? null, filled ? { kind: 'club' } : { kind: 'open' });
    }
    const from = ctx.model.nodes.get(toInt(row[0]));
    const position = toInt(row[1]);
    if (!from) return sideOf(null, false, member?.source ?? null, { kind: 'open' });
    const source = member?.source ?? sourceLabel(ctx, from, position, comp);
    if (tieIds.has(from.id) && (position === 1 || position === 2)) {
      // The short text is set by nameFeeders once every round is known.
      return sideOf(null, false, source, { kind: position === 1 ? 'winner' : 'loser', tie: from.id });
    }
    if (inSetupStage(ctx, from)) {
      const pot = inside === null ? seeThrough(ctx, from, tieIds) : null;
      const potSlot = pot?.tie === group.id ? [...pot.slotOf].find(([, tieSlot]) => tieSlot === toInt(row[3]))?.[0] : undefined;
      if (pot && potSlot !== undefined) {
        const inner = side(
          groupMembers(ctx, from).members[potSlot - 1],
          (idx.advTo.get(from.id) ?? []).find((r) => toInt(r[3]) === potSlot),
          from,
        );
        return pot.drawn ? { ...inner, note: `Only the order of the two sides is drawn (${groupTitle(ctx, from)}).` } : inner;
      }
      const drawn = isDrawn(ctx, from, position);
      pots.set(from.id, (pots.get(from.id) ?? 0) + 1);
      // A pot that is shuffled before it is read hands out no fixed place, so "3rd of the pot" would mislead.
      if (drawn) return sideOf(null, false, `Drawn from ${groupTitle(ctx, from)}`, { kind: 'pot', drawn });
      // A fixed place of a pot is a club when the season-start tasks seated it: a league's clubs go
      // in by the table as it stands, last season's tables by their places (members.ts).
      return sideOf(member?.club ?? null, member?.provisional ?? false, source, { kind: 'pot', drawn });
    }
    const places = tablePlaces.get(from.id) ?? [];
    places.push(position);
    tablePlaces.set(from.id, places);
    return sideOf(member?.club ?? null, member?.provisional ?? false, source, { kind: 'table' });
  };

  const sides = resolved.members.map((member, i) => side(member, (idx.advTo.get(group.id) ?? []).find((r) => toInt(r[3]) === i + 1), null));

  const [first, second] = groupZones(ctx, group);
  /** The tie a place of this tie leads to: directly, or through a see-through pot. */
  const target = (zone: typeof first): { tie: number; slot: number; direct: boolean } | null => {
    for (const advance of zone?.advances ?? []) {
      if (tieIds.has(advance.toGroup)) return { tie: advance.toGroup, slot: advance.slot, direct: true };
      const pot = ctx.model.nodes.get(advance.toGroup);
      const through = pot && inSetupStage(ctx, pot) ? seeThrough(ctx, pot, tieIds) : null;
      const slot = through?.slotOf.get(advance.slot);
      if (through && slot !== undefined) return { tie: through.tie, slot, direct: false };
    }
    return null;
  };
  const winner = target(first);
  // Through a pot the winner still gets the next round, not "Quarter-Finals Draw, group 1".
  const nextRound = winner && !winner.direct ? stageOf(ctx, winner.tie) : null;
  return {
    id: group.id,
    label: objectName(ctx, group) || `Tie ${index + 1}`,
    sides,
    winnerTo: winner?.tie ?? null,
    winnerSlot: winner?.slot ?? null,
    loserTo: target(second)?.tie ?? null,
    winnerGets: nextRound ? objectName(ctx, nextRound) || nextRound.short : first ? slotRoute(ctx, comp, first).text : '',
    tablePlaces,
    pots,
  };
}

/** Table places whose clubs reach a round through a pot, and whether only some of them get there. */
interface PotOrigin {
  places: Map<number, number[]>;
  /** "8 of the 12 go on from S5", when fewer leave a pot than are in it. */
  cut: string | null;
}

/**
 * Where the clubs in a pot come from, followed back through other pots to the tables they
 * left. Winners of this competition's own ties are left out: they are not new to it.
 * `taken` is how many clubs leave the pot towards the round.
 */
function potOrigins(ctx: Ctx, pot: CompNode, taken: number, tieIds: ReadonlySet<number>, seen: Set<number>): PotOrigin[] {
  if (seen.has(pot.id)) return [];
  seen.add(pot.id);
  const idx = indexes(ctx.model);
  const direct = new Map<number, number[]>();
  const pots = new Map<number, number>();
  for (const row of idx.advTo.get(pot.id) ?? []) {
    const from = ctx.model.nodes.get(toInt(row[0]));
    const position = toInt(row[1]);
    if (!from || tieIds.has(from.id)) continue;
    if (inSetupStage(ctx, from)) pots.set(from.id, (pots.get(from.id) ?? 0) + 1);
    else if (position >= 1) direct.set(from.id, [...(direct.get(from.id) ?? []), position]);
  }
  const origins: PotOrigin[] = direct.size > 0 ? [{ places: direct, cut: null }] : [];
  for (const [id, count] of pots) origins.push(...potOrigins(ctx, ctx.model.nodes.get(id)!, count, tieIds, seen));
  const capacity = idx.standings.get(pot.id)?.length ?? 0;
  if (taken >= capacity) return origins;
  const cut = `${taken} of the ${capacity} go on from ${groupTitle(ctx, pot)}`;
  return origins.map((o) => ({ places: o.places, cut: o.cut === null ? cut : `${o.cut}, then ${cut}` }));
}

/**
 * The pots behind a round: those its ties read, and the pots that fill those. Winners of the
 * competition's own ties are not followed.
 */
function potsBehind(ctx: Ctx, potIds: Iterable<number>): CompNode[] {
  const idx = indexes(ctx.model);
  const seen = new Map<number, CompNode>();
  const walk = (id: number): void => {
    const pot = ctx.model.nodes.get(id);
    if (!pot || seen.has(id)) return;
    seen.set(id, pot);
    for (const row of idx.advTo.get(id) ?? []) {
      const from = ctx.model.nodes.get(toInt(row[0]));
      if (from && inSetupStage(ctx, from)) walk(from.id);
    }
  };
  for (const id of potIds) walk(id);
  return [...seen.values()];
}

/** "3rd – 4th of EFL Championship"; twelve World Cup groups that each send their top two are said once, not twelve times. */
function placeLines(ctx: Ctx, comp: CompNode, places: ReadonlyMap<number, number[]>): string[] {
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
  const lines: string[] = [];
  for (const { stage: fromStage, places: range, groups: fromGroups } of byStage.values()) {
    if (fromGroups.length >= 3 && fromStage) {
      const stageName = objectName(ctx, fromStage) || fromStage.short;
      const other = compOf(ctx.model, fromStage.id);
      const where = other && other.id !== comp.id ? `${compName(ctx, other)}, ${stageName}` : stageName;
      lines.push(`${range} of each of the ${fromGroups.length} groups of ${where}`);
    } else {
      for (const from of fromGroups) lines.push(`${range} of ${sourceName(ctx, from, comp)}`);
    }
  }
  return lines;
}

/**
 * The short text of a side that waits for another tie. "Winner of tie 2" is enough when that
 * tie is in the round just before. When it is not (Liga MX: the play-in winner skips the
 * "8th Seed" match), two rounds would both have a "tie 1", so the round is named instead.
 */
function nameFeeders(rounds: readonly BracketRound[]): void {
  const at = new Map<number, { round: number; index: number }>();
  rounds.forEach((round, r) => round.ties.forEach((tie, i) => at.set(tie.id, { round: r, index: i })));
  rounds.forEach((round, r) => {
    // The round just before this one, third-place matches aside.
    let before = r - 1;
    while (before >= 0 && rounds[before]!.consolation) before--;
    for (const side of round.ties.flatMap((t) => t.sides)) {
      if (side.from.kind !== 'winner' && side.from.kind !== 'loser') continue;
      const feeder = at.get(side.from.tie);
      if (!feeder) continue;
      const from = rounds[feeder.round]!;
      const tie = from.ties[feeder.index]!;
      const who = side.from.kind === 'winner' ? 'Winner' : 'Loser';
      const number = feeder.index + 1;
      if (from.ties.length === 1) side.short = `${who} of ${from.name}`;
      else if (tie.label !== `Tie ${number}`) side.short = `${who} of ${tie.label}`;
      else if (feeder.round === before) side.short = `${who} of tie ${number}`;
      else side.short = `${who} of ${from.name} ${number}`;
    }
  });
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

  const rounds = stages.map(({ stage, groups }): BracketRound => {
    const ties = groups.map((g, i) => tieOf(ctx, comp, g, i, tieIds));
    const schedule = stageSchedule(ctx, stage);
    const entering = [...(joining.get(stage.id) ?? [])];
    // Table places that enter here, straight into a tie or through a pot.
    const places = new Map<number, number[]>();
    const addPlaces = (into: Map<number, number[]>, more: ReadonlyMap<number, number[]>): void => {
      for (const [groupId, list] of more) into.set(groupId, [...(into.get(groupId) ?? []), ...list]);
    };
    const potSides = new Map<number, number>();
    for (const tie of ties) {
      addPlaces(places, tie.tablePlaces);
      for (const [potId, count] of tie.pots) potSides.set(potId, (potSides.get(potId) ?? 0) + count);
    }
    const cuts = new Map<string, Map<number, number[]>>();
    const seen = new Set<number>();
    for (const [potId, count] of potSides) {
      for (const origin of potOrigins(ctx, ctx.model.nodes.get(potId)!, count, tieIds, seen)) {
        if (origin.cut === null) {
          addPlaces(places, origin.places);
        } else {
          const cut = cuts.get(origin.cut) ?? new Map<number, number[]>();
          addPlaces(cut, origin.places);
          cuts.set(origin.cut, cut);
        }
      }
    }
    entering.push(...placeLines(ctx, comp, places));
    for (const [cut, cutPlaces] of cuts) entering.push(...placeLines(ctx, comp, cutPlaces).map((line) => `${line} (${cut})`));
    // The best of several groups go on and the rest are out: the places of such a pot that nothing reads.
    const out: BracketOut[] = potsBehind(ctx, potSides.keys()).flatMap((pot) => {
      const unread = unreadPlaces(ctx.model, pot.id);
      if (unread.length === 0) return [];
      // "of the 6 clubs placed 3rd in their groups" when the pot takes one place of every group; else the pot by its name.
      const taken = (idx.advTo.get(pot.id) ?? []).map((row) => toInt(row[1]));
      const who = taken.length > 0 && taken.every((place) => place >= 1 && place === taken[0])
        ? `the ${taken.length} clubs placed ${ordinalRanges([taken[0]!])} in their groups`
        : groupTitle(ctx, pot);
      return [{ pot: pot.id, places: unread, text: `${ordinalRanges(unread)} of ${who}` }];
    });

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
      ties: ties.map(({ tablePlaces: _places, pots: _pots, ...tie }) => tie),
      months: schedule.firstDay !== null && schedule.lastDay !== null ? monthSpan(schedule.firstDay, schedule.lastDay) : '',
      drawn: all.some((s) => s.from.kind === 'pot' && s.from.drawn),
      consolation: all.length > 0 && all.every((s) => s.from.kind === 'loser'),
      entering,
      out,
      open,
      doubled,
      jobs: jobsOf(ctx, stage.id)?.chips ?? [],
      why: jobsOf(ctx, stage.id)?.why ?? '',
    };
  });
  nameFeeders(rounds);
  return rounds;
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
