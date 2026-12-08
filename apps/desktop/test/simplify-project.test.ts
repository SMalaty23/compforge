/**
 * A simplification in the project (SMART.md §2, Samer's paper): the project's record of one
 * and its log, the working model with it made, and what holds an export when one no longer
 * fits. The rules and the check are the engine's, and its own tests hold them
 * (packages/engine/test/simplify.test.ts); what the screens say is in simplify.test.tsx.
 */
import { applyOperations, cloneModel, parseProject, prepareExport, resolvePath, type BlocksOptions, type Operation } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { compJobs } from '../src/model/jobs.ts';
import {
  EMPTY_PROJECT, LOG_KEPT, changesNothing, parseProjectState, removeDesign, simplificationOf, updateDesign, withoutSimplified, withSimplified,
  type ProjectState,
} from '../src/project/design.ts';
import { exportBlocker, exportFileCount, planExport, PROJECT_FILE } from '../src/project/export.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { storedProject } from '../src/ui/Crash.tsx';
import { decodeBytes } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, options, workingCtx } from './project-helpers.ts';

const ws = stockWorkspace();
const WORLD_CUP = 'C1991';
const CHAMPIONS_LEAGUE = 'UEFA/C223';
/** What goes out of the World Cup: its third setup stage and the twelve pots in it. */
const WC_REMOVES = [`${WORLD_CUP}/S3`, ...Array.from({ length: 12 }, (_, i) => `${WORLD_CUP}/S3/G${i + 1}`)];
/** Times of this PC with no zone. */
const AT = '2026-12-06T18:02:00';
const LATER = '2026-12-06T18:30:00';
const WC_NOTED = { at: AT, name: "Men's Int. Cup", objects: 13, lines: 110, retargeted: 48 };

const wcSimplified = (state: ProjectState = EMPTY_PROJECT): ProjectState => withSimplified(state, { competition: WORLD_CUP, removes: WC_REMOVES }, WC_NOTED);
const opNames = (working: Working): string[] => working.operations.map((op) => op.op);
const added = (working: Working): string => working.added.map((a) => `${a.file} ${a.lines}`).join(', ');
/** What the command line makes of a project's operations: the files an export of it would write. */
const byCommandLine = (working: Working, operations: readonly Operation[] = working.operations) => {
  const model = cloneModel(ws.model);
  applyOperations(model, operations, { db: working.db });
  return prepareExport(model, { db: working.db, nameOverrides: Object.fromEntries(working.nameOverrides) }).files;
};

