/**
 * Renumbering: give every object the id of its place in depth-first tree order
 * (0..N-1, no gaps) and move every reference in every file with it.
 *
 * Ported from the renumbering half of `serialize` in reference/compdata.js.
 * Which cells are ids comes from `refColumns` (schema.ts), the same list the
 * validator checks, so a cell is either both checked and remapped or neither.
 */
import {
  canonicalOrder, isInOrder, isLiveNode, sortRows, touch, type CompNode, type Model, type Row,
} from './model.ts';
import { DATA_FILES, refColumns, type DataFile, type FileName } from './schema.ts';
import { toInt } from './util.ts';

export interface DanglingRef {
  file: DataFile;
  /** 1-based line in the file as it stands after renumbering */
  line: number;
  /** 0-based column */
  col: number;
  /** the id that was written there */
  value: string;
}

export interface RenumberResult {
  /** False when the model was already in canonical form and nothing was touched. */
  changed: boolean;
  /** Old id -> new id for every object, including the ones that kept their id. */
  idMap: Map<number, number>;
  /** Objects whose id changed. */
  nodesRenumbered: number;
  /** Id cells rewritten in the ten data files (compobj.txt not counted). */
  refsChanged: number;
  /** Lines whose text changed, per file. */
  linesChanged: Partial<Record<FileName, number>>;
  /** Files whose rows were moved back into stock order. */
  filesReordered: DataFile[];
  /**
   * Id cells that pointed at no object. They are left as written. The validator
   * reports them too, but only as long as the number still matches nothing: after
   * renumbering it can land on a real object by accident. `prepareExport` uses this
   * list to refuse such an export.
   */
  dangling: DanglingRef[];
}

export function totalLinesChanged(result: RenumberResult): number {
  return Object.values(result.linesChanged).reduce((sum, n) => sum + (n ?? 0), 0);
}

/**
 * Put the model into canonical form, in place:
 *  - ids become 0..N-1 in depth-first order, compobj rows are put in that order;
 *  - every id cell in every file is remapped;
 *  - files that were in stock row order are put back in it (stable, so rows of the
 *    same object keep their order). A file that was loaded out of order is left alone.
 *
 * Running it on a model that is already canonical changes nothing.
 */
export function renumber(model: Model): RenumberResult {
  const { order } = canonicalOrder(model);
  const idMap = new Map<number, number>();
  order.forEach((oldId, i) => idMap.set(oldId, i));

  const result: RenumberResult = {
    changed: false, idMap, nodesRenumbered: 0, refsChanged: 0, linesChanged: {}, filesReordered: [], dangling: [],
  };

  const live = model.nodeList.filter((n) => isLiveNode(model, n));
  const idsChange = order.some((oldId, i) => oldId !== i);
  const orderChange = live.some((n, i) => n.id !== order[i]);

  if (idsChange || orderChange) {
    const leftovers = model.nodeList.filter((n) => !isLiveNode(model, n));
    const nodes = new Map<number, CompNode>();
    const list: CompNode[] = [];
    let lines = 0;
    for (const oldId of order) {
      const n = model.nodes.get(oldId)!;
      const newId = idMap.get(oldId)!;
      const newParent = idMap.get(n.parent) ?? n.parent;
      if (newId !== n.id) result.nodesRenumbered++;
      if (newId !== n.id || newParent !== n.parent) {
        lines++;
        delete n.raw;
      }
      n.children = n.children.map((c) => idMap.get(c) ?? c);
      n.id = newId;
      n.parent = newParent;
      nodes.set(newId, n);
      list.push(n);
    }
    if (lines > 0) result.linesChanged.compobj = lines;
    model.nodes = nodes;
    model.nodeList = [...list, ...leftovers];
    model.rootId = idMap.get(model.rootId) ?? model.rootId;
  }

  const danglingRows: { file: DataFile; row: Row; col: number; value: string }[] = [];
  for (const f of DATA_FILES) {
    const rows = model.rows[f];
    let lines = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      let next: string[] | null = null;
      for (const col of refColumns(f, row)) {
        const text = row[col];
        const old = toInt(text);
        if (Number.isNaN(old)) continue; // unreadable cell: the validator reports it
        const mapped = idMap.get(old);
        if (mapped === undefined) {
          danglingRows.push({ file: f, row, col, value: text! });
          continue;
        }
        if (mapped === old) continue;
        next ??= [...row];
        next[col] = String(mapped);
        result.refsChanged++;
      }
      if (next) {
        rows[i] = next;
        lines++;
        for (const d of danglingRows) if (d.row === row) d.row = next;
      }
    }
    if (lines > 0) result.linesChanged[f] = lines;
  }

  for (const f of DATA_FILES) {
    if (!model.meta[f].sorted || isInOrder(f, model.rows[f])) continue;
    const sorted = sortRows(f, model.rows[f]);
    if (sorted.some((row, i) => row !== model.rows[f][i])) {
      model.rows[f] = sorted;
      result.filesReordered.push(f);
    }
  }

  result.dangling = danglingRows.map((d) => ({
    file: d.file, line: model.rows[d.file].indexOf(d.row) + 1, col: d.col, value: d.value,
  }));
  result.changed = idsChange || orderChange || result.refsChanged > 0 || result.filesReordered.length > 0;
  if (result.changed) {
    // Ids are compact again; new objects continue after them (and after any stray number still mentioned).
    let next = order.length;
    for (const d of danglingRows) next = Math.max(next, toInt(d.value) + 1);
    model.nextId = next;
    touch(model);
  }
  return result;
}
