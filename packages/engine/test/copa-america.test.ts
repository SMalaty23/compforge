import { describe, expect, it } from 'vitest';
import { addCompetition, copaAmericaFromTeams, readRatings, simulate } from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';

const db = loadStockDb();
const ids = [...readRatings(db).keys()].filter(id => id > 0);
const field = { CONMEBOL: ids.slice(0, 10), CONCACAF: ids.slice(10, 45) };

describe('Copa América', () => {
  it.each([true, false])('plays a 16-team final tournament (Gold Cup selection: %s)', manual => {
    const qualified = manual ? field.CONCACAF.slice(-6) : undefined;
    const model = stockModel();
    const { comp } = addCompetition(model, model.rootId, copaAmericaFromTeams(9350, { ...field, qualified }));
    const season = simulate(model, db, { seasons: 1, seed: 2028 }).seasons[0]!;
    const games = season.matches.filter(m => m.comp === comp);
    const finals = games.filter(m => m.day! >= 901);
    expect(finals).toHaveLength(32);
    expect(season.comps.get(comp)?.champion).toEqual(expect.any(Number));
    const qualifiers = games.filter(m => m.day! < 901);
    const entrants = (games: typeof finals) => new Set(games.flatMap(m => [m.home, m.away]));
    expect(entrants(qualifiers)).toEqual(new Set(manual ? [] : field.CONCACAF));
    const winners = [...new Set(qualifiers.map(m => m.group))].map(id => season.groups.get(id)!.order[0]!);
    expect(entrants(finals)).toEqual(new Set([...field.CONMEBOL, ...(qualified ?? winners)]));
    expect(entrants(finals).size).toBe(16);
  });
  it('requires six eligible distinct Gold Cup qualifiers', () => {
    expect(() => copaAmericaFromTeams(9350, { ...field, qualified: [] })).toThrow(/Select six/);
    expect(() => copaAmericaFromTeams(9350, { ...field, qualified: [field.CONMEBOL[0]!, ...field.CONCACAF.slice(0, 5)] })).toThrow(/Select six/);
  });
});
