/** The Builder's view model (CLAUDE.md section 7.5): the project's designs, the open one, and what its inspector chooses from. */
import { describe, expect, it } from 'vitest';
import { builderView, FORMATS, nearestGroupCount, sortLabel, THROUGH, throughView } from '../src/model/builder.ts';
import { DESIGN_KINDS, EMPTY_PROJECT } from '../src/project/design.ts';
import { buildWorking } from '../src/project/working.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, named, options } from './project-helpers.ts';

describe('the formats', () => {
  it('are one for every kind of design, each saying which stock competition it is copied from', () => {
    expect(FORMATS.map((f) => f.kind)).toEqual([...DESIGN_KINDS]);
    // The last one is copied from none: it is put together by hand, from blocks.
    for (const f of FORMATS.filter((x) => x.kind !== 'blocks')) expect(f.about, f.label).toMatch(/^.+ As .+\.$|\(.+\)\.$/);
    expect(FORMATS.at(-1)).toMatchObject({ kind: 'blocks', label: 'From blocks' });
  });
});

describe('the Builder with nothing in it', () => {
  const vm = builderView(stockCtx(), EMPTY_PROJECT, buildWorking(stockWorkspace(), EMPTY_PROJECT), null);

  it('has no design open and nothing to write', () => {
    expect(vm.rows).toEqual([]);
    expect(vm.open).toBeNull();
    expect(vm.project).toEqual({ added: [], renumbered: { objects: 0, lines: 0 }, strings: 0 });
  });

  it('offers every country by name, then the confederations, then the root', () => {
    const nations = vm.parents.filter((p) => p.value.includes('/'));
    expect(nations.length).toBeGreaterThan(20);
    expect(nations.map((p) => p.label)).toEqual([...nations.map((p) => p.label)].sort((a, b) => a.localeCompare(b)));
    expect(vm.parents).toContainEqual({ value: 'UEFA/ENGL', label: 'England' });
    expect(vm.parents).toContainEqual({ value: 'UEFA', label: 'UEFA (confederation)' });
    // Africa has no country in stock compdata, but a pre-season tournament can still hang off the confederation.
    expect(vm.parents).toContainEqual({ value: 'CAF', label: 'CAF (confederation)' });
    expect(vm.parents.at(-1)).toEqual({ value: '', label: 'International (the root)' });
    expect(vm.parents.indexOf(vm.parents.find((p) => p.value === 'UEFA')!)).toBeGreaterThan(vm.parents.indexOf(nations.at(-1)!));
  });
});

