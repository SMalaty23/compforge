/**
 * Pre-season tournament template (CLAUDE.md §4.8): a level-6 object under a confederation
 * whose one group hangs straight off it, with no stage in between. Copied from the eleven
 * stock tournaments (C90001 to C90011), which all have the same shape: 8 clubs, 3 games
 * each (`num_limited_games 3` with `LIMITED_SHUFFLED_ROUND_ROBIN`), the fixture rows on the
 * group. No task fills it: the game invites clubs of the leagues named by `schedule_refcomp`.
 */
import { addRows } from '../edit.ts';
import { LEVEL, levelName } from '../schema.ts';
import type { Model } from '../model.ts';
import {
  checkRounds, fail, isInt, node, objectives, rounds, set, setAll, slots,
  type CreatedCompetition, type Objective, type Round, type SettingRow,
} from './common.ts';

export interface PreseasonSpec {
  kind: 'preseason';
  /** The number in its short name `C<code>`. Stock uses 90001 to 90011. */
  code: number;
  /** League ids whose clubs can be invited (`schedule_refcomp`). */
  refLeagues: readonly number[];
  /** `schedule_preseason_invite_date`: a day number, like the schedule's. */
  inviteDay: number;
  /** Clubs in the tournament. Stock: 8. */
  teams: number;
  /** Games each club plays (`num_limited_games`). Stock: 3. */
  limitedGames: number;
  /** `schedule_seasonstartmonth`, where the tournament's leagues do not start in the default month. */
  seasonStartMonth?: string;
  women?: boolean;
  sort?: readonly string[];
  rounds: readonly Round[];
  objectives?: readonly Objective[];
  settings?: { comp?: readonly SettingRow[]; group?: readonly SettingRow[] };
}

export function checkPreseason(model: Model, parentId: number, spec: PreseasonSpec): void {
  const parent = model.nodes.get(parentId);
  if (!parent) return fail(`parent ${parentId} does not exist`);
  if (parent.level !== LEVEL.CONFED) fail(`a pre-season tournament goes under a confederation, not under a ${levelName(parent.level)}`);
  if (!isInt(spec.code) || spec.code <= 0) fail(`code must be a positive whole number, got ${spec.code}`);
  if ([...model.nodes.values()].some((n) => n.short === `C${spec.code}`)) fail(`there is already a C${spec.code}`);
  if (spec.refLeagues.length === 0) fail('a pre-season tournament must name at least one league to invite clubs from');
  for (const league of spec.refLeagues) if (!isInt(league) || league <= 0) fail(`${league} is not a league id`);
  if (!isInt(spec.inviteDay) || spec.inviteDay < 0) fail(`inviteDay must be a day number, got ${spec.inviteDay}`);
  if (!isInt(spec.teams) || spec.teams < 2) fail(`a tournament needs at least 2 clubs, got ${spec.teams}`);
  if (!isInt(spec.limitedGames) || spec.limitedGames < 1 || spec.limitedGames > spec.teams - 1) {
    fail(`each club plays 1 to ${spec.teams - 1} games, got ${spec.limitedGames}`);
  }
  if (spec.rounds.length === 0) fail('a pre-season tournament needs fixture dates');
  checkRounds(spec.rounds, 'pre-season tournament');
}

export function buildPreseason(model: Model, parentId: number, spec: PreseasonSpec, index?: number): CreatedCompetition {
  checkPreseason(model, parentId, spec);
  const comp = node(model, LEVEL.SPECIAL, `C${spec.code}`, undefined, parentId, index);
  for (const league of spec.refLeagues) set(model, comp, 'schedule_refcomp', league);
  if (spec.women) set(model, comp, 'is_women_competition', 'true');
  set(model, comp, 'schedule_preseason_invite_date', spec.inviteDay);
  if (spec.seasonStartMonth !== undefined) set(model, comp, 'schedule_seasonstartmonth', spec.seasonStartMonth);
  setAll(model, comp, spec.settings?.comp);
  addRows(model, 'compids', [[comp]]);

  const group = node(model, LEVEL.GROUP, 'G1', undefined, comp);
  set(model, group, 'match_stagetype', 'LEAGUE');
  set(model, group, 'match_matchsituation', 'GROUP');
  set(model, group, 'num_games', 1);
  set(model, group, 'num_limited_games', spec.limitedGames);
  set(model, group, 'schedule_matchup_behavior', 'LIMITED_SHUFFLED_ROUND_ROBIN');
  for (const rule of spec.sort ?? []) set(model, group, 'standings_sort', rule);
  set(model, group, 'info_slot_champ', 1);
  setAll(model, group, spec.settings?.group);
  slots(model, group, spec.teams);
  objectives(model, group, spec.objectives);
  rounds(model, group, spec.rounds);
  return { comp, stages: [] };
}
