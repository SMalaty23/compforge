/**
 * One format, played many times over (KNOCKOUT.md §7, Samer's paper: "run 200 seeded seasons
 * of the format and report how often a same-group rematch or an empty slot happens").
 *
 * A run is the dry run's own season (season.ts) with one competition in it, and the
 * competitions its clubs come out of. So it is as approximate as the dry run is, and it
 * reports what the dry run reports: nothing here reads the files a second way.
 *
 * What is Claude's: that only the one competition is played (a whole season 200 times would
 * take minutes), that a competition which is not due in the first year is played in the first
 * year it is, and that every run starts from the files as they are, not from the run before.
 * Also Claude's: before such a later year, the competitions whose final tables it reads are
 * played in the years they are due (a tournament's qualifiers), so that its pots have clubs.
 */
import type { Db } from '../db.ts';
import { entriesOf, entryTable } from '../entry.ts';
import { compOf, indexes, type Model } from '../model.ts';
import { LEVEL } from '../schema.ts';
import { fmt, plural, toInt } from '../util.ts';
import { notAppliedIn, playSeason } from './season.ts';
import { firstYear, playedIn, teamGroups } from './structure.ts';
import type { SeasonStart, SimCode, SimSeason } from './types.ts';
import { readRatings, stockStart } from './world.ts';

/** How many times a format is played unless told otherwise (the paper's number). */
export const FORMAT_RUNS = 200;

/** What the dry run reports when a place stays empty or a round never gets its clubs. */
const EMPTY: readonly SimCode[] = ['slot.empty', 'adv.nobody', 'unfinished'];

export interface FormatCheck {
  /** Runs that were made, with seeds `seed`, `seed + 1`... One, when the competition was left out. */
  runs: number;
  seed: number;
  /** The year the runs are of: the first one the competition is played in. */
  year: number;
  /** True when that is the first season of the files: a run is then the first season of the dry run with its seed. */
  firstSeason: boolean;
  /** Runs in which the competition was played to the end. */
  played: number;
  /** Why it was left out, as a message template (`renderText`), when a rule of the game is not known. Null when it was played. */
  leftOut: string | null;
  /** Runs in which two clubs of one group met again in the first knockout round, and how many ties that was over all runs. */
  rematchRuns: number;
  rematches: number;
  /** Runs in which a place stayed empty or the competition could not be finished. */
  emptyRuns: number;
  /** Runs in which a draw that has to keep the clubs of one group apart could not. */
  drawRuns: number;
  /** Runs in which the dry run found anything else to fix or to look at in the competition (a problem or a warning). */
  otherRuns: number;
  /**
   * The first run of each kind, by seed. For a competition that is played in the first year it
   * is the first season of the dry run with that seed, so the Bracket screen can show it. Null
   * when there was none.
   */
  firstRematch: number | null;
  firstEmpty: number | null;
  /** What the first run with a problem or a warning said, as message templates: three at most. */
  examples: string[];
  /** Settings of the competition that may decide who meets whom and that the dry run does not apply: the game may pair differently. */
  notApplied: string[];
}

/** What a run of one format starts from. It is worked out once and is the same for every seed. */
export interface FormatSetup {
  comp: number;
  /** The competition, and every competition its clubs come out of (a play-off's league). */
  only: ReadonlySet<number>;
  /** The competitions whose final tables those read: played in the years before, when there are any. */
  earlier: ReadonlySet<number>;
  ratings: ReadonlyMap<number, number>;
  start: SeasonStart;
  /** The first season the competition is played in, counted from 0, and its year. */
  index: number;
  year: number;
}

/** What the runs of one competition start from. Null when the object is not a competition. */
export function formatSetup(model: Model, db: Db, compId: number): FormatSetup | null {
  const comp = model.nodes.get(compId);
  const base = firstYear(model);
  if (!comp || (comp.level !== LEVEL.COMP && comp.level !== LEVEL.SPECIAL)) return null;

  // The competition, and every competition its clubs come out of (a play-off's league).
  const idx = indexes(model);
  const only = new Set<number>([compId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const id of [...only]) {
      for (const group of teamGroups(model, id)) {
        for (const row of idx.advTo.get(group.id) ?? []) {
          const from = compOf(model, toInt(row[0]));
          if (from && !only.has(from.id)) {
            only.add(from.id);
            grew = true;
          }
        }
      }
    }
  }

  // The competitions whose final tables those read at the start of a season, and theirs: the
  // qualifiers of a tournament. They are played in the years before, when there are any.
  const earlier = new Set<number>();
  for (let grew = true; grew;) {
    grew = false;
    for (const id of [...only, ...earlier]) {
      for (const entry of entriesOf(model, id)) {
        const source = entryTable(entry.rule);
        if (source !== null && model.nodes.has(source) && !only.has(source) && !earlier.has(source)) {
          earlier.add(source);
          grew = true;
        }
      }
    }
  }

  const index = Math.max(0, playedIn(model, comp, base).next - base);
  return { comp: compId, only, earlier, ratings: readRatings(db), start: stockStart(model, db), index, year: base + index };
}

/**
 * One run of a format: the season its competition is first played in, with this seed. Before
 * a later year, the competitions whose final tables it reads are played in the years they are
 * due, so that its pots have clubs.
 */
