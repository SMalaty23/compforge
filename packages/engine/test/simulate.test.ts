/**
 * The season simulator on small worlds that are written out line by line (CLAUDE.md §8):
 * what it plays, what it refuses to make up, and what its dry run catches.
 */
import { describe, expect, it } from 'vitest';
import {
  createRng, plainNames, rankTable, renderText, roundRobin, roundRobinRounds, roundsOn, simFindings, simulate, tableOn,
  type Result, type SimFinding, type SimSeason, type Simulation, type TableRules,
} from '../src/index.ts';
import { World } from './simulate-helpers.ts';

const codes = (findings: readonly SimFinding[], sev?: SimFinding['sev']): string[] =>
  findings.filter((f) => sev === undefined || f.sev === sev).map((f) => f.code);
const run = (world: World, options: Parameters<typeof simulate>[2] = {}): Simulation => simulate(world.model(), world.db(), options);
const text = (world: World, finding: SimFinding): string => renderText(finding.msg, plainNames(world.model()));
const first = (sim: Simulation): SimSeason => sim.seasons[0]!;

describe('random numbers', () => {
  it('gives the same numbers for the same seed and purpose, and others for another', () => {
    const a = createRng(7, 'games', 'UEFA/ENGL/C13/S1/G1');
    const b = createRng(7, 'games', 'UEFA/ENGL/C13/S1/G1');
    const c = createRng(7, 'games', 'UEFA/ENGL/C14/S1/G1');
    const d = createRng(8, 'games', 'UEFA/ENGL/C13/S1/G1');
    const take = (rng: ReturnType<typeof createRng>): number[] => Array.from({ length: 5 }, () => rng.next());
    const numbers = take(a);
    expect(take(b)).toEqual(numbers);
    expect(take(c)).not.toEqual(numbers);
    expect(take(d)).not.toEqual(numbers);
    expect(numbers.every((n) => n >= 0 && n < 1)).toBe(true);
  });

  it('shuffles without losing or repeating anything, and leaves the list alone', () => {
    const list = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffled = createRng(1, 'draw').shuffle(list);
    expect([...shuffled].sort((x, y) => x - y)).toEqual(list);
    expect(list).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shuffled).not.toEqual(list);
  });

  it('draws whole numbers below the limit and goal counts around their mean', () => {
    const rng = createRng(3, 'numbers');
    const ints = Array.from({ length: 200 }, () => rng.int(4));
    expect(new Set(ints)).toEqual(new Set([0, 1, 2, 3]));
    const goals = Array.from({ length: 4000 }, () => rng.poisson(1.5));
    const mean = goals.reduce((sum, g) => sum + g, 0) / goals.length;
    expect(mean).toBeGreaterThan(1.4);
    expect(mean).toBeLessThan(1.6);
    expect(rng.poisson(0)).toBe(0);
  });
});

describe('fixture lists', () => {
  const pairKey = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

  it.each([[4, 2], [20, 2], [12, 3], [6, 1], [18, 4]])('%i clubs, every pair %i times: full rounds, every pair the right number of times', (clubs, meetings) => {
    const list = roundRobin(clubs, meetings);
    const rounds = roundRobinRounds(clubs, meetings);
    expect(rounds).toBe((clubs - 1) * meetings);
    expect(list.length).toBe((clubs * (clubs - 1) / 2) * meetings);
    const met = new Map<string, number>();
    for (const p of list) met.set(pairKey(p.home, p.away), (met.get(pairKey(p.home, p.away)) ?? 0) + 1);
    expect(met.size).toBe(clubs * (clubs - 1) / 2);
    expect([...met.values()].every((n) => n === meetings)).toBe(true);
    for (let round = 0; round < rounds; round++) {
      const playing = list.filter((p) => p.round === round).flatMap((p) => [p.home, p.away]);
      expect(playing.length, `round ${round}`).toBe(clubs);
      expect(new Set(playing).size, `round ${round}`).toBe(clubs);
    }
  });

  it('turns every pairing round when a pair meets a second time', () => {
    const list = roundRobin(6, 2);
    for (const p of list.filter((x) => x.round < 5)) {
      expect(list.filter((x) => x.round >= 5 && x.home === p.away && x.away === p.home).length).toBe(1);
    }
    // Nobody is at home much more often than away.
    for (let club = 0; club < 6; club++) expect(list.filter((p) => p.home === club).length).toBe(5);
  });

  it('lets one club sit out each round when the number is odd', () => {
    const list = roundRobin(5, 1);
    expect(roundRobinRounds(5, 1)).toBe(5);
    expect(list.length).toBe(10);
    for (let round = 0; round < 5; round++) expect(list.filter((p) => p.round === round).length).toBe(2);
  });

  it('can stop after a set number of rounds (the UEFA league phase: 36 clubs, 8 games each)', () => {
    const list = roundRobin(36, 1, 8);
    expect(list.length).toBe(36 * 8 / 2);
    for (let club = 0; club < 36; club++) expect(list.filter((p) => p.home === club || p.away === club).length).toBe(8);
  });
});

describe('tables', () => {
  const rules = (sort: string[], ratings: Record<number, number> = {}): TableRules => ({ win: 3, draw: 1, loss: 0, sort, rating: (team) => ratings[team] ?? null });
  const game = (home: number, away: number, homeGoals: number, awayGoals: number): Result => ({ home, away, homeGoals, awayGoals });

  it('counts points, goals and games', () => {
    const table = rankTable([1, 2, 3], [game(1, 2, 2, 0), game(2, 3, 1, 1), game(3, 1, 0, 1)], rules(['POINTS']));
    expect(table.map((s) => s.team)).toEqual([1, 2, 3]);
    expect(table[0]).toMatchObject({ played: 2, won: 2, drawn: 0, lost: 0, goalsFor: 3, goalsAgainst: 0, points: 6, awayGoals: 1 });
    expect(table[1]).toMatchObject({ played: 2, won: 0, drawn: 1, lost: 1, points: 1 });
  });

  it('applies the keys in the order of standings_sort', () => {
    // 1 and 2 are level on points; 2 has the better goal difference, 1 has scored more.
    const games = [game(1, 3, 4, 3), game(2, 3, 2, 0), game(1, 2, 1, 1)];
    expect(rankTable([1, 2, 3], games, rules(['POINTS', 'GOALDIFF', 'GOALSFOR'])).map((s) => s.team)).toEqual([2, 1, 3]);
    expect(rankTable([1, 2, 3], games, rules(['POINTS', 'GOALSFOR', 'GOALDIFF'])).map((s) => s.team)).toEqual([1, 2, 3]);
  });

  it('works out head-to-head among the clubs that are level', () => {
    // 1, 2 and 3 all end on 6 points. Among them: 1 beat 2, 2 beat 3, 3 beat 1, so they are level again,
    // and goal difference among them decides: 2 (+2), 1 (0), 3 (-2).
    const games = [
      game(1, 2, 1, 0), game(2, 3, 3, 0), game(3, 1, 2, 1),
      game(1, 4, 1, 0), game(2, 4, 1, 0), game(3, 4, 6, 0),
    ];
    expect(rankTable([1, 2, 3, 4], games, rules(['POINTS', 'H2HPOINTS', 'H2HGOALDIFF'])).map((s) => s.team)).toEqual([2, 1, 3, 4]);
    // Without head-to-head, overall goal difference puts 3 first.
    expect(rankTable([1, 2, 3, 4], games, rules(['POINTS', 'GOALDIFF'])).map((s) => s.team)).toEqual([3, 2, 1, 4]);
  });

  it('keeps the order the clubs came in when nothing separates them, and skips keys it has no numbers for', () => {
    expect(rankTable([5, 3, 9], [], rules(['POINTS', 'UEFACOEF', 'COUNTRY'])).map((s) => s.team)).toEqual([5, 3, 9]);
    expect(rankTable([5, 3, 9], [], rules(['PREVRANK'])).map((s) => s.team)).toEqual([5, 3, 9]);
    expect(rankTable([5, 3, 9], [], rules(['TEAMRATING'], { 5: 60, 3: 80, 9: 70 })).map((s) => s.team)).toEqual([3, 9, 5]);
  });

  it('starts from what a club brings along', () => {
    const start = new Map([[2, { team: 2, played: 3, won: 3, drawn: 0, lost: 0, goalsFor: 6, goalsAgainst: 0, awayGoals: 2, points: 9 }]]);
    const table = rankTable([1, 2], [game(1, 2, 1, 0)], rules(['POINTS']), start);
    expect(table.map((s) => [s.team, s.points, s.played])).toEqual([[2, 9, 4], [1, 3, 1]]);
  });
});

