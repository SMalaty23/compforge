/**
 * Adding a nation (CLAUDE.md §4.10): "look at the existing nations and copy what they have".
 *
 * The check against stock: every stock nation, made again like itself under its own
 * confederation, gets exactly the rows the original has (its own id and number aside).
 * Then Egypt, the nation this was written for: CAF has no nation in stock.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, addNation, applyOperations, checkNation, cloneModel, indexes, leagueFromOptions, LEVEL, nodePath, NO_ZONES, parseProject,
  prepareExport, removeNode, renumber, resolvePath, SEASON, seasonStartOf, serialize, setting, shiftClock, validate,
  type Model, type NationSpec,
} from '../src/index.ts';
import { isCanonical, loadStockDb, stockModel, unresolved } from './helpers.ts';

const stock = stockModel();

/** A nation's settings rows without its id, sorted by key (rows of one key keep their order), and its weather rows without its id. */
function rowsOf(model: Model, id: number): { settings: string[]; weather: string[] } {
  const idx = indexes(model);
  const settings = (idx.settings.get(id) ?? [])
    .map((r, i) => ({ text: `${r[1]}=${r[1] === 'rule_suspension' && r[2] === String(id) ? 'SELF' : r[2]}`, key: r[1] ?? '', i }))
    .sort((a, b) => a.key.localeCompare(b.key) || a.i - b.i)
    .map((r) => r.text);
  return { settings, weather: (idx.weather.get(id) ?? []).map((r) => r.slice(1).join(',')) };
}

const nations = [...stock.nodes.values()].filter((n) => n.level === LEVEL.NATION);

describe('what a nation is made of', () => {
  it('is a compobj row, settings and weather: no other file points at a nation', () => {
    const ids = new Set(nations.map((n) => n.id));
    for (const file of ['standings', 'advancement', 'schedule', 'tasks', 'initteams', 'objectives', 'compids'] as const) {
      expect(stock.rows[file].filter((row) => ids.has(Number(row[0]))), file).toEqual([]);
    }
    expect(nations).toHaveLength(27);
    // Every nation names itself as where suspensions are served, and all but the Creation Centre have 12 months of weather.
    for (const n of nations) {
      expect(setting(stock, n.id, 'rule_suspension'), n.short).toBe(String(n.id));
      expect(indexes(stock).weather.get(n.id)?.length ?? 0, n.short).toBe(n.short === 'CRCY' ? 0 : 12);
    }
  });

  it('says when the season starts on the nation, or once on the confederation (UEFA)', () => {
    const uefa = resolvePath(stock, 'UEFA')!;
    expect(setting(stock, uefa, 'schedule_seasonstartmonth')).toBe('JUL');
    for (const n of nations) {
      const own = setting(stock, n.id, 'schedule_seasonstartmonth');
      if (n.short === 'CRCY') continue;
      if (n.parent === uefa) expect(own === undefined || own === 'JAN', n.short).toBe(true);
      else expect(own === 'JUL' || own === 'JAN', n.short).toBe(true);
      expect(seasonStartOf(stock, n.id), n.short).toMatch(/^(JUL|JAN)$/);
    }
  });
});

