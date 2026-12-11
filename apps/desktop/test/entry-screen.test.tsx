/**
 * Who enters, on screen (ENTRY.md §5.2 and §5.3, Samer's paper): the list of ways in with the
 * clubs each brings, the form of every way in, the team picker, and the entry blocks of a
 * board. What a row is and who it brings is tested in entries.test.ts and teams.test.ts.
 */
import { OWN_TABLE, type BlocksOptions, type FillSpec } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { blocksFlow } from '../src/model/blocks-flow.ts';
import { builderView } from '../src/model/builder.ts';
import { boardEntries, copiedFill, entryListView, type EntryRowVM } from '../src/model/entries.ts';
import { teamInfo } from '../src/model/teams.ts';
import { EMPTY_PROJECT } from '../src/project/design.ts';
import { buildWorking } from '../src/project/working.ts';
import { PickedInspector } from '../src/ui/BlocksEditor.tsx';
import { EntryList, EntryOutcomeView, FillForm, kindLabel } from '../src/ui/EntryList.tsx';
import type { Picked } from '../src/ui/FlowBoard.tsx';
import { teamAbout, TeamPicker } from '../src/ui/TeamPicker.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, options } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const base = stockWorkspace();
const leagues = builderView(ctx, EMPTY_PROJECT, buildWorking(base, EMPTY_PROJECT), null).leagues;
const SUPERCOPA = 'UEFA/SPAN/C225/S1/G1';
const never = (): void => {};

describe('the team picker', () => {
  const picker = (teams: number[]): string => renderToString(<TeamPicker ctx={ctx} teams={teams} leagues={leagues} onChange={never} />);

  it('lists the teams in the order they take their places, each with where it plays, its nation and its rating', () => {
    const html = picker([1, 9]);
    const page = visibleText(html);
    expect(page).toContain('Teams, in the order they take their places');
    expect(page).toContain('1 Arsenal Premier League · England · 84');
    expect(page).toContain('2 Liverpool Premier League · England · 83');
    // The order can be changed and a team taken out: the first cannot go earlier, the last not later.
    expect(html).toMatch(/<button type="button" class="bstep" aria-label="Arsenal: earlier" title="Earlier" disabled="">/);
    expect(html).toMatch(/<button type="button" class="bstep" aria-label="Arsenal: later" title="Later">/);
    expect(html).toMatch(/<button type="button" class="bstep" aria-label="Liverpool: later" title="Later" disabled="">/);
    expect(html).toContain('aria-label="Take Liverpool out"');
    expect(html).toContain('title="Team 9"');
  });

  it('offers a search with a filter, a list to paste, and a league to take as a list', () => {
    const html = picker([]);
    const page = visibleText(html);
    expect(page).toContain('None yet.');
    expect(html).toContain('placeholder="Find a team: name, id, nation or league"');
    expect([...html.matchAll(/<option value="(all|clubs|national|women)"[^>]*>([^<]+)</g)].map((m) => m[2])).toEqual(['Every team', 'Clubs', 'National teams', 'Women&#x27;s teams', 'All national teams']);
    expect(page).toContain('Paste a list');
    expect(html).toContain('placeholder="Names or team ids, one per line"');
    // Nothing is read while nothing is pasted.
    expect(html).toMatch(/<button type="button" class="badd" disabled="">Read the list<\/button>/);
    expect(page).toContain('Seed from a league: its clubs as a list to change');
    expect(html).toMatch(/<select aria-label="Seed from a league"><option value="" selected="">Pick a league<\/option>/);
    expect(html).toContain(`<option value="13">${leagues.find((l) => l.value === 13)!.label}</option>`);
    // No result is shown before something is typed.
    expect(html).not.toContain('tpick-found');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('says where a team plays in one line', () => {
    expect(teamAbout(teamInfo(ctx, 1))).toBe('Premier League · England · 84');
    expect(teamAbout(teamInfo(ctx, 111130))).toMatch(/^Men's National · Egypt · \d+$/);
    expect(teamAbout(null)).toBe('');
  });
});

describe('what a way in brings', () => {
  const row = (change: Partial<EntryRowVM>): EntryRowVM => ({
    kind: 'table', label: 'From another competition (top N)', action: 'FillFromCompTable', words: '', asked: 2, state: 'applied', reading: 'confirmed',
    clubs: [], passed: [], over: 0, fallback: false, why: null, cloneOnly: false, ...change,
  });
  const say = (change: Partial<EntryRowVM>): string => visibleText(renderToString(<EntryOutcomeView row={row(change)} />));
  const arsenal = { id: 1, name: 'Arsenal', code: 'ARS', color: null, color2: null };

  it('its clubs with their places, the first eight of them', () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ ...arsenal, id: i + 1, name: `Club ${i + 1}`, place: i + 1 }));
    const html = renderToString(<EntryOutcomeView row={row({ clubs: many })} />);
    expect(html).toContain('aria-label="The clubs it brings as the files stand"');
    expect(html).toContain('title="Place 8 of the pot · team 8"');
    expect(visibleText(html)).toContain('Club 8');
    expect(visibleText(html)).not.toContain('Club 9');
    expect(visibleText(html)).toContain('and 3 more');
  });

  it('what it left over, whom it passed over, and when it is only a fallback', () => {
    expect(say({ clubs: [{ ...arsenal, place: 1 }], over: 6 })).toContain('6 more clubs had no place left: the pot was full.');
    expect(say({ over: 1 })).toContain('1 more club had no place left: the pot was full.');
    expect(say({ passed: [{ club: arsenal, why: 'is in already' }, { club: { ...arsenal, name: 'Chelsea' }, why: 'its country has its share' }] }))
      .toContain('Passed over: Arsenal (is in already), Chelsea (its country has its share).');
    // The paper's words for a row that found the pot full.
    const fallback = say({ fallback: true, over: 4 });
    expect(fallback).toContain('Fallback: used only if earlier rows come up short.');
    expect(fallback).not.toContain('had no place left');
  });

  it('what the engine could not read, and what is only the paper\'s reading', () => {
    expect(say({ state: 'unknown', why: 'Which of that nation\'s clubs come is not known.' })).toContain('Which of that nation\'s clubs come is not known. Its competition is left out of the dry run.');
    expect(say({ state: 'unknown' })).toContain('The engine has no reading for this row. Its competition is left out of the dry run.');
    expect(say({ state: 'unreached' })).toContain('Not read: a row before it stops this competition.');
    expect(say({ state: 'bad' })).toContain('This row cannot be applied as it is: the validator says why.');
    expect(say({ reading: 'paper' })).toContain('Read as ENTRY.md has it. No test in the game has shown it.');
    expect(say({ reading: 'confirmed' })).not.toContain('ENTRY.md');
    expect(say({ state: null, reading: 'paper' })).not.toContain('ENTRY.md');
    // Which of a nation's clubs come first is in no file: the dry run's own pick, said as that (Samer, 5 Dec 2026).
    const own = "The nation has more clubs than the row takes, and no file says which come first. These are the dry run's own pick: the clubs of the competition's own list, then the other lists', in the order of the file.";
    expect(say({ kind: 'nation', reading: 'own' })).toContain(own);
    expect(say({ kind: 'nation', reading: 'own' })).not.toContain('ENTRY.md');
    expect(say({ kind: 'nation', reading: 'confirmed' })).not.toContain('own pick');
    expect(say({ kind: 'nation', state: null, reading: 'own' })).not.toContain('own pick');
  });
});

