/**
 * The compdata model: the compobj tree plus the raw rows of the other ten files.
 *
 * Ported from reference/compdata.js. Rows stay as the exact strings that were
 * read, in the order they were read, so unknown columns and unknown keys survive
 * and an untouched model serializes back to the same bytes (CLAUDE.md §0.3, §6).
 */
import { DATA_FILES, FILES, LEVEL, orderKey, refColumns, type DataFile, type FileName } from './schema.ts';
import { DEFAULT_TEXT_META, joinLines, splitLines, type TextMeta } from './text.ts';
import { groupByInt, toInt } from './util.ts';

/** One line of a data file, split on commas. Never changed in place: an edit replaces the row. */
export type Row = readonly string[];

/** File name (without .txt) -> file text. */
export type CompdataFiles = Partial<Record<FileName, string>>;

export interface FileMeta extends TextMeta {
  /** The file was not supplied. It is written on export only if rows were added to it. */
  missing: boolean;
  /**
   * Rows were in stock order when loaded (see `orderKey`). The engine keeps a file
   * that way after edits. A file that arrived out of order is left in its own order.
   */
  sorted: boolean;
}

export interface CompNode {
  id: number;
  level: number;
  short: string;
  /** A blank long name is a single space in the files (CLAUDE.md §4.1). Kept as is. */
  long: string;
  parent: number;
  /** Child ids in file order. */
  children: number[];
  /** Columns after the fifth, if a file ever has them. */
  extra: string[];
  /**
   * The original cells, kept only when they would not re-serialize identically
   * (odd spacing, a short row, a non-numeric id). Dropped as soon as the node changes.
   */
  raw?: readonly string[];
}

export interface Indexes {
  settings: Map<number, Row[]>;
  standings: Map<number, Row[]>;
  advFrom: Map<number, Row[]>;
  advTo: Map<number, Row[]>;
  schedule: Map<number, Row[]>;
  /** tasks by competition (column 0) */
  tasks: Map<number, Row[]>;
  /** tasks by target (column 3) */
  tasksTarget: Map<number, Row[]>;
  objectives: Map<number, Row[]>;
  initteams: Map<number, Row[]>;
  weather: Map<number, Row[]>;
  compids: Set<number>;
  /** asset id -> competition id (tasks refer to leagues by asset id) */
  assetToComp: Map<number, number>;
}

export interface Model {
  meta: Record<FileName, FileMeta>;
  /** Lookup by id. If a broken file repeats an id, the first row wins. */
  nodes: Map<number, CompNode>;
  /** Every compobj row in file order, including duplicates and unreadable rows. */
  nodeList: CompNode[];
  rootId: number;
  rows: Record<DataFile, Row[]>;
  /**
   * The id the next new object gets. Higher than every id in use AND every id that
   * any row mentions, so a new object can never land on the number a stale
   * reference happens to hold.
   */
  nextId: number;
  /** Lookup tables, built on first use. Call `touch` after changing rows or nodes. */
  _idx: Indexes | null;
}

// ---------------------------------------------------------------------------
// row order
// ---------------------------------------------------------------------------

