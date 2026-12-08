/**
 * One refresh from two bundles written by hand (SMART.md §3), through everything a real one
 * goes through: the scraper's own loader fills a world database and keeps a snapshot after
 * each reading; the dev server hands the world over with every club looked up, and the
 * earlier reading with it; the update list is planned between the two, applied as one batch,
 * checked by the validator and a dry run of two seasons, and undone.
 *
 * The bundles are test/bundles/reading-1.json and reading-2.json: the two leagues of a
 * made-up country a year apart. Three clubs go up and three down, one club is renamed, one
 * is new, one is gone, and the name on one shirt is another. No club in them is real, and
 * nothing here reaches the network. update-helpers.ts tells the same story in memory, and
 * the two have to give the same list.
 *
 * Skipped where Python is not installed: the loader is the scraper's (tools/scraper).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffWorld, type WorldData } from '@compforge/engine';
import { readSnapshot } from '@compforge/engine/node';
import { loadGame, snapshotAnswer, worldAnswer } from '../dev/world-data.ts';
import { checkProject } from '../src/project/check.ts';
import type { ProjectState } from '../src/project/design.ts';
import { applyUpdate, baseReading, planUpdate, readingsWanted, undoable, undoUpdate, withCheck, withReading, type UpdatePlan } from '../src/project/update.ts';
import type { Snapshots } from '../src/workspace/world.ts';
import { tempDir } from '../../../packages/engine/test/worlddb-helpers.ts';
import { APP_DIR, clubWorkspace, DB_DIR, REPO } from './helpers.ts';
import { D1, D2, envOf, madeIn, projectFrom, readingAfter, readingBefore, twoLeagues } from './update-helpers.ts';

const hasPython = spawnSync('python', ['--version'], { encoding: 'utf8' }).status === 0;
const SCRAPER = path.join(REPO, 'tools', 'scraper', 'world.py');
const BUNDLES = path.join(APP_DIR, 'test', 'bundles');
const AT = '2027-12-01T12:00:00.000Z';
const LATER = '2027-12-01T13:00:00.000Z';
const SNAPSHOT = /^Snapshot (\d{8}T\d{6}Z-[0-9a-f]{8}): the database as it is now/;

/** `world.py load <bundle>`: what the scraper said, line by line. */
function load(file: string, bundle: string): string[] {
  const done = spawnSync('python', [SCRAPER, '--db', file, 'load', path.join(BUNDLES, bundle)], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (done.status !== 0) throw new Error(`${bundle}: the loader ended with code ${done.status}: ${done.stdout}${done.stderr}`);
  return done.stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
}

/** The world as the dev server hands it to the app, and the snapshots that are kept. */
function served(file: string, game: ReturnType<typeof loadGame>): { world: WorldData; snapshots: Snapshots } {
  const answer = worldAnswer(file, game);
  if (answer.state !== 'ready' || !answer.snapshots) throw new Error(JSON.stringify(answer).slice(0, 400));
  return { world: answer.world, snapshots: answer.snapshots };
}

const said = (plan: UpdatePlan): string[] => plan.items.map((i) => `${i.status} ${i.key} ${i.text}`).sort();
const kinds = (plan: UpdatePlan): Record<string, number> => {
  const count: Record<string, number> = {};
  for (const item of plan.items) count[item.kind] = (count[item.kind] ?? 0) + 1;
  return count;
};

describe.skipIf(!hasPython)('one refresh, from two bundles written by hand', () => {
  const game = loadGame(DB_DIR);
  const file = path.join(tempDir(), 'world.db');
  // Each step goes on from the one before it, as a refresh does.
  let first: { world: WorldData; snapshots: Snapshots };
  let second: { world: WorldData; snapshots: Snapshots };
  let project: ProjectState;
  let earlier: WorldData;
  let plan: UpdatePlan;
  let applied: ProjectState;

  it('the first reading fills the world database, and a snapshot of it is kept', () => {
    const lines = load(file, 'reading-1.json');
    expect(lines[0]).toBe('reading-1.json: 1 country, 2 competitions with 4 seasons, 16 clubs (source: test)');
    const id = lines.map((line) => SNAPSHOT.exec(line)?.[1]).find((found) => found !== undefined);
    expect(id).toBeDefined();
    first = served(file, game);
    expect(first.snapshots).toEqual({ current: id, kept: [{ id, taken: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/), what: 'load reading-1.json' }] });
    // Egypt is a nation of the game, and none of the made-up clubs is a club of it.
    expect(first.world.countries).toMatchObject([{ id: 'EG', name: 'Egypt', fcNationId: 111 }]);
    expect(first.world.clubs).toHaveLength(16);
    expect(first.world.clubs.filter((c) => c.match?.status !== 'none').map((c) => `${c.name}: ${c.match?.status}`)).toEqual([]);
    expect(first.world.clubs.find((c) => c.id === 'test:blue')).toMatchObject({ colors: ['#1144aa', '#ffffff'], kitMaker: 'Corsa', sponsor: 'Harbour Lines' });
  });

  it('a project is built from it, and is noted as built from that reading', () => {
    const built = projectFrom(first.world);
    expect(madeIn(built, D1)).toEqual(['amber', 'blue', 'cedar', 'dune', 'east', 'falcon', 'granite', 'high']);
    expect(madeIn(built, D2)).toEqual(['iron', 'juniper', 'kite', 'lotus', 'mango', 'north', 'olive', 'pearl']);
    // It is the project the story in memory gives: the same designs, club for club and id for id.
    expect(built.designs).toEqual(twoLeagues().designs);
    // It names no reading yet, and is as the newest one has the world: that one is noted.
    const base = baseReading(envOf(built, first.world), built, first.snapshots, new Map());
    expect([base.how, base.id]).toEqual(['agrees', first.snapshots.current]);
    expect(readingsWanted(built, first.snapshots)).toEqual([]);
    project = withReading(built, base.id!);
    expect(planUpdate(envOf(project, first.world), project, base.world, { from: base.id, to: first.snapshots.current }).items).toEqual([]);
  });

  it('the second reading changes the database and keeps another snapshot; the same bundle again keeps none', () => {
    const lines = load(file, 'reading-2.json');
    expect(lines[0]).toBe('reading-2.json: 1 country, 2 competitions with 4 seasons, 3 clubs (source: test)');
    const id = lines.map((line) => SNAPSHOT.exec(line)?.[1]).find((found) => found !== undefined);
    second = served(file, game);
    expect(second.snapshots.current).toBe(id);
    expect(second.snapshots.current).not.toBe(first.snapshots.current);
    expect(second.snapshots.kept.map((s) => s.id).sort()).toEqual([first.snapshots.current, id].sort());
    expect(second.world.clubs).toHaveLength(17);

    const again = load(file, 'reading-2.json');
    expect(again.join('\n')).toContain(`Nothing changed in what the database says about the world: it is as snapshot ${id} has it.`);
    expect(served(file, game).snapshots).toEqual(second.snapshots);
  });

  it('the earlier reading is handed over as the snapshot has it', () => {
    expect(project.world).toEqual({ snapshot: first.snapshots.current });
    expect(readingsWanted(project, second.snapshots)).toEqual([first.snapshots.current]);
    const answer = snapshotAnswer(file, game, first.snapshots.current!);
    if ('error' in answer) throw new Error(answer.error);
    earlier = answer.world;
    // The real world of it is the first reading's, row for row.
    const strip = (world: WorldData): unknown => ({
      ...world, countries: world.countries.map((c) => ({ ...c, fcNationId: null })), clubs: world.clubs.map((c) => ({ ...c, match: null, candidates: [] })),
    });
    expect(strip(earlier)).toEqual(strip(readSnapshot(file, first.snapshots.current!)));
    expect(strip(earlier)).toEqual(strip(first.world));
    expect(earlier.clubs.find((c) => c.id === 'test:lotus')?.name).toBe('Lotus Quay');
    const base = baseReading(envOf(project, second.world), project, second.snapshots, new Map([[first.snapshots.current!, earlier]]));
    expect([base.how, base.id, base.world === earlier]).toEqual(['named', first.snapshots.current, true]);
  });

  it('what changed between the two readings is the story the bundles tell', () => {
    const changes = diffWorld(earlier, second.world);
    const count: Record<string, number> = {};
    for (const change of changes) count[change.kind] = (count[change.kind] ?? 0) + 1;
    expect(count).toEqual({ moved: 6, joined: 1, left: 1, renamed: 1, kit: 1, 'final-table': 2, season: 2 });
  });

  it('gives the right change list: the same as the story in memory, change for change', () => {
    plan = planUpdate(envOf(project, second.world), project, earlier, { from: first.snapshots.current, to: second.snapshots.current });
    expect(kinds(plan)).toEqual({ moved: 6, joined: 1, renamed: 1, 'final-table': 2, kit: 1, left: 1, season: 2 });
    expect(plan.items.filter((i) => i.status === 'auto')).toHaveLength(11);
    expect([plan.compared, plan.items.every((i) => i.read), plan.skipped, plan.info]).toEqual([true, true, [], []]);
    const memory = planUpdate(envOf(twoLeagues(), readingAfter()), twoLeagues(), readingBefore());
    expect(said(plan)).toEqual(said(memory));
    expect(plan.items.map((i) => i.does)).toEqual(memory.items.map((i) => i.does));
    // In words, for whoever reads this test:
    const texts = plan.items.map((i) => i.text);
    expect(texts).toEqual(expect.arrayContaining([
      'Iron Bridge went up from Second Division (tier 2) to First Division (tier 1).',
      'Juniper Hill went up from Second Division (tier 2) to First Division (tier 1).',
      'Kite Valley went up from Second Division (tier 2) to First Division (tier 1).',
      'Falcon Reach went down from First Division (tier 1) to Second Division (tier 2).',
      'Granite Bay went down from First Division (tier 1) to Second Division (tier 2).',
      'High Meadow went down from First Division (tier 1) to Second Division (tier 2).',
      'Lotus Quay is called Lotus Quay United now.',
      'Quartz Mill is new: it is in Second Division, and the source did not have the club before.',
      'Pearl Divers is not in Second Division any more, and in no league the source has.',
      'Blue Harbour: shirt sponsor Blue Freight (was Harbour Lines).',
    ]));
  });

  it('applies cleanly as one batch, and the validator and a dry run of two seasons pass', () => {
    const env = envOf(project, second.world);
    const done = applyUpdate(env, project, earlier, plan, new Set(plan.items.map((i) => i.key)), AT);
    expect(done.notes).toEqual([]);
    expect(done.batch).toMatchObject({ id: 'u1', at: AT, from: first.snapshots.current, to: second.snapshots.current });
    expect(done.batch!.changes).toHaveLength(14);
    const { check } = checkProject(clubWorkspace(), done.state);
    expect(check).toMatchObject({ errors: 0, dryRun: { problems: 0, warnings: 0 }, lines: [] });
    applied = withCheck(done.state, done.batch!.id, check);

    expect(madeIn(applied, D1).sort()).toEqual(['amber', 'blue', 'cedar', 'dune', 'east', 'iron', 'juniper', 'kite']);
    expect(madeIn(applied, D2).sort()).toEqual(['falcon', 'granite', 'high', 'lotus', 'mango', 'north', 'olive', 'quartz']);
    // The project is built from the new reading, and nothing of it is left to apply.
    expect(applied.world).toEqual({ snapshot: second.snapshots.current });
    const env2 = envOf(applied, second.world);
    expect(baseReading(env2, applied, second.snapshots, new Map()).how).toBe('named');
    expect(planUpdate(env2, applied, second.world, { from: second.snapshots.current, to: second.snapshots.current }).items).toEqual([]);
    expect(planUpdate(env2, applied, earlier, { from: first.snapshots.current, to: second.snapshots.current }).items).toEqual([]);
  });

  it('undoes to the project as it was, built from the first reading again', () => {
    expect(undoable(applied)?.id).toBe('u1');
    const undone = undoUpdate(applied, LATER);
    expect(undone.designs).toEqual(project.designs);
    expect(undone.world).toEqual({ snapshot: first.snapshots.current });
    expect(undone.updates![0]).toMatchObject({ id: 'u1', undone: { at: LATER, left: [] } });
    expect(planUpdate(envOf(undone, second.world), undone, earlier).items).toHaveLength(14);
  });
});
