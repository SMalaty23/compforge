/**
 * A league that FET's database does not have (CLAUDE.md section 4B). Samer decided that
 * CompForge writes it: its row in `leagues`, and its clubs moved to it in `leagueteamlinks`.
 * What the engine writes is in the engine's own league tests; these are about the project,
 * the screens and the export.
 */
import { applyDbOperations, applyOperations, changedTables, parse, parseProject, prepareExport, serializeTable } from '@compforge/engine';
import { loadCompdataDir } from '@compforge/engine/node';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { builderView } from '../src/model/builder.ts';
import { nationView } from '../src/model/world.ts';
import { newDesign } from '../src/project/defaults.ts';
import { parseProjectState, type Design, type LeagueChoices, type NationDesign, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, exportFileCount, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import { leagueIdOf, leaguePlacesOf, leagueTableName } from '../src/project/league.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { parseHash } from '../src/router.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { decodeBytes, type Workspace } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, named, options, projectOf, workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const base = stockWorkspace();
const stock = stockCtx();
const WHEN = new Date(2026, 10, 28, 15, 42, 10);
const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };

/** The clubs of the Rest of World league, in the order the database lists them: clubs no league competition needs. */
const restOfWorld = stock.links.get(76)!.map((l) => l.teamId);

/** Egypt with its top flight, 18 places, and the clubs given standing in. */
function egypt(league: LeagueChoices | undefined, change: (d: Design) => Design = (d) => d): { state: ProjectState; working: Working } {
  const start: ProjectState = { version: 1, designs: [], nations: [EGYPT] };
  const made = newDesign(workingCtx(buildWorking(base, start)), start, 'league', 'CAF/EGYP');
  const design = change({ ...made, name: 'Egyptian Premier League', options: { ...made.options, assetId: 9001, teams: 18 }, ...(league ? { league } : {}) } as Design);
  const state: ProjectState = { ...start, designs: [design] };
  return { state, working: buildWorking(base, state) };
}

const errors = (working: Working): string[] => working.issues.filter((i) => i.sev === 'error').map((i) => i.code);
const builder = (state: ProjectState, working: Working, openId: string): string =>
  renderToString(<BuilderScreen ctx={workingCtx(working)} state={state} working={working} openId={openId} home="CAF/EGYP" onChange={() => {}} />);

describe('which league a design is played in', () => {
  it('is its own id for a league, the league both halves share, and none for a cup', () => {
    const { designs } = projectOf([
      ['league', 'UEFA/SCOT', options({ leagueId: undefined })], ['league', 'UEFA/SCOT', options({ leagueId: 50, teams: 12 })], ['splitLeague', 'UEFA/SCOT'],
      ['aperturaClausura', 'UEFA/SCOT'], ['blocks', 'UEFA/SCOT'], ['cup', 'UEFA/SCOT'], ['superCup', 'UEFA/SCOT'],
    ]);
    expect(designs.map((d) => [d.kind, leagueIdOf(d)])).toEqual([
      ['league', 9005], ['league', 50], ['splitLeague', (designs[2] as Extract<Design, { kind: 'splitLeague' }>).options.leagueId ?? (designs[2] as Extract<Design, { kind: 'splitLeague' }>).options.assetId],
      ['aperturaClausura', (designs[3] as Extract<Design, { kind: 'aperturaClausura' }>).options.leagueId], ['blocks', (designs[4] as Extract<Design, { kind: 'blocks' }>).options.leagueId ?? null],
      ['cup', null], ['superCup', null],
    ]);
    expect(leaguePlacesOf(designs[1]!)).toBe(12);
    expect(leaguePlacesOf(designs[5]!)).toBeNull();
  });

  it('names it for FET the way stock does: country, league, level', () => {
    expect(leagueTableName('England', 'Premier League', 13, 1)).toBe('England Premier League (1)');
    // A name that starts with its country is not given it twice: stock has "Saudi Pro League (1)".
    expect(leagueTableName('Saudi Arabia', 'Saudi Pro League', 350, 1)).toBe('Saudi Pro League (1)');
    expect(leagueTableName('Egypt', 'Egyptian Premier League', 9001, 1)).toBe('Egyptian Premier League (1)');
    expect(leagueTableName('Egypt', '  ', 9001, 2)).toBe('Egypt League 9001 (2)');
    expect(leagueTableName('', 'Somewhere League', 9001, 1)).toBe('Somewhere League (1)');
  });
});

