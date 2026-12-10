/**
 * The Import screen's view model: a world database set against the stock game. The world
 * is made by hand (test/world-helpers.ts) and looked up by the engine's own matcher.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, LEVEL, type WorldData } from '@compforge/engine';
import { budgetOf, findGameClubs, formatFacts, gameClub, gameNation, groupsInWords, importView, lastTable, NOTHING_ADDED, projectAdds } from '../src/model/import.ts';
import { builtNationKey } from '../src/model/nation-build.ts';
import { leagueName, teamName } from '../src/model/names.ts';
import { leagueLines } from '../src/project/league.ts';
import { stockCtx } from './helpers.ts';
import { built } from './project-helpers.ts';
import { club, competition, country, lookedUp, sampleWorld, season } from './world-helpers.ts';

const ctx = stockCtx();
const { world, nation, first } = sampleWorld();

describe('Import: the countries of the world database against the game', () => {
  const vm = importView(ctx, world, null, null);

  it('lists every country with where it stands in the game', () => {
    expect(vm.countries.map((c) => [c.id, c.name, c.competitions, c.clubs])).toEqual([['AA', nation.name, 2, 3], ['EG', 'Egypt', 1, 3], ['ZZ', 'Nowhere', 0, 0]]);
    const [inTree, databaseOnly, missing] = vm.countries.map((c) => c.nation);
    expect(inTree).toMatchObject({ state: 'built', nationId: nation.nationId, path: builtNationKey(ctx, nation.nationId) });
    // Egypt is in nations.txt (111) but compdata has no nation for it: it has to be built first.
    expect(databaseOnly).toEqual({ state: 'database', nationId: 111, name: 'Egypt' });
    expect(missing).toEqual({ state: 'missing' });
    expect(gameNation(ctx, { fcNationId: null })).toEqual({ state: 'missing' });
    expect(gameNation(ctx, { fcNationId: 999_999 })).toEqual({ state: 'missing' });
  });

  it('counts what the file holds', () => {
    expect(vm.totals).toMatchObject({ countries: 3, competitions: 3, leagues: 2, clubs: 6 });
    expect(vm.totals.counts).toEqual({ clubs: 6, matched: 1, review: 1, missing: 4, unmatched: 0 });
  });

  it('opens the first country that has a league, and its top league', () => {
    expect(vm.page?.country.id).toBe('AA');
    expect(vm.page?.sources).toEqual(['test']);
    expect(vm.page?.competitions.map((c) => [c.id, c.kindLabel, c.season, c.clubs, c.finalTable])).toEqual([
      ['test:L1', 'League, tier 1', '2026/27', 3, '2025/26'],
      ['test:CUP', 'Cup', '2026/27', 2, null],
    ]);
    expect(vm.page?.competitions[0]?.counts).toEqual({ clubs: 3, matched: 1, review: 1, missing: 1, unmatched: 0 });
    expect(vm.page?.open?.competition.id).toBe('test:L1');
    expect(vm.page?.open?.format).toEqual(['3 clubs', 'each pair meets twice', '1 goes down']);
  });

  it('opens the country and the competition an address names', () => {
    const egypt = importView(ctx, world, 'EG', null);
    expect(egypt.page?.country.name).toBe('Egypt');
    expect(egypt.page?.open?.competition.name).toBe('Example premier league');
    expect(egypt.page?.open?.clubs.map((c) => c.status)).toEqual(['none', 'none', 'none']);
    const cup = importView(ctx, world, 'AA', 'test:CUP');
    expect(cup.page?.open?.competition.kind).toBe('cup');
    expect(cup.page?.open?.clubs.map((c) => c.name)).toEqual([first.name, 'Zzyzx Qwertyuiop']);
    // A competition of another country is not this country's: its top league opens instead.
    expect(importView(ctx, world, 'AA', 'test:E1').page?.open?.competition.id).toBe('test:L1');
    // A country with nothing in it still has a page; a code the file does not have has none.
    expect(importView(ctx, world, 'ZZ', null).page).toMatchObject({ competitions: [], open: null });
    expect(importView(ctx, world, 'QQ', null).page).toBe(null);
  });
});

describe('Import: the clubs of a competition', () => {
  const open = importView(ctx, world, 'AA', 'test:L1').page!.open!;
  const [known, secondTeam, madeUp] = open.clubs;

  it('names the club of the game a real club is, might be, or is not', () => {
    expect(known).toMatchObject({ name: first.name, city: first.city, founded: first.founded, status: 'auto', colors: ['#112233', '#ffffff'] });
    expect(known?.team).toEqual({ id: first.teamId, name: teamName(ctx, first.teamId), league: leagueName(ctx, first.leagueId) });
    expect(secondTeam).toMatchObject({ status: 'review', team: { id: first.teamId } });
    expect(secondTeam?.candidates[0]).toMatchObject({ id: first.teamId, name: teamName(ctx, first.teamId) });
    expect(secondTeam?.candidates[0]?.percent).toBeGreaterThan(50);
    expect(secondTeam?.candidates[0]?.percent).toBeLessThan(100);
    expect(secondTeam?.candidates[0]?.why).toContain('one name is inside the other');
    expect(madeUp).toMatchObject({ status: 'none', team: null, candidates: [] });
  });

  it('says where each finished last season, from the final table', () => {
    expect([known?.lastPlace, secondTeam?.lastPlace, madeUp?.lastPlace]).toEqual([2, null, 1]);
  });

  it('shows a club nobody has looked up as that', () => {
    const raw: WorldData = { ...world, clubs: world.clubs.map((c) => ({ ...c, match: null, candidates: [] })) };
    expect(importView(ctx, raw, 'AA', null).page?.open?.clubs.map((c) => c.status)).toEqual(['unmatched', 'unmatched', 'unmatched']);
    expect(importView(ctx, raw, 'AA', null).page?.open?.budget.toReview).toBe(3);
  });
});

describe('Import: last season and the format, as the source has them', () => {
  const row = (position: number, clubId: string) => ({ position, clubId, played: null, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note: null });

  it('reads last season from the plain table of the newest finished season', () => {
    const comp = competition('X', 'X', 'AA', [
      season(2026, ['a']),
      season(2025, ['a'], { finished: true, tables: [{ stage: '', rows: [row(1, 'test:a')] }] }),
      season(2024, ['b'], { finished: true, tables: [{ stage: '', rows: [row(1, 'test:b')] }] }),
    ]);
    expect(lastTable(comp)?.season.season).toBe(2025);
    expect(lastTable(comp)?.rows.map((r) => r.clubId)).toEqual(['test:a']);
    expect(lastTable(comp)?.groups).toEqual([]);
  });

  it('reads a season that was split group after group: the championship group first', () => {
    const comp = competition('X', 'X', 'AA', [season(2025, ['a', 'b', 'c', 'd', 'e'], {
      finished: true,
      tables: [
        { stage: 'Regular season', rows: [row(1, 'test:a'), row(2, 'test:b'), row(3, 'test:c'), row(4, 'test:d'), row(5, 'test:e')] },
        { stage: 'Championship play-offs', rows: [row(1, 'test:b'), row(2, 'test:a')] },
        { stage: 'Relegation play-offs', rows: [row(1, 'test:e'), row(2, 'test:c'), row(3, 'test:d')] },
      ],
    })]);
    const last = lastTable(comp)!;
    expect(last.rows.map((r) => `${r.position} ${r.clubId}`)).toEqual(['1 test:b', '2 test:a', '3 test:e', '4 test:c', '5 test:d']);
    expect(last.groups).toEqual(['Championship play-offs', 'Relegation play-offs']);
    expect(groupsInWords(last.groups)).toBe('Championship play-offs, then Relegation play-offs');
    expect(groupsInWords([])).toBe('');
    // The Import screen has each club's place from that order.
    const world: WorldData = { countries: [country('AA', nation.name, { iso2: nation.iso2 })], clubs: ['a', 'b', 'c', 'd', 'e'].map((id) => club(id, `Club ${id}`, 'AA')), competitions: [comp] };
    const open = importView(ctx, lookedUp(world), 'AA', null).page!.open!;
    expect(open.competition.finalTable).toBe('2025/26');
    expect(open.clubs.map((c) => `${c.name} ${c.lastPlace}`)).toEqual(['Club a 2', 'Club b 1', 'Club c 4', 'Club d 5', 'Club e 3']);
  });

  it('takes a single named table, and none when several tables give no one order', () => {
    const one = competition('X', 'X', 'AA', [season(2025, ['a'], { finished: true, tables: [{ stage: 'Final table', rows: [row(1, 'test:a')] }] })]);
    expect(lastTable(one)?.rows).toHaveLength(1);
    const split = competition('X', 'X', 'AA', [season(2025, ['a', 'b'], { finished: true, tables: [{ stage: 'Top', rows: [row(1, 'test:a')] }, { stage: 'Bottom', rows: [row(1, 'test:b')] }] })]);
    expect(lastTable(split)).toBe(null);
    // A season that is still being played is not last season.
    expect(lastTable(competition('X', 'X', 'AA', [season(2026, ['a'], { tables: [{ stage: '', rows: [row(1, 'test:a')] }] })]))).toBe(null);
    expect(lastTable(competition('X', 'X', 'AA', []))).toBe(null);
  });

  it('says only what the source says about the format', () => {
    expect(formatFacts(null)).toEqual([]);
    expect(formatFacts({})).toEqual([]);
    expect(formatFacts({ teams: 18, games: 2, rounds: 34, promotion: 2, promotionPlayoff: 4, relegation: 1, relegationPlayoff: 1, notes: ' Split after 22 rounds. ' })).toEqual([
      '18 clubs', 'each pair meets twice', '34 rounds', '2 go up', '4 in a promotion play-off', '1 goes down', '1 in a relegation play-off', 'Split after 22 rounds.',
    ]);
    expect(formatFacts({ games: 1 })).toEqual(['each pair meets once']);
    expect(formatFacts({ games: 4, relegation: 0 })).toEqual(['each pair meets 4 times']);
    // What is not a count is left out, not guessed.
    expect(formatFacts({ teams: 'many' as unknown as number, games: 2.5, relegation: -1 })).toEqual([]);
  });
});

describe('Import: the game budget', () => {
  const open = importView(ctx, world, 'AA', 'test:L1').page!.open!;

  it('sets a league against the one limit that is known: 64 clubs', () => {
    expect(DEFAULT_LIMITS.maxTeamsPerLeague).toBe(64);
    expect(open.budget.league).toEqual({ clubs: 3, limit: 64, over: false });
    expect(open.budget.toMake).toBe(1);
    expect(open.budget.toReview).toBe(1);
    // A cup is not a league: the limit is about leagues.
    expect(importView(ctx, world, 'AA', 'test:CUP').page?.open?.budget.league).toBe(null);
  });

  it('flags a league with more clubs than a league of the game holds', () => {
    const many = Array.from({ length: 65 }, (_, i) => `big${i + 1}`);
    const big = lookedUp({
      countries: [country('AA', nation.name, { iso2: nation.iso2 })],
      clubs: many.map((id, i) => club(id, `Zzyzx Example ${i + 1}`, 'AA')),
      competitions: [competition('BIG', 'Too big', 'AA', [season(2026, many)])],
    });
    const page = importView(ctx, big, null, null).page!;
    expect(page.competitions[0]).toMatchObject({ clubs: 65, over: true });
    expect(page.open?.budget.league).toEqual({ clubs: 65, limit: 64, over: true });
    // With the limit not known, nothing is flagged.
    const unknown = importView(ctx, big, null, null, NOTHING_ADDED, { ...DEFAULT_LIMITS, maxTeamsPerLeague: null }).page!;
    expect(unknown.competitions[0]?.over).toBe(false);
    expect(unknown.open?.budget.league).toBe(null);
  });

  it('counts what the database holds, and says where no limit is known', () => {
    expect(open.budget.counters).toEqual([
      { key: 'leagues', label: 'Leagues in the database', stock: ctx.leagues.size, yours: 0, limit: null },
      { key: 'teams', label: 'Teams in the database', stock: ctx.teams.size, yours: 0, limit: null },
    ]);
    // A limit that limits.json learns shows as soon as it is there.
    const known = budgetOf(ctx, open.competition, NOTHING_ADDED, { ...DEFAULT_LIMITS, maxLeagues: 80 });
    expect(known.counters.map((c) => c.limit)).toEqual([80, null]);
  });

  it("sets the compdata against FC 27's 16 limits: four of stock's are close, three not counted", () => {
    const competitions = [...ctx.model.nodes.values()].filter((n) => n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL).length;
    const byLimit = Object.fromEntries(open.budget.limits.map((m) => [m.limit, m]));
    expect(open.budget.limits).toHaveLength(16);
    expect(byLimit['COMPOBJECTS']).toMatchObject({ key: 'MAX_FCEDATA_COMPOBJECTS', count: ctx.model.nodes.size, own: 2500, yours: 0, state: 'room', reading: 'wiki' });
    expect(byLimit['STAGEADVANCE']).toMatchObject({ count: competitions, own: 115, state: 'close', reading: 'reading' });
    expect(byLimit['STANDINGS']).toMatchObject({ count: 5693, own: 6000, state: 'close' });
    expect(byLimit['ACTIVETEAMS']).toMatchObject({ count: 64, own: 64, state: 'untouched' });
    expect(open.budget.limits.filter((m) => m.state === 'close').map((m) => m.limit)).toEqual(['COMPAVGS', 'STAGEADVANCE', 'STANDINGS', 'OBJECTIVES']);
    expect(open.budget.limits.filter((m) => m.state === 'uncounted').map((m) => m.limit)).toEqual(['FIXTURES', 'STATISTICS', 'DEEPSIM']);
  });

  it('keeps what the project added apart from what the game came with', () => {
    // A league in a league the database does not have (CompForge writes its row), and a cup.
    const project = built([
      ['league', 'UEFA/SCOT', (d) => ({ ...d, options: { ...d.options, leagueId: 9100 }, league: { clubs: [] } }) as typeof d],
      ['cup', 'UEFA/SCOT'],
    ]);
    const adds = projectAdds(project.working);
    expect(adds.leagues).toBe(1);
    expect(adds.limits.COMPAVGS).toBe(2);
    expect(adds.limits.COMPOBJECTS).toBe(project.working.model.nodes.size - ctx.model.nodes.size);
    expect(adds.limits.COMPOBJECTS).toBeGreaterThan(5);
    const budget = importView(project.ctx, world, 'AA', null, adds).page!.open!.budget;
    const stock = importView(ctx, world, 'AA', null).page!.open!.budget;
    // The game's own share is the same with and without the project.
    expect(budget.counters.map((c) => c.stock)).toEqual(stock.counters.map((c) => c.stock));
    expect(budget.counters.map((c) => c.yours)).toEqual([1, 0]);
    for (const meter of budget.limits) {
      const before = stock.limits.find((m) => m.limit === meter.limit)!;
      expect((meter.count ?? 0) - meter.yours, meter.limit).toBe(before.count ?? 0);
    }
    expect(budget.limits.find((m) => m.limit === 'COMPAVGS')).toMatchObject({ count: 106, yours: 2 });
    // A project that adds nothing adds nothing to any limit either.
    expect(projectAdds({ leagues: [], clubs: [], limits: project.working.stockLimits, stockLimits: project.working.stockLimits })).toEqual(NOTHING_ADDED);
  });
});

describe('Import: picking a club of the game by hand', () => {
  it('finds clubs by a part of their name, whatever the accents and the case', () => {
    const name = teamName(ctx, first.teamId);
    const found = findGameClubs(ctx, name.toUpperCase(), 50);
    expect(found.map((c) => c.id)).toContain(first.teamId);
    expect(found.find((c) => c.id === first.teamId)).toEqual(gameClub(ctx, first.teamId));
    expect(findGameClubs(ctx, String(first.teamId)).map((c) => c.id)).toContain(first.teamId);
    expect(findGameClubs(ctx, 'a')).toEqual([]);
    expect(findGameClubs(ctx, 'zzyzx qwertyuiop')).toEqual([]);
    expect(findGameClubs(ctx, 'fc').length).toBeLessThanOrEqual(6);
  });

  it('offers clubs only: a national team is not one', () => {
    const international = leagueLines(ctx.db).filter((l) => l.international).map((l) => l.id);
    const nationalTeam = international.flatMap((league) => ctx.links.get(league) ?? [])[0];
    expect(nationalTeam).toBeDefined();
    const name = teamName(ctx, nationalTeam!.teamId);
    expect(findGameClubs(ctx, name, 200).map((c) => c.id)).not.toContain(nationalTeam!.teamId);
    // It is still named when something points at it.
    expect(gameClub(ctx, nationalTeam!.teamId)).toEqual({ id: nationalTeam!.teamId, name, league: '' });
  });
});
