/**
 * The rows each block of a board writes (CLAUDE.md §7.5; SMART.md §6, Samer's paper: "Each
 * block's inspector shows exactly these keys, with the stock value it was cloned from").
 *
 * `boardRows` reads a competition that was built from a board and says, line by line, which
 * block wrote it. Every line of the competition is one block's or the competition's own, so
 * the lists add up to the whole competition: none twice and none missing.
 *
 * Whose a line is follows the paper's table where it has one:
 *  - a stage block (a table, groups, a knockout round, a pot, a collector): its stage and its
 *    groups in compobj.txt, their settings, places, fixtures and objectives, and the advancement
 *    rows that take its clubs on ("advancement winners -> next round", "#0 advancement"). A table
 *    also has the league's statistics and the places kept for next season; a final has those
 *    places. A collector's settings are the key that names its group stage and its tie-breakers
 *    ("SETUP group with advance_pointskeep + standings_sort").
 *  - an entry: its fill tasks.
 *  - an exit: `info_league_promo` or `info_league_releg`, when it is the one that names the
 *    league. What its places mean (`info_slot_*`) is written on the table or the tie and is
 *    that block's ("League table -> info_slot_*"). So is the label a continental exit writes
 *    next to its places (`info_label_slot_acl` or `_uel`; Samer, 8 Dec 2026: "Write the
 *    label"). A continental exit has no line of its own: its clubs come into the other
 *    competition by a fill row of that competition ("Exit continental -> entry rules in the
 *    continental comp").
 *  - a pot that is drawn: also `advance_random_draw_event` on the round it is drawn into
 *    ("Draw / pots -> advance_random_draw_event").
 *  - the competition itself: its object, `asset_id`, `comp_type`, its line in compids.txt
 *    and last season's places.
 * A line that is written by one block and names another says so (`also`): the block its club
 * goes to, the round a draw is made into, the exit a place stands for.
 *
 * `stockFinder` looks a line up in the loaded files: a row of a stock object of the same
 * kind (a tie of a one-game round, the stage of a league table...) that is the same but for
 * the ids, or, where the value is the board's own (a number of games, a league, a day), a
 * row like it. A setting, an objective or a name that stock only has on another kind of stage
 * or group is found there, and said to be. It looks first in the competitions a board's rows
 * were copied from (`BOARD_ORIGINALS`), then everywhere else. So what is named as the source
 * of a row is a row that is in the files, never one that is remembered.
 */
import { compOf, indexes, isLiveNode, nodeCells, nodePath, resolvePath, setting, subtreeIds, type Model, type Row } from '../model.ts';
import { DATA_FILES, LEVEL, REF_KEYS, refColumns, TASK_COL, type FileName } from '../schema.ts';
import { toInt } from '../util.ts';
import { zoneKeys } from './common.ts';
import { continentalLabels, entryFills, leagueExit, planBoard, sourceOf, ZONE_OF, type BlockId, type BlocksOptions, type StageBlock } from './blocks.ts';
import { fillRows } from './custom.ts';

/** What a line of a board's competition is. */
export type BoardRowKind =
  /** compobj.txt: the competition, a stage, a group (a table, a pot, a tie). */
  | 'competition' | 'stage' | 'group'
  /** settings.txt. */
  | 'setting'
  /** standings.txt: a place of a group. */
  | 'place'
  /** advancement.txt: a club that goes on by its place, or one that is drawn out of a pot. */
  | 'advance' | 'draw'
  /** schedule.txt: a day of a round. */
  | 'round'
  /** tasks.txt: a fill at season start, the league's statistics, a final place kept at season end, anything else. */
  | 'fill' | 'stats' | 'keep' | 'task'
  /** objectives.txt. */
  | 'objective'
  /** initteams.txt: a place of last season's table. */
  | 'last'
  /** compids.txt. */
  | 'listed';

export interface BoardLine {
  file: FileName;
  /** Where the line is in its file as the model stands, from 0. */
  index: number;
  /** The line as it is written, cell by cell. */
  cells: readonly string[];
  kind: BoardRowKind;
  /**
   * The kind of object it hangs on: `C` a competition, `S:` a stage, `G:` a group, each with
   * the kind of stage (`SETUP`, `KO1LEG`, `KO2LEGS`, `/LEAGUE` a league table, `LEAGUE/GROUP`
   * a group stage). A row of stock has to hang on the same kind of object to be like it.
   */
  on: string;
  /** The block that writes it. Null: the competition itself. */
  block: BlockId | null;
  /** Another block the line names or is written for. */
  also: BlockId | null;
}

