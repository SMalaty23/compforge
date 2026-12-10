/**
 * Starting the project over and opening a project file (Samer, 9 Dec 2026: "Start project over"). The project that
 * is put aside is saved first, as an export's project.json in a folder of its own under exports/, and a project
 * file brings it back: an export's project.json or the Builder's project as the app keeps it.
 */
import path from 'node:path';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { exportTarget } from '../dev/reference-data.ts';
import { Screens } from '../src/App.tsx';
import { EMPTY_PROJECT, type ProjectState } from '../src/project/design.ts';
import { planExport, PROJECT_FILE, projectFile } from '../src/project/export.ts';
import { copyFolder, holdsOf, readProjectFile } from '../src/project/file.ts';
import { buildWorking } from '../src/project/working.ts';
import { parseHash } from '../src/router.ts';
import { ProjectPanel, type ProjectPhase, type ProjectUi } from '../src/ui/ProjectMenu.tsx';
import { decodeBytes } from '../src/workspace/load.ts';
import { REPO, stockCtx, stockWorkspace } from './helpers.ts';
import { built, named, projectOf } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ws = stockWorkspace();
const nothing = (): void => {};
const ui = (over: Partial<ProjectUi> = {}): ProjectUi => ({
  holds: null, phase: { step: 'idle' }, onStartOver: nothing, onPick: nothing, onOpen: nothing, onLeave: nothing, ...over,
});
const panel = (over: Partial<ProjectUi> = {}): string => renderToString(<ProjectPanel ui={ui(over)} />);
const button = (markup: string, label: string): string => markup.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? '';

describe('a project put aside', () => {
  it('is saved in a folder of its own under exports/, named for the moment and the reason', () => {
    const when = new Date(2026, 11, 9, 20, 30, 5);
    expect(copyFolder(when, 'start-over')).toBe('compforge-20261209-203005-before-start-over');
    expect(copyFolder(when, 'opening')).toBe('compforge-20261209-203005-before-opening');
    // The dev server writes project.json there, as it writes an export's: a folder of plain letters, digits and dashes.
    for (const why of ['start-over', 'opening'] as const) {
      const target = exportTarget(path.join(REPO, 'exports'), path.join(REPO, 'reference'), copyFolder(when, why), PROJECT_FILE);
      expect(target).toEqual({ path: path.join(REPO, 'exports', copyFolder(when, why), 'project.json') });
    }
  });

  it('is the very project.json an export writes, so the command line and "Open a project file..." both read it', () => {
    const { state, working } = built([['cup', 'UEFA/SCOT', named('Trial Cup')]]);
    const check = planExport(ws, state, working, new Date(2026, 11, 9));
    if (!check.ok) throw new Error(check.reason);
    const exported = check.plan.files.find((f) => f.name === PROJECT_FILE)!;
    const copy = projectFile(ws, state, working);
    expect(copy.name).toBe(PROJECT_FILE);
    expect(decodeBytes(copy.bytes)).toBe(decodeBytes(exported.bytes));
    const read = readProjectFile(decodeBytes(copy.bytes));
    expect(read).toEqual({ ok: true, state, dropped: 0 });
  });
});

describe('what a project holds', () => {
  it('says nothing for a project that adds nothing', () => {
    expect(holdsOf(EMPTY_PROJECT)).toBeNull();
    // A log alone is nothing to keep.
    expect(holdsOf({ ...EMPTY_PROJECT, log: [{ at: '2026-12-09T20:00:00.000Z', text: 'Simplified a cup.' }] } as unknown as ProjectState)).toBeNull();
  });

  it('counts what it adds, in words', () => {
    const two = projectOf([['cup', 'UEFA/SCOT'], ['league', 'UEFA/SCOT']]);
    expect(holdsOf(two)).toBe('2 competitions');
    const more: ProjectState = { ...two, groups: [{ id: 'g1', name: 'Arab', nations: [111] }], deleted: [{ competition: 'UEFA/ENGL/C201', name: 'Emirates FA Cup' }] };
    expect(holdsOf(more)).toBe('2 competitions, 1 group of nations and 1 deletion');
  });
});

