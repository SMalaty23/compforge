/**
 * A competition spelled out stage by stage (CLAUDE.md §6, §7.5).
 *
 * The other templates know one shape each. This one is told the shape: its stages in
 * order, the groups of each stage, who fills every place (a fill task or a place of an
 * earlier group) and what the places of a table mean. It is what a competition built from
 * blocks in the Builder becomes, and what the Apertura/Clausura format is written in.
 *
 * It writes the rows stock writes for each kind of stage, and nothing else:
 *  - `league`: tables of a league, `match_matchsituation LEAGUE` (Premier League, Liga MX).
 *  - `groups`: a group stage, `match_stagetype LEAGUE` and `match_matchsituation GROUP` (Swedish cup).
 *  - `knockout`: ties of two, `KO1LEG` or `KO2LEGS` with the round as `match_matchsituation`.
 *  - `setup`: a pot nobody plays in, `match_stagetype SETUP`; shuffled when `drawn`
 *    (`advance_randomdraw 1`, as the FA Cup's draw stages).
 *
 * It is checked the same way as the others: stock competitions are taken out and built
 * again from a spec (Liga MX Apertura and Clausura, Argentina's two tournaments, the
 * Premier League, the Community Shield) and every row is compared. The ways from a group
 * stage into a knockout (groups.ts) are written in it too, and rebuild the Women's Intl. Cup,
 * the EURO and the World Cup whole. Two things are here for those: a stage with a short name
 * of its own (`short`) and final places read from more than one group (`recordAlso`).
 *
 * Not covered: clubs that come from another competition's table by advancement (the
 * play-off templates do that, with the rows a play-off competition needs).
 */
import { resolvePath, type Model } from '../model.ts';
import { LEVEL } from '../schema.ts';
import {
  advance, checkAssetFree, checkCompetitionHome, checkGames, checkLegs, checkRounds, checkZones, competition, fail, isInt, lastSeason, node, objectives,
  recordPlaces, rounds, set, setAll, slots, task, zones,
  type CreatedCompetition, type Objective, type Round, type SettingRow, type Zones,
} from './common.ts';

/** A place of a group of this competition: who takes a slot. */
export interface SlotSource {
  /** Index of the stage in `stages` and of the group in that stage, both from 0. */
  stage: number;
  group: number;
  /** The place there, from 1. In a tie, 1 is the winner and 2 the loser. 0 draws a club at random from a pot (CLAUDE.md §4.4). */
  position: number;
}

/**
 * A settings row. Its value is written as it is, or names a stage (or a group) of this
 * competition, for the keys whose value is an object id (`standings_checkrank`,
 * `advance_pointskeep`...): the id is filled in when the competition is built.
 */
export type CustomSettingRow = readonly [key: string, value: string | number | { stage: number; group?: number }];

/** A fill task: clubs put into a group at season start. */
export type FillSpec =
  /** Every club of a league in the database (`FillFromLeague`, or `FillFromLeagueInOrder`). */
  | { league: number; inOrder?: boolean }
  /** Named clubs by team id, into the slots from `firstSlot` (default 1) on (`FillWithTeam`). */
  | { teams: readonly number[]; firstSlot?: number }
  /** The first `places` clubs of another competition's last-season table (`FillFromCompTable`). */
  | { comp: string; places: number };

export interface CustomGroupSpec {
  /** Long name. Default: blank, or `FCE_Group_A`... in a group stage. */
  name?: string;
  /** Places. A tie of a knockout stage always has 2. */
  slots?: number;
  /** Times each pair meets (`num_games`). A tie takes the stage's legs. Left out, no row is written (stock: pots). */
  games?: number;
  zones?: Zones;
  /** Also write the `info_label_slot_*` rows for the zones. Default: yes for a table, no for a tie (as stock). */
  labels?: boolean;
  /** Who takes slot 1, 2, 3... by advancement. `null` leaves a slot to the fill tasks. */
  from?: readonly (SlotSource | null)[];
  /** Fill tasks, in order. */
  fill?: readonly FillSpec[];
  objectives?: readonly Objective[];
  /** Fixture rows written on the group instead of on its stage (stock does both). */
  rounds?: readonly Round[];
  settings?: readonly CustomSettingRow[];
}

