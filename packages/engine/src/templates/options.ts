/**
 * From a few plain choices to a full template spec.
 *
 * A spec spells out every fixture row, so nobody writes one by hand. The Builder (and the
 * tests) describe a competition with a handful of options (how many clubs, how often they
 * meet, how many go up and down, when the season runs) and these functions fill in the
 * rest: the calendar, the zones, the default names and the handful of rules stock
 * competitions of that kind carry.
 *
 * The calendar is generated, not copied: one slot per round that takes every game of the
 * round, which is the shape stock uses for last rounds (Premier League round 38: one day,
 * 10 games). Rounds fall on Saturdays, with Wednesday rounds added only when the season
 * has more rounds than Saturdays. Day numbers are the schedule's own (CLAUDE.md §4.6:
 * day 0 is a Sunday, so `day % 7` is 6 on a Saturday).
 */
import { indexes, resolvePath, subtreeIds, compOf, type Model } from '../model.ts';
import { toInt } from '../util.ts';
import { fail, isInt, type Objective, type Round, type SettingRow, type Zones } from './common.ts';
import { planDrawCup, planSeededCup, type CupEntry, type CupRoundSpec, type CupSpec, type GroupsKnockoutSpec, type SuperCupSpec } from './cup.ts';
import { CUP_PAIR, lowerCup, upperCup, upperThirdsPot } from './cuppair.ts';
import type { CustomSettingRow, CustomSpec, CustomStageSpec, FillSpec, SlotSource } from './custom.ts';
import { groupsCup, groupsShape, type GroupsRound, type GroupsThrough } from './groups.ts';
import { nationsLeagueFromTeams, arabCupFromTeams, asianCupFromTeams, goldCupFromTeams } from './continental-cups.ts';
import { copaAmericaFromTeams, type CopaTeams } from './copa-america.ts';
import { worldCupFromTeams, type WorldCupTeams } from './world-cup.ts';
import { leaguePhase, leaguePhaseShape, type LeaguePhaseRound } from './leaguephase.ts';
import type { LeagueSpec, SplitLeagueSpec } from './league.ts';
import type { PlayoffSpec, RelegationPlayoffSpec } from './playoff.ts';
import type { PreseasonSpec } from './preseason.ts';

export const WEEKDAY = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 } as const;

/** The first day on or after `day` that falls on `weekday`. */
export function onOrAfter(day: number, weekday: number): number {
  return day + ((weekday - (day % 7)) + 7) % 7;
}

/** The last day on or before `day` that falls on `weekday`. */
export function onOrBefore(day: number, weekday: number): number {
  return day - (((day % 7) - weekday) + 7) % 7;
}

/** One slot that takes every game of a round. */
export function wholeRound(day: number, games: number, time: number): Round {
  return [{ day, time, min: games, max: games }];
}

/** When a season runs, as day numbers. */
export interface SeasonWindow {
  firstDay: number;
  lastDay: number;
}

/**
 * Season windows read off the stock leagues: a summer-start league runs from mid August to
 * late May (Championship 230 to 496, Premier League 236 to 518), a January-start one from
 * late February to the end of October (MLS 54 to 315, K League 62 to 300).
 */
export const SEASON: Readonly<Record<'JUL' | 'JAN', SeasonWindow>> = {
  JUL: { firstDay: 230, lastDay: 510 },
  JAN: { firstDay: 55, lastDay: 307 },
};

const SATURDAY_TIME = 1500;
const MIDWEEK_TIME = 1945;

/**
 * Days for the rounds of a league, in order. Saturdays spread evenly over the window; when
 * there are more rounds than Saturdays, Wednesdays between them are used too.
 */
export function leagueDays(roundCount: number, window: SeasonWindow): { day: number; time: number }[] {
  const first = onOrAfter(window.firstDay, WEEKDAY.SAT);
  const last = onOrBefore(window.lastDay, WEEKDAY.SAT);
  if (last < first) fail(`the season window (day ${window.firstDay} to ${window.lastDay}) has no Saturday in it`);
  const saturdays = (last - first) / 7 + 1;
  if (roundCount > 2 * saturdays - 1) {
    fail(`${roundCount} rounds do not fit between day ${window.firstDay} and day ${window.lastDay}: at most ${2 * saturdays - 1} (every Saturday and every Wednesday between)`);
  }
  /** `count` of `total` positions, spread evenly, first and last included. */
  const spread = (count: number, total: number): number[] =>
    (count === 1 ? [0] : Array.from({ length: count }, (_, i) => Math.round((i * (total - 1)) / (count - 1))));
  const days: { day: number; time: number }[] = [];
  if (roundCount <= saturdays) {
    for (const week of spread(roundCount, saturdays)) days.push({ day: first + 7 * week, time: SATURDAY_TIME });
  } else {
    for (let week = 0; week < saturdays; week++) days.push({ day: first + 7 * week, time: SATURDAY_TIME });
    // The Wednesday after Saturday number `week` is 4 days later.
    for (const week of spread(roundCount - saturdays, saturdays - 1)) days.push({ day: first + 7 * week + 4, time: MIDWEEK_TIME });
    days.sort((a, b) => a.day - b.day);
  }
  return days;
}

/** How many rounds a league of `teams` playing each other `games` times has. */
export function leagueRounds(teams: number, games: number): number {
  return (teams % 2 === 0 ? teams - 1 : teams) * games;
}

/** A league calendar: one whole-round slot per round. */
export function leagueCalendar(teams: number, games: number, window: SeasonWindow): Round[] {
  const perRound = Math.floor(teams / 2);
  return leagueDays(leagueRounds(teams, games), window).map(({ day, time }) => wholeRound(day, perRound, time));
}

/** The first and last fixture day of the stages and groups under an object, or null when it has no fixtures. */
export function fixtureSpan(model: Model, id: number): SeasonWindow | null {
  const idx = indexes(model);
  let firstDay = Infinity;
  let lastDay = -Infinity;
  for (const k of subtreeIds(model, id)) {
    for (const row of idx.schedule.get(k) ?? []) {
      const day = toInt(row[1]);
      if (Number.isNaN(day)) continue;
      firstDay = Math.min(firstDay, day);
      lastDay = Math.max(lastDay, day);
    }
  }
  return Number.isFinite(firstDay) ? { firstDay, lastDay } : null;
}

// ---------------------------------------------------------------------------
// zones from counts
// ---------------------------------------------------------------------------

export interface ZoneCounts {
  /** Place 1 is the champion. */
  champion: boolean;
  /** Clubs that go up directly: the top places. */
  promotion: number;
  /** Clubs in the promotion play-off: the places right below. */
  promotionPlayoff: number;
  /** Clubs that go down directly: the bottom places. */
  relegation: number;
  /** Clubs that may go down: the places right above. */
  relegationPlayoff: number;
}

export const NO_ZONES: ZoneCounts = { champion: true, promotion: 0, promotionPlayoff: 0, relegation: 0, relegationPlayoff: 0 };

const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i);

export function zonesFromCounts(teams: number, counts: ZoneCounts): Zones {
  for (const [name, n] of Object.entries(counts)) {
    if (name !== 'champion' && (!isInt(n) || n < 0)) fail(`${name} must be 0 or more, got ${String(n)}`);
  }
  const used = counts.promotion + counts.promotionPlayoff + counts.relegation + counts.relegationPlayoff;
  if (used > teams) fail(`${used} places have a zone but the table has ${teams}`);
  const zones: { -readonly [K in keyof Zones]: number[] } = {};
  if (counts.champion) zones.champion = [1];
  if (counts.promotion > 0) zones.promotion = range(1, counts.promotion);
  if (counts.promotionPlayoff > 0) zones.promotionPlayoff = range(counts.promotion + 1, counts.promotionPlayoff);
  if (counts.relegationPlayoff > 0) zones.relegationPlayoff = range(teams - counts.relegation - counts.relegationPlayoff + 1, counts.relegationPlayoff);
  if (counts.relegation > 0) zones.relegation = range(teams - counts.relegation + 1, counts.relegation);
  return zones;
}

