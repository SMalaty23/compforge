/**
 * Load -> model. The originals are only ever read (CLAUDE.md section 0.2): what the
 * Builder adds lives in a project on top of them, and an export goes to a new folder.
 */
import {
  buildDb, countIssues, FILES, isClubTable, missingClubTables, parse, parseTable, replaceTables, validate,
  type CompdataFiles, type Db, type FileName, type Issue, type IssueCounts, type Model, type Table,
} from '@compforge/engine';
import type { DataSource } from './source.ts';

/**
 * The database tables the screens read. The rest is left on disk until it is needed: the
 * tables a club has rows in (players, squads, kits, tactics: about 12 MB) are read when the
 * project makes a club (`loadClubTables`).
 */
const UI_TABLES = /^(languagestrings\d*|leagues|teams|nations|leagueteamlinks|teamnationlinks)$/i;

/** How a file's bytes were read, so an export can write the same bytes back. */
export type TextEncoding = 'utf8' | 'latin1';

export interface Workspace {
  model: Model;
  db: Db;
  issues: Issue[];
  counts: IssueCounts;
  /** Where the data came from, for the footer. */
  origin: { source: string; compdataDir: string; dbDir: string };
  /** Compdata files that were not in the folder. The validator reports each one too. */
  missingFiles: string[];
  /** How each compdata file was decoded. A file that is not listed is written as UTF-8. */
  encodings: Partial<Record<FileName, TextEncoding>>;
  /** How each database table was decoded, by its name in lower case, so a table the project writes goes out the same way. */
  dbEncodings?: Record<string, TextEncoding>;
}

/**
 * Bytes -> text without losing anything, the same way the engine's own loader does it:
 * UTF-8 when the bytes are valid UTF-8 (a byte-order mark is kept), otherwise one character
 * per byte, so even an odd file would still write back byte for byte.
 */
export function decodeFile(bytes: Uint8Array): { text: string; encoding: TextEncoding } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), encoding: 'utf8' };
  } catch {
    let out = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    return { text: out, encoding: 'latin1' };
  }
}

export function decodeBytes(bytes: Uint8Array): string {
  return decodeFile(bytes).text;
}

/** Text -> bytes, the other way round: UTF-8, or one byte per character for a file that was read that way. */
export function encodeText(text: string, encoding: TextEncoding): Uint8Array {
  if (encoding === 'utf8') return new TextEncoder().encode(text);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) throw new Error(`character ${JSON.stringify(text[i])} cannot be written to a file that is not UTF-8`);
    out[i] = code;
  }
  return out;
}

/** Parse, index and validate. Pure: the tests call this with files read from disk. */
export function buildWorkspace(
  files: CompdataFiles, tables: Iterable<Table>, origin: Workspace['origin'], encodings: Workspace['encodings'] = {},
  dbEncodings: NonNullable<Workspace['dbEncodings']> = {},
): Workspace {
  const model = parse(files);
  const db = buildDb(tables);
  const issues = validate(model, { db });
  return {
    model,
    db,
    issues,
    counts: countIssues(issues),
    origin,
    missingFiles: FILES.filter((f) => files[f] === undefined),
    encodings,
    dbEncodings,
  };
}

export async function loadWorkspace(source: DataSource, onStep: (step: string) => void = () => {}): Promise<Workspace> {
  onStep('Finding the data');
  const listing = await source.list();
  const have = new Map(listing.compdata.map((name) => [name.toLowerCase(), name]));

  onStep('Reading compdata');
  const files: CompdataFiles = {};
  const encodings: Workspace['encodings'] = {};
  await Promise.all(FILES.map(async (f) => {
    const name = have.get(f);
    if (name === undefined) return;
    const { text, encoding } = decodeFile(await source.read('compdata', name));
    files[f] = text;
    encodings[f] = encoding;
  }));

  onStep('Reading the database');
  const wanted = listing.db.filter((name) => UI_TABLES.test(name));
  const dbEncodings: NonNullable<Workspace['dbEncodings']> = {};
  const tables = await Promise.all(wanted.map(async (name) => {
    const { text, encoding } = decodeFile(await source.read('db', name));
    dbEncodings[name.toLowerCase()] = encoding;
    return parseTable(name, text);
  }));

  onStep('Checking');
  return buildWorkspace(files, tables, { source: source.label, compdataDir: listing.compdataDir, dbDir: listing.dbDir }, encodings, dbEncodings);
}

/** True when every table a club has rows in is loaded (CLAUDE.md section 4B). */
export function hasClubTables(ws: Pick<Workspace, 'db'>): boolean {
  return missingClubTables(ws.db).length === 0;
}

/**
 * The workspace with the tables a club has rows in read too, so a club can be made and the
 * validator checks the squads. The tables that were loaded already are kept as they are;
 * a workspace that has them all comes back as it is. Pure but for the reads.
 */
export async function loadClubTables(source: DataSource, ws: Workspace): Promise<Workspace> {
  if (hasClubTables(ws)) return ws;
  const listing = await source.list();
  const wanted = listing.db.filter((name) => isClubTable(name.toLowerCase()) && !ws.db.tables.has(name.toLowerCase()));
  const dbEncodings: NonNullable<Workspace['dbEncodings']> = { ...ws.dbEncodings };
  const tables = await Promise.all(wanted.map(async (name) => {
    const { text, encoding } = decodeFile(await source.read('db', name));
    dbEncodings[name.toLowerCase()] = encoding;
    return parseTable(name, text);
  }));
  return withTables(ws, tables, dbEncodings);
}

/** A workspace with more tables in its database, checked again: the validator has rules about the squads. */
export function withTables(ws: Workspace, tables: readonly Table[], dbEncodings: NonNullable<Workspace['dbEncodings']> = ws.dbEncodings ?? {}): Workspace {
  const db = replaceTables(ws.db, tables);
  const issues = validate(ws.model, { db });
  return { ...ws, db, issues, counts: countIssues(issues), dbEncodings };
}