function failRows(msg: string): never {
  throw new Error(`boardRows: ${msg}`);
}

/** The kind of a stage, as `BoardLine.on` has it. A knockout round is told by its legs, any other stage by what is played in it. */
function stageKind(model: Model, stage: number): string {
  const type = setting(model, stage, 'match_stagetype') ?? '';
  return type === 'SETUP' || type.startsWith('KO') ? type : `${type}/${setting(model, stage, 'match_matchsituation') ?? ''}`;
}

/** The kind of object `id` is (`BoardLine.on`), or null for anything that is not a competition, a stage or a group. */
function classOf(model: Model, id: number): string | null {
  const node = model.nodes.get(id);
  if (!node) return null;
  if (node.level === LEVEL.COMP) return 'C';
  if (node.level === LEVEL.STAGE) return `S:${stageKind(model, id)}`;
  if (node.level !== LEVEL.GROUP) return null;
  let above = model.nodes.get(node.parent);
  for (let guard = 0; above && above.level === LEVEL.GROUP && guard < 8; guard++) above = model.nodes.get(above.parent);
  return above && above.level === LEVEL.STAGE ? `G:${stageKind(model, above.id)}` : null;
}

/** How many groups the stage of a block has. */
const groupsOf = (b: StageBlock): number => (b.type === 'groups' ? b.groups : b.type === 'knockout' ? b.ties : 1);

/**
 * Every line of the competition `comp`, which was built from the board `o`, with the block that
 * wrote it. The lines are in file order, compobj.txt first. `model` can be the model the board
 * was just built into or one that was renumbered since: only the ids differ.
 *
 * Throws when the board is not finished, or when the competition is not as the board builds
 * it (one that was simplified since has fewer stages).
 */