export interface CustomStageSpec {
  type: 'setup' | 'league' | 'groups' | 'knockout';
  /**
   * Short name. Default: `S1`, `S2`... by its place among the stages. Stock has a few others:
   * the World Cup's stage of the best third-placed clubs is `S5B`, between `S5` and `S6`.
   */
  short?: string;
  /** Long name. Default: by the kind of stage and, for a knockout round, by its `situation`. */
  name?: string;
  /** Knockout: one game or two legs. Default 1. */
  legs?: 1 | 2;
  /** `match_matchsituation` of a knockout stage. Default: by its number of ties (1 FINAL, 2 SEMI, 4 QUARTER...). */
  situation?: string;
  /** A pot that is shuffled before its places are read (`advance_randomdraw 1`); a knockout round whose ties come out of a draw (`advance_random_draw_event 1`). */
  drawn?: boolean;
  /** Tie-breakers in order (`standings_sort`). */
  sort?: readonly string[];
  /** `schedule_year_real`. Every stock league has it on its first stage. */
  yearReal?: number;
  /** The fixture calendar of the stage, round 1 first. */
  rounds?: readonly Round[];
  settings?: readonly CustomSettingRow[];
  groups: readonly CustomGroupSpec[];
}

export interface CustomSpec {
  kind: 'custom';
  assetId: number;
  /** `comp_type`: `LEAGUE` or `CUP` for what the Builder makes; any stock value is written as it is. */
  compType: string;
  /**
   * A league competition: the league in the database it is played in. Writes `ClearLeagueStats`
   * at the start and `UpdateLeagueStats` at the end, on `statsStage` (default: the first league stage).
   */
  leagueId?: number;
  statsStage?: number;
  /** Leave `ClearLeagueStats` out (stock: Argentina's Clausura, which carries the Apertura's on). */
  keepStats?: boolean;
  /** Asset id of the league above (`info_league_promo`) and below (`info_league_releg`). */
  promotesTo?: number;
  relegatesTo?: number;
  /** Final places written to the competition's table at season end (`UpdateTable`), read from this group. */
  record?: { stage: number; group: number; places: number };
  /**
   * Further places of that table, each read from a place of another group. Stock: the World
   * Cup's third and fourth are the two of its third-place game, its fifth to eighth the losers
   * of the quarter-finals. Written after `record`'s rows, in this order.
   */
  recordAlso?: readonly { stage: number; group: number; position: number; place: number }[];
  /** Last season's final places as team ids, champion first (initteams.txt). */
  lastSeason?: readonly number[];
  stages: readonly CustomStageSpec[];
  /** Rows written as they are on the competition, after the template's own. */
  settings?: { comp?: readonly SettingRow[] };
}

const STAGE_TYPES: readonly CustomStageSpec['type'][] = ['setup', 'league', 'groups', 'knockout'];

/** `match_matchsituation` of a knockout round by its number of ties, when the spec does not say. */
const SITUATION_BY_TIES: Readonly<Record<number, string>> = { 1: 'FINAL', 2: 'SEMI', 4: 'QUARTER', 8: 'ROUND16', 16: 'ROUND32', 32: 'ROUND64' };
/** Default long names of knockout rounds, by `match_matchsituation`. All of them are strings the game has. */
const ROUND_NAMES: Readonly<Record<string, string>> = {
  FINAL: 'FCE_Final', SEMI: 'FCE_Semi_Finals', QUARTER: 'FCE_Quarter_Finals', ROUND16: 'FCE_Round_of_16', ROUND32: 'FCE_Round_of_32',
  ROUND64: 'FCE_Round_of_64', THIRDPLACE: 'FCE_Third_Place', PLAYOFF: 'FCE_Playoffs', QUALIFY: 'FCE_Qualifying_Round',
};
const STAGE_NAMES: Readonly<Record<Exclude<CustomStageSpec['type'], 'knockout'>, string>> = {
  setup: 'FCE_Setup_Stage', league: 'FCE_League_Stage', groups: 'FCE_Group_Stage',
};

/** The round a knockout stage is, as the spec says or by its size. */
export function customSituation(stage: Pick<CustomStageSpec, 'situation' | 'groups'>): string {
  return stage.situation ?? SITUATION_BY_TIES[stage.groups.length] ?? 'ROUNDX';
}

/** How many places a group of a stage has. */
export function customSlots(stage: Pick<CustomStageSpec, 'type'>, group: Pick<CustomGroupSpec, 'slots'>): number {
  return stage.type === 'knockout' ? 2 : (group.slots ?? 0);
}

const isFillLeague = (f: FillSpec): f is Extract<FillSpec, { league: number }> => 'league' in f;
const isFillTeams = (f: FillSpec): f is Extract<FillSpec, { teams: readonly number[] }> => 'teams' in f;

