/** The Builder's board (CLAUDE.md section 7.5): blocks and wires read from the compdata model, and where they sit. */
import { LEVEL, nodePath } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { flowView, type FlowVM } from '../src/model/flow.ts';
import { blockHeight, fitScale, FLOW, FLOW_DOTS_PER_ROW, FLOW_MIN_SCALE, layoutFlow } from '../src/model/flow-layout.ts';
import { stockCtx } from './helpers.ts';
import { built, options } from './project-helpers.ts';

const ctx = stockCtx();
const flow = (path: string): FlowVM => {
  const vm = flowView(ctx, path);
  if (!vm) throw new Error(`no board for ${path}`);
  return vm;
};
const labels = (vm: FlowVM): string[] => vm.blocks.map((b) => `${b.label}: ${b.title} (${b.sub})`);
const wires = (vm: FlowVM): string[] => vm.wires.map((w) => `${w.from} > ${w.to} x${w.count}${w.drawn ? ' drawn' : ''}${w.tone ? ` ${w.tone}` : ''}`);

describe('the board of a stock competition', () => {
  it('names a league that comes in with a cap for its country apart from a whole league (ENTRY.md §2.7)', () => {
    const entries = labels(flow('AFC/C3005')).filter((l) => l.startsWith('Entry'));
    expect(entries).toEqual([
      'Entry · top N of league, cap per nation: CSL (the next 4, at most 4 of its country)',
      'Entry · top N of league, cap per nation: ROSHN Saudi League (the next 4, at most 4 of its country)',
      'Entry · top N of league, cap per nation: K League 1 (the next 4, at most 4 of its country)',
      'Entry · top N of league, cap per nation: A-League (the next 2, at most 2 of its country)',
      'Entry · from a table: 1st of MG ISL last season (FillFromCompTable)',
      'Entry · from a table: first 2 of MG ISL last season (FillFromCompTable)',
    ]);
  });

  it('shows a league as an entry, a table and where its places lead', () => {
    const vm = flow('UEFA/ENGL/C13');
    expect(labels(vm)).toEqual([
      'League table: League (20 clubs · 38 matchdays · Aug – May)',
      'Entry · from league: Premier League (20 clubs in the database)',
      'Exit · title: Champion (1st · 1 club)',
      'Exit · relegation: Relegated to EFL Championship (18th – 20th · 3 clubs)',
      'Stay: Stay in the league (2nd – 17th · 16 clubs)',
    ]);
    expect(wires(vm)).toEqual([
      'entry:league:13>table:S1/G1 > table:S1/G1 x1',
      'table:S1/G1 > exit:champion|Champion@table:S1/G1 x1 champion',
      'table:S1/G1 > exit:relegation|Relegated to EFL Championship@table:S1/G1 x3 relegation',
      'table:S1/G1 > exit:stay@table:S1/G1 x16 neutral',
    ]);
    const table = vm.blocks[0]!;
    expect(table).toMatchObject({ kind: 'table', band: 'stage', column: 0, focus: 'S1/G1' });
    // One dot per place, coloured by its zone: the title, then nothing, then the three that go down.
    expect(table.dots).toHaveLength(20);
    expect(table.dots[0]).toBe('champion');
    expect(table.dots.slice(17)).toEqual(['relegation', 'relegation', 'relegation']);
    expect(new Set(table.dots.slice(1, 17))).toEqual(new Set(['neutral']));
    expect(vm.columns).toBe(1);
  });

  it('gives every way out of a table its own exit', () => {
    expect(labels(flow('UEFA/ENGL/C14')).slice(2)).toEqual([
      'Exit · promotion: Promoted to Premier League (1st – 2nd · 2 clubs)',
      'Exit · play-off: Play-off: Promotion Playoff Semi-Final (3rd – 4th · 2 clubs)',
      'Exit · play-off: Play-off: Eliminator Tie (5th – 8th · 4 clubs)',
      'Exit · relegation: Relegated to EFL League One (22nd – 24th · 3 clubs)',
      'Stay: Stay in the league (9th – 21st · 13 clubs)',
    ]);
  });

  it('shows a play-off as the table places that come in and the rounds they play', () => {
    const vm = flow('UEFA/ENGL/C414');
    expect(labels(vm)).toEqual([
      'Knockout round: Eliminator Tie (2 ties · May)',
      'Two-leg tie: Promotion Playoff Semi-Final (2 ties · two legs · May)',
      'Knockout round: Promotion Playoff Final (1 tie · May)',
      'Entry · from a table: 5th – 8th of EFL Championship (by advancement)',
      'Entry · from a table: 3rd – 4th of EFL Championship (by advancement)',
      'Exit · promotion: Promoted to Premier League (the winner)',
    ]);
    // The two setup stages a play-off opens with hold no clubs, so they are not on the board.
    expect(vm.blocks.filter((b) => b.band === 'stage').map((b) => [b.kind, b.column, b.focus])).toEqual([['knockout', 0, 'S3'], ['two-leg', 1, 'S4'], ['knockout', 2, 'S5']]);
    // An entry sits above the round it joins.
    expect(vm.blocks.filter((b) => b.band === 'entry').map((b) => b.column)).toEqual([0, 1]);
    expect(wires(vm)).toContain('ko:S3 > ko:S4 x2');
  });

  it('shows who a super cup reads from last season', () => {
    expect(labels(flow('UEFA/ENGL/C228'))).toEqual([
      'Knockout round: Final (1 tie · Aug)',
      'Entry · from a table: 1st of Emirates FA Cup last season (FillFromCompTable)',
      'Entry · from a table: 1st of Premier League last season (FillFromCompTable)',
      'Exit · title: Champion (the winner)',
    ]);
  });

  it('shows a split league as its first table feeding the two that follow', () => {
    const vm = flow('UEFA/SCOT/C50');
    expect(vm.blocks.filter((b) => b.band === 'stage').map((b) => [b.title, b.column, b.dots.length])).toEqual([
      ['First Stage', 0, 12], ['Championship Group', 1, 6], ['Bottom Group', 1, 6],
    ]);
    expect(wires(vm)).toEqual(expect.arrayContaining(['table:S1/G1 > table:S2/G1 x6', 'table:S1/G1 > table:S2/G2 x6']));
    // Only a title is at stake in stock, so nobody "stays": that block is for tables clubs leave.
    expect(vm.blocks.filter((b) => b.band === 'exit').map((b) => b.label)).toEqual(['Exit · title']);
  });

  it('marks a draw: pots before every round, and dashed wires out of them', () => {
    const vm = flow('UEFA/ENGL/C201');
    const stages = vm.blocks.filter((b) => b.band === 'stage');
    expect(stages.filter((b) => b.kind === 'pots').length).toBeGreaterThan(5);
    expect(stages.at(-1)).toMatchObject({ kind: 'knockout', title: 'Final' });
    expect(vm.wires.some((w) => w.drawn)).toBe(true);
    expect(vm.wires.filter((w) => w.drawn).every((w) => vm.blocks.find((b) => b.key === w.from)!.kind === 'pots')).toBe(true);
    // Clubs join by tier, each league as its own entry.
    expect(vm.blocks.filter((b) => b.label === 'Entry · from league').map((b) => b.title)).toEqual(
      expect.arrayContaining(['Premier League', 'EFL Championship', 'EFL League One', 'EFL League Two']),
    );
  });

  it('turns many tables of one stage into one Groups block', () => {
    const groups = flow('UEFA/C223').blocks.filter((b) => b.kind === 'groups' || b.kind === 'table');
    expect(groups.length).toBeGreaterThan(0);
    for (const b of groups) expect(b.sub, b.title).toMatch(/club|group/);
  });

  it('has nothing to show for an address that is not a competition', () => {
    expect(flowView(ctx, 'UEFA/ENGL')).toBeNull();
    expect(flowView(ctx, 'UEFA/ENGL/C13/S1')).toBeNull();
    expect(flowView(ctx, 'nowhere')).toBeNull();
  });
});

