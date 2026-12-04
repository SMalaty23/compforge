/**
 * The engine is pure and UI-free (CLAUDE.md §2): the same code runs in the desktop
 * app, the CLI and the tests. Only node.ts, cli.ts and worlddb/store.ts (SQLite) may
 * touch Node itself.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const srcDir = path.join(here, '..', 'src');
const NODE_ONLY = new Set(['node.ts', 'cli.ts', 'worlddb/store.ts']);
/** An import of one of those files, from wherever: `./node.ts`, `../cli.ts`, `./worlddb/store.ts`. */
const IMPORTS_NODE_ONLY = /from\s+['"](\.\.?\/)+([\w-]+\/)*(node|cli|store)\.ts['"]/;

/** Every source file, the folders under src included (templates, simulate), as paths from src with forward slashes. */
function walk(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(path.join(dir, entry.name), `${prefix}${entry.name}/`) : entry.name.endsWith('.ts') ? [`${prefix}${entry.name}`] : []);
}
const sources = walk(srcDir);

/** Byte-order mark and zero-width characters, built from their codes so none sits in this file. */
const INVISIBLE = [0xfeff, 0x200b, 0x200c, 0x200d, 0x2060].map((code) => String.fromCharCode(code));

describe('engine purity', () => {
  it('only the Node-only files import Node modules or use process/Buffer', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      if (NODE_ONLY.has(file)) continue;
      const code = readFileSync(path.join(srcDir, file), 'utf8');
      if (/from\s+['"]node:|require\(|\bprocess\.|\bBuffer\b/.test(code) || IMPORTS_NODE_ONLY.test(code)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it('the check sees an import of a Node-only file, from any folder', () => {
    for (const line of ["import { x } from './node.ts';", "import { x } from '../cli.ts';", "export * from './store.ts';", "import { x } from './worlddb/store.ts';"]) {
      expect(IMPORTS_NODE_ONLY.test(line), line).toBe(true);
    }
    for (const line of ["import { x } from './db.ts';", "import { x } from './worlddb/match.ts';", "import { x } from './nodes.ts';"]) {
      expect(IMPORTS_NODE_ONLY.test(line), line).toBe(false);
    }
    // Every Node-only file is one the check knows by name.
    for (const file of NODE_ONLY) expect(IMPORTS_NODE_ONLY.test(`from './${file}'`), file).toBe(true);
  });

  it('the public entry points do not pull in the Node-only files', () => {
    for (const entry of ['index.ts', 'worlddb/index.ts']) {
      const code = readFileSync(path.join(srcDir, entry), 'utf8');
      expect(IMPORTS_NODE_ONLY.test(code), entry).toBe(false);
    }
  });

  it('no source or test file holds an invisible character', () => {
    const files = [
      ...sources.map((f) => path.join(srcDir, f)),
      ...readdirSync(here).filter((f) => f.endsWith('.ts')).map((f) => path.join(here, f)),
    ];
    const offenders = files.filter((f) => {
      const code = readFileSync(f, 'utf8');
      return INVISIBLE.some((ch) => code.includes(ch));
    });
    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it('sources use no TypeScript that Node cannot strip (enum, namespace)', () => {
    for (const file of sources) {
      const code = readFileSync(path.join(srcDir, file), 'utf8');
      expect(/^\s*(export\s+)?(const\s+)?enum\s|^\s*(export\s+)?namespace\s/m.test(code), `${file} uses enum or namespace`).toBe(false);
    }
  });
});
