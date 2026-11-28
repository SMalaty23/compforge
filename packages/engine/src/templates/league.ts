/**
 * League templates (CLAUDE.md §4.8).
 *
 *  - `league`: one stage, one table. Copied from the Premier League (C13) and the EFL
 *    Championship (C14): competition -> S1 -> G1, filled by `FillFromLeague`, with
 *    `ClearLeagueStats` at the start and `UpdateTable` rows and `UpdateLeagueStats` at the end.
 *  - `splitLeague`: a regular season, then an upper and a lower table that carry it over.
 *    Copied from the Scottish Premiership (C50); the ways stock writes the carry-over in
 *    Korea (C83), Austria (C80) and Denmark (C1) are options.
 */
import { LEVEL } from '../schema.ts';
import type { Model } from '../model.ts';
import {
  advance, checkCompetitionHome, checkGames, checkRounds, checkZones, competition, fail, isInt, lastSeason, node, objectives,
  recordPlaces, rounds, set, setAll, slots, task, zones,
  type CreatedCompetition, type Objective, type Round, type SettingRow, type Zones,
} from './common.ts';

export interface LeagueSpec {
  kind: 'league';
  assetId: number;
  /** The league the clubs come from (`FillFromLeague`, the stats tasks). Defaults to the asset id. */
  leagueId?: number;
  /** Clubs in the table. */
  teams: number;
  /** Times each pair meets (`num_games`). */
  games: number;
  zones?: Zones;
  /** Also write the `info_label_slot_*` rows for the zones. Default: yes. */
  labels?: boolean;
  /** Tie-breakers in order (`standings_sort`). Left out, the stage has none of its own. */
  sort?: readonly string[];
  /** Asset id of the league above (`info_league_promo`). */
  promotesTo?: number;
  /** Asset id of the league below (`info_league_releg`); 0 says there is none. */
  relegatesTo?: number;
  /** Final places written to the competition's table at season end (`UpdateTable`). */
  recordPlaces?: number;
  /** `schedule_year_real` on the stage. Every stock league has it. */
  yearReal?: number;
  /** The fixture calendar, round 1 first. */
  rounds: readonly Round[];
  objectives?: readonly Objective[];
  /** Last season's final places as team ids, champion first (initteams.txt). */
  lastSeason?: readonly number[];
  names?: { stage?: string; group?: string };
  /** Rows written as they are, after the template's own. */
  settings?: { comp?: readonly SettingRow[]; stage?: readonly SettingRow[]; group?: readonly SettingRow[] };
}

/** One of the two tables of a split league's second stage. */
export interface SplitTableSpec {
  zones?: Zones;
  labels?: boolean;
  objectives?: readonly Objective[];
  name?: string;
  settings?: readonly SettingRow[];
}

export interface SplitLeagueSpec {
  kind: 'splitLeague';
  assetId: number;
  leagueId?: number;
  teams: number;
  /** Times each pair meets before the split. */
  games: number;
  /** Places 1 to `top` go to the upper table, the rest to the lower one. */
  top: number;
  /** Times each pair meets after the split. */
  secondGames: number;
  /**
   * How the regular season carries over, as stock writes it: `advance_pointskeep` and
   * `advance_standingskeep` name the first stage, on the second stage or on each of its
   * tables. `percentage` and `rounding` go next to `advance_pointskeep` (Austria: 50, DOWN).
   */
  carry: {
    points?: 'stage' | 'tables';
    standings?: 'stage' | 'tables';
    percentage?: number;
    rounding?: 'UP' | 'DOWN';
  };
  /** The regular-season table. */
  first?: { zones?: Zones; labels?: boolean; objectives?: readonly Objective[]; settings?: readonly SettingRow[] };
  upper?: SplitTableSpec;
  lower?: SplitTableSpec;
  sort?: readonly string[];
  /** Final places of the upper table written to the competition's table at season end. */
  recordPlaces?: number;
  yearReal?: number;
  rounds: readonly Round[];
  secondRounds: readonly Round[];
  lastSeason?: readonly number[];
  names?: { first?: string; second?: string };
  settings?: { comp?: readonly SettingRow[]; first?: readonly SettingRow[]; second?: readonly SettingRow[] };
}

