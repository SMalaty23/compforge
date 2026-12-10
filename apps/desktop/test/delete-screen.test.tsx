/**
 * Deleting a stock competition on the screens (Samer, 9 Dec 2026): the Competition screen's
 * "Delete..." and "Replace with a design..." with what goes, the page of a deleted competition, the
 * line on a design in its place, the Builder's list of rows that named it, the validator panel's
 * list and the footer. What the project does is in delete-project.test.ts.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { deletionChecks, deletionPanel } from '../src/model/delete.ts';
import { replaceWith, wholeLinks } from '../src/project/delete.ts';
import { EMPTY_PROJECT, withDeleted, type ProjectState } from '../src/project/design.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { parseHash } from '../src/router.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { CompetitionScreen } from '../src/ui/Competition.tsx';
import { deletedItems, DeletedList, DeletionPanelView } from '../src/ui/Delete.tsx';
import { yours } from '../src/ui/Shell.tsx';
import type { Workspace } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ws = stockWorkspace();
const ctx = stockCtx();
const FA_CUP = 'UEFA/ENGL/C201';
const PREMIER_LEAGUE = 'UEFA/ENGL/C13';
const NOTED = { at: '2026-12-09T17:30:00', objects: 116, lines: 1017, rows: 2 };
const noop = (): void => {};

/** The whole app on the working model, as App.tsx puts it together. */
function app(hash: string, state: ProjectState, working: Working = buildWorking(ws, state)): string {
  const base: Workspace = { ...ws, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state, working, onChange: noop, phase: { step: 'idle' }, onExport: noop };
  return renderToString(<Screens ws={base} ctx={workingCtx(working)} route={parseHash(hash)} memory={{ world: null, competition: null }} project={props} />);
}

const faDeleted = withDeleted(EMPTY_PROJECT, { competition: FA_CUP, name: 'Emirates FA Cup' }, NOTED);
const faReplaced = replaceWith(ctx, EMPTY_PROJECT, {
  path: FA_CUP, parent: 'UEFA/ENGL', level: 3, number: 201, name: 'Emirates FA Cup', lastSeason: deletionPanel(ctx, FA_CUP)!.lastSeason,
}, 'cup', wholeLinks(deletionPanel(ctx, FA_CUP)!.effect.links), NOTED);

describe('the Competition screen of a stock competition', () => {
  it('offers to delete it, or to build a design in its place', () => {
    const page = visibleText(app(`#/competition/${FA_CUP}`, EMPTY_PROJECT));
    expect(page).toContain('Comes with the game. Delete... Replace with a design...');
  });

  it('offers nothing without a project, and nothing on a competition the project builds', () => {
    const page = visibleText(renderToString(<CompetitionScreen ctx={ctx} path={FA_CUP} view="fan" />));
    expect(page).not.toContain('Delete...');
    const replaced = buildWorking(ws, faReplaced.state);
    expect(visibleText(app(`#/competition/${FA_CUP}`, faReplaced.state, replaced))).not.toContain('Delete...');
  });
});

describe('what goes, before anything is done', () => {
  const panel = deletionPanel(ctx, FA_CUP)!;
  const project = { state: EMPTY_PROJECT, working: buildWorking(ws, EMPTY_PROJECT), onChange: noop };
  const view = (mode: 'delete' | 'replace', p = panel): string => visibleText(renderToString(<DeletionPanelView ctx={ctx} panel={p} mode={mode} project={project} onClose={noop} />));

  it('the FA Cup: its objects and lines, and the two rows of other competitions that go with it', () => {
    const page = view('delete');
    expect(page).toContain(
      'Emirates FA Cup: 116 objects and 1,017 lines (compobj 116 · settings 154 · standings 394 · advancement 302 · schedule 26 · tasks 6 · initteams 2 · objectives 16 · compids 1), and 2 rows of other competitions.',
    );
    expect(page).toContain('These 2 go with it.');
    expect(page).toContain('UEFA Europa League takes its winner, with Premier League to fall back on (FillFromCompTableBackupLeague, into S1/G1)');
    expect(page).toContain('Community Shield takes its winner (FillFromCompTable, into S1/G1)');
    expect(page).toContain('Validating and playing two seasons without it...');
    expect(page).toContain('Delete it Leave it The stock files are never changed: it is left out of what an export writes, and Undo puts it back.');
  });

  it('to replace it: the rows can be pointed at the new one, and the format starts as a cup', () => {
    const markup = renderToString(<DeletionPanelView ctx={ctx} panel={panel} mode="replace" project={project} onClose={noop} />);
    expect(markup.match(/type="checkbox"/g)).toHaveLength(2);
    expect(markup.match(/checked=""/g)).toHaveLength(2);
    expect(markup).toMatch(/<option value="cup" selected="">Cup<\/option>/);
    const page = visibleText(markup);
    expect(page).toContain('These 2 go with it, unless they are pointed at the new one.');
    expect(page).toContain('Delete it and build the new one');
    expect(page).toContain("The new one has its asset id (201) and sits where it sat, so the game's name for it and every row that names it by its id keep working. It starts with its last season (2 clubs).");
  });

  it('a league: its league stays with its clubs, and the rows that name it by its id are listed (Samer: "Yes, clubs stay")', () => {
    const page = view('delete', deletionPanel(ctx, PREMIER_LEAGUE)!);
    expect(page).toContain('Its league stays');
    expect(page).toContain('Premier League (league 13) keeps its 20 clubs in leagueteamlinks.txt, and the rows that name the league by its id stay.');
    expect(page).toContain('promotes clubs into its league (info_league_promo)');
    expect(page).toContain('takes clubs of its league (FillFromLeagueInOrder)');
  });

  it('what the validator and the dry run say without it', () => {
    const checks = deletionChecks(ctx, FA_CUP, ws)!;
    expect(checks.validator.before).toEqual(ws.counts);
    expect(checks.validator.after.errors).toBe(1);
    expect(checks.validator.added.map((i) => i.msg)).toEqual([expect.stringMatching(/^C228\/S1\/G1 has 2 places and its fill tasks bring 1 club/)]);
    expect(checks.dryRun.before.problems).toBe(0);
    expect(checks.dryRun.added.length).toBeGreaterThan(0);
    expect(checks.dryRun.added.every((l) => /C228|Community Shield/.test(l.text))).toBe(true);
  });
});

