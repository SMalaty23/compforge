/**
 * The simplifier on the screens (SMART.md §2, Samer's paper): what it says about a
 * competition, the Simplify panel with its check and the files before and after, the note
 * on the Competition screen and in the Builder, the list in the validator's panel, and the
 * Export panel. The rules and the check are the engine's, and its own tests hold them
 * (packages/engine/test/simplify.test.ts); the project's side is in simplify-project.test.ts.
 */
import type { BlocksOptions } from '@compforge/engine';
import { isValidElement, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens } from '../src/App.tsx';
import { effectFiles, effectWords, madeWords, simplifyNote, simplifyOverview, simplifyPanel } from '../src/model/simplify.ts';
import { DESIGN_KINDS, EMPTY_PROJECT, withSimplified, type LogEntry, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, exportFileCount } from '../src/project/export.ts';
import { buildWorking } from '../src/project/working.ts';
import { competitionHref, parseHash } from '../src/router.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { CompetitionScreen } from '../src/ui/Competition.tsx';
import { ExportPanel, yours, type ExportUi } from '../src/ui/Shell.tsx';
import { SimplifierBox, SimplifierList, SimplifyLog, SimplifyPanelView, whenText } from '../src/ui/Simplify.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, options, workingCtx, type Step } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ws = stockWorkspace();
const ctx = stockCtx();
const WORLD_CUP = 'C1991';
const CHAMPIONS_LEAGUE = 'UEFA/C223';
const PREMIER_LEAGUE = 'UEFA/ENGL/C13';
/** What goes out of the World Cup: its third setup stage and the twelve pots in it. */
const WC_REMOVES = [`${WORLD_CUP}/S3`, ...Array.from({ length: 12 }, (_, i) => `${WORLD_CUP}/S3/G${i + 1}`)];
/** Times of this PC with no zone, so what is printed is the same wherever the tests run. */
const AT = '2026-12-06T18:02:00';
const LATER = '2026-12-06T18:30:00';
const WC_NOTED = { at: AT, name: "Men's Int. Cup", objects: 13, lines: 110, retargeted: 48 };

const wcSimplified = (state: ProjectState = EMPTY_PROJECT): ProjectState => withSimplified(state, { competition: WORLD_CUP, removes: WC_REMOVES }, WC_NOTED);
const text = (node: ReactNode): string => visibleText(renderToString(node));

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

