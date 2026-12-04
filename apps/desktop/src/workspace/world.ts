/**
 * What the app is handed about `data/world.db` (CLAUDE.md section 9): the real world as the
 * scraper brought it in, with every club looked up in the game. Plain data, so the dev
 * server can send it as JSON and the tests can write one by hand.
 */
import type { WorldData } from '@compforge/engine';

/**
 * Samer's word on one real club: a team id says "it is this club of the game", null says
 * "it is not in the game", and 'auto' takes the decision back.
 */
export type Decision = number | null | 'auto';

export type WorldLoad =
  | { state: 'ready'; /** The file that was read. */ file: string; world: WorldData }
  /** There is nothing to show, and `message` says why: no file yet, or a file this version cannot read. */
  | { state: 'none'; file: string | null; message: string };
