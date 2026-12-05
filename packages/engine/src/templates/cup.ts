/**
 * Cup templates (CLAUDE.md §4.8).
 *
 *  - `cup`, pairing `draw`: every round is drawn from a pot. Copied from the FA Cup (C201):
 *    a setup pot for the clubs of the first round, then for each round a draw stage
 *    (`advance_randomdraw 1`) and a knockout stage (`advance_random_draw_event 1`). Clubs of
 *    higher tiers join at later rounds through `FillFromLeagueInOrder` into that round's pot.
 *    Only the first round has byes; the semi-final winners go straight into the final.
 *  - `cup`, pairing `seeded`: one pot, and every tie is fixed by pot place. Copied from the
 *    Scottish Cup (C219); the Dutch (C314) and Belgian (C213) cups follow the same rule with
 *    18 and 16 clubs. When the number of clubs is not 2, 4, 8... the lowest places play a
 *    first round and the top places wait.
 *  - `groupsKnockout`: a pot, a group stage, then the top two of each group in a knockout.
 *    Copied from the Swedish cup (C220).
 *  - `superCup`: one tie between clubs of last season's tables (`FillFromCompTable`).
 *    Copied from the FA Community Shield (C228).
 *
 * A pot that is not drawn holds its league's clubs in table order, the top club in place 1
 * (CONFIRMED, Samer; CLAUDE.md §4.5). The seeded templates write the same place numbers stock
 * writes, so the top of the table waits for the later round and has the home slot there.
 */
import { resolvePath, type Model } from '../model.ts';
import { LEVEL } from '../schema.ts';
import {
  advance, checkCompetitionHome, checkGames, checkKnockoutSchedule, checkLegs, checkRounds, competition, fail, isInt,
  knockoutSchedule, knockoutStage, lastSeason, node, objectives, recordPlaces, rounds, set, setAll, slots, task, tie,
  type CreatedCompetition, type KnockoutSchedule, type Objective, type Round, type SettingRow,
} from './common.ts';
import { checkFillSpec, writeFills, type FillSpec } from './custom.ts';

/** A league whose clubs enter, with how many clubs it has (the pots are sized from it). */
export interface CupEntry {
  league: number;
  clubs: number;
}

export interface CupRoundSpec {
  /** Leagues that join at this round, in fill order. A seeded cup takes everyone in its first round. */
  enter?: readonly CupEntry[];
  legs?: 1 | 2;
  /** Long name of the knockout stage. Default: by the size of the round. */
  name?: string;
  /** Draw cups: long name of the round's draw stage. */
  drawName?: string;
  /** `match_matchsituation`. Default: by the size of the round. */
  situation?: string;
  schedule: KnockoutSchedule;
  /** Board objectives written on every tie of the round. */
  objectives?: readonly Objective[];
  /** Long name of every tie. Default: blank. */
  tieName?: string;
  /** Rows written as they are on the knockout stage, and on the draw stage. */
  settings?: readonly SettingRow[];
  drawSettings?: readonly SettingRow[];
}

export interface CupSpec {
  kind: 'cup';
  assetId: number;
  pairing: 'draw' | 'seeded';
  /** The task that fills the pots. Stock uses both. */
  fill: 'FillFromLeague' | 'FillFromLeagueInOrder';
  /** First round first; the last one is the final. */
  rounds: readonly CupRoundSpec[];
  /** Final places written to the competition's table at season end (stock: 2, the finalists). */
  recordPlaces?: number;
  lastSeason?: readonly number[];
  names?: { setup?: string };
  settings?: { comp?: readonly SettingRow[] };
}

export interface GroupsKnockoutSpec {
  kind: 'groupsKnockout';
  assetId: number;
  enter: readonly CupEntry[];
  fill: 'FillFromLeague' | 'FillFromLeagueInOrder';
  /**
   * The pot's fill rows in their order, when the entry is more than whole leagues (ENTRY.md
   * §5.2, Samer's paper). They are written in place of the rows of `enter`. The pot keeps its
   * groups x groupSize places: whether the rows fill them takes the database, so it is the
   * validator that says (`entry.empty`).
   */
  entry?: readonly FillSpec[];
  /** 2, 4, 8 or 16 groups. The top two of each go through. */
  groups: number;
  groupSize: number;
  /** Times each pair of a group meets. */
  games: number;
  sort?: readonly string[];
  groupStage: {
    rounds: readonly Round[];
    name?: string;
    objectives?: readonly Objective[];
    settings?: readonly SettingRow[];
  };
  /** The knockout rounds, first one first; the last one is the final. */
  knockout: readonly Omit<CupRoundSpec, 'enter' | 'drawName' | 'drawSettings'>[];
  recordPlaces?: number;
  lastSeason?: readonly number[];
  names?: { setup?: string };
  settings?: { comp?: readonly SettingRow[] };
}