describe('a competition the project builds', () => {
  const made = built([['blocks', 'UEFA/SCOT', options(BOARD)]]);
  const boardSimplified = (state: ProjectState): ProjectState =>
    withSimplified(state, { competition: BOARD_PATH, removes: BOARD_REMOVES }, { at: AT, name: 'New competition', objects: 2, lines: 27, retargeted: 12 });
  const state = boardSimplified(made.state);
  const working = buildWorking(ws, state);

  it('gets the same note as a stock one (Samer: "Stock shape, Simplify button")', () => {
    expect(made.working.designs[0]).toMatchObject({ path: BOARD_PATH, error: null });
    const note = simplifyNote(made.ctx, BOARD_PATH)!;
    expect(note.findings.map((f) => `${f.label} in ${f.stage}: ${f.offered ? 'offered' : 'shown'}`)).toEqual(['Pass-through in S2: offered']);
    expect(note.findings[0]!.text).toBe('S2/G1 only copies its 12 clubs 1:1 into S3/G1. With the 12 rows that send clubs into it pointed straight at that group, the stage and its pot can go.');
    expect(effectWords(note.effect!)).toBe('2 objects and 27 lines');
    expect(simplifyPanel(made.ctx, BOARD_PATH)!.record).toEqual({ competition: BOARD_PATH, removes: BOARD_REMOVES, objects: 2, lines: 27, retargeted: 12 });
  });

  it('says in its check what the validator in the top bar says: a name FET does not have yet is a warning here', () => {
    const validator = simplifyPanel(made.ctx, BOARD_PATH)!.checks.find((c) => c.what === 'validator')!;
    expect([made.working.counts.errors, made.working.counts.warnings]).toEqual([0, 1]);
    expect(validator).toMatchObject({ state: 'ok', text: 'It says the same about the files before and after: no error, 1 warning and 7 notes.' });
  });

  it('has nothing to take out in any format as the Builder makes it: only a board put together by hand can', () => {
    // SMART.md question 3 was whether new competitions should be built lean. They are built like their stock originals,
    // and nothing would change if they were not: a format copies its original from the part that is played on, and the
    // pots that only copy clubs on lie before that part (a copy of the World Cup starts at its group stage).
    const euro = options({ enter: [{ league: 14, clubs: 24 }], groups: 6, groupSize: 4, through: 'bestThirds' });
    const worldCup = options({ enter: [{ league: 14, clubs: 24 }, { league: 60, clubs: 24 }], groups: 12, groupSize: 4, through: 'bestThirds' });
    const projects = [
      built([
        ...DESIGN_KINDS.filter((kind) => kind !== 'aperturaClausura').map((kind): Step => [kind, 'UEFA/ENGL']),
        ['groupsKnockout', 'UEFA/ENGL', options({ through: 'paired' })], ['groupsKnockout', 'UEFA/ENGL', options({ through: 'draw' })],
        ['groupsKnockout', 'UEFA/ENGL', euro], ['groupsKnockout', 'UEFA/ENGL', worldCup],
      ]),
      // An Apertura and a Clausura need a league with no competition of its own, so they are a project of their own.
      built([['aperturaClausura', 'UEFA/ENGL']]),
    ];
    const found: string[] = [];
    let competitions = 0;
    for (const { state, working, ctx: made } of projects) {
      expect(working.designs.map((d) => d.error)).toEqual(state.designs.map(() => null));
      working.designs.forEach((design, i) => {
        for (const path of design.paths) {
          competitions++;
          const note = simplifyNote(made, path)!;
          expect(note.effect, path).toBeNull();
          for (const f of note.findings) found.push(`${state.designs[i]!.kind}: ${f.label} in ${f.stage}, ${f.offered ? 'offered' : 'shown only'}`);
        }
      });
    }
    expect(competitions).toBe(18);
    // The two play-off formats copy the empty first stage their stock originals open with. It is shown, and never taken out
    // (Samer, 6 Dec 2026: "Show only").
    expect(found).toEqual(['playoff: Dead in S1, shown only', 'relegationPlayoff: Dead in S1, shown only']);
  });

  it('is offered in the Builder, under the board', () => {
    const page = text(<BuilderScreen ctx={made.ctx} state={made.state} working={made.working} openId="d1" home="UEFA/SCOT" onChange={() => {}} />);
    expect(page).toContain('Note Could be simplified: 2 objects and 27 lines fewer, and nothing changes.');
    expect(page).toContain('Simplify...');
    const after = text(<BuilderScreen ctx={workingCtx(working)} state={state} working={working} openId="d1" home="UEFA/SCOT" onChange={() => {}} />);
    expect(after).toContain('Simplified 2 objects and 27 lines taken out, and 12 rows of advancement.txt pointed at another group.');
    expect(after).toContain('Undo');
    expect(after).not.toContain('Could be simplified');
  });
});

