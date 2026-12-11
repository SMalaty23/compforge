/**
 * Competition templates (CLAUDE.md §4.8, §6): typed specs that build what FC 27 ships.
 * `addCompetition` adds one competition from a spec; see each file for the stock
 * competition it is copied from.
 */
import { indexes, type Model } from '../model.ts';
import { TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { addRows } from '../edit.ts';
import { fail, type CreatedCompetition } from './common.ts';
import {
  buildCup, buildGroupsKnockout, buildSuperCup, checkCup, checkGroupsKnockout, checkSuperCup,
  type CupSpec, type GroupsKnockoutSpec, type SuperCupSpec,
} from './cup.ts';
import { buildCustom, checkCustom, type CustomSpec } from './custom.ts';
import { buildLeague, buildSplitLeague, checkLeague, checkSplitLeague, type LeagueSpec, type SplitLeagueSpec } from './league.ts';
import {
  buildPlayoff, buildRelegationPlayoff, checkPlayoff, checkRelegationPlayoff, type PlayoffSpec, type RelegationPlayoffSpec,
} from './playoff.ts';
import { buildPreseason, checkPreseason, type PreseasonSpec } from './preseason.ts';

export type {
  CreatedCompetition, KnockoutSchedule, Objective, Round, SettingRow, Slot, Zones,
} from './common.ts';
export type { CustomGroupSpec, CustomSettingRow, CustomSpec, CustomStageSpec, FillSpec, OutsideSource, SlotSource } from './custom.ts';
export { customShort, customSituation, customSlots, fillCount, fillOfRule, fillRows, groupFill, OWN_TABLE } from './custom.ts';
export { COLLECTOR_SORT, GROUP_COUNTS, GROUPS_THROUGH, groupsCup, groupsShape, stockOriginal } from './groups.ts';
export type { GroupsCupInput, GroupsRound, GroupsShape, GroupsThrough } from './groups.ts';
export { LEAGUE_PHASE_SIZES, leaguePhase, leaguePhaseShape } from './leaguephase.ts';
export { CUP_PAIR, CUP_PAIR_ROUNDS, lowerCup, upperCup, upperThirdsPot } from './cuppair.ts';
export type { LowerCupInput, UpperCupInput } from './cuppair.ts';
export type { LeaguePhaseInput, LeaguePhaseRound, LeaguePhaseShape } from './leaguephase.ts';
export type { CupEntry, CupRoundSpec, CupSpec, DrawRoundPlan, GroupsKnockoutSpec, SeededPlan, SuperCupSpec } from './cup.ts';
export { planDrawCup, planSeededCup } from './cup.ts';
export type { LeagueSpec, SplitLeagueSpec, SplitTableSpec } from './league.ts';
export type { PlayoffSpec, RelegationPlayoffSpec } from './playoff.ts';
export type { PreseasonSpec } from './preseason.ts';
export * from './options.ts';
export * from './world-cup.ts';
export * from './copa-america.ts';
export * from './continental-cups.ts';
export * from './blocks.ts';
export * from './block-rows.ts';

export type CompetitionSpec =
  | LeagueSpec
  | SplitLeagueSpec
  | PlayoffSpec
  | RelegationPlayoffSpec
  | CupSpec
  | GroupsKnockoutSpec
  | SuperCupSpec
  | PreseasonSpec
  | CustomSpec;

export type CompetitionKind = CompetitionSpec['kind'];

export const COMPETITION_KINDS: readonly CompetitionKind[] = [
  'league', 'splitLeague', 'playoff', 'relegationPlayoff', 'cup', 'groupsKnockout', 'superCup', 'preseason', 'custom',
];

/** Throws with a plain message when a spec cannot be built under `parentId`. Changes nothing. */
export function checkCompetitionSpec(model: Model, parentId: number, spec: CompetitionSpec): void {
  switch (spec.kind) {
    case 'league': return checkLeague(model, parentId, spec);
    case 'splitLeague': return checkSplitLeague(model, parentId, spec);
    case 'playoff': return checkPlayoff(model, parentId, spec);
    case 'relegationPlayoff': return checkRelegationPlayoff(model, parentId, spec);
    case 'cup': return checkCup(model, parentId, spec);
    case 'groupsKnockout': return checkGroupsKnockout(model, parentId, spec);
    case 'superCup': return checkSuperCup(model, parentId, spec);
    case 'preseason': return checkPreseason(model, parentId, spec);
    case 'custom': return checkCustom(model, parentId, spec);
    default: return fail(`unknown kind ${JSON.stringify((spec as { kind?: unknown }).kind)}`);
  }
}

/**
 * Add a competition built from a template under `parentId`, at `index` among the parent's
 * children (default: last). The model is left with working ids; `renumber` puts them in
 * file order before anything is written.
 */
export function addCompetition(model: Model, parentId: number, spec: CompetitionSpec, index?: number): CreatedCompetition {
  const created = build(model, parentId, spec, index);
  keepPlaces(model, created.comp);
  return created;
}

function build(model: Model, parentId: number, spec: CompetitionSpec, index?: number): CreatedCompetition {
  switch (spec.kind) {
    case 'league': return buildLeague(model, parentId, spec, index);
    case 'splitLeague': return buildSplitLeague(model, parentId, spec, index);
    case 'playoff': return buildPlayoff(model, parentId, spec, index);
    case 'relegationPlayoff': return buildRelegationPlayoff(model, parentId, spec, index);
    case 'cup': return buildCup(model, parentId, spec, index);
    case 'groupsKnockout': return buildGroupsKnockout(model, parentId, spec, index);
    case 'superCup': return buildSuperCup(model, parentId, spec, index);
    case 'preseason': return buildPreseason(model, parentId, spec, index);
    case 'custom': return buildCustom(model, parentId, spec, index);
    default: return fail(`unknown kind ${JSON.stringify((spec as { kind?: unknown }).kind)}`);
  }
}

/**
 * Every place a competition's `UpdateTable` tasks write gets a row in initteams.txt, `-1`
 * where nobody is known: the table as it is before the first season.
 *
 * Stock has it so: no competition has an `UpdateTable` task for a place without a row (the
 * EURO qualifiers keep 24 places and have 24 empty rows; CLAUDE.md §4.7). And ENTRY.md §3
 * (Samer's paper) asks for it: a competition that something fills from must have the rows.
 * Rows that are there are not touched, so a stock competition that is built again from its
 * own rows comes out as it was.
 */
export function keepPlaces(model: Model, comp: number): void {
  const rows = indexes(model).initteams.get(comp) ?? [];
  const have = new Set(rows.map((row) => toInt(row[1])));
  const missing: number[] = [];
  for (const row of model.rows.tasks) {
    if (row[TASK_COL.action] !== 'UpdateTable' || row[TASK_COL.when] !== 'end' || toInt(row[TASK_COL.target]) !== comp) continue;
    const place = toInt(row[TASK_COL.p3]);
    if (place >= 1 && !have.has(place - 1)) {
      have.add(place - 1);
      missing.push(place - 1);
    }
  }
  missing.sort((a, b) => a - b);
  if (missing.length > 0) addRows(model, 'initteams', missing.map((index) => [comp, index, -1]));
}