export function boardRows(model: Model, comp: number, o: BlocksOptions): BoardLine[] {
  const plan = planBoard(o);
  if (!plan.report.ok) failRows('the board is not finished, so it is not built');
  const node = model.nodes.get(comp);
  if (!node || node.level !== LEVEL.COMP) failRows(`object ${comp} is not a competition`);
  const { stages } = plan;
  if (node.children.length !== stages.length) {
    failRows(`the competition has ${node.children.length} stages and the board has ${stages.length}, so it is not as the board builds it`);
  }

  // --- whose every object is: stage n of the competition is stage block n of the board ---
  const owner = new Map<number, StageBlock>();
  const groupIds: number[][] = [];
  stages.forEach((b, s) => {
    const stage = model.nodes.get(node.children[s]!)!;
    if (stage.children.length !== groupsOf(b)) {
      failRows(`stage ${s + 1} has ${stage.children.length} groups and its block has ${groupsOf(b)}, so the competition is not as the board builds it`);
    }
    owner.set(stage.id, b);
    for (const group of stage.children) {
      if ((model.nodes.get(group)?.children.length ?? 0) > 0) failRows(`a group of stage ${s + 1} holds other groups, which no board builds`);
      owner.set(group, b);
    }
    groupIds.push([...stage.children]);
  });

  // --- what a place means: the exit it is wired to ---
  const means = new Map<string, BlockId>();
  stages.forEach((b, s) => {
    for (const e of plan.exits.get(b.id) ?? []) {
      const kind = e.exit.exit;
      // A continental exit marks no place with a zone; its label comes below.
      if (kind === 'continental') continue;
      for (let k = e.first - 1; k < e.first - 1 + e.count; k++) {
        const source = sourceOf(b, s, k);
        const group = groupIds[s]![source.group];
        if (group === undefined) continue;
        for (const key of zoneKeys(ZONE_OF[kind])) means.set(`${group}:${key}:${source.position}`, e.exit.id);
      }
    }
  });
  // The label a continental exit writes next to its places is the table's or the tie's line, as a zone's is.
  for (const l of continentalLabels(plan)) {
    const group = groupIds[plan.stageOf.get(l.block)!]?.[l.group];
    if (group !== undefined) means.set(`${group}:${l.key}:${l.position}`, l.exit);
  }
  const goesUp = leagueExit(plan, true)?.id ?? null;
  const goesDown = leagueExit(plan, false)?.id ?? null;

  // --- the fill rows of a table or a pot, in the order they are written: one entry after the other ---
  const fills = new Map<number, BlockId[]>();
  stages.forEach((b, s) => {
    if (b.type !== 'table' && b.type !== 'pot') return;
    fills.set(groupIds[s]![0]!, entryFills(o, b).flatMap(({ entry, fill }) => new Array<BlockId>(fillRows(fill)).fill(entry.id)));
  });

  // --- the pot a round is drawn out of ---
  const drawnFrom = new Map<BlockId, BlockId>();
  for (const b of stages) {
    if (b.type !== 'knockout') continue;
    const pot = (plan.incoming.get(b.id) ?? []).find((i) => i.source.type === 'pot' && i.source.drawn)?.source.id;
    if (pot !== undefined) drawnFrom.set(b.id, pot);
  }

  const inside = new Set(subtreeIds(model, comp));
  const lines: BoardLine[] = [];
  const other = (block: BlockId | null, also: BlockId | null | undefined): BlockId | null => (also === undefined || also === block ? null : also);

  model.nodeList.forEach((n, index) => {
    if (!isLiveNode(model, n) || !inside.has(n.id)) return;
    lines.push({
      file: 'compobj', index, cells: nodeCells(n), on: classOf(model, n.id) ?? '',
      kind: n.id === comp ? 'competition' : n.level === LEVEL.STAGE ? 'stage' : 'group',
      block: owner.get(n.id)?.id ?? null, also: null,
    });
  });

  for (const file of DATA_FILES) {
    model.rows[file].forEach((row, index) => {
      const refs = refColumns(file, row);
      if (refs.length === 0) return;
      // The row's first id column says whose row it is; a row of another object that points in is not the board's.
      const on = toInt(row[refs[0]!]);
      if (!inside.has(on)) return;
      const mine = owner.get(on)?.id ?? null;
      let kind: BoardRowKind;
      let block = mine;
      let also: BlockId | null = null;
      switch (file) {
        case 'settings': {
          kind = 'setting';
          const key = row[1] ?? '';
          if (on === comp) block = key === 'info_league_promo' ? goesUp : key === 'info_league_releg' ? goesDown : null;
          else if (key === 'advance_random_draw_event' && mine !== null && drawnFrom.has(mine)) {
            block = drawnFrom.get(mine)!;
            also = mine;
          } else also = other(mine, means.get(`${on}:${key}:${row[2] ?? ''}`));
          break;
        }
        case 'standings': kind = 'place'; break;
        case 'advancement':
          kind = row[1] === '0' ? 'draw' : 'advance';
          also = other(mine, owner.get(toInt(row[2]))?.id);
          break;
        case 'schedule': kind = 'round'; break;
        case 'tasks': {
          const action = row[TASK_COL.action] ?? '';
          const target = toInt(row[TASK_COL.target]);
          if (action.startsWith('Fill')) {
            kind = 'fill';
            const into = owner.get(target)?.id ?? null;
            // A fill that no entry of the board stands for stays with the block it fills.
            block = fills.get(target)?.shift() ?? into;
            also = other(block, into);
          } else if (action === 'UpdateTable') {
            kind = 'keep';
            block = owner.get(toInt(row[TASK_COL.p1]))?.id ?? null;
          } else if (/^(Clear|Update)\w*LeagueStats$/.test(action)) {
            kind = 'stats';
            block = owner.get(target)?.id ?? null;
          } else {
            kind = 'task';
            block = null;
          }
          break;
        }
        case 'objectives': kind = 'objective'; break;
        case 'initteams': kind = 'last'; break;
        case 'compids': kind = 'listed'; break;
        default: return;
      }
      lines.push({ file, index, cells: row, kind, on: classOf(model, on) ?? '', block, also });
    });
  }
  return lines;
}

// ---------------------------------------------------------------------------
// where a row is copied from
// ---------------------------------------------------------------------------

