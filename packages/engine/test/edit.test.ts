import { describe, expect, it } from 'vitest';
import {
  addPrototypeCompetition, addNode, cloneModel, compOf, diff, LEVEL, nodePath, parse, removeNode, renumber, resolvePath,
  serialize, setting, slotCount, subtreeIds, toInt, type PrototypeSpec, type Model,
} from '../src/index.ts';
import { isCanonical, stockFiles, stockModel, tinyFiles, unresolved } from './helpers.ts';

const england = (m: Model): number => resolvePath(m, 'UEFA/ENGL')!;
const stagesOf = (m: Model, comp: number): string[] =>
  m.nodes.get(comp)!.children.map((c) => `${m.nodes.get(c)!.short}:${m.nodes.get(c)!.long}:${m.nodes.get(c)!.children.length}`);

describe('addNode', () => {
  it('hands out ids after the highest one and never reuses a removed id before renumbering', () => {
    const m = parse(tinyFiles());
    const a = addNode(m, { level: 3, short: 'C14', parent: 2 });
    expect(a).toBe(8);
    expect(m.nodes.get(a)).toMatchObject({ long: ' ', parent: 2, children: [] });
    removeNode(m, a);
    expect(addNode(m, { level: 3, short: 'C15', parent: 2 })).toBe(9);
    expect(() => addNode(m, { level: 3, short: 'C16', parent: 12345 })).toThrow(/parent 12345 does not exist/);
  });
});

