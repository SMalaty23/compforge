import { describe, expect, it } from 'vitest';
import { addNode, addRows, cloneModel, diff, diffFiles, diffLines, parse, pathRows, renumber, serialize } from '../src/index.ts';
import { stockModel, tinyFiles } from './helpers.ts';

describe('diffLines / diffFiles', () => {
  it('counts repeated lines properly', () => {
    expect(diffLines(['a', 'a', 'b'], ['a', 'b', 'b', 'c'])).toEqual({ added: ['b', 'c'], removed: ['a'] });
    expect(diffLines(['a', 'b'], ['b', 'a'])).toEqual({ added: [], removed: [] });
  });

  it('compares files line by line whatever their line endings', () => {
    const d = diffFiles({ compids: '1\r\n2\r\n' }, { compids: '1\n3\n' });
    expect(d.compids).toEqual({ added: ['3'], removed: ['2'] });
    expect(d.settings).toEqual({ added: [], removed: [] });
  });
});

describe('pathRows', () => {
  it('writes id cells as paths and leaves everything else alone', () => {
    const m = parse(tinyFiles());
    expect(pathRows(m, 'settings')).toContain('@UEFA/ENGL,rule_suspension,@UEFA/ENGL');
    expect(pathRows(m, 'settings')).toContain('@,comp_type,NONE');
    expect(pathRows(m, 'tasks')).toContain('@UEFA/ENGL/C13,end,UpdateTable,@UEFA/ENGL/C13,@UEFA/ENGL/C13/S1/G1,1,1');
    // the league asset id 13 is not a compobj id and must stay a number
    expect(pathRows(m, 'tasks')).toContain('@UEFA/ENGL/C13,start,FillFromLeague,@UEFA/ENGL/C13/S1/G1,13,0,0');
    expect(pathRows(m, 'activeteams')).toEqual(['0', '1', '2']);
  });

  it('marks ids that match no object', () => {
    const m = parse({ ...tinyFiles(), standings: '99,0\r\n' });
    expect(pathRows(m, 'standings')).toEqual(['#99,0']);
  });
});

describe('diff', () => {
  it('finds nothing between a model and its copy', () => {
    const m = stockModel();
    const d = diff(m, cloneModel(m));
    expect(d.identical).toBe(true);
    expect(d.renumbered).toBe(0);
  });

  it('sees through renumbering: only the real change is reported', () => {
    const before = parse(tinyFiles());
    const after = cloneModel(before);
    const comp = addNode(after, { level: 3, short: 'C14', long: 'TrophyName_Abbr15_14', parent: 2 });
    addRows(after, 'settings', [[comp, 'asset_id', 14]]);
    addRows(after, 'compids', [[comp]]);
    renumber(after);

    // line by line, the renumbered tournament shows up as changed lines
    const lines = diffFiles(serialize(before), serialize(after));
    expect(lines.compobj.added.length).toBe(3);
    expect(lines.standings.added.length).toBe(2);

    const d = diff(before, after);
    expect(d.identical).toBe(false);
    expect(d.nodesAdded).toEqual(['UEFA/ENGL/C14']);
    expect(d.nodesRemoved).toEqual([]);
    expect(d.renumbered).toBe(2);
    expect(d.rows.settings).toEqual({ added: ['@UEFA/ENGL/C14,asset_id,14'], removed: [] });
    expect(d.rows.compids).toEqual({ added: ['@UEFA/ENGL/C14'], removed: [] });
    expect(d.rows.standings).toEqual({ added: [], removed: [] });
    expect(d.nodesMoved).toEqual([]);
  });

  it('reports renamed objects, changed rows and reordered repeated keys', () => {
    const before = parse(tinyFiles());
    const after = cloneModel(before);
    after.nodes.get(4)!.long = 'FCE_Regular_Season';
    after.rows.settings = after.rows.settings.map((r) => (r[1] === 'num_games' ? ['5', 'num_games', '4'] : r));
    const relegA = after.rows.settings.findIndex((r) => r[2] === '3' && r[1] === 'info_slot_releg');
    [after.rows.settings[relegA], after.rows.settings[relegA + 1]] = [after.rows.settings[relegA + 1]!, after.rows.settings[relegA]!];
    const order = cloneModel(before);
    [order.rows.settings[relegA], order.rows.settings[relegA + 1]] = [order.rows.settings[relegA + 1]!, order.rows.settings[relegA]!];

    const d = diff(before, after);
    expect(d.nodesChanged.map((c) => [c.path, c.before.long, c.after.long])).toEqual([
      ['UEFA/ENGL/C13/S1', 'FCE_League_Stage', 'FCE_Regular_Season'],
    ]);
    expect(d.rows.settings).toEqual({
      added: ['@UEFA/ENGL/C13/S1/G1,num_games,4'],
      removed: ['@UEFA/ENGL/C13/S1/G1,num_games,2'],
    });

    const d2 = diff(before, order);
    expect(d2.rows.settings).toEqual({ added: [], removed: [] });
    expect(d2.reordered).toEqual({ settings: ['UEFA/ENGL/C13/S1/G1'] });
    expect(d2.identical).toBe(false);
  });

  it('reports children that changed place under their parent', () => {
    const before = parse(tinyFiles());
    const after = cloneModel(before);
    after.nodes.get(1)!.children.reverse();
    renumber(after);
    const d = diff(before, after);
    expect(d.nodesMoved.sort()).toEqual(['UEFA/C90001', 'UEFA/ENGL']);
    expect(d.rows.settings).toEqual({ added: [], removed: [] });
    expect(d.identical).toBe(false);
  });
});
