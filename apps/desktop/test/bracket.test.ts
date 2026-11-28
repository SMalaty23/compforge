/** The Bracket view model and its layout on the stock FC 27 data (CLAUDE.md section 7.3). */
import { LEVEL, nodePath } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { bracketView, defaultBracketPath, defaultStart, halvesToFinal, hasBracket, type BracketVM } from '../src/model/bracket.ts';
import { CARD, layoutBracket } from '../src/model/bracket-layout.ts';
import { stockCtx } from './helpers.ts';

const ctx = stockCtx();
const DASH = String.fromCharCode(0x2013);
const view = (p: string): BracketVM => {
  const vm = bracketView(ctx, p);
  if (!vm) throw new Error(`no competition at ${p}`);
  return vm;
};
const round = (vm: BracketVM, name: string) => {
  const found = vm.rounds.find((r) => r.name === name);
  if (!found) throw new Error(`no round "${name}"`);
  return found;
};

describe('FA Cup: a draw before every round', () => {
  const vm = view('UEFA/ENGL/C201');

  it('has eight rounds with the ties the files give them', () => {
    expect(vm.rounds.map((r) => [r.name, r.ties.length])).toEqual([
      ['Round 1', 8], ['Round 2', 20], ['Round 3', 32], ['Round 4', 16], ['Round 5', 8], ['Round 6', 4], ['Semi-Finals', 2], ['Final', 1],
    ]);
    expect(vm.summary).toEqual(['8 knockout rounds', 'one leg', 'a draw before 7 rounds']);
  });

  it('marks drawn sides as drawn, not as a place in the pot', () => {
    const r3 = round(vm, 'Round 3');
    expect(r3.drawn).toBe(true);
    const drawn = { club: null, provisional: false, source: 'Drawn from Round 3 Draw', short: 'To be drawn', note: null, from: { kind: 'pot', drawn: true } };
    expect(r3.ties[0]!.sides).toEqual([drawn, drawn]);
    // A drawn round's winners go back into a pot, so no tie is fixed for them.
    expect(r3.ties.every((t) => t.winnerTo === null && t.winnerGets === 'Round 4 Draw')).toBe(true);
  });

  it('says which tier joins at which round', () => {
    expect(vm.rounds.map((r) => r.entering)).toEqual([
      ['EFL League Two'], ['EFL League One'], ['EFL Championship', 'Premier League'], [], [], [], [], [],
    ]);
  });

  it('links the semi-finals to the final and names what the winner gets', () => {
    const final = round(vm, 'Final').ties[0]!;
    expect(final.sides.map((s) => s.from)).toEqual([
      { kind: 'winner', tie: round(vm, 'Semi-Finals').ties[0]!.id },
      { kind: 'winner', tie: round(vm, 'Semi-Finals').ties[1]!.id },
    ]);
    expect(vm.winner).toEqual([
      'Champion',
      'Feeds UEFA Europa League (1st of the final table)',
      'Feeds FA Community Shield (1st of the final table)',
    ]);
  });

  it('opens on Round 5, the earliest round that fits a TV bracket', () => {
    expect(vm.defaultStart).toBe(4);
    expect(vm.rounds[vm.defaultStart]!.name).toBe('Round 5');
    expect(halvesToFinal(vm.rounds, 4)).toBe(true);
    expect(halvesToFinal(vm.rounds, 1)).toBe(false);
  });
});

