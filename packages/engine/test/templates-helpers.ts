/**
 * How the template tests compare a rebuilt competition with its stock original.
 *
 * `signature` is everything the files say about one or more competitions, with every id
 * written as the path of the object it points at, so that two models that differ only in
 * numbering give the same signature. The test removes a stock competition, builds it again
 * from a template spec in the same place, and expects the same signature.
 */
import { expect } from 'vitest';
import {
  addCompetition, cloneModel, compOf, indexes, nodePath, REF_KEYS, refColumns, removeNode, renumber, resolvePath, slotCount, subtreeIds, TASK_COL, toInt,
  type CompetitionSpec, type CustomSettingRow, type CustomStageSpec, type DataFile, type Model, type Objective, type Round, type SettingRow, type SlotSource,
} from '../src/index.ts';
import { isCanonical, unresolved } from './helpers.ts';

export interface Signature {
  /** path -> "level short long". */
  objects: Record<string, string>;
  /** path -> settings rows, sorted by key (rows of one key keep their order). */
  settings: Record<string, string[]>;
  /** path -> number of slots. */
  standings: Record<string, number>;
  /** Advancement rows that start or end in these competitions, sorted. */
  advancement: string[];
  /** path of the competition -> its task rows, in file order. */
  tasks: Record<string, string[]>;
  /** path -> schedule rows, in file order. */
  schedule: Record<string, string[]>;
  /** path -> objectives, in file order. */
  objectives: Record<string, string[]>;
  /** path of the competition -> initteams rows. */
  initteams: Record<string, string[]>;
  /** Competitions listed in compids.txt. */
  compids: string[];
  /** Settings of OTHER objects whose value points into these competitions, sorted. */
  pointers: string[];
}

export function signature(model: Model, paths: readonly string[]): Signature {
  const idx = indexes(model);
  const inside = new Set<number>();
  for (const p of paths) {
    const id = resolvePath(model, p);
    if (id === undefined) throw new Error(`signature: nothing at ${p}`);
    for (const k of subtreeIds(model, id)) inside.add(k);
  }
  const at = (id: number): string => (model.nodes.has(id) ? `@${nodePath(model, id)}` : `#${id}`);
  /** A row with its id cells written as paths. */
  const row = (file: DataFile, r: readonly string[], drop = 0): string => {
    const cells = [...r];
    for (const c of refColumns(file, r)) cells[c] = at(toInt(r[c]));
    return cells.slice(drop).join(',');
  };

  const sig: Signature = { objects: {}, settings: {}, standings: {}, advancement: [], tasks: {}, schedule: {}, objectives: {}, initteams: {}, compids: [], pointers: [] };
  for (const id of inside) {
    const n = model.nodes.get(id)!;
    const p = nodePath(model, id);
    sig.objects[p] = `${n.level} ${n.short} ${JSON.stringify(n.long)}`;
    const settings = (idx.settings.get(id) ?? []).map((r) => row('settings', r, 1));
    // Which key comes first on an object differs from one stock competition to the next, so only the order inside one key is compared.
    if (settings.length > 0) sig.settings[p] = settings.map((s, i) => ({ s, i })).sort((a, b) => a.s.split(',')[0]!.localeCompare(b.s.split(',')[0]!) || a.i - b.i).map((x) => x.s);
    const slots = idx.standings.get(id)?.length ?? 0;
    if (slots > 0) {
      sig.standings[p] = slots;
      const positions = idx.standings.get(id)!.map((r) => toInt(r[1]));
      if (positions.some((pos, i) => pos !== i)) throw new Error(`signature: standings of ${p} are not 0..n-1`);
    }
    const schedule = (idx.schedule.get(id) ?? []).map((r) => row('schedule', r, 1));
    if (schedule.length > 0) sig.schedule[p] = schedule;
    const objectives = (idx.objectives.get(id) ?? []).map((r) => row('objectives', r, 1));
    if (objectives.length > 0) sig.objectives[p] = objectives;
    const initteams = (idx.initteams.get(id) ?? []).map((r) => row('initteams', r, 1));
    if (initteams.length > 0) sig.initteams[p] = initteams;
  }
  for (const r of model.rows.advancement) {
    if (inside.has(toInt(r[0])) || inside.has(toInt(r[2]))) sig.advancement.push(row('advancement', r));
  }
  sig.advancement.sort();
  for (const r of model.rows.tasks) {
    const comp = toInt(r[TASK_COL.comp]);
    if (!inside.has(comp)) continue;
    (sig.tasks[nodePath(model, comp)] ??= []).push(row('tasks', r, 1));
  }
  for (const r of model.rows.compids) if (inside.has(toInt(r[0]))) sig.compids.push(at(toInt(r[0])));
  for (const r of model.rows.settings) {
    if (REF_KEYS.has(r[1] ?? '') && inside.has(toInt(r[2])) && !inside.has(toInt(r[0]))) sig.pointers.push(row('settings', r));
  }
  sig.pointers.sort();
  return sig;
}

