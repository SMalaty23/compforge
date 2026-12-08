/**
 * The rows each block of a board writes (CLAUDE.md §7.5; SMART.md §6, Samer's paper: "Each
 * block's inspector shows exactly these keys, with the stock value it was cloned from").
 *
 * The check against stock: the Scottish Cup and the Liga MX Apertura are laid out as blocks
 * (boards.ts; such a board gives stock's rows line for line, templates-blocks.test.ts) and
 * built where the stock competition was. What the blocks list is then exactly what was
 * written: every line once, on one block or on the competition itself, and none missing.
 * After that: which block each kind of line is on, the other block a line names, boards of
 * every other shape, and where a row like each line is in the stock files.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, blocksFromOptions, BOARD_ORIGINALS, boardRows, cloneModel, compOf, DATA_FILES, FILES, LEVEL, nodeCells, nodePath, prepareExport, refColumns, removeNode,
  resolvePath, SEASON, setting, stockFinder, subtreeIds, toInt,
  type BlocksOptions, type BoardLine, type FileName, type Model, type StockLike,
} from '../src/index.ts';
import { euroBoard, ligaMxAperturaBoard, randomCup, randomLeague, scottishCupBoard, threeGroupsBoard, wire, type StockBoard } from './boards.ts';
import { rng, stockModel } from './helpers.ts';
import { placeOf } from './templates-helpers.ts';

const stock = stockModel();

interface Built {
  model: Model;
  comp: number;
  options: BlocksOptions;
  /** How many lines each file had before the board was built. */
  before: Record<FileName, number>;
}

function add(model: Model, parent: number, options: BlocksOptions, index?: number): Built {
  const before = Object.fromEntries([['compobj', model.nodeList.length], ...DATA_FILES.map((f) => [f, model.rows[f].length])]) as Record<FileName, number>;
  const { comp } = addCompetition(model, parent, blocksFromOptions(options), index);
  return { model, comp, options, before };
}

/** A board built into a copy of stock, as a new competition under `under`. */
function buildUnder(options: BlocksOptions, under: string): Built {
  const model = cloneModel(stock);
  return add(model, resolvePath(model, under)!, options);
}

/** A stock competition taken out of a copy of stock and built again from its board, in the same place. */
function rebuild({ path, options }: StockBoard): Built {
  const place = placeOf(stock, path);
  const model = cloneModel(stock);
  removeNode(model, resolvePath(model, path)!);
  return add(model, place.parent, options, place.index);
}

const rowsOf = (b: Built): BoardLine[] => boardRows(b.model, b.comp, b.options);

/** The line that is at a place of a file. */
const lineAt = (model: Model, file: FileName, index: number): readonly string[] | undefined =>
  (file === 'compobj' ? (model.nodeList[index] ? nodeCells(model.nodeList[index]) : undefined) : model.rows[file][index]);

/** Every line that was written when the board was built: what each file has after the lines it had before. */
function written(b: Built): string[] {
  const out: string[] = [];
  for (const file of FILES) {
    const count = file === 'compobj' ? b.model.nodeList.length : b.model.rows[file].length;
    for (let i = b.before[file]; i < count; i++) out.push(`${file}:${i}`);
  }
  return out;
}

/** What the lists have to be for any board: every written line once, each where it says, each a block's or the competition's own. */
function expectWhole(b: Built, what: string): BoardLine[] {
  const lines = rowsOf(b);
  const listed = lines.map((l) => `${l.file}:${l.index}`);
  // None twice.
  expect(new Set(listed).size, what).toBe(listed.length);
  // None missing, and none that the board did not write.
  expect([...listed].sort(), what).toEqual(written(b).sort());
  for (const l of lines) expect(l.cells, `${what} ${l.file}:${l.index}`).toEqual(lineAt(b.model, l.file, l.index));
  const blocks = new Set(b.options.blocks.map((block) => block.id));
  expect(lines.filter((l) => (l.block !== null && !blocks.has(l.block)) || (l.also !== null && !blocks.has(l.also)) || l.also === l.block && l.also !== null), what).toEqual([]);
  // In file order: compobj.txt first, and each file from its first line down.
  const place = lines.map((l) => FILES.indexOf(l.file) * 1_000_000 + l.index);
  expect(place, what).toEqual([...place].sort((x, y) => x - y));
  return lines;
}

/** How many lines of each file each block has. The competition's own are under `(competition)`. */
function tally(lines: readonly BoardLine[]): Record<string, Partial<Record<FileName, number>>> {
  const out: Record<string, Partial<Record<FileName, number>>> = {};
  for (const l of lines) {
    const mine = (out[l.block ?? '(competition)'] ??= {});
    mine[l.file] = (mine[l.file] ?? 0) + 1;
  }
  return out;
}

/** How many lines of each kind one block has (null: the competition itself). */
function kinds(lines: readonly BoardLine[], block: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) if (l.block === block) out[l.kind] = (out[l.kind] ?? 0) + 1;
  return out;
}

/** The lines that name another block, counted: `pot>r1` is a line of the pot that names the round. */
function naming(lines: readonly BoardLine[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) if (l.also !== null) out[`${l.block}>${l.also}`] = (out[`${l.block}>${l.also}`] ?? 0) + 1;
  return out;
}

/** The cells of a line that are not ids: an object's name, or everything but the id columns. */
function plain(file: FileName, cells: readonly string[]): string {
  if (file === 'compobj') return cells[3] ?? '';
  const refs = refColumns(file, cells);
  return cells.filter((_, i) => !refs.includes(i)).join(',');
}

/** A line with its ids written as paths, so that two models that differ only in numbering say the same. */
function said(model: Model, l: BoardLine): string {
  const cells = [...l.cells];
  const at = (c: number): void => {
    cells[c] = `@${nodePath(model, toInt(cells[c]))}`;
  };
  if (l.file === 'compobj') {
    at(0);
    at(4);
  } else for (const c of refColumns(l.file, l.cells)) at(c);
  return `${l.block ?? '-'}>${l.also ?? '-'} ${l.kind} on ${l.on} ${l.file}: ${cells.join(',')}`;
}

/** The settings line of a key (and value) among a board's lines. */
const settingLines = (lines: readonly BoardLine[], key: string, value?: string): BoardLine[] =>
  lines.filter((l) => l.file === 'settings' && l.cells[1] === key && (value === undefined || l.cells[2] === value));

// ---------------------------------------------------------------------------
// other boards
// ---------------------------------------------------------------------------

