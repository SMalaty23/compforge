/**
 * Play-off templates (CLAUDE.md §4.8 "League + play-off comp").
 *
 * A play-off is its own competition (`comp_type PLAYOFF`) that takes places of a league
 * table through advancement. The league names it with `schedule_forcecomp`. Every stock
 * play-off competition starts with two setup stages that hold no groups, the second with
 * `advance_calccompavgs 1`; the templates write them as stock does.
 *
 *  - `playoff`, format `eliminator`: FC 27's six-club promotion play-off, copied from the
 *    EFL Championship's (C414). 5th v 8th and 6th v 7th in one-off eliminators, then 3rd
 *    and 4th meet the winners over two legs, then a final.
 *  - `playoff`, format `semis`: the classic four-club play-off, copied from EFL League
 *    One's (C360): 3rd v 6th and 4th v 5th over two legs, then a final.
 *  - `relegationPlayoff`: one tie between a club of the higher league and one of the lower,
 *    copied from Germany's (C21): 16th of the Bundesliga v 3rd of the 2. Bundesliga.
 */
import { compOf, resolvePath, slotCount, type CompNode, type Model } from '../model.ts';
import { LEVEL } from '../schema.ts';
import {
  advance, checkCompetitionHome, checkKnockoutSchedule, checkLegs, competition, fail, isInt, knockoutSchedule, knockoutStage, node, set,
  setAll, tie,
  type CreatedCompetition, type KnockoutSchedule, type SettingRow,
} from './common.ts';

export interface PlayoffSpec {
  kind: 'playoff';
  assetId: number;
  /** Path of the league table whose places play off, e.g. "UEFA/ENGL/C14/S1/G1". */
  table: string;
  format: 'eliminator' | 'semis';
  /** The best place that plays off: 3 for "3rd to 8th" and for "3rd to 6th". */
  first: number;
  /** Asset id of the league the winner goes up to (`info_league_promo`). */
  promotesTo: number;
  /** Stock: eliminators and the final are one game, the semi-finals two legs. */
  legs?: { eliminator?: 1 | 2; semi?: 1 | 2; final?: 1 | 2 };
  schedule: { eliminator?: KnockoutSchedule; semi: KnockoutSchedule; final: KnockoutSchedule };
  names?: { eliminator?: string; semi?: string; final?: string; semiTies?: readonly [string, string] };
  settings?: {
    comp?: readonly SettingRow[];
    eliminator?: readonly SettingRow[];
    semi?: readonly SettingRow[];
    final?: readonly SettingRow[];
  };
}

export interface RelegationPlayoffSpec {
  kind: 'relegationPlayoff';
  assetId: number;
  /** The club of the higher league: its table and its place there. */
  upper: { table: string; place: number };
  /** The club of the lower league. */
  lower: { table: string; place: number };
  /** Asset ids of the higher and the lower league (`info_league_promo`, `info_league_releg`). */
  promotesTo: number;
  relegatesTo: number;
  /** Stock: two legs. */
  legs?: 1 | 2;
  schedule: KnockoutSchedule;
  /** Long name of the one knockout stage. Stock uses the competition's own name key. */
  name?: string;
  settings?: { comp?: readonly SettingRow[]; stage?: readonly SettingRow[] };
}

/** A league table by path: the group and the competition it belongs to. */
function leagueTable(model: Model, path: string, needPlaces: number, what: string): { group: CompNode; league: CompNode } {
  const id = resolvePath(model, path);
  const group = id === undefined ? undefined : model.nodes.get(id);
  if (!group || group.level !== LEVEL.GROUP) return fail(`${what}: there is no league table at "${path}"`);
  const size = slotCount(model, group.id);
  if (size < needPlaces) fail(`${what}: the table at "${path}" has ${size} places, and place ${needPlaces} is needed`);
  const league = compOf(model, group.id);
  if (!league || league.level !== LEVEL.COMP) return fail(`${what}: "${path}" is not inside a competition`);
  return { group, league };
}

/**
 * The league names its play-off competition with `schedule_forcecomp`. A league can name more than
 * one: stock's 2. Bundesliga (C20) names both the play-off above it and the one below it.
 */