/** Two leagues of four, one above the other: the last of the top goes down, the first of the second comes up. */
function pyramid(): { world: World; top: ReturnType<World['league']>; second: ReturnType<World['league']> } {
  const world = new World();
  const top = world.league(13, 4);
  world.set(top.comp, 'info_league_releg', 14).set(top.group, 'info_slot_champ', 1).set(top.group, 'info_slot_releg', 4);
  world.task(top.comp, 'end', 'UpdateTable', top.comp, top.group, 1, 1);
  const second = world.league(14, 4);
  world.set(second.comp, 'info_league_promo', 13).set(second.group, 'info_slot_promo', 1);
  world.clubs(13, 101, 4, 80).clubs(14, 201, 4, 60);
  return { world, top, second };
}

describe('a league season', () => {
  it('plays every game once, on the days of its calendar', () => {
    const { world, top } = pyramid();
    const season = first(run(world));
    const games = season.matches.filter((m) => m.group === top.group);
    expect(games.length).toBe(12);
    expect(new Set(games.map((m) => m.round))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    for (const m of games) expect(m.day).toBe(7 + (m.round - 1) * 7);
    for (const team of [101, 102, 103, 104]) {
      expect(games.filter((m) => m.home === team).length).toBe(3);
      expect(games.filter((m) => m.away === team).length).toBe(3);
    }
    expect(season.matches.map((m) => m.day)).toEqual([...season.matches.map((m) => m.day)].sort((a, b) => a! - b!));
  });

  it('makes a table that adds up', () => {
    const { world, top } = pyramid();
    const group = first(run(world)).groups.get(top.group)!;
    const table = group.table!;
    expect(group.kind).toBe('table');
    expect(table.map((s) => s.team)).toEqual(group.order);
    expect(table.every((s) => s.played === 6 && s.won + s.drawn + s.lost === 6 && s.points === 3 * s.won + s.drawn)).toBe(true);
    expect(table.reduce((sum, s) => sum + s.goalsFor, 0)).toBe(table.reduce((sum, s) => sum + s.goalsAgainst, 0));
    expect(table.map((s) => s.points)).toEqual([...table.map((s) => s.points)].sort((a, b) => b - a));
    expect({ first: group.firstDay, last: group.lastDay, seated: group.seatedDay }).toEqual({ first: 7, last: 42, seated: null });
  });

  it('is the same season for the same seed, and another for another', () => {
    const { world } = pyramid();
    const scores = (sim: Simulation): string => first(sim).matches.map((m) => `${m.home}-${m.away}:${m.goals.join('-')}`).join(' ');
    expect(scores(run(world, { seed: 5 }))).toBe(scores(run(world, { seed: 5 })));
    expect(scores(run(world, { seed: 5 }))).not.toBe(scores(run(world, { seed: 6 })));
  });

  it('does not change the results of one competition when another is added', () => {
    const { world, top } = pyramid();
    const before = first(run(world)).matches.filter((m) => m.group === top.group).map((m) => `${m.home}-${m.away}:${m.goals.join('-')}`);
    const extra = world.league(15, 4);
    world.clubs(15, 301, 4);
    const after = first(run(world)).matches.filter((m) => m.group === top.group).map((m) => `${m.home}-${m.away}:${m.goals.join('-')}`);
    expect(after).toEqual(before);
    expect(first(run(world)).comps.get(extra.comp)?.status).toBe('played');
  });

  it('lets the stronger side win more often', () => {
    const world = new World();
    const league = world.league(13, 2, 4);
    world.club(1, 13, 1, 90).club(2, 13, 2, 50);
    let strong = 0;
    for (let seed = 1; seed <= 40; seed++) {
      if (first(simulate(world.model(), world.db(), { seed, seasons: 1 })).groups.get(league.group)!.order[0] === 1) strong++;
    }
    expect(strong).toBeGreaterThan(34);
  });

  it('names the champion and writes the final table for next season', () => {
    const { world, top } = pyramid();
    const sim = run(world);
    const season = first(sim);
    const champion = season.groups.get(top.group)!.order[0]!;
    expect(season.comps.get(top.comp)).toMatchObject({ status: 'played', reason: null, champion });
    expect(season.end.tables.get(top.comp)).toEqual([champion]);
    expect(sim.seasons[1]!.start).toBe(season.end);
  });
});

describe('promotion and relegation', () => {
  it('moves the clubs in the promotion and relegation places, and keeps every league its size', () => {
    const { world, top, second } = pyramid();
    const sim = run(world);
    const season = first(sim);
    const down = season.groups.get(top.group)!.order[3]!;
    const up = season.groups.get(second.group)!.order[0]!;
    expect(season.moves).toEqual([
      { team: down, from: 13, to: 14, kind: 'relegated', group: top.group, position: 4 },
      { team: up, from: 14, to: 13, kind: 'promoted', group: second.group, position: 1 },
    ]);
    expect(season.end.leagues.get(13)!.length).toBe(4);
    expect(season.end.leagues.get(14)!.length).toBe(4);
    // The club that came up is at the bottom of the upper list, the one that came down at the top of the lower.
    expect(season.end.leagues.get(13)).toEqual([...season.groups.get(top.group)!.order.slice(0, 3), up]);
    expect(season.end.leagues.get(14)).toEqual([down, ...season.groups.get(second.group)!.order.slice(1)]);
    expect(codes(simFindings(sim))).toEqual([]);

    // The second season is played with the clubs where the first one left them.
    const next = sim.seasons[1]!;
    expect(new Set(next.groups.get(top.group)!.seats)).toEqual(new Set(season.end.leagues.get(13)));
    expect(new Set(next.groups.get(second.group)!.seats)).toEqual(new Set(season.end.leagues.get(14)));
    expect(next.matches.length).toBe(24);
  });

  it('catches a league that does not keep its size, and shows what that does to the season after', () => {
    const { world, top, second } = pyramid();
    world.set(top.group, 'info_slot_releg', 3); // two go down, one comes up
    const sim = run(world);
    const [one, two] = sim.seasons as [SimSeason, SimSeason];
    expect(codes(one.findings)).toEqual(['tier.unbalanced', 'tier.unbalanced']);
    expect(one.findings.map((f) => text(world, f))).toEqual([
      'league 13 has 4 clubs this season and would have 3 next season: 1 come up and 2 go down.',
      'league 14 has 4 clubs this season and would have 5 next season: 2 come down and 1 go up.',
    ]);
    expect(one.findings.every((f) => f.sev === 'error')).toBe(true);
    // Next season the top table has a place nobody fills, and the second league a club with no place.
    expect(two.comps.get(top.comp)?.status).toBe('unfinished');
    expect(two.findings.filter((f) => f.comp === top.comp).map((f) => text(world, f))).toEqual(['Nothing fills place 4 of C13/S1/G1.']);
    expect(two.findings.filter((f) => f.comp === second.comp).map((f) => f.code)).toEqual(['fill.overflow']);
    expect(two.comps.get(second.comp)?.status).toBe('played');
  });

  it('sends the winner of a play-off up: the play-off is its own competition, fed across competitions', () => {
    const { world, top, second } = pyramid();
    // Second and third of the lower league play off; the winner goes up as well, so two go down.
    world.set(top.group, 'info_slot_releg', 3);
    const playoff = world.comp(414, 'PLAYOFF');
    world.set(playoff, 'info_league_promo', 13);
    const final = world.tie(world.stage(playoff, 'S1', 'KO1LEG'), 'G1', [60]);
    world.set(final, 'info_slot_promo', 1);
    world.advance(second.group, 2, final, 1).advance(second.group, 3, final, 2);

    const sim = run(world);
    const season = first(sim);
    const table = season.groups.get(second.group)!.order;
    const tie = season.groups.get(final)!;
    expect(tie.kind).toBe('tie');
    expect(tie.seats).toEqual([table[1], table[2]]);
    expect(tie.seatedDay).toBe(42);
    expect(tie.firstDay).toBe(60);
    const game = season.matches.find((m) => m.group === final)!;
    // One game: the club in slot 1 is at home.
    expect([game.home, game.away]).toEqual([table[1], table[2]]);
    expect(season.moves.filter((m) => m.kind === 'promoted').map((m) => m.team).sort()).toEqual([table[0], tie.order[0]].sort());
    expect(season.end.leagues.get(13)!.length).toBe(4);
    expect(season.end.leagues.get(14)!.length).toBe(4);
    expect(codes(simFindings(sim))).toEqual([]);
  });
});

describe('knockout ties', () => {
  /** Four clubs of a league drawn into two semi-finals and a final. */
  function cup(legs: 1 | 2 = 1): { world: World; comp: number; pot: number; semis: number[]; final: number } {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const comp = world.comp(201, 'CUP');
    const draw = world.stage(comp, 'S1', 'SETUP');
    world.set(draw, 'advance_randomdraw', 1);
    const pot = world.group(draw, 'G1', 4);
    world.task(comp, 'start', 'FillFromLeague', pot, 13);
    const semiStage = world.stage(comp, 'S2', legs === 1 ? 'KO1LEG' : 'KO2LEGS');
    const semis = [world.tie(semiStage, 'G1', legs === 1 ? [100] : [100, 107]), world.tie(semiStage, 'G2', legs === 1 ? [101] : [101, 108])];
    const final = world.tie(world.stage(comp, 'S3', 'KO1LEG'), 'G1', [120]);
    world.set(final, 'info_slot_champ', 1);
    world.advance(pot, 1, semis[0]!, 1).advance(pot, 2, semis[0]!, 2).advance(pot, 3, semis[1]!, 1).advance(pot, 4, semis[1]!, 2);
    world.advance(semis[0]!, 1, final, 1).advance(semis[1]!, 1, final, 2);
    world.task(comp, 'end', 'UpdateTable', comp, final, 1, 1).task(comp, 'end', 'UpdateTable', comp, final, 2, 2);
    return { world, comp, pot, semis, final };
  }

  it('draws a shuffled pot, plays the ties and sends the winners on', () => {
    const { world, comp, pot, semis, final } = cup();
    const season = first(run(world));
    const drawn = season.groups.get(pot)!;
    expect(drawn.kind).toBe('pot');
    expect(drawn.seats).toEqual([101, 102, 103, 104]);
    expect([...drawn.order].sort()).toEqual([101, 102, 103, 104]);
    expect(season.groups.get(semis[0]!)!.seats).toEqual(drawn.order.slice(0, 2));
    expect(season.groups.get(semis[1]!)!.seats).toEqual(drawn.order.slice(2, 4));
    const last = season.groups.get(final)!;
    expect(last.seats).toEqual([season.groups.get(semis[0]!)!.order[0], season.groups.get(semis[1]!)!.order[0]]);
    expect(season.comps.get(comp)).toMatchObject({ status: 'played', champion: last.order[0] });
    // Winner and runner-up are written into the cup's table for next season.
    expect(season.end.tables.get(comp)).toEqual(last.order);
    expect(season.matches.filter((m) => m.comp === comp).length).toBe(3);
  });

  it('is drawn differently by another seed', () => {
    const { world, pot } = cup();
    const orders = new Set(Array.from({ length: 12 }, (_, seed) => first(simulate(world.model(), world.db(), { seed, seasons: 1 })).groups.get(pot)!.order.join(',')));
    expect(orders.size).toBeGreaterThan(3);
  });

  it('always has a winner: a level game goes to extra time, then to penalties', () => {
    const { world, comp } = cup();
    let extra = 0;
    let pens = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const season = first(simulate(world.model(), world.db(), { seed, seasons: 1 }));
      for (const m of season.matches.filter((x) => x.comp === comp)) {
        const group = season.groups.get(m.group)!;
        const total = (side: 0 | 1): number => m.goals[side] + (m.extra?.[side] ?? 0) + (m.pens?.[side] ?? 0);
        expect(total(0)).not.toBe(total(1));
        expect(group.order[0]).toBe(total(0) > total(1) ? m.home : m.away);
        if (m.extra) {
          extra++;
          expect(m.goals[0]).toBe(m.goals[1]);
        }
        if (m.pens) {
          pens++;
          expect(m.goals[0] + m.extra![0]).toBe(m.goals[1] + m.extra![1]);
        }
      }
    }
    expect(extra).toBeGreaterThan(10);
    expect(pens).toBeGreaterThan(3);
  });

  it('plays two legs, the club in slot 2 at home first, and adds them up', () => {
    const { world, semis } = cup(2);
    for (let seed = 1; seed <= 30; seed++) {
      const season = first(simulate(world.model(), world.db(), { seed, seasons: 1 }));
      const tie = season.groups.get(semis[0]!)!;
      const [one, two] = season.matches.filter((m) => m.group === semis[0]) as [typeof season.matches[0], typeof season.matches[0]];
      expect([one.leg, one.day, two.leg, two.day]).toEqual([1, 100, 2, 107]);
      // CONFIRMED (Samer): over two legs the club in slot 2 is at home first, the one in slot 1 in the return.
      expect([one.home, one.away]).toEqual([tie.seats[1], tie.seats[0]]);
      expect([two.home, two.away]).toEqual(tie.seats);
      expect(one.extra).toBeUndefined();
      const slotOne = one.goals[1] + two.goals[0] + (two.extra?.[0] ?? 0) + (two.pens?.[0] ?? 0);
      const slotTwo = one.goals[0] + two.goals[1] + (two.extra?.[1] ?? 0) + (two.pens?.[1] ?? 0);
      expect(slotOne).not.toBe(slotTwo);
      expect(tie.order[0]).toBe(slotOne > slotTwo ? tie.seats[0] : tie.seats[1]);
    }
  });

  it('decides a level two-leg tie in the game that is played last, whatever its round number', () => {
    // Stock has ties whose round 1 is on the later day (the UEFA knockout play-off).
    const world = new World();
    world.league(13, 2);
    world.clubs(13, 101, 2);
    const comp = world.comp(201, 'CUP');
    const tie = world.tie(world.stage(comp, 'S1', 'KO2LEGS'), 'G1', [107, 100]);
    world.task(comp, 'start', 'FillWithTeam', tie, 1, 101).task(comp, 'start', 'FillWithTeam', tie, 2, 102);
    let level = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const season = first(simulate(world.model(), world.db(), { seed, seasons: 1 }));
      const [one, two] = season.matches.filter((m) => m.group === tie).sort((a, b) => a.round - b.round) as [typeof season.matches[0], typeof season.matches[0]];
      // Round 1 is the game with the club in slot 2 (102) at home, whichever day it is on.
      expect([one.round, one.day, one.home, two.round, two.day, two.home]).toEqual([1, 107, 102, 2, 100, 101]);
      expect(two.extra).toBeUndefined();
      expect(two.pens).toBeUndefined();
      if (one.goals[0] + two.goals[1] === one.goals[1] + two.goals[0]) {
        level++;
        expect(one.extra).toBeDefined();
      } else {
        expect(one.extra).toBeUndefined();
      }
    }
    expect(level).toBeGreaterThan(5);
  });

  it('draws every club of a pot once when the places are drawn (position 0)', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const comp = world.comp(201, 'CUP');
    const pot = world.group(world.stage(comp, 'S1', 'SETUP'), 'G1', 4);
    world.task(comp, 'start', 'FillFromLeague', pot, 13);
    const stage = world.stage(comp, 'S2', 'KO1LEG');
    const ties = [world.tie(stage, 'G1', [100]), world.tie(stage, 'G2', [100])];
    world.advance(pot, 0, ties[0]!, 1).advance(pot, 0, ties[0]!, 2).advance(pot, 0, ties[1]!, 1).advance(pot, 0, ties[1]!, 2);
    const pairings = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const season = first(simulate(world.model(), world.db(), { seed, seasons: 1 }));
      const seats = ties.flatMap((t) => season.groups.get(t)!.seats);
      expect([...seats].sort()).toEqual([101, 102, 103, 104]);
      pairings.add(seats.join(','));
    }
    expect(pairings.size).toBeGreaterThan(4);
  });
});

