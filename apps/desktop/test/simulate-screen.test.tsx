/** The Simulate season screen rendered to HTML with the stock data. */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens } from '../src/App.tsx';
import { simulateView } from '../src/model/simulate.ts';
import { parseHash, simulateHref, SIMULATE_DEFAULTS, type SimulateRoute } from '../src/router.ts';
import { SimulateScreen } from '../src/ui/Simulate.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const route = (hash: string): SimulateRoute => parseHash(hash) as SimulateRoute;
const html = (hash = '#/simulate', world: string | null = 'UEFA/ENGL'): string => renderToString(<SimulateScreen ctx={ctx} route={route(hash)} world={world} />);
const text = (hash = '#/simulate'): string => visibleText(html(hash));
const count = (markup: string, pattern: RegExp): number => markup.match(pattern)?.length ?? 0;
const weeks = simulateView(ctx, SIMULATE_DEFAULTS, 'UEFA/ENGL').week.count;

describe('Simulate season screen', () => {
  it('says what it is and what it is not', () => {
    const page = text();
    for (const s of [
      'Season 2026/27 dry run',
      'Fake results, real rules: every competition played out before you launch FC',
      "Approximate This is not FC's match engine. It checks how a season hangs together, not who wins. Nothing here touches the game.",
      'What the dry run caught', 'Both seasons, every country.',
      'Left out of 2026/27:', 'The simulator makes up no rule of the game.',
      'How this dry run reads the files', 'Results are random numbers',
    ]) expect(page).toContain(s);
    // Every name is put in: no message is shown as a template.
    expect(html()).not.toMatch(/\{(team|obj|league|day):/);
  });

  it('opens on the end of the season, with the way back and the way to play it again', () => {
    const markup = html();
    expect(visibleText(markup)).toContain(`Week ${weeks} of ${weeks}`);
    expect(markup).toContain(`<a class="sim-btn sim-btn-icon" href="#/simulate?week=${weeks - 1}" aria-label="Back one week">`);
    expect(markup).toContain('<a class="sim-btn sim-btn-main" href="#/simulate?week=1">Replay from week 1</a>');
    expect(markup).toContain('<span class="sim-btn is-off" aria-disabled="true">Sim to end of season</span>');
    expect(markup).toContain('class="sim-track-done" style="width:100%"');
  });

  it('steps week by week, and every step is a link', () => {
    const first = html('#/simulate?week=1');
    expect(visibleText(first)).toContain(`Week 1 of ${weeks}`);
    expect(first).toContain('<span class="sim-btn sim-btn-icon is-off" aria-disabled="true" aria-label="Back one week">');
    expect(first).toContain('href="#/simulate?week=2">Play next week');
    expect(first).toContain('<a class="sim-btn" href="#/simulate">Sim to end of season</a>');
    const middle = html('#/simulate?week=20');
    expect(middle).toContain('href="#/simulate?week=19" aria-label="Back one week"');
    expect(middle).toContain('href="#/simulate?week=21">Play next week');
    // The last step lands on the plain address, which is the end of the season.
    expect(html(`#/simulate?week=${weeks - 1}`)).toContain('<a class="sim-btn sim-btn-main" href="#/simulate">Play next week');
  });

  it('has the two seasons, another run, and keeps the rest of the address on every link', () => {
    const markup = html('#/simulate?week=20&seed=4&standins=pots&scope=UEFA/SCOT');
    expect(markup).toContain('<a href="#/simulate?seed=4&amp;standins=pots&amp;scope=UEFA/SCOT" class="is-on" aria-current="true">2026/27</a>');
    expect(markup).toContain('<a href="#/simulate?season=2&amp;seed=4&amp;standins=pots&amp;scope=UEFA/SCOT" class="">2027/28</a>');
    expect(markup).toContain('href="#/simulate?seed=5&amp;standins=pots&amp;scope=UEFA/SCOT"');
    expect(visibleText(markup)).toContain('Run 4 Another run');
    expect(markup).toContain('href="#/simulate?week=21&amp;seed=4&amp;standins=pots&amp;scope=UEFA/SCOT">Play next week');
    expect(visibleText(html('#/simulate?season=2'))).toContain('Season 2027/28 dry run');
    expect(visibleText(html('#/simulate?season=2'))).toContain('Left out of 2027/28:');
  });

  it('marks the cup rounds on the timeline, each a link to its week', () => {
    const markup = html();
    const vm = simulateView(ctx, SIMULATE_DEFAULTS, 'UEFA/ENGL');
    expect(count(markup, /class="sim-mark sim-mark-(cup|final)"/g)).toBe(vm.marks.length);
    expect(count(markup, /class="sim-mark sim-mark-final"/g)).toBe(vm.marks.filter((m) => m.tone === 'final').length);
    expect(markup).toMatch(/<a class="sim-mark sim-mark-cup" style="left:[\d.]+%" href="#\/simulate\?week=\d+" title="[^"]+" aria-label="[^"]+"><\/a>/);
    expect(visibleText(markup)).toContain('Cup rounds Finals and play-offs of England. A mark is a link to its week.');
  });

  it('shows the panels of the country that is picked, and lets another be picked', () => {
    const markup = html();
    const vm = simulateView(ctx, SIMULATE_DEFAULTS, 'UEFA/ENGL');
    expect(count(markup, /class="sim-panel( is-link)?"/g)).toBe(vm.panels.length);
    expect(markup).toContain('<a class="sim-panel is-link" href="#/competition/UEFA/ENGL/C13">');
    expect(markup).toMatch(/<option value="UEFA\/ENGL" selected="">/);
    expect(markup).toContain('<optgroup label="UEFA">');
    expect(visibleText(markup)).toContain('Final table 1 ');
    expect(visibleText(markup)).toContain('Cups and play-offs decided');
    expect(visibleText(markup)).toContain('Up and down');
    const scottish = html('#/simulate?scope=UEFA/SCOT');
    expect(scottish).toMatch(/<option value="UEFA\/SCOT" selected="">/);
    expect(scottish).toContain('href="#/competition/UEFA/SCOT/C50"');
    expect(scottish).not.toContain('href="#/competition/UEFA/ENGL/C13"');
  });

  it('lists what the dry run caught: warnings to open, and a tick for every check that passed', () => {
    const markup = html();
    const vm = simulateView(ctx, SIMULATE_DEFAULTS, 'UEFA/ENGL');
    expect(count(markup, /<li class="sim-check is-/g)).toBe(vm.checks.length);
    expect(count(markup, /<li class="sim-check is-bad"/g)).toBe(0);
    expect(count(markup, /<li class="sim-check is-warn"/g)).toBe(vm.checks.filter((c) => c.state === 'warn').length);
    expect(markup).toContain('<span class="sim-check-sign" role="img" aria-label="Passed">');
    expect(markup).toMatch(/<a class="sim-check-open" href="#\/competition\/[^"]+\?view=structure">Open<\/a>/);
    expect(visibleText(markup)).toContain('Every place was filled, and filled once');
  });

  it('offers the stand-ins as switches, and says what each would do', () => {
    const off = html();
    expect(off).toContain('href="#/simulate?standins=pots" role="switch" aria-checked="false">Use it</a>');
    expect(off).toContain('href="#/simulate?standins=winners" role="switch" aria-checked="false">Use it</a>');
    expect(visibleText(off)).toMatch(/Pot places by table order Use it .*Off\. \d+ competitions wait for it\./);
    expect(visibleText(off)).not.toContain('Stand-ins used this season');

    const on = html('#/simulate?standins=pots,winners');
    expect(on).toContain('<div class="sim-standin is-on">');
    expect(on).toContain('href="#/simulate?standins=winners" role="switch" aria-checked="true">Switch off</a>');
    expect(on).toContain('href="#/simulate?standins=pots" role="switch" aria-checked="true">Switch off</a>');
    expect(visibleText(on)).toMatch(/On\. Used \d+ times this season\./);
    expect(visibleText(on)).toContain('Stand-ins used this season');
    expect(visibleText(on)).toContain('That is a stand-in');
  });

  it('lists every competition that was left out under its reason, as a link', () => {
    const markup = html();
    const vm = simulateView(ctx, SIMULATE_DEFAULTS, 'UEFA/ENGL');
    expect(count(markup, /<details class="sim-left">/g)).toBe(vm.leftOut.length);
    expect(markup).toContain('<a href="#/competition/UEFA/C223">');
    expect(visibleText(markup)).toContain('Clubs come by country coefficient rank, and no file says which rank a country holds (open question 5)');
    expect(visibleText(markup)).toContain('The game itself picks who plays: pre-season tournaments and friendlies');
    // The heading counts what was left out, as the figures at the top do; what is not due this year is listed, not counted.
    const leftOut = vm.leftOut.filter((g) => g.why !== 'not-due').reduce((n, g) => n + g.comps.length, 0);
    expect(visibleText(markup)).toContain(`Left out of 2026/27: ${leftOut} competitions`);
    expect(visibleText(markup)).toContain(`${leftOut} left out`);
    expect(visibleText(markup)).toContain('Not played this year');
  });
});

describe('the Simulate tab in the app', () => {
  const ws = stockWorkspace();
  const page = (hash: string): string => renderToString(<Screens ws={ws} ctx={ctx} route={parseHash(hash)} memory={{ world: 'UEFA/SCOT', competition: null }} />);

  it('is the current tab, and follows the country that is open in World', () => {
    const markup = page('#/simulate');
    expect(markup).toMatch(/<a href="#\/simulate" class="is-on" aria-current="page">Simulate season<\/a>/);
    expect(markup).toMatch(/<option value="UEFA\/SCOT" selected="">/);
    expect(visibleText(markup)).toContain('Season 2026/27 dry run');
    // A country named in the address wins over the one that is open in World.
    expect(page('#/simulate?scope=UEFA/ENGL')).toMatch(/<option value="UEFA\/ENGL" selected="">/);
  });

  it('writes an address for every setting and reads it back', () => {
    expect(simulateHref()).toBe('#/simulate');
    expect(simulateHref(SIMULATE_DEFAULTS)).toBe('#/simulate');
    const full: SimulateRoute = { screen: 'simulate', season: 1, week: 13, seed: 7, potOrder: true, nextInTable: true, scope: 'UEFA/SCOT' };
    expect(simulateHref(full)).toBe('#/simulate?season=2&week=14&seed=7&standins=pots,winners&scope=UEFA/SCOT');
    expect(parseHash(simulateHref(full))).toEqual(full);
    expect(parseHash('#/simulate')).toEqual(SIMULATE_DEFAULTS);
    expect(parseHash(simulateHref({ nextInTable: true, seed: 0 }))).toEqual({ ...SIMULATE_DEFAULTS, nextInTable: true, seed: 0 });
    // Nonsense in the address is the default, not an error.
    expect(parseHash('#/simulate?season=0&week=-3&seed=x&standins=nope&scope=')).toEqual(SIMULATE_DEFAULTS);
    expect(parseHash('#/simulate?season=two&week=1.5')).toEqual(SIMULATE_DEFAULTS);
  });
});
