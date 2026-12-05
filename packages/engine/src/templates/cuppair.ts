/**
 * Two cups that hang together: the third-placed clubs of the first one's groups drop into
 * the second one (KNOCKOUT.md §3 and §4, and the fourth row of its table).
 *
 * Samer's decision (KNOCKOUT.md, Dec 2026) is that CompForge copies what EA ships and never
 * makes a format up. Stock has this once, as the Copa Libertadores (C1003) and the Copa
 * Sudamericana (C1014), and both are here as the rows of those two competitions from their
 * group stages on, written as `custom` competitions:
 *
 *  - The upper cup. Eight groups of four, each pair twice. Winners into one pot, runners-up
 *    into another, and a round of 16 drawn between the two with two clubs of one group kept
 *    apart. The third-placed clubs go into a third pot, ranked by the group stage, and out of
 *    it into the lower cup. Quarter-finals out of a draw, then semi-finals and a final out of
 *    pots whose places are read one by one (4th v 1st and 3rd v 2nd; 2nd v 1st).
 *  - The lower cup. Eight groups of four, each pair twice. The runners-up play a play-off
 *    against the eight clubs that came down; its winners are drawn against the group winners
 *    in the round of 16. Every round after that is drawn out of one pot.
 *
 * Nothing is resized (Claude's reading of "only where the template allows it"). The fixtures
 * of a group are a list in the files (`schedule_custom_matchup_behavior`) and it is a list for
 * four clubs; the pots before the upper cup's semi-finals and final each name the stage two
 * rounds back, which a smaller bracket does not have; and stock has no second pair to read a
 * rule off.
 *
 * What the pots before the semi-finals and the final are ranked by in the game is not known:
 * each carries `advance_standingskeep` with a knockout stage. The rows are copied as they are.
 *
 * What comes before the group stages is not this file's business. The caller spells out the
 * pots (`entry`) and who takes every place of a group (`seats`).
 */
import { fail, isInt, type Objective, type Round, type SettingRow } from './common.ts';
import type { CustomGroupSpec, CustomSettingRow, CustomSpec, CustomStageSpec, OutsideSource, SlotSource } from './custom.ts';
import type { GroupsRound } from './groups.ts';

/** The one size stock has, and the two competitions it is copied from, by their paths in the tree. */
export const CUP_PAIR = { groups: 8, groupSize: 4, games: 2, upper: 'CNBL/C1003', lower: 'CNBL/C1014' } as const;

/** Knockout rounds after the group stage: the upper cup's four, and the lower cup's five with its play-off first. */
export const CUP_PAIR_ROUNDS = { upper: 4, lower: 5 } as const;

/**
 * The fixture list both stock competitions give a group of four that meets twice, row for
 * row. Read off the numbers, not confirmed: the first row looks like the games of a round,
 * every other row like one game, the home side's place in the group times 100 plus the
 * visitor's (`402` is the fourth against the second).
 */
const GROUP_OF_FOUR: readonly number[] = [2, 402, 301, 203, 104, 201, 403, 302, 401, 102, 304, 103, 204];

interface PairCupInput {
  assetId: number;
  /** `comp_type`. Default `CUP`. */
  compType?: string;
  /** The stages before the group stage: the pots its clubs come from. */
  entry: readonly CustomStageSpec[];
  /** One list per group, eight of four: who takes its places 1 to 4 (a place of an `entry` group). */
  seats: readonly (readonly (SlotSource | null)[])[];
  /**
   * The number in the group stage's short name, when that is not its place among the stages.
   * Stock: the Libertadores' group stage is `S2` and its fifth stage, the Sudamericana's `S6` and its fourth.
   */
  stageNumber?: number;
  groupStage?: {
    sort?: readonly string[];
    /** Fixture rows, written on the stage as both stock competitions have them. */
    rounds?: readonly Round[];
    /** Board objectives written on every group. */
    objectives?: readonly Objective[];
    /** Rows written as they are on the group stage. */
    settings?: readonly CustomSettingRow[];
  };
  /** The knockout rounds, first one first; the last one is the final. Two legs but for the final, unless a round says otherwise. */
  knockout: readonly GroupsRound[];
  /** Mark the final's winner as the champion (`info_slot_champ 1`). Default: yes. */
  champion?: boolean;
  /** Final places kept for next season, 0 to 2. Default 1, as both stock competitions keep. */
  recordPlaces?: number;
  lastSeason?: readonly number[];
  /** Competitions that have to be settled first, by path (`advance_teamcompdependency`). */
  dependsOn?: readonly string[];
  settings?: { comp?: readonly SettingRow[] };
}