describe('a split league', () => {
  it('starts the second stage from the first: the whole record, or a share of the points', () => {
    const build = (keep: (world: World, second: number, firstStage: number) => void): { world: World; firstGroup: number; top: number } => {
      const world = new World();
      const league = world.league(50, 4);
      world.clubs(50, 1, 4);
      const stage = world.stage(league.comp, 'S2', 'LEAGUE');
      const top = world.group(stage, 'G1', 2);
      world.set(top, 'num_games', 1).day(stage, 60, 1);
      world.advance(league.group, 1, top, 1).advance(league.group, 2, top, 2);
      keep(world, top, league.stage);
      return { world, firstGroup: league.group, top };
    };

    const whole = build((world, top, stage) => world.set(top, 'advance_standingskeep', stage));
    const a = first(run(whole.world));
    const before = new Map(a.groups.get(whole.firstGroup)!.table!.map((s) => [s.team, s]));
    for (const row of a.groups.get(whole.top)!.table!) {
      expect(row.played).toBe(7);
      expect(row.points).toBeGreaterThanOrEqual(before.get(row.team)!.points);
      expect(row.goalsFor).toBeGreaterThanOrEqual(before.get(row.team)!.goalsFor);
    }

    const half = build((world, top, stage) => world.set(top, 'advance_pointskeep', stage).set(top, 'advance_pointskeeppercentage', 50).set(top, 'advance_pointskeeprounding', 'UP'));
    const b = first(run(half.world));
    const earlier = new Map(b.groups.get(half.firstGroup)!.table!.map((s) => [s.team, s]));
    const game = b.matches.find((m) => m.group === half.top)!;
    for (const row of b.groups.get(half.top)!.table!) {
      const own = row.team === game.home ? game.goals[0] : game.goals[1];
      const other = row.team === game.home ? game.goals[1] : game.goals[0];
      const won = own > other ? 3 : own === other ? 1 : 0;
      expect(row.played).toBe(1);
      expect(row.points).toBe(Math.ceil(earlier.get(row.team)!.points / 2) + won);
    }
  });
});