describe('reading a project file', () => {
  const state = projectOf([['cup', 'UEFA/SCOT', named('Trial Cup')]]);

  it("reads the Builder's project as the app keeps it", () => {
    expect(readProjectFile(JSON.stringify(state))).toEqual({ ok: true, state, dropped: 0 });
  });

  it("reads an export's project.json by the Builder's project it carries", () => {
    const working = buildWorking(ws, state);
    expect(readProjectFile(decodeBytes(projectFile(ws, state, working).bytes))).toEqual({ ok: true, state, dropped: 0 });
  });

  it('says why a file is not opened, and guesses nothing', () => {
    expect(readProjectFile('not json')).toEqual({ ok: false, why: 'it is not a JSON file' });
    expect(readProjectFile('[1, 2]')).toEqual({ ok: false, why: 'it is not a CompForge project' });
    expect(readProjectFile('{"name": "something else"}')).toEqual({ ok: false, why: 'it is not a CompForge project' });
    // A project file written for the command line alone has the changes and not the Builder's choices.
    const engineOnly = readProjectFile(JSON.stringify({ version: 2, compdata: 'reference/stock', nameOverrides: {}, operations: [] }));
    expect(engineOnly.ok).toBe(false);
    expect(engineOnly.ok ? '' : engineOnly.why).toContain('the app cannot open it');
    // Every competition unreadable: not opened as an empty project.
    expect(readProjectFile(JSON.stringify({ version: 1, designs: [{ id: 'd1', kind: 'nothing like it' }] }))).toEqual({ ok: false, why: 'none of its competitions could be read' });
  });

  it('opens what it can read and counts what it leaves out', () => {
    const raw = { ...state, designs: [...state.designs, { id: 'd99', kind: 'nothing like it' }] };
    expect(readProjectFile(JSON.stringify(raw))).toEqual({ ok: true, state, dropped: 1 });
  });
});

describe('the Project panel', () => {
  it('has nothing to start over from while the project adds nothing', () => {
    const markup = panel();
    const page = visibleText(markup);
    expect(page).toContain('Stock FC 27 data, nothing added. It is kept in this window until you export it.');
    expect(page).toContain('There is nothing in it to empty.');
    expect(button(markup, 'Start over')).toContain('disabled=""');
    expect(button(markup, 'Open a project file...')).not.toContain('disabled=""');
    expect(markup).toMatch(/<input[^>]*type="file"[^>]*accept=".json,application\/json"/);
  });

  it('says a copy is saved first, and asks for a second click before it starts over', () => {
    const markup = panel({ holds: '1 country, 1 competition and 20 clubs' });
    const page = visibleText(markup);
    expect(page).toContain('Stock FC 27 data and your 1 country, 1 competition and 20 clubs.');
    expect(page).toContain('A copy is saved first, as project.json in a new folder under exports/, and "Open a project file..." brings it back.');
    // The first click only arms it.
    expect(button(markup, 'Start over')).not.toContain('disabled=""');
    expect(page).not.toContain('Click again');
  });

  it('waits while the copy is saved', () => {
    const markup = panel({ holds: '2 competitions', phase: { step: 'saving' } });
    expect(visibleText(markup)).toContain('Saving a copy of the project...');
    expect(button(markup, 'Start over')).toContain('disabled=""');
    expect(button(markup, 'Open a project file...')).toContain('disabled=""');
  });

  it('shows a file that was picked, and opens it only on "Open it"', () => {
    const picked: ProjectPhase = { step: 'picked', name: 'project.json', holds: '1 country and 20 clubs', dropped: 1, state: EMPTY_PROJECT };
    const page = visibleText(panel({ holds: '2 competitions', phase: picked }));
    expect(page).toContain('project.json : 1 country and 20 clubs. 1 of its competitions could not be read and is left out.');
    expect(page).toContain('It takes the place of the project in this window. Yours is saved first, as project.json in a new folder under exports/.');
    expect(page).toContain('Open it');
    expect(page).toContain('Leave it');
    expect(page).not.toContain('Start over');
    // Into an empty project there is nothing to save first.
    expect(visibleText(panel({ phase: picked }))).toContain('It becomes the project in this window.');
  });

  it('says where the project that was put aside is', () => {
    const copy = 'C:\\compforge\\exports\\compforge-20261209-203005-before-start-over\\project.json';
    const page = visibleText(panel({ phase: { step: 'done', text: 'Started over: the project is empty, back to stock FC 27.', copy } }));
    expect(page).toContain('Started over: the project is empty, back to stock FC 27.');
    expect(page).toContain(`The project you had is saved in a new folder: ${copy}`);
    expect(page).toContain('"Open a project file..." below brings it back.');
    expect(visibleText(panel({ phase: { step: 'failed', text: 'Nothing changed: the project could not be saved first (disk full).' } })))
      .toContain('Nothing changed: the project could not be saved first (disk full).');
  });

  it('is in the top bar when the app has a project, and not on a screen rendered without one', () => {
    const ctx = stockCtx();
    const memory = { world: null, competition: null };
    const route = parseHash('#/world/UEFA/ENGL');
    expect(renderToString(<Screens ws={ws} ctx={ctx} route={route} memory={memory} />)).not.toContain('project-button');
    const project = { state: EMPTY_PROJECT, working: buildWorking(ws, EMPTY_PROJECT), onChange: nothing, phase: { step: 'idle' as const }, onExport: nothing, file: ui() };
    const markup = renderToString(<Screens ws={ws} ctx={ctx} route={route} memory={memory} project={project} />);
    expect(markup).toContain('<button type="button" class="status project-button" aria-expanded="false" aria-haspopup="dialog">Project</button>');
    // The panel opens on a click; until then nothing of it is on the page.
    expect(markup).not.toContain('project-panel');
  });
});