describe('where the blocks sit', () => {
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  it('gives a block the height its lines need', () => {
    const plain = 2 * FLOW.border + FLOW.header + 2 * FLOW.pad + FLOW.title + FLOW.sub;
    expect(blockHeight({ dots: [] })).toBe(plain);
    expect(FLOW_DOTS_PER_ROW).toBe(14);
    const row = FLOW.dotsTop + FLOW.dot;
    expect(blockHeight({ dots: Array.from({ length: 12 }, () => 'neutral' as const) })).toBe(plain + row);
    expect(blockHeight({ dots: Array.from({ length: 14 }, () => 'neutral' as const) })).toBe(plain + row);
    expect(blockHeight({ dots: Array.from({ length: 20 }, () => 'neutral' as const) })).toBe(plain + row + FLOW.dotGap + FLOW.dot);
  });

  it('puts entries above the stage they feed, stages left to right and exits last', () => {
    const vm = flow('UEFA/ENGL/C414');
    const layout = layoutFlow(vm);
    const at = new Map(layout.boxes.map((b) => [b.key, b]));
    const step = FLOW.width + FLOW.gapX;
    expect(vm.blocks.filter((b) => b.band === 'stage').map((b) => at.get(b.key)!.x)).toEqual([0, step, 2 * step]);
    expect(at.get('exit:promotion|Promoted to Premier League@ko:S5')!.x).toBe(3 * step);
    for (const entry of vm.blocks.filter((b) => b.band === 'entry')) {
      const target = at.get(vm.wires.find((w) => w.from === entry.key)!.to)!;
      const box = at.get(entry.key)!;
      expect(box.x).toBe(target.x);
      expect(box.y + box.height).toBeLessThan(target.y);
    }
    expect(layout.width).toBe(4 * step - FLOW.gapX);
  });

  it('draws every wire as one curve, so one shape can turn into the next', () => {
    for (const path of ['UEFA/ENGL/C13', 'UEFA/ENGL/C414', 'UEFA/SCOT/C50', 'UEFA/ENGL/C201']) {
      const vm = flow(path);
      const layout = layoutFlow(vm);
      expect(layout.paths.map((p) => `${p.from}>${p.to}`).sort()).toEqual(vm.wires.map((w) => `${w.from}>${w.to}`).sort());
      for (const p of layout.paths) expect(p.path, path).toMatch(/^M-?\d+,-?\d+ C-?\d+,-?\d+ -?\d+,-?\d+ -?\d+,-?\d+$/);
    }
  });

  it('lays out every competition in stock with no block on top of another', () => {
    let boards = 0;
    for (const node of ctx.model.nodes.values()) {
      if (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL) continue;
      const path = nodePath(ctx.model, node.id);
      const vm = flowView(ctx, path);
      expect(vm, path).not.toBeNull();
      if (!vm) continue;
      boards++;
      const keys = vm.blocks.map((b) => b.key);
      expect(new Set(keys).size, path).toBe(keys.length);
      for (const w of vm.wires) expect(keys, path).toEqual(expect.arrayContaining([w.from, w.to]));
      for (const b of vm.blocks) expect(`${b.label}|${b.title}|${b.sub}`, path).not.toMatch(/undefined|NaN|\[object/);
      const layout = layoutFlow(vm);
      expect(layout.boxes).toHaveLength(vm.blocks.length);
      for (let i = 0; i < layout.boxes.length; i++) {
        const a = layout.boxes[i]!;
        expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= layout.width && a.y + a.height <= layout.height, `${path} ${a.key}`).toBe(true);
        for (let k = i + 1; k < layout.boxes.length; k++) expect(overlap(a, layout.boxes[k]!), `${path}: ${a.key} on ${layout.boxes[k]!.key}`).toBe(false);
      }
    }
    expect(boards).toBe(104);
  });
});