describe('what the dry run catches', () => {
  it('a place that nobody fills', () => {
    const world = new World();
    const league = world.league(13, 4);
    world.clubs(13, 101, 3);
    const sim = run(world, { seasons: 1 });
    expect(first(sim).findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([['error', 'slot.empty', 'Nothing fills place 4 of C13/S1/G1.']]);
    expect(first(sim).comps.get(league.comp)).toMatchObject({ status: 'unfinished', champion: null });
    expect(first(sim).matches).toEqual([]);
  });

  it('a place that two things fill', () => {
    const { world, second } = pyramid();
    const playoff = world.comp(414, 'PLAYOFF');
    const final = world.tie(world.stage(playoff, 'S1', 'KO1LEG'), 'G1', [60]);
    world.advance(second.group, 2, final, 1).advance(second.group, 3, final, 2).advance(second.group, 4, final, 2);
    const findings = first(run(world, { seasons: 1 })).findings;
    expect(findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['error', 'slot.twice', 'Place 2 of C414/S1/G1 is filled twice: by a start task and by advancement, or by two advancement rows.'],
    ]);

    // A start task and advancement into the same place: the task's club is there first.
    const named = pyramid();
    const cup = named.world.comp(201, 'SUPERCUP');
    const tie = named.world.tie(named.world.stage(cup, 'S1', 'KO1LEG'), 'G1', [60]);
    named.world.task(cup, 'start', 'FillWithTeam', tie, 1, 101).task(cup, 'start', 'FillWithTeam', tie, 2, 102);
    named.world.advance(named.second.group, 1, tie, 2);
    const again = first(run(named.world, { seasons: 1 }));
    expect(again.findings.map((f) => f.code)).toEqual(['slot.twice']);
    expect(again.groups.get(tie)!.seats).toEqual([101, 102]);
  });

  it('a league with more clubs than its table has places', () => {
    const world = new World();
    const league = world.league(13, 4);
    world.clubs(13, 101, 5);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['error', 'fill.overflow', 'league 13 has 5 clubs and C13/S1/G1 has room for 4: team 105 has no place.'],
    ]);
    expect(season.groups.get(league.group)!.seats).toEqual([101, 102, 103, 104]);
  });

  it('a club that is in one group twice', () => {
    const world = new World();
    const league = world.league(13, 2);
    world.club(7, 13, 1);
    const comp = world.comp(201, 'SUPERCUP');
    const final = world.tie(world.stage(comp, 'S1', 'KO1LEG'), 'G1', [3]);
    world.task(comp, 'start', 'FillWithTeam', final, 1, 7).task(comp, 'start', 'FillWithTeam', final, 2, 7);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings.filter((f) => f.comp === comp).map((f) => text(world, f))).toEqual(['team 7 is in C201/S1/G1 twice.']);
    expect(season.comps.get(league.comp)?.status).toBe('unfinished');
  });

  it('a round with no line in the calendar, and a calendar with too few rounds', () => {
    const world = new World();
    const comp = world.comp(13, 'LEAGUE');
    const stage = world.stage(comp, 'S1', 'LEAGUE');
    const group = world.group(stage, 'G1', 4);
    world.set(group, 'num_games', 2).task(comp, 'start', 'FillFromLeague', group, 13).clubs(13, 1, 4);
    expect(first(run(world, { seasons: 1 })).findings.map((f) => text(world, f))).toEqual(['C13/S1/G1 has 12 games to play and no line in schedule.txt.']);
    expect(first(run(world, { seasons: 1 })).matches.every((m) => m.day === null && m.time === null)).toBe(true);

    for (let round = 1; round <= 4; round++) world.day(stage, round * 7, round);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings.map((f) => [f.sev, text(world, f)])).toEqual([['error', 'C13/S1/G1 needs 6 rounds (4 clubs, every pair 2 times) and its calendar has 4.']]);
    expect(season.matches.filter((m) => m.day === null).length).toBe(4);
    expect(season.comps.get(comp)?.status).toBe('played');
  });

  it('more games in a round than its lines take', () => {
    const world = new World();
    const comp = world.comp(13, 'LEAGUE');
    const stage = world.stage(comp, 'S1', 'LEAGUE');
    const group = world.group(stage, 'G1', 4);
    world.set(group, 'num_games', 1).task(comp, 'start', 'FillFromLeague', group, 13).clubs(13, 1, 4);
    world.day(stage, 7, 1, 1).day(stage, 14, 2, 2).day(stage, 21, 3, 2);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([['warn', 'calendar.full', 'C13/S1: round 1 has more games than its lines in schedule.txt take.']]);
  });

  it('a round that is played before its clubs are known', () => {
    const { world, second } = pyramid();
    const playoff = world.comp(414, 'PLAYOFF');
    const final = world.tie(world.stage(playoff, 'S1', 'KO1LEG'), 'G1', [41]);
    world.advance(second.group, 2, final, 1).advance(second.group, 3, final, 2);
    const findings = first(run(world, { seasons: 1 })).findings;
    expect(findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['warn', 'calendar.order', 'C414/S1/G1 starts on day 41, but who plays in it is only known after day 42.'],
    ]);
  });

  it('a club with two games on one day, and a spare line of the round is used to avoid it', () => {
    const world = new World();
    world.league(13, 4, 1);
    world.clubs(13, 101, 4);
    const comp = world.comp(201, 'CUP');
    const stage = world.stage(comp, 'S1', 'KO1LEG');
    const tie = world.group(stage, 'G1', 2);
    world.task(comp, 'start', 'FillWithTeam', tie, 1, 101).task(comp, 'start', 'FillWithTeam', tie, 2, 102);
    world.day(tie, 7, 1, 1);
    const clash = first(run(world, { seasons: 1 })).findings;
    // A note, not a warning (Samer): stock has such days itself.
    expect(clash.map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['info', 'clash', 'team 101 and team 102 have two games on day 7: one in C13 and one in C201.'],
    ]);

    // With a second line on another day the cup tie moves there, and nothing clashes.
    world.day(tie, 9, 1, 1);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings).toEqual([]);
    expect(season.matches.find((m) => m.group === tie)?.day).toBe(9);
  });

  it('advancement that takes a place the group does not have', () => {
    const { world, second } = pyramid();
    const playoff = world.comp(414, 'PLAYOFF');
    const final = world.tie(world.stage(playoff, 'S1', 'KO1LEG'), 'G1', [60]);
    world.advance(second.group, 2, final, 1).advance(second.group, 5, final, 2);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['error', 'adv.nobody', 'Advancement takes place 5 of C14/S1/G1, which holds 4 clubs.'],
      ['error', 'unfinished', 'C414 could not be played to the end. C414/S1/G1 never got all its clubs: place 2 stayed empty.'],
    ]);
    expect(season.comps.get(playoff)).toMatchObject({ status: 'unfinished', reason: '{obj:' + final + '} never got all its clubs: place 2 stayed empty.' });
  });
});

