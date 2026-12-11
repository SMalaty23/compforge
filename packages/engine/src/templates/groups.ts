/**
 * From a group stage into a knockout: the ways stock FC 27 has (KNOCKOUT.md).
 *
 * Samer's decision (KNOCKOUT.md, Dec 2026): CompForge never invents a way of getting clubs
 * from groups into a knockout. It copies one EA ships. Each way here is the rows of one
 * stock competition from its group stage on, written as a `custom` competition:
 *
 *  - `paired`: the top two of every group, in fixed ties between neighbouring groups (A1 v B2,
 *    B1 v A2). Copied from the Women's Intl. Cup (C2136).
 *  - `draw`: the group winners in one pot and the runners-up in another, then a draw of winner
 *    against runner-up in which two clubs of one group cannot meet (`advance_maxteamsgroup 1`
 *    with `advance_maxteamsstageref`). Copied from the AFC Champions League (C3005).
 *  - `bestThirds` with 6 groups: the top two and the best four third-placed clubs, ranked in a
 *    pot of their own, into a fixed round of 16. Copied from the EURO (C980).
 *  - `bestThirds` with 12 groups: the top two and the best eight third-placed clubs into a
 *    fixed round of 32, with a game for third place. Copied from the World Cup (C1991).
 *
 * `crossed`, the fixed bracket of the Swedish cup (A1 v D2, B1 v C2), is the older
 * `groupsKnockout` template (cup.ts) and is not built here.
 *
 * The paper's other two ways have files of their own: the Libertadores and Sudamericana pair,
 * whose third-placed clubs drop into another competition (cuppair.ts), and the league phase
 * of the Champions League (leaguephase.ts).
 *
 * What comes before the group stage is not this file's business. The caller spells out the
 * pots (`entry`) and who takes every place of every group (`seats`); the tests read both
 * from stock and expect the whole competition back, row for row.
 *
 * What may be resized is Claude's reading of "only where the template allows it": the clubs
 * per group everywhere (no row of a template depends on them); the number of groups where
 * the rows follow a rule (`paired`, `draw`: 2, 4, 8 or 16) and not where they are a list
 * (`bestThirds`: 6 or 12, nothing else).
 */
import { fail, isInt, type Objective, type Round, type SettingRow } from './common.ts';
import type { CustomGroupSpec, CustomSettingRow, CustomSpec, CustomStageSpec, SlotSource } from './custom.ts';

/** How the clubs of a group stage get into the knockout. */
export type GroupsThrough = 'crossed' | 'paired' | 'draw' | 'bestThirds';

export const GROUPS_THROUGH: readonly GroupsThrough[] = ['crossed', 'paired', 'draw', 'bestThirds'];

/** How many groups each way can have. */
export const GROUP_COUNTS: Readonly<Record<GroupsThrough, readonly number[]>> = {
  crossed: [2, 4, 8, 16], paired: [2, 4, 8, 16], draw: [2, 4, 8, 16], bestThirds: [6, 12],
};

/** The stock competition each way is copied from, by its path in the tree. `bestThirds` has one per size. */
export function stockOriginal(through: GroupsThrough, groups: number): string {
  if (through === 'crossed') return 'UEFA/SWED/C220';
  if (through === 'paired') return 'C2136';
  if (through === 'draw') return 'AFC/C3005';
  return groups === 12 ? 'C1991' : 'UEFA/C980';
}

/** The tie-breakers of the pot that ranks the third-placed clubs, as the EURO and the World Cup have them. */
export const COLLECTOR_SORT: readonly string[] = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'WINS'];

export interface GroupsShape {
  /** Ties of each knockout round, first round first; the last one is the final. The game for third place is not in here. */
  ties: number[];
  /** A game for third place between the two losers of the semi-finals (stock: the World Cup). */
  thirdPlace: boolean;
  /** Third-placed clubs that go on. */
  bestThirds: number;
  /** Final places the stock original keeps for next season (`UpdateTable`). */
  recordPlaces: number;
}

