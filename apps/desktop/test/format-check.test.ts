/**
 * A competition played many times over in the Builder (KNOCKOUT.md, Samer's paper: "run 200
 * seeded seasons of the format and report how often a same-group rematch or an empty slot
 * happens"). The counting is the engine's; here it is on designs as the Builder makes them.
 */
import { resolvePath, simulate } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { formatCheckView, hasGroupStage } from '../src/model/format-check.ts';
import { stockCtx } from './helpers.ts';
import { built, options } from './project-helpers.ts';

const RUNS = 30;
const CHAMPIONSHIP = [{ league: 14, clubs: 24 }];

describe('a design played many times over', () => {
  it('counts the rematches of a copy of the EURO, and shows the first on the bracket', () => {
    const { ctx } = built([['groupsKnockout', 'UEFA/ENGL', options({ enter: CHAMPIONSHIP, groups: 6, groupSize: 4, through: 'bestThirds' })]]);
    const path = 'UEFA/ENGL/C9005';
    expect(hasGroupStage(ctx, path)).toBe(true);
    const vm = formatCheckView(ctx, path, RUNS)!;
    expect(vm.runs).toBe(RUNS);
    expect(vm.lines.length).toBe(3);
    expect(vm.lines[0]).toBe('Played 30 times as the season 2026/27, each time with other draws and results (seeds 1 to 30).');
    expect(vm.lines[1]).toMatch(/^Two clubs of one group met again straight after the groups in \d+ of the 30 runs \(\d+%\): \d+ ties in all\. The first is the run with seed \d+\.$/);
    expect(vm.lines[2]).toBe('No place stayed empty, and it was played to the end every time.');
    // A rematch is a note: nothing to fix.
    expect(vm).toMatchObject({ found: false, leftOut: false });
    const seed = Number(/seed (\d+)\.$/.exec(vm.lines[1]!)![1]);
    expect(vm.rematch).toEqual({ seed, href: `#/bracket/UEFA/ENGL/C9005?run=${seed}` });
    // That link is the dry run with that seed: the Bracket screen draws the same season.
    const comp = resolvePath(ctx.model, path);
    const shown = simulate(ctx.model, ctx.db, { seed, seasons: 1 }).seasons[0]!;
    expect(shown.findings.filter((f) => f.comp === comp && f.code === 'rematch').length).toBeGreaterThan(0);
  });

  it.each(['crossed', 'paired', 'draw'] as const)('finds no rematch when the clubs go on "%s"', (through) => {
    const { ctx } = built([['groupsKnockout', 'UEFA/ENGL', options({ enter: [{ league: 14, clubs: 16 }], groups: 4, groupSize: 4, through })]]);
    const vm = formatCheckView(ctx, 'UEFA/ENGL/C9005', RUNS)!;
    expect(vm.lines).toEqual([
      'Played 30 times as the season 2026/27, each time with other draws and results (seeds 1 to 30).',
      'Two clubs of one group never met again straight after the groups.',
      'No place stayed empty, and it was played to the end every time.',
    ]);
    expect(vm).toMatchObject({ found: false, leftOut: false, rematch: null });
  });

  it('says of a copy of the World Cup that its key for the third-placed clubs is not applied', () => {
    const { ctx } = built([['groupsKnockout', 'UEFA/ENGL', options({ enter: [{ league: 14, clubs: 24 }, { league: 60, clubs: 24 }], groups: 12, groupSize: 4, through: 'bestThirds' })]]);
    const vm = formatCheckView(ctx, 'UEFA/ENGL/C9005', RUNS)!;
    expect(vm.leftOut).toBe(false);
    expect(vm.lines.at(-1)).toBe('It carries advance_2026_wc_third_place_setup, which the dry run does not apply: in the game, who meets whom there may differ, and these counts with it.');
  });

  it('does not link a run of a later year: the World Cup itself is played in 2030', () => {
    const vm = formatCheckView(stockCtx(), 'C1991', RUNS)!;
    expect(vm.lines[0]).toBe('Played 30 times as the season 2030/31, each time with other draws and results (seeds 1 to 30).');
    expect(vm.lines[1]).toMatch(/met again straight after the groups in \d+ of the 30 runs/);
    expect(vm.rematch).toBeNull();
  });

  it('plays the EURO itself in 2028, with the clubs its qualifiers of 2026 left in their table', () => {
    const vm = formatCheckView(stockCtx(), 'UEFA/C980', RUNS)!;
    expect(vm).toMatchObject({ runs: RUNS, leftOut: false, found: false, rematch: null });
    expect(vm.lines[0]).toBe('Played 30 times as the season 2028/29, each time with other draws and results (seeds 1 to 30).');
    expect(vm.lines[1]).toMatch(/met again straight after the groups in \d+ of the 30 runs/);
    expect(vm.lines[2]).toBe('No place stayed empty, and it was played to the end every time.');
  });

  it('says so when the dry run cannot play the competition', () => {
    // The Champions League: which country holds which coefficient rank is in none of the files.
    const vm = formatCheckView(stockCtx(), 'UEFA/C223', RUNS)!;
    expect(vm).toMatchObject({ runs: 1, leftOut: true, found: false, rematch: null });
    expect(vm.lines.length).toBe(1);
    expect(vm.lines[0]).toMatch(/^The dry run cannot play it, so nothing was counted\. .*coefficient/);
    // Names are put in: no template is left.
    expect(vm.lines[0]).not.toMatch(/\{(team|obj|league|day):/);
  });

  it('knows which competitions have a group stage', () => {
    const ctx = stockCtx();
    for (const path of ['UEFA/SWED/C220', 'C2136', 'AFC/C3005', 'UEFA/C980', 'C1991', 'UEFA/ENGL/C203']) expect(hasGroupStage(ctx, path), path).toBe(true);
    for (const path of ['UEFA/ENGL/C13', 'UEFA/ENGL/C201', 'UEFA/ENGL', 'nowhere']) expect(hasGroupStage(ctx, path), path).toBe(false);
    expect(formatCheckView(ctx, 'nowhere')).toBeNull();
  });
});