/** Where a competition sits: its parent and its place among the parent's children. */
export function placeOf(model: Model, path: string): { parent: number; index: number } {
  const id = resolvePath(model, path);
  const comp = id === undefined ? undefined : compOf(model, id);
  if (!comp || comp.id !== id) throw new Error(`placeOf: ${path} is not a competition`);
  return { parent: comp.parent, index: model.nodes.get(comp.parent)!.children.indexOf(comp.id) };
}

/** The schedule rows of a stage or group as template rounds: pure data, read from stock so the specs stay short. */
export function stockRounds(model: Model, path: string): Round[] {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`stockRounds: nothing at ${path}`);
  const out: { day: number; time: number; min: number; max: number }[][] = [];
  for (const r of indexes(model).schedule.get(id) ?? []) {
    const round = toInt(r[2]);
    (out[round - 1] ??= []).push({ day: toInt(r[1]), min: toInt(r[3]), max: toInt(r[4]), time: toInt(r[5]) });
  }
  for (let i = 0; i < out.length; i++) if (!out[i]) throw new Error(`stockRounds: ${path} has no round ${i + 1}`);
  return out;
}

export function stockObjectives(model: Model, path: string): Objective[] {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`stockObjectives: nothing at ${path}`);
  return (indexes(model).objectives.get(id) ?? []).map((r) => ({ type: r[1] ?? '', position: toInt(r[2]) }));
}

export function stockLastSeason(model: Model, path: string): number[] {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`stockLastSeason: nothing at ${path}`);
  return (indexes(model).initteams.get(id) ?? []).map((r) => toInt(r[2]));
}

/** The team ids `FillWithTeam` puts into a group, by slot. */
export function stockNamedClubs(model: Model, path: string): number[] {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`stockNamedClubs: nothing at ${path}`);
  const out: number[] = [];
  for (const r of model.rows.tasks) {
    if (r[TASK_COL.action] === 'FillWithTeam' && toInt(r[TASK_COL.target]) === id) out[toInt(r[TASK_COL.p1]) - 1] = toInt(r[TASK_COL.p2]);
  }
  return out;
}

/** Remove the competitions at `paths` from a copy of `stock` and build them again, in the same places and the same order. */
export function rebuildIn(stock: Model, paths: readonly string[], specs: readonly CompetitionSpec[]): Model {
  const places = paths.map((p) => placeOf(stock, p));
  const model = cloneModel(stock);
  // Last one first, so the earlier ones keep their place among their parent's children.
  for (const p of [...paths].reverse()) removeNode(model, resolvePath(model, p)!);
  specs.forEach((spec, i) => addCompetition(model, places[i]!.parent, spec, places[i]!.index));
  return model;
}

/** The rebuilt competitions say exactly what stock says, before and after renumbering. */
export function expectRebuilt(stock: Model, paths: readonly string[], specs: readonly CompetitionSpec[]): void {
  const model = rebuildIn(stock, paths, specs);
  expect(signature(model, paths)).toEqual(signature(stock, paths));
  // And what was built is sound on its own terms: every id resolves and it renumbers into file order.
  expect(unresolved(model)).toEqual([]);
  renumber(model);
  expect(isCanonical(model)).toBe(true);
  expect(signature(model, paths)).toEqual(signature(stock, paths));
}

// ---------------------------------------------------------------------------
// reading a stock competition as the data a template is given
// ---------------------------------------------------------------------------