describe('the Builder with a project', () => {
  const zones = { champion: true, promotion: 2, promotionPlayoff: 4, relegation: 3, relegationPlayoff: 0 };
  const { state, working, ctx } = built([
    ['league', 'UEFA/ENGL', named('Second Division', { leagueId: 14, teams: 24, zones, promotesTo: 13, relegatesTo: 60 })],
    ['playoff', 'UEFA/ENGL', named('Second Division Play-Off', { table: 'UEFA/ENGL/C9005/S1/G1' })],
    ['cup', 'UEFA/SCOT', named('Thistle Cup')],
    ['playoff', 'UEFA', named('Nowhere Play-Off')],
  ]);

  it('lists the designs with their format and place, and says which cannot be built', () => {
    const vm = builderView(ctx, state, working, null);
    expect(vm.rows.map((r) => [r.design.id, r.where, r.built.path])).toEqual([
      ['d1', 'League · England', 'UEFA/ENGL/C9005'],
      ['d2', 'Promotion play-off · England', 'UEFA/ENGL/C9006'],
      ['d3', 'Cup · Scotland', 'UEFA/SCOT/C9007'],
      ['d4', 'Promotion play-off · European FA', null],
    ]);
    expect(vm.rows[3]!.built.error).toMatch(/\S/);
    expect(vm.open).toBeNull();
    expect(vm.project.strings).toBe(3);
    expect(vm.project.added.find((a) => a.file === 'compobj')!.lines).toBeGreaterThan(20);
  });

  it('opens a design with its board, what it writes and what the validator says about it', () => {
    const { open } = builderView(ctx, state, working, 'd1');
    expect(open).not.toBeNull();
    expect(open!.crumbs).toBe('New · European FA › England · League');
    expect(open!.flow!.blocks.map((b) => b.label)).toEqual(['League table', 'Entry · from league', 'Exit · promotion', 'Exit · play-off', 'Exit · relegation', 'Stay']);
    // The league's own lines, and the four lines of advancement the play-off wrote from its table.
    // Its four kept places each have their initteams row, with nobody in it yet (ENTRY.md §3).
    expect(open!.writes).toEqual([
      { file: 'compobj', lines: 3 }, { file: 'settings', lines: 34 }, { file: 'standings', lines: 24 }, { file: 'advancement', lines: 4 },
      { file: 'schedule', lines: 46 }, { file: 'tasks', lines: 7 }, { file: 'initteams', lines: 4 }, { file: 'objectives', lines: 3 }, { file: 'compids', lines: 1 },
    ]);
    expect(open!.issues.map((i) => [i.sev, i.code])).toEqual([['warn', 'name.missing']]);
    expect(open!.issues[0]!.msg).toContain('TrophyName_Abbr15_9005');
  });

  it('follows the play-off into the exit of its league', () => {
    const { open } = builderView(ctx, state, working, 'd1');
    const playoff = open!.flow!.blocks.find((b) => b.label === 'Exit · play-off')!;
    expect(playoff.title).toContain('Promotion Playoff');
    expect(playoff.sub).toBe('3rd – 6th · 4 clubs');
    const own = builderView(ctx, state, working, 'd2').open!;
    expect(own.flow!.blocks.find((b) => b.band === 'entry')).toMatchObject({ label: 'Entry · from a table', title: '3rd – 6th of Second Division' });
    expect(own.flow!.blocks.at(-1)).toMatchObject({ label: 'Exit · promotion', title: 'Promoted to Premier League', sub: 'the winner' });
  });

  it('has no board for a design that cannot be built, only the reason', () => {
    const { open } = builderView(ctx, state, working, 'd4');
    expect(open!.flow).toBeNull();
    expect(open!.writes).toEqual([]);
    expect(open!.built.error).toMatch(/\S/);
    expect(builderView(ctx, state, working, 'd9').open).toBeNull();
  });

  it('puts the leagues of the design\'s own country first, top tier first', () => {
    const english = builderView(ctx, state, working, 'd1').leagues;
    expect(english.slice(0, 4)).toEqual([
      { value: 13, label: 'Premier League (13)', clubs: 20 },
      { value: 14, label: 'EFL Championship (14)', clubs: 24 },
      { value: 60, label: 'EFL League One (60)', clubs: 24 },
      { value: 61, label: 'EFL League Two (61)', clubs: 24 },
    ]);
    const rest = english.slice(4).map((l) => l.label);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)));
    expect(builderView(ctx, state, working, 'd3').leagues[0]).toEqual({ value: 50, label: 'Scottish Prem (50)', clubs: 12 });
  });

  it('offers the league tables and competitions of its country, the designed ones too', () => {
    const vm = builderView(ctx, state, working, 'd2');
    expect(vm.tables.map((t) => t.value)).toEqual(expect.arrayContaining(['UEFA/ENGL/C13/S1/G1', 'UEFA/ENGL/C14/S1/G1', 'UEFA/ENGL/C9005/S1/G1']));
    expect(vm.tables.find((t) => t.value === 'UEFA/ENGL/C9005/S1/G1')).toMatchObject({ slots: 24, label: 'Second Division: League (24 places)' });
    expect(vm.comps.map((c) => c.label)).toEqual(expect.arrayContaining(['Premier League', 'Emirates FA Cup', 'Second Division']));
    // It cannot read itself.
    expect(vm.comps.map((c) => c.value)).not.toContain('UEFA/ENGL/C9006');
  });
});

describe('tie-breakers', () => {
  it('are named in words, and an unknown one is still shown', () => {
    expect(sortLabel('GOALDIFF')).toBe('Goal difference');
    expect(sortLabel('H2HPOINTS')).toBe('Head-to-head points');
    expect(sortLabel('SOMETHING_NEW')).toBe('Something new');
  });
});

