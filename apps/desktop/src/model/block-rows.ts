/**
 * The rows each block of a board writes, for the Builder's inspector (CLAUDE.md section 7.5;
 * SMART.md section 6, Samer's paper: "Each block's inspector shows exactly these keys, with
 * the stock value it was cloned from").
 *
 * Whose every line of the built competition is, and where a row like it is in the loaded
 * files, is the engine's word (`boardRows`, `stockFinder`). This puts line numbers and names
 * on it and sorts it for reading: block by block, file by file, and inside a file by the
 * stock competition the rows are in.
 */
import {
  boardRows, isEntryBlock, isStageBlock, leagueExit, planBoard, resolvePath, stockFinder, subtreeIds,
  type BlockId, type BlocksOptions, type BoardLine, type ExitKind, type FileName, type StockLike,
} from '@compforge/engine';
import { competitionHref } from '../router.ts';
import { FILE_WHY } from './compdata.ts';
import { cached, type Ctx } from './context.ts';
import { compName } from './names.ts';

export interface RowLineVM {
  file: FileName;
  /** Its line number in the file as an export writes it, from 1. */
  line: number;
  text: string;
  /** Another block the line names: the block its club goes to, the round a draw is made into, the exit a place stands for, the pot an entry fills. */
  also: BlockId | null;
}

/** Where rows like these are in the loaded files. */
export interface RowSourceVM {
  /**
   * `same`: the same row but for the ids. `like`: a row like it with another value, so the
   * value here is the board's own. `none`: no stage, group or competition of the files has such a row.
   */
  kind: 'same' | 'like' | 'none';
  /** The competition it is in: its name, and the address of its Compdata view. Empty for `none`. */
  name: string;
  href: string;
  /** `like`: the row as it is written there. */
  row: string;
  /** Set when the row hangs on another kind of stage, or of group, there (a league table's stage where this is a group stage). */
  otherKind: 'stage' | 'group' | null;
}

export interface RowGroupVM {
  source: RowSourceVM;
  lines: RowLineVM[];
}

export interface RowFileVM {
  file: FileName;
  /** What the file is, in a few words: "rules", "who goes where". */
  why: string;
  count: number;
  /** Its lines by where they are in the loaded files, in the order each source first comes up. */
  groups: RowGroupVM[];
}

export interface BlockRowsVM {
  /** How many lines it writes. */
  count: number;
  files: RowFileVM[];
  /** Lines that other blocks write and that name this one, by the block that writes them. */
  about: { by: BlockId; lines: RowLineVM[] }[];
  aboutCount: number;
}

export type BoardRowsVM =
  /** The board is not built: it is not finished, or the project could not build it. */
  | { state: 'unbuilt' }
  /** The competition is no longer as the board builds it (it was simplified since). `why` is the engine's sentence. */
  | { state: 'changed'; why: string }
  | {
    state: 'listed';
    /** Every line of the competition: the blocks' and its own. */
    total: number;
    /** The same, file by file, in file order. */
    files: { file: FileName; lines: number }[];
    /** The lines that are no block's: its object, its asset id and kind, last season's places, its line in compids.txt. */
    competition: BlockRowsVM;
    blocks: ReadonlyMap<BlockId, BlockRowsVM>;
  };

const NO_SOURCE: RowSourceVM = { kind: 'none', name: '', href: '', row: '', otherKind: null };
const EMPTY: BlockRowsVM = { count: 0, files: [], about: [], aboutCount: 0 };

/** The rows of a block that was not on the board when the competition was built: none. */
export function rowsOfBlock(rows: BoardRowsVM, id: BlockId): BlockRowsVM {
  return rows.state === 'listed' ? rows.blocks.get(id) ?? EMPTY : EMPTY;
}

/**
 * The finder of the loaded files for one kind of board. The project's own competitions are
 * left out of it (`own`: their paths), so what is named as the source of a row is a
 * competition of the files and never one that was built here.
 */
function finderOf(ctx: Ctx, compType: BlocksOptions['compType'], own: readonly string[]): (line: BoardLine) => StockLike | null {
  return cached(ctx, `block-rows:finder:${compType}:${own.join('|')}`, () => {
    const skip = new Set<number>();
    for (const path of own) {
      const id = resolvePath(ctx.model, path);
      if (id !== undefined) for (const inside of subtreeIds(ctx.model, id)) skip.add(inside);
    }
    return stockFinder(ctx.model, { compType, skip });
  });
}

export interface BoardRowsOptions {
  /** Every competition the project built, by its path. None of them is named as the source of a row. */
  own?: readonly string[];
  /** The project has simplified the competition (SMART.md section 2): it has fewer stages or pots than its board. */
  simplified?: boolean;
}