/**
 * Board objectives for a league table, by place: the title, promotion and staying up.
 * Stock uses these three types at exactly these places (Championship: `PROMOTION 2`,
 * `AVOID_RELEGATION 21` with 24 clubs and 3 going down). Its softer targets (mid-table,
 * a high finish) vary from league to league and are left out.
 */
export function leagueObjectives(teams: number, counts: ZoneCounts): Objective[] {
  const out: Objective[] = [];
  if (counts.champion) out.push({ type: 'CHAMPION', position: 1 });
  if (counts.promotion > 0) out.push({ type: 'PROMOTION', position: counts.promotion });
  if (counts.relegation > 0) out.push({ type: 'AVOID_RELEGATION', position: teams - counts.relegation });
  return out;
}

/** The tie-breakers of the Premier League, in its order. */
export const DEFAULT_SORT: readonly string[] = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'H2HPOINTS', 'H2HGOALSFOR', 'H2HGOALSAWAY'];

/** Every `standings_sort` value seen in stock (CLAUDE.md §4.2). */
export const SORT_RULES: readonly string[] = [
  'POINTS', 'GOALDIFF', 'GOALSFOR', 'GOALSAWAY', 'WINS', 'H2HPOINTS', 'H2HGOALDIFF', 'H2HGOALSFOR', 'H2HGOALSAWAY',
  'UEFACOEF', 'TEAMRATING', 'PREVRANK', 'COUNTRY',
];

// ---------------------------------------------------------------------------
// league and split league
// ---------------------------------------------------------------------------

export interface LeagueOptions {
  assetId: number;
  leagueId?: number;
  teams: number;
  games: number;
  zones: ZoneCounts;
  sort?: readonly string[];
  promotesTo?: number;
  relegatesTo?: number;
  /** Final places kept for next season's fills. */
  recordPlaces: number;
  season: SeasonWindow;
  /** The year the season starts in (`schedule_year_real`). */
  yearReal: number;
  /**
   * Last season's final places as team ids, champion first (initteams.txt, CLAUDE.md §4.7).
   * `-1` is a place whose club is not known or not in the game. When it is given, every
   * kept place gets a row, `-1` where the list ends: in stock every place `UpdateTable`
   * writes at season end has an initteams row (the EURO qualifiers: 24 kept places, 24
   * empty rows). Left out, no row is written.
   */
  lastSeason?: readonly number[];
}

/** Last season's places with an empty place for every kept one the list does not reach. */
export function keptPlaces(lastSeason: readonly number[], recordPlaces: number): number[] {
  const out = [...lastSeason];
  while (out.length < recordPlaces) out.push(-1);
  return out;
}

export function leagueFromOptions(o: LeagueOptions): LeagueSpec {
  const zones = zonesFromCounts(o.teams, o.zones);
  const spec: { -readonly [K in keyof LeagueSpec]: LeagueSpec[K] } = {
    kind: 'league', assetId: o.assetId, teams: o.teams, games: o.games,
    zones, sort: o.sort ?? DEFAULT_SORT, recordPlaces: o.recordPlaces, yearReal: o.yearReal,
    rounds: leagueCalendar(o.teams, o.games, o.season),
    objectives: leagueObjectives(o.teams, o.zones),
  };
  if (o.leagueId !== undefined) spec.leagueId = o.leagueId;
  if (o.promotesTo !== undefined) spec.promotesTo = o.promotesTo;
  if (o.relegatesTo !== undefined) spec.relegatesTo = o.relegatesTo;
  if (o.lastSeason !== undefined) spec.lastSeason = keptPlaces(o.lastSeason, o.recordPlaces);
  return spec;
}

export interface SplitLeagueOptions {
  assetId: number;
  leagueId?: number;
  teams: number;
  games: number;
  /** Clubs in the upper table after the split. */
  top: number;
  secondGames: number;
  /** Clubs of the lower table that go down directly, and that may go down. */
  relegation: number;
  relegationPlayoff: number;
  sort?: readonly string[];
  recordPlaces: number;
  season: SeasonWindow;
  yearReal: number;
}

/**
 * A split league the way the Scottish Premiership is written: points carry over on the
 * second stage, standings on each of its two tables. The second stage takes the last
 * rounds of the season window.
 */
export function splitLeagueFromOptions(o: SplitLeagueOptions): SplitLeagueSpec {
  if (!isInt(o.top) || o.top < 2 || o.teams - o.top < 2) fail(`the split must leave at least 2 clubs in each table: ${o.top} of ${o.teams} go up`);
  const firstRounds = leagueRounds(o.teams, o.games);
  const upperRounds = leagueRounds(o.top, o.secondGames);
  const lowerRounds = leagueRounds(o.teams - o.top, o.secondGames);
  const secondRounds = Math.max(upperRounds, lowerRounds);
  const days = leagueDays(firstRounds + secondRounds, o.season);
  const perRound = Math.floor(o.teams / 2);
  const afterSplit = Math.floor(o.top / 2) + Math.floor((o.teams - o.top) / 2);
  const lowerSize = o.teams - o.top;
  const lowerZones = zonesFromCounts(lowerSize, { ...NO_ZONES, champion: false, relegation: o.relegation, relegationPlayoff: o.relegationPlayoff });
  const spec: { -readonly [K in keyof SplitLeagueSpec]: SplitLeagueSpec[K] } = {
    kind: 'splitLeague', assetId: o.assetId, teams: o.teams, games: o.games, top: o.top, secondGames: o.secondGames,
    carry: { points: 'stage', standings: 'tables' },
    upper: { zones: { champion: [1] }, objectives: [{ type: 'CHAMPION', position: 1 }] },
    lower: {
      zones: lowerZones,
      objectives: o.relegation > 0 ? [{ type: 'AVOID_RELEGATION', position: lowerSize - o.relegation }] : [],
    },
    sort: o.sort ?? DEFAULT_SORT, recordPlaces: o.recordPlaces, yearReal: o.yearReal,
    rounds: days.slice(0, firstRounds).map(({ day, time }) => wholeRound(day, perRound, time)),
    secondRounds: days.slice(firstRounds).map(({ day, time }) => wholeRound(day, afterSplit, time)),
  };
  if (o.leagueId !== undefined) spec.leagueId = o.leagueId;
  return spec;
}

// ---------------------------------------------------------------------------
// play-offs
// ---------------------------------------------------------------------------

/** The competition a table belongs to and the last day it plays on. */
function tableEnd(model: Model, tablePath: string, what: string): number {
  const id = resolvePath(model, tablePath);
  const league = id === undefined ? undefined : compOf(model, id);
  if (!league) return fail(`${what}: there is no league table at "${tablePath}"`);
  const span = fixtureSpan(model, league.id);
  if (!span) return fail(`${what}: ${league.short} has no fixtures, so there is no date to play after`);
  return span.lastDay;
}