export interface SuperCupSpec {
  kind: 'superCup';
  assetId: number;
  /** The competitions whose last-season table fills the tie, by path, and how many places each one gives. */
  from: readonly { comp: string; places: number }[];
  legs?: 1 | 2;
  schedule: KnockoutSchedule;
  name?: string;
  objectives?: readonly Objective[];
  settings?: { comp?: readonly SettingRow[]; stage?: readonly SettingRow[] };
}

/** `match_matchsituation` of a knockout round in which this many clubs play and nobody sits out. */
const SITUATION: Readonly<Record<number, string>> = { 2: 'FINAL', 4: 'SEMI', 8: 'QUARTER', 16: 'ROUND16', 32: 'ROUND32', 64: 'ROUND64' };
/** Long names for the last three rounds; earlier rounds are numbered. */
const LATE_NAMES: Readonly<Record<number, readonly [name: string, draw: string]>> = {
  1: ['FCE_Final', ''],
  2: ['FCE_Semi_Finals', 'FCE_Semi_Final_Draw'],
  4: ['FCE_Quarter_Finals', 'FCE_Quarter_Finals_Draw'],
};

const clubsOf = (entries: readonly CupEntry[] | undefined): number => (entries ?? []).reduce((n, e) => n + e.clubs, 0);
const isPowerOfTwo = (n: number): boolean => isInt(n) && n >= 1 && (n & (n - 1)) === 0;

function checkEntries(entries: readonly CupEntry[] | undefined, what: string): void {
  for (const e of entries ?? []) {
    if (!isInt(e.league) || e.league <= 0) fail(`${what}: ${e.league} is not a league id`);
    if (!isInt(e.clubs) || e.clubs < 1) fail(`${what}: league ${e.league} must bring at least one club, got ${e.clubs}`);
  }
}

function checkFill(fill: string): void {
  if (fill !== 'FillFromLeague' && fill !== 'FillFromLeagueInOrder') fail(`fill must be FillFromLeague or FillFromLeagueInOrder, got ${JSON.stringify(fill)}`);
}

/** The settings and the name of a round, with the defaults that depend on its size. */
function roundStage(
  model: Model, comp: number, short: string, round: Pick<CupRoundSpec, 'legs' | 'name' | 'situation' | 'settings'>,
  number: number, ties: number, byes: number, drawn: boolean,
): number {
  const legs = round.legs ?? 1;
  const name = round.name ?? LATE_NAMES[byes === 0 ? ties : 0]?.[0] ?? `FCE_Round_${number}`;
  const situation = round.situation ?? (byes === 0 ? SITUATION[ties * 2] : undefined) ?? 'ROUNDX';
  const stage = knockoutStage(model, comp, short, name, legs, situation, undefined);
  if (drawn) set(model, stage, 'advance_random_draw_event', 1);
  setAll(model, stage, round.settings);
  return stage;
}

function roundTies(model: Model, stage: number, round: Pick<CupRoundSpec, 'legs' | 'tieName' | 'objectives'>, count: number, final: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const group = tie(model, stage, `G${i + 1}`, round.tieName, round.legs ?? 1);
    if (final) set(model, group, 'info_slot_champ', 1);
    objectives(model, group, round.objectives);
    out.push(group);
  }
  return out;
}

// ---------------------------------------------------------------------------
// cup with a draw before every round
// ---------------------------------------------------------------------------

export interface DrawRoundPlan {
  /** Clubs in the round's pot. */
  pool: number;
  /** New clubs that join at this round. */
  enter: number;
  ties: number;
  /** Clubs of the pot that sit the round out. Only the first round has any. */
  byes: number;
}

/**
 * How many ties and byes every round of a drawn cup has. Worked out from the final
 * backwards: every round after the first has no byes, so its pot is twice the clubs the
 * next round still needs. The first round then has as many ties as it takes to send on
 * exactly what the second round needs, and the rest of its pot goes through without a game.
 * (FA Cup: 24 clubs, 8 ties, 8 byes. Carabao Cup: 24 clubs, 2 ties, 20 byes.)
 */
