/**
 * From plain options to a competition that exports cleanly (CLAUDE.md §6: every template
 * validates; property tests over random specs).
 *
 * The parity tests (templates.test.ts) show the templates write what stock writes. These
 * show the other half: specs made from a few choices, with a generated calendar, give
 * compdata the validator has nothing to say about, wherever they are put.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, cloneModel, cupDays, cupFromOptions, diff, drawCupRounds, fixtureSpan, groupsKnockoutFromOptions, leagueCalendar,
  keptPlaces, leagueDays, limitUses, leagueFromOptions, leagueObjectives, leagueRounds, LEVEL, nodePath, NO_ZONES, onOrAfter, onOrBefore, parse,
  playoffFromOptions, planDrawCup, preseasonFromOptions, prepareExport, relegationPlayoffFromOptions, removeNode, renumber, resolvePath,
  SEASON, serialize, slotCount, splitLeagueFromOptions, superCupFromOptions, tablePlaces, validate, WEEKDAY, zonesFromCounts,
  type CompetitionSpec, type CupEntry, type Model,
} from '../src/index.ts';
import { beyondStock, isCanonical, loadStockDb, pick, randInt, rng, stockFiles, stockModel, unresolved } from './helpers.ts';

const stock = stockModel();
const england = (m: Model): number => resolvePath(m, 'UEFA/ENGL')!;

describe('calendar', () => {
  it('counts days the way the schedule does: day 0 is a Sunday', () => {
    // Premier League round 1 in stock: day 236 a Friday, 237 a Saturday, 238 a Sunday (CLAUDE.md §4.6).
    expect([236 % 7, 237 % 7, 238 % 7]).toEqual([WEEKDAY.FRI, WEEKDAY.SAT, WEEKDAY.SUN]);
    expect(onOrAfter(236, WEEKDAY.SAT)).toBe(237);
    expect(onOrAfter(237, WEEKDAY.SAT)).toBe(237);
    expect(onOrBefore(236, WEEKDAY.SAT)).toBe(230);
    expect(onOrBefore(510, WEEKDAY.SAT)).toBe(510);
  });

  it('puts a league round on every Saturday it needs, spread over the season', () => {
    expect(leagueRounds(20, 2)).toBe(38);
    expect(leagueRounds(12, 3)).toBe(33);
    expect(leagueRounds(9, 2)).toBe(18);
    const days = leagueDays(38, SEASON.JUL);
    expect(days).toHaveLength(38);
    expect(days.every((d) => d.day % 7 === WEEKDAY.SAT && d.time === 1500)).toBe(true);
    expect(days[0]!.day).toBe(230);
    expect(days[37]!.day).toBe(510);
    expect(days.every((d, i) => i === 0 || d.day > days[i - 1]!.day)).toBe(true);
  });

  it('adds Wednesday rounds only when there are more rounds than Saturdays', () => {
    // 41 Saturdays from day 230 to day 510. The Championship plays 46 rounds.
    const days = leagueDays(46, SEASON.JUL);
    expect(days.filter((d) => d.day % 7 === WEEKDAY.SAT)).toHaveLength(41);
    expect(days.filter((d) => d.day % 7 === WEEKDAY.WED && d.time === 1945)).toHaveLength(5);
    expect(new Set(days.map((d) => d.day)).size).toBe(46);
    expect(() => leagueDays(82, SEASON.JUL)).toThrow(/82 rounds do not fit .* at most 81/);
    expect(() => leagueDays(3, { firstDay: 231, lastDay: 235 })).toThrow(/no Saturday/);
  });

  it('gives every round one slot that takes all of its games', () => {
    const rounds = leagueCalendar(20, 2, SEASON.JUL);
    expect(rounds).toHaveLength(38);
    expect(rounds[0]).toEqual([{ day: 230, time: 1500, min: 10, max: 10 }]);
    // An odd number of clubs: one sits out each round.
    expect(leagueCalendar(9, 1, SEASON.JAN)[0]).toEqual([{ day: 55, time: 1500, min: 4, max: 4 }]);
  });

  it('dates cup rounds back from a final on the last Saturday', () => {
    expect(cupDays(1, SEASON.JUL)).toEqual([510]);
    expect(cupDays(4, SEASON.JUL)).toEqual([426, 454, 482, 510]);
    // Twelve rounds: three weeks apart is all the season has room for.
    const twelve = cupDays(12, SEASON.JUL);
    expect(twelve[11]! - twelve[10]!).toBe(21);
    expect(twelve[0]!).toBeGreaterThanOrEqual(230);
    expect(() => cupDays(30, SEASON.JUL)).toThrow(/30 cup rounds do not fit/);
  });
});

describe('zones from counts', () => {
  it('lays the zones out from both ends of the table', () => {
    expect(zonesFromCounts(24, { champion: true, promotion: 2, promotionPlayoff: 6, relegation: 3, relegationPlayoff: 0 })).toEqual({
      champion: [1], promotion: [1, 2], promotionPlayoff: [3, 4, 5, 6, 7, 8], relegation: [22, 23, 24],
    });
    expect(zonesFromCounts(12, { ...NO_ZONES, relegation: 1, relegationPlayoff: 1 })).toEqual({ champion: [1], relegationPlayoff: [11], relegation: [12] });
    expect(zonesFromCounts(10, { ...NO_ZONES, champion: false })).toEqual({});
    expect(() => zonesFromCounts(4, { ...NO_ZONES, promotion: 3, relegation: 2 })).toThrow(/5 places have a zone but the table has 4/);
    expect(() => zonesFromCounts(4, { ...NO_ZONES, promotion: -1 })).toThrow(/promotion must be 0 or more/);
  });

  it('writes the objectives stock writes at those places', () => {
    // EFL Championship in stock: CHAMPION 1, PROMOTION 2, AVOID_RELEGATION 21.
    expect(leagueObjectives(24, { champion: true, promotion: 2, promotionPlayoff: 6, relegation: 3, relegationPlayoff: 0 })).toEqual([
      { type: 'CHAMPION', position: 1 }, { type: 'PROMOTION', position: 2 }, { type: 'AVOID_RELEGATION', position: 21 },
    ]);
    // Premier League in stock: CHAMPION 1, AVOID_RELEGATION 17.
    expect(leagueObjectives(20, { ...NO_ZONES, relegation: 3 })).toEqual([{ type: 'CHAMPION', position: 1 }, { type: 'AVOID_RELEGATION', position: 17 }]);
  });
});

describe('last season from options', () => {
  const options = { assetId: 9120, leagueId: 13, teams: 20, games: 2, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026 };

  const initteams = (m: Model, comp: number): string[] => m.rows.initteams.filter((r) => r[0] === String(comp)).map((r) => r.join(','));

  it('writes the places it is given to initteams, and an empty place for every kept one it does not reach', () => {
    // Two clubs of the game, read off stock's own table of last season, around a place nobody is known for.
    const [first, second] = stock.rows.initteams.filter((r) => r[2] !== '-1').slice(0, 2).map((r) => Number(r[2])) as [number, number];
    const spec = leagueFromOptions({ ...options, lastSeason: [first, -1, second] });
    expect(spec.kind === 'league' && spec.lastSeason).toEqual([first, -1, second, -1]);
    const m = cloneModel(stock);
    const { comp } = addCompetition(m, england(m), spec);
    expect(initteams(m, comp)).toEqual([`${comp},0,${first}`, `${comp},1,-1`, `${comp},2,${second}`, `${comp},3,-1`]);
    // The validator knows an empty place: nothing is said about the -1.
    const result = prepareExport(m, { db: loadStockDb(), nameOverrides: { TrophyName_Abbr15_9120: 'A league' } });
    expect(result.issues.filter((i) => i.file === 'initteams')).toEqual([]);
    expect(result.errors).toBe(0);
  });

  it('keeps a list that is longer than the kept places, and fills an empty one', () => {
    expect(keptPlaces([7, 8, 9], 2)).toEqual([7, 8, 9]);
    expect(keptPlaces([], 3)).toEqual([-1, -1, -1]);
    const spec = leagueFromOptions({ ...options, recordPlaces: 2, lastSeason: [] });
    expect(spec.kind === 'league' && spec.lastSeason).toEqual([-1, -1]);
  });

  it('keeps an empty place for every kept one when no table is given, as stock does for the EURO qualifiers', () => {
    // Until 5 Dec 2026 a league made by hand wrote no row. Another competition can only read a table that
    // has its rows (ENTRY.md §3 and §7), so every place UpdateTable writes gets one, with nobody in it.
    const spec = leagueFromOptions(options);
    expect('lastSeason' in spec).toBe(false);
    const m = cloneModel(stock);
    const { comp } = addCompetition(m, england(m), spec);
    expect(initteams(m, comp)).toEqual([`${comp},0,-1`, `${comp},1,-1`, `${comp},2,-1`, `${comp},3,-1`]);
    expect(tablePlaces(m, comp)).toBe(4);
    // A league that keeps no place has no row, and nothing can be taken from its table.
    const none = cloneModel(stock);
    const bare = addCompetition(none, england(none), leagueFromOptions({ ...options, recordPlaces: 0 })).comp;
    expect(initteams(none, bare)).toEqual([]);
    expect(tablePlaces(none, bare)).toBe(0);
  });

  it('is the shape stock has: every place UpdateTable writes has an initteams row, empty or not', () => {
    const rows = new Map<string, number>();
    for (const r of stock.rows.initteams) rows.set(r[0]!, (rows.get(r[0]!) ?? 0) + 1);
    const kept = stock.rows.tasks.filter((r) => r[2] === 'UpdateTable');
    expect(kept.length).toBeGreaterThan(200);
    // The third parameter is the place in the competition's table, counted from 1; initteams counts from 0.
    expect(kept.filter((r) => Number(r[6]) < 1 || Number(r[6]) > (rows.get(r[0]!) ?? 0))).toEqual([]);
    expect(stock.rows.initteams.some((r) => r[2] === '-1')).toBe(true);
  });
});

/**
 * One of everything, built from options. The play-offs hang off the leagues made here. The new leagues
 * fill from stock leagues (13, 14, 50) and link to stock league ids: a league id that is not in
 * leagues.txt is an error, as it should be.
 */