/** Rules every stock play-off stage carries. */
const PLAYOFF_STAGE: readonly SettingRow[] = [['rule_allowadditionalsub', 'on']];
/** Stock play-off competitions all set this. */
const PLAYOFF_COMP: readonly SettingRow[] = [['match_matchimportance', 100]];

export interface PlayoffOptions {
  assetId: number;
  table: string;
  format: 'eliminator' | 'semis';
  first: number;
  promotesTo: number;
}

/**
 * A promotion play-off dated after its league: eliminators in the first midweek, the
 * semi-final legs on the Saturday and the Wednesday after, the final on the Saturday after
 * that. (Stock, Championship: league ends day 496, eliminators 499, semi-finals 503 and
 * 506, final 517.)
 */
export function playoffFromOptions(model: Model, o: PlayoffOptions): PlayoffSpec {
  const end = tableEnd(model, o.table, 'play-off');
  let next = end + 1;
  const schedule: { -readonly [K in keyof PlayoffSpec['schedule']]: PlayoffSpec['schedule'][K] } = { semi: {}, final: {} };
  if (o.format === 'eliminator') {
    const day = onOrAfter(next, WEEKDAY.WED);
    schedule.eliminator = { stage: [wholeRound(day, 2, MIDWEEK_TIME)] };
    next = day + 1;
  }
  const firstLeg = onOrAfter(next, WEEKDAY.SAT);
  const secondLeg = firstLeg + 4;
  schedule.semi = { stage: [wholeRound(firstLeg, 2, SATURDAY_TIME), wholeRound(secondLeg, 2, MIDWEEK_TIME)] };
  schedule.final = { stage: [wholeRound(onOrAfter(secondLeg + 1, WEEKDAY.SAT) + 7, 1, SATURDAY_TIME)] };
  return {
    kind: 'playoff', assetId: o.assetId, table: o.table, format: o.format, first: o.first, promotesTo: o.promotesTo,
    schedule,
    settings: { comp: PLAYOFF_COMP, eliminator: PLAYOFF_STAGE, semi: PLAYOFF_STAGE, final: PLAYOFF_STAGE },
  };
}

export interface RelegationPlayoffOptions {
  assetId: number;
  upper: { table: string; place: number };
  lower: { table: string; place: number };
  promotesTo: number;
  relegatesTo: number;
}

/** Two legs after both leagues have finished: the Wednesday after, and the Saturday after that. */
export function relegationPlayoffFromOptions(model: Model, o: RelegationPlayoffOptions): RelegationPlayoffSpec {
  const end = Math.max(tableEnd(model, o.upper.table, 'relegation play-off'), tableEnd(model, o.lower.table, 'relegation play-off'));
  const firstLeg = onOrAfter(end + 1, WEEKDAY.WED);
  return {
    kind: 'relegationPlayoff', assetId: o.assetId, upper: o.upper, lower: o.lower, promotesTo: o.promotesTo, relegatesTo: o.relegatesTo,
    schedule: { stage: [wholeRound(firstLeg, 1, MIDWEEK_TIME), wholeRound(onOrAfter(firstLeg + 1, WEEKDAY.SAT), 1, SATURDAY_TIME)] },
    settings: { comp: PLAYOFF_COMP, stage: PLAYOFF_STAGE },
  };
}

// ---------------------------------------------------------------------------
// cups
// ---------------------------------------------------------------------------

/**
 * Board objectives stock writes on every tie of a round, by the round's `match_matchsituation`.
 * Rounds of 32 and 64 have none in stock, and the early `ROUNDX` rounds differ from cup to cup.
 */
export const ROUND_OBJECTIVES: Readonly<Record<string, readonly Objective[]>> = {
  FINAL: [{ type: 'CHAMPION', position: 1 }, { type: 'REACH_FINALS', position: 0 }],
  SEMI: [{ type: 'REACH_SEMI_FINALS', position: 0 }],
  QUARTER: [{ type: 'REACH_QUARTER_FINALS', position: 0 }],
  ROUND16: [{ type: 'REACH_ROUND_OF_16', position: 0 }],
};
const SITUATION_BY_CLUBS: Readonly<Record<number, string>> = { 2: 'FINAL', 4: 'SEMI', 8: 'QUARTER', 16: 'ROUND16' };

/** Days for the rounds of a cup: the final on the last Saturday of the window, each earlier round four weeks before the next. */
export function cupDays(roundCount: number, window: SeasonWindow): number[] {
  const final = onOrBefore(window.lastDay, WEEKDAY.SAT);
  const first = onOrAfter(window.firstDay, WEEKDAY.SAT);
  if (final < first) fail(`the season window (day ${window.firstDay} to ${window.lastDay}) has no Saturday in it`);
  const weeksAvailable = (final - first) / 7;
  // Four weeks apart when there is room, closer when there is not; two-leg rounds need at least two.
  const gap = roundCount === 1 ? 0 : Math.max(2, Math.min(4, Math.floor(weeksAvailable / (roundCount - 1))));
  if (gap * (roundCount - 1) > weeksAvailable) fail(`${roundCount} cup rounds do not fit between day ${window.firstDay} and day ${window.lastDay}`);
  return Array.from({ length: roundCount }, (_, r) => final - 7 * gap * (roundCount - 1 - r));
}

function cupRound(day: number, ties: number, legs: 1 | 2, byes: number): Pick<CupRoundSpec, 'schedule' | 'legs' | 'objectives'> {
  const stage = [wholeRound(day, ties, SATURDAY_TIME)];
  // The second leg is played the Wednesday after next.
  if (legs === 2) stage.push(wholeRound(day + 11, ties, MIDWEEK_TIME));
  const objectives = byes === 0 ? ROUND_OBJECTIVES[SITUATION_BY_CLUBS[ties * 2] ?? ''] : undefined;
  return { schedule: { stage }, legs, ...(objectives ? { objectives } : {}) };
}

export interface CupOptions {
  assetId: number;
  pairing: 'draw' | 'seeded';
  /**
   * Who joins where. A drawn cup: one list per round, first round first, the final last
   * (lists after the last entry may be left out). A seeded cup: one list, everyone.
   */
  enter: readonly (readonly CupEntry[])[];
  /** Drawn cups: how many rounds, final included. Left out, it is worked out from the entries. */
  rounds?: number;
  /** Rounds played over two legs, by position from the final: 0 the final, 1 the semi-finals... */
  twoLegged?: readonly number[];
  season: SeasonWindow;
}

/** The smallest number of rounds a drawn cup with these entries can have. */
export function drawCupRounds(enter: readonly (readonly CupEntry[])[]): number {
  const plain = (count: number): CupRoundSpec[] =>
    Array.from({ length: count }, (_, r) => ({ enter: enter[r] ?? [], schedule: {} }));
  // Nobody joins at the final, so the cup has at least one round more than the last round with an entry.
  const lastEntry = enter.reduce((last, list, r) => (list.length > 0 ? r : last), 0);
  for (let count = Math.max(2, lastEntry + 2); count <= 12; count++) {
    try {
      planDrawCup({ rounds: plain(count) });
      return count;
    } catch {
      // Too few rounds for these clubs: try one more.
    }
  }
  return fail('these entries do not make a cup: check how many clubs join at each round');
}

