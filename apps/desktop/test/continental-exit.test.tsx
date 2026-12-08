/**
 * A continental exit of a board, in the app (CLAUDE.md section 7; Samer, 7 Dec 2026: "Exit adds
 * the way in"): the block and its wires, the competitions of the project it can lead into, the
 * row it asks of that competition and the click that puts it there, what the Builder says about
 * it, the order the designs are built in, and the card on the league's own screen. What the
 * exit means in the files is in the engine's tests (templates-blocks.test.ts).
 */
import { resolvePath, SEASON, type Block, type BlocksOptions, type BlockWire, type ContinentalLabel, type ExitBlock, type FillSpec } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { boardRowsView } from '../src/model/block-rows.ts';
import { blocksFlow } from '../src/model/blocks-flow.ts';
import { builderView } from '../src/model/builder.ts';
import { competitionView } from '../src/model/competition.ts';
import { continentalExitView, type ContinentalExitVM } from '../src/model/continental.ts';
import type { Ctx } from '../src/model/context.ts';
import { teamName } from '../src/model/names.ts';
import { nationView } from '../src/model/world.ts';
import { addBlock, BLOCK_PALETTE, connect, makeBlock, nextBlockId } from '../src/project/blocks.ts';
import { addWayIn, continentalTarget, continentalTargets, wayInState, withWayIn } from '../src/project/continental.ts';
import {
  buildOrder, parseProjectState, readsOf, removeDesign, updateDesign, wayInList, withLastSeason, withWayInList,
  type Design, type ProjectState,
} from '../src/project/design.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { PickedInspector } from '../src/ui/BlocksEditor.tsx';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { named, options, projectOf, workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const base = stockWorkspace();
const DEFAULTS = { league: 50, clubs: 12 };
type Board = Extract<Design, { kind: 'blocks' }>;
interface Project { state: ProjectState; working: Working; ctx: Ctx }

const project = (state: ProjectState): Project => {
  const working = buildWorking(base, state);
  return { state, working, ctx: workingCtx(working) };
};
const boardOf = (state: ProjectState, id = 'd1'): Board => {
  const design = state.designs.find((d) => d.id === id);
  if (design?.kind !== 'blocks') throw new Error(`${id} is not a board`);
  return design;
};
const fillOf = (state: ProjectState, id: string, part = 0): readonly FillSpec[] => wayInList(state.designs.find((d) => d.id === id)!, part)!;
const builtPath = (p: Project, id = 'd1'): string | null => p.working.designs.find((d) => d.id === id)!.path;
const errors = (p: Project): string[] => p.working.issues.filter((i) => i.sev === 'error').map((i) => `${i.code}: ${i.msg}`);
const wires = (o: BlocksOptions): string[] => o.wires.map((w) => `${w.from}>${w.to}${w.first === undefined ? '' : ` ${w.first}+${w.count}`}`);
const wire = (from: string, to: string, first?: number, count?: number): BlockWire => ({ id: `${from}-${to}`, from, to, ...(first !== undefined ? { first, count } : {}) });
/** A team of the game by the name the screens show. */
const teamId = (name: string): number => {
  const ctx = stockCtx();
  const id = [...ctx.teams.keys()].find((t) => teamName(ctx, t) === name);
  if (id === undefined) throw new Error(`no team is called ${name}`);
  return id;
};

/** What a new "From blocks" design in Scotland starts as: the league's clubs in one table, with a champion. */
const start = (): BlocksOptions => ({
  assetId: 9005, compType: 'LEAGUE', leagueId: 50, season: SEASON.JUL, yearReal: 2026,
  blocks: [{ id: 'b1', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'b2', type: 'table', clubs: 12, games: 2 }, { id: 'b3', type: 'exit', exit: 'champion' }],
  wires: [{ id: 'w1', from: 'b1', to: 'b2' }, { id: 'w2', from: 'b2', to: 'b3', first: 1, count: 1 }],
});