function oneOfEach(m: Model): { parent: string; spec: CompetitionSpec }[] {
  const out: { parent: string; spec: CompetitionSpec }[] = [];
  const add = (parent: string, spec: CompetitionSpec): void => {
    addCompetition(m, resolvePath(m, parent)!, spec);
    out.push({ parent, spec });
  };
  add('UEFA/ENGL', leagueFromOptions({
    assetId: 9101, leagueId: 13, teams: 20, games: 2, zones: { ...NO_ZONES, relegation: 2, relegationPlayoff: 1 },
    relegatesTo: 14, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026,
  }));
  add('UEFA/ENGL', leagueFromOptions({
    assetId: 9102, leagueId: 14, teams: 24, games: 2, zones: { champion: true, promotion: 2, promotionPlayoff: 6, relegation: 3, relegationPlayoff: 0 },
    promotesTo: 13, relegatesTo: 60, recordPlaces: 0, season: SEASON.JUL, yearReal: 2026,
  }));
  add('UEFA/ENGL', playoffFromOptions(m, { assetId: 9103, table: 'UEFA/ENGL/C9102/S1/G1', format: 'eliminator', first: 3, promotesTo: 13 }));
  add('UEFA/SCOT', splitLeagueFromOptions({
    assetId: 9104, leagueId: 50, teams: 12, games: 3, top: 6, secondGames: 1, relegation: 1, relegationPlayoff: 1,
    recordPlaces: 4, season: SEASON.JUL, yearReal: 2026,
  }));
  add('UEFA/ENGL', cupFromOptions({
    assetId: 9105, pairing: 'draw',
    enter: [[{ league: 61, clubs: 24 }], [{ league: 60, clubs: 24 }], [{ league: 14, clubs: 24 }, { league: 13, clubs: 20 }]],
    season: SEASON.JUL,
  }));
  add('UEFA/SCOT', cupFromOptions({ assetId: 9106, pairing: 'seeded', enter: [[{ league: 50, clubs: 12 }]], twoLegged: [1], season: SEASON.JUL }));
  add('UEFA/SWED', groupsKnockoutFromOptions({ assetId: 9107, enter: [{ league: 56, clubs: 16 }], groups: 4, groupSize: 4, games: 1, season: SEASON.JAN }));
  add('UEFA/ENGL', superCupFromOptions(m, { assetId: 9108, from: [{ comp: 'UEFA/ENGL/C9105', places: 1 }, { comp: 'UEFA/ENGL/C9101', places: 1 }] }));
  add('UEFA/ENGL', relegationPlayoffFromOptions(m, {
    assetId: 9109, upper: { table: 'UEFA/ENGL/C9101/S1/G1', place: 18 }, lower: { table: 'UEFA/ENGL/C60/S1/G1', place: 3 },
    promotesTo: 13, relegatesTo: 60,
  }));
  add('UEFA', preseasonFromOptions({ code: 90101, refLeagues: [13, 14], inviteDay: 200 }));
  add('UEFA/ENGL', playoffFromOptions(m, { assetId: 9110, table: 'UEFA/ENGL/C9101/S1/G1', format: 'semis', first: 2, promotesTo: 13 }));
  return out;
}

