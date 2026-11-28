/**
 * The World screen rendered to HTML with the stock data. No browser is needed: the
 * screen takes the data and a selection and has no effects of its own.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { INTERNATIONAL } from '../src/router.ts';
import { WorldScreen } from '../src/ui/World.tsx';
import { stockCtx } from './helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const html = (selected: string | null): string => renderToString(<WorldScreen ctx={ctx} selected={selected} />);
const text = (selected: string | null): string => visibleText(html(selected));

describe('World screen', () => {
  it('England: tiers, arrows, cups and the continental strip', () => {
    const page = text('UEFA/ENGL');
    for (const name of ['England', 'Premier League', 'EFL Championship', 'EFL League One', 'EFL League Two', 'Barclays WSL']) expect(page).toContain(name);
    expect(page).toContain('5 leagues · 4 cups · 3 play-offs · 106 clubs');
    expect(page).toContain('TIER 1');
    expect(page).toContain('3 relegated');
    expect(page).toContain('2 promoted + play-off winner');
    for (const name of ['Emirates FA Cup', 'Carabao Cup', 'EFL Trophy', 'FA Community Shield', 'UEFA Champions League', 'UEFA Europa League']) expect(page).toContain(name);
    // 20 + 24 + 24 + 24 men's places and 14 in the WSL, one dot each.
    expect(html('UEFA/ENGL').match(/class="dot dot-md tone-/g)).toHaveLength(106);
  });

  it('Spain, Scotland and Mexico', () => {
    const spain = text('UEFA/SPAN');
    for (const name of ['Spain', 'LALIGA EA SPORTS', 'LALIGA HYPERMOTION', 'Copa de España', 'Supercopa', 'Liga F Moeve']) expect(spain).toContain(name);
    const scotland = text('UEFA/SCOT');
    for (const name of ['Scotland', 'Scottish Prem', 'Scottish Cup', 'Then splits: Championship Group, Bottom Group']) expect(scotland).toContain(name);
    const mexico = text('CCAF/MEXI');
    for (const name of ['Mexico', 'Liga BBVA MX AP', 'Liga BBVA MX CL', 'Apertura', 'Clausura', '5 knockout rounds follow']) expect(mexico).toContain(name);
    expect(mexico).toContain('No continental competition in this compdata takes clubs from Mexico.');
  });

  it('only explains the colours that are on screen', () => {
    const mexico = text('CCAF/MEXI');
    expect(mexico).toContain('Knockout rounds');
    expect(mexico).not.toContain('Relegation play-off');
    expect(text('UEFA/ENGL')).toContain('Promotion play-off');
  });

  it('flags nations and confederations that still have to be built', () => {
    const page = html('UEFA/ENGL');
    // CAF has no nations in stock, and the Creation Centre nation has no competitions.
    expect(page).toMatch(/CAF<\/span><span class="side-confed-region">Africa<\/span><span class="side-nation-tag is-flag">build it/);
    expect(page).toMatch(/class="side-nation is-empty"[^>]*><span class="side-nation-name">Creation Centre<\/span><span class="side-nation-tag">build it/);
    expect(text('db:111')).toContain('Egypt is in the database (nation id 111, EG) but not in compdata.');
    expect(text('CAF')).toContain('54 countries of this confederation are in the database.');
  });

  it('keeps countries that are only in the database folded away until one of them is open', () => {
    expect(html('UEFA/ENGL')).not.toContain('>Egypt<');
    expect(html('UEFA/ENGL')).toContain('54 countries');
    expect(html('db:111')).toMatch(/class="side-nation is-selected is-empty"[^>]*><span class="side-nation-name">Egypt</);
  });

  it('draws tier bars only for cups that league tiers enter', () => {
    // England: FA Cup, Carabao Cup and EFL Trophy have bars; the Community Shield is filled from two tables and has none.
    expect(html('UEFA/ENGL').match(/class="cup-bars"/g)).toHaveLength(3);
    expect(html('UEFA/ENGL').match(/class="cup-bar is-on"/g)).toHaveLength(4 + 4 + 2);
  });

  it('opens a league on its Competition screen and a cup or play-off on its bracket', () => {
    const page = html('UEFA/ENGL');
    for (const p of ['UEFA/ENGL/C13', 'UEFA/ENGL/C14', 'UEFA/C223']) expect(page).toContain(`href="#/competition/${p}"`);
    for (const p of ['UEFA/ENGL/C201', 'UEFA/ENGL/C202', 'UEFA/ENGL/C228', 'UEFA/ENGL/C414']) expect(page).toContain(`href="#/bracket/${p}"`);
  });

  it('shows a confederation, the international competitions, and copes with a bad address', () => {
    const uefa = text('UEFA');
    for (const s of ['European FA', 'Europe', '18 nations', 'UEFA Champions League', 'Pre-season tournaments']) expect(uefa).toContain(s);
    expect(text(INTERNATIONAL)).toContain("Men's Int. Cup");
    expect(text('UEFA/NOPE')).toContain('Nothing at "UEFA/NOPE".');
    expect(text(null)).toContain('Pick a country.');
  });
});