describe('a new league in the project', () => {
  it('is written as soon as it is designed, and is held to the clubs its table needs', () => {
    // No clubs yet: the row is there, and there is nobody to fill the table from.
    const none = egypt(undefined);
    expect(none.working.leagues).toEqual([{
      design: 'd1', leagueId: 9001, from: [], error: null,
      spec: { leagueId: 9001, like: 350, countryId: 111, level: 1, name: 'Egyptian Premier League (1)', clubs: [] },
    }]);
    expect(errors(none.working)).toEqual(['league.empty']);
    expect(none.working.tables.map((t) => t.name)).toEqual(['leagues']);

    // 16 clubs for 18 places: the table and its league must be the same size.
    const short = egypt({ clubs: restOfWorld.slice(0, 16) });
    expect(errors(short.working)).toEqual(['league.clubs']);
    expect(exportBlocker(short.working)).toMatch(/^The validator has an error\./);

    // 18 clubs: nothing stands in the way. The one warning is the name FET does not have yet.
    const full = egypt({ clubs: restOfWorld.slice(0, 18) });
    expect(full.working.counts).toMatchObject({ errors: 0, warnings: 1 });
    expect(exportBlocker(full.working)).toBeNull();
    expect(full.working.tables.map((t) => t.name)).toEqual(['leagues', 'leagueteamlinks']);
    expect(full.working.leagues[0]!.from).toEqual(restOfWorld.slice(0, 18).map((team) => ({ team, league: 76 })));
  });

  it('is what every screen then reads: the league, its level and its clubs', () => {
    const { working } = egypt({ clubs: restOfWorld.slice(0, 18) });
    const ctx = workingCtx(working);
    expect(ctx.leagues.get(9001)).toEqual({ id: 9001, level: 1, countryId: 111, name: 'Egyptian Premier League (1)', women: false, international: false });
    expect(ctx.links.get(9001)!.map((l) => l.teamId).sort((a, b) => a - b)).toEqual([...restOfWorld.slice(0, 18)].sort((a, b) => a - b));
    expect(ctx.links.get(76)!.length).toBe(6);
    // The loaded database is not touched: the clubs are where FET exported them.
    expect(stock.links.get(76)!.length).toBe(24);
    expect(stock.leagues.has(9001)).toBe(false);
    expect(base.db.leagueIds!.has(9001)).toBe(false);
    // Egypt's pyramid has it as its top flight, with its 18 clubs.
    const nation = nationView(ctx, 'CAF/EGYP')!;
    expect(JSON.stringify(nation)).toContain('Egyptian Premier League');
  });

  it('takes what Samer chooses: the league it is made like, its level, its name in the table', () => {
    const { working } = egypt({ like: 13, level: 2, tableName: ' Egypt Second Division (2) ', clubs: restOfWorld.slice(0, 18) });
    expect(working.leagues[0]!.spec).toMatchObject({ like: 13, level: 2, name: 'Egypt Second Division (2)' });
    const row = serializeTable(working.tables[0]!).split('\r\n').find((l) => l.split('\t')[5] === '9001')!;
    // The Premier League's row (scarves switched on: 1), with Egypt's id, country, level and name.
    expect(row).toBe('0\t2\t111\t1\t2\t9001\t2\t2\tEgypt Second Division (2)\t6\t0\t0\t0');
    // Under a league above, the level follows it.
    const below = built([['league', 'UEFA/ENGL', options({ leagueId: undefined, promotesTo: 61 })]]);
    expect(below.working.leagues[0]!.spec).toMatchObject({ like: 13, countryId: 14, level: 5, name: 'England New league (5)' });
  });

  it('says why a league cannot be written', () => {
    // Under a confederation there is no country to give it.
    const loose = built([['league', 'UEFA', options({ leagueId: undefined })]]);
    expect(loose.working.leagues).toMatchObject([{ leagueId: 9005, spec: null }]);
    expect(loose.working.leagues[0]!.error).toContain('a league needs a country');
    expect(exportBlocker(loose.working)).toBe('One new league cannot be written into the database yet. Open its competition in the Builder to see why.');
    expect(errors(loose.working)).toEqual(['league.missing']);

    // A club plays in one league: the second league that asks for it is refused, the first keeps it.
    const start = projectOf([['league', 'UEFA/SCOT', options({ leagueId: undefined, teams: 4 })], ['league', 'UEFA/SCOT', options({ leagueId: undefined, teams: 4 })]]);
    const clash: ProjectState = { ...start, designs: start.designs.map((d, i) => ({ ...d, league: { clubs: restOfWorld.slice(i * 3, i * 3 + 4) } }) as Design) };
    const working = buildWorking(base, clash);
    expect(working.leagues.map((l) => l.error)).toEqual([null, `team ${restOfWorld[3]} is already put in league 9005 of this project; a club plays in one league`]);
    expect(workingCtx(working).links.get(9005)!.length).toBe(4);
    expect(exportBlocker(working)).toMatch(/^One new league cannot be written/);

    // A league it cannot be made like.
    const odd = egypt({ like: 4242 });
    expect(odd.working.leagues[0]!.error).toBe('there is no league 4242 in leagues.txt to make it like');
  });

  it('is written once when two competitions are played in it', () => {
    const state = projectOf([['league', 'UEFA/SCOT', options({ leagueId: 9100, teams: 6 })], ['league', 'UEFA/SCOT', options({ leagueId: 9100, teams: 6 })]]);
    const both: ProjectState = { ...state, designs: [{ ...state.designs[0]!, league: { clubs: restOfWorld.slice(0, 6) } } as Design, state.designs[1]!] };
    const working = buildWorking(base, both);
    expect(working.leagues.map((l) => [l.design, l.leagueId, l.error])).toEqual([['d1', 9100, null]]);
    expect(working.operations.map((op) => op.op)).toEqual(['addLeague', 'addCompetition', 'addCompetition']);
    expect(errors(working)).toEqual([]);
  });

  it('is left alone when the database has the league', () => {
    const { working } = built([['league', 'UEFA/SCOT', named('Other Premiership', { leagueId: 50, teams: 12 })]]);
    expect(working.leagues).toEqual([]);
    expect(working.tables).toEqual([]);
    expect(working.db).toBe(base.db);
  });

  it('is read back from a saved project, without what is not in shape', () => {
    const { state } = egypt({ like: 350, level: 1, tableName: 'Egypt Premier League (1)', clubs: restOfWorld.slice(0, 3) });
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const odd = JSON.parse(JSON.stringify(state)) as { designs: { league: unknown }[] };
    odd.designs[0]!.league = { like: 'x', level: 1.5, clubs: [restOfWorld[0], 'two', restOfWorld[0], 3.2], extra: true };
    expect(parseProjectState(odd).designs[0]!.league).toEqual({ clubs: [restOfWorld[0]] });
    odd.designs[0]!.league = 'nope';
    expect(parseProjectState(odd).designs[0]).not.toHaveProperty('league');
  });
});

