/**
 * The engine is pure and UI-free (CLAUDE.md §2): the same code runs in the desktop
 * app, the CLI and the tests. Only node.ts and cli.ts may touch Node itself.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const srcDir = path.join(here, '..', 'src');
const NODE_ONLY = new Set(['node.ts', 'cli.ts']);

/** Every source file, the folders under src included (templates, simulate), as paths from src with forward slashes. */
function walk(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(path.join(dir, entry.name), `${prefix}${entry.name}/`) : entry.name.endsWith('.ts') ? [`${prefix}${entry.name}`] : []);
}
const sources = walk(srcDir);

/** Byte-order mark and zero-width characters, built from their codes so none sits in this file. */
const INVISIBLE = [0xfeff, 0x200b, 0x200c, 0x200d, 0x2060].map((code) => String.fromCharCode(code));

describe('engine purity', () => {
  it('only node.ts and cli.ts import Node modules or use process/Buffer', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      if (NODE_ONLY.has(file)) continue;
      const code = readFileSync(path.join(srcDir, file), 'utf8');
      if (/from\s+['"]node:|require\(|\bprocess\.|\bBuffer\b|from\s+['"](\.\.?\/)+(node|cli)\.ts['"]/.test(code)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it('the public entry point does not pull in the Node-only files', () => {
    const index = readFileSync(path.join(srcDir, 'index.ts'), 'utf8');
    expect(index).not.toMatch(/node\.ts|cli\.ts/);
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
