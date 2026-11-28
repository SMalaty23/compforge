import { describe, expect, it } from 'vitest';
import {
  canonicalOrder, cloneModel, compOf, dfsOrder, indexes, isInOrder, nodeLabel, nodePath, parse, resolvePath, serialize,
  setting, settingsAll, slotCount, sortRows, subtreeIds, toInt,
} from '../src/index.ts';
import { crlf, stockModel, tinyFiles } from './helpers.ts';

describe('parse', () => {
  it('builds the tree with children in file order', () => {
    const m = parse(tinyFiles());
    expect(m.rootId).toBe(0);
    expect(m.nodes.size).toBe(8);
    expect(m.nodes.get(1)!.children).toEqual([2, 6]);
    expect(m.nodes.get(3)).toMatchObject({ level: 3, short: 'C13', long: 'TrophyName_Abbr15_13', parent: 2, children: [4] });
    expect(dfsOrder(m)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(subtreeIds(m, 3)).toEqual([3, 4, 5]);
  });

  it('keeps a blank long name as the single space it is in the file', () => {
    const m = parse(tinyFiles());
    expect(m.nodes.get(5)!.long).toBe(' ');
    expect(serialize(m).compobj).toContain('5,5,G1, ,4\r\n');
  });

  it('keeps rows as raw strings in file order, including repeated keys', () => {
    const m = parse(tinyFiles());
    expect(settingsAll(m, 5, 'info_slot_releg')).toEqual(['3', '4']);
    expect(setting(m, 3, 'comp_type')).toBe('LEAGUE');
    expect(setting(m, 3, 'no_such_key')).toBeUndefined();
    expect(slotCount(m, 5)).toBe(4);
    expect(slotCount(m, 4)).toBe(0);
  });

  it('indexes rows by id and maps asset ids to competitions', () => {
    const idx = indexes(parse(tinyFiles()));
    expect(idx.tasks.get(3)!.length).toBe(4);
    expect(idx.tasksTarget.get(4)!.length).toBe(2);
    expect(idx.assetToComp.get(13)).toBe(3);
    expect([...idx.compids]).toEqual([3, 6]);
  });

  it('finds the competition an object belongs to', () => {
    const m = parse(tinyFiles());
    expect(compOf(m, 5)!.id).toBe(3);
    expect(compOf(m, 3)!.id).toBe(3);
    expect(compOf(m, 7)!.id).toBe(6);
    expect(compOf(m, 2)).toBeUndefined();
    expect(compOf(m, 999)).toBeUndefined();
  });

  it('labels and addresses objects', () => {
    const m = parse(tinyFiles());
    expect(nodeLabel(m, 5)).toBe('C13/S1/G1');
    expect(nodeLabel(m, 7)).toBe('C90001/G1');
    expect(nodeLabel(m, 2)).toBe('ENGL');
    expect(nodeLabel(m, 999)).toBe('#999');
    expect(nodePath(m, 5)).toBe('UEFA/ENGL/C13/S1/G1');
    expect(nodePath(m, 0)).toBe('');
    expect(resolvePath(m, 'UEFA/ENGL/C13/S1/G1')).toBe(5);
    expect(resolvePath(m, '')).toBe(0);
    expect(resolvePath(m, 'UEFA/NOPE')).toBeUndefined();
  });

  it('gives repeated sibling short names a ~n suffix so paths stay unique', () => {
    const files = tinyFiles();
    files.compobj = crlf('0,0,FIFA,FIFA,-1', '1,3,C1, ,0', '2,4,S1, ,1', '3,5,G1, ,2', '4,5,G1, ,2');
    const m = parse(files);
    expect(nodePath(m, 3)).toBe('C1/S1/G1');
    expect(nodePath(m, 4)).toBe('C1/S1/G1~2');
    expect(resolvePath(m, 'C1/S1/G1~2')).toBe(4);
  });
});

describe('serialize', () => {
  it('writes an untouched model back to the same text', () => {
    const files = tinyFiles();
    expect(serialize(parse(files))).toEqual(files);
  });

  it('preserves LF files, missing trailing newlines and unknown extra columns', () => {
    const files = {
      ...tinyFiles(),
      compobj: '0,0,FIFA,FIFA,-1,extra1,extra2\n1,1,UEFA, ,0',
      settings: '0,brand_new_key,some value,with,more,cells\n',
    };
    const m = parse(files);
    expect(m.nodes.get(0)!.extra).toEqual(['extra1', 'extra2']);
    expect(serialize(m)).toEqual(files);
  });

  it('writes odd compobj rows back exactly as they were', () => {
    const files = {
      ...tinyFiles(),
      compobj: crlf('0,0,FIFA,FIFA,-1', '01,1,UEFA, ,0', '2,2,SHORT', 'x,y,z,w,v', '', '1,1,DUPE, ,0'),
    };
    const m = parse(files);
    expect(serialize(m).compobj).toBe(files.compobj);
    expect(m.nodeList.length).toBe(6);
    // "01" is still the integer 1, but its text is kept so the line is written back as it was
    expect(m.nodes.get(1)!.short).toBe('UEFA');
    expect(m.nodeList[1]!.raw).toEqual(['01', '1', 'UEFA', ' ', '0']);
    // a row with a non-numeric id is kept in the list but is not an addressable object
    expect(Number.isNaN(m.nodeList[3]!.id)).toBe(true);
    // a repeated id: the first row owns the id, the later one is only kept for writing back
    expect(m.nodeList[5]!.short).toBe('DUPE');
    expect(m.nodes.size).toBe(3);
  });

  it('leaves a missing file out, and writes an empty file as empty', () => {
    const { weather: _weather, ...files } = tinyFiles();
    const m = parse({ ...files, objectives: '' });
    expect(m.meta.weather.missing).toBe(true);
    const out = serialize(m);
    expect('weather' in out).toBe(false);
    expect(out.objectives).toBe('');
  });
});

describe('cloneModel', () => {
  it('gives an independent copy that serializes the same', () => {
    const m = stockModel();
    const before = serialize(m);
    const copy = cloneModel(m);
    copy.nodes.get(1)!.short = 'CHANGED';
    copy.nodes.get(0)!.children.push(99999);
    copy.rows.settings.push(['0', 'x', 'y']);
    copy.meta.settings.eol = '\n';
    expect(serialize(m)).toEqual(before);
    expect(serialize(cloneModel(m))).toEqual(before);
    expect(copy.nodes.get(1)).toBe(copy.nodeList[1]);
  });
});

describe('row order', () => {
  it('recognises stock order per file', () => {
    expect(isInOrder('settings', [['1', 'a', 'b'], ['1', 'c', 'd'], ['2', 'e', 'f']])).toBe(true);
    expect(isInOrder('settings', [['2', 'a', 'b'], ['1', 'c', 'd']])).toBe(false);
    // advancement is ordered by the TARGET group (column 2), not the source
    expect(isInOrder('advancement', [['9', '1', '3', '1'], ['2', '1', '4', '1']])).toBe(true);
    expect(isInOrder('advancement', [['2', '1', '4', '1'], ['9', '1', '3', '1']])).toBe(false);
    // tasks keep start before end inside one competition
    expect(isInOrder('tasks', [['1', 'start', 'A', '2'], ['1', 'end', 'B', '2'], ['3', 'start', 'A', '4']])).toBe(true);
    expect(isInOrder('tasks', [['1', 'end', 'B', '2'], ['1', 'start', 'A', '2']])).toBe(false);
    expect(isInOrder('settings', [['x', 'a', 'b']])).toBe(false);
    expect(isInOrder('activeteams', [['5'], ['1']])).toBe(true);
  });

  it('sorts stably, keeping the order of rows with the same key', () => {
    const rows = [['3', 'k', '1'], ['1', 'k', 'first'], ['3', 'k', '2'], ['1', 'k', 'second'], ['2', 'k', 'x']];
    expect(sortRows('settings', rows).map((r) => r.join(','))).toEqual(['1,k,first', '1,k,second', '2,k,x', '3,k,1', '3,k,2']);
    expect(sortRows('activeteams', [['5'], ['1']])).toEqual([['5'], ['1']]);
  });
});

describe('damaged trees', () => {
  it('never loses an object: detached branches and loops come after the tree', () => {
    const files = {
      ...tinyFiles(),
      compobj: crlf('0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '2,5,ORPHANCHILD, ,3', '3,4,ORPHAN, ,77', '4,5,LOOPA, ,5', '5,5,LOOPB, ,4'),
    };
    const m = parse(files);
    const { order, detached } = canonicalOrder(m);
    expect(order).toEqual([0, 1, 3, 2, 4, 5]);
    expect(detached).toEqual([3, 2, 4, 5]);
    expect(dfsOrder(m)).toEqual([0, 1]);
    expect(nodePath(m, 2)).toBe('#3:ORPHAN/ORPHANCHILD');
    expect(compOf(m, 4)).toBeUndefined();
    expect(toInt(' 5')).toBeNaN();
  });
});
