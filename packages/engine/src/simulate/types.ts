/**
 * What a simulated season is made of (CLAUDE.md §8). Everything is plain data keyed by
 * compobj ids and team ids, so the app, the command line and the tests read the same thing.
 */
import type { GroupKind } from './structure.ts';
import type { Standing } from './standings.ts';

/**
 * What a season starts from: who is in which league, and how every competition ended the
 * season before. The first season reads both from the files (leagueteamlinks.txt and
 * initteams.txt); every later one starts from what the season before it left.
 */
export interface SeasonStart {
  /** Clubs of every league, in table order (best first). */
  leagues: ReadonlyMap<number, readonly number[]>;
  /**
   * Last season's final table of each competition, by its compobj id: index 0 is the champion
   * (CONFIRMED, CLAUDE.md §4.7). Null where no club is recorded.
   */
  tables: ReadonlyMap<number, readonly (number | null)[]>;
  /**
   * Which country a league and a club count for. It is the same every season. Left out when
   * leagues.txt was not loaded; a fill that needs it then stops its competition.
   */
  nations?: NationBook;
}

/** Which country a league and a club count for (leagues.txt and teamnationlinks.txt, CLAUDE.md §4B). */
export interface NationBook {
  /** `countryid` of every league of leagues.txt. */
  leagues: ReadonlyMap<number, number>;
  /**
   * The clubs of teamnationlinks.txt: the list each is in (a league id: Rest of World, the two
   * CONMEBOL lists, the national teams) and the nation its row gives it.
   */
  special: ReadonlyMap<number, { list: number; nation: number }>;
  /**
   * Every row of teamnationlinks.txt in the order of the file, a team once (its first row).
   * Null when the table is not loaded: a row that takes clubs of a nation then stops its
   * competition.
   */
  pool: readonly PoolRow[] | null;
  /**
   * What each league of leagues.txt is a list of (`iswomencompetition`,
   * `isinternationalleague`): women's teams, national teams. A nation row searches the lists of
   * its competition's kind (CONFIRMED, Samer, 5 Dec 2026; see `nationPool`).
   */
  lists: ReadonlyMap<number, { women: boolean; international: boolean }>;
}

/** One row of teamnationlinks.txt: a team, the list it is in (a league id) and its nation. */
export interface PoolRow {
  list: number;
  team: number;
  nation: number;
}

export interface SimOptions {
  /** Any whole number. The same seed always gives the same seasons. Default 1. */
  seed?: number;
  /** How many seasons to play, one after the other. Default 2 (CLAUDE.md §8: two in a row must pass). */
  seasons?: number;
}

export interface SimMatch {
  comp: number;
  /** Null for a group that sits directly under a pre-season tournament. */
  stage: number | null;
  group: number;
  /** Round of the group, counted from 1. For a tie it is the leg. */
  round: number;
  /** 1 or 2 in a two-leg tie, else null. */
  leg: 1 | 2 | null;
  /** Day of schedule.txt (CLAUDE.md §4.6), or null when the calendar has no line for the round. */
  day: number | null;
  /** Kick-off as the file writes it (`1500`, `45`), or null. */
  time: number | null;
  home: number;
  away: number;
  /** Goals after ninety minutes. */
  goals: [home: number, away: number];
  /** Goals in extra time, when it was played. */
  extra?: [home: number, away: number];
  /** The shoot-out, when there was one. */
  pens?: [home: number, away: number];
}

export interface SimGroup {
  id: number;
  comp: number;
  kind: GroupKind;
  /** The club in each slot, slot 1 first, as the group was seated. Null for a slot nobody came to. */
  seats: (number | null)[];
  /**
   * Final places, first place first: a table's standings, a tie's winner then loser, a pot's
   * clubs in the order they left it. Empty when the group was not played.
   */
  order: number[];
  /** The table, for a group that plays one. */
  table: Standing[] | null;
  /** What its clubs brought along from an earlier stage (a split league). Null when they start from nothing. */
  start: Standing[] | null;
  /** First and last day it plays on. Null for a pot, and when the calendar has no lines for it. */
  firstDay: number | null;
  lastDay: number | null;
  /** The day its last club was known. Null when everyone was there from the start of the season. */
  seatedDay: number | null;
}

export type CompStatus =
  /** Every group was played to the end. */
  | 'played'
  /** Not played on purpose: `reason` says what is not known or who it waits for. */
  | 'not-run'
  /** It started and could not be finished: a problem in the data. */
  | 'unfinished'
  /** Not played this year (the World Cup, the EURO). */
  | 'not-due';