describe('rules that are not known are not made up', () => {
  it('leaves out a competition whose clubs come by coefficient rank, and whatever waits for it', () => {
    const { world, top } = pyramid();
    const europe = world.comp(223, 'CUP', 1);
    const pot = world.group(world.stage(europe, 'S1', 'SETUP'), 'G1', 2);
    world.task(europe, 'start', 'FillFromTopCoefficientCountry', pot, 1, 2, 2);
    const final = world.tie(world.stage(europe, 'S2', 'KO1LEG'), 'G1', [200]);
    world.advance(pot, 1, final, 1).advance(pot, 2, final, 2);
    const superCup = world.comp(232, 'SUPERCUP', 1);
    const game = world.tie(world.stage(superCup, 'S1', 'KO1LEG'), 'G1', [210]);
    world.advance(final, 1, game, 1).advance(final, 2, game, 2);

    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(europe)).toMatchObject({ status: 'not-run', champion: null });
    expect(season.comps.get(superCup)?.status).toBe('not-run');
    expect(season.comps.get(top.comp)?.status).toBe('played');
    expect(season.findings.map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['info', 'not-run', 'C223 was not played. Its clubs come by country coefficient rank, and no file says which rank a country holds (open question 5).'],
      ['info', 'not-run', 'C232 was not played. It waits for clubs from C223, which is not played.'],
    ]);
    expect(season.matches.every((m) => m.comp !== europe && m.comp !== superCup)).toBe(true);
    expect(season.groups.get(final)).toMatchObject({ seats: [null, null], order: [] });
  });

  it('does not play a pre-season tournament or friendlies: the game picks who plays', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const tournament = world.node(6, 'C90001', 1);
    const group = world.group(tournament, 'G1', 4);
    world.set(group, 'match_stagetype', 'LEAGUE').set(group, 'num_limited_games', 3).day(group, 3, 1).day(group, 4, 2).day(group, 5, 3);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(tournament)?.status).toBe('not-run');
    expect(season.findings.map((f) => [f.sev, text(world, f)])).toEqual([
      ['info', 'C90001 was not played. The game itself picks who plays here (a pre-season tournament or friendlies). Nothing in compdata fills it.'],
    ]);
  });

  it('does not make up a fixture list for a table without num_games', () => {
    const world = new World();
    const league = world.league(39, 4);
    world.clubs(39, 1, 4);
    const model = world.model();
    model.rows.settings = model.rows.settings.filter((r) => r[1] !== 'num_games');
    model._idx = null;
    const season = simulate(model, world.db(), { seasons: 1 }).seasons[0]!;
    expect(season.comps.get(league.comp)?.status).toBe('not-run');
    expect(season.comps.get(league.comp)?.reason).toContain('How the fixtures of {obj:' + league.group + '} are made is not known');
  });

  it('does not guess which clubs a second number of FillFromLeague picks (the MLS conferences)', () => {
    const world = new World();
    const comp = world.comp(39, 'LEAGUE');
    const stage = world.stage(comp, 'S1', 'LEAGUE');
    const east = world.group(stage, 'G1', 2);
    const west = world.group(stage, 'G2', 2);
    world.set(east, 'num_games', 2).set(west, 'num_games', 2).day(stage, 7, 1).day(stage, 14, 2);
    world.task(comp, 'start', 'FillFromLeague', east, 39, 1).task(comp, 'start', 'FillFromLeague', west, 39, 2).clubs(39, 1, 4);
    const season = first(run(world, { seasons: 1 }));
    expect(season.findings.map((f) => text(world, f))).toEqual([
      'C39 was not played. Which clubs of league 39 go into C39/S1/G1 is not known: FillFromLeague has a second number here, 1 (open question 7).',
    ]);
  });

  /** A cup whose pot is read place by place: places 1 and 2 meet, the winner meets nobody else. */
  function seededCup(places: number, task = 'FillFromLeague'): { world: World; comp: number; pot: number; tie: number } {
    const world = new World();
    world.league(13, 4);
    // Ids and table places run against each other, so the order that is read is the table's.
    world.club(104, 13, 1).club(103, 13, 2).club(102, 13, 3).club(101, 13, 4);
    const comp = world.comp(219, 'CUP');
    const pot = world.group(world.stage(comp, 'S1', 'SETUP'), 'G1', places);
    world.task(comp, 'start', task, pot, 13);
    const tie = world.tie(world.stage(comp, 'S2', 'KO1LEG'), 'G1', [100]);
    world.advance(pot, 1, tie, 1).advance(pot, 2, tie, 2);
    return { world, comp, pot, tie };
  }

  it('seats the clubs of a league in a pot by their table order (CONFIRMED, Samer)', () => {
    const { world, comp, pot, tie } = seededCup(4);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('played');
    expect(season.groups.get(pot)!.seats).toEqual([104, 103, 102, 101]);
    // Places 1 and 2 of the pot are read one by one: the top two of the table meet.
    expect(season.groups.get(tie)!.seats).toEqual([104, 103]);
    expect(season.findings).toEqual([]);
  });

  it.each(['FillFromLeague', 'FillFromLeagueInOrder'])('a pot with fewer places than the league has clubs takes the top of the table (%s)', (task) => {
    const { world, comp, pot, tie } = seededCup(2, task);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('played');
    expect(season.groups.get(pot)!.seats).toEqual([104, 103]);
    expect(season.groups.get(tie)!.seats).toEqual([104, 103]);
    // Nothing to report: a pot is not a league's own table, where every club must have a place.
    expect(season.findings).toEqual([]);
  });

  it('seats a pot by the table the season before left', () => {
    const { world, pot } = seededCup(2);
    const [one, two] = run(world).seasons as [SimSeason, SimSeason];
    const league = [...one.groups.values()].find((g) => g.kind === 'table')!;
    expect(one.end.leagues.get(13)).toEqual(league.order);
    expect(two.groups.get(pot)!.seats).toEqual(league.order.slice(0, 2));
  });

  it('does not mind the order of a pot that is shuffled, or whose clubs all go into one table', () => {
    const world = new World();
    world.league(13, 4);
    world.clubs(13, 101, 4);
    const comp = world.comp(219, 'CUP');
    const pot = world.group(world.stage(comp, 'S1', 'SETUP'), 'G1', 4);
    world.task(comp, 'start', 'FillFromLeague', pot, 13);
    const stage = world.stage(comp, 'S2', 'LEAGUE');
    const group = world.group(stage, 'G1', 4);
    world.set(group, 'num_games', 1).day(stage, 100, 1).day(stage, 107, 2).day(stage, 114, 3);
    for (let place = 1; place <= 4; place++) world.advance(pot, place, group, place);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('played');
    expect(season.findings).toEqual([]);
  });

  /**
   * A super cup of last season's league champion and cup winner. `league` and `cupTable` are
   * last season's tables, the champion first. With `backup` the league is asked first, and the
   * cup second by a row that names the league as its backup (FillFromCompTableBackupLeague).
   */
  function superCup(league: readonly number[], cupTable: readonly number[], backup = false): { world: World; comp: number; tie: number; league: number; cup: number; final: number } {
    const world = new World();
    const top = world.league(13, 4);
    world.clubs(13, 101, 4).lastSeason(top.comp, league);
    world.task(top.comp, 'end', 'UpdateTable', top.comp, top.group, 1, 1).task(top.comp, 'end', 'UpdateTable', top.comp, top.group, 2, 2);
    const cup = world.comp(201, 'CUP');
    const final = world.tie(world.stage(cup, 'S1', 'KO1LEG'), 'G1', [90]);
    world.task(cup, 'start', 'FillWithTeam', final, 1, 101).task(cup, 'start', 'FillWithTeam', final, 2, 102);
    world.lastSeason(cup, cupTable);
    const comp = world.comp(228, 'SUPERCUP');
    const tie = world.tie(world.stage(comp, 'S1', 'KO1LEG'), 'G1', [1]);
    if (backup) world.task(comp, 'start', 'FillFromCompTable', tie, top.comp, 1).task(comp, 'start', 'FillFromCompTableBackupLeague', tie, cup, 13, 1);
    else world.task(comp, 'start', 'FillFromCompTable', tie, cup, 1).task(comp, 'start', 'FillFromCompTable', tie, top.comp, 1);
    return { world, comp, tie, league: top.comp, cup, final };
  }

  it('seats the first clubs of last season\'s tables (FillFromCompTable)', () => {
    const { world, comp, tie } = superCup([103, 104], [102, 101]);
    const season = first(run(world, { seasons: 1 }));
    expect(season.groups.get(tie)!.seats).toEqual([102, 103]);
    expect(season.comps.get(comp)?.status).toBe('played');
    expect(season.findings).toEqual([]);
  });

  it.each([[false, 'two plain rows'], [true, 'the cup\'s row names a backup league']])('the second season reads the tables the first one wrote (ENTRY.md section 8; %s: %s)', (backup) => {
    const doubles = new Set<boolean>();
    for (let seed = 1; seed <= 12; seed++) {
      // As above, with the two finalists of the cup written into its table when a season ends.
      const { world, comp, tie, league, cup, final } = superCup([103, 104], [102, 101], backup);
      world.task(cup, 'end', 'UpdateTable', cup, final, 1, 1).task(cup, 'end', 'UpdateTable', cup, final, 2, 2);
      const [one, two] = run(world, { seed, seasons: 2 }).seasons;
      const [winner, loser] = one!.groups.get(final)!.order;
      const [champion, second] = one!.end.tables.get(league)!;
      expect(one!.end.tables.get(cup)).toEqual([winner, loser]);
      const double = champion === winner;
      // Two plain rows: the winner of the first season's cup against its champion, and the runner-up of the cup when one club won both.
      // A row with a backup league: the champion against the cup's winner, and the league's second club when one club won both.
      const seats = backup ? [champion, double ? second : winner] : [winner, double ? loser : champion];
      expect(two!.groups.get(tie)!.seats, `seed ${seed}`).toEqual(seats);
      expect(codes(two!.findings.filter((f) => f.comp === comp)), `seed ${seed}`).toEqual(double ? ['fallback'] : []);
      doubles.add(double);
    }
    // Both happen in these twelve runs: a season with a double winner, and one without.
    expect(doubles).toEqual(new Set([true, false]));
  });

  it('a double winner: the cup\'s runner-up takes the place (CONFIRMED, Samer, 30 Nov 2026)', () => {
    // 103 won the league and the cup; 101 lost the cup final, 104 was second in the league.
    const { world, comp, tie } = superCup([103, 104], [103, 101]);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('played');
    expect(season.groups.get(tie)!.seats).toEqual([103, 101]);
    expect(season.findings.filter((f) => f.comp === comp).map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['info', 'fallback', 'C228/S1/G1: team 103 were named twice, so the place went to team 101, the next club in last season\'s table of C201.'],
    ]);
  });

  it('a double winner where the cup\'s row names a backup league: that league\'s next club takes the place (CONFIRMED, Samer, 5 Dec 2026)', () => {
    // As above, but the league is asked first, and the cup by a row that names the league as its backup.
    const { world, comp, tie } = superCup([103, 104], [103, 101], true);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('played');
    // 104, second in the league, and not 101, who lost the cup final.
    expect(season.groups.get(tie)!.seats).toEqual([103, 104]);
    expect(season.findings.filter((f) => f.comp === comp).map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['info', 'fallback', 'C228/S1/G1: team 103 were in already, so the place went to team 104, the best-placed club of league 13 that was not in.'],
    ]);
  });

  /**
   * The Supercopa's shape: a pot of four, the cup's two finalists first (its fill names the
   * league as backup), then the league's top two. Places 1 v 4 and 3 v 2 meet.
   */
  function fourClubSuperCup(league: readonly number[], cupTable: readonly number[], withBackup = true): { world: World; comp: number; pot: number; semis: number[] } {
    const world = new World();
    const top = world.league(13, 6);
    world.clubs(13, 101, 6).lastSeason(top.comp, league);
    const cup = world.comp(201, 'CUP');
    const final = world.tie(world.stage(cup, 'S1', 'KO1LEG'), 'G1', [90]);
    world.task(cup, 'start', 'FillWithTeam', final, 1, 101).task(cup, 'start', 'FillWithTeam', final, 2, 102);
    world.lastSeason(cup, cupTable);
    const comp = world.comp(228, 'SUPERCUP');
    const pot = world.group(world.stage(comp, 'S1', 'SETUP'), 'G1', 4);
    if (withBackup) world.task(comp, 'start', 'FillFromCompTableBackupLeague', pot, cup, 13, 2);
    else world.task(comp, 'start', 'FillFromCompTable', pot, cup, 2);
    world.task(comp, 'start', 'FillFromCompTable', pot, top.comp, 2);
    const stage = world.stage(comp, 'S2', 'KO1LEG');
    const semis = [world.tie(stage, 'G1', [1]), world.tie(stage, 'G2', [2])];
    world.advance(pot, 1, semis[0]!, 1).advance(pot, 4, semis[0]!, 2).advance(pot, 3, semis[1]!, 1).advance(pot, 2, semis[1]!, 2);
    return { world, comp, pot, semis };
  }

  it('when the cup has nobody left to give, the backup league gives its next club of last season (CONFIRMED, Samer)', () => {
    // 105 won the cup against 103; the league ended 105, 106, 104. So 105 is named twice and both finalists are in.
    const { world, comp, pot } = fourClubSuperCup([105, 106, 104], [105, 103]);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('played');
    // "The league's next club" is the third of last season's final table, 104: not 101, the top of the table as this season starts.
    expect(season.groups.get(pot)!.seats).toEqual([105, 103, 106, 104]);
    expect(season.findings.filter((f) => f.comp === comp).map((f) => [f.sev, f.code, text(world, f)])).toEqual([
      ['info', 'fallback', 'C228/S1/G1: team 105 were named twice, so the place went to team 104, the best-placed club of league 13 that was not in, because C201 had nobody left to give.'],
    ]);
  });

  it('the club that comes in takes the next free place, after the clubs that were named once (CONFIRMED, Samer)', () => {
    // His example, 2 Dec 2026: Barcelona (105) win the Copa against Athletic (103) and LaLiga, with
    // Real Madrid (106) second and Atlético (104) third. Barcelona meet Atlético.
    const { world, pot, semis } = fourClubSuperCup([105, 106, 104], [105, 103]);
    const season = first(run(world, { seasons: 1 }));
    // Real Madrid keep moving up into place 3; Atlético, who come in, take place 4.
    expect(season.groups.get(pot)!.seats).toEqual([105, 103, 106, 104]);
    // Places 1 v 4 and 3 v 2, as the Supercopa is wired in stock.
    expect(season.groups.get(semis[0]!)!.seats).toEqual([105, 104]);
    expect(season.groups.get(semis[1]!)!.seats).toEqual([106, 103]);
  });

  it('seats a pot by the table as it stands when the season starts, not by last season\'s finish (CONFIRMED, Samer)', () => {
    // The league's table as the season starts runs 104, 103, 102, 101; last season it ended 101, 102.
    const world = new World();
    const top = world.league(13, 4);
    world.club(104, 13, 1).club(103, 13, 2).club(102, 13, 3).club(101, 13, 4).lastSeason(top.comp, [101, 102]);
    const cup = world.comp(219, 'CUP');
    const pot = world.group(world.stage(cup, 'S1', 'SETUP'), 'G1', 2);
    world.task(cup, 'start', 'FillFromLeague', pot, 13);
    const tie = world.tie(world.stage(cup, 'S2', 'KO1LEG'), 'G1', [100]);
    world.advance(pot, 1, tie, 1).advance(pot, 2, tie, 2);
    expect(first(run(world, { seasons: 1 })).groups.get(pot)!.seats).toEqual([104, 103]);
  });

  it('both finalists are the league\'s top two: the backup league gives two clubs', () => {
    const { world, comp, pot } = fourClubSuperCup([105, 103, 106, 102], [105, 103]);
    const season = first(run(world, { seasons: 1 }));
    expect(season.groups.get(pot)!.seats).toEqual([105, 103, 106, 102]);
    expect(codes(season.findings.filter((f) => f.comp === comp))).toEqual(['fallback', 'fallback']);
  });

  it('where last season\'s final table records no more places, the backup league\'s clubs follow in its table order', () => {
    // The final table names two clubs only, and both are in: 101 leads the league's table as the season starts.
    const { world, pot } = fourClubSuperCup([105, 106], [105, 103]);
    expect(first(run(world, { seasons: 1 })).groups.get(pot)!.seats).toEqual([105, 103, 106, 101]);
  });

  it('does not make up who comes in when the rule gives nobody', () => {
    // The cup has nobody left and its fill names no backup league.
    const noBackup = fourClubSuperCup([105, 106], [105, 103], false);
    const one = first(run(noBackup.world, { seasons: 1 }));
    expect(one.comps.get(noBackup.comp)).toMatchObject({ status: 'not-run', why: 'double-winner' });
    expect(one.findings.filter((f) => f.comp === noBackup.comp).map((f) => text(noBackup.world, f))).toEqual([
      'C228 was not played. team 105 would come into C228/S1/G1 twice, and C201 has nobody left to give, and its fill names no backup league (open question 6).',
    ]);

    // Two league tables name the same club: there is no cup whose runner-up could come.
    const world = new World();
    const top = world.league(13, 4);
    world.clubs(13, 101, 4).lastSeason(top.comp, [103, 104]);
    const other = world.league(15, 4);
    world.clubs(15, 301, 4).lastSeason(other.comp, [103, 301]);
    const comp = world.comp(228, 'SUPERCUP');
    const tie = world.tie(world.stage(comp, 'S1', 'KO1LEG'), 'G1', [1]);
    world.task(comp, 'start', 'FillFromCompTable', tie, top.comp, 1).task(comp, 'start', 'FillFromCompTable', tie, other.comp, 1);
    const two = first(run(world, { seasons: 1 }));
    expect(two.comps.get(comp)).toMatchObject({ status: 'not-run', why: 'double-winner' });
    expect(two.comps.get(comp)?.reason).toContain('of the tables that name the club none is a cup\'s');
  });

  it('does not play a competition whose table of last season has nobody in the place it reads', () => {
    const { world, comp } = superCup([103, 104], [-1, 101]);
    const season = first(run(world, { seasons: 1 }));
    expect(season.comps.get(comp)?.status).toBe('not-run');
    expect(season.comps.get(comp)?.reason).toContain('has no club in place 1');
  });

  it('reads last season\'s table as the season before left it', () => {
    const { world, tie } = superCup([103, 104], [102, 101]);
    const sim = run(world);
    const [one, two] = sim.seasons as [SimSeason, SimSeason];
    const league = [...one.groups.values()].find((g) => g.kind === 'table')!;
    // The cup is not written to its table by any task, so its places are read as they were:
    // 102 won it, and 101 comes in when 102 are the new league champions as well.
    const expected = league.order[0] === 102 ? [102, 101] : [102, league.order[0]];
    expect(two.groups.get(tie)!.seats).toEqual(expected);
  });
});

