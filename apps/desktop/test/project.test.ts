/**
 * The project behind the Builder (CLAUDE.md sections 0.2 and 7): designs, and the working
 * model the engine makes of them. What an export writes is in export.test.ts.
 */
import { cloneModel, LEVEL, nodePath, removeNode, resolvePath, SEASON, serialize, setting } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { leaguesAt, leagueTablesAt, seasonAt } from '../src/project/defaults.ts';
import {
  DESIGN_KINDS, EMPTY_PROJECT, nextDesignId, numbersOf, parseProjectState, partsOf, pathOf, pathsOf, removeDesign, updateDesign,
} from '../src/project/design.ts';
import { buildWorking } from '../src/project/working.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built, options, projectOf } from './project-helpers.ts';

const ws = stockWorkspace();
const ctx = stockCtx();

describe('a new design', () => {
  it('takes the next free numbers and leaves 9001 to the league it is kept for', () => {
    const state = projectOf([['league', 'UEFA/ENGL'], ['cup', 'UEFA/SCOT'], ['preseason', 'UEFA/ENGL'], ['superCup', 'UEFA/ENGL']]);
    expect(state.designs.map((d) => [d.id, d.kind, pathOf(d)])).toEqual([
      ['d1', 'league', 'UEFA/ENGL/C9005'],
      ['d2', 'cup', 'UEFA/SCOT/C9006'],
      // A pre-season tournament hangs off the confederation, with a number after the stock ones (C90001 to C90011).
      ['d3', 'preseason', 'UEFA/C90012'],
      ['d4', 'superCup', 'UEFA/ENGL/C9007'],
    ]);
  });

  it('starts from what the country already has: its top league, its clubs, its season', () => {
    const [english, scottish] = projectOf([['league', 'UEFA/ENGL'], ['cup', 'UEFA/SCOT']]).designs;
    expect(english).toMatchObject({ kind: 'league', options: { leagueId: 13, teams: 20, games: 2, season: SEASON.JUL } });
    expect(scottish).toMatchObject({ kind: 'cup', options: { pairing: 'seeded', enter: [[{ league: 50, clubs: 12 }]] } });

    expect(leaguesAt(ctx, 'UEFA/ENGL').map((l) => [l.id, l.level, l.clubs])).toEqual([[13, 1, 20], [14, 2, 24], [60, 3, 24], [61, 4, 24]]);
    expect(leaguesAt(ctx, 'UEFA')).toEqual([]);
    expect(leagueTablesAt(ctx, 'UEFA/SCOT').map((t) => [t.path, t.slots])).toEqual([
      ['UEFA/SCOT/C50/S1/G1', 12], ['UEFA/SCOT/C50/S2/G1', 6], ['UEFA/SCOT/C50/S2/G2', 6],
    ]);
  });

  it('follows the calendar of a country whose season starts in January', () => {
    const january = [...ctx.model.nodes.values()].filter((n) => n.level === LEVEL.NATION && setting(ctx.model, n.id, 'schedule_seasonstartmonth') === 'JAN');
    expect(january.length).toBeGreaterThan(0);
    for (const nation of january) expect(seasonAt(ctx, nodePath(ctx.model, nation.id))).toBe(SEASON.JAN);
    expect(seasonAt(ctx, 'UEFA/ENGL')).toBe(SEASON.JUL);
    expect(seasonAt(ctx, 'UEFA/ENGL/C13')).toBe(SEASON.JUL);
  });

  it('of every format builds in England as it comes, with no validator error', () => {
    // An Apertura/Clausura needs a league with no competition of its own, which no stock country has to spare: see below.
    const { state, working } = built(DESIGN_KINDS.filter((kind) => kind !== 'aperturaClausura').map((kind) => [kind, 'UEFA/ENGL']));
    expect(working.designs.map((d) => [d.id, d.error])).toEqual(state.designs.map((d) => [d.id, null]));
    expect(working.designs.map((d) => d.path)).toEqual(state.designs.map(pathOf));
    expect(working.counts.errors).toBe(0);
    // Twelve competitions on top of stock pass three of FC 27's limits: 116 competitions of 115, 6,351 table places of 6,000 and
    // 689 board objectives of 670. Never held (Samer, 9 Dec 2026): a warning each, and the export raises them for Live Editor.
    // Then one warning for each competition: its name is not in the language database yet. The pre-season tournament has no
    // name, as in stock, and the two cups that hang together are two competitions.
    expect(working.issues.filter((i) => i.sev === 'warn').map((i) => i.code)).toEqual([
      'limit.game', 'limit.game', 'limit.game', ...Array.from({ length: 11 }, () => 'name.missing'),
    ]);
    expect(working.issues.filter((i) => i.code === 'limit.game').map((i) => i.msg.split(';')[0])).toEqual([
      'compids.txt has 116 rows', 'standings.txt has 6,351 rows', 'objectives.txt has 689 rows',
    ]);
    expect(working.liveEditor).toMatchObject({ COMPAVGS: 120, STAGEADVANCE: 120, STANDINGS: 6360, OBJECTIVES: 690, SETTINGS: 5500 });
    expect(working.files).not.toBeNull();
  });
});