/** Why a competition was not played, as a word a screen can group by. */
export type SimWhy =
  /** Clubs come by country coefficient rank (open question 5). */
  | 'coefficient'
  /** `FillFromSpecialTeamsWithNation` (which of a nation's clubs come is not known), or a task nobody has read yet. */
  | 'task'
  /** A second number on `FillFromLeague`: the MLS conferences (open question 7). */
  | 'conference'
  /**
   * A club named twice by last season's tables (a double winner) where the rule gives nobody:
   * neither table is a cup's, or the cup and its backup league have no club left (open question 6).
   */
  | 'double-winner'
  /** Kept for older runs: several groups read the same final table. Since ENTRY.md each takes the next places. */
  | 'shared-table'
  /** Last season's table has nobody in a place that is read. */
  | 'empty-table'
  /** A table with no `num_games`: how its fixtures are made is not known. */
  | 'fixtures'
  /** The game picks who plays: a pre-season tournament, friendlies. */
  | 'invited'
  /** A group the simulator has no reading for. */
  | 'no-reading'
  /** It waits for clubs from a competition that is not played, or leaves out the clubs of one whose clubs are not known. */
  | 'waits'
  /** A mistake in the data: a place nobody fills, a group that never got its clubs. */
  | 'broken'
  /** Not played this year. */
  | 'not-due';

export interface SimComp {
  id: number;
  status: CompStatus;
  /** Why it was not played, as a word. Null when it was played. */
  why: SimWhy | null;
  /** Why it was not played, as a message template (see `renderText`). Null when it was. */
  reason: string | null;
  /** The club in the `info_slot_champ` place of its last group that has one. */
  champion: number | null;
}

/** A club that plays in another league next season. */
export interface SimMove {
  team: number;
  from: number;
  to: number;
  kind: 'promoted' | 'relegated';
  /** The group and the place that decided it. */
  group: number;
  position: number;
}

export type SimSeverity = 'error' | 'warn' | 'info';

export type SimCode =
  /** A competition that was left out because a rule of the game is not known, or the game picks its clubs. */
  | 'not-run'
  /** A competition that could not be played to the end. */
  | 'unfinished'
  /** A place nobody fills, or one that two things fill. */
  | 'slot.empty' | 'slot.twice'
  /** One club in two places at once. */
  | 'club.twice'
  /** More clubs sent than there are places for. */
  | 'fill.overflow'
  /** An advancement row that takes a place the group does not have. */
  | 'adv.nobody'
  /** Calendar: a round with no line, fewer rounds than the fixture list needs, more games than a round's lines take. */
  | 'calendar.missing' | 'calendar.short' | 'calendar.full'
  /** A round that is played before the clubs in it are known. */
  | 'calendar.order'
  /** One club with two games on the same day. */
  | 'clash'
  /** A league that does not keep its size from one season to the next. */
  | 'tier.unbalanced'
  /** A place that is read from a competition's final table but never written to it. */
  | 'table.unwritten'
  /** A place that went to another club because the one it names was in already: the cup's runner-up, or a club of the backup league. */
  | 'fallback'
  /** A setting that may decide who goes where and that the simulator does not apply. */
  | 'rule.ignored'
  /** Two clubs of one group meet again in the first knockout round after the groups (KNOCKOUT.md: a note, as in stock's EURO). */
  | 'rematch'
  /** A draw that has to keep the clubs of one group apart (`advance_maxteamsgroup 1`) and could not. */
  | 'draw.same-group';

export interface SimFinding {
  sev: SimSeverity;
  code: SimCode;
  /** Season it was found in, counted from 0. */
  season: number;
  /** The competition it is about, when there is one. */
  comp: number | null;
  /** The object to jump to: a stage or group, else the competition. */
  id: number | null;
  /**
   * A message template: `{team:241}`, `{obj:820}`, `{league:13}` and `{day:236}` stand for a
   * club, an object of the tree, a league and a calendar day. `renderText` puts names in.
   */
  msg: string;
}

export interface SimSeason {
  /** Counted from 0. */
  index: number;
  /** The calendar year the season starts in. */
  year: number;
  start: SeasonStart;
  /** What the next season starts from. */
  end: SeasonStart;
  comps: Map<number, SimComp>;
  /** Every group of a competition that is due this season, by id. */
  groups: Map<number, SimGroup>;
  /** Every game, in the order of the day it is played on. Games without a day come last. */
  matches: SimMatch[];
  moves: SimMove[];
  findings: SimFinding[];
}

export interface Simulation {
  seed: number;
  seasons: SimSeason[];
}
