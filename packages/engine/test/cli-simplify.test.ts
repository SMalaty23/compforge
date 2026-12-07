/**
 * `compforge simplify` (SMART.md §2), run in-process on the stock files and on a project that
 * carries a simplification. The command itself never writes anything.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { EXIT, runCli } from '../src/cli.ts';
import { DB_DIR, REPO, STOCK_DIR } from './helpers.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'compforge-simplify-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function run(...argv: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCli(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd: REPO });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const REMOVES = ['C1991/S3', ...Array.from({ length: 12 }, (_, i) => `C1991/S3/G${i + 1}`)];

describe('compforge simplify', () => {
  it('lists every competition of stock that has a finding, and writes nothing', () => {
    const before = readdirSync(STOCK_DIR).sort();
    const r = run('simplify', 'reference/stock');
    expect(r.err).toBe('');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('CompForge simplify: reference');
    expect(r.out).toContain('Nothing is written. "Nothing changes" is by the dry run\'s reading of the files, not by a test in the game.');
    expect(r.out).toMatch(/\(C1991\): could be simplified, 13 objects and 110 lines fewer \(compobj 13, settings 1, standings 48, advancement 48\), 48 rows of advancement\.txt pointed at another group, 5 setup stages before and 4 after\. Found: pass-through in C1991\/S3\./);
    expect(r.out).toMatch(/\(UEFA\/C223\): 1 finding, shown only \(pass-through in UEFA\/C223\/S11\)\./);
    expect(r.out.match(/shown only \(dead in /g)).toHaveLength(8);
    expect(r.out.match(/: could be simplified,/g)).toHaveLength(1);
    expect(readdirSync(STOCK_DIR).sort()).toEqual(before);
  });

  it('says for one competition what can go, with the check part by part and the operation that does it', () => {
    const r = run('simplify', 'reference/stock', 'C1991', '--replays', '2');
    expect(r.err).toBe('');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Pass-through in C1991/S3: can be taken out');
    expect(r.out).toContain('The 12 pots of C1991/S3 only copy their teams 1:1 into the groups of C1991/S4.');
    expect(r.out).toContain('The check, before against after: nothing changes');
    for (const part of ['Nothing else in the files', 'The entrants', 'The pots', 'Who can meet whom', "Every team's path", "The competition's table", 'The validator', 'Played with the same seeds']) {
      expect(r.out, part).toContain(`ok    ${part}: `);
    }
    expect(r.out).toContain('Played with the same seeds: 2 times before and after, as the season 2030/31:');
    expect(r.out).toContain(JSON.stringify({ op: 'simplify', competition: 'C1991', removes: REMOVES }));
  });

  it('says why a finding stays, and that a competition has none', () => {
    const ucl = run('simplify', 'reference/stock', 'UEFA/C223');
    expect(ucl.code).toBe(EXIT.OK);
    expect(ucl.out).toContain('Pass-through in UEFA/C223/S11: shown only');
    expect(ucl.out).toContain('Not taken out: The group that stays in UEFA/C223/S11 would be G2.');
    expect(ucl.out).not.toContain('The check, before against after');
    const league = run('simplify', 'reference/stock', 'UEFA/ENGL/C13');
    expect(league.out).toContain('Nothing to take out: no pot only copies its clubs on, nothing is dead, and no two sorters follow each other.');
  });

  it('without the database the check says what it left out', () => {
    const r = run('simplify', 'reference/stock', 'C1991', '--no-db');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('The check, before against after: nothing changes');
    expect(r.out).toContain('--    The entrants: Not compared by the resolver');
    expect(r.out).toContain('--    Played with the same seeds: Not played: the database tables');
  });

  it('gives the same as JSON', () => {
    const r = run('simplify', 'reference/stock', 'C1991', '--replays', '0', '--json');
    expect(r.code).toBe(EXIT.OK);
    const json = JSON.parse(r.out) as { command: string; competition: string; effect: { total: number }; check: { equivalent: boolean; checks: unknown[] }; operation: unknown; candidates: { text: string }[] };
    expect(json).toMatchObject({ command: 'simplify', competition: 'C1991', effect: { total: 110 }, check: { equivalent: true }, operation: { op: 'simplify', competition: 'C1991', removes: REMOVES } });
    expect(json.check.checks).toHaveLength(7);
    expect(json.candidates[0]!.text).toMatch(/^The 12 pots of C1991\/S3 only copy/);
    const list = JSON.parse(run('simplify', 'reference/stock', '--json').out) as { competitions: { competition: string }[] };
    expect(list.competitions).toHaveLength(11);
  });

  it('reads a project that is already simplified: the World Cup then has nothing left to take out', () => {
    const file = path.join(scratch, 'project.json');
    writeFileSync(file, JSON.stringify({ version: 2, compdata: STOCK_DIR, db: DB_DIR, operations: [{ op: 'simplify', competition: 'C1991', removes: REMOVES }] }));
    const r = run('simplify', file, 'C1991');
    expect(r.err).toBe('');
    expect(r.out).toContain('- simplified C1991: took out 13 objects and 110 lines, and pointed 48 rows of advancement.txt at another group');
    expect(r.out).toContain('Nothing to take out');
    // And the dry run plays that project: the World Cup is not due in the two seasons it plays, and nothing is wrong.
    const sim = run('simulate', file);
    expect(sim.code).toBe(EXIT.OK);
    expect(sim.out).toMatch(/\n {2}0 errors, 0 warnings, \d+ notes over 2 seasons$/);
  });

  it('refuses a project whose simplification no longer fits, and says what to do', () => {
    const file = path.join(scratch, 'stale.json');
    writeFileSync(file, JSON.stringify({ version: 2, compdata: STOCK_DIR, db: DB_DIR, operations: [{ op: 'simplify', competition: 'C1991', removes: REMOVES.slice(0, 3) }] }));
    const r = run('simplify', file);
    expect(r.code).toBe(EXIT.USAGE);
    expect(r.err).toContain('operation 1 (simplify): C1991 would now lose C1991/S3,');
    expect(r.err).toContain('Take the simplification off and make it again');
  });

  it('explains its usage', () => {
    expect(run('simplify').err).toContain('usage: compforge simplify <project> [<competition>]');
    expect(run('simplify', 'reference/stock', 'C1999').err).toContain('there is no competition at "C1999"');
    expect(run('simplify', 'reference/stock', '--replays', '5').err).toContain('--replays goes with a competition');
    expect(run('simplify', 'reference/stock', 'C1991', '--replays', '500').err).toContain('--replays must be a whole number from 0 to 200');
    expect(run('--help').out).toContain('compforge simplify <project> [<competition>] [options]');
  });
});