describe('which season a competition is played in', () => {
  it('follows schedule_year_start and schedule_year_offset', () => {
    const { world, top } = pyramid();
    const worldCup = world.comp(1991, 'INTERCUP', 0);
    world.set(worldCup, 'schedule_year_start', 2027).set(worldCup, 'schedule_year_offset', 2);
    const final = world.tie(world.stage(worldCup, 'S1', 'KO1LEG'), 'G1', [180]);
    world.task(worldCup, 'start', 'FillWithTeam', final, 1, 101).task(worldCup, 'start', 'FillWithTeam', final, 2, 201);
    const sim = run(world, { seasons: 4 });
    expect(sim.seasons.map((s) => s.year)).toEqual([2026, 2027, 2028, 2029]);
    expect(sim.seasons.map((s) => s.comps.get(worldCup)?.status)).toEqual(['not-due', 'played', 'not-due', 'played']);
    expect(sim.seasons.map((s) => s.comps.get(top.comp)?.status)).toEqual(['played', 'played', 'played', 'played']);
    expect(sim.seasons[0]!.comps.get(worldCup)?.reason).toBe('It is next played in 2027.');
    expect(sim.seasons[2]!.comps.get(worldCup)?.reason).toBe('It is next played in 2029.');
    expect(sim.seasons[0]!.groups.has(final)).toBe(false);
  });
});

