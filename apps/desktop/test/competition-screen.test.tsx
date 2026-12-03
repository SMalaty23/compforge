/** The Competition screen rendered to HTML with the stock data. */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CompetitionScreen } from '../src/ui/Competition.tsx';
import { stockCtx } from './helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const html = (path: string | null, view: 'fan' | 'data' = 'fan'): string => renderToString(<CompetitionScreen ctx={ctx} path={path} view={view} />);
const text = (path: string | null, view: 'fan' | 'data' = 'fan'): string => visibleText(html(path, view));

describe('Competition screen', () => {
  it('Premier League: a table of 20 with zones and the routes of the season', () => {
    const page = text('UEFA/ENGL/C13');
    for (const s of ['England', 'Tier 1', 'Premier League', '20 clubs · 38 matchdays', 'Arsenal', 'Tottenham Hotspur', 'Relegated to EFL Championship', 'Where the season leads', 'Feeds in', 'Fan view', 'Compdata view']) {
      expect(page).toContain(s);
    }
    expect(html('UEFA/ENGL/C13').match(/<tr>/g)).toHaveLength(21);
    expect(page).toContain('One place goes to the UECL');
    // The relegation places carry the relegation colour, and the tooltip names the setting behind it.
    expect(html('UEFA/ENGL/C13')).toMatch(/<span class="pos tone-relegation" title="info_slot_releg">20<\/span>/);
  });

  it('Championship: the play-off places link to the play-off competition', () => {
    const page = html('UEFA/ENGL/C14');
    expect(page).toContain('<a href="#/competition/UEFA/ENGL/C414" class="route tone-text-playoff">Play-off: Eliminator Tie</a>');
    expect(visibleText(page)).toContain('Eliminator Tie: 5th v 8th, 6th v 7th · Promotion Playoff Semi-Final: 3rd, 4th');
    expect(visibleText(page)).toContain('3 relegated from Premier League');
  });

  it('Scotland shows three tables, Mexico a table and its knockout ties', () => {
    const scotland = html('UEFA/SCOT/C50');
    expect(scotland.match(/<table/g)).toHaveLength(3);
    for (const s of ['First Stage', 'Championship Group', 'Bottom Group', '1st of First Stage']) expect(scotland).toContain(s);
    const mexico = text('CCAF/MEXI/C85');
    for (const s of ['Play-In', '8th Seed', 'Apertura Quarter-Finals', 'Loser of Play-In, tie 1', 'Winner: Apertura Semi-Finals', 'Loser: 8th Seed']) expect(mexico).toContain(s);
  });

  it('a super cup names the two clubs last season put in it', () => {
    const shield = text('UEFA/ENGL/C228');
    for (const s of ['Manchester City', '1st of Emirates FA Cup last season', 'Arsenal', '1st of Premier League last season', 'Winner: Champion']) expect(shield).toContain(s);
  });

  it('a small pot lists the clubs the tasks put in it, and says when one is named twice', () => {
    expect(text('UEFA/SPAN/C225')).toContain('4 teams (Real Sociedad, Atlético de Madrid, FC Barcelona, Real Madrid)');
    const germany = text('UEFA/GERM/C207');
    expect(germany).toContain('2 teams (FC Bayern München, VfB Stuttgart)');
    expect(germany).toContain('FC Bayern München are named twice here, so the place goes to VfB Stuttgart, the next club of DFB-Pokal last season.');
    expect(germany).toContain('VfB Stuttgart 2nd of DFB-Pokal last season, in for FC Bayern München');
    // A cup whose pot is read place by place shows who plays whom.
    const scottish = text('UEFA/SCOT/C219');
    expect(scottish).toContain('5th of Scottish Prem as the season starts');
    expect(scottish).not.toContain('of Setup Stage');
    // A big pot is summed up by its count: the FA Cup's first pot holds 24 clubs.
    expect(text('UEFA/ENGL/C201')).toContain('Setup Stage 24 teams');
  });

  it('shows last season\'s standings and calls the objectives what they are', () => {
    const page = text('UEFA/ENGL/C13');
    expect(page).toContain('Last season 1st Arsenal');
    expect(page).toContain('The final standings in initteams.txt.');
    expect(page).toContain('These are targets, not qualification rules.');
    // No initteams rows, no block.
    expect(text('UEFA/ENGL/C14')).not.toContain('Last season 1st');
  });

  it('folds a long cup round until asked', () => {
    const cup = text('UEFA/ENGL/C201');
    expect(cup).toContain('Show all 32 ties');
    expect(cup).not.toContain('Show all 8 ties');
  });

  it('the Compdata view shows real lines with their line numbers', () => {
    const page = html('UEFA/ENGL/C14', 'data');
    for (const s of ['compobj.txt', 'settings.txt', 'standings.txt', 'advancement.txt', 'tasks.txt', '821,3,C14,TrophyName_Abbr15_14,507', '823,5,834,1', '821,start,FillFromLeague,823,14,0,0']) {
      expect(page).toContain(s);
    }
    // compobj.txt line 822 holds id 821 (ids start at 0).
    expect(page).toMatch(/<span class="file-no">822<\/span>821,3,C14/);
    expect(page).not.toContain('<table');
    expect(visibleText(page)).toContain('Show all 40 lines');
  });

  it('says so when the address is not a competition', () => {
    expect(text('UEFA/ENGL/C99999')).toContain('There is no competition at "UEFA/ENGL/C99999".');
    expect(text(null)).toContain('No competition chosen.');
  });
});
