/**
 * The rows each block of a board writes, in the Builder (CLAUDE.md section 7.5; SMART.md
 * section 6, Samer's paper: "Each block's inspector shows exactly these keys, with the stock
 * value it was cloned from").
 *
 * Whose a line is, and where a row like it is in the loaded files, is the engine's word, and
 * its own tests hold both (packages/engine/test/block-rows.test.ts). Here: the lists the
 * inspector shows are the lines of the competition as the Compdata view has them, they add up
 * to "Writes on export", and they say in words what they are.
 */
import { resolvePath, type Block, type BlocksOptions, type BlockWire } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ligaMxAperturaBoard, scottishCupBoard } from '../../../packages/engine/test/boards.ts';
import { boardRowsView, rowOrder, rowsOfBlock, type BlockRowsVM, type BoardRowsVM, type RowSourceVM } from '../src/model/block-rows.ts';
import { blocksFlow } from '../src/model/blocks-flow.ts';
import { builderView } from '../src/model/builder.ts';
import { compdataView } from '../src/model/compdata.ts';
import { withSimplified, type ProjectState } from '../src/project/design.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { BlocksForm, PickedInspector } from '../src/ui/BlocksEditor.tsx';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import type { Picked } from '../src/ui/FlowBoard.tsx';
import { stockWorkspace } from './helpers.ts';
import { built, named, options, workingCtx, type Step } from './project-helpers.ts';
import { visibleText } from './render.ts';

/** A project and one of its boards, as the Builder has them when that design is open. */
function opened(state: ProjectState, working: Working, id = 'd1') {
  const ctx = workingCtx(working);
  const design = state.designs.find((d) => d.id === id)!;
  if (design.kind !== 'blocks') throw new Error(`${id} is not a board`);
  const o = design.options;
  const path = working.designs.find((d) => d.id === id)!.path;
  const vm = builderView(ctx, state, working, id);
  const flow = blocksFlow(ctx, o);
  const rows = boardRowsView(ctx, o, path, {
    own: working.designs.flatMap((d) => d.paths),
    simplified: working.simplified.some((s) => s.competition === path && s.error === null),
  });
  const html = (picked: Picked): string => renderToString(
    <PickedInspector ctx={ctx} vm={vm} options={o} flow={flow} setOptions={() => {}} onPick={() => {}} picked={picked} rows={rows} />,
  );
  return {
    ctx, o, path, vm, flow, rows, html,
    inspector: (block: string): string => visibleText(html({ kind: 'block', id: block })),
    form: (): string => visibleText(renderToString(<BlocksForm ctx={ctx} vm={vm} options={o} flow={flow} setOptions={() => {}} onPick={() => {}} rows={rows} />)),
  };
}

const board = (steps: readonly Step[], id = 'd1'): ReturnType<typeof opened> => {
  const { state, working } = built(steps);
  return opened(state, working, id);
};

const listed = (rows: BoardRowsVM): Extract<BoardRowsVM, { state: 'listed' }> => {
  if (rows.state !== 'listed') throw new Error(`the rows are not listed: ${rows.state}`);
  return rows;
};

/** Every line a list holds, as `file:number:text`. */
const linesOf = (rows: BlockRowsVM): string[] => rows.files.flatMap((f) => f.groups.flatMap((g) => g.lines.map((l) => `${f.file}:${l.line}:${l.text}`)));

/** The sources a list names, as "= Scottish Cup" (the same row) or "~ Scottish Cup" (a row like it). */
const sourcesOf = (rows: BlockRowsVM): string[] => rows.files.flatMap((f) => f.groups.map((g) => `${f.file} ${g.source.kind === 'same' ? '=' : g.source.kind === 'like' ? '~' : '?'} ${g.source.name}`));

/** The Scottish Cup and Liga MX's Apertura laid out as boards (the engine rebuilds stock from them), under a number of their own. */
const scottishCup = (name: string, assetId = 9005): Step => ['blocks', 'UEFA/SCOT', named(name, { ...scottishCupBoard().options, assetId })];
const ligaMx: Step = ['blocks', 'CCAF/MEXI', named('Torneo', { ...ligaMxAperturaBoard().options, assetId: 9005 })];
const handBuilt: Step = ['blocks', 'UEFA/SCOT', named('Hand-built league')];