function checkLeagueLinks(spec: { promotesTo?: number; relegatesTo?: number }): void {
  if (spec.promotesTo !== undefined && (!isInt(spec.promotesTo) || spec.promotesTo <= 0)) fail(`promotesTo must be a league's asset id, got ${spec.promotesTo}`);
  if (spec.relegatesTo !== undefined && (!isInt(spec.relegatesTo) || spec.relegatesTo < 0)) fail(`relegatesTo must be a league's asset id or 0, got ${spec.relegatesTo}`);
}

export function checkLeague(model: Model, parentId: number, spec: LeagueSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  if (!isInt(spec.teams) || spec.teams < 2) fail(`a league needs at least 2 teams, got ${spec.teams}`);
  checkGames(spec.games, 'league');
  checkZones(spec.zones, spec.teams, 'league table');
  checkLeagueLinks(spec);
  if (spec.recordPlaces !== undefined && (!isInt(spec.recordPlaces) || spec.recordPlaces < 0 || spec.recordPlaces > spec.teams)) {
    fail(`recordPlaces must be 0 to ${spec.teams}, got ${spec.recordPlaces}`);
  }
  if ((spec.lastSeason ?? []).some((t) => !isInt(t))) fail('lastSeason must be team ids');
  if (spec.rounds.length === 0) fail('a league needs a fixture calendar: no rounds given');
  checkRounds(spec.rounds, 'league');
}

export function buildLeague(model: Model, parentId: number, spec: LeagueSpec, index?: number): CreatedCompetition {
  checkLeague(model, parentId, spec);
  const league = spec.leagueId ?? spec.assetId;

  const comp = competition(model, parentId, spec.assetId, 'LEAGUE', index);
  if (spec.promotesTo !== undefined) set(model, comp, 'info_league_promo', spec.promotesTo);
  if (spec.relegatesTo !== undefined) set(model, comp, 'info_league_releg', spec.relegatesTo);
  setAll(model, comp, spec.settings?.comp);

  const stage = node(model, LEVEL.STAGE, 'S1', spec.names?.stage ?? 'FCE_League_Stage', comp);
  set(model, stage, 'match_matchsituation', 'LEAGUE');
  for (const rule of spec.sort ?? []) set(model, stage, 'standings_sort', rule);
  if (spec.yearReal !== undefined) set(model, stage, 'schedule_year_real', spec.yearReal);
  setAll(model, stage, spec.settings?.stage);

  const group = node(model, LEVEL.GROUP, 'G1', spec.names?.group, stage);
  set(model, group, 'num_games', spec.games);
  zones(model, group, spec.zones, spec.labels ?? true);
  setAll(model, group, spec.settings?.group);
  slots(model, group, spec.teams);
  objectives(model, group, spec.objectives);

  task(model, comp, 'start', 'FillFromLeague', group, league);
  task(model, comp, 'start', 'ClearLeagueStats', stage, league);
  recordPlaces(model, comp, group, spec.recordPlaces);
  task(model, comp, 'end', 'UpdateLeagueStats', stage, league);

  rounds(model, stage, spec.rounds);
  lastSeason(model, comp, spec.lastSeason);
  return { comp, stages: [stage] };
}

export function checkSplitLeague(model: Model, parentId: number, spec: SplitLeagueSpec): void {
  checkCompetitionHome(model, parentId, spec.assetId);
  if (!isInt(spec.teams) || spec.teams < 4) fail(`a split league needs at least 4 teams, got ${spec.teams}`);
  if (!isInt(spec.top) || spec.top < 2 || spec.teams - spec.top < 2) {
    fail(`the split must leave at least 2 clubs in each table: ${spec.top} of ${spec.teams} go up`);
  }
  checkGames(spec.games, 'split league, before the split');
  checkGames(spec.secondGames, 'split league, after the split');
  checkZones(spec.first?.zones, spec.teams, 'regular-season table');
  checkZones(spec.upper?.zones, spec.top, 'upper table');
  checkZones(spec.lower?.zones, spec.teams - spec.top, 'lower table');
  if (spec.carry.points === undefined && spec.carry.standings === undefined) {
    fail('a split league must say how the regular season carries over (carry.points or carry.standings)');
  }
  if ((spec.carry.percentage !== undefined || spec.carry.rounding !== undefined) && spec.carry.points === undefined) {
    fail('carry.percentage and carry.rounding go with carry.points');
  }
  if (spec.recordPlaces !== undefined && (!isInt(spec.recordPlaces) || spec.recordPlaces < 0 || spec.recordPlaces > spec.top)) {
    fail(`recordPlaces must be 0 to ${spec.top} (the upper table), got ${spec.recordPlaces}`);
  }
  if (spec.rounds.length === 0 || spec.secondRounds.length === 0) fail('a split league needs a fixture calendar for both stages');
  checkRounds(spec.rounds, 'split league, before the split');
  checkRounds(spec.secondRounds, 'split league, after the split');
}

