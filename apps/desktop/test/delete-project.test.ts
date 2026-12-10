/**
 * Deleting a stock competition in the project, and a design in its place (Samer, 9 Dec 2026: "make it
 * so we can delete pre existing comps and rebuild them with other stuff, or just delete them"). The
 * engine's own tests hold what goes with a competition and how a new one is built in its place
 * (packages/engine/test/delete.test.ts); here are the project's record, the working model and the
 * export. What the screens say is in delete-screen.test.tsx.
 */
import {
  applyOperations, cloneModel, columnIndex, compOf, isLiveNode, LEVEL, nodePath, prepareExport, resolvePath, serialize, setting, TASK_COL, toInt,
  type Operation,
} from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { deletionPanel } from '../src/model/delete.ts';
import { pointLines, replaceWith, restoreDeleted, togglePointed, wholeLinks, type ReplaceTarget } from '../src/project/delete.ts';
import {
  changesNothing, deletionOf, EMPTY_PROJECT, LOG_KEPT, parseProjectState, replacementOf, withDeleted, withoutDeleted, withSimplified, updateDesign,
  type ProjectState,
} from '../src/project/design.ts';
import { exportBlocker, planExport } from '../src/project/export.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { workingCtx } from './project-helpers.ts';

const ws = stockWorkspace();
const ctx = stockCtx();
const stockFiles = serialize(ws.model);

const FA_CUP = 'UEFA/ENGL/C201';
const PREMIER_LEAGUE = 'UEFA/ENGL/C13';
const COMMUNITY_SHIELD = 'UEFA/ENGL/C228';
const PLAY_OFFS = 'UEFA/ENGL/C414';
const EUROPA_LEAGUE = 'UEFA/C224';
const AT = '2026-12-09T17:30:00';
const LATER = '2026-12-09T18:00:00';
const FA_NOTED = { at: AT, objects: 116, lines: 1021, rows: 2 };

const deleted = (path: string, state: ProjectState = EMPTY_PROJECT, name = path): ProjectState => withDeleted(state, { competition: path, name }, { ...FA_NOTED });
/** What the command line makes of a project's operations: the files an export of it would write. */
const byCommandLine = (working: Working, operations: readonly Operation[] = working.operations) => {
  const model = cloneModel(ws.model);
  applyOperations(model, operations, { db: working.db });
  return prepareExport(model, { db: working.db, nameOverrides: Object.fromEntries(working.nameOverrides) }).files;
};
/** The FA Cup as the Replace panel hands it to a new design. */
const faTarget = (): ReplaceTarget => {
  const panel = deletionPanel(ctx, FA_CUP)!;
  return { path: FA_CUP, parent: panel.parent, level: panel.level, number: panel.number, name: panel.name, lastSeason: panel.lastSeason };
};
const errorsOf = (working: Working): string[] => working.issues.filter((i) => i.sev === 'error').map((i) => `${i.code} ${nodePath(working.model, compOf(working.model, i.id!)!.id)}`);

describe('a deletion in the project', () => {
  it('is recorded with its name, and with a line in the log', () => {
    const state = deleted(FA_CUP, EMPTY_PROJECT, 'Emirates FA Cup');
    expect(state.deleted).toEqual([{ competition: FA_CUP, name: 'Emirates FA Cup' }]);
    expect(state.log).toEqual([{ ...FA_NOTED, what: 'deleted', competition: FA_CUP, name: 'Emirates FA Cup' }]);
    expect(deletionOf(state, FA_CUP)).toEqual({ competition: FA_CUP, name: 'Emirates FA Cup' });
    expect(deletionOf(state, PREMIER_LEAGUE)).toBeUndefined();
    // A competition is deleted once: a second deletion takes the place of the first.
    expect(deleted(FA_CUP, state).deleted).toHaveLength(1);
    expect(changesNothing(state)).toBe(false);
  });

  it('is taken off with one call, which the log notes with the numbers of the day it was made', () => {
    const undone = withoutDeleted(deleted(FA_CUP, EMPTY_PROJECT, 'Emirates FA Cup'), FA_CUP, LATER);
    expect(undone.deleted).toBeUndefined();
    expect(undone.log!.at(-1)).toEqual({ ...FA_NOTED, at: LATER, what: 'restored', competition: FA_CUP, name: 'Emirates FA Cup' });
    expect(changesNothing(undone)).toBe(true);
    expect(withoutDeleted(undone, FA_CUP, LATER)).toBe(undone);
  });

  it('takes the competition\'s simplification with it', () => {
    const simplified = withSimplified(EMPTY_PROJECT, { competition: 'C1991', removes: ['C1991/S3'] }, { at: AT, name: 'World Cup', objects: 1, lines: 2, retargeted: 0 });
    expect(deleted('C1991', simplified).simplified).toBeUndefined();
    expect(deleted(FA_CUP, simplified).simplified).toHaveLength(1);
  });

  it('is read back from a saved project as it was, with the rows pointed at what is in its place', () => {
    const state = withDeleted(EMPTY_PROJECT, { competition: FA_CUP, name: 'Emirates FA Cup', pointed: [{ file: 'tasks', cells: [COMMUNITY_SHIELD, 'start', 'FillFromCompTable', `${COMMUNITY_SHIELD}/S1/G1`, FA_CUP, '1', '0'] }] }, FA_NOTED);
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const undone = withoutDeleted(state, FA_CUP, LATER);
    expect(parseProjectState(JSON.parse(JSON.stringify(undone)))).toEqual(undone);
    // What does not have the shape of one is dropped.
    expect(parseProjectState({ version: 1, designs: [], deleted: [{ competition: '' }, { name: 'x' }, 'C1'] })).toEqual(EMPTY_PROJECT);
    expect(LOG_KEPT).toBe(200);
  });
});