/** A cup of the Scottish league's twelve clubs: a pot, a first round of eight, quarter-finals, semi-finals and a final whose winner leads on. */
const cupBoard = (assetId: number, exit: Partial<ExitBlock> = {}): BlocksOptions => ({
  assetId, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
  blocks: [
    { id: 'e', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'pot', type: 'pot', clubs: 12, drawn: false },
    { id: 'r1', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' }, { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'halves' },
    { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'inOrder' }, { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
    { id: 'cont', type: 'exit', exit: 'continental', ...exit },
  ],
  wires: [wire('e', 'pot'), wire('pot', 'r1', 5, 8), wire('pot', 'qf', 1, 4), wire('r1', 'qf', 1, 4), wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'cont', 1, 1)],
});

/**
 * A league from blocks in Scotland (d1, `UEFA/SCOT/C9005`) and a league phase under UEFA (d2,
 * `UEFA/C9006`): the league's top two are wired into a continental exit that leads into the cup.
 */
function leading(change: (o: BlocksOptions) => BlocksOptions = (o) => o): ProjectState {
  const made = projectOf([['blocks', 'UEFA/SCOT', named('Hand-built league')], ['leaguePhase', 'UEFA', named('Big Cup')]]);
  let o = boardOf(made).options;
  o = addBlock(o, makeBlock(o, 'continental', { ...DEFAULTS, into: 'UEFA/C9006' }));
  o = connect(o, 'b2', 'b4').options;
  return updateDesign(made, 'd1', (d) => ({ ...d, options: change(o) }) as Design);
}

/** A cup from blocks in Scotland (d1) whose winner leads into a league phase under UEFA (d2). */
function winning(exit: Partial<ExitBlock> = { into: 'UEFA/C9006', backupLeague: 50 }): ProjectState {
  return projectOf([
    ['blocks', 'UEFA/SCOT', (d) => ({ ...d, name: 'Thistle Cup', options: cupBoard(9005, exit) }) as Design],
    ['leaguePhase', 'UEFA', named('Big Cup')],
  ]);
}

const exitView = (p: Project, block = 'b4'): ContinentalExitVM => {
  const design = boardOf(p.state);
  return continentalExitView(p.ctx, p.state, design, design.options, design.options.blocks.find((b) => b.id === block) as ExitBlock, builtPath(p));
};

/** The Builder with one design open, as text. */
const builder = (p: Project, open: string): string =>
  visibleText(renderToString(<BuilderScreen ctx={p.ctx} state={p.state} working={p.working} openId={open} home="UEFA/SCOT" onChange={() => {}} />));

/** The exit's form as the Builder shows it when the block is picked. */
const form = (p: Project, block = 'b4'): string => {
  const design = boardOf(p.state);
  const vm = builderView(p.ctx, p.state, p.working, 'd1');
  return visibleText(renderToString(
    <PickedInspector
      ctx={p.ctx} vm={vm} options={design.options} flow={blocksFlow(p.ctx, design.options)} setOptions={() => {}} onPick={() => {}} picked={{ kind: 'block', id: block }}
      self={builtPath(p)} rows={boardRowsView(p.ctx, design.options, builtPath(p), { own: p.working.designs.flatMap((d) => d.paths), simplified: false })}
      continental={{ view: (b) => continentalExitView(p.ctx, p.state, design, design.options, b, builtPath(p)), add: () => {} }}
    />,
  ));
};

describe('a continental exit on a board: the block', () => {
  it('is on the palette of a league and of a cup, last among the exits', () => {
    const item = BLOCK_PALETTE.at(-1)!;
    expect(item).toMatchObject({ kind: 'continental', label: 'Exit · continental', swatch: 'exit' });
    expect(item.only).toBeUndefined();
    expect(item.about).toContain('The row that brings them in is added to that cup.');
  });

  it('starts with where it leads when that is given, and in a cup with the league to fall back on', () => {
    expect(makeBlock(start(), 'continental', DEFAULTS)).toEqual({ id: 'b4', type: 'exit', exit: 'continental' });
    expect(makeBlock(start(), 'continental', { ...DEFAULTS, into: 'UEFA/C9006' })).toEqual({ id: 'b4', type: 'exit', exit: 'continental', into: 'UEFA/C9006' });
    expect(makeBlock(start(), 'continental', { ...DEFAULTS, into: '' })).toEqual({ id: 'b4', type: 'exit', exit: 'continental' });
    // A league falls back on the league it is played in; a cup is played in none, so it starts with the country's own.
    const cup = cupBoard(9005);
    expect(makeBlock(cup, 'continental', DEFAULTS)).toEqual({ id: nextBlockId(cup), type: 'exit', exit: 'continental', backupLeague: 50 });
    expect(makeBlock(cup, 'continental', { league: 0, clubs: 16 })).toEqual({ id: nextBlockId(cup), type: 'exit', exit: 'continental' });
  });

  it('takes the top of a table, whatever else those places mean, and carries on below another continental exit', () => {
    let o = addBlock(start(), makeBlock(start(), 'continental', DEFAULTS));
    o = connect(o, 'b2', 'b4').options;
    expect(wires(o).at(-1)).toBe('b2>b4 1+2');
    // The champion's place is a continental place too, and so can a promotion place be: the three sorts are counted apart.
    o = addBlock(o, makeBlock(o, 'promotion', DEFAULTS));
    o = connect(o, 'b2', 'b5').options;
    expect(wires(o).at(-1)).toBe('b2>b5 1+2');
    // A second continental exit carries on below the first: a place leads into one continental competition.
    o = addBlock(o, makeBlock(o, 'continental', DEFAULTS));
    expect(wires(connect(o, 'b2', 'b6').options).at(-1)).toBe('b2>b6 3+2');
  });

  it('takes of a knockout round its winner, and nothing of a pot', () => {
    const final = addBlock(start(), { id: 'f', type: 'knockout', ties: 1, legs: 2, pairing: 'seeded' });
    const o = addBlock(final, makeBlock(final, 'continental', DEFAULTS));
    expect(wires(connect(o, 'f', 'b4').options).at(-1)).toBe('f>b4 1+1');
    const cup = cupBoard(9005);
    expect(connect({ ...cup, wires: cup.wires.filter((w) => w.to !== 'cont') }, 'pot', 'cont')).toMatchObject({ wire: null, why: 'an exit takes places of a league table or of a knockout round' });
  });

  it('is named on the board by where it leads, in the colour of a continental place', () => {
    const p = project(leading());
    const { vm, report } = blocksFlow(p.ctx, boardOf(p.state).options);
    expect(report.ok).toBe(true);
    expect(vm.blocks.find((b) => b.key === 'b4')).toMatchObject({ kind: 'exit', band: 'exit', label: 'Exit · continental', title: 'Into Big Cup', sub: '1st – 2nd', tone: 'continental-1' });
    expect(vm.wires.find((w) => w.to === 'b4')).toMatchObject({ from: 'b2', tone: 'continental-1', count: 2 });
    // The title says more than a continental place: the first place stays the champion's.
    expect(vm.blocks.find((b) => b.key === 'b2')!.dots.slice(0, 3)).toEqual(['champion', 'continental-1', 'neutral']);
    // While no competition is picked it is a continental place and says what is missing; one that cannot be built is named by its number.
    const loose = blocksFlow(p.ctx, { ...boardOf(p.state).options, blocks: boardOf(p.state).options.blocks.map((b) => (b.id === 'b4' ? { id: 'b4', type: 'exit', exit: 'continental' } : b)) as Block[] });
    expect(loose.vm.blocks.find((b) => b.key === 'b4')).toMatchObject({ title: 'Continental place', problem: 'pick the competition its places lead into' });
    const unbuilt = blocksFlow(stockCtx(), boardOf(p.state).options);
    expect(unbuilt.vm.blocks.find((b) => b.key === 'b4')!.title).toBe('Into C9006');
  });

  it('is saved and read back as it was', () => {
    const state = winning();
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseProjectState(JSON.parse(JSON.stringify(leading())))).toEqual(leading());
  });
});