export function compareOrderKeys(a: readonly number[], b: readonly number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/** True when the rows are in stock order. A row with an unreadable key makes the file "not in order". */
export function isInOrder(file: DataFile, rows: readonly Row[]): boolean {
  let prev: readonly number[] | null = null;
  for (const row of rows) {
    const key = orderKey(file, row);
    if (key === null) return true;
    if (key.some((k) => Number.isNaN(k))) return false;
    if (prev !== null && compareOrderKeys(prev, key) > 0) return false;
    prev = key;
  }
  return true;
}

/** Stable sort into stock order. Rows with equal keys keep their relative order. */
export function sortRows(file: DataFile, rows: readonly Row[]): Row[] {
  const keyed = rows.map((row, i) => ({
    row,
    i,
    key: (orderKey(file, row) ?? []).map((k) => (Number.isNaN(k) ? Infinity : k)),
  }));
  keyed.sort((a, b) => compareOrderKeys(a.key, b.key) || a.i - b.i);
  return keyed.map((k) => k.row);
}

// ---------------------------------------------------------------------------
// parse / serialize
// ---------------------------------------------------------------------------

function canonicalCells(n: CompNode): string[] {
  return [String(n.id), String(n.level), n.short, n.long, String(n.parent), ...n.extra];
}

/** The line of an object in compobj.txt, cell by cell, as it is written. */
export function nodeCells(n: CompNode): readonly string[] {
  return n.raw ?? canonicalCells(n);
}

function parseNode(cells: string[]): CompNode {
  const node: CompNode = {
    id: toInt(cells[0]),
    level: toInt(cells[1]),
    short: cells[2] ?? '',
    long: cells[3] ?? '',
    parent: toInt(cells[4]),
    children: [],
    extra: cells.slice(5),
  };
  const canonical = canonicalCells(node);
  if (canonical.length !== cells.length || canonical.some((c, i) => c !== cells[i])) node.raw = cells;
  return node;
}

/** True for the row that owns its id (not a repeated id, not an unreadable row). */
export function isLiveNode(model: Model, node: CompNode): boolean {
  return model.nodes.get(node.id) === node;
}

function findRoot(model: Model): number {
  const live = model.nodeList.filter((n) => isLiveNode(model, n));
  const root =
    live.find((n) => n.level === LEVEL.ROOT) ??
    live.find((n) => !model.nodes.has(n.parent)) ??
    live[0];
  return root ? root.id : -1;
}

/** Build `children` from `parent`, in file order. Only for a freshly parsed model. */
function linkChildren(model: Model): void {
  for (const n of model.nodes.values()) n.children = [];
  for (const n of model.nodeList) {
    if (!isLiveNode(model, n)) continue;
    const p = model.nodes.get(n.parent);
    if (p && p !== n) p.children.push(n.id);
  }
}

export function parse(files: CompdataFiles): Model {
  const meta = {} as Record<FileName, FileMeta>;
  const rows = {} as Record<DataFile, Row[]>;
  let compobjLines: string[] = [];

  for (const f of FILES) {
    const text = files[f];
    if (text == null) {
      meta[f] = { ...DEFAULT_TEXT_META, missing: true, sorted: true };
      if (f !== 'compobj') rows[f] = [];
      continue;
    }
    const { lines, meta: textMeta } = splitLines(text);
    if (f === 'compobj') {
      compobjLines = lines;
      meta[f] = { ...textMeta, missing: false, sorted: true };
    } else {
      const parsed = lines.map((l) => l.split(','));
      rows[f] = parsed;
      meta[f] = { ...textMeta, missing: false, sorted: isInOrder(f, parsed) };
    }
  }

  const model: Model = { meta, nodes: new Map(), nodeList: [], rootId: -1, rows, nextId: 0, _idx: null };
  for (const line of compobjLines) {
    const node = parseNode(line.split(','));
    model.nodeList.push(node);
    if (!Number.isNaN(node.id) && !model.nodes.has(node.id)) model.nodes.set(node.id, node);
  }
  linkChildren(model);
  model.rootId = findRoot(model);
  model.nextId = highestIdInUse(model) + 1;
  return model;
}

/** The highest id any object has or any row mentions (-1 when there is none). */
export function highestIdInUse(model: Model): number {
  let max = -1;
  for (const id of model.nodes.keys()) if (id > max) max = id;
  for (const f of DATA_FILES) {
    for (const row of model.rows[f]) {
      for (const c of refColumns(f, row)) {
        const id = toInt(row[c]);
        if (id > max) max = id;
      }
    }
  }
  return max;
}

/**
 * Write the model back to text, exactly as it stands. No renumbering happens here:
 * an untouched model gives back the bytes it was parsed from. Use `renumber` (or
 * `prepareExport`) first when the tree has changed.
 */
export function serialize(model: Model): CompdataFiles {
  const out: CompdataFiles = {};
  for (const f of FILES) {
    const meta = model.meta[f];
    const lines =
      f === 'compobj'
        ? model.nodeList.map((n) => nodeCells(n).join(','))
        : model.rows[f].map((r) => r.join(','));
    if (meta.missing && lines.length === 0) continue;
    out[f] = joinLines(lines, meta);
  }
  return out;
}

/** An independent copy. Rows are shared, which is safe because rows are never changed in place. */
export function cloneModel(model: Model): Model {
  const nodeList = model.nodeList.map((n) => ({ ...n, children: [...n.children], extra: [...n.extra] }));
  const nodes = new Map<number, CompNode>();
  model.nodeList.forEach((n, i) => {
    if (isLiveNode(model, n)) nodes.set(n.id, nodeList[i]!);
  });
  const rows = {} as Record<DataFile, Row[]>;
  for (const f of DATA_FILES) rows[f] = [...model.rows[f]];
  const meta = {} as Record<FileName, FileMeta>;
  for (const f of FILES) meta[f] = { ...model.meta[f] };
  return { meta, nodes, nodeList, rootId: model.rootId, rows, nextId: model.nextId, _idx: null };
}

/** Forget the lookup tables. Every function that changes rows or nodes calls this. */
export function touch(model: Model): void {
  model._idx = null;
}

// ---------------------------------------------------------------------------
// lookups
// ---------------------------------------------------------------------------

export function indexes(model: Model): Indexes {
  if (model._idx) return model._idx;
  const r = model.rows;
  const idx: Indexes = {
    settings: groupByInt(r.settings, 0),
    standings: groupByInt(r.standings, 0),
    advFrom: groupByInt(r.advancement, 0),
    advTo: groupByInt(r.advancement, 2),
    schedule: groupByInt(r.schedule, 0),
    tasks: groupByInt(r.tasks, 0),
    tasksTarget: groupByInt(r.tasks, 3),
    objectives: groupByInt(r.objectives, 0),
    initteams: groupByInt(r.initteams, 0),
    weather: groupByInt(r.weather, 0),
    compids: new Set(r.compids.map((row) => toInt(row[0])).filter((n) => !Number.isNaN(n))),
    assetToComp: new Map(),
  };
  for (const row of r.settings) {
    if (row[1] !== 'asset_id') continue;
    const node = model.nodes.get(toInt(row[0]));
    const asset = toInt(row[2]);
    if (!node || Number.isNaN(asset)) continue;
    if (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL) continue;
    if (!idx.assetToComp.has(asset)) idx.assetToComp.set(asset, node.id);
  }
  model._idx = idx;
  return idx;
}

/** First value of a setting on this object itself (no inheritance), or undefined. */
export function setting(model: Model, id: number, key: string): string | undefined {
  const row = indexes(model).settings.get(id)?.find((r) => r[1] === key);
  return row ? (row[2] ?? '') : undefined;
}

/** Every value of a repeated setting on this object, in file order. */
export function settingsAll(model: Model, id: number, key: string): string[] {
  return (indexes(model).settings.get(id) ?? []).filter((r) => r[1] === key).map((r) => r[2] ?? '');
}

/** The competition (level 3) or pre-season tournament (level 6) this object belongs to. */
export function compOf(model: Model, id: number): CompNode | undefined {
  let n = model.nodes.get(id);
  for (let guard = 0; n && guard < 64; guard++) {
    if (n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL) return n;
    const p = model.nodes.get(n.parent);
    if (p === n) return undefined;
    n = p;
  }
  return undefined;
}

/** How many teams a group holds: its row count in standings.txt (CLAUDE.md §4.3). */
export function slotCount(model: Model, groupId: number): number {
  return indexes(model).standings.get(groupId)?.length ?? 0;
}

/** The object and everything under it, parents before children. */
export function subtreeIds(model: Model, id: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const stack = [id];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    const n = model.nodes.get(cur);
    if (!n || seen.has(cur)) continue;
    seen.add(cur);
    out.push(cur);
    for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]!);
  }
  return out;
}

