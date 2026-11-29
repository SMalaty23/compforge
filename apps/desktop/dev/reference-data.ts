/**
 * Dev-only stand-in for the Rust commands, so `npm run dev` also works in a plain browser
 * tab. It serves the same listing and the same raw bytes from `reference/`, and writes the
 * files of an export into a new folder under `exports/` with the same rules as the Rust
 * side: `reference/` is only ever read, and a file that is there is never replaced. It
 * exists only in the Vite dev server (`apply: 'serve'`). The built app never contains it:
 * there everything goes through Tauri (src-tauri/src/lib.rs).
 */
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const REFERENCE = path.join(REPO, 'reference');
const DIRS = {
  compdata: path.join(REFERENCE, 'stock'),
  db: path.join(REFERENCE, 'db'),
} as const;

/** A table or file name: letters, digits and underscores only, so it can never leave its folder. */
const SAFE_NAME = /^[A-Za-z0-9_]+$/;
/** One export's folder: letters, digits, `-` and `_`, so it is exactly one level under the exports folder. */
const EXPORT_FOLDER = /^[A-Za-z0-9_-]{1,64}$/;
/** A file an export may hold: a plain name that ends in `.txt` or `.json`. */
const EXPORT_FILE = /^[A-Za-z0-9_]{1,64}\.(txt|json)$/;

function listTxt(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.txt') && statSync(path.join(dir, f)).isFile())
      .map((f) => f.slice(0, -4))
      .filter((name) => SAFE_NAME.test(name))
      .sort();
  } catch {
    return [];
  }
}

/** `dir` with links and `..` resolved as far as it exists, and the part that does not exist yet put back on. */
function resolved(dir: string): string {
  const missing: string[] = [];
  let at = path.resolve(dir);
  for (;;) {
    try {
      return path.join(realpathSync(at), ...missing.reverse());
    } catch {
      const parent = path.dirname(at);
      if (parent === at) return path.resolve(dir);
      missing.push(path.basename(at));
      at = parent;
    }
  }
}

/** Where exports go: `COMPFORGE_EXPORTS` when it is set, else `exports/` next to `reference/`. */
export function exportsRoot(): string {
  const set = process.env.COMPFORGE_EXPORTS;
  return set !== undefined && set !== '' ? set : path.join(REPO, 'exports');
}

/**
 * The file one export call may write, `<exports>/<folder>/<file>`, or why it may not be
 * written. Both names are checked, and the place is never inside the reference data.
 */
export function exportTarget(exportsDir: string, referenceDir: string, folder: string, file: string): { path: string } | { error: string } {
  if (!EXPORT_FOLDER.test(folder)) return { error: `"${folder}" is not an export folder name` };
  if (!EXPORT_FILE.test(file)) return { error: `"${file}" is not an export file name` };
  const dir = path.join(exportsDir, folder);
  const inside = path.relative(resolved(referenceDir), resolved(dir));
  if (inside === '' || (!inside.startsWith('..') && !path.isAbsolute(inside))) {
    return { error: `${dir} is inside the reference data, which is never written to` };
  }
  return { path: path.join(dir, file) };
}

/** Write a file that is not there yet. A file that exists is never replaced (`wx`). */
export function writeNew(file: string, bytes: Uint8Array): void {
  mkdirSync(path.dirname(file), { recursive: true });
  try {
    writeFileSync(file, bytes, { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${file} is already there, and an export never replaces a file`);
    throw new Error(`could not write ${file}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function referenceData(): Plugin {
  return {
    name: 'compforge-reference-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__reference', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const parts = url.pathname.split('/').filter((p) => p !== '');
        if (parts.length === 1 && parts[0] === 'list') {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({
            compdataDir: DIRS.compdata,
            dbDir: DIRS.db,
            compdata: listTxt(DIRS.compdata),
            db: listTxt(DIRS.db),
          }));
          return;
        }
        const [kind, name] = parts;
        if (parts.length === 2 && (kind === 'compdata' || kind === 'db') && name !== undefined && SAFE_NAME.test(name)) {
          try {
            const bytes = readFileSync(path.join(DIRS[kind], `${name}.txt`));
            res.setHeader('content-type', 'application/octet-stream');
            res.end(bytes);
          } catch {
            res.statusCode = 404;
            res.end(`no ${kind} file "${name}"`);
          }
          return;
        }
        res.statusCode = 400;
        res.end('bad request');
      });

      server.middlewares.use('/__export', (req, res) => {
        const refuse = (status: number, message: string): void => {
          res.statusCode = status;
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end(message);
        };
        if (req.method !== 'POST') return refuse(405, 'an export file is sent with POST');
        // Only the app's own page may write: a page from anywhere else is turned away.
        const origin = req.headers.origin;
        if (origin !== undefined && new URL(origin).host !== req.headers.host) return refuse(403, 'exports are written for the app only');
        let parts: string[];
        try {
          parts = new URL(req.url ?? '/', 'http://localhost').pathname.split('/').filter((p) => p !== '').map(decodeURIComponent);
        } catch {
          return refuse(400, 'bad request');
        }
        const [folder, file] = parts;
        if (parts.length !== 2 || folder === undefined || file === undefined) return refuse(400, 'bad request');
        const target = exportTarget(exportsRoot(), REFERENCE, folder, file);
        if ('error' in target) return refuse(400, target.error);

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('error', () => refuse(400, 'the file did not arrive whole'));
        req.on('end', () => {
          try {
            writeNew(target.path, Buffer.concat(chunks));
            res.setHeader('content-type', 'text/plain; charset=utf-8');
            res.end(target.path);
          } catch (e) {
            refuse(/already there/.test(String(e)) ? 409 : 500, e instanceof Error ? e.message : String(e));
          }
        });
        return undefined;
      });
    },
  };
}
