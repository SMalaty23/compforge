/**
 * The working model: the stock data with the project's designs built into it.
 *
 * Every screen shows this model, so a competition that is being designed turns up in its
 * country's pyramid, has a Competition screen, a bracket and a Structure board like any
 * stock one. It is always in export form (renumbered and validated by the engine's export
 * gate), so the ids on screen and the ids in the validator's messages are the ones a real
 * export would write. The source model is never changed (CLAUDE.md section 0.2).
 */
import {
  addCompetition, addNation, cloneModel, DATA_FILES, nodePath, prepareExport, resolvePath, serialize, stringsToAdd, totalLinesChanged,
  type CompdataFiles, type FileName, type Issue, type IssueCounts, type Model, type Operation,
} from '@compforge/engine';
import type { Workspace } from '../workspace/load.ts';
import { extraNamesOf, partsOf, specOf, type ProjectState } from './design.ts';

export interface BuiltDesign {
  id: string;
  /** Path of the competition in the working model (the first one of a pair), or null when it could not be built. */
  path: string | null;
  /** Every competition the design made, in order: one, or the Apertura and the Clausura. Empty when it could not be built. */
  paths: string[];
  /** Why it could not be built, in the engine's words. */
  error: string | null;
}

export interface BuiltNation {
  id: string;
  /** Path of the nation in the working model (`CAF/EGYP`), or null when it could not be added. */
  path: string | null;
  error: string | null;
}

export interface Working {
  model: Model;
  issues: Issue[];
  counts: IssueCounts;
  designs: BuiltDesign[];
  /** The nations the project adds, in order. */
  nations: BuiltNation[];
  /** Local names of the designed competitions, by string id. */
  nameOverrides: ReadonlyMap<string, string>;
  /** What an export would write, or null while the validator has errors. */
  files: CompdataFiles | null;
  /** Lines an export adds to each file. Lines that only change because ids move are counted in `renumbered`. */
  added: { file: FileName; lines: number }[];
  renumbered: { objects: number; lines: number };
  /** The project as engine operations, for the project file. */
  operations: Operation[];
  /** Names the game does not have yet: `strings_to_add.txt` (CLAUDE.md section 4.9). */
  strings: [stringId: string, text: string][];
}

const clean = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^(addCompetition|addNation): /, '');

/** With nothing designed the working model is the loaded one. Kept per model, so asking again costs nothing. */
const untouched = new WeakMap<Model, Working>();

export function buildWorking(base: Pick<Workspace, 'model' | 'db' | 'issues' | 'counts'>, state: ProjectState): Working {
  if (state.designs.length === 0 && (state.nations ?? []).length === 0) {
    let same = untouched.get(base.model);
    if (!same) {
      same = {
        model: base.model, issues: base.issues, counts: base.counts, designs: [], nations: [], nameOverrides: new Map(),
        files: base.counts.errors === 0 ? serialize(base.model) : null,
        added: [], renumbered: { objects: 0, lines: 0 }, operations: [], strings: [],
      };
      untouched.set(base.model, same);
    }
    return same;
  }

  let model = cloneModel(base.model);
  const designs: BuiltDesign[] = [];
  const nations: BuiltNation[] = [];
  const operations: Operation[] = [];
  const names = new Map<string, string>();
  // Nations first: competitions go under them.
  for (const nation of state.nations ?? []) {
    try {
      const confed = resolvePath(model, nation.confed);
      if (confed === undefined) throw new Error(`there is no confederation at "${nation.confed}"`);
      // addNation checks everything before it changes anything, so a nation that fails leaves nothing behind.
      const id = addNation(model, confed, nation.spec);
      nations.push({ id: nation.id, path: nodePath(model, id), error: null });
      operations.push({ op: 'addNation', parent: nation.confed, spec: nation.spec });
    } catch (e) {
      nations.push({ id: nation.id, path: null, error: clean(e) });
    }
  }
  for (const design of state.designs) {
    // Built on a copy, so a design that fails half-way (the second of a pair, say) leaves nothing behind.
    const trial = cloneModel(model);
    try {
      const parent = resolvePath(trial, design.parent);
      if (parent === undefined) throw new Error(`there is nothing at "${design.parent}" to put it under`);
      const parts = partsOf(design);
      const made: { comp: number; op: Operation }[] = [];
      parts.forEach((_, i) => {
        const spec = specOf(trial, design, i);
        made.push({ comp: addCompetition(trial, parent, spec).comp, op: { op: 'addCompetition', parent: design.parent, spec } });
      });
      model = trial;
      const paths = made.map((m) => nodePath(model, m.comp));
      designs.push({ id: design.id, path: paths[0] ?? null, paths, error: null });
      operations.push(...made.map((m) => m.op));
      for (const part of parts) if (part.nameKey !== null && part.name !== '') names.set(part.nameKey, part.name);
      for (const [key, name] of extraNamesOf(design)) names.set(key, name);
    } catch (e) {
      designs.push({ id: design.id, path: null, paths: [], error: clean(e) });
    }
  }

  const overrides = Object.fromEntries(names);
  const result = prepareExport(model, { db: base.db, nameOverrides: overrides });
  const added: Working['added'] = [];
  const objects = result.model.nodes.size - base.model.nodes.size;
  if (objects !== 0) added.push({ file: 'compobj', lines: objects });
  for (const file of DATA_FILES) {
    const lines = result.model.rows[file].length - base.model.rows[file].length;
    if (lines !== 0) added.push({ file, lines });
  }
  return {
    model: result.model,
    issues: result.issues,
    counts: { errors: result.errors, warnings: result.warnings, infos: result.infos },
    designs,
    nations,
    nameOverrides: names,
    files: result.files,
    added,
    renumbered: { objects: result.renumber.nodesRenumbered, lines: totalLinesChanged(result.renumber) },
    operations,
    strings: stringsToAdd(base.db, overrides),
  };
}