describe('the form of a way in', () => {
  const form = (fill: FillSpec, self: string | null = null): string => renderToString(<FillForm ctx={ctx} fill={fill} leagues={leagues} self={self} onChange={never} />);

  it('a whole league: the league, and how many clubs it has', () => {
    const html = form({ league: 13 });
    expect(html).toMatch(/<option value="13" selected="">/);
    expect(visibleText(html)).toContain('League');
    expect(visibleText(html)).toContain('20 clubs in the database. They come in the order of the table as the season starts; a pot with fewer places takes the top.');
  });

  it('named teams: the picker, and the place they start from', () => {
    const page = visibleText(form({ teams: [1, 9], firstSlot: 3 }));
    expect(page).toContain('Teams, in the order they take their places');
    expect(page).toContain('Into the places from');
    expect(page).toContain('Named teams take the places you give them (FillWithTeam names the place). Every other row fills the places that are left, in order.');
    expect(form({ teams: [1, 9], firstSlot: 3 })).toMatch(/<input type="number" min="1" value="3"\/>/);
    expect(form({ teams: [] })).toMatch(/<input type="number" min="1" value="1"\/>/);
  });

  it('a final table: which one, how many of its clubs, and whether it keeps that many', () => {
    const cup = form({ comp: 'UEFA/ENGL/C201', places: 2 });
    expect(cup).toMatch(/<option value="\." ?>Its own table: the holder<\/option>/);
    expect(cup).toMatch(/<option value="UEFA\/ENGL\/C201" selected="">Emirates FA Cup · keeps 2 places<\/option>/);
    expect(visibleText(cup)).toContain('It keeps 2 places for next season.');
    expect(visibleText(cup)).toContain('Clubs, from the top');
    expect(visibleText(cup)).not.toContain('Fallback league');
    expect(visibleText(form({ comp: 'UEFA/ENGL/C201', places: 3 }))).toContain('It keeps 2 places: 3 clubs cannot be read from it.');
    expect(visibleText(form({ comp: OWN_TABLE, places: 1 }))).toContain("The holder comes back: the competition reads last season's table of its own.");
    // The competition that is being filled is the holder's line, not one of the others.
    expect(form({ comp: OWN_TABLE, places: 1 }, 'UEFA/ENGL/C201')).not.toContain('value="UEFA/ENGL/C201"');
    // A table that is not there stays on show, and is not silently another one.
    expect(form({ comp: 'UEFA/ENGL/C999', places: 1 })).toContain('<option value="UEFA/ENGL/C999" selected="">UEFA/ENGL/C999 (not found)</option>');
    expect(form({ comp: '', places: 1 })).toContain('<option value="" selected="">Pick one</option>');
  });

  it('a cup winner with a league behind it: the league, and what it is for', () => {
    const page = visibleText(form({ comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 }));
    expect(page).toContain('Fallback league');
    // CONFIRMED, Samer, 5 Dec 2026: the league's next club, not the cup's runner-up.
    expect(page).toContain('For a club that is in already: the best-placed club of this league that is not in comes.');
    expect(page).not.toContain("the cup's next club");
    expect(form({ comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 })).toMatch(/<option value="53" selected="">/);
    // Its own league needs no league named.
    expect(visibleText(form({ comp: 'CNBL/C1014', places: 1, backupOwnLeague: true }))).not.toContain('Fallback league');
  });

  it('a league with a cap, and the clubs of a nation', () => {
    const capped = visibleText(form({ league: 350, top: 4, cap: 2 }));
    for (const label of ['League', 'Clubs, the next of its table', 'Most of its country']) expect(capped).toContain(label);
    const nation = form({ nation: 111, clubs: 2 });
    expect(nation).toContain('<option value="111" selected="">Egypt</option>');
    expect(visibleText(nation)).toContain('Nation');
    expect(visibleText(nation)).toContain('Clubs');
  });

  it('a coefficient row: left as it was copied, unless asked', () => {
    for (const fill of [{ coefficientRank: 1, clubs: 4, cap: 4 }, { seasonCoefficientRank: 2, clubs: 1 }] satisfies FillSpec[]) {
      const html = form(fill);
      expect(visibleText(html)).toContain('Copied with its competition and left as it is: no file says which rank a country holds, so nothing can be shown for it. Edit anyway');
      expect(html).not.toContain('<input');
    }
  });

  it('is named by its kind', () => {
    expect(kindLabel({ league: 13 })).toBe('Whole league');
    expect(kindLabel({ comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 })).toBe('Cup winner, fallback league');
    expect(kindLabel({ teams: [] })).toBe('Pick teams');
  });
});