/** What a way makes of a number of groups. Throws when the way has no such size. */
export function groupsShape(through: GroupsThrough, groups: number): GroupsShape {
  if (!GROUPS_THROUGH.includes(through)) fail(`how the clubs go through must be one of ${GROUPS_THROUGH.join(', ')}, got ${JSON.stringify(through)}`);
  if (!GROUP_COUNTS[through].includes(groups)) {
    const sizes = GROUP_COUNTS[through];
    fail(through === 'bestThirds'
      ? `stock has best third-placed clubs with 6 groups (the EURO: the best four) and with 12 (the World Cup: the best eight), not with ${groups}. KNOCKOUT.md: pick the nearest stock format`
      : `groups must be ${sizes.slice(0, -1).join(', ')} or ${sizes[sizes.length - 1]}, got ${groups}`);
  }
  const bestThirds = through !== 'bestThirds' ? 0 : groups === 12 ? 8 : 4;
  const ties: number[] = [];
  for (let n = (groups * 2 + bestThirds) / 2; n >= 1; n /= 2) ties.push(n);
  const recordPlaces = through === 'crossed' ? 2 : through !== 'bestThirds' ? 1 : groups === 12 ? 8 : 2;
  return { ties, thirdPlace: through === 'bestThirds' && groups === 12, bestThirds, recordPlaces };
}

/** One knockout round: what is data in a stock competition (dates, legs, names, rules). */
export interface GroupsRound {
  legs?: 1 | 2;
  /** Long name of the stage. Default: by the size of the round. */
  name?: string;
  /** `match_matchsituation`. Default: by the size of the round. */
  situation?: string;
  /** Fixture rows on the stage, round 1 first... */
  rounds?: readonly Round[];
  /** ...or on each tie, one list per tie (stock does both). */
  tieRounds?: readonly (readonly Round[])[];
  /** Long name of every tie. Default: blank. */
  tieName?: string;
  /** Board objectives written on every tie. */
  objectives?: readonly Objective[];
  /** Rows written as they are on the stage, after the template's own. */
  settings?: readonly CustomSettingRow[];
}

export interface GroupsCupInput {
  assetId: number;
  /** `comp_type`. Default `CUP`. */
  compType?: string;
  through: Exclude<GroupsThrough, 'crossed'>;
  /** The stages before the group stage: the pots its clubs come from. */
  entry: readonly CustomStageSpec[];
  /** One list per group: who takes its places 1, 2, 3... (a place of an `entry` group). Its length is the number of groups. */
  seats: readonly (readonly (SlotSource | null)[])[];
  groupSize: number;
  /** Times each pair of a group meets. */
  games: number;
  groupStage?: {
    name?: string;
    sort?: readonly string[];
    /** Fixture rows on the stage... */
    rounds?: readonly Round[];
    /** ...or on each group, one list per group. */
    groupRounds?: readonly (readonly Round[])[];
    /** Board objectives written on every group. */
    objectives?: readonly Objective[];
    settings?: readonly CustomSettingRow[];
  };
  /** The knockout rounds, first one first; the last one is the final. */
  knockout: readonly GroupsRound[];
  /** The game for third place, for the one way that has it (12 groups with best thirds). */
  thirdPlace?: GroupsRound;
  /** Mark the final's winner as the champion (`info_slot_champ 1`). Default: yes. Stock's Women's Intl. Cup has no such row. */
  champion?: boolean;
  /** Final places kept for next season. Default: as many as the stock original keeps. */
  recordPlaces?: number;
  lastSeason?: readonly number[];
  settings?: { comp?: readonly SettingRow[] };
}

/** One side of a fixed tie: a place of a group (groups counted from 0), or one of the best third-placed clubs by rank. */
type Side = readonly [group: number, place: 1 | 2] | readonly ['third', rank: number];

/**
 * The EURO's round of 16 (C980, S4), tie by tie, slot 1 then slot 2. Groups A to F are 0 to 5.
 * Four group winners meet a third-placed club; A and C's runners-up meet each other.
 */
