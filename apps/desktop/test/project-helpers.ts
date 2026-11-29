/**
 * Projects for the tests, made the way the Builder makes them: one new design after
 * another, each from its defaults on top of what is already there.
 */
import { createCtx, type Ctx } from '../src/model/context.ts';
import { newDesign } from '../src/project/defaults.ts';
import { EMPTY_PROJECT, type Design, type DesignKind, type ProjectState } from '../src/project/design.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import type { Workspace } from '../src/workspace/load.ts';
import { stockWorkspace } from './helpers.ts';

export type Step = [kind: DesignKind, parent: string, change?: (design: Design) => Design];

/** The working model as the screens see it. */
export function workingCtx(working: Working, base: Workspace = stockWorkspace()): Ctx {
  return createCtx(working.model, working.db, working.nameOverrides);
}

export function projectOf(steps: readonly Step[], base: Workspace = stockWorkspace()): ProjectState {
  let state = EMPTY_PROJECT;
  for (const [kind, parent, change] of steps) {
    const design = newDesign(workingCtx(buildWorking(base, state), base), state, kind, parent);
    state = { ...state, designs: [...state.designs, change ? change(design) : design] };
  }
  return state;
}

/** Change some of a design's choices, whatever its kind. */
export function options(change: object): (design: Design) => Design {
  return (design) => ({ ...design, options: { ...design.options, ...change } }) as Design;
}

export function named(name: string, change: object = {}): (design: Design) => Design {
  return (design) => ({ ...options(change)(design), name });
}

/** A project and everything the screens need to show it. */
export function built(steps: readonly Step[], base: Workspace = stockWorkspace()): { state: ProjectState; working: Working; ctx: Ctx } {
  const state = projectOf(steps, base);
  const working = buildWorking(base, state);
  return { state, working, ctx: workingCtx(working, base) };
}
