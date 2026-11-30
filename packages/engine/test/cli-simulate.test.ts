/**
 * `compforge simulate`, run in-process: on the stock files, and on a small world written to
 * a temp folder. Nothing is ever written by the command itself.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { EXIT, runCli } from '../src/cli.ts';
import { REPO, STOCK_DIR } from './helpers.ts';
import { World } from './simulate-helpers.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'compforge-sim-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function run(...argv: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCli(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd: REPO });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

let counter = 0;
/** Write a small world as a compdata folder with its database next to it, the way `reference/` is laid out. */
function writeWorld(world: World): string {
  const root = path.join(scratch, `world-${++counter}`);
  const compdata = path.join(root, 'compdata');
  mkdirSync(compdata, { recursive: true });
  mkdirSync(path.join(root, 'db'), { recursive: true });
  for (const [name, text] of Object.entries(world.files())) writeFileSync(path.join(compdata, `${name}.txt`), text ?? '');
  for (const [name, text] of Object.entries(world.tables())) writeFileSync(path.join(root, 'db', `${name}.txt`), text);
  return compdata;
}

/** Two leagues of four: `down` clubs go down from the top one, one comes up. */
function pyramid(down: number): World {
  const world = new World();
  const top = world.league(13, 4);
  world.set(top.comp, 'info_league_releg', 14);
  for (let place = 4; place > 4 - down; place--) world.set(top.group, 'info_slot_releg', place);
  const second = world.league(14, 4);
  world.set(second.comp, 'info_league_promo', 13).set(second.group, 'info_slot_promo', 1);
  return world.clubs(13, 101, 4).clubs(14, 201, 4);
}

describe('compforge simulate', () => {
  it('dry-runs two seasons of stock and finds nothing wrong', () => {
    const before = readdirSync(STOCK_DIR).sort();
    const r = run('simulate', 'reference/stock');
    expect(r.err).toBe('');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('CompForge simulate: reference');
    expect(r.out).toContain('(read only, never changed)');
    expect(r.out).toContain('Dry run: 2 seasons, seed 1, nothing made up: what is not known is left unplayed');
    expect(r.out).toContain("This is not FC's engine");
    expect(r.out).toMatch(/Season 2026\/27: [\d,]+ games in \d+ competitions; \d+ not played, \d+ not due this year; \d+ clubs change league/);
    expect(r.out).toContain('Season 2027/28:');
    expect(r.out).toMatch(/\n {2}0 errors, \d+ warnings?, \d+ notes over 2 seasons$/);
    expect(r.out).not.toContain('ERROR');
    // Only three of the competitions that were left out are listed unless all are asked for.
    expect(r.out).toMatch(/and \d+ more like this \(--all shows every one\)/);
    expect(readdirSync(STOCK_DIR).sort()).toEqual(before);
  });

  it('--all lists every competition that was left out, with the reason', () => {
    const r = run('simulate', 'reference/stock', '--seasons', '1', '--all');
    expect(r.out).not.toContain('more like this');
    expect(r.out).toContain('The game itself picks who plays here');
    expect(r.out).toContain('(open question 8)');
  });

  it('--json, --seed, --seasons and --stand-ins', () => {
    const strict = JSON.parse(run('simulate', 'reference/stock', '--seasons', '1', '--json').out) as { seasons: { played: number; games: number }[] };
    const r = run('simulate', 'reference/stock', '--seasons', '1', '--seed', '7', '--stand-ins', '--json');
    const json = JSON.parse(r.out) as {
      command: string; seed: number; standIns: boolean; errors: number; exit: number;
      seasons: { year: number; played: number; games: number; findings: { sev: string; code: string; text: string }[] }[];
    };
    expect(json).toMatchObject({ command: 'simulate', seed: 7, standIns: true, errors: 0, exit: 0 });
    expect(json.seasons.length).toBe(1);
    expect(json.seasons[0]!.year).toBe(2026);
    expect(json.seasons[0]!.played).toBeGreaterThan(strict.seasons[0]!.played);
    expect(json.seasons[0]!.games).toBeGreaterThan(strict.seasons[0]!.games);
    const standIns = json.seasons[0]!.findings.filter((f) => f.code.startsWith('stand-in'));
    expect(standIns.length).toBeGreaterThan(5);
    expect(standIns.every((f) => f.sev === 'info' && f.text.includes('That is a stand-in'))).toBe(true);
    // Names are put in: no template is left in a message.
    expect(json.seasons[0]!.findings.some((f) => /\{(team|obj|league|day):/.test(f.text))).toBe(false);
  });

  it('exits 1 when the dry run finds a problem, and says what it is', () => {
    const r = run('simulate', writeWorld(pyramid(2)), '--seasons', '1');
    expect(r.code).toBe(EXIT.ERRORS);
    expect(r.out).toContain('Season 2026/27: 24 games in 2 competitions; 0 not played; 3 clubs change league');
    expect(r.out).toContain('ERROR  league 13 has 4 clubs this season and would have 3 next season: 1 come up and 2 go down.');
    expect(r.out).toContain('ERROR  league 14 has 4 clubs this season and would have 5 next season: 2 come down and 1 go up.');
    expect(r.out).toMatch(/2 errors, 0 warnings, 0 notes over 1 season$/);
  });

  it('exits 0 for a small pyramid that keeps its sizes, season after season', () => {
    const r = run('simulate', writeWorld(pyramid(1)), '--seasons', '5');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Season 2030/31: 24 games in 2 competitions; 0 not played; 2 clubs change league');
    expect(r.out).toMatch(/0 errors, 0 warnings, 0 notes over 5 seasons$/);
  });

  it('needs the database, and whole numbers for its options', () => {
    const noDb = run('simulate', 'reference/stock', '--no-db');
    expect(noDb.code).toBe(EXIT.USAGE);
    expect(noDb.err).toContain('simulate needs the database (teams.txt and leagueteamlinks.txt): pass --db <dir>');
    for (const bad of [['--seasons', '0'], ['--seasons', '21'], ['--seasons', 'two'], ['--seed', '-1'], ['--seed', '1.5']]) {
      const r = run('simulate', 'reference/stock', ...bad);
      expect(r.code, bad.join(' ')).toBe(EXIT.USAGE);
      expect(r.err, bad.join(' ')).toContain(`${bad[0]} must be a whole number`);
    }
    expect(run('simulate').err).toContain('usage: compforge simulate <project>');
    expect(run('simulate', path.join(scratch, 'nowhere')).code).toBe(EXIT.USAGE);
  });

  it('is in the help', () => {
    const help = run('--help').out;
    expect(help).toContain('compforge simulate <project> [options]');
    expect(help).toContain('--stand-ins');
    expect(run('dance').err).toContain('unknown command "dance" (known: validate, export, simulate)');
  });
});