function forceComp(model: Model, league: CompNode, playoff: number): void {
  set(model, league.id, 'schedule_forcecomp', playoff);
}

/** The two setup stages every stock play-off competition opens with. */
function setupStages(model: Model, comp: number): number[] {
  const first = node(model, LEVEL.STAGE, 'S1', 'FCE_Setup_Stage', comp);
  set(model, first, 'match_stagetype', 'SETUP');
  const second = node(model, LEVEL.STAGE, 'S2', 'FCE_Setup_Stage', comp);
  set(model, second, 'match_stagetype', 'SETUP');
  set(model, second, 'advance_calccompavgs', 1);
  return [first, second];
}

export function checkPlayoff(model: Model, parentId: number, spec: PlayoffSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  if (spec.format !== 'eliminator' && spec.format !== 'semis') fail(`play-off format must be "eliminator" or "semis", got ${JSON.stringify(spec.format)}`);
  if (!isInt(spec.first) || spec.first < 1) fail(`the first play-off place must be 1 or more, got ${spec.first}`);
  if (!isInt(spec.promotesTo) || spec.promotesTo <= 0) fail(`promotesTo must be a league's asset id, got ${spec.promotesTo}`);
  const clubs = spec.format === 'eliminator' ? 6 : 4;
  leagueTable(model, spec.table, spec.first + clubs - 1, 'play-off');
  checkLegs(spec.legs?.eliminator, 'eliminator');
  checkLegs(spec.legs?.semi, 'semi-finals');
  checkLegs(spec.legs?.final, 'final');
  if (spec.format === 'eliminator') checkKnockoutSchedule(spec.schedule.eliminator, 2, 'eliminator');
  checkKnockoutSchedule(spec.schedule.semi, 2, 'semi-finals');
  checkKnockoutSchedule(spec.schedule.final, 1, 'final');
}

export function buildPlayoff(model: Model, parentId: number, spec: PlayoffSpec, index?: number): CreatedCompetition {
  checkPlayoff(model, parentId, spec);
  const { group: table, league } = leagueTable(model, spec.table, spec.first, 'play-off');
  const f = spec.first;

  const comp = competition(model, parentId, spec.assetId, 'PLAYOFF', index);
  set(model, comp, 'info_league_promo', spec.promotesTo);
  setAll(model, comp, spec.settings?.comp);
  forceComp(model, league, comp);
  const stages = setupStages(model, comp);
  let short = 3;

  let eliminators: number[] = [];
  if (spec.format === 'eliminator') {
    const legs = spec.legs?.eliminator ?? 1;
    const stage = knockoutStage(model, comp, `S${short++}`, spec.names?.eliminator ?? 'FCE_Playoff_Eliminator', legs, 'QUARTER', spec.settings?.eliminator);
    eliminators = [tie(model, stage, 'G1', undefined, legs), tie(model, stage, 'G2', undefined, legs)];
    // 5th v 8th and 6th v 7th when the play-off starts at 3rd.
    advance(model, table.id, f + 2, eliminators[0]!, 1);
    advance(model, table.id, f + 5, eliminators[0]!, 2);
    advance(model, table.id, f + 3, eliminators[1]!, 1);
    advance(model, table.id, f + 4, eliminators[1]!, 2);
    knockoutSchedule(model, stage, eliminators, spec.schedule.eliminator!);
    stages.push(stage);
  }

  const semiLegs = spec.legs?.semi ?? 2;
  const semiStage = knockoutStage(model, comp, `S${short++}`, spec.names?.semi ?? 'FCE_Promotion_Playoff_Semi', semiLegs, 'SEMI', spec.settings?.semi);
  const names = spec.names?.semiTies ?? [`${f} v ${f + 3}`, `${f + 1} v ${f + 2}`];
  const semis = [tie(model, semiStage, 'G1', names[0], semiLegs), tie(model, semiStage, 'G2', names[1], semiLegs)];
  if (spec.format === 'eliminator') {
    // The two best-placed clubs wait for the eliminator winners.
    advance(model, table.id, f, semis[0]!, 1);
    advance(model, eliminators[0]!, 1, semis[0]!, 2);
    advance(model, table.id, f + 1, semis[1]!, 1);
    advance(model, eliminators[1]!, 1, semis[1]!, 2);
  } else {
    // Stock puts the lower-placed club first: 6th v 3rd, 5th v 4th.
    advance(model, table.id, f + 3, semis[0]!, 1);
    advance(model, table.id, f, semis[0]!, 2);
    advance(model, table.id, f + 2, semis[1]!, 1);
    advance(model, table.id, f + 1, semis[1]!, 2);
  }
  knockoutSchedule(model, semiStage, semis, spec.schedule.semi);
  stages.push(semiStage);

  const finalLegs = spec.legs?.final ?? 1;
  const finalStage = knockoutStage(model, comp, `S${short++}`, spec.names?.final ?? 'FCE_Promotion_Playoff_Final', finalLegs, 'FINAL', spec.settings?.final);
  const final = tie(model, finalStage, 'G1', undefined, finalLegs);
  set(model, final, 'info_slot_promo', 1);
  // Stock crosses the semi-final winners in the four-club format and not in the six-club one.
  const [one, two] = spec.format === 'eliminator' ? [semis[0]!, semis[1]!] : [semis[1]!, semis[0]!];
  advance(model, one, 1, final, 1);
  advance(model, two, 1, final, 2);
  knockoutSchedule(model, finalStage, [final], spec.schedule.final);
  stages.push(finalStage);

  return { comp, stages };
}

