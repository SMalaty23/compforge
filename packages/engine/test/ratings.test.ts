/**
 * How FC 27 rates a player and a team (src/ratings.ts; PLAYERS.md §3), held against stock:
 * the overall of every player of reputation 1 but five named ones, every card number of every
 * player, the potential table, and how well the team ratings fit the 611 men's club teams.
 */
import { describe, expect, it } from 'vitest';
import {
  ageOn, ATTRIBUTES, attributesOf, cardNumbersOf, CARD_NUMBERS, clubLeagueIds, columnIndex, formulaOf, MAIN_POSITIONS, modelPool, moveToRating, MOVING_WEIGHT,
  overallOf, POSITION_FORMULAS, POTENTIAL_GAP, potentialFor, REPUTATION_EXTRA, TEAM_RATING_COLUMNS, teamRatings, toInt, type Db, type ElevenPlace, type Table,
} from '../src/index.ts';
import { loadClubDb } from './helpers.ts';

const db: Db = loadClubDb();
const players = db.tables.get('players')!;
const cell = (t: Table, row: readonly string[], name: string): number => toInt(row[columnIndex(t, name)]);

/** The players of reputation 1 whose overall is not their position's sum (CONFIRMED from data, 9 Dec 2026). */
const EXCEPTIONS = [
  // Placeholders of team 114019 ("FIFA Twist"): every attribute 1 (one 27), overall 1.
  27251, 27254, 27263, 27264,
  // An attacking midfielder rated 83 whose sum is 82.
  259480,
];

describe('a player\'s overall is his position\'s weighted sum', () => {
  it('has weights in whole percent that add up to 100, for every main position', () => {
    for (const f of POSITION_FORMULAS) expect(Object.values(f.weights).reduce((a, b) => a + b, 0), f.name).toBe(100);
    for (const p of MAIN_POSITIONS) expect(formulaOf(p), String(p)).not.toBeNull();
    for (const p of [1, 2, 8, 20, 21, 22, 28, -1]) expect(formulaOf(p), String(p)).toBeNull();
  });

  it('gives every player of reputation 1 his overall, but five', () => {
    const wrong: number[] = [];
    let checked = 0;
    for (const row of players.rows) {
      if (cell(players, row, 'internationalrep') !== 1) continue;
      checked++;
      if (overallOf(attributesOf(players, row), cell(players, row, 'preferredposition1')) !== cell(players, row, 'overallrating')) wrong.push(cell(players, row, 'playerid'));
    }
    expect(checked).toBe(20346);
    expect(wrong.sort((a, b) => a - b)).toEqual(EXCEPTIONS);
  });

  it('gives a player of a higher reputation his overall or a few points less, as REPUTATION_EXTRA says', () => {
    const counts = new Map<string, number>();
    for (const row of players.rows) {
      const rep = cell(players, row, 'internationalrep');
      if (rep === 1) continue;
      const extra = cell(players, row, 'overallrating') - overallOf(attributesOf(players, row), cell(players, row, 'preferredposition1'))!;
      const [low, high] = REPUTATION_EXTRA[rep]!;
      expect(extra, `player ${cell(players, row, 'playerid')}`).toBeGreaterThanOrEqual(low);
      expect(extra, `player ${cell(players, row, 'playerid')}`).toBeLessThanOrEqual(high);
      counts.set(`${rep}:${extra}`, (counts.get(`${rep}:${extra}`) ?? 0) + 1);
    }
    expect(Object.fromEntries([...counts].sort())).toEqual({
      '2:0': 240, '2:1': 1, '3:0': 656, '3:1': 106, '3:2': 2, '4:0': 53, '4:1': 117, '4:2': 2, '5:0': 22, '5:1': 73, '5:2': 4, '5:4': 1,
    });
  });

  it('gives every player his six card numbers', () => {
    for (const row of players.rows) {
      const cards = cardNumbersOf(attributesOf(players, row), cell(players, row, 'preferredposition1'));
      for (const card of CARD_NUMBERS) expect(cards[card], `${card} of player ${cell(players, row, 'playerid')}`).toBe(cell(players, row, card));
    }
  });

  it('has every attribute of every player between 1 and 99', () => {
    for (const row of players.rows) for (const v of Object.values(attributesOf(players, row))) expect(v >= 1 && v <= 99).toBe(true);
  });
});