export function cupFromOptions(o: CupOptions): CupSpec {
  const twoLegged = new Set(o.twoLegged ?? []);
  let ties: number[];
  let byes: number[];
  let entries: (readonly CupEntry[])[];
  if (o.pairing === 'draw') {
    const count = o.rounds ?? drawCupRounds(o.enter);
    entries = Array.from({ length: count }, (_, r) => o.enter[r] ?? []);
    const plan = planDrawCup({ rounds: entries.map((enter) => ({ enter, schedule: {} })) });
    ties = plan.map((p) => p.ties);
    byes = plan.map((p) => p.byes);
  } else {
    const everyone = o.enter.flat();
    const plan = planSeededCup(everyone.reduce((n, e) => n + e.clubs, 0));
    ties = [];
    byes = [];
    if (plan.firstRoundTies > 0) {
      ties.push(plan.firstRoundTies);
      byes.push(plan.clubs - 2 * plan.firstRoundTies);
    }
    for (let n = plan.bracket / 2; n >= 1; n /= 2) {
      ties.push(n);
      byes.push(0);
    }
    entries = ties.map((_, r) => (r === 0 ? everyone : []));
  }
  const days = cupDays(ties.length, o.season);
  const rounds = ties.map((count, r): CupRoundSpec => {
    const legs = twoLegged.has(ties.length - 1 - r) ? 2 : 1;
    const round = cupRound(days[r]!, count, legs, byes[r]!);
    return entries[r]!.length > 0 ? { ...round, enter: entries[r]! } : round;
  });
  return {
    kind: 'cup', assetId: o.assetId, pairing: o.pairing,
    // Stock fills a drawn cup's pots with FillFromLeagueInOrder (FA Cup) and a seeded pot with FillFromLeague (Scottish Cup).
    fill: o.pairing === 'draw' ? 'FillFromLeagueInOrder' : 'FillFromLeague',
    rounds, recordPlaces: 2,
  };
}

export interface QualifierOptions {
  entrants: number;
  groups: number;
  /** Ten matchdays, in pairs as in C981. Shorter groups use the first rounds they need. */
  days: readonly number[];
  finalsDay: number;
}

export const DEFAULT_QUALIFIERS: QualifierOptions = {
  entrants: 54, groups: 12, days: [257, 261, 292, 296, 327, 331, 451, 454, 622, 625], finalsDay: 645,
};

function qualifyingCup(o: GroupsKnockoutOptions, q: QualifierOptions): CustomSpec {
  if (![6, 8, 12, 24].includes(q.groups)) fail('Choose 6, 8, 12 or 24 qualifying groups to supply 24 finalists.');
  const through = 24 / q.groups;
  if (!isInt(q.entrants) || q.entrants < 2 * q.groups || q.entrants <= 24 || q.entrants > 6 * q.groups) {
    fail('Qualifying needs more than 24 entrants and two to six teams in every group.');
  }
  if (!Array.isArray(q.days) || q.days.length !== 10 ||
      q.days.some((day, i) => !isInt(day) || day < 0 || (i > 0 && day <= q.days[i - 1]!))) {
    fail('Set ten qualifying matchdays in increasing order.');
  }
  const maxRounds = leagueRounds(Math.ceil(q.entrants / q.groups), 2);
  if (!isInt(q.finalsDay) || q.finalsDay <= q.days[maxRounds - 1]!) fail('The finals must start after the last qualifying matchday.');
  const draw = (stage: number, group: number): SlotSource => ({ stage, group, position: 0 });
  const qualifiers = Array.from({ length: q.groups }, (_, g) => {
    const slots = Math.floor(q.entrants / q.groups) + Number(g < q.entrants % q.groups);
    return {
      slots, games: 2, from: Array.from({ length: slots }, () => draw(0, 0)),
      rounds: q.days.slice(0, leagueRounds(slots, 2)).map(day => wholeRound(day, Math.floor(slots / 2), 1945)),
    };
  });
  // Each of the four finals pots takes six qualified teams, in order of qualifying place.
  const qualified = Array.from({ length: through }, (_, place) =>
    qualifiers.map((_, group) => ({ stage: 1, group, position: place + 1 }))).flat();
  const entry: CustomStageSpec[] = [
    { type: 'setup', groups: [{ slots: q.entrants, fill: o.fill ?? o.enter.map(e => ({ league: e.league })) }] },
    { type: 'groups', settings: [['match_matchsituation', 'QUALIFY'],
      ...Array.from({ length: through }, (_, p): CustomSettingRow => ['info_label_slot_adv_group', p + 1])], groups: qualifiers },
    { type: 'setup', groups: Array.from({ length: 4 }, (_, p) => ({ slots: 6, from: qualified.slice(6 * p, 6 * p + 6) })) },
  ];
  // Relative to C980's opening day (172). The last two games of each group kick off together.
  const kickoff = (offset: number, time: number) => ({ day: q.finalsDay + offset, time, min: 1, max: 1 });
  const fixtures = (day1: number, time1: number, day2: number, time2: number): Round =>
    [kickoff(day1, time1), kickoff(day2, time2)];
  const last = (day: number) => wholeRound(q.finalsDay + day, 2, 1600);
  const groupRounds = [
    [fixtures(0, 1200, 0, 1400), fixtures(4, 1600, 5, 1200), last(10)],
    [fixtures(0, 1600, 0, 1800), fixtures(5, 1400, 5, 1600), last(10)],
    [fixtures(1, 1200, 1, 1400), fixtures(6, 1200, 6, 1400), last(11)],
    [fixtures(1, 1600, 1, 1800), fixtures(6, 1600, 7, 1200), last(11)],
    [fixtures(2, 1200, 2, 1400), fixtures(7, 1400, 7, 1600), last(12)],
    [fixtures(2, 1600, 3, 1200), fixtures(8, 1200, 8, 1400), last(12)],
  ];
  const knockout = [[14, 14, 15, 15, 16, 16, 17, 17], [21, 21, 22, 22], [26, 27], [31]]
    .map(offsets => ({ tieRounds: offsets.map((offset, i) =>
      [wholeRound(q.finalsDay + offset, 1, offsets.length > 2 && i % 2 === 0 ? 1900 : 2045)]) }));
  return groupsCup({
    assetId: o.assetId, compType: 'INTERCUP', through: 'bestThirds', entry,
    seats: Array.from({ length: 6 }, () => Array.from({ length: 4 }, (_, p) => draw(2, p))),
    groupSize: 4, games: 1, groupStage: { groupRounds }, knockout,
    settings: { comp: [['schedule_seasonstartmonth', 'AUG'], ['schedule_year_start', 2026],
      ['schedule_year_offset', 4], ['schedule_internationaldependency', 'NONE']] },
  });
}

export interface GroupsKnockoutOptions {
  worldCup?: WorldCupTeams;
  copaAmerica?: CopaTeams;
  goldCup?: number[];
  nationsLeague?: number[][];
  asianCup?: number[][];
  arabCup?: number[];
  /** A qualifying group stage feeding all 24 places of the EURO finals shape in this same competition. */
  qualifiers?: QualifierOptions;
  assetId: number;
  enter: readonly CupEntry[];
  /**
   * Who enters as fill rows in their order (ENTRY.md §5.2, Samer's paper), in place of the
   * whole leagues of `enter`: named teams, the first clubs of another competition's table, a
   * league with a cap for its country. The pot has groups x groupSize places either way.
   */
  fill?: readonly FillSpec[];
  groups: number;
  groupSize: number;
  games: number;
  sort?: readonly string[];
  twoLegged?: readonly number[];
  season: SeasonWindow;
  /**
   * How the clubs get from the groups into the knockout: one of the ways stock has
   * (KNOCKOUT.md, templates/groups.ts). Left out: `crossed`, the fixed bracket of the Swedish cup.
   */
  through?: GroupsThrough;
}

