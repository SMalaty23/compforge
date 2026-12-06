/**
 * Team entry (ENTRY.md, Samer's paper): every fill task of tasks.txt as a typed rule.
 *
 * The paper asks that every stock fill row goes through unchanged and that an action nobody
 * knows is kept, never dropped. The counts are the paper's own table (§0), which was counted
 * on these files.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, ENTRY_READING, ENTRY_SOURCE, entriesOf, entryCells, entryCount, entryLeague, entryRow, entryRuleOf, entryTable, isEntryRow, OWN_TABLE,
  resolvePath, TASK_COL, toInt, type CustomSpec, type EntryKind, type EntryRule,
} from '../src/index.ts';
import { stockModel } from './helpers.ts';

const stock = stockModel();
const fills = stock.rows.tasks.filter(isEntryRow);

describe('the fill rows of stock, read as rules', () => {
  it('has the ten actions as often as the paper counts them, and none it cannot read', () => {
    const count = (kind: EntryKind, also?: (rule: EntryRule) => boolean): number =>
      fills.map(entryRuleOf).filter((rule) => rule.kind === kind && (also?.(rule) ?? true)).length;
    expect(fills.length).toBe(564);
    expect({
      FillFromLeague: count('league', (r) => r.kind === 'league' && !r.inOrder),
      FillFromLeagueInOrder: count('league', (r) => r.kind === 'league' && r.inOrder),
      FillWithTeam: count('team'),
      FillFromCompTable: count('table'),
      FillFromCompTableBackupLeague: count('tableBackupLeague'),
      FillFromCompTablePosBackupSameLeague: count('tableBackupOwnLeague'),
      FillFromLeagueMaxFromCountry: count('leagueCapped'),
      FillFromTopCoefficientCountry: count('coefficient'),
      FillFromTopYear5CoefficientCountry: count('coefficientSeason'),
      FillFromSpecialTeamsWithNation: count('nation'),
      unknown: count('unknown'),
    }).toEqual({
      FillFromLeague: 62, FillFromLeagueInOrder: 12, FillWithTeam: 165, FillFromCompTable: 25, FillFromCompTableBackupLeague: 26,
      FillFromCompTablePosBackupSameLeague: 1, FillFromLeagueMaxFromCountry: 19, FillFromTopCoefficientCountry: 212,
      FillFromTopYear5CoefficientCountry: 2, FillFromSpecialTeamsWithNation: 40, unknown: 0,
    });
  });

  it('writes every one of them back cell for cell', () => {
    for (const row of fills) {
      const written = entryRow(toInt(row[TASK_COL.comp]), toInt(row[TASK_COL.target]), entryRuleOf(row));
      expect(written, row.join(',')).toEqual([...row]);
    }
  });

  it('fills groups only, at season start only', () => {
    // ENTRY.md §0: "target is always a group (level 5)".
    for (const entry of entriesOf(stock)) expect(stock.nodes.get(entry.target)?.level, String(entry.row)).toBe(5);
    expect(stock.rows.tasks.filter((row) => (row[TASK_COL.action] ?? '').startsWith('Fill') && row[TASK_COL.when] !== 'start')).toEqual([]);
  });

  it('keeps the order of the file, competition by competition', () => {
    const all = entriesOf(stock);
    expect(all.map((e) => e.row)).toEqual([...all.map((e) => e.row)].sort((a, b) => a - b));
    const supercopa = resolvePath(stock, 'UEFA/SPAN/C225')!;
    const laLiga = resolvePath(stock, 'UEFA/SPAN/C53')!;
    const copa = resolvePath(stock, 'UEFA/SPAN/C208')!;
    // The Copa's two finalists, with LaLiga as the league to fall back on, then LaLiga's top two.
    expect(entriesOf(stock, supercopa).map((e) => e.rule)).toEqual([
      { kind: 'tableBackupLeague', comp: copa, league: 53, count: 2 },
      { kind: 'table', comp: laLiga, count: 2 },
    ]);
  });

  it('names a slot and a team with FillWithTeam: the slots of a group run from 1 to its places', () => {
    const slots = new Map<number, number[]>();
    for (const entry of entriesOf(stock)) if (entry.rule.kind === 'team') slots.set(entry.target, [...(slots.get(entry.target) ?? []), entry.rule.slot]);
    expect(slots.size).toBe(13);
    for (const [group, list] of slots) {
      const places = stock.rows.standings.filter((row) => toInt(row[0]) === group).length;
      expect([...list].sort((a, b) => a - b), String(group)).toEqual(Array.from({ length: places }, (_, i) => i + 1));
    }
  });

  it('has a competition that takes its own holder: the Champions League fills from its own table', () => {
    const ucl = resolvePath(stock, 'UEFA/C223')!;
    expect(entriesOf(stock, ucl)[0]!.rule).toEqual({ kind: 'table', comp: ucl, count: 1 });
  });
});

describe('a rule', () => {
  it('knows what it takes teams from, how many, and how sure its reading is', () => {
    const rules: EntryRule[] = [
      { kind: 'league', league: 13, inOrder: false, part: 0 },
      { kind: 'team', slot: 3, team: 111130 },
      { kind: 'table', comp: 7, count: 2 },
      { kind: 'tableBackupLeague', comp: 7, league: 53, count: 2 },
      { kind: 'tableBackupOwnLeague', comp: 7, count: 1 },
      { kind: 'leagueCapped', league: 350, count: 4, cap: 4 },
      { kind: 'coefficient', rank: 5, count: 3, cap: 4 },
      { kind: 'coefficientSeason', rank: 1, count: 1 },
      { kind: 'nation', nation: 54, count: 5 },
    ];
    expect(rules.map((r) => ENTRY_SOURCE[r.kind])).toEqual(['league', 'team', 'comp', 'comp', 'comp', 'league', 'coefficient rank', 'coefficient rank', 'nation']);
    expect(rules.map(entryCount)).toEqual([null, 1, 2, 2, 1, 4, 3, 1, 5]);
    expect(rules.map(entryTable)).toEqual([null, null, 7, 7, 7, null, null, null, null]);
    expect(rules.map(entryLeague)).toEqual([13, null, null, 53, null, 350, null, null, null]);
    // What Samer confirmed (CLAUDE.md §4.5) and what is the paper's best reading. Which lists a
    // nation row searches is his answer of 5 Dec 2026.
    expect(rules.map((r) => ENTRY_READING[r.kind])).toEqual(['confirmed', 'confirmed', 'confirmed', 'confirmed', 'paper', 'paper', 'paper', 'paper', 'confirmed']);
  });

  it('is written with the columns the paper gives each action', () => {
    expect(entryRow(1727, 1729, { kind: 'nation', nation: 54, count: 5 })).toEqual(['1727', 'start', 'FillFromSpecialTeamsWithNation', '1729', '5', '54', '0']);
    expect(entryRow(234, 236, { kind: 'tableBackupLeague', comp: 511, league: 13, count: 1 })).toEqual(['234', 'start', 'FillFromCompTableBackupLeague', '236', '511', '13', '1']);
    expect(entryCells({ kind: 'leagueCapped', league: 2012, count: 4, cap: 4 })).toEqual({ action: 'FillFromLeagueMaxFromCountry', params: [2012, 4, 4] });
    expect(entryCells({ kind: 'league', league: 39, inOrder: false, part: 2 })).toEqual({ action: 'FillFromLeague', params: [39, 2, 0] });
  });

  it('keeps an action nobody knows, and a row that is not what its action takes', () => {
    const odd = ['12', 'start', 'FillFromTheMoon', '14', '3', 'x', '0'];
    expect(entryRuleOf(odd)).toEqual({ kind: 'unknown', action: 'FillFromTheMoon', params: ['3', 'x', '0'] });
    expect(entryRow(12, 14, entryRuleOf(odd))).toEqual(odd);
    // A third number where stock always has 0: kept as it is, not read as a team in a slot.
    const third = ['12', 'start', 'FillWithTeam', '14', '1', '243', '9'];
    expect(entryRuleOf(third).kind).toBe('unknown');
    expect(entryRow(12, 14, entryRuleOf(third))).toEqual(third);
    // A number written another way than a number is written would not come back the same.
    const padded = ['12', 'start', 'FillFromLeague', '14', '013', '0', '0'];
    expect(entryRuleOf(padded).kind).toBe('unknown');
    expect(entryRow(12, 14, entryRuleOf(padded))).toEqual(padded);
  });
});

describe('a competition that is spelled out can be entered every way stock has', () => {
  it('writes each fill as its task, in the order given', () => {
    const model = stockModel();
    const spec: CustomSpec = {
      kind: 'custom', assetId: 9100, compType: 'CUP',
      dependsOn: ['CNBL/C1003'],
      stages: [
        {
          type: 'setup',
          groups: [{
            slots: 16,
            fill: [
              { comp: OWN_TABLE, places: 1 },
              { comp: 'UEFA/ENGL/C201', places: 1, backupLeague: 13 },
              { comp: 'UEFA/C226', places: 1, backupOwnLeague: true },
              { league: 350, top: 4, cap: 4 },
              { nation: 54, clubs: 2 },
              { coefficientRank: 3, clubs: 1, cap: 2 },
              { seasonCoefficientRank: 1, clubs: 1 },
              { teams: [243, 241], firstSlot: 15 },
              { league: 39, part: 1 },
              { league: 14, inOrder: true },
            ],
          }],
        },
      ],
    };
    const { comp } = addCompetition(model, resolvePath(model, 'CNBL')!, spec);
    const faCup = resolvePath(model, 'UEFA/ENGL/C201')!;
    const uecl = resolvePath(model, 'UEFA/C226')!;
    expect(entriesOf(model, comp).map((e) => e.rule)).toEqual([
      { kind: 'table', comp, count: 1 },
      { kind: 'tableBackupLeague', comp: faCup, league: 13, count: 1 },
      { kind: 'tableBackupOwnLeague', comp: uecl, count: 1 },
      { kind: 'leagueCapped', league: 350, count: 4, cap: 4 },
      { kind: 'nation', nation: 54, count: 2 },
      { kind: 'coefficient', rank: 3, count: 1, cap: 2 },
      { kind: 'coefficientSeason', rank: 1, count: 1 },
      { kind: 'team', slot: 15, team: 243 },
      { kind: 'team', slot: 16, team: 241 },
      { kind: 'league', league: 39, inOrder: false, part: 1 },
      { kind: 'league', league: 14, inOrder: true, part: 0 },
    ]);
    // The competition it has to wait for, as the Sudamericana names the Libertadores.
    const waits = model.rows.settings.filter((row) => toInt(row[0]) === comp && row[1] === 'advance_teamcompdependency').map((row) => toInt(row[2]));
    expect(waits).toEqual([resolvePath(model, 'CNBL/C1003')!]);
  });

  it('takes clubs out of another competition by advancement', () => {
    const model = stockModel();
    const thirds = 'CNBL/C1003/S3/G3';
    const { comp } = addCompetition(model, resolvePath(model, 'CNBL')!, {
      kind: 'custom', assetId: 9101, compType: 'CUP',
      stages: [{ type: 'setup', groups: [{ slots: 8, fromOutside: Array.from({ length: 8 }, (_, i) => ({ path: thirds, position: i + 1, slot: i + 1 })) }] }],
    });
    const pot = model.nodes.get(model.nodes.get(comp)!.children[0]!)!.children[0]!;
    const from = resolvePath(model, thirds)!;
    expect(model.rows.advancement.filter((row) => toInt(row[2]) === pot).map((row) => row.join(','))).toEqual(
      Array.from({ length: 8 }, (_, i) => `${from},${i + 1},${pot},${i + 1}`),
    );
  });

  it('refuses what cannot be written', () => {
    const under = resolvePath(stock, 'CNBL')!;
    const pot = (group: object): CustomSpec => ({ kind: 'custom', assetId: 9102, compType: 'CUP', stages: [{ type: 'setup', groups: [{ slots: 4, ...group }] }] });
    const build = (spec: CustomSpec): void => { addCompetition(stockModel(), under, spec); };
    expect(() => build(pot({ fill: [{ comp: 'UEFA/NOPE/C1', places: 1 }] }))).toThrow(/no competition at "UEFA\/NOPE\/C1"/);
    expect(() => build(pot({ fill: [{ comp: OWN_TABLE, places: 1, backupLeague: 13, backupOwnLeague: true }] }))).toThrow(/not both/);
    expect(() => build(pot({ fill: [{ nation: 54, clubs: 0 }] }))).toThrow(/must be 1 or more/);
    expect(() => build(pot({ fill: [{ league: 350, top: 2, cap: 0 }] }))).toThrow(/the most clubs of a country must be 1 or more/);
    expect(() => build(pot({ fromOutside: [{ path: 'CNBL/C1003/S3', position: 1, slot: 1 }] }))).toThrow(/no group at/);
    expect(() => build(pot({ fromOutside: [{ path: 'CNBL/C1003/S3/G3', position: 9, slot: 1 }] }))).toThrow(/which has 8/);
    expect(() => build(pot({ fromOutside: [{ path: 'CNBL/C1003/S3/G3', position: 1, slot: 5 }] }))).toThrow(/sent to place 5/);
    expect(() => build({ ...pot({}), dependsOn: ['CNBL/C1003/S3'] })).toThrow(/no competition at "CNBL\/C1003\/S3" to settle first/);
  });
});