export function planDrawCup(spec: Pick<CupSpec, 'rounds'>): DrawRoundPlan[] {
  const count = spec.rounds.length;
  if (count < 2) fail('a cup with a draw needs at least two rounds');
  const enter = spec.rounds.map((r) => clubsOf(r.enter));
  if (enter[count - 1]! > 0) fail('no club can join at the final');
  if (enter[0] === 0) fail('nobody enters the first round');
  const pool: number[] = [];
  pool[count - 1] = 2;
  for (let r = count - 2; r >= 0; r--) {
    const carried = pool[r + 1]! - enter[r + 1]!;
    if (carried < 1) fail(`round ${r + 2} takes ${enter[r + 1]} new clubs and has room for ${pool[r + 1]}: nobody would come through from round ${r + 1}`);
    pool[r] = 2 * carried;
  }
  const plan: DrawRoundPlan[] = pool.map((p, r) => ({ pool: p, enter: enter[r]!, ties: p / 2, byes: 0 }));
  // The first round's pot is what enters it, not what the count backwards would like.
  const carried = pool[1]! - enter[1]!;
  const ties = enter[0]! - carried;
  const byes = 2 * carried - enter[0]!;
  if (ties < 1 || byes < 0) {
    fail(`the first round has ${enter[0]} clubs and must send ${carried} on to round 2: it needs ${carried + 1} to ${2 * carried} clubs`);
  }
  plan[0] = { pool: enter[0]!, enter: enter[0]!, ties, byes };
  for (let r = 1; r < count; r++) {
    if (enter[r]! > plan[r]!.pool - 1) fail(`round ${r + 1} takes ${enter[r]} new clubs, but its pot holds ${plan[r]!.pool}`);
  }
  return plan;
}

function buildDrawCup(model: Model, comp: number, spec: CupSpec): number[] {
  const plan = planDrawCup(spec);
  const last = spec.rounds.length - 1;
  const stages: number[] = [];
  let short = 1;

  // The clubs of the first round sit in a pot of their own, which goes into the first draw as it is.
  const setup = node(model, LEVEL.STAGE, `S${short++}`, spec.names?.setup ?? 'FCE_Setup_Stage', comp);
  set(model, setup, 'match_stagetype', 'SETUP');
  const entrants = node(model, LEVEL.GROUP, 'G1', undefined, setup);
  slots(model, entrants, plan[0]!.pool);
  for (const e of spec.rounds[0]!.enter ?? []) task(model, comp, 'start', spec.fill, entrants, e.league);
  stages.push(setup);

  /** What the round before sends into this round's pot: the clubs with a bye, then the winners. */
  let carried: { from: number; position: number }[] = Array.from({ length: plan[0]!.pool }, (_, i) => ({ from: entrants, position: i + 1 }));

  spec.rounds.forEach((round, r) => {
    const { pool, enter, ties, byes } = plan[r]!;
    const isFinal = r === last;
    let sides: { from: number; position: number }[];
    let byeSides: { from: number; position: number }[] = [];
    if (isFinal) {
      // No draw before the final: the two semi-final winners take its two slots.
      sides = carried;
    } else {
      const draw = node(model, LEVEL.STAGE, `S${short++}`, round.drawName ?? LATE_NAMES[byes === 0 ? ties : 0]?.[1] ?? `FCE_Round_${r + 1}_Draw`, comp);
      set(model, draw, 'match_stagetype', 'SETUP');
      set(model, draw, 'advance_randomdraw', 1);
      setAll(model, draw, round.drawSettings);
      const pot = node(model, LEVEL.GROUP, 'G1', undefined, draw);
      slots(model, pot, pool);
      // New clubs take the first slots of the pot (the fill tasks run in order), the rest follow.
      if (r > 0) for (const e of round.enter ?? []) task(model, comp, 'start', spec.fill, pot, e.league);
      const firstFree = r === 0 ? 1 : enter + 1;
      carried.forEach((c, i) => advance(model, c.from, c.position, pot, firstFree + i));
      stages.push(draw);
      const places = Array.from({ length: pool }, (_, i) => ({ from: pot, position: i + 1 }));
      sides = places.slice(0, 2 * ties);
      byeSides = places.slice(2 * ties);
    }

    const stage = roundStage(model, comp, `S${short++}`, round, r + 1, ties, byes, !isFinal);
    const groups = roundTies(model, stage, round, ties, isFinal);
    groups.forEach((group, i) => {
      advance(model, sides[2 * i]!.from, sides[2 * i]!.position, group, 1);
      advance(model, sides[2 * i + 1]!.from, sides[2 * i + 1]!.position, group, 2);
    });
    knockoutSchedule(model, stage, groups, round.schedule);
    stages.push(stage);
    carried = [...byeSides, ...groups.map((group) => ({ from: group, position: 1 }))];
    if (isFinal) recordPlaces(model, comp, groups[0]!, spec.recordPlaces);
  });
  return stages;
}