/**
 * Groups in the first part of the window, a week apart; the knockout rounds like a cup's in
 * the rest. The clubs come out of one pot, dealt as the Swedish cup deals its own, whatever
 * way they go on by: how a competition is entered is not part of how it is left.
 */
export function groupsKnockoutFromOptions(o: GroupsKnockoutOptions): GroupsKnockoutSpec | CustomSpec {
  if (o.nationsLeague) return nationsLeagueFromTeams(o.assetId, o.nationsLeague);
  if (o.arabCup) return arabCupFromTeams(o.assetId, o.arabCup);
  if (o.goldCup) return goldCupFromTeams(o.assetId, o.goldCup);
  if (o.asianCup) return asianCupFromTeams(o.assetId, o.asianCup);
  if (o.copaAmerica) return copaAmericaFromTeams(o.assetId, o.copaAmerica);
  if (o.worldCup) return worldCupFromTeams(o.assetId, o.worldCup);
  if (o.qualifiers) return qualifyingCup(o, o.qualifiers);
  const through = o.through ?? 'crossed';
  // Throws for a number of groups the way does not have.
  const shape = groupsShape(through, o.groups);
  const groupRounds = leagueRounds(o.groupSize, o.games);
  const knockoutRounds = shape.ties.length;
  const first = onOrAfter(o.season.firstDay, WEEKDAY.SAT);
  const perRound = o.groups * Math.floor(o.groupSize / 2);
  const groupDays = Array.from({ length: groupRounds }, (_, r) => first + 7 * r);
  const koDays = cupDays(knockoutRounds, { firstDay: groupDays[groupDays.length - 1]! + 14, lastDay: o.season.lastDay });
  const twoLegged = new Set(o.twoLegged ?? []);
  const legsOf = (r: number): 1 | 2 => (twoLegged.has(knockoutRounds - 1 - r) ? 2 : 1);
  const groupCalendar = groupDays.map((day) => wholeRound(day, perRound, SATURDAY_TIME));
  if (through === 'crossed') {
    return {
      kind: 'groupsKnockout', assetId: o.assetId, enter: o.fill ? [] : o.enter, fill: 'FillFromLeague', ...(o.fill ? { entry: o.fill } : {}),
      groups: o.groups, groupSize: o.groupSize, games: o.games, sort: o.sort ?? DEFAULT_SORT,
      groupStage: {
        rounds: groupCalendar,
        // Stock labels the two places that go through on the stage (Swedish cup).
        settings: [['info_label_slot_adv_group', 1], ['info_label_slot_adv_group', 2]],
      },
      knockout: koDays.map((day, r) => cupRound(day, shape.ties[r]!, legsOf(r), 0)),
      recordPlaces: 2,
    };
  }

  // With fill rows the pot is as big as the groups; whether the rows fill it takes the database (the validator's `entry.empty`).
  const clubs = o.fill ? o.groups * o.groupSize : o.enter.reduce((n, e) => n + e.clubs, 0);
  if (clubs !== o.groups * o.groupSize) fail(`${o.groups} groups of ${o.groupSize} hold ${o.groups * o.groupSize} clubs, but ${clubs} enter`);
  // The pot's first places go one to each group in order; every later row of places is dealt out backwards.
  const seats = Array.from({ length: o.groups }, (_, g) =>
    Array.from({ length: o.groupSize }, (_, s): SlotSource => ({ stage: 0, group: 0, position: s === 0 ? g + 1 : (s + 1) * o.groups - g })));
  // All four stock originals allow the extra substitute in every knockout round.
  const extraSub: readonly [string, string] = ['rule_allowadditionalsub', 'on'];
  const round = (day: number, ties: number, legs: 1 | 2): GroupsRound => {
    const made = cupRound(day, ties, legs, 0);
    return { legs, rounds: made.schedule.stage!, settings: [extraSub], ...(made.objectives ? { objectives: made.objectives } : {}) };
  };
  const finalDay = koDays[koDays.length - 1]!;
  return groupsCup({
    assetId: o.assetId, through,
    entry: [{ type: 'setup', groups: [{ slots: clubs, fill: o.fill ?? o.enter.map((e) => ({ league: e.league })) }] }],
    seats, groupSize: o.groupSize, games: o.games,
    groupStage: { sort: o.sort ?? DEFAULT_SORT, rounds: groupCalendar },
    knockout: koDays.map((day, r) => round(day, shape.ties[r]!, legsOf(r))),
    // The World Cup plays for third place the day before its final, at 17:00.
    ...(shape.thirdPlace ? { thirdPlace: { rounds: [wholeRound(finalDay - 1, 1, 1700)], settings: [extraSub] } } : {}),
  });
}

/**
 * What a copy of a stock league phase carries besides the rows the template writes: the
 * switches and rules of its original, read off the files.
 *
 * A copy has every row its original has from the league stage on, and the original's rules
 * on the competition itself, but for three things. Money (`info_prize_money`), because it is
 * the real competition's. Dates, because the calendar is made here. And what says which
 * real competition it is: its nation, that it is a women's competition, the competitions it
 * waits for. What the copied rows do in the game is not known for all of them; they are
 * copied because the original has them (KNOCKOUT.md: copy, never make up).
 */
interface LeaguePhaseCopy {
  comp: readonly SettingRow[];
  /** How the original ranks the pot its table is seated from (`standings_sort` on the pot). */
  potSort: string;
  /** The tie-breakers of the table. */
  sort: readonly string[];
  /** Rows on the league stage. */
  league: readonly CustomSettingRow[];
  /** A day for the draw on the league stage and on every round but the final (`schedule_stage_draw_date`). */
  drawDates: boolean;
  /** The play-off, then the rounds after it. */
  rounds: readonly (Pick<LeaguePhaseRound, 'drawn' | 'pots'> & { settings: readonly CustomSettingRow[] })[];
}

const FAN_CARDS: CustomSettingRow = ['match_canusefancards', 'on'];
const EXTRA_SUB: CustomSettingRow = ['rule_allowadditionalsub', 'on'];
const UEFA_CUP_RULES: readonly SettingRow[] = [['schedule_checkconflict', 1], ['rule_numyellowstored', 3], ['rule_fixedmatchesdates', 'on']];
/** The tie-breakers all four stock league phases have, in their order. The three UEFA cups end theirs with the coefficient. */
const LEAGUE_PHASE_SORT: readonly string[] = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'GOALSAWAY', 'WINS'];

