/**
 * `compforge world`: the world database from the command line, run in-process against the
 * reference export. Every world.db is a new file in a temp folder.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT, runCli } from '../src/cli.ts';
import { fcIndex, type FcClub, type WorldData } from '../src/index.ts';
import { readWorld } from '../src/node.ts';
import { REPO } from './helpers.ts';
import { club, competition, country, loadWorldDb, season, tempDir, writeWorld } from './worlddb-helpers.ts';

const dir = tempDir();
let files = 0;

function run(...argv: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCli(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd: REPO });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const fc = fcIndex(loadWorldDb());
/** Two men's clubs of one real country of the game, with a city and a year. */
const [first, second] = ((): [FcClub, FcClub] => {
  for (const clubs of fc.byNation.values()) {
    const good = clubs.filter((c) => !c.women && c.city !== null && c.founded !== null);
    if (good.length >= 2) return [good[0]!, good[1]!];
  }
  throw new Error('no country with two clubs in the reference export');
})();
const nation = fc.nations.find((n) => n.nationId === first.nationId)!;

/** A country of the game with one of its clubs under its own name, a second team of it, and a club nobody knows. */
function newWorld(): string {
  const world: WorldData = {
    countries: [country('AA', nation.name, { iso2: nation.iso2 })],
    clubs: [
      club('known', first.name, 'AA', { city: first.city, founded: first.founded }),
      club('second-team', `${first.name} II`, 'AA', { city: first.city, founded: first.founded }),
      club('made-up', 'Zzyzx Qwertyuiop', 'AA', { city: 'Xanadu', founded: 1901 }),
    ],
    competitions: [competition('L1', 'Top league', 'AA', [season(2026, ['known', 'second-team', 'made-up']), season(2025, ['known'], { finished: true, tables: [{ stage: '', rows: [
      { position: 1, clubId: 'test:known', played: null, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note: null },
    ] }] })])],
  };
  const file = path.join(dir, `cli-${++files}.db`);
  writeWorld(file, world);
  return file;
}