// ---------------------------------------------------------------------------
// seeded cup: one pot, ties by pot place
// ---------------------------------------------------------------------------

export interface SeededPlan {
  clubs: number;
  /** Ties of the first round, when the number of clubs is not 2, 4, 8... */
  firstRoundTies: number;
  /** Clubs in the first full round. */
  bracket: number;
  rounds: number;
}

export function planSeededCup(clubs: number): SeededPlan {
  if (!isInt(clubs) || clubs < 2) fail(`a cup needs at least 2 clubs, got ${clubs}`);
  let bracket = 1;
  while (bracket * 2 <= clubs) bracket *= 2;
  const firstRoundTies = clubs - bracket;
  return { clubs, firstRoundTies, bracket, rounds: Math.log2(bracket) + (firstRoundTies > 0 ? 1 : 0) };
}

function buildSeededCup(model: Model, comp: number, spec: CupSpec): number[] {
  const plan = planSeededCup(clubsOf(spec.rounds[0]!.enter));
  const { clubs, firstRoundTies: t, bracket } = plan;
  const stages: number[] = [];
  let short = 1;

  const setup = node(model, LEVEL.STAGE, `S${short++}`, spec.names?.setup ?? 'FCE_Setup_Stage', comp);
  set(model, setup, 'match_stagetype', 'SETUP');
  const pot = node(model, LEVEL.GROUP, 'G1', undefined, setup);
  slots(model, pot, clubs);
  for (const e of spec.rounds[0]!.enter ?? []) task(model, comp, 'start', spec.fill, pot, e.league);
  stages.push(setup);

  let r = 0;
  const playRound = (ties: number, byes: number, side: (tieNumber: number, slot: 1 | 2) => { from: number; position: number }): number[] => {
    const round = spec.rounds[r]!;
    const isFinal = r === spec.rounds.length - 1;
    const stage = roundStage(model, comp, `S${short++}`, round, r + 1, ties, byes, false);
    const groups = roundTies(model, stage, round, ties, isFinal);
    groups.forEach((group, i) => {
      for (const slot of [1, 2] as const) {
        const s = side(i + 1, slot);
        advance(model, s.from, s.position, group, slot);
      }
    });
    knockoutSchedule(model, stage, groups, round.schedule);
    stages.push(stage);
    if (isFinal) recordPlaces(model, comp, groups[0]!, spec.recordPlaces);
    r++;
    return groups;
  };

  // First round: the lowest 2t places. Tie j is place (clubs - 2t + j) v place (clubs + 1 - j).
  const first = t > 0
    ? playRound(t, clubs - 2 * t, (j, slot) => ({ from: pot, position: slot === 1 ? clubs - 2 * t + j : clubs + 1 - j }))
    : [];
  // Seed s of the first full round: a pot place, or the winner of first-round tie (bracket + 1 - s).
  const seed = (s: number): { from: number; position: number } =>
    (s <= bracket - t ? { from: pot, position: s } : { from: first[bracket - s]!, position: 1 });
  let ties = playRound(bracket / 2, 0, (i, slot) => seed(slot === 1 ? i : bracket + 1 - i));
  // After that the bracket folds: tie i is the winner of tie i v the winner of tie (n + 1 - i).
  while (ties.length > 1) {
    const previous = ties;
    ties = playRound(previous.length / 2, 0, (i, slot) => ({ from: previous[slot === 1 ? i - 1 : previous.length - i]!, position: 1 }));
  }
  return stages;
}