/**
 * The stock competitions a board's rows are copied from, each named where its rows are
 * written (blocks.ts, custom.ts) and in CLAUDE.md §4.8:
 *  - a league: the Premier League (one table, its tie-breakers, its statistics and kept
 *    places), the Liga MX Apertura (a table whose places play on, rounds for the title) and
 *    the Championship (places that go up and down, the leagues above and below);
 *  - a cup: the Scottish Cup (a pot read by place, byes), the FA Cup (a draw before a
 *    round), the Swedish cup (groups dealt from a pot), the EURO (a collector: the pot that
 *    ranks its third-placed clubs) and the World Cup (the game for third place).
 * The first two of each list are the ones a board rebuilds line for line in the tests. The
 * EURO comes before the World Cup, which has such a pot too, because a collector is written
 * as the EURO's is: with `advance_pointskeep`.
 */
export const BOARD_ORIGINALS: Readonly<Record<BlocksOptions['compType'], readonly string[]>> = {
  LEAGUE: ['UEFA/ENGL/C13', 'CCAF/MEXI/C85', 'UEFA/ENGL/C14'],
  CUP: ['UEFA/SCOT/C219', 'UEFA/ENGL/C201', 'UEFA/SWED/C220', 'UEFA/C980', 'C1991'],
};

/** A row of the loaded files that is like a line a board writes. */
export interface StockLike {
  /** Path of the object the row hangs on. */
  path: string;
  /** Path of its competition. */
  competition: string;
  /** The row as it is written there. */
  cells: readonly string[];
  /** It is the same row but for the ids. False: a row like it, with another value (the value of the board's line is the board's own). */
  same: boolean;
  /**
   * The object it hangs on is of the same kind as the line's (`BoardLine.on`: a tie of a
   * one-game round, the stage of a league table...). False: it is a stage where the line's is a
   * stage, or a group where it is a group, but of another kind.
   */
  sameKind: boolean;
}

export interface StockFinderOptions {
  /** The kind of competition the board is: its originals are looked in first. Default: a cup. */
  compType?: BlocksOptions['compType'];
  /** Objects that are not stock (the project's own competitions, with everything in them). Nothing that hangs on them is looked at. */
  skip?: ReadonlySet<number>;
}

/**
 * What has to be equal for a row to be like a line (`must`), and what has to be equal too for
 * it to be the same but for the ids (`rest`). Ids are in neither.
 */
function shapeOf(file: FileName, cells: readonly string[]): { must: string; rest: string } {
  const join = (...parts: (string | undefined)[]): string => parts.map((p) => p ?? '').join(',');
  switch (file) {
    // An object is like any other object of its kind; the same when it has the same long name.
    case 'compobj': return { must: '', rest: join(cells[3]) };
    case 'settings': return { must: join(cells[1]), rest: REF_KEYS.has(cells[1] ?? '') ? '' : join(cells[2]) };
    case 'standings': return { must: '', rest: join(cells[1]) };
    // A club that goes on by its place is not like one that is drawn. The same: the same place into the same slot.
    case 'advancement': return { must: cells[1] === '0' ? 'draw' : 'place', rest: join(cells[1], cells[3]) };
    case 'schedule': return { must: '', rest: join(...cells.slice(1)) };
    case 'tasks': {
      const refs = refColumns('tasks', cells);
      const params = [TASK_COL.p1, TASK_COL.p2, TASK_COL.p3].filter((c) => !refs.includes(c)).map((c) => cells[c]);
      return { must: join(cells[TASK_COL.when], cells[TASK_COL.action]), rest: join(...params) };
    }
    case 'objectives': return { must: join(cells[1]), rest: join(cells[2]) };
    case 'initteams': return { must: '', rest: join(cells[1], cells[2]) };
    default: return { must: '', rest: '' };
  }
}

/** The rows of one file that hang on an object. */
function rowsOn(model: Model, file: FileName, id: number): readonly (readonly string[])[] {
  const idx = indexes(model);
  const none: readonly Row[] = [];
  switch (file) {
    case 'compobj': {
      const n = model.nodes.get(id);
      return n ? [nodeCells(n)] : none;
    }
    case 'settings': return idx.settings.get(id) ?? none;
    case 'standings': return idx.standings.get(id) ?? none;
    case 'advancement': return idx.advFrom.get(id) ?? none;
    case 'schedule': return idx.schedule.get(id) ?? none;
    case 'tasks': return idx.tasks.get(id) ?? none;
    case 'objectives': return idx.objectives.get(id) ?? none;
    case 'initteams': return idx.initteams.get(id) ?? none;
    case 'compids': return idx.compids.has(id) ? [[String(id)]] : none;
    default: return none;
  }
}

