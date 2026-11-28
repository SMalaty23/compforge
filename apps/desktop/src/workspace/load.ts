/**
 * Load -> model. The originals are only ever read (CLAUDE.md section 0.2); M1 is a
 * read-only view of the stock data.
 */
import {
  buildDb, countIssues, FILES, parse, parseTable, validate,
  type CompdataFiles, type Db, type Issue, type IssueCounts, type Model, type Table,
} from '@compforge/engine';
import type { DataSource } from './source.ts';

/** The database tables the screens read. The rest (players, kits, squads: about 12 MB) is left on disk. */
const UI_TABLES = /^(languagestrings\d*|leagues|teams|nations|leagueteamlinks)$/i;

export interface Workspace {
  model: Model;
  db: Db;
  issues: Issue[];
  counts: IssueCounts;
  /** Where the data came from, for the footer. */
  origin: { source: string; compdataDir: string; dbDir: string };
  /** Compdata files that were not in the folder. The validator reports each one too. */
  missingFiles: string[];
}

/**
 * Bytes -> text without losing anything, the same way the engine's own loader does it:
 * UTF-8 when the bytes are valid UTF-8 (a byte-order mark is kept), otherwise one character
 * per byte, so even an odd file would still write back byte for byte.
 */
export function decodeBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    let out = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    return out;
  }
}

/** Parse, index and validate. Pure: the tests call this with files read from disk. */
export function buildWorkspace(files: CompdataFiles, tables: Iterable<Table>, origin: Workspace['origin']): Workspace {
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
  };
}

export async function loadWorkspace(source: DataSource, onStep: (step: string) => void = () => {}): Promise<Workspace> {
  onStep('Finding the data');
  const listing = await source.list();
  const have = new Map(listing.compdata.map((name) => [name.toLowerCase(), name]));

  onStep('Reading compdata');
  const files: CompdataFiles = {};
  await Promise.all(FILES.map(async (f) => {
    const name = have.get(f);
    if (name !== undefined) files[f] = decodeBytes(await source.read('compdata', name));
  }));

  onStep('Reading the database');
  const wanted = listing.db.filter((name) => UI_TABLES.test(name));
  const tables = await Promise.all(wanted.map(async (name) => parseTable(name, decodeBytes(await source.read('db', name)))));

  onStep('Checking');
  return buildWorkspace(files, tables, { source: source.label, compdataDir: listing.compdataDir, dbDir: listing.dbDir });
}