export function checkCup(model: Model, parentId: number, spec: CupSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  checkFill(spec.fill);
  if (spec.rounds.length === 0) fail('a cup needs at least one round');
  spec.rounds.forEach((round, r) => {
    checkEntries(round.enter, `round ${r + 1}`);
    checkLegs(round.legs, `round ${r + 1}`);
  });
  let ties: number[];
  if (spec.pairing === 'draw') {
    ties = planDrawCup(spec).map((p) => p.ties);
  } else if (spec.pairing === 'seeded') {
    if (spec.rounds.slice(1).some((round) => (round.enter ?? []).length > 0)) fail('in a seeded cup every club enters in the first round');
    const plan = planSeededCup(clubsOf(spec.rounds[0]!.enter));
    if (plan.rounds !== spec.rounds.length) {
      fail(`${plan.clubs} clubs make ${plan.rounds} rounds${plan.firstRoundTies > 0 ? ` (a first round of ${plan.firstRoundTies} ties, then ${plan.bracket} clubs)` : ''}, but ${spec.rounds.length} are given`);
    }
    ties = [];
    if (plan.firstRoundTies > 0) ties.push(plan.firstRoundTies);
    for (let n = plan.bracket / 2; n >= 1; n /= 2) ties.push(n);
  } else {
    return fail(`pairing must be "draw" or "seeded", got ${JSON.stringify(spec.pairing)}`);
  }
  spec.rounds.forEach((round, r) => checkKnockoutSchedule(round.schedule, ties[r]!, `round ${r + 1}`));
  if (spec.recordPlaces !== undefined && (!isInt(spec.recordPlaces) || spec.recordPlaces < 0 || spec.recordPlaces > 2)) {
    fail(`recordPlaces must be 0, 1 or 2 (the final has two places), got ${spec.recordPlaces}`);
  }
}

export function buildCup(model: Model, parentId: number, spec: CupSpec, index?: number): CreatedCompetition {
  checkCup(model, parentId, spec);
  const comp = competition(model, parentId, spec.assetId, 'CUP', index);
  setAll(model, comp, spec.settings?.comp);
  const stages = spec.pairing === 'draw' ? buildDrawCup(model, comp, spec) : buildSeededCup(model, comp, spec);
  lastSeason(model, comp, spec.lastSeason);
  return { comp, stages };
}

// ---------------------------------------------------------------------------
// groups, then a knockout
// ---------------------------------------------------------------------------

export function checkGroupsKnockout(model: Model, parentId: number, spec: GroupsKnockoutSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  checkFill(spec.fill);
  checkEntries(spec.enter, 'groups');
  if (!isPowerOfTwo(spec.groups) || spec.groups < 2 || spec.groups > 16) fail(`groups must be 2, 4, 8 or 16, got ${spec.groups}`);
  if (!isInt(spec.groupSize) || spec.groupSize < 3) fail(`a group needs at least 3 clubs for two to go through, got ${spec.groupSize}`);
  checkGames(spec.games, 'groups');
  if (spec.entry !== undefined) {
    for (const fill of spec.entry) checkFillSpec(model, fill, spec.groups * spec.groupSize, 'the pot');
  } else {
    const clubs = clubsOf(spec.enter);
    if (clubs !== spec.groups * spec.groupSize) fail(`${spec.groups} groups of ${spec.groupSize} hold ${spec.groups * spec.groupSize} clubs, but ${clubs} enter`);
  }
  if (spec.groupStage.rounds.length === 0) fail('the group stage needs a fixture calendar');
  checkRounds(spec.groupStage.rounds, 'group stage');
  const expected = Math.log2(spec.groups) + 1;
  if (spec.knockout.length !== expected) fail(`${spec.groups} groups send ${spec.groups * 2} clubs on, which makes ${expected} knockout rounds, but ${spec.knockout.length} are given`);
  spec.knockout.forEach((round, r) => {
    checkLegs(round.legs, `knockout round ${r + 1}`);
    checkKnockoutSchedule(round.schedule, spec.groups / 2 ** r, `knockout round ${r + 1}`);
  });
  if (spec.recordPlaces !== undefined && (!isInt(spec.recordPlaces) || spec.recordPlaces < 0 || spec.recordPlaces > 2)) {
    fail(`recordPlaces must be 0, 1 or 2 (the final has two places), got ${spec.recordPlaces}`);
  }
}