describe('the Builder with a new league', () => {
  it('shows its row and its clubs, and where each club comes from', () => {
    const { state, working } = egypt({ clubs: restOfWorld.slice(0, 2) });
    const vm = builderView(workingCtx(working), state, working, 'd1');
    const league = vm.open!.league!;
    expect(league).toMatchObject({ leagueId: 9001, places: 18, error: null, defaultName: 'Egyptian Premier League (1)' });
    expect(league.spec).toMatchObject({ like: 350, level: 1, clubs: restOfWorld.slice(0, 2) });
    // It can be made like any league FET has, not like one the project is writing.
    expect(league.likes.map((l) => l.value)).toContain(350);
    expect(league.likes.map((l) => l.value)).not.toContain(9001);
    expect(league.likes).toHaveLength(57);
    // Clubs can be taken from any league that has some: the Rest of World league has 22 left.
    expect(league.sources.find((s) => s.value === 76)).toMatchObject({ clubs: 22 });
    expect(league.sources.map((s) => s.value)).not.toContain(9001);
    expect([...league.from.values()]).toEqual(['from Rest of World Men', 'from Rest of World Men']);
    expect(league.home(restOfWorld[5]!)).toBe('Rest of World Men');
    expect(vm.written.has(9001)).toBe(true);

    const html = builder(state, working, 'd1');
    const page = visibleText(html);
    expect(page).toContain('League 9001 in the database');
    expect(page).toContain("FET's database does not have this league, so CompForge writes it");
    expect(page).toContain('Made like');
    expect(page).toContain("Name in FET's table");
    expect(page).toContain('Left empty it is "Egyptian Premier League (1)"');
    expect(page).toContain("Clubs: 2 of the 18 clubs its table has places for");
    expect(html).toContain(`title="Team ${restOfWorld[0]}, from Rest of World Men: click to take it out"`);
    expect(page).toContain('+ take the clubs of a league');
    expect(page).toContain('Take them all out');
    // The validator's word on it is on the same screen.
    expect(page).toContain('C9001/S1/G1 has 18 places, and league 9001 has 2 clubs in leagueteamlinks.txt');
    // Its own league is offered as "a new league", not twice.
    expect(page).toContain('A new league, id 9001 (CompForge writes it into the database)');
  });

  it('has no league panel for a league the database has, or for a cup', () => {
    const { state, working } = built([['league', 'UEFA/SCOT', named('Other Premiership', { leagueId: 50, teams: 12 })], ['cup', 'UEFA/SCOT']]);
    expect(builderView(workingCtx(working), state, working, 'd1').open!.league).toBeNull();
    expect(builderView(workingCtx(working), state, working, 'd2').open!.league).toBeNull();
    expect(visibleText(builder(state, working, 'd1'))).not.toContain('in the database Made like');
  });

  it('keeps a club another new league has taken out of reach', () => {
    const start = projectOf([['league', 'UEFA/SCOT', options({ leagueId: undefined, teams: 4 })], ['league', 'UEFA/SCOT', options({ leagueId: undefined, teams: 4 })]]);
    const state: ProjectState = { ...start, designs: start.designs.map((d, i) => ({ ...d, league: { clubs: restOfWorld.slice(i * 4, i * 4 + 4) } }) as Design) };
    const working = buildWorking(base, state);
    expect(working.leagues.map((l) => l.error)).toEqual([null, null]);
    const second = builderView(workingCtx(working), state, working, 'd2').open!.league!;
    expect([...second.taken]).toEqual(restOfWorld.slice(0, 4));
    expect(second.sources.find((s) => s.value === 76)).toMatchObject({ clubs: 16 });
  });
});

