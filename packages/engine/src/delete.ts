/**
 * Taking a competition out of the files, or putting a new one in its place.
 *
 * Samer, 9 Dec 2026: "make it so we can delete pre existing comps and rebuild them with other
 * stuff, or just delete them". Asked the same day, he decided (CLAUDE.md §12):
 * - the rows of other competitions that name a deleted competition go with it. They are listed
 *   first, and where one leaves a place empty the validator holds the export;
 * - a league's competition may be deleted while its clubs stay in its league in the database,
 *   so rows that name the league by its id stay;
 * - a competition that takes a deleted one's place has its asset id, and so its address;
 * - it takes over the deleted one's last season (initteams), which is the app's to do.
 *
 * How the rows are found, put into words and pointed at the new competition is Claude's.
 * `removeNode` (edit.ts) is the deletion itself; this file says beforehand what goes with it,
 * and builds a new competition in the place of an old one.
 */
import { removeNode, type RemoveResult } from './edit.ts';
import { compOf, nodePath, resolvePath, setting, subtreeIds, touch, type Model, type Row } from './model.ts';
import { DATA_FILES, LEVEL, levelName, refColumns, TASK_COL, TASKS, type DataFile, type FileName } from './schema.ts';
import { addCompetition, type CompetitionSpec } from './templates/index.ts';
import { plural, toInt } from './util.ts';

/**
 * A row of a data file with every compobj id in it written as the path of its object: how a
 * project names a row, since paths do not move when the files are renumbered (CLAUDE.md §6).
 */
export interface PathRow {
  file: DataFile;
  cells: string[];
}

/** The row with its id cells written as paths. An id that names no object stays as it is. */
export function pathRow(model: Model, file: DataFile, row: Row): PathRow {
  const cells = [...row];
  for (const c of refColumns(file, row)) {
    const id = toInt(row[c]);
    if (model.nodes.has(id)) cells[c] = nodePath(model, id);
  }
  return { file, cells };
}

/** The same row, cell for cell. */
export function samePathRow(a: PathRow, b: PathRow): boolean {
  return a.file === b.file && a.cells.length === b.cells.length && a.cells.every((cell, i) => cell === b.cells[i]);
}

/** One line of text for a path row, as the project file and the screens show it. */
export function pathRowText(row: PathRow): string {
  return `${row.file}.txt: ${row.cells.join(',')}`;
}

/**
 * How a row of another competition is tied to the one that goes:
 * - `table`: a fill task takes the first places of its final table (`FillFromCompTable` and its two kin);
 * - `forcecomp`: a league names it as a play-off that has to be played (`schedule_forcecomp`);
 * - `dependency`: a competition leaves out the clubs that are in it (`advance_teamcompdependency`);
 * - `dates`: a competition takes its dates from it (`schedule_use_dates_comp`);
 * - `into`: a group of another competition sends clubs into one of its groups (advancement.txt);
 * - `from`: a group of another competition takes clubs out of one of its groups (advancement.txt);
 * - `setting`, `task`: any other setting or task that names it or something in it.
 */
export type LinkKind = 'table' | 'forcecomp' | 'dependency' | 'dates' | 'into' | 'from' | 'setting' | 'task';

/** A row of another competition that names the competition, or an object of it, by compobj id. It goes with the competition. */
export interface Link {
  file: DataFile;
  /** Its line in the file as the model has it (1-based). */
  line: number;
  row: Row;
  /** The row as a project names it. */
  path: PathRow;
  kind: LinkKind;
  /** The competition the row is about: the owner of a setting or a task; for a row of advancement.txt, the competition on the other side. */
  reader: string;
  /** The object of that competition the row hangs on or fills: a group, a stage, the competition itself. */
  at: string;
  /** What it names in the competition that goes, by its address inside it: '' for the competition itself, `S3/G1` for a group. */
  names: string;
  /** The level of what it names (`LEVEL`): a competition, a stage or a group. A competition in its place can be pointed at only by an object of the same level. */
  level: number;
  /** For `table`: how many of the first places it takes. */
  places?: number;
  /** For `table` with a league to fall back on (`FillFromCompTableBackupLeague`): that league. */
  backupLeague?: number;
  /** For `table` when the fallback is the named club's own league (`FillFromCompTablePosBackupSameLeague`). */
  ownLeague?: true;
  /** For `into` and `from`: the place it is taken from (`0` is a draw) and the place it goes to. */
  position?: number;
  slot?: number;
  /** For a setting: its key. For a task: its action. */
  what: string;
}