describe('compforge world', () => {
  it('show: says what is in the file, and that nobody has looked the clubs up yet', () => {
    const file = newWorld();
    const r = run('world', 'show', '--world', file);
    expect(r).toMatchObject({ code: EXIT.OK, err: '' });
    expect(r.out).toContain('CompForge world: ');
    expect(r.out).toContain('1 country, 1 competition, 3 clubs');
    expect(r.out).toContain('In the game: 0   to review: 0   not in the game: 0   not looked up yet: 3 (compforge world match)');
    expect(r.out).toContain(`${nation.name} [AA]`);
    expect(r.out).toContain('Top league (league, tier 1) [test:L1]: 2026/27: 3 clubs; 2025/26: 1 club, final table');
    // Reading changes nothing.
    expect(readWorld(file).clubs.every((c) => c.match === null)).toBe(true);
  });

  it('match: looks the clubs up, writes what it found, and writes nothing the second time', () => {
    const file = newWorld();
    const r = run('world', 'match', '--world', file, '--all');
    expect(r).toMatchObject({ code: EXIT.OK, err: '' });
    expect(r.out).toContain(`Game: ${path.join('reference', 'db')}: ${fc.clubs.length} clubs`);
    expect(r.out).toContain('Wrote 3 clubs and 1 country. What was decided by hand is kept.');
    expect(r.out).toContain('In the game: 1   to review: 1   not in the game: 1');
    expect(r.out).not.toContain('not looked up yet');
    expect(r.out).toContain(`${nation.name} [AA]: nation ${nation.nationId} in the game`);
    expect(r.out).toContain('To review (1): compforge world decide <club> <team-id | none>');
    expect(r.out).toContain(`${first.name} II [test:second-team] (${first.city}, ${first.founded})`);
    expect(r.out).toContain(`${first.teamId} ${first.name}: one name is inside the other; same country`);
    expect(r.out).toContain(`${first.name} [test:known] (${first.city}, ${first.founded}) = ${first.teamId} ${first.name}`);
    expect(r.out).toContain('Zzyzx Qwertyuiop [test:made-up] (Xanadu, 1901)');

    const again = run('world', 'match', '--world', file);
    expect(again.code).toBe(EXIT.OK);
    expect(again.out).toContain('Nothing new: the file already said the same.');
    // Without --all only the review list is spelled out.
    expect(again.out).not.toContain('Not in the game (1)');
  });

  it('decide: a team id, none, and auto to take it back', () => {
    const file = newWorld();
    run('world', 'match', '--world', file);
    const status = (id: string): unknown => readWorld(file).clubs.find((c) => c.id === id)!.match;

    const none = run('world', 'decide', 'test:second-team', 'none', '--world', file);
    expect(none).toMatchObject({ code: EXIT.OK, err: '' });
    expect(none.out).toBe(`${first.name} II [test:second-team]: not in the game (said by hand)`);
    expect(status('test:second-team')).toEqual({ status: 'rejected', teamId: null, score: null, why: null });

    const team = run('world', 'decide', 'test:made-up', String(second.teamId), '--world', file);
    expect(team.out).toBe(`Zzyzx Qwertyuiop [test:made-up]: ${second.teamId} ${second.name} (confirmed)`);
    expect(status('test:made-up')).toEqual({ status: 'confirmed', teamId: second.teamId, score: null, why: null });

    // A matcher run leaves both alone.
    expect(run('world', 'match', '--world', file).out).toContain('In the game: 2   to review: 0   not in the game: 1');

    const back = run('world', 'decide', 'test:made-up', 'auto', '--world', file);
    expect(back.out).toBe('Zzyzx Qwertyuiop [test:made-up]: not in the game');
    expect(status('test:made-up')).toMatchObject({ status: 'none' });
    const json = run('world', 'decide', 'test:second-team', 'auto', '--world', file, '--json');
    expect(JSON.parse(json.out)).toMatchObject({ command: 'world decide', club: 'test:second-team', match: { status: 'review', teamId: first.teamId } });
  });

  it('a club that is confirmed for one real club is no longer taken for another', () => {
    const file = newWorld();
    run('world', 'match', '--world', file);
    run('world', 'decide', 'test:second-team', String(first.teamId), '--world', file);
    const matches = new Map(readWorld(file).clubs.map((c) => [c.id, c.match]));
    expect(matches.get('test:second-team')).toMatchObject({ status: 'confirmed', teamId: first.teamId });
    expect(matches.get('test:known')).toMatchObject({ status: 'review', teamId: first.teamId });
    expect(matches.get('test:known')?.why).toContain(`${first.name} II fits the same club of the game`);
  });

  it('show --json: the whole file as data', () => {
    const file = newWorld();
    run('world', 'match', '--world', file);
    const r = run('world', 'show', '--world', file, '--json');
    const json = JSON.parse(r.out) as { command: string; clubs: number; matched: number; review: number; missing: number; data: WorldData };
    expect(json).toMatchObject({ command: 'world show', clubs: 3, matched: 1, review: 1, missing: 1 });
    expect(json.data).toEqual(readWorld(file));
  });

  it('says what is wrong instead of failing', () => {
    const file = newWorld();
    const missing = run('world', 'show', '--world', path.join(dir, 'nowhere.db'));
    expect(missing.code).toBe(EXIT.USAGE);
    expect(missing.err).toContain('is not there yet. Fill it first: npm run scraper -- crawl EG (or npm run scraper -- load <bundle.json>)');

    expect(run('world').code).toBe(EXIT.USAGE);
    expect(run('world', 'explode', '--world', file).err).toContain('usage: compforge world show | match | decide <club> <team-id|none|auto>');
    expect(run('world', 'decide', 'test:known', '--world', file).code).toBe(EXIT.USAGE);
    expect(run('world', 'decide', 'test:known', 'maybe', '--world', file).err).toContain('"maybe" is not a team id, "none" or "auto"');
    expect(run('world', 'decide', 'test:known', '999999999', '--world', file).err).toContain('no club with team id 999999999');
    expect(run('world', 'decide', 'test:nobody', 'none', '--world', file).err).toContain('no club test:nobody');
    expect(run('world', 'match', '--world', file, '--db', path.join(dir, 'no-such-folder')).err).toContain('database folder not found');
    expect(run('world', 'match', '--world', file, '--no-db').err).toContain('this needs the database');
    // show works without the game's tables: it only reads the file.
    expect(run('world', 'show', '--world', file, '--no-db').code).toBe(EXIT.OK);
    // Nothing was written by any of this.
    expect(readWorld(file).clubs.every((c) => c.match === null)).toBe(true);
  });

  it('is in the help', () => {
    const r = run('--help');
    expect(r.out).toContain('compforge world show | match | decide <club> <team-id|none|auto> [options]');
    expect(r.out).toContain('--world <file>');
    expect(run('nonsense').err).toContain('(known: validate, export, simulate, simplify, world)');
  });
});
