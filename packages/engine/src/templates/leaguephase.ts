/**
 * A league phase, then a knockout: one table, the top places straight into the knockout, the
 * next ones through a play-off, the rest out (KNOCKOUT.md §6).
 *
 * Samer's decision (KNOCKOUT.md, Dec 2026) is that CompForge copies what EA ships and never
 * makes a format up. Stock has the league phase in two shapes, and both are here as the rows
 * of the stock competitions from their league stage on, written as a `custom` competition:
 *
 *  - 36 clubs. Places 1 to 8 wait in the round of 16, places 9 to 24 play a knockout play-off
 *    (9th and 10th against 23rd and 24th, and so on inwards), places 25 to 36 are out. Then
 *    a round of 16, quarter-finals, semi-finals and a final, each drawn out of pots of two.
 *    The Champions League (C223) and the Europa League (C224) play 8 games each in the
 *    table, the Conference League (C226) 6.
 *  - 18 clubs, 6 games each. Places 1 to 4 wait in the quarter-finals, places 5 to 12 play
 *    the play-off (a club of 9th to 12th against one of 5th to 8th), places 13 to 18 are out.
 *    The women's Champions League (C227).
 *
 * The paper names the Champions League. That the other three are copied too, and that the
 * 18-club shape is offered at all, is Claude's reading of "clone one EA already ships".
 *
 * Nothing is resized (Claude's reading of "only where the template allows it"): who meets
 * whom is a list in the files and not a rule, and how the game makes the fixture list of
 * such a table (`schedule_matchup_behavior UEFA`) is known for these three sizes only,
 * because stock has no other.
 *
 * What comes before the league stage is not this file's business. The caller spells out the
 * pots (`entry`) and who takes every place of the table (`seats`).
 *
 * Where the four stock competitions differ from each other, the difference is the caller's
 * to say: whether a round's ties come out of a draw (`drawn`), whether a stage of pots is
 * shuffled (`pots.shuffled`), names, dates, money. What those two switches change in the
 * game is not known; `LEAGUE_PHASE_SIZES` says which stock competition has which.
 */
import { fail, isInt, type Objective, type Round, type SettingRow } from './common.ts';
import type { CustomGroupSpec, CustomSettingRow, CustomSpec, CustomStageSpec, SlotSource } from './custom.ts';
import type { GroupsRound } from './groups.ts';

export interface LeaguePhaseShape {
  clubs: number;
  /** Games each club plays in the table (`num_limited_games`). */
  games: number;
  /** Places 1 to `direct` wait in the round after the play-off. */
  direct: number;
  /** The next `playoff` places play the knockout play-off. Everyone below is out. */
  playoff: number;
  /** Ties of every knockout round after the play-off, first one first; the last is the final. */
  ties: number[];
  /** `match_matchsituation` of the round the play-off leads into. */
  into: 'ROUND16' | 'QUARTER';
  /** The stock competition that has this size, by its path in the tree. */
  original: string;
  /** Final places that competition keeps for next season (`UpdateTable`). */
  recordPlaces: number;
}

/** The sizes stock has. The Europa League (C224) is the first one too, with other switches. */
export const LEAGUE_PHASE_SIZES: readonly LeaguePhaseShape[] = [
  { clubs: 36, games: 8, direct: 8, playoff: 16, ties: [8, 4, 2, 1], into: 'ROUND16', original: 'UEFA/C223', recordPlaces: 1 },
  { clubs: 36, games: 6, direct: 8, playoff: 16, ties: [8, 4, 2, 1], into: 'ROUND16', original: 'UEFA/C226', recordPlaces: 2 },
  { clubs: 18, games: 6, direct: 4, playoff: 8, ties: [4, 2, 1], into: 'QUARTER', original: 'UEFA/C227', recordPlaces: 1 },
];

/** The shape of a league phase. Throws for a size stock does not have. */
export function leaguePhaseShape(clubs: number, games: number): LeaguePhaseShape {
  const shape = LEAGUE_PHASE_SIZES.find((s) => s.clubs === clubs && s.games === games);
  if (!shape) {
    const have = LEAGUE_PHASE_SIZES.map((s) => `${s.clubs} clubs with ${s.games} games each`);
    fail(`stock has a league phase of ${have.slice(0, -1).join(', ')} and ${have[have.length - 1]}, not of ${clubs} clubs with ${games}. KNOCKOUT.md: pick the nearest stock format`);
  }
  return shape;
}