describe('the board of a competition that is being designed', () => {
  it('keeps its blocks when a setting changes, so they can move instead of being drawn again', () => {
    const zones = { champion: true, promotion: 2, promotionPlayoff: 4, relegation: 3, relegationPlayoff: 0 };
    const before = built([['league', 'UEFA/ENGL', options({ leagueId: 14, teams: 24, zones, promotesTo: 13, relegatesTo: 60 })]]);
    const after = built([['league', 'UEFA/ENGL', options({ leagueId: 14, teams: 24, zones: { ...zones, relegationPlayoff: 2 }, promotesTo: 13, relegatesTo: 60 })]]);
    const a = flowView(before.ctx, 'UEFA/ENGL/C9005')!;
    const b = flowView(after.ctx, 'UEFA/ENGL/C9005')!;

    expect(a.blocks.map((x) => x.label)).toEqual(['League table', 'Entry · from league', 'Exit · promotion', 'Exit · play-off', 'Exit · relegation', 'Stay']);
    expect(b.blocks.map((x) => x.label)).toEqual(['League table', 'Entry · from league', 'Exit · promotion', 'Exit · play-off', 'Exit · may go down', 'Exit · relegation', 'Stay']);
    // Every block that was there is still there under the same key; one is new.
    const keys = new Set(b.blocks.map((x) => x.key));
    expect(a.blocks.every((x) => keys.has(x.key))).toBe(true);
    // The table moved to make room, which is what the screen animates.
    const top = (vm: FlowVM): number => layoutFlow(vm).boxes.find((x) => x.key === 'table:S1/G1')!.y;
    expect(top(b)).toBeGreaterThan(top(a));
    expect(b.blocks[0]!.dots.filter((d) => d === 'relegation-playoff')).toHaveLength(2);
  });

  it('shows a seeded cup with byes as a pot, a first round and the rounds after it', () => {
    const { ctx: c } = built([['cup', 'UEFA/SCOT']]);
    const vm = flowView(c, 'UEFA/SCOT/C9005')!;
    expect(vm.blocks.filter((x) => x.band !== 'exit').map((x) => `${x.label}: ${x.title} (${x.sub.split(' · ')[0]})`)).toEqual([
      'Draw / pots: Setup Stage (12 clubs)',
      'Knockout round: Round 1 (4 ties)',
      'Knockout round: Quarter-Finals (4 ties)',
      'Knockout round: Semi-Finals (2 ties)',
      'Knockout round: Final (1 tie)',
      'Entry · from league: Scottish Prem (12 clubs in the database)',
    ]);
    // 12 clubs: the bottom eight play the first round, the top four wait for the quarter-finals.
    expect(vm.wires.map((w) => `${w.from} > ${w.to} x${w.count}`)).toEqual(expect.arrayContaining(['pots:S1 > ko:S2 x8', 'pots:S1 > ko:S3 x4', 'ko:S2 > ko:S3 x4']));
    expect(vm.wires.some((w) => w.drawn)).toBe(false);
  });
});