const LEAGUE_PHASE_COPIES: Readonly<Record<string, LeaguePhaseCopy>> = {
  // The Champions League: every round but the final comes out of a draw.
  'UEFA/C223': {
    comp: [['match_matchimportance', 90], ...UEFA_CUP_RULES],
    potSort: 'UEFACOEF', sort: [...LEAGUE_PHASE_SORT, 'UEFACOEF'], league: [FAN_CARDS], drawDates: true,
    rounds: [
      { drawn: true, settings: [FAN_CARDS, EXTRA_SUB, ['schedule_matchup_behavior', 'BASIC']] },
      { drawn: true, settings: [FAN_CARDS, EXTRA_SUB] },
      { drawn: true, settings: [FAN_CARDS, EXTRA_SUB] },
      { drawn: true, settings: [FAN_CARDS, EXTRA_SUB] },
      { settings: [FAN_CARDS, EXTRA_SUB] },
    ],
  },
  // The Conference League: the play-off is not marked as drawn, and the pots of the round of 16 are shuffled.
  'UEFA/C226': {
    comp: [['match_matchimportance', 80], ...UEFA_CUP_RULES],
    potSort: 'UEFACOEF', sort: [...LEAGUE_PHASE_SORT, 'UEFACOEF'], league: [FAN_CARDS], drawDates: true,
    rounds: [
      { settings: [EXTRA_SUB, ['schedule_matchup_behavior', 'BASIC']] },
      { drawn: true, pots: { name: 'FCE_Round_of_16_Draw', shuffled: true }, settings: [EXTRA_SUB] },
      { drawn: true, settings: [EXTRA_SUB] },
      { drawn: true, pots: { name: 'FCE_Semi-Finals_Draw' }, settings: [EXTRA_SUB] },
      { settings: [FAN_CARDS, ['match_matchimportance', 90], EXTRA_SUB] },
    ],
  },
  // The women's Champions League: nothing is marked as drawn. Its own round names (UWCL_Final...) read as the usual ones do.
  'UEFA/C227': {
    comp: [['match_matchimportance', 100]],
    potSort: 'TEAMRATING', sort: LEAGUE_PHASE_SORT, league: [], drawDates: false,
    rounds: [{ settings: [EXTRA_SUB] }, { settings: [EXTRA_SUB] }, { settings: [EXTRA_SUB] }, { settings: [EXTRA_SUB] }],
  },
};

/** The rankings stock has on the pot a league phase is seated from: the three UEFA cups, and the women's Champions League. */
export const LEAGUE_PHASE_POT_SORTS: readonly string[] = ['UEFACOEF', 'TEAMRATING'];

/** How the stock original of a size ranks the pot its table is seated from. */
export function leaguePhasePotSort(clubs: number, games: number): string {
  return LEAGUE_PHASE_COPIES[leaguePhaseShape(clubs, games).original]!.potSort;
}

export interface LeaguePhaseOptions {
  assetId: number;
  /** Clubs in the table and games each plays there: one of the sizes stock has (`LEAGUE_PHASE_SIZES`). */
  clubs: number;
  games: number;
  /** What fills the pot the table is seated from, in order (ENTRY.md). */
  fill: readonly FillSpec[];
  /** How that pot is ranked before its clubs take the table's places. Default: as the original of the size. */
  potSort?: string;
  season: SeasonWindow;
}

/**
 * A league phase and its knockout in one of stock's sizes, as a copy of the stock competition
 * of that size (KNOCKOUT.md; templates/leaguephase.ts).
 *
 * The clubs come out of one pot, ranked as the original ranks its own, and take the table's
 * places in that order. The calendar is the one of a group cup: the table's rounds a week
 * apart from the first Saturday of the window, the knockout rounds like a cup's in the rest.
 * Where the original names a day for a draw, a copy does too: the Friday before the table
 * starts, and the first Friday after the round before is over, which is where the three
 * UEFA cups have theirs.
 */
export function leaguePhaseFromOptions(o: LeaguePhaseOptions): CustomSpec {
  const shape = leaguePhaseShape(o.clubs, o.games);
  const copy = LEAGUE_PHASE_COPIES[shape.original]!;
  const potSort = o.potSort ?? copy.potSort;
  if (!LEAGUE_PHASE_POT_SORTS.includes(potSort)) fail(`potSort must be one of ${LEAGUE_PHASE_POT_SORTS.join(', ')}, got "${potSort}"`);
  const first = onOrAfter(o.season.firstDay, WEEKDAY.SAT);
  const tableDays = Array.from({ length: shape.games }, (_, r) => first + 7 * r);
  const lastTableDay = tableDays[tableDays.length - 1]!;
  const ties = [shape.playoff / 2, ...shape.ties];
  const koDays = cupDays(ties.length, { firstDay: lastTableDay + 14, lastDay: o.season.lastDay });
  const drawDay = (day: number): readonly CustomSettingRow[] => (copy.drawDates ? [['schedule_stage_draw_date', day]] : []);
  const rounds = ties.map((count, r): LeaguePhaseRound => {
    const isFinal = r === ties.length - 1;
    const made = cupRound(koDays[r]!, count, isFinal ? 1 : 2, 0);
    // The round before ends with its return game, eleven days after its first; the table with its last round.
    const before = r === 0 ? lastTableDay : koDays[r - 1]! + 11;
    // Stock has board objectives from the quarter-finals on, and none on the play-off or the round of 16.
    const objectives = r > 0 && count <= 4 ? made.objectives : undefined;
    const { settings, ...own } = copy.rounds[r]!;
    return {
      ...own, rounds: made.schedule.stage!,
      ...(objectives ? { objectives } : {}),
      settings: [...settings, ...(isFinal ? [] : drawDay(onOrAfter(before + 1, WEEKDAY.FRI)))],
    };
  });
  return leaguePhase({
    assetId: o.assetId,
    entry: [{ type: 'setup', groups: [{ slots: shape.clubs, fill: o.fill, settings: [['standings_sort', potSort]] }] }],
    seats: Array.from({ length: shape.clubs }, (_, i): SlotSource => ({ stage: 0, group: 0, position: i + 1 })),
    games: shape.games,
    league: {
      sort: copy.sort,
      rounds: tableDays.map((day) => wholeRound(day, shape.clubs / 2, SATURDAY_TIME)),
      objectives: [{ type: 'REACH_GROUPS', position: 0 }],
      settings: [...copy.league, ...drawDay(onOrBefore(first - 1, WEEKDAY.FRI))],
    },
    playoff: rounds[0]!, knockout: rounds.slice(1),
    settings: { comp: copy.comp },
  });
}

export interface CupPairOptions {
  /** Where the two cups are put in the tree: the path of their parent. The lower cup names the upper one by it. */
  parent: string;
  /** Each cup: its asset id, and what fills its pot of 32, in order (ENTRY.md). */
  upper: { assetId: number; fill: readonly FillSpec[] };
  lower: { assetId: number; fill: readonly FillSpec[] };
  season: SeasonWindow;
}

/** The tie-breakers of a group in both stock competitions of the pair. */
const CUP_PAIR_SORT: readonly string[] = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'GOALSAWAY', 'TEAMRATING'];
/** The rules both carry on the competition: no extra time over two legs, straight to penalties. */
const CUP_PAIR_RULES: readonly SettingRow[] = [
  ['match_matchimportance', 80], ['schedule_year_offset', 1],
  ['match_endruleko2leg1', 'END'], ['match_endruleko2leg2', 'AGG'], ['match_endruleko2leg2', 'PENS'],
];

/**
 * Two cups that hang together, as copies of the Copa Libertadores and the Copa Sudamericana
 * from their group stages on (KNOCKOUT.md; templates/cuppair.ts). The upper one is built
 * first: the lower one takes its third-placed clubs.
 *
 * As with a league phase, a copy has the rows of its original but for money, dates and what
 * says which real competition it is. Each cup's clubs come out of one pot of 32, dealt into
 * the groups as the Swedish cup deals its own. The calendar is the one of a group cup: the
 * six rounds of the groups a week apart from the first Saturday of the window, the knockout
 * rounds like a cup's in the rest, the lower cup's final a week before the upper one's (as in
 * stock). Where the originals name a day for a draw, the copies do too: for the groups the
 * second Wednesday before they start (stock: 13 days before), for a knockout round the first
 * Monday after the round before is over (stock: the first or the second).
 */