describe('addPrototypeCompetition (prototype templates)', () => {
  it('builds a league: one stage, one group, fill and stats tasks, a weekly schedule', () => {
    const m = stockModel();
    const { comp, stages } = addPrototypeCompetition(m, england(m), { kind: 'league', assetId: 9990, teams: 20, legs: 2 });
    expect(m.nodes.get(comp)).toMatchObject({ level: LEVEL.COMP, short: 'C9990', long: 'TrophyName_Abbr15_9990' });
    expect(setting(m, comp, 'asset_id')).toBe('9990');
    expect(setting(m, comp, 'comp_type')).toBe('LEAGUE');
    expect(stagesOf(m, comp)).toEqual(['S1:FCE_League_Stage:1']);
    const group = m.nodes.get(stages[0]!)!.children[0]!;
    expect(slotCount(m, group)).toBe(20);
    expect(setting(m, group, 'num_games')).toBe('2');
    expect(m.rows.schedule.filter((r) => toInt(r[0]) === stages[0]).length).toBe(38);
    expect(m.rows.tasks.filter((r) => toInt(r[0]) === comp).map((r) => r.slice(1, 3).join(' '))).toEqual([
      'start FillFromLeague', 'start ClearLeagueStats', 'end UpdateLeagueStats',
    ]);
    expect(m.rows.compids.at(-1)).toEqual([String(comp)]);
  });

  it('builds a league with a 3rd-6th play-off', () => {
    const m = stockModel();
    const { comp } = addPrototypeCompetition(m, england(m), { kind: 'leagueplayoff', assetId: 9991, teams: 24, legs: 2 });
    expect(stagesOf(m, comp)).toEqual(['S1:FCE_League_Stage:1', 'S2:FCE_Playoffs:2', 'S3:FCE_Final:1']);
    const ids = new Set(subtreeIds(m, comp));
    const adv = m.rows.advancement.filter((r) => ids.has(toInt(r[0]))).map((r) => `${r[1]}>${r[3]}`);
    expect(adv).toEqual(['3>1', '6>2', '4>1', '5>2', '1>1', '1>2']);
  });

  it('builds a 16-team cup: setup pot, then R16, quarters, semis and a one-leg final', () => {
    const m = stockModel();
    const { comp, stages } = addPrototypeCompetition(m, england(m), { kind: 'cup', assetId: 9992, teams: 16, koLegs: 2, feedAsset: 13 });
    expect(setting(m, comp, 'comp_type')).toBe('CUP');
    expect(stagesOf(m, comp)).toEqual([
      'S1:FCE_Setup_Stage:1', 'S2:FCE_Round_of_16:8', 'S3:FCE_Quarter_Finals:4', 'S4:FCE_Semi_Finals:2', 'S5:FCE_Final:1',
    ]);
    expect(stages.map((s) => setting(m, s, 'match_stagetype'))).toEqual(['SETUP', 'KO2LEGS', 'KO2LEGS', 'KO2LEGS', 'KO1LEG']);
    expect(m.rows.tasks.filter((r) => toInt(r[0]) === comp).map((r) => `${r[1]} ${r[2]} ${r[4]}`)[0]).toBe('start FillFromLeague 13');
    const final = m.nodes.get(stages.at(-1)!)!.children[0]!;
    expect(setting(m, final, 'info_slot_champ')).toBe('1');
    expect(m.rows.tasks.at(-1)).toEqual([String(comp), 'end', 'UpdateTable', String(comp), String(final), '1', '1']);
  });

  it('builds groups + knockout', () => {
    const m = stockModel();
    const { comp } = addPrototypeCompetition(m, england(m), {
      kind: 'groupsko', assetId: 9993, groups: 4, groupSize: 4, legs: 2, advance: 2, koLegs: 1, feedAsset: 13,
    });
    expect(stagesOf(m, comp)).toEqual([
      'S1:FCE_Setup_Stage:1', 'S2:FCE_Group_Stage:4', 'S3:FCE_Quarter_Finals:4', 'S4:FCE_Semi_Finals:2', 'S5:FCE_Final:1',
    ]);
    const groupStage = m.nodes.get(comp)!.children[1]!;
    expect(m.nodes.get(groupStage)!.children.map((g) => m.nodes.get(g)!.long)).toEqual([
      'FCE_Group_A', 'FCE_Group_B', 'FCE_Group_C', 'FCE_Group_D',
    ]);
  });

  it('refuses specs it cannot build, with a plain reason', () => {
    const m = stockModel();
    const eng = england(m);
    const bad = (spec: unknown, parent = eng): (() => unknown) => () => addPrototypeCompetition(m, parent, spec as PrototypeSpec);
    expect(bad({ kind: 'league', assetId: 13, teams: 20, legs: 2 })).toThrow(/asset id 13 is already used/);
    expect(bad({ kind: 'league', assetId: 0, teams: 20, legs: 2 })).toThrow(/assetId must be a positive whole number/);
    expect(bad({ kind: 'league', assetId: 9990, teams: 1, legs: 2 })).toThrow(/at least 2 teams/);
    expect(bad({ kind: 'league', assetId: 9990, teams: 20, legs: 5 })).toThrow(/legs .* must be 1 to 4/);
    expect(bad({ kind: 'leagueplayoff', assetId: 9990, teams: 5, legs: 2 })).toThrow(/at least 6 teams/);
    expect(bad({ kind: 'cup', assetId: 9990, teams: 20, koLegs: 1 })).toThrow(/needs 2, 4, 8, 16/);
    expect(bad({ kind: 'cup', assetId: 9990, teams: 16, koLegs: 3 })).toThrow(/koLegs must be 1 or 2/);
    expect(bad({ kind: 'groupsko', assetId: 9990, groups: 3, groupSize: 4, legs: 1, advance: 2, koLegs: 1 })).toThrow(/groups x advance/);
    expect(bad({ kind: 'groupsko', assetId: 9990, groups: 4, groupSize: 4, legs: 1, advance: 5, koLegs: 1 })).toThrow(/advance must be 1 to groupSize/);
    expect(bad({ kind: 'nope', assetId: 9990 })).toThrow(/unknown kind "nope"/);
    expect(bad({ kind: 'league', assetId: 9990, teams: 20, legs: 2 }, 99999)).toThrow(/parent 99999 does not exist/);
    expect(bad({ kind: 'league', assetId: 9990, teams: 20, legs: 2 }, resolvePath(m, 'UEFA/ENGL/C13')!)).toThrow(/not under a competition/);
    // nothing was added by any of the refused calls
    expect(serialize(m)).toEqual(stockFiles());
  });
});

