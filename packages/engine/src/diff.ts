/**
 * What changed between two models (CLAUDE.md §6 `diff(a, b)`).
 *
 * Adding one cup renumbers thousands of lines, so comparing files line by line
 * mostly shows noise. `diff` compares by object PATH instead: every id cell is
 * written as the path of the object it points at, which is the same before and
 * after renumbering. What is left is what really changed.
 *
 * `diffFiles` is the plain line-by-line count, for "how many lines will this write".
 */
import { canonicalOrder, nodePath, type CompdataFiles, type Model } from './model.ts';
import { DATA_FILES, FILES, refColumns, type DataFile, type FileName } from './schema.ts';
import { toInt } from './util.ts';

export interface LineDiff {
  /** Lines only in the second version, in its order. */
  added: string[];
  /** Lines only in the first version, in its order. */
  removed: string[];
}

function countLines(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const l of lines) counts.set(l, (counts.get(l) ?? 0) + 1);
  return counts;
}

/** Lines of `from` that `other` does not have (counting repeats). */
function minus(from: readonly string[], other: readonly string[]): string[] {
  const budget = countLines(other);
  const out: string[] = [];
  for (const l of from) {
    const left = budget.get(l) ?? 0;
    if (left > 0) budget.set(l, left - 1);
    else out.push(l);
  }
  return out;
}

export function diffLines(before: readonly string[], after: readonly string[]): LineDiff {
  return { added: minus(after, before), removed: minus(before, after) };
}

function fileLines(text: string | undefined): string[] {
  if (text === undefined || text === '') return [];
  const lines = text.split(/\r\n|\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Line-level difference per file. A renumbered line counts as one removed and one added. */
export function diffFiles(before: CompdataFiles, after: CompdataFiles): Record<FileName, LineDiff> {
  const out = {} as Record<FileName, LineDiff>;
  for (const f of FILES) out[f] = diffLines(fileLines(before[f]), fileLines(after[f]));
  return out;
}

/** id -> path for every object in the model. */
export function pathIndex(model: Model): Map<number, string> {
  const out = new Map<number, string>();
  for (const id of canonicalOrder(model).order) out.set(id, nodePath(model, id));
  return out;
}

/**
 * The rows of a data file with every id cell replaced by `@<path>` (the root is `@`).
 * An id that matches no object is written `#<id>`. Two models that differ only by
 * renumbering give the same path rows.
 */
export function pathRows(model: Model, file: DataFile, paths: Map<number, string> = pathIndex(model)): string[] {
  return model.rows[file].map((row) => {
    const cols = refColumns(file, row);
    if (cols.length === 0) return row.join(',');
    const cells = [...row];
    for (const c of cols) {
      const id = toInt(row[c]);
      if (Number.isNaN(id)) continue;
      const p = paths.get(id);
      cells[c] = p === undefined ? `#${id}` : `@${p}`;
    }
    return cells.join(',');
  });
}

export interface NodeChange {
  path: string;
  before: { level: number; long: string; extra: string[] };
  after: { level: number; long: string; extra: string[] };
}

export interface ModelDiff {
  /** True when nothing differs apart from ids. */
  identical: boolean;
  /** Paths of objects only in the second model, in tree order. */
  nodesAdded: string[];
  /** Paths of objects only in the first model, in tree order. */
  nodesRemoved: string[];
  /** Objects at the same path whose level, long name or extra columns differ. */
  nodesChanged: NodeChange[];
  /** Objects in both models whose position among their siblings changed. */
  nodesMoved: string[];
  /** Objects in both models whose id differs (the effect of renumbering). */
  renumbered: number;
  /** Rows added and removed per data file, in path form. */
  rows: Record<DataFile, LineDiff>;
  /** Per file: objects whose rows are the same set but in a different order (matters for repeated keys). */
  reordered: Partial<Record<DataFile, string[]>>;
}

function ownerOf(pathRow: string): string {
  const comma = pathRow.indexOf(',');
  return comma === -1 ? pathRow : pathRow.slice(0, comma);
}

function byOwner(rows: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const owner = ownerOf(r);
    const bucket = out.get(owner);
    if (bucket) bucket.push(r);
    else out.set(owner, [r]);
  }
  return out;
}

export function diff(before: Model, after: Model): ModelDiff {
  const pathsA = pathIndex(before);
  const pathsB = pathIndex(after);
  const idByPathA = new Map([...pathsA].map(([id, p]) => [p, id]));
  const idByPathB = new Map([...pathsB].map(([id, p]) => [p, id]));

  const result: ModelDiff = {
    identical: false,
    nodesAdded: [...pathsB.values()].filter((p) => !idByPathA.has(p)),
    nodesRemoved: [...pathsA.values()].filter((p) => !idByPathB.has(p)),
    nodesChanged: [],
    nodesMoved: [],
    renumbered: 0,
    rows: {} as Record<DataFile, LineDiff>,
    reordered: {},
  };

  for (const [path, idA] of idByPathA) {
    const idB = idByPathB.get(path);
    if (idB === undefined) continue;
    if (idA !== idB) result.renumbered++;
    const a = before.nodes.get(idA)!;
    const b = after.nodes.get(idB)!;
    if (a.level !== b.level || a.long !== b.long || a.extra.join(',') !== b.extra.join(',')) {
      result.nodesChanged.push({
        path,
        before: { level: a.level, long: a.long, extra: [...a.extra] },
        after: { level: b.level, long: b.long, extra: [...b.extra] },
      });
    }
    // Same children on both sides but in another order: report the parent's children that moved.
    const kidsA = a.children.map((c) => pathsA.get(c)!).filter((p) => idByPathB.has(p));
    const kidsB = b.children.map((c) => pathsB.get(c)!).filter((p) => idByPathA.has(p));
    if (kidsA.join('\n') !== kidsB.join('\n')) {
      for (const [i, p] of kidsB.entries()) if (kidsA[i] !== p) result.nodesMoved.push(p);
    }
  }

  let rowsDiffer = false;
  for (const f of DATA_FILES) {
    const rowsA = pathRows(before, f, pathsA);
    const rowsB = pathRows(after, f, pathsB);
    const d = diffLines(rowsA, rowsB);
    result.rows[f] = d;
    if (d.added.length > 0 || d.removed.length > 0) rowsDiffer = true;
    if (f === 'activeteams') {
      if (d.added.length === 0 && d.removed.length === 0 && rowsA.join('\n') !== rowsB.join('\n')) result.reordered[f] = ['(whole file)'];
      continue;
    }
    const ownersA = byOwner(rowsA);
    const moved: string[] = [];
    for (const [owner, listB] of byOwner(rowsB)) {
      const listA = ownersA.get(owner);
      if (!listA || listA.length !== listB.length || listA.join('\n') === listB.join('\n')) continue;
      if (diffLines(listA, listB).added.length === 0) moved.push(owner.startsWith('@') ? owner.slice(1) : owner);
    }
    if (moved.length > 0) result.reordered[f] = moved;
  }

  result.identical =
    !rowsDiffer &&
    result.nodesAdded.length === 0 &&
    result.nodesRemoved.length === 0 &&
    result.nodesChanged.length === 0 &&
    result.nodesMoved.length === 0 &&
    Object.keys(result.reordered).length === 0;
  return result;
}