export function buildGroupsKnockout(model: Model, parentId: number, spec: GroupsKnockoutSpec, index?: number): CreatedCompetition {
  checkGroupsKnockout(model, parentId, spec);
  const count = spec.groups;
  const comp = competition(model, parentId, spec.assetId, 'CUP', index);
  setAll(model, comp, spec.settings?.comp);

  const setup = node(model, LEVEL.STAGE, 'S1', spec.names?.setup ?? 'FCE_Setup_Stage', comp);
  set(model, setup, 'match_stagetype', 'SETUP');
  const pot = node(model, LEVEL.GROUP, 'G1', undefined, setup);
  slots(model, pot, count * spec.groupSize);
  if (spec.entry !== undefined) writeFills(model, comp, pot, spec.entry);
  else for (const e of spec.enter) task(model, comp, 'start', spec.fill, pot, e.league);

  const groupStage = node(model, LEVEL.STAGE, 'S2', spec.groupStage.name ?? 'FCE_Group_Stage', comp);
  set(model, groupStage, 'match_stagetype', 'LEAGUE');
  set(model, groupStage, 'match_matchsituation', 'GROUP');
  for (const rule of spec.sort ?? []) set(model, groupStage, 'standings_sort', rule);
  setAll(model, groupStage, spec.groupStage.settings);
  const groups: number[] = [];
  for (let g = 0; g < count; g++) {
    const group = node(model, LEVEL.GROUP, `G${g + 1}`, `FCE_Group_${String.fromCharCode(65 + g)}`, groupStage);
    set(model, group, 'num_games', spec.games);
    slots(model, group, spec.groupSize);
    objectives(model, group, spec.groupStage.objectives);
    // The pot's first places go one to each group in order; every later row of places is dealt out backwards.
    for (let slot = 1; slot <= spec.groupSize; slot++) advance(model, pot, slot === 1 ? g + 1 : slot * count - g, group, slot);
    groups.push(group);
  }
  rounds(model, groupStage, spec.groupStage.rounds);
  const stages = [setup, groupStage];

  let short = 3;
  let previous: number[] = [];
  spec.knockout.forEach((round, r) => {
    const ties = count / 2 ** r;
    const isFinal = r === spec.knockout.length - 1;
    const stage = roundStage(model, comp, `S${short++}`, round, r + 1, ties, 0, false);
    const made = roundTies(model, stage, round, ties, isFinal);
    made.forEach((group, i) => {
      if (r === 0) {
        // Group i meets the group mirrored to it: winner v runner-up, then runner-up v winner.
        const a = groups[Math.floor(i / 2)]!;
        const b = groups[count - 1 - Math.floor(i / 2)]!;
        advance(model, a, i % 2 === 0 ? 1 : 2, group, 1);
        advance(model, b, i % 2 === 0 ? 2 : 1, group, 2);
      } else {
        advance(model, previous[i]!, 1, group, 1);
        advance(model, previous[previous.length - 1 - i]!, 1, group, 2);
      }
    });
    knockoutSchedule(model, stage, made, round.schedule);
    stages.push(stage);
    if (isFinal) recordPlaces(model, comp, made[0]!, spec.recordPlaces);
    previous = made;
  });
  lastSeason(model, comp, spec.lastSeason);
  return { comp, stages };
}

// ---------------------------------------------------------------------------
// super cup
// ---------------------------------------------------------------------------

export function checkSuperCup(model: Model, parentId: number, spec: SuperCupSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  if (spec.from.length === 0) fail('a super cup must say which competitions its two clubs come from');
  let places = 0;
  for (const source of spec.from) {
    const id = resolvePath(model, source.comp);
    const node_ = id === undefined ? undefined : model.nodes.get(id);
    if (!node_ || node_.level !== LEVEL.COMP) fail(`super cup: there is no competition at "${source.comp}"`);
    if (!isInt(source.places) || source.places < 1) fail(`super cup: "${source.comp}" must give at least one place, got ${source.places}`);
    places += source.places;
  }
  if (places !== 2) fail(`a super cup is one tie of two clubs, but its sources give ${places} places`);
  checkLegs(spec.legs, 'super cup');
  checkKnockoutSchedule(spec.schedule, 1, 'super cup');
}

export function buildSuperCup(model: Model, parentId: number, spec: SuperCupSpec, index?: number): CreatedCompetition {
  checkSuperCup(model, parentId, spec);
  const legs = spec.legs ?? 1;
  const comp = competition(model, parentId, spec.assetId, 'SUPERCUP', index);
  setAll(model, comp, spec.settings?.comp);
  const stage = knockoutStage(model, comp, 'S1', spec.name ?? 'FCE_Final', legs, 'FINAL', spec.settings?.stage);
  const final = tie(model, stage, 'G1', undefined, legs);
  set(model, final, 'info_slot_champ', 1);
  objectives(model, final, spec.objectives);
  // `FillFromCompTable` reads the first n teams of that competition's last-season table (CLAUDE.md §4.5).
  for (const source of spec.from) task(model, comp, 'start', 'FillFromCompTable', final, resolvePath(model, source.comp)!, source.places);
  knockoutSchedule(model, stage, [final], spec.schedule);
  return { comp, stages: [stage] };
}