describe('a deleted competition', () => {
  const working = buildWorking(ws, faDeleted);

  it('has a page of its own: what went, Undo, and a design to build in its place', () => {
    const page = visibleText(app(`#/competition/${FA_CUP}`, faDeleted, working));
    expect(page).toContain('Emirates FA Cup UEFA/ENGL/C201 · deleted in this project');
    expect(page).toContain('Deleted 116 objects and 1,017 lines');
    expect(page).toContain('are left out of what an export writes, and 2 rows of other competitions with them. The stock files are as they were. Undo');
    expect(page).toContain('Community Shield takes its winner (FillFromCompTable, into S1/G1)');
    expect(page).toContain('Build a design in its place');
  });

  it('is listed in the validator\'s panel with Undo, and counted in the footer', () => {
    const list = visibleText(renderToString(<DeletedList ui={{ items: deletedItems(faDeleted, working), onUndo: noop }} />));
    expect(list).toContain('Deleted stock competitions this project takes out');
    expect(list).toContain('Emirates FA Cup: 116 objects and 1,017 lines left out, and 2 rows of other competitions. Undo');
    expect(visibleText(app('#/world', faDeleted, working))).toContain('Stock FC 27 data and 1 deletion of yours');
    expect(yours({ designs: 1, deleted: 1 })).toBe('1 competition and 1 deletion');
  });
});

describe('a design in a deleted competition\'s place', () => {
  const working = buildWorking(ws, faReplaced.state);

  it('says on the Competition screen that it takes the stock one\'s place, with Undo', () => {
    const page = visibleText(app(`#/competition/${FA_CUP}`, faReplaced.state, working));
    expect(page).toContain('Replaced Built from your design in the place of the stock Emirates FA Cup, which this project deletes. It has its asset id and sits where it sat; 2 rows of other competitions name it.');
    expect(page).toContain('Undo puts the stock one back, and your design stays as a competition of its own with asset id 9005. Open it in the Builder Undo');
  });

  it('lists in the Builder the rows of other competitions that named the stock one, with where each stands', () => {
    const page = visibleText(renderToString(
      <BuilderScreen ctx={workingCtx(working)} state={faReplaced.state} working={working} openId={faReplaced.design} home="UEFA/ENGL" onChange={noop} />,
    ));
    expect(page).toContain('Takes the place of Emirates FA Cup');
    expect(page).toContain('UEFA Europa League takes its winner, with Premier League to fall back on (FillFromCompTableBackupLeague, into S1/G1) names this one. Let it go');
    expect(page).toContain('Community Shield takes its winner (FillFromCompTable, into S1/G1) names this one. Let it go');
  });

  it('counts as a competition and a deletion of yours', () => {
    expect(visibleText(app('#/world', faReplaced.state, working))).toContain('Stock FC 27 data and 1 competition and 1 deletion of yours');
  });

  it('a row that names a group of the old one can be pointed at the group of the new one at that address, and says what that means', () => {
    const panel = deletionPanel(ctx, 'UEFA/ENGL/C414')!;
    const target = { path: panel.path, parent: panel.parent, level: panel.level, number: panel.number, name: panel.name, lastSeason: panel.lastSeason };
    // Only the link of the Championship to its play-off is pointed at first: it names the competition itself.
    const play = replaceWith(ctx, EMPTY_PROJECT, target, 'cup', wholeLinks(panel.effect.links), NOTED);
    const w = buildWorking(ws, play.state);
    const page = visibleText(renderToString(<BuilderScreen ctx={workingCtx(w)} state={play.state} working={w} openId={play.design} home="UEFA/ENGL" onChange={noop} />));
    expect(page).toContain('EFL Championship names it as the play-off its season leads into (schedule_forcecomp) names this one.');
    expect(page).toContain('EFL Championship sends the 5th of S1/G1 into its S3/G1, place 1 (advancement.txt) goes with the old one, unless it is pointed here. This one has a S3/G1 too: pointed here, the row names that, whatever it is for in this competition. Point it here');
    expect(page).toContain('Point all 6 here');
  });
});