/** One knockout round of a league-phase competition: what is data in the stock competitions. */
export interface LeaguePhaseRound extends GroupsRound {
  /** Its ties come out of a draw (`advance_random_draw_event 1`). */
  drawn?: boolean;
  /**
   * The setup stage its clubs wait in: its long name, and whether it is shuffled
   * (`advance_randomdraw 1`). Default name: as the Champions League has it (the women's for 18
   * clubs). Default for `shuffled`: what every stock competition of that size has. With 36
   * clubs the draws of the quarter-finals and semi-finals are shuffled and the pots of the
   * play-off are not; the pots of the round of 16 differ (not in the Champions League, shuffled
   * in the other two) and are not shuffled unless it is said. With 18 clubs the pots of the
   * quarter-finals are shuffled and those of the play-off are not.
   */
  pots?: { name?: string; shuffled?: boolean };
}

export interface LeaguePhaseInput {
  assetId: number;
  /** `comp_type`. Default `CUP`. */
  compType?: string;
  /** The stages before the league stage: the pots its clubs come from. */
  entry: readonly CustomStageSpec[];
  /** Who takes places 1, 2, 3... of the table (a place of an `entry` group). Its length is the number of clubs. */
  seats: readonly (SlotSource | null)[];
  /** Games each club plays in the table. */
  games: number;
  /**
   * The number in the league stage's short name, when that is not its place among the
   * stages. Stock: the Champions League's league stage is `S12` and its eleventh stage.
   */
  stageNumber?: number;
  league?: {
    sort?: readonly string[];
    /** Fixture rows, written on the table as all four stock competitions have them. */
    rounds?: readonly Round[];
    /** Board objectives written on the table. */
    objectives?: readonly Objective[];
    /** Rows written as they are on the league stage. */
    settings?: readonly CustomSettingRow[];
  };
  /** The knockout play-off. Two legs unless it says otherwise. */
  playoff: LeaguePhaseRound;
  /** The rounds after it, first one first; the last one is the final. Two legs but for the final, unless a round says otherwise. */
  knockout: readonly LeaguePhaseRound[];
  /** Mark the final's winner as the champion (`info_slot_champ 1`). Default: yes. */
  champion?: boolean;
  /** Final places kept for next season, 0 to 2. Default: as many as the stock original keeps. */
  recordPlaces?: number;
  lastSeason?: readonly number[];
  /** Competitions that have to be settled first, by path (`advance_teamcompdependency`). */
  dependsOn?: readonly string[];
  settings?: { comp?: readonly SettingRow[] };
}

/**
 * 36 clubs: the pot of the play-off each tie takes its two clubs from, slot 1 then slot 2.
 * The pots are the places in twos (pot 0 is 9th and 10th, pot 7 is 23rd and 24th), and the
 * list is played twice: ties 1 to 4, then ties 5 to 8.
 */
const PLAYOFF_PAIRS_36: readonly (readonly [number, number])[] = [[4, 3], [7, 0], [6, 1], [5, 2]];
/**
 * 36 clubs: the pot of clubs that wait which the winners of play-off ties 1 to 4 (and 5 to 8)
 * are drawn against. Pot 0 is 1st and 2nd, pot 3 is 7th and 8th.
 */
const WAITING_POT_36: readonly number[] = [0, 3, 2, 1];
/** 36 clubs: the names stock gives the four pots of play-off winners, by the table places their ties came from. */
const WINNER_POTS_36: readonly string[] = ['15-16-17-18', '9-10-23-24', '11-12-21-22', '13-14-19-20'];

/**
 * A competition with a league phase and a knockout, from its pots on, as a `custom` spec.
 * Everything from the league stage on is the template's; the pots are the caller's.
 */