export function formatRun(model: Model, setup: FormatSetup, seed: number): SimSeason {
  let from = setup.start;
  if (setup.earlier.size > 0) for (let before = 0; before < setup.index; before++) from = playSeason(model, setup.ratings, from, before, seed, setup.earlier).end;
  return playSeason(model, setup.ratings, from, setup.index, seed, setup.only);
}

/** Play one competition `runs` times, each with another seed, and count what the dry run finds in it. */
export function checkFormat(model: Model, db: Db, compId: number, options: { runs?: number; seed?: number } = {}): FormatCheck {
  const runs = Math.max(1, Math.floor(options.runs ?? FORMAT_RUNS));
  const seed = Math.floor(options.seed ?? 1);
  const out: FormatCheck = {
    runs, seed, year: firstYear(model), firstSeason: true, played: 0, leftOut: null, rematchRuns: 0, rematches: 0, emptyRuns: 0, drawRuns: 0, otherRuns: 0,
    firstRematch: null, firstEmpty: null, examples: [], notApplied: [],
  };
  const setup = formatSetup(model, db, compId);
  if (!setup) return { ...out, runs: 0, leftOut: 'There is no such competition.' };
  out.notApplied = notAppliedIn(model, compId);
  out.year = setup.year;
  out.firstSeason = setup.index === 0;
  for (let k = 0; k < runs; k++) {
    const season = formatRun(model, setup, seed + k);
    const mine = season.comps.get(compId);
    const findings = season.findings.filter((f) => f.comp === compId);
    if (mine?.status !== 'played' && mine?.status !== 'unfinished') {
      // A rule of the game is not known: every run would say the same.
      return { ...out, runs: k + 1, leftOut: mine?.reason ?? 'It was not played.' };
    }
    if (mine.status === 'played') out.played++;
    const rematches = findings.filter((f) => f.code === 'rematch').length;
    if (rematches > 0) {
      out.rematchRuns++;
      out.rematches += rematches;
      out.firstRematch ??= seed + k;
    }
    if (mine.status === 'unfinished' || findings.some((f) => EMPTY.includes(f.code))) {
      out.emptyRuns++;
      out.firstEmpty ??= seed + k;
    }
    if (findings.some((f) => f.code === 'draw.same-group')) out.drawRuns++;
    const toFix = findings.filter((f) => f.sev !== 'info');
    if (toFix.some((f) => !EMPTY.includes(f.code) && f.code !== 'draw.same-group')) out.otherRuns++;
    if (out.examples.length === 0) out.examples = toFix.slice(0, 3).map((f) => f.msg);
  }
  return out;
}

const listed = (items: readonly string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * The check in sentences, for the command line and the Builder. They are message templates:
 * `renderText` puts the names in. What the paper asks for comes first: the rematches, then
 * the empty places. A "run" is named by its seed.
 */
export function describeFormatCheck(check: FormatCheck): string[] {
  if (check.leftOut !== null) return [`The dry run cannot play it, so nothing was counted. ${check.leftOut}`];
  const { runs, seed } = check;
  const season = `${check.year}/${String((check.year + 1) % 100).padStart(2, '0')}`;
  /** "114 of the 200 runs (57%)", "all 200 runs". */
  const of = (n: number): string => {
    if (n === runs) return runs === 1 ? 'the one run' : `all ${fmt(runs)} runs`;
    return `${fmt(n)} of the ${fmt(runs)} runs (${Math.min(99, Math.max(1, Math.round((100 * n) / runs)))}%)`;
  };
  const lines = [
    runs === 1
      ? `Played once as the season ${season} (seed ${seed}).`
      : `Played ${fmt(runs)} times as the season ${season}, each time with other draws and results (seeds ${seed} to ${seed + runs - 1}).`,
    check.rematchRuns === 0
      ? 'Two clubs of one group never met again straight after the groups.'
      : `Two clubs of one group met again straight after the groups in ${of(check.rematchRuns)}: ${plural(check.rematches, 'tie')} in all. The first is the run with seed ${check.firstRematch}.`,
    check.emptyRuns === 0
      ? 'No place stayed empty, and it was played to the end every time.'
      : `A place stayed empty, or it could not be played to the end, in ${of(check.emptyRuns)}. The first is the run with seed ${check.firstEmpty}.`,
  ];
  if (check.drawRuns > 0) lines.push(`A draw that has to keep the clubs of one group apart could not, in ${of(check.drawRuns)}.`);
  if (check.otherRuns > 0) lines.push(`The dry run found something else to fix in ${of(check.otherRuns)}.`);
  if (check.examples.length > 0) lines.push(`The first such run said: ${check.examples.join(' ')}`);
  if (check.notApplied.length > 0) {
    lines.push(`It carries ${listed(check.notApplied)}, which the dry run does not apply: in the game, who meets whom there may differ, and these counts with it.`);
  }
  return lines;
}

/** True when a run found something to fix or to look at: an empty place, a draw that failed, or anything else that is not a note. */
export function formatCheckFound(check: FormatCheck): boolean {
  return check.emptyRuns > 0 || check.drawRuns > 0 || check.otherRuns > 0;
}