describe('an export with a new league', () => {
  const { state, working } = egypt({ clubs: restOfWorld.slice(0, 18) });
  const check = planExport(base, state, working, WHEN);
  const file = (name: string): string => {
    if (!check.ok) throw new Error(check.reason);
    return decodeBytes(check.plan.files.find((f) => f.name === name)!.bytes);
  };

  it('writes the two tables into a folder of their own, whole, with only the project\'s rows different', () => {
    if (!check.ok) throw new Error(check.reason);
    expect(exportFileCount(working)).toBe(15);
    // Sorted (Samer): the compdata in the export's compdata folder, the two tables in its squadfiles folder, the rest at the top.
    expect(check.plan.files.map((f) => f.name).slice(0, 11).every((n) => /^compdata\/[a-z]+\.txt$/.test(n))).toBe(true);
    expect(check.plan.files.map((f) => f.name).slice(11)).toEqual(['squadfiles/leagues.txt', 'squadfiles/leagueteamlinks.txt', STRINGS_TO_ADD, PROJECT_FILE]);
    expect(check.plan.tables).toEqual(['leagues.txt', 'leagueteamlinks.txt']);

    const before = (name: string): string[] => serializeTable(base.db.tables.get(name)!).split('\r\n');
    const leagues = file('squadfiles/leagues.txt').split('\r\n');
    expect(leagues.filter((l) => !before('leagues').includes(l))).toEqual(['0\t1\t111\t2\t2\t9001\t2\t2\tEgyptian Premier League (1)\t7\t0\t0\t0']);
    expect(leagues.length).toBe(before('leagues').length + 1);
    const links = file('squadfiles/leagueteamlinks.txt').split('\r\n');
    const was = before('leagueteamlinks');
    expect(links.length).toBe(was.length);
    expect(links.filter((l, i) => l !== was[i]).length).toBe(18);
    expect(file('squadfiles/leagueteamlinks.txt')).toMatch(/\r\n$/);
  });

  it('lists the league\'s names for FET with the competition\'s', () => {
    expect(file(STRINGS_TO_ADD)).toBe(
      'stringid\tsourcetext\thashid\r\nTrophyName_Abbr15_9001\tEgyptian Premier League\t0\r\nLeagueName_9001\tEgyptian Premier League\t0\r\nLeagueName_Abbr15_9001\tEgyptian Premier League\t0\r\n\r\n',
    );
  });

  it('writes a project the command line builds the same compdata and the same tables from', () => {
    const project = parseProject(JSON.parse(file(PROJECT_FILE)));
    expect(project.operations.map((op) => op.op)).toEqual(['addNation', 'addLeague', 'addCompetition']);
    expect(project.builder).toEqual(JSON.parse(JSON.stringify(state)));
    const model = parse(loadCompdataDir(project.compdata).files);
    const { db } = applyDbOperations(base.db, project.operations);
    applyOperations(model, project.operations);
    expect(prepareExport(model, { db, nameOverrides: project.nameOverrides }).files).toEqual(working.files);
    expect(changedTables(base.db, db!).map((t) => [t.name, serializeTable(t)])).toEqual(working.tables.map((t) => [t.name, serializeTable(t)]));
  });

  it('leaves Export to FET open: nothing stands in the way', () => {
    const ws: Workspace = { ...base, model: working.model, issues: working.issues, counts: working.counts };
    const props: ProjectProps = { state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} };
    const html = renderToString(<Screens ws={ws} ctx={workingCtx(working)} route={parseHash('#/builder/d1')} memory={{ world: null, competition: null }} project={props} />);
    expect(html).toMatch(/<button type="button" class="export" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
  });
});
