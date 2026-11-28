/**
 * What the compdata files look like and which cells are compobj ids.
 *
 * This is the single source of truth for id references. The validator, the
 * renumberer, node removal and the diff all read `refColumns`, so they cannot
 * disagree about which cells move when an id changes (CLAUDE.md §4).
 */
import { toInt } from './util.ts';

export const FILES = [
  'compobj', 'settings', 'standings', 'advancement', 'schedule', 'tasks',
  'initteams', 'objectives', 'weather', 'compids', 'activeteams',
] as const;

export type FileName = (typeof FILES)[number];
/** Every file except compobj: plain rows that point at compobj ids. */
export type DataFile = Exclude<FileName, 'compobj'>;

export const DATA_FILES: readonly DataFile[] = FILES.filter((f): f is DataFile => f !== 'compobj');

/** compobj levels (CLAUDE.md §4.1, CONFIRMED). */
export const LEVEL = { ROOT: 0, CONFED: 1, NATION: 2, COMP: 3, STAGE: 4, GROUP: 5, SPECIAL: 6 } as const;

export const LEVEL_NAME: Readonly<Record<number, string>> = {
  0: 'root', 1: 'confederation', 2: 'nation', 3: 'competition', 4: 'stage', 5: 'group', 6: 'pre-season tournament',
};

export function levelName(level: number): string {
  return LEVEL_NAME[level] ?? `level-${level} object`;
}

// ---------------------------------------------------------------------------
// settings.txt keys
// ---------------------------------------------------------------------------

export type SettingKind =
  /** value is a compobj id: remapped on renumber */
  | 'compobj-id'
  /** value is a league id from leagues.txt: never remapped */
  | 'league-id'
  /** the competition's own asset id: never remapped */
  | 'asset-id'
  /** value is a team id from teams.txt: never remapped */
  | 'team-id'
  /** anything else: a number, a flag, a word */
  | 'value';

/** CONFIRMED by the stock files validating (CLAUDE.md §4.2). */
const COMPOBJ_ID_KEYS = [
  'rule_suspension', 'advance_standingskeep', 'advance_pointskeep', 'schedule_forcecomp',
  'advance_teamcompdependency', 'advance_lsp_force_stage_logic', 'advance_maxteamsstageref',
  'standings_checkrank', 'advance_standingsrank', 'schedule_use_dates_comp',
  'advance_2026_wc_third_place_setup',
] as const;

/** League ids, checked against leagues.txt. `info_league_releg 0` means "none" (CLAUDE.md §4.2). */
const LEAGUE_ID_KEYS = ['info_league_promo', 'info_league_releg', 'schedule_refcomp'] as const;

