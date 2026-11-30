/**
 * Seeded random numbers for the season simulator (CLAUDE.md §8: repeatable runs).
 *
 * Every draw and every group of fixtures takes its numbers from a stream of its own, named
 * after what it is for: the seed, the season and the object's path. So one seed always gives
 * the same season, and the results of one competition do not change when another competition
 * is added, taken out or renumbered.
 */

export interface Rng {
  /** A number from 0 up to, but not including, 1. */
  next(): number;
  /** A whole number from 0 up to, but not including, `n`. */
  int(n: number): number;
  /** A copy of the list in random order. The list itself is left alone. */
  shuffle<T>(items: readonly T[]): T[];
  /** A count that averages `mean` (Poisson): how many goals, for one. */
  poisson(mean: number): number;
}

/** FNV-1a over the text, 32 bits. Only used to turn a stream's name into a starting number. */
function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A stream of random numbers for one purpose. `scope` names the purpose: the same seed and
 * the same scope always give the same numbers.
 */
export function createRng(seed: number, ...scope: readonly (string | number)[]): Rng {
  // mulberry32: small, fast and even enough for match results and draws.
  let state = hashText(`${seed}|${scope.join('|')}`);
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => (n <= 1 ? 0 : Math.floor(next() * n));
  return {
    next,
    int,
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const held = out[i]!;
        out[i] = out[j]!;
        out[j] = held;
      }
      return out;
    },
    poisson(mean: number): number {
      if (!(mean > 0)) return 0;
      // Knuth's method. Means here are a few goals at most, so the loop is short.
      const limit = Math.exp(-mean);
      let count = 0;
      let product = next();
      while (product > limit && count < 30) {
        count++;
        product *= next();
      }
      return count;
    },
  };
}