describe('play-offs and play-ins: fixed paths', () => {
  it('Championship play-offs: 5 v 8 and 6 v 7, then 3rd and 4th wait in the semi-finals', () => {
    const vm = view('UEFA/ENGL/C414');
    const [eliminator, semi, final] = vm.rounds;
    expect(vm.rounds.map((r) => [r.name, r.legs, r.drawn])).toEqual([
      ['Eliminator Tie', 1, false], ['Promotion Playoff Semi-Final', 2, false], ['Promotion Playoff Final', 1, false],
    ]);
    expect(eliminator!.entering).toEqual([`5th ${DASH} 8th of EFL Championship`]);
    expect(semi!.entering).toEqual([`3rd ${DASH} 4th of EFL Championship`]);
    expect(eliminator!.ties.map((t) => [t.winnerTo, t.winnerSlot])).toEqual([[semi!.ties[0]!.id, 2], [semi!.ties[1]!.id, 2]]);
    expect(semi!.ties[0]!.sides.map((s) => [s.from.kind, s.source])).toEqual([
      ['table', '3rd of EFL Championship'],
      ['winner', 'Winner of Eliminator Tie, tie 1'],
    ]);
    // A club in a table place is the one holding it today, and it is what the box shows.
    const third = semi!.ties[0]!.sides[0]!;
    expect(third).toMatchObject({ provisional: true, club: expect.objectContaining({ name: expect.any(String) }) });
    expect(third.short).toBe(third.club!.name);
    // In the box: the tie's number when it has no name, its own name when it has one.
    expect(semi!.ties.map((t) => t.sides[1]!.short)).toEqual(['Winner of tie 1', 'Winner of tie 2']);
    expect(final!.ties[0]!.sides.map((s) => s.short)).toEqual(['Winner of 3 v 6', 'Winner of 4 v 5']);
    expect(final!.ties[0]!.winnerGets).toBe('Promoted to Premier League');
    expect(vm.winner).toEqual(['Promoted to Premier League']);
    expect(vm.defaultStart).toBe(0);
  });

  it('Liga MX: the loser of 7 v 8 gets a second chance, and the league stage is named', () => {
    const vm = view('CCAF/MEXI/C85');
    expect(vm.tables.map((t) => t.name)).toEqual(['Apertura']);
    const playIn = round(vm, 'Play-In');
    const eighth = round(vm, '8th Seed');
    expect(playIn.ties[0]).toMatchObject({ loserTo: eighth.ties[0]!.id, winnerGets: 'Apertura Quarter-Finals' });
    expect(eighth.ties[0]!.sides.map((s) => s.from)).toEqual([
      { kind: 'loser', tie: playIn.ties[0]!.id },
      { kind: 'winner', tie: playIn.ties[1]!.id },
    ]);
    const quarters = round(vm, 'Apertura Quarter-Finals');
    expect(quarters.entering).toEqual([`1st ${DASH} 6th of League`]);
    // Two rounds feed the quarter-finals and both have a "tie 1", so the box names the round.
    expect(quarters.ties.flatMap((t) => t.sides).filter((s) => s.from.kind === 'winner').map((s) => s.short)).toEqual([
      'Winner of 8th Seed', 'Winner of Play-In 1',
    ]);
  });

  it('World Cup: twelve groups are said once, and the third-place match stands apart', () => {
    const vm = view('C1991');
    const r32 = round(vm, 'Round of 32');
    // The eight third-placed teams reach the round through two pots; the cut is said where it happens.
    expect(r32.entering).toEqual([
      `1st ${DASH} 2nd of each of the 12 groups of Group Stage`,
      '3rd of each of the 12 groups of Group Stage (8 of the 12 go on from S5)',
    ]);
    expect(r32.ties.flatMap((t) => t.sides).filter((s) => s.from.kind === 'pot')).toHaveLength(8);
    expect(round(vm, 'Third Place').consolation).toBe(true);
    expect(round(vm, 'Third Place').ties[0]!.sides.map((s) => s.short)).toEqual(['Loser of tie 1', 'Loser of tie 2']);
    // The third-place match sits between the semi-finals and the final in the files; the final still reads "tie 1".
    expect(round(vm, 'Final').ties[0]!.sides.map((s) => s.short)).toEqual(['Winner of tie 1', 'Winner of tie 2']);
    expect(vm.rounds.filter((r) => !r.consolation).map((r) => r.ties.length)).toEqual([16, 8, 4, 2, 1]);
    expect(vm.rounds[vm.defaultStart]!.name).toBe('Round of 16');
  });

  it('European Championship: four of the six third-placed teams go on', () => {
    expect(round(view('UEFA/C980'), 'Round of 16').entering).toEqual([
      `1st ${DASH} 2nd of each of the 6 groups of Group Stage`,
      '3rd of each of the 6 groups of Group Stage (4 of the 6 go on from S3)',
    ]);
  });

  it('a super cup filled from last season names its clubs', () => {
    const shield = view('UEFA/ENGL/C228').rounds[0]!;
    expect(shield.ties[0]!.sides.map((s) => [s.club?.name, s.from.kind, s.provisional])).toEqual([
      ['Manchester City', 'club', false],
      ['Arsenal', 'club', false],
    ]);
    expect(shield.entering).toEqual(['1st of Emirates FA Cup last season', '1st of Premier League last season']);
    // A pot that is not shuffled hands out fixed places; whether those places are the fill order is still open.
    const supercopa = view('UEFA/SPAN/C225');
    expect(supercopa.rounds[0]!.ties[0]!.sides.map((s) => [s.from, s.source])).toEqual([
      [{ kind: 'pot', drawn: false }, '1st of Setup Stage'],
      [{ kind: 'pot', drawn: false }, '4th of Setup Stage'],
    ]);
    expect(supercopa.rounds[0]!.entering).toEqual(['first 2 of Copa de España last season', 'first 2 of LALIGA EA SPORTS last season']);
  });
});

