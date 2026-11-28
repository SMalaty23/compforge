import { describe, expect, it } from 'vitest';
import { addNode, addRows, parse, renumber, serialize, toInt, totalLinesChanged, type Model } from '../src/index.ts';
import { crlf, isCanonical, stockFiles, stockModel, tinyFiles, unresolved } from './helpers.ts';

/** tiny + a second competition under ENGL, added last but sitting before the tournament in the tree. */
function tinyWithSecondComp(): Model {
  const m = parse(tinyFiles());
  const comp = addNode(m, { level: 3, short: 'C14', long: 'TrophyName_Abbr15_14', parent: 2 });
  const stage = addNode(m, { level: 4, short: 'S1', long: 'FCE_League_Stage', parent: comp });
  const group = addNode(m, { level: 5, short: 'G1', parent: stage });
  expect([comp, stage, group]).toEqual([8, 9, 10]);
  addRows(m, 'settings', [[comp, 'asset_id', 14], [comp, 'schedule_forcecomp', 6], [group, 'num_games', 2]]);
  addRows(m, 'standings', [[group, 0], [group, 1]]);
  addRows(m, 'advancement', [[5, 1, group, 1], [7, 1, 5, 4]]);
  addRows(m, 'tasks', [
    [comp, 'start', 'FillFromCompTable', group, 6, 1, 0],
    [comp, 'end', 'UpdateTable', comp, group, 1, 1],
  ]);
  addRows(m, 'compids', [[comp]]);
  return m;
}

