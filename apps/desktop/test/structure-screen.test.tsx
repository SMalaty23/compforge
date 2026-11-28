/** The Structure view of the Competition screen rendered to HTML with the stock data. */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CompetitionScreen } from '../src/ui/Competition.tsx';
import { stockCtx } from './helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const html = (path: string, focus: string | null = null): string => renderToString(<CompetitionScreen ctx={ctx} path={path} view="structure" focus={focus} />);
const text = (path: string, focus: string | null = null): string => visibleText(html(path, focus));
const count = (markup: string, pattern: RegExp): number => markup.match(pattern)?.length ?? 0;

describe('Structure view', () => {
  it('is the third view of the Competition screen', () => {
    const markup = html('UEFA/ENGL/C414');
    expect(markup).toContain('<a href="#/competition/UEFA/ENGL/C414" class="">Fan view</a>');
    expect(markup).toContain('<a href="#/competition/UEFA/ENGL/C414?view=structure" class="is-on" aria-current="true">Structure</a>');
    expect(markup).toContain('<a href="#/competition/UEFA/ENGL/C414?view=data" class="">Compdata view</a>');
  });

  it('Championship play-offs: five stage columns, five cards, four lines', () => {
    const markup = html('UEFA/ENGL/C414');
    expect(count(markup, /class="bcol-head/g)).toBe(5);
    expect(count(markup, /class="bcard /g)).toBe(5);
    expect(count(markup, /<path /g)).toBe(4);
    const page = visibleText(markup);
    for (const s of [
      '5 stages · 5 groups · 4 lines of advancement', 'Setup Stage', 'Eliminator Tie', 'KO1LEG', 'QUARTER', 'KO2LEGS',
      'Tie · 2 slots · two legs', '3 v 6', '← EFL Championship (2)', 'advancement', 'a draw',
    ]) expect(page).toContain(s);
    // Nothing is picked: every card is a link that picks it, and there is no inspector.
    expect(markup).toContain('href="#/competition/UEFA/ENGL/C414?view=structure&amp;focus=S3/G1"');
    expect(markup).not.toContain('class="inspector"');
    expect(markup).not.toContain('is-dim');
  });

  it('a picked tie lights its lines, fades the rest and opens the inspector', () => {
    const markup = html('UEFA/ENGL/C414', 'S3/G1');
    expect(count(markup, /class="bcard is-tie is-picked"/g)).toBe(1);
    expect(count(markup, /class="bcard is-tie is-linked"/g)).toBe(1);
    expect(count(markup, /class="bcard is-tie is-faded"/g)).toBe(3);
    expect(count(markup, /class="bedge is-on"/g)).toBe(1);
    expect(count(markup, /class="bedge is-dim"/g)).toBe(3);
    // Clicking the picked card again lets go of it.
    expect(markup).toMatch(/<a href="#\/competition\/UEFA\/ENGL\/C414\?view=structure" class="bcard is-tie is-picked"[^>]* aria-current="true">/);
    const page = visibleText(markup);
    for (const s of [
      'S3 / G1', 'Eliminator Tie, tie 1', 'Teams arrive from', 'Slot 1: 5th of EFL Championship', 'Teams go to', 'Winner: 3 v 6, slot 2',
      'Settings 1 line', 'num_games', 'Lines in the files 7', 'advancement.txt', '823,5,834,1', '834,1,837,2',
    ]) expect(page).toContain(s);
    // The winner's next tie is a link that picks it.
    expect(markup).toContain('<a href="#/competition/UEFA/ENGL/C414?view=structure&amp;focus=S4/G1">Winner: 3 v 6, slot 2</a>');
  });

  it('a picked stage picks all of its cards', () => {
    const markup = html('UEFA/ENGL/C414', 'S4');
    expect(count(markup, /class="bcard is-tie is-picked"/g)).toBe(2);
    expect(markup).toMatch(/class="bcol-head is-picked"[^>]* aria-current="true"/);
    const page = visibleText(markup);
    for (const s of ['Promotion Playoff Semi-Final', '2 groups · 4 slots', 'Eliminator Tie: 2 lines', 'Promotion Playoff Final: 2 lines', 'match_stagetype', 'KO2LEGS']) expect(page).toContain(s);
  });

  it('Scottish Premiership: zone dots on the tables, a count on a line that stands for six', () => {
    const markup = html('UEFA/SCOT/C50', 'S2/G1');
    expect(count(markup, /class="bdot tone-/g)).toBe(12 + 6 + 6);
    expect(markup).toContain('class="bdot tone-champion"');
    // Stock marks 12th of the first stage as a possible relegation place (`info_slot_releg_poss 12`).
    expect(count(markup, /class="bdot tone-relegation-playoff"/g)).toBe(1);
    expect(count(markup, /class="bedge-count/g)).toBe(2);
    const page = visibleText(markup);
    for (const s of ['×6', 'Championship Group', 'advance_standingskeep', '1308', 'First Stage', 'Table · 12 slots · 3 games a pair']) expect(page).toContain(s);
  });

  it('FA Cup: a draw is dashed, and a round of 32 ties uses small cards', () => {
    const markup = html('UEFA/ENGL/C201');
    expect(count(markup, /class="bcard /g)).toBe(99);
    expect(count(markup, /class="bedge is-drawn"/g)).toBeGreaterThan(80);
    expect(count(markup, / is-mini"/g)).toBeGreaterThanOrEqual(32 + 20 + 16);
    // A solid line is one unit long so the build animation can draw it; a dashed one keeps its real length.
    expect(markup).toMatch(/<path d="[^"]+" pathLength="1" class="bedge"/);
    expect(markup).not.toMatch(/pathLength="1" class="bedge is-drawn"/);
  });

  it('says so when the address picks something that is not there', () => {
    const markup = html('UEFA/ENGL/C414', 'S9/G4');
    expect(visibleText(markup)).toContain('Nothing at "S9/G4" in this competition.');
    expect(markup).not.toContain('class="inspector"');
  });

  it('a plain league and a tournament without stages still make a board', () => {
    expect(text('UEFA/ENGL/C13')).toContain('1 stage · 1 group · 0 lines of advancement');
    expect(count(html('UEFA/ENGL/C13'), /class="bdot tone-/g)).toBe(20);
    const friendly = html('CCAF/C90010');
    expect(visibleText(friendly)).toContain('no stages · 1 group');
    // Its one column is the competition itself, which is not something to pick.
    expect(friendly).toMatch(/<div class="bcol-head"/);
  });
});
