/**
 * What the app is handed about `data/world.db` (CLAUDE.md section 9): the real world as the
 * scraper brought it in, with every club looked up in the game. Plain data, so the dev
 * server can send it as JSON and the tests can write one by hand.
 */
import type { WorldData, WorldSnapshot } from '@compforge/engine';

/**
 * Samer's word on one real club: a team id says "it is this club of the game", null says
 * "it is not in the game", and 'auto' takes the decision back.
 */
export type Decision = number | null | 'auto';

/**
 * The snapshots kept next to the world database, the oldest first, and the one the file is
 * equal to (null when it names none: it was last filled before snapshots were kept, or a
 * reading was cut off). A snapshot is what the file held after a reading that changed it.
 */
export interface Snapshots {
  current: string | null;
  kept: WorldSnapshot[];
}

export type WorldLoad =
  | { state: 'ready'; /** The file that was read. */ file: string; world: WorldData; /** Left out by a source that keeps no snapshots. */ snapshots?: Snapshots }
  /** There is nothing to show, and `message` says why: no file yet, or a file this version cannot read. */
  | { state: 'none'; file: string | null; message: string };

/**
 * Where a reading of the real world stands ("Check for updates"; Samer, 6 Dec 2026: "Only on
 * a button"). The app starts none by itself and fetches nothing: its data source has the
 * scraper read the countries of the file again, and says here how far it is.
 */
export interface RefreshState {
  step: 'idle' | 'running' | 'done' | 'failed';
  /** The countries that are read again, by their codes in the file (`EG`). Before a reading: the ones one would read. */
  countries: string[];
  /** Countries of the file the scraper has no seed for: they are not read again. */
  without: string[];
  /** What the scraper said, line by line; the newest lines when there are many. */
  lines: string[];
  /** When it started and ended, as ISO times. */
  started: string | null;
  ended: string | null;
  /** Why it stopped, when it failed. */
  message: string | null;
  /** True when the pages kept on this PC are read again and the network is asked for nothing (a switch for trying the button). */
  offline?: boolean;
}

export const NO_REFRESH: RefreshState = { step: 'idle', countries: [], without: [], lines: [], started: null, ended: null, message: null };