describe('the competitions a continental exit can lead into', () => {
  const state = projectOf([
    ['blocks', 'UEFA/SCOT', named('Hand-built league')],
    ['leaguePhase', 'UEFA', named('Big Cup')],
    ['groupsKnockout', 'UEFA', named('Group Cup')],
    ['cupPair', 'UEFA', named('Upper Cup')],
    ['blocks', 'UEFA', named('Block Cup')],
    ['cup', 'UEFA/SCOT', named('Thistle Cup')],
    ['leaguePhase', 'UEFA/ENGL', named('Home Phase')],
    ['superCup', 'UEFA', named('Shield')],
  ]);

  it('are the competitions of other designs that sit under no nation and take their clubs by ways in', () => {
    expect(continentalTargets(state, 'd1')).toEqual([
      { design: 'd2', part: 0, path: 'UEFA/C9006', name: 'Big Cup', ways: 'list' },
      { design: 'd3', part: 0, path: 'UEFA/C9007', name: 'Group Cup', ways: 'list' },
      // Two cups that hang together are two competitions, each with a list of its own.
      { design: 'd4', part: 0, path: 'UEFA/C9008', name: 'Upper Cup', ways: 'list' },
      { design: 'd4', part: 1, path: 'UEFA/C9009', name: 'New lower cup', ways: 'list' },
      // A cup from blocks keeps its ways in as entry blocks. It is there while it cannot be built yet.
      { design: 'd5', part: 0, path: 'UEFA/C9010', name: 'Block Cup', ways: 'board' },
    ]);
    // Not a cup of a country, not a league phase under a country, not a super cup; and never the design itself.
    expect(continentalTargets(state, 'd2').map((t) => t.path)).toEqual(['UEFA/C9007', 'UEFA/C9008', 'UEFA/C9009', 'UEFA/C9010']);
    expect(continentalTarget(state, 'd1', 'UEFA/C9009')).toMatchObject({ design: 'd4', part: 1 });
    expect(continentalTarget(state, 'd1', 'UEFA/SCOT/C9011')).toBeNull();
    expect(continentalTarget(state, 'd1', '')).toBeNull();
    expect(continentalTarget(state, 'd1', undefined)).toBeNull();
  });

  it('keep a list of ways in that a row can be put into: a group cup of whole leagues has the list that says the same', () => {
    const cup = (id: string): Design => state.designs.find((d) => d.id === id)!;
    expect(wayInList(cup('d2'), 0)).toEqual([{ league: 80 }, { league: 4 }, { league: 1 }]);
    expect(wayInList(cup('d4'), 1)).toEqual((cup('d4') as Extract<Design, { kind: 'cupPair' }>).options.lowerFill);
    expect(wayInList(cup('d4'), 2)).toBeNull();
    for (const id of ['d1', 'd5', 'd6', 'd8']) expect(wayInList(cup(id), 0), id).toBeNull();
    // A group cup in a country takes whole leagues by round (`enter`): the same as rows.
    const home = projectOf([['groupsKnockout', 'UEFA/ENGL']]).designs[0] as Extract<Design, { kind: 'groupsKnockout' }>;
    expect(home.options.fill).toBeUndefined();
    expect(wayInList(home, 0)).toEqual(home.options.enter.map((e) => ({ league: e.league })));
    const set = withWayInList(home, 0, [{ league: 50, top: 2, cap: 2 }, { league: 13 }]) as typeof home;
    expect(set.options.fill).toEqual([{ league: 50, top: 2, cap: 2 }, { league: 13 }]);
    // A format that keeps no list is left as it is.
    expect(withWayInList(cup('d6'), 0, [{ league: 13 }])).toBe(cup('d6'));
  });
});

