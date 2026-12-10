/**
 * Property tests (CLAUDE.md §6): random competitions added at random places in the
 * stock tree, random stock competitions removed. Whatever the mix, the export must be
 * canonical, fully resolved and clean in the validator, and must survive being read back.
 * Seeded, so a failure can be replayed by its seed.
 */
import { describe, expect, it } from 'vitest';
import {
  addPrototypeCompetition, cloneModel, compOf, diff, LEVEL, limitUses, nodePath, parse, prepareExport, removeNode, renumber, resolvePath, serialize,
  validate, type PrototypeSpec, type Model,
} from '../src/index.ts';
import { beyondStock, isCanonical, pick, randInt, rng, stockFiles, stockModel, unresolved } from './helpers.ts';

function randomSpec(rand: () => number, assetId: number): PrototypeSpec {
  const kind = pick(rand, ['league', 'leagueplayoff', 'cup', 'groupsko'] as const);
  switch (kind) {
    case 'league':
      return { kind, assetId, teams: randInt(rand, 2, 64), legs: randInt(rand, 1, 4), startDay: randInt(rand, 13, 400) };
    case 'leagueplayoff':
      return { kind, assetId, teams: randInt(rand, 6, 64), legs: randInt(rand, 1, 4) };
    case 'cup':
      return { kind, assetId, teams: 2 ** randInt(rand, 1, 7), koLegs: pick(rand, [1, 2] as const), feedAsset: 13 };
    case 'groupsko': {
      const groups = 2 ** randInt(rand, 0, 3);
      const groupSize = randInt(rand, 2, 6);
      const advance = pick(rand, [1, 2, 4].filter((a) => a <= groupSize && groups * a >= 2));
      return { kind, assetId, groups, groupSize, legs: randInt(rand, 1, 2), advance, koLegs: pick(rand, [1, 2] as const), feedAsset: 13 };
    }
  }
}

/** Places a competition can go: the root, a confederation or a nation. */
function parents(m: Model): string[] {
  return [...m.nodes.values()].filter((n) => n.level <= LEVEL.NATION).map((n) => nodePath(m, n.id));
}

describe('random edits always export cleanly', () => {
  const stock = stockModel();
  const stockComps = [...stock.nodes.values()].filter((n) => n.level === LEVEL.COMP).map((n) => nodePath(stock, n.id));

  for (let seed = 1; seed <= 30; seed++) {
    it(`seed ${seed}`, () => {
      const rand = rng(seed);
      const m = cloneModel(stock);

      const added: string[] = [];
      const adds = randInt(rand, 1, 4);
      for (let i = 0; i < adds; i++) {
        const parent = pick(rand, parents(m));
        const spec = randomSpec(rand, 9100 + i);
        addPrototypeCompetition(m, resolvePath(m, parent)!, spec);
        added.push(`${parent}/C${spec.assetId}`.replace(/^\//, ''));
      }
      const removed: string[] = [];
      const removals = seed % 3 === 0 ? randInt(rand, 1, 3) : 0;
      for (let i = 0; i < removals; i++) {
        const path = pick(rand, stockComps.filter((p) => !removed.includes(p)));
        if (resolvePath(m, path) === undefined) continue; // it went with the league it hung off
        removeNode(m, resolvePath(m, path)!);
        removed.push(path);
        // A competition that took its clubs from the removed one by advancement (a league's play-off)
        // has ties nobody comes into (`ko.teams`): it cannot be played without it, so it goes too.
        for (;;) {
          const stranded = new Set(validate(m).filter((i) => i.code === 'ko.teams').map((i) => nodePath(m, compOf(m, i.id!)!.id)));
          if (stranded.size === 0) break;
          for (const left of stranded) {
            removeNode(m, resolvePath(m, left)!);
            removed.push(left);
          }
        }
      }

      const result = prepareExport(m);
      // Stock has 307 table places left under FC 27's own 6,000, so a few big competitions can pass it. That is a
      // warning and never an error (Samer, 9 Dec 2026): the export raises the limit in LIVE_EDITOR_LIMITS.json.
      const passed = limitUses(result.model).filter((u) => u.over && u.info.reading === 'wiki');
      expect(result.issues.filter((i) => i.code === 'limit.game')).toHaveLength(passed.length);
      expect(beyondStock(result.issues).filter((i) => i.code !== 'limit.game')).toEqual([]);
      expect(result.ok).toBe(true);
      expect(isCanonical(result.model)).toBe(true);
      expect(unresolved(result.model)).toEqual([]);

      // reading the export back gives the same thing, already canonical and clean
      const reparsed = parse(result.files!);
      expect(beyondStock(validate(reparsed)).filter((i) => i.code !== 'limit.game')).toEqual([]);
      expect(renumber(reparsed).changed).toBe(false);
      expect(serialize(reparsed)).toEqual(result.files);

      // nothing outside the added and removed competitions was touched
      const d = diff(stock, result.model);
      expect(d.nodesChanged).toEqual([]);
      expect(d.nodesMoved).toEqual([]);
      expect(d.nodesAdded.filter((p) => !added.some((a) => p === a || p.startsWith(a + '/')))).toEqual([]);
      expect(d.nodesRemoved.filter((p) => !removed.some((r) => p === r || p.startsWith(r + '/')))).toEqual([]);
      expect(d.nodesAdded.length).toBeGreaterThanOrEqual(adds * 3);

      // without removals: taking the additions out again gives back stock, byte for byte
      if (removals === 0) {
        for (const path of added) expect(removeNode(m, resolvePath(m, path)!).collateral).toEqual([]);
        expect(prepareExport(m).files).toEqual(stockFiles());
      }
    });
  }
});