describe('the rows of a board, block by block', () => {
  const boards = [
    { name: 'a league as the Builder first makes it', step: handBuilt, counts: { b1: 1, b2: 54, b3: 0 }, own: 8, total: 63 },
    { name: 'the Scottish Cup as a board', step: scottishCup('Thistle Cup'), counts: { league: 1, pot: 27, r1: 24, qf: 28, sf: 16, f: 13, title: 0 }, own: 6, total: 115 },
    { name: "Liga MX's Apertura as a board", step: ligaMx, counts: { liga: 1, table: 68, playin: 15, eighth: 9, qf: 29, sf: 17, f: 13, title: 0 }, own: 5, total: 157 },
  ];

  it.each(boards)('$name: every line of the competition is in one list, as the Compdata view has it', ({ step }) => {
    const b = board([step]);
    const rows = listed(b.rows);
    const all = [...linesOf(rows.competition), ...[...rows.blocks.values()].flatMap(linesOf)];
    expect(new Set(all).size).toBe(all.length);
    // The Compdata view reads the files its own way (model/compdata.ts): the lines that are the competition's own.
    const comp = b.ctx.model.nodes.get(resolvePath(b.ctx.model, b.path!)!)!;
    const view = compdataView(b.ctx, comp).flatMap((f) => f.lines.filter((l) => !l.pointsHere).map((l) => `${f.file}:${l.line}:${l.text}`));
    expect([...all].sort()).toEqual([...view].sort());
    expect(rows.total).toBe(all.length);
  });

  it.each(boards)('$name: the lists add up, file by file, to what "Writes on export" counts', ({ step, counts, own, total }) => {
    const b = board([step]);
    const rows = listed(b.rows);
    expect(rows.files).toEqual(b.vm.open!.writes);
    expect(Object.fromEntries(b.o.blocks.map((block) => [block.id, rowsOfBlock(rows, block.id).count]))).toEqual(counts);
    expect(rows.competition.count).toBe(own);
    expect(rows.total).toBe(total);
    expect(Object.values(counts).reduce((n, c) => n + c, 0) + own).toBe(total);
    // A list's own count is its files' counts, and a file's count its lines.
    for (const list of [rows.competition, ...rows.blocks.values()]) {
      expect(list.files.reduce((n, f) => n + f.count, 0)).toBe(list.count);
      for (const f of list.files) expect(f.groups.reduce((n, g) => n + g.lines.length, 0)).toBe(f.count);
    }
  });

  it('gives every line the number it has in its file, and the block it names', () => {
    const b = board([scottishCup('Thistle Cup')]);
    const rows = listed(b.rows);
    const files = buildFiles(b);
    for (const list of [rows.competition, ...rows.blocks.values()]) {
      for (const f of list.files) for (const g of f.groups) for (const l of g.lines) expect(files[f.file]![l.line - 1]).toBe(l.text);
    }
    // The pot's clubs go to the first round and to the quarter-finals; the final's first place is the title.
    const names = (block: string, file: string): string[] => rowsOfBlock(rows, block).files.find((f) => f.file === file)!.groups.flatMap((g) => g.lines.map((l) => l.also ?? '-'));
    expect(names('pot', 'advancement')).toEqual(['r1', 'r1', 'r1', 'r1', 'r1', 'r1', 'r1', 'r1', 'qf', 'qf', 'qf', 'qf']);
    expect(names('league', 'tasks')).toEqual(['pot']);
    expect(names('f', 'settings')).toEqual(['-', '-', '-', 'title']);
    expect(names('qf', 'standings').every((also) => also === '-')).toBe(true);
  });

  it('lists the blocks in the order the clubs go through them', () => {
    expect(rowOrder(scottishCupBoard().options)).toEqual(['league', 'pot', 'r1', 'qf', 'sf', 'f', 'title']);
    expect(rowOrder(ligaMxAperturaBoard().options)).toEqual(['liga', 'table', 'playin', 'eighth', 'qf', 'sf', 'f', 'title']);
    // An entry stands before the block it fills and an exit after the block it leaves, wherever they are in the design.
    const blocks: Block[] = [
      { id: 'title', type: 'exit', exit: 'champion' }, { id: 'table', type: 'table', clubs: 12, games: 2 },
      { id: 'clubs', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'loose', type: 'exit', exit: 'relegation' },
    ];
    const wires: BlockWire[] = [{ id: 'w1', from: 'clubs', to: 'table' }, { id: 'w2', from: 'table', to: 'title', first: 1, count: 1 }];
    expect(rowOrder({ ...scottishCupBoard().options, blocks, wires })).toEqual(['clubs', 'table', 'title', 'loose']);
  });
});

