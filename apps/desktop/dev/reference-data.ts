/**
 * Dev-only stand-in for the two Rust commands, so `npm run dev` also works in a plain
 * browser tab. It serves the same listing and the same raw bytes from `reference/`,
 * read-only, and only from the Vite dev server (`apply: 'serve'`). The built app never
 * contains it: there the data comes through Tauri (src-tauri/src/lib.rs).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const DIRS = {
  compdata: path.join(REPO, 'reference', 'stock'),
  db: path.join(REPO, 'reference', 'db'),
} as const;

/** A table or file name: letters, digits and underscores only, so it can never leave its folder. */
const SAFE_NAME = /^[A-Za-z0-9_]+$/;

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
    },
  };
}