export function buildSplitLeague(model: Model, parentId: number, spec: SplitLeagueSpec, index?: number): CreatedCompetition {
  checkSplitLeague(model, parentId, spec);
  const league = spec.leagueId ?? spec.assetId;
  const { carry } = spec;

  const comp = competition(model, parentId, spec.assetId, 'LEAGUE', index);
  setAll(model, comp, spec.settings?.comp);

  const first = node(model, LEVEL.STAGE, 'S1', spec.names?.first ?? 'FCE_League_Stage_1', comp);
  set(model, first, 'match_matchsituation', 'LEAGUE');
  for (const rule of spec.sort ?? []) set(model, first, 'standings_sort', rule);
  if (spec.yearReal !== undefined) set(model, first, 'schedule_year_real', spec.yearReal);
  setAll(model, first, spec.settings?.first);

  const table = node(model, LEVEL.GROUP, 'G1', undefined, first);
  set(model, table, 'num_games', spec.games);
  zones(model, table, spec.first?.zones, spec.first?.labels ?? true);
  setAll(model, table, spec.first?.settings);
  slots(model, table, spec.teams);
  objectives(model, table, spec.first?.objectives);

  /** `advance_pointskeep` (with its percentage and rounding) and `advance_standingskeep`, where the spec puts them. */
  const carryOver = (id: number, where: 'stage' | 'tables'): void => {
    if (carry.points === where) {
      set(model, id, 'advance_pointskeep', first);
      if (carry.percentage !== undefined) set(model, id, 'advance_pointskeeppercentage', carry.percentage);
      if (carry.rounding !== undefined) set(model, id, 'advance_pointskeeprounding', carry.rounding);
    }
    if (carry.standings === where) set(model, id, 'advance_standingskeep', first);
  };

  const second = node(model, LEVEL.STAGE, 'S2', spec.names?.second ?? 'FCE_League_Stage_2', comp);
  set(model, second, 'match_matchsituation', 'LEAGUE');
  carryOver(second, 'stage');
  setAll(model, second, spec.settings?.second);

  const secondTable = (short: string, half: SplitTableSpec | undefined, fallback: string, size: number): number => {
    const group = node(model, LEVEL.GROUP, short, half?.name ?? fallback, second);
    set(model, group, 'num_games', spec.secondGames);
    zones(model, group, half?.zones, half?.labels ?? true);
    carryOver(group, 'tables');
    setAll(model, group, half?.settings);
    slots(model, group, size);
    objectives(model, group, half?.objectives);
    return group;
  };
  const upper = secondTable('G1', spec.upper, 'FCE_Championship_Group', spec.top);
  const lower = secondTable('G2', spec.lower, 'FCE_Bottom_Group', spec.teams - spec.top);

  for (let place = 1; place <= spec.teams; place++) {
    if (place <= spec.top) advance(model, table, place, upper, place);
    else advance(model, table, place, lower, place - spec.top);
  }

  task(model, comp, 'start', 'FillFromLeague', table, league);
  task(model, comp, 'start', 'ClearLeagueStats', first, league);
  recordPlaces(model, comp, upper, spec.recordPlaces);
  task(model, comp, 'end', 'UpdateMultiGroupLeagueStats', second, league);

  rounds(model, first, spec.rounds);
  rounds(model, second, spec.secondRounds);
  lastSeason(model, comp, spec.lastSeason);
  return { comp, stages: [first, second] };
}
