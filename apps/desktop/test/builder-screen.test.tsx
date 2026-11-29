/** The Builder screen and the working model behind every other screen (CLAUDE.md sections 7 and 7.5). */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { FLOW } from '../src/model/flow-layout.ts';
import { DESIGN_KINDS, EMPTY_PROJECT, type ProjectState } from '../src/project/design.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { parseHash } from '../src/router.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import type { Workspace } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, named, options, workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const base = stockWorkspace();
const zones = { champion: true, promotion: 2, promotionPlayoff: 4, relegation: 3, relegationPlayoff: 0 };
const project = built([
  ['league', 'UEFA/ENGL', named('Second Division', { leagueId: 14, teams: 24, zones, promotesTo: 13, relegatesTo: 60 })],
  ['playoff', 'UEFA/ENGL', named('Second Division Play-Off', { table: 'UEFA/ENGL/C9002/S1/G1' })],
  ['cup', 'UEFA/SCOT', named('Thistle Cup')],
  ['playoff', 'UEFA', named('Nowhere Play-Off')],
]);

const builder = (state: ProjectState, working: Working, openId: string | null): string =>
  renderToString(<BuilderScreen ctx={workingCtx(working)} state={state} working={working} openId={openId} home="UEFA/ENGL" onChange={() => {}} />);

/** The whole app on the working model, as App.tsx puts it together. */
function app(hash: string, state: ProjectState, working: Working, phase: ProjectProps['phase'] = { step: 'idle' }): string {
  const ws: Workspace = { ...base, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state, working, onChange: () => {}, phase, onExport: () => {} };
  return renderToString(<Screens ws={ws} ctx={workingCtx(working)} route={parseHash(hash)} memory={{ world: null, competition: null }} project={props} />);
}

