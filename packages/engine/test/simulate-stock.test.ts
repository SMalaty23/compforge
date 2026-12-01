/**
 * The simulator on the stock FC 27 files (CLAUDE.md §8). Stock is what the game itself runs,
 * so a dry run of it must find nothing wrong: no place left empty, no league that changes
 * size, every competition it plays played to the end, two seasons in a row.
 *
 * Nothing here counts on a number that a title update could move (how many competitions
 * there are, how many games): every figure is worked out from the files that are loaded.
 */
import { describe, expect, it } from 'vitest';
import {
  compOf, indexes, LEVEL, nodeLabel, plainNames, readLeagues, renderText, resolvePath, setting, simFindings, simulate, slotCount, toInt,
  type SimSeason,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';

const model = stockModel();
const db = loadStockDb();
const names = plainNames(model);
const sim = simulate(model, db, { seed: 1 });

describe('stock, two seasons', () => {
  it('finds nothing wrong: no problem and no warning', () => {
    const found = simFindings(sim).filter((f) => f.sev !== 'info').map((f) => `${f.sev} ${renderText(f.msg, names)}`);
    expect(found).toEqual([]);
    expect(sim.seasons.length).toBe(2);
    expect(sim.seasons.map((s) => s.year)).toEqual([2026, 2027]);
  });

  it('plays every competition whole or not at all, and says why when it does not', () => {
    for (const season of sim.seasons) {
      for (const comp of season.comps.values()) {
        const groups = [...season.groups.values()].filter((g) => g.comp === comp.id);
        const label = nodeLabel(model, comp.id);
        if (comp.status === 'played') {
          expect(comp.reason, label).toBeNull();
          for (const g of groups) {
            expect(g.order.length, nodeLabel(model, g.id)).toBe(slotCount(model, g.id));
            expect(g.seats.includes(null), nodeLabel(model, g.id)).toBe(false);
          }
        } else {
          expect(comp.status === 'not-run' || comp.status === 'not-due', `${label} is ${comp.status}`).toBe(true);
          expect(comp.reason, label).not.toBeNull();
          expect(season.matches.some((m) => m.comp === comp.id), label).toBe(false);
          for (const g of groups) expect(g.order, nodeLabel(model, g.id)).toEqual([]);
        }
      }
    }
  });

  it('keeps every league its size, and every club in one league', () => {
    for (const season of sim.seasons) {
      for (const [league, clubs] of season.start.leagues) {
        expect(season.end.leagues.get(league)?.length, `league ${league}`).toBe(clubs.length);
      }
      const seen = new Map<number, number>();
      for (const [league, clubs] of season.end.leagues) {
        for (const team of clubs) {
          expect(seen.has(team), `team ${team} is in league ${seen.get(team)} and ${league}`).toBe(false);
          seen.set(team, league);
        }
      }
      // Every move is from a league the club was in to another one.
      for (const move of season.moves) {
        expect(season.start.leagues.get(move.from)).toContain(move.team);
        expect(season.end.leagues.get(move.to)).toContain(move.team);
        expect(season.end.leagues.get(move.from)).not.toContain(move.team);
      }
      expect(season.moves.length).toBeGreaterThan(20);
    }
  });

  it('puts as many clubs up as down between any two leagues', () => {
    for (const season of sim.seasons) {
      const balance = new Map<number, number>();
      for (const move of season.moves) {
        balance.set(move.from, (balance.get(move.from) ?? 0) - 1);
        balance.set(move.to, (balance.get(move.to) ?? 0) + 1);
      }
      expect([...balance].filter(([, n]) => n !== 0)).toEqual([]);
    }
  });

  it('plays every table to the end: each club the same number of games, each pair as often as num_games says', () => {
    for (const season of sim.seasons) {
      for (const group of season.groups.values()) {
        if (group.kind !== 'table' || group.table === null) continue;
        const label = nodeLabel(model, group.id);
        const games = season.matches.filter((m) => m.group === group.id);
        const clubs = group.seats.length;
        const limited = toInt(setting(model, group.id, 'num_limited_games'));
        const meetings = toInt(setting(model, group.id, 'num_games'));
        const each = Number.isNaN(limited) ? (clubs - 1) * meetings : limited;
        expect(games.length, label).toBe(clubs * each / 2);
        const carried = group.table.some((row) => row.played > each);
        for (const row of group.table) if (!carried) expect(row.played, label).toBe(each);
        expect(new Set(group.order).size, label).toBe(clubs);
      }
    }
  });

  it('decides every tie, with its winner first', () => {
    for (const season of sim.seasons) {
      for (const group of season.groups.values()) {
        if (group.kind !== 'tie' || group.order.length === 0) continue;
        const games = season.matches.filter((m) => m.group === group.id);
        const [first, second] = group.seats as [number, number];
        let a = 0;
        let b = 0;
        for (const m of games) {
          const goals = (side: 0 | 1): number => m.goals[side] + (m.extra?.[side] ?? 0) + (m.pens?.[side] ?? 0);
          a += m.home === first ? goals(0) : goals(1);
          b += m.home === first ? goals(1) : goals(0);
        }
        expect(games.length === 1 || games.length === 2, nodeLabel(model, group.id)).toBe(true);
        expect(a, nodeLabel(model, group.id)).not.toBe(b);
        expect(group.order).toEqual(a > b ? [first, second] : [second, first]);
      }
    }
  });

  it('gives every game a day from schedule.txt, and never more games to a line than it takes', () => {
    const lines = new Map<string, number>();
    for (const row of model.rows.schedule) {
      const key = `${row[0]}:${row[1]}:${row[2]}:${row[5]}`;
      lines.set(key, (lines.get(key) ?? 0) + toInt(row[4]));
    }
    for (const season of sim.seasons) {
      expect(season.matches.filter((m) => m.day === null)).toEqual([]);
      expect(season.findings.filter((f) => f.code.startsWith('calendar.'))).toEqual([]);
      const used = new Map<string, number>();
      for (const m of season.matches) {
        // The line is on the group itself or on the stage (or section) it sits in.
        let owner = m.group;
        while (!indexes(model).schedule.has(owner)) owner = model.nodes.get(owner)!.parent;
        const key = `${owner}:${m.day}:${m.round}:${m.time}`;
        used.set(key, (used.get(key) ?? 0) + 1);
      }
      for (const [key, count] of used) {
        expect(lines.has(key), `no line ${key}`).toBe(true);
        expect(count, key).toBeLessThanOrEqual(lines.get(key)!);
      }
    }
  });

  it('reports every club that has two games on one day, and nothing else as a clash', () => {
    for (const season of sim.seasons) {
      const days = new Map<string, number>();
      for (const m of season.matches) for (const team of [m.home, m.away]) days.set(`${team}:${m.day}`, (days.get(`${team}:${m.day}`) ?? 0) + 1);
      const doubled = [...days].filter(([, n]) => n > 1).length;
      const reported = season.findings.filter((f) => f.code === 'clash');
      // Notes, not warnings (Samer): the game has such days itself.
      expect(reported.every((f) => f.sev === 'info')).toBe(true);
      expect(doubled > 0).toBe(reported.length > 0);
      // Few enough that it is the calendar, not the simulator: a cup round on a league weekend.
      expect(doubled).toBeLessThan(40);
    }
  });

  it('is the same run again for the same seed', () => {
    const again = simulate(model, db, { seed: 1 });
    const digest = (s: SimSeason): string => s.matches.map((m) => `${m.group}:${m.home}:${m.away}:${m.day}:${m.goals.join('-')}`).join('|');
    expect(again.seasons.map(digest)).toEqual(sim.seasons.map(digest));
    expect(again.seasons.map((s) => s.findings)).toEqual(sim.seasons.map((s) => s.findings));
    const other = simulate(model, db, { seed: 2, seasons: 1 });
    expect(digest(other.seasons[0]!)).not.toBe(digest(sim.seasons[0]!));
  });
});

describe('stock: what is played and what is not', () => {
  const season = sim.seasons[0]!;
  const status = (path: string): string | undefined => season.comps.get(resolvePath(model, path)!)?.status;

  it('plays the leagues, the play-offs and the drawn cups of England', () => {
    for (const path of ['UEFA/ENGL/C13', 'UEFA/ENGL/C14', 'UEFA/ENGL/C60', 'UEFA/ENGL/C61', 'UEFA/ENGL/C414', 'UEFA/ENGL/C201', 'UEFA/ENGL/C202', 'UEFA/ENGL/C228']) {
      expect(status(path), path).toBe('played');
    }
  });

  it('plays the Premier League as 380 games over 38 rounds, with a champion and three clubs down', () => {
    const comp = resolvePath(model, 'UEFA/ENGL/C13')!;
    const group = resolvePath(model, 'UEFA/ENGL/C13/S1/G1')!;
    const games = season.matches.filter((m) => m.group === group);
    expect(games.length).toBe(380);
    expect(new Set(games.map((m) => m.round)).size).toBe(38);
    expect(season.comps.get(comp)?.champion).toBe(season.groups.get(group)!.order[0]);
    expect(season.moves.filter((m) => m.group === group).map((m) => [m.kind, m.position, m.to])).toEqual([
      ['relegated', 18, 14], ['relegated', 19, 14], ['relegated', 20, 14],
    ]);
    // Three come up for them: two straight from the table, one through the play-off competition.
    const up = season.moves.filter((m) => m.to === 13);
    expect(up.map((m) => nodeLabel(model, m.group)).sort()).toEqual(['C14/S1/G1', 'C14/S1/G1', 'C414/S5/G1']);
  });

  it('feeds the Championship play-offs from the table and plays them after it', () => {
    const table = season.groups.get(resolvePath(model, 'UEFA/ENGL/C14/S1/G1')!)!;
    const tie = (path: string) => season.groups.get(resolvePath(model, `UEFA/ENGL/C414/${path}`)!)!;
    expect(tie('S3/G1').seats).toEqual([table.order[4], table.order[7]]);
    expect(tie('S3/G2').seats).toEqual([table.order[5], table.order[6]]);
    expect(tie('S4/G1').seats).toEqual([table.order[2], tie('S3/G1').order[0]]);
    expect(tie('S4/G2').seats).toEqual([table.order[3], tie('S3/G2').order[0]]);
    expect(tie('S5/G1').seats).toEqual([tie('S4/G1').order[0], tie('S4/G2').order[0]]);
    expect(tie('S3/G1').firstDay!).toBeGreaterThan(table.lastDay!);
    expect(tie('S5/G1').firstDay!).toBeGreaterThan(tie('S4/G1').lastDay!);
  });

  it('splits the Scottish Premiership after 33 rounds and keeps the records', () => {
    const one = season.groups.get(resolvePath(model, 'UEFA/SCOT/C50/S1/G1')!)!;
    const top = season.groups.get(resolvePath(model, 'UEFA/SCOT/C50/S2/G1')!)!;
    const bottom = season.groups.get(resolvePath(model, 'UEFA/SCOT/C50/S2/G2')!)!;
    expect(top.seats).toEqual(one.order.slice(0, 6));
    expect(bottom.seats).toEqual(one.order.slice(6));
    expect(top.table!.every((row) => row.played === 38)).toBe(true);
    const before = new Map(one.table!.map((row) => [row.team, row.points]));
    for (const row of [...top.table!, ...bottom.table!]) expect(row.points).toBeGreaterThanOrEqual(before.get(row.team)!);
  });

  it('draws the FA Cup round by round and ends with one winner', () => {
    const comp = resolvePath(model, 'UEFA/ENGL/C201')!;
    const final = season.groups.get(resolvePath(model, 'UEFA/ENGL/C201/S14/G1')!);
    const champion = season.comps.get(comp)?.champion;
    expect(champion).not.toBeNull();
    if (final) expect(final.order[0]).toBe(champion);
    // Last season's table of the cup is its two finalists (CLAUDE.md §4.7).
    expect(season.end.tables.get(comp)!.slice(0, 2)).toContain(champion);
  });

  it('does not play what it would have to make up, and names the open question each time', () => {
    const reasons = new Map<string, string>();
    const whys = new Map<string, string | null>();
    for (const comp of season.comps.values()) {
      if (comp.status !== 'not-run') continue;
      reasons.set(model.nodes.get(comp.id)!.short, comp.reason!);
      whys.set(model.nodes.get(comp.id)!.short, comp.why);
    }
    expect(['C223', 'C39', 'C152', 'C90001', 'C1003'].map((c) => whys.get(c))).toEqual(['coefficient', 'conference', 'fixtures', 'invited', 'task']);
    expect([...season.comps.values()].filter((c) => c.status === 'played').every((c) => c.why === null)).toBe(true);
    expect(reasons.get('C223')).toContain('country coefficient rank');
    expect(reasons.get('C39')).toContain('open question 7');
    expect(reasons.get('C152')).toContain('How the fixtures of');
    expect(reasons.get('C90001')).toContain('The game itself picks who plays here');
    // Every pre-season tournament and both friendly competitions are left to the game.
    const invited = [...model.nodes.values()].filter((n) => n.level === LEVEL.SPECIAL || setting(model, n.id, 'comp_type') === 'INTERFRIENDLY');
    for (const node of invited) expect(season.comps.get(node.id)?.status, node.short).toBe('not-run');
    expect(season.findings.filter((f) => f.code === 'not-run').length).toBe(reasons.size);
  });

  it('seats the Scottish Cup by the league table: the top four wait in the quarter-finals (CONFIRMED, Samer)', () => {
    const comp = resolvePath(model, 'UEFA/SCOT/C219')!;
    const group = (p: string) => season.groups.get(resolvePath(model, `UEFA/SCOT/C219/${p}`)!)!;
    const table = readLeagues(db).get(50)!;
    expect(season.comps.get(comp)).toMatchObject({ status: 'played', why: null });
    expect(season.findings.filter((f) => f.comp === comp)).toEqual([]);
    // The pot holds the league's clubs in the order of its table as the season starts.
    expect(group('S1/G1').seats).toEqual(table);
    // Places 5 to 12 play the first round, 5 v 12 down to 8 v 9 ...
    expect(['G1', 'G2', 'G3', 'G4'].map((g) => group(`S2/${g}`).seats)).toEqual([
      [table[4], table[11]], [table[5], table[10]], [table[6], table[9]], [table[7], table[8]],
    ]);
    // ... and places 1 to 4 are at home to the winners in the quarter-finals.
    expect(['G1', 'G2', 'G3', 'G4'].map((g) => group(`S3/${g}`).seats[0])).toEqual(table.slice(0, 4));
  });

  it('takes the top of the table into a pot that is smaller than its league (CONFIRMED, Samer)', () => {
    // The Belgian cup takes 16 of the league's 18 (CLAUDE.md §4.5). Found by size, not by name:
    // every played competition whose one start task fills a pot from a league with clubs to spare.
    // (With more fills a club that is already in is left out, which the Copa del Rey test checks.)
    let smaller = 0;
    for (const row of model.rows.tasks) {
      if (row[1] !== 'start' || row[2] !== 'FillFromLeague' || row[5] !== '0') continue;
      const pot = season.groups.get(toInt(row[3]));
      const league = season.start.leagues.get(toInt(row[4])) ?? [];
      if (!pot || pot.kind !== 'pot' || pot.order.length === 0) continue;
      const fills = model.rows.tasks.filter((r) => r[1] === 'start' && r[0] === row[0] && r[2]!.startsWith('Fill')).length;
      if (fills !== 1 || league.length <= pot.seats.length) continue;
      smaller++;
      expect(pot.seats, nodeLabel(model, pot.id)).toEqual(league.slice(0, pot.seats.length));
    }
    expect(smaller).toBeGreaterThan(0);
  });

  it('gives a double winner\'s place to the cup\'s runner-up, and says so (CONFIRMED, Samer)', () => {
    const notes = sim.seasons.flatMap((s) => s.findings.filter((f) => f.code === 'fallback'));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((f) => f.sev === 'info')).toBe(true);
    for (const s of sim.seasons) {
      for (const note of s.findings.filter((f) => f.code === 'fallback')) {
        expect(s.comps.get(note.comp!)?.status, nodeLabel(model, note.comp!)).toBe('played');
        const seats = s.groups.get(note.id!)!.seats;
        expect(new Set(seats).size, nodeLabel(model, note.id!)).toBe(seats.length);
      }
    }
    // Stock's own case: Bayern won the league and the cup, so the Supercup is Bayern against the cup's runner-up.
    const superCup = season.groups.get(resolvePath(model, 'UEFA/GERM/C207/S1/G1')!)!;
    const pokal = season.start.tables.get(resolvePath(model, 'UEFA/GERM/C206')!)!;
    const bundesliga = season.start.tables.get(resolvePath(model, 'UEFA/GERM/C19')!)!;
    expect(pokal[0]).toBe(bundesliga[0]);
    expect([...superCup.seats].sort()).toEqual([pokal[0], pokal[1]].sort());
  });

  it('plays more of stock than it leaves out', () => {
    const count = (s: SimSeason, status: string): number => [...s.comps.values()].filter((c) => c.status === status).length;
    for (const s of sim.seasons) {
      expect(count(s, 'unfinished')).toBe(0);
      expect(count(s, 'played')).toBeGreaterThan(2 * count(s, 'not-run'));
    }
  });

  it('seats every club of the Copa del Rey once: a league fill leaves out who is already in', () => {
    const with_ = season;
    const comp = resolvePath(model, 'UEFA/SPAN/C208')!;
    expect(with_.comps.get(comp)?.status).toBe('played');
    const pots = ['S1/G1', 'S1/G2', 'S1/G3'].map((p) => with_.groups.get(resolvePath(model, `UEFA/SPAN/C208/${p}`)!)!);
    const clubs = pots.flatMap((p) => p.seats);
    expect(clubs.length).toBe(42);
    expect(new Set(clubs).size).toBe(42);
  });

  it('leaves a competition that is not due this year alone', () => {
    const worldCup = resolvePath(model, 'C1991')!;
    expect(season.comps.get(worldCup)).toMatchObject({ status: 'not-due', reason: 'It is next played in 2030.' });
    expect([...season.groups.values()].some((g) => compOf(model, g.id)?.id === worldCup)).toBe(false);
  });
});