describe('a simplification in the project', () => {
  it('is recorded with what went, and with a line in the log', () => {
    const state = wcSimplified();
    expect(state.simplified).toEqual([{ competition: WORLD_CUP, removes: WC_REMOVES }]);
    expect(state.log).toEqual([{ ...WC_NOTED, what: 'simplified', competition: WORLD_CUP }]);
    expect(simplificationOf(state, WORLD_CUP)).toEqual({ competition: WORLD_CUP, removes: WC_REMOVES });
    expect(simplificationOf(state, CHAMPIONS_LEAGUE)).toBeUndefined();
    // The project keeps its own list: what it was handed can change afterwards.
    expect(state.simplified![0]!.removes).not.toBe(WC_REMOVES);
  });

  it('is made once for a competition: a second one takes the place of the first, and the log keeps both lines', () => {
    const again = withSimplified(wcSimplified(), { competition: WORLD_CUP, removes: [`${WORLD_CUP}/S3`] }, { ...WC_NOTED, at: LATER, objects: 1, lines: 2, retargeted: 0 });
    expect(again.simplified).toEqual([{ competition: WORLD_CUP, removes: [`${WORLD_CUP}/S3`] }]);
    expect(again.log!.map((entry) => `${entry.what} ${'objects' in entry ? entry.objects : ''}`)).toEqual(['simplified 13', 'simplified 1']);
  });

  it('is taken off with one call, which the log notes with the numbers of the day it was made', () => {
    const undone = withoutSimplified(wcSimplified(), WORLD_CUP, LATER);
    expect(undone.simplified).toBeUndefined();
    expect(undone.log).toEqual([
      { ...WC_NOTED, what: 'simplified', competition: WORLD_CUP },
      { ...WC_NOTED, at: LATER, what: 'undone', competition: WORLD_CUP },
    ]);
    // Nothing to take off: the project is the same one.
    expect(withoutSimplified(undone, WORLD_CUP, LATER)).toBe(undone);
    expect(withoutSimplified(EMPTY_PROJECT, WORLD_CUP, LATER)).toBe(EMPTY_PROJECT);
  });

  it('changes the project, and a log alone does not', () => {
    expect(changesNothing(EMPTY_PROJECT)).toBe(true);
    expect(changesNothing(wcSimplified())).toBe(false);
    expect(changesNothing(withoutSimplified(wcSimplified(), WORLD_CUP, LATER))).toBe(true);
  });

  it('is read back from a saved project as it was', () => {
    const state = withoutSimplified(wcSimplified(wcSimplified()), CHAMPIONS_LEAGUE, LATER);
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const undone = withoutSimplified(wcSimplified(), WORLD_CUP, LATER);
    expect(parseProjectState(JSON.parse(JSON.stringify(undone)))).toEqual(undone);
  });

  it('is dropped from a saved project when it has not the shape of one', () => {
    const line = (over: object): object => ({ ...WC_NOTED, what: 'simplified', competition: WORLD_CUP, ...over });
    const read = parseProjectState({
      version: 1, designs: [],
      simplified: [
        { competition: WORLD_CUP, removes: WC_REMOVES },
        { competition: WORLD_CUP, removes: ['C1991/S1'] }, // a competition twice
        { competition: CHAMPIONS_LEAGUE, removes: [] }, // nothing went
        { competition: 'UEFA/C224', removes: ['UEFA/C224/S1', 7] },
        { competition: '', removes: ['S1'] },
        'C1991',
      ],
      log: [line({}), line({ at: 'yesterday' }), line({ what: 'renamed' }), line({ competition: '' }), line({ name: '', objects: -3, lines: 'many' }), 7],
    });
    expect(read.simplified).toEqual([{ competition: WORLD_CUP, removes: WC_REMOVES }]);
    expect(read.log).toEqual([
      { ...WC_NOTED, what: 'simplified', competition: WORLD_CUP },
      // A line whose numbers cannot be read keeps its time and its competition.
      { at: AT, what: 'simplified', competition: WORLD_CUP, name: WORLD_CUP, objects: 0, lines: 0, retargeted: 48 },
    ]);
    expect(parseProjectState({ version: 1, designs: [], simplified: 'all', log: {} })).toEqual(EMPTY_PROJECT);
  });

  it('keeps the newest lines of a long log', () => {
    let state = EMPTY_PROJECT;
    for (let i = 0; i < LOG_KEPT + 5; i++) state = withSimplified(state, { competition: WORLD_CUP, removes: WC_REMOVES }, { ...WC_NOTED, objects: i });
    expect(state.log).toHaveLength(LOG_KEPT);
    expect(state.log![0]).toMatchObject({ objects: 5 });
    expect(parseProjectState(JSON.parse(JSON.stringify({ ...state, log: [...state.log!, ...state.log!] }))).log).toHaveLength(LOG_KEPT);
  });

  it('counts as a project worth handing over when the app has failed', () => {
    const stored = JSON.stringify(wcSimplified());
    expect(storedProject(() => stored)).toBe(stored);
    // A log alone is nothing to lose.
    expect(storedProject(() => JSON.stringify(withoutSimplified(wcSimplified(), WORLD_CUP, LATER)))).toBeNull();
  });
});