describe('pots that only decide the order', () => {
  const vm = view('UEFA/C223');

  it('Champions League: a quarter-final takes both sides from a pot of two, so its path is fixed', () => {
    const r16 = round(vm, 'Round of 16');
    const quarters = round(vm, 'Quarter-Finals');
    expect(quarters.drawn).toBe(false);
    expect(quarters.ties[0]!.sides.map((s) => [s.from, s.short, s.note])).toEqual([
      [{ kind: 'winner', tie: r16.ties[0]!.id }, 'Winner of tie 1', 'Only the order of the two sides is drawn (Quarter-Finals Draw, group 1).'],
      [{ kind: 'winner', tie: r16.ties[1]!.id }, 'Winner of tie 2', 'Only the order of the two sides is drawn (Quarter-Finals Draw, group 1).'],
    ]);
    // The winner's next tie is known, and it is called by the round, not by the pot in between.
    expect(r16.ties.map((t) => t.winnerTo)).toEqual(quarters.ties.flatMap((t) => [t.id, t.id]));
    expect(r16.ties.every((t) => t.winnerGets === 'Quarter-Finals')).toBe(true);
    expect(vm.summary).toEqual(['7 knockout rounds', 'one and two legs', 'a draw before 4 rounds']);
  });

  it('a pot of two that feeds two different ties is still a draw', () => {
    const r16 = round(vm, 'Round of 16');
    expect(r16.drawn).toBe(true);
    expect(r16.ties.flatMap((t) => t.sides).every((s) => s.from.kind === 'pot' && s.short === 'To be drawn')).toBe(true);
  });

  it('says which league places join at which round, through the pots', () => {
    expect(round(vm, 'Playoff').entering).toEqual([`9th ${DASH} 24th of League`]);
    expect(round(vm, 'Round of 16').entering).toEqual([`1st ${DASH} 8th of League`]);
    // Third place in a Libertadores group drops into the Sudamericana play-offs.
    expect(round(view('CNBL/C1014'), 'Playoffs').entering).toEqual([
      '2nd of each of the 8 groups of Group Stage',
      '3rd of each of the 8 groups of Libertadores, Group Stage',
    ]);
  });

  it('a pot that ranks its teams again is not seen through: the NWSL semi-finals wait for the quarter-finals', () => {
    const nwsl = view('CCAF/UNIT/C2221');
    const [quarters, semis] = nwsl.rounds;
    expect(quarters!.ties.every((t) => t.winnerTo === null)).toBe(true);
    expect(semis!.ties[0]!.sides.map((s) => [s.from, s.short])).toEqual([
      [{ kind: 'pot', drawn: false }, '1st of S3'],
      [{ kind: 'pot', drawn: false }, '4th of S3'],
    ]);
  });
});