describe('the working model with a stock competition deleted', () => {
  const state = deleted(FA_CUP, EMPTY_PROJECT, 'Emirates FA Cup');
  const working = buildWorking(ws, state);

  it('takes it out first, with what goes with it, and the command line does the same', () => {
    expect(resolvePath(working.model, FA_CUP)).toBeUndefined();
    expect(working.operations).toEqual([{ op: 'removeNode', node: FA_CUP }]);
    expect(working.deleted).toHaveLength(1);
    const [made] = working.deleted;
    expect(made).toMatchObject({ competition: FA_CUP, replacedBy: null, level: LEVEL.COMP, error: null });
    expect(made!.effect!.objects).toHaveLength(116);
    expect(made!.effect!.links.map((l) => l.reader)).toEqual([EUROPA_LEAGUE, COMMUNITY_SHIELD]);
    // Last season's winner and runner-up, which a design in its place takes over.
    expect(made!.lastSeason).toHaveLength(2);
    expect(made!.lastSeason.every((team) => team > 0)).toBe(true);
    expect(working.added).toContainEqual({ file: 'compobj', lines: -116 });
    expect(byCommandLine(working)).toEqual(working.files);
  });

  it('holds the export: the Community Shield has lost its way in', () => {
    expect(errorsOf(working)).toEqual([`entry.empty ${COMMUNITY_SHIELD}`]);
    expect(working.files).toBeNull();
    expect(exportBlocker(working)).toBe('The validator has an error. Nothing is exported until it is fixed.');
    expect(planExport(ws, state, working, new Date())).toEqual({ ok: false, reason: exportBlocker(working) });
  });

  it('can be a league: its clubs stay in their league in the database (Samer: "Yes, clubs stay")', () => {
    const league = buildWorking(ws, deleted(PREMIER_LEAGUE));
    expect(resolvePath(league.model, PREMIER_LEAGUE)).toBeUndefined();
    const links = league.db.tables.get('leagueteamlinks')!;
    const at = columnIndex(links, 'leagueid');
    expect(links.rows.filter((row) => row[at] === '13')).toHaveLength(20);
    expect(league.tables).toEqual([]);
    // The FA Cup and the League Cup still take its clubs; the Championship still promotes into it.
    expect(league.model.rows.settings.some((r) => r[1] === 'info_league_promo' && r[2] === '13')).toBe(true);
    expect(errorsOf(league)).toEqual([`entry.empty ${COMMUNITY_SHIELD}`]);
  });

  it('says so and holds the export when the files have no such competition', () => {
    const lost = buildWorking(ws, deleted('UEFA/ENGL/C9999'));
    expect(lost.deleted[0]!.error).toBe('there is no competition at "UEFA/ENGL/C9999" in the files any more');
    expect(lost.operations).toEqual([]);
    expect(exportBlocker(lost)).toBe('One deletion of this project is not as the project has it. Open its competition to see why.');
  });
});

