/**
 * Team entry in words (ENTRY.md, Samer's paper): the ways into a competition as the Builder
 * names them, and who each row brings as the files stand. The clubs are the engine's own
 * seating; these tests hold the app's reading of it against the stock files.
 */
import { OWN_TABLE, type BlocksOptions, type FillSpec } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import {
  boardEntries, copiedFill, copySources, ENTRY_KINDS, entryKindInfo, entryListView, fillKind, fillTitle, fillWords, leagueCompName, leagueOfFill, nationChoices, newFill,
  placesKept, tableChoices, type EntryRowVM, type FillKind,
} from '../src/model/entries.ts';
import { stockCtx } from './helpers.ts';
import { built, options } from './project-helpers.ts';

const ctx = stockCtx();
const DEFAULTS = { league: 350, comp: 'UEFA/ENGL/C201', nation: 111 };
const SUPERCOPA = 'UEFA/SPAN/C225/S1/G1';
const AFC = 'AFC/C3005/S1/G1';
const LIBERTADORES = 'CNBL/C1003/S1/G1';

/** A row as the list shows it: its name, what it says, and the clubs with their places. */
const shown = (row: EntryRowVM): { label: string; words: string; clubs: string[] } =>
  ({ label: row.label, words: row.words, clubs: row.clubs.map((c) => `${c.place} ${c.name}`) });

