/**
 * `compforge simulate`, and the dry run in front of `compforge export`, run in-process: on the
 * stock files, and on a small world written to a temp folder. `simulate` itself never writes
 * anything.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { EXIT, runCli } from '../src/cli.ts';
import { REPO, STOCK_DIR } from './helpers.ts';
import { drawnAfterGroups, World } from './simulate-helpers.ts';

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
    expect(r.out).toContain('Dry run: 2 seasons, seed 1. What is not known about the game is left unplayed, and said.');
    expect(r.out).toContain("This is not FC's engine");
    expect(r.out).toMatch(/Season 2026\/27: [\d,]+ games in \d+ competitions; \d+ not played, \d+ not due this year; \d+ clubs change league/);
    expect(r.out).toContain('Season 2027/28:');
    expect(r.out).toMatch(/\n {2}0 errors, 0 warnings, \d+ notes over 2 seasons$/);
    expect(r.out).not.toContain('ERROR');
    expect(r.out).not.toContain('WARN');
    // Only three of the competitions that were left out are listed unless all are asked for.
    expect(r.out).toMatch(/and \d+ more like this \(--all shows every one\)/);
    expect(readdirSync(STOCK_DIR).sort()).toEqual(before);
  });

  it('--all lists every competition that was left out, with the reason', () => {
    const r = run('simulate', 'reference/stock', '--seasons', '1', '--all');
    expect(r.out).not.toContain('more like this');
    expect(r.out).toContain('The game itself picks who plays here');
    expect(r.out).toContain('(open question 7)');
    // A club that two of last season's tables name: who came in instead is a note.
    expect(r.out).toMatch(/NOTE {3}C207\/S1\/G1: .+ were named twice, so the place went to .+, the next club in last season's table of C206\./);
  });

  it('--json, --seed and --seasons', () => {
    const r = run('simulate', 'reference/stock', '--seasons', '1', '--seed', '7', '--json');
    const json = JSON.parse(r.out) as {
      command: string; seed: number; errors: number; warnings: number; exit: number;
      seasons: { year: number; played: number; games: number; findings: { sev: string; code: string; text: string }[] }[];
    };
    expect(json).toMatchObject({ command: 'simulate', seed: 7, errors: 0, warnings: 0, exit: 0 });
    expect(json).not.toHaveProperty('standIns');
    expect(json.seasons.length).toBe(1);
    expect(json.seasons[0]!.year).toBe(2026);
    expect(json.seasons[0]!.played).toBeGreaterThan(50);
    expect(json.seasons[0]!.games).toBeGreaterThan(5000);
    const fallbacks = json.seasons[0]!.findings.filter((f) => f.code === 'fallback');
    expect(fallbacks.length).toBeGreaterThan(0);
    // A double winner of a super cup, and the Libertadores, whose two Argentine champions are one club.
    expect(fallbacks.every((f) => f.sev === 'info' && /were named twice|were in already/.test(f.text))).toBe(true);
    expect(fallbacks.some((f) => f.text.includes('were named twice'))).toBe(true);
    expect(fallbacks.some((f) => /^C1003\/S1\/G1: .+ were in already, so the place went to .+, the best-placed club of .+ that was not in\.$/.test(f.text))).toBe(true);
    // Another seed is another season.
    const other = JSON.parse(run('simulate', 'reference/stock', '--seasons', '1', '--seed', '8', '--json').out) as typeof json;
    expect(other.seasons[0]!.played).toBe(json.seasons[0]!.played);
    expect(other.seasons[0]!.findings).not.toEqual(json.seasons[0]!.findings);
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
    expect(help).not.toContain('--stand-ins');
    // The stand-in switch is gone: both rules are known now.
    expect(run('simulate', 'reference/stock', '--stand-ins').code).toBe(EXIT.USAGE);
    expect(run('dance').err).toContain('unknown command "dance" (known: validate, export, simulate, simplify, world)');
  });
});

describe('compforge simulate --format: one competition, many times over (KNOCKOUT.md)', () => {
  it('plays the EFL Trophy 200 times and finds no two clubs of one group in a tie', () => {
    const before = readdirSync(STOCK_DIR).sort();
    const r = run('simulate', 'reference/stock', '--format', 'UEFA/ENGL/C203');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Format: EFL Trophy (UEFA/ENGL/C203), on its own and with the competitions its clubs come out of.');
    expect(r.out).toContain("Approximate. This is not FC's engine");
    expect(r.out).toContain('Played 200 times as the season 2026/27, each time with other draws and results (seeds 1 to 200).');
    expect(r.out).toContain('Two clubs of one group never met again straight after the groups.');
    expect(r.out).toContain('No place stayed empty, and it was played to the end every time.');
    // No season is listed: this is not the dry run of everything.
    expect(r.out).not.toContain('Season 2026/27:');
    expect(readdirSync(STOCK_DIR).sort()).toEqual(before);
  });

  it('counts the rematches of the World Cup, in the year it is played, and says what it does not apply', () => {
    const r = run('simulate', 'reference/stock', '--format', 'C1991', '--runs', '30', '--seed', '11');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain("Format: Men's Int. Cup (C1991)");
    expect(r.out).toContain('Played 30 times as the season 2030/31, each time with other draws and results (seeds 11 to 40).');
    expect(r.out).toMatch(/Two clubs of one group met again straight after the groups in \d+ of the 30 runs \(\d+%\): \d+ ties? in all\. The first is the run with seed \d+\./);
    expect(r.out).toContain('It carries advance_2026_wc_third_place_setup, which the dry run does not apply: in the game, who meets whom there may differ, and these counts with it.');
  });

  it('says so when the dry run cannot play the competition', () => {
    const r = run('simulate', 'reference/stock', '--format', 'UEFA/C223');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('The dry run cannot play it, so nothing was counted. Its clubs come by country coefficient rank, and no file says which rank a country holds (open question 5).');
    expect(r.out).not.toContain('Played ');
  });

  it('--json gives the counts and the sentences', () => {
    const made = drawnAfterGroups(false);
    const r = run('simulate', writeWorld(made.world), '--format', 'UEFA/ENGL/C301', '--runs', '40', '--json');
    const json = JSON.parse(r.out) as {
      command: string; format: string; name: string | null; runs: number; seed: number; year: number; played: number; leftOut: string | null;
      rematchRuns: number; rematches: number; emptyRuns: number; firstRematch: number | null; text: string[]; exit: number;
    };
    expect(json).toMatchObject({ command: 'simulate', format: 'UEFA/ENGL/C301', name: null, runs: 40, seed: 1, year: 2026, played: 40, leftOut: null, emptyRuns: 0, exit: 0 });
    expect(json.rematchRuns).toBeGreaterThan(10);
    expect(json.rematches).toBeGreaterThanOrEqual(json.rematchRuns);
    expect(json.text[1]).toContain(`in ${json.rematchRuns} of the 40 runs`);
    expect(r.code).toBe(EXIT.OK);
    // With the two rows that keep the clubs of a group apart there is none.
    const kept = JSON.parse(run('simulate', writeWorld(drawnAfterGroups(true).world), '--format', 'UEFA/ENGL/C301', '--runs', '40', '--json').out) as typeof json;
    expect(kept).toMatchObject({ played: 40, rematchRuns: 0, rematches: 0, firstRematch: null });
  });

  it('exits 1 when a run leaves a place empty, and says what the dry run said', () => {
    // A final that only one club is sent into.
    const world = new World();
    const league = world.league(13, 4);
    world.clubs(13, 101, 4);
    const cup = world.comp(301, 'CUP');
    const final = world.tie(world.stage(cup, 'S1', 'KO1LEG'), 'G1', [80]);
    world.advance(league.group, 1, final, 1);
    const r = run('simulate', writeWorld(world), '--format', 'UEFA/ENGL/C301', '--runs', '4');
    expect(r.code).toBe(EXIT.ERRORS);
    expect(r.out).toContain('A place stayed empty, or it could not be played to the end, in all 4 runs. The first is the run with seed 1.');
    expect(r.out).toMatch(/The first such run said: .*C301\/S1\/G1/);
  });

  it('needs a competition, and whole numbers', () => {
    for (const [bad, said] of [
      [['--format', 'UEFA/ENGL/C9999'], '--format: there is no competition at "UEFA/ENGL/C9999"'],
      [['--format', 'UEFA/ENGL'], '--format: there is no competition at "UEFA/ENGL"'],
      [['--format', 'UEFA/ENGL/C203/S2'], '--format: there is no competition at "UEFA/ENGL/C203/S2"'],
      [['--format', 'C1991', '--runs', '0'], '--runs must be a whole number from 1 to 5,000'],
      [['--format', 'C1991', '--runs', '5001'], '--runs must be a whole number from 1 to 5,000'],
      [['--runs', '10'], '--runs goes with --format <competition>'],
      [['--format', 'C1991', '--seasons', '3'], '--seasons does not go with --format'],
      [['--format'], '--format needs a value'],
    ] as const) {
      const r = run('simulate', 'reference/stock', ...bad);
      expect(r.code, bad.join(' ')).toBe(EXIT.USAGE);
      expect(r.err, bad.join(' ')).toContain(said);
    }
  });

  it('is in the help', () => {
    const help = run('--help').out;
    expect(help).toContain('--format <path>');
    expect(help).toContain('--runs <n>          simulate --format: how many times, 1 to 5,000. Default 200.');
  });
});

describe('compforge export, with the dry run in front of it', () => {
  it('says so when the dry run finds nothing, and writes', () => {
    const out = path.join(scratch, 'export-clean');
    const r = run('export', writeWorld(pyramid(1)), out);
    expect(r.err).toBe('');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Dry run of 2 seasons: nothing to fix');
    expect(r.out).not.toContain('[dry run]');
    // Sorted: the 11 compdata files are in the export's compdata folder, and nothing else was written.
    expect(readdirSync(out)).toEqual(['compdata']);
    expect(readdirSync(path.join(out, 'compdata')).length).toBe(11);
  });

  it('holds the export on what the dry run finds, and writes once that is accepted', () => {
    const src = writeWorld(pyramid(2));
    const out = path.join(scratch, 'export-held');
    const held = run('export', src, out);
    expect(held.code).toBe(EXIT.WARNINGS_HELD);
    // The validator has nothing to say about it: only a season played through shows it.
    expect(held.out).toContain('0 errors, 0 warnings');
    expect(held.out).toContain('Dry run of 2 seasons: 4 problems and 2 warnings');
    expect(held.out).toContain('ERROR  [dry run]      2026/27: league 13 has 4 clubs this season and would have 3 next season: 1 come up and 2 go down.');
    expect(held.out).toContain('ERROR  [dry run]      2027/28: Nothing fills place 4 of C13/S1/G1.');
    expect(held.out).toMatch(/WARN {3}\[dry run\] {6}2027\/28: league 13 has 3 clubs this season/);
    expect(held.out).toContain('Export held: the dry run found 4 problems and 2 warnings. Read them, then run again with --accept-warnings. Nothing was written.');
    expect(existsSync(out)).toBe(false);

    const json = JSON.parse(run('export', src, out, '--json').out) as {
      exit: number; written: string[]; dryRun: { seasons: number; problems: number; warnings: number; findings: { sev: string; code: string; text: string }[] };
    };
    expect(json).toMatchObject({ exit: EXIT.WARNINGS_HELD, written: [], dryRun: { seasons: 2, problems: 4, warnings: 2 } });
    expect(json.dryRun.findings.map((f) => f.code)).toEqual(['tier.unbalanced', 'tier.unbalanced', 'fill.overflow', 'slot.empty', 'tier.unbalanced', 'tier.unbalanced']);
    expect(existsSync(out)).toBe(false);

    // Samer: the dry run warns and then lets the export go. It never refuses one: it is approximate.
    const r = run('export', src, out, '--accept-warnings');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Dry run of 2 seasons: 4 problems and 2 warnings');
    expect(r.out).toContain('Wrote 11 files');
    // Sorted: the 11 compdata files are in the export's compdata folder, and nothing else was written.
    expect(readdirSync(out)).toEqual(['compdata']);
    expect(readdirSync(path.join(out, 'compdata')).length).toBe(11);
  });

  it('counts the validator\'s warnings and the dry run\'s together when both hold it', () => {
    const world = pyramid(2);
    // Two places of the second table (group 8) are sent into place 1 of the top table (group 5):
    // the validator warns about a place that is filled twice.
    const files = world.files();
    const src = writeWorld(world);
    writeFileSync(path.join(src, 'advancement.txt'), `${files.advancement ?? ''}8,2,5,1\r\n8,3,5,1\r\n`);
    const held = run('export', src, path.join(scratch, 'export-both'));
    expect(held.code).toBe(EXIT.WARNINGS_HELD);
    expect(held.out).toContain('Slot 1 of C13/S1/G1 is filled twice');
    expect(held.out).toMatch(/Export held: \d+ warnings?, and the dry run found \d+ problems?( and \d+ warnings?)?\. Read them/);
  });

  it('skips the dry run without the database, and says so', () => {
    const out = path.join(scratch, 'export-nodb');
    const r = run('export', writeWorld(pyramid(2)), out, '--no-db');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Dry run: skipped, because it needs the database (teams.txt and leagueteamlinks.txt)');
    expect(JSON.parse(run('export', writeWorld(pyramid(2)), path.join(scratch, 'export-nodb-json'), '--no-db', '--json').out)).toMatchObject({ dryRun: null, exit: EXIT.OK });
  });

  it('finds nothing to fix in stock, so stock still exports with no question asked', () => {
    const out = path.join(scratch, 'export-stock');
    const r = run('export', 'reference/stock', out);
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Dry run of 2 seasons: nothing to fix');
    expect(r.out).toContain('Wrote 11 files');
  });

  it('is in the help', () => {
    const help = run('--help').out;
    expect(help).toContain('renumber, validate, dry-run');
    expect(help).toContain('3 export held: warnings, or what the dry run found, need --accept-warnings');
  });
});