describe('an Apertura and a Clausura', () => {
  it('are one design that makes two competitions, in a league that has none of its own', () => {
    const { state, working } = built([['aperturaClausura', 'UEFA/ENGL']]);
    const design = state.designs[0]!;
    // Three numbers: the two tournaments, and a league id, because every English league already has its competition.
    expect(design).toMatchObject({ kind: 'aperturaClausura', options: { assetId: 9005, clausuraId: 9006, leagueId: 9007, teams: 18, games: 1, finals: 'top8', twoLegged: true, start: 'JUL' } });
    expect(pathsOf(design)).toEqual(['UEFA/ENGL/C9005', 'UEFA/ENGL/C9006']);
    expect(numbersOf(design)).toEqual([9005, 9006, 9007]);
    expect(partsOf(design).map((p) => [p.label, p.nameKey, p.name])).toEqual([
      ['Apertura', 'TrophyName_Abbr15_9005', 'New league Apertura'], ['Clausura', 'TrophyName_Abbr15_9006', 'New league Clausura'],
    ]);

    expect(working.designs).toEqual([{ id: 'd1', path: 'UEFA/ENGL/C9005', paths: ['UEFA/ENGL/C9005', 'UEFA/ENGL/C9006'], error: null }]);
    // The league is new, so its row is written into the database first (CLAUDE.md section 4B).
    expect(working.operations.map((op) => (op.op === 'addCompetition' ? op.spec.kind : op.op))).toEqual(['addLeague', 'custom', 'custom']);
    const get = (path: string, key: string): string[] => working.model.rows.settings.filter((r) => r[0] === String(resolvePath(working.model, path)) && r[1] === key).map((r) => r[2]!);
    expect(get('UEFA/ENGL/C9005', 'league_type')).toEqual(['APERTURA']);
    expect(get('UEFA/ENGL/C9006', 'league_type')).toEqual(['CLAUSURA']);
    // As both stock Aperturas: the tournament's own asset id, then the league's.
    expect(get('UEFA/ENGL/C9005', 'asset_id')).toEqual(['9005', '9007']);
    expect(get('UEFA/ENGL/C9006', 'asset_id')).toEqual(['9006']);
    // Three names for FET: the two tournaments and the league, as stock has for Liga MX (85, 84 and 341). A new league has its own two names as well.
    expect(working.strings).toEqual([
      ['TrophyName_Abbr15_9005', 'New league Apertura'], ['TrophyName_Abbr15_9006', 'New league Clausura'], ['TrophyName_Abbr15_9007', 'New league'],
      ['LeagueName_9007', 'New league'], ['LeagueName_Abbr15_9007', 'New league'],
    ]);
    // CompForge writes the league into the database. It has no clubs yet, and that is the one error: there is nobody to fill from.
    expect(working.leagues).toMatchObject([{ design: 'd1', leagueId: 9007, error: null, spec: { leagueId: 9007, like: 13, countryId: 14, level: 1, name: 'England New league (1)', clubs: [] } }]);
    expect(working.issues.filter((i) => i.sev === 'error').map((i) => i.code)).toEqual(['league.empty']);
    expect(working.files).toBeNull();
  });

  it('take the next free numbers after them, the league id included', () => {
    const state = projectOf([['aperturaClausura', 'UEFA/ENGL'], ['cup', 'UEFA/ENGL']]);
    expect(pathOf(state.designs[1]!)).toBe('UEFA/ENGL/C9008');
  });

  it('export cleanly where the league exists and is free: in Mexico, once the stock pair is out', () => {
    const base = stockWorkspace();
    const model = cloneModel(base.model);
    for (const path of ['CCAF/MEXI/C84', 'CCAF/MEXI/C85']) removeNode(model, resolvePath(model, path)!);
    const ws2 = { ...base, model };
    // With Liga MX (341) free again, it is what a new pair in Mexico starts from: its 18 clubs, its kind of year.
    const state = projectOf([['aperturaClausura', 'CCAF/MEXI']], ws2);
    expect(state.designs[0]).toMatchObject({ options: { leagueId: 341, teams: 18, start: 'JUL' } });
    const working = buildWorking(ws2, state);
    expect(working.designs[0]!.error).toBeNull();
    expect(working.counts.errors).toBe(0);
    expect(working.files).not.toBeNull();
    // Only the two tournaments need a name: the league's own string is already in the game.
    expect(working.strings.map((s) => s[0])).toEqual(['TrophyName_Abbr15_9005', 'TrophyName_Abbr15_9006']);
  });

  it('say so when the league already has a competition, or the two share a number', () => {
    const taken = built([['aperturaClausura', 'UEFA/ENGL', options({ leagueId: 13 })]]).working.designs[0]!;
    expect(taken).toMatchObject({ path: null, paths: [] });
    expect(taken.error).toMatch(/league 13 already has a competition of its own \(C13\)/);
    const same = built([['aperturaClausura', 'UEFA/ENGL', options({ clausuraId: 9005 })]]).working.designs[0]!;
    expect(same.error).toMatch(/two different asset ids/);
    // Nothing of a pair that fails half-way is left in the model.
    const half = built([['aperturaClausura', 'UEFA/ENGL', options({ clausuraId: 13 })]]).working;
    expect(half.designs[0]!.error).toMatch(/asset id 13 is already used/);
    expect(resolvePath(half.model, 'UEFA/ENGL/C9005')).toBeUndefined();
  });

  it('are followed by a super cup that reads one of them when the numbers change', () => {
    const state = projectOf([
      ['aperturaClausura', 'UEFA/ENGL'],
      ['superCup', 'UEFA/ENGL', options({ from: [{ comp: 'UEFA/ENGL/C9005', places: 1 }, { comp: 'UEFA/ENGL/C9006', places: 1 }] })],
    ]);
    const changed = updateDesign(state, 'd1', options({ assetId: 9102, clausuraId: 9103 }));
    expect(changed.designs[1]).toMatchObject({ options: { from: [{ comp: 'UEFA/ENGL/C9102', places: 1 }, { comp: 'UEFA/ENGL/C9103', places: 1 }] } });
  });
});