describe('one of every template, built from options', () => {
  const m = cloneModel(stock);
  const built = oneOfEach(m);
  const names = Object.fromEntries(built.filter((b) => b.spec.kind !== 'preseason').map((b) => [`TrophyName_Abbr15_${(b.spec as { assetId: number }).assetId}`, 'Test']));

  it('covers the eight kinds', () => {
    expect(new Set(built.map((b) => b.spec.kind))).toEqual(new Set(['league', 'splitLeague', 'playoff', 'relegationPlayoff', 'cup', 'groupsKnockout', 'superCup', 'preseason']));
  });

  it('exports with no error; the only warnings are the names FET does not have yet', () => {
    const result = prepareExport(m, { db: loadStockDb(), nameOverrides: names });
    expect(result.issues.filter((i) => i.sev === 'error')).toEqual([]);
    const warnings = result.issues.filter((i) => i.sev === 'warn');
    // One of every template on top of stock passes FC 27's 6,000 table places. That is a warning and never an
    // error (Samer, 9 Dec 2026): the export raises the limit in LIVE_EDITOR_LIMITS.json, for Live Editor.
    expect(warnings.map((w) => w.code)).toEqual(['limit.game', ...Array.from({ length: 10 }, () => 'name.missing')]);
    expect(warnings[0]!.msg).toMatch(/^standings\.txt has [\d,]+ rows; FC 27 holds 6,000 \(MAX_FCEDATA_STANDINGS\)\. An export raises it to /);
    expect(result.ok).toBe(true);
    expect(isCanonical(result.model)).toBe(true);
    expect(unresolved(result.model)).toEqual([]);
    const reparsed = parse(result.files!);
    expect(renumber(reparsed).changed).toBe(false);
    expect(serialize(reparsed)).toEqual(result.files);
  });

  it('without the database there is nothing to report at all but the table places FC 27 holds', () => {
    expect(beyondStock(prepareExport(m).issues).map((i) => i.code)).toEqual(['limit.game']);
  });

  it('touches nothing but what it adds, and the two stock leagues a play-off hangs off', () => {
    const d = diff(stock, prepareExport(m).model);
    const added = built.map((b) => `${b.parent}/${b.spec.kind === 'preseason' ? `C${b.spec.code}` : `C${b.spec.assetId}`}`);
    expect(d.nodesRemoved).toEqual([]);
    expect(d.nodesMoved).toEqual([]);
    expect(d.nodesAdded.filter((p) => !added.some((a) => p === a || p.startsWith(`${a}/`)))).toEqual([]);
    // EFL League One now names the relegation play-off it sends its 3rd place to: one new settings row on a stock object.
    expect(d.rows.settings.added.filter((row) => !added.some((a) => row.startsWith(`@${a}`)))).toEqual(['@UEFA/ENGL/C60,schedule_forcecomp,@UEFA/ENGL/C9109']);
  });

  it('dates a play-off after its league and a super cup before its sources', () => {
    const span = (p: string) => fixtureSpan(m, resolvePath(m, p)!)!;
    expect(span('UEFA/ENGL/C9103').firstDay).toBeGreaterThan(span('UEFA/ENGL/C9102').lastDay);
    expect(span('UEFA/ENGL/C9109').firstDay).toBeGreaterThan(Math.max(span('UEFA/ENGL/C9101').lastDay, span('UEFA/ENGL/C60').lastDay));
    const shield = span('UEFA/ENGL/C9108');
    expect(shield.firstDay).toBeLessThan(Math.min(span('UEFA/ENGL/C9105').firstDay, span('UEFA/ENGL/C9101').firstDay));
    expect(shield.firstDay % 7).toBe(WEEKDAY.SUN);
    // A two-leg semi-final: its second leg is still before the final.
    const cup = built.find((b) => b.spec.kind === 'cup' && b.spec.pairing === 'seeded')!.spec;
    if (cup.kind !== 'cup') throw new Error('not a cup');
    const [semi, final] = cup.rounds.slice(-2);
    expect(semi!.legs).toBe(2);
    expect(semi!.schedule.stage![1]![0]!.day).toBeLessThan(final!.schedule.stage![0]![0]!.day);
  });

  it('sizes the pots of a drawn cup from who enters', () => {
    expect(drawCupRounds([[{ league: 61, clubs: 24 }], [{ league: 60, clubs: 24 }], [{ league: 14, clubs: 24 }, { league: 13, clubs: 20 }]])).toBe(8);
    expect(slotCount(m, resolvePath(m, 'UEFA/ENGL/C9105/S6/G1')!)).toBe(64);
    expect(slotCount(m, resolvePath(m, 'UEFA/ENGL/C9105/S1/G1')!)).toBe(24);
    expect(() => drawCupRounds([[{ league: 61, clubs: 7 }], [], [{ league: 13, clubs: 300 }]])).toThrow(/do not make a cup/);
  });
});