const VALUE_KEYS = [
  'advance_calccompavgs', 'advance_does_not_adv_further', 'advance_maxteamsassoc', 'advance_maxteamsgroup',
  'advance_pointskeeppercentage', 'advance_pointskeeprounding', 'advance_random_draw_event', 'advance_randomdraw',
  'comp_type', 'confederation_id', 'conmebol_seeded_slots', 'conmebol_seeded_slots_special_teams',
  'first_transfer_window', 'second_transfer_window',
  // The four info_cup_* keys are in the stock files but not in CLAUDE.md §4.2. Their values are small
  // table positions (1..36) that mirror info_label_slot_adv_*; the prototype never remapped them and
  // stock validates. Treated as plain values (INFERRED, reported to Samer).
  'info_cup_advgroup_slot', 'info_cup_ko_othercomp_slot', 'info_cup_ko_playoff_slot', 'info_cup_ko_slot',
  'info_label_slot_acl', 'info_label_slot_adv_group', 'info_label_slot_adv_playoff', 'info_label_slot_champ',
  'info_label_slot_promo', 'info_label_slot_promo_playoff', 'info_label_slot_releg', 'info_label_slot_releg_playoff',
  'info_label_slot_uel', 'info_override_slot_labels',
  'info_prize_money', 'info_prize_money_drop', 'info_prize_money_promo',
  'info_slot_champ', 'info_slot_promo', 'info_slot_promo_poss', 'info_slot_releg', 'info_slot_releg_poss',
  'info_uecl_cup_slot', 'is_women_competition', 'league_type',
  'match_canusefancards', 'match_celebrationlevel', 'match_endrulefriendly', 'match_endruleko1leg',
  'match_endruleko2leg1', 'match_endruleko2leg2', 'match_endruleleague', 'match_matchimportance',
  'match_matchsituation', 'match_matchsituation_round', 'match_stadium', 'match_stagetype',
  'nation_id', 'num_games', 'num_limited_games',
  'rule_allowadditionalsub', 'rule_bookings', 'rule_fixedmatchesdates', 'rule_injuries',
  'rule_numgamesbandoubleyellowmax', 'rule_numgamesbandoubleyellowmin', 'rule_numgamesbanredmax',
  'rule_numgamesbanredmin', 'rule_numgamesbanyellowsmax', 'rule_numgamesbanyellowsmin',
  'rule_numsubmatchinterruptions', 'rule_numsubsbench', 'rule_numsubsmatch', 'rule_numyellowstored', 'rule_offsides',
  'schedule_checkconflict', 'schedule_custom_matchup_behavior', 'schedule_internationaldependency',
  'schedule_matchup_behavior', 'schedule_preseason_invite_date', 'schedule_push_jan_season_year',
  'schedule_redo_matchups', 'schedule_seasonstartmonth', 'schedule_stage_draw_date', 'schedule_year_offset',
  'schedule_year_real', 'schedule_year_real_version', 'schedule_year_start',
  'standings_pointsdraw', 'standings_pointsloss', 'standings_pointswin', 'standings_sort', 'standings_use_shadow_table',
  'uefa_seeded_slots', 'uefa_seeded_slots_special_teams', 'women_uefa_seeded_slots',
  'women_uefa_seeded_slots_special_teams',
] as const;

/**
 * Every settings key seen in stock FC 27 (107 keys) and what its value is.
 * A key that is not in here is preserved verbatim and reported, because nobody
 * has said yet whether its value is an id (CLAUDE.md §4.2 "Unknown keys").
 */
export const SETTING_KINDS: ReadonlyMap<string, SettingKind> = new Map<string, SettingKind>([
  ...COMPOBJ_ID_KEYS.map((k): [string, SettingKind] => [k, 'compobj-id']),
  ...LEAGUE_ID_KEYS.map((k): [string, SettingKind] => [k, 'league-id']),
  ['asset_id', 'asset-id'],
  ['info_special_team_id', 'team-id'],
  ...VALUE_KEYS.map((k): [string, SettingKind] => [k, 'value']),
]);

/** Settings keys whose VALUE is a compobj id and must move on renumber. */
export const REF_KEYS: ReadonlySet<string> = new Set<string>(COMPOBJ_ID_KEYS);

// ---------------------------------------------------------------------------
// tasks.txt actions
// ---------------------------------------------------------------------------

/** tasks.txt columns: comp_id, when, action, target_id, p1, p2, p3 */
export const TASK_COL = { comp: 0, when: 1, action: 2, target: 3, p1: 4, p2: 5, p3: 6 } as const;

export interface TaskSpec {
  /** Param columns that hold a compobj id (remapped on renumber). */
  refParams: readonly number[];
  /** Param columns that hold a league id (checked against leagues.txt). */
  leagueParams: readonly number[];
  /** Param columns that hold a team id (checked against teams.txt). */
  teamParams: readonly number[];
}

const task = (refParams: number[] = [], leagueParams: number[] = [], teamParams: number[] = []): TaskSpec =>
  ({ refParams, leagueParams, teamParams });