/** Who takes every place of a stock group by advancement, with the source written as a place of its own competition. */
export function stockSeats(model: Model, compPath: string, groupPath: string): (SlotSource | null)[] {
  const comp = model.nodes.get(resolvePath(model, compPath)!)!;
  const where = new Map<number, { stage: number; group: number }>();
  comp.children.forEach((stageId, stage) => model.nodes.get(stageId)!.children.forEach((groupId, group) => where.set(groupId, { stage, group })));
  const out: (SlotSource | null)[] = [];
  for (const row of indexes(model).advTo.get(resolvePath(model, groupPath)!) ?? []) {
    const from = where.get(toInt(row[0]));
    if (!from) throw new Error(`stockSeats: ${groupPath} takes a club from another competition`);
    out[toInt(row[3]) - 1] = { ...from, position: toInt(row[1]) };
  }
  return Array.from(out, (seat) => seat ?? null);
}

/**
 * The first `count` stages of a stock competition as bare pots: the same names and the same
 * places, and nothing else. They stand in for what comes before the stages a template
 * writes, where stock fills them in ways that go round in a circle (the Europa League takes
 * the winner of the Conference League, which takes clubs that drop out of the Europa League),
 * so the competitions cannot be built one after the other with every row in place.
 */
export function standIns(model: Model, compPath: string, count: number): CustomStageSpec[] {
  const comp = model.nodes.get(resolvePath(model, compPath)!)!;
  return comp.children.slice(0, count).map((stageId): CustomStageSpec => {
    const stage = model.nodes.get(stageId)!;
    return { type: 'setup', short: stage.short, name: stage.long, groups: stage.children.map((groupId) => ({ name: model.nodes.get(groupId)!.long, slots: slotCount(model, groupId) })) };
  });
}

/** The settings rows of a stock object as rows to pass through, without the keys a template writes itself. */
export function stockSettings(model: Model, path: string, skip: readonly string[]): CustomSettingRow[] {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`stockSettings: nothing at ${path}`);
  return (indexes(model).settings.get(id) ?? []).filter((r) => !skip.includes(r[1]!)).map((r): CustomSettingRow => {
    if (REF_KEYS.has(r[1]!)) throw new Error(`stockSettings: ${r[1]} on ${path} names an object, which a row passed through cannot`);
    return [r[1]!, r[2]!];
  });
}

/** The same for a competition's own rows, which are plain values. */
export function stockCompSettings(model: Model, path: string, skip: readonly string[]): SettingRow[] {
  return stockSettings(model, path, skip).map(([key, value]): SettingRow => [key, value as string]);
}

/** The values of one key on a stock object, in file order. */
export function stockValues(model: Model, path: string, key: string): string[] {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`stockValues: nothing at ${path}`);
  return (indexes(model).settings.get(id) ?? []).filter((r) => r[1] === key).map((r) => r[2]!);
}

/** The paths of the stages of a stock competition from its `from`-th on (counted from 0). */
export function stagePaths(model: Model, compPath: string, from: number): string[] {
  return model.nodes.get(resolvePath(model, compPath)!)!.children.slice(from).map((id) => nodePath(model, id));
}

/**
 * What a rebuilt competition has to share with stock when its first stages are stand-ins:
 * every row of the stages from `from` on, the competition's own settings, what it keeps for
 * next season and last season's clubs.
 */
export function expectRebuiltFrom(stock: Model, model: Model, compPath: string, from: number): void {
  const later = stagePaths(stock, compPath, from);
  expect(stagePaths(model, compPath, from)).toEqual(later);
  expect(signature(model, later)).toEqual(signature(stock, later));
  const [built, original] = [signature(model, [compPath]), signature(stock, [compPath])];
  expect(built.settings[compPath]).toEqual(original.settings[compPath]);
  const ends = (rows: readonly string[] | undefined): string[] => (rows ?? []).filter((row) => row.startsWith('end,'));
  expect(ends(built.tasks[compPath])).toEqual(ends(original.tasks[compPath]));
  expect(built.initteams).toEqual(original.initteams);
  expect(built.compids).toEqual(original.compids);
  expect(Object.keys(built.objects)).toEqual(Object.keys(original.objects));
  // And what was built is sound on its own terms: every id resolves and it renumbers into file order.
  expect(unresolved(model)).toEqual([]);
  renumber(model);
  expect(isCanonical(model)).toBe(true);
  expect(signature(model, later)).toEqual(signature(stock, later));
}
