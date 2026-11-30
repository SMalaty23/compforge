/** The whole app for a route: shell, navigation, validator status, and every screen in stock. */
import { LEVEL, nodePath } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens } from '../src/App.tsx';
import { bracketHref, competitionHref, parseHash, worldHref } from '../src/router.ts';
import { issueHref } from '../src/ui/Shell.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { visibleText } from './render.ts';

const ws = stockWorkspace();
const ctx = stockCtx();
const NONE: { world: string | null; competition: string | null } = { world: null, competition: null };
const html = (hash: string, memory = NONE): string => renderToString(<Screens ws={ws} ctx={ctx} route={parseHash(hash)} memory={memory} />);
const text = (hash: string, memory = NONE): string => visibleText(html(hash, memory));

describe('shell', () => {
  it('has the five screens in the top nav and marks the current one', () => {
    const page = text('#/world/UEFA/ENGL');
    for (const label of ['World', 'Competition', 'Bracket', 'Simulate season', 'Builder']) expect(page).toContain(label);
    expect(html('#/world/UEFA/ENGL')).toMatch(/<a href="#\/world\/UEFA\/ENGL" class="is-on" aria-current="page">World<\/a>/);
    expect(html('#/competition/UEFA/ENGL/C13')).toMatch(/class="is-on" aria-current="page">Competition<\/a>/);
  });

  it('shows the validator result for the stock data', () => {
    expect(text('#/world')).toContain('0 errors · 3 notes · 1,925 objects');
  });

  it('offers Export to FET on the stock data: it has no errors, so nothing is in the way', () => {
    expect(html('#/world')).toMatch(/<button type="button" class="export" aria-expanded="false" aria-haspopup="dialog">Export to FET<\/button>/);
    // The panel opens on a click; until then nothing of it is on the page.
    expect(html('#/world')).not.toContain('export-panel');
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
    const issue = ws.issues[0]!;
    expect(issue.code).toBe('team.missing-special');
    expect(issueHref(ws.model, issue)).toBe('#/competition/UEFA/C224?view=data');
    expect(issueHref(ws.model, { ...issue, id: null })).toBeNull();
    expect(issueHref(ws.model, { ...issue, id: 507 })).toBe('#/world/UEFA/ENGL');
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
