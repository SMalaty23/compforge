import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_FILES, isClubTable, isInOrder, parse, refColumns, toInt, validate, type CompdataFiles, type Db, type Issue, type Model } from '../src/index.ts';
import { isEntryTable, isValidatorTable, loadCompdataDir, loadDbDir, type LoadedCompdata } from '../src/node.ts';

/** Canonical form: ids are 0..N-1 in file order and every file is in stock row order. */
export function isCanonical(m: Model): boolean {
  return m.nodeList.every((n, i) => n.id === i) && DATA_FILES.every((f) => isInOrder(f, m.rows[f]));
}

/** Id cells that point at no object, as readable lines. */
export function unresolved(m: Model): string[] {
  const out: string[] = [];
  for (const f of DATA_FILES) {
    for (const row of m.rows[f]) {
      for (const c of refColumns(f, row)) if (!m.nodes.has(toInt(row[c]))) out.push(`${f}: ${row.join(',')}`);
    }
  }
  return out;
}

export const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
export const REFERENCE_DIR = path.join(REPO, 'reference');
export const STOCK_DIR = path.join(REFERENCE_DIR, 'stock');
export const DB_DIR = path.join(REFERENCE_DIR, 'db');

let stockDb: Db | undefined;

/** Names, leagues and teams from the reference DB export, read once. */
export function loadStockDb(): Db {
  stockDb ??= loadDbDir(DB_DIR, isValidatorTable).db;
  return stockDb;
}

let entryDb: Db | undefined;

/** The same with the two tables the rules about team entry read on top (nations, teamnationlinks), read once. */
export function loadEntryDb(): Db {
  entryDb ??= loadDbDir(DB_DIR, (name) => isValidatorTable(name) || isEntryTable(name)).db;
  return entryDb;
}

let clubDb: Db | undefined;

/** The same with the tables a club has rows in (players, squads, kits, tactics) and the nations: about 12 MB more, read once. */
export function loadClubDb(): Db {
  clubDb ??= loadDbDir(DB_DIR, (name) => isValidatorTable(name) || isClubTable(name) || name.toLowerCase() === 'nations').db;
  return clubDb;
}

let stock: LoadedCompdata | undefined;

/** The stock FC 27 compdata, read from disk once. */
export function loadStock(): LoadedCompdata {
  stock ??= loadCompdataDir(STOCK_DIR);
  return stock;
}

export function stockFiles(): CompdataFiles {
  return loadStock().files;
}

/** A freshly parsed stock model. Each call returns a new one, so tests can change it freely. */
export function stockModel(): Model {
  return parse(stockFiles());
}

let stockNotes: ReadonlySet<string> | undefined;

/**
 * The issues of a model made from stock that stock itself does not have.
 *
 * Stock has no error and no warning. It has four notes, all about the third-placed clubs of
 * the EURO and of the World Cup (KNOCKOUT.md §7): which places of their pot are out, and that
 * such a club can meet the winner of its own group again. A model made from stock carries
 * them along, so "nothing to report" is said of what is left without them. They are told
 * apart by their text, because ids move. validate.test.ts and validate-knockout.test.ts say
 * what the four are.
 */
export function beyondStock(issues: readonly Issue[]): Issue[] {
  stockNotes ??= new Set(validate(stockModel()).filter((i) => i.sev === 'info').map((i) => i.msg));
  return issues.filter((i) => !(i.sev === 'info' && stockNotes!.has(i.msg)));
}

/** Build compdata text from lines, in stock format (CRLF, trailing CRLF). */
export function crlf(...lines: string[]): string {
  return lines.map((l) => l + '\r\n').join('');
}

/** A tiny but complete compdata set: one confed, one nation, one league (S1/G1) and a level-6 tournament. */
export function tinyFiles() {
  return {
    compobj: crlf(
      '0,0,FIFA,FIFA,-1',
      '1,1,UEFA, ,0',
      '2,2,ENGL,NationName_14,1',
      '3,3,C13,TrophyName_Abbr15_13,2',
      '4,4,S1,FCE_League_Stage,3',
      '5,5,G1, ,4',
      '6,6,C90001, ,1',
      '7,5,G1, ,6',
    ),
    settings: crlf(
      '0,comp_type,NONE',
      '2,nation_id,14',
      '2,rule_suspension,2',
      '3,asset_id,13',
      '3,comp_type,LEAGUE',
      '4,match_matchsituation,LEAGUE',
      '5,num_games,2',
      '5,info_slot_releg,3',
      '5,info_slot_releg,4',
      '7,match_stagetype,LEAGUE',
    ),
    standings: crlf('5,0', '5,1', '5,2', '5,3', '7,0', '7,1'),
    advancement: '',
    schedule: crlf('4,236,1,2,2,1500', '7,190,1,1,1,2000'),
    tasks: crlf(
      '3,start,FillFromLeague,5,13,0,0',
      '3,start,ClearLeagueStats,4,13,0,0',
      '3,end,UpdateLeagueStats,4,13,0,0',
      '3,end,UpdateTable,3,5,1,1',
    ),
    initteams: crlf('3,0,1', '3,1,2'),
    objectives: crlf('5,CHAMPION,1'),
    weather: crlf('2,1,80,10,5,0,5,1600,1900'),
    compids: crlf('3', '6'),
    activeteams: crlf('0', '1', '2'),
  };
}

/** Small seeded PRNG (mulberry32) so "random" tests are repeatable. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)]!;
}

export function randInt(rand: () => number, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}