export function checkCustom(model: Model, parentId: number, spec: CustomSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  if (typeof spec.compType !== 'string' || spec.compType === '') fail('compType must be given (LEAGUE, CUP...)');
  if ((spec.stages ?? []).length === 0) fail('a competition needs at least one stage');
  if (spec.leagueId !== undefined && (!isInt(spec.leagueId) || spec.leagueId <= 0)) fail(`leagueId must be a league's id, got ${spec.leagueId}`);
  if (spec.promotesTo !== undefined && (!isInt(spec.promotesTo) || spec.promotesTo <= 0)) fail(`promotesTo must be a league's asset id, got ${spec.promotesTo}`);
  if (spec.relegatesTo !== undefined && (!isInt(spec.relegatesTo) || spec.relegatesTo < 0)) fail(`relegatesTo must be a league's asset id or 0, got ${spec.relegatesTo}`);
  if ((spec.lastSeason ?? []).some((t) => !isInt(t))) fail('lastSeason must be team ids');
  // A second asset id (stock: the league's own id on an Apertura) must be free like the first.
  for (const [key, value] of spec.settings?.comp ?? []) if (key === 'asset_id') checkAssetFree(model, value);

  const shorts = new Set<string>();
  spec.stages.forEach((stage, s) => {
    const what = `stage ${s + 1}`;
    const short = customShort(stage, s);
    // Stock stage names: S1, S4S, S4S2, S5B, Q5. A path is made of them, so two stages cannot share one.
    if (!/^[A-Z][A-Z0-9]*$/.test(short)) fail(`${what}: a stage's short name is capital letters and digits (S1, S5B), got ${JSON.stringify(short)}`);
    if (shorts.has(short)) fail(`${what}: there are two stages called ${short}`);
    shorts.add(short);
    if (!STAGE_TYPES.includes(stage.type)) fail(`${what}: type must be setup, league, groups or knockout, got ${JSON.stringify(stage.type)}`);
    if ((stage.groups ?? []).length === 0) fail(`${what} has no ${stage.type === 'knockout' ? 'tie' : 'group'}`);
    if (stage.type === 'knockout') checkLegs(stage.legs, what);
    else if (stage.legs !== undefined) fail(`${what}: only a knockout stage has legs`);
    checkRounds(stage.rounds, what);
    stage.groups.forEach((group, g) => {
      const where = `${what}, ${stage.type === 'knockout' ? 'tie' : 'group'} ${g + 1}`;
      const size = customSlots(stage, group);
      if (stage.type === 'knockout') {
        if (group.slots !== undefined && group.slots !== 2) fail(`${where}: a tie has 2 places, got ${group.slots}`);
        if (group.games !== undefined) fail(`${where}: a tie plays the stage's legs, it has no games of its own`);
      } else {
        const least = stage.type === 'setup' ? 1 : 2;
        if (!isInt(group.slots) || size < least) fail(`${where} needs at least ${least} ${least === 1 ? 'place' : 'places'}, got ${String(group.slots)}`);
        if (group.games !== undefined) checkGames(group.games, where);
      }
      checkZones(group.zones, size, where);
      checkRounds(group.rounds, where);
      if ((group.from ?? []).length > size) fail(`${where} has ${size} places, but ${group.from!.length} are sent in`);
      (group.from ?? []).forEach((source, i) => {
        if (source === null) return;
        const from = spec.stages[source.stage]?.groups[source.group];
        const fromStage = spec.stages[source.stage];
        if (!from || !fromStage) return fail(`${where}, place ${i + 1}: there is no group ${source.group + 1} in stage ${source.stage + 1} to take a club from`);
        if (source.stage === s && source.group === g) fail(`${where}, place ${i + 1}: a group cannot fill itself`);
        const cap = customSlots(fromStage, from);
        if (!isInt(source.position) || source.position < 0 || source.position > cap) {
          fail(`${where}, place ${i + 1}: asks for place ${source.position} of stage ${source.stage + 1}, group ${source.group + 1}, which has ${cap}`);
        }
        // Stock draws at random only out of setup pots (all 934 rows).
        if (source.position === 0 && fromStage.type !== 'setup') fail(`${where}, place ${i + 1}: only a pot can be drawn from at random, and stage ${source.stage + 1} is a ${fromStage.type} stage`);
      });
      for (const fill of group.fill ?? []) {
        if (isFillLeague(fill)) {
          if (!isInt(fill.league) || fill.league <= 0) fail(`${where}: ${String(fill.league)} is not a league id`);
        } else if (isFillTeams(fill)) {
          if (fill.teams.some((t) => !isInt(t) || t <= 0)) fail(`${where}: named clubs must be team ids`);
          const first = fill.firstSlot ?? 1;
          if (!isInt(first) || first < 1 || first + fill.teams.length - 1 > size) fail(`${where}: ${fill.teams.length} named clubs from place ${first} do not fit its ${size} places`);
        } else {
          const id = resolvePath(model, fill.comp);
          if (id === undefined || model.nodes.get(id)?.level !== LEVEL.COMP) fail(`${where}: there is no competition at "${fill.comp}" to read a table from`);
          if (!isInt(fill.places) || fill.places < 1) fail(`${where}: "${fill.comp}" must give at least one place, got ${fill.places}`);
        }
      }
    });
  });

  const checkRefs = (rows: readonly CustomSettingRow[] | undefined, where: string): void => {
    for (const [key, value] of rows ?? []) {
      if (typeof value !== 'object') continue;
      const stage = spec.stages[value.stage];
      if (!stage || (value.group !== undefined && !stage.groups[value.group])) fail(`${where}: ${key} points at a stage or group that is not there`);
    }
  };
  spec.stages.forEach((stage, s) => {
    checkRefs(stage.settings, `stage ${s + 1}`);
    stage.groups.forEach((group, g) => checkRefs(group.settings, `stage ${s + 1}, group ${g + 1}`));
  });

  if (spec.statsStage !== undefined && spec.stages[spec.statsStage] === undefined) fail(`statsStage ${spec.statsStage} is not one of the ${spec.stages.length} stages`);
  if (spec.leagueId !== undefined && statsStageOf(spec) === undefined) fail('a league competition needs a league stage for its statistics');
  if (spec.record) {
    const stage = spec.stages[spec.record.stage];
    const group = stage?.groups[spec.record.group];
    if (!stage || !group) return fail(`record: there is no group ${spec.record.group + 1} in stage ${spec.record.stage + 1}`);
    const cap = customSlots(stage, group);
    if (!isInt(spec.record.places) || spec.record.places < 0 || spec.record.places > cap) fail(`record: places must be 0 to ${cap}, got ${spec.record.places}`);
  }
  const kept = new Set<number>(Array.from({ length: spec.record?.places ?? 0 }, (_, i) => i + 1));
  for (const also of spec.recordAlso ?? []) {
    const stage = spec.stages[also.stage];
    const group = stage?.groups[also.group];
    if (!stage || !group) return fail(`recordAlso: there is no group ${also.group + 1} in stage ${also.stage + 1}`);
    const cap = customSlots(stage, group);
    if (!isInt(also.position) || also.position < 1 || also.position > cap) fail(`recordAlso: stage ${also.stage + 1}, group ${also.group + 1} has ${cap} places, got place ${also.position}`);
    if (!isInt(also.place) || also.place < 1) fail(`recordAlso: a place of the competition's table is 1 or more, got ${also.place}`);
    if (kept.has(also.place)) fail(`recordAlso: place ${also.place} of the competition's table is written twice`);
    kept.add(also.place);
  }
}

