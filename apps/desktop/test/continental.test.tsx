/**
 * The formats of a continental cup in the Builder (KNOCKOUT.md rows 4 and 5, and ENTRY.md
 * §5.2; both Samer's papers): a league phase, two cups that hang together, and a group cup
 * that is entered by any fill rows. What each writes is in the engine's own tests; here it
 * is what a new one starts as, what is built from it, and what the Builder shows.
 */
import { OWN_TABLE, type FillSpec } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { builderView, cupPairView, FORMATS, leaguePhaseView } from '../src/model/builder.ts';
import { entryListView } from '../src/model/entries.ts';
import { entryLeaguesAt, wholeLeagues } from '../src/project/defaults.ts';
import { numbersOf, parseProjectState, partsOf, pathsOf, updateDesign, type Design } from '../src/project/design.ts';
import { BuilderScreen } from '../src/ui/Builder.tsx';
import { stockCtx } from './helpers.ts';
import { built, named, options, workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const SEASON = { firstDay: 230, lastDay: 510 };
type Project = ReturnType<typeof built>;

const builder = (p: Project, openId = 'd1'): string =>
  renderToString(<BuilderScreen ctx={workingCtx(p.working)} state={p.state} working={p.working} openId={openId} home="UEFA/ENGL" onChange={() => {}} />);
const errors = (p: Project): string[] => p.working.issues.filter((i) => i.sev === 'error').map((i) => `${i.code}: ${i.msg}`);
const leagues = (fills: readonly FillSpec[]): number[] => fills.map((f) => ('league' in f ? f.league : -1));
/** The first design of a project, which has to be of that kind. */
function phaseOf(p: Project): Extract<Design, { kind: 'leaguePhase' }>['options'] {
  const design = p.state.designs[0]!;
  if (design.kind !== 'leaguePhase') throw new Error('not a league phase');
  return design.options;
}
function pairOf(p: Project): Extract<Design, { kind: 'cupPair' }>['options'] {
  const design = p.state.designs[0]!;
  if (design.kind !== 'cupPair') throw new Error('not a pair of cups');
  return design.options;
}
function groupsOf(p: Project): Extract<Design, { kind: 'groupsKnockout' }>['options'] {
  const design = p.state.designs[0]!;
  if (design.kind !== 'groupsKnockout') throw new Error('not a group cup');
  return design.options;
}

describe('the leagues a continental cup takes its clubs from', () => {
  it('are a country\'s own by tier, and under a confederation the top league of each of its countries', () => {
    expect(entryLeaguesAt(ctx, 'UEFA/ENGL')).toEqual([{ id: 13, clubs: 20 }, { id: 14, clubs: 24 }, { id: 60, clubs: 24 }, { id: 61, clubs: 24 }]);
    const uefa = entryLeaguesAt(ctx, 'UEFA');
    expect(uefa).toHaveLength(18);
    expect(uefa.slice(0, 4)).toEqual([{ id: 80, clubs: 12 }, { id: 4, clubs: 18 }, { id: 1, clubs: 12 }, { id: 13, clubs: 20 }]);
    expect(entryLeaguesAt(ctx, 'CNBL')).toEqual([{ id: 353, clubs: 30 }]);
    expect(entryLeaguesAt(ctx, '')).toHaveLength(26);
    // No country of Africa is in the game yet.
    expect(entryLeaguesAt(ctx, 'CAF')).toEqual([]);
  });

  it('whole, in order, until the pot is full', () => {
    const uefa = entryLeaguesAt(ctx, 'UEFA');
    expect(wholeLeagues(uefa, 36)).toEqual({ fill: [{ league: 80 }, { league: 4 }, { league: 1 }], used: 3 });
    expect(wholeLeagues(uefa, 12)).toEqual({ fill: [{ league: 80 }], used: 1 });
    expect(wholeLeagues([], 36)).toEqual({ fill: [], used: 0 });
  });
});

describe('a league phase, then knockout', () => {
  const phase = built([['leaguePhase', 'UEFA', named('Big Cup')]]);

  it('is one of the formats, and starts at the Champions League\'s size with whole leagues', () => {
    expect(FORMATS.map((f) => f.label)).toContain('League phase, then knockout');
    expect(phaseOf(phase)).toEqual({ assetId: 9002, clubs: 36, games: 8, fill: [{ league: 80 }, { league: 4 }, { league: 1 }], season: SEASON });
    expect(phase.working.designs[0]).toEqual({ id: 'd1', path: 'UEFA/C9002', paths: ['UEFA/C9002'], error: null });
    expect(errors(phase)).toEqual([]);
    expect(leagues(phaseOf(built([['leaguePhase', 'UEFA/ENGL']])).fill)).toEqual([13, 14]);
  });

  it('comes in the three sizes stock has, each a copy of one competition, and in no other', () => {
    const view = leaguePhaseView(ctx, { clubs: 36, games: 8 });
    expect(view.sizes).toEqual([
      { value: '36x8', label: '36 clubs, 8 games each: as UEFA Champions League' },
      { value: '36x6', label: '36 clubs, 6 games each: as UECL' },
      { value: '18x6', label: '18 clubs, 6 games each: as UWCL' },
    ]);
    expect(view).toMatchObject({ size: '36x8', potSort: 'UEFACOEF', original: { name: 'UEFA Champions League', path: 'UEFA/C223' } });
    expect(view.potSorts).toEqual([{ value: 'UEFACOEF', label: 'UEFA coefficient' }, { value: 'TEAMRATING', label: 'Team rating' }]);
    expect(view.lines).toEqual([
      'One table of 36. Each club plays 8 games against opponents the game picks itself; how it picks them is known for the sizes stock has and no other, so there is no other size.',
      'Places 1 to 8 wait in the round of 16. Places 9 to 24 play a knockout play-off over two legs for the other 8 places. Places 25 to 36 are out.',
      'Then a round of 16, quarter-finals, semi-finals over two legs and a final.',
    ]);
    expect(leaguePhaseView(ctx, { clubs: 36, games: 6 })).toMatchObject({ size: '36x6', potSort: 'UEFACOEF', original: { name: 'UECL', path: 'UEFA/C226' } });
    // The women's Champions League: half the size, its pot ranked by team rating, and the top four wait in the quarter-finals.
    const small = leaguePhaseView(ctx, { clubs: 18, games: 6 });
    expect(small).toMatchObject({ size: '18x6', potSort: 'TEAMRATING', original: { name: 'UWCL', path: 'UEFA/C227' } });
    expect(small.lines[1]).toBe('Places 1 to 4 wait in the quarter-finals. Places 5 to 12 play a knockout play-off over two legs for the other 4 places. Places 13 to 18 are out.');
    expect(built([['leaguePhase', 'UEFA', options({ clubs: 18, games: 6 })]]).working.designs[0]).toMatchObject({ path: 'UEFA/C9002', error: null });

    // Any other size is refused, in the paper's words: pick the nearest stock format.
    const odd = built([['leaguePhase', 'UEFA', options({ clubs: 20, games: 8 })]]);
    expect(odd.working.designs[0]).toEqual({
      id: 'd1', path: null, paths: [],
      error: 'stock has a league phase of 36 clubs with 8 games each, 36 clubs with 6 games each and 18 clubs with 6 games each, not of 20 clubs with 8. KNOCKOUT.md: pick the nearest stock format',
    });
    expect(leaguePhaseView(ctx, { clubs: 20, games: 8 }).lines).toEqual(['Stock has a league phase in three sizes and no other: pick one of them.']);
  });

  it('shows who enters row by row, the pot as a meter, and what it is copied from', () => {
    const html = builder(phase);
    const page = visibleText(html);
    expect(page).toContain('Big Cup New · European FA · League phase, then knockout');
    for (const text of [
      'Size 36 clubs, 8 games each: as UEFA Champions League 36 clubs, 6 games each: as UECL 18 clubs, 6 games each: as UWCL',
      "The sizes the game's own competitions have, and no other. Each is a copy of one of them.",
      'Who enters: 36 of 36 places',
      'Whole league Every club of Ö. Bundesliga',
      'Whole league Every club of 1A Pro League',
      'Whole league Every club of 3F Superliga',
      '6 more clubs had no place left: the pot was full.',
      'The pot is ranked by UEFA coefficient Team rating',
      'Copied from UEFA Champions League',
      'Writes on export: +59 compobj +143 settings +162 standings +126 advancement +17 schedule +4 tasks +1 initteams +9 objectives +1 compids',
    ]) expect(page).toContain(text);
    expect(html).toContain('aria-label="36 of 36 places have a club as the files stand"');
    expect(html).toContain('<a href="#/bracket/UEFA/C223">UEFA Champions League</a>');
    // The clubs are the top of each league's table as the season starts.
    for (const name of ['LASK', 'RSC Anderlecht', 'F.C. København']) expect(page).toContain(name);
    // A league phase has no group stage to meet again after, so it is not played 200 times.
    expect(page).not.toContain('200 times');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('marks a row the pot has no room for as a fallback', () => {
    const more = built([['leaguePhase', 'UEFA', options({ fill: [{ league: 80 }, { league: 4 }, { league: 1 }, { league: 13 }] })]]);
    expect(errors(more)).toEqual([]);
    const list = entryListView(more.ctx, 'UEFA/C9002/S1/G1', phaseOf(more).fill);
    expect(list.rows.map((r) => [r.clubs.length, r.over, r.fallback])).toEqual([[12, 0, false], [18, 0, false], [6, 6, false], [0, 20, true]]);
    expect(visibleText(builder(more))).toContain('Whole league Every club of Premier League ↑ ↓ × Fallback: used only if earlier rows come up short.');
  });

  it('is held by the validator while its pot is not full', () => {
    // South America has one league in the game: 30 clubs for 36 places.
    const short = built([['leaguePhase', 'CNBL']]);
    expect(phaseOf(short).fill).toEqual([{ league: 353 }]);
    expect(errors(short)).toEqual(['entry.empty: C9002/S1/G1 has 36 places and its fill tasks bring 30 clubs: 6 places have nobody when the season starts']);
    expect(visibleText(builder(short))).toContain('Who enters: 30 of 36 places');
    // Africa has none: the list starts empty and says so.
    const none = built([['leaguePhase', 'CAF']]);
    expect(phaseOf(none).fill).toEqual([]);
    expect(none.working.designs[0]).toMatchObject({ path: 'CAF/C9002', error: null });
    expect(errors(none)).toEqual(['entry.empty: C9002/S1/G1 has 36 places and no fill task: nobody comes into it when the season starts']);
    expect(visibleText(builder(none))).toContain('Nobody enters yet. Add a way in below.');
  });

  it('is saved and read back as it was, and dropped when its list of ways in is not a list', () => {
    expect(parseProjectState(JSON.parse(JSON.stringify(phase.state)))).toEqual(phase.state);
    const broken = { ...phase.state.designs[0]!, options: { ...phase.state.designs[0]!.options, fill: 'everyone' } };
    expect(parseProjectState({ version: 1, designs: [broken] }).designs).toEqual([]);
  });

  it('follows a competition of the project it reads the table of', () => {
    // A cup in Scotland, and a league phase that takes its holder and that cup's winner.
    const both = built([
      ['cup', 'UEFA/SCOT', named('Thistle Cup')],
      ['leaguePhase', 'UEFA', options({ fill: [{ comp: OWN_TABLE, places: 1 }, { comp: 'UEFA/SCOT/C9002', places: 1 }, { league: 80 }, { league: 4 }, { league: 1 }] })],
    ]);
    expect(both.working.designs.map((d) => [d.path, d.error])).toEqual([['UEFA/SCOT/C9002', null], ['UEFA/C9003', null]]);
    expect(errors(both)).toEqual([]);
    const moved = updateDesign(both.state, 'd1', (d) => ({ ...d, options: { ...d.options, assetId: 9050 } }) as Design);
    const fill = (moved.designs[1] as Extract<Design, { kind: 'leaguePhase' }>).options.fill;
    // The cup's new path is followed; the holder's own table is no path and stays.
    expect(fill.slice(0, 2)).toEqual([{ comp: OWN_TABLE, places: 1 }, { comp: 'UEFA/SCOT/C9050', places: 1 }]);
    expect(moved.designs[1]!.parent).toBe('UEFA');
  });
});

describe('two cups that hang together', () => {
  const pair = built([['cupPair', 'UEFA/ENGL', named('Upper Cup')]]);
  const design = pair.state.designs[0]!;

  it('are one design that makes two competitions, each with a number and a name of its own', () => {
    expect(FORMATS.map((f) => f.label)).toContain('Two cups that hang together');
    expect(pairOf(pair)).toEqual({
      assetId: 9002, lowerId: 9003, lowerName: 'New lower cup', upperFill: [{ league: 13 }, { league: 14 }], lowerFill: [{ league: 60 }, { league: 61 }], season: SEASON,
    });
    expect(partsOf(design)).toEqual([
      { label: 'Upper cup', number: 9002, nameKey: 'TrophyName_Abbr15_9002', name: 'Upper Cup' },
      { label: 'Lower cup', number: 9003, nameKey: 'TrophyName_Abbr15_9003', name: 'New lower cup' },
    ]);
    expect(pathsOf(design)).toEqual(['UEFA/ENGL/C9002', 'UEFA/ENGL/C9003']);
    expect(numbersOf(design)).toEqual([9002, 9003]);
    expect(pair.working.designs[0]).toEqual({ id: 'd1', path: 'UEFA/ENGL/C9002', paths: ['UEFA/ENGL/C9002', 'UEFA/ENGL/C9003'], error: null });
    expect(errors(pair)).toEqual([]);
    // The next design takes the number after both.
    expect(built([['cupPair', 'UEFA'], ['cup', 'UEFA/SCOT']]).state.designs[1]!.options).toMatchObject({ assetId: 9004 });
  });

  it('start from different leagues: a club plays in one of the two', () => {
    const uefa = pairOf(built([['cupPair', 'UEFA']]));
    expect(leagues(uefa.upperFill)).toEqual([80, 4, 1]);
    expect(leagues(uefa.lowerFill)).toEqual([13, 16]);
  });

  it('are wired as stock wires its two: the lower cup waits for the upper one', () => {
    const model = pair.working.model;
    const upper = model.nodeList.find((n) => n.short === 'C9002')!;
    const lower = model.nodeList.find((n) => n.short === 'C9003')!;
    expect(model.rows.settings.filter((r) => r[1] === 'advance_teamcompdependency' && r[0] === String(lower.id))).toEqual([[String(lower.id), 'advance_teamcompdependency', String(upper.id)]]);
    expect(model.rows.settings.some((r) => r[1] === 'advance_teamcompdependency' && r[0] === String(upper.id))).toBe(false);
    const view = cupPairView(ctx);
    expect(view).toMatchObject({ places: 32, upper: { name: 'Libertadores', path: 'CNBL/C1003' }, lower: { name: 'Sudamericana', path: 'CNBL/C1014' } });
    expect(view.lines).toEqual([
      'Each cup: 8 groups of 4, each pair twice.',
      'The upper cup: winners and runners-up into two pots, and a round of 16 drawn between them with two clubs of one group kept apart. Then quarter-finals, semi-finals and a final.',
      'The 8 third-placed clubs of the upper cup drop into the lower cup, where they play the runners-up of its groups in a play-off; the winners are drawn against its group winners.',
      'Stock has this once and in this size only, so nothing can be resized.',
    ]);
  });

  it('need two asset ids', () => {
    const same = built([['cupPair', 'UEFA/ENGL', options({ lowerId: 9002 })]]);
    expect(same.working.designs[0]).toEqual({ id: 'd1', path: null, paths: [], error: 'the two cups need an asset id each' });
  });

  it('show both cups: a list of ways in each, links to each, and each played 200 times', () => {
    const html = builder(pair);
    const page = visibleText(html);
    expect(page).toContain('Upper Cup New · European FA › England · Two cups that hang together');
    expect(page).toContain('Upper cup Tables Structure Bracket Compdata Lower cup Tables Structure Bracket Compdata');
    for (const href of ['#/competition/UEFA/ENGL/C9002', '#/bracket/UEFA/ENGL/C9002', '#/competition/UEFA/ENGL/C9003', '#/bracket/UEFA/ENGL/C9003']) expect(html).toContain(`href="${href}"`);
    for (const text of [
      'Play the Upper cup 200 times', 'Play the Lower cup 200 times',
      'Name of the upper cup', 'Who enters the upper cup: 32 of 32 places', 'The lower cup Name Asset id Who enters the lower cup: 32 of 32 places',
      'Whole league Every club of Premier League', 'Whole league Every club of EFL Championship', '12 more clubs had no place left: the pot was full.',
      'Whole league Every club of EFL League One', 'Whole league Every club of EFL League Two', '16 more clubs had no place left: the pot was full.',
      'A club that is in the upper cup does not come into the lower one: the lower cup waits for it (advance_teamcompdependency).',
      'The board shows the upper cup. Copied from Libertadores and Sudamericana',
      'Writes on export: +91 compobj +184 settings +286 standings +222 advancement +28 schedule +6 tasks +2 initteams +32 objectives +2 compids',
      'Warning C9002: TrophyName_Abbr15_9002 is not in the language database.', 'Warning C9003: TrophyName_Abbr15_9003 is not in the language database.',
    ]) expect(page).toContain(text);
    expect(html).toContain('value="New lower cup"');
    expect(html).toContain('<a href="#/bracket/CNBL/C1003">Libertadores</a>');
    expect(html).toContain('<a href="#/bracket/CNBL/C1014">Sudamericana</a>');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
    // Both are competitions of the working model, under their own names.
    const vm = builderView(pair.ctx, pair.state, pair.working, 'd1');
    expect(vm.open!.parts.map((p) => p.label)).toEqual(['Upper cup', 'Lower cup']);
  });

  it('are held while a pot is not full, and are dropped when a list of ways in is not a list', () => {
    const none = built([['cupPair', 'CAF']]);
    expect(none.working.designs[0]).toMatchObject({ paths: ['CAF/C9002', 'CAF/C9003'], error: null });
    expect(errors(none)).toEqual([
      'entry.empty: C9002/S1/G1 has 32 places and no fill task: nobody comes into it when the season starts',
      'entry.empty: C9003/S1/G1 has 32 places and no fill task: nobody comes into it when the season starts',
    ]);
    expect(parseProjectState(JSON.parse(JSON.stringify(pair.state)))).toEqual(pair.state);
    for (const list of ['upperFill', 'lowerFill']) {
      const broken = { ...design, options: { ...design.options, [list]: null } };
      expect(parseProjectState({ version: 1, designs: [broken] }).designs, list).toEqual([]);
    }
  });

  it('follow a competition of the project that one of them reads', () => {
    const both = built([
      ['cup', 'UEFA/SCOT', named('Thistle Cup')],
      ['cupPair', 'UEFA', options({ lowerFill: [{ comp: 'UEFA/SCOT/C9002', places: 2 }, { league: 13 }, { league: 16 }] })],
    ]);
    const moved = updateDesign(both.state, 'd1', (d) => ({ ...d, options: { ...d.options, assetId: 9050 } }) as Design);
    expect((moved.designs[1] as Extract<Design, { kind: 'cupPair' }>).options.lowerFill[0]).toEqual({ comp: 'UEFA/SCOT/C9050', places: 2 });
  });
});

describe('a group cup that is entered by any rows (ENTRY.md §5.2)', () => {
  it('starts with whole leagues where no league is at home, and with one league in a country', () => {
    const uefa = built([['groupsKnockout', 'UEFA', named('Group Cup')]]);
    expect(groupsOf(uefa)).toEqual({ assetId: 9002, enter: [], fill: [{ league: 80 }, { league: 4 }], groups: 4, groupSize: 4, games: 1, season: SEASON });
    expect(uefa.working.designs[0]).toMatchObject({ path: 'UEFA/C9002', error: null });
    expect(errors(uefa)).toEqual([]);
    // In a country it is as it was: one league, dealt into groups.
    const england = groupsOf(built([['groupsKnockout', 'UEFA/ENGL']]));
    expect(england).toEqual({ assetId: 9002, enter: [{ league: 13, clubs: 20 }], groups: 4, groupSize: 5, games: 1, season: SEASON });
    expect(england.fill).toBeUndefined();
    // Nothing to start from in Africa: the validator holds it until somebody enters.
    const caf = built([['groupsKnockout', 'CAF']]);
    expect(groupsOf(caf).fill).toEqual([]);
    expect(errors(caf)).toEqual(['entry.empty: C9002/S1/G1 has 16 places and no fill task: nobody comes into it when the season starts']);
  });

  it('shows the rows with their clubs, and the way back to whole leagues', () => {
    const afc: FillSpec[] = [
      { league: 2012, top: 4, cap: 4 }, { league: 350, top: 4, cap: 4 }, { league: 83, top: 4, cap: 4 }, { league: 351, top: 2, cap: 2 },
      { comp: 'AFC/INDI/C2149', places: 1 }, { comp: 'AFC/INDI/C2149', places: 2 },
    ];
    const cup = built([['groupsKnockout', 'AFC', named('Asia Cup', { fill: afc, through: 'draw' })]]);
    expect(errors(cup)).toEqual([]);
    const page = visibleText(builder(cup));
    for (const text of [
      'Who enters: 16 of 16 places',
      'Top N of league, cap per nation The next 4 of ROSHN Saudi League, at most 4 of its country',
      'Read as ENTRY.md has it. No test in the game has shown it.',
      'From another competition (top N) The first 2 of MG ISL last season',
      '1 more club had no place left: the pot was full.',
      'The pot has a place for every place of the groups (4 × 4). Back to whole leagues only',
      'Copied from Asia Contl Cup',
    ]) expect(page).toContain(text);
    for (const name of ['Al Nassr', 'Al Hilal', 'Jamshedpur FC', 'Sporting Club Delhi']) expect(page).toContain(name);
    // The old form, one league and its clubs, is not shown beside the rows.
    expect(page).not.toContain('+ another league');
  });

  it('offers the other ways in from the plain form', () => {
    const plain = built([['groupsKnockout', 'UEFA/ENGL', named('Shire Cup')]]);
    const page = visibleText(builder(plain));
    expect(page).toContain('+ another league');
    expect(page).toContain('Other ways in : named teams, the first clubs of another competition, a league with a cap for its country.');
    expect(page).not.toContain('+ add a way in');
  });

  it('is saved and read back, dropped when its rows are not a list, and follows what it reads', () => {
    const both = built([
      ['cup', 'UEFA/SCOT', named('Thistle Cup')],
      ['groupsKnockout', 'UEFA', options({ fill: [{ comp: 'UEFA/SCOT/C9002', places: 2 }, { league: 80 }, { league: 4 }] })],
    ]);
    expect(errors(both)).toEqual([]);
    expect(parseProjectState(JSON.parse(JSON.stringify(both.state)))).toEqual(both.state);
    const broken = { ...both.state.designs[1]!, options: { ...both.state.designs[1]!.options, fill: 'everyone' } };
    expect(parseProjectState({ version: 1, designs: [both.state.designs[0], broken] }).designs.map((d) => d.id)).toEqual(['d1']);
    const moved = updateDesign(both.state, 'd1', (d) => ({ ...d, options: { ...d.options, assetId: 9050 } }) as Design);
    expect((moved.designs[1] as Extract<Design, { kind: 'groupsKnockout' }>).options.fill![0]).toEqual({ comp: 'UEFA/SCOT/C9050', places: 2 });
  });
});
