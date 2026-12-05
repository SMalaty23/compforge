/**
 * The teams behind the team picker (ENTRY.md §5.3, Samer's paper): what a team is found by,
 * what a result shows, and how a pasted list of names or ids is matched.
 */
import { describe, expect, it } from 'vitest';
import { alike, ALIKE_ENOUGH, leagueTeams, matchPasted, searchTeams, TEAM_FILTERS, teamIndex, teamInfo, type TeamFilter } from '../src/model/teams.ts';
import { stockCtx } from './helpers.ts';

const ctx = stockCtx();
const found = (query: string, filter?: TeamFilter): string[] => searchTeams(ctx, query, filter).found.map((t) => `${t.id} ${t.name}`);

describe('a team of the database', () => {
  it('has its names, its league, its nation and its rating', () => {
    expect(teamIndex(ctx)).toHaveLength(870);
    expect(teamInfo(ctx, 1)).toEqual({
      id: 1, name: 'Arsenal', keys: ['arsenal', 'ars'], league: 13, leagueName: 'Premier League', nation: 14, nationName: 'England', overall: 84, national: false, women: false,
    });
    expect(teamInfo(ctx, 116009)).toMatchObject({ name: 'Arsenal', leagueName: 'Barclays WSL', women: true, national: false });
    expect(teamInfo(ctx, 999999)).toBeNull();
  });

  it('gets its nation from teamnationlinks where it is one of the special teams', () => {
    // A national team plays in an international league: the links say whose team it is.
    expect(teamInfo(ctx, 111130)).toMatchObject({ name: 'Egypt', league: 78, leagueName: "Men's National", nation: 111, nationName: 'Egypt', national: true });
    // A club of the Libertadores' own list: its league is the cup's list, and its country is in the links.
    expect(teamInfo(ctx, 110968)).toMatchObject({ name: 'Club Bolívar', keys: ['club bolivar', 'bolivar', 'bol'], leagueName: 'CONMEBOL Libertadores', nation: 53, nationName: 'Bolivia', national: false });
  });
});

describe('finding a team', () => {
  it('by its name, without capitals or accents, by its three letters and by its id', () => {
    expect(found('arsenal')).toEqual(['1 Arsenal', '116009 Arsenal']);
    expect(found('ARS').slice(0, 2)).toEqual(['1 Arsenal', '116009 Arsenal']);
    expect(found('bolivar')).toContain('110968 Club Bolívar');
    // A number is a team id first, and then part of a name.
    expect(found('1')[0]).toBe('1 Arsenal');
    expect(found('111130')).toEqual(['111130 Egypt']);
  });

  it('by its league or its nation, the strongest first', () => {
    const league = searchTeams(ctx, 'premier league');
    // A team of that very name comes before the clubs of the league; then the league's clubs by rating.
    expect(league.found.slice(0, 4).map((t) => t.name)).toEqual(['Premier League XI', 'Manchester City', 'Arsenal', 'Liverpool']);
    expect(league.found).toHaveLength(12);
    expect(league.more).toBe(9);
    expect(found('bolivia')).toEqual(['110968 Club Bolívar', '114577 Club Always Ready', '110967 Club Blooming', '115517 Independiente Petrolero']);
  });

  it('among clubs, national teams or women\'s teams only', () => {
    expect(TEAM_FILTERS.map((f) => f.value)).toEqual(['all', 'clubs', 'national', 'women']);
    expect(found('egypt')).toEqual(['111130 Egypt']);
    expect(found('egypt', 'national')).toEqual(['111130 Egypt']);
    expect(found('egypt', 'clubs')).toEqual([]);
    expect(found('chelsea', 'women')).toEqual(['116010 Chelsea']);
    expect(found('chelsea', 'clubs')).toContain('5 Chelsea');
    expect(found('chelsea', 'clubs')).not.toContain('116010 Chelsea');
  });

  it('needs two letters or a number, and says how many more there are', () => {
    expect(searchTeams(ctx, 'a')).toEqual({ found: [], more: 0 });
    expect(searchTeams(ctx, '   ')).toEqual({ found: [], more: 0 });
    expect(searchTeams(ctx, 'united', 'all', 3)).toMatchObject({ found: [{}, {}, {}] });
    expect(searchTeams(ctx, 'united', 'all', 3).more).toBeGreaterThan(5);
    expect(found('no such team anywhere')).toEqual([]);
  });
});

describe('a pasted list', () => {
  const lines = matchPasted(ctx, 'Arsenal\n9\nMK Dons\r\nLiverpol\nXyzzy Wanderers\nQqqq Zzzz\n\n  Bolivar  ');
  const line = (text: string) => lines.find((l) => l.text === text)!;

  it('reads a line as a team when exactly one team has that name, short name or id', () => {
    expect(lines.map((l) => l.text)).toEqual(['Arsenal', '9', 'MK Dons', 'Liverpol', 'Xyzzy Wanderers', 'Qqqq Zzzz', 'Bolivar']);
    expect(line('9').team).toMatchObject({ id: 9, name: 'Liverpool' });
    // A short name of the game: the strings call Milton Keynes Dons "MK Dons".
    expect(line('MK Dons').team).toMatchObject({ id: 1798, name: 'Milton Keynes Dons' });
    expect(line('Bolivar').team).toMatchObject({ id: 110968 });
    expect(line('9').candidates).toEqual([]);
  });

  it('asks about a name two teams share, and about one that is only like a name', () => {
    // The men and the women of a club have one name.
    expect(line('Arsenal')).toMatchObject({ team: null, candidates: [{ id: 1 }, { id: 116009 }] });
    expect(line('Liverpol').team).toBeNull();
    expect(line('Liverpol').candidates.map((t) => t.name)).toEqual(['Liverpool XI', 'Liverpool', 'Liverpool']);
    // A word that clubs have in their names brings the clubs whose names are short enough to be mostly that word,
    // the most alike first, and never a match by itself. (Wolverhampton Wanderers is not like enough.)
    const wanderers = line('Xyzzy Wanderers');
    expect(wanderers.team).toBeNull();
    expect(wanderers.candidates.map((t) => t.name)).toEqual(['Western Sydney Wanderers', 'Bolton Wanderers', 'Wycombe Wanderers']);
    // What is not like enough is not offered.
    expect(line('Qqqq Zzzz')).toEqual({ text: 'Qqqq Zzzz', team: null, candidates: [] });
  });

  it('keeps to the teams the picker is set to', () => {
    expect(matchPasted(ctx, 'Arsenal', 'clubs')[0]!.team).toMatchObject({ id: 1 });
    expect(matchPasted(ctx, 'Arsenal', 'women')[0]!.team).toMatchObject({ id: 116009 });
    expect(matchPasted(ctx, 'Arsenal', 'national')[0]).toMatchObject({ team: null, candidates: [] });
  });

  it('tells how alike two names are by the pairs of letters they share', () => {
    expect(alike('liverpool', 'liverpool')).toBe(1);
    expect(alike('liverpol', 'liverpool')).toBeGreaterThan(0.9);
    expect(alike('liverpol', 'napoli')).toBeLessThan(ALIKE_ENOUGH);
    expect(alike('', 'arsenal')).toBe(0);
  });
});

describe('a league as a list', () => {
  it('is its clubs in the order of its table', () => {
    const premier = leagueTeams(ctx, 13);
    expect(premier).toHaveLength(20);
    expect(premier.slice(0, 3).map((id) => teamInfo(ctx, id)!.name)).toEqual(['Arsenal', 'Aston Villa', 'AFC Bournemouth']);
    expect(leagueTeams(ctx, 424242)).toEqual([]);
  });
});