describe('messages', () => {
  it('puts names where the template has ids', () => {
    const names = { team: (id: number) => `Club ${id}`, object: (id: number) => `Object ${id}`, league: (id: number) => `League ${id}`, day: (day: number) => `day ${day}` };
    expect(renderText('{team:5} beat {team:-2} in {obj:820} of {league:13} on {day:236}.', names)).toBe('Club 5 beat Club -2 in Object 820 of League 13 on day 236.');
    expect(renderText('Nothing to replace {here}.', names)).toBe('Nothing to replace {here}.');
  });
});

describe('why a competition was not played, as a word', () => {
  it('is on the competition, next to the sentence', () => {
    const { world, top } = pyramid();
    const europe = world.comp(223, 'CUP', 1);
    const pot = world.group(world.stage(europe, 'S1', 'SETUP'), 'G1', 2);
    world.task(europe, 'start', 'FillFromTopCoefficientCountry', pot, 1, 2, 2);
    const final = world.tie(world.stage(europe, 'S2', 'KO1LEG'), 'G1', [200]);
    world.advance(pot, 1, final, 1).advance(pot, 2, final, 2);
    const superCup = world.comp(232, 'SUPERCUP', 1);
    const game = world.tie(world.stage(superCup, 'S1', 'KO1LEG'), 'G1', [210]);
    world.advance(final, 1, game, 1).advance(final, 2, game, 2);
    const worldCup = world.comp(1991, 'INTERCUP', 0);
    world.set(worldCup, 'schedule_year_start', 2030);
    const broken = world.league(15, 4);
    world.clubs(15, 301, 3);

    const season = first(run(world, { seasons: 1 }));
    const why = (comp: number): unknown => season.comps.get(comp)?.why;
    expect([why(top.comp), why(europe), why(superCup), why(worldCup), why(broken.comp)]).toEqual([null, 'coefficient', 'waits', 'not-due', 'broken']);
    expect(season.comps.get(broken.comp)?.status).toBe('unfinished');
  });
});