export function cupPairFromOptions(o: CupPairOptions): { upper: CustomSpec; lower: CustomSpec } {
  if (o.upper.assetId === o.lower.assetId) fail('the two cups need an asset id each');
  const { groups, groupSize, games } = CUP_PAIR;
  const first = onOrAfter(o.season.firstDay, WEEKDAY.SAT);
  const groupDays = Array.from({ length: leagueRounds(groupSize, games) }, (_, r) => first + 7 * r);
  const lastGroupDay = groupDays[groupDays.length - 1]!;
  const perRound = groups * (groupSize / 2);
  // The pot's first places go one to each group in order; every later row of places is dealt out backwards.
  const seats = Array.from({ length: groups }, (_, g) =>
    Array.from({ length: groupSize }, (_, place): SlotSource => ({ stage: 0, group: 0, position: place === 0 ? g + 1 : (place + 1) * groups - g })));
  const entry = (fill: readonly FillSpec[]): CustomStageSpec[] => [{ type: 'setup', groups: [{ slots: groups * groupSize, fill }] }];
  const groupStage = {
    sort: CUP_PAIR_SORT, rounds: groupDays.map((day) => wholeRound(day, perRound, SATURDAY_TIME)),
    settings: [['schedule_stage_draw_date', onOrBefore(first - 8, WEEKDAY.WED)]] as CustomSettingRow[],
  };
  const drawDay = (after: number): CustomSettingRow => ['schedule_stage_draw_date', onOrAfter(after + 1, WEEKDAY.MON)];
  /** The rounds of one cup: its ties, round by round, and what each carries besides its day and objectives. */
  const knockout = (ties: readonly number[], lastDay: number, rows: (r: number) => { settings: readonly CustomSettingRow[]; objectives: boolean; drawDate: boolean }): GroupsRound[] => {
    const days = cupDays(ties.length, { firstDay: lastGroupDay + 14, lastDay });
    return ties.map((count, r): GroupsRound => {
      const made = cupRound(days[r]!, count, r === ties.length - 1 ? 1 : 2, 0);
      const own = rows(r);
      const before = r === 0 ? lastGroupDay : days[r - 1]! + 11;
      return {
        rounds: made.schedule.stage!,
        ...(own.objectives && made.objectives ? { objectives: made.objectives } : {}),
        settings: [...own.settings, ...(own.drawDate ? [drawDay(before)] : [])],
      };
    });
  };
  const upperPath = o.parent === '' ? `C${o.upper.assetId}` : `${o.parent}/C${o.upper.assetId}`;
  const upper = upperCup({
    assetId: o.upper.assetId, entry: entry(o.upper.fill), seats, groupStage,
    // Round of 16, quarter-finals, semi-finals, final. The first carries the fan cards, the first and the last the extra substitute.
    knockout: knockout([8, 4, 2, 1], o.season.lastDay, (r) => ({
      settings: [...(r === 0 ? [FAN_CARDS] : []), ...(r === 0 || r === 3 ? [EXTRA_SUB] : [])], objectives: true, drawDate: r < 3,
    })),
    settings: { comp: CUP_PAIR_RULES },
  });
  const lower = lowerCup({
    assetId: o.lower.assetId, entry: entry(o.lower.fill), seats, groupStage, thirdsFrom: upperThirdsPot(upperPath, 1), dependsOn: [upperPath],
    // Play-off, round of 16, quarter-finals, semi-finals, final. Every round has the extra substitute; the play-off has no board objective.
    knockout: knockout([8, 8, 4, 2, 1], o.season.lastDay - 7, (r) => ({
      settings: r === 4 ? [FAN_CARDS, ['match_matchimportance', 100], EXTRA_SUB] : [EXTRA_SUB], objectives: r > 0, drawDate: r < 4,
    })),
    settings: { comp: CUP_PAIR_RULES },
  });
  return { upper, lower };
}

export interface SuperCupOptions {
  assetId: number;
  from: readonly { comp: string; places: number }[];
  /** The day it is played. Left out: the Sunday of the week before the first source competition starts. */
  day?: number;
}

/** A one-game super cup with the rules of the FA Community Shield: straight to penalties, six substitutes. */
export function superCupFromOptions(model: Model, o: SuperCupOptions): SuperCupSpec {
  let day = o.day;
  if (day === undefined) {
    let earliest = Infinity;
    for (const source of o.from) {
      const id = resolvePath(model, source.comp);
      const span = id === undefined ? null : fixtureSpan(model, id);
      if (span) earliest = Math.min(earliest, span.firstDay);
    }
    if (!Number.isFinite(earliest)) fail('super cup: none of its source competitions has fixtures, so there is no date to play before');
    day = onOrBefore(earliest - 1, WEEKDAY.SUN);
  }
  return {
    kind: 'superCup', assetId: o.assetId, from: o.from,
    schedule: { stage: [wholeRound(day, 1, 1700)] },
    objectives: ROUND_OBJECTIVES.FINAL!,
    settings: {
      comp: [['match_endruleko1leg', 'PENS'], ['match_celebrationlevel', 'LOW'], ['match_canusefancards', 'on']],
      stage: [['match_canusefancards', 'on'], ['rule_numsubsmatch', 6], ['rule_numsubmatchinterruptions', 6]],
    },
  };
}

// ---------------------------------------------------------------------------
// Apertura and Clausura
// ---------------------------------------------------------------------------

export type Half = 'APERTURA' | 'CLAUSURA';

/**
 * When the two tournaments of a year run, read off the stock ones: Liga MX for a summer
 * start (Apertura days 202 to 357, Clausura 377 to 511) and Argentina for a January start
 * (25 to 147, then 208 to 349).
 */
export const HALF_SEASON: Readonly<Record<'JUL' | 'JAN', Readonly<Record<Half, SeasonWindow>>>> = {
  JUL: { APERTURA: { firstDay: 202, lastDay: 357 }, CLAUSURA: { firstDay: 377, lastDay: 511 } },
  JAN: { APERTURA: { firstDay: 25, lastDay: 147 }, CLAUSURA: { firstDay: 208, lastDay: 349 } },
};

/** The tie-breakers all four stock Apertura and Clausura competitions use, in their order. */
export const HALF_SEASON_SORT: readonly string[] = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'H2HPOINTS', 'H2HGOALDIFF', 'H2HGOALSFOR'];

/**
 * Who plays for the title after the table:
 *  - `playIn`: Liga MX. 1st to 6th go to the quarter-finals; 7th v 8th and 9th v 10th play in,
 *    the winner of 7 v 8 is the seventh seed, its loser meets the winner of 9 v 10 for the eighth.
 *  - `top8`, `top4`, `top2`: the same bracket with every club straight from the table.
 */
export type HalfSeasonFinals = 'playIn' | 'top8' | 'top4' | 'top2';

/** Table places that go on, per format. */
export const HALF_SEASON_CLUBS: Readonly<Record<HalfSeasonFinals, number>> = { playIn: 10, top8: 8, top4: 4, top2: 2 };

export interface HalfSeasonOptions {
  assetId: number;
  half: Half;
  /** The league in the database both tournaments are played in (Liga MX: 341, not 84 or 85). */
  leagueId: number;
  teams: number;
  games: number;
  finals: HalfSeasonFinals;
  /** Quarter-finals, semi-finals and the final over two legs, as in Liga MX. The play-in is always one game. */
  twoLegged: boolean;
  sort?: readonly string[];
  /** When this tournament runs: see `HALF_SEASON`. */
  season: SeasonWindow;
  yearReal: number;
}

const THURSDAY_TIME = MIDWEEK_TIME;