describe('potential by age', () => {
  const pool = modelPool(db);
  it('is the median of the men\'s club leagues, age by age', () => {
    expect(pool.players.size).toBe(16983);
    const gaps = new Map<number, number[]>();
    for (const row of players.rows) {
      if (!pool.players.has(cell(players, row, 'playerid'))) continue;
      const age = ageOn(cell(players, row, 'birthdate'));
      const list = gaps.get(age) ?? [];
      list.push(cell(players, row, 'potential') - cell(players, row, 'overallrating'));
      gaps.set(age, list);
    }
    for (const [age, gap] of POTENTIAL_GAP) {
      const list = (gaps.get(age) ?? []).sort((a, b) => a - b);
      expect(list.length, `age ${age}`).toBeGreaterThan(10);
      expect(list[Math.floor((list.length - 1) / 2)], `age ${age}`).toBe(gap);
    }
  });

  it('is never below the rating, never above 99, and counts the very young and old as 16 and 40', () => {
    expect(potentialFor(60, 30)).toBe(62);
    expect(potentialFor(60, 14)).toBe(80);
    expect(potentialFor(60, 45)).toBe(67);
    expect(potentialFor(95, 17)).toBe(99);
    for (const [age] of POTENTIAL_GAP) expect(potentialFor(70, age)).toBeGreaterThanOrEqual(70);
  });

  it('counts an age in whole years on 1 July 2026', () => {
    // 1 July 2000 is day 152,567 of a calendar that starts on 14 October 1582.
    const born = (Date.UTC(2000, 6, 1) - Date.UTC(1582, 9, 14)) / 86_400_000;
    expect(ageOn(born)).toBe(26);
    expect(ageOn(born + 1)).toBe(25);
  });
});

/** The eleven of every team of the men's club leagues, with its stored ratings. */
function clubTeams(): { eleven: ElevenPlace[]; lines: { defenders: number; midfielders: number; attackers: number }; stored: Record<string, number> }[] {
  const leagues = new Set(clubLeagueIds(db));
  const links = db.tables.get('leagueteamlinks')!;
  const teams = db.tables.get('teams')!;
  const sheets = db.tables.get('default_teamsheets')!;
  const formations = db.tables.get('formations')!;
  const overall = new Map(players.rows.map((r) => [cell(players, r, 'playerid'), cell(players, r, 'overallrating')]));
  const sheetOf = new Map(sheets.rows.map((r) => [cell(sheets, r, 'teamid'), r]));
  const formationOf = new Map<number, string[]>();
  for (const r of formations.rows) if (!formationOf.has(cell(formations, r, 'teamid'))) formationOf.set(cell(formations, r, 'teamid'), r);
  const teamRow = new Map(teams.rows.map((r) => [cell(teams, r, 'teamid'), r]));
  const out = [];
  for (const link of links.rows) {
    if (!leagues.has(cell(links, link, 'leagueid'))) continue;
    const id = cell(links, link, 'teamid');
    const sheet = sheetOf.get(id)!;
    const f = formationOf.get(id)!;
    const eleven = Array.from({ length: 11 }, (_, i) => ({ position: cell(formations, f, `position${i}`), overall: overall.get(cell(sheets, sheet, `playerid${i}`))! }));
    const num = (name: string): number => Number(f[columnIndex(formations, name)]);
    const t = teamRow.get(id)!;
    const stored = Object.fromEntries(Object.values(TEAM_RATING_COLUMNS).flat().map((name) => [name, cell(teams, t, name)]));
    out.push({ eleven, lines: { defenders: num('defenders'), midfielders: num('midfielders'), attackers: num('attackers') }, stored });
  }
  return out;
}