export function leaguePhase(input: LeaguePhaseInput): CustomSpec {
  const shape = leaguePhaseShape(input.seats.length, input.games);
  if (input.knockout.length !== shape.ties.length) {
    fail(`a league phase of ${shape.clubs} clubs has ${shape.ties.length} knockout rounds after its play-off, but ${input.knockout.length} are given`);
  }
  const recordPlaces = input.recordPlaces ?? shape.recordPlaces;
  if (!isInt(recordPlaces) || recordPlaces < 0 || recordPlaces > 2) fail(`recordPlaces must be 0 to 2, got ${String(recordPlaces)}`);
  if (input.stageNumber !== undefined && (!isInt(input.stageNumber) || input.stageNumber < 1)) fail(`stageNumber must be 1 or more, got ${String(input.stageNumber)}`);
  const big = shape.clubs === 36;
  const playoffTies = shape.playoff / 2;
  [input.playoff, ...input.knockout].forEach((round, r) => {
    const ties = r === 0 ? playoffTies : shape.ties[r - 1]!;
    if (round.tieRounds !== undefined && round.tieRounds.length !== ties) {
      fail(`${r === 0 ? 'the play-off' : `knockout round ${r}`}: dates for ${round.tieRounds.length} ties given, it has ${ties}`);
    }
  });

  const stages: CustomStageSpec[] = [...input.entry];
  /** A stage's short name, when the league stage's number is not its place. */
  const named = (): { short?: string } =>
    (input.stageNumber === undefined ? {} : { short: `S${input.stageNumber + stages.length - input.entry.length}` });
  const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i);
  const rows = (key: string, places: readonly number[]): CustomSettingRow[] => places.map((place): CustomSettingRow => [key, place]);

  // The table. The stage of the pots the top places wait in comes three stages later, in both shapes.
  const league = stages.length;
  const waiting = league + 3;
  const lg = input.league ?? {};
  const through = range(1, shape.direct);
  const toPlayoff = range(shape.direct + 1, shape.playoff);
  const out = range(shape.direct + shape.playoff + 1, shape.clubs - shape.direct - shape.playoff);
  stages.push({
    type: 'groups', name: 'FCE_League_Stage', ...named(),
    ...(lg.sort ? { sort: lg.sort } : {}),
    settings: [
      ['schedule_redo_matchups', 1],
      ...(lg.settings ?? []),
      // What a place of the table leads to, twice over as stock has it: for the table on screen and for the cup's own logic.
      ...rows('info_label_slot_adv_group', through), ...rows('info_label_slot_adv_playoff', toPlayoff),
      ...rows('info_cup_advgroup_slot', through), ...rows('info_cup_ko_playoff_slot', toPlayoff), ...rows('info_cup_ko_slot', out),
      ['advance_lsp_force_stage_logic', { stage: waiting }],
    ],
    groups: [{
      name: 'FCE_League_Stage', slots: shape.clubs, games: 1, from: input.seats,
      settings: [['num_limited_games', shape.games], ['schedule_matchup_behavior', 'UEFA']],
      ...(lg.objectives ? { objectives: lg.objectives } : {}),
      ...(lg.rounds ? { rounds: lg.rounds } : {}),
    }],
  });
  const place = (position: number): SlotSource => ({ stage: league, group: 0, position });
  const drawFrom = (stage: number, group: number): SlotSource => ({ stage, group, position: 0 });
  const winner = (stage: number, tie: number): SlotSource => ({ stage, group: tie, position: 1 });

  const setup = (round: LeaguePhaseRound, name: string, shuffled: boolean, groups: readonly CustomGroupSpec[]): number => {
    stages.push({
      type: 'setup', name: round.pots?.name ?? name, ...named(),
      ...(round.pots?.shuffled ?? shuffled ? { drawn: true } : {}),
      groups,
    });
    return stages.length - 1;
  };
  const knockout = (round: LeaguePhaseRound, sides: readonly (readonly [SlotSource, SlotSource])[], extra: { legs: 1 | 2; name?: string; situation?: string; settings?: readonly CustomSettingRow[]; champion?: boolean }): number => {
    const settings = [...(extra.settings ?? []), ...(round.settings ?? [])];
    const situation = round.situation ?? extra.situation;
    const name = round.name ?? extra.name;
    stages.push({
      type: 'knockout', legs: round.legs ?? extra.legs, ...named(),
      ...(name !== undefined ? { name } : {}),
      ...(situation !== undefined ? { situation } : {}),
      ...(round.drawn ? { drawn: true } : {}),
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

  // The play-off: its pots, then its ties. It is a round of its own kind: the round it leads into, and PLAYOFF.
  const playoffPots = setup(input.playoff, 'Knockout Playoff Pots', false, big
    ? range(0, 8).map((k): CustomGroupSpec => {
      const first = shape.direct + 1 + 2 * k;
      return { name: `FCE_Group_Stage_${first}-${first + 1}`, slots: 2, from: [place(first), place(first + 1)] };
    })
    : [
      { name: 'FCE_Group_Stage_5-8', slots: 4, from: range(5, 4).map(place) },
      { name: 'FCE_Group_Stage_9-12', slots: 4, from: range(9, 4).map(place) },
    ]);
  const playoffSides = range(0, playoffTies).map((t) => {
    const [first, second] = big ? PLAYOFF_PAIRS_36[t % 4]! : [1, 0];
    return [drawFrom(playoffPots, first), drawFrom(playoffPots, second)] as const;
  });
  const playoff = knockout(input.playoff, playoffSides, {
    legs: 2, name: 'FCE_Knockout_Playoff', situation: shape.into, settings: [['match_matchsituation', 'PLAYOFF']],
  });

  // The pots of the first round after it: the clubs that waited, and the winners of the play-off.
  const firstRound = input.knockout[0]!;
  let previous: number;
  if (big) {
    const pots = setup(firstRound, 'Round of 16 Pots', false, [
      ...range(0, 4).map((k): CustomGroupSpec => ({ name: `FCE_Group_Stage_${2 * k + 1}-${2 * k + 2}`, slots: 2, from: [place(2 * k + 1), place(2 * k + 2)] })),
      ...range(0, 4).map((j): CustomGroupSpec => ({ name: `FCE_Group_Stage_${WINNER_POTS_36[j]}`, slots: 2, from: [winner(playoff, j), winner(playoff, j + 4)] })),
    ]);
    previous = knockout(firstRound, range(0, 8).map((t) => [drawFrom(pots, 4 + (t % 4)), drawFrom(pots, WAITING_POT_36[t % 4]!)] as const), { legs: 2 });
  } else {
    const pots = setup(firstRound, 'FCE_Quarter_Finals_Draw', true, [
      { slots: 4, from: range(0, 4).map((t) => winner(playoff, t)) },
      { slots: 4, from: range(1, 4).map(place) },
    ]);
    previous = knockout(firstRound, range(0, 4).map(() => [drawFrom(pots, 1), drawFrom(pots, 0)] as const), { legs: 2 });
  }
  if (previous - 1 !== waiting) fail('the stage the top places wait in is not where the table points');

  // The rounds after it: neighbours meet. With 36 clubs each round is drawn out of pots of two; with 18 it is fixed.
  const drawNames: Readonly<Record<number, string>> = { 4: 'FCE_Quarter_Finals_Draw', 2: 'FCE_Semi_Finals_Draw' };
  let final = previous;
  input.knockout.slice(1).forEach((round, r) => {
    const ties = shape.ties[r + 1]!;
    const isFinal = r + 1 === input.knockout.length - 1;
    const pairs = range(0, ties).map((k) => [winner(previous, 2 * k), winner(previous, 2 * k + 1)] as const);
    let sides: readonly (readonly [SlotSource, SlotSource])[] = pairs;
    if (big && !isFinal) {
      const pots = setup(round, drawNames[ties] ?? 'FCE_Setup_Stage', true, pairs.map((from): CustomGroupSpec => ({ slots: 2, from })));
      sides = range(0, ties).map((k) => [drawFrom(pots, k), drawFrom(pots, k)] as const);
    }
    previous = knockout(round, sides, { legs: isFinal ? 1 : 2, ...(isFinal && input.champion !== false ? { champion: true } : {}) });
    final = previous;
  });

  return {
    kind: 'custom', assetId: input.assetId, compType: input.compType ?? 'CUP',
    ...(recordPlaces > 0 ? { record: { stage: final, group: 0, places: recordPlaces } } : {}),
    ...(input.lastSeason ? { lastSeason: input.lastSeason } : {}),
    ...(input.dependsOn ? { dependsOn: input.dependsOn } : {}),
    stages,
    ...(input.settings ? { settings: input.settings } : {}),
  };
}