describe('the list of ways in', () => {
  const list = (pot: string | null, fills: readonly FillSpec[], places = 4): string =>
    renderToString(<EntryList ctx={ctx} legend="Who enters" pot={pot} places={places} fills={fills} leagues={leagues} own={['UEFA/SPAN/C225']} onChange={never} />);
  const supercopa = copiedFill(ctx, SUPERCOPA)!;

  it('shows every row with its clubs, a meter of the pot, and handles for the order', () => {
    const html = list(SUPERCOPA, supercopa);
    const page = visibleText(html);
    expect(page).toContain('Who enters: 4 of 4 places');
    expect(html).toContain('<div class="entry-meter is-full" role="img" aria-label="4 of 4 places have a club as the files stand"><i style="width:100%"></i></div>');
    expect(page).toContain('Cup winner, fallback league The first 2 of Copa de España last season. For a club that is in already: the next of LALIGA EA SPORTS');
    expect(page).toContain('From another competition (top N) The first 2 of LALIGA EA SPORTS last season');
    for (const name of ['Real Sociedad', 'Atlético de Madrid', 'FC Barcelona', 'Real Madrid']) expect(page).toContain(name);
    // The task a row writes is on the row.
    expect(html).toContain('title="FillFromCompTableBackupLeague: click to change it"');
    // Earlier, later, out: the first row cannot go earlier, the last not later.
    expect([...html.matchAll(/aria-label="(Earlier|Later)" title="(?:Earlier|Later)"( disabled="")?/g)].map((m) => `${m[1]}${m[2] ? ' off' : ''}`)).toEqual(['Earlier off', 'Later', 'Earlier', 'Later off']);
    expect(html.match(/aria-label="Take this way in out"/g)).toHaveLength(2);
    expect(page).toContain('The order matters: each row takes the next free places, and a club that is in already does not come again. Copying takes the place of every row here.');
    // No row is open to start with.
    expect(html).not.toContain('entry-form');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
  });

  it('offers the ways in that can be added by hand, and the rows of a stock competition to copy', () => {
    const html = list(SUPERCOPA, supercopa);
    const added = html.slice(html.indexOf('aria-label="Add a way in"'), html.indexOf('aria-label="Copy the rows of a competition"'));
    expect([...added.matchAll(/<option value="([a-zA-Z]+)" title="[^"]*">/g)].map((m) => m[1])).toEqual([
      'league', 'leagueInOrder', 'teams', 'table', 'tableBackupLeague', 'tableBackupOwnLeague', 'leagueCapped', 'nation',
    ]);
    expect(added).toContain('+ add a way in');
    // The coefficient rows are not on it: they come with a copy.
    expect(added).not.toContain('UEFA coefficient allocation');
    const copy = html.slice(html.indexOf('aria-label="Copy the rows of a competition"'));
    expect(copy).toContain('Copy the rows of...');
    expect(copy).toContain('<option value="AFC/C3005/S1/G1">Asia Contl Cup · S1 (6 rows, 16 places)</option>');
    // Its own rows are not offered to itself.
    expect(copy).not.toContain('value="UEFA/SPAN/C225/S1/G1"');
  });

  it('shows nobody while the list is not the one the competition was built from', () => {
    // A row more than the model has: LaLiga's top two a second time.
    const fills: FillSpec[] = [...supercopa, { comp: 'UEFA/SPAN/C53', places: 2 }];
    const vm = entryListView(ctx, SUPERCOPA, fills);
    // The model has two rows for this pot and the list three, so nobody is shown: said, not guessed.
    expect(vm.live).toBe(false);
    const page = visibleText(list(SUPERCOPA, fills));
    expect(page).toContain('Who enters: a pot of 4');
    expect(page).toContain('The clubs are shown once it is built.');
    expect(page).not.toContain('Real Sociedad');
  });

  it('says so while nobody enters, and while the competition is not built', () => {
    const empty = visibleText(list(null, [], 16));
    expect(empty).toContain('Who enters: a pot of 16');
    expect(empty).toContain('Nobody enters yet. Add a way in below.');
    expect(empty).not.toContain('The clubs are shown once it is built.');
    const unbuilt = list(null, supercopa);
    expect(visibleText(unbuilt)).toContain('The clubs are shown once it is built.');
    expect(unbuilt).not.toContain('entry-meter');
  });
});

