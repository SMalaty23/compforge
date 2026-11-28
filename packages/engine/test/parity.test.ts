/**
 * The port against the prototype it was ported from (reference/compdata.js), run side
 * by side on the real stock files. The prototype is the proven baseline (CLAUDE.md §0),
 * so the same operation must give the same files.
 *
 * Two deliberate differences, both checked here rather than hidden:
 *  1. advancement.txt: the prototype appended new rows at the end of the file. Stock keeps
 *     that file ordered by target group, so the port puts new rows in that order. Same rows,
 *     different position.
 *  2. removeNode: the prototype left rows of OTHER objects pointing at the removed branch.
 *     The port removes them (CLAUDE.md §6). Parity is checked on branches nothing else points at.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addPrototypeCompetition, cloneModel, FILES, isInOrder, LEVEL, parse, removeNode, renumber, resolvePath, serialize,
  type CompdataFiles, type PrototypeSpec,
} from '../src/index.ts';
import { REFERENCE_DIR, stockFiles, stockModel } from './helpers.ts';

interface Prototype {
  parse(files: CompdataFiles): { nodes: Map<number, { id: number }> } & Record<string, unknown>;
  validate(m: unknown): unknown[];
  serialize(m: unknown): { files: Record<string, string>; refsChanged: number };
  addCompetition(m: unknown, parentId: number, spec: unknown): { comp: number; stages: number[] };
  removeNode(m: unknown, id: number): number;
}
// The prototype is a plain script (CommonJS / browser global). It loads that way only while the
// root package.json has no "type": "module"; keep that setting in the packages, not at the root.
const proto = createRequire(import.meta.url)(path.join(REFERENCE_DIR, 'compdata.js')) as Prototype;

const lines = (text: string | undefined): string[] => (text ?? '').split('\r\n').filter((l) => l !== '');

describe('parity with the prototype engine', () => {
  it('the prototype itself still round-trips stock with no validator issues (baseline)', () => {
    const pm = proto.parse(stockFiles());
    expect(proto.validate(pm)).toEqual([]);
    expect(proto.serialize(pm).files).toEqual(stockFiles());
  });

  const cases: { parent: string; spec: PrototypeSpec }[] = [
    { parent: 'UEFA/ENGL', spec: { kind: 'league', assetId: 9990, teams: 20, legs: 2 } },
    { parent: 'UEFA/SCOT', spec: { kind: 'league', assetId: 9990, teams: 11, legs: 3, startDay: 240 } },
    { parent: 'CAF', spec: { kind: 'leagueplayoff', assetId: 9991, teams: 24, legs: 2 } },
    { parent: 'UEFA/ENGL', spec: { kind: 'cup', assetId: 9992, teams: 16, koLegs: 2, feedAsset: 13 } },
    { parent: 'UEFA', spec: { kind: 'cup', assetId: 9992, teams: 64, koLegs: 1, feedAsset: 13 } },
    { parent: '', spec: { kind: 'groupsko', assetId: 9993, groups: 8, groupSize: 4, legs: 2, advance: 2, koLegs: 2, feedAsset: 13 } },
    { parent: 'AFC/KORE', spec: { kind: 'groupsko', assetId: 9993, groups: 4, groupSize: 5, legs: 1, advance: 1, koLegs: 1 } },
  ];

  for (const { parent, spec } of cases) {
    it(`add ${spec.kind} (${JSON.stringify(spec)}) under ${parent || 'the root'}`, () => {
      const m = stockModel();
      const parentId = resolvePath(m, parent)!;

      const pm = proto.parse(stockFiles());
      const pCreated = proto.addCompetition(pm, parentId, spec);
      const p = proto.serialize(pm);

      const created = addPrototypeCompetition(m, parentId, spec);
      const r = renumber(m);
      const out = serialize(m);

      expect(created).toEqual(pCreated);
      expect(r.refsChanged).toBe(p.refsChanged);
      for (const f of FILES) {
        if (f === 'advancement') continue;
        expect(out[f] === p.files[f], `${f}.txt differs from the prototype`).toBe(true);
      }
      // advancement: the same rows...
      expect(lines(out.advancement).sort()).toEqual(lines(p.files.advancement).sort());
      // ...but in stock order (by target group), which the prototype did not keep for new rows
      expect(isInOrder('advancement', m.rows.advancement)).toBe(true);
      if (spec.kind !== 'league') expect(out.advancement).not.toBe(p.files.advancement);
    });
  }

  it('remove a competition nothing else points at: identical files', () => {
    const stock = stockModel();
    const comps = [...stock.nodes.values()].filter((n) => n.level === LEVEL.COMP);
    const standalone = comps.filter((c) => removeNode(cloneModel(stock), c.id).collateral.length === 0);
    // most cups and leagues feed a European place or a play-off; only some are fully standalone
    expect(standalone.length).toBeGreaterThan(5);

    for (const c of [standalone[0]!, standalone[Math.floor(standalone.length / 2)]!, standalone.at(-1)!]) {
      const pm = proto.parse(stockFiles());
      proto.removeNode(pm, c.id);
      const p = proto.serialize(pm);
      expect(proto.validate(proto.parse(p.files)), c.short).toEqual([]);

      const m = cloneModel(stock);
      removeNode(m, c.id);
      const r = renumber(m);
      expect(serialize(m), c.short).toEqual(p.files);
      expect(r.refsChanged, c.short).toBe(p.refsChanged);
    }
  });

  it('remove a competition that others point at: the prototype re-points those rows at the wrong object, the port removes them', () => {
    const stock = stockModel();
    const championship = resolvePath(stock, 'UEFA/ENGL/C14')!;
    const playoffs = resolvePath(stock, 'UEFA/ENGL/C414')!;
    const staleRow = `${championship},schedule_forcecomp,${playoffs}`;
    expect(lines(stockFiles().settings)).toContain(staleRow);

    // Prototype: the Championship keeps "schedule_forcecomp 830", and after renumbering
    // 830 is whatever came next in the tree. Its validator cannot see that anything is wrong.
    const pm = proto.parse(stockFiles());
    proto.removeNode(pm, playoffs);
    const pFiles = proto.serialize(pm).files;
    const pAfter = parse(pFiles as CompdataFiles);
    expect(lines(pFiles.settings)).toContain(staleRow);
    expect(pAfter.nodes.get(playoffs)!.short).not.toBe('C414');
    expect(proto.validate(proto.parse(pFiles))).toEqual([]);

    // Port: the rows that pointed into the removed branch are gone, and reported.
    const m = cloneModel(stock);
    const removed = removeNode(m, playoffs);
    expect(removed.collateral.map((c) => c.row.join(','))).toContain(staleRow);
    renumber(m);
    const out = serialize(m);
    expect(lines(out.settings).filter((l) => l.includes('schedule_forcecomp') && l.startsWith(`${championship},`))).toEqual([]);
    expect(proto.validate(proto.parse(out))).toEqual([]);
  });
});