describe('the working model', () => {
  it('is the loaded model itself while nothing is designed', () => {
    const working = buildWorking(ws, EMPTY_PROJECT);
    expect(working.model).toBe(ws.model);
    expect(working.files).toEqual(serialize(ws.model));
    expect(working).toMatchObject({ designs: [], added: [], strings: [], operations: [], renumbered: { objects: 0, lines: 0 } });
    // Worked out once per model: asking again costs nothing.
    expect(buildWorking(ws, { version: 1, designs: [] })).toBe(working);
  });

  it('holds a design in export form: renumbered, validated, and with the loaded model left alone', () => {
    const before = serialize(ws.model);
    const { working } = built([['league', 'UEFA/ENGL']]);

    expect(working.model).not.toBe(ws.model);
    expect(ws.model.nodes.size).toBe(1925);
    expect(serialize(ws.model)).toEqual(before);

    expect(working.designs).toEqual([{ id: 'd1', path: 'UEFA/ENGL/C9005', paths: ['UEFA/ENGL/C9005'], error: null }]);
    expect([...working.model.nodes.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 1928 }, (_, i) => i));
    expect(resolvePath(working.model, 'UEFA/ENGL/C9005/S1/G1')).toBeDefined();
    expect(working.added).toEqual([
      { file: 'compobj', lines: 3 }, { file: 'settings', lines: 13 }, { file: 'standings', lines: 20 }, { file: 'schedule', lines: 38 },
      { file: 'tasks', lines: 7 }, { file: 'initteams', lines: 4 }, { file: 'objectives', lines: 1 }, { file: 'compids', lines: 1 },
    ]);
    // Three new objects in England move every id after them.
    expect(working.renumbered).toEqual({ objects: 1068, lines: 15610 });
    // The notes are stock's own: three team ids no table has, and four about the third-placed clubs of the EURO and the World Cup.
    expect(working.counts).toEqual({ errors: 0, warnings: 1, infos: 7 });
    expect(working.strings).toEqual([['TrophyName_Abbr15_9005', 'New league']]);
    expect(working.nameOverrides.get('TrophyName_Abbr15_9005')).toBe('New league');
    expect(working.operations).toHaveLength(1);
    expect(working.files).toEqual(serialize(working.model));
  });

  it('reports a design that cannot be built and keeps the rest standing', () => {
    // A confederation has no league table of its own for a play-off to take clubs from.
    const { working } = built([['league', 'UEFA/ENGL'], ['playoff', 'UEFA'], ['cup', 'UEFA/SCOT']]);
    expect(working.designs.map((d) => d.path)).toEqual(['UEFA/ENGL/C9005', null, 'UEFA/SCOT/C9007']);
    expect(working.designs[1]!.error).toMatch(/\S/);
    expect(working.designs[1]!.error).not.toMatch(/^addCompetition/);
    expect(resolvePath(working.model, 'UEFA/C9006')).toBeUndefined();
    expect(working.operations).toHaveLength(2);
  });

  it('says so when the place a design was put under is gone', () => {
    const state = projectOf([['league', 'UEFA/ENGL']]);
    const moved = updateDesign(state, 'd1', (d) => ({ ...d, parent: 'UEFA/NOPE' }));
    expect(buildWorking(ws, moved).designs).toEqual([{ id: 'd1', path: null, paths: [], error: 'there is nothing at "UEFA/NOPE" to put it under' }]);
  });

  it('has no files to write while the validator has an error', () => {
    // A league of its own id, which the database does not have: its row is written, and with no clubs in it yet FillFromLeague has nobody to fill from.
    const { working } = built([['league', 'UEFA/ENGL', options({ leagueId: undefined })]]);
    expect(working.designs[0]!.error).toBeNull();
    expect(working.issues.filter((i) => i.sev === 'error').map((i) => i.code)).toContain('league.empty');
    expect(working.files).toBeNull();
  });
});