/** The files an export of the board's project writes, line by line. */
function buildFiles(b: ReturnType<typeof opened>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const model = b.ctx.model;
  out.compobj = model.nodeList.map((n) => (n.raw ?? [String(n.id), String(n.level), n.short, n.long, String(n.parent), ...n.extra]).join(','));
  for (const [file, list] of Object.entries(model.rows)) out[file] = list.map((row) => row.join(','));
  return out;
}

describe('where a row of a board is in the stock files', () => {
  it('names the competition the same row is in, with a way to its lines', () => {
    const b = board([scottishCup('Thistle Cup')]);
    const rows = listed(b.rows);
    // A round of the Scottish Cup, built again: its rows are the Scottish Cup's own but for the day it is played on.
    expect(sourcesOf(rowsOfBlock(rows, 'qf'))).toEqual([
      'compobj = Scottish Cup', 'settings = Scottish Cup', 'standings = Scottish Cup', 'advancement = Scottish Cup', 'schedule ~ Scottish Cup', 'objectives = Scottish Cup',
    ]);
    // The setup stage's name is the FA Cup's: the Scottish Cup's own setup stage has none.
    expect(sourcesOf(rowsOfBlock(rows, 'pot'))).toEqual([
      'compobj = Emirates FA Cup', 'compobj = Scottish Cup', 'settings = Scottish Cup', 'standings = Scottish Cup', 'advancement = Scottish Cup',
    ]);
    // Its number and its name are its own; a place of last season's table that nobody is known for is written as the EC Qualifiers have it.
    expect(sourcesOf(rows.competition)).toEqual(['compobj ~ Scottish Cup', 'settings ~ Scottish Cup', 'settings = Scottish Cup', 'initteams = EC Qualifiers', 'compids = Scottish Cup']);
    const source = (block: string, file: string): RowSourceVM[] => rowsOfBlock(rows, block).files.find((f) => f.file === file)!.groups.map((g) => g.source);
    expect(source('qf', 'settings')).toEqual([{ kind: 'same', name: 'Scottish Cup', href: '#/competition/UEFA/SCOT/C219?view=data', row: '', otherKind: null }]);
    // A row like it: the stock row is given as it is written there.
    expect(source('qf', 'schedule')[0]).toMatchObject({ kind: 'like', name: 'Scottish Cup', href: '#/competition/UEFA/SCOT/C219?view=data', otherKind: null });
    expect(source('qf', 'schedule')[0]!.row).toMatch(/^\d+,\d+,1,\d+,\d+,\d+$/);
    expect(rows.competition.files[1]!.groups[0]!.source.row).toMatch(/^\d+,asset_id,219$/);
  });

  it('never names a competition the project built', () => {
    const { state, working } = built([scottishCup('Thistle Cup'), scottishCup('Heather Cup', 9006)]);
    for (const id of ['d1', 'd2']) {
      const rows = listed(opened(state, working, id).rows);
      const names = new Set([rows.competition, ...rows.blocks.values()].flatMap((list) => list.files.flatMap((f) => f.groups.map((g) => g.source.name))));
      expect([...names].sort()).toEqual(['EC Qualifiers', 'Emirates FA Cup', 'Scottish Cup']);
    }
    // Told nothing about the other design, the second cup would find its days in the first: both have CompForge's own calendar.
    const second = opened(state, working, 'd2');
    const blind = listed(boardRowsView(second.ctx, second.o, second.path, { own: [] }));
    expect(sourcesOf(rowsOfBlock(blind, 'qf'))).toContain('schedule = Thistle Cup');
    expect(sourcesOf(rowsOfBlock(listed(second.rows), 'qf'))).toContain('schedule ~ Scottish Cup');
  });

  it('says so when stock only has the row on another kind of stage', () => {
    // A group stage of a board has the six tie-breakers of a league table; no group stage of stock has the sixth.
    const groups: Pick<BlocksOptions, 'blocks' | 'wires' | 'compType'> = {
      compType: 'CUP',
      blocks: [
        { id: 'clubs', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'pot', type: 'pot', clubs: 12, drawn: false },
        { id: 'groups', type: 'groups', groups: 4, size: 3, games: 1 }, { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' },
        { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' }, { id: 'title', type: 'exit', exit: 'champion' },
      ],
      wires: [
        { id: 'w1', from: 'clubs', to: 'pot' }, { id: 'w2', from: 'pot', to: 'groups' }, { id: 'w3', from: 'groups', to: 'sf', first: 1, count: 4 },
        { id: 'w4', from: 'sf', to: 'f', first: 1, count: 2 }, { id: 'w5', from: 'f', to: 'title', first: 1, count: 1 },
      ],
    };
    const b = board([['blocks', 'UEFA/SCOT', named('Group Cup', groups)]]);
    const other = rowsOfBlock(listed(b.rows), 'groups').files.find((f) => f.file === 'settings')!.groups.filter((g) => g.source.otherKind !== null);
    expect(other.map((g) => [g.source.kind, g.source.name, g.source.otherKind, g.lines.map((l) => l.text.replace(/^\d+,/, ''))])).toEqual([
      ['same', 'Premier League', 'stage', ['standings_sort,H2HGOALSAWAY']],
    ]);
    expect(b.inspector('groups')).toContain('The same row is in Premier League , on another kind of stage.');
  });
});

describe('the rows in the inspector of a picked block', () => {
  const b = board([scottishCup('Thistle Cup')]);

  it('counts its lines, file by file, and lists them under the stock competition they are in', () => {
    const page = b.inspector('qf');
    expect(page).toContain('Rows it writes: 28 lines +5 compobj +6 settings +8 standings +4 advancement +1 schedule +4 objectives');
    expect(page).toContain('compobj.txt the competition tree · 5 lines The same 5 rows are in Scottish Cup .');
    expect(page).toMatch(/\d+ \d+,4,S3,FCE_Quarter_Finals,\d+ \d+ \d+,5,G1, ,\d+/);
    expect(page).toContain('settings.txt rules · 6 lines The same 6 rows are in Scottish Cup .');
    expect(page).toMatch(/\d+,match_stagetype,KO1LEG \d+ \d+,match_matchsituation,QUARTER \d+ \d+,num_games,1/);
    // Four lines of a kind are shown until "Show all".
    expect(page).toContain('and 1 more line Show all 5 lines');
    expect(page).toContain('and 4 more lines Show all 8 lines');
    // A row whose value is the board's own says which stock row it is like.
    expect(page).toMatch(/schedule\.txt fixture calendar · 1 line Like \d+,\d+,1,4,8,1500 in Scottish Cup : the value here is this board's own\. \d+ \d+,\d+,1,4,4,1500/);
    expect(page).toContain('objectives.txt board objectives · 4 lines The same 4 rows are in Scottish Cup .');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('links a source to its lines in the files, and a line to the block it names', () => {
    const html = b.html({ kind: 'block', id: 'qf' });
    expect(html).toContain('<a href="#/competition/UEFA/SCOT/C219?view=data" title="Its lines in the files">Scottish Cup</a>');
    // The winners of the quarter-finals go to the semi-finals: each of the four lines says so.
    expect(html.match(/<button type="button" class="brows-also" title="Open that block">→ <!-- -->Semi-finals<\/button>/g)).toHaveLength(4);
    expect(b.html({ kind: 'block', id: 'league' })).toMatch(/,start,FillFromLeague,\d+,50,0,0<!-- -->  <button type="button" class="brows-also" title="Open that block">→ <!-- -->Pot<\/button>/);
  });

  it('lists after them the lines other blocks write about it, by the block that writes them', () => {
    const page = b.inspector('qf');
    expect(page).toContain('Rows other blocks write about it: 8 lines Written by Pot : advancement');
    expect(page).toMatch(/Written by Pot : (advancement +\d+ \d+,[1-4],\d+,1 ){4}Written by Round 1 : (advancement +\d+ \d+,1,\d+,2 ){4}/);
    // It is folded away under a block that has lines of its own.
    expect(b.html({ kind: 'block', id: 'qf' })).toContain('<details class="brows-about"><summary>');
    expect(b.inspector('pot')).toMatch(/Rows other blocks write about it: 1 line Written by Scottish Prem : tasks +\d+ \d+,start,FillFromLeague,\d+,50,0,0/);
    // An entry is written about by nobody.
    expect(b.inspector('league')).not.toContain('Rows other blocks write about it');
  });

  it('says what an exit stands for, which the block it leaves writes', () => {
    const page = b.inspector('title');
    expect(page).toContain('Rows it writes: none No line of its own. That these places are the champion is written on the block they are places of.');
    expect(page).toMatch(/Rows other blocks write about it: 1 line Written by Final : settings +\d+ \d+,info_slot_champ,1/);
    // With nothing of its own to show, what is written about it is open.
    expect(b.html({ kind: 'block', id: 'title' })).toContain('<details class="brows-about" open=""><summary>');
  });

  it('gives the league above to the first exit that names it, and says so on the next', () => {
    const zoned: Pick<BlocksOptions, 'blocks' | 'wires'> = {
      blocks: [
        { id: 'clubs', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'table', type: 'table', clubs: 12, games: 2 },
        { id: 'top', type: 'exit', exit: 'champion' }, { id: 'up', type: 'exit', exit: 'promotion', league: 13 },
        { id: 'upPo', type: 'exit', exit: 'promotionPlayoff', league: 13 }, { id: 'down', type: 'exit', exit: 'relegation', league: 14 },
      ],
      wires: [
        { id: 'w1', from: 'clubs', to: 'table' }, { id: 'w2', from: 'table', to: 'top', first: 1, count: 1 }, { id: 'w3', from: 'table', to: 'up', first: 1, count: 2 },
        { id: 'w4', from: 'table', to: 'upPo', first: 3, count: 2 }, { id: 'w5', from: 'table', to: 'down', first: 11, count: 2 },
      ],
    };
    const league = board([['blocks', 'UEFA/SCOT', named('Zoned league', zoned)]]);
    const rows = listed(league.rows);
    const text = (id: string): string[] => linesOf(rowsOfBlock(rows, id)).map((l) => l.replace(/^(\w+):\d+:\d+,/, '$1 '));
    expect(text('up')).toEqual(['settings info_league_promo,13']);
    expect(text('down')).toEqual(['settings info_league_releg,14']);
    expect(text('upPo')).toEqual([]);
    expect(text('top')).toEqual([]);
    const about = (id: string): string[] => rowsOfBlock(rows, id).about.flatMap((a) => a.lines.map((l) => `${a.by}: ${l.text.replace(/^\d+,/, '')}`));
    // What a place means is written on the table, a slot row and a label row for each place.
    expect(about('top')).toEqual(['table: info_slot_champ,1', 'table: info_label_slot_champ,1']);
    expect(about('up')).toEqual(['table: info_slot_promo,1', 'table: info_slot_promo,2', 'table: info_label_slot_promo,1', 'table: info_label_slot_promo,2']);
    expect(about('upPo')).toEqual([
      'table: info_slot_promo_poss,3', 'table: info_slot_promo_poss,4', 'table: info_label_slot_promo_playoff,3', 'table: info_label_slot_promo_playoff,4',
      'up: info_league_promo,13',
    ]);
    expect(about('down')).toEqual(['table: info_slot_releg,11', 'table: info_slot_releg,12', 'table: info_label_slot_releg,11', 'table: info_label_slot_releg,12']);
    expect(league.inspector('up')).toMatch(/Rows it writes: 1 line \+1 settings settings\.txt rules · 1 line The same row is in EFL Championship \. \d+ \d+,info_league_promo,13/);
    const second = league.inspector('upPo');
    expect(second).toContain('Rows it writes: none No line of its own: it names no league, or another exit names the same one first.');
    expect(second).toMatch(/Rows other blocks write about it: 5 lines Written by League : .*Written by Promoted to Premier League : settings +\d+ \d+,info_league_promo,13/);
    // Every line is still in one list only.
    expect([...rows.blocks.values()].reduce((n, list) => n + list.count, 0) + rows.competition.count).toBe(rows.total);
  });
});

describe('the rows on the form of the competition itself', () => {
  it('counts every block, and lists the lines that are no block\'s', () => {
    const b = board([scottishCup('Thistle Cup')]);
    const page = b.form();
    expect(page).toContain('Rows by block: 115 lines');
    for (const line of [
      'Scottish Prem Entry · from league 1 line', 'Pot Draw / pots 27 lines', 'Round 1 Knockout round 24 lines', 'Quarter-finals Knockout round 28 lines',
      'Semi-finals Knockout round 16 lines', 'Final Knockout round 13 lines', 'Champion Exit · title no line of its own',
    ]) expect(page).toContain(line);
    expect(page).toContain('The competition itself: 6 lines +1 compobj +2 settings +2 initteams +1 compids');
    expect(page).toMatch(/Like \d+,asset_id,219 in Scottish Cup : the value here is this board's own\. \d+ \d+,asset_id,9005 The same row is in Scottish Cup \. \d+ \d+,comp_type,CUP/);
    expect(page).toContain('Together they are every line of the competition, none twice. Pick a block to see its lines and where each is in the stock files.');
    expect(page).not.toContain('also counts');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('says how many lines of other competitions "Writes on export" counts besides', () => {
    // A super cup that takes the cup's two finalists: its two fill rows point at the cup.
    const { state, working } = built([scottishCup('Thistle Cup'), ['superCup', 'UEFA/SCOT', named('Thistle Shield', { from: [{ comp: 'UEFA/SCOT/C9005', places: 2 }] })]]);
    const b = opened(state, working);
    const counted = b.vm.open!.writes.reduce((n, w) => n + w.lines, 0);
    expect(listed(b.rows).total).toBe(115);
    expect(counted).toBeGreaterThan(115);
    expect(b.form()).toContain(`"Writes on export" also counts ${counted - 115 === 1 ? '1 line' : `${counted - 115} lines`} of other competitions that point at this one.`);
  });

  it('is on the Builder screen, under the settings of a board that is built', () => {
    const { state, working } = built([handBuilt]);
    const page = visibleText(renderToString(<BuilderScreen ctx={workingCtx(working)} state={state} working={working} openId="d1" home="UEFA/SCOT" onChange={() => {}} />));
    expect(page).toContain('Rows by block: 63 lines Scottish Premiership Entry · from league 1 line League League table 54 lines Champion Exit · title no line of its own The competition itself: 8 lines');
    // "Writes on export" counts the whole competition, as before.
    expect(page).toContain('Writes on export: +3 compobj +13 settings +12 standings +22 schedule +7 tasks +4 initteams +1 objectives +1 compids');
  });
});

describe('a board whose rows cannot be listed', () => {
  it('says that an unfinished board has none yet', () => {
    const b = board([['blocks', 'UEFA/SCOT', options({ wires: [] })]]);
    expect(b.path).toBeNull();
    expect(b.rows).toEqual({ state: 'unbuilt' });
    expect(b.inspector('b2')).toContain('Rows it writes Listed once the board is finished and built.');
    expect(b.form()).toContain('Rows by block Listed once the board is finished and built.');
    expect(rowsOfBlock(b.rows, 'b2')).toMatchObject({ count: 0, files: [] });
  });

  it('says why when the competition was simplified since', () => {
    // A league whose clubs pass through a pot that only copies them on: entry, pot, pot, table (simplify-project.test.ts).
    const passing: Pick<BlocksOptions, 'blocks' | 'wires'> = {
      blocks: [
        { id: 'b1', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'b2', type: 'pot', clubs: 12, drawn: false }, { id: 'b3', type: 'pot', clubs: 12, drawn: false },
        { id: 'b4', type: 'table', clubs: 12, games: 2 }, { id: 'b5', type: 'exit', exit: 'champion' },
      ],
      wires: [{ id: 'w1', from: 'b1', to: 'b2' }, { id: 'w2', from: 'b2', to: 'b3' }, { id: 'w3', from: 'b3', to: 'b4' }, { id: 'w4', from: 'b4', to: 'b5', first: 1, count: 1 }],
    };
    const made = built([['blocks', 'UEFA/SCOT', options(passing)]]);
    expect(listed(opened(made.state, made.working).rows).total).toBe(117);
    const path = 'UEFA/SCOT/C9005';
    const state = withSimplified(made.state, { competition: path, removes: [`${path}/S2`, `${path}/S2/G1`] }, { at: '2026-12-07T10:00:00', name: 'New competition', objects: 2, lines: 27, retargeted: 12 });
    const working = buildWorking(stockWorkspace(), state);
    expect(working.simplified).toMatchObject([{ competition: path, error: null }]);
    const b = opened(state, working);
    expect(b.rows).toEqual({ state: 'changed', why: 'the competition was simplified, so it is not as the board builds it any more. Undo the simplification to list them again' });
    expect(b.inspector('b3')).toContain('Rows it writes Not listed: the competition was simplified, so it is not as the board builds it any more. Undo the simplification to list them again.');
    expect(b.form()).toContain('Rows by block Not listed: the competition was simplified');
    // Not told about the simplification, it still lists nothing: the engine finds a stage short.
    expect(boardRowsView(b.ctx, b.o, b.path)).toEqual({ state: 'changed', why: 'the competition has 2 stages and the board has 3, so it is not as the board builds it' });
  });
});