/**
 * Depth-first order of the whole tree: parent before children, children in order.
 * This is the order the stock compobj.txt is in, and the order ids are handed out in.
 *
 * `detached` lists objects that cannot be reached from the root (a missing parent
 * or a parent loop in a damaged file). They are placed after the tree so nothing is ever dropped.
 */
export function canonicalOrder(model: Model): { order: number[]; detached: number[] } {
  const order: number[] = [];
  const seen = new Set<number>();
  const walk = (start: number): void => {
    for (const id of subtreeIds(model, start)) {
      if (seen.has(id)) continue;
      seen.add(id);
      order.push(id);
    }
  };
  if (model.nodes.has(model.rootId)) walk(model.rootId);
  const reachable = order.length;
  // Tops of detached branches first, so a parent still comes before its children.
  for (const n of model.nodeList) {
    if (isLiveNode(model, n) && !seen.has(n.id) && (!model.nodes.has(n.parent) || n.parent === n.id)) walk(n.id);
  }
  // Whatever is left sits in a parent loop.
  for (const n of model.nodeList) {
    if (isLiveNode(model, n) && !seen.has(n.id)) walk(n.id);
  }
  return { order, detached: order.slice(reachable) };
}

/** Ids reachable from the root in depth-first order. */
export function dfsOrder(model: Model): number[] {
  return model.nodes.has(model.rootId) ? subtreeIds(model, model.rootId) : [];
}