describe('the row a continental exit asks for', () => {
  const capped: FillSpec = { league: 50, top: 2, cap: 2 };
  const winner: FillSpec = { comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50 };
  const whole: FillSpec[] = [{ league: 80 }, { league: 4 }, { league: 1 }];

  it('is looked for by its league, or by the competition whose winner it takes', () => {
    expect(wayInState(whole, capped)).toEqual({ kind: 'missing' });
    expect(wayInState([...whole, capped], capped)).toEqual({ kind: 'there', index: 3 });
    // Two rows for the league that ask for as many clubs between them say the same.
    expect(wayInState([{ league: 50, top: 1, cap: 3 }, ...whole, { league: 50, top: 1, cap: 3 }], capped)).toEqual({ kind: 'there', index: 0 });
    expect(wayInState([{ league: 50, top: 3, cap: 3 }], capped)).toEqual({ kind: 'differs', index: 0, has: { league: 50, top: 3, cap: 3 } });
    expect(wayInState([{ league: 50, top: 1, cap: 3 }, { league: 50, top: 2, cap: 3 }], capped)).toEqual({ kind: 'several', rows: 2 });
    // A whole league, or another league's row, is not the row.
    expect(wayInState([{ league: 50 }, { league: 13, top: 2, cap: 2 }], capped)).toEqual({ kind: 'missing' });

    expect(wayInState(whole, winner)).toEqual({ kind: 'missing' });
    expect(wayInState([winner, ...whole], winner)).toEqual({ kind: 'there', index: 0 });
    expect(wayInState([{ comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 13 }], winner)).toMatchObject({ kind: 'differs', index: 0 });
    expect(wayInState([{ comp: 'UEFA/SCOT/C9005', places: 2 }], winner)).toMatchObject({ kind: 'differs' });
    expect(wayInState([{ comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50, backupOwnLeague: true }], winner)).toMatchObject({ kind: 'differs' });
    expect(wayInState([{ comp: 'UEFA/SCOT/C9005', places: 2 }, { comp: 'UEFA/SCOT/C9005', places: 1 }], winner)).toEqual({ kind: 'several', rows: 2 });
    expect(wayInState([{ comp: 'UEFA/SCOT/C9011', places: 1, backupLeague: 50 }], winner)).toEqual({ kind: 'missing' });
  });

  it('goes in front of the rows that bring a whole league, so it has a place', () => {
    expect(withWayIn(whole, capped)).toEqual([capped, ...whole]);
    expect(withWayIn(whole, winner)).toEqual([winner, ...whole]);
    // After the rows that name their clubs or read a table: those come first in stock's own lists.
    const holder: FillSpec = { comp: '.', places: 1 };
    expect(withWayIn([holder, { teams: [1, 2] }, ...whole], winner)).toEqual([holder, { teams: [1, 2] }, winner, ...whole]);
    // With no whole league in the list it goes to the end.
    expect(withWayIn([holder], capped)).toEqual([holder, capped]);
    expect(withWayIn([], capped)).toEqual([capped]);
  });

  it('with a cap goes in front of a row that falls back on its league: the cap counts every club of the country', () => {
    // The cup winner's row first would put one Scottish club in, and "at most 2" would then bring one club of the league.
    expect(withWayIn([winner, ...whole], capped)).toEqual([capped, winner, ...whole]);
    expect(withWayIn([{ comp: 'UEFA/SCOT/C9011', places: 1, backupLeague: 13 }, winner], capped)).toEqual([{ comp: 'UEFA/SCOT/C9011', places: 1, backupLeague: 13 }, capped, winner]);
    // The winner's row then follows the league's.
    expect(withWayIn([capped, ...whole], winner)).toEqual([capped, winner, ...whole]);
  });

  it('changes the one row that says something else, and keeps a cap that was set by hand', () => {
    expect(withWayIn([...whole, { league: 50, top: 3, cap: 3 }], capped)).toEqual([...whole, capped]);
    // "1, at most 4" was not the exit's own cap: two clubs now, still at most four of the country.
    expect(withWayIn([{ league: 50, top: 1, cap: 4 }], capped)).toEqual([{ league: 50, top: 2, cap: 4 }]);
    // A cap below the new number of clubs would bring fewer than the exit says.
    expect(withWayIn([{ league: 50, top: 1, cap: 1 }], { league: 50, top: 3, cap: 3 })).toEqual([{ league: 50, top: 3, cap: 3 }]);
    expect(withWayIn([{ league: 50, top: 3, cap: 1 }], capped)).toEqual([{ league: 50, top: 2, cap: 2 }]);
    expect(withWayIn([{ comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 13 }, ...whole], winner)).toEqual([winner, ...whole]);
    // A list that has the row, or several rows of its kind, is left as it is.
    expect(withWayIn([capped, ...whole], capped)).toEqual([capped, ...whole]);
    const several: FillSpec[] = [{ league: 50, top: 1, cap: 3 }, { league: 50, top: 2, cap: 3 }];
    expect(withWayIn(several, capped)).toEqual(several);
  });

  it('is put into the list of the competition the exit leads into, and into nothing else', () => {
    const state = projectOf([
      ['blocks', 'UEFA/SCOT', named('Hand-built league')],
      ['leaguePhase', 'UEFA', named('Big Cup')],
      ['groupsKnockout', 'UEFA/ENGL', (d) => ({ ...d, parent: 'UEFA', name: 'Group Cup' })],
      ['cupPair', 'UEFA', named('Upper Cup')],
      ['blocks', 'UEFA', named('Block Cup')],
    ]);
    const target = (path: string) => continentalTarget(state, 'd1', path)!;
    const phase = addWayIn(state, target('UEFA/C9006'), capped);
    expect(fillOf(phase, 'd2')).toEqual([capped, ...whole]);
    expect(phase.designs.filter((d) => d.id !== 'd2')).toEqual(state.designs.filter((d) => d.id !== 'd2'));
    // A group cup of whole leagues gets its list, with the row in front.
    const group = state.designs[2] as Extract<Design, { kind: 'groupsKnockout' }>;
    expect(group.options.fill).toBeUndefined();
    const withGroup = addWayIn(state, target('UEFA/C9007'), capped);
    expect((withGroup.designs[2] as typeof group).options.fill).toEqual([capped, ...group.options.enter.map((e) => ({ league: e.league }))]);
    // The lower cup of a pair, and only that one.
    const pair = state.designs[3] as Extract<Design, { kind: 'cupPair' }>;
    const withLower = addWayIn(state, target('UEFA/C9009'), capped).designs[3] as typeof pair;
    expect(withLower.options.lowerFill).toEqual([capped, ...pair.options.lowerFill]);
    expect(withLower.options.upperFill).toEqual(pair.options.upperFill);
    // A cup from blocks keeps its ways in as blocks: nothing is put on another design's board.
    expect(target('UEFA/C9010').ways).toBe('board');
    expect(addWayIn(state, target('UEFA/C9010'), capped)).toEqual(state);
    // Pressing twice adds it once.
    expect(addWayIn(phase, target('UEFA/C9006'), capped)).toEqual(phase);
  });
});