export type UpperCupInput = PairCupInput;

export interface LowerCupInput extends PairCupInput {
  /**
   * The pot of the upper cup its third-placed clubs wait in, by its path in the tree
   * (`upperThirdsPot`). The upper cup has to be in the model already.
   */
  thirdsFrom: string;
}

/** The stages of one of the two cups, being put together. */
class Stages {
  readonly list: CustomStageSpec[];
  readonly groupStage: number;
  private readonly input: PairCupInput;
  constructor(input: PairCupInput, which: 'upper' | 'lower') {
    this.input = input;
    const rounds = CUP_PAIR_ROUNDS[which];
    if (input.seats.length !== CUP_PAIR.groups || input.seats.some((group) => group.length !== CUP_PAIR.groupSize)) {
      fail(`stock has this pair with ${CUP_PAIR.groups} groups of ${CUP_PAIR.groupSize} in each cup, and no other size. KNOCKOUT.md: pick the nearest stock format`);
    }
    if (input.knockout.length !== rounds) fail(`the ${which} cup has ${rounds} knockout rounds after its groups, but ${input.knockout.length} are given`);
    const recordPlaces = input.recordPlaces ?? 1;
    if (!isInt(recordPlaces) || recordPlaces < 0 || recordPlaces > 2) fail(`recordPlaces must be 0 to 2, got ${String(recordPlaces)}`);
    if (input.stageNumber !== undefined && (!isInt(input.stageNumber) || input.stageNumber < 1)) fail(`stageNumber must be 1 or more, got ${String(input.stageNumber)}`);
    const ties = which === 'upper' ? [8, 4, 2, 1] : [8, 8, 4, 2, 1];
    input.knockout.forEach((round, r) => {
      if (round.tieRounds !== undefined && round.tieRounds.length !== ties[r]) fail(`knockout round ${r + 1}: dates for ${round.tieRounds.length} ties given, it has ${ties[r]}`);
    });
    this.list = [...input.entry];
    this.groupStage = this.list.length;
  }

  /** A stage's short name, when the group stage's number is not its place. */
  private named(): { short?: string } {
    return this.input.stageNumber === undefined ? {} : { short: `S${this.input.stageNumber + this.list.length - this.input.entry.length}` };
  }

  groups(settings: readonly CustomSettingRow[]): void {
    const gs = this.input.groupStage ?? {};
    this.list.push({
      type: 'groups', ...this.named(),
      ...(gs.sort ? { sort: gs.sort } : {}),
      ...(gs.rounds ? { rounds: gs.rounds } : {}),
      settings: [
        ...(gs.settings ?? []),
        ['schedule_matchup_behavior', 'CUSTOM'], ...GROUP_OF_FOUR.map((row): CustomSettingRow => ['schedule_custom_matchup_behavior', row]),
        ...settings,
      ],
      groups: this.input.seats.map((from): CustomGroupSpec => ({ slots: CUP_PAIR.groupSize, games: CUP_PAIR.games, from, ...(gs.objectives ? { objectives: gs.objectives } : {}) })),
    });
  }

  /** A stage of pots. `shuffled`: its clubs are drawn (`advance_randomdraw 1`). */
  pots(name: string | undefined, groups: readonly CustomGroupSpec[], more: { shuffled?: boolean; settings?: readonly CustomSettingRow[] } = {}): number {
    this.list.push({
      type: 'setup', ...this.named(),
      ...(name !== undefined ? { name } : {}),
      ...(more.shuffled ? { drawn: true } : {}),
      ...(more.settings ? { settings: more.settings } : {}),
      groups,
    });
    return this.list.length - 1;
  }