describe('the ways in', () => {
  it('are the paper\'s palette, in its order, each with the task it writes', () => {
    expect(ENTRY_KINDS.map((k) => [k.label, k.action])).toEqual([
      ['Whole league', 'FillFromLeague'],
      ['League by tier → round', 'FillFromLeagueInOrder'],
      ['Pick teams', 'FillWithTeam'],
      ['From another competition (top N)', 'FillFromCompTable'],
      ['Cup winner, fallback league', 'FillFromCompTableBackupLeague'],
      ['Continental winner, fallback own league', 'FillFromCompTablePosBackupSameLeague'],
      ['Top N of league, cap per nation', 'FillFromLeagueMaxFromCountry'],
      ['Clubs of a nation (no league)', 'FillFromSpecialTeamsWithNation'],
      ['UEFA coefficient allocation', 'FillFromTopCoefficientCountry'],
      ['UEFA coefficient allocation, one season', 'FillFromTopYear5CoefficientCountry'],
    ]);
    // The coefficient rows are never added by hand: they come with a copy of a stock competition's rows.
    expect(ENTRY_KINDS.filter((k) => k.cloneOnly).map((k) => k.kind)).toEqual(['coefficient', 'coefficientSeason']);
    expect(entryKindInfo('teams').about).toContain('one row for each');
  });

  it('each start as a fill of their own kind', () => {
    for (const { kind } of ENTRY_KINDS) expect(fillKind(newFill(kind, DEFAULTS)), kind).toBe(kind);
    const fresh = (kind: FillKind): FillSpec => newFill(kind, DEFAULTS);
    expect(fresh('league')).toEqual({ league: 350 });
    expect(fresh('leagueInOrder')).toEqual({ league: 350, inOrder: true });
    expect(fresh('teams')).toEqual({ teams: [] });
    expect(fresh('table')).toEqual({ comp: 'UEFA/ENGL/C201', places: 1 });
    expect(fresh('tableBackupLeague')).toEqual({ comp: 'UEFA/ENGL/C201', places: 1, backupLeague: 350 });
    expect(fresh('tableBackupOwnLeague')).toEqual({ comp: 'UEFA/ENGL/C201', places: 1, backupOwnLeague: true });
    expect(fresh('leagueCapped')).toEqual({ league: 350, top: 2, cap: 2 });
    expect(fresh('nation')).toEqual({ nation: 111, clubs: 1 });
    expect(fresh('coefficient')).toEqual({ coefficientRank: 1, clubs: 1, cap: 1 });
    expect(fresh('coefficientSeason')).toEqual({ seasonCoefficientRank: 1, clubs: 1 });
  });

  it('are said in one line', () => {
    expect(fillWords(ctx, { league: 13 })).toBe('Every club of Premier League');
    expect(fillWords(ctx, { league: 13, inOrder: true })).toBe('Every club of Premier League, in order');
    expect(fillWords(ctx, { league: 39, part: 1 })).toBe('Every club of MLS (part 1)');
    expect(fillWords(ctx, { teams: [] })).toBe('No team named yet');
    expect(fillWords(ctx, { teams: [1, 9] })).toBe('Arsenal, Liverpool');
    expect(fillWords(ctx, { teams: [1, 9, 5, 11] })).toBe('Arsenal, Liverpool, Chelsea and 1 more');
    expect(fillWords(ctx, { comp: OWN_TABLE, places: 1 })).toBe('The holder: 1st of its own table last season');
    expect(fillWords(ctx, { comp: OWN_TABLE, places: 2 })).toBe('The first 2 of its own table last season');
    expect(fillWords(ctx, { comp: 'UEFA/ENGL/C201', places: 1 })).toBe('1st of Emirates FA Cup last season');
    expect(fillWords(ctx, { comp: '', places: 1 })).toBe('1st of a competition that is not picked yet last season');
    expect(fillWords(ctx, { comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 }))
      .toBe('The first 2 of Copa de España last season. For a club that is in already: the next of LALIGA EA SPORTS');
    expect(fillWords(ctx, { comp: 'CNBL/C1014', places: 1, backupOwnLeague: true }))
      .toBe('1st of Sudamericana last season. For a club that is in already: the next of its own league');
    expect(fillWords(ctx, { league: 2012, top: 4, cap: 4 })).toBe('The next 4 of CSL, at most 4 of its country');
    expect(fillWords(ctx, { nation: 54, clubs: 5 })).toBe('5 clubs of Brazil out of the special teams');
    expect(fillWords(ctx, { coefficientRank: 1, clubs: 4, cap: 4 })).toBe('4 clubs of the country ranked 1st by coefficient, at most 4 of it');
    expect(fillWords(ctx, { seasonCoefficientRank: 2, clubs: 1 })).toBe("1 club of the country ranked 2nd by this season's coefficient");
  });

  it('are named on a block of the board by what they read', () => {
    expect(fillTitle(ctx, { league: 13 })).toEqual({ title: 'Premier League', sub: 'every club' });
    expect(fillTitle(ctx, { teams: [] })).toEqual({ title: '0 named clubs', sub: 'none yet' });
    expect(fillTitle(ctx, { teams: [1, 9, 5, 11] })).toEqual({ title: '4 named clubs', sub: 'Arsenal, Liverpool, Chelsea...' });
    expect(fillTitle(ctx, { comp: OWN_TABLE, places: 1 })).toEqual({ title: 'The holder', sub: 'the winner last season' });
    expect(fillTitle(ctx, { comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 })).toEqual({ title: 'Copa de España', sub: 'the first 2 last season, else LALIGA EA SPORTS' });
    expect(fillTitle(ctx, { comp: 'CNBL/C1014', places: 1, backupOwnLeague: true })).toEqual({ title: 'Sudamericana', sub: 'the winner last season, else its own league' });
    expect(fillTitle(ctx, { league: 350, top: 2, cap: 2 })).toEqual({ title: 'ROSHN Saudi League', sub: 'the next 2, at most 2 of its country' });
    expect(fillTitle(ctx, { nation: 111, clubs: 3 })).toEqual({ title: 'Egypt', sub: '3 special teams' });
    expect(fillTitle(ctx, { coefficientRank: 3, clubs: 2, cap: 4 })).toEqual({ title: 'Country ranked 3rd', sub: '2 clubs, at most 4' });
  });

  it('name the league a new row next to them starts from', () => {
    expect(leagueOfFill({ league: 13 })).toBe(13);
    expect(leagueOfFill({ league: 350, top: 2, cap: 2 })).toBe(350);
    expect(leagueOfFill({ comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 })).toBe(53);
    expect(leagueOfFill({ comp: 'UEFA/SPAN/C208', places: 2 })).toBeNull();
    expect(leagueOfFill({ teams: [1] })).toBeNull();
    expect(leagueCompName(ctx, 13)).toBe('Premier League');
    // Rest of World has no competition of its own.
    expect(leagueCompName(ctx, 76)).toBeNull();
  });
});

