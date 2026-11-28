/**
 * Changing a model: add objects and rows, remove a branch.
 *
 * New objects get the next free id (after the highest one), so existing ids do not
 * move while a model is being edited. `renumber` puts everything into file order
 * afterwards. All functions here change the model in place; use `cloneModel` first
 * to keep the original.
 */
import { subtreeIds, touch, type CompNode, type Model, type Row } from './model.ts';
import { DATA_FILES, refColumns, type DataFile } from './schema.ts';
import { toInt } from './util.ts';

/** The id the next new object will get (see `Model.nextId`). */
export function nextFreeId(model: Model): number {
  return model.nextId;
}

export interface NewNode {
  level: number;
  short: string;
  /** Defaults to the single space that stands for "blank" in compobj.txt. */
  long?: string;
  parent: number;
  /** Position among the parent's children. Defaults to last. */
  index?: number;
}

/** Add one object under an existing parent. Returns its (working) id. */
export function addNode(model: Model, spec: NewNode): number {
  const parent = model.nodes.get(spec.parent);
  if (!parent) throw new Error(`addNode: parent ${spec.parent} does not exist`);
  const id = model.nextId++;
  const node: CompNode = {
    id, level: spec.level, short: spec.short, long: spec.long ?? ' ', parent: spec.parent, children: [], extra: [],
  };
  model.nodes.set(id, node);
  model.nodeList.push(node);
  if (spec.index === undefined || spec.index >= parent.children.length) parent.children.push(id);
  else parent.children.splice(Math.max(0, spec.index), 0, id);
  touch(model);
  return id;
}

/** Append rows to a data file. `renumber` moves them to their place in stock order. */
export function addRows(model: Model, file: DataFile, rows: readonly (readonly (string | number)[])[]): void {
  for (const row of rows) model.rows[file].push(row.map(String));
  if (rows.length > 0) touch(model);
}

export interface RemoveResult {
  /** Ids of the removed object and everything under it. */
  removedIds: number[];
  /** Rows removed per file. */
  removedRows: Partial<Record<DataFile, number>>;
  /**
   * Removed rows that changed something OUTSIDE the removed branch: a row that
   * belonged to a surviving object but pointed into the branch (for example a
   * league's `schedule_forcecomp` naming a removed play-off competition), or an
   * advancement row that fed a surviving group. Show these before deleting.
   */
  collateral: { file: DataFile; row: Row }[];
}

/**
 * Remove an object and its whole branch, with every row in every file that points
 * into it (CLAUDE.md §6). Unlike the prototype this also covers id-valued settings,
 * task parameters and weather rows, so nothing is left pointing at a removed object.
 */
export function removeNode(model: Model, id: number): RemoveResult {
  const node = model.nodes.get(id);
  if (!node) throw new Error(`removeNode: object ${id} does not exist`);
  if (id === model.rootId) throw new Error('removeNode: the root cannot be removed');

  const removedIds = subtreeIds(model, id);
  const dead = new Set(removedIds);
  const parent = model.nodes.get(node.parent);
  if (parent) parent.children = parent.children.filter((c) => c !== id);
  for (const k of dead) model.nodes.delete(k);
  model.nodeList = model.nodeList.filter((n) => !dead.has(n.id));

  const result: RemoveResult = { removedIds, removedRows: {}, collateral: [] };
  for (const f of DATA_FILES) {
    const keep: Row[] = [];
    let removed = 0;
    for (const row of model.rows[f]) {
      const cols = refColumns(f, row);
      if (!cols.some((c) => dead.has(toInt(row[c])))) {
        keep.push(row);
        continue;
      }
      removed++;
      const ownerSurvives = !dead.has(toInt(row[cols[0]!]));
      const feedsSurvivor = f === 'advancement' && !dead.has(toInt(row[2]));
      if (ownerSurvives || feedsSurvivor) result.collateral.push({ file: f, row });
    }
    if (removed > 0) {
      model.rows[f] = keep;
      result.removedRows[f] = removed;
    }
  }
  touch(model);
  return result;
}