/**
 * One of the two tournaments of an Apertura/Clausura year, copied from Liga MX (C85 and
 * C84): a league competition with `league_type`, one table, then the title rounds inside
 * the same competition. The Apertura also carries the league's own id as a second
 * `asset_id` row, as both stock Aperturas do.
 *
 * Dates: the title rounds are counted back from the last Sunday of the window, one game
 * every Sunday and Thursday (Liga MX's own final phase: Thursday and Sunday legs); the
 * table's rounds fill the Saturdays before them.
 */
export function halfSeasonFromOptions(o: HalfSeasonOptions): CustomSpec {
  const clubs = HALF_SEASON_CLUBS[o.finals];
  if (clubs === undefined) fail(`finals must be playIn, top8, top4 or top2, got ${JSON.stringify(o.finals)}`);
  if (o.half !== 'APERTURA' && o.half !== 'CLAUSURA') fail(`half must be APERTURA or CLAUSURA, got ${JSON.stringify(o.half)}`);
  if (!isInt(o.teams) || o.teams < clubs) fail(`${clubs} clubs play for the title, but the table has ${String(o.teams)}`);
  const word = o.half === 'APERTURA' ? 'Apertura' : 'Clausura';
  const legs: 1 | 2 = o.twoLegged ? 2 : 1;
  const table = (position: number): SlotSource => ({ stage: 0, group: 0, position });

  interface Draft { name: string; situation: string; legs: 1 | 2; ties: (readonly [SlotSource, SlotSource])[]; objectives?: readonly Objective[]; final?: boolean }
  const drafts: Draft[] = [];
  /** Stage index of a draft: the table is stage 0. */
  const winner = (draft: number, tie: number): SlotSource => ({ stage: draft + 1, group: tie, position: 1 });

  let seeds: SlotSource[] = Array.from({ length: Math.min(clubs, 8) }, (_, i) => table(i + 1));
  if (o.finals === 'playIn') {
    drafts.push({
      name: `FCE_${word}_Play-In`, situation: 'ROUNDX', legs: 1, ties: [[table(7), table(8)], [table(9), table(10)]],
      objectives: [{ type: 'REACH_PLAYOFFS', position: 0 }],
    });
    // The loser of 7 v 8 gets a second chance against the winner of 9 v 10.
    drafts.push({ name: `FCE_${word}_8th_Seed`, situation: 'ROUNDX', legs: 1, ties: [[{ stage: 1, group: 0, position: 2 }, winner(0, 1)]] });
    seeds = [...seeds.slice(0, 6), winner(0, 0), winner(1, 0)];
  }
  if (seeds.length === 8) {
    const s = (n: number): SlotSource => seeds[n - 1]!;
    drafts.push({ name: `FCE_${word}_Quarter_Finals`, situation: 'QUARTER', legs, ties: [[s(1), s(8)], [s(4), s(5)], [s(2), s(7)], [s(3), s(6)]], objectives: ROUND_OBJECTIVES.QUARTER! });
    const q = drafts.length - 1;
    seeds = [winner(q, 0), winner(q, 1), winner(q, 2), winner(q, 3)];
  } else if (seeds.length === 4) {
    // The same halves of the bracket: 1st and 4th on one side, 2nd and 3rd on the other.
    seeds = [seeds[0]!, seeds[3]!, seeds[1]!, seeds[2]!];
  }
  if (seeds.length === 4) {
    drafts.push({ name: `FCE_${word}_Semi_Finals`, situation: 'SEMI', legs, ties: [[seeds[0]!, seeds[1]!], [seeds[2]!, seeds[3]!]], objectives: ROUND_OBJECTIVES.SEMI! });
    const sf = drafts.length - 1;
    seeds = [winner(sf, 0), winner(sf, 1)];
  }
  drafts.push({ name: `FCE_${word}_Finals`, situation: 'FINAL', legs, ties: [[seeds[0]!, seeds[1]!]], objectives: ROUND_OBJECTIVES.FINAL!, final: true });

  // Dates, from the last game backwards: Sunday, the Thursday before, the Sunday before that...
  let day = onOrBefore(o.season.lastDay, WEEKDAY.SUN);
  const dates: number[][] = drafts.map(() => []);
  for (let d = drafts.length - 1; d >= 0; d--) {
    for (let leg = drafts[d]!.legs; leg >= 1; leg--) {
      dates[d]!.unshift(day);
      day -= day % 7 === WEEKDAY.SUN ? 3 : 4;
    }
  }
  const firstTitleDay = dates[0]![0]!;
  const perRound = Math.floor(o.teams / 2);
  const tableRounds = leagueDays(leagueRounds(o.teams, o.games), { firstDay: o.season.firstDay, lastDay: firstTitleDay - 5 })
    .map(({ day: d, time }) => wholeRound(d, perRound, time));

  const stages: CustomStageSpec[] = [{
    type: 'league', name: `FCE_${word}`, sort: o.sort ?? HALF_SEASON_SORT, yearReal: o.yearReal, rounds: tableRounds,
    groups: [{
      name: 'FCE_League_Stage', slots: o.teams, games: o.games, fill: [{ league: o.leagueId }],
      // Stock labels the places that go on, and gives the table no zones of its own.
      settings: Array.from({ length: clubs }, (_, i): SettingRow => ['info_label_slot_adv_group', i + 1]),
    }],
  }];
  drafts.forEach((draft, d) => {
    stages.push({
      type: 'knockout', name: draft.name, situation: draft.situation, legs: draft.legs,
      rounds: dates[d]!.map((when) => wholeRound(when, draft.ties.length, when % 7 === WEEKDAY.SUN ? SATURDAY_TIME : THURSDAY_TIME)),
      // Both stock finals allow the extra substitute.
      ...(draft.final ? { settings: [['rule_allowadditionalsub', 'on']] as const } : {}),
      groups: draft.ties.map((sides) => ({
        from: [sides[0], sides[1]],
        ...(draft.objectives ? { objectives: draft.objectives } : {}),
        ...(draft.final ? { zones: { champion: [1] } } : {}),
      })),
    });
  });

  return {
    kind: 'custom', assetId: o.assetId, compType: 'LEAGUE', leagueId: o.leagueId,
    // Only the champion is kept for next season, as in stock.
    record: { stage: stages.length - 1, group: 0, places: 1 },
    stages,
    settings: {
      comp: [
        ...(o.half === 'APERTURA' ? [['asset_id', o.leagueId] as const] : []),
        ['league_type', o.half],
        // Rows all four stock Apertura and Clausura competitions carry.
        ['schedule_internationaldependency', 'NONE'], ['rule_numyellowstored', 3],
      ],
    },
  };
}

export interface PreseasonOptions {
  code: number;
  refLeagues: readonly number[];
  inviteDay: number;
  women?: boolean;
  seasonStartMonth?: string;
}

/** The stock pre-season shape: 8 clubs, 3 games each, played 7, 11 and 15 days after the invitations. */
export function preseasonFromOptions(o: PreseasonOptions): PreseasonSpec {
  const spec: { -readonly [K in keyof PreseasonSpec]: PreseasonSpec[K] } = {
    kind: 'preseason', code: o.code, refLeagues: o.refLeagues, inviteDay: o.inviteDay, teams: 8, limitedGames: 3,
    sort: ['POINTS', 'H2HPOINTS', 'H2HGOALDIFF', 'H2HGOALSFOR', 'GOALDIFF', 'GOALSFOR', 'WINS'],
    rounds: [7, 11, 15].map((after) => wholeRound(o.inviteDay + after, 4, 1600)),
  };
  if (o.women) spec.women = true;
  if (o.seasonStartMonth !== undefined) spec.seasonStartMonth = o.seasonStartMonth;
  return spec;
}
