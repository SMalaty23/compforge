/**
 * The Import screen rendered to HTML, through the same `Screens` the app renders. The world
 * database is handed in as data, so no dev server and no file is needed.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens } from '../src/App.tsx';
import { teamName } from '../src/model/names.ts';
import { importHref, parseHash, worldHref } from '../src/router.ts';
import { NO_WORLD, type WorldState, type WorldUi } from '../src/ui/Import.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { visibleText } from './render.ts';
import { sampleWorld } from './world-helpers.ts';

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
    const none = text('#/import', { step: 'done', load: { state: 'none', file: FILE, message: `${FILE} is not there yet. Load a bundle first: npm run scraper -- load <bundle.json>` } });
    expect(none).toContain('No world database yet.');
    expect(none).toContain('is not there yet. Load a bundle first: npm run scraper -- load <bundle.json>');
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
