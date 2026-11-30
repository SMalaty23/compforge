/**
 * The season simulator (CLAUDE.md §8): a dry run of every competition, one season after the
 * other, before anything is taken into the game.
 *
 * It is approximate and it is not FC's engine. Its job is to catch what the validator cannot
 * see from the rows alone: a competition that cannot be played to the end, a place nobody
 * comes to, a league that does not keep its size, a club with two games on one day, a round
 * that is played before its clubs are known. It plays two seasons by default, because a
 * second season starts from what the first one left.
 */
import type { Db } from '../db.ts';
import { nodeLabel, type Model } from '../model.ts';
import { playSeason } from './season.ts';
import type { SimFinding, SimOptions, SimSeason, Simulation, StandIns } from './types.ts';
import { readRatings, stockStart } from './world.ts';

export * from './types.ts';
export { createRng, type Rng } from './random.ts';
export { roundRobin, roundRobinRounds, type Pairing } from './fixtures.ts';
export { DEFAULT_RATING, expectedGoals } from './match.ts';
export { emptyStanding, rankTable, type Result, type Standing, type TableRules } from './standings.ts';
export { calendarOf, carryOf, groupKind, playedIn, tableRulesOf, type CalendarRow, type GroupKind } from './structure.ts';
export { roundsOn, tableOn } from './replay.ts';
export { readLeagues, readRatings, readTables, stockStart } from './world.ts';

/** No stand-in is used unless it is asked for. */
export const NO_STAND_INS: Readonly<Required<StandIns>> = { potOrder: false, nextInTable: false };

/**
 * How the simulator reads the files, where that is its own reading and not a confirmed fact.
 * The app shows this list next to every run, so nobody takes a dry run for the game itself.
 */
export const SIM_NOTES: readonly string[] = [
  'Results are random numbers, tilted by each club\'s overallrating in teams.txt and by a small edge for the home side. This is not FC\'s match engine.',
  'A fixture list is a plain round robin. The number of rounds and games is right; which pair meets in which round is not the game\'s.',
  'A game goes on the first line of its round in schedule.txt that still has room, and on another line of the round when one of the two clubs already plays that day.',
  'A club in an info_slot_promo place moves to the league in its competition\'s info_league_promo, one in an info_slot_releg place to info_league_releg.',
  'A setting an object does not carry is taken from what it sits in, up to the root: points for a win, tie-breakers, extra time and penalties.',
  'advance_standingskeep is read as "the whole record comes along", advance_pointskeep as "the points come along".',
  'schedule_year_start and schedule_year_offset are read as the first year a competition is played and the years between two editions.',
  'In a two-leg tie the club in slot 1 is at home first. The files do not settle that (open question 14). Level ties go to extra time when the end rules list it, then to penalties; no away-goals rule is applied.',
  'Draws are plain random: limits on clubs from one country are not applied.',
];

/** Play `seasons` seasons from the files, each from what the one before left. The model and the database are only read. */
export function simulate(model: Model, db: Db, options: SimOptions = {}): Simulation {
  const seed = options.seed ?? 1;
  const standIns = { ...NO_STAND_INS, ...options.standIns };
  const ratings = readRatings(db);
  const seasons: SimSeason[] = [];
  let start = stockStart(model, db);
  for (let index = 0; index < Math.max(1, options.seasons ?? 2); index++) {
    const season = playSeason(model, ratings, start, index, seed, standIns);
    seasons.push(season);
    start = season.end;
  }
  return { seed, standIns, seasons };
}

/** Every finding of every season, the first season first. */
export function simFindings(sim: Simulation): SimFinding[] {
  return sim.seasons.flatMap((s) => s.findings);
}

/** What the names in a message are replaced with. */
export interface SimNames {
  team(id: number): string;
  /** A competition, stage or group, by compobj id. */
  object(id: number): string;
  league(id: number): string;
  /** A day of schedule.txt (CLAUDE.md §4.6). */
  day(day: number): string;
}

/** Put names into a message template: `{team:241}`, `{obj:820}`, `{league:13}`, `{day:236}`. */
export function renderText(template: string, names: SimNames): string {
  return template.replace(/\{(team|obj|league|day):(-?\d+)\}/g, (_, kind: string, number: string) => {
    const id = Number(number);
    return kind === 'team' ? names.team(id) : kind === 'obj' ? names.object(id) : kind === 'league' ? names.league(id) : names.day(id);
  });
}

/** Names as the files have them: ids and short names. For the tests, and wherever there is no database. */
export function plainNames(model: Model): SimNames {
  return {
    team: (id) => `team ${id}`,
    object: (id) => nodeLabel(model, id),
    league: (id) => `league ${id}`,
    day: (day) => `day ${day}`,
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The weekday of a schedule day: `day % 7`, with 0 a Sunday (CONFIRMED from data, CLAUDE.md §4.6). */
export function weekdayOf(day: number): string {
  return WEEKDAYS[((day % 7) + 7) % 7]!;
}

/**
 * Names for the command line: clubs and leagues as the database calls them (the language
 * strings first, then the `teamname` and `leaguename` columns), objects by their short names,
 * days with their weekday.
 */
export function dbNames(model: Model, db: Db): SimNames {
  const column = (table: string, key: string, value: string): Map<number, string> => {
    const out = new Map<number, string>();
    const t = db.tables.get(table);
    if (!t) return out;
    const keyAt = t.header.indexOf(key);
    const valueAt = t.header.indexOf(value);
    if (keyAt === -1 || valueAt === -1) return out;
    for (const row of t.rows) out.set(Number(row[keyAt]), (row[valueAt] ?? '').trim());
    return out;
  };
  const teams = column('teams', 'teamid', 'teamname');
  const leagues = column('leagues', 'leagueid', 'leaguename');
  const plain = plainNames(model);
  return {
    team: (id) => db.strings?.get(`TeamName_${id}`)?.trim() || teams.get(id) || plain.team(id),
    object: plain.object,
    league: (id) => db.strings?.get(`LeagueName_${id}`)?.trim() || leagues.get(id) || plain.league(id),
    day: (day) => `day ${day} (a ${weekdayOf(day)})`,
  };
}
