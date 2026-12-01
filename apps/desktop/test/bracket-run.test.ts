/**
 * A dry run brought onto the bracket (CLAUDE.md section 7.3): who the simulator drew into
 * every tie of a competition, and how each tie went. Stock data.
 */
import { resolvePath } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { bracketView } from '../src/model/bracket.ts';
import { bracketRun, type RunSettings } from '../src/model/bracket-run.ts';
import { runOf } from '../src/model/simulate.ts';
import { stockCtx } from './helpers.ts';

const ctx = stockCtx();
const RUN: RunSettings = { seed: 1 };
const season = runOf(ctx, RUN).seasons[0]!;
const id = (path: string): number => resolvePath(ctx.model, path)!;

describe('a dry run on the bracket', () => {
  it('FA Cup: every tie has its two clubs and one winner, as the simulator played it', () => {
    const run = bracketRun(ctx, 'UEFA/ENGL/C201', RUN)!;
    const rounds = bracketView(ctx, 'UEFA/ENGL/C201')!.rounds;
    const ties = rounds.flatMap((r) => r.ties);
    expect(run).toMatchObject({ status: 'played', reason: null, season: '2026/27', settings: RUN });
    expect(run.ties.size).toBe(ties.length);
    expect(ties.length).toBe(91);
    for (const tie of ties) {
      const result = run.ties.get(tie.id)!;
      const group = season.groups.get(tie.id)!;
      expect(result.sides.map((s) => s.club.id)).toEqual(group.seats);
      expect(result.sides.filter((s) => s.winner).map((s) => s.club.id)).toEqual([group.order[0]]);
      const [a, b] = result.sides;
      // The winner has more goals over the tie, or as many and more kicks in the shoot-out.
      const ahead = a.goals !== b.goals ? a.goals > b.goals : a.pens! > b.pens!;
      expect(a.winner).toBe(ahead);
      expect(a.pens === null).toBe(b.pens === null);
      if (a.pens !== null) expect(a.goals).toBe(b.goals);
      expect(result.detail).toContain(a.club.name);
      expect(result.detail).toContain(b.club.name);
      expect(result.detail).toMatch(/\((Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2} 202[67]\)$/);
    }
  });

  it('carries a winner on into the tie the bracket says it goes to', () => {
    const run = bracketRun(ctx, 'UEFA/ENGL/C201', RUN)!;
    const ties = bracketView(ctx, 'UEFA/ENGL/C201')!.rounds.flatMap((r) => r.ties);
    const linked = ties.filter((t) => t.winnerTo !== null && t.winnerSlot !== null);
    expect(linked.length).toBeGreaterThan(1);
    for (const tie of linked) {
      const winner = run.ties.get(tie.id)!.sides.find((s) => s.winner)!;
      expect(run.ties.get(tie.winnerTo!)!.sides[tie.winnerSlot! - 1]!.club.id).toBe(winner.club.id);
    }
    // The last tie's winner is the cup's winner, and the one the simulator names as its champion.
    const final = ties[ties.length - 1]!;
    expect(run.winner?.id).toBe(run.ties.get(final.id)!.sides.find((s) => s.winner)!.club.id);
    expect(run.winner?.id).toBe(season.comps.get(id('UEFA/ENGL/C201'))!.champion);
  });

  it('is the run of its seed: the same again, and another draw for another seed', () => {
    const pairs = (seed: number): string => [...bracketRun(ctx, 'UEFA/ENGL/C201', { ...RUN, seed })!.ties.values()].map((t) => t.sides.map((s) => s.club.id).join('v')).join(' ');
    expect(pairs(1)).toBe(pairs(1));
    expect(pairs(2)).not.toBe(pairs(1));
    expect(bracketRun(ctx, 'UEFA/ENGL/C201', RUN)).toBe(bracketRun(ctx, 'UEFA/ENGL/C201', { ...RUN }));
  });

  it('names the winner of a play-off, which has no champion place', () => {
    const run = bracketRun(ctx, 'UEFA/ENGL/C414', RUN)!;
    expect(run.status).toBe('played');
    expect(run.ties.size).toBe(5);
    expect(season.comps.get(id('UEFA/ENGL/C414'))!.champion).toBeNull();
    // It is the club that goes up through the play-off.
    const promoted = season.moves.find((m) => season.groups.get(m.group)?.comp === id('UEFA/ENGL/C414'))!;
    expect(run.winner?.id).toBe(promoted.team);
    // Two legs: the goals of a side are those of both games.
    const semi = run.ties.get(id('UEFA/ENGL/C414/S4/G1'))!;
    const games = season.matches.filter((m) => m.group === id('UEFA/ENGL/C414/S4/G1'));
    expect(games.length).toBe(2);
    const goals = (team: number): number => games.reduce((n, m) => n + (m.home === team ? m.goals[0] + (m.extra?.[0] ?? 0) : m.goals[1] + (m.extra?.[1] ?? 0)), 0);
    expect(semi.sides.map((s) => s.goals)).toEqual(semi.sides.map((s) => goals(s.club.id)));
    expect(semi.detail.split('; ').length).toBe(2);
  });

  it('plays the cups whose pots are read place by place: the top of the table waits for the later round', () => {
    // Samer's answer: a pot filled from a league holds its clubs in table order.
    const scottish = bracketRun(ctx, 'UEFA/SCOT/C219', RUN)!;
    expect(scottish).toMatchObject({ status: 'played', reason: null });
    expect(scottish.ties.size).toBe(bracketView(ctx, 'UEFA/SCOT/C219')!.rounds.flatMap((r) => r.ties).length);
    expect(scottish.winner).not.toBeNull();
    const table = season.start.leagues.get(50)!;
    const quarterFinals = ['G1', 'G2', 'G3', 'G4'].map((g) => scottish.ties.get(id(`UEFA/SCOT/C219/S3/${g}`))!.sides[0].club.id);
    expect(quarterFinals).toEqual(table.slice(0, 4));
  });

  it('plays a super cup of a double winner with the cup\'s runner-up', () => {
    // Stock: Bayern are first in both tables that fill the German Supercup.
    const superCup = bracketRun(ctx, 'UEFA/GERM/C207', RUN)!;
    expect(superCup.status).toBe('played');
    const pokal = season.start.tables.get(id('UEFA/GERM/C206'))!;
    const tie = [...superCup.ties.values()][0]!;
    expect(tie.sides.map((s) => s.club.id).sort()).toEqual([pokal[0], pokal[1]].sort());
  });

  it('says why when the competition was left out', () => {
    const europe = bracketRun(ctx, 'UEFA/C223', RUN)!;
    expect(europe).toMatchObject({ status: 'not-run', winner: null });
    expect(europe.ties.size).toBe(0);
    expect(europe.reason).toContain('open question 5');
    expect(europe.reason).not.toMatch(/\{(team|obj|league|day):/);
    expect(bracketRun(ctx, 'C1991', RUN)).toMatchObject({ status: 'not-due', reason: 'It is next played in 2030.' });
  });

  it('is nothing for an address that names no competition', () => {
    expect(bracketRun(ctx, 'UEFA/NOPE', RUN)).toBeNull();
    expect(bracketRun(ctx, 'UEFA/ENGL', RUN)).toBeNull();
  });
});