export function checkRelegationPlayoff(model: Model, parentId: number, spec: RelegationPlayoffSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  for (const [side, word] of [[spec.upper, 'higher league'], [spec.lower, 'lower league']] as const) {
    if (!isInt(side.place) || side.place < 1) fail(`relegation play-off: the ${word}'s place must be 1 or more, got ${side.place}`);
  }
  const upper = leagueTable(model, spec.upper.table, spec.upper.place, 'relegation play-off');
  const lower = leagueTable(model, spec.lower.table, spec.lower.place, 'relegation play-off');
  if (upper.group.id === lower.group.id) fail('relegation play-off: the two clubs must come from different tables');
  if (!isInt(spec.promotesTo) || spec.promotesTo <= 0) fail(`promotesTo must be a league's asset id, got ${spec.promotesTo}`);
  if (!isInt(spec.relegatesTo) || spec.relegatesTo <= 0) fail(`relegatesTo must be a league's asset id, got ${spec.relegatesTo}`);
  checkLegs(spec.legs, 'relegation play-off');
  checkKnockoutSchedule(spec.schedule, 1, 'relegation play-off');
}

export function buildRelegationPlayoff(model: Model, parentId: number, spec: RelegationPlayoffSpec, index?: number): CreatedCompetition {
  checkRelegationPlayoff(model, parentId, spec);
  const upper = leagueTable(model, spec.upper.table, spec.upper.place, 'relegation play-off');
  const lower = leagueTable(model, spec.lower.table, spec.lower.place, 'relegation play-off');
  const legs = spec.legs ?? 2;

  const comp = competition(model, parentId, spec.assetId, 'PLAYOFF', index);
  set(model, comp, 'info_league_promo', spec.promotesTo);
  set(model, comp, 'info_league_releg', spec.relegatesTo);
  setAll(model, comp, spec.settings?.comp);
  forceComp(model, upper.league, comp);
  if (lower.league.id !== upper.league.id) forceComp(model, lower.league, comp);
  const stages = setupStages(model, comp);

  const stage = knockoutStage(model, comp, 'S3', spec.name ?? `TrophyName_Abbr15_${spec.assetId}`, legs, 'FINAL', spec.settings?.stage);
  const final = tie(model, stage, 'G1', undefined, legs);
  // The winner plays in the higher league next season, the loser in the lower one.
  set(model, final, 'info_slot_promo', 1);
  set(model, final, 'info_slot_releg', 2);
  advance(model, upper.group.id, spec.upper.place, final, 1);
  advance(model, lower.group.id, spec.lower.place, final, 2);
  knockoutSchedule(model, stage, [final], spec.schedule);
  stages.push(stage);
  return { comp, stages };
}