describe('what the simplifier says about a competition', () => {
  it('offers the World Cup\'s twelve pots, with what goes', () => {
    const note = simplifyNote(ctx, WORLD_CUP)!;
    expect(note).toMatchObject({ path: WORLD_CUP, name: "Men's Int. Cup" });
    expect(note.findings).toEqual([{
      rule: 'passThrough', label: 'Pass-through', stage: 'S3', offered: true,
      text: 'The 12 pots of S3 only copy their teams 1:1 into the groups of S4. With the 48 rows that draw teams into them pointed straight at those groups, the stage and its pots can go.',
      proof: ['The files already have 72 rows that are a draw out of a pot straight into a table, in European Champ. and EFL Trophy.'],
      reasons: [],
    }]);
    expect(effectWords(note.effect!)).toBe('13 objects and 110 lines');
    expect(effectFiles(note.effect!)).toBe('compobj 13 · settings 1 · standings 48 · advancement 48');
    expect(madeWords(note.effect!)).toBe('13 objects and 110 lines taken out, and 48 rows of advancement.txt pointed at another group.');
  });

  it('shows the Champions League\'s pot of one and says why it stays', () => {
    const note = simplifyNote(ctx, CHAMPIONS_LEAGUE)!;
    expect(note.effect).toBeNull();
    expect(note.findings).toHaveLength(1);
    expect(note.findings[0]).toMatchObject({
      label: 'Pass-through', stage: 'S11', offered: false,
      text: 'S11/G1 only copies its one club 1:1 into S12/G1 (League). With the one row that sends a club into it pointed straight at that group, the pot can go.',
      reasons: ['The group that stays in S11 would be G2. Whether the game minds a stage whose groups are not numbered from G1 with no gap is not known, so CompForge leaves it.'],
    });
  });

  it('has nothing to say about a plain league, and there is none for what is no competition', () => {
    expect(simplifyNote(ctx, PREMIER_LEAGUE)).toMatchObject({ findings: [], effect: null });
    expect(simplifyNote(ctx, 'UEFA/ENGL')).toBeNull();
    expect(simplifyNote(ctx, 'NOPE')).toBeNull();
    expect(simplifyPanel(ctx, 'UEFA/ENGL')).toBeNull();
  });

  it('never leaves a placeholder or an id in a sentence', () => {
    for (const path of [WORLD_CUP, CHAMPIONS_LEAGUE, 'UEFA/C981', 'UEFA/ENGL/C414']) {
      const panel = simplifyPanel(ctx, path, 1)!;
      const said = [...panel.note.findings.flatMap((f) => [f.text, ...f.proof, ...f.reasons]), ...panel.checks.flatMap((c) => [c.text, ...c.differences])];
      expect(said.length).toBeGreaterThan(0);
      for (const line of said) expect(line).not.toMatch(/\{obj:|\{league:|undefined|#\d/);
    }
  });
});

describe('the Simplify panel of the World Cup', () => {
  const panel = simplifyPanel(ctx, WORLD_CUP)!;

  it('has the check part by part, played twenty times, and nothing differs', () => {
    expect(panel.equivalent).toBe(true);
    expect(panel.replays).toBe(20);
    expect(panel.checks.map((c) => `${c.label}: ${c.state}`)).toEqual([
      'Nothing else in the files: ok', 'The entrants: ok', 'The pots: ok', 'Who can meet whom: ok', "Every team's path: ok", "The competition's table: ok",
      'The validator: ok', 'Played with the same seeds: ok',
    ]);
    expect(panel.checks[0]!.text).toBe('What goes is 13 objects and the 97 lines that are theirs alone. 48 rows of advancement.txt name another group. Every other line of every file is as it was.');
    expect(panel.checks.at(-1)!.text).toMatch(/^20 times before and after, as the season 2030\/31: the same [\d,]+ games with the same results, the same tables and the same findings\.$/);
  });

  it('lays the lines that go and the lines that change next to the files, with the numbers of today', () => {
    expect(panel.files.map((f) => `${f.file}: ${f.changed.length} change, ${f.gone.length} go`)).toEqual([
      'compobj: 0 change, 13 go', 'settings: 0 change, 1 go', 'standings: 0 change, 48 go', 'advancement: 48 change, 48 go',
    ]);
    const [compobj, settings, standings, advancement] = panel.files;
    expect(compobj!.gone[0]).toEqual({ line: 17, text: '16,4,S3,FCE_Setup_Stage,1', becomes: null, gloss: '' });
    expect(compobj!.gone.at(-1)).toMatchObject({ line: 29, text: '28,5,G12, ,16' });
    expect(settings!.gone).toEqual([{ line: 61, text: '16,match_stagetype,SETUP', becomes: null, gloss: '' }]);
    expect(standings!.gone.map((l) => l.text).slice(0, 5)).toEqual(['17,0', '17,1', '17,2', '17,3', '18,0']);
    // A draw into a pot becomes a draw into the group the pot copied into: the row stays, and names another group.
    expect(advancement!.changed[0]).toEqual({ line: 52, text: '9,0,17,1', becomes: '9,0,30,1', gloss: 'into S4/G1 (Group A), place 1' });
    expect(advancement!.changed.at(-1)).toEqual({ line: 99, text: '14,0,28,4', becomes: '14,0,41,4', gloss: 'into S4/G12 (Group L), place 4' });
    // The pots' own rows go.
    expect(advancement!.gone[0]).toMatchObject({ line: 100, text: '17,1,30,1' });
    expect(advancement!.gone.at(-1)).toMatchObject({ line: 147, text: '28,4,41,4' });
    // Every line is a line of the file as it is.
    for (const file of panel.files) for (const l of [...file.changed, ...file.gone]) expect(l.line).toBeGreaterThan(0);
  });

  it('says what an export then renumbers, and what the project would record', () => {
    // Everything behind the World Cup's third stage gets the next number: the same count the working model reports.
    expect(panel.renumbered).toEqual(buildWorking(ws, wcSimplified()).renumbered);
    expect(panel.renumbered.objects).toBe(ws.model.nodes.size - 29);
    expect(panel.record).toEqual({ competition: WORLD_CUP, removes: WC_REMOVES, objects: 13, lines: 110, retargeted: 48 });
  });

  it('is only for reading where nothing is offered: the Champions League', () => {
    const ucl = simplifyPanel(ctx, CHAMPIONS_LEAGUE)!;
    expect(ucl).toMatchObject({ checks: [], equivalent: false, files: [], record: null });
    expect(ucl.note.findings).toHaveLength(1);
  });

  it('reads as: what would go, the check, the files before and after, and two buttons', () => {
    const html = renderToString(<SimplifyPanelView panel={panel} onTake={() => {}} onClose={() => {}} />);
    const page = visibleText(html);
    expect(page).toContain('What would go');
    expect(page).toContain('Pass-through in S3 can be taken out');
    expect(page).toContain('13 objects and 110 lines fewer (compobj 13 · settings 1 · standings 48 · advancement 48), and 48 rows of advancement.txt pointed at another group. 5 setup stages before, 4 after.');
    expect(page).toContain('The check, before against after: nothing changes');
    expect(page).toContain('Played with the same seeds. 20 times before and after');
    expect(page).toContain("\"Nothing changes\" is by the dry run's reading of the files");
    expect(page).toContain('It is that reading, not a test in the game.');
    expect(page).toContain('The files, before and after');
    expect(page).toContain('advancement.txt 48 lines change · 48 lines go');
    expect(page).toContain('52 9,0,17,1 → 9,0,30,1 into S4/G1 (Group A), place 1');
    expect(html).toContain('<del>16,4,S3,FCE_Setup_Stage,1</del>');
    // A long file shows its first lines of each kind; the rest is a click away.
    expect(page).toContain('Show all 96 lines');
    expect(html.match(/class="file-line simp-changed"/g)).toHaveLength(4);
    expect(page).toMatch(/An export then gives every object behind what went the next number, as it always does: 1,896 objects get another id, and [\d,]+ lines change only because of that\./);
    expect(html).toContain('<button type="button" class="simp-take">Take it out</button>');
    expect(html).toContain('<button type="button" class="simp-leave">Leave it as it is</button>');
    expect(page).toContain('The stock files are never changed, and one click puts it back.');
  });

  it('cannot take anything out without a project, or when the check finds a difference', () => {
    const reading = renderToString(<SimplifyPanelView panel={panel} onClose={() => {}} />);
    expect(reading).not.toContain('simp-take');
    expect(reading).toContain('<button type="button" class="simp-leave">Close</button>');
    const refused = renderToString(<SimplifyPanelView panel={{ ...panel, equivalent: false, checks: panel.checks.map((c, i) => (i === 3 ? { ...c, state: 'failed', differences: ['S6/G1 would meet another club'] } : c)) }} onTake={() => {}} onClose={() => {}} />);
    expect(visibleText(refused)).toContain('The check, before against after: something changes');
    expect(visibleText(refused)).toContain('S6/G1 would meet another club');
    expect(refused).not.toContain('simp-take');
  });
});

describe('the simplifier on the Competition screen', () => {
  const page = (path: string, view: 'fan' | 'structure' | 'data' = 'fan', at = ctx, project?: Parameters<typeof CompetitionScreen>[0]['project']): string =>
    renderToString(<CompetitionScreen ctx={at} path={path} view={view} project={project} />);

  it('is a note with a Simplify button on the World Cup, in every view', () => {
    for (const view of ['fan', 'structure', 'data'] as const) {
      const html = page(WORLD_CUP, view);
      expect(visibleText(html)).toContain(
        'Note Could be simplified: 13 objects and 110 lines fewer, and nothing changes. The 12 pots of S3 only copy their teams 1:1 into the groups of S4. '
        + 'With the 48 rows that draw teams into them pointed straight at those groups, the stage and its pots can go. Simplify...',
      );
      expect(html).toContain('<button type="button" class="simp-btn">Simplify...</button>');
      // Nothing is taken out by itself: the panel is a click away.
      expect(html).not.toContain('simp-panel');
    }
  });

  it('shows what it found in the Champions League, with why nothing is taken out', () => {
    const html = page(CHAMPIONS_LEAGUE);
    const said = visibleText(html);
    expect(said).toContain('Note The simplifier has 1 finding here. Shown only: nothing is taken out.');
    expect(said).toContain('Pass-through in S11 shown only');
    expect(said).toContain('Not taken out: The group that stays in S11 would be G2.');
    // The stage is a link to its card on the Structure board.
    expect(html).toContain(`<a href="${competitionHref(CHAMPIONS_LEAGUE, 'structure', 'S11').replace(/&/g, '&amp;')}">S11</a>`);
    expect(html).not.toContain('simp-btn');
  });

  it('shows the empty first stage of a play-off, and offers nothing', () => {
    const said = visibleText(page('UEFA/ENGL/C414'));
    expect(said).toContain('The simplifier has 1 finding here. Shown only: nothing is taken out.');
    expect(said).toContain('Dead in S1 shown only');
    expect(said).toContain('what the game does with an empty stage there is not known');
  });

  it('is not there where it has nothing to say', () => {
    expect(page(PREMIER_LEAGUE)).not.toContain('class="simp"');
    expect(page(PREMIER_LEAGUE, 'structure')).not.toContain('Simplifier');
  });

  it('has a key of its own on the page, so the note of another competition never stays on screen', () => {
    // Seen in the running app: the note and the Structure view shared the path as their key, and after a change of
    // address the World Cup's note stood on the Premier League's page. A page that is only rendered once cannot show that.
    for (const view of ['fan', 'structure', 'data'] as const) {
      const main = CompetitionScreen({ ctx, path: WORLD_CUP, view });
      if (!isValidElement<{ children: ReactNode[] }>(main)) throw new Error('the screen is one element');
      const keys = main.props.children.flatMap((child) => (isValidElement(child) && child.key !== null ? [child.key] : []));
      expect(keys.length, view).toBeGreaterThan(0);
      expect(new Set(keys).size, `${view}: ${keys.join(', ')}`).toBe(keys.length);
    }
  });

  it('says what was taken out, when, and offers to undo it', () => {
    const state = wcSimplified();
    const working = buildWorking(ws, state);
    const html = page(WORLD_CUP, 'structure', workingCtx(working), { state, working, onChange: () => {} });
    const said = visibleText(html);
    expect(said).toContain(
      'Simplified 13 objects and 110 lines taken out, and 48 rows of advancement.txt pointed at another group. Made 6 Dec 2026, 18:02. '
      + 'The stock files are as they were; an export writes the shorter ones. Undo',
    );
    expect(html).toContain('<button type="button" class="simp-btn">Undo</button>');
    expect(said).toContain("The project's log 1 line 6 Dec 2026, 18:02 Simplified Men's Int. Cup : 13 objects and 110 lines taken out.");
    expect(said).not.toContain('Could be simplified');
    // The board is the shorter competition.
    expect(said).toContain('11 stages · 58 groups · 183 lines of advancement');
  });
});

describe('the simplifier\'s lines, state by state', () => {
  const note = simplifyNote(ctx, WORLD_CUP)!;
  const quiet = simplifyNote(ctx, PREMIER_LEAGUE)!;
  const effect = note.effect!;

  it('says so while a simplification is being made', () => {
    const html = renderToString(<SimplifierBox note={note} pending onOpen={() => {}} />);
    expect(visibleText(html)).toContain('Taking it out and checking it again...');
    expect(html).not.toContain('Simplify...');
  });

  it('says why a simplification cannot be made any more, and offers to take it off', () => {
    const html = renderToString(<SimplifierBox note={note} made={{ competition: WORLD_CUP, effect: null, error: 'C1991 would now lose C1991/S3' }} onOpen={() => {}} onUndo={() => {}} />);
    const said = visibleText(html);
    expect(said).toContain(
      'The project has a simplification of this competition that cannot be made any more: C1991 would now lose C1991/S3. '
      + 'The competition is shown as the files have it, and nothing is exported until the simplification is taken off.',
    );
    expect(html).toContain('<button type="button" class="simp-btn">Take it off</button>');
    expect(html).toContain('role="alert"');
  });

  it('is there for a competition with nothing left to find, once it is simplified', () => {
    const html = renderToString(<SimplifierBox note={quiet} made={{ competition: PREMIER_LEAGUE, effect, error: null }} />);
    expect(visibleText(html)).toContain('Simplified 13 objects and 110 lines taken out');
    // Nobody to undo it for: without a project the line is only for reading.
    expect(html).not.toContain('simp-btn');
    expect(renderToString(<SimplifierBox note={quiet} />)).toBe('');
  });

  it('names its competition where a screen has several', () => {
    const html = renderToString(<SimplifierBox note={note} label="Upper cup" onOpen={() => {}} />);
    expect(html).toContain('aria-label="Simplifier: Upper cup"');
    expect(html).toContain('<b class="simp-label">Upper cup</b>');
  });

  it('prints a time as this PC has it', () => {
    expect(whenText(AT)).toBe('6 Dec 2026, 18:02');
    expect(whenText('not a time')).toBe('not a time');
  });

  it('lists the log newest first', () => {
    const log: LogEntry[] = [
      { ...WC_NOTED, what: 'simplified', competition: WORLD_CUP },
      { ...WC_NOTED, at: LATER, what: 'undone', competition: WORLD_CUP },
    ];
    const html = renderToString(<SimplifyLog log={log} />);
    expect(visibleText(html)).toContain(
      "The project's log 2 lines 6 Dec 2026, 18:30 Put back Men's Int. Cup : 13 objects and 110 lines back. 6 Dec 2026, 18:02 Simplified Men's Int. Cup : 13 objects and 110 lines taken out.",
    );
    expect(html).toContain(`<a href="${competitionHref(WORLD_CUP, 'structure')}">`);
    expect(renderToString(<SimplifyLog log={[]} />)).toBe('');
  });
});

describe('the simplifier across all the data: its list in the validator\'s panel', () => {
  const overview = simplifyOverview(ctx, []);

  it('finds the one competition of stock it offers to simplify, and the ten it only shows something in', () => {
    expect(overview.made).toEqual([]);
    expect(overview.offered).toEqual([{ path: WORLD_CUP, name: "Men's Int. Cup", text: '13 objects and 110 lines fewer.' }]);
    expect(overview.shown.map((item) => item.path)).toEqual([
      'UEFA/C981', 'UEFA/C223', 'UEFA/ENGL/C414', 'UEFA/ENGL/C360', 'UEFA/ENGL/C361', 'UEFA/FRAN/C451', 'UEFA/GERM/C21', 'UEFA/GERM/C22', 'UEFA/ITAL/C33', 'UEFA/SPAN/C354',
    ]);
  });

  it('lists what the project has simplified first, and no longer offers it', () => {
    const working = buildWorking(ws, wcSimplified());
    const after = simplifyOverview(workingCtx(working), working.simplified);
    expect(after.made).toEqual([{
      path: WORLD_CUP, name: "Men's Int. Cup", text: '13 objects and 110 lines taken out, and 48 rows of advancement.txt pointed at another group.', error: null,
    }]);
    expect(after.offered).toEqual([]);
    expect(after.shown).toHaveLength(10);
  });

  it('says which simplification cannot be made any more', () => {
    const working = buildWorking(ws, { ...EMPTY_PROJECT, simplified: [{ competition: WORLD_CUP, removes: [`${WORLD_CUP}/S3`] }] });
    const stale = simplifyOverview(workingCtx(working), working.simplified);
    expect(stale.made).toMatchObject([{ path: WORLD_CUP, text: 'It cannot be made any more.' }]);
    expect(stale.made[0]!.error).toMatch(/^C1991 would now lose /);
    // It is not made, so the simplifier still finds it.
    expect(stale.offered).toHaveLength(1);
  });

  it('reads as a list of links, with a button for what can be undone', () => {
    const working = buildWorking(ws, wcSimplified());
    const html = renderToString(<SimplifierList overview={simplifyOverview(workingCtx(working), working.simplified)} onUndo={() => {}} />);
    const said = visibleText(html);
    expect(said).toContain('Simplifier what could go with nothing changing');
    expect(said).toContain("Simplified Men's Int. Cup: 13 objects and 110 lines taken out, and 48 rows of advancement.txt pointed at another group. Undo");
    expect(said).toContain('Shown only, nothing is taken out: EC Qualifiers · UEFA Champions League · Champ Play-Offs');
    expect(html).toContain(`href="${competitionHref(WORLD_CUP, 'structure')}"`);

    const stock = renderToString(<SimplifierList overview={overview} />);
    expect(visibleText(stock)).toContain("Note Men's Int. Cup could be simplified: 13 objects and 110 lines fewer.");
    expect(stock).not.toContain('simp-btn');
    expect(renderToString(<SimplifierList overview={{ made: [], offered: [], shown: [] }} />)).toBe('');
  });
});

describe('the whole app with a simplification in the project', () => {
  const state = wcSimplified();
  const working = buildWorking(ws, state);
  const page = (hash: string): string => renderToString(
    <Screens
      ws={{ ...ws, model: working.model, issues: working.issues, counts: working.counts }} ctx={workingCtx(working)} route={parseHash(hash)}
      memory={{ world: null, competition: null }} project={{ state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} }}
    />,
  );

  it('counts it among what is yours, and the validator counts 13 objects fewer', () => {
    const said = visibleText(page(competitionHref(WORLD_CUP, 'structure')));
    expect(said).toContain('Stock FC 27 data and 1 simplification of yours (not written anywhere until you export)');
    expect(said).toContain(`0 errors · 7 notes · ${(ws.model.nodes.size - 13).toLocaleString('en-GB')} objects`);
    expect(said).toContain('Simplified 13 objects and 110 lines taken out');
  });

  it('says in words what a project adds or changes', () => {
    expect(yours({ designs: 0, simplified: 1 })).toBe('1 simplification');
    expect(yours({ designs: 2, nations: 1, clubs: 20, simplified: 2 })).toBe('1 country, 2 competitions, 20 clubs and 2 simplifications');
    expect(yours({ designs: 0, simplified: 0 })).toBeNull();
  });

  it('says on the Export panel that the files come out shorter', () => {
    const ui: ExportUi = {
      blocked: exportBlocker(working), designs: 0, simplified: working.simplified.length, files: exportFileCount(working), added: working.added, strings: 0,
      phase: { step: 'idle' }, onConfirm: () => {},
    };
    const said = text(<ExportPanel warnings={0} ui={ui} dry={{ step: 'none' }} />);
    expect(said).toContain('Writes 12 files to a new folder under exports/');
    expect(said).toContain('It holds the stock data and your 1 simplification.');
    expect(said).toContain('-13 compobj · -1 settings · -48 standings · -48 advancement');
  });

  it('says on the Export panel why nothing is exported while a simplification no longer fits', () => {
    const stale = buildWorking(ws, { ...EMPTY_PROJECT, simplified: [{ competition: WORLD_CUP, removes: [`${WORLD_CUP}/S3`] }] });
    const ui: ExportUi = { blocked: exportBlocker(stale), designs: 0, simplified: 1, files: 12, added: [], strings: 0, phase: { step: 'idle' }, onConfirm: () => {} };
    expect(text(<ExportPanel warnings={0} ui={ui} dry={{ step: 'none' }} />)).toContain('One simplification of this project cannot be made any more.');
  });
});