describe('the entry blocks of a board', () => {
  const board = {
    blocks: [
      { id: 'b1', type: 'pot', clubs: 8, drawn: false },
      { id: 'b2', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' },
      { id: 'b3', type: 'entryClubs', teams: [1, 9] },
      { id: 'b4', type: 'entryRule', fill: { comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 } },
      { id: 'b5', type: 'entryRule', fill: { comp: 'UEFA/SPAN/C53', places: 2 } },
      { id: 'b6', type: 'entryRule', fill: { league: 350, top: 2, cap: 2 } },
      { id: 'b7', type: 'entryRule', fill: { league: 350, top: 2, cap: 6 }, spare: true },
    ],
    wires: [
      { id: 'w1', from: 'b1', to: 'b2', first: 1, count: 8 },
      { id: 'w2', from: 'b3', to: 'b1' }, { id: 'w3', from: 'b4', to: 'b1' }, { id: 'w4', from: 'b5', to: 'b1' }, { id: 'w5', from: 'b6', to: 'b1' }, { id: 'w6', from: 'b7', to: 'b1' },
    ],
  } satisfies Pick<BlocksOptions, 'blocks' | 'wires'>;
  const { state, working, ctx: wctx } = built([['blocks', 'CAF', options(board)]]);
  const design = state.designs[0]!;
  if (design.kind !== 'blocks') throw new Error('not a blocks design');
  const vm = builderView(wctx, state, working, 'd1');
  const flow = blocksFlow(wctx, design.options);
  const entries = boardEntries(wctx, design.options, 'CAF/C9005');
  const inspector = (picked: Picked, withEntries = true): string => renderToString(
    <PickedInspector
      ctx={wctx} vm={vm} options={design.options} flow={flow} setOptions={never} onPick={never} picked={picked} self="CAF/C9005"
      {...(withEntries ? { entries } : {})}
    />,
  );

  it('are drawn on the board under the paper\'s names, with what each reads', () => {
    const drawn = flow.vm.blocks.filter((b) => b.band === 'entry').map((b) => [b.key, b.label, b.title, b.sub]);
    expect(drawn).toEqual([
      ['b3', 'Entry · pick teams', '2 named clubs', 'Arsenal, Liverpool'],
      ['b4', 'Entry · cup winner, fallback league', 'Copa de España', 'the first 2 last season, else LALIGA EA SPORTS'],
      ['b5', 'Entry · from another competition (top N)', 'LALIGA EA SPORTS', 'the first 2 last season'],
      ['b6', 'Entry · top N of league, cap per nation', 'ROSHN Saudi League', 'the next 2, at most 2 of its country'],
      ['b7', 'Entry · top N of league, cap per nation', 'ROSHN Saudi League', 'fallback · the next 2, at most 6 of its country'],
    ]);
  });

  it('open to the form of their way in, a fallback tick, and the clubs they bring', () => {
    const html = inspector({ kind: 'block', id: 'b4' });
    const page = visibleText(html);
    expect(page).toContain('‹ The competition Entry: cup winner, fallback league');
    expect(page).toContain("The first clubs of a cup's final table. A club that is in already gives its place to the best-placed club of the league that is not in. It writes FillFromCompTableBackupLeague.");
    for (const label of ['Its final table of last season', 'Clubs, from the top', 'Fallback league']) expect(page).toContain(label);
    expect(html).toMatch(/<label class="bcheck"><input type="checkbox"\/><span>A fallback: it takes no place of its own, and only counts when the entries before it come up short<\/span><\/label>/);
    expect(page).toContain('Who it brings, as the files stand');
    expect(page).toContain('Real Sociedad');
    expect(page).toContain('Atlético de Madrid');
    expect(page).toContain('Remove this block and its wires');
    // "top N" stays as the paper writes it.
    expect(visibleText(inspector({ kind: 'block', id: 'b5' }))).toContain('Entry: from another competition (top N)');
  });

  it('say when one is only a fallback, and when nothing can be shown yet', () => {
    const spare = inspector({ kind: 'block', id: 'b7' });
    expect(spare).toMatch(/<input type="checkbox" checked=""\/><span>A fallback/);
    expect(visibleText(spare)).toContain('Fallback: used only if earlier rows come up short.');
    expect(visibleText(spare)).toContain('Read as ENTRY.md has it. No test in the game has shown it.');
    expect(visibleText(inspector({ kind: 'block', id: 'b4' }, false))).toContain('Shown once the board is built and this entry is wired to a pot or a table.');
  });

  it('a block of picked teams opens to the team picker', () => {
    const page = visibleText(inspector({ kind: 'block', id: 'b3' }));
    expect(page).toContain('‹ The competition Entry of picked teams');
    expect(page).toContain('Teams, in the order they take their places');
    expect(page).toContain('1 Arsenal Premier League · England · 84');
    expect(page).toContain('Paste a list');
    expect(page).toContain('Who it brings, as the files stand');
  });

  it('the pot they fill shows how full it is, who each entry brings, and that the order matters', () => {
    const html = inspector({ kind: 'block', id: 'b1' });
    const page = visibleText(html);
    expect(page).toContain('Comes in: 8 of 8 places');
    expect(html).toContain('aria-label="8 of 8 places have a club as the files stand"');
    expect(page).toContain('As the files stand, 8 of 8 places have a club when the season starts.');
    expect(page).toContain('2 clubs of 2 named clubs');
    expect(page).toContain('A fallback of ROSHN Saudi League');
    expect(html.match(/class="bwire-brings"/g)).toHaveLength(5);
    for (const name of ['Arsenal', 'Liverpool', 'Real Sociedad', 'Atlético de Madrid', 'FC Barcelona', 'Real Madrid', 'Al Nassr', 'Al Hilal']) expect(page).toContain(name);
    expect(page).toContain('Fallback: used only if earlier rows come up short.');
    expect(page).toContain('The order matters: each entry takes the next free places, and a club that is in already does not come again.');
    // Without the built board the pot still says how full it is by the wires; the clubs are not made up.
    const bare = inspector({ kind: 'block', id: 'b1' }, false);
    expect(visibleText(bare)).toContain('Comes in: 8 of 8 places');
    expect(bare).not.toContain('bwire-brings');
    expect(bare).not.toContain('entry-meter');
  });
});
