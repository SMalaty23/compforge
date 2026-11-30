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
}

/** Rules of the game that are not known, with a stand-in the simulator may use when asked to. */
export interface StandIns {
  /**
   * Open question 8: which pot place a club gets from `FillFromLeague`, and which clubs come
   * when the league has more than the pot has room for. Stand-in: the league's table order.
   */
  potOrder?: boolean;
  /**
   * Open question 6: who comes in when last season's table names a club that is already in
   * (a double winner). Stand-in: the next club of that table that is not in; with a backup
   * league, the best-placed club of that league that is not in.
   */
  nextInTable?: boolean;
}

export interface SimOptions {
  /** Any whole number. The same seed always gives the same seasons. Default 1. */
  seed?: number;
  /** How many seasons to play, one after the other. Default 2 (CLAUDE.md §8: two in a row must pass). */
  seasons?: number;
  /** Stand-ins to use. All off unless asked for: what is not known is then left unplayed and reported. */
  standIns?: StandIns;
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

export interface SimComp {
  id: number;
  status: CompStatus;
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
  /** A stand-in was used for a rule that is not known. */
  | 'stand-in'
  /** A setting that may decide who goes where and that the simulator does not apply. */
  | 'rule.ignored';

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
  standIns: Required<StandIns>;
  seasons: SimSeason[];
}
