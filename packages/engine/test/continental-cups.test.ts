import { describe, expect, it } from 'vitest';
import { nationsLeagueFromTeams, addCompetition, arabCupFromTeams, asianCupFromTeams, copaAmericaFromTeams, goldCupFromTeams, readRatings, simulate } from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';

const db = loadStockDb();
const ids = [...readRatings(db).keys()].filter(id => id > 0);
describe('continental finals and the Gold Cup results feed', () => {
  it.each([1, 17, 2027])('sends exactly the earned six into Copa (seed %i)', seed => {
    const model = stockModel();
    const gold = addCompetition(model, model.rootId, goldCupFromTeams(9400, ids.slice(0, 16)));
    const copa = addCompetition(model, model.rootId, copaAmericaFromTeams(9401, {
      CONMEBOL: ids.slice(16, 26), CONCACAF: ids.slice(0, 16), goldCupPath: 'C9400',
    }));
    const season = simulate(model, db, { seed, seasons: 1 }).seasons[0]!;
    for (const cup of [gold, copa]) expect(season.comps.get(cup.comp)?.champion).toEqual(expect.any(Number));
    const groups = (s: number) => model.nodes.get(gold.stages[s]!)!.children.map(g => season.groups.get(g)!);
    const quarters = groups(2);
    const semifinalists = quarters.map(g => g.order[0]!);
    const losers = quarters.map(g => g.order[1]!);
    const records = groups(1).flatMap(g => g.table!).filter(row => losers.includes(row.team));
    const standings = records.sort((a,b) => b.points-a.points || (b.goalsFor-b.goalsAgainst)-(a.goalsFor-a.goalsAgainst) ||
      b.goalsFor-a.goalsFor || b.won-a.won || a.team-b.team);
    const guests = season.groups.get(model.nodes.get(copa.stages[1]!)!.children[0]!)!.seats;
    expect(guests.slice(0,4)).toEqual(semifinalists);
    // In a complete tie the simulator may use its stable seat order.
    const numbers = (id: number | null) => {
      const r = records.find(row => row.team === id)!;
      return [r.points,r.goalsFor-r.goalsAgainst,r.goalsFor,r.won];
    };
    expect(guests.slice(4).map(numbers)).toEqual(standings.slice(0,2).map(row => numbers(row.team)));
    const matches = season.matches.filter(m => m.comp === copa.comp);
    expect(matches).toHaveLength(32);
    expect(new Set(matches.flatMap(m => [m.home,m.away]))).toEqual(new Set([...guests,...ids.slice(16,26)]));
  });
  it('sends ten direct entrants and six preliminary winners into the Arab Cup', () => {
    const model = stockModel();
    const field = ids.slice(0, 22);
    const cup = addCompetition(model, model.rootId, arabCupFromTeams(9403, field));
    const season = simulate(model, db, { seasons: 1, seed: 2029 }).seasons[0]!;
    const games = season.matches.filter(m => m.comp === cup.comp);
    const winners = model.nodes.get(cup.stages[1]!)!.children.map(g => season.groups.get(g)!.order[0]!);
    expect(winners).toHaveLength(6);
    expect(games).toHaveLength(38);
    expect(new Set(games.flatMap(m => [m.home, m.away]))).toEqual(new Set(field));
    const finals = games.filter(m => m.day! > 1429);
    expect(new Set(finals.flatMap(m => [m.home, m.away]))).toEqual(new Set([...field.slice(0, 10), ...winners]));
    expect(season.comps.get(cup.comp)?.champion).toEqual(expect.any(Number));
  });
  it('plays the Asian Cup from six groups through its 51st match', () => {
    const model = stockModel();
    const field = Array.from({length:6}, (_,g) => ids.slice(4*g,4*g+4));
    const {comp} = addCompetition(model,model.rootId,asianCupFromTeams(9402,field));
    const season = simulate(model,db,{seed:2027,seasons:1}).seasons[0]!;
    expect(season.matches.filter(m=>m.comp===comp)).toHaveLength(51);
    expect(season.comps.get(comp)?.champion).toEqual(expect.any(Number));
  });
});

describe('UEFA Nations League', () => {
  const field = Array.from({ length: 14 }, (_, i) => ids.slice(i * 4 - Number(i === 13), i < 12 ? 4 * i + 4 : i === 12 ? 51 : 54));
  it('requires 54 distinct teams in the 2026 draw shape', () => {
    expect(() => nationsLeagueFromTeams(9020, field.slice(1))).toThrow(/54/);
    expect(() => nationsLeagueFromTeams(9020, [field[1]!, ...field.slice(1)])).toThrow(/54/);
  });
  it('repeats the draw, plays all playoffs and crowns the League A final winner', () => {
    const model = stockModel();
    const cup = addCompetition(model, model.rootId, nationsLeagueFromTeams(9020, field));
    const seasons = simulate(model, db, { seasons: 3, seed: 17 }).seasons;
    expect(seasons.map(s => s.matches.filter(m => m.comp === cup.comp).length)).toEqual([188, 0, 188]);
    for (const s of [seasons[0]!, seasons[2]!]) {
      const groups = (i: number) => model.nodes.get(cup.stages[i]!)!.children.map(g => s.groups.get(g)!.order);
      const league = [0, 1, 2, 3].flatMap(groups);
      league.forEach((g, i) => expect(new Set(g)).toEqual(new Set(field[i])));
      for (const tier of [0, 1]) groups(5 + tier).forEach((tie, i) => {
        expect(new Set(tie)).toEqual(new Set([groups(tier)[i]![2], groups(tier + 1)[i]![1]]));
      });
      expect(new Set(groups(7).flat())).toEqual(new Set([...groups(4)[0]!.slice(0, 2), ...groups(3).map(g => g[1])]));
      expect(new Set(groups(8).flat())).toEqual(new Set(groups(0).flatMap(g => g.slice(0, 2))));
      expect(s.comps.get(cup.comp)?.champion).toEqual(groups(11)[0]![0]);
    }
  });
});
