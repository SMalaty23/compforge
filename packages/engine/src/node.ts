/**
 * Disk access for the CLI and the tests. Node only: the desktop app and the pure
 * engine (`index.ts`) never import this file.
 *
 * Originals are only ever read here. Writing always goes to a separate folder
 * (CLAUDE.md §0.2).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildDb, parseTable, serializeTable, type Db, type Table } from './db.ts';
import type { CompdataFiles } from './model.ts';
import { FILES, type FileName } from './schema.ts';

export * from './worlddb/store.ts';

export type TextEncoding = 'utf8' | 'latin1';

/**
 * Bytes -> text without losing anything. Stock compdata is plain ASCII and the DB
 * exports are UTF-8. A file that is not valid UTF-8 is read as Latin-1, which maps
 * every byte to one character, so it still writes back byte-identically.
 */
export function decodeBytes(bytes: Uint8Array): { text: string; encoding: TextEncoding } {
  try {
    // ignoreBOM: true keeps a byte-order mark in the text, so the engine can preserve it.
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), encoding: 'utf8' };
  } catch {
    return { text: Buffer.from(bytes).toString('latin1'), encoding: 'latin1' };
  }
}

export function encodeText(text: string, encoding: TextEncoding): Buffer {
  return Buffer.from(text, encoding);
}

export interface LoadedCompdata {
  dir: string;
  files: CompdataFiles;
  encodings: Partial<Record<FileName, TextEncoding>>;
}

/** Find `<name>.txt` in a folder listing, whatever the letter case. */
function findFile(entries: readonly string[], name: string): string | undefined {
  const want = `${name}.txt`.toLowerCase();
  return entries.find((e) => e.toLowerCase() === want);
}

/** Read the 11 compdata files from a folder. A file that is not there is simply absent from `files`. */
export function loadCompdataDir(dir: string): LoadedCompdata {
  const entries = readdirSync(dir);
  const files: CompdataFiles = {};
  const encodings: Partial<Record<FileName, TextEncoding>> = {};
  for (const f of FILES) {
    const entry = findFile(entries, f);
    if (!entry) continue;
    const { text, encoding } = decodeBytes(readFileSync(path.join(dir, entry)));
    files[f] = text;
    encodings[f] = encoding;
  }
  return { dir, files, encodings };
}

export interface LoadedDb {
  dir: string;
  db: Db;
  /** Table name (lower case) -> how its file was encoded. */
  encodings: Map<string, TextEncoding>;
}

/**
 * The tables the validator needs: names, leagues, teams, and which club is in which league.
 * Loading only these takes a fraction of a second. They are also the tables a project can
 * write (`leagues`, `leagueteamlinks`).
 */
export function isValidatorTable(name: string): boolean {
  return /^(languagestrings\d*|leagues|teams|leagueteamlinks)$/i.test(name);
}

/**
 * Two small tables the rules about team entry read on top of those (ENTRY.md §2.10, §7): the
 * nations, and the clubs that are listed by nation (teamnationlinks: 174 rows in stock).
 */
export function isEntryTable(name: string): boolean {
  return /^(nations|teamnationlinks)$/i.test(name);
}

/**
 * Read FET database exports (`*.txt`, tab-separated with a header row) from a folder.
 * Pass `only` to load just some tables: the full set is about 24 MB, players.txt alone 9 MB.
 */
export function loadDbDir(dir: string, only?: (tableName: string) => boolean): LoadedDb {
  const tables: Table[] = [];
  const encodings = new Map<string, TextEncoding>();
  for (const entry of readdirSync(dir).sort()) {
    if (!entry.toLowerCase().endsWith('.txt')) continue;
    const name = entry.slice(0, -4);
    if (only && !only(name)) continue;
    const { text, encoding } = decodeBytes(readFileSync(path.join(dir, entry)));
    tables.push(parseTable(name, text));
    encodings.set(name.toLowerCase(), encoding);
  }
  return { dir, db: buildDb(tables), encodings };
}

/**
 * Write database tables into a folder (created if needed), each as `<name>.txt` in the
 * form FET exports and imports. Returns the paths written. Never point this at the folder
 * the tables were read from: the originals are read-only (CLAUDE.md §0.2).
 */
export function writeTablesDir(outDir: string, tables: readonly Table[], encodings: ReadonlyMap<string, TextEncoding> = new Map()): string[] {
  mkdirSync(outDir, { recursive: true });
  return tables.map((t) => {
    const target = path.join(outDir, `${t.name}.txt`);
    writeFileSync(target, encodeText(serializeTable(t), encodings.get(t.name.toLowerCase()) ?? 'utf8'));
    return target;
  });
}

/** Write compdata files into a folder (created if needed). Returns the paths written. */
export function writeCompdataDir(
  outDir: string,
  files: CompdataFiles,
  encodings: Partial<Record<FileName, TextEncoding>> = {},
): string[] {
  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  for (const f of FILES) {
    const text = files[f];
    if (text === undefined) continue;
    const target = path.join(outDir, `${f}.txt`);
    writeFileSync(target, encodeText(text, encodings[f] ?? 'utf8'));
    written.push(target);
  }
  return written;
}