describe('a nation made like an existing one', () => {
  it('gets exactly the rows the original has, for every stock nation', () => {
    let nextId = 900;
    for (const original of nations) {
      if (original.short === 'CRCY') continue;
      const model = cloneModel(stock);
      const path = nodePath(model, original.id);
      const id = addNation(model, original.parent, { code: 'ZZZZ', nationId: nextId++, like: path });
      const made = rowsOf(model, id);
      const want = rowsOf(model, original.id);
      expect(made.settings.filter((s) => !s.startsWith('nation_id=')), path).toEqual(want.settings.filter((s) => !s.startsWith('nation_id=')));
      expect(made.weather, path).toEqual(want.weather);
      const node = model.nodes.get(id)!;
      expect([node.level, node.short, node.long, node.parent]).toEqual([LEVEL.NATION, 'ZZZZ', `NationName_${nextId - 1}`, original.parent]);
    }
  });

  it('keeps seeding rows inside their confederation', () => {
    const model = cloneModel(stock);
    const caf = resolvePath(model, 'CAF')!;
    // Scotland has UEFA seeding rows and stores four yellow cards; only the rule goes with a nation outside UEFA.
    const id = addNation(model, caf, { code: 'EGYP', nationId: 111, like: 'UEFA/SCOT' });
    expect(rowsOf(model, id).settings).toEqual(['nation_id=111', 'rule_numyellowstored=4', 'rule_suspension=SELF', 'schedule_seasonstartmonth=JUL']);
    // Under UEFA itself the same nation takes the seeding rows too, and needs no season row: UEFA says JUL.
    const uefa = resolvePath(model, 'UEFA')!;
    const inside = addNation(model, uefa, { code: 'WALE', nationId: 50, like: 'UEFA/SCOT' });
    expect(rowsOf(model, inside).settings).toEqual([
      'nation_id=50', 'rule_numyellowstored=4', 'rule_suspension=SELF', 'uefa_seeded_slots=2', 'uefa_seeded_slots=3', 'uefa_seeded_slots=4', 'uefa_seeded_slots=0',
    ]);
    expect(rowsOf(model, addNation(model, uefa, { code: 'FINL', nationId: 17, like: 'UEFA/SCOT', seasonStart: 'JAN' })).settings).toContain('schedule_seasonstartmonth=JAN');
  });

  it('goes after the confederation\'s last nation, where stock keeps its nations', () => {
    // Under every stock confederation: its own competitions, then its nations, then its pre-season tournaments.
    const order = (m: Model, path: string): string => m.nodes.get(resolvePath(m, path)!)!.children
      .map((id) => m.nodes.get(id)!.level).map((l) => (l === LEVEL.NATION ? 'N' : l === LEVEL.COMP ? 'c' : 'p')).join('');
    expect(order(stock, 'UEFA')).toBe(`${'c'.repeat(7)}${'N'.repeat(18)}${'p'.repeat(6)}`);
    expect(order(stock, 'AFC')).toBe('cNNNNNpp');
    const model = cloneModel(stock);
    const wales = addNation(model, resolvePath(model, 'UEFA')!, { code: 'WALE', nationId: 50, like: 'UEFA/SCOT' });
    expect(order(model, 'UEFA')).toBe(`${'c'.repeat(7)}${'N'.repeat(19)}${'p'.repeat(6)}`);
    const kids = model.nodes.get(resolvePath(model, 'UEFA')!)!.children;
    expect(kids.indexOf(wales)).toBe(25);
    // With no nation there yet it goes before the pre-season tournaments, or simply last.
    const bare = cloneModel(stock);
    for (const path of ['CCAF/MEXI', 'CCAF/UNIT']) removeNode(bare, resolvePath(bare, path)!);
    addNation(bare, resolvePath(bare, 'CCAF')!, { code: 'CANA', nationId: 70, like: 'UEFA/SCOT' });
    expect(order(bare, 'CCAF')).toBe('Npp');
    addNation(bare, resolvePath(bare, 'CAF')!, { code: 'EGYP', nationId: 111, like: 'AFC/SARB' });
    expect(order(bare, 'CAF')).toBe('N');
    // A place can still be given.
    const first = addNation(bare, resolvePath(bare, 'CAF')!, { code: 'TUNI', nationId: 145, like: 'AFC/SARB' }, 0);
    expect(bare.nodes.get(resolvePath(bare, 'CAF')!)!.children[0]).toBe(first);
  });

  it('can take its weather from another nation, and move sunset and dark', () => {
    const model = cloneModel(stock);
    const caf = resolvePath(model, 'CAF')!;
    const id = addNation(model, caf, { code: 'EGYP', nationId: 111, like: 'AFC/SARB', weatherLike: 'CCAF/MEXI', sunsetShift: 60 });
    const made = rowsOf(model, id).weather;
    const mexico = rowsOf(model, resolvePath(model, 'CCAF/MEXI')!).weather;
    // January in Mexico: 65,15,10,0,10 and sunset 23:45, dark 00:45. An hour later goes round midnight.
    expect(mexico[0]).toBe('1,65,15,10,0,10,2345,45');
    expect(made[0]).toBe('1,65,15,10,0,10,45,145');
    expect(made).toHaveLength(12);
    // Everything but the two times is the copied row.
    expect(made.map((r) => r.split(',').slice(0, 6).join(','))).toEqual(mexico.map((r) => r.split(',').slice(0, 6).join(',')));
    expect([shiftClock('45', -60), shiftClock('2345', 15), shiftClock('0', -15), shiftClock('930', 30), shiftClock('1415', 0)]).toEqual(['2345', '0', '2345', '1000', '1415']);
  });
});