/** The 14 actions seen in stock FC 27 (CLAUDE.md §4.5). */
export const TASKS: Readonly<Record<string, TaskSpec>> = {
  FillFromLeague: task([], [TASK_COL.p1]),
  FillFromLeagueInOrder: task([], [TASK_COL.p1]),
  FillFromLeagueMaxFromCountry: task([], [TASK_COL.p1]),
  FillWithTeam: task([], [], [TASK_COL.p2]),
  FillFromCompTable: task([TASK_COL.p1]),
  FillFromCompTableBackupLeague: task([TASK_COL.p1], [TASK_COL.p2]),
  FillFromCompTablePosBackupSameLeague: task([TASK_COL.p1]),
  FillFromTopCoefficientCountry: task(),
  FillFromTopYear5CoefficientCountry: task(),
  FillFromSpecialTeamsWithNation: task(),
  ClearLeagueStats: task([], [TASK_COL.p1]),
  UpdateLeagueStats: task([], [TASK_COL.p1]),
  UpdateMultiGroupLeagueStats: task([], [TASK_COL.p1]),
  UpdateTable: task([TASK_COL.p1]),
};

// ---------------------------------------------------------------------------
// which cells are compobj ids
// ---------------------------------------------------------------------------

const NONE: readonly number[] = [];
const COL_0: readonly number[] = [0];
const COL_0_2: readonly number[] = [0, 2];
const TASK_BASE: readonly number[] = [TASK_COL.comp, TASK_COL.target];
const TASK_REF_COLUMNS: ReadonlyMap<string, readonly number[]> = new Map(
  Object.entries(TASKS).map(([action, spec]) => [action, [...TASK_BASE, ...spec.refParams]]),
);

/** Column indexes of the cells in this row that hold a compobj id. */
export function refColumns(file: DataFile, row: readonly string[]): readonly number[] {
  switch (file) {
    case 'settings':
      return REF_KEYS.has(row[1] ?? '') ? COL_0_2 : COL_0;
    case 'advancement':
      return COL_0_2;
    case 'tasks':
      return TASK_REF_COLUMNS.get(row[TASK_COL.action] ?? '') ?? TASK_BASE;
    case 'activeteams':
      return NONE;
    default:
      return COL_0;
  }
}

/** What an id column is called in messages. */
export function refLabel(file: DataFile, col: number, row: readonly string[]): string {
  switch (file) {
    case 'settings': return col === 0 ? 'object' : `${row[1] ?? 'setting'} target`;
    case 'standings': return 'group';
    case 'advancement': return col === 0 ? 'from-group' : 'to-group';
    case 'schedule': return 'stage or group';
    case 'tasks': return col === TASK_COL.comp ? 'competition' : col === TASK_COL.target ? 'target' : `${row[TASK_COL.action] ?? 'task'} parameter`;
    case 'initteams': return 'competition';
    case 'objectives': return 'group';
    case 'weather': return 'nation';
    case 'compids': return 'competition';
    default: return 'id';
  }
}

// ---------------------------------------------------------------------------
// row order
// ---------------------------------------------------------------------------

function whenRank(when: string | undefined): number {
  return when === 'start' ? 0 : when === 'end' ? 1 : 2;
}

/**
 * The order rows are in, in the stock files (CONFIRMED from data, zero exceptions):
 * every file is ascending by its first id column, except advancement.txt which is
 * ascending by the TARGET group, and tasks.txt which also keeps `start` before `end`
 * inside one competition. Rows with equal keys keep the order they were given in.
 *
 * Returns null for files that are never reordered (activeteams).
 */
export function orderKey(file: DataFile, row: readonly string[]): readonly number[] | null {
  switch (file) {
    case 'activeteams': return null;
    case 'advancement': return [toInt(row[2])];
    case 'tasks': return [toInt(row[TASK_COL.comp]), whenRank(row[TASK_COL.when])];
    default: return [toInt(row[0])];
  }
}