describe('Builder screen', () => {
  it('starts with the formats and says what building here means', () => {
    const page = visibleText(builder(EMPTY_PROJECT, buildWorking(base, EMPTY_PROJECT), null));
    for (const label of ['League', 'Split league', 'Promotion play-off', 'Relegation play-off', 'Cup', 'Groups, then knockout', 'Super cup', 'Pre-season tournament']) {
      expect(page).toContain(label);
    }
    expect(page).toContain('Nothing yet. Pick a format above.');
    expect(page).toContain('Each format is copied from a real FC 27 competition');
    expect(page).toContain('Nothing is written until you press Export to FET, and the stock files are never changed.');
    // New competitions go to the country that is open in World unless told otherwise.
    expect(builder(EMPTY_PROJECT, buildWorking(base, EMPTY_PROJECT), null)).toMatch(/<option value="UEFA\/ENGL" selected="">England<\/option>/);
  });

  it('shows the open design: its board, what it writes, the validator\'s word and its settings', () => {
    const html = builder(project.state, project.working, 'd1');
    const page = visibleText(html);
    expect(page).toContain('Second Division New · European FA › England · League');
    for (const block of ['Entry · from league', 'EFL Championship', 'League table', 'Exit · promotion', 'Promoted to Premier League', 'Exit · play-off', 'Exit · relegation', 'Relegated to EFL League One', 'Stay in the league']) {
      expect(page).toContain(block);
    }
    expect(page).toContain('Writes on export: +3 compobj +34 settings +24 standings +4 advancement +46 schedule +7 tasks +3 objectives +1 compids');
    expect(page).toMatch(/ids assigned, and [\d,]+ later ids renumbered for you \([\d,]+ lines across the files\)/);
    expect(page).toContain('Warning C9002: TrophyName_Abbr15_9002 is not in the language database.');
    // The inspector holds what was chosen.
    expect(html).toContain('value="Second Division"');
    expect(html).toMatch(/<option value="14" selected="">EFL Championship \(14\)<\/option>/);
    expect(page).toContain('Table zones: where each place goes');
    for (const rule of ['Points', 'Goal difference', 'Goals scored', 'Head-to-head points']) expect(page).toContain(rule);
    expect(page).toContain('Remove this competition');
    // It opens everywhere else as well.
    for (const href of ['#/competition/UEFA/ENGL/C9002', '#/competition/UEFA/ENGL/C9002?view=structure', '#/bracket/UEFA/ENGL/C9002', '#/competition/UEFA/ENGL/C9002?view=data']) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it('places every block where the layout says, at the size the stylesheet draws it', () => {
    const html = builder(project.state, project.working, 'd1');
    // React writes a zero without its unit.
    const blocks = [...html.matchAll(/class="fblock is-([a-z-]+)[^"]*" style="left:(\d+)(?:px)?;top:(\d+)(?:px)?;width:(\d+)px;height:(\d+)px"/g)];
    expect(blocks.map((m) => m[1])).toEqual(['table', 'entry', 'exit', 'exit', 'exit', 'exit']);
    for (const m of blocks) expect(Number(m[4])).toBe(FLOW.width);
    // 24 places: two promoted, four in the play-off, three down.
    expect(html.match(/class="fdot tone-promotion"/g)).toHaveLength(2);
    expect(html.match(/class="fdot tone-playoff"/g)).toHaveLength(4);
    expect(html.match(/class="fdot tone-relegation"/g)).toHaveLength(3);
    expect(html.match(/class="fdot tone-/g)).toHaveLength(24);
    expect(html.match(/<path d="M[^"]+" class="fwire/g)).toHaveLength(5);
  });

  it('marks the design that is open and the one that cannot be built', () => {
    const html = builder(project.state, project.working, 'd4');
    expect(html).toMatch(/<a href="#\/builder\/d4" class="bdesign is-open is-broken" aria-current="true">/);
    expect(html).toMatch(/<a href="#\/builder\/d1" class="bdesign">/);
    const page = visibleText(html);
    expect(page).toContain('Nowhere Play-Off Cannot be built yet');
    expect(page).toContain('This cannot be built yet.');
    expect(page).toContain(project.working.designs[3]!.error!);
    expect(page).not.toContain('Writes on export');
    // Its settings are still there to be put right.
    expect(page).toContain('League table');
  });

  it('gives an Apertura and a Clausura one board, two sets of links and both numbers in the inspector', () => {
    const pair = built([['aperturaClausura', 'CCAF/MEXI', named('Liga Nueva')]]);
    const html = builder(pair.state, pair.working, 'd1');
    const page = visibleText(html);
    expect(page).toContain('Liga Nueva New · CCAF › Mexico · Apertura / Clausura');
    for (const href of ['#/competition/CCAF/MEXI/C9002', '#/bracket/CCAF/MEXI/C9002', '#/competition/CCAF/MEXI/C9003', '#/bracket/CCAF/MEXI/C9003?']) {
      expect(html).toContain(`href="${href.replace(/\?$/, '')}"`);
    }
    expect(page).toContain('Asset id of the Apertura');
    expect(page).toContain('Asset id of the Clausura');
    expect(page).toContain('Two competitions are made: Liga Nueva Apertura (C9002) and Liga Nueva Clausura (C9003).');
    expect(page).toContain('Not in the database yet.');
    // The league is the error that keeps the export shut; the board is there all the same.
    expect(page).toMatch(/Error League 9004 is not in leagues\.txt/);
    expect(html).toContain('class="flow"');
    expect(html.match(/class="fblock is-two-leg/g)).toHaveLength(3);
  });

  it('renders the settings of every format without "undefined" or "NaN" on them', () => {
    const { state, working } = built(DESIGN_KINDS.map((kind) => [kind, 'UEFA/ENGL']));
    for (const design of state.designs) {
      const html = builder(state, working, design.id);
      expect(visibleText(html), design.kind).not.toMatch(/undefined|NaN|\[object/);
      expect(html, design.kind).toContain('class="binspector"');
      expect(html, design.kind).toContain('class="flow"');
    }
    // A drawn cup says at which round each league comes in.
    const drawn = built([['cup', 'UEFA/ENGL', options({ pairing: 'draw', enter: [[{ league: 60, clubs: 24 }], [{ league: 13, clubs: 20 }]] })]]);
    const page = visibleText(builder(drawn.state, drawn.working, 'd1'));
    expect(page).toContain('Who enters, and from which round');
    expect(page).toContain('only the first round has byes, as in the FA Cup');
  });
});

describe('the app with a project', () => {
  it('opens the Builder tab on the design that is open, and counts what was added', () => {
    const html = app('#/builder/d3', project.state, project.working);
    expect(html).toMatch(/<a href="#\/builder\/d3" class="is-on" aria-current="page">Builder<\/a>/);
    const page = visibleText(html);
    expect(page).toContain('Thistle Cup New · European FA › Scotland · Cup');
    expect(page).toContain('Stock FC 27 data and 4 competitions of yours (not written anywhere until you export)');
    expect(app('#/world', project.state, project.working)).toContain('<a href="#/builder" class="">Builder</a>');
  });

  it('shows a designed competition on every other screen like a stock one', () => {
    const world = visibleText(app('#/world/UEFA/ENGL', project.state, project.working));
    expect(world).toContain('Second Division');
    expect(app('#/world/UEFA/ENGL', project.state, project.working)).toContain('href="#/competition/UEFA/ENGL/C9002"');
    expect(visibleText(app('#/world/UEFA/SCOT', project.state, project.working))).toContain('Thistle Cup');

    const table = visibleText(app('#/competition/UEFA/ENGL/C9002', project.state, project.working));
    expect(table).toContain('Second Division');
    expect(table).toContain('Promoted to Premier League');
    expect(visibleText(app('#/bracket/UEFA/SCOT/C9004', project.state, project.working))).toContain('Thistle Cup');
    expect(visibleText(app('#/competition/UEFA/SCOT/C9004?view=structure', project.state, project.working))).toContain('Quarter-Finals');
    expect(visibleText(app('#/competition/UEFA/ENGL/C9003?view=data', project.state, project.working))).toContain('schedule_forcecomp');
    for (const hash of ['#/world/UEFA/ENGL', '#/competition/UEFA/ENGL/C9002', '#/competition/UEFA/ENGL/C9003', '#/bracket/UEFA/ENGL/C9003', '#/bracket/UEFA/SCOT/C9004', '#/competition/UEFA/SCOT/C9004?view=data']) {
      expect(visibleText(app(hash, project.state, project.working)), hash).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it('counts the project in the validator status', () => {
    // Three designs were built: each is one warning (its name is not in FET yet).
    expect(visibleText(app('#/world', project.state, project.working))).toMatch(/3 warnings · 3 notes · [\d,]+ objects/);
  });

  it('keeps Export to FET shut while a design cannot be built, and open when everything is clean', () => {
    expect(app('#/builder', project.state, project.working)).toMatch(/<button type="button" class="export is-blocked" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
    const clean = built([['cup', 'UEFA/SCOT']]);
    expect(app('#/builder', clean.state, clean.working)).toMatch(/<button type="button" class="export" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
    expect(renderToString(<Screens ws={base} ctx={stockCtx()} route={parseHash('#/builder')} memory={{ world: null, competition: null }} />))
      .toMatch(/<button type="button" class="export" aria-expanded="false"/);
  });
});
