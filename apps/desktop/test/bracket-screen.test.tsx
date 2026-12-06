/** The Bracket screen rendered to HTML with the stock data. */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { bracketView } from '../src/model/bracket.ts';
import { bracketRun, type RunSettings } from '../src/model/bracket-run.ts';
import { BracketScreen } from '../src/ui/Bracket.tsx';
import { stockCtx } from './helpers.ts';
import { built, named } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const html = (path: string | null, round: string | null = null, run: RunSettings | null = null): string => renderToString(<BracketScreen ctx={ctx} path={path} round={round} run={run} />);
const RUN: RunSettings = { seed: 1 };
const text = (path: string | null, round: string | null = null): string => visibleText(html(path, round));
const count = (markup: string, pattern: RegExp): number => markup.match(pattern)?.length ?? 0;

describe('Bracket screen', () => {
  it('FA Cup: the road of eight rounds, the bracket from Round 5, and what the winner gets', () => {
    const page = text('UEFA/ENGL/C201');
    for (const s of [
      'England', 'Emirates FA Cup', '8 knockout rounds · one leg · a draw before 7 rounds',
      'Joining: EFL League Two', 'Joining: EFL Championship · Premier League',
      'To be drawn', 'Winner of tie 1',
      '91 ties in 8 rounds · every slot has a source · no slot is filled twice',
      'Winner: Champion · Feeds UEFA Europa League (1st of the final table) · Feeds FA Community Shield (1st of the final table)',
    ]) expect(page).toContain(s);

    const markup = html('UEFA/ENGL/C201');
    expect(count(markup, /class="road-card /g)).toBe(8);
    // Round 5 on: 8 + 4 + 2 + 1 boxes. The 76 earlier ties are on the road, not on the canvas.
    expect(count(markup, /class="btie"/g)).toBe(15);
    expect(count(markup, /class="road-card is-before"/g)).toBe(4);
    expect(markup).toMatch(/<a href="#\/bracket\/UEFA\/ENGL\/C201\?round=S\d+" class="road-card is-start" aria-current="true"><span class="road-name">Round 5</);
    // Only the semi-finals are tied to the final; every earlier round is a draw.
    expect(count(markup, /class="bline"/g)).toBe(2);
    expect(count(markup, /class="bracket-marker"/g)).toBe(4);
    expect(markup).toContain('href="#/competition/UEFA/ENGL/C201"');
  });

  it('starts at the round the address names, and at the usual one when it names none it knows', () => {
    const fromRound1 = html('UEFA/ENGL/C201', 'S3');
    expect(fromRound1).toMatch(/class="road-card is-start" aria-current="true"><span class="road-name">Round 1</);
    expect(count(fromRound1, /class="btie"/g)).toBe(91);
    expect(html('UEFA/ENGL/C201', 'NOPE')).toBe(html('UEFA/ENGL/C201'));
  });

  it('Championship play-offs: clubs where a league place is held today, with where they come from on hover', () => {
    const markup = html('UEFA/ENGL/C414');
    expect(count(markup, /class="btie"/g)).toBe(5);
    expect(markup).toMatch(/class="btie-side is-provisional" title="[^"]+ \(5th of EFL Championship, holds the place today\)"/);
    expect(markup).toMatch(/role="group" aria-label="Tie 1: [^"]+ \(5th of EFL Championship, holds the place today\) v [^"]+ \(8th of EFL Championship, holds the place today\)\. Winner: Promotion Playoff Semi-Final"/);
    const page = visibleText(markup);
    for (const s of ['Champ Play-Offs', 'Eliminator Tie', 'Joining: 5th – 8th of EFL Championship', 'Promotion Playoff Semi-Final', '2 legs', 'Winner of 3 v 6', 'Winner: Promoted to Premier League']) {
      expect(page).toContain(s);
    }
    // Four winner lines, no loser line and nothing drawn.
    expect(count(markup, /class="bline"/g)).toBe(4);
    expect(markup).not.toContain('bline is-loser');
    expect(markup).not.toContain('bracket-marker');
  });

  it('Liga MX: the league stage is named, and the play-in loser has a dashed line to its second chance', () => {
    const markup = html('CCAF/MEXI/C85');
    const page = visibleText(markup);
    for (const s of ['Before the knockout: Apertura', 'Play-In', '8th Seed', 'Loser of tie 1', 'Winner of 8th Seed', 'Winner of Play-In 1']) expect(page).toContain(s);
    expect(count(markup, /class="bline is-loser"/g)).toBe(1);
  });

  it('Champions League: lines from the Round of 16 to the final, and the tooltip says what is drawn', () => {
    const markup = html('UEFA/C223');
    expect(count(markup, /class="bline"/g)).toBe(14);
    expect(markup).not.toContain('bracket-marker');
    expect(markup).toContain('title="Winner of Round of 16, tie 1. Only the order of the two sides is drawn (Quarter-Finals Draw, group 1)."');
    const page = visibleText(markup);
    for (const s of ['Before the knockout: League', 'Joining: 9th – 24th of League', 'Joining: 1st – 8th of League', 'a draw before 4 rounds']) expect(page).toContain(s);
  });

  it('World Cup: the third-place match has its own heading under the final', () => {
    const page = text('C1991');
    for (const s of ['Round of 16', 'Third Place', 'third place', 'Loser of tie 1', '(8 of the 12 go on from S5)']) expect(page).toContain(s);
  });

  it('says on the round they miss which clubs are out without losing a tie (KNOCKOUT.md)', () => {
    expect(text('UEFA/C980')).toContain('(4 of the 6 go on from S3) Out: 5th – 6th of the 6 clubs placed 3rd in their groups');
    expect(text('C1991')).toContain('Out: 9th – 12th of the 12 clubs placed 3rd in their groups');
    expect(html('UEFA/C980')).toContain('title="Nothing reads these places, so the clubs in them are out."');
    expect(text('UEFA/ENGL/C201')).not.toContain('Out: ');
    // With a dry run on the bracket the clubs are named.
    const made = built([['groupsKnockout', 'UEFA/ENGL', named('Six Groups Cup', { enter: [{ league: 14, clubs: 24 }], groups: 6, groupSize: 4, through: 'bestThirds' })]]);
    const run = bracketRun(made.ctx, 'UEFA/ENGL/C9005', RUN)!;
    const names = [...run.out.values()][0]!.map((c) => c.name);
    expect(names.length).toBe(2);
    const drawn = visibleText(renderToString(<BracketScreen ctx={made.ctx} path="UEFA/ENGL/C9005" round={null} run={RUN} />));
    expect(drawn).toContain(`Out: ${names.join(', ')} (5th – 6th of the 6 clubs placed 3rd in their groups)`);
    expect(visibleText(renderToString(<BracketScreen ctx={made.ctx} path="UEFA/ENGL/C9005" round={null} run={null} />))).toContain('Out: 5th – 6th of the 6 clubs placed 3rd in their groups');
  });

  it('shows the structure only until a dry run is asked for, and offers one', () => {
    const markup = html('UEFA/ENGL/C201');
    expect(markup).toContain('<a class="export" href="#/bracket/UEFA/ENGL/C201?run=1">Draw and play it</a>');
    expect(visibleText(markup)).toContain('No results here yet: a club is shown where the files name it, where the season starts with it in a pot place, or where it holds a league place today.');
    expect(visibleText(markup)).toContain('Fake results, real rules.');
    expect(count(markup, /class="btie-score"/g)).toBe(0);
    expect(markup).not.toContain('Redraw');
    // The round that is open stays open when a run is asked for.
    expect(html('UEFA/ENGL/C201', 'S3')).toContain('href="#/bracket/UEFA/ENGL/C201?round=S3&amp;run=1">Draw and play it</a>');
  });

  it('draws a dry run onto the bracket: every tie has its two clubs, their goals and a winner', () => {
    const markup = html('UEFA/ENGL/C201', null, RUN);
    const run = bracketRun(ctx, 'UEFA/ENGL/C201', RUN)!;
    // Round 5 on: 15 ties, two sides each, one winner each.
    expect(count(markup, /class="btie"/g)).toBe(15);
    expect(count(markup, /class="btie-score"/g)).toBe(30);
    expect(count(markup, /class="btie-side is-played is-winner"/g)).toBe(15);
    expect(count(markup, /class="btie-side is-played"/g)).toBe(15);
    expect(markup).not.toContain('To be drawn');
    expect(markup).toMatch(/<div class="btie" role="group" aria-label="[^"]+: [^"]+ \d+( \(\d+\))?, [^"]+ \d+( \(\d+\))?\. [^"]+ go through"/);
    // Redraw is the next run, and the run can be taken off again.
    expect(markup).toContain('<a class="export" href="#/bracket/UEFA/ENGL/C201?run=2">Redraw</a>');
    expect(markup).toContain('<a class="head-link" href="#/bracket/UEFA/ENGL/C201">Clear the run</a>');
    expect(visibleText(markup)).toContain(`Run 1 of 2026/27: ${run.winner!.name} win it. Fake results, real rules. Approximate: this is not FC's match engine.`);
    expect(markup).toContain('<a href="#/simulate">The whole season of this run</a>');
    // The road keeps the run, so a round further back shows its results too.
    expect(markup).toContain('href="#/bracket/UEFA/ENGL/C201?round=S3&amp;run=1"');
    const whole = html('UEFA/ENGL/C201', 'S3', RUN);
    expect(count(whole, /class="btie-score"/g)).toBe(182);
    expect(whole).toContain('href="#/bracket/UEFA/ENGL/C201?round=S3&amp;run=2">Redraw</a>');
    // Another run is another draw.
    expect(html('UEFA/ENGL/C201', null, { ...RUN, seed: 2 })).not.toBe(markup);
    expect(html('UEFA/ENGL/C201', null, { ...RUN, seed: 2 })).toContain('href="#/bracket/UEFA/ENGL/C201?run=3">Redraw</a>');
  });

  it('names the clubs of a cup whose pot is read place by place, without a run (the Scottish Cup)', () => {
    const markup = html('UEFA/SCOT/C219');
    // Round 1 and the quarter-finals: twelve clubs are in their boxes, firmly, each with the place that put it there.
    expect(count(markup, /class="btie-side" title="[^"]+ \(\d+(st|nd|rd|th) of Scottish Prem as the season starts\)"/g)).toBe(12);
    expect(markup).not.toContain('is-provisional');
    expect(visibleText(markup)).not.toContain('of Setup Stage');
    expect(markup).toMatch(/role="group" aria-label="Tie 1: [^"]+ \(5th of Scottish Prem as the season starts\) v [^"]+ \(12th of Scottish Prem as the season starts\)\. Winner: /);
    // The rest waits for results.
    expect(visibleText(markup)).toContain('Winner of tie 1');
  });

  it('draws a run on a cup whose pot is read place by place (the Scottish Cup)', () => {
    const scottish = html('UEFA/SCOT/C219', null, RUN);
    expect(count(scottish, /class="btie-score"/g)).toBeGreaterThan(0);
    expect(scottish).toContain('href="#/bracket/UEFA/SCOT/C219?run=2">Redraw</a>');
    expect(scottish).toContain('<a href="#/simulate">The whole season of this run</a>');
    expect(scottish).not.toContain('stand-in');
  });

  it('says why a run cannot be drawn', () => {
    const name = bracketView(ctx, 'UEFA/C223')!.ref.name;
    const europe = html('UEFA/C223', null, RUN);
    expect(visibleText(europe)).toContain(`${name} is not played in the dry run of 2026/27. Its clubs come by country coefficient rank`);
    expect(visibleText(europe)).toContain('(open question 5)');
    expect(europe).toContain('<a class="head-link" href="#/bracket/UEFA/C223">Clear the run</a>');
    // Nothing to press but "Clear the run": there is no other run that would play it.
    expect(europe).not.toMatch(/class="export" href=/);
    expect(europe).not.toContain('Redraw');
    expect(count(europe, /class="btie-score"/g)).toBe(0);
  });

  it('a league has no bracket and says where to look; a bad address says so', () => {
    const league = html('UEFA/ENGL/C13');
    expect(visibleText(league)).toContain('No knockout rounds here. Premier League is decided on a table.');
    expect(league).toContain('href="#/competition/UEFA/ENGL/C13"');
    expect(text('UEFA/NOPE')).toContain('There is no competition at "UEFA/NOPE".');
    expect(text(null)).toContain('No competition with knockout rounds.');
  });
});