describe('random competitions from options always export cleanly', () => {
  const tableComps = [...stock.nodes.values()].filter((n) => n.level === LEVEL.COMP && tablePlaces(stock, n.id) >= 2).map((n) => nodePath(stock, n.id));
  const nations = [...stock.nodes.values()].filter((n) => n.level === LEVEL.NATION).map((n) => nodePath(stock, n.id));
  const confeds = [...stock.nodes.values()].filter((n) => n.level === LEVEL.CONFED).map((n) => nodePath(stock, n.id));

  /** Entries for a drawn cup that can be played: built from the final backwards, the way the plan reads them. */
  function randomDrawEntries(rand: () => number): CupEntry[][] {
    const rounds = randInt(rand, 2, 7);
    const enter: number[] = Array.from({ length: rounds }, () => 0);
    let pool = 2;
    for (let r = rounds - 2; r >= 1; r--) {
      const carried = pool - enter[r + 1]!;
      pool = 2 * carried;
      // Some of this round's pot may be new clubs, as long as one club still comes through.
      enter[r] = rand() < 0.4 ? randInt(rand, 0, pool - 1) : 0;
    }
    const carried = pool - (enter[1] ?? 0);
    enter[0] = randInt(rand, carried + 1, 2 * carried);
    return enter.map((clubs, r) => (clubs > 0 ? [{ league: 13 + r, clubs }] : []));
  }

  for (let seed = 1; seed <= 40; seed++) {
    it(`seed ${seed}`, () => {
      const rand = rng(seed);
      const m = cloneModel(stock);
      const added: string[] = [];
      const leagues: { path: string; teams: number; assetId: number }[] = [];
      let asset = 9200;
      const put = (parent: string, spec: CompetitionSpec): void => {
        addCompetition(m, resolvePath(m, parent)!, spec);
        added.push(`${parent}/${spec.kind === 'preseason' ? `C${spec.code}` : `C${spec.assetId}`}`);
      };

      const count = randInt(rand, 2, 6);
      for (let i = 0; i < count; i++) {
        const kind = pick(rand, ['league', 'league', 'splitLeague', 'draw', 'seeded', 'groups', 'superCup', 'preseason', 'playoff', 'relegation'] as const);
        const nation = pick(rand, nations);
        const season = pick(rand, [SEASON.JUL, SEASON.JAN]);
        const assetId = asset++;
        if (kind === 'league') {
          const teams = randInt(rand, 2, 24);
          const games = teams <= 12 ? randInt(rand, 1, 4) : randInt(rand, 1, 2);
          const relegation = randInt(rand, 0, Math.min(4, teams - 1));
          put(nation, leagueFromOptions({
            assetId, teams, games, season, yearReal: 2026, recordPlaces: randInt(rand, 0, teams),
            zones: { champion: rand() < 0.8, promotion: 0, promotionPlayoff: 0, relegation, relegationPlayoff: 0 },
          }));
          leagues.push({ path: `${nation}/C${assetId}/S1/G1`, teams, assetId });
        } else if (kind === 'splitLeague') {
          const teams = 2 * randInt(rand, 4, 8);
          put(nation, splitLeagueFromOptions({
            assetId, teams, games: randInt(rand, 2, 3), top: teams / 2, secondGames: randInt(rand, 1, 2),
            relegation: randInt(rand, 0, 2), relegationPlayoff: randInt(rand, 0, 1), recordPlaces: randInt(rand, 0, teams / 2), season, yearReal: 2026,
          }));
        } else if (kind === 'draw') {
          put(nation, cupFromOptions({ assetId, pairing: 'draw', enter: randomDrawEntries(rand), twoLegged: rand() < 0.3 ? [1] : [], season }));
        } else if (kind === 'seeded') {
          put(nation, cupFromOptions({ assetId, pairing: 'seeded', enter: [[{ league: 13, clubs: randInt(rand, 2, 40) }]], season }));
        } else if (kind === 'groups') {
          const groups = 2 ** randInt(rand, 1, 3);
          const groupSize = randInt(rand, 3, 5);
          put(nation, groupsKnockoutFromOptions({ assetId, enter: [{ league: 13, clubs: groups * groupSize }], groups, groupSize, games: randInt(rand, 1, 2), season }));
        } else if (kind === 'superCup') {
          // Its clubs come from tables that are written and kept for two places (ENTRY.md §7): 50 of stock's 104 competitions.
          const [a, b] = [pick(rand, tableComps), pick(rand, tableComps)];
          put(nation, superCupFromOptions(m, { assetId, from: a === b ? [{ comp: a, places: 2 }] : [{ comp: a, places: 1 }, { comp: b, places: 1 }], day: randInt(rand, 20, 600) }));
        } else if (kind === 'preseason') {
          put(pick(rand, confeds), preseasonFromOptions({ code: 90100 + i, refLeagues: [13, 53], inviteDay: randInt(rand, 5, 300), women: rand() < 0.3 }));
        } else if (kind === 'playoff') {
          const format = pick(rand, ['eliminator', 'semis'] as const);
          const league = leagues.find((l) => l.teams >= (format === 'eliminator' ? 7 : 5));
          if (!league) continue;
          const room = league.teams - (format === 'eliminator' ? 6 : 4);
          put(nation, playoffFromOptions(m, { assetId, table: league.path, format, first: randInt(rand, 1, room + 1), promotesTo: 13 }));
        } else {
          if (leagues.length < 2) continue;
          const [upper, lower] = [leagues[0]!, leagues[leagues.length - 1]!];
          put(nation, relegationPlayoffFromOptions(m, {
            assetId, upper: { table: upper.path, place: upper.teams }, lower: { table: lower.path, place: 1 }, promotesTo: upper.assetId, relegatesTo: lower.assetId,
          }));
        }
      }

      const result = prepareExport(m);
      // A few big competitions on top of stock can pass FC 27's 6,000 table places: a warning, never an error (Samer,
      // 9 Dec 2026), and only for a limit that is passed.
      const passed = limitUses(result.model).filter((u) => u.over && u.info.reading === 'wiki');
      expect(result.issues.filter((i) => i.code === 'limit.game')).toHaveLength(passed.length);
      expect(beyondStock(result.issues).filter((i) => i.code !== 'limit.game')).toEqual([]);
      expect(result.ok).toBe(true);
      expect(isCanonical(result.model)).toBe(true);
      expect(unresolved(result.model)).toEqual([]);

      // reading the export back gives the same thing, already canonical and clean
      const reparsed = parse(result.files!);
      expect(beyondStock(validate(reparsed)).filter((i) => i.code !== 'limit.game')).toEqual([]);
      expect(renumber(reparsed).changed).toBe(false);
      expect(serialize(reparsed)).toEqual(result.files);

      // nothing outside the added competitions was touched
      const d = diff(stock, result.model);
      expect(d.nodesChanged).toEqual([]);
      expect(d.nodesRemoved).toEqual([]);
      expect(d.nodesAdded.filter((p) => !added.some((a) => p === a || p.startsWith(`${a}/`)))).toEqual([]);

      // taking the additions out again, last one first, gives back stock byte for byte
      for (const path of [...added].reverse()) removeNode(m, resolvePath(m, path)!);
      expect(prepareExport(m).files).toEqual(stockFiles());
    });
  }
});
