/**
 * The Import screen rendered to HTML, through the same `Screens` the app renders. The world
 * database is handed in as data, so no dev server and no file is needed.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { WorldData } from '@compforge/engine';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { dbNationName, teamName } from '../src/model/names.ts';
import { builtNationKey } from '../src/model/nation-build.ts';
import type { NationDesign, ProjectState } from '../src/project/design.ts';
import { applyImport, planImport } from '../src/project/import.ts';
import { buildWorking } from '../src/project/working.ts';
import { builderHref, importHref, parseHash, worldHref } from '../src/router.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { draftLines, NO_WORLD, type WorldState, type WorldUi } from '../src/ui/Import.tsx';
import type { Workspace } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';
import { importWorld, sampleWorld } from './world-helpers.ts';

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
    expect(page).toMatch(/href="#\/import\/ZZ" class="side-nation is-empty"><span class="side-nation-name">Nowhere<\/span><span class="side-nation-tag">not in the game</);
    const words = text('#/import');
    expect(words).toContain('world.db');
    expect(words).toContain('3 countries · 2 leagues · 6 clubs');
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
    expect(page).toContain('A league of the game holds 64 clubs at most. It is the one hard limit that is known.');
    expect(page).toContain(`Leagues in the database ${ctx.leagues.size} limit not known`);
    expect(page).toContain(`Teams in the database ${ctx.teams.size} limit not known`);
    expect(page).toContain(`Objects in compobj ${ctx.model.nodes.size.toLocaleString('en-GB')} limit not known`);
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
    const none = text('#/import', { step: 'done', load: { state: 'none', file: FILE, message: `${FILE} is not there yet. Fill it first: npm run scraper -- crawl EG (or npm run scraper -- load <bundle.json>)` } });
    expect(none).toContain('No world database yet.');
    expect(none).toContain('is not there yet. Fill it first: npm run scraper -- crawl EG (or npm run scraper -- load <bundle.json>)');
    expect(none).toContain('Nothing is fetched from this screen');
    expect(none).toContain('Look again');
    const failed = text('#/import', { step: 'failed', message: 'dev server: 500' });
    expect(failed).toContain('The world database could not be read.');
    expect(failed).toContain('dev server: 500');
    const empty = text('#/import', { step: 'done', load: { state: 'ready', file: FILE, world: { countries: [], competitions: [], clubs: [] } } });
    expect(empty).toContain('The world database is empty.');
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
function page(hash: string, state: ProjectState, data: WorldData = sample.world): string {
  const working = buildWorking(ws, state);
  const inProject: Workspace = { ...ws, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} };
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
    expect(words).toContain(`Import into the Builder It becomes a league under ${dbNationName(ctx, sample.nation.nationId)} ( ${nationPath} ) with asset id 9002.`);
    expect(words).toContain(`It is played in a league of its own, which CompForge writes into the database: league 9002, level ${sample.tier}.`);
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
    expect(words).toContain('It becomes a league under Egypt ( CAF/EGYP ) with asset id 9001, the number kept for it.');
    expect(words).toContain('league 9001, level 1.');
    expect(words).toContain('3 places in its table, and each pair of clubs meets twice.');
    expect(words).toContain('None of its 3 clubs is in the game.');
    expect(words).toContain('3 clubs are left out and flagged: 3 not in the game.');
    expect(words).toContain('Last season: the file has no final table to read, so its first 3 places start empty.');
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
    // The next league of Egypt gets the next number.
    expect(visibleText(page(importHref('EG', 'test:E2'), state))).toContain('with asset id 9002.');
  });

  it('offers to bring a league up to date when the world database says something else today', () => {
    const state = importedInto(NO_PROJECT, 'T2');
    const news: WorldData = {
      ...sample.world,
      clubs: sample.world.clubs.map((c) => (c.id === 'test:second-team' ? { ...c, match: { status: 'confirmed', teamId: sample.third.teamId, score: null, why: null } } : c)),
    };
    const html = page(second, state, news);
    const words = visibleText(html);
    expect(words).toContain('It is in your project as Second league .');
    expect(words).toContain('The world database says something else about its clubs than when it was imported: then 2 of them were in the game, now 3 of 4 are.');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary">Bring it up to date<\/button>/);
    expect(words).toContain('What you changed in the Builder stays: a club you put in by hand, the format, the name.');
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
    expect(lines({ lastSeason: { season: null, places: [-1] } })[3]).toBe('Last season: the file has no final table to read, so its first place starts empty.');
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
    expect(words).toContain('Not in the game (1): Zzyzx Qwertyuiop. CompForge cannot make a club yet (CLAUDE.md section 4B). Until it can, the table needs clubs that are in the game, or fewer places.');
    expect(words).toContain(`To review (1): ${sample.first.name} II. A club of the game might be each of them. Say so on the Import screen.`);
    expect(words).toContain("Last season's places were read from 2025/26: a place whose club is not in the game starts empty.");
    // Its league is the one CompForge writes, with the two clubs of the game in it.
    expect(words).toContain('League 9002 in the database');
    expect(words).toContain('Clubs: 2 of the 4 clubs its table has places for');
    expect(words).toContain(`${teamName(ctx, sample.first.teamId)} × ${teamName(ctx, sample.second.teamId)} ×`);
    // The validator holds the export: two clubs for four places.
    expect(words).toContain('Error C9002/S1/G1 has 4 places, and league 9002 has 2 clubs in leagueteamlinks.txt.');
  });

  it('Egypt: no club went in, and the file had no table to read', () => {
    const words = visibleText(builder(importedInto(withEgypt, 'E1'), 'd1'));
    expect(words).toContain('Imported from test with its clubs of 2026/27: none of its 3 clubs were in the game.');
    expect(words).toContain('Not in the game (3): Example Nile, Example Delta, Example Canal.');
    expect(words).toContain('The file had no final table to read, so the places kept from last season start empty.');
    expect(words).toContain('League 9001 in the database');
    expect(words).not.toContain('To review');
  });

  it('a design made by hand says nothing of the kind', () => {
    const state: ProjectState = { version: 1, designs: [{ ...importedInto(NO_PROJECT, 'T2').designs[0]! }] };
    delete (state.designs[0] as { imported?: unknown }).imported;
    expect(visibleText(builder(state, 'd1'))).not.toContain('From the world database');
  });
});