/** The short name of a stage: its own, or `S1`, `S2`... by its place. */
export function customShort(stage: Pick<CustomStageSpec, 'short'>, index: number): string {
  return stage.short ?? `S${index + 1}`;
}

/** The stage the league statistics are kept on: the one the spec names, or the first league stage. */
function statsStageOf(spec: CustomSpec): number | undefined {
  if (spec.statsStage !== undefined) return spec.statsStage;
  const first = spec.stages.findIndex((s) => s.type === 'league');
  return first === -1 ? undefined : first;
}

export function buildCustom(model: Model, parentId: number, spec: CustomSpec, index?: number): CreatedCompetition {
  checkCustom(model, parentId, spec);
  const comp = competition(model, parentId, spec.assetId, spec.compType, index);
  if (spec.promotesTo !== undefined) set(model, comp, 'info_league_promo', spec.promotesTo);
  if (spec.relegatesTo !== undefined) set(model, comp, 'info_league_releg', spec.relegatesTo);
  setAll(model, comp, spec.settings?.comp);

  // Objects first, so that a group can take clubs from any other group whatever the order.
  const stageIds: number[] = [];
  const groupIds: number[][] = [];
  let knockoutNumber = 0;
  spec.stages.forEach((stage, s) => {
    let name = stage.name;
    if (stage.type === 'knockout') {
      knockoutNumber++;
      name ??= ROUND_NAMES[customSituation(stage)] ?? `FCE_Round_${knockoutNumber}`;
    } else {
      name ??= STAGE_NAMES[stage.type];
    }
    const id = node(model, LEVEL.STAGE, customShort(stage, s), name, comp);
    if (stage.type === 'setup') {
      set(model, id, 'match_stagetype', 'SETUP');
      if (stage.drawn) set(model, id, 'advance_randomdraw', 1);
    } else if (stage.type === 'league') {
      set(model, id, 'match_matchsituation', 'LEAGUE');
    } else if (stage.type === 'groups') {
      set(model, id, 'match_stagetype', 'LEAGUE');
      set(model, id, 'match_matchsituation', 'GROUP');
    } else {
      set(model, id, 'match_stagetype', stage.legs === 2 ? 'KO2LEGS' : 'KO1LEG');
      set(model, id, 'match_matchsituation', customSituation(stage));
      if (stage.drawn) set(model, id, 'advance_random_draw_event', 1);
    }
    for (const rule of stage.sort ?? []) set(model, id, 'standings_sort', rule);
    if (stage.yearReal !== undefined) set(model, id, 'schedule_year_real', stage.yearReal);
    stageIds.push(id);

    groupIds.push(stage.groups.map((group, g) => {
      const fallback = stage.type === 'groups' && g < 12 ? `FCE_Group_${String.fromCharCode(65 + g)}` : undefined;
      const groupId = node(model, LEVEL.GROUP, `G${g + 1}`, group.name ?? fallback, id);
      if (stage.type === 'knockout') set(model, groupId, 'num_games', stage.legs ?? 1);
      else if (group.games !== undefined) set(model, groupId, 'num_games', group.games);
      zones(model, groupId, group.zones, group.labels ?? stage.type !== 'knockout');
      slots(model, groupId, customSlots(stage, group));
      objectives(model, groupId, group.objectives);
      return groupId;
    }));
  });

  // Rows passed through, once every object has its id: a value may name a stage or a group.
  const passThrough = (id: number, rows: readonly CustomSettingRow[] | undefined): void => {
    for (const [key, value] of rows ?? []) {
      set(model, id, key, typeof value === 'object' ? (value.group === undefined ? stageIds[value.stage]! : groupIds[value.stage]![value.group]!) : value);
    }
  };
  spec.stages.forEach((stage, s) => {
    passThrough(stageIds[s]!, stage.settings);
    stage.groups.forEach((group, g) => passThrough(groupIds[s]![g]!, group.settings));
  });

  // Who takes which place, target by target as stock lists them.
  spec.stages.forEach((stage, s) => {
    stage.groups.forEach((group, g) => {
      (group.from ?? []).forEach((source, i) => {
        if (source !== null) advance(model, groupIds[source.stage]![source.group]!, source.position, groupIds[s]![g]!, i + 1);
      });
    });
  });

  // Tasks in the order stock keeps: the fills, the league's statistics, the final places.
  spec.stages.forEach((stage, s) => {
    stage.groups.forEach((group, g) => {
      const target = groupIds[s]![g]!;
      for (const fill of group.fill ?? []) {
        if (isFillLeague(fill)) task(model, comp, 'start', fill.inOrder ? 'FillFromLeagueInOrder' : 'FillFromLeague', target, fill.league);
        else if (isFillTeams(fill)) fill.teams.forEach((team, i) => task(model, comp, 'start', 'FillWithTeam', target, (fill.firstSlot ?? 1) + i, team));
        else task(model, comp, 'start', 'FillFromCompTable', target, resolvePath(model, fill.comp)!, fill.places);
      }
    });
  });
  const stats = spec.leagueId === undefined ? undefined : stageIds[statsStageOf(spec)!]!;
  if (stats !== undefined && !spec.keepStats) task(model, comp, 'start', 'ClearLeagueStats', stats, spec.leagueId!);
  if (spec.record) recordPlaces(model, comp, groupIds[spec.record.stage]![spec.record.group]!, spec.record.places);
  for (const also of spec.recordAlso ?? []) task(model, comp, 'end', 'UpdateTable', comp, groupIds[also.stage]![also.group]!, also.position, also.place);
  if (stats !== undefined) task(model, comp, 'end', 'UpdateLeagueStats', stats, spec.leagueId!);

  spec.stages.forEach((stage, s) => {
    rounds(model, stageIds[s]!, stage.rounds);
    stage.groups.forEach((group, g) => rounds(model, groupIds[s]![g]!, group.rounds));
  });
  lastSeason(model, comp, spec.lastSeason);
  return { comp, stages: stageIds };
}