const EURO_ROUND_OF_16: readonly (readonly [Side, Side])[] = [
  [[0, 2], [2, 2]],
  [[1, 1], ['third', 1]],
  [[3, 1], ['third', 2]],
  [[0, 1], ['third', 3]],
  [[1, 2], [5, 1]],
  [[5, 2], [4, 2]],
  [[2, 1], ['third', 4]],
  [[4, 1], [3, 2]],
];

/** The World Cup's round of 32 (C1991, S6), tie by tie. Groups A to L are 0 to 11. */
const WORLD_CUP_ROUND_OF_32: readonly (readonly [Side, Side])[] = [
  [[0, 2], [1, 2]],
  [[4, 1], ['third', 4]],
  [[5, 1], [2, 2]],
  [[2, 1], [5, 2]],
  [[8, 1], ['third', 6]],
  [[4, 2], [8, 2]],
  [[0, 1], ['third', 1]],
  [[11, 1], ['third', 8]],
  [[3, 1], ['third', 3]],
  [[6, 1], ['third', 5]],
  [[10, 2], [11, 2]],
  [[7, 1], [9, 2]],
  [[1, 1], ['third', 2]],
  [[9, 1], [7, 2]],
  [[10, 1], ['third', 7]],
  [[3, 2], [6, 2]],
];

/** The World Cup's round of 16 (S7): which two ties of the round of 32 meet, counted from 1. Not a plain fold. */
const WORLD_CUP_ROUND_OF_16: readonly (readonly [number, number])[] = [
  [2, 5], [1, 3], [11, 12], [9, 10], [4, 6], [7, 8], [14, 16], [13, 15],
];

/**
 * A competition with a group stage and a knockout, from its pots on, as a `custom` spec.
 * Everything from the group stage on is the template's; the pots are the caller's.
 */