describe('every stock competition', () => {
  const paths = [...ctx.model.nodes.values()]
    .filter((n) => n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL)
    .map((n) => nodePath(ctx.model, n.id));
  const withRounds = paths.filter((p) => hasBracket(ctx, p));

  it('58 of the 104 have knockout rounds; a plain league has none', () => {
    expect(withRounds).toHaveLength(58);
    expect(hasBracket(ctx, 'UEFA/ENGL/C13')).toBe(false);
    expect(view('UEFA/ENGL/C13').rounds).toEqual([]);
    expect(bracketView(ctx, 'UEFA/ENGL')).toBeNull();
  });

  it('has no knockout slot without a source and none filled twice', () => {
    for (const p of withRounds) {
      for (const r of view(p).rounds) expect([p, r.name, r.open, r.doubled]).toEqual([p, r.name, 0, 0]);
    }
  });

  it('every tie has two sides, and every winner link points at a tie of a later round', () => {
    for (const p of withRounds) {
      const vm = view(p);
      const roundOf = new Map(vm.rounds.flatMap((r, i) => r.ties.map((t) => [t.id, i] as const)));
      vm.rounds.forEach((r, i) => {
        for (const tie of r.ties) {
          expect(tie.sides, `${p} ${r.name}`).toHaveLength(2);
          for (const target of [tie.winnerTo, tie.loserTo]) {
            if (target !== null) expect(roundOf.get(target)!, `${p} ${r.name}`).toBeGreaterThan(i);
          }
        }
      });
      expect(JSON.stringify(vm), p).not.toMatch(/undefined|NaN/);
    }
  });

  it('lays out from every round without overlapping boxes, broken lines or anything off the canvas', () => {
    let layouts = 0;
    for (const p of withRounds) {
      const vm = view(p);
      for (let start = 0; start < vm.rounds.length; start++) {
        const layout = layoutBracket(vm.rounds, start);
        layouts++;
        const where = `${p} from round ${start} (${layout.mode})`;
        expect(layout.boxes.length, where).toBe(vm.rounds.slice(start).reduce((n, r) => n + r.ties.length, 0));
        const ids = new Set(layout.boxes.map((b) => b.tie));
        for (const link of layout.links) expect(ids.has(link.from) && ids.has(link.to), where).toBe(true);
        for (const box of layout.boxes) {
          expect(box.x >= 0 && box.y >= CARD.header && box.x + CARD.width <= layout.width && box.y + CARD.height <= layout.height, where).toBe(true);
        }
        const sorted = [...layout.boxes].sort((a, b) => a.x - b.x || a.y - b.y);
        for (let i = 1; i < sorted.length; i++) {
          const a = sorted[i - 1]!;
          const b = sorted[i]!;
          if (a.x === b.x) expect(b.y - a.y, where).toBeGreaterThanOrEqual(CARD.height);
        }
      }
    }
    expect(layouts).toBe(220);
  });

  it('opens the Bracket tab on something that has rounds', () => {
    expect(defaultBracketPath(ctx, 'UEFA/ENGL/C201', null)).toBe('UEFA/ENGL/C201');
    // A league was open last: the first knockout competition next to it.
    expect(defaultBracketPath(ctx, 'UEFA/ENGL/C13', null)).toBe('UEFA/ENGL/C228');
    // Nothing remembered, Scotland open in World.
    expect(defaultBracketPath(ctx, null, 'UEFA/SCOT')).toBe('UEFA/SCOT/C219');
    // A nation that is only in the database: the first knockout competition in the tree.
    expect(defaultBracketPath(ctx, null, 'db:111')).toBe('C1991');
  });
});

