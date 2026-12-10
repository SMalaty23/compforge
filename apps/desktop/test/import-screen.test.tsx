/**
 * The Import screen rendered to HTML, through the same `Screens` the app renders. The world
 * database is handed in as data, so no dev server and no file is needed.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { columnIndex, type WorldData } from '@compforge/engine';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { dbNationName, leagueName, teamName } from '../src/model/names.ts';
import { builtNationKey } from '../src/model/nation-build.ts';
import { makeClubs, setLastAs, setRival } from '../src/project/clubs.ts';
import type { NationDesign, ProjectState } from '../src/project/design.ts';
import { applyImport, planImport } from '../src/project/import.ts';
import { applyUpdate, planUpdate, tickedByDefault } from '../src/project/update.ts';
import { buildWorking } from '../src/project/working.ts';
import { builderHref, importHref, parseHash, worldHref } from '../src/router.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { draftLines, NO_WORLD, type WorldState, type WorldUi } from '../src/ui/Import.tsx';
import type { SquadsUi } from '../src/ui/NationBuild.tsx';
import { NO_SCRAPER, type ScraperUi } from '../src/ui/Reading.tsx';
import type { Workspace } from '../src/workspace/load.ts';
import { NO_OFFER, NO_READING, type FoundLeagues, type ReadingOffer, type ReadingState } from '../src/workspace/world.ts';
import { clubWorkspace, stockCtx, stockWorkspace } from './helpers.ts';
import { beforeFillers } from './made-helpers.ts';
import { workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';
import { clubsWorld, importWorld, sampleWorld, splitWorld } from './world-helpers.ts';

const ws = stockWorkspace();
const ctx = stockCtx();
const { world, nation, first } = sampleWorld();
const FILE = 'C:\\somewhere\\data\\world.db';
const ready: WorldState = { step: 'done', load: { state: 'ready', file: FILE, world } };

const html = (hash: string, state: WorldState = ready, more: Partial<WorldUi> = {}): string =>
  renderToString(<Screens ws={ws} ctx={ctx} route={parseHash(hash)} memory={{ world: null, competition: null }} world={{ ...NO_WORLD, state, ...more }} />);
const text = (hash: string, state: WorldState = ready, more: Partial<WorldUi> = {}): string => visibleText(html(hash, state, more));

describe('Import screen', () => {
  it('is a screen of its own in the navigation', () => {
    const page = html('#/import');
    expect(page).toMatch(/<a href="#\/import" class="is-on" aria-current="page">Import<\/a>/);
    expect(html('#/world/UEFA/ENGL')).toMatch(/<a href="#\/import" class="">Import<\/a>/);
  });

  it('lists the countries of the file with where each stands in the game', () => {
    const page = html('#/import');
    expect(page).toMatch(new RegExp(`href="#/import/AA" class="side-nation is-selected"[^>]*><span class="side-nation-name">${nation.name}</span><span class="side-nation-tag">2 comps<`));
    expect(page).toMatch(/href="#\/import\/EG" class="side-nation is-empty"><span class="side-nation-name">Egypt<\/span><span class="side-nation-tag">build it</);
    // A country the file has no competition of has nothing to import: it is not listed (since the men's national teams
    // are read, that is most countries of the file). It can still be opened by its address, and is listed then.
    expect(page).not.toContain('href="#/import/ZZ" class="side-nation');
    expect(html('#/import/ZZ')).toMatch(/href="#\/import\/ZZ" class="side-nation is-selected is-empty"[^>]*><span class="side-nation-name">Nowhere<\/span><span class="side-nation-tag">not in the game</);
    // Any country the scraper knows is read from "Read a country".
    expect(page).toContain('<a class="imp-btn is-quiet" href="#/import/read">+ Read a country</a>');
    const words = text('#/import');
    expect(words).toContain('world.db');
    expect(words).toContain('2 countries · 2 leagues · 6 clubs');
    expect(words).toContain('1 in the game · 1 to review · 4 not in the game');
    // The whole path is there for whoever wants it.
    expect(page).toContain('title="C:\\somewhere\\data\\world.db"');
  });

  it('a country of the game: its competitions, the open league and its clubs', () => {
    const page = text('#/import/AA');
    expect(page).toContain(`${nation.name} 2 competitions · 3 clubs · from test`);
    expect(page).toContain(`In the game as ${nation.name} .`);
    expect(page).toContain('Top league League, tier 1 2026/27 · 3 clubs');
    expect(page).toContain('The cup Cup 2026/27 · 2 clubs');
    expect(page).toContain('The source says: 3 clubs · each pair meets twice · 1 goes down.');
    expect(page).toContain('3 clubs 1 in the game · 1 to review · 1 not in the game · places of 2025/26');
    const club = teamName(ctx, first.teamId);
    expect(page).toContain(`${first.name} ${first.city} · ${first.founded} In the game ${club}`);
    expect(page).toContain(`${first.name} II ${first.city} · ${first.founded} To review might be ${club}`);
    expect(page).toContain('Zzyzx Qwertyuiop Xanadu · 1901 Not in the game');
    expect(page).toContain('No club of the game looks like it.');
    expect(page).toContain(`It is ${club}`);
    // Only the club somebody has to look at is unfolded.
    expect(html('#/import/AA').match(/<details open="">/g)).toHaveLength(1);
    expect(html('#/import/AA').match(/<details>/g)).toHaveLength(2);
  });

  it('shows the game budget of the open league', () => {
    const page = text('#/import/AA');
    expect(page).toContain('Game budget Clubs in this league 3 of 64');
    expect(page).toContain('A league of the game holds 64 clubs at most.');
    expect(page).toContain(`Leagues in the database ${ctx.leagues.size} limit not known`);
    expect(page).toContain(`Teams in the database ${ctx.teams.size} limit not known`);
    // FC 27's compdata limits (Live Editor's numbers for FC 27), with stock's four close ones amber.
    expect(page).toContain(`Objects (compobj.txt) ${ctx.model.nodes.size.toLocaleString('en-GB')} of 2,500 575 left.`);
    expect(page).toContain('Table places (standings.txt) 5,693 of 6,000 307 left: less than a tenth.');
    expect(page).toContain('Not counted, because nobody knows what the game counts for them: fixtures (6,300), statistics (28,000), deep sim (50).');
    expect(html('#/import/AA').match(/class="limit-meter is-close"/g)).toHaveLength(4);
    expect(html('#/import/AA')).toMatch(/role="meter" aria-label="Table places \(standings\.txt\)" aria-valuemin="0" aria-valuemax="6000" aria-valuenow="5693"/);
    expect(html('#/import/AA')).toMatch(/role="meter" aria-label="Clubs in this league" aria-valuemin="0" aria-valuemax="64" aria-valuenow="3"/);
    // A cup has clubs to look up, but the limit is about leagues.
    expect(text(importHref('AA', 'test:CUP'))).not.toContain('Clubs in this league');
    expect(text(importHref('AA', 'test:CUP'))).toContain('2 clubs 1 in the game · 1 not in the game');
  });

  it('a country that is only in the database points at the World screen, where it is built', () => {
    const page = html('#/import/EG');
    expect(visibleText(page)).toContain("Egypt is in the game's database (nation id 111) but not in compdata yet, and a league needs a country to go under. Build it on the World screen first.");
    // The same address the World screen's own sidebar writes for it.
    expect(page).toContain(`<a href="${worldHref('db:111')}">Build it on the World screen</a>`);
    expect(parseHash(worldHref('db:111'))).toEqual({ screen: 'world', key: 'db:111' });
    expect(visibleText(page)).toContain('3 clubs 0 in the game · 3 not in the game');
    expect(text('#/import/ZZ')).toContain("The game's database has no nation for Nowhere, so nothing of it can go into the game.");
    expect(text('#/import/ZZ')).toContain('The file has no competition for Nowhere.');
    expect(text('#/import/QQ')).toContain('Nothing at "QQ".');
  });

  it('says where reading the file stands', () => {
    expect(text('#/import', { step: 'idle' })).toContain('Reading the world database...');
    expect(text('#/import', { step: 'loading' })).toContain('Reading the world database...');
    // No file yet: the screen is the scraper's "Read a country" page, which fills it (Samer, 9 Dec 2026: on buttons).
    const none = text('#/import', { step: 'done', load: { state: 'none', file: FILE, message: `${FILE} is not there yet: nothing has been read from the real world into it.` } });
    expect(none).toContain('Read a country Its leagues, clubs and crests, from Wikipedia into the world database');
    expect(none).toContain('is not there yet: nothing has been read from the real world into it. Pick a country below to read its leagues from Wikipedia. Look again');
    expect(none).not.toContain('npm');
    const failed = text('#/import', { step: 'failed', message: 'dev server: 500' });
    expect(failed).toContain('The world database could not be read.');
    expect(failed).toContain('dev server: 500');
    const empty = text('#/import', { step: 'done', load: { state: 'ready', file: FILE, world: { countries: [], competitions: [], clubs: [] } } });
    expect(empty).toContain(`${FILE} is there, but nothing has been loaded into it yet. Pick a country below to read its leagues from Wikipedia.`);
    // Without a world handed in (a test, a screen that has not asked yet) it waits.
    expect(visibleText(renderToString(<Screens ws={ws} ctx={ctx} route={parseHash('#/import')} memory={{ world: null, competition: null }} />))).toContain('Reading the world database...');
  });

  it('says so when a decision could not be written, and holds the buttons while one is', () => {
    expect(text('#/import/AA', ready, { error: 'the game has no club with team id 5' })).toContain('That could not be written: the game has no club with team id 5');
    const busy = html('#/import/AA', ready, { busy: 'test:second-team' });
    expect(visibleText(busy)).toContain('Writing...');
    expect(busy).not.toMatch(/<button type="button" class="imp-btn[^"]*">/);
    expect(html('#/import/AA')).toMatch(/<button type="button" class="imp-btn is-quiet">Not in the game<\/button>/);
  });
});

// ---------------------------------------------------------------------------
// import into the Builder
// ---------------------------------------------------------------------------

const sample = importWorld();
const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };
const NO_PROJECT: ProjectState = { version: 1, designs: [] };
const withEgypt: ProjectState = { version: 1, designs: [], nations: [EGYPT] };

/** The Import screen with a project open, as the app renders it: every screen reads the working data. */
function page(hash: string, state: ProjectState, data: WorldData = sample.world, base: Workspace = ws, squads?: SquadsUi): string {
  const working = buildWorking(base, state);
  const inProject: Workspace = { ...base, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {}, ...(squads ? { squads } : {}) };
  return renderToString(
    <Screens
      ws={inProject} ctx={workingCtx(working)} route={parseHash(hash)} memory={{ world: null, competition: null }} project={props}
      world={{ ...NO_WORLD, state: { step: 'done', load: { state: 'ready', file: FILE, world: data } } }}
    />,
  );
}