/** A row of another competition that names the competition's asset id as a league. It stays: the league is in the database, not in compdata. */
export interface LeagueMention {
  file: DataFile;
  line: number;
  row: Row;
  /** The competition it belongs to. */
  reader: string;
  /** The setting's key, or the task's action. */
  what: string;
}

/** What taking a competition out of the files takes with it, worked out before anything is changed. */
export interface DeletionEffect {
  /** Its path. */
  competition: string;
  /** Its asset id, or null when it has none. */
  assetId: number | null;
  /** The competition and everything under it, as paths, parents before children. */
  objects: string[];
  /** Its own lines that go, file by file, compobj.txt included. */
  lines: Partial<Record<FileName, number>>;
  /** All its own lines together. */
  own: number;
  /** Rows of other competitions that name it or something in it: they go too. */
  links: Link[];
  /** Rows of other competitions that name its asset id as a league: they stay. */
  mentions: LeagueMention[];
}

/** Settings whose value is a league id (CLAUDE.md §4.2). */
const LEAGUE_KEYS: ReadonlySet<string> = new Set(['info_league_promo', 'info_league_releg', 'schedule_refcomp']);

const KIND_OF_KEY: Readonly<Record<string, LinkKind>> = {
  schedule_forcecomp: 'forcecomp',
  advance_teamcompdependency: 'dependency',
  schedule_use_dates_comp: 'dates',
};

/** The three fill tasks that take the first places of a competition's final table (CLAUDE.md §4.5), and the column that says how many. */
const TABLE_FILLS: Readonly<Record<string, { places: number; backupLeague?: number; ownLeague?: true }>> = {
  FillFromCompTable: { places: TASK_COL.p2 },
  FillFromCompTableBackupLeague: { places: TASK_COL.p3, backupLeague: TASK_COL.p2 },
  FillFromCompTablePosBackupSameLeague: { places: TASK_COL.p2, ownLeague: true },
};

/**
 * What taking the competition `comp` out of the files takes with it: its own objects and
 * lines, the rows of other competitions that name it by compobj id (they go too, as
 * `removeNode` takes them), and the rows that name its asset id as a league (they stay).
 * The model is only read.
 */
export function deletionEffect(model: Model, comp: number): DeletionEffect {
  const node = model.nodes.get(comp);
  if (!node || (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL)) throw new Error(`deletionEffect: object ${comp} is not a competition`);
  const ids = subtreeIds(model, comp);
  const dead = new Set(ids);
  const own = nodePath(model, comp);
  /** The address of an object of the competition inside it. */
  const inside = (id: number): string => (id === comp ? '' : nodePath(model, id).slice(own.length + 1));
  const readerOf = (id: number): string => {
    const c = compOf(model, id);
    return c ? nodePath(model, c.id) : nodePath(model, id);
  };
  const assetText = setting(model, comp, 'asset_id');
  const assetId = assetText === undefined ? null : toInt(assetText);

  const effect: DeletionEffect = {
    competition: own, assetId: assetId !== null && Number.isNaN(assetId) ? null : assetId,
    objects: ids.map((id) => nodePath(model, id)), lines: { compobj: ids.length }, own: ids.length, links: [], mentions: [],
  };
  for (const file of DATA_FILES) {
    model.rows[file].forEach((row, i) => {
      const cols = refColumns(file, row);
      const hit = cols.filter((c) => dead.has(toInt(row[c])));
      if (hit.length === 0) {
        if (effect.assetId !== null) mention(model, file, row, i, effect, dead, readerOf);
        return;
      }
      const owner = toInt(row[cols[0]!]);
      const isOwn = dead.has(owner) && (file !== 'advancement' || dead.has(toInt(row[2])));
      if (isOwn) {
        effect.lines[file] = (effect.lines[file] ?? 0) + 1;
        effect.own++;
        return;
      }
      effect.links.push(linkOf(model, file, row, i + 1, dead, inside, readerOf));
    });
  }
  return effect;
}