/**
 * The files in which the same row on another kind of object still says where a value comes
 * from: a name, a setting, an objective (a board's group stage has the tie-breakers of the
 * Premier League's table). A place, a day or a line of advancement on another kind of object
 * says nothing about this one, so there a row like it on the same kind comes first.
 */
const WIDE: ReadonlySet<FileName> = new Set<FileName>(['compobj', 'settings', 'objectives']);

/** Parts of a lookup key are kept apart by a character no file has. */
const SEP = '\u0001';

/**
 * A lookup of board lines in the loaded files. It is made once for a model and asked line by
 * line. What comes back is the first of:
 *  1. the same row but for the ids, on an object of the same kind;
 *  2. the same row on another kind of stage or group (settings, objectives and names only);
 *  3. a row like it, with another value, on an object of the same kind;
 *  4. a row like it on another kind of stage or group;
 * or null: no stage (or group, or competition) of the files has such a row at all.
 * The competitions a board's rows were copied from are looked in first (`BOARD_ORIGINALS`),
 * then every other in file order.
 */
export function stockFinder(model: Model, options: StockFinderOptions = {}): (line: Pick<BoardLine, 'file' | 'cells' | 'on'>) => StockLike | null {
  const compType = options.compType ?? 'CUP';
  const skip = options.skip ?? new Set<number>();
  const originals = [...BOARD_ORIGINALS[compType], ...BOARD_ORIGINALS[compType === 'CUP' ? 'LEAGUE' : 'CUP']]
    .map((path) => resolvePath(model, path))
    .filter((id): id is number => id !== undefined && !skip.has(id));

  // Every object a row can be found on, with its kind: those of the originals first, original by original, then every other in file order.
  const order: { id: number; cls: string }[] = [];
  const seen = new Set<number>();
  const take = (id: number): void => {
    if (seen.has(id) || skip.has(id)) return;
    seen.add(id);
    const cls = classOf(model, id);
    if (cls !== null) order.push({ id, cls });
  };
  for (const original of originals) for (const id of subtreeIds(model, original)) take(id);
  for (const n of model.nodeList) if (isLiveNode(model, n)) take(n.id);

  // For each file, the first row of every shape: on each kind of object (`S:KO1LEG`), and on each level whatever the kind (`S*`).
  interface Hit { id: number; cells: readonly string[] }
  const tables = new Map<FileName, Map<string, Hit>>();
  const tableOf = (file: FileName): Map<string, Hit> => {
    const made = tables.get(file);
    if (made) return made;
    const table = new Map<string, Hit>();
    const put = (key: string, hit: Hit): void => {
      if (!table.has(key)) table.set(key, hit);
    };
    for (const { id, cls } of order) {
      const level = `${cls[0]}*`;
      for (const cells of rowsOn(model, file, id)) {
        const { must, rest } = shapeOf(file, cells);
        const hit: Hit = { id, cells };
        put(['=', cls, must, rest].join(SEP), hit);
        put(['~', cls, must].join(SEP), hit);
        put(['=', level, must, rest].join(SEP), hit);
        put(['~', level, must].join(SEP), hit);
      }
    }
    tables.set(file, table);
    return table;
  };

  return (line) => {
    const table = tableOf(line.file);
    const { must, rest } = shapeOf(line.file, line.cells);
    const level = `${line.on[0] ?? ''}*`;
    const tries: (readonly [key: string, same: boolean, sameKind: boolean])[] = [
      [['=', line.on, must, rest].join(SEP), true, true],
      ...(WIDE.has(line.file) ? [[['=', level, must, rest].join(SEP), true, false] as const] : []),
      [['~', line.on, must].join(SEP), false, true],
      [['~', level, must].join(SEP), false, false],
    ];
    for (const [key, same, sameKind] of tries) {
      const hit = table.get(key);
      if (hit) return { path: nodePath(model, hit.id), competition: nodePath(model, compOf(model, hit.id)?.id ?? hit.id), cells: hit.cells, same, sameKind };
    }
    return null;
  };
}