/** The lines of the competition at `path`, which was built from the board `o`, block by block. */
export function boardRowsView(ctx: Ctx, o: BlocksOptions | null, path: string | null, options: BoardRowsOptions = {}): BoardRowsVM {
  const own = options.own ?? [];
  if (o === null || path === null) return { state: 'unbuilt' };
  const comp = resolvePath(ctx.model, path);
  if (comp === undefined) return { state: 'unbuilt' };
  if (options.simplified === true) {
    return { state: 'changed', why: 'the competition was simplified, so it is not as the board builds it any more. Undo the simplification to list them again' };
  }
  let lines: BoardLine[];
  try {
    lines = boardRows(ctx.model, comp, o);
  } catch (e) {
    return { state: 'changed', why: (e instanceof Error ? e.message : String(e)).replace(/^boardRows: /, '') };
  }
  const find = finderOf(ctx, o.compType, own.includes(path) ? own : [...own, path]);

  const sourceOf = (line: BoardLine): { key: string; source: RowSourceVM } => {
    const like = find(line);
    if (like === null) return { key: 'none', source: NO_SOURCE };
    const otherKind = like.sameKind ? null : line.on.startsWith('S') ? 'stage' : line.on.startsWith('G') ? 'group' : null;
    const node = ctx.model.nodes.get(resolvePath(ctx.model, like.competition) ?? -1);
    const name = node ? compName(ctx, node) : like.competition;
    const href = competitionHref(like.competition, 'data');
    if (like.same) return { key: `=|${like.competition}|${otherKind ?? ''}`, source: { kind: 'same', name, href, row: '', otherKind } };
    const row = like.cells.join(',');
    return { key: `~|${like.competition}|${otherKind ?? ''}|${row}`, source: { kind: 'like', name, href, row, otherKind } };
  };
  const lineOf = (l: BoardLine): RowLineVM => ({ file: l.file, line: l.index + 1, text: l.cells.join(','), also: l.also });

  // --- every block's own lines, file by file ---
  const mine = new Map<BlockId | null, BoardLine[]>();
  for (const line of lines) {
    const list = mine.get(line.block);
    if (list) list.push(line);
    else mine.set(line.block, [line]);
  }
  const filesOf = (list: readonly BoardLine[]): RowFileVM[] => {
    const files = new Map<FileName, { groups: Map<string, RowGroupVM>; count: number }>();
    for (const line of list) {
      let file = files.get(line.file);
      if (!file) files.set(line.file, (file = { groups: new Map(), count: 0 }));
      file.count++;
      const { key, source } = sourceOf(line);
      const group = file.groups.get(key);
      if (group) group.lines.push(lineOf(line));
      else file.groups.set(key, { source, lines: [lineOf(line)] });
    }
    return [...files].map(([file, { groups, count }]) => ({ file, why: FILE_WHY[file] ?? '', count, groups: [...groups.values()] }));
  };

  // --- the lines other blocks write about a block ---
  const about = new Map<BlockId, Map<BlockId, RowLineVM[]>>();
  const tell = (whom: BlockId, by: BlockId, line: BoardLine): void => {
    let writers = about.get(whom);
    if (!writers) about.set(whom, (writers = new Map()));
    const list = writers.get(by);
    if (list) list.push(lineOf(line));
    else writers.set(by, [lineOf(line)]);
  };
  for (const line of lines) if (line.also !== null && line.block !== null) tell(line.also, line.block, line);
  // The league above or below is written once, for the first exit that names it: it is said for every other exit that names it too.
  const plan = planBoard(o);
  for (const up of [true, false]) {
    const first = leagueExit(plan, up);
    if (!first) continue;
    const key = up ? 'info_league_promo' : 'info_league_releg';
    const row = lines.find((l) => l.file === 'settings' && l.block === first.id && l.cells[1] === key);
    if (!row) continue;
    const kinds: readonly ExitKind[] = up ? ['promotion', 'promotionPlayoff'] : ['relegation', 'relegationPlayoff'];
    // An exit with several wires is in the plan once for each of them.
    const told = new Set<BlockId>([first.id]);
    for (const { exit } of [...plan.exits.values()].flat()) {
      if (told.has(exit.id) || !kinds.includes(exit.exit) || exit.league !== first.league) continue;
      told.add(exit.id);
      tell(exit.id, first.id, row);
    }
  }

  const view = (id: BlockId | null): BlockRowsVM => {
    const list = mine.get(id) ?? [];
    const said = id === null ? [] : [...(about.get(id) ?? [])].map(([by, said]) => ({ by, lines: said }));
    return { count: list.length, files: filesOf(list), about: said, aboutCount: said.reduce((n, a) => n + a.lines.length, 0) };
  };
  const blocks = new Map<BlockId, BlockRowsVM>();
  for (const b of o.blocks) blocks.set(b.id, view(b.id));

  const perFile = new Map<FileName, number>();
  for (const line of lines) perFile.set(line.file, (perFile.get(line.file) ?? 0) + 1);
  return { state: 'listed', total: lines.length, files: [...perFile].map(([file, n]) => ({ file, lines: n })), competition: view(null), blocks };
}

/** The blocks of a board in the order its rows are listed: the stages in stage order, each after the entries that fill it and before the exits it leads to. */
export function rowOrder(o: BlocksOptions): BlockId[] {
  const out: BlockId[] = [];
  const seen = new Set<BlockId>();
  const take = (id: BlockId): void => {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  const byId = new Map(o.blocks.map((b) => [b.id, b]));
  for (const stage of o.blocks.filter(isStageBlock)) {
    for (const w of o.wires) {
      const from = byId.get(w.from);
      if (w.to === stage.id && from !== undefined && isEntryBlock(from)) take(w.from);
    }
    take(stage.id);
    for (const w of o.wires) if (w.from === stage.id && byId.get(w.to)?.type === 'exit') take(w.to);
  }
  for (const b of o.blocks) take(b.id);
  return out;
}