describe('an Apertura and a Clausura in the Builder', () => {
  const { state, working, ctx } = built([['aperturaClausura', 'CCAF/MEXI', named('Liga Nueva', { finals: 'playIn' })]]);
  const { open, rows } = builderView(ctx, state, working, 'd1');

  it('are one row and one open design with two competitions', () => {
    expect(rows.map((r) => [r.where, r.built.paths])).toEqual([['Apertura / Clausura · Mexico', ['CCAF/MEXI/C9005', 'CCAF/MEXI/C9006']]]);
    expect(open!.parts).toEqual([{ label: 'Apertura', path: 'CCAF/MEXI/C9005' }, { label: 'Clausura', path: 'CCAF/MEXI/C9006' }]);
    expect(open!.crumbs).toBe('New · CCAF › Mexico · Apertura / Clausura');
  });

  it('show the Apertura on the board: the table, then the rounds for the title as Liga MX plays them', () => {
    const blocks = open!.flow!.blocks;
    expect(blocks.filter((b) => b.band === 'stage').map((b) => `${b.label}: ${b.title} (${b.sub.split(' · ')[0]})`)).toEqual([
      'League table: League (18 clubs)', 'Knockout round: Play-In (2 ties)', 'Knockout round: 8th Seed (1 tie)',
      'Two-leg tie: Apertura Quarter-Finals (4 ties)', 'Two-leg tie: Apertura Semi-Finals (2 ties)', 'Two-leg tie: Apertura Finals (1 tie)',
    ]);
    expect(blocks.filter((b) => b.band === 'exit').map((b) => `${b.label}: ${b.sub}`)).toEqual(['Exit · title: the winner']);
    // The table feeds the play-in and the quarter-finals; the play-in feeds the eighth-seed game and the quarter-finals.
    const wires = open!.flow!.wires.map((w) => `${w.from} > ${w.to} ×${w.count}`);
    expect(wires).toEqual(expect.arrayContaining([
      'table:S1/G1 > ko:S2 ×4', 'table:S1/G1 > ko:S4 ×6', 'ko:S2 > ko:S3 ×2', 'ko:S2 > ko:S4 ×1', 'ko:S3 > ko:S4 ×1', 'ko:S4 > ko:S5 ×4', 'ko:S5 > ko:S6 ×2',
    ]));
  });

  it('count the lines of both tournaments, and say what is still missing for each', () => {
    // Twice the objects of Liga MX's Apertura: the competition, 6 stages, 11 groups.
    expect(open!.writes.find((w) => w.file === 'compobj')).toEqual({ file: 'compobj', lines: 36 });
    expect(open!.writes.find((w) => w.file === 'advancement')).toEqual({ file: 'advancement', lines: 40 });
    expect(open!.writes.find((w) => w.file === 'compids')).toEqual({ file: 'compids', lines: 2 });
    // Liga MX itself (341) belongs to the stock pair, so the new pair starts with a league id the database does not have yet.
    expect(state.designs[0]).toMatchObject({ options: { leagueId: 4000 } });
    // CompForge writes that league into the database; until it has clubs there is nobody to fill the tables from.
    expect(open!.issues.map((i) => [i.sev, i.code]).sort()).toEqual([['error', 'league.empty'], ['warn', 'name.missing'], ['warn', 'name.missing']]);
    expect(open!.league).toMatchObject({ leagueId: 4000, places: 18, error: null, spec: { like: 341, countryId: 83, level: 1 } });
  });
});

describe('a split league in the Builder', () => {
  it('writes the two tables of its second stage', () => {
    const { state, working, ctx } = built([['splitLeague', 'UEFA/SCOT', options({ relegation: 1, relegationPlayoff: 1 })]]);
    const { open } = builderView(ctx, state, working, 'd1');
    expect(open!.flow!.blocks.filter((b) => b.band === 'stage').map((b) => b.title)).toEqual(['First Stage', 'Championship Group', 'Bottom Group']);
    expect(open!.flow!.blocks.filter((b) => b.band === 'exit').map((b) => `${b.label}: ${b.sub}`)).toEqual([
      'Exit · title: 1st · 1 club', 'Exit · may go down: 5th · 1 club', 'Exit · relegation: 6th · 1 club', 'Stay: 1st – 4th · 4 clubs',
    ]);
  });
});

