/**
 * One season, played from the files (CLAUDE.md §8).
 *
 * The order of things is the one the files describe:
 *  1. the season-start tasks seat clubs in groups (CLAUDE.md §4.5; seating.ts);
 *  2. a group that has all its clubs is played: a pot hands its clubs on, a table plays its
 *     round robin, a tie its one or two games;
 *  3. advancement.txt moves clubs on by the place they finished in, or by a draw (§4.4);
 *  4. the season-end tasks write the final tables, and the promotion and relegation places
 *     move clubs between leagues.
 *
 * The simulator never makes up a rule of the game. Where a rule is not known (CLAUDE.md §12)
 * the competition that needs it is left unplayed and the season says why. A competition is
 * played whole or not at all.
 */
import { compOf, indexes, nodePath, setting, slotCount, type CompNode, type Model } from '../model.ts';
import { TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { roundRobin, roundRobinRounds } from './fixtures.ts';
import { playExtraTime, playGame, playShootout } from './match.ts';
import { createRng, type Rng } from './random.ts';
import { seatSeasonStart } from './seating.ts';
import { emptyStanding, rankTable, type Result, type Standing } from './standings.ts';
import {
  calendarOf, carryOf, competitions, firstYear, inheritedAll, isInvited, isShuffled, keptApart, playedIn, potSort,
  slotPlaces, stageOfGroup, tableRulesOf, tieLegs, type CalendarRow, type GroupKind,
} from './structure.ts';
import type {
  SeasonStart, SimCode, SimComp, SimFinding, SimGroup, SimMatch, SimMove, SimSeason, SimSeverity, SimWhy,
} from './types.ts';

/** A group while the season is being played. */
interface Run {
  node: CompNode;
  comp: CompNode;
  stage: CompNode | null;
  kind: GroupKind;
  seats: (number | null)[];
  /** The day each seat's club was known. Null: from the start of the season. */
  known: (number | null)[];
  /** The table or tie each seat's club last played in, through any pots. Null: it came by a start task. */
  from: (number | null)[];
  /** Seats (counted from 0) that advancement.txt sends a club into. */
  advanced: ReadonlySet<number>;
  /** Why the group is not played, as a message template. Null when it is. */
  blocked: string | null;
  /** The same as a word. */
  why: SimWhy | null;
  /** The reason is the group's own, not that it waits for something else. */
  ownReason: boolean;
  /** The reason is a mistake in the data, not a rule that is not known. */
  broken: boolean;
  done: boolean;
  order: number[];
  table: Standing[] | null;
  start: Standing[] | null;
  matches: SimMatch[];
  firstDay: number | null;
  lastDay: number | null;
  seatedDay: number | null;
}

/** Settings that may decide who goes where and that the simulator does not apply. */
const NOT_APPLIED: readonly string[] = [
  'advance_standingsrank', 'standings_checkrank', 'advance_lsp_force_stage_logic',
  'advance_2026_wc_third_place_setup', 'advance_does_not_adv_further',
];

/** The settings a competition carries, anywhere in it, that may decide who goes where and that the simulator does not apply. */
export function notAppliedIn(model: Model, compId: number): string[] {
  const idx = indexes(model);
  const carried = new Set<string>();
  const walk = (id: number, depth: number): void => {
    for (const row of idx.settings.get(id) ?? []) if (NOT_APPLIED.includes(row[1] ?? '')) carried.add(row[1]!);
    if (depth < 16) for (const child of model.nodes.get(id)?.children ?? []) walk(child, depth + 1);
  };
  walk(compId, 0);
  return [...carried];
}

const INVITED = 'The game itself picks who plays here (a pre-season tournament or friendlies). Nothing in compdata fills it.';

const listed = (items: readonly string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** [3, 4, 5, 9] -> "3 to 5 and 9". */
function ranges(values: readonly number[]): string {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    // A run of three or more is written as a span; one or two are named one by one.
    if (j - i >= 2) parts.push(`${sorted[i]} to ${sorted[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(sorted[k]));
    i = j;
  }
  return listed(parts);
}

const later = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

/**
 * How a table's fixtures are made: every pair meets `num_games` times, or everyone plays
 * `num_limited_games` games (the UEFA league phase, the pre-season tournaments). Null when
 * the group says neither (the tables of MLS, Argentina and the A-League): how those fixture
 * lists are made is not known, and Samer's word on it is to leave those tables out.
 */
function tablePlan(model: Model, group: CompNode): { meetings: number; rounds?: number } | null {
  const clubs = slotCount(model, group.id);
  const limited = toInt(setting(model, group.id, 'num_limited_games'));
  if (!Number.isNaN(limited)) {
    // With an odd number of clubs one sits out every round, so "k games each" is not k rounds.
    if (limited < 1 || clubs % 2 !== 0) return null;
    return { meetings: Math.ceil(limited / (clubs - 1)), rounds: limited };
  }
  const games = toInt(setting(model, group.id, 'num_games'));
  return Number.isNaN(games) || games < 1 ? null : { meetings: games };
}

/**
 * Play one season. `only` plays some competitions and leaves every other one out, as if it
 * were not due: for looking at one format many times over (format.ts).
 */
export function playSeason(
  model: Model, ratings: ReadonlyMap<number, number>, start: SeasonStart, index: number, seed: number, only?: ReadonlySet<number>,
): SimSeason {
  const idx = indexes(model);
  const year = firstYear(model) + index;
  const findings: SimFinding[] = [];
  const find = (sev: SimSeverity, code: SimCode, comp: number | null, id: number | null, msg: string): void => {
    findings.push({ sev, code, season: index, comp, id, msg });
  };
  const rating = (team: number): number | null => ratings.get(team) ?? null;
  const rngFor = (purpose: string, id: number): Rng => createRng(seed, index, purpose, nodePath(model, id));
  const obj = (id: number): string => `{obj:${id}}`;
  const club = (team: number): string => `{team:${team}}`;

  // ---------------------------------------------------------------------------
  // 1. the competitions of this year
  // ---------------------------------------------------------------------------
  const comps = new Map<number, SimComp>();
  const due = new Map<number, CompNode>();
  for (const comp of competitions(model)) {
    const asked = only === undefined || only.has(comp.id);
    const played = playedIn(model, comp, year);
    const isDue = asked && played.due;
    comps.set(comp.id, {
      id: comp.id, status: isDue ? 'played' : 'not-due', why: isDue ? null : 'not-due',
      reason: isDue ? null : asked ? `It is next played in ${played.next}.` : 'It is not part of this run.', champion: null,
    });
    if (isDue) due.set(comp.id, comp);
  }

  // ---------------------------------------------------------------------------
  // 2. season-start tasks: who is where when the season begins (seating.ts)
  // ---------------------------------------------------------------------------
  const seating = seatSeasonStart(model, start, (comp) => due.has(comp.id));
  const runs = new Map<number, Run>();
  const runList: Run[] = [];
  for (const group of seating.groups.values()) {
    const node = model.nodes.get(group.id)!;
    const run: Run = {
      node, comp: due.get(group.comp)!, stage: stageOfGroup(model, node.id), kind: group.kind,
      seats: group.seats.map((seat) => seat?.team ?? null), known: group.seats.map(() => null), from: group.seats.map(() => null),
      advanced: group.advanced, blocked: null, why: null, ownReason: false, broken: false, done: false,
      order: [], table: null, start: null, matches: [], firstDay: null, lastDay: null, seatedDay: null,
    };
    runs.set(node.id, run);
    runList.push(run);
  }

  /** Competitions that already have a group that cannot be played, with the first such group. */
  const stopped = new Map<number, Run>();
  const block = (run: Run, why: SimWhy, text: string, own = true): void => {
    if (run.blocked !== null) return;
    run.blocked = text;
    run.why = why;
    run.ownReason = own;
    run.broken = why === 'broken';
    if (own && !stopped.has(run.comp.id)) stopped.set(run.comp.id, run);
  };
  // A task whose rule is not known stopped its competition: it is not played, and the season says why.
  for (const groupId of seating.stopped.values()) {
    const reason = seating.groups.get(groupId)!.blocked!;
    block(runs.get(groupId)!, reason.why, reason.text);
  }
  for (const f of seating.findings) find(f.sev, f.code, f.comp, f.id, f.msg);

  // ---------------------------------------------------------------------------
  // 3. what cannot be played, and why
  // ---------------------------------------------------------------------------
  for (const run of runList) {
    if (run.blocked !== null || stopped.has(run.comp.id)) continue;
    const here = obj(run.node.id);
    if (isInvited(model, run.comp) || run.kind === 'friendly') {
      block(run, 'invited', INVITED);
      continue;
    }
    if (run.kind === 'unknown') {
      block(run, 'no-reading', `The simulator has no reading for ${here}: it is in no setup, league or knockout stage, or it is a knockout group that does not hold two clubs.`);
      continue;
    }
    if (run.kind === 'table' && tablePlan(model, run.node) === null) {
      block(run, 'fixtures', `How the fixtures of ${here} are made is not known: it has no num_games, or it plays a set number of games with an odd number of clubs.`);
      continue;
    }
    // Every place needs exactly one source: a club from a start task, or one advancement row.
    const sources = new Map<number, number>();
    for (const row of idx.advTo.get(run.node.id) ?? []) sources.set(toInt(row[3]) - 1, (sources.get(toInt(row[3]) - 1) ?? 0) + 1);
    const empty: number[] = [];
    const twice: number[] = [];
    run.seats.forEach((team, i) => {
      const count = (sources.get(i) ?? 0) + (team !== null ? 1 : 0);
      if (count === 0) empty.push(i + 1);
      if (count > 1) twice.push(i + 1);
    });
    if (twice.length > 0) {
      find('error', 'slot.twice', run.comp.id, run.node.id,
        `${twice.length === 1 ? `Place ${twice[0]}` : `Places ${ranges(twice)}`} of ${here} ${twice.length === 1 ? 'is' : 'are'} filled twice: by a start task and by advancement, or by two advancement rows.`);
    }
    if (empty.length > 0) {
      const what = `Nothing fills ${empty.length === 1 ? `place ${empty[0]}` : `places ${ranges(empty)}`} of ${here}.`;
      find('error', 'slot.empty', run.comp.id, run.node.id, what);
      block(run, 'broken', what);
      continue;
    }
    for (const row of idx.advTo.get(run.node.id) ?? []) {
      const from = toInt(row[0]);
      if (runs.has(from)) continue;
      block(run, 'waits', `It waits for clubs from ${obj(compOf(model, from)?.id ?? from)}, which is not played this season.`, false);
      break;
    }
  }

  // A competition is played whole or not at all, and whatever waits for it waits too.
  for (let changed = true; changed;) {
    changed = false;
    // The reason a competition gives is the first one that was found, in the order of its tasks.
    const cause = new Map<number, Run>(stopped);
    for (const run of runList) {
      if (run.blocked !== null && !cause.has(run.comp.id)) cause.set(run.comp.id, run);
    }
    for (const run of runList) {
      if (run.blocked !== null) continue;
      const own = cause.get(run.comp.id);
      if (own) {
        run.blocked = own.blocked;
        run.why = own.why;
        run.broken = own.broken;
        changed = true;
        continue;
      }
      for (const row of idx.advTo.get(run.node.id) ?? []) {
        const from = runs.get(toInt(row[0]));
        if (!from || from.blocked === null) continue;
        run.blocked = `It waits for clubs from ${obj(from.comp.id)}, which is not played.`;
        run.why = 'waits';
        changed = true;
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. play
  // ---------------------------------------------------------------------------
  /** Games already put on each line of the calendar: `<owner>:<round>:<line>`. */
  const used = new Map<string, number>();
  /** Every club's games by day, to keep a club off a day it already plays on and to report clashes. */
  const diary = new Map<number, Map<number, SimMatch[]>>();
  /** Final records of every table, by stage, for a later stage that starts from them. */
  const stageRecords = new Map<number, Map<number, Standing>>();
  const fullRounds = new Map<number, Set<number>>();

  const playsOn = (team: number, day: number): boolean => (diary.get(team)?.get(day)?.length ?? 0) > 0;
  const book = (lines: readonly CalendarRow[] | undefined, home: number, away: number): { day: number | null; time: number | null } => {
    if (!lines || lines.length === 0) return { day: null, time: null };
    const key = (line: CalendarRow): string => `${line.owner}:${line.round}:${line.index}`;
    const clear = (line: CalendarRow): boolean => !playsOn(home, line.day) && !playsOn(away, line.day);
    const open = lines.filter((line) => (used.get(key(line)) ?? 0) < line.max);
    let pick = open.find(clear) ?? open[0];
    if (!pick) {
      // More games than the round's lines take: the last line takes the rest, and the season says so.
      pick = lines[lines.length - 1]!;
      const set = fullRounds.get(pick.owner) ?? new Set<number>();
      set.add(pick.round);
      fullRounds.set(pick.owner, set);
    }
    used.set(key(pick), (used.get(key(pick)) ?? 0) + 1);
    return { day: pick.day, time: pick.time };
  };
  const record = (run: Run, match: SimMatch): void => {
    run.matches.push(match);
    if (match.day === null) return;
    run.firstDay = run.firstDay === null ? match.day : Math.min(run.firstDay, match.day);
    run.lastDay = later(run.lastDay, match.day);
    // A club that meets itself is one club in a group twice, which is reported as that: it is one game.
    for (const team of new Set([match.home, match.away])) {
      const days = diary.get(team) ?? new Map<number, SimMatch[]>();
      days.set(match.day, [...(days.get(match.day) ?? []), match]);
      diary.set(team, days);
    }
  };

  /** What the clubs of a group bring from an earlier stage (a split league, a pot of best third-placed clubs). */
  const broughtAlong = (run: Run, teams: readonly number[]): Map<number, Standing> | undefined => {
    const carry = carryOf(model, run.node);
    const records = carry ? stageRecords.get(carry.stage) : undefined;
    if (!carry || !records) return undefined;
    const out = new Map<number, Standing>();
    for (const team of teams) {
      const before = records.get(team);
      if (!before) continue;
      const kept = before.points * carry.percent / 100;
      const points = carry.percent === 100 ? before.points : carry.rounding === 'UP' ? Math.ceil(kept) : Math.floor(kept);
      out.set(team, carry.whole ? { ...before, points } : { ...emptyStanding(team), points });
    }
    return out;
  };

  const playPot = (run: Run, teams: readonly number[]): void => {
    const brought = broughtAlong(run, teams);
    const sort = potSort(model, run.node);
    if (brought) {
      // Ranked by what they did in the earlier stage: the best third-placed clubs of a group stage.
      const by = sort.length > 0 ? sort : inheritedAll(model, run.node.id, 'standings_sort');
      run.order = rankTable(teams, [], tableRulesOf(model, run.node.id, rating, by), brought).map((s) => s.team);
    } else if (sort.length > 0) {
      run.order = rankTable(teams, [], tableRulesOf(model, run.node.id, rating, sort)).map((s) => s.team);
    } else if (isShuffled(model, run.node)) {
      run.order = rngFor('draw', run.node.id).shuffle(teams);
    } else {
      run.order = [...teams];
    }
  };

  const playTable = (run: Run, teams: readonly number[]): void => {
    const plan = tablePlan(model, run.node)!;
    const here = obj(run.node.id);
    const rng = rngFor('games', run.node.id);
    // Who sits where in the fixture list is drawn, so the list does not follow the table order.
    const seated = rng.shuffle(teams);
    const pairings = roundRobin(teams.length, plan.meetings, plan.rounds);
    const calendar = calendarOf(model, run.node);
    const rounds = plan.rounds ?? roundRobinRounds(teams.length, plan.meetings);
    if (calendar.length === 0) {
      find('error', 'calendar.missing', run.comp.id, run.node.id, `${here} has ${pairings.length} games to play and no line in schedule.txt.`);
    } else if (calendar.length < rounds) {
      find('error', 'calendar.short', run.comp.id, run.node.id,
        `${here} needs ${rounds} rounds (${teams.length} clubs${plan.rounds === undefined ? `, every pair ${plan.meetings === 1 ? 'once' : `${plan.meetings} times`}` : `, ${plan.rounds} games each`}) and its calendar has ${calendar.length}.`);
    }
    const results: Result[] = [];
    for (const pairing of pairings) {
      const home = seated[pairing.home]!;
      const away = seated[pairing.away]!;
      const goals = playGame(rng, rating(home), rating(away));
      const when = book(calendar[pairing.round], home, away);
      record(run, { comp: run.comp.id, stage: run.stage?.id ?? null, group: run.node.id, round: pairing.round + 1, leg: null, ...when, home, away, goals });
      results.push({ home, away, homeGoals: goals[0], awayGoals: goals[1] });
    }
    const brought = broughtAlong(run, teams);
    run.start = brought ? teams.flatMap((team) => brought.get(team) ?? []) : null;
    run.table = rankTable(teams, results, tableRulesOf(model, run.node.id, rating), brought);
    run.order = run.table.map((s) => s.team);
    if (run.stage) {
      const records = stageRecords.get(run.stage.id) ?? new Map<number, Standing>();
      for (const row of run.table) records.set(row.team, row);
      stageRecords.set(run.stage.id, records);
    }
  };

  const playTie = (run: Run, teams: readonly number[]): void => {
    const [first, second] = teams as [number, number];
    const legs = tieLegs(model, run.node);
    const here = obj(run.node.id);
    const rng = rngFor('games', run.node.id);
    const calendar = calendarOf(model, run.node);
    if (calendar.length === 0) {
      find('error', 'calendar.missing', run.comp.id, run.node.id, `${here} has ${legs === 1 ? 'a game' : 'two games'} to play and no line in schedule.txt.`);
    } else if (calendar.length < legs) {
      find('error', 'calendar.short', run.comp.id, run.node.id, `${here} is played over two games and its calendar has one round.`);
    }
    // One game: slot 1 is at home. Two games: slot 2 is at home first and slot 1 in the return
    // (both CONFIRMED, Samer; CLAUDE.md §4.4). "First" is taken as round 1 of schedule.txt, which
    // stock sometimes puts on the later day; that part is the simulator's reading (SIM_NOTES).
    // Samer was asked on 2 Dec 2026 and is not sure (CLAUDE.md §12 item 22).
    const game = (leg: 1 | 2): SimMatch => {
      const home = legs === 2 && leg === 1 ? second : first;
      const away = home === first ? second : first;
      const match: SimMatch = {
        comp: run.comp.id, stage: run.stage?.id ?? null, group: run.node.id, round: leg, leg: legs === 2 ? leg : null,
        ...book(calendar[leg - 1], home, away), home, away, goals: playGame(rng, rating(home), rating(away)),
      };
      record(run, match);
      return match;
    };
    const one = game(1);
    const two = legs === 2 ? game(2) : null;
    /** The goals of the club in slot 1 (or of the one in slot 2) in a game, whichever of them was at home. */
    const goalsOf = (match: SimMatch, slot1: boolean): number => ((match.home === first) === slot1 ? match.goals[0] : match.goals[1]);
    let goalsFirst = goalsOf(one, true) + (two ? goalsOf(two, true) : 0);
    let goalsSecond = goalsOf(one, false) + (two ? goalsOf(two, false) : 0);
    // A level tie is decided in the game that is played last. That is not always round 2: stock
    // has ties whose round 1 is on the later day (the UEFA knockout play-off, C223/S14/G4).
    const last = two === null || (one.day !== null && two.day !== null && one.day > two.day) ? one : two;
    if (goalsFirst === goalsSecond) {
      // Level: extra time when the end rules list it, then penalties. No away-goals rule is applied.
      const rules = inheritedAll(model, run.node.id, legs === 1 ? 'match_endruleko1leg' : 'match_endruleko2leg2');
      if (rules.includes('ET')) {
        last.extra = playExtraTime(rng, rating(last.home), rating(last.away));
        goalsFirst += last.home === first ? last.extra[0] : last.extra[1];
        goalsSecond += last.home === first ? last.extra[1] : last.extra[0];
      }
      if (goalsFirst === goalsSecond) {
        last.pens = playShootout(rng);
        goalsFirst += last.home === first ? last.pens[0] : last.pens[1];
        goalsSecond += last.home === first ? last.pens[1] : last.pens[0];
      }
    }
    run.order = goalsFirst > goalsSecond ? [first, second] : [second, first];
  };

  const complete = (run: Run): void => {
    const teams = run.seats as number[];
    const doubled = [...new Set(teams.filter((team, i) => teams.indexOf(team) !== i))];
    if (doubled.length > 0) {
      find('error', 'club.twice', run.comp.id, run.node.id,
        `${listed(doubled.map(club))} ${doubled.length === 1 ? 'is' : 'are'} in ${obj(run.node.id)} twice.`);
    }
    run.seatedDay = run.known.reduce<number | null>(later, null);
    // Two clubs that come straight from one group of a group stage: the first knockout round is
    // their group game again. Stock's EURO can do that, so it is a note (KNOCKOUT.md).
    const [one, two] = run.from;
    const shared = run.kind === 'tie' && one !== null && one === two ? runs.get(one!) : undefined;
    if (shared && isGroupStage(shared)) {
      find('info', 'rematch', run.comp.id, run.node.id,
        `${club(teams[0]!)} and ${club(teams[1]!)} were both in ${obj(shared.node.id)} and meet again straight after the groups, in ${obj(run.node.id)}. Stock's EURO can do the same (KNOCKOUT.md).`);
    }
    if (run.kind === 'pot') playPot(run, teams);
    else if (run.kind === 'table') playTable(run, teams);
    else playTie(run, teams);
    run.done = true;
    if (run.firstDay !== null && run.seatedDay !== null && run.firstDay <= run.seatedDay) {
      find('warn', 'calendar.order', run.comp.id, run.node.id,
        `${obj(run.node.id)} starts on {day:${run.firstDay}}, but who plays in it is only known after {day:${run.seatedDay}}.`);
    }
  };

  /** A table of a group stage: a stage of `GROUP` games with two or more tables. A league's one table is not one. */
  const isGroupStage = (run: Run): boolean => {
    if (run.kind !== 'table' || !run.stage || !(idx.settings.get(run.stage.id) ?? []).some((row) => row[1] === 'match_matchsituation' && row[2] === 'GROUP')) return false;
    return runList.filter((r) => r.stage === run.stage && r.kind === 'table').length >= 2;
  };

  /** Send the clubs of a finished group on, as advancement.txt says. */
  const deliver = (run: Run): void => {
    const out = idx.advFrom.get(run.node.id) ?? [];
    if (out.length === 0) return;
    /** Every row with where it goes; null for a row that names nothing. */
    const rows = out.map((row) => {
      const place = toInt(row[1]);
      const to = runs.get(toInt(row[2]));
      const slot = toInt(row[3]);
      return Number.isNaN(place) || !to || !(slot >= 1 && slot <= to.seats.length) ? null : { place, to, slot };
    });
    // Position 0 draws a club at random (CONFIRMED, CLAUDE.md §4.4). A club that leaves by its
    // place is not in the draw.
    const byPlace = new Set(out.map((r) => toInt(r[1])).filter((p) => p >= 1));
    const pool = run.order.filter((_, i) => !byPlace.has(i + 1));
    const rng = rngFor('draw-out', run.node.id);
    let drawn = rng.shuffle(pool);

    // A round can rule out two clubs of one group (advance_maxteamsgroup 1 with the stage it
    // names; KNOCKOUT.md). Then the draw is made again until no tie has two: every draw that
    // keeps them apart is as likely as any other. How the game itself makes it is not known.
    const draws = rows.filter((r): r is NonNullable<typeof r> => r !== null && r.place === 0);
    const apart = new Map<number, number | null>();
    for (const d of draws) if (!apart.has(d.to.node.id)) apart.set(d.to.node.id, d.to.kind === 'tie' ? keptApart(model, d.to.node) : null);
    if ([...apart.values()].some((stage) => stage !== null)) {
      const groupOf = new Map<number, Map<number, number>>();
      const groupIn = (stage: number, team: number): number | undefined => {
        let groups = groupOf.get(stage);
        if (!groups) {
          groups = new Map();
          for (const r of runList) if (r.stage?.id === stage && r.kind === 'table') for (const t of r.seats) if (t !== null) groups.set(t, r.node.id);
          groupOf.set(stage, groups);
        }
        return groups.get(team);
      };
      /** The ties that would hold two clubs of one group with the clubs drawn in this order. */
      const together = (order: readonly number[]): number[] => {
        const seated = new Map<number, (number | null)[]>();
        draws.forEach((d, k) => {
          const team = order[k];
          if (team === undefined) return;
          const seats = seated.get(d.to.node.id) ?? [...d.to.seats];
          if (seats[d.slot - 1] === null) seats[d.slot - 1] = team;
          seated.set(d.to.node.id, seats);
        });
        const out: number[] = [];
        for (const [tie, seats] of seated) {
          const stage = apart.get(tie) ?? null;
          if (stage === null) continue;
          const groups = seats.flatMap((team) => (team === null ? [] : [groupIn(stage, team)])).filter((g): g is number => g !== undefined);
          if (new Set(groups).size < groups.length) out.push(tie);
        }
        return out;
      };
      let left = together(drawn);
      for (let attempt = 0; attempt < 500 && left.length > 0; attempt++) {
        const again = rng.shuffle(pool);
        const now = together(again);
        if (now.length < left.length) [drawn, left] = [again, now];
      }
      if (left.length > 0) {
        find('warn', 'draw.same-group', run.comp.id, left[0]!,
          `The draw out of ${obj(run.node.id)} has to keep the clubs of one group apart (advance_maxteamsgroup), and no draw does: ${left.length === 1 ? `${obj(left[0]!)} has` : `${left.length} ties have`} two clubs of one group.`);
      }
    }

    /** Where a club that leaves this group last played: here, or where it came from when this is a pot. */
    const lastPlayed = (team: number): number | null => (run.kind === 'pot' ? run.from[run.seats.indexOf(team)] ?? null : run.node.id);
    let next = 0;
    const when = later(run.lastDay, run.seatedDay);
    const missing: number[] = [];
    for (const row of rows) {
      if (row === null) continue;
      const { place, to, slot } = row;
      const team = place === 0 ? drawn[next++] : run.order[place - 1];
      if (team === undefined) {
        missing.push(place);
        continue;
      }
      if (to.seats[slot - 1] !== null) continue; // filled twice: already reported
      to.seats[slot - 1] = team;
      to.known[slot - 1] = when;
      to.from[slot - 1] = lastPlayed(team);
    }
    const places = missing.filter((p) => p > 0);
    const drawnOut = missing.length - places.length;
    if (places.length > 0) {
      find('error', 'adv.nobody', run.comp.id, run.node.id,
        `Advancement takes ${places.length === 1 ? `place ${places[0]}` : `places ${ranges(places)}`} of ${obj(run.node.id)}, which holds ${run.order.length} ${run.order.length === 1 ? 'club' : 'clubs'}.`);
    }
    if (drawnOut > 0) {
      find('error', 'adv.nobody', run.comp.id, run.node.id,
        `Advancement draws ${drawnOut} more ${drawnOut === 1 ? 'club' : 'clubs'} out of ${obj(run.node.id)} than are left in it.`);
    }
  };

  for (let progress = true; progress;) {
    progress = false;
    for (const run of runList) {
      if (run.done || run.blocked !== null || run.seats.includes(null)) continue;
      complete(run);
      deliver(run);
      progress = true;
    }
  }

  // ---------------------------------------------------------------------------
  // 5. how every competition ended
  // ---------------------------------------------------------------------------
  const byComp = new Map<number, Run[]>();
  for (const run of runList) byComp.set(run.comp.id, [...(byComp.get(run.comp.id) ?? []), run]);
  for (const [compId, list] of byComp) {
    const comp = comps.get(compId)!;
    const blocked = stopped.get(compId) ?? list.find((r) => r.blocked !== null);
    if (blocked) {
      comp.status = blocked.broken ? 'unfinished' : 'not-run';
      comp.why = blocked.why;
      comp.reason = blocked.blocked;
      if (!blocked.broken) find('info', 'not-run', compId, compId, `${obj(compId)} was not played. ${blocked.blocked}`);
      continue;
    }
    const stuck = list.filter((r) => !r.done);
    if (stuck.length > 0) {
      const first = stuck[0]!;
      const empty = first.seats.flatMap((team, i) => (team === null ? [i + 1] : []));
      comp.status = 'unfinished';
      comp.why = 'broken';
      comp.reason = `${obj(first.node.id)} never got all its clubs: ${empty.length === 1 ? `place ${empty[0]} stayed` : `places ${ranges(empty)} stayed`} empty.`;
      find('error', 'unfinished', compId, first.node.id, `${obj(compId)} could not be played to the end. ${comp.reason}`);
      continue;
    }
    for (const run of list) {
      const place = slotPlaces(model, run.node, 'info_slot_champ')[0];
      const team = place === undefined ? undefined : run.order[place - 1];
      if (team !== undefined && run.kind !== 'pot') comp.champion = team;
    }
    const carried = notAppliedIn(model, compId);
    if (carried.length > 0) {
      find('info', 'rule.ignored', compId, compId,
        `${obj(compId)} carries ${listed(carried)}, which the simulator does not apply. Who meets whom there may differ from the game.`);
    }
  }
  const played = (run: Run): boolean => comps.get(run.comp.id)?.status === 'played';

  for (const [owner, roundsFull] of fullRounds) {
    find('warn', 'calendar.full', compOf(model, owner)?.id ?? null, owner,
      `${obj(owner)}: ${roundsFull.size === 1 ? `round ${[...roundsFull][0]} has` : `rounds ${ranges([...roundsFull])} have`} more games than its lines in schedule.txt take.`);
  }

  // One club, two games on one day.
  const clashes = new Map<string, { day: number; a: number; b: number; teams: number[] }>();
  for (const [team, days] of diary) {
    for (const [day, games] of days) {
      if (games.length < 2) continue;
      const [a, b] = [games[0]!.comp, games[1]!.comp].sort((x, y) => x - y) as [number, number];
      const key = `${day}:${a}:${b}`;
      const clash = clashes.get(key) ?? { day, a, b, teams: [] };
      clash.teams.push(team);
      clashes.set(key, clash);
    }
  }
  for (const clash of [...clashes.values()].sort((x, y) => x.day - y.day || x.a - y.a || x.b - y.b)) {
    clash.teams.sort((x, y) => x - y);
    const names = clash.teams.slice(0, 4).map(club);
    const who = clash.teams.length > 4 ? `${names.join(', ')} and ${clash.teams.length - 4} more` : listed(names);
    // A note, not a warning (Samer): stock has such days itself, and the game copes (CLAUDE.md §4.6).
    find('info', 'clash', clash.a, clash.a,
      `${who} ${clash.teams.length === 1 ? 'has' : 'have'} two games on {day:${clash.day}}: ${clash.a === clash.b ? `both in ${obj(clash.a)}` : `one in ${obj(clash.a)} and one in ${obj(clash.b)}`}.`);
  }

  // ---------------------------------------------------------------------------
  // 6. season-end tasks, promotion and relegation: what next season starts from
  // ---------------------------------------------------------------------------
  const tables = new Map<number, (number | null)[]>([...start.tables].map(([comp, table]) => [comp, [...table]]));
  const leagues = new Map<number, number[]>([...start.leagues].map(([league, clubs]) => [league, [...clubs]]));
  for (const row of model.rows.tasks) {
    if (row[TASK_COL.when] !== 'end') continue;
    const compId = toInt(row[TASK_COL.comp]);
    if (comps.get(compId)?.status !== 'played') continue;
    const action = row[TASK_COL.action];
    if (action === 'UpdateTable') {
      // Place `p2` of group `p1` goes into slot `p3` of the competition's final table (CLAUDE.md §4.5).
      const team = runs.get(toInt(row[TASK_COL.p1]))?.order[toInt(row[TASK_COL.p2]) - 1];
      const slot = toInt(row[TASK_COL.p3]);
      if (team === undefined || !(slot >= 1)) continue;
      const table = tables.get(compId) ?? [];
      while (table.length < slot) table.push(null);
      table[slot - 1] = team;
      tables.set(compId, table);
    } else if (action === 'UpdateLeagueStats' || action === 'UpdateMultiGroupLeagueStats') {
      // The league's table order becomes the final order of the stage's groups, one group after the other.
      const league = toInt(row[TASK_COL.p1]);
      const stageId = toInt(row[TASK_COL.target]);
      const current = leagues.get(league);
      if (!current) continue;
      const final = runList.filter((r) => r.stage?.id === stageId && r.kind === 'table' && r.done).flatMap((r) => r.order).filter((t) => current.includes(t));
      const ranked = [...new Set(final)];
      leagues.set(league, [...ranked, ...current.filter((t) => !ranked.includes(t))]);
    }
  }

  // A club in an `info_slot_promo` place goes to its competition's `info_league_promo` league,
  // one in an `info_slot_releg` place to `info_league_releg` (CONFIRMED, Samer; CLAUDE.md §8).
  // 0 means there is no league below.
  const leagueOf = new Map<number, number>();
  for (const [league, clubs] of leagues) for (const team of clubs) leagueOf.set(team, league);
  const moves: SimMove[] = [];
  const moved = new Set<number>();
  for (const run of runList) {
    if (!run.done || run.kind === 'pot' || !played(run)) continue;
    for (const [key, target, kind] of [
      ['info_slot_promo', 'info_league_promo', 'promoted'],
      ['info_slot_releg', 'info_league_releg', 'relegated'],
    ] as const) {
      const to = toInt(setting(model, run.comp.id, target));
      if (Number.isNaN(to) || to === 0 || !leagues.has(to)) continue;
      for (const position of slotPlaces(model, run.node, key)) {
        const team = run.order[position - 1];
        const from = team === undefined ? undefined : leagueOf.get(team);
        if (team === undefined || from === undefined || from === to || moved.has(team)) continue;
        moved.add(team);
        moves.push({ team, from, to, kind, group: run.node.id, position });
      }
    }
  }
  for (const league of new Set(moves.flatMap((m) => [m.from, m.to]))) {
    const before = leagues.get(league) ?? [];
    const leaving = new Set(moves.filter((m) => m.from === league).map((m) => m.team));
    const down = moves.filter((m) => m.to === league && m.kind === 'relegated').map((m) => m.team);
    const up = moves.filter((m) => m.to === league && m.kind === 'promoted').map((m) => m.team);
    // Clubs that come down go to the top of the list, clubs that come up to the bottom.
    leagues.set(league, [...down, ...before.filter((t) => !leaving.has(t)), ...up]);
  }
  for (const league of [...new Set(moves.flatMap((m) => [m.from, m.to]))].sort((a, b) => a - b)) {
    const before = start.leagues.get(league)?.length ?? 0;
    const after = leagues.get(league)?.length ?? 0;
    if (before === after) continue;
    const count = (to: boolean, kind: SimMove['kind']): number => moves.filter((m) => (to ? m.to : m.from) === league && m.kind === kind).length;
    const parts = [
      count(true, 'promoted') > 0 && `${count(true, 'promoted')} come up`,
      count(true, 'relegated') > 0 && `${count(true, 'relegated')} come down`,
      count(false, 'promoted') > 0 && `${count(false, 'promoted')} go up`,
      count(false, 'relegated') > 0 && `${count(false, 'relegated')} go down`,
    ].filter((p): p is string => typeof p === 'string');
    // A competition that moves clubs in or out of this league and was not played leaves the count
    // half done: then this is a warning, and it says why.
    const unplayed = competitions(model).filter((comp) => {
      const status = comps.get(comp.id)?.status;
      if (status === 'played' || status === 'not-due') return false;
      return ['info_league_promo', 'info_league_releg'].some((key) => toInt(setting(model, comp.id, key)) === league)
        || (idx.tasks.get(comp.id) ?? []).some((row) => row[TASK_COL.action] === 'FillFromLeague' && toInt(row[TASK_COL.p1]) === league
          && setting(model, comp.id, 'comp_type') === 'LEAGUE');
    });
    find(unplayed.length > 0 ? 'warn' : 'error', 'tier.unbalanced', null, null,
      `{league:${league}} has ${before} clubs this season and would have ${after} next season: ${listed(parts)}.${
        unplayed.length > 0 ? ` ${listed(unplayed.map((c) => obj(c.id)))} ${unplayed.length === 1 ? 'was' : 'were'} not played, so this may be only half of what happens.` : ''}`);
  }

  const groups = new Map<number, SimGroup>();
  for (const run of runList) {
    groups.set(run.node.id, {
      id: run.node.id, comp: run.comp.id, kind: run.kind, seats: run.seats, order: run.order, table: run.table, start: run.start,
      firstDay: run.firstDay, lastDay: run.lastDay, seatedDay: run.seatedDay,
    });
  }
  const matches = runList.flatMap((r) => r.matches)
    .map((match, i) => ({ match, i }))
    .sort((a, b) => (a.match.day ?? Infinity) - (b.match.day ?? Infinity) || (a.match.time ?? 0) - (b.match.time ?? 0) || a.i - b.i)
    .map((m) => m.match);

  return { index, year, start, end: { leagues, tables, ...(start.nations ? { nations: start.nations } : {}) }, comps, groups, matches, moves, findings };
}
