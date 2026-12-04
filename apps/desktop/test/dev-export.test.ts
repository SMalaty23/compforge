/**
 * The dev server's stand-in for the Rust export command (dev/reference-data.ts). It must
 * keep the same rules: plain names, at the top of the export's folder or in one of its own
 * two folders, never inside the reference data, never over a file that is there
 * (CLAUDE.md section 0.2).
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXPORT_DIRS, exportCompdataFile, exportTableFile } from '@compforge/engine';
import { afterAll, describe, expect, it } from 'vitest';
import { EXPORT_SUBFOLDERS, exportsRoot, exportTarget, writeNew } from '../dev/reference-data.ts';
import { REPO } from './helpers.ts';

const REFERENCE = path.join(REPO, 'reference');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'compforge-dev-export-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('the dev server export', () => {
  it('goes to exports/ next to reference/ unless told otherwise', () => {
    const before = process.env.COMPFORGE_EXPORTS;
    try {
      delete process.env.COMPFORGE_EXPORTS;
      expect(exportsRoot()).toBe(path.join(REPO, 'exports'));
      process.env.COMPFORGE_EXPORTS = scratch;
      expect(exportsRoot()).toBe(scratch);
    } finally {
      if (before === undefined) delete process.env.COMPFORGE_EXPORTS;
      else process.env.COMPFORGE_EXPORTS = before;
    }
  });

  it('takes a plain folder name and a .txt or .json file name', () => {
    expect(exportTarget(scratch, REFERENCE, 'compforge-20261128-154210', 'compobj.txt')).toEqual({ path: path.join(scratch, 'compforge-20261128-154210', 'compobj.txt') });
    expect(exportTarget(scratch, REFERENCE, 'a_b-1', 'project.json')).toHaveProperty('path');
    for (const folder of ['', '.', '..', 'a/b', 'a\\b', 'C:x', 'a.b', 'a b', 'x'.repeat(65)]) {
      expect(exportTarget(scratch, REFERENCE, folder, 'compobj.txt'), JSON.stringify(folder)).toHaveProperty('error');
    }
    for (const file of ['', 'compobj', '.txt', 'a.exe', '../a.txt', 'a/b.txt', 'a\\b.txt', 'a.txt.exe', 'a..txt', 'a.b.txt', 'a b.txt', 'C:a.txt']) {
      expect(exportTarget(scratch, REFERENCE, 'x', file), JSON.stringify(file)).toHaveProperty('error');
    }
  });

  it('takes a file in one of the two folders an export is sorted into, and in no other folder', () => {
    // The dev server spells the two folders out for itself. They are the engine's.
    expect([...EXPORT_SUBFOLDERS]).toEqual(Object.values(EXPORT_DIRS));
    expect([...EXPORT_SUBFOLDERS]).toEqual(['compdata', 'squadfiles']);
    const folder = 'compforge-20261204-132057';
    expect(exportTarget(scratch, REFERENCE, folder, exportCompdataFile('compobj'))).toEqual({ path: path.join(scratch, folder, 'compdata', 'compobj.txt') });
    expect(exportTarget(scratch, REFERENCE, folder, exportTableFile('default_teamsheets'))).toEqual({ path: path.join(scratch, folder, 'squadfiles', 'default_teamsheets.txt') });
    for (const file of [
      'other/compobj.txt', 'Compdata/compobj.txt', 'compdata/', 'compdata', '/compobj.txt', 'compdata//compobj.txt', 'compdata/a/compobj.txt', 'compdata/../compobj.txt',
      '../compdata/compobj.txt', 'compdata/../../reference/stock/compobj.txt', 'compdata\\compobj.txt', 'compdata/compobj', 'compdata/a.exe', 'squadfiles/a b.txt',
      'squadfiles/..', 'compdata/.txt',
    ]) {
      expect(exportTarget(scratch, REFERENCE, folder, file), JSON.stringify(file)).toEqual({ error: `"${file}" is not an export file name` });
    }
    // Sorted or not, an export never lands in the reference data.
    expect(exportTarget(REFERENCE, REFERENCE, 'x', 'compdata/compobj.txt')).toEqual({ error: expect.stringContaining('is inside the reference data, which is never written to') });
  });

  it('makes the folder a sorted file goes into, and never replaces a file in it', () => {
    const target = exportTarget(scratch, REFERENCE, 'sorted', 'squadfiles/teams.txt');
    if ('error' in target) throw new Error(target.error);
    const bytes = new TextEncoder().encode('teamid\tteamname\r\n');
    writeNew(target.path, bytes);
    expect(readdirSync(path.join(scratch, 'sorted'))).toEqual(['squadfiles']);
    expect([...readFileSync(path.join(scratch, 'sorted', 'squadfiles', 'teams.txt'))]).toEqual([...bytes]);
    expect(() => writeNew(target.path, new TextEncoder().encode('changed'))).toThrow(/is already there, and an export never replaces a file/);
    expect([...readFileSync(target.path)]).toEqual([...bytes]);
  });

  it('never lands in the reference data, whichever way the folder is written', () => {
    for (const dir of [REFERENCE, path.join(REFERENCE, 'stock'), path.join(REFERENCE, '..', 'reference'), path.join(REFERENCE, 'not', 'there', 'yet')]) {
      expect(exportTarget(dir, REFERENCE, 'x', 'compobj.txt'), dir).toEqual({ error: expect.stringContaining('is inside the reference data, which is never written to') });
    }
    expect(exportTarget(path.join(REPO, 'exports'), REFERENCE, 'x', 'compobj.txt')).toHaveProperty('path');
  });

  it('writes a file once and never replaces it', () => {
    const target = exportTarget(scratch, REFERENCE, 'one', 'compobj.txt');
    if ('error' in target) throw new Error(target.error);
    const bytes = new TextEncoder().encode('0,0,FIFA,FIFA,-1\r\n');
    writeNew(target.path, bytes);
    expect([...readFileSync(target.path)]).toEqual([...bytes]);
    expect(() => writeNew(target.path, new TextEncoder().encode('changed'))).toThrow(/is already there, and an export never replaces a file/);
    expect([...readFileSync(target.path)]).toEqual([...bytes]);
  });
});
