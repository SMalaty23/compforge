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

export interface Db extends DbLookup {
  /** Every loaded table, keyed by lower-case name. */
  tables: Map<string, Table>;
  /** stringid -> sourcetext over LanguageStrings1 + 2, treated as one table (CLAUDE.md §4.9). */
  strings?: Map<string, string>;
  /** leagueid column of leagues.txt. */
  leagueIds?: Set<number>;
  /** teamid column of teams.txt. */
  teamIds?: Set<number>;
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

/** Put loaded tables together into the lookups the validator and the app use. */
export function buildDb(tables: Iterable<Table>): Db {
  const db: Db = { tables: new Map() };
  for (const t of tables) db.tables.set(t.name.toLowerCase(), t);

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

  const leagues = db.tables.get('leagues');
  if (leagues) {
    const ids = intSet(leagues, 'leagueid');
    if (ids) db.leagueIds = ids;
  }
  const teams = db.tables.get('teams');
  if (teams) {
    const ids = intSet(teams, 'teamid');
    if (ids) db.teamIds = ids;
  }
  return db;
}

/** Display text of a language string, or undefined. */
export function stringText(db: Db, stringId: string): string | undefined {
  return db.strings?.get(stringId);
}