/** A cup with a draw: a league and four named clubs into a pot that is shuffled, then two rounds. */
const drawnCup = (): BlocksOptions => ({
  assetId: 9301, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
  blocks: [
    { id: 'e', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'n', type: 'entryClubs', teams: [1, 2, 5, 7] },
    { id: 'pot', type: 'pot', clubs: 16, drawn: true }, { id: 'r16', type: 'knockout', ties: 8, legs: 1, pairing: 'inOrder' },
    { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'inOrder' },
  ],
  wires: [wire('e', 'pot'), wire('n', 'pot'), wire('pot', 'r16'), wire('r16', 'qf', 1, 8)],
});

/** Four groups of four, the top two into a bracket; two-leg semi-finals and a game for third place. */
const groupsCup = (): BlocksOptions => ({
  assetId: 9302, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
  blocks: [
    { id: 'league', type: 'entryLeague', league: 56, clubs: 16 }, { id: 'pot', type: 'pot', clubs: 16, drawn: true },
    { id: 'groups', type: 'groups', groups: 4, size: 4, games: 1 },
    { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' }, { id: 'sf', type: 'knockout', ties: 2, legs: 2, pairing: 'halves' },
    { id: 'third', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' }, { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
    { id: 'title', type: 'exit', exit: 'champion' },
  ],
  wires: [
    wire('league', 'pot'), wire('pot', 'groups'), wire('groups', 'qf', 1, 8), wire('qf', 'sf', 1, 4),
    wire('sf', 'third', 3, 2), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1),
  ],
});

/** A league of twelve with every kind of exit: the champion, two up, two into a play-off for it, one into a play-off against going down, two down. */
const zonedLeague = (): BlocksOptions => ({
  assetId: 9300, compType: 'LEAGUE', leagueId: 50, season: SEASON.JUL, yearReal: 2026,
  blocks: [
    { id: 'clubs', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'table', type: 'table', clubs: 12, games: 2 },
    { id: 'top', type: 'exit', exit: 'champion' }, { id: 'up', type: 'exit', exit: 'promotion', league: 13 },
    { id: 'upPo', type: 'exit', exit: 'promotionPlayoff', league: 13 }, { id: 'downPo', type: 'exit', exit: 'relegationPlayoff', league: 14 },
    { id: 'down', type: 'exit', exit: 'relegation', league: 14 },
  ],
  wires: [
    wire('clubs', 'table'), wire('table', 'top', 1, 1), wire('table', 'up', 1, 2), wire('table', 'upPo', 3, 2),
    wire('table', 'downPo', 10, 1), wire('table', 'down', 11, 2),
  ],
});

/** A cup of eight whose pot is filled by five entries of four kinds, one of them a fallback (ENTRY.md §5.2). */
const entriesCup = (): BlocksOptions => ({
  assetId: 9460, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
  blocks: [
    { id: 'holder', type: 'entryRule', fill: { comp: 'UEFA/ENGL/C201', places: 1, backupLeague: 13 } },
    { id: 'saudi', type: 'entryRule', fill: { league: 350, top: 4, cap: 4 } },
    { id: 'named', type: 'entryClubs', teams: [1, 2] },
    { id: 'nation', type: 'entryRule', fill: { nation: 52, clubs: 1 } },
    { id: 'spare', type: 'entryRule', fill: { league: 350, top: 2, cap: 6 }, spare: true },
    { id: 'pot', type: 'pot', clubs: 8, drawn: false },
    { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' }, { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'inOrder' },
    { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' }, { id: 'title', type: 'exit', exit: 'champion' },
  ],
  wires: [
    wire('holder', 'pot'), wire('saudi', 'pot'), wire('named', 'pot'), wire('nation', 'pot'), wire('spare', 'pot'),
    wire('pot', 'qf', 1, 8), wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1),
  ],
});

// ---------------------------------------------------------------------------

describe('the rows of the two stock boards', () => {
  it('are exactly the rows that were built: every line on one list, none twice and none missing', () => {
    const cup = expectWhole(rebuild(scottishCupBoard()), 'Scottish Cup');
    expect(cup).toHaveLength(115);
    const liga = expectWhole(rebuild(ligaMxAperturaBoard()), 'Liga MX Apertura');
    expect(liga).toHaveLength(157);
  });

  it('are, for the Scottish Cup, the pot\'s, each round\'s, the entry\'s one task and the competition\'s own', () => {
    const lines = rowsOf(rebuild(scottishCupBoard()));
    expect(tally(lines)).toEqual({
      '(competition)': { compobj: 1, settings: 2, initteams: 2, compids: 1 },
      league: { tasks: 1 },
      pot: { compobj: 2, settings: 1, standings: 12, advancement: 12 },
      r1: { compobj: 5, settings: 6, standings: 8, advancement: 4, schedule: 1 },
      qf: { compobj: 5, settings: 6, standings: 8, advancement: 4, schedule: 1, objectives: 4 },
      sf: { compobj: 3, settings: 4, standings: 4, advancement: 2, schedule: 1, objectives: 2 },
      f: { compobj: 2, settings: 4, standings: 2, schedule: 1, tasks: 2, objectives: 2 },
    });
    // The competition's own: its object, asset_id and comp_type, last season's two places, its line in compids.txt.
    expect(kinds(lines, null)).toEqual({ competition: 1, setting: 2, last: 2, listed: 1 });
    expect(lines.filter((l) => l.block === null && l.file === 'settings').map((l) => l.cells.slice(1).join(','))).toEqual(['asset_id,219', 'comp_type,CUP']);
    // A pot: its stage and its one group, twelve places, and the twelve lines that take its clubs on.
    expect(kinds(lines, 'pot')).toEqual({ stage: 1, group: 1, setting: 1, place: 12, advance: 12 });
    // A round: its stage and its ties, their two places each, one day, and its winners' way on.
    expect(kinds(lines, 'r1')).toEqual({ stage: 1, group: 4, setting: 6, place: 8, advance: 4, round: 1 });
    // The final has nobody to send on. It has the two places that are kept for next season.
    expect(kinds(lines, 'f')).toEqual({ stage: 1, group: 1, setting: 4, place: 2, round: 1, keep: 2, objective: 2 });
    expect(kinds(lines, 'league')).toEqual({ fill: 1 });
    // The exit writes nothing of its own: what its place means is written on the tie.
    expect(kinds(lines, 'title')).toEqual({});
  });

  it('are, for the Liga MX Apertura, mostly the table\'s: its tie-breakers, labels, rounds and the league\'s statistics', () => {
    const lines = rowsOf(rebuild(ligaMxAperturaBoard()));
    expect(tally(lines)).toEqual({
      '(competition)': { compobj: 1, settings: 2, initteams: 1, compids: 1 },
      liga: { tasks: 1 },
      table: { compobj: 2, settings: 19, standings: 18, advancement: 10, schedule: 17, tasks: 2 },
      playin: { compobj: 3, settings: 4, standings: 4, advancement: 3, schedule: 1 },
      eighth: { compobj: 2, settings: 3, standings: 2, advancement: 1, schedule: 1 },
      qf: { compobj: 5, settings: 6, standings: 8, advancement: 4, schedule: 2, objectives: 4 },
      sf: { compobj: 3, settings: 4, standings: 4, advancement: 2, schedule: 2, objectives: 2 },
      f: { compobj: 2, settings: 4, standings: 2, schedule: 2, tasks: 1, objectives: 2 },
    });
    expect(kinds(lines, 'table')).toEqual({ stage: 1, group: 1, setting: 19, place: 18, advance: 10, round: 17, stats: 2 });
    // The champion is read from the final, so the one kept place is the final's.
    expect(kinds(lines, 'f')).toEqual({ stage: 1, group: 1, setting: 4, place: 2, round: 2, keep: 1, objective: 2 });
    const settings = (block: string): string[] => lines.filter((l) => l.block === block && l.file === 'settings').map((l) => l.cells.slice(1).join(','));
    expect(settings('table')).toEqual([
      'match_matchsituation,LEAGUE', 'standings_sort,POINTS', 'standings_sort,GOALDIFF', 'standings_sort,GOALSFOR', 'standings_sort,H2HPOINTS',
      'standings_sort,H2HGOALSFOR', 'standings_sort,H2HGOALSAWAY', 'schedule_year_real,2026', 'num_games,1',
      ...Array.from({ length: 10 }, (_, i) => `info_label_slot_adv_group,${i + 1}`),
    ]);
    expect(settings('f')).toEqual(['match_stagetype,KO2LEGS', 'match_matchsituation,FINAL', 'num_games,2', 'info_slot_champ,1']);
  });

  it('name the other block a line is about: where a club goes, which pot or table a fill is for, the exit a place stands for', () => {
    const cup = rowsOf(rebuild(scottishCupBoard()));
    expect(naming(cup)).toEqual({ 'league>pot': 1, 'pot>r1': 8, 'pot>qf': 4, 'r1>qf': 4, 'qf>sf': 4, 'sf>f': 2, 'f>title': 1 });
    const champion = cup.filter((l) => l.also === 'title');
    expect(champion.map((l) => `${l.file} ${l.on} ${l.cells.slice(1).join(',')}`)).toEqual(['settings G:KO1LEG info_slot_champ,1']);
    const liga = rowsOf(rebuild(ligaMxAperturaBoard()));
    expect(naming(liga)).toEqual({
      'liga>table': 1, 'table>playin': 4, 'table>qf': 6, 'playin>eighth': 2, 'playin>qf': 1, 'eighth>qf': 1, 'qf>sf': 4, 'sf>f': 2, 'f>title': 1,
    });
    // Every line that names another block is advancement, a fill or what a place means; nothing else does.
    expect([...new Set([...cup, ...liga].filter((l) => l.also !== null).map((l) => l.kind))].sort()).toEqual(['advance', 'fill', 'setting']);
  });

  it('are the same lines in the model an export writes, where every id and every place in a file is another', () => {
    for (const built of [rebuild(scottishCupBoard()), rebuild(ligaMxAperturaBoard()), buildUnder(entriesCup(), 'AFC'), buildUnder(zonedLeague(), 'UEFA/SCOT')]) {
      const path = nodePath(built.model, built.comp);
      const lines = rowsOf(built);
      const exported = prepareExport(built.model).model;
      const comp = resolvePath(exported, path)!;
      expect(comp, path).not.toBe(built.comp);
      const again = boardRows(exported, comp, built.options);
      expect(again.map((l) => said(exported, l)).sort(), path).toEqual(lines.map((l) => said(built.model, l)).sort());
      for (const l of again) expect(l.cells, `${path} ${l.file}:${l.index}`).toEqual(lineAt(exported, l.file, l.index));
      // The fills are still each entry's own, in the order of the wires: an export keeps a competition's tasks in their order.
      expect(again.filter((l) => l.kind === 'fill').map((l) => l.block), path).toEqual(lines.filter((l) => l.kind === 'fill').map((l) => l.block));
    }
  });
});

describe('the rows of other boards', () => {
  it('a pot that is drawn: the draw is the pot\'s, on its own stage and on the round it is made into', () => {
    const lines = expectWhole(buildUnder(drawnCup(), 'UEFA/SCOT'), 'drawn cup');
    expect(settingLines(lines, 'advance_randomdraw').map((l) => `${l.block} ${l.also} ${l.on} ${l.cells[2]}`)).toEqual(['pot null S:SETUP 1']);
    // The round's own stage carries the event, and it is there because of the pot (SMART.md §6: "Draw / pots").
    expect(settingLines(lines, 'advance_random_draw_event').map((l) => `${l.block} ${l.also} ${l.on} ${l.cells[2]}`)).toEqual(['pot r16 S:KO1LEG 1']);
    expect(kinds(lines, 'pot')).toEqual({ stage: 1, group: 1, setting: 3, place: 16, advance: 16 });
    // The round after it is not drawn, so it has no such row.
    expect(lines.filter((l) => l.block === 'qf' && l.file === 'settings').map((l) => l.cells[1])).toEqual(['match_stagetype', 'match_matchsituation', 'num_games', 'num_games', 'num_games', 'num_games']);
    // A shuffled pot is read by place, as the FA Cup's are: a board writes no line that draws.
    expect(lines.filter((l) => l.kind === 'draw')).toEqual([]);
    // The league's one task, then a task for each named club, into the places after the league's.
    const fills = lines.filter((l) => l.kind === 'fill');
    expect(fills.map((l) => `${l.block}>${l.also} ${l.cells[2]} ${l.cells.slice(4).join(',')}`)).toEqual([
      'e>pot FillFromLeagueInOrder 50,0,0', 'n>pot FillWithTeam 13,1,0', 'n>pot FillWithTeam 14,2,0', 'n>pot FillWithTeam 15,5,0', 'n>pot FillWithTeam 16,7,0',
    ]);
    // No final, so no place is kept and the competition has no row of last season.
    expect(tally(lines)['(competition)']).toEqual({ compobj: 1, settings: 2, compids: 1 });
  });

  it('a line that draws a club out of a pot is told apart from one that takes it on by its place', () => {
    const built = buildUnder(drawnCup(), 'UEFA/SCOT');
    const first = rowsOf(built).find((l) => l.block === 'pot' && l.kind === 'advance')!;
    built.model.rows.advancement[first.index] = first.cells.map((cell, i) => (i === 1 ? '0' : cell));
    const drawn = rowsOf(built).find((l) => l.file === 'advancement' && l.index === first.index)!;
    expect(drawn).toMatchObject({ kind: 'draw', block: 'pot', also: 'r16' });
    // Stock has such a row, and it is a draw too.
    expect(stockFinder(stock)(drawn)!.cells[1]).toBe('0');
  });

  it('a group stage: one stage and a group for each, the tie-breakers and the labels on the stage', () => {
    const lines = expectWhole(buildUnder(groupsCup(), 'UEFA/SWED'), 'groups cup');
    expect(kinds(lines, 'groups')).toEqual({ stage: 1, group: 4, setting: 14, place: 16, advance: 8, round: 3 });
    const groups = lines.filter((l) => l.block === 'groups' && l.file === 'settings');
    expect(groups.filter((l) => l.on === 'S:LEAGUE/GROUP').map((l) => l.cells.slice(1).join(','))).toEqual([
      'match_stagetype,LEAGUE', 'match_matchsituation,GROUP', 'standings_sort,POINTS', 'standings_sort,GOALDIFF', 'standings_sort,GOALSFOR',
      'standings_sort,H2HPOINTS', 'standings_sort,H2HGOALSFOR', 'standings_sort,H2HGOALSAWAY', 'info_label_slot_adv_group,1', 'info_label_slot_adv_group,2',
    ]);
    expect(groups.filter((l) => l.on === 'G:LEAGUE/GROUP').map((l) => l.cells.slice(1).join(','))).toEqual(Array.from({ length: 4 }, () => 'num_games,1'));
    // The pot deals its sixteen clubs into the groups; the winners of the semi-finals go to the final and the losers to the game for third place.
    expect(naming(lines)).toEqual({ 'league>pot': 1, 'pot>groups': 16, 'groups>qf': 8, 'qf>sf': 4, 'sf>f': 2, 'sf>third': 2, 'f>title': 1 });
    expect(kinds(lines, 'third')).toEqual({ stage: 1, group: 1, setting: 3, place: 2, round: 1 });
    // Two legs are two days.
    expect(kinds(lines, 'sf')).toEqual({ stage: 1, group: 2, setting: 4, place: 4, advance: 4, round: 2, objective: 2 });
  });

  it('a collector: a stage with no name, its pot, the key that names the group stage and the four tie-breakers', () => {
    const built = buildUnder(threeGroupsBoard(9303), 'UEFA/SCOT');
    const lines = expectWhole(built, 'three groups');
    const at = 'UEFA/SCOT/C9303';
    expect(kinds(lines, 'thirds')).toEqual({ stage: 1, group: 1, setting: 6, place: 3, advance: 2 });
    const mine = lines.filter((l) => l.block === 'thirds');
    // No game is played in it: it has no line in schedule.txt and no objective.
    expect(tally(lines).thirds).toEqual({ compobj: 2, settings: 6, standings: 3, advancement: 2 });
    expect(mine.filter((l) => l.file === 'compobj').map((l) => `${l.kind} ${l.cells[2]} "${l.cells[3]}"`)).toEqual(['stage S3 " "', 'group G1 " "']);
    expect(mine.filter((l) => l.file === 'settings').map((l) => said(built.model, l))).toEqual([
      `thirds>- setting on S:SETUP settings: @${at}/S3,match_stagetype,SETUP`,
      // "SETUP group with advance_pointskeep + standings_sort" (SMART.md section 6): the key names the group stage.
      `thirds>- setting on G:SETUP settings: @${at}/S3/G1,advance_pointskeep,@${at}/S2`,
      `thirds>- setting on G:SETUP settings: @${at}/S3/G1,standings_sort,POINTS`,
      `thirds>- setting on G:SETUP settings: @${at}/S3/G1,standings_sort,GOALDIFF`,
      `thirds>- setting on G:SETUP settings: @${at}/S3/G1,standings_sort,GOALSFOR`,
      `thirds>- setting on G:SETUP settings: @${at}/S3/G1,standings_sort,WINS`,
    ]);
    // The third place of every group goes into it: those are the groups' lines, and they name it. Its best two go on: those are its own.
    expect(lines.filter((l) => l.also === 'thirds' || (l.block === 'thirds' && l.also !== null)).map((l) => said(built.model, l))).toEqual([
      `groups>thirds advance on G:LEAGUE/GROUP advancement: @${at}/S2/G1,3,@${at}/S3/G1,1`,
      `groups>thirds advance on G:LEAGUE/GROUP advancement: @${at}/S2/G2,3,@${at}/S3/G1,2`,
      `groups>thirds advance on G:LEAGUE/GROUP advancement: @${at}/S2/G3,3,@${at}/S3/G1,3`,
      `thirds>qf advance on G:SETUP advancement: @${at}/S3/G1,1,@${at}/S4/G1,2`,
      `thirds>qf advance on G:SETUP advancement: @${at}/S3/G1,2,@${at}/S4/G2,2`,
    ]);
    expect(naming(lines)).toEqual({ 'league>pot': 1, 'pot>groups': 12, 'groups>thirds': 3, 'groups>qf': 6, 'thirds>qf': 2, 'qf>sf': 4, 'sf>f': 2, 'f>title': 1 });
    // The group stage says that places 1 and 2 go on. The third place is not said to: only some of them do.
    expect(settingLines(lines, 'info_label_slot_adv_group').map((l) => `${l.block} ${l.cells[2]}`)).toEqual(['groups 1', 'groups 2']);

    // Ranked by the whole record, it is the other key and nothing else is another line.
    const record = buildUnder(threeGroupsBoard(9304, (o) => { o.blocks[3] = { id: 'thirds', type: 'collector', clubs: 3, keep: 'record' }; }), 'UEFA/SCOT');
    const other = expectWhole(record, 'three groups, by record');
    expect(other.map((l) => `${l.file} ${plain(l.file, l.cells)}`).filter((text, i) => text !== `${lines[i]!.file} ${plain(lines[i]!.file, lines[i]!.cells)}`))
      .toEqual(['compobj TrophyName_Abbr15_9304', 'settings asset_id,9304', 'settings advance_standingskeep']);

    // The EURO laid out as blocks: its pot of six, of which four go on.
    const euro = expectWhole(rebuild(euroBoard()), 'EURO');
    expect(kinds(euro, 'thirds')).toEqual({ stage: 1, group: 1, setting: 6, place: 6, advance: 4 });
    expect(naming(euro)).toMatchObject({ 'groups>thirds': 6, 'groups>r16': 12, 'thirds>r16': 4 });
  });

  it('a league table: the statistics, the kept places and what every place means are the table\'s; the leagues above and below are the exits\'', () => {
    const lines = expectWhole(buildUnder(zonedLeague(), 'UEFA/SCOT'), 'league');
    expect(tally(lines)).toEqual({
      '(competition)': { compobj: 1, settings: 2, initteams: 4, compids: 1 },
      clubs: { tasks: 1 },
      table: { compobj: 2, settings: 25, standings: 12, schedule: 22, tasks: 6, objectives: 3 },
      // One row names the league above and one the league below, each written for the first exit that names it.
      up: { settings: 1 },
      downPo: { settings: 1 },
    });
    expect(kinds(lines, 'table')).toEqual({ stage: 1, group: 1, setting: 25, place: 12, round: 22, stats: 2, keep: 4, objective: 3 });
    expect(settingLines(lines, 'info_league_promo').map((l) => `${l.block} ${l.on} ${l.cells[2]}`)).toEqual(['up C 13']);
    expect(settingLines(lines, 'info_league_releg').map((l) => `${l.block} ${l.on} ${l.cells[2]}`)).toEqual(['downPo C 14']);
    // What a place means is written on the table, a place and a label for each, and names its exit.
    const zone = (exit: string): string[] => lines.filter((l) => l.also === exit).map((l) => `${l.block} ${l.cells.slice(1).join(',')}`);
    expect(zone('top')).toEqual(['table info_slot_champ,1', 'table info_label_slot_champ,1']);
    expect(zone('up')).toEqual(['table info_slot_promo,1', 'table info_slot_promo,2', 'table info_label_slot_promo,1', 'table info_label_slot_promo,2']);
    expect(zone('upPo')).toEqual(['table info_slot_promo_poss,3', 'table info_slot_promo_poss,4', 'table info_label_slot_promo_playoff,3', 'table info_label_slot_promo_playoff,4']);
    expect(zone('downPo')).toEqual(['table info_slot_releg_poss,10', 'table info_label_slot_releg_playoff,10']);
    expect(zone('down')).toEqual(['table info_slot_releg,11', 'table info_slot_releg,12', 'table info_label_slot_releg,11', 'table info_label_slot_releg,12']);
    expect(lines.filter((l) => l.kind === 'stats').map((l) => l.cells[2])).toEqual(['ClearLeagueStats', 'UpdateLeagueStats']);
    expect(lines.filter((l) => l.kind === 'keep').map((l) => l.cells.slice(5).join(','))).toEqual(['1,1', '2,2', '3,3', '4,4']);
  });

  it('a continental exit: no line of its own; the label next to its places is the table\'s or the tie\'s line (Samer, 8 Dec 2026: "Write the label")', () => {
    const plain = zonedLeague();
    const leading: BlocksOptions = {
      ...plain,
      blocks: [...plain.blocks, { id: 'cont', type: 'exit', exit: 'continental', into: 'UEFA/C9310' }],
      wires: [...plain.wires, wire('table', 'cont', 1, 2)],
    };
    const without = expectWhole(buildUnder(plain, 'UEFA/SCOT'), 'league');
    const lines = expectWhole(buildUnder(leading, 'UEFA/SCOT'), 'league with a continental exit');
    const told = (l: BoardLine): string => `${l.file} ${l.cells.join(',')} ${l.block} ${l.also ?? ''} ${l.kind}`;
    // Every line the board has without it, and the label: place 1 is the champion's and keeps its own label alone, as on stock's three Asian tables.
    expect(lines.filter((l) => l.also !== 'cont').map(told)).toEqual(without.map(told));
    expect(lines.filter((l) => l.block === 'cont')).toEqual([]);
    expect(lines.filter((l) => l.also === 'cont').map((l) => `${l.block} ${l.kind} ${l.cells.slice(1).join(',')}`)).toEqual(['table setting info_label_slot_acl,2']);
    // The winner of a cup's final: a line of the final's tie.
    const { options: scottish } = scottishCupBoard();
    const cup: BlocksOptions = {
      ...scottish, assetId: 9311,
      blocks: [...scottish.blocks, { id: 'cont', type: 'exit', exit: 'continental', into: 'UEFA/C9310', backupLeague: 50 }],
      wires: [...scottish.wires, wire('f', 'cont', 1, 1)],
    };
    const cupLines = expectWhole(buildUnder(cup, 'UEFA/SCOT'), 'cup with a continental exit');
    expect(cupLines.filter((l) => l.also === 'cont').map((l) => `${l.block} ${l.kind} ${l.on} ${l.cells.slice(1).join(',')}`)).toEqual(['f setting G:KO1LEG info_label_slot_uel,1']);
  });

  it('entries of every kind: each fill row is the entry\'s it stands for, in the order of the wires', () => {
    const lines = expectWhole(buildUnder(entriesCup(), 'AFC'), 'entries cup');
    expect(lines.filter((l) => l.kind === 'fill').map((l) => `${l.block}>${l.also} ${l.cells[2]}`)).toEqual([
      'holder>pot FillFromCompTableBackupLeague', 'saudi>pot FillFromLeagueMaxFromCountry', 'named>pot FillWithTeam', 'named>pot FillWithTeam',
      'nation>pot FillFromSpecialTeamsWithNation', 'spare>pot FillFromLeagueMaxFromCountry',
    ]);
    // The pot itself has no task: all six are its entries'.
    expect(tally(lines).pot).toEqual({ compobj: 2, settings: 1, standings: 8, advancement: 8 });
  });

  it('boards made at random: the lists are always the whole competition', () => {
    const rand = rng(20261207);
    for (let i = 0; i < 40; i++) {
      const options = i % 2 === 0 ? randomCup(rand, 9400 + i) : randomLeague(rand, 9400 + i);
      const what = `board ${i}: ${options.blocks.map((b) => b.type).join(', ')}`;
      const built = buildUnder(options, 'UEFA/SCOT');
      const lines = expectWhole(built, what);
      // Every stage block has lines, and so has every entry; a line on no block is the competition's own.
      for (const block of options.blocks) {
        const mine = lines.filter((l) => l.block === block.id).length;
        if (block.type === 'exit') expect(mine, `${what}: ${block.id}`).toBe(block.league === undefined ? 0 : 1);
        else expect(mine, `${what}: ${block.id}`).toBeGreaterThan(0);
      }
      expect(lines.filter((l) => l.block === null).every((l) => l.on === 'C'), what).toBe(true);
      // And every line has a row like it somewhere in stock.
      const find = stockFinder(built.model, { compType: options.compType, skip: new Set(subtreeIds(built.model, built.comp)) });
      expect(lines.filter((l) => find(l) === null).map((l) => `${l.file} ${l.cells.join(',')}`), what).toEqual([]);
    }
  });
});

describe('what it will not list', () => {
  it('a board that is not finished, an object that is no competition, a competition that is not as the board builds it', () => {
    const built = rebuild(scottishCupBoard());
    const { model, comp, options } = built;
    expect(() => boardRows(model, comp, { ...options, wires: options.wires.slice(1) })).toThrow(/^boardRows: the board is not finished/);
    const stage = model.nodes.get(comp)!.children[1]!;
    expect(() => boardRows(model, stage, options)).toThrow(/is not a competition/);
    expect(() => boardRows(model, 999_999, options)).toThrow(/is not a competition/);
    // Another board: four stages where this competition has five.
    expect(() => boardRows(model, comp, entriesCup())).toThrow(/the competition has 5 stages and the board has 4, so it is not as the board builds it/);
    // A tie that was taken out since (a competition that was simplified has fewer objects than its board).
    removeNode(model, model.nodes.get(stage)!.children[3]!);
    expect(() => boardRows(model, comp, options)).toThrow(/stage 2 has 3 groups and its block has 4/);
  });
});

// ---------------------------------------------------------------------------
// where a row is copied from
// ---------------------------------------------------------------------------

/**
 * The kind of object a row hangs on, spelled out here a second time so that the finder is
 * not checked against itself: a competition, or a stage or group with what is played in the stage.
 */
function kindOf(model: Model, id: number): string | null {
  const stageKind = (stage: number): string => {
    const type = setting(model, stage, 'match_stagetype') ?? '';
    return ['SETUP', 'KO1LEG', 'KO2LEGS'].includes(type) ? type : `${type}/${setting(model, stage, 'match_matchsituation') ?? ''}`;
  };
  const node = model.nodes.get(id);
  if (!node) return null;
  if (node.level === LEVEL.COMP) return 'C';
  if (node.level === LEVEL.STAGE) return `S:${stageKind(id)}`;
  if (node.level !== LEVEL.GROUP) return null;
  let above = model.nodes.get(node.parent);
  while (above && above.level === LEVEL.GROUP) above = model.nodes.get(above.parent);
  return above?.level === LEVEL.STAGE ? `G:${stageKind(above.id)}` : null;
}

/** Every row of the files by the object it hangs on, read straight off the rows. */
function rowsByObject(model: Model, skip: ReadonlySet<number>): (file: FileName) => Map<number, (readonly string[])[]> {
  const made = new Map<FileName, Map<number, (readonly string[])[]>>();
  return (file) => {
    let map = made.get(file);
    if (map) return map;
    map = new Map();
    const push = (id: number, cells: readonly string[]): void => {
      if (skip.has(id) || kindOf(model, id) === null) return;
      const list = map!.get(id);
      if (list) list.push(cells);
      else map!.set(id, [cells]);
    };
    if (file === 'compobj') for (const node of model.nodeList) push(node.id, nodeCells(node));
    else for (const row of model.rows[file]) push(toInt(row[refColumns(file, row)[0] ?? 0]), row);
    made.set(file, map);
    return map;
  };
}

/** Two rows are the same but for the ids. */
const sameBut = (file: FileName, a: readonly string[], b: readonly string[]): boolean => (file === 'compobj' || a.length === b.length) && plain(file, a) === plain(file, b);

/** Two rows are of one sort: the same key, the same task, the same objective, both a draw or both not. */
function alike(file: FileName, a: readonly string[], b: readonly string[]): boolean {
  switch (file) {
    case 'settings': case 'objectives': return a[1] === b[1];
    case 'tasks': return a[1] === b[1] && a[2] === b[2];
    case 'advancement': return (a[1] === '0') === (b[1] === '0');
    default: return true;
  }
}

/** The files in which the same row on another kind of object is taken before a row like it on the same kind. */
const WIDE: readonly FileName[] = ['compobj', 'settings', 'objectives'];

/**
 * Hold what the finder says about one line against the files: the row it names is there, on
 * that object; it is as alike as it is said to be; and nothing in the files is a better answer.
 */
function expectTrue(model: Model, skip: ReadonlySet<number>, rows: (file: FileName) => Map<number, (readonly string[])[]>, line: BoardLine, like: StockLike | null, what: string): void {
  const on = rows(line.file);
  /** Is there a row that passes `test` on an object of this line's kind (`sameKind`), or on one of its level at all? */
  const any = (test: (cells: readonly string[]) => boolean, sameKind: boolean): boolean => {
    for (const [id, list] of on) {
      const kind = kindOf(model, id)!;
      if (sameKind ? kind !== line.on : kind[0] !== line.on[0]) continue;
      if (list.some(test)) return true;
    }
    return false;
  };
  const same = (cells: readonly string[]): boolean => sameBut(line.file, cells, line.cells);
  const sort = (cells: readonly string[]): boolean => alike(line.file, cells, line.cells);
  if (like === null) {
    expect(any(sort, false), `${what}: nothing was found, and a row like it is in the files`).toBe(false);
    return;
  }
  const id = resolvePath(model, like.path);
  expect(id, `${what}: ${like.path}`).toBeDefined();
  expect(skip.has(id!), `${what}: ${like.path} is one of the project's own`).toBe(false);
  expect(on.get(id!) ?? [], `${what}: the row is on ${like.path}`).toContainEqual(like.cells);
  expect(nodePath(model, compOf(model, id!)!.id), what).toBe(like.competition);
  const kind = kindOf(model, id!)!;
  expect(kind === line.on, `${what}: ${kind} against ${line.on}`).toBe(like.sameKind);
  expect(kind[0], what).toBe(line.on[0]);
  expect(same(like.cells), `${what}: ${like.cells.join(',')}`).toBe(like.same);
  expect(sort(like.cells), what).toBe(true);
  // Nothing better: the same row on the same kind of object comes first, then (for a name, a setting, an objective) the same
  // row on another kind, then a row like it on the same kind.
  if (!(like.same && like.sameKind)) expect(any(same, true), `${what}: the same row is on an object of its own kind`).toBe(false);
  if (!like.same && WIDE.includes(line.file)) expect(any(same, false), `${what}: the same row is on another kind of object`).toBe(false);
  if (!like.same && !like.sameKind) expect(any(sort, true), `${what}: a row like it is on an object of its own kind`).toBe(false);
  if (like.same && !like.sameKind) expect(WIDE, what).toContain(line.file);
}

describe('where a row like a board\'s line is in the stock files', () => {
  it('the originals a board is copied from are all in the files', () => {
    for (const path of [...BOARD_ORIGINALS.LEAGUE, ...BOARD_ORIGINALS.CUP]) {
      const id = resolvePath(stock, path);
      expect(id, path).toBeDefined();
      expect(stock.nodes.get(id!)!.level, path).toBe(LEVEL.COMP);
    }
  });

  it('every line of the two stock boards is in stock, the same but for the ids: all but the days of the calendar', () => {
    for (const board of [scottishCupBoard(), ligaMxAperturaBoard()]) {
      const lines = rowsOf(rebuild(board));
      const find = stockFinder(stock, { compType: board.options.compType });
      const found = lines.map((line) => ({ line, like: find(line) }));
      expect(found.filter((x) => x.like === null), board.path).toEqual([]);
      expect(found.every((x) => x.like!.sameKind), board.path).toBe(true);
      // The days are CompForge's own rule (CLAUDE.md §12 item 10), so a day is the same as stock's only by chance.
      expect([...new Set(found.filter((x) => !x.like!.same).map((x) => x.line.kind))], board.path).toEqual(['round']);
    }
  });

  it('the Scottish Cup\'s lines are found in the Scottish Cup itself, but for the two things its board writes another way', () => {
    const lines = rowsOf(rebuild(scottishCupBoard()));
    const find = stockFinder(stock, { compType: 'CUP' });
    const elsewhere = lines.filter((l) => find(l)!.competition !== 'UEFA/SCOT/C219').map((l) => `${l.file} ${plain(l.file, l.cells)} @ ${find(l)!.path}`);
    expect(elsewhere).toEqual([
      // Stock's own first stage is named "Setup Stage"; a board names a pot's stage as the FA Cup does.
      'compobj FCE_Setup_Stage @ UEFA/ENGL/C201/S1',
      // Nobody is named for last season, so the two kept places are empty, as the EURO qualifiers' are.
      'initteams 0,-1 @ UEFA/C981', 'initteams 1,-1 @ UEFA/C981',
    ]);
    // A row that is found is given as it is written there, with stock's own ids.
    const fill = find(lines.find((l) => l.kind === 'fill')!)!;
    const pot = resolvePath(stock, 'UEFA/SCOT/C219/S1/G1')!;
    expect(fill).toEqual({ path: 'UEFA/SCOT/C219', competition: 'UEFA/SCOT/C219', cells: [String(resolvePath(stock, 'UEFA/SCOT/C219')), 'start', 'FillFromLeague', String(pot), '50', '0', '0'], same: true, sameKind: true });
  });

  it('looks first in the originals of the board\'s own kind', () => {
    const type = (compType: 'LEAGUE' | 'CUP'): BoardLine => ({ file: 'settings', index: 0, cells: ['0', 'comp_type', compType], kind: 'setting', on: 'C', block: null, also: null });
    expect(stockFinder(stock, { compType: 'LEAGUE' })(type('LEAGUE'))!.path).toBe('UEFA/ENGL/C13');
    expect(stockFinder(stock, { compType: 'CUP' })(type('CUP'))!.path).toBe('UEFA/SCOT/C219');
    // Left to itself it takes the board for a cup. A league's row is then still found in a league.
    expect(stockFinder(stock)(type('CUP'))!.path).toBe('UEFA/SCOT/C219');
    expect(stockFinder(stock)(type('LEAGUE'))!.path).toBe('UEFA/ENGL/C13');
    // A one-game final is found in the Scottish Cup for a cup, though the Liga MX Apertura comes first for a league and has none.
    const final: BoardLine = { file: 'settings', index: 0, cells: ['0', 'match_matchsituation', 'FINAL'], kind: 'setting', on: 'S:KO1LEG', block: 'f', also: null };
    expect(stockFinder(stock, { compType: 'CUP' })(final)!.competition).toBe('UEFA/SCOT/C219');
    expect(stockFinder(stock, { compType: 'LEAGUE' })(final)!).toMatchObject({ same: true, sameKind: true });
  });

  it('says so when stock has the row on another kind of stage only, and gives a row like it where the value is the board\'s own', () => {
    const groups = buildUnder(groupsCup(), 'UEFA/SWED');
    const find = stockFinder(groups.model, { compType: 'CUP', skip: new Set(subtreeIds(groups.model, groups.comp)) });
    // The tie-breakers of a board's group stage are the Premier League's six. No group stage of stock has the sixth.
    const sixth = settingLines(rowsOf(groups), 'standings_sort', 'H2HGOALSAWAY')[0]!;
    expect(sixth.on).toBe('S:LEAGUE/GROUP');
    expect(find(sixth)).toMatchObject({ path: 'UEFA/ENGL/C13/S1', competition: 'UEFA/ENGL/C13', same: true, sameKind: false });
    expect(find(settingLines(rowsOf(groups), 'standings_sort', 'POINTS')[0]!)).toMatchObject({ path: 'UEFA/SWED/C220/S2', same: true, sameKind: true });

    const league = buildUnder(zonedLeague(), 'UEFA/SCOT');
    const lines = rowsOf(league);
    const findLeague = stockFinder(league.model, { compType: 'LEAGUE', skip: new Set(subtreeIds(league.model, league.comp)) });
    // Places 11 and 12 go down in this table of twelve; the Premier League's are 18 to 20.
    const down = findLeague(settingLines(lines, 'info_slot_releg', '11')[0]!)!;
    expect(down).toMatchObject({ path: 'UEFA/ENGL/C13/S1/G1', same: false, sameKind: true });
    expect(down.cells.slice(1)).toEqual(['info_slot_releg', '18']);
    // The league above is the Championship's own row.
    expect(findLeague(settingLines(lines, 'info_league_promo')[0]!)).toMatchObject({ path: 'UEFA/ENGL/C14', same: true, sameKind: true });
    // A round of the calendar is only ever like another: the day is the board's.
    expect(lines.filter((l) => l.kind === 'round').map((l) => findLeague(l)!.same)).toEqual(Array.from({ length: 22 }, () => false));
  });

  it('finds a collector\'s lines in the EURO, and the other key in the World Cup', () => {
    const built = buildUnder(threeGroupsBoard(9303), 'UEFA/SCOT');
    const find = stockFinder(built.model, { compType: 'CUP', skip: new Set(subtreeIds(built.model, built.comp)) });
    const lines = rowsOf(built);
    const mine = lines.filter((l) => l.block === 'thirds');
    const where = (l: BoardLine): string => {
      const like = find(l)!;
      return `${l.kind} ${plain(l.file, l.cells)} @ ${like.path}${like.same ? '' : ' (like it)'}${like.sameKind ? '' : ' (another kind)'}`;
    };
    expect(mine.map(where)).toEqual([
      // The stage with no name is the EURO's third stage; a pot and its places are as any pot's.
      'stage   @ UEFA/C980/S3', 'group   @ UEFA/SCOT/C219/S1/G1', 'setting match_stagetype,SETUP @ UEFA/SCOT/C219/S1',
      'setting advance_pointskeep @ UEFA/C980/S3/G1',
      'setting standings_sort,POINTS @ UEFA/C980/S3/G1', 'setting standings_sort,GOALDIFF @ UEFA/C980/S3/G1',
      'setting standings_sort,GOALSFOR @ UEFA/C980/S3/G1', 'setting standings_sort,WINS @ UEFA/C980/S3/G1',
      'place 0 @ UEFA/SCOT/C219/S1/G1', 'place 1 @ UEFA/SCOT/C219/S1/G1', 'place 2 @ UEFA/SCOT/C219/S1/G1',
      // Its best club into the second place of a tie is the EURO's own row; the second best is a row any pot read by place has.
      'advance 1,2 @ UEFA/C980/S3/G1', 'advance 2,2 @ UEFA/ENGL/C201/S1/G1',
    ]);
    // The third place of a group into the collector: the EURO's groups have that row, each for its own place of the pot.
    expect(lines.filter((l) => l.also === 'thirds').map(where)).toEqual(['advance 3,1 @ UEFA/C980/S2/G1', 'advance 3,2 @ UEFA/C980/S2/G2', 'advance 3,3 @ UEFA/C980/S2/G3']);
    // Every row that is found is the same but for the ids, on the same kind of object.
    expect([...mine, ...lines.filter((l) => l.also === 'thirds')].map((l) => find(l)!).every((like) => like.same && like.sameKind)).toBe(true);

    // The whole record is the World Cup's key: its pot of twelve has it.
    const record = buildUnder(threeGroupsBoard(9304, (o) => { o.blocks[3] = { id: 'thirds', type: 'collector', clubs: 3, keep: 'record' }; }), 'UEFA/SCOT');
    const findRecord = stockFinder(record.model, { compType: 'CUP', skip: new Set(subtreeIds(record.model, record.comp)) });
    expect(findRecord(settingLines(rowsOf(record), 'advance_standingskeep')[0]!)).toMatchObject({ path: 'C1991/S5/G1', competition: 'C1991', same: true, sameKind: true });
  });

  it('never names one of the project\'s own competitions', () => {
    const built = buildUnder(zonedLeague(), 'UEFA/SCOT');
    const asset = settingLines(rowsOf(built), 'asset_id')[0]!;
    // Left in, the board's own competition is the one place the same row is.
    expect(stockFinder(built.model, { compType: 'LEAGUE' })(asset)).toMatchObject({ path: 'UEFA/SCOT/C9300', same: true });
    const own = new Set(subtreeIds(built.model, built.comp));
    const like = stockFinder(built.model, { compType: 'LEAGUE', skip: own })(asset)!;
    expect(like).toMatchObject({ path: 'UEFA/ENGL/C13', same: false, sameKind: true });
    expect(like.cells.slice(1)).toEqual(['asset_id', '13']);
    // An original that is the project's own is not looked in either.
    const withoutPl = stockFinder(stock, { compType: 'LEAGUE', skip: new Set(subtreeIds(stock, resolvePath(stock, 'UEFA/ENGL/C13')!)) })(asset)!;
    expect(withoutPl.path).toBe('CCAF/MEXI/C85');
  });

  it('has nothing to say about a row no stage of the files has', () => {
    const find = stockFinder(stock);
    const line = (cells: string[], on: string): BoardLine => ({ file: 'settings', index: 0, cells, kind: 'setting', on, block: null, also: null });
    expect(find(line(['0', 'no_such_key', '1'], 'S:KO1LEG'))).toBeNull();
    expect(find(line(['0', 'match_stagetype', 'KO1LEG'], ''))).toBeNull();
    // A kind of stage that stock does not have still finds the row on the stages stock has.
    expect(find(line(['0', 'match_stagetype', 'KO1LEG'], 'S:NOPE'))).toMatchObject({ same: true, sameKind: false });
    // And a key that only groups have is not found for a stage.
    expect(find(line(['0', 'num_games', '2'], 'G:KO2LEGS'))).toMatchObject({ same: true, sameKind: true });
    expect(find(line(['0', 'info_slot_releg', '18'], 'S:/LEAGUE'))).toBeNull();
  });

  it('holds against the files, line by line, for seven boards', () => {
    const boards: [string, Built][] = [
      ['Scottish Cup', buildUnder({ ...scottishCupBoard().options, assetId: 9310 }, 'UEFA/SCOT')],
      ['Liga MX Apertura', buildUnder({ ...ligaMxAperturaBoard().options, assetId: 9311 }, 'CCAF/MEXI')],
      ['drawn cup', buildUnder(drawnCup(), 'UEFA/SCOT')],
      ['groups cup', buildUnder(groupsCup(), 'UEFA/SWED')],
      ['league', buildUnder(zonedLeague(), 'UEFA/SCOT')],
      ['entries cup', buildUnder(entriesCup(), 'AFC')],
      ['three groups', buildUnder(threeGroupsBoard(9312), 'UEFA/SCOT')],
    ];
    for (const [name, built] of boards) {
      const skip = new Set(subtreeIds(built.model, built.comp));
      const find = stockFinder(built.model, { compType: built.options.compType, skip });
      const rows = rowsByObject(built.model, skip);
      const seen = new Set<string>();
      for (const line of rowsOf(built)) {
        // Lines that say the same about the same kind of object get the same answer, so one of them is held against the files.
        const key = `${line.on} ${line.file} ${plain(line.file, line.cells)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        expectTrue(built.model, skip, rows, line, find(line), `${name}: ${line.file} ${line.cells.join(',')}`);
      }
      // Each board says a few dozen different things.
      expect(seen.size, name).toBeGreaterThan(40);
    }
  });
});