describe('every stock competition, deleted on its own and put back', () => {
  it('gives the files back as they were, and the command line builds what the app does', () => {
    const competitions = ws.model.nodeList.filter((n) => isLiveNode(ws.model, n) && (n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL)).map((n) => nodePath(ws.model, n.id));
    expect(competitions).toHaveLength(104);
    let held = 0;
    for (const path of competitions) {
      const state = deleted(path);
      const working = buildWorking(ws, state);
      expect(resolvePath(working.model, path), path).toBeUndefined();
      expect(working.deleted[0]!.error, path).toBeNull();
      // It validates, or every error is in a competition that named it: the rows that went are listed first.
      const readers = new Set(working.deleted[0]!.effect!.links.map((l) => l.reader));
      for (const issue of working.issues.filter((i) => i.sev === 'error')) expect(readers.has(nodePath(working.model, compOf(working.model, issue.id!)!.id)), `${path}: ${issue.msg}`).toBe(true);
      if (working.files === null) held++;
      else expect(byCommandLine(working), path).toEqual(working.files);
      const back = buildWorking(ws, withoutDeleted(state, path, LATER));
      expect(back.files, path).toEqual(stockFiles);
    }
    expect(held).toBe(29);
  });
});

describe('a design in the place of a stock competition', () => {
  const made = replaceWith(ctx, EMPTY_PROJECT, faTarget(), 'cup', wholeLinks(deletionPanel(ctx, FA_CUP)!.effect.links), { at: AT, objects: 116, lines: 1021, rows: 2 });
  const working = buildWorking(ws, made.state);
  const design = made.state.designs[0]!;

  it('has the stock competition\'s parent, asset id and name, and its last season (Samer: "always its id", "take them over")', () => {
    expect(made.design).toBe(design.id);
    expect(design).toMatchObject({ kind: 'cup', parent: 'UEFA/ENGL', name: 'Emirates FA Cup' });
    expect(design.kind === 'cup' && design.options.assetId).toBe(201);
    expect(design.lastSeason).toEqual([faTarget().lastSeason]);
    expect(replacementOf(made.state, FA_CUP)).toEqual({ design, part: 0 });
    expect(made.state.deleted).toEqual([{ competition: FA_CUP, name: 'Emirates FA Cup', pointed: wholeLinks(deletionPanel(ctx, FA_CUP)!.effect.links) }]);
  });

  it('is built where the stock one sat, and the two rows that named it name the new one: nothing holds the export', () => {
    const england = working.model.nodes.get(resolvePath(working.model, 'UEFA/ENGL')!)!;
    const stockEngland = ws.model.nodes.get(resolvePath(ws.model, 'UEFA/ENGL')!)!;
    expect(england.children.map((c) => working.model.nodes.get(c)!.short)).toEqual(stockEngland.children.map((c) => ws.model.nodes.get(c)!.short));
    const comp = resolvePath(working.model, FA_CUP)!;
    expect(setting(working.model, comp, 'asset_id')).toBe('201');
    expect(working.designs[0]).toMatchObject({ id: design.id, path: FA_CUP, error: null });
    expect(working.deleted[0]).toMatchObject({ competition: FA_CUP, replacedBy: design.id, error: null });
    expect(working.deleted[0]!.pointed).toHaveLength(2);
    // The Community Shield's task names the new cup.
    const shield = working.model.rows.tasks.filter((r) => nodePath(working.model, toInt(r[0])) === COMMUNITY_SHIELD && r[TASK_COL.action] === 'FillFromCompTable');
    expect(shield.map((r) => nodePath(working.model, toInt(r[TASK_COL.p1])))).toEqual([FA_CUP, PREMIER_LEAGUE]);
    expect(working.counts.errors).toBe(0);
    expect(exportBlocker(working)).toBeNull();
  });

  it('is one operation of the project file, which the command line builds the same', () => {
    expect(working.operations.map((op) => op.op)).toEqual(['replaceCompetition']);
    const op = working.operations[0]!;
    expect(op.op === 'replaceCompetition' && op.point).toHaveLength(2);
    expect(byCommandLine(working)).toEqual(working.files);
  });

  it('says where every row that named the old one stands, and a row can be let go', () => {
    const lines = pointLines(workingCtx(working), working.deleted[0]!);
    expect(lines.map((l) => `${l.link.reader} ${l.state}`)).toEqual([`${EUROPA_LEAGUE} pointed`, `${COMMUNITY_SHIELD} pointed`]);
    const less = togglePointed(made.state, FA_CUP, lines[0]!.link.path, false);
    const fewer = buildWorking(ws, less);
    expect(pointLines(workingCtx(fewer), fewer.deleted[0]!).map((l) => l.state)).toEqual(['can', 'pointed']);
    // The Europa League's row went with the FA Cup: its pot is filled by other rows, so nothing is held.
    expect(fewer.counts.errors).toBe(0);
    expect(togglePointed(less, FA_CUP, lines[0]!.link.path, true).deleted).toEqual(made.state.deleted!.map((d) => ({ ...d, pointed: [d.pointed![1], d.pointed![0]] })));
  });

  it('is only a deletion again when the design gets another asset id; the stock one stays deleted', () => {
    const moved = updateDesign(made.state, design.id, (d) => ({ ...d, options: { ...d.options, assetId: 9005 } }) as typeof d);
    const w = buildWorking(ws, moved);
    expect(replacementOf(moved, FA_CUP)).toBeNull();
    expect(w.deleted[0]).toMatchObject({ replacedBy: null, error: null });
    expect(resolvePath(w.model, 'UEFA/ENGL/C9005')).toBeDefined();
    expect(errorsOf(w)).toEqual([`entry.empty ${COMMUNITY_SHIELD}`]);
  });

  it('when the design cannot be built, the stock one is deleted all the same, and the export is held', () => {
    const broken = updateDesign(made.state, design.id, (d) => ({ ...d, options: { ...d.options, enter: [[{ league: 13, clubs: 1 }]] } }) as typeof d);
    const w = buildWorking(ws, broken);
    expect(w.designs[0]!.error).not.toBeNull();
    expect(w.deleted[0]).toMatchObject({ replacedBy: null, error: null });
    expect(resolvePath(w.model, FA_CUP)).toBeUndefined();
    expect(w.operations).toEqual([{ op: 'removeNode', node: FA_CUP }]);
    expect(exportBlocker(w)).toBe('One competition cannot be built yet. Open it in the Builder to see why.');
  });

  it('Undo puts the stock one back, and the design stays as a competition of its own with a free asset id', () => {
    const back = restoreDeleted(ctx, made.state, FA_CUP, LATER);
    expect(back.deleted).toBeUndefined();
    const moved = back.designs[0]!;
    expect(moved.kind === 'cup' && moved.options.assetId).toBe(9005);
    const w = buildWorking(ws, back);
    expect(w.designs[0]).toMatchObject({ path: 'UEFA/ENGL/C9005', error: null });
    expect(setting(w.model, resolvePath(w.model, FA_CUP)!, 'asset_id')).toBe('201');
    expect(w.counts.errors).toBe(0);
    expect(back.log!.at(-1)).toMatchObject({ what: 'restored', competition: FA_CUP, name: 'Emirates FA Cup' });
  });

  it('holds the export when a row it points here has nothing here any more', () => {
    const panel = deletionPanel(ctx, PLAY_OFFS)!;
    const target: ReplaceTarget = { path: PLAY_OFFS, parent: panel.parent, level: panel.level, number: panel.number, name: panel.name, lastSeason: panel.lastSeason };
    // Every row, the six into the play-off groups too; a super cup is one tie, with no S3 and no S4.
    const all = panel.effect.links.map((l) => l.path);
    const play = replaceWith(ctx, EMPTY_PROJECT, target, 'superCup', all, { at: AT, objects: 11, lines: 63, rows: 7 });
    const w = buildWorking(ws, play.state);
    const built = w.deleted[0]!;
    expect(w.designs[0]!.error).toBeNull();
    expect(built.replacedBy).toBe(play.design);
    expect(built.pointed.map((r) => r.cells[1])).toEqual(['schedule_forcecomp']);
    expect(built.failed.map((f) => f.why)).toEqual(['S3/G1', 'S3/G1', 'S3/G2', 'S3/G2', 'S4/G1', 'S4/G2'].map((at) => `the new competition has no ${at}`));
    expect(built.error).toBe('6 rows of other competitions that the project points at it cannot be pointed at it any more');
    expect(exportBlocker(w)).toBe('One deletion of this project is not as the project has it. Open its competition to see why.');
    // Taking those rows off puts it right.
    const fixed = built.failed.reduce((s, f) => togglePointed(s, PLAY_OFFS, f.row, false), play.state);
    expect(buildWorking(ws, fixed).deleted[0]!.error).toBeNull();
  });
});