/** A project with one competition of the sample world imported into it. */
function importedInto(state: ProjectState, id: string): ProjectState {
  const made = planImport(workingCtx(buildWorking(ws, state)), state, sample.world, `test:${id}`);
  return applyImport(state, sample.world, made!)!.state;
}

describe('Import screen: a league into the Builder', () => {
  const nationPath = builtNationKey(ctx, sample.nation.nationId)!;
  const second = importHref('AA', 'test:T2');

  it('says what importing the open league makes, and offers it', () => {
    const html = page(second, NO_PROJECT);
    const words = visibleText(html);
    expect(words).toContain(`Import into the Builder It becomes a league under ${dbNationName(ctx, sample.nation.nationId)} ( ${nationPath} ) with asset id 9005.`);
    expect(words).toContain(`It is played in a league of its own, which CompForge writes into the database: league 9005, level ${sample.tier}.`);
    expect(words).toContain('4 places in its table, and each pair of clubs meets 3 times.');
    expect(words).toMatch(/2 of its 4 clubs are in the game and go into its league\. Each leaves the league it is in now \(/);
    expect(words).toContain('2 clubs are left out and flagged: 1 not in the game, 1 to review. Nothing is made up for them: their places stay in the table, and the export is held until every place has a club of the game.');
    expect(words).toContain('Last season (2025/26): 2 of its first 4 places are clubs of the game; the others start empty.');
    expect(words).toContain('No place goes up or down: that takes a league above or below in the game that gives or takes as many clubs. It is set in the Builder.');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary">Import it<\/button>/);
    expect(words).toContain('It opens in the Builder, where all of it can be changed.');
    // The panel sits above the budget and the clubs it is about.
    expect(words.indexOf('Import into the Builder')).toBeLessThan(words.indexOf('Game budget'));
  });

  it('says why a competition cannot be imported, and where to go', () => {
    const top = visibleText(page(importHref('AA', 'test:T1'), NO_PROJECT));
    expect(top).toMatch(/Import into the Builder .* already has a league at tier 1 in the game: .* \(league \d+\)\. CompForge adds leagues; changing the clubs of one that is already there is not built yet\./);
    expect(top).not.toContain('Import it');
    expect(visibleText(page(importHref('AA', 'test:CUP'), NO_PROJECT))).toContain('Import into the Builder Only a league can be imported. Anything else is put together in the Builder.');
    // Egypt is not built yet: the panel points at the World screen, as the note above the competitions does.
    const egypt = page(importHref('EG', 'test:E1'), NO_PROJECT);
    expect(visibleText(egypt)).toContain('Import into the Builder Egypt is not in compdata yet. Build it on the World screen first: the league goes under it. Open it on the World screen .');
    expect(egypt).toContain(`<a href="${worldHref('db:111')}">Open it on the World screen</a>`);
    expect(visibleText(page(importHref('ZZ', 'test:Z1'), NO_PROJECT))).toContain("Import into the Builder The game's database has no nation for Nowhere, so there is nowhere to put it.");
    // Without a project (a screen rendered on its own) there is nothing to import into.
    expect(text(second, { step: 'done', load: { state: 'ready', file: FILE, world: sample.world } })).not.toContain('Import into the Builder');
  });

  it('Egypt, once it is built: its top league under the number kept for it, every club flagged', () => {
    const html = page(importHref('EG'), withEgypt);
    const words = visibleText(html);
    expect(words).toContain('In the game as Egypt . A league of it goes under CAF/EGYP .');
    expect(words).toContain('It becomes a league under Egypt ( CAF/EGYP ) with asset id 1336, the number kept for it.');
    expect(words).toContain('league 1336, level 1.');
    expect(words).toContain('3 places in its table, and each pair of clubs meets twice.');
    expect(words).toContain('None of its 3 clubs is in the game.');
    expect(words).toContain('3 clubs are left out and flagged: 3 not in the game.');
    expect(words).toContain('Last season: the file has no final order to read, so its first 3 places start empty.');
    expect(words).toContain('The source does not say how often the clubs meet, so twice is used.');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary">Import it<\/button>/);
  });

  it('a league that is in the project links to its design, and is not offered twice', () => {
    const state = importedInto(withEgypt, 'E1');
    const html = page(importHref('EG', 'test:E1'), state);
    const words = visibleText(html);
    expect(words).toContain('Import into the Builder It is in your project as Example premier league . Its clubs are as the world database has them today.');
    expect(html).toContain(`<a href="${builderHref('d1')}">Example premier league</a>`);
    expect(words).not.toContain('Import it');
    expect(words).not.toContain('Bring it up to date');
    // The budget counts what the project added: its league and its competition.
    expect(words).toContain(`Leagues in the database ${ctx.leagues.size + 1} 1 of them yours`);
    // The second tier of Egypt has a number of its own (Samer, 5 Dec 2026).
    expect(visibleText(page(importHref('EG', 'test:E2'), state))).toContain('with asset id 9003, the number kept for it.');
  });

  it('says what is not as the world database has it today, and points at the update list', () => {
    const state = importedInto(NO_PROJECT, 'T2');
    const news: WorldData = {
      ...sample.world,
      clubs: sample.world.clubs.map((c) => (c.id === 'test:second-team' ? { ...c, match: { status: 'confirmed', teamId: sample.third.teamId, score: null, why: null } } : c)),
    };
    const html = page(second, state, news);
    const words = visibleText(html);
    expect(words).toContain('It is in your project as Second league .');
    // What differs, line by line. The league's own panel has no button for it any more: the update list brings it up to date.
    expect(words).toContain('It is not as the world database has it today: When it was imported 2 of its clubs were in the game; now 3 of 4 are. '
      + `Last season (2025/26): its first 4 places are an empty place, ${teamName(ctx, sample.first.teamId)}, ${teamName(ctx, sample.third.teamId)}, ${teamName(ctx, sample.second.teamId)}. `
      + 'The update list at the top of this screen brings it up to date, change by change. What you changed in the Builder stays: a club you put in by hand, the format, the name.');
    expect(words).not.toContain('Bring it up to date');
    // The update list has the same two things as changes, both ticked.
    expect(words).toContain('2 changes wait: 2 automatic. All are ticked.');
    expect(words).toContain('New season final tables · 1 Automatic Second league: last season (2025/26) is not in your project as the file has it.');
    expect(words).toContain(`Decided about clubs since · 1 Automatic Second league: FC Red Bull Salzburg II is in the game now, as ${teamName(ctx, sample.third.teamId)}: it goes into the league.`);
    expect(words.indexOf('Updates')).toBeLessThan(words.indexOf('Import into the Builder'));
    // No club of it is made, so nothing is said about made clubs.
    expect(words).not.toContain('A club that CompForge makes keeps');
  });

  it('words the counts of a plan', () => {
    const draft = planImport(ctx, NO_PROJECT, sample.world, 'test:T2')!.draft!;
    const lines = (change: Partial<typeof draft>): string[] => draftLines({ ...draft, ...change });
    expect(lines({ clubs: [1], leaves: [{ league: 'A league', clubs: 1 }] })[1]).toBe('1 of its 4 clubs is in the game and goes into its league. It leaves the league it is in now (1 from A league). A table of the game that loses clubs this way is short of them, and the validator says so.');
    expect(lines({ clubs: [1, 2, 3, 4], flagged: [], leaves: [] }).slice(1, 3)).toEqual([
      'All 4 of its clubs are in the game and go into its league.',
      'Last season (2025/26): 2 of its first 4 places are clubs of the game; the others start empty.',
    ]);
    expect(lines({ flagged: [{ id: 'a', name: 'A', why: 'taken' }] })[2]).toMatch(/^1 club is left out and flagged: 1 the same club of the game as another\./);
    expect(lines({ lastSeason: { season: '2025/26', places: [5, 6] } })[3]).toBe('Last season (2025/26): its first 2 places are written.');
    expect(lines({ lastSeason: { season: '2025/26', places: [-1, 6, -1] } })[3]).toBe('Last season (2025/26): 1 of its first 3 places is a club of the game; the others start empty.');
    expect(lines({ lastSeason: { season: '2025/26', places: [-1] } })[3]).toBe('Last season (2025/26): none of its first place is a club of the game, so it starts empty.');
    expect(lines({ lastSeason: { season: null, places: [-1] } })[3]).toBe('Last season: the file has no final order to read, so its first place starts empty.');
  });
});

describe('Builder: a design that was imported', () => {
  const builder = (state: ProjectState, openId: string): string => {
    const working = buildWorking(ws, state);
    return renderToString(<BuilderScreen ctx={workingCtx(working)} state={state} working={working} openId={openId} home="UEFA/ENGL" onChange={() => {}} />);
  };

  it('says where it came from and which clubs were left out', () => {
    const html = builder(importedInto(NO_PROJECT, 'T2'), 'd1');
    const words = visibleText(html);
    expect(words).toContain('From the world database Imported from test with its clubs of 2026/27: 2 of its 4 clubs were in the game and went into its league.');
    expect(html).toContain(`<a href="${importHref('AA', 'test:T2')}">Open it on the Import screen</a>`);
    expect(words).toContain('Not in the game (1): Zzyzx Qwertyuiop. CompForge can make them, each like a club of the game: on the Import screen. Until then the table needs clubs that are in the game, or fewer places.');
    expect(words).toContain(`To review (1): ${sample.first.name} II. A club of the game might be each of them. Say so on the Import screen.`);
    expect(words).toContain("Last season's places were read from 2025/26: a place whose club is not in the game starts empty.");
    // Its league is the one CompForge writes, with the two clubs of the game in it.
    expect(words).toContain('League 9005 in the database');
    expect(words).toContain('Clubs: 2 of the 4 clubs its table has places for');
    expect(words).toContain(`${teamName(ctx, sample.first.teamId)} × ${teamName(ctx, sample.second.teamId)} ×`);
    // The validator holds the export: two clubs for four places.
    expect(words).toContain('Error C9005/S1/G1 has 4 places, and league 9005 has 2 clubs in leagueteamlinks.txt.');
  });

  it('Egypt: no club went in, and the file had no table to read', () => {
    const words = visibleText(builder(importedInto(withEgypt, 'E1'), 'd1'));
    expect(words).toContain('Imported from test with its clubs of 2026/27: none of its 3 clubs were in the game.');
    expect(words).toContain('Not in the game (3): Example Nile, Example Delta, Example Canal.');
    expect(words).toContain('The file had no final order to read, so the places kept from last season start empty.');
    expect(words).toContain('League 1336 in the database');
    expect(words).not.toContain('To review');
  });

  it('a design made by hand says nothing of the kind', () => {
    const state: ProjectState = { version: 1, designs: [{ ...importedInto(NO_PROJECT, 'T2').designs[0]! }] };
    delete (state.designs[0] as { imported?: unknown }).imported;
    expect(visibleText(builder(state, 'd1'))).not.toContain('From the world database');
  });
});

// ---------------------------------------------------------------------------
// clubs the game does not have
// ---------------------------------------------------------------------------

describe('Import screen: making the clubs the game does not have', () => {
  /** The game with the squads read, and a league of four made-up clubs (world-helpers.ts). */
  const squads = clubWorkspace();
  const nile = clubsWorld();
  const address = importHref('EG', 'test:N1');
  const imported = (base: Workspace): ProjectState => applyImport(withEgypt, nile, planImport(workingCtx(buildWorking(base, withEgypt)), withEgypt, nile, 'test:N1')!)!.state;
  const start = imported(squads);
  const made = ((): ProjectState => {
    const working = buildWorking(squads, start);
    const done = makeClubs(workingCtx(working), start, nile, working, 'd1');
    if (!done.ok) throw new Error(done.why);
    return done.state;
  })();
  const saudi = leagueName(ctx, 350);
  const likeOf = (state: ProjectState, source: string): string => teamName(ctx, state.designs[0]!.clubs!.find((c) => c.source === source)!.spec.like);
  /** The rating a made club's players are rated for (PLAYERS.md §4.1). */
  const ratedOf = (state: ProjectState, source: string): number => state.designs[0]!.clubs!.find((c) => c.source === source)!.rating!;
  /** The rival a made club has in teams.txt, by name: its own, or the like-club's when it has none. */
  const rivalOf = (state: ProjectState, source: string): string => {
    const clubs = state.designs[0]!.clubs!;
    const club = clubs.find((c) => c.source === source)!;
    if (club.spec.rival !== undefined) return clubs.find((c) => c.spec.teamId === club.spec.rival)?.names.full ?? teamName(ctx, club.spec.rival);
    const teams = squads.db.tables.get('teams')!;
    const [id, rival] = [columnIndex(teams, 'teamid'), columnIndex(teams, 'rivalteam')];
    return teamName(ctx, Number(teams.rows.find((r) => r[id] === String(club.spec.like))![rival]));
  };
  const idle: SquadsUi = { step: 'idle', message: null, onLoad: () => {} };

  it('offers to make them, each like a club of the league its own league is made like', () => {
    const html = page(address, start, nile, squads);
    const words = visibleText(html);
    expect(words).toContain(`Clubs that are not in the game 4 clubs of this league are not in the game. CompForge can make them in FET's tables: each one like a club of ${saudi}, with the players of its squad list under their real names.`);
    // From the top of the table down, and what the source gives for each.
    const rows = [...html.matchAll(/<tr><td class="mk-place">(\d+)<\/td><th scope="row">([^<]+)<\/th>.*?<td class="mk-about">([^<]+)<\/td><\/tr>/g)].map((m) => `${m[1]} ${m[2]}: ${m[3]}`);
    expect(rows).toEqual([
      // Fillers where a list has nobody, and up to 27 players (Samer, 10 Dec 2026).
      '1 Delta Stars: 16 players on its squad list, fillers up to 27; no colours',
      '2 Nile City: 25 players on its squad list, fillers up to 27',
      '3 Delta Port: 20 players on its squad list, fillers up to 27; no founding year',
      '4 Canal Bank of Sinai: no squad list: 27 fillers; no colours and no founding year',
    ]);
    // The like-club is a choice: the strongest club of the like league is picked for the top of the table.
    const strongest = [...ctx.links.get(350)!].map((l) => ({ id: l.teamId, overall: ctx.teams.get(l.teamId)!.overall ?? -1 })).sort((a, b) => b.overall - a.overall || a.id - b.id)[0]!;
    expect(html).toMatch(new RegExp(`aria-label="The club of the game Delta Stars is made like"><option value="${strongest.id}" selected="">[^<]+ · ${strongest.overall}</option>`));
    expect(html.match(/<select aria-label="The club of the game [^"]+ is made like">/g)).toHaveLength(4);
    expect(words).toContain(`The clubs are in the order of the table of 2026/27 after 3 games, laid over the clubs of ${saudi} from the strongest down (the number is the club's rating).`);
    expect(words).toContain(`A made club keeps the like-club's stadium, city, kits, crest and tactics. Its rating comes from ${saudi}, and each of its players plays like a real player of `
      + "his position at his rating; their looks are the like-players', with generic faces. "
      + 'Where its list has nobody, and up to 27 players, it gets fillers: made-up players of Egypt, each with a first and a last name from two different real players '
      + 'of Egypt, rated like the others. '
      + "Its place of last season is read from 2025/26; a club that is not in that table keeps the like-club's.");
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary">Make these 4 clubs<\/button>/);
    // The squads are read: nothing to wait for.
    expect(words).not.toContain('The squads of the game are read first');
    // The league itself is in the project; the panel sits under the one that says so, above the budget.
    expect(words).toContain('It is in your project as Nile league . Its clubs are as the world database has them today.');
    expect(words.indexOf('Import into the Builder')).toBeLessThan(words.indexOf('Clubs that are not in the game'));
    expect(words.indexOf('Clubs that are not in the game')).toBeLessThan(words.indexOf('Game budget'));
  });

  it('says that the squads of the game are read first when they are not', () => {
    const words = visibleText(page(address, imported(ws), nile, ws, idle));
    expect(words).toContain('Make these 4 clubs The squads of the game are read first (about 12 MB), which takes a moment.');
  });

  it('says nothing for a league that has no club to make, or is not in the project', () => {
    // Not imported yet: the import comes first.
    expect(visibleText(page(address, withEgypt, nile, squads))).not.toContain('Clubs that are not in the game');
    // Every club of it is a club of the game (two of them the same one, which is flagged, not made).
    const state = importedInto(NO_PROJECT, 'T2');
    const all: WorldData = {
      ...sample.world,
      clubs: sample.world.clubs.map((c) => (c.id === 'test:second-team' ? { ...c, match: { status: 'confirmed', teamId: sample.third.teamId, score: null, why: null } }
        : c.id === 'test:made-up' ? { ...c, match: { status: 'confirmed', teamId: sample.second.teamId, score: null, why: null } } : c)),
    };
    expect(visibleText(page(importHref('AA', 'test:T2'), state, all))).not.toContain('Clubs that are not in the game');
    // A club somebody still has to look at cannot be made yet, and the panel says so.
    const words = visibleText(page(importHref('AA', 'test:T2'), state));
    expect(words).toContain('1 club of this league is not in the game. CompForge can make it in FET');
    expect(words).toContain('1 club still has to be looked at below. A club can be made once it is said that it is not in the game.');
    expect(words).toContain('Make this club');
  });

  it('lists the clubs it has made, with what stayed the like-club\'s', () => {
    const html = page(address, made, nile, squads);
    const words = visibleText(html);
    const players = made.designs[0]!.clubs!.reduce((n, c) => n + c.spec.squad.length, 0);
    expect(words).toContain(`4 clubs made by CompForge : team ids 20000 to 20003, ${players} players. They are in its league , and an export writes them into the tables for FET.`);
    expect(html).toContain(`<a href="${builderHref('d1')}">its league</a>`);
    expect(words).toContain(`Delta Stars DEL rated ${ratedOf(made, 'test:n2')} · team 20000 · like ${likeOf(made, 'test:n2')} · rival ${rivalOf(made, 'test:n2')} (not picked) `
      + '· 27 players: 16 of its list, 11 fillers');
    expect(words).toContain(`Canal Bank of Sinai CAN rated ${ratedOf(made, 'test:n3')} · team 20003 · like ${likeOf(made, 'test:n3')} · rival ${rivalOf(made, 'test:n3')} (not picked) `
      + '· 27 players, all fillers');
    // Where each finished last season, as the source has it.
    expect(words).toContain('Last season: 1st, the champions.');
    expect(words).toContain('Last season: 3rd.');
    expect(words).toContain("Last season: the source has no place for it, so the like-club's stays.");
    expect(words).toContain('No squad list: all 27 players are fillers, made-up players.');
    expect(words).toContain("The source gives no colours and no founding year for it: they are the like-club's.");
    expect(html.match(/<button type="button" class="imp-btn is-quiet">Take it out<\/button>/g)).toHaveLength(4);
    expect(words).toContain('Take them all out Each has four names to add in FET (strings_to_add.txt). Its ids stay as they are for as long as it is in the project.');
    // Nothing is left to make.
    expect(words).not.toContain('Make these');
    expect(words).not.toContain('It is not written yet');
    // The list of the league's clubs says the same, club by club, and the budget counts them.
    expect(words).toContain('4 clubs 0 in the game · 4 not in the game · 4 of them made · places of 2025/26');
    expect(words).toContain(`Nile City 1931 Made by CompForge team 20001 · like ${likeOf(made, 'test:n1')}`);
    expect(words).toContain(`Teams in the database ${ctx.teams.size + 4} 4 of them yours`);
    // The footer and the export count them with the rest of the project.
    expect(words).toContain('Stock FC 27 data and 1 country, 1 competition and 4 clubs of yours (not written anywhere until you export)');
    expect(words).toContain('It is in your project as Nile league . Its clubs are as the world database has them today.');
  });

  it('lets a rival be picked for each made club, among the clubs of its league', () => {
    const before = page(address, made, nile, squads);
    // Every club has a list: what the rule gives it first, then the other clubs of the league by name.
    expect(before.match(/<select aria-label="The rival of [^"]+">/g)).toHaveLength(4);
    const list = (html: string, club: string): string[] =>
      [...html.match(new RegExp(`<select aria-label="The rival of ${club}">(.*?)</select>`))![1]!.matchAll(/<option value="(\d*)"( selected="")?>([^<]*)<\/option>/g)].map((m) => `${m[1]}${m[2] ? '*' : ''} ${m[3]}`);
    expect(list(before, 'Nile City')).toEqual([
      `* Not picked: ${rivalOf(made, 'test:n1')}, made like the rival of ${likeOf(made, 'test:n1')}`,
      '20003 Canal Bank of Sinai', '20002 Delta Port', '20000 Delta Stars',
    ]);
    expect(list(before, 'Delta Stars')[0]).toBe(`* Not picked: ${rivalOf(made, 'test:n2')}, the rival of ${likeOf(made, 'test:n2')} in the game`);
    expect(visibleText(before)).toContain('Open a club to pick its rival among the clubs of its league. The source names no rivals, so until one is picked a club has the club that picked it, '
      + "else the club that is made like its like-club's rival, else the like-club's own rival.");

    // Nile City against Delta Port: picked for the one, and the other has it as long as nobody picks for it.
    const working = buildWorking(squads, made);
    const picked = setRival(workingCtx(working), made, 'd1', 'test:n1', 20002);
    const html = page(address, picked, nile, squads);
    const words = visibleText(html);
    expect(words).toContain(`Nile City NCY rated ${ratedOf(picked, 'test:n1')} · team 20001 · like ${likeOf(picked, 'test:n1')} · rival Delta Port · 27 players`);
    expect(words).toContain(`Delta Port DET rated ${ratedOf(picked, 'test:n4')} · team 20002 · like ${likeOf(picked, 'test:n4')} · rival Nile City (not picked) · 27 players`);
    expect(list(html, 'Nile City').filter((o) => o.includes('*'))).toEqual(['20002* Delta Port']);
    expect(list(html, 'Delta Port')[0]).toBe('* Not picked: Nile City, which has it as its rival');
    // A club of the game that was picked from outside the league is on the list too.
    const outside = setRival(workingCtx(working), made, 'd1', 'test:n1', 605);
    expect(list(page(address, outside, nile, squads), 'Nile City').filter((o) => o.includes('*'))).toEqual([`605* ${teamName(ctx, 605)}`]);
  });

  it('says which league the made clubs are rated like, and the rating of each (PLAYERS.md)', () => {
    const html = page(address, made, nile, squads);
    const words = visibleText(html);
    const figures = made.designs[0]!.clubs!.map((c) => c.rating);
    expect(html).toMatch(new RegExp(`<select aria-label="The league of the game the made clubs are rated like">.*<option value="350" selected="">${saudi} · 60–78</option>`));
    expect(words).toContain('Ratings like');
    expect(words).toContain('the league its row is made like');
    expect(words).toContain(`The made clubs take the team ratings of ${saudi}, strongest first, in the order they were made in (${figures.join(', ')}).`);
    expect(words).toContain('A player plays like a real player of his position at his rating, and no two made players have the same one.');
    // Each club has its rating to type over, with what it is.
    const inputs = [...html.matchAll(/<input[^>]*aria-label="The rating of ([^"]+)"[^>]*>/g)];
    expect(inputs.map((m) => m[1])).toEqual(['Delta Stars', 'Nile City', 'Delta Port', 'Canal Bank of Sinai']);
    expect(inputs[0]![0]).toContain(`value="${figures[0]}"`);
    expect(inputs[0]![0]).toContain('type="number"');
    expect(words).toContain('Rate it so what the level gives its place');
    // Nothing waits to be rated.
    expect(words).not.toContain('still copies of the like-club');
  });

  it('offers to rate the players of clubs made before 9 Dec 2026, which are copies of the like-club\'s', () => {
    const before = { ...made, designs: made.designs.map((d) => ({ ...d, clubs: d.clubs?.map(({ rating: _r, ratingTyped: _t, ...c }) => ({ ...c, spec: { ...c.spec, squad: c.spec.squad.map(({ model: _m, rating: _p, ...p }) => p) } })) })) } as ProjectState;
    const html = page(address, before, nile, squads);
    const words = visibleText(html);
    expect(words).toContain(`The players of all 4 clubs are still copies of the like-club's players, each with one ${saudi} player's exact abilities.`);
    expect(html).toContain(`<button type="button" class="imp-btn is-primary">Rate the players of these 4 clubs like ${saudi}</button>`);
    expect(words).toContain(`Delta Stars DEL not rated · team 20000`);
    expect(words).toContain('its players are not rated yet');
  });

  it('offers fillers to clubs made before 10 Dec 2026, which keep the like-club\'s players under their own names (Samer: "A button")', () => {
    const before = beforeFillers(made, squads.db);
    const html = page(address, before, nile, squads);
    const words = visibleText(html);
    const kept = before.designs[0]!.clubs!.reduce((n, c) => n + c.spec.squad.filter((p) => p.name === undefined).length, 0);
    expect(words).toContain(`4 clubs were made before fillers: ${kept} players of ${saudi} stand where their lists have nobody, under their own names, and 4 clubs have fewer than 27 players. `
      + 'Fillers are made-up players of Egypt: each one\'s first and last name come from two different real players of Egypt. Such a player becomes a filler with the same '
      + 'place, number and rating, and a squad is filled up to 27.');
    expect(html).toContain('<button type="button" class="imp-btn is-primary">Give these 4 clubs fillers</button>');
    expect(words).toMatch(/Delta Stars DEL rated \d+ · team 20000 · .* · 23 players: 16 of its list, 7 the like-club's/);
    // A project whose clubs were made with fillers has nothing to give.
    expect(visibleText(page(address, made, nile, squads))).not.toContain('made before fillers');
  });

  it('lets a club that was not in the league last season take the place of a club that has left it', () => {
    const before = page(address, made, nile, squads);
    // Only Delta Port has no place of its own, and only Oasis Rovers went down.
    expect(before.match(/<select aria-label="The club whose place of last season [^"]+ takes">/g)).toEqual(['<select aria-label="The club whose place of last season Delta Port takes">']);
    const list = (html: string): string[] =>
      [...html.match(/<select aria-label="The club whose place of last season Delta Port takes">(.*?)<\/select>/)![1]!.matchAll(/<option value="([^"]*)"( selected="")?>(.*?)<\/option>/g)]
        .map((m) => `${m[1]}${m[2] ? '*' : ''} ${visibleText(m[3]!)}`);
    expect(list(before)).toEqual(['* no club', 'test:n5 Oasis Rovers, 4th last season']);
    expect(visibleText(before)).toContain('It takes the place of');
    expect(visibleText(before)).toContain("else the like-club's own rival. A club that was not in the league last season can take the place of a club that has left it, "
      + 'as a club that came out of a merger does: open it to pick whose.');

    const working = buildWorking(squads, made);
    const picked = setLastAs(workingCtx(working), made, nile, 'd1', 'test:n4', 'test:n5');
    const html = page(address, picked, nile, squads);
    expect(list(html)).toEqual([' no club', 'test:n5* Oasis Rovers, 4th last season']);
    expect(visibleText(html)).toContain('Last season: 4th, the place of Oasis Rovers.');
    expect(visibleText(html)).not.toContain("Last season: the source has no place for it, so the like-club's stays.");
    expect(visibleText(html)).toContain('It is in your project as Nile league . Its clubs are as the world database has them today.');
  });

  it('says so when last season is read differently, and the update list settles it', () => {
    const split = splitWorld();
    const words = visibleText(page(address, made, split, squads));
    // A made club says what the file has for it and what the project has, until it is brought up to date.
    expect(words).toContain('Last season: the file has it 2nd, your project has it 1st. The update list at the top of this screen settles it.');
    expect(words).toContain('Last season: the file has it 3rd, your project has the like-club\'s place. The update list at the top of this screen settles it.');
    expect(words).toContain('It is in your project as Nile league . It is not as the world database has it today: '
      + 'Last season (2025/26): its first 4 places are Canal Bank of Sinai, Nile City, Delta Port, Delta Stars. '
      + '4 clubs that CompForge makes have another place of last season in the file than in your project. '
      + '2025/26 ended in 2 groups, so its final order is read group after group: Championship play-offs, then Relegation play-offs. '
      + 'The update list at the top of this screen brings it up to date, change by change. What you changed in the Builder stays: a club you put in by hand, the format, the name. '
      + 'A club that CompForge makes keeps its ids, its players, its names and its rival.');
    // The update list has it as one change, with the rows it writes in words.
    expect(words).toContain('1 change waits: 1 automatic. It is ticked.');
    expect(words).toContain('New season final tables · 1 Automatic Nile league: last season (2025/26) is not in your project as the file has it.');
    expect(words).toContain("leagueteamlinks.txt: last season's place of 4 clubs CompForge makes (Delta Stars: 4th, Nile City: 2nd, Delta Port: 3rd, Canal Bank of Sinai: 1st).");
    // The list of the league's clubs has the places of that order already.
    expect(words).toContain('4 clubs 0 in the game · 4 not in the game · 4 of them made · places of 2025/26');
    // Applied, there is nothing left to say, and the made clubs have their places.
    const working = buildWorking(squads, made);
    const env = { ctx: workingCtx(working), world: split, working };
    const plan = planUpdate(env, made, null);
    const fresh = applyUpdate(env, made, null, plan, tickedByDefault(plan), '2026-12-07T10:00:00.000Z').state;
    const after = visibleText(page(address, fresh, split, squads));
    expect(after).toContain('It is in your project as Nile league . Its clubs are as the world database has them today.');
    expect(after).toContain('Last season: 4th.');
    expect(after).not.toContain('settles it');
    expect(after).toContain('Your imported league is as the world database has the real world today. Nothing to apply.');
    expect(after).toContain('1 change applied');
    // A league whose clubs are still to be made says how last season is read.
    expect(visibleText(page(address, imported(squads), split, squads))).toContain(
      "Its place of last season is read from 2025/26, which ended in groups: Championship play-offs, then Relegation play-offs. A club that was not in it keeps the like-club's.");
  });

  it('says so while a made club is not written, because the squads are not read yet', () => {
    const words = visibleText(page(address, made, nile, ws, { step: 'loading', message: null, onLoad: () => {} }));
    expect(words).toMatch(/It is not written yet: a club has rows in 11 tables, and teamstadiumlinks\.txt, .*playernames\.txt are not loaded\./);
    expect(words).toContain(`Teams in the database ${ctx.teams.size} limit not known`);
  });

  it('the Builder lists them with the league they are in', () => {
    const working = buildWorking(squads, made);
    const words = visibleText(renderToString(<BuilderScreen ctx={workingCtx(working)} state={made} working={working} openId="d1" home="UEFA/ENGL" onChange={() => {}} />));
    const players = made.designs[0]!.clubs!.reduce((n, c) => n + c.spec.squad.length, 0);
    expect(words).toContain('Imported from test with its clubs of 2026/27: none of its 4 clubs were in the game.');
    expect(words).toContain(`Made by CompForge (4): Delta Stars, Nile City, Delta Port, Canal Bank of Sinai. Each is written into FET's tables like a club of the game, ${players} players in all, and is in this league. They are made and taken out again on the Import screen.`);
    expect(words).not.toContain('Not in the game (');
    expect(words).toContain('Clubs: 0 of the 4 clubs its table has places for, and 4 made by CompForge');
    // Four places and four clubs: the validator has nothing against the table, and the board shows the league with its clubs.
    expect(words).not.toMatch(/Error C1336\/S1\/G1 has 4 places/);
    expect(words).toContain('4 clubs in the database');
  });
});

describe('reading the real world from the Import screen', () => {
  // Samer, 9 Dec 2026: the scraper "NEEDS TO BE APART OF COMPFORGE", its buttons "Where each is used", and a country
  // with no seed "Found, I confirm".
  const offer: ReadingOffer = {
    ...NO_OFFER, update: { countries: [], without: ['AA'] }, nationalTeams: 212,
    countries: [
      { id: 'AA', name: nation.name, confederation: null, seed: null, leagues: [] },
      { id: 'EG', name: 'Egypt', confederation: 'CAF', seed: 'tools', leagues: ['Egyptian Premier League'] },
      { id: 'SA', name: 'Saudi Arabia', confederation: 'AFC', seed: null, leagues: [] },
    ],
    crests: { AA: { clubs: 3, looked: 0, found: 0 } },
  };
  const scraper = (state: Partial<ReadingState> = {}): ScraperUi => ({ ...NO_SCRAPER, onStart: () => {}, onStop: () => {}, onLoad: () => {}, offer, state: { ...NO_READING, ...state } });
  const found: FoundLeagues = {
    country: 'SA', name: 'Saudi Arabia', confederation: 'AFC', list: 'List of top-division football clubs in AFC countries', section: 'Saudi Arabia', notes: [],
    leagues: [
      { article: 'Saudi Pro League', name: 'Saudi Pro League', tier: 1, tierSaid: true, clubs: 18, via: 'list' },
      { article: 'Saudi First Division League', name: 'Saudi First Division League', tier: 2, tierSaid: false, clubs: 18, via: 'below' },
    ],
  };

  it('has "Read a country", loading a bundle and the readings kept in the sidebar', () => {
    const page = html('#/import', ready, { scraper: scraper() });
    expect(page).toContain('<a class="imp-btn is-quiet" href="#/import/read">+ Read a country</a>');
    expect(visibleText(page)).toContain('Load a bundle file...');
  });

  it('lists every country the scraper knows, to pick one', () => {
    const words = text('#/import/read', ready, { scraper: scraper() });
    expect(words).toContain('Read a country Its leagues, clubs and crests, from Wikipedia into the world database');
    // Read: the file has a league of it. A country with no confederation is tagged with its code.
    expect(words).toContain(`${nation.name} read · AA`);
    expect(words).toContain('Egypt read · seed · CAF');
    expect(words).toContain('Saudi Arabia AFC');
    expect(html('#/import/read', ready, { scraper: scraper() })).toContain('href="#/import/read/SA"');
  });

  it('finds a country\'s leagues on Wikipedia first, and reads nothing until one is ticked', () => {
    const page = html('#/import/read/SA', ready, { scraper: scraper() });
    const words = visibleText(page);
    expect(words).toContain('Saudi Arabia: its leagues from Wikipedia');
    expect(page).toContain('<button type="button" class="imp-btn">Find its leagues on Wikipedia</button>');
    expect(words).toContain('From Wikipedia: the list of the top-division clubs of AFC (one page for all its countries, kept on this PC after the first time), then the article of its top league and of each league below it: about 4 pages, one every 3 seconds: a few seconds. Nothing is fetched unless you press it.');
    expect(page).toContain('<button type="button" class="imp-btn is-primary" disabled="">Read Saudi Arabia: 0 leagues, then its clubs&#x27; crests</button>');
    expect(words).toContain('Tick a league to read, or type its article.');
    expect(words).not.toContain('npm');
  });

  it('offers what it found: the top league ticked, the ones below to tick, and another to type', () => {
    const page = html('#/import/read/SA', ready, { scraper: scraper({ kind: 'find', step: 'done', what: 'Saudi Arabia\'s leagues on Wikipedia', countries: ['SA'], started: '2026-12-09T10:00:00.000Z', ended: '2026-12-09T10:00:12.000Z', found }) });
    const words = visibleText(page);
    expect(words).toContain('Found 2 leagues: tick the ones to read.');
    expect(words).toContain('Saudi Pro League · level 1 · 18 clubs · the top league, by Wikipedia\'s list of its confederation · its article');
    expect(words).toContain('Saudi First Division League · level 2 (its article does not say it) · 18 clubs · the league below, by its article · its article');
    expect(page.match(/<input type="checkbox" checked=""\/>/g)).toHaveLength(1);
    expect(page).toContain('href="https://en.wikipedia.org/wiki/Saudi_Pro_League"');
    expect(page).toContain('placeholder="Another league&#x27;s article on Wikipedia, e.g. Saudi First Division League"');
    // 18 clubs: the league's three pages and a page for each club, then a crest for each.
    expect(page).toContain('<button type="button" class="imp-btn is-primary">Read Saudi Arabia: 1 league, then its clubs&#x27; crests</button>');
    expect(words).toContain('From Wikipedia: each league\'s article, its season that is on and the one before, every club\'s page, then each club\'s crest: about 43 pages, one every 3 seconds: about 2 minutes.');
  });

  it('reads a country that has a seed by it', () => {
    const words = text('#/import/read/EG', ready, { scraper: scraper() });
    expect(words).toContain('Its seed names Egyptian Premier League (it comes with CompForge).');
    expect(words).toContain('Find its leagues on Wikipedia again');
    expect(words).toContain('Read Egypt: 1 league, then its clubs\' crests');
  });

  it('says when it is done where to see what was read', () => {
    const page = html('#/import/read/EG', ready, { scraper: scraper({ kind: 'country', step: 'done', what: 'Egypt\'s leagues, then its clubs\' crests', countries: ['EG'], started: '2026-12-09T10:00:00.000Z', ended: '2026-12-09T10:03:00.000Z' }) });
    expect(page).toContain('<a href="#/import/EG">Open <!-- -->Egypt</a>');
    expect(visibleText(page)).toContain('Open Egypt to see what was read and import its leagues.');
  });

  it('reads a country of the file again, and its clubs\' crests, from its own page', () => {
    const words = text('#/import/AA', ready, { scraper: scraper() });
    expect(words).toContain(`From Wikipedia: read ${nation.name} again, and its clubs' crests (0 of 3 with a crest)`);
    expect(words).toContain(`${nation.name} has no seed: it came in as a bundle written by hand. Read it from Wikipedia to give it one.`);
    expect(words).toContain('Read its clubs\' crests From Wikipedia: the crest at the top of each club\'s page, 3 clubs: about 4 pages, one every 3 seconds: a few seconds. A crest goes into the kit library only when you press "Use it as its crest" on the Kits screen.');
  });
});