describe('who a list of ways in brings, as the files stand', () => {
  it('the Supercopa: the Copa\'s two finalists, then LaLiga\'s top two', () => {
    const fills = copiedFill(ctx, SUPERCOPA)!;
    expect(fills).toEqual([{ comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 }, { comp: 'UEFA/SPAN/C53', places: 2 }]);
    const list = entryListView(ctx, SUPERCOPA, fills);
    expect(list).toMatchObject({ live: true, places: 4, filled: 4 });
    expect(list.rows.map(shown)).toEqual([
      {
        label: 'Cup winner, fallback league',
        words: 'The first 2 of Copa de España last season. For a club that is in already: the next of LALIGA EA SPORTS',
        clubs: ['1 Real Sociedad', '2 Atlético de Madrid'],
      },
      { label: 'From another competition (top N)', words: 'The first 2 of LALIGA EA SPORTS last season', clubs: ['3 FC Barcelona', '4 Real Madrid'] },
    ]);
    // Both are rules Samer has confirmed, and both were applied whole.
    for (const row of list.rows) expect(row).toMatchObject({ state: 'applied', reading: 'confirmed', asked: 2, over: 0, fallback: false, passed: [], why: null, cloneOnly: false });
  });

  it('the Asian Champions League: four leagues with a cap, then India\'s table twice', () => {
    const fills = copiedFill(ctx, AFC)!;
    expect(fills).toEqual([
      { league: 2012, top: 4, cap: 4 }, { league: 350, top: 4, cap: 4 }, { league: 83, top: 4, cap: 4 }, { league: 351, top: 2, cap: 2 },
      { comp: 'AFC/INDI/C2149', places: 1 }, { comp: 'AFC/INDI/C2149', places: 2 },
    ]);
    const list = entryListView(ctx, AFC, fills);
    expect(list).toMatchObject({ live: true, places: 16, filled: 16 });
    expect(list.rows.map((r) => r.clubs.length)).toEqual([4, 4, 4, 2, 1, 1]);
    expect(list.rows[1]).toMatchObject({ label: 'Top N of league, cap per nation', words: 'The next 4 of ROSHN Saudi League, at most 4 of its country', state: 'applied', reading: 'paper' });
    expect(list.rows[1]!.clubs.map((c) => `${c.place} ${c.name}`)).toEqual(['5 Al Nassr', '6 Al Hilal', '7 Al Ahli', '8 Al Qadsiah']);
    expect(list.rows[3]!.clubs.map((c) => c.name)).toEqual(['Newcastle Jets', 'Adelaide United']);
    // The second row of India's table goes on after the first: it asks for two, the first is in, the second comes.
    expect(shown(list.rows[4]!)).toEqual({ label: 'From another competition (top N)', words: '1st of MG ISL last season', clubs: ['15 Jamshedpur FC'] });
    expect(shown(list.rows[5]!)).toEqual({ label: 'From another competition (top N)', words: 'The first 2 of MG ISL last season', clubs: ['16 Sporting Club Delhi'] });
    expect(list.rows[5]!.over).toBe(1);
  });

  it('the Libertadores: the holder, the Sudamericana\'s winner, Argentina\'s champions, and the clubs of nine nations', () => {
    const fills = copiedFill(ctx, LIBERTADORES)!;
    expect(fills).toHaveLength(14);
    expect(fills.slice(0, 4)).toEqual([
      { comp: OWN_TABLE, places: 1 }, { comp: 'CNBL/C1014', places: 1 }, { nation: 54, clubs: 5 }, { comp: 'CNBL/ARGE/C152', places: 1, backupLeague: 353 },
    ]);
    const list = entryListView(ctx, LIBERTADORES, fills);
    expect(list).toMatchObject({ live: true, places: 28, filled: 28 });
    expect(list.rows.every((r) => r.state === 'applied' && r.why === null && !r.fallback && r.over === 0)).toBe(true);
    expect(shown(list.rows[0]!)).toEqual({ label: 'From another competition (top N)', words: 'The holder: 1st of its own table last season', clubs: ['1 Botafogo'] });
    expect(shown(list.rows[1]!)).toEqual({ label: 'From another competition (top N)', words: '1st of Sudamericana last season', clubs: ['2 Racing Club'] });
    // A nation row searches every men's club list of teamnationlinks (CONFIRMED, Samer, 5 Dec 2026). Brazil has 13
    // clubs in them and the row takes 5. No file says which five, so they are the dry run's own pick, which he
    // allowed: the clubs of the Libertadores' own list first.
    expect(list.rows[2]).toMatchObject({ label: 'Clubs of a nation (no league)', words: '5 clubs of Brazil out of the special teams', reading: 'own', passed: [] });
    expect(list.rows[2]!.clubs.map((c) => `${c.place} ${c.name}`)).toEqual(['3 Palmeiras', '4 Fluminense', '5 Cruzeiro', '6 Corinthians', '7 Flamengo']);
    // Both Argentine tournaments name Rosario Central first. The second row names the league as its fallback, so
    // that league's best-placed club that is not in comes (CONFIRMED, Samer, 5 Dec 2026).
    expect(shown(list.rows[3]!)).toEqual({
      label: 'Cup winner, fallback league', words: '1st of Torneo Apertura last season. For a club that is in already: the next of Liga Profesional de Fútbol', clubs: ['8 Rosario Central'],
    });
    expect(shown(list.rows[4]!)).toEqual({
      label: 'Cup winner, fallback league', words: '1st of Torneo Clausura last season. For a club that is in already: the next of Liga Profesional de Fútbol', clubs: ['9 Vélez Sarsfield'],
    });
    expect(list.rows[4]).toMatchObject({ reading: 'confirmed', passed: [{ club: { name: 'Rosario Central' }, why: 'is in already' }] });
    expect(list.rows[5]).toMatchObject({ label: 'Top N of league, cap per nation', reading: 'paper' });
    // The other eight nations: two clubs each, and each has more than two to pick from.
    expect(list.rows.slice(6).map((r) => [r.words, r.reading, r.clubs.length])).toEqual(
      ['Bolivia', 'Chile', 'Colombia', 'Ecuador', 'Paraguay', 'Peru', 'Uruguay', 'Venezuela'].map((nation) => [`2 clubs of ${nation} out of the special teams`, 'own', 2]),
    );
  });

  it('the Libertadores\' qualifying pot: a nation\'s next club can come out of another list, and the last rows are only fallbacks', () => {
    const pot = 'CNBL/C1003/S1/G2';
    const list = entryListView(ctx, pot, copiedFill(ctx, pot)!);
    expect(list).toMatchObject({ live: true, places: 8, filled: 8 });
    // Chile has two clubs in the Libertadores' own list, and both are in. The third is the first of the Sudamericana's list.
    expect(shown(list.rows[2]!)).toEqual({ label: 'Clubs of a nation (no league)', words: '1 club of Chile out of the special teams', clubs: ['3 Audax Italiano'] });
    expect(list.rows[2]!.passed.map((p) => `${p.club.name} (${p.why})`)).toEqual(['Universidad Católica (is in already)', 'Coquimbo Unido (is in already)']);
    expect(list.rows[2]!.reading).toBe('own');
    // The pot is full after eight rows. The three that follow only count when a row before them comes up short.
    expect(list.rows.slice(8).map((r) => [r.state, r.fallback, r.over, r.clubs.length])).toEqual(new Array(3).fill(['applied', true, 1, 0]));
  });

  it('the Sudamericana: the clubs the Libertadores has are passed over, and a nation that gives all it has needs no pick', () => {
    const pot = 'CNBL/C1014/S1/G2';
    const list = entryListView(ctx, pot, copiedFill(ctx, pot)!);
    expect(list).toMatchObject({ live: true, places: 16, filled: 16 });
    // Bolivia has four clubs in the lists. Two are in the Libertadores; the two that are left are the two the row asks for.
    expect(shown(list.rows[0]!)).toEqual({ label: 'Clubs of a nation (no league)', words: '2 clubs of Bolivia out of the special teams', clubs: ['1 Club Blooming', '2 Independiente Petrolero'] });
    expect(list.rows[0]!.reading).toBe('confirmed');
    // Chile: Audax Italiano went to the Libertadores. That a club of the competition this one waits for is left out is ENTRY.md's reading.
    expect(list.rows[1]!.clubs.map((c) => c.name)).toEqual(['Palestino', "O'Higgins FC"]);
    expect(list.rows[1]).toMatchObject({ reading: 'paper', passed: [{ club: { name: 'Audax Italiano' }, why: 'plays in the competition this one waits for' }] });
  });

  it('the UWCL: a women\'s competition takes its clubs out of the women\'s list', () => {
    const pot = 'UEFA/C227/S1/G1';
    const list = entryListView(ctx, pot, copiedFill(ctx, pot)!);
    expect(list).toMatchObject({ live: true, places: 14, filled: 14 });
    expect(shown(list.rows[5]!)).toEqual({ label: 'Clubs of a nation (no league)', words: '1 club of Italy out of the special teams', clubs: ['9 Juventus FC'] });
    // Italy has two clubs in the women's list (Juventus, Roma), so which comes first is the dry run's pick. Czechia has one.
    expect(list.rows[5]!.reading).toBe('own');
    expect(list.rows[7]).toMatchObject({ words: '1 club of Czechia out of the special teams', reading: 'confirmed' });
  });

  it('describes the rows and seats nobody while the pot is not in the model as the list has it', () => {
    const fills: FillSpec[] = [{ comp: 'UEFA/SPAN/C208', places: 2, backupLeague: 53 }, { comp: 'UEFA/SPAN/C53', places: 2 }];
    // Not built yet.
    const unbuilt = entryListView(ctx, null, fills);
    expect(unbuilt).toMatchObject({ live: false, places: null, filled: 0 });
    expect(unbuilt.rows.map((r) => [r.label, r.state, r.clubs.length])).toEqual([['Cup winner, fallback league', null, 0], ['From another competition (top N)', null, 0]]);
    expect(entryListView(ctx, 'UEFA/SPAN/C999/S1/G1', fills)).toMatchObject({ live: false, places: null, filled: 0 });
    // Built from other rows than these: the model's clubs are not this list's.
    const other = entryListView(ctx, SUPERCOPA, fills.slice(0, 1));
    expect(other).toMatchObject({ live: false, places: 4, filled: 0 });
    expect(other.rows[0]).toMatchObject({ state: null, clubs: [] });
    expect(entryListView(ctx, SUPERCOPA, [])).toMatchObject({ rows: [], live: false, places: 4, filled: 0 });
  });
});