describe('a team\'s ratings', () => {
  const teams = clubTeams();
  it('are read off the 611 teams of the 34 men\'s club leagues, whose matchday ratings are the same', () => {
    expect(clubLeagueIds(db)).toHaveLength(34);
    expect(teams).toHaveLength(611);
    for (const t of teams) for (const [plain, matchday] of Object.values(TEAM_RATING_COLUMNS)) expect(t.stored[matchday]).toBe(t.stored[plain]);
  });

  it('fit stock as PLAYERS.md says: none exactly, the attack within 1 point for fewer than 9 teams in 10', () => {
    const fit = (key: keyof typeof TEAM_RATING_COLUMNS): { exact: number; within: number } => {
      let exact = 0;
      let within = 0;
      for (const t of teams) {
        const d = teamRatings(t.eleven, t.lines)[key] - t.stored[TEAM_RATING_COLUMNS[key][0]]!;
        if (d === 0) exact++;
        if (Math.abs(d) <= 1) within++;
      }
      return { exact, within };
    };
    // Teams out of 611: exactly, and within 1 point.
    expect(fit('overall')).toEqual({ exact: 291, within: 556 });
    expect(fit('defence')).toEqual({ exact: 365, within: 576 });
    expect(fit('midfield')).toEqual({ exact: 295, within: 553 });
    expect(fit('attack')).toEqual({ exact: 324, within: 471 });
  });

  it('take a line with nobody in it, and a team without a goalkeeper, as the mean of the eleven', () => {
    const eleven = [{ position: 5, overall: 70 }, { position: 14, overall: 60 }];
    expect(teamRatings(eleven, { defenders: 4, midfielders: 4, attackers: 2 })).toEqual({ overall: 65, attack: 65, midfield: 60, defence: 70 });
  });
});

describe('moving a player to a rating', () => {
  const pool = modelPool(db);
  const rowOf = new Map(players.rows.map((r) => [cell(players, r, 'playerid'), r]));
  it('brings players of every position to every rating from 50 to 85 exactly, attributes 1 to 99', () => {
    for (const position of MAIN_POSITIONS) {
      const ids = [...pool.players.values()].filter((p) => p.position === position).map((p) => p.playerId);
      // A spread of the pool: the lowest and highest rated, and some in between.
      const picks = [ids[0]!, ids[Math.floor(ids.length / 3)]!, ids[Math.floor((2 * ids.length) / 3)]!, ids[ids.length - 1]!];
      for (const id of picks) {
        const attrs = attributesOf(players, rowOf.get(id)!);
        for (let target = 50; target <= 85; target++) {
          const moved = moveToRating(attrs, position, target);
          expect(moved, `player ${id} at ${target}`).not.toBeNull();
          expect(overallOf(moved!, position), `player ${id} at ${target}`).toBe(target);
          for (const name of ATTRIBUTES) expect(moved![name] >= 1 && moved![name] <= 99).toBe(true);
        }
      }
    }
  });

  it('moves only the attributes that carry 3 percent or more, all by the same number of points', () => {
    const id = [...pool.players.values()].find((p) => p.position === 25 && p.rating === 70)!.playerId;
    const attrs = attributesOf(players, rowOf.get(id)!);
    const moved = moveToRating(attrs, 25, 75)!;
    const moving = Object.entries(formulaOf(25)!.weights).filter(([, w]) => w >= MOVING_WEIGHT).map(([n]) => n);
    const shifts = new Set(moving.map((n) => moved[n as keyof typeof moved] - attrs[n as keyof typeof attrs]));
    expect(shifts.size).toBe(1);
    for (const name of ATTRIBUTES) if (!moving.includes(name)) expect(moved[name], name).toBe(attrs[name]);
    expect(moveToRating(attrs, 25, 70)).toEqual(attrs);
    expect(moveToRating(attrs, 1, 70)).toBeNull();
  });
});
