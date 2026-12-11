/**
 * FET database exports (CLAUDE.md §4B): tab-separated text with a header row,
 * UTF-8 without BOM, CRLF. The same golden rule as compdata applies: load -> save
 * unchanged gives back the same bytes, so cells are kept as the exact strings read.
 * There is no quoting in these files (quote characters are ordinary text).
 */
import { joinLines, splitLines, type TextMeta } from './text.ts';
import { toInt } from './util.ts';
import type { DbLookup } from './validate-db.ts';

export interface Table {
  /** File name without `.txt`, as it was given (`teams`, `LanguageStrings1`). */
  name: string;
  header: string[];
  rows: string[][];
  meta: TextMeta;
}

export function parseTable(name: string, text: string): Table {
  const { lines, meta } = splitLines(text);
  const [headerLine, ...rest] = lines;
  return {
    name,
    header: headerLine === undefined ? [] : headerLine.split('\t'),
    rows: rest.map((l) => l.split('\t')),
    meta,
  };
}

export function serializeTable(table: Table): string {
  const lines = table.header.length === 0 && table.rows.length === 0
    ? []
    : [table.header.join('\t'), ...table.rows.map((r) => r.join('\t'))];
  return joinLines(lines, table.meta);
}

/** Index of a column by its header name, or -1. */
export function columnIndex(table: Table, column: string): number {
  return table.header.indexOf(column);
}

/** All values of one column, in row order. Throws when the column does not exist. */
export function columnValues(table: Table, column: string): string[] {
  const i = columnIndex(table, column);
  if (i === -1) throw new Error(`${table.name}: no column "${column}"`);
  return table.rows.map((r) => r[i] ?? '');
}

// FET's save dialog reports -1..4094 for these three fields. Cup asset ids are separate.
export const MAX_LEAGUE_ID = 4094;

export function leagueIdProblem(tables: readonly Table[]): string | null {
  for (const table of tables) {
    const name = table.name.toLowerCase();
    if (name !== 'leagues' && name !== 'leagueteamlinks') continue;
    for (const field of name === 'leagues' ? ['leagueid'] : ['leagueid', 'prevleagueid']) {
      const i = columnIndex(table, field);
      if (i < 0) continue;
      for (const row of table.rows) {
        const value = Number(row[i]);
        if (!row[i]?.trim() || !Number.isInteger(value) || value < -1 || value > MAX_LEAGUE_ID) {
          return `FET cannot save ${name}.${field} = "${row[i] ?? ''}". The range is -1 to ${MAX_LEAGUE_ID}. Use a free league ID from 1 to ${MAX_LEAGUE_ID} and update its references.`;
        }
      }
    }
  }
  return null;
}

export interface Db extends DbLookup {
  /** Every loaded table, keyed by lower-case name. */
  tables: Map<string, Table>;
  /** stringid -> sourcetext over LanguageStrings1 + 2, treated as one table (CLAUDE.md §4.9). */
  strings?: Map<string, string>;
  /** leagueid column of leagues.txt. */
  leagueIds?: Set<number>;
  /** teamid column of teams.txt. */
  teamIds?: Set<number>;
  /** How many clubs each league has: the rows of leagueteamlinks.txt by their `leagueid`. */
  leagueSizes?: Map<number, number>;
}

const LANGUAGE_TABLE = /^languagestrings(\d*)$/;

function intSet(table: Table, column: string): Set<number> | undefined {
  if (columnIndex(table, column) === -1) return undefined;
  const out = new Set<number>();
  for (const v of columnValues(table, column)) {
    const n = toInt(v);
    if (!Number.isNaN(n)) out.add(n);
  }
  return out;
}

function indexStrings(db: Db): void {
  delete db.strings;
  const languageTables = [...db.tables.entries()]
    .map(([name, table]) => ({ table, match: LANGUAGE_TABLE.exec(name) }))
    .filter((x) => x.match !== null)
    .sort((a, b) => Number(a.match![1] || 0) - Number(b.match![1] || 0));
  for (const { table } of languageTables) {
    const id = columnIndex(table, 'stringid');
    const text = columnIndex(table, 'sourcetext');
    if (id === -1 || text === -1) continue;
    db.strings ??= new Map();
    for (const row of table.rows) db.strings.set(row[id] ?? '', row[text] ?? '');
  }
}

function indexLeagues(db: Db): void {
  delete db.leagueIds;
  const leagues = db.tables.get('leagues');
  const ids = leagues ? intSet(leagues, 'leagueid') : undefined;
  if (ids) db.leagueIds = ids;
}

function indexTeams(db: Db): void {
  delete db.teamIds;
  const teams = db.tables.get('teams');
  const ids = teams ? intSet(teams, 'teamid') : undefined;
  if (ids) db.teamIds = ids;
}

function indexLinks(db: Db): void {
  delete db.leagueSizes;
  const links = db.tables.get('leagueteamlinks');
  if (!links || columnIndex(links, 'leagueid') === -1) return;
  const sizes = new Map<number, number>();
  for (const v of columnValues(links, 'leagueid')) {
    const league = toInt(v);
    if (!Number.isNaN(league)) sizes.set(league, (sizes.get(league) ?? 0) + 1);
  }
  db.leagueSizes = sizes;
}

/** Put loaded tables together into the lookups the validator and the app use. */
export function buildDb(tables: Iterable<Table>): Db {
  const db: Db = { tables: new Map() };
  for (const t of tables) db.tables.set(t.name.toLowerCase(), t);
  indexStrings(db);
  indexLeagues(db);
  indexTeams(db);
  indexLinks(db);
  return db;
}

/**
 * A database with some tables put in place of the ones of the same name. The database
 * passed in is not changed, and every other table is shared with it, so this costs
 * nothing for the big ones (the language strings are not read again unless one of them
 * is replaced).
 */
export function replaceTables(db: Db, tables: readonly Table[]): Db {
  const next: Db = { ...db, tables: new Map(db.tables) };
  const names = new Set<string>();
  for (const t of tables) {
    const name = t.name.toLowerCase();
    next.tables.set(name, t);
    names.add(name);
  }
  if ([...names].some((name) => LANGUAGE_TABLE.test(name))) indexStrings(next);
  if (names.has('leagues')) indexLeagues(next);
  if (names.has('teams')) indexTeams(next);
  if (names.has('leagueteamlinks')) indexLinks(next);
  return next;
}

/** The tables of `after` that are not the very tables of `before`: what a project changed, in `after`'s order. */
export function changedTables(before: Db, after: Db): Table[] {
  return [...after.tables.entries()].filter(([name, table]) => before.tables.get(name) !== table).map(([, table]) => table);
}

/** Display text of a language string, or undefined. */
export function stringText(db: Db, stringId: string): string | undefined {
  return db.strings?.get(stringId);
}
