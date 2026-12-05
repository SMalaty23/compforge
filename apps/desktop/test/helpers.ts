/**
 * Test-side loading of the stock fixtures. Tests run in Node, so they may use the engine's
 * Node-only loader; the app itself never does (see purity.test.ts).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isClubTable } from '@compforge/engine';
import { loadCompdataDir, loadDbDir } from '@compforge/engine/node';
import { buildWorkspace, withTables, type Workspace } from '../src/workspace/load.ts';
import { createCtx, type Ctx } from '../src/model/context.ts';

export const APP_DIR = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
export const REPO = path.resolve(APP_DIR, '../..');
export const STOCK_DIR = path.join(REPO, 'reference', 'stock');
export const DB_DIR = path.join(REPO, 'reference', 'db');

/** The same tables the app loads (src/workspace/load.ts). */
const UI_TABLES = /^(languagestrings\d*|leagues|teams|nations|leagueteamlinks|teamnationlinks)$/i;

let workspace: Workspace | undefined;
let ctx: Ctx | undefined;

/** The stock data as the app sees it, built once for the whole test run. Read-only: tests must not change it. */
export function stockWorkspace(): Workspace {
  if (!workspace) {
    const compdata = loadCompdataDir(STOCK_DIR);
    const db = loadDbDir(DB_DIR, (name) => UI_TABLES.test(name));
    workspace = buildWorkspace(compdata.files, db.db.tables.values(), { source: 'test', compdataDir: STOCK_DIR, dbDir: DB_DIR });
  }
  return workspace;
}

export function stockCtx(): Ctx {
  ctx ??= createCtx(stockWorkspace().model, stockWorkspace().db);
  return ctx;
}

let squads: Workspace | undefined;

/**
 * The stock data with the tables a club has rows in read too (players, squads, kits,
 * tactics: about 12 MB more), as the app has it once a club is made. Read once per test file.
 */
export function clubWorkspace(): Workspace {
  if (!squads) {
    const small = stockWorkspace();
    const more = loadDbDir(DB_DIR, (name) => isClubTable(name) && !small.db.tables.has(name.toLowerCase()));
    squads = withTables(small, [...more.db.tables.values()], { ...small.dbEncodings, ...Object.fromEntries(more.encodings) });
  }
  return squads;
}