/** Short readable name for messages: `C14/S1/G1`, or just the short name above competition level. */
export function nodeLabel(model: Model, id: number): string {
  const n = model.nodes.get(id);
  if (!n) return `#${id}`;
  const parts = [n.short];
  let cur = n;
  for (let guard = 0; guard < 64; guard++) {
    if (cur.level === LEVEL.COMP || cur.level === LEVEL.SPECIAL) break;
    const p = model.nodes.get(cur.parent);
    if (!p || p === cur || p.level < LEVEL.COMP) break;
    parts.unshift(p.short);
    cur = p;
  }
  return parts.join('/');
}

function segment(model: Model, parent: CompNode, node: CompNode): string {
  let earlier = 0;
  for (const c of parent.children) {
    if (c === node.id) break;
    if (model.nodes.get(c)?.short === node.short) earlier++;
  }
  return earlier === 0 ? node.short : `${node.short}~${earlier + 1}`;
}

/**
 * Stable address of an object: short names from below the root, e.g. `UEFA/ENGL/C13/S1/G1`.
 * The root is the empty path. Unlike ids, a path does not change when the tree is renumbered,
 * so it is what the diff and the project file use to say "this object".
 * (Sibling short names are unique in stock; a repeat gets `~2`, `~3`.)
 */
export function nodePath(model: Model, id: number): string {
  let cur = model.nodes.get(id);
  if (!cur) return `#${id}`;
  const segs: string[] = [];
  const seen = new Set<number>();
  while (cur && cur.id !== model.rootId) {
    if (seen.has(cur.id)) {
      segs.unshift('#loop');
      break;
    }
    seen.add(cur.id);
    const p: CompNode | undefined = model.nodes.get(cur.parent);
    segs.unshift(p && p !== cur ? segment(model, p, cur) : `#${cur.id}:${cur.short}`);
    cur = p === cur ? undefined : p;
  }
  return segs.join('/');
}

/** Path -> id, or undefined when nothing is there. `''` is the root. */
export function resolvePath(model: Model, path: string): number | undefined {
  let cur = model.nodes.get(model.rootId);
  if (!cur) return undefined;
  for (const seg of path.split('/').filter((s) => s !== '')) {
    const m = /^(.*?)(?:~(\d+))?$/.exec(seg);
    const short = m?.[1] ?? seg;
    let skip = m?.[2] ? Number(m[2]) - 1 : 0;
    let next: CompNode | undefined;
    for (const c of cur.children) {
      const child = model.nodes.get(c);
      if (child?.short !== short) continue;
      if (skip === 0) {
        next = child;
        break;
      }
      skip--;
    }
    if (!next) return undefined;
    cur = next;
  }
  return cur.id;
}