describe('insert, renumber', () => {
  it('adding a cup to England renumbers everything after it and leaves the rest of the game alone', () => {
    const stock = stockModel();
    const m = cloneModel(stock);
    addPrototypeCompetition(m, england(m), { kind: 'cup', assetId: 9992, teams: 16, koLegs: 2, feedAsset: 13 });
    const r = renumber(m);

    expect(isCanonical(m)).toBe(true);
    expect(unresolved(m)).toEqual([]);
    expect(m.nodes.size).toBe(1925 + 1 + 5 + 1 + 15);
    expect(r.nodesRenumbered).toBeGreaterThan(900);
    expect(r.refsChanged).toBeGreaterThan(5000);
    expect(Object.keys(r.linesChanged).sort()).toEqual(
      ['advancement', 'compids', 'compobj', 'initteams', 'objectives', 'schedule', 'settings', 'standings', 'tasks', 'weather'],
    );

    const d = diff(stock, m);
    expect(d.nodesRemoved).toEqual([]);
    expect(d.nodesChanged).toEqual([]);
    expect(d.nodesMoved).toEqual([]);
    expect(d.nodesAdded.length).toBe(22);
    expect(d.nodesAdded.every((p) => p.startsWith('UEFA/ENGL/C9992'))).toBe(true);
    for (const f of Object.keys(d.rows) as (keyof typeof d.rows)[]) {
      expect(d.rows[f].removed, f).toEqual([]);
      expect(d.rows[f].added.every((row) => row.includes('@UEFA/ENGL/C9992')), f).toBe(true);
    }
    // every existing object after England moved by 22; the 22 new ones also got their final ids
    expect(d.renumbered).toBe(r.nodesRenumbered - 22);
  });

  it('add then remove gives back the stock files, byte for byte', () => {
    const m = stockModel();
    const specs: PrototypeSpec[] = [
      { kind: 'league', assetId: 9990, teams: 18, legs: 2 },
      { kind: 'leagueplayoff', assetId: 9991, teams: 24, legs: 2 },
      { kind: 'cup', assetId: 9992, teams: 32, koLegs: 1, feedAsset: 13 },
      { kind: 'groupsko', assetId: 9993, groups: 8, groupSize: 4, legs: 1, advance: 2, koLegs: 2, feedAsset: 13 },
    ];
    const parents = ['UEFA/ENGL', 'UEFA/SCOT', 'CAF', ''];
    specs.forEach((spec, i) => addPrototypeCompetition(m, resolvePath(m, parents[i]!)!, spec));
    renumber(m);
    expect(isCanonical(m)).toBe(true);
    expect(serialize(m)).not.toEqual(stockFiles());

    for (const [i, spec] of specs.entries()) {
      const path = `${parents[i]}/C${spec.assetId}`.replace(/^\//, '');
      const result = removeNode(m, resolvePath(m, path)!);
      expect(result.collateral, path).toEqual([]);
    }
    renumber(m);
    expect(serialize(m)).toEqual(stockFiles());
  });
});

describe('removeNode', () => {
  it('removes the branch and every row that belongs to it', () => {
    const m = parse(tinyFiles());
    const result = removeNode(m, 3); // the league: C13/S1/G1
    expect(result.removedIds).toEqual([3, 4, 5]);
    expect(result.removedRows).toEqual({ settings: 6, standings: 4, schedule: 1, tasks: 4, initteams: 2, objectives: 1, compids: 1 });
    expect(result.collateral).toEqual([]);
    expect(m.nodes.get(2)!.children).toEqual([]);
    expect(unresolved(m)).toEqual([]);
    renumber(m);
    expect(isCanonical(m)).toBe(true);
    expect(serialize(m).compids).toBe('3\r\n');
  });

  it('removes a nation together with its weather', () => {
    const m = parse(tinyFiles());
    const result = removeNode(m, 2);
    expect(result.removedIds).toEqual([2, 3, 4, 5]);
    expect(result.removedRows.weather).toBe(1);
    expect(m.rows.weather).toEqual([]);
  });

  it('also removes rows of OTHER objects that pointed into the branch, and says which', () => {
    const stock = stockModel();
    const m = cloneModel(stock);
    const championship = resolvePath(m, 'UEFA/ENGL/C14')!;
    const playoffs = toInt(setting(m, championship, 'schedule_forcecomp'));
    expect(nodePath(m, playoffs)).toBe('UEFA/ENGL/C414');

    const result = removeNode(m, playoffs);
    const collateral = result.collateral.map((c) => `${c.file}: ${c.row.join(',')}`);
    // the Championship's pointer to its play-off competition...
    expect(collateral).toContain(`settings: ${championship},schedule_forcecomp,${playoffs}`);
    // ...and the rows sending 3rd-8th of the Championship table into the play-offs
    const fromLeague = result.collateral.filter((c) => c.file === 'advancement' && compOf(stock, toInt(c.row[0]))?.short === 'C14');
    expect(fromLeague.map((c) => c.row[1]).sort()).toEqual(['3', '4', '5', '6', '7', '8']);

    expect(unresolved(m)).toEqual([]);
    expect(setting(m, championship, 'schedule_forcecomp')).toBeUndefined();
    renumber(m);
    expect(isCanonical(m)).toBe(true);
    expect(unresolved(m)).toEqual([]);
    const d = diff(stock, m);
    expect(d.nodesAdded).toEqual([]);
    expect(d.nodesRemoved.every((p) => p.startsWith('UEFA/ENGL/C414'))).toBe(true);
  });

  it('refuses to remove the root or something that is not there', () => {
    const m = parse(tinyFiles());
    expect(() => removeNode(m, 0)).toThrow(/root cannot be removed/);
    expect(() => removeNode(m, 4242)).toThrow(/object 4242 does not exist/);
  });
});