describe('layout shapes', () => {
  it('FA Cup from Round 5 is a mirrored bracket: 4 ties a side, a draw marker where pairings are not fixed', () => {
    const vm = view('UEFA/ENGL/C201');
    const layout = layoutBracket(vm.rounds, vm.defaultStart);
    expect(layout.mode).toBe('mirrored');
    expect(layout.boxes.filter((b) => b.side === 'left')).toHaveLength(4 + 2 + 1);
    expect(layout.boxes.filter((b) => b.side === 'right')).toHaveLength(4 + 2 + 1);
    expect(layout.boxes.filter((b) => b.side === 'centre')).toHaveLength(1);
    // Only the semi-finals are tied to the final by advancement; the rounds before are drawn.
    expect(layout.links).toHaveLength(2);
    expect(layout.markers.map((m) => m.label)).toEqual(['draw', 'draw', 'draw', 'draw']);
    // Seven columns: Round 5, Round 6, Semi-Finals, Final, and back out again.
    expect(layout.width).toBe(7 * (CARD.width + CARD.gapX) - CARD.gapX);
    const final = layout.boxes.find((b) => b.side === 'centre')!;
    const semis = layout.boxes.filter((b) => vm.rounds[b.round]!.name === 'Semi-Finals');
    expect(semis.map((b) => b.y)).toEqual([final.y, final.y]);
  });

  it('World Cup from the Round of 16 follows the real paths, with the third-place match under the final', () => {
    const vm = view('C1991');
    const layout = layoutBracket(vm.rounds, vm.defaultStart);
    expect(layout.mode).toBe('mirrored');
    // 8 + 4 + 2 winners all have a fixed next tie.
    expect(layout.links).toHaveLength(14);
    expect(layout.markers).toEqual([]);
    const byTie = new Map(layout.boxes.map((b) => [b.tie, b]));
    const final = byTie.get(vm.rounds.find((r) => r.name === 'Final')!.ties[0]!.id)!;
    const third = byTie.get(vm.rounds.find((r) => r.name === 'Third Place')!.ties[0]!.id)!;
    expect(third.x).toBe(final.x);
    expect(third.y).toBeGreaterThan(final.y + CARD.height);
    // The two ties that feed a tie sit above and below it on the same side.
    for (const r of vm.rounds.slice(vm.defaultStart)) {
      for (const tie of r.ties) {
        if (tie.winnerTo === null) continue;
        const from = byTie.get(tie.id)!;
        const to = byTie.get(tie.winnerTo)!;
        if (to.side !== 'centre') expect(from.side).toBe(to.side);
      }
    }
  });

  it('Liga MX is a ladder: winner lines do not cross, the play-in loser line is its own kind', () => {
    const vm = view('CCAF/MEXI/C85');
    const layout = layoutBracket(vm.rounds, 0);
    expect(layout.mode).toBe('ladder');
    expect(layout.links.filter((l) => l.kind === 'loser')).toHaveLength(1);
    expect(layout.links.filter((l) => l.kind === 'winner')).toHaveLength(9);
    const y = new Map(layout.boxes.map((b) => [b.tie, b.y]));
    const quarters = vm.rounds.find((r) => r.name === 'Apertura Quarter-Finals')!.ties;
    const semis = vm.rounds.find((r) => r.name === 'Apertura Semi-Finals')!.ties;
    // Each semi-final sits between the two quarter-finals that feed it.
    for (const semi of semis) {
      const feeders = quarters.filter((q) => q.winnerTo === semi.id).map((q) => y.get(q.id)!);
      expect(feeders).toHaveLength(2);
      expect(y.get(semi.id)!).toBeGreaterThan(Math.min(...feeders));
      expect(y.get(semi.id)!).toBeLessThan(Math.max(...feeders));
    }
  });

  it('Champions League from the Round of 16 has every line and no draw marker; it fits a 1,440 screen', () => {
    const vm = view('UEFA/C223');
    const layout = layoutBracket(vm.rounds, vm.defaultStart);
    expect(vm.rounds[vm.defaultStart]!.name).toBe('Round of 16');
    expect(layout.mode).toBe('mirrored');
    expect(layout.links).toHaveLength(8 + 4 + 2);
    expect(layout.markers).toEqual([]);
    expect(layout.width).toBeLessThanOrEqual(1440 - 2 * 24);
  });

  it('a start that is out of range is clamped, and no rounds gives an empty layout', () => {
    const vm = view('UEFA/ENGL/C414');
    expect(layoutBracket(vm.rounds, 99).boxes).toHaveLength(1);
    expect(layoutBracket(vm.rounds, -3).boxes).toHaveLength(5);
    expect(layoutBracket([], 0)).toMatchObject({ width: 0, height: 0, boxes: [] });
    expect(defaultStart([])).toBe(0);
  });
});
