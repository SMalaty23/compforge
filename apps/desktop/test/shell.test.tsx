/** The whole app for a route: shell, navigation, validator status, and every screen in stock. */
import { LEVEL, nodePath } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens } from '../src/App.tsx';
import { bracketHref, competitionHref, parseHash, worldHref } from '../src/router.ts';
import { exportDryRun } from '../src/model/simulate.ts';
import { ExportPanel, issueHref, yours, type DryRunState, type ExportUi } from '../src/ui/Shell.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { visibleText } from './render.ts';

const ws = stockWorkspace();
const ctx = stockCtx();
const NONE: { world: string | null; competition: string | null } = { world: null, competition: null };
const html = (hash: string, memory = NONE): string => renderToString(<Screens ws={ws} ctx={ctx} route={parseHash(hash)} memory={memory} />);
const text = (hash: string, memory = NONE): string => visibleText(html(hash, memory));

describe('shell', () => {
  it('has every screen in the top nav and marks the current one', () => {
    const page = html('#/world/UEFA/ENGL');
    const tabs = page.match(/<nav[^>]*>.*?<\/nav>/s)?.[0] ?? '';
    expect([...tabs.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(['World', 'Competition', 'Bracket', 'Simulate season', 'Builder', 'Import', 'National teams', 'Kits']);
    expect(html('#/world/UEFA/ENGL')).toMatch(/<a href="#\/world\/UEFA\/ENGL" class="is-on" aria-current="page">World<\/a>/);
    expect(html('#/competition/UEFA/ENGL/C13')).toMatch(/class="is-on" aria-current="page">Competition<\/a>/);
  });

  it('shows the validator result for the stock data', () => {
    // Three team ids no table has, and four notes about the third-placed clubs of the EURO and the World Cup (KNOCKOUT.md).
    expect(text('#/world')).toContain('0 errors · 7 notes · 1,925 objects');
  });

  it('offers Export to FET on the stock data: it has no errors, so nothing is in the way', () => {
    expect(html('#/world')).toMatch(/<button type="button" class="export" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
    // The panel opens on a click; until then nothing of it is on the page.
    expect(html('#/world')).not.toContain('export-panel');
  });

  describe('the Export to FET panel, with the dry run in front of it', () => {
    const ui: ExportUi = { blocked: null, designs: 0, files: 11, added: [], strings: 0, phase: { step: 'idle' }, onConfirm: () => {} };
    const panel = (dry: DryRunState, over: Partial<ExportUi> = {}, warnings = 0): string => renderToString(<ExportPanel warnings={warnings} ui={{ ...ui, ...over }} dry={dry} />);
    const button = (markup: string): string => markup.match(/<button type="button" class="export"[^>]*>[^<]*<\/button>/)?.[0] ?? '';
    const found: DryRunState = {
      step: 'done',
      found: {
        problems: 4, warnings: 2,
        lines: [
          ...Array.from({ length: 4 }, (_, i) => ({ state: 'bad' as const, text: `2026/27: problem ${i + 1}` })),
          { state: 'warn' as const, text: '2027/28: warning 1' }, { state: 'warn' as const, text: '2027/28: warning 2' },
        ],
      },
    };

    it('waits for the dry run while it is being played', () => {
      const markup = panel({ step: 'running' });
      expect(visibleText(markup)).toContain('Dry run: playing two seasons of what would be written...');
      expect(button(markup)).toBe('<button type="button" class="export" disabled="">Waiting for the dry run...</button>');
    });

    it('says so when the dry run finds nothing, and exports at once: stock', () => {
      const markup = panel({ step: 'done', found: exportDryRun(ctx) });
      expect(visibleText(markup)).toContain('Dry run of two seasons: nothing to fix. See it');
      expect(markup).toContain('<a href="#/simulate">See it</a>');
      expect(button(markup)).toBe('<button type="button" class="export">Export now</button>');
    });

    it('shows what the dry run found and asks: it warns, it does not refuse (Samer)', () => {
      const markup = panel(found);
      expect(visibleText(markup)).toContain('The dry run of two seasons found 4 problems and 2 warnings. Read them before you export:');
      // Three of the six are shown, the problems first; the rest is one click away.
      expect(markup.match(/<li class="is-(bad|warn)">/g)?.length).toBe(3);
      expect(markup).toContain('<li class="is-bad">2026/27: problem 1</li>');
      expect(markup).toContain('<li class="is-bad">2026/27: problem 3</li>');
      expect(markup).not.toContain('2026/27: problem 4');
      expect(markup).not.toContain('2027/28: warning');
      expect(visibleText(markup)).toContain('And 3 more. Open the dry run');
      expect(visibleText(markup)).toContain("It is approximate and not FC's engine, so it does not stop an export.");
      expect(markup).toContain('<a href="#/simulate">Open the dry run</a>');
      // The button is there and can be pressed.
      expect(button(markup)).toBe('<button type="button" class="export">Export anyway</button>');
    });

    it('counts one finding as one', () => {
      const one = panel({ step: 'done', found: { problems: 0, warnings: 1, lines: [{ state: 'warn', text: '2026/27: a round is played early' }] } });
      expect(visibleText(one)).toContain('The dry run of two seasons found 1 warning. Read it before you export:');
      expect(visibleText(one)).not.toContain('more.');
    });

    it('keeps the validator\'s own warnings in front, next to the dry run', () => {
      const clean = panel({ step: 'done', found: { problems: 0, warnings: 0, lines: [] } }, {}, 2);
      expect(visibleText(clean)).toContain('2 warnings. Read them in the validator list before you export.');
      expect(button(clean)).toBe('<button type="button" class="export">Export with 2 warnings</button>');
      expect(button(panel(found, {}, 2))).toBe('<button type="button" class="export">Export anyway</button>');
    });

    it('does not play a dry run of something that cannot be exported, and does not hold an export it could not make', () => {
      const blocked = panel({ step: 'none' }, { blocked: 'There are 2 errors to fix first.' });
      expect(visibleText(blocked)).toContain('There are 2 errors to fix first.');
      expect(visibleText(blocked)).not.toContain('Dry run');
      expect(button(blocked)).toBe('');
      const failed = panel({ step: 'failed', message: 'out of memory' });
      expect(visibleText(failed)).toContain('The dry run could not be made (out of memory). The files themselves are not affected by that.');
      expect(button(failed)).toBe('<button type="button" class="export">Export now</button>');
      // No dry run was asked for (a caller that has none): the panel is as it was before there was one.
      expect(visibleText(panel({ step: 'none' }))).not.toContain('Dry run');
    });

    it('says where the files went once they are written', () => {
      const done = panel({ step: 'none' }, { phase: { step: 'done', dir: 'exports/compforge-20261201-120000', files: 11 } });
      expect(visibleText(done)).toContain('Wrote 11 files to a new folder: exports/compforge-20261201-120000');
      expect(visibleText(done)).toContain('Import the compdata files from its compdata folder. project.json in it is this project');
      // No table was changed, so the panel names no folder for tables.
      expect(visibleText(done)).not.toContain('squadfiles');
      expect(done).toContain('Export again, to another new folder');
    });

    it('says how an export is sorted: the compdata in one folder, the database tables in another (Samer)', () => {
      const tables = ['leagues.txt', 'leagueteamlinks.txt'];
      // Before: what will be written, and where.
      const stock = visibleText(panel({ step: 'none' }));
      expect(stock).toContain('Writes 11 files to a new folder under exports/');
      expect(stock).toContain('sorted: the compdata files in its compdata folder. Nothing was added');
      expect(stock).not.toContain('squadfiles');
      const before = visibleText(panel({ step: 'none' }, { files: 15, designs: 1, strings: 1, tables }));
      expect(before).toContain('Writes 15 files to a new folder under exports/');
      expect(before).toContain('sorted: the compdata files in its compdata folder, the database tables in its squadfiles folder. It holds');
      expect(before).toContain('1 name to add in FET goes into strings_to_add.txt.');
      expect(before).toContain("Your new league and its clubs go into leagues.txt and leagueteamlinks.txt: the whole tables, to import into FET's database.");
      // After: which folder to import what from.
      const phase = { step: 'done' as const, dir: 'exports/compforge-20261204-132057', files: 15 };
      const after = visibleText(panel({ step: 'none' }, { phase, files: 15, designs: 1, strings: 1, tables }));
      expect(after).toContain('Add the 1 name in strings_to_add.txt in FET first (FET gives each its hash), then import the compdata files from its compdata folder.');
      expect(after).toContain("Its squadfiles folder has the 2 database tables with your new league and its clubs in them: import them into FET's database as well.");
      const one = visibleText(panel({ step: 'none' }, { phase, files: 14, designs: 1, strings: 1, tables: ['leagues.txt'] }));
      expect(one).toContain("Its squadfiles folder has the database table with your new league and its clubs in it: import it into FET's database as well.");
    });

    it('says what becomes of real kits: listed, then painted by the kit maker into a folder for each team (Samer)', () => {
      const dir = 'exports/compforge-20261206-101500';
      // Before: the kits are listed, and the kit maker paints them once the files are written.
      const before = visibleText(panel({ step: 'none' }, { files: 26, designs: 1, kits: 60, kitClubs: 20 }));
      expect(before).toContain('60 real kits of 20 clubs are listed in kits.json. When the files are written, the kit maker paints their textures into the export\'s kits folder, a folder for each team.');
      expect(visibleText(panel({ step: 'none' }, { kits: 1, kitClubs: 1 }))).toContain('1 real kit of 1 club is listed in kits.json. When the files are written, the kit maker paints its textures');
      // Generated kits (Samer, 9 Dec 2026) are said as such.
      expect(visibleText(panel({ step: 'none' }, { kits: 60, kitClubs: 20, kitsGenerated: 60 }))).toContain('60 generated kits of 20 clubs are listed in kits.json.');
      expect(visibleText(panel({ step: 'none' }, { kits: 60, kitClubs: 20, kitsGenerated: 45 }))).toContain('60 kits (45 of them generated) of 20 clubs are listed in kits.json.');
      // A project that paints none says nothing about kits.
      expect(visibleText(panel({ step: 'none' }))).not.toContain('kits');

      // While the kit maker runs the files are there already, and there is no button to press.
      const painting = panel({ step: 'none' }, { phase: { step: 'painting', dir, files: 26, kits: 60, crests: 0 }, kits: 60, kitClubs: 20 });
      expect(visibleText(painting)).toContain(`Wrote 26 files to a new folder: ${dir}`);
      expect(visibleText(painting)).toContain('The kit maker is painting 60 kits into its kits folder. That takes a few seconds for every ten kits...');
      expect(painting).not.toContain('<button');

      // Painted: the kit maker's own closing words, without its line for every team.
      const report = [
        '  20000  Nile City: home, away, goalkeeper', '  20001  Delta Stars: home',
        `Painted 4 kits of 2 teams into ${dir}/kits (72 files).`,
        'Shirts only: shorts and socks need a sample set of their own.', '',
      ].join('\r\n');
      const painted = visibleText(panel({ step: 'none' }, { phase: { step: 'done', dir, files: 26, kits: { painted: true, report } } }));
      expect(painted).toContain('The kit maker painted the kits into its kits folder, a folder for each team.');
      expect(painted).toContain(`Painted 4 kits of 2 teams into ${dir}/kits (72 files). Shirts only: shorts and socks need a sample set of their own.`);
      expect(painted).toContain('Import the textures in FET; their rows are in teamkits.txt, among the tables.');
      expect(painted).not.toContain('Nile City');

      // Not painted: the export is whole all the same, and the command that paints it later is named.
      const failed = visibleText(panel({ step: 'none' }, { phase: { step: 'done', dir, files: 26, kits: { painted: false, why: 'The kit maker is a Python tool, and "python" was not found.' } } }));
      expect(failed).toContain(`Wrote 26 files to a new folder: ${dir}`);
      expect(failed).toContain('The kits were not made: The kit maker is a Python tool, and "python" was not found.');
      expect(failed).toContain(`The export itself is whole: kits.json lists the kits. To make them later: npm run kits -- paint ${dir}`);
    });

    it('says what becomes of the made clubs\' crests: listed, then written as l and the team id (Samer, 8 Dec 2026)', () => {
      const dir = 'exports/compforge-20261208-101500';
      const before = visibleText(panel({ step: 'none' }, { files: 26, designs: 1, crestClubs: 20 }));
      expect(before).toContain("20 made clubs are listed in crests.json. When the files are written, the kit maker writes the crest.png of each in the kit library into the export's crests folder as l and its team id (l20001.png), 256 × 256 on a see-through ground, for FET.");
      expect(before).toContain("A made club's assetid in teams.txt is its own team id, so these are the files the game looks for its badge under. Import them in FET.");

      // With no kit to paint the kit maker runs for the crests alone.
      const writing = visibleText(panel({ step: 'none' }, { phase: { step: 'painting', dir, files: 26, kits: 0, crests: 20 }, crestClubs: 20 }));
      expect(writing).toContain('The kit maker is writing the crests of 20 clubs into its crests folder...');
      const both = visibleText(panel({ step: 'none' }, { phase: { step: 'painting', dir, files: 27, kits: 3, crests: 20 }, kits: 3, kitClubs: 1, crestClubs: 20 }));
      expect(both).toContain('The kit maker is painting 3 kits into its kits folder and writing the crests of the clubs into its crests folder.');

      const report = `Wrote the crests of 19 clubs into ${dir}/crests (l20000.png, l20001.png, l20002.png, ...), 256x256 on a see-through ground, for FET.`;
      const done = visibleText(panel({ step: 'none' }, { phase: { step: 'done', dir, files: 26, kits: { painted: true, report }, painted: { kits: 0, crests: 20 } } }));
      expect(done).toContain(`The crests are in its crests folder, each named l and the club's team id. ${report} Import them in FET.`);
      expect(done).not.toContain('kits folder');
      const failed = visibleText(panel({ step: 'none' }, { phase: { step: 'done', dir, files: 26, kits: { painted: false, why: 'no Python' }, painted: { kits: 0, crests: 20 } } }));
      expect(failed).toContain('The crests were not made: no Python');
      expect(failed).toContain(`The export itself is whole: crests.json lists the clubs whose crests are written. To make them later: npm run kits -- paint ${dir}`);
    });

    it('calls national teams national teams, in the tables, the crests and what is yours (Samer, 9 Dec 2026)', () => {
      const dir = 'exports/compforge-20261209-190410';
      const tables = ['players.txt', 'teamnationlinks.txt', 'teams.txt'];
      const only = { files: 26, designs: 1, nationalTeams: 48, crestClubs: 48, tables };
      const before = visibleText(panel({ step: 'none' }, only));
      expect(before).toContain('It holds the stock data and your 1 competition and 48 national teams.');
      expect(before).toContain("Your national teams go into players.txt, teamnationlinks.txt and teams.txt: the whole tables, to import into FET's database.");
      expect(before).toContain('48 national teams are listed in crests.json.');
      expect(before).toContain('The assetid of each in teams.txt is its own team id, so these are the files the game looks for its badge under.');
      expect(before).not.toContain('made club');
      // With a league and made clubs of its own as well.
      const both = visibleText(panel({ step: 'none' }, { ...only, clubs: 20, crestClubs: 68, tables: ['leagues.txt', ...tables] }));
      expect(both).toContain('Your new league, its clubs and your national teams go into leagues.txt');
      expect(both).toContain('20 made clubs and 48 national teams are listed in crests.json.');
      expect(yours({ designs: 1, clubs: 20, nationalTeams: 48 })).toBe('1 competition, 20 clubs and 48 national teams');

      const writing = visibleText(panel({ step: 'none' }, { ...only, phase: { step: 'painting', dir, files: 26, kits: 0, crests: 48 } }));
      expect(writing).toContain('The kit maker is writing the crests of 48 teams into its crests folder...');
      const after = visibleText(panel({ step: 'none' }, { ...only, phase: { step: 'done', dir, files: 26 } }));
      expect(after).toContain("Its squadfiles folder has the 3 database tables with your national teams in them: import them into FET's database as well.");

      // The kit maker wrote no crest, because no team has a crest.png in the kit library yet: the panel does not say that they are written.
      const report = 'No crest.png in the kit library (data/kits/library) for: Tunisia (1391), Nigeria (1393).';
      const none = visibleText(panel({ step: 'none' }, { ...only, phase: { step: 'done', dir, files: 26, kits: { painted: true, report }, painted: { kits: 0, crests: 48 } } }));
      expect(none).not.toContain('The crests are in its crests folder');
      expect(none).toContain(`${report} No crest was written. A crest is put into a team's folder of the kit library on the Kits screen ; to write them afterwards: npm run kits -- paint ${dir}`);
      const some = visibleText(panel({ step: 'none' }, { ...only, phase: { step: 'done', dir, files: 26, kits: { painted: true, report: `Wrote the crests of 2 clubs into ${dir}/crests (l1391.png, l1393.png), 256x256 on a see-through ground, for FET.` }, painted: { kits: 0, crests: 48 } } }));
      expect(some).toContain('The crests are in its crests folder, each named l and its team id.');
    });

    it('says which kits it does not write, and that those clubs wear the like-clubs\' kits (KITS.md)', () => {
      const lines = ["Nile City: the away kit needs the maker's logo", 'Delta Port: the home kit needs the club\'s crest'];
      const some = visibleText(panel({ step: 'none' }, { kits: 1, kitClubs: 1, kitsWaiting: { clubs: 20, bare: 18, drafts: 2, lines } }));
      expect(some).toContain('18 of the 20 clubs CompForge makes have no real kit yet: in the game they wear the kits of the clubs they are made like.');
      expect(some).toContain("2 kits are not written, because each still needs a piece; those slots keep the like-club's kit: Nile City: the away kit needs the maker's logo Delta Port: the home kit needs the club's crest");
      expect(some).toContain('Kits are made on the Kits screen , from pictures of the real kits.');
      const all = visibleText(panel({ step: 'none' }, { kitsWaiting: { clubs: 20, bare: 20, drafts: 0, lines: [] } }));
      expect(all).toContain('All 20 clubs CompForge makes have no real kit yet');
      expect(all).not.toContain('are not written');
      const many = visibleText(panel({ step: 'none' }, { kitsWaiting: { clubs: 7, bare: 0, drafts: 7, lines: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } }));
      expect(many).toContain('a b c d e and 2 clubs more');
      // Every made club with every kit real: nothing to say.
      expect(visibleText(panel({ step: 'none' }, { kitsWaiting: { clubs: 2, bare: 0, drafts: 0, lines: [] } }))).not.toContain('real kit yet');
    });
  });

  it('says what is on screen: the stock data, with nothing added', () => {
    expect(text('#/world')).toContain('Stock FC 27 data, nothing added');
  });

  it('draws a dry run onto the bracket when the address names one', () => {
    expect(html('#/bracket/UEFA/ENGL/C201')).not.toContain('class="btie-score"');
    const drawn = html('#/bracket/UEFA/ENGL/C201?run=1');
    expect(drawn).toContain('class="btie-score"');
    expect(drawn).toContain('href="#/bracket/UEFA/ENGL/C201?run=2">Redraw</a>');
    // The tab itself goes to the bracket without a run.
    expect(drawn).toContain('<a href="#/bracket/UEFA/ENGL/C201" class="is-on" aria-current="page">Bracket</a>');
  });

  it('opens the dry run on the Simulate tab: no screen is still to come', () => {
    expect(html('#/simulate')).toMatch(/<a href="#\/simulate" class="is-on" aria-current="page">Simulate season<\/a>/);
    expect(text('#/simulate')).toContain('Season 2026/27 dry run');
    for (const hash of ['#/world', '#/competition', '#/bracket', '#/simulate', '#/builder']) expect(text(hash)).not.toContain('Arrives with');
  });

  it('opens the Builder with its formats', () => {
    expect(html('#/builder')).toMatch(/<a href="#\/builder" class="is-on" aria-current="page">Builder<\/a>/);
    expect(text('#/builder')).toContain('Pick a format on the left to start a competition.');
    // A design that is not in the project opens nothing.
    expect(text('#/builder/d7')).toContain('Pick a format on the left to start a competition.');
  });

  it('opens the Bracket tab on a competition that has knockout rounds', () => {
    // Nothing chosen: England is open in World and its first knockout competition is the Community Shield.
    expect(text('#/bracket')).toContain('FA Community Shield');
    expect(html('#/bracket')).toMatch(/class="is-on" aria-current="page">Bracket<\/a>/);
    // A cup opened in either screen is what both tabs go back to.
    expect(html('#/bracket/UEFA/ENGL/C201')).toContain('<a href="#/competition/UEFA/ENGL/C201" class="">Competition</a>');
    expect(html('#/competition/UEFA/ENGL/C201')).toContain('<a href="#/bracket/UEFA/ENGL/C201" class="">Bracket</a>');
    // A league has no bracket: the tab goes to the first knockout competition next to it.
    expect(html('#/competition/UEFA/ENGL/C13')).toContain('<a href="#/bracket/UEFA/ENGL/C228" class="">Bracket</a>');
  });

  it('sends a click on an issue to the competition it is about', () => {
    const issue = ws.issues.find((i) => i.code === 'team.missing-special')!;
    expect(issueHref(ws.model, issue)).toBe('#/competition/UEFA/C224?view=data');
    expect(issueHref(ws.model, { ...issue, id: null })).toBeNull();
    expect(issueHref(ws.model, { ...issue, id: 507 })).toBe('#/world/UEFA/ENGL');
    // A note about a knockout round is on its stage: the click goes to its competition.
    expect(ws.issues.filter((i) => i.code === 'ko.rematch').map((i) => issueHref(ws.model, i))).toEqual(['#/competition/C1991?view=data', '#/competition/UEFA/C980?view=data']);
  });

  it('opens on the richest nation and on one of its leagues when nothing was chosen', () => {
    expect(text('#/world')).toContain('5 leagues · 4 cups · 3 play-offs · 106 clubs');
    expect(html('#/world')).toContain('href="#/competition/UEFA/ENGL/C13"');
    expect(text('#/competition')).toContain('Premier League');
  });

  it('goes back to what was open last', () => {
    const memory = { world: 'UEFA/SCOT', competition: null };
    expect(text('#/world', memory)).toContain('Scottish Cup');
    expect(text('#/competition', memory)).toContain('Scottish Prem');
    expect(html('#/bracket', { world: 'UEFA/SPAN', competition: 'UEFA/SPAN/C53' })).toContain('<a href="#/competition/UEFA/SPAN/C53" class="">Competition</a>');
  });

  it('every nation, confederation and competition in stock renders without "undefined" or "NaN" on it', () => {
    const hashes: string[] = [];
    for (const node of ws.model.nodes.values()) {
      const p = nodePath(ws.model, node.id);
      if (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL) hashes.push(competitionHref(p), competitionHref(p, 'structure'), competitionHref(p, 'data'), bracketHref(p));
      else if (node.level === LEVEL.NATION || node.level === LEVEL.CONFED) hashes.push(worldHref(p));
    }
    expect(hashes).toHaveLength(104 * 4 + 27 + 7);
    for (const hash of hashes) expect(text(hash), hash).not.toMatch(/undefined|NaN|\[object/);
  });
});