describe('looking back into a season', () => {
  it('gives a table as it stood on a day, and the final table from its last day on', () => {
    const { world, top } = pyramid();
    const model = world.model();
    const season = first(simulate(model, world.db(), { seasons: 1 }));
    const group = season.groups.get(top.group)!;
    const games = season.matches.filter((m) => m.group === top.group);
    // Before a ball is kicked: everyone on nothing, in the order they were seated.
    expect(tableOn(model, group, games, 0)!.map((s) => [s.team, s.played, s.points])).toEqual(group.seats.map((team) => [team, 0, 0]));
    // After three of the six rounds.
    const half = tableOn(model, group, games, 21)!;
    expect(half.every((s) => s.played === 3)).toBe(true);
    expect(half.map((s) => s.points)).toEqual([...half.map((s) => s.points)].sort((a, b) => b - a));
    expect(roundsOn(games, 21)).toEqual({ played: 3, total: 6 });
    // From the last day on it is the final table itself.
    expect(tableOn(model, group, games, 42)).toBe(group.table);
    expect(tableOn(model, group, games, 500)).toBe(group.table);
    expect(roundsOn(games, 42)).toEqual({ played: 6, total: 6 });
    expect(roundsOn(games, 0)).toEqual({ played: 0, total: 6 });
  });

  it('keeps what a split league brought along while its second stage is still to play', () => {
    const world = new World();
    const league = world.league(50, 4);
    world.clubs(50, 1, 4);
    const stage = world.stage(league.comp, 'S2', 'LEAGUE');
    const top = world.group(stage, 'G1', 2);
    world.set(top, 'num_games', 1).set(top, 'advance_standingskeep', league.stage).day(stage, 60, 1);
    world.advance(league.group, 1, top, 1).advance(league.group, 2, top, 2);
    const model = world.model();
    const season = first(simulate(model, world.db(), { seasons: 1 }));
    const group = season.groups.get(top)!;
    const games = season.matches.filter((m) => m.group === top);
    expect(group.start!.map((s) => s.team)).toEqual(group.seats);
    expect(group.start!.every((s) => s.played === 6)).toBe(true);
    // The day before its one game: the records of the first stage, nothing more.
    expect(tableOn(model, group, games, 59)!.map((s) => [s.team, s.played, s.points]).sort()).toEqual(group.start!.map((s) => [s.team, s.played, s.points]).sort());
    expect(tableOn(model, group, games, 60)).toBe(group.table);
    // A group that starts from nothing says so.
    expect(season.groups.get(league.group)!.start).toBeNull();
  });

  it('has no table for a tie', () => {
    const { world, second } = pyramid();
    const playoff = world.comp(414, 'PLAYOFF');
    const final = world.tie(world.stage(playoff, 'S1', 'KO1LEG'), 'G1', [60]);
    world.advance(second.group, 2, final, 1).advance(second.group, 3, final, 2);
    const model = world.model();
    const season = first(simulate(model, world.db(), { seasons: 1 }));
    expect(tableOn(model, season.groups.get(final)!, season.matches.filter((m) => m.group === final), 100)).toBeNull();
  });
});
