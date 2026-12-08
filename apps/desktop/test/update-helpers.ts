/**
 * Two readings of a made-up country for the tests of the update list (SMART.md §3), and a
 * project that was built from the first one. No club of it is real, and none is in the game.
 *
 * Egypt is built. Its First Division (tier 1) and Second Division (tier 2) are imported as
 * designs d1 and d2, and all sixteen clubs are made (team ids 20000 to 20015).
 *
 * The first reading: 2025/26 is over in both leagues, 2026/27 is on.
 * The second reading, a year on: 2026/27 is over, 2027/28 is on, and
 *   - Blue Harbour won the First Division ahead of Amber Coast, and Iron Bridge the Second
 *     ahead of Kite Valley and Juniper Hill;
 *   - Iron Bridge, Juniper Hill and Kite Valley came up; Falcon Reach, Granite Bay and High
 *     Meadow went down;
 *   - Quartz Mill is new in the Second Division, and Pearl Divers are gone from it;
 *   - Lotus Quay is called Lotus Quay United;
 *   - the name on Blue Harbour's shirt is another.
 */
import type { WorldClub, WorldData } from '@compforge/engine';
import type { Ctx } from '../src/model/context.ts';
import { makeClubs } from '../src/project/clubs.ts';
import type { NationDesign, ProjectState } from '../src/project/design.ts';
import { applyImport, planImport } from '../src/project/import.ts';
import type { UpdateEnv } from '../src/project/update.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { clubWorkspace } from './helpers.ts';
import { workingCtx } from './project-helpers.ts';
import { club, competition, country, season } from './world-helpers.ts';

const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };

export const FIRST = 'test:F1';
export const SECOND = 'test:F2';
/** The designs the two leagues are imported as. */
export const D1 = 'd1';
export const D2 = 'd2';

const TOP = ['amber', 'blue', 'cedar', 'dune', 'east', 'falcon', 'granite', 'high'];
const LOWER = ['iron', 'juniper', 'kite', 'lotus', 'mango', 'north', 'olive', 'pearl'];
/** How 2026/27 ended, which only the second reading knows. */
const TOP_ENDED = ['blue', 'amber', 'cedar', 'dune', 'east', 'falcon', 'granite', 'high'];
const LOWER_ENDED = ['iron', 'kite', 'juniper', 'lotus', 'mango', 'north', 'olive', 'pearl'];
const NAMES: Record<string, string> = {
  amber: 'Amber Coast', blue: 'Blue Harbour', cedar: 'Cedar Gate', dune: 'Dune Riders', east: 'East Lantern', falcon: 'Falcon Reach',
  granite: 'Granite Bay', high: 'High Meadow', iron: 'Iron Bridge', juniper: 'Juniper Hill', kite: 'Kite Valley', lotus: 'Lotus Quay',
  mango: 'Mango Grove', north: 'North Dune', olive: 'Olive Court', pearl: 'Pearl Divers', quartz: 'Quartz Mill',
};

const none = { status: 'none' as const, teamId: null, score: null, why: null };
const row = (position: number, id: string): WorldData['competitions'][number]['seasons'][number]['tables'][number]['rows'][number] =>
  ({ position, clubId: `test:${id}`, played: null, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note: null });
const final = (order: readonly string[]): { stage: string; rows: ReturnType<typeof row>[] }[] => [{ stage: '', rows: order.map((id, i) => row(i + 1, id)) }];

function clubs(ids: readonly string[], more: Record<string, Partial<WorldClub>> = {}): WorldClub[] {
  return ids.map((id) => ({
    ...club(id, NAMES[id]!, 'EG', { founded: 1950 + ids.indexOf(id), ...(id === 'blue' ? { colors: ['#1144aa', '#ffffff'], kitMaker: 'Corsa', sponsor: 'Harbour Lines' } : {}), ...more[id] }),
    match: none,
  }));
}

/** The reading the project was built from. */
export function readingBefore(): WorldData {
  return {
    countries: [country('EG', 'Egypt', { fcNationId: 111 })],
    clubs: clubs([...TOP, ...LOWER]),
    competitions: [
      competition('F1', 'First Division', 'EG', [season(2026, TOP), season(2025, TOP, { finished: true, tables: final(TOP) })]),
      competition('F2', 'Second Division', 'EG', [season(2026, LOWER), season(2025, LOWER, { finished: true, tables: final(LOWER) })], { tier: 2 }),
    ],
  };
}

/** The newest reading: a year on. */
export function readingAfter(): WorldData {
  const top = ['amber', 'blue', 'cedar', 'dune', 'east', 'iron', 'juniper', 'kite'];
  const lower = ['lotus', 'mango', 'north', 'olive', 'falcon', 'granite', 'high', 'quartz'];
  return {
    countries: [country('EG', 'Egypt', { fcNationId: 111 })],
    clubs: clubs([...TOP, ...LOWER, 'quartz'], { lotus: { name: 'Lotus Quay United' }, blue: { sponsor: 'Blue Freight' } }),
    competitions: [
      competition('F1', 'First Division', 'EG', [
        season(2027, top), season(2026, TOP, { finished: true, tables: final(TOP_ENDED) }), season(2025, TOP, { finished: true, tables: final(TOP) }),
      ]),
      competition('F2', 'Second Division', 'EG', [
        season(2027, lower), season(2026, LOWER, { finished: true, tables: final(LOWER_ENDED) }), season(2025, LOWER, { finished: true, tables: final(LOWER) }),
      ], { tier: 2 }),
    ],
  };
}

/** A project as the screens have it: the working data, and the context they read. */
export function at(state: ProjectState): { working: Working; ctx: Ctx } {
  const working = buildWorking(clubWorkspace(), state);
  return { working, ctx: workingCtx(working) };
}

/** What a plan is made from: the project as it is built, and a reading. */
export function envOf(state: ProjectState, world: WorldData): UpdateEnv {
  const { working, ctx } = at(state);
  return { ctx, world, working };
}

/**
 * A project built from a reading the way Samer builds one: Egypt is built, the two leagues
 * are imported (designs d1 and d2), and every club of theirs is made.
 */
export function projectFrom(world: WorldData): ProjectState {
  let state: ProjectState = { version: 1, designs: [], nations: [EGYPT] };
  for (const comp of [FIRST, SECOND]) {
    const plan = planImport(at(state).ctx, state, world, comp)!;
    if (plan.blocker) throw new Error(plan.blocker.text);
    state = applyImport(state, world, plan)!.state;
  }
  for (const design of [D1, D2]) {
    const { working, ctx } = at(state);
    const done = makeClubs(ctx, state, world, working, design);
    if (!done.ok || done.failed.length > 0) throw new Error(done.ok ? done.failed.map((f) => `${f.name}: ${f.why}`).join(' ') : done.why);
    state = done.state;
  }
  return state;
}

let project: ProjectState | undefined;

/** The project built from the first reading. Built once; a test changes a copy, never this. */
export function twoLeagues(): ProjectState {
  project ??= projectFrom(readingBefore());
  return project;
}

/** The team id of a made club of a project, by the short id the readings use (`iron`). */
export function teamOf(state: ProjectState, id: string): number {
  const made = state.designs.flatMap((d) => d.clubs ?? []).find((c) => c.source === `test:${id}`);
  if (!made) throw new Error(`no made club ${id}`);
  return made.spec.teamId;
}

/** The made clubs of a design, by the short ids the readings use. */
export function madeIn(state: ProjectState, design: string): string[] {
  return (state.designs.find((d) => d.id === design)?.clubs ?? []).map((c) => c.source.replace('test:', ''));
}