describe('fitting a board into its place', () => {
  it('draws it smaller when it is wider than the room, but never below half size', () => {
    expect(fitScale(800, 1000)).toBe(1);
    expect(fitScale(1000, 1000)).toBe(1);
    expect(fitScale(1250, 1000)).toBe(0.8);
    // Rounded down, so the board never ends up a pixel too wide.
    expect(fitScale(1868, 800)).toBe(0.5);
    expect(fitScale(1500, 1000)).toBe(0.66);
    expect(fitScale(5000, 1000)).toBe(FLOW_MIN_SCALE);
    // Before the place is measured (and when it is drawn to a string) it is full size.
    expect(fitScale(5000, null)).toBe(1);
    expect(fitScale(5000, 0)).toBe(1);
  });

  it('is what the Liga MX format needs: seven columns at half size are 934 pixels', () => {
    const { ctx: c } = built([['aperturaClausura', 'CCAF/MEXI', options({ finals: 'playIn' })]]);
    const layout = layoutFlow(flowView(c, 'CCAF/MEXI/C9005')!);
    expect(layout.width).toBe(7 * (FLOW.width + FLOW.gapX) - FLOW.gapX);
    expect(Math.round(layout.width * fitScale(layout.width, 900))).toBeLessThanOrEqual(934);
  });
});