  /** A knockout round. `r` is its place in the caller's list. */
  round(r: number, sides: readonly (readonly [SlotSource, SlotSource])[], more: { drawn?: boolean; name?: string; situation?: string; settings?: readonly CustomSettingRow[] } = {}): number {
    const round = this.input.knockout[r]!;
    const isFinal = r === this.input.knockout.length - 1;
    const settings = [...(more.settings ?? []), ...(round.settings ?? [])];
    const name = round.name ?? more.name;
    const situation = round.situation ?? more.situation;
    this.list.push({
      type: 'knockout', legs: round.legs ?? (isFinal ? 1 : 2), ...this.named(),
      ...(name !== undefined ? { name } : {}),
      ...(situation !== undefined ? { situation } : {}),
      ...(more.drawn ? { drawn: true } : {}),
      ...(round.rounds ? { rounds: round.rounds } : {}),
      ...(settings.length > 0 ? { settings } : {}),
      groups: sides.map((from, i): CustomGroupSpec => ({
        from,
        ...(round.tieName !== undefined ? { name: round.tieName } : {}),
        ...(round.objectives ? { objectives: round.objectives } : {}),
        ...(round.tieRounds ? { rounds: round.tieRounds[i]! } : {}),
        ...(isFinal && this.input.champion !== false ? { zones: { champion: [1] } } : {}),
      })),
    });
    return this.list.length - 1;
  }

  spec(comp: readonly SettingRow[]): CustomSpec {
    const recordPlaces = this.input.recordPlaces ?? 1;
    const settings = [...comp, ...(this.input.settings?.comp ?? [])];
    return {
      kind: 'custom', assetId: this.input.assetId, compType: this.input.compType ?? 'CUP',
      ...(recordPlaces > 0 ? { record: { stage: this.list.length - 1, group: 0, places: recordPlaces } } : {}),
      ...(this.input.lastSeason ? { lastSeason: this.input.lastSeason } : {}),
      ...(this.input.dependsOn ? { dependsOn: this.input.dependsOn } : {}),
      stages: this.list,
      ...(settings.length > 0 ? { settings: { comp: settings } } : {}),
    };
  }
}

const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i);
const drawFrom = (stage: number, group: number): SlotSource => ({ stage, group, position: 0 });
const winners = (stage: number, ties: number): SlotSource[] => range(0, ties).map((tie): SlotSource => ({ stage, group: tie, position: 1 }));
/** The clubs in one place of every group, group by group. */
const placed = (stage: number, position: number): SlotSource[] => range(0, CUP_PAIR.groups).map((group): SlotSource => ({ stage, group, position }));

/**
 * The upper cup of the pair from its pots on, as a `custom` spec: the Copa Libertadores'
 * rows from its group stage on. Its pot of third-placed clubs is the third of the stage
 * after its groups (`upperThirdsPot`); the lower cup takes them from there.
 */