describe('changing a project', () => {
  const state = projectOf([
    ['league', 'UEFA/ENGL', options({ leagueId: 14, teams: 24 })],
    ['playoff', 'UEFA/ENGL', options({ table: 'UEFA/ENGL/C9005/S1/G1' })],
    ['superCup', 'UEFA/ENGL', options({ from: [{ comp: 'UEFA/ENGL/C9005', places: 1 }, { comp: 'UEFA/ENGL/C201', places: 1 }] })],
  ]);

  it('lets a play-off and a super cup follow the competition they point at when its number or place changes', () => {
    const renumbered = updateDesign(state, 'd1', options({ assetId: 9100 }));
    expect(renumbered.designs[1]).toMatchObject({ options: { table: 'UEFA/ENGL/C9100/S1/G1' } });
    expect(renumbered.designs[2]).toMatchObject({ options: { from: [{ comp: 'UEFA/ENGL/C9100', places: 1 }, { comp: 'UEFA/ENGL/C201', places: 1 }] } });

    const moved = updateDesign(state, 'd1', (d) => ({ ...d, parent: 'UEFA/SCOT' }));
    expect(moved.designs[1]).toMatchObject({ options: { table: 'UEFA/SCOT/C9005/S1/G1' } });

    // A change that does not move it leaves the others exactly as they were.
    const renamed = updateDesign(state, 'd1', (d) => ({ ...d, name: 'Second Division' }));
    expect(renamed.designs[1]).toBe(state.designs[1]);
    expect(updateDesign(state, 'd9', (d) => d)).toBe(state);
  });

  it('removes a design and never hands its id out again while a later one is there', () => {
    const fewer = removeDesign(state, 'd1');
    expect(fewer.designs.map((d) => d.id)).toEqual(['d2', 'd3']);
    expect(nextDesignId(fewer)).toBe('d4');
    expect(nextDesignId(EMPTY_PROJECT)).toBe('d1');
    // The play-off now points at a table that is gone, and says so instead of failing.
    expect(buildWorking(ws, fewer).designs[0]).toMatchObject({ id: 'd2', path: null });
  });

  it('reads a saved project back as it was, and drops what is not a design', () => {
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseProjectState(null)).toBe(EMPTY_PROJECT);
    expect(parseProjectState({ version: 2, designs: state.designs })).toBe(EMPTY_PROJECT);
    expect(parseProjectState({ version: 1, designs: 'no' })).toBe(EMPTY_PROJECT);
    const mixed = parseProjectState({
      version: 1,
      designs: [state.designs[0], { id: 'x1' }, { ...state.designs[1], kind: 'tournament' }, { ...state.designs[1], id: 'd1' }, 7, { ...state.designs[2], options: null }],
    });
    expect(mixed.designs).toEqual([state.designs[0]]);
  });
});
