/**
 * Team entry: the ways FC 27 puts teams into a competition (ENTRY.md, Samer's paper).
 *
 * Every season-start fill task of tasks.txt as a typed rule. The rows themselves stay in the
 * model as they were read, in file order, because the order matters (ENTRY.md §1); this is
 * a reading of them and the way to write one. A rule that is read and written back is the
 * same row, cell for cell, and a test holds that for every fill row of stock.
 *
 * What each column holds is CONFIRMED by the stock data where ENTRY.md says so (sums match,
 * ids resolve to the right names). What the game does with a row at run time is not always
 * known: see `ENTRY_READING` for which rules are confirmed and which are the paper's best
 * reading.
 *
 * An action that is not one of the ten is kept as it is (`unknown`), never dropped.
 */
import { indexes, type Model, type Row } from './model.ts';
import { TASK_COL } from './schema.ts';
import { toInt } from './util.ts';

export type EntryRule =
  /**
   * `FillFromLeague` / `FillFromLeagueInOrder`: the clubs of a league of the database.
   * `part` is the second number, `0` everywhere in stock but for the two MLS conferences
   * (`1` and `2`; what decides who goes where is open, CLAUDE.md §12 item 7).
   */
  | { kind: 'league'; league: number; inOrder: boolean; part: number }
  /** `FillWithTeam`: one team into one place, counted from 1. */
  | { kind: 'team'; slot: number; team: number }
  /** `FillFromCompTable`: the first `count` of another competition's table (or of its own: the holder). */
  | { kind: 'table'; comp: number; count: number }
  /**
   * `FillFromCompTableBackupLeague`: the first `count` of a competition's table; for a club that
   * is in already, the best-placed club of `league` that is not in (CONFIRMED, Samer, 5 Dec 2026).
   */
  | { kind: 'tableBackupLeague'; comp: number; league: number; count: number }
  /** `FillFromCompTablePosBackupSameLeague`: the same, the backup being the winner's own league (one row in stock). */
  | { kind: 'tableBackupOwnLeague'; comp: number; count: number }
  /** `FillFromLeagueMaxFromCountry`: the next `count` of a league, while its nation has fewer than `cap` clubs in. */
  | { kind: 'leagueCapped'; league: number; count: number; cap: number }
  /** `FillFromTopCoefficientCountry`: `count` clubs of the country that holds a coefficient rank. */
  | { kind: 'coefficient'; rank: number; count: number; cap: number }
  /** `FillFromTopYear5CoefficientCountry`: the same by another ranking (two rows in stock, both in the Champions League). */
  | { kind: 'coefficientSeason'; rank: number; count: number }
  /** `FillFromSpecialTeamsWithNation`: `count` clubs of a nation out of teamnationlinks. */
  | { kind: 'nation'; nation: number; count: number }
  /** A fill action that is not one of the ten, kept cell for cell. */
  | { kind: 'unknown'; action: string; params: readonly [string, string, string] };

export type EntryKind = EntryRule['kind'];

/** What a rule takes its teams from (ENTRY.md §5.1). */
export type EntrySource = 'league' | 'comp' | 'team' | 'nation' | 'coefficient rank' | 'unknown';

export const ENTRY_SOURCE: Readonly<Record<EntryKind, EntrySource>> = {
  league: 'league', team: 'team', table: 'comp', tableBackupLeague: 'comp', tableBackupOwnLeague: 'comp',
  leagueCapped: 'league', coefficient: 'coefficient rank', coefficientSeason: 'coefficient rank', nation: 'nation', unknown: 'unknown',
};

/**
 * How sure the reading of each rule is.
 *  - `confirmed`: Samer has said what the game does with it (CLAUDE.md §4.5).
 *  - `paper`: ENTRY.md's reading, which the paper itself marks INFERRED. The numbers of
 *    stock fit it; no test in the game has shown it.
 *  - `unknown`: nobody has a reading.
 *
 * A nation row is `confirmed` for which lists of teamnationlinks it searches (Samer,
 * 5 Dec 2026). In which order a nation's clubs come is the dry run's own reading; a row that
 * had to pick says so in what it did (`EntryOutcome.reading` is then `own`).
 */
export const ENTRY_READING: Readonly<Record<EntryKind, 'confirmed' | 'paper' | 'unknown'>> = {
  league: 'confirmed', team: 'confirmed', table: 'confirmed', tableBackupLeague: 'confirmed',
  tableBackupOwnLeague: 'paper', leagueCapped: 'paper', coefficient: 'paper', coefficientSeason: 'paper', nation: 'confirmed', unknown: 'unknown',
};

/** One fill row of tasks.txt, read. */
export interface Entry {
  /** Index of the row in tasks.txt, so the order is kept. */
  row: number;
  /** The competition whose task it is, and the group it fills (compobj ids). */
  comp: number;
  target: number;
  rule: EntryRule;
}

/** True for a season-start fill row. */
export function isEntryRow(row: Row): boolean {
  return row[TASK_COL.when] === 'start' && (row[TASK_COL.action] ?? '').startsWith('Fill');
}

const cell = (row: Row, col: number): string => row[col] ?? '';
/** A cell that is a whole number, written the way a number is written. */
const whole = (text: string): number | null => (/^-?\d+$/.test(text) && String(Number(text)) === text ? Number(text) : null);

/**
 * The rule a fill row is. A row whose cells are not what its action takes (a number where
 * stock always has `0`, a cell that is not a number) is kept as `unknown`, so that writing
 * it back loses nothing.
 */