export function upperCup(input: UpperCupInput): CustomSpec {
  const s = new Stages(input, 'upper');
  const groups = s.groupStage;
  // No two clubs of one association in a group; what each place of a group leads to, for the cup's own logic.
  s.groups([
    ['advance_maxteamsassoc', 1],
    ['info_cup_advgroup_slot', 1], ['info_cup_advgroup_slot', 2], ['info_cup_ko_othercomp_slot', 3], ['info_cup_ko_slot', 4],
  ]);
  // Three pots, ranked by the group stage. The third one is where the clubs that go down wait.
  const pots = s.pots(undefined, [
    { slots: 8, from: placed(groups, 1) },
    { slots: 8, from: placed(groups, 2) },
    { slots: 8, from: placed(groups, 3), settings: [['advance_does_not_adv_further', 1]] },
  ], { settings: [['advance_standingskeep', { stage: groups }]] });
  // A runner-up (slot 1) against a winner, by draw, never two clubs of one group.
  const roundOf16 = s.round(0, range(0, 8).map(() => [drawFrom(pots, 1), drawFrom(pots, 0)] as const), {
    drawn: true, settings: [['advance_maxteamsgroup', 1], ['advance_maxteamsstageref', { stage: groups }]],
  });
  const quarterDraw = s.pots('FCE_Quarter_Finals_Draw', [{ slots: 8, from: winners(roundOf16, 8) }], { shuffled: true });
  const quarterFinals = s.round(1, range(0, 4).map(() => [drawFrom(quarterDraw, 0), drawFrom(quarterDraw, 0)] as const), { drawn: true });
  // The last two rounds read the places of a pot one by one. Each pot names the stage two rounds back.
  const semiPot = s.pots(undefined, [{ slots: 4, from: winners(quarterFinals, 4) }], { settings: [['advance_standingskeep', { stage: roundOf16 }]] });
  const at = (stage: number, position: number): SlotSource => ({ stage, group: 0, position });
  const semiFinals = s.round(2, [[at(semiPot, 4), at(semiPot, 1)], [at(semiPot, 3), at(semiPot, 2)]]);
  const finalPot = s.pots(undefined, [{ slots: 2, from: winners(semiFinals, 2) }], { settings: [['advance_standingskeep', { stage: quarterFinals }]] });
  s.round(3, [[at(finalPot, 2), at(finalPot, 1)]]);
  // Stock labels the two places that go through on the competition itself.
  return s.spec([['info_label_slot_adv_group', 1], ['info_label_slot_adv_group', 2]]);
}

/**
 * The path of the pot an upper cup's third-placed clubs wait in.
 * `upperPath`: where the upper cup is in the tree. `entryStages`: how many stages it has
 * before its group stage. `stageNumber`: as given to `upperCup`, if it was.
 */
export function upperThirdsPot(upperPath: string, entryStages: number, stageNumber?: number): string {
  return `${upperPath}/S${(stageNumber ?? entryStages + 1) + 1}/G3`;
}

/**
 * The lower cup of the pair from its pots on, as a `custom` spec: the Copa Sudamericana's
 * rows from its group stage on. The upper cup has to be in the model when this is built.
 */
export function lowerCup(input: LowerCupInput): CustomSpec {
  const s = new Stages(input, 'lower');
  const groups = s.groupStage;
  s.groups([]);
  const down = range(1, 8).map((k): OutsideSource => ({ path: input.thirdsFrom, position: k, slot: k }));
  // The runners-up (slot 1) against the clubs that came down from the upper cup, by draw.
  const playoffPots = s.pots('FCE_Round_of_16_Playoffs_Draw', [
    { slots: 8, from: placed(groups, 2) },
    { name: 'FCE_Group_Stage_3rd_Place_Teams', slots: 8, fromOutside: down },
  ], { shuffled: true });
  const playoff = s.round(0, range(0, 8).map(() => [drawFrom(playoffPots, 0), drawFrom(playoffPots, 1)] as const), {
    drawn: true, name: 'FCE_Round_of_16_Playoffs', situation: 'ROUNDX',
  });
  // The group winners (slot 1) against the winners of the play-off, by draw.
  const roundOf16Pots = s.pots('FCE_Round_of_16_Draw', [
    { slots: 8, from: placed(groups, 1) },
    { name: 'FCE_Preliminary_Round_Winners', slots: 8, from: winners(playoff, 8) },
  ], { shuffled: true });
  let previous = s.round(1, range(0, 8).map(() => [drawFrom(roundOf16Pots, 0), drawFrom(roundOf16Pots, 1)] as const), { drawn: true });
  // Then every round out of one pot of the winners of the round before.
  const drawNames: Readonly<Record<number, string>> = { 4: 'FCE_Quarter_Finals_Draw', 2: 'FCE_Semi-Finals_Draw' };
  [4, 2].forEach((ties, i) => {
    const pot = s.pots(drawNames[ties], [{ slots: ties * 2, from: winners(previous, ties * 2) }], { shuffled: true });
    previous = s.round(2 + i, range(0, ties).map(() => [drawFrom(pot, 0), drawFrom(pot, 0)] as const), { drawn: true });
  });
  const [first, second] = winners(previous, 2) as [SlotSource, SlotSource];
  s.round(4, [[first, second]]);
  return s.spec([]);
}