/** A row that names the competition's asset id as a league, when it is one. */
function mention(model: Model, file: DataFile, row: Row, i: number, effect: DeletionEffect, dead: ReadonlySet<number>, readerOf: (id: number) => string): void {
  const asset = String(effect.assetId);
  if (file === 'settings') {
    if (LEAGUE_KEYS.has(row[1] ?? '') && row[2] === asset && !dead.has(toInt(row[0]))) {
      effect.mentions.push({ file, line: i + 1, row, reader: readerOf(toInt(row[0])), what: row[1]! });
    }
    return;
  }
  if (file !== 'tasks') return;
  const action = row[TASK_COL.action] ?? '';
  const spec = TASKS[action];
  if (!spec || dead.has(toInt(row[TASK_COL.comp]))) return;
  if (spec.leagueParams.some((c) => row[c] === asset)) effect.mentions.push({ file, line: i + 1, row, reader: readerOf(toInt(row[TASK_COL.comp])), what: action });
}

function linkOf(
  model: Model, file: DataFile, row: Row, line: number, dead: ReadonlySet<number>, inside: (id: number) => string, readerOf: (id: number) => string,
): Link {
  const path = pathRow(model, file, row);
  const at = (id: number): string => nodePath(model, id);
  const level = (id: number): number => model.nodes.get(id)?.level ?? -1;
  if (file === 'advancement') {
    const from = toInt(row[0]);
    const to = toInt(row[2]);
    const out = dead.has(from);
    const other = out ? to : from;
    return {
      file, line, row, path, kind: out ? 'from' : 'into', reader: readerOf(other), at: at(other), names: inside(out ? from : to), level: level(out ? from : to),
      position: toInt(row[1]), slot: toInt(row[3]), what: 'advancement',
    };
  }
  const owner = toInt(row[0]);
  const named = refColumns(file, row).slice(1).map((c) => toInt(row[c])).find((id) => dead.has(id)) ?? owner;
  if (file === 'settings') {
    const key = row[1] ?? '';
    return { file, line, row, path, kind: KIND_OF_KEY[key] ?? 'setting', reader: readerOf(owner), at: at(owner), names: inside(named), level: level(named), what: key };
  }
  // tasks.txt: the competition the task is of, the group it fills, and the competition (or group) a parameter names.
  const action = row[TASK_COL.action] ?? '';
  const target = toInt(row[TASK_COL.target]);
  const fill = TABLE_FILLS[action];
  const link: Link = {
    file, line, row, path, kind: fill ? 'table' : 'task', reader: readerOf(owner), at: model.nodes.has(target) ? at(target) : at(owner),
    names: inside(named), level: level(named), what: action,
  };
  if (fill) {
    link.places = toInt(row[fill.places]);
    if (fill.backupLeague !== undefined) link.backupLeague = toInt(row[fill.backupLeague]);
    if (fill.ownLeague) link.ownLeague = true;
  }
  return link;
}

// ---------------------------------------------------------------------------
// a new competition in the place of an old one
// ---------------------------------------------------------------------------

export interface ReplaceOptions {
  /**
   * Rows of other competitions that name the old competition and are to name the new one, as
   * `pathRow` gives them in the model before the change. An id in them that is the old
   * competition, or an object of it, comes to name the new competition, or its object at the
   * same address. Every other row that names the old one goes, as with a deletion.
   */
  point?: readonly PathRow[];
  /** Throw when a row of `point` is not in the files, or cannot be pointed at the new one. Default true. */
  strict?: boolean;
}

export interface ReplaceResult {
  /** The new competition's id. */
  comp: number;
  /** How many objects of the old one went. */
  removed: number;
  /** Rows of `point` that now name the new competition. */
  pointed: PathRow[];
  /** Rows of `point` the new competition writes itself (the link of a play-off to its league, say): the old row went, so it is there once. */
  already: PathRow[];
  /** Rows of `point` that are not in the files. */
  missing: PathRow[];
  /** Rows of `point` the new competition has nothing for at their address: they went. */
  failed: { row: PathRow; why: string }[];
  /** Rows of other competitions that named the old one and were not pointed at the new one: they went. */
  dropped: RemoveResult['collateral'];
}

/** A cell that stands for an object of the old competition while it is taken out: `@` and its address inside it. Never a number. */
const HELD = '@';