export function groupsCup(input: GroupsCupInput): CustomSpec {
  const count = input.seats.length;
  const through = input.through;
  // A spec can come from a project file, so the type is not proof.
  if ((through as GroupsThrough) === 'crossed') fail('the crossed bracket is the groupsKnockout template');
  const shape = groupsShape(through, count);
  if (!isInt(input.groupSize) || input.groupSize < 3) fail(`a group needs at least 3 clubs for ${through === 'bestThirds' ? 'a third place' : 'two to go through'}, got ${String(input.groupSize)}`);
  if (input.knockout.length !== shape.ties.length) {
    fail(`${count} groups send ${shape.ties[0]! * 2} clubs on, which makes ${shape.ties.length} knockout rounds, but ${input.knockout.length} are given`);
  }
  if (shape.thirdPlace && !input.thirdPlace) fail('this format has a game for third place, as the World Cup has: it needs its date');
  const copaThirdPlace = through === 'paired' && count === 4 && input.compType === 'INTERCUP' && input.thirdPlace !== undefined;
  if (!shape.thirdPlace && !copaThirdPlace && input.thirdPlace) fail('only the format with 12 groups has a game for third place');
  const recordPlaces = input.recordPlaces ?? shape.recordPlaces;
  const most = shape.thirdPlace ? 8 : 2;
  if (!isInt(recordPlaces) || recordPlaces < 0 || recordPlaces > most) fail(`recordPlaces must be 0 to ${most}, got ${String(recordPlaces)}`);
  input.knockout.forEach((round, r) => {
    if (round.tieRounds !== undefined && round.tieRounds.length !== shape.ties[r]) {
      fail(`knockout round ${r + 1}: dates for ${round.tieRounds.length} ties given, it has ${shape.ties[r]}`);
    }
  });

  const stages: CustomStageSpec[] = [...input.entry];
  const groupStage = stages.length;
  const gs = input.groupStage ?? {};
  if (gs.groupRounds !== undefined && gs.groupRounds.length !== count) fail(`group stage: dates for ${gs.groupRounds.length} groups given, it has ${count}`);
  stages.push({
    type: 'groups',
    ...(gs.name !== undefined ? { name: gs.name } : {}),
    ...(gs.sort ? { sort: gs.sort } : {}),
    ...(gs.rounds ? { rounds: gs.rounds } : {}),
    ...(gs.settings ? { settings: gs.settings } : {}),
    groups: input.seats.map((from, g): CustomGroupSpec => ({
      slots: input.groupSize, games: input.games, from,
      ...(gs.objectives ? { objectives: gs.objectives } : {}),
      ...(gs.groupRounds ? { rounds: gs.groupRounds[g]! } : {}),
    })),
  });
  const place = (group: number, position: number): SlotSource => ({ stage: groupStage, group, position });
  const everyGroups = (position: number): SlotSource[] => input.seats.map((_, g) => place(g, position));

  /** The two sides of every tie of the first knockout round. */
  let first: (readonly [SlotSource, SlotSource])[];
  /** Rows the template itself writes on the first round's stage. */
  let firstSettings: CustomSettingRow[] = [];
  let firstDrawn = false;
  /** Later rounds: tie 1 v tie 2, 3 v 4 (`neighbours`), or tie 1 v the last, 2 v the one before (`fold`). */
  let later: 'neighbours' | 'fold' = 'neighbours';
  /** Which ties of the first round meet in the second, when that is a list and not a rule. */
  let second: readonly (readonly [number, number])[] | null = null;

  if (through === 'paired') {
    // Neighbouring groups cross: A1 v B2, then B1 v A2. The winner is in slot 1.
    first = [];
    for (let g = 0; g < count; g += 2) {
      first.push([place(g, 1), place(g + 1, 2)]);
      first.push([place(g + 1, 1), place(g, 2)]);
    }
  } else if (through === 'draw') {
    // A pot of winners and a pot of runners-up in a setup stage with no name, as stock has it.
    const pots = stages.length;
    stages.push({ type: 'setup', name: ' ', groups: [{ slots: count, from: everyGroups(1) }, { slots: count, from: everyGroups(2) }] });
    first = input.seats.map(() => [{ stage: pots, group: 0, position: 0 }, { stage: pots, group: 1, position: 0 }] as const);
    firstDrawn = true;
    // Two clubs of one group cannot be drawn together (KNOCKOUT.md: same-group protection).
    firstSettings = [['advance_maxteamsgroup', 1], ['advance_maxteamsstageref', { stage: groupStage }]];
    later = 'fold';
  } else {
    // The pot that ranks the third-placed clubs. The EURO carries the points over, the World Cup the whole record.
    const collector = stages.length;
    stages.push({
      type: 'setup', name: ' ',
      groups: [{
        slots: count, from: everyGroups(3),
        settings: [[count === 12 ? 'advance_standingskeep' : 'advance_pointskeep', { stage: groupStage }], ...COLLECTOR_SORT.map((rule): CustomSettingRow => ['standings_sort', rule])],
      }],
    });
    let thirds = collector;
    if (count === 12) {
      // The World Cup's own stage for the best eight, with the key nobody has read (KNOCKOUT.md 5b).
      // Stock calls it S5B and goes on with S6, so the stages after it are named by hand below.
      thirds = stages.length;
      stages.push({
        type: 'setup', name: ' ', short: `S${collector + 1}B`,
        groups: [{
          slots: shape.bestThirds, from: Array.from({ length: shape.bestThirds }, (_, i) => ({ stage: collector, group: 0, position: i + 1 })),
          settings: [['advance_2026_wc_third_place_setup', { stage: groupStage }]],
        }],
      });
      second = WORLD_CUP_ROUND_OF_16;
    }
    const side = (s: Side): SlotSource => (s[0] === 'third' ? { stage: thirds, group: 0, position: s[1] } : place(s[0], s[1]));
    first = (count === 12 ? WORLD_CUP_ROUND_OF_32 : EURO_ROUND_OF_16).map(([a, b]) => [side(a), side(b)] as const);
  }

  /** After a stage with a name of its own (S5B), a stage is not called by its place any more. */
  const renamed = through === 'bestThirds' && count === 12;
  const knockout = (round: GroupsRound, sides: readonly (readonly [SlotSource, SlotSource])[], extra: { settings?: readonly CustomSettingRow[]; drawn?: boolean; situation?: string; champion?: boolean }): number => {
    const settings = [...(extra.settings ?? []), ...(round.settings ?? [])];
    const situation = round.situation ?? extra.situation;
    stages.push({
      type: 'knockout', legs: round.legs ?? 1,
      ...(renamed ? { short: `S${stages.length}` } : {}),
      ...(round.name !== undefined ? { name: round.name } : {}),
      ...(situation !== undefined ? { situation } : {}),
      ...(extra.drawn ? { drawn: true } : {}),
      ...(round.rounds ? { rounds: round.rounds } : {}),
      ...(settings.length > 0 ? { settings } : {}),
      groups: sides.map((from, i): CustomGroupSpec => ({
        from,
        ...(round.tieName !== undefined ? { name: round.tieName } : {}),
        ...(round.objectives ? { objectives: round.objectives } : {}),
        ...(round.tieRounds ? { rounds: round.tieRounds[i]! } : {}),
        ...(extra.champion ? { zones: { champion: [1] } } : {}),
      })),
    });
    return stages.length - 1;
  };
  const winner = (stage: number, tie: number): SlotSource => ({ stage, group: tie, position: 1 });

  let previous = -1;
  let quarterFinals = -1;
  let final = -1;
  let thirdPlace = -1;
  input.knockout.forEach((round, r) => {
    const ties = shape.ties[r]!;
    const isFinal = r === input.knockout.length - 1;
    let sides: (readonly [SlotSource, SlotSource])[];
    if (r === 0) sides = first;
    else if (r === 1 && second) sides = second.map(([a, b]) => [winner(previous, a - 1), winner(previous, b - 1)] as const);
    else if (later === 'fold') sides = Array.from({ length: ties }, (_, i) => [winner(previous, i), winner(previous, 2 * ties - 1 - i)] as const);
    else sides = Array.from({ length: ties }, (_, i) => [winner(previous, 2 * i), winner(previous, 2 * i + 1)] as const);
    if (isFinal && input.thirdPlace) {
      // The two losers of the semi-finals, in a stage of its own before the final.
      thirdPlace = knockout(input.thirdPlace!, [[{ stage: previous, group: 0, position: 2 }, { stage: previous, group: 1, position: 2 }]], { situation: 'THIRDPLACE' });
    }
    const stage = knockout(round, sides, {
      ...(r === 0 ? { settings: firstSettings, drawn: firstDrawn } : {}),
      ...(isFinal && input.champion !== false ? { champion: true } : {}),
    });
    if (ties === 4) quarterFinals = stage;
    if (isFinal) final = stage;
    previous = stage;
  });

  // Places three to eight, as the World Cup keeps them: the third-place game, then the losers of the quarter-finals.
  const recordAlso: { stage: number; group: number; position: number; place: number }[] = [];
  for (let place_ = 3; place_ <= recordPlaces; place_++) {
    recordAlso.push(place_ <= 4
      ? { stage: thirdPlace, group: 0, position: place_ - 2, place: place_ }
      : { stage: quarterFinals, group: place_ - 5, position: 2, place: place_ });
  }

  return {
    kind: 'custom', assetId: input.assetId, compType: input.compType ?? 'CUP',
    ...(recordPlaces > 0 ? { record: { stage: final, group: 0, places: Math.min(2, recordPlaces) } } : {}),
    ...(recordAlso.length > 0 ? { recordAlso } : {}),
    ...(input.lastSeason ? { lastSeason: input.lastSeason } : {}),
    stages,
    ...(input.settings ? { settings: input.settings } : {}),
  };
}