describe('groups, then a knockout: the ways stock has (KNOCKOUT.md)', () => {
  const ctx = stockCtx();

  it('offers four ways, each with the numbers of groups stock has it with', () => {
    expect(THROUGH.map((t) => t.value)).toEqual(['crossed', 'paired', 'draw', 'bestThirds']);
    expect(THROUGH.map((t) => t.label)).toEqual(['Top two, crossed over', 'Top two, groups in pairs', 'Top two, then a draw', 'Top two and the best third-placed']);
    for (const through of ['crossed', 'paired', 'draw'] as const) {
      expect(throughView(ctx, { groups: 4, through }).counts).toEqual([2, 4, 8, 16].map((n) => ({ value: n, label: `${n} groups` })));
    }
    // Left out, it is the crossed bracket: the format as it was before.
    expect(throughView(ctx, { groups: 4 }).value).toBe('crossed');
    expect(throughView(ctx, { groups: 6, through: 'bestThirds' }).counts.map((c) => c.value)).toEqual([6, 12]);
  });

  it('takes the nearest number of groups when the way changes, the smaller of two that are as near', () => {
    expect(nearestGroupCount('bestThirds', 4)).toBe(6);
    expect(nearestGroupCount('bestThirds', 8)).toBe(6);
    expect(nearestGroupCount('bestThirds', 9)).toBe(6);
    expect(nearestGroupCount('bestThirds', 16)).toBe(12);
    expect(nearestGroupCount('crossed', 6)).toBe(4);
    expect(nearestGroupCount('paired', 12)).toBe(8);
    expect(nearestGroupCount('draw', 4)).toBe(4);
  });

  it('says what each way does and which competition of the game it is a copy of', () => {
    const crossed = throughView(ctx, { groups: 4, through: 'crossed' });
    expect(crossed.lines).toEqual(['The top two of each group go through and cross over: a group winner meets the runner-up of the group mirrored to it (with four groups A1 v D2, B1 v C2).']);
    expect(crossed.original).toEqual({ name: 'Sveriges Cup', path: 'UEFA/SWED/C220' });

    const paired = throughView(ctx, { groups: 8, through: 'paired' });
    expect(paired.lines[0]).toContain('the winner of A meets the runner-up of B, the winner of B the runner-up of A');
    expect(paired.original).toEqual({ name: "Women's Intl. Cup", path: 'C2136' });

    const draw = throughView(ctx, { groups: 4, through: 'draw' });
    expect(draw.lines).toEqual([
      'The winners go into one pot and the runners-up into another, and every winner is drawn against a runner-up.',
      'The draw cannot put two clubs of one group together: the round carries the rows stock has for that (advance_maxteamsgroup, advance_maxteamsstageref).',
    ]);
    expect(draw.original).toEqual({ name: 'Asia Contl Cup', path: 'AFC/C3005' });

    const six = throughView(ctx, { groups: 6, through: 'bestThirds' });
    expect(six.lines).toEqual([
      'The top two of each group and the best 4 third-placed clubs go through to a round of 16. The third-placed clubs are ranked against each other in a pot of their own, and the last 2 of them are out.',
      'A third-placed club can meet the winner of its own group again in that round, as it can in stock: the validator notes it and does not hold the export.',
    ]);
    expect(six.original).toEqual({ name: 'European Champ.', path: 'UEFA/C980' });

    const twelve = throughView(ctx, { groups: 12, through: 'bestThirds' });
    expect(twelve.lines[0]).toContain('the best 8 third-placed clubs go through to a round of 32');
    expect(twelve.lines[0]).toContain('the last 4 of them are out');
    expect(twelve.lines[2]).toBe("The losers of the semi-finals play for third place. The round of the third-placed clubs carries the World Cup's own key (advance_2026_wc_third_place_setup); what that key does is not known.");
    expect(twelve.original).toEqual({ name: "Men's Int. Cup", path: 'C1991' });
  });

  it('has no words for a number of groups stock does not have: it says which numbers there are', () => {
    const four = throughView(ctx, { groups: 4, through: 'bestThirds' });
    expect(four.lines).toEqual(['Stock has the best third-placed clubs with 6 groups (the best four go on) and with 12 (the best eight), and with no other number.']);
    expect(four.counts.map((c) => c.value)).toEqual([6, 12]);
  });

  it('opens a group cup with its way, and any other design without one', () => {
    const { state, working, ctx: made } = built([
      ['groupsKnockout', 'UEFA/SWED'],
      ['groupsKnockout', 'UEFA/ENGL', options({ enter: [{ league: 14, clubs: 24 }], groups: 6, groupSize: 4, through: 'bestThirds' })],
      ['cup', 'UEFA/SCOT'],
    ]);
    const first = builderView(made, state, working, 'd1').open!;
    expect(first.built.error).toBeNull();
    expect(first.through).toMatchObject({ value: 'crossed', original: { name: 'Sveriges Cup', path: 'UEFA/SWED/C220' } });
    const second = builderView(made, state, working, 'd2').open!;
    expect(second.built.error).toBeNull();
    expect(second.through).toMatchObject({ value: 'bestThirds', original: { name: 'European Champ.', path: 'UEFA/C980' } });
    // The stages of the copy: the groups, the two pots, the round of 16 and so on.
    expect(second.flow!.blocks.filter((b) => b.band === 'stage').length).toBeGreaterThan(5);
    expect(builderView(made, state, working, 'd3').open!.through).toBeNull();
  });

  it('lists what can be played many times over: a competition with a group stage', () => {
    const { state, working, ctx: made } = built([['groupsKnockout', 'UEFA/SWED'], ['cup', 'UEFA/SCOT'], ['league', 'UEFA/ENGL', options({ leagueId: 14, teams: 24 })]]);
    expect(builderView(made, state, working, 'd1').open!.checkable).toEqual([{ label: '', path: 'UEFA/SWED/C9005' }]);
    expect(builderView(made, state, working, 'd2').open!.checkable).toEqual([]);
    expect(builderView(made, state, working, 'd3').open!.checkable).toEqual([]);
  });
});