describe('the working model with the World Cup simplified', () => {
  const state = wcSimplified();
  const working = buildWorking(ws, state);
  const after = workingCtx(working);

  it('has it made, with what the simplifier took out when it looked again', () => {
    expect(working.simplified).toHaveLength(1);
    expect(working.simplified[0]).toMatchObject({ competition: WORLD_CUP, error: null });
    expect(working.simplified[0]!.effect).toEqual({
      objects: WC_REMOVES, lines: { compobj: 13, settings: 1, standings: 48, advancement: 48 }, total: 110, retargeted: 48, setupStages: { before: 5, after: 4 },
    });
  });

  it('is 13 objects and 110 lines shorter than stock, and nothing else differs', () => {
    expect(working.model.nodes.size).toBe(ws.model.nodes.size - 13);
    // Fewer lines than nothing: the project adds none.
    expect(added(working)).toBe('compobj -13, settings -1, standings -48, advancement -48');
    expect(working.counts).toEqual(ws.counts);
    expect(working.tables).toEqual([]);
    expect(working.strings).toEqual([]);
    expect(exportBlocker(working)).toBeNull();
  });

  it('shows the World Cup with four setup stages and no pot that only copies', () => {
    const jobs = compJobs(after, WORLD_CUP)!;
    expect(jobs.stages.map((s) => s.key)).toEqual(['S1', 'S2', 'S4', 'S5', 'S5B', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11']);
    expect([jobs.setupStages, jobs.passThroughs]).toEqual([4, 0]);
    expect(resolvePath(working.model, `${WORLD_CUP}/S3`)).toBeUndefined();
    // The draw goes straight into the groups now.
    expect(jobs.stages.find((s) => s.key === 'S4')!.chips.map((c) => c.label)).toEqual(['Played', 'Draw target']);
  });

  it('is one operation of the project file, and the command line builds the same files from it', () => {
    expect(working.operations).toEqual([{ op: 'simplify', competition: WORLD_CUP, removes: WC_REMOVES }]);
    expect(byCommandLine(working)).toEqual(working.files);
  });

  it('is exported with the project that made it: the operation, the record and the log are in project.json', () => {
    const check = planExport(ws, state, working, new Date(2026, 11, 6, 18, 2, 0));
    if (!check.ok) throw new Error(check.reason);
    // The eleven compdata files and the project: no table changed and no name is new.
    expect(check.plan.files).toHaveLength(12);
    expect(exportFileCount(working)).toBe(12);
    const project = JSON.parse(decodeBytes(check.plan.files.find((f) => f.name === PROJECT_FILE)!.bytes)) as { builder: ProjectState };
    expect(parseProject(project).operations).toEqual(working.operations);
    expect(parseProjectState(project.builder)).toEqual(state);
  });

  it('is not made again while nothing about it has changed', () => {
    // The check of one simplification takes a moment, and the working model is built on every change of a design.
    expect(buildWorking(ws, { ...state }).simplified[0]).toBe(working.simplified[0]);
  });

  it('gives stock back when it is taken off: the same model, and the files byte for byte', () => {
    const undone = buildWorking(ws, withoutSimplified(state, WORLD_CUP, LATER));
    expect(undone.model).toBe(ws.model);
    expect(undone.simplified).toEqual([]);
    expect(undone.added).toEqual([]);
    expect(undone.files).toEqual(buildWorking(ws, EMPTY_PROJECT).files);
  });

  it('never touches the loaded data', () => {
    // The simplification is made on a copy: the files that were read still have the stage and its twelve pots.
    expect(resolvePath(ws.model, `${WORLD_CUP}/S3/G12`)).toBeDefined();
    expect(compJobs(stockCtx(), WORLD_CUP)).toMatchObject({ setupStages: 5, passThroughs: 12 });
    expect(buildWorking(ws, EMPTY_PROJECT).model).toBe(ws.model);
  });
});

describe('a simplification that no longer fits', () => {
  const stale = (list: NonNullable<ProjectState['simplified']>): Working => buildWorking(ws, { ...EMPTY_PROJECT, simplified: list });

  it('is not made when the competition would lose anything else than the project recorded, and holds the export', () => {
    const working = stale([{ competition: WORLD_CUP, removes: [`${WORLD_CUP}/S3`] }]);
    expect(working.simplified).toEqual([{
      competition: WORLD_CUP, effect: null,
      error: `C1991 would now lose ${WC_REMOVES.slice(0, -1).join(', ')} and ${WC_REMOVES.at(-1)}, and the project recorded C1991/S3. Take the simplification off and make it again`,
    }]);
    // The competition is as the files have it.
    expect(working.model.nodes.size).toBe(ws.model.nodes.size);
    expect(working.added).toEqual([]);
    expect(working.operations).toEqual([]);
    expect(exportBlocker(working)).toBe('One simplification of this project cannot be made any more. Open its competition to see why and to take it off.');
    expect(planExport(ws, { ...EMPTY_PROJECT, simplified: [{ competition: WORLD_CUP, removes: [`${WORLD_CUP}/S3`] }] }, working, new Date())).toEqual({ ok: false, reason: exportBlocker(working) });
  });

  it('is not made when the simplifier offers nothing there, with its reason', () => {
    const working = stale([{ competition: CHAMPIONS_LEAGUE, removes: [`${CHAMPIONS_LEAGUE}/S11/G1`] }]);
    expect(working.simplified[0]!.effect).toBeNull();
    expect(working.simplified[0]!.error).toMatch(/^there is nothing CompForge takes out of UEFA\/C223 \(The group that stays in UEFA\/C223\/S11 would be G2\./);
  });

  it('is not made for a competition that is not there', () => {
    const working = stale([{ competition: 'UEFA/C9999', removes: ['UEFA/C9999/S2'] }]);
    expect(working.simplified).toEqual([{ competition: 'UEFA/C9999', effect: null, error: 'there is no competition at "UEFA/C9999"' }]);
  });

  it('holds the export for each of them, and one that fits is still made', () => {
    const working = stale([
      { competition: CHAMPIONS_LEAGUE, removes: [`${CHAMPIONS_LEAGUE}/S11/G1`] }, { competition: WORLD_CUP, removes: WC_REMOVES }, { competition: 'UEFA/C9999', removes: ['UEFA/C9999/S2'] },
    ]);
    // In the project's own order.
    expect(working.simplified.map((s) => `${s.competition}: ${s.error === null ? 'made' : 'not made'}`)).toEqual(['UEFA/C223: not made', 'C1991: made', 'UEFA/C9999: not made']);
    expect(opNames(working)).toEqual(['simplify']);
    expect(exportBlocker(working)).toBe('2 simplifications of this project cannot be made any more. Open their competitions to see why and to take them off.');
  });
});

/** A league put together from blocks whose clubs pass through a pot that only copies them on: entry, pot, pot, table. */
const BOARD: Pick<BlocksOptions, 'blocks' | 'wires'> = {
  blocks: [
    { id: 'b1', type: 'entryLeague', league: 50, clubs: 12 }, { id: 'b2', type: 'pot', clubs: 12, drawn: false }, { id: 'b3', type: 'pot', clubs: 12, drawn: false },
    { id: 'b4', type: 'table', clubs: 12, games: 2 }, { id: 'b5', type: 'exit', exit: 'champion' },
  ],
  wires: [{ id: 'w1', from: 'b1', to: 'b2' }, { id: 'w2', from: 'b2', to: 'b3' }, { id: 'w3', from: 'b3', to: 'b4' }, { id: 'w4', from: 'b4', to: 'b5', first: 1, count: 1 }],
};
const BOARD_PATH = 'UEFA/SCOT/C9005';
const BOARD_REMOVES = [`${BOARD_PATH}/S2`, `${BOARD_PATH}/S2/G1`];

describe('a competition the project builds, simplified', () => {
  const made = built([['blocks', 'UEFA/SCOT', options(BOARD)]]);
  const boardSimplified = (state: ProjectState): ProjectState =>
    withSimplified(state, { competition: BOARD_PATH, removes: BOARD_REMOVES }, { at: AT, name: 'New competition', objects: 2, lines: 27, retargeted: 12 });
  const state = boardSimplified(made.state);
  const working = buildWorking(ws, state);

  it('is made last, when the competition is built: the project adds fewer lines', () => {
    expect(working.simplified).toHaveLength(1);
    expect(working.simplified[0]).toMatchObject({ competition: BOARD_PATH, error: null, effect: { objects: BOARD_REMOVES, total: 27, retargeted: 12 } });
    expect(opNames(working)).toEqual(['addCompetition', 'simplify']);
    expect(added(made.working)).toBe('compobj 7, settings 15, standings 36, advancement 24, schedule 22, tasks 7, initteams 4, objectives 1, compids 1');
    expect(added(working)).toBe('compobj 5, settings 14, standings 24, advancement 12, schedule 22, tasks 7, initteams 4, objectives 1, compids 1');
    expect(working.counts).toEqual(made.working.counts);
    expect(exportBlocker(working)).toBeNull();
    expect(byCommandLine(working)).toEqual(working.files);
  });

  it('comes after a simplification of a stock competition in the project file, whichever was made first', () => {
    const both = buildWorking(ws, wcSimplified(state));
    // The project's order is the order they were made in; the stock one is applied before anything is built.
    expect(both.simplified.map((s) => `${s.competition}: ${s.effect?.total}`)).toEqual([`${BOARD_PATH}: 27`, `${WORLD_CUP}: 110`]);
    expect(opNames(both)).toEqual(['simplify', 'addCompetition', 'simplify']);
    expect(both.operations[0]).toMatchObject({ competition: WORLD_CUP });
    expect(added(both)).toBe('compobj -8, settings 13, standings -24, advancement -36, schedule 22, tasks 7, initteams 4, objectives 1, compids 1');
    expect(byCommandLine(both)).toEqual(both.files);
  });

  it('goes with its competition when that gets another asset id', () => {
    const moved = updateDesign(state, 'd1', options({ assetId: 9010 }));
    expect(moved.simplified).toEqual([{ competition: 'UEFA/SCOT/C9010', removes: ['UEFA/SCOT/C9010/S2', 'UEFA/SCOT/C9010/S2/G1'] }]);
    const rebuilt = buildWorking(ws, moved);
    expect(rebuilt.simplified[0]).toMatchObject({ competition: 'UEFA/SCOT/C9010', error: null });
    expect(exportBlocker(rebuilt)).toBeNull();
  });

  it('no longer fits when the board is changed so that the pot is gone, and says so until it is taken off', () => {
    const changed = updateDesign(state, 'd1', options({
      blocks: BOARD.blocks.filter((b) => b.id !== 'b3'),
      wires: [{ id: 'w1', from: 'b1', to: 'b2' }, { id: 'w3', from: 'b2', to: 'b4' }, { id: 'w4', from: 'b4', to: 'b5', first: 1, count: 1 }],
    }));
    const rebuilt = buildWorking(ws, changed);
    expect(rebuilt.designs[0]).toMatchObject({ path: BOARD_PATH, error: null });
    expect(rebuilt.simplified).toEqual([{ competition: BOARD_PATH, effect: null, error: `there is nothing CompForge takes out of ${BOARD_PATH}` }]);
    expect(exportBlocker(rebuilt)).toMatch(/^One simplification of this project cannot be made any more\./);
    expect(exportBlocker(buildWorking(ws, withoutSimplified(changed, BOARD_PATH, LATER)))).toBeNull();
  });

  it('goes when its competition is taken out of the project, and the log keeps its line', () => {
    const gone = removeDesign(wcSimplified(state), 'd1');
    expect(gone.simplified).toEqual([{ competition: WORLD_CUP, removes: WC_REMOVES }]);
    expect(gone.log).toHaveLength(2);
    expect(removeDesign(state, 'd1').simplified).toBeUndefined();
  });
});