/**
 * Take the competition `comp` out of the files and build a new one from `spec` in its place:
 * under the same parent, at the same place among its children, so the tree is in the order it
 * was. The rows of other competitions in `options.point` stay where they are in their files and
 * come to name the new competition; every other row that named the old one goes, as
 * `removeNode` takes it. Changes the model in place: clone it first to keep the original.
 */
export function replaceCompetition(model: Model, comp: number, spec: CompetitionSpec, options: ReplaceOptions = {}): ReplaceResult {
  const node = model.nodes.get(comp);
  if (!node || (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL)) throw new Error(`replaceCompetition: object ${comp} is not a competition`);
  const parent = model.nodes.get(node.parent);
  if (!parent) throw new Error(`replaceCompetition: ${node.short} has no parent`);
  const strict = options.strict ?? true;
  const oldPath = nodePath(model, comp);
  const dead = new Set(subtreeIds(model, comp));
  const wanted = [...(options.point ?? [])];
  const found = new Set<number>();

  // The rows to point at the new competition keep their place: what they name of the old one is held as its address.
  const held: { file: DataFile; row: Row; source: PathRow; levels: Map<number, number> }[] = [];
  for (const file of DATA_FILES) {
    const rows = model.rows[file];
    rows.forEach((row, i) => {
      const cols = refColumns(file, row);
      if (!cols.some((c) => dead.has(toInt(row[c])))) return;
      const isOwn = dead.has(toInt(row[cols[0]!])) && (file !== 'advancement' || dead.has(toInt(row[2])));
      if (isOwn) return;
      const source = pathRow(model, file, row);
      const at = wanted.findIndex((w, k) => !found.has(k) && samePathRow(w, source));
      if (at === -1) return;
      found.add(at);
      const cells = [...row];
      const levels = new Map<number, number>();
      for (const c of cols) {
        const id = toInt(row[c]);
        if (!dead.has(id)) continue;
        cells[c] = HELD + (id === comp ? '' : nodePath(model, id).slice(oldPath.length + 1));
        levels.set(c, model.nodes.get(id)!.level);
      }
      rows[i] = cells;
      held.push({ file, row: cells, source, levels });
    });
  }
  const missing = wanted.filter((_, k) => !found.has(k));

  const index = parent.children.indexOf(comp);
  const removed = removeNode(model, comp);
  const created = addCompetition(model, parent.id, spec, index);
  const newPath = nodePath(model, created.comp);

  const result: ReplaceResult = { comp: created.comp, removed: removed.removedIds.length, pointed: [], already: [], missing, failed: [], dropped: removed.collateral };
  for (const h of held) {
    const cells = [...h.row];
    let why: string | null = null;
    for (const [c, level] of h.levels) {
      const address = cells[c]!.slice(HELD.length);
      const id = address === '' ? created.comp : resolvePath(model, `${newPath}/${address}`);
      const there = id === undefined ? undefined : model.nodes.get(id);
      if (!there) {
        why = `the new competition has no ${address}`;
        break;
      }
      if (there.level !== level) {
        why = `${address} of the new competition is a ${levelName(there.level)}, where the old one had a ${levelName(level)}`;
        break;
      }
      cells[c] = String(there.id);
    }
    const rows = model.rows[h.file];
    const at = rows.indexOf(h.row);
    if (why !== null) {
      rows.splice(at, 1);
      result.failed.push({ row: h.source, why });
      continue;
    }
    const text = cells.join(',');
    if (rows.some((r, k) => k !== at && r[0] === cells[0] && r.join(',') === text)) {
      rows.splice(at, 1);
      result.already.push(h.source);
      continue;
    }
    rows[at] = cells;
    result.pointed.push(h.source);
  }
  touch(model);

  if (strict && (result.missing.length > 0 || result.failed.length > 0)) {
    const lines = [
      ...result.missing.map((row) => `${pathRowText(row)} is not in the files`),
      ...result.failed.map((f) => `${pathRowText(f.row)} cannot name it: ${f.why}`),
    ];
    throw new Error(`replaceCompetition: ${plural(lines.length, 'row')} of other competitions cannot be pointed at the new ${oldPath}: ${lines.join('; ')}`);
  }
  return result;
}

