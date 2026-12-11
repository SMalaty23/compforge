/** The Builder screen and the working model behind every other screen (CLAUDE.md sections 7 and 7.5). */
import type { BlocksOptions } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { blocksFlow } from '../src/model/blocks-flow.ts';
import { builderView } from '../src/model/builder.ts';
import { FLOW } from '../src/model/flow-layout.ts';
import { formatCheckView } from '../src/model/format-check.ts';
import { addBlock, connect, moveBlock } from '../src/project/blocks.ts';
import { DESIGN_KINDS, EMPTY_PROJECT, type ProjectState } from '../src/project/design.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { parseHash } from '../src/router.ts';
import { PickedInspector } from '../src/ui/BlocksEditor.tsx';
import { BuilderScreen, FormatReport } from '../src/ui/Builder.tsx';
import type { Picked } from '../src/ui/FlowBoard.tsx';
import type { Workspace } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, named, options, workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const base = stockWorkspace();
const zones = { champion: true, promotion: 2, promotionPlayoff: 4, relegation: 3, relegationPlayoff: 0 };
const project = built([
  ['league', 'UEFA/ENGL', named('Second Division', { leagueId: 14, teams: 24, zones, promotesTo: 13, relegatesTo: 60 })],
  ['playoff', 'UEFA/ENGL', named('Second Division Play-Off', { table: 'UEFA/ENGL/C9005/S1/G1' })],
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
    expect(page).toContain('For a shape none of them has, pick From blocks');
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
    expect(page).toContain('Writes on export: +3 compobj +34 settings +24 standings +4 advancement +46 schedule +7 tasks +4 initteams +3 objectives +1 compids');
    expect(page).toMatch(/ids assigned, and [\d,]+ later ids renumbered for you \([\d,]+ lines across the files\)/);
    expect(page).toContain('Warning C9005: TrophyName_Abbr15_9005 is not in the language database.');
    // The inspector holds what was chosen.
    expect(html).toContain('value="Second Division"');
    expect(html).toMatch(/<option value="14" selected="">EFL Championship \(14\)<\/option>/);
    expect(page).toContain('Table zones: where each place goes');
    for (const rule of ['Points', 'Goal difference', 'Goals scored', 'Head-to-head points']) expect(page).toContain(rule);
    expect(page).toContain('Remove this competition');
    // It opens everywhere else as well.
    for (const href of ['#/competition/UEFA/ENGL/C9005', '#/competition/UEFA/ENGL/C9005?view=structure', '#/bracket/UEFA/ENGL/C9005', '#/competition/UEFA/ENGL/C9005?view=data']) {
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
    for (const href of ['#/competition/CCAF/MEXI/C9005', '#/bracket/CCAF/MEXI/C9005', '#/competition/CCAF/MEXI/C9006', '#/bracket/CCAF/MEXI/C9006?']) {
      expect(html).toContain(`href="${href.replace(/\?$/, '')}"`);
    }
    expect(page).toContain('Asset id of the Apertura');
    expect(page).toContain('Asset id of the Clausura');
    expect(page).toContain('Two competitions are made: Liga Nueva Apertura (C9005) and Liga Nueva Clausura (C9006).');
    expect(page).toContain('A new league: CompForge writes it into the database (below).');
    expect(page).toContain('League 9007 in the database');
    // The league has no clubs yet: that is the error that keeps the export shut; the board is there all the same.
    expect(page).toMatch(/Error League 9007 has no clubs in leagueteamlinks\.txt/);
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
    expect(app('#/world/UEFA/ENGL', project.state, project.working)).toContain('href="#/competition/UEFA/ENGL/C9005"');
    expect(visibleText(app('#/world/UEFA/SCOT', project.state, project.working))).toContain('Thistle Cup');

    const table = visibleText(app('#/competition/UEFA/ENGL/C9005', project.state, project.working));
    expect(table).toContain('Second Division');
    expect(table).toContain('Promoted to Premier League');
    expect(visibleText(app('#/bracket/UEFA/SCOT/C9007', project.state, project.working))).toContain('Thistle Cup');
    expect(visibleText(app('#/competition/UEFA/SCOT/C9007?view=structure', project.state, project.working))).toContain('Quarter-Finals');
    expect(visibleText(app('#/competition/UEFA/ENGL/C9006?view=data', project.state, project.working))).toContain('schedule_forcecomp');
    for (const hash of ['#/world/UEFA/ENGL', '#/competition/UEFA/ENGL/C9005', '#/competition/UEFA/ENGL/C9006', '#/bracket/UEFA/ENGL/C9006', '#/bracket/UEFA/SCOT/C9007', '#/competition/UEFA/SCOT/C9007?view=data']) {
      expect(visibleText(app(hash, project.state, project.working)), hash).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it('counts the project in the validator status', () => {
    // Three designs were built: each is one warning (its name is not in FET yet). The notes are stock's own seven.
    expect(visibleText(app('#/world', project.state, project.working))).toMatch(/3 warnings · 7 notes · [\d,]+ objects/);
  });

  it('keeps Export to FET shut while a design cannot be built, and open when everything is clean', () => {
    expect(app('#/builder', project.state, project.working)).toMatch(/<button type="button" class="export is-blocked" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
    const clean = built([['cup', 'UEFA/SCOT']]);
    expect(app('#/builder', clean.state, clean.working)).toMatch(/<button type="button" class="export" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
    expect(renderToString(<Screens ws={base} ctx={stockCtx()} route={parseHash('#/builder')} memory={{ world: null, competition: null }} />))
      .toMatch(/<button type="button" class="export" aria-expanded="false"/);
  });
});

describe('a competition put together from blocks', () => {
  const hand = built([['blocks', 'UEFA/SCOT', named('Hand-built league')]]);
  const design = hand.state.designs[0]!;
  if (design.kind !== 'blocks') throw new Error('not a blocks design');
  /** The same project with the design's blocks and wires changed. */
  const changed = (change: (o: BlocksOptions) => BlocksOptions): { state: ProjectState; working: Working } => {
    const state: ProjectState = { ...hand.state, designs: [{ ...design, options: change(design.options) }] };
    return { state, working: buildWorking(base, state) };
  };

  it('shows the blocks to add, a board with dots to pull wires from, and the competition\'s own settings', () => {
    const html = builder(hand.state, hand.working, 'd1');
    const page = visibleText(html);
    for (const label of ['Blocks', 'Entry · from league', 'Entry · pick teams', 'League table', 'Knockout round', 'Two-leg tie', 'Draw / pots', 'Exit · title', 'Exit · promotion', 'Exit · relegation']) {
      expect(page).toContain(label);
    }
    // A league has tables, a cup has groups: the palette offers the one that fits.
    expect(html).toContain('data-block-kind="table"');
    expect(html).not.toContain('data-block-kind="groups"');
    // Every block is there to be picked; the entry and the table have clubs to give, the exit has none.
    expect([...html.matchAll(/data-block="(b\d)"/g)].map((m) => m[1])).toEqual(['b1', 'b2', 'b3']);
    expect([...html.matchAll(/data-port="(b\d)"/g)].map((m) => m[1])).toEqual(['b1', 'b2']);
    expect([...html.matchAll(/class="fwire-hit" data-link="([^"]+)"/g)].map((m) => m[1])).toEqual(['b1&gt;b2', 'b2&gt;b3']);
    expect(html).toContain('class="flow-scroll is-editable"');
    expect(page).toContain('Every place is filled: it can be built.');
    expect(page).toContain('Writes on export: +3 compobj +13 settings +12 standings +22 schedule +7 tasks +4 initteams +1 objectives +1 compids');
    expect(page).toContain('Drag a block from the left onto the board, or click it.');
    expect(html).toMatch(/<option value="LEAGUE" selected="">A league/);
    expect(html).toMatch(/<option value="50" selected="">Scottish Prem/);
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('keeps the board on screen while it is not finished, and says what is missing', () => {
    const { state, working } = changed((o) => ({ ...o, wires: [] }));
    const html = builder(state, working, 'd1');
    const page = visibleText(html);
    expect(html).toContain('class="flow"');
    expect(page).toContain('Not finished: 3 things to put right.');
    expect(page).toContain('To finish: 3 things');
    for (const line of ['Scottish Prem: it is not wired to a table or a pot yet', 'League: nothing comes in yet: it has 12 places to fill', 'Champion: nothing is wired into it yet']) {
      expect(page).toContain(line);
    }
    expect(html.match(/class="fblock-problem"/g)).toHaveLength(3);
    expect(page).not.toContain('Writes on export');
    // Nothing of it is in the working model, and nothing is exported until it is finished.
    expect(working.designs[0]).toMatchObject({ path: null });
    expect(app('#/builder/d1', state, working)).toMatch(/<button type="button" class="export is-blocked"/);
  });

  it('opens what is picked on the board: a block with what comes into it, or a wire with what it takes', () => {
    const { state, working } = changed((o) => {
      const withFinal = addBlock(o, { id: 'f', type: 'knockout', ties: 1, legs: 2, pairing: 'seeded' });
      return connect(withFinal, 'b2', 'f').options;
    });
    const wctx = workingCtx(working);
    const vm = builderView(wctx, state, working, 'd1');
    const options = (state.designs[0] as typeof design).options;
    const flow = blocksFlow(wctx, options);
    const inspector = (picked: Picked): string => visibleText(renderToString(
      <PickedInspector ctx={wctx} vm={vm} options={options} flow={flow} setOptions={() => {}} onPick={() => {}} picked={picked} />,
    ));

    const final = inspector({ kind: 'block', id: 'f' });
    expect(final).toContain('‹ The competition Two-leg tie');
    // Slot 1 is the home side of a one-game tie (the World Cup's ties are written that way). For two legs stock does not settle it.
    expect(final).toContain('Counted in the order the clubs come in (below). The second club of each pair is at home first, the first club in the return game.');
    const oneGame = visibleText(renderToString(
      <PickedInspector
        ctx={wctx} vm={vm} flow={flow} setOptions={() => {}} onPick={() => {}} picked={{ kind: 'block', id: 'f' }}
        options={{ ...options, blocks: options.blocks.map((b) => (b.id === 'f' ? { ...b, legs: 1 } : b)) as typeof options.blocks }}
      />,
    ));
    expect(oneGame).toContain('Counted in the order the clubs come in (below). The first club of each pair is at home.');
    for (const text of ['Ties', '2 clubs play.', 'Each tie is', 'Who meets whom', 'First against last: 1 v 8, 2 v 7...', 'Which round it is', 'Comes in: 2 of 2 places', '1st – 2nd of League', 'Remove this block and its wires']) {
      expect(final).toContain(text);
    }

    const table = inspector({ kind: 'block', id: 'b2' });
    expect(table).toContain('League table');
    expect(table).toContain('Comes in: 12 of 12 places');
    expect(table).toContain('12 clubs of Scottish Prem');

    const wire = inspector({ kind: 'link', from: 'b2', to: 'f' });
    expect(wire).toContain('Wire From League to Final');
    for (const text of ['1st – 2nd', 'From number', 'How many', 'Take this wire out', 'The places of the table, from the top.', '+ another run of clubs']) {
      expect(wire).toContain(text);
    }
    expect(inspector({ kind: 'link', from: 'b1', to: 'b2' })).toContain('An entry brings all of its clubs.');
    const exit = inspector({ kind: 'block', id: 'b3' });
    expect(exit).toContain('What happens to these clubs');
    // A continental place is one of the choices; what it leads into is asked once it is picked (continental-exit.test.tsx).
    expect(exit).toContain('title promotion play-off may go down relegation continental');
    expect(exit).not.toContain('Leads into');
    // Something that is not on the board any more opens nothing.
    expect(inspector({ kind: 'block', id: 'gone' })).toBe('');
  });

  it('says so in the list when a wire into a block cannot work', () => {
    // The final is dragged in front of the table it is fed from: its wire now runs right to left.
    const { state, working } = changed((o) => {
      const withFinal = addBlock(o, { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' });
      return moveBlock(connect(withFinal, 'b2', 'f').options, 'f', 0);
    });
    const wctx = workingCtx(working);
    const options = (state.designs[0] as typeof design).options;
    const flow = blocksFlow(wctx, options);
    expect(flow.vm.blocks.find((b) => b.key === 'f')).toMatchObject({ column: 0, problem: 'nothing comes in yet: it has 2 places to fill' });
    expect(flow.vm.wires.find((w) => w.to === 'f')).toMatchObject({ broken: true });
    const html = renderToString(
      <PickedInspector ctx={wctx} vm={builderView(wctx, state, working, 'd1')} options={options} flow={flow} setOptions={() => {}} onPick={() => {}} picked={{ kind: 'block', id: 'f' }} />,
    );
    expect(visibleText(html)).toContain('Comes in: 0 of 2 places 1st – 2nd of League (not counted)');
    expect(html).toContain('title="Not counted: clubs move from left to right: its source must come before its target"');
    expect(html).toContain('class="bwire-text is-broken"');
  });
});

describe('a group cup in the Builder (KNOCKOUT.md)', () => {
  const cup = built([['groupsKnockout', 'UEFA/ENGL', named('Six Groups Cup', { enter: [{ league: 14, clubs: 24 }], groups: 6, groupSize: 4, through: 'bestThirds' })]]);
  const html = builder(cup.state, cup.working, 'd1');
  const page = visibleText(html);

  it('offers the Copa América preset and both guest entry routes', () => {
    expect(page).toContain('Copa América');
    const draft = built([['groupsKnockout', 'CNBL', named('Copa', {
      copaAmerica: { CONMEBOL: [], CONCACAF: [] },
    })]]);
    const form = visibleText(builder(draft.state, draft.working, 'd1'));
    expect(form).toContain('Choose the six Gold Cup qualifiers');
    expect(form).toContain('Career qualifying uses six groups');
  });

  it('links an existing Copa when a Gold Cup is added later', () => {
    expect(page).toContain('Concacaf Gold Cup');
    expect(page).toContain('AFC Asian Cup');
    const ids = [...stockWorkspace().db.teamIds!];
    const draft = built([
      ['groupsKnockout', 'CNBL', named('Copa', { copaAmerica: { CONMEBOL: ids.slice(0, 10), CONCACAF: ids.slice(10, 45) } })],
      ['groupsKnockout', 'CCAF', named('Gold Cup', { goldCup: ids.slice(10, 26) })],
    ]);
    expect(draft.working.designs.map(d => d.error)).toEqual([null, null]);
    const form = visibleText(builder(draft.state, draft.working, 'd1'));
    expect(form).toContain('Six places come automatically from Gold Cup');
    expect(form).not.toContain('Choose the six Gold Cup qualifiers');
  });

  it('asks how the clubs get into the knockout, and offers the ways stock has', () => {
    expect(page).toContain('Into the knockout');
    expect(page).toContain("The ways the game's own competitions have, and no other. Each is a copy of one of them.");
    for (const [value, label] of [['crossed', 'Top two, crossed over'], ['paired', 'Top two, groups in pairs'], ['draw', 'Top two, then a draw']]) {
      expect(html).toContain(`<option value="${value}">${label}</option>`);
    }
    expect(html).toContain('<option value="bestThirds" selected="">Top two and the best third-placed</option>');
    // The numbers of groups are those of the way that is picked.
    expect(html).toContain('<option value="6" selected="">6 groups</option>');
    expect(html).toContain('<option value="12">12 groups</option>');
    expect(html).not.toContain('<option value="4">4 groups</option>');
  });

  it('says in words what happens after the groups, and which competition it is a copy of', () => {
    expect(page).toContain('The top two of each group and the best 4 third-placed clubs go through to a round of 16.');
    expect(page).toContain('A third-placed club can meet the winner of its own group again in that round, as it can in stock');
    // Under the format's own settings: who finished where last season (ENTRY.md §5.4), then the button to take it out.
    expect(page).toContain("does not hold the export. Copied from European Champ. Last season Last season's winner, then the runner-up None yet.");
    expect(page).toContain('From the second season on they are the places the season before ended in. Remove this competition');
    expect(html).toContain('<a href="#/bracket/UEFA/C980">European Champ.</a>');
    // Built: it has a board and nothing for the validator to refuse.
    expect(page).toContain('Writes on export:');
    expect(page).not.toContain('This cannot be built yet.');
    expect(page).not.toMatch(/Error /);
  });

  it('keeps the crossed bracket for a group cup as it was first made', () => {
    const first = built([['groupsKnockout', 'UEFA/SWED']]);
    const made = builder(first.state, first.working, 'd1');
    expect(made).toContain('<option value="crossed" selected="">Top two, crossed over</option>');
    expect(visibleText(made)).toContain('(with four groups A1 v D2, B1 v C2). Copied from Sveriges Cup Last season');
    expect(made).toContain('<option value="4" selected="">4 groups</option>');
  });

  it('offers to play it 200 times, for a competition with a group stage only', () => {
    expect(page).toContain('Play it 200 times');
    expect(page).toContain('Counts how often two clubs of one group meet again straight after the groups, and whether a place ever stays empty.');
    expect(page).toContain("It is the dry run: approximate, not FC's engine.");
    expect(visibleText(builder(project.state, project.working, 'd1'))).not.toContain('Play it 200 times');
    expect(visibleText(builder(project.state, project.working, 'd3'))).not.toContain('Play it 200 times');
  });

  it('shows what the runs found, with a run to look at on the bracket', () => {
    const vm = formatCheckView(cup.ctx, 'UEFA/ENGL/C9005', 30)!;
    const report = renderToString(<FormatReport vm={vm} />);
    const said = visibleText(report);
    expect(said).toContain('Played 30 times as the season 2026/27');
    expect(said).toMatch(/Two clubs of one group met again straight after the groups in \d+ of the 30 runs/);
    expect(said).toContain('No place stayed empty, and it was played to the end every time.');
    expect(report).toMatch(/<a href="#\/bracket\/UEFA\/ENGL\/C9005\?run=\d+">See the run with seed/);
    // Nothing to fix: the list is not marked.
    expect(report).not.toContain('is-found');
  });
});
