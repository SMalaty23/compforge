/**
 * Match results. This is NOT FC's match engine (CLAUDE.md §8): a result is two random goal
 * counts, tilted by the difference between the two clubs' `overallrating` in teams.txt and by
 * a small edge for the home side. It is only there so that tables fill up, ties are decided
 * and the structure of a season can be checked.
 */
import type { Rng } from './random.ts';

/** The rating a club is given when teams.txt has none for it. */
export const DEFAULT_RATING = 65;

/** Goals a side of average strength scores against its equal. */
const BASE_GOALS = 1.3;
/** What being at home adds. */
const HOME_EDGE = 0.25;
/** Goals one rating point is worth. Ten points turn 1.3 v 1.3 into about 1.75 v 0.85. */
const PER_RATING_POINT = 0.045;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** Goals the home and the away side can expect, from the two ratings. */
export function expectedGoals(homeRating: number | null, awayRating: number | null): [home: number, away: number] {
  const gap = ((homeRating ?? DEFAULT_RATING) - (awayRating ?? DEFAULT_RATING)) * PER_RATING_POINT;
  return [clamp(BASE_GOALS + HOME_EDGE + gap, 0.15, 5), clamp(BASE_GOALS - gap, 0.15, 5)];
}

/** Ninety minutes. */
export function playGame(rng: Rng, homeRating: number | null, awayRating: number | null): [home: number, away: number] {
  const [home, away] = expectedGoals(homeRating, awayRating);
  return [rng.poisson(home), rng.poisson(away)];
}

/** Extra time: a third of a game. */
export function playExtraTime(rng: Rng, homeRating: number | null, awayRating: number | null): [home: number, away: number] {
  const [home, away] = expectedGoals(homeRating, awayRating);
  return [rng.poisson(home / 3), rng.poisson(away / 3)];
}

/** A shoot-out: five kicks each, then one each until they differ. Three kicks in four go in. */
export function playShootout(rng: Rng): [home: number, away: number] {
  const kick = (): number => (rng.next() < 0.75 ? 1 : 0);
  let home = 0;
  let away = 0;
  for (let i = 0; i < 5; i++) {
    home += kick();
    away += kick();
  }
  for (let guard = 0; home === away && guard < 50; guard++) {
    home += kick();
    away += kick();
  }
  // Fifty level pairs in a row will not happen; if the numbers ever say so, the first side takes it.
  return home === away ? [home + 1, away] : [home, away];
}