describe('what a way in can read', () => {
  it('a final table: the competitions that keep places for next season, with how many', () => {
    const tables = tableChoices(ctx, null);
    expect(tables).toHaveLength(64);
    expect(tables.map((t) => t.label)).toEqual([...tables.map((t) => t.label)].sort((a, b) => a.localeCompare(b, 'en')));
    expect(tables.find((t) => t.value === 'UEFA/ENGL/C13')).toEqual({ value: 'UEFA/ENGL/C13', label: 'Premier League · keeps 9 places', places: 9 });
    expect(tables.find((t) => t.value === 'UEFA/SPAN/C208')).toEqual({ value: 'UEFA/SPAN/C208', label: 'Copa de España · keeps 2 places', places: 2 });
    // A competition that keeps no place is not offered: the Championship's play-off.
    expect(tables.some((t) => t.value === 'UEFA/ENGL/C414')).toBe(false);
    // The competition that is being filled reads its own table as the holder does, so it is not offered by its path.
    expect(tableChoices(ctx, 'UEFA/ENGL/C13')).toHaveLength(63);
    expect(tableChoices(ctx, 'UEFA/ENGL/C13').some((t) => t.value === 'UEFA/ENGL/C13')).toBe(false);
  });

  it('how many places a table keeps', () => {
    expect(placesKept(ctx, 'UEFA/ENGL/C13')).toBe(9);
    expect(placesKept(ctx, 'UEFA/ENGL/C201')).toBe(2);
    expect(placesKept(ctx, 'UEFA/ENGL/C414')).toBe(0);
    expect(placesKept(ctx, 'UEFA/ENGL/C999')).toBe(0);
    // Its own table is not built when it is asked.
    expect(placesKept(ctx, OWN_TABLE)).toBeNull();
    expect(placesKept(ctx, '')).toBeNull();
  });

  it('a nation of the database, by name', () => {
    const nations = nationChoices(ctx);
    expect(nations).toHaveLength(219);
    expect(nations.find((n) => n.value === 111)).toEqual({ value: 111, label: 'Egypt' });
    expect(nations.map((n) => n.label)).toEqual([...nations.map((n) => n.label)].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('the rows of a stock pot, to copy: every pot whose entry is more than one whole league', () => {
    const sources = copySources(ctx, []);
    expect(sources).toHaveLength(53);
    const labels = sources.map((s) => s.label);
    for (const label of ['Asia Contl Cup · S1 (6 rows, 16 places)', 'Supercopa · Setup Stage (2 rows, 4 places)', 'Libertadores · Setup Stage, group 1 (14 rows, 28 places)']) {
      expect(labels).toContain(label);
    }
    expect(sources.find((s) => s.path === SUPERCOPA)).toMatchObject({ rows: 2, places: 4 });
    // A plain league table is not one: its one row is a whole league.
    expect(sources.some((s) => s.path === 'UEFA/ENGL/C13/S1/G1')).toBe(false);
    // A design's own competitions are not offered to itself.
    expect(copySources(ctx, ['UEFA/SPAN/C225']).some((s) => s.path.startsWith('UEFA/SPAN/C225/'))).toBe(false);
    expect(copySources(ctx, ['UEFA/SPAN/C225'])).toHaveLength(52);
    expect(copiedFill(ctx, 'UEFA/SPAN/C999/S1/G1')).toBeNull();
  });
});

describe('the entries of a board of blocks', () => {
  // A cup under a confederation: a pot of eight, filled five ways, into four ties.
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
  const project = built([['blocks', 'CAF', options(board)]]);
  const design = project.state.designs[0]!;
  if (design.kind !== 'blocks') throw new Error('not a blocks design');

  it('are the clubs each entry block seats, in the order of the wires', () => {
    expect(project.working.designs[0]).toMatchObject({ path: 'CAF/C9002', error: null });
    const entries = boardEntries(project.ctx, design.options, 'CAF/C9002');
    expect([...entries.pots]).toEqual([['b1', { filled: 8, places: 8 }]]);
    expect([...entries.rows].map(([id, row]) => [id, row.label, row.clubs.map((c) => `${c.place} ${c.name}`)])).toEqual([
      ['b3', 'Pick teams', ['1 Arsenal', '2 Liverpool']],
      ['b4', 'Cup winner, fallback league', ['3 Real Sociedad', '4 Atlético de Madrid']],
      ['b5', 'From another competition (top N)', ['5 FC Barcelona', '6 Real Madrid']],
      ['b6', 'Top N of league, cap per nation', ['7 Al Nassr', '8 Al Hilal']],
      ['b7', 'Top N of league, cap per nation', []],
    ]);
    // The last one found the pot full: it only counts when the entries before it come up short.
    expect(entries.rows.get('b7')).toMatchObject({ state: 'applied', fallback: true });
    expect(entries.rows.get('b6')).toMatchObject({ state: 'applied', fallback: false });
  });

  it('are nothing while the board is not built, or is another board than the one that was built', () => {
    expect(boardEntries(project.ctx, null, 'CAF/C9002')).toEqual({ rows: new Map(), pots: new Map() });
    expect(boardEntries(project.ctx, design.options, null)).toEqual({ rows: new Map(), pots: new Map() });
    // One entry fewer than the model has rows for: nothing is said about any of them.
    const fewer = { ...design.options, blocks: design.options.blocks.filter((b) => b.id !== 'b7'), wires: design.options.wires.filter((w) => w.from !== 'b7') };
    expect(boardEntries(project.ctx, fewer, 'CAF/C9002').rows.size).toBe(0);
    // The stock model has no such competition.
    expect(boardEntries(ctx, design.options, 'CAF/C9002').rows.size).toBe(0);
  });
});
