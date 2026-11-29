/**
 * Facts about the stock FC 27 files that the engine leans on. They were read off the
 * real data (CLAUDE.md §4 "CONFIRMED"). If a future stock set breaks one of them,
 * this file says which assumption needs another look before anything is exported.
 */
import { describe, expect, it } from 'vitest';
import {
  canonicalOrder, DATA_FILES, FILES, isLiveNode, LEVEL, nodePath, REF_KEYS, resolvePath, SETTING_KINDS, TASKS, toInt,
} from '../src/index.ts';
import { stockModel } from './helpers.ts';

describe('stock FC 27 facts the engine relies on', () => {
  const m = stockModel();

  it('every file is CRLF with a trailing CRLF, no BOM, no mixed endings', () => {
    for (const f of FILES) {
      expect(m.meta[f], f).toMatchObject({ eol: '\r\n', trailing: true, bom: false, mixedEol: false, missing: false });
    }
  });

  it('has 1,925 objects at the expected levels', () => {
    const byLevel: Record<number, number> = {};
    for (const n of m.nodes.values()) byLevel[n.level] = (byLevel[n.level] ?? 0) + 1;
    expect(m.nodes.size).toBe(1925);
    expect(byLevel).toEqual({ 0: 1, 1: 7, 2: 27, 3: 93, 4: 429, 5: 1357, 6: 11 });
  });

  it('ids are 0..N-1 in file order, and file order is depth-first tree order', () => {
    expect(m.nodeList.every((n, i) => n.id === i && isLiveNode(m, n))).toBe(true);
    const { order, detached } = canonicalOrder(m);
    expect(detached).toEqual([]);
    expect(order).toEqual(m.nodeList.map((n) => n.id));
  });

  it('the root is FIFA with parent -1', () => {
    expect(m.nodes.get(m.rootId)).toMatchObject({ id: 0, level: LEVEL.ROOT, short: 'FIFA', long: 'FIFA', parent: -1 });
  });

  it('no compobj row needs its original text kept (all are plain 5-column rows)', () => {
    expect(m.nodeList.filter((n) => n.raw !== undefined || n.extra.length > 0)).toEqual([]);
  });

  it('every data file is in stock row order', () => {
    for (const f of DATA_FILES) expect(m.meta[f].sorted, f).toBe(true);
  });

  it('sibling short names are unique, so every path names one object', () => {
    const paths = new Set<string>();
    for (const n of m.nodes.values()) {
      const p = nodePath(m, n.id);
      expect(p.includes('~'), p).toBe(false);
      expect(paths.has(p), p).toBe(false);
      paths.add(p);
      expect(resolvePath(m, p)).toBe(n.id);
    }
    expect(nodePath(m, m.rootId)).toBe('');
    expect(nodePath(m, resolvePath(m, 'UEFA/ENGL')!)).toBe('UEFA/ENGL');
  });

  it('uses exactly the 107 catalogued settings keys', () => {
    const used = new Set(m.rows.settings.map((r) => r[1]!));
    expect([...used].filter((k) => !SETTING_KINDS.has(k))).toEqual([]);
    expect([...SETTING_KINDS.keys()].filter((k) => !used.has(k))).toEqual([]);
    expect(SETTING_KINDS.size).toBe(107);
  });

  it('uses exactly the 14 catalogued task actions, all at start or end', () => {
    const used = new Set(m.rows.tasks.map((r) => r[2]!));
    expect([...used].sort()).toEqual(Object.keys(TASKS).sort());
    expect(new Set(m.rows.tasks.map((r) => r[1]))).toEqual(new Set(['start', 'end']));
  });

  it('every id-valued setting holds the id of an existing object', () => {
    const refRows = m.rows.settings.filter((r) => REF_KEYS.has(r[1]!));
    expect(refRows.length).toBe(81);
    for (const r of refRows) expect(m.nodes.has(toInt(r[2])), r.join(',')).toBe(true);
  });

  it('compids lists every competition and every pre-season tournament, nothing else', () => {
    const comps = [...m.nodes.values()].filter((n) => n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL).map((n) => n.id);
    expect(m.rows.compids.map((r) => toInt(r[0]))).toEqual(comps);
    expect(comps.length).toBe(104);
  });

  it('competitions are named C<asset id>, with no asset id used twice', () => {
    const seen = new Set<string>();
    for (const n of m.nodes.values()) {
      if (n.level !== LEVEL.COMP) continue;
      const asset = m.rows.settings.find((r) => toInt(r[0]) === n.id && r[1] === 'asset_id')?.[2];
      expect(n.short).toBe(`C${asset}`);
      expect(seen.has(asset!)).toBe(false);
      seen.add(asset!);
    }
  });

  it('a blank long name is a single space, never empty', () => {
    expect([...m.nodes.values()].filter((n) => n.long === '')).toEqual([]);
    expect([...m.nodes.values()].filter((n) => n.long === ' ').length).toBe(1184);
  });

  it('advancement only links groups, and position 0 (random draw) appears 934 times', () => {
    for (const r of m.rows.advancement) {
      expect(m.nodes.get(toInt(r[0]))?.level).toBe(LEVEL.GROUP);
      expect(m.nodes.get(toInt(r[2]))?.level).toBe(LEVEL.GROUP);
    }
    expect(m.rows.advancement.filter((r) => r[1] === '0').length).toBe(934);
  });

  // Samer pointed at the World Cup for which slot of a tie is which (CLAUDE.md §4.4): its ties are the real
  // match list of 2026, each written with the first-named club in slot 1.
  describe('slot 1 of a one-game tie is the home side', () => {
    /** Who goes into each slot of a two-club group, as "stage/group position". */
    const tie = (path: string): Record<number, string> => {
      const id = resolvePath(m, path)!;
      const out: Record<number, string> = {};
      for (const r of m.rows.advancement.filter((x) => toInt(x[2]) === id)) {
        const from = m.nodes.get(toInt(r[0]))!;
        out[toInt(r[3])] = `${m.nodes.get(from.parent)!.short}/${from.short} ${r[1]}`;
      }
      return out;
    };

    it('the World Cup round of 32: every group winner is in slot 1, the runner-up or third-placed club in slot 2', () => {
      const ties = Array.from({ length: 16 }, (_, i) => tie(`C1991/S6/G${i + 1}`));
      // Match 73 of the real list is runners-up A v B; match 74 the winners of E against a third-placed club.
      expect(ties[0]).toEqual({ 1: 'S4/G1 2', 2: 'S4/G2 2' });
      expect(ties[1]).toEqual({ 1: 'S4/G5 1', 2: 'S5B/G1 4' });
      const winners = ties.filter((t) => Object.values(t).some((who) => /^S4\/G\d+ 1$/.test(who)));
      expect(winners.length).toBe(12);
      for (const t of winners) expect(t[1]).toMatch(/^S4\/G\d+ 1$/);
      // The four ties without a group winner are runner-up against runner-up.
      for (const t of ties.filter((x) => !winners.includes(x))) expect(Object.values(t).every((who) => /^S4\/G\d+ 2$/.test(who))).toBe(true);
    });

    it('one-game play-offs: the better-placed club, who is at home in real life, is in slot 1', () => {
      // Championship eliminators: 5th v 8th and 6th v 7th.
      expect(tie('UEFA/ENGL/C414/S3/G1')).toEqual({ 1: 'S1/G1 5', 2: 'S1/G1 8' });
      expect(tie('UEFA/ENGL/C414/S3/G2')).toEqual({ 1: 'S1/G1 6', 2: 'S1/G1 7' });
      // Liga MX play-in: 7th v 8th and 9th v 10th, then the loser of the first at home to the winner of the second.
      expect(tie('CCAF/MEXI/C84/S2/G1')).toEqual({ 1: 'S1/G1 7', 2: 'S1/G1 8' });
      expect(tie('CCAF/MEXI/C84/S2/G2')).toEqual({ 1: 'S1/G1 9', 2: 'S1/G1 10' });
      expect(tie('CCAF/MEXI/C84/S3/G1')).toEqual({ 1: 'S2/G1 2', 2: 'S2/G2 1' });
    });

    it('two legs are not settled by stock: England has the club that is at home first in slot 1, Liga MX the club that is at home second', () => {
      // League One play-off semi-final: 6th v 3rd. In real life the first leg is at the 6th.
      expect(tie('UEFA/ENGL/C360/S3/G1')).toEqual({ 1: 'S1/G1 6', 2: 'S1/G1 3' });
      // Liga MX quarter-final: 4th v 5th. In real life the first leg is at the 5th.
      expect(tie('CCAF/MEXI/C84/S4/G2')).toEqual({ 1: 'S1/G1 4', 2: 'S1/G1 5' });
    });
  });
});