describe('renumber', () => {
  it('changes nothing on stock, which is already canonical', () => {
    const m = stockModel();
    const r = renumber(m);
    expect(r.changed).toBe(false);
    expect(r.refsChanged).toBe(0);
    expect(r.dangling).toEqual([]);
    expect(r.idMap.size).toBe(1925);
    expect([...r.idMap].every(([from, to]) => from === to)).toBe(true);
    expect(serialize(m)).toEqual(stockFiles());
  });

  it('gives new objects their place in tree order and moves every reference with them', () => {
    const m = tinyWithSecondComp();
    const r = renumber(m);

    expect(r.changed).toBe(true);
    expect(Object.fromEntries(r.idMap)).toEqual({ 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 8: 6, 9: 7, 10: 8, 6: 9, 7: 10 });
    expect(r.nodesRenumbered).toBe(5);
    expect(r.refsChanged).toBe(20);
    expect(r.linesChanged).toEqual({ compobj: 5, settings: 4, standings: 4, advancement: 2, tasks: 2, schedule: 1, compids: 2 });
    expect(totalLinesChanged(r)).toBe(20);
    expect(r.dangling).toEqual([]);

    const out = serialize(m);
    expect(out.compobj).toBe(crlf(
      '0,0,FIFA,FIFA,-1',
      '1,1,UEFA, ,0',
      '2,2,ENGL,NationName_14,1',
      '3,3,C13,TrophyName_Abbr15_13,2',
      '4,4,S1,FCE_League_Stage,3',
      '5,5,G1, ,4',
      '6,3,C14,TrophyName_Abbr15_14,2',
      '7,4,S1,FCE_League_Stage,6',
      '8,5,G1, ,7',
      '9,6,C90001, ,1',
      '10,5,G1, ,9',
    ));
    expect(out.settings).toBe(crlf(
      '0,comp_type,NONE',
      '2,nation_id,14',
      '2,rule_suspension,2',
      '3,asset_id,13',
      '3,comp_type,LEAGUE',
      '4,match_matchsituation,LEAGUE',
      '5,num_games,2',
      '5,info_slot_releg,3',
      '5,info_slot_releg,4',
      '6,asset_id,14',
      '6,schedule_forcecomp,9', // an id-valued setting: 6 -> 9
      '8,num_games,2',
      '10,match_stagetype,LEAGUE',
    ));
    expect(out.standings).toBe(crlf('5,0', '5,1', '5,2', '5,3', '8,0', '8,1', '10,0', '10,1'));
    // advancement is kept in order of the TARGET group, as in stock
    expect(out.advancement).toBe(crlf('10,1,5,4', '5,1,8,1'));
    expect(out.tasks).toBe(crlf(
      '3,start,FillFromLeague,5,13,0,0', // 13 is a league asset id: never remapped
      '3,start,ClearLeagueStats,4,13,0,0',
      '3,end,UpdateLeagueStats,4,13,0,0',
      '3,end,UpdateTable,3,5,1,1',
      '6,start,FillFromCompTable,8,9,1,0', // p1 is a competition id: 6 -> 9
      '6,end,UpdateTable,6,8,1,1', // p1 is a group id: 10 -> 8
    ));
    expect(out.schedule).toBe(crlf('4,236,1,2,2,1500', '10,190,1,1,1,2000'));
    expect(out.compids).toBe(crlf('3', '6', '9'));
    // files that hold no moved id are byte-identical
    const original = tinyFiles();
    expect(out.initteams).toBe(original.initteams);
    expect(out.objectives).toBe(original.objectives);
    expect(out.weather).toBe(original.weather);
    expect(out.activeteams).toBe(original.activeteams);

    expect(isCanonical(m)).toBe(true);
    expect(unresolved(m)).toEqual([]);
    expect(m.nodes.get(6)).toMatchObject({ short: 'C14', parent: 2, children: [7] });
    expect(m.nodes.get(1)!.children).toEqual([2, 9]);
  });

  it('is idempotent: a second run changes nothing', () => {
    const m = tinyWithSecondComp();
    renumber(m);
    const once = serialize(m);
    const again = renumber(m);
    expect(again.changed).toBe(false);
    expect(again.refsChanged).toBe(0);
    expect(serialize(m)).toEqual(once);
  });

  it('survives a parse of its own output unchanged', () => {
    const m = tinyWithSecondComp();
    renumber(m);
    const out = serialize(m);
    const reparsed = parse(out);
    expect(renumber(reparsed).changed).toBe(false);
    expect(serialize(reparsed)).toEqual(out);
  });

  it('honours the position a new object was given among its siblings', () => {
    const m = parse(tinyFiles());
    const first = addNode(m, { level: 2, short: 'AAAA', long: 'NationName_1', parent: 1, index: 0 });
    const r = renumber(m);
    expect(r.idMap.get(first)).toBe(2);
    expect(m.nodeList.map((n) => n.short)).toEqual(['FIFA', 'UEFA', 'AAAA', 'ENGL', 'C13', 'S1', 'G1', 'C90001', 'G1']);
    expect(serialize(m).weather).toBe(crlf('3,1,80,10,5,0,5,1600,1900'));
  });

  it('puts a valid but shuffled compobj.txt back into tree order', () => {
    const files = {
      ...tinyFiles(),
      // same tree, rows in another order with non-sequential ids
      compobj: crlf('50,5,G1, ,40', '0,0,FIFA,FIFA,-1', '40,4,S1, ,30', '10,1,UEFA, ,0', '30,3,C13, ,10'),
      settings: crlf('30,asset_id,13', '50,num_games,2'),
      standings: crlf('50,0', '50,1'),
      schedule: '', tasks: '', initteams: '', objectives: '', weather: '', compids: crlf('30'),
    };
    const m = parse(files);
    expect(m.rootId).toBe(0);
    const r = renumber(m);
    expect(Object.fromEntries(r.idMap)).toEqual({ 0: 0, 10: 1, 30: 2, 40: 3, 50: 4 });
    const out = serialize(m);
    expect(out.compobj).toBe(crlf('0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '2,3,C13, ,1', '3,4,S1, ,2', '4,5,G1, ,3'));
    expect(out.settings).toBe(crlf('2,asset_id,13', '4,num_games,2'));
    expect(out.compids).toBe(crlf('2'));
  });

  it('leaves a file that was loaded out of order in its own order', () => {
    const files = { ...tinyFiles(), standings: crlf('7,0', '7,1', '5,0', '5,1', '5,2', '5,3') };
    const m = parse(files);
    expect(m.meta.standings.sorted).toBe(false);
    const comp = addNode(m, { level: 3, short: 'C14', parent: 2 });
    addRows(m, 'standings', [[comp, 0]]);
    const r = renumber(m);
    expect(r.filesReordered).toEqual([]);
    // remapped (7 -> 8, new 8 -> 6) but not reordered
    expect(serialize(m).standings).toBe(crlf('8,0', '8,1', '5,0', '5,1', '5,2', '5,3', '6,0'));
  });

  it('sorts rows added to existing objects into place even when no id moves', () => {
    const m = parse(tinyFiles());
    addRows(m, 'settings', [[2, 'rule_numyellowstored', 5]]);
    addRows(m, 'tasks', [[3, 'start', 'FillWithTeam', 5, 1, 1234, 0]]);
    const r = renumber(m);
    expect(r.changed).toBe(true);
    expect(r.refsChanged).toBe(0);
    expect(r.filesReordered.sort()).toEqual(['settings', 'tasks']);
    const out = serialize(m);
    // after the nation's existing rows, before the next object's
    expect(out.settings).toContain('2,rule_suspension,2\r\n2,rule_numyellowstored,5\r\n3,asset_id,13');
    // a start task goes after the competition's start tasks and before its end tasks
    expect(out.tasks).toContain('3,start,ClearLeagueStats,4,13,0,0\r\n3,start,FillWithTeam,5,1,1234,0\r\n3,end,UpdateLeagueStats');
  });

  it('reports references that pointed at nothing, so they cannot be captured silently', () => {
    const files = { ...tinyFiles(), objectives: crlf('5,CHAMPION,1', '8,CHAMPION,1') };
    const untouched = parse(files);
    const r0 = renumber(untouched);
    expect(r0.changed).toBe(false);
    expect(r0.dangling).toEqual([{ file: 'objectives', line: 2, col: 0, value: '8' }]);

    // A new object must not take the number the stray row holds...
    const m = parse(files);
    expect(addNode(m, { level: 3, short: 'C14', parent: 2 })).toBe(9);
    // ...and when renumbering makes 8 a real id (9 objects: 0..8), the stray cell is reported.
    const r = renumber(m);
    expect(m.nodes.has(8)).toBe(true);
    expect(r.dangling).toEqual([{ file: 'objectives', line: 2, col: 0, value: '8' }]);
    expect(serialize(m).objectives).toBe(files.objectives);
    expect(m.nextId).toBe(9);
  });

  it('never drops detached objects or unreadable rows', () => {
    const files = {
      ...tinyFiles(),
      compobj: crlf('0,0,FIFA,FIFA,-1', 'junk row', '5,1,UEFA, ,0', '9,4,ORPHAN, ,77', '5,1,DUPE, ,0'),
      settings: crlf('5,confederation_id,1', '9,match_stagetype,SETUP'),
      standings: '', schedule: '', tasks: '', initteams: '', objectives: '', weather: '', compids: '',
    };
    const m = parse(files);
    const r = renumber(m);
    expect(Object.fromEntries(r.idMap)).toEqual({ 0: 0, 5: 1, 9: 2 });
    const out = serialize(m);
    // tree first, then the detached object, then the rows that could not be read, exactly as they were
    expect(out.compobj).toBe(crlf('0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '2,4,ORPHAN, ,77', 'junk row', '5,1,DUPE, ,0'));
    expect(out.settings).toBe(crlf('1,confederation_id,1', '2,match_stagetype,SETUP'));
  });

  it('keeps odd-looking cells as written when their id does not move', () => {
    const files = { ...tinyFiles(), compobj: tinyFiles().compobj.replace('1,1,UEFA, ,0', '01,1,UEFA, ,0') };
    const m = parse(files);
    expect(renumber(m).changed).toBe(false);
    expect(serialize(m).compobj).toBe(files.compobj);
  });
});

describe('renumber on stock', () => {
  it('moves a nation and keeps every reference pointing at the same object', () => {
    const m = stockModel();
    const before = new Map<string, string>();
    for (const r of m.rows.settings) {
      if (r[1] === 'rule_suspension') before.set(m.nodes.get(toInt(r[0]))!.short, m.nodes.get(toInt(r[2]))!.short);
    }
    // put the last UEFA nation first
    const uefa = m.nodes.get(m.nodes.get(0)!.children.find((c) => m.nodes.get(c)!.short === 'UEFA')!)!;
    uefa.children.unshift(uefa.children.pop()!);
    const r = renumber(m);
    expect(r.changed).toBe(true);
    expect(r.nodesRenumbered).toBeGreaterThan(1000);
    expect(isCanonical(m)).toBe(true);
    expect(unresolved(m)).toEqual([]);
    const after = new Map<string, string>();
    for (const row of m.rows.settings) {
      if (row[1] === 'rule_suspension') after.set(m.nodes.get(toInt(row[0]))!.short, m.nodes.get(toInt(row[2]))!.short);
    }
    expect(after).toEqual(before);
    expect(m.rows.settings.length).toBe(4493);
  });
});