export function entryRuleOf(row: Row): EntryRule {
  const action = cell(row, TASK_COL.action);
  const raw: readonly [string, string, string] = [cell(row, TASK_COL.p1), cell(row, TASK_COL.p2), cell(row, TASK_COL.p3)];
  const [p1, p2, p3] = raw.map(whole) as [number | null, number | null, number | null];
  const unknown: EntryRule = { kind: 'unknown', action, params: raw };
  if (p1 === null || p2 === null || p3 === null) return unknown;
  switch (action) {
    case 'FillFromLeague': return p3 === 0 ? { kind: 'league', league: p1, inOrder: false, part: p2 } : unknown;
    case 'FillFromLeagueInOrder': return p3 === 0 ? { kind: 'league', league: p1, inOrder: true, part: p2 } : unknown;
    case 'FillWithTeam': return p3 === 0 ? { kind: 'team', slot: p1, team: p2 } : unknown;
    case 'FillFromCompTable': return p3 === 0 ? { kind: 'table', comp: p1, count: p2 } : unknown;
    case 'FillFromCompTableBackupLeague': return { kind: 'tableBackupLeague', comp: p1, league: p2, count: p3 };
    case 'FillFromCompTablePosBackupSameLeague': return p3 === 0 ? { kind: 'tableBackupOwnLeague', comp: p1, count: p2 } : unknown;
    case 'FillFromLeagueMaxFromCountry': return { kind: 'leagueCapped', league: p1, count: p2, cap: p3 };
    case 'FillFromTopCoefficientCountry': return { kind: 'coefficient', rank: p1, count: p2, cap: p3 };
    case 'FillFromTopYear5CoefficientCountry': return p3 === 0 ? { kind: 'coefficientSeason', rank: p1, count: p2 } : unknown;
    case 'FillFromSpecialTeamsWithNation': return p3 === 0 ? { kind: 'nation', count: p1, nation: p2 } : unknown;
    default: return unknown;
  }
}

/** The action and the three parameters a rule is written with. */
export function entryCells(rule: EntryRule): { action: string; params: readonly [string | number, string | number, string | number] } {
  switch (rule.kind) {
    case 'league': return { action: rule.inOrder ? 'FillFromLeagueInOrder' : 'FillFromLeague', params: [rule.league, rule.part, 0] };
    case 'team': return { action: 'FillWithTeam', params: [rule.slot, rule.team, 0] };
    case 'table': return { action: 'FillFromCompTable', params: [rule.comp, rule.count, 0] };
    case 'tableBackupLeague': return { action: 'FillFromCompTableBackupLeague', params: [rule.comp, rule.league, rule.count] };
    case 'tableBackupOwnLeague': return { action: 'FillFromCompTablePosBackupSameLeague', params: [rule.comp, rule.count, 0] };
    case 'leagueCapped': return { action: 'FillFromLeagueMaxFromCountry', params: [rule.league, rule.count, rule.cap] };
    case 'coefficient': return { action: 'FillFromTopCoefficientCountry', params: [rule.rank, rule.count, rule.cap] };
    case 'coefficientSeason': return { action: 'FillFromTopYear5CoefficientCountry', params: [rule.rank, rule.count, 0] };
    case 'nation': return { action: 'FillFromSpecialTeamsWithNation', params: [rule.count, rule.nation, 0] };
    case 'unknown': return { action: rule.action, params: rule.params };
  }
}

/** The tasks.txt row of a rule: `comp, start, action, target, p1, p2, p3`. */
export function entryRow(comp: number, target: number, rule: EntryRule): string[] {
  const { action, params } = entryCells(rule);
  return [String(comp), 'start', action, String(target), ...params.map(String)];
}

/** The fill rows of the model in file order, read; of one competition when `comp` is given. */
export function entriesOf(model: Model, comp?: number): Entry[] {
  const out: Entry[] = [];
  model.rows.tasks.forEach((row, index) => {
    if (!isEntryRow(row)) return;
    const owner = toInt(row[TASK_COL.comp]);
    if (comp !== undefined && owner !== comp) return;
    out.push({ row: index, comp: owner, target: toInt(row[TASK_COL.target]), rule: entryRuleOf(row) });
  });
  return out;
}

/** How many teams a rule asks for. Null for a whole league (as many as it has) and for an action nobody has read. */
export function entryCount(rule: EntryRule): number | null {
  switch (rule.kind) {
    case 'league': case 'unknown': return null;
    case 'team': return 1;
    default: return rule.count;
  }
}

/** The competition a rule reads a table of, when it reads one. */
export function entryTable(rule: EntryRule): number | null {
  return rule.kind === 'table' || rule.kind === 'tableBackupLeague' || rule.kind === 'tableBackupOwnLeague' ? rule.comp : null;
}

/** The league of the database a rule takes clubs from, or falls back on. */
export function entryLeague(rule: EntryRule): number | null {
  return rule.kind === 'league' || rule.kind === 'leagueCapped' || rule.kind === 'tableBackupLeague' ? rule.league : null;
}

/**
 * How many clubs another competition can take from a competition's final table (ENTRY.md §3):
 * the run of places, from the first, that an `UpdateTable` task writes at the end of a season
 * and that initteams.txt has a row for. 0 for a competition whose table nobody writes: the
 * validator refuses a fill that reads more (`entry.table-short`).
 */
export function tablePlaces(model: Model, comp: number): number {
  const written = new Set<number>();
  for (const row of model.rows.tasks) {
    if (row[TASK_COL.action] === 'UpdateTable' && row[TASK_COL.when] === 'end' && toInt(row[TASK_COL.target]) === comp) written.add(toInt(row[TASK_COL.p3]));
  }
  const kept = new Set((indexes(model).initteams.get(comp) ?? []).map((row) => toInt(row[1])));
  let places = 0;
  while (written.has(places + 1) && kept.has(places)) places++;
  return places;
}