describe('Egypt', () => {
  const egypt: NationSpec = { code: 'EGYP', nationId: 111, like: 'AFC/SARB' };

  it('goes under CAF with the rows Saudi Arabia has, and the files stay sound', () => {
    const model = cloneModel(stock);
    const caf = resolvePath(model, 'CAF')!;
    expect(model.nodes.get(caf)!.children).toEqual([]);
    const id = addNation(model, caf, egypt);
    expect(nodePath(model, id)).toBe('CAF/EGYP');
    expect(rowsOf(model, id)).toEqual({
      settings: ['nation_id=111', 'rule_suspension=SELF', 'schedule_seasonstartmonth=JUL'],
      weather: rowsOf(model, resolvePath(model, 'AFC/SARB')!).weather,
    });
    expect(unresolved(model)).toEqual([]);
    const result = prepareExport(model, { db: loadStockDb() });
    expect(result.errors).toBe(0);
    expect(result.warnings).toBe(0);
    expect(isCanonical(result.model)).toBe(true);
    // One object, three settings rows and twelve weather rows more than stock, and nothing else touched.
    const count = (m: Model): Record<string, number> => Object.fromEntries(Object.entries(m.rows).map(([file, rows]) => [file, rows.length]));
    const before = count(stock);
    expect(count(result.model)).toEqual({ ...before, settings: before.settings! + 3, weather: before.weather! + 12 });
    expect(result.model.nodes.size).toBe(stock.nodes.size + 1);
    // rule_suspension follows the nation through renumbering.
    const renumbered = resolvePath(result.model, 'CAF/EGYP')!;
    expect(setting(result.model, renumbered, 'rule_suspension')).toBe(String(renumbered));
  });

  it('can hold a league as soon as it is there', () => {
    const model = cloneModel(stock);
    const id = addNation(model, resolvePath(model, 'CAF')!, egypt);
    addCompetition(model, id, leagueFromOptions({ assetId: 9001, teams: 18, games: 2, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026 }));
    renumber(model);
    expect(resolvePath(model, 'CAF/EGYP/C9001/S1/G1')).toBeDefined();
    // The compdata is sound. What is still missing is on the database's side: league 9001 is not in leagues.txt yet.
    expect(validate(model).filter((i) => i.sev === 'error')).toEqual([]);
    const withDb = prepareExport(model, { db: loadStockDb(), nameOverrides: { TrophyName_Abbr15_9001: 'Egyptian Premier League' } });
    expect(withDb.issues.filter((i) => i.sev === 'error').map((i) => i.code)).toEqual(['league.missing']);
  });

  it('is an operation of a project file, applied before the competitions that go under it', () => {
    const project = parseProject({
      version: 2, compdata: 'reference/stock',
      operations: [
        { op: 'addNation', parent: 'CAF', spec: egypt },
        { op: 'addCompetition', parent: 'CAF/EGYP', spec: leagueFromOptions({ assetId: 9001, teams: 18, games: 2, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026 }) },
      ],
    });
    const model = cloneModel(stock);
    const log = applyOperations(model, project.operations);
    expect(log.map((l) => l.text)).toEqual(['added nation CAF/EGYP, made like AFC/SARB', 'added league CAF/EGYP/C9001 (3 objects)']);
    expect(() => parseProject({ version: 2, compdata: 'x', operations: [{ op: 'addNation', parent: '', spec: egypt }] })).toThrow(/must be the path of a confederation/);
    expect(() => applyOperations(cloneModel(stock), [{ op: 'addNation', parent: 'NOPE', spec: egypt }])).toThrow(/operation 1 \(addNation\): there is no object at "NOPE"/);
  });

  it('says what is wrong, in plain words, and changes nothing', () => {
    const model = cloneModel(stock);
    const before = serialize(model);
    const caf = resolvePath(model, 'CAF')!;
    const check = (spec: Partial<NationSpec>, parent = caf) => () => checkNation(model, parent, { ...egypt, ...spec });
    expect(check({ code: 'Egy' })).toThrow(/four capital letters like ENGL, got "Egy"/);
    expect(check({ code: 'SCOT' })).toThrow(/already a nation called SCOT/);
    expect(check({ nationId: 42 })).toThrow(/nation 42 is already in compdata, as SCOT/);
    expect(check({ nationId: 0 })).toThrow(/nationId must be the nation's id/);
    expect(check({ like: 'AFC/NOPE' })).toThrow(/like: there is no nation at "AFC\/NOPE"/);
    expect(check({ like: 'UEFA' })).toThrow(/like: there is no nation at "UEFA"/);
    expect(check({ weatherLike: 'CRCT/CRCY' })).toThrow(/CRCY has no weather rows to copy/);
    expect(check({ seasonStart: 'MAR' })).toThrow(/seasonStart must be JUL or JAN, got "MAR"/);
    expect(check({ like: 'CRCT/CRCY', weatherLike: 'AFC/SARB' })).toThrow(/CRCY does not say when its season starts/);
    expect(check({ sunsetShift: 1.5 })).toThrow(/sunsetShift must be whole minutes/);
    expect(check({}, resolvePath(model, 'UEFA/ENGL')!)).toThrow(/a nation goes under a confederation, not under a nation/);
    expect(check({})).not.toThrow();
    expect(serialize(model)).toEqual(before);
  });
});