describe('a continental exit in the Builder: the top of a league', () => {
  it('says which row it asks for and that the cup does not have it, with a button that adds it', () => {
    const p = project(leading());
    expect(p.working.designs.map((d) => [d.path, d.error])).toEqual([['UEFA/SCOT/C9005', null], ['UEFA/C9006', null]]);
    const view = exitView(p);
    expect(view.targets).toEqual([{ value: 'UEFA/C9006', label: 'Big Cup · UEFA/C9006' }]);
    expect(view.target).toEqual({ design: 'd2', part: 0, path: 'UEFA/C9006', name: 'Big Cup', ways: 'list', label: 'Big Cup', href: '#/builder/d2' });
    expect(view.gone).toBeNull();
    // The label next to its places (Samer, 8 Dec 2026: "Write the label"): place 1 is the champion's and keeps that label alone.
    const labelled = 'Next to 2nd it writes info_label_slot_acl, which the game\'s strings have as "Asia Continental Cup". '
      + '1st keeps the champion\'s label alone, as the champion\'s place does on stock\'s three Asian tables.';
    expect(view.ways).toEqual([{
      of: 'table', source: 'b2', places: [1, 2], fill: { league: 50, top: 2, cap: 2 },
      row: { words: 'The next 2 of Scottish Premiership, at most 2 of its country', action: 'FillFromLeagueMaxFromCountry', entry: 'Top N of league, cap per nation' },
      state: 'missing', has: null, rows: 0, brings: null, warn: null, labelWords: labelled,
    }]);
    expect(view.label).toEqual({
      value: '',
      choices: [
        { value: '', label: 'As stock writes it: acl next to places of a league table, uel next to the winner of a final' },
        { value: 'acl', label: 'Asia Continental Cup · info_label_slot_acl' },
        { value: 'uel', label: 'UEFA Europa League · info_label_slot_uel' },
        { value: 'none', label: 'No label' },
      ],
    });
    const page = form(p);
    for (const text of [
      'What happens to these clubs', 'Leads into', 'Big Cup · UEFA/C9006',
      // What is wired in, then what that asks of the cup.
      'What it is about 1st – 2nd of League × The way in it asks for 1st – 2nd of League',
      'The next 2 of Scottish Premiership, at most 2 of its country. It is written there as FillFromLeagueMaxFromCountry.',
      'Add it to the ways into Big Cup',
      'Nothing is written into Big Cup until you press it. The row goes in front of the rows that bring a whole league, so it has a place.',
      labelled,
      'Label next to these places',
      'The game has no text for an African cup, and a text changed in FET changes on every table that has the label.',
      'In this competition it writes the label next to its places and nothing else.',
      'No line of its own. The label next to its places is a line of the block they are places of (below), and its row is a line of the competition these places lead into (above).',
      // The label is a line of the table, which names the exit.
      'Rows other blocks write about it: 1 line',
    ]) expect(page).toContain(text);
    // A league falls back on its own league: nothing to pick while no final is wired in.
    expect(page).not.toContain('When the winner is in already');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('writes the label stock has for the same places, the one picked, or none (Samer, 8 Dec 2026: "Write the label")', () => {
    const labelsOf = (p: Project, path: string): string[] => {
      const id = String(resolvePath(p.ctx.model, path));
      return p.ctx.model.rows.settings.filter((r) => r[0] === id && r[1]!.startsWith('info_label_slot')).map((r) => `${r[1]},${r[2]}`);
    };
    const labelled = (label: ContinentalLabel | undefined) => (o: BlocksOptions): BlocksOptions => ({
      ...o, blocks: o.blocks.map((b) => (b.id === 'b4' && b.type === 'exit' ? (label === undefined ? b : { ...b, label }) : b)),
    });
    // The table of the league: the champion's place 1 keeps its own label alone, the 2nd gets acl.
    expect(labelsOf(project(leading()), 'UEFA/SCOT/C9005/S1/G1')).toEqual(['info_label_slot_champ,1', 'info_label_slot_acl,2']);
    expect(labelsOf(project(leading(labelled('uel'))), 'UEFA/SCOT/C9005/S1/G1')).toEqual(['info_label_slot_champ,1', 'info_label_slot_uel,2']);
    const none = project(leading(labelled('none')));
    expect(labelsOf(none, 'UEFA/SCOT/C9005/S1/G1')).toEqual(['info_label_slot_champ,1']);
    expect(exitView(none).label.value).toBe('none');
    expect(exitView(none).ways[0]!.labelWords).toBe('No label next to these places.');
    expect(form(none)).toContain('No line in this competition. Its row is a line of the competition these places lead into (above).');
    // The winner of a cup's final: uel, on the final's tie.
    const cup = project(winning());
    expect(errors(cup)).toEqual([]);
    expect(labelsOf(cup, 'UEFA/SCOT/C9005/S5/G1')).toEqual(['info_label_slot_uel,1']);
    const words = 'Next to the winner of the final it writes info_label_slot_uel, which the game\'s strings have as "UEFA Europa League".';
    expect(exitView(cup, 'cont').ways[0]!.labelWords).toBe(words);
    expect(form(cup, 'cont')).toContain(words);
  });

  it('once the row is there, says so and names the clubs it brings as the files stand', () => {
    const before = project(leading());
    const view = exitView(before);
    const p = project(addWayIn(before.state, view.target!, view.ways[0]!.fill!));
    expect(fillOf(p.state, 'd2')).toEqual([{ league: 50, top: 2, cap: 2 }, { league: 80 }, { league: 4 }, { league: 1 }]);
    expect(errors(p)).toEqual([]);
    expect(exitView(p).ways[0]).toMatchObject({ state: 'there', brings: 'As the files stand it brings St. Mirren (1st) and St. Johnstone (2nd).', warn: null });
    const page = form(p);
    expect(page).toContain('✓ It is among the ways into Big Cup. Open Big Cup');
    expect(page).toContain('As the files stand it brings St. Mirren (1st) and St. Johnstone (2nd).');
    expect(page).not.toContain('Add it to the ways into Big Cup');
    // The cup's own list shows the row with the same two clubs.
    const cup = builder(p, 'd2');
    expect(cup).toContain('Top N of league, cap per nation');
    expect(cup).toContain('Who enters: 36 of 36 places');
  });

  it('says so when the cup has a row that says something else, or several', () => {
    const state = leading();
    const other = project(updateDesign(state, 'd2', options({ fill: [{ league: 50, top: 3, cap: 3 }, { league: 80 }, { league: 4 }, { league: 1 }] })));
    expect(exitView(other).ways[0]).toMatchObject({ state: 'differs', has: 'The next 3 of Scottish Premiership, at most 3 of its country' });
    expect(form(other)).toContain('Big Cup has this instead: The next 3 of Scottish Premiership, at most 3 of its country. Change that row to this one');
    const several = project(updateDesign(state, 'd2', options({ fill: [{ league: 50, top: 1, cap: 3 }, { league: 50, top: 2, cap: 3 }, { league: 80 }, { league: 4 }, { league: 1 }] })));
    expect(exitView(several).ways[0]).toMatchObject({ state: 'several', rows: 2 });
    expect(form(several)).toContain('Big Cup has 2 rows of this kind, and together they say something else. Change them there. Open Big Cup');
  });

  it('asks for a competition while none is picked, and says so when the one it names is gone', () => {
    const none = project(leading((o) => ({ ...o, blocks: o.blocks.map((b) => (b.id === 'b4' ? { id: 'b4', type: 'exit', exit: 'continental' } : b)) as Block[] })));
    // The board is not finished, so nothing of it is built.
    expect(none.working.designs[0]).toMatchObject({ path: null, error: 'block 4 (exit): pick the competition its places lead into' });
    expect(exitView(none)).toMatchObject({ target: null, gone: null, ways: [{ state: 'nowhere', fill: { league: 50, top: 2, cap: 2 } }] });
    expect(form(none)).toContain('Pick the competition these places lead into.');
    const gone = project(removeDesign(leading(), 'd2'));
    expect(exitView(gone)).toMatchObject({ targets: [], target: null, gone: 'UEFA/C9006', ways: [{ state: 'nowhere' }] });
    const page = form(gone);
    expect(page).toContain('UEFA/C9006 · not in this project any more');
    expect(page).toContain('This project has no competition these places can lead into yet.');
  });

  it('waits until the board is built before it offers the row', () => {
    // A table of 14 for a league of 12: the board is not finished.
    const p = project(leading((o) => ({ ...o, blocks: o.blocks.map((b) => (b.id === 'b2' ? { ...b, clubs: 14 } : b)) as Block[] })));
    expect(builtPath(p)).toBeNull();
    expect(exitView(p).ways[0]).toMatchObject({ state: 'unbuilt', fill: { league: 50, top: 2, cap: 2 } });
    const page = form(p);
    expect(page).toContain('It can be put into Big Cup once this board is finished and built.');
    expect(page).not.toContain('Add it to the ways into Big Cup');
  });

  it('warns about places below the top: a row takes the best clubs that are not in', () => {
    const below = leading((o) => ({ ...o, wires: o.wires.map((w) => (w.to === 'b4' ? { ...w, first: 3, count: 2 } : w)) }));
    const p = project(below);
    const way = exitView(p).ways[0]!;
    expect(way).toMatchObject({ places: [3, 4], fill: { league: 50, top: 2, cap: 2 }, state: 'missing' });
    expect(way.warn).toBe(
      "A row with a cap takes the league's best clubs that are not in that competition already, as the season starts. So 3rd – 4th only come out as wired when that "
      + 'competition leaves out the clubs of the cup that takes the places above: the lower cup of "Two cups that hang together" does that for the upper one. '
      + 'In any other competition the row takes the top of the table.',
    );
    // In a cup of its own the row brings the top two, and the form says that these are not the places that are wired.
    const added = project(addWayIn(p.state, exitView(p).target!, way.fill!));
    const there = exitView(added).ways[0]!;
    expect(there.brings).toBe('As the files stand it brings St. Mirren (1st) and St. Johnstone (2nd).');
    expect(there.warn).toMatch(/^3rd – 4th are wired into this exit, and the row brings 1st – 2nd\. A row with a cap takes/);
  });

  it('brings the places below the top into the lower cup of a pair, which leaves out the clubs of the upper one', () => {
    // The top two into the upper cup, the next two into the lower one.
    let state = projectOf([['blocks', 'UEFA/SCOT', named('Hand-built league')], ['cupPair', 'UEFA', named('Upper Cup')]]);
    let o = boardOf(state).options;
    o = addBlock(o, makeBlock(o, 'continental', { ...DEFAULTS, into: 'UEFA/C9006' }));
    o = connect(o, 'b2', 'b4').options;
    o = addBlock(o, makeBlock(o, 'continental', { ...DEFAULTS, into: 'UEFA/C9007' }));
    o = connect(o, 'b2', 'b5').options;
    expect(wires(o).slice(-2)).toEqual(['b2>b4 1+2', 'b2>b5 3+2']);
    state = updateDesign(state, 'd1', (d) => ({ ...d, options: o }) as Design);
    for (const block of ['b4', 'b5']) {
      const p = project(state);
      const view = exitView(p, block);
      state = addWayIn(state, view.target!, view.ways[0]!.fill!);
    }
    const p = project(state);
    expect(p.working.designs.map((d) => d.error)).toEqual([null, null]);
    expect(exitView(p, 'b4').ways[0]).toMatchObject({ state: 'there', brings: 'As the files stand it brings St. Mirren (1st) and St. Johnstone (2nd).', warn: null });
    // As wired: no warning is left.
    expect(exitView(p, 'b5').ways[0]).toMatchObject({ places: [3, 4], state: 'there', brings: 'As the files stand it brings Aberdeen (3rd) and Motherwell (4th).', warn: null });
  });
});

describe('a continental exit in the Builder: the winner of a final', () => {
  it('needs a league to fall back on before it can name its row', () => {
    const p = project(winning({ into: 'UEFA/C9006' }));
    expect(p.working.designs[0]!.error).toBe('block 7 (exit): pick the league whose next club comes in when the winner is in that competition already');
    expect(exitView(p, 'cont').ways).toMatchObject([{ of: 'final', source: 'f', places: [1], fill: null, row: null, state: 'unsaid' }]);
    const page = form(p, 'cont');
    expect(page).toContain('When the winner is in already');
    expect(page).toContain('Not said');
    expect(page).toContain('Pick the league to fall back on first: the row names it.');
  });

  it('asks for the winner of this competition with that league, and says that nobody is named as last season\'s winner', () => {
    const p = project(winning());
    expect(p.working.designs.map((d) => d.error)).toEqual([null, null]);
    const way = exitView(p, 'cont').ways[0]!;
    expect(way).toMatchObject({
      of: 'final', fill: { comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50 }, state: 'missing',
      row: { words: '1st of Thistle Cup last season. For a club that is in already: the next of Scottish Prem', action: 'FillFromCompTableBackupLeague', entry: 'Cup winner, fallback league' },
    });
    expect(way.warn).toBe(
      "Nobody is named as last season's winner of this competition. Until somebody is, the row brings nobody and the dry run stops that competition there. "
      + 'Name last season\'s winner under "Last season" in the settings of this competition.',
    );
    const page = form(p, 'cont');
    expect(page).toContain('The winner of Final');
    expect(page).toContain('Add it to the ways into Big Cup');
    expect(page).toMatch(/When the winner is in already.*The next club of Scottish Prem/);
  });

  it('brings last season\'s winner once one is named, and the league\'s next club when the winner is in already', () => {
    const start0 = project(winning());
    const view = exitView(start0, 'cont');
    let state = addWayIn(start0.state, view.target!, view.ways[0]!.fill!);
    expect(fillOf(state, 'd2')).toEqual([{ comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50 }, { league: 80 }, { league: 4 }, { league: 1 }]);
    // Nobody is named: the row seats nobody, and the cup's dry run stops there.
    const nobody = exitView(project(state), 'cont').ways[0]!;
    expect(nobody.state).toBe('there');
    expect(nobody.brings).toMatch(/^As the files stand it brings nobody, and the dry run stops that competition there\. Last season's table of Thistle Cup has no club in place 1/);
    expect(nobody.brings).toMatch(/Name last season's winner under "Last season" in the settings of this competition\.$/);
    expect(nobody.warn).toBeNull();
    // Celtic won it.
    state = updateDesign(state, 'd1', (d) => withLastSeason(d, 0, [teamId('Celtic')]));
    const won = project(state);
    expect(errors(won)).toEqual([]);
    expect(exitView(won, 'cont').ways[0]).toMatchObject({ state: 'there', brings: 'As the files stand it brings Celtic.', warn: null });
    // The league's top two come by a row of their own, in front: when St. Mirren also won the cup, the league's next club comes in.
    state = updateDesign(state, 'd2', (d) => withWayInList(d, 0, withWayIn(wayInList(d, 0)!, { league: 50, top: 2, cap: 3 })));
    expect(fillOf(state, 'd2').slice(0, 2)).toEqual([{ league: 50, top: 2, cap: 3 }, { comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50 }]);
    state = updateDesign(state, 'd1', (d) => withLastSeason(d, 0, [teamId('St. Mirren')]));
    const double = exitView(project(state), 'cont').ways[0]!;
    expect(double.brings).toMatch(/^As the files stand it brings .+, in for St\. Mirren, who are in already\.$/);
  });

  it('points at the board of a cup that is put together from blocks, and puts nothing on it', () => {
    const state = projectOf([
      ['blocks', 'UEFA/SCOT', (d) => ({ ...d, name: 'Thistle Cup', options: cupBoard(9005, { into: 'UEFA/C9006', backupLeague: 50 }) }) as Design],
      ['blocks', 'UEFA', named('Block Cup')],
    ]);
    const p = project(state);
    const view = exitView(p, 'cont');
    expect(view.target).toMatchObject({ design: 'd2', ways: 'board', label: 'Block Cup' });
    expect(view.ways[0]!.state).toBe('missing');
    const page = form(p, 'cont');
    expect(page).toContain('Block Cup is put together from blocks, so its ways in are entry blocks on its own board. Put this one there: "Entry · cup winner, fallback league". Open Block Cup');
    expect(page).not.toContain('Add it to the ways into');
    // With the entry on that board the exit finds its row.
    const withEntry = updateDesign(state, 'd2', (d) => {
      const board = d as Board;
      const entry: Block = { id: 'in', type: 'entryRule', fill: { comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50 } };
      return { ...board, options: { ...board.options, blocks: [entry, ...board.options.blocks] } };
    });
    expect(exitView(project(withEntry), 'cont').ways[0]!.state).toBe('there');
  });
});

describe('the order the designs of a project are built in', () => {
  it('is the project\'s own while every design reads earlier ones only', () => {
    const state = projectOf([
      ['league', 'UEFA/ENGL', named('Second Division', { leagueId: 14, teams: 24 })],
      ['playoff', 'UEFA/ENGL', named('Play-Off', { table: 'UEFA/ENGL/C9005/S1/G1' })],
      ['cup', 'UEFA/SCOT', named('Thistle Cup')],
      ['superCup', 'UEFA/SCOT'],
      ['leaguePhase', 'UEFA', options({ fill: [{ comp: '.', places: 1 }, { comp: 'UEFA/SCOT/C9007', places: 1 }, { league: 80 }, { league: 4 }, { league: 1 }] })],
    ]);
    expect(readsOf(state.designs[0]!)).toEqual([]);
    expect(readsOf(state.designs[1]!)).toEqual(['UEFA/ENGL/C9005/S1/G1']);
    // Its own table is no path.
    expect(readsOf(state.designs[4]!)).toEqual(['UEFA/SCOT/C9007']);
    expect(buildOrder(state.designs)).toEqual(state.designs);
    expect(buildOrder([])).toEqual([]);
  });

  it('puts a design after the design whose competition it reads, and leaves the others where they are', () => {
    // The continental cup was designed first; the cup whose winner it takes came later.
    const state = projectOf([
      ['leaguePhase', 'UEFA', named('Big Cup')],
      ['league', 'UEFA/ENGL', named('Second Division', { leagueId: 14, teams: 24 })],
      ['cup', 'UEFA/SCOT', named('Thistle Cup')],
    ]);
    const reading = updateDesign(state, 'd1', options({ fill: [{ comp: 'UEFA/SCOT/C9007', places: 1, backupLeague: 50 }, { league: 80 }, { league: 4 }, { league: 1 }] }));
    expect(buildOrder(reading.designs).map((d) => d.id)).toEqual(['d2', 'd3', 'd1']);
    const p = project(reading);
    // It is built, and what was built is listed in the project's own order.
    expect(p.working.designs.map((d) => [d.id, d.path, d.error])).toEqual([['d1', 'UEFA/C9005', null], ['d2', 'UEFA/ENGL/C9006', null], ['d3', 'UEFA/SCOT/C9007', null]]);
    // The operations are in the order they can be applied in: the command line builds an export from them.
    expect(p.working.operations.map((op) => (op.op === 'addCompetition' ? op.parent : op.op))).toEqual(['UEFA/ENGL', 'UEFA/SCOT', 'UEFA']);
    // Two designs that read each other are built in the project's order, and the first says what it cannot find.
    const a = { ...reading.designs[0]!, id: 'a' } as Design;
    const b = updateDesign({ ...reading, designs: [a, { ...reading.designs[2]!, id: 'b' } as Design] }, 'b', (d) => d).designs[1]!;
    expect(buildOrder([a, b]).map((d) => d.id)).toEqual(['b', 'a']);
  });

  it('does not count where a continental exit leads: the exit writes nothing about that competition', () => {
    const state = leading();
    expect(readsOf(boardOf(state))).toEqual([]);
    expect(buildOrder(state.designs).map((d) => d.id)).toEqual(['d1', 'd2']);
    // With the winner's row in the cup, the cup reads the board's competition and is built after it, wherever it stands.
    const cupFirst: ProjectState = { ...winning(), designs: [...winning().designs].reverse() };
    const target = continentalTarget(cupFirst, 'd1', 'UEFA/C9006')!;
    const added = addWayIn(cupFirst, target, { comp: 'UEFA/SCOT/C9005', places: 1, backupLeague: 50 });
    expect(added.designs.map((d) => d.id)).toEqual(['d2', 'd1']);
    expect(buildOrder(added.designs).map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(project(added).working.designs.map((d) => [d.id, d.error])).toEqual([['d2', null], ['d1', null]]);
  });

  it('where an exit leads follows the competition when it gets another number', () => {
    const moved = updateDesign(leading(), 'd2', (d) => ({ ...d, options: { ...d.options, assetId: 9050 } }) as Design);
    expect(boardOf(moved).options.blocks.find((b) => b.id === 'b4')).toEqual({ id: 'b4', type: 'exit', exit: 'continental', into: 'UEFA/C9050' });
    // And the winner's row in the cup follows the board's competition.
    const start0 = project(winning());
    const view = exitView(start0, 'cont');
    const added = addWayIn(start0.state, view.target!, view.ways[0]!.fill!);
    const renumbered = updateDesign(added, 'd1', (d) => ({ ...d, options: { ...d.options, assetId: 9060 } }) as Design);
    expect(fillOf(renumbered, 'd2')[0]).toEqual({ comp: 'UEFA/SCOT/C9060', places: 1, backupLeague: 50 });
    expect(exitView(project(renumbered), 'cont').ways[0]!.state).toBe('there');
  });
});

describe('where the places of a league lead, on its own screens', () => {
  it('a league whose top clubs another competition takes says so under "Where the season leads"', () => {
    const before = project(leading());
    const view = exitView(before);
    const p = project(addWayIn(before.state, view.target!, view.ways[0]!.fill!));
    const beyond = competitionView(p.ctx, 'UEFA/SCOT/C9005')!.leads.find((s) => s.title === 'Beyond the table')!;
    expect(beyond.cards).toEqual([{
      tone: 'neutral', range: '1st – 2nd', count: '2 clubs', to: 'Feeds Big Cup', path: 'UEFA/C9006',
      detail: "The league's best 2 clubs that are not in already enter when the season starts, at most 2 of its country (FillFromLeagueMaxFromCountry, read as ENTRY.md has it) "
        + '· as the season starts: St. Mirren, St. Johnstone',
    }]);
    // The stock competition of the same league says the same: the row takes the league's clubs, whichever competition they play.
    expect(competitionView(p.ctx, 'UEFA/SCOT/C50')!.leads.find((s) => s.title === 'Beyond the table')!.cards.map((c) => c.to)).toEqual(['Feeds Big Cup']);
    // Before the row was there, nothing led anywhere.
    expect(competitionView(before.ctx, 'UEFA/SCOT/C9005')!.leads.some((s) => s.title === 'Beyond the table')).toBe(false);
    // The country's pyramid names the cup among the continental competitions its clubs can reach.
    expect(nationView(p.ctx, 'UEFA/SCOT')!.europe.find((pill) => pill.comp.path === 'UEFA/C9006')).toMatchObject({ from: 'Scottish Premiership' });
  });

  it('stock has it for the leagues the AFC Champions League takes clubs of', () => {
    const ctx = stockCtx();
    const card = (path: string) => competitionView(ctx, path)!.leads.flatMap((s) => s.cards).find((c) => c.to.startsWith('Feeds ') && c.detail.includes('FillFromLeagueMaxFromCountry'));
    expect(card('AFC/SARB/C350')).toMatchObject({ tone: 'continental-1', range: '1st – 4th', count: '4 clubs', path: 'AFC/C3005' });
    expect(card('AFC/SARB/C350')!.detail).toBe(
      "The league's best 4 clubs that are not in already enter when the season starts, at most 4 of its country (FillFromLeagueMaxFromCountry, read as ENTRY.md has it) "
      + '· as the season starts: Al Nassr, Al Hilal, Al Ahli, Al Qadsiah',
    );
    expect(card('AFC/CHNA/C2012')).toMatchObject({ range: '1st – 4th', count: '4 clubs', path: 'AFC/C3005' });
    expect(card('AFC/KORE/C83')).toMatchObject({ range: '1st – 4th', count: '4 clubs', path: 'AFC/C3005' });
    // Argentina's league has two zones, each with places 1 to 15: no one place is named. Both of its tournaments say where the clubs go.
    for (const path of ['CNBL/ARGE/C152', 'CNBL/ARGE/C153']) {
      const cards = competitionView(ctx, path)!.leads.flatMap((s) => s.cards).filter((c) => c.detail.includes('FillFromLeagueMaxFromCountry'));
      expect(cards.map((c) => [c.tone, c.range, c.count, c.to])).toEqual([
        ['continental-1', 'Top of the table', '4 clubs', 'Feeds Libertadores'], ['continental-2', 'Top of the table', '6 clubs', 'Feeds Sudamericana'],
      ]);
    }
    // The UWCL's rows for England carry two caps.
    expect(card('UEFA/ENGL/C2216')!.detail).toContain("The league's best 4 clubs that are not in already enter when the season starts, at most 3 or 4 of its country");
    // A league no such row names has no such card, and neither has a cup.
    expect(card('UEFA/ENGL/C13')).toBeUndefined();
    expect(card('UEFA/ENGL/C201')).toBeUndefined();
  });

  it('a cup whose winner another competition takes says so, as every table that is read does', () => {
    const start0 = project(winning());
    const view = exitView(start0, 'cont');
    const p = project(addWayIn(start0.state, view.target!, view.ways[0]!.fill!));
    expect(competitionView(p.ctx, 'UEFA/SCOT/C9005')!.leads.flatMap((s) => s.cards)).toEqual([{
      tone: 'neutral', range: 'Final table', count: '1st', to: 'Feeds Big Cup', path: 'UEFA/C9006',
      detail: 'The 1st team of the final table (initteams) enters at the start of next season · backup league Scottish Prem',
    }]);
    expect(nationView(p.ctx, 'UEFA/SCOT')!.europe.find((pill) => pill.comp.path === 'UEFA/C9006')).toMatchObject({ from: 'Thistle Cup' });
  });
});
