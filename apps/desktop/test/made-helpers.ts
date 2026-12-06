/**
 * A project that makes clubs, for the tests of what is done with a made club afterwards (its
 * kits). The clubs are made up (world-helpers.ts); the clubs they are made like are the game's.
 *
 * Egypt is built, its league is imported as design d1 and its four clubs are made:
 *   20000 Delta Stars          no colours in the source
 *   20001 Nile City            #cc0000 and #ffffff
 *   20002 Delta Port           #0044aa
 *   20003 Canal Bank of Sinai  no colours in the source
 */
import type { Ctx } from '../src/model/context.ts';
import { makeClubs } from '../src/project/clubs.ts';
import type { MadeClub, NationDesign, ProjectState } from '../src/project/design.ts';
import { applyImport, planImport } from '../src/project/import.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import type { Workspace } from '../src/workspace/load.ts';
import { clubWorkspace } from './helpers.ts';
import { workingCtx } from './project-helpers.ts';
import { clubsWorld } from './world-helpers.ts';

const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };
const withEgypt: ProjectState = { version: 1, designs: [], nations: [EGYPT] };

/** The design the clubs are made for. */
export const LEAGUE = 'd1';

/** A project as the screens have it: the working data, and the context they read. */
export function at(state: ProjectState, ws: Workspace = clubWorkspace()): { working: Working; ctx: Ctx } {
  const working = buildWorking(ws, state);
  return { working, ctx: workingCtx(working) };
}

let project: ProjectState | undefined;

/** The project with its four clubs made. Built once; a test changes a copy, never this. */
export function madeProject(): ProjectState {
  if (!project) {
    const world = clubsWorld();
    const plan = planImport(at(withEgypt).ctx, withEgypt, world, 'test:N1')!;
    const imported = applyImport(withEgypt, world, plan)!.state;
    const { working, ctx } = at(imported);
    const done = makeClubs(ctx, imported, world, working, LEAGUE);
    if (!done.ok) throw new Error(done.why);
    project = done.state;
  }
  return project;
}

/** The made clubs of a project, in the order they were made. */
export function clubsOf(state: ProjectState): MadeClub[] {
  return state.designs.find((d) => d.id === LEAGUE)?.clubs ?? [];
}

/** One made club, by its team id. */
export function clubOf(state: ProjectState, teamId: number): MadeClub {
  const club = clubsOf(state).find((c) => c.spec.teamId === teamId);
  if (!club) throw new Error(`no made club ${teamId}`);
  return club;
}
