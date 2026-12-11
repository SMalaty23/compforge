import { describe, expect, it } from 'vitest';
import { addCompetition, simulate, worldCupFromTeams, type WorldCupTeams } from '../src/index.ts';
import { readRatings } from '../src/simulate/world.ts';
import { loadStockDb, stockModel } from './helpers.ts';

// Stand-in entrants with distinct stock IDs and ratings. The national-team project uses the same template.
const db = loadStockDb();
const ratings = readRatings(db);
const ids = [...ratings.keys()].filter(id => id > 0);
const take = (n: number) => ids.splice(0, n);
const field: WorldCupTeams = { UEFA: take(55), CAF: take(54), AFC: take(46), CONCACAF: take(35), CONMEBOL: take(10), OFC: take(11) };

describe('World Cup regional routes', () => {
  it('rejects missing and duplicate entrants before writing competition rows', () => {
    expect(() => worldCupFromTeams(9400, { ...field, CAF: [] })).toThrow(/CAF needs 54/);
    expect(() => worldCupFromTeams(9400, { ...field, OFC: field.UEFA.slice(0, 11) })).toThrow(/repeated/);
  });

  it.each([1, 27, 2030])('plays qualifying and carries exactly the earned places into the finals (seed %i)', seed => {
    const model = stockModel();
    const { comp } = addCompetition(model, model.rootId, worldCupFromTeams(9400, field));
    const season = simulate(model, db, { seed, seasons: 1 }).seasons[0]!;
    const stage = (short: string) => model.nodes.get(comp)!.children.map(id => model.nodes.get(id)!).find(s => s.short === short)!;
    const orders = (short: string) => stage(short).children.map(id => season.groups.get(id)!.order);
    expect(season.comps.get(comp)?.status).toBe('played');
    const games = season.matches.filter(m => m.comp === comp);
    const entrants = (matches: typeof games) => new Set(matches.flatMap(m => [m.home, m.away]));
    const qualifying = games.filter(m => m.day! < 1627);
    expect(qualifying).toHaveLength(929);
    expect(entrants(qualifying)).toEqual(new Set(Object.values(field).flat()));
    const finals = games.filter(m => m.day! >= 1627);
    expect(finals).toHaveLength(104);
    const winners = orders('INTERF').map(order => order[0]!);
    const direct = ['UEFAPOT1', 'UEFAPOT2', 'CAFPOT', 'AFCPOT', 'CONCACAFPOT', 'CONMEBOLPOT']
      .map(short => orders(short)[0]!);
    direct.push([orders('OFCF')[0]![0]!]);
    expect(direct.map(p => p.length)).toEqual([12, 4, 9, 8, 6, 6, 1]);
    expect(entrants(finals)).toEqual(new Set([...direct.flat(), ...winners]));
    expect(entrants(finals).size).toBe(48);

    const thirds = orders('UEFAQ').map(order => order[2]!);
    const strongest = thirds.slice().sort((a, b) => ratings.get(b)! - ratings.get(a)!).slice(0, 4);
    const playoffTeams = orders('UEFAPSF').flat();
    expect(playoffTeams.filter(t => thirds.includes(t)).map(t => ratings.get(t)).sort())
      .toEqual(strongest.map(t => ratings.get(t)).sort());
    expect(orders('UEFAQ').every(order => playoffTeams.includes(order[1]!))).toBe(true);
  });
});
