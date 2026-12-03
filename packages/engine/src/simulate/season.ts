/**
 * One season, played from the files (CLAUDE.md §8).
 *
 * The order of things is the one the files describe:
 *  1. the season-start tasks seat clubs in groups (CLAUDE.md §4.5);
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
import { compOf, indexes, nodePath, setting, settingsAll, slotCount, type CompNode, type Model, type Row } from '../model.ts';
import { TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { roundRobin, roundRobinRounds } from './fixtures.ts';
import { playExtraTime, playGame, playShootout } from './match.ts';
import { createRng, type Rng } from './random.ts';
import { emptyStanding, rankTable, type Result, type Standing } from './standings.ts';
import {
  calendarOf, carryOf, competitions, firstYear, groupKind, inheritedAll, isInvited, isShuffled, playedIn,
  slotPlaces, stageOfGroup, tableRulesOf, teamGroups, tieLegs, type CalendarRow, type GroupKind,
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
  /** Seats (counted from 0) that advancement.txt sends a club into. */
  advanced: Set<number>;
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
  'advance_standingsrank', 'standings_checkrank', 'advance_teamcompdependency', 'advance_lsp_force_stage_logic',
  'advance_2026_wc_third_place_setup', 'advance_does_not_adv_further',
];

const WHY = {
  coefficient: 'Its clubs come by country coefficient rank, and no file says which rank a country holds (open question 5).',
  special: 'It takes special teams by nation (FillFromSpecialTeamsWithNation), and which teams those are is not known.',
  maxFromCountry: 'It takes clubs with FillFromLeagueMaxFromCountry, and what the numbers of that task mean is not known.',
  posBackup: 'It takes a club with FillFromCompTablePosBackupSameLeague, and what that task does is not known (open question 6).',
  invited: 'The game itself picks who plays here (a pre-season tournament or friendlies). Nothing in compdata fills it.',
} as const;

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

/** `standings_sort` of a pot: its own rows, else those of its setup stage. A competition's list is for its tables. */
function potSort(model: Model, pot: CompNode): string[] {
  const own = settingsAll(model, pot.id, 'standings_sort');
  if (own.length > 0) return own;
  const stage = stageOfGroup(model, pot.id);
  return stage ? settingsAll(model, stage.id, 'standings_sort') : [];
}

export function playSeason(
  model: Model, ratings: ReadonlyMap<number, number>, start: SeasonStart, index: number, seed: number,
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
  // 1. the competitions of this year, and their groups
  // ---------------------------------------------------------------------------
  const comps = new Map<number, SimComp>();
  const runs = new Map<number, Run>();
  const runList: Run[] = [];
  for (const comp of competitions(model)) {
    const { due, next } = playedIn(model, comp, year);
    comps.set(comp.id, { id: comp.id, status: due ? 'played' : 'not-due', why: due ? null : 'not-due', reason: due ? null : `It is next played in ${next}.`, champion: null });
    if (!due) continue;
    for (const node of teamGroups(model, comp.id)) {
      const slots = slotCount(model, node.id);
      const run: Run = {
        node, comp, stage: stageOfGroup(model, node.id), kind: groupKind(model, node),
        seats: Array.from({ length: slots }, () => null), known: Array.from({ length: slots }, () => null),
        advanced: new Set(), blocked: null, why: null, ownReason: false, broken: false, done: false,
        order: [], table: null, start: null, matches: [], firstDay: null, lastDay: null, seatedDay: null,
      };
      runs.set(node.id, run);
      runList.push(run);
    }
  }
  for (const row of model.rows.advancement) {
    const slot = toInt(row[3]);
    if (slot >= 1) runs.get(toInt(row[2]))?.advanced.add(slot - 1);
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
  /** Seats that are still empty and that advancement does not fill, in order. */
  const freeSeats = (run: Run): number[] => run.seats.flatMap((team, i) => (team === null && !run.advanced.has(i) ? [i] : []));
  /** The clubs every competition holds once its start tasks have run. */
  const seated = new Map<number, Set<number>>();
  const seatAtStart = (run: Run, seat: number, team: number): void => {
    run.seats[seat] = team;
    const set = seated.get(run.comp.id) ?? new Set<number>();
    set.add(team);
    seated.set(run.comp.id, set);
  };

  // ---------------------------------------------------------------------------
  // 2. season-start tasks: who is where when the season begins
  // ---------------------------------------------------------------------------
  /** Places of a competition's table that a fill of a group has already read: group -> `<comp>:<place>`. */
  const readPlaces = new Map<number, Set<string>>();
  /** The groups of each competition that fill from each table: `<comp>:<source>` -> group ids. */
  const tableReaders = new Map<string, Set<number>>();
  for (const row of model.rows.tasks) {
    const action = row[TASK_COL.action];
    if (row[TASK_COL.when] !== 'start' || (action !== 'FillFromCompTable' && action !== 'FillFromCompTableBackupLeague')) continue;
    const key = `${row[TASK_COL.comp]}:${row[TASK_COL.p1]}`;
    const set = tableReaders.get(key) ?? new Set<number>();
    set.add(toInt(row[TASK_COL.target]));
    tableReaders.set(key, set);
  }

  const fillFromLeague = (run: Run, row: Row, inOrder: boolean): void => {
    const league = toInt(row[TASK_COL.p1]);
    const here = obj(run.node.id);
    if (!inOrder && (row[TASK_COL.p2] ?? '0') !== '0') {
      // Stock uses a second number only for the two MLS conferences (CLAUDE.md §4.5).
      block(run, 'conference', `Which clubs of {league:${league}} go into ${here} is not known: FillFromLeague has a second number here, ${row[TASK_COL.p2]} (open question 7).`);
      return;
    }
    // A club that is already in the competition does not come a second time (CONFIRMED from data:
    // the Copa del Rey seats four clubs from last season's tables first, then fills a pot of 18
    // from the league of 20 and from the 22 of the league below, and a pot of 20 from that league
    // again. 16 + 2 and 20: the numbers only fit when every club comes once).
    const inComp = seated.get(run.comp.id) ?? new Set<number>();
    const clubs = (start.leagues.get(league) ?? []).filter((team) => !inComp.has(team));
    const free = freeSeats(run);
    const tooMany = clubs.length > free.length;
    // The clubs go in by the league's table order, the top club in the first free place, and a
    // pot with fewer places than the league has clubs takes the top of the table (CONFIRMED,
    // Samer, for FillFromLeague; FillFromLeagueInOrder says it in its name). The table is the one
    // that stands when the season starts (CONFIRMED, Samer, 2 Dec 2026): `start.leagues`, see
    // readLeagues. A league's own table is another matter: there every club must have a place.
    if (tooMany && run.kind === 'table') {
      find('error', 'fill.overflow', run.comp.id, run.node.id,
        `{league:${league}} has ${clubs.length} clubs and ${here} has room for ${free.length}: ${clubs.slice(free.length).map(club).join(', ')} ${clubs.length - free.length === 1 ? 'has' : 'have'} no place.`);
    }
    free.forEach((seat, i) => {
      const team = clubs[i];
      if (team !== undefined) seatAtStart(run, seat, team);
    });
  };

  /**
   * The clubs of a league, best-placed first, for a backup league: "LaLiga's next club" (Samer)
   * is the next one of last season's final table. That table is the one of the league's own
   * competition (the one whose `asset_id` is the league's id) as far as it records places; the
   * clubs it does not record follow in the league's table order as the season starts.
   */
  const bestPlaced = (league: number): number[] => {
    const now = start.leagues.get(league) ?? [];
    const own = competitions(model).find((c) => setting(model, c.id, 'comp_type') === 'LEAGUE' && toInt(setting(model, c.id, 'asset_id')) === league);
    const final = (own ? start.tables.get(own.id) ?? [] : []).filter((t): t is number => t !== null && now.includes(t));
    return [...new Set([...final, ...now])];
  };

  /** The table each club of a group came from at the start of the season: group -> club -> competition. */
  const cameFrom = new Map<number, Map<number, number>>();
  /** The backup league a fill of a group named next to a table: group -> competition -> league. */
  const backupOf = new Map<number, Map<number, number>>();

  const fillFromTable = (run: Run, row: Row, backup: boolean): void => {
    const source = toInt(row[TASK_COL.p1]);
    const count = toInt(row[backup ? TASK_COL.p3 : TASK_COL.p2]);
    const backupLeague = backup ? toInt(row[TASK_COL.p2]) : NaN;
    const here = obj(run.node.id);
    if (!model.nodes.has(source) || Number.isNaN(count) || count < 1) return; // the validator reports a bad row
    if ((tableReaders.get(`${run.comp.id}:${source}`)?.size ?? 0) > 1) {
      // Stock: four EURO pots of 6 each ask the qualifiers for 6.
      block(run, 'shared-table', `Several groups of {obj:${run.comp.id}} each take clubs from the final table of ${obj(source)}. Whether each takes the next ones is not known (open question 6).`);
      return;
    }
    const table = start.tables.get(source) ?? [];
    const read = readPlaces.get(run.node.id) ?? new Set<string>();
    readPlaces.set(run.node.id, read);
    const from = cameFrom.get(run.node.id) ?? new Map<number, number>();
    cameFrom.set(run.node.id, from);
    const backups = backupOf.get(run.node.id) ?? new Map<number, number>();
    backupOf.set(run.node.id, backups);
    if (backup && !Number.isNaN(backupLeague)) backups.set(source, backupLeague);

    // First the clubs the table names that are not in yet, in the table's order.
    const twice: number[] = [];
    for (let place = 1; place <= count; place++) {
      // A second fill from the same table adds only the places the first did not take (CLAUDE.md §4.5).
      const key = `${source}:${place}`;
      if (read.has(key)) continue;
      read.add(key);
      const team = table[place - 1] ?? null;
      if (team === null) {
        block(run, 'empty-table', `Last season's table of ${obj(source)} has no club in place ${place}, so nobody is there to come into ${here}.`);
        return;
      }
      if (run.seats.includes(team)) {
        twice.push(team);
        continue;
      }
      const seat = freeSeats(run)[0];
      if (seat === undefined) return;
      seatAtStart(run, seat, team);
      from.set(team, source);
    }

    // Then a club for every place whose own club was in already: a double winner. Stock does this
    // itself (CLAUDE.md §4.5). CONFIRMED (Samer): the cup's runner-up takes the place; and when the
    // cup has nobody left to give, the best-placed club of the backup league its fill names.
    // That club takes the next free place, after the clubs this fill named once (CONFIRMED, Samer,
    // 2 Dec 2026: with Barcelona winning the Copa and LaLiga, Barcelona meet Atlético, LaLiga's
    // third, and Real Madrid, its second, meet the Copa's runner-up).
    const isCup = (comp: number | undefined): comp is number => comp !== undefined && setting(model, comp, 'comp_type') === 'CUP';
    for (const team of twice) {
      const seat = freeSeats(run)[0];
      if (seat === undefined) return;
      const cups = [...new Set([from.get(team), source])].filter(isCup);
      const cup = cups.length === 1 ? cups[0]! : undefined;
      if (cup === undefined) {
        block(run, 'double-winner', `${club(team)} would come into ${here} twice. The cup's runner-up takes such a place, and of the tables that name the club ${cups.length === 0 ? 'none is' : 'more than one is'} a cup's, so who comes in is not known (open question 6).`);
        return;
      }
      let instead = (start.tables.get(cup) ?? []).find((t): t is number => t !== null && !run.seats.includes(t));
      let how = `the next club in last season's table of ${obj(cup)}`;
      if (instead === undefined) {
        const league = backups.get(cup);
        instead = league === undefined ? undefined : bestPlaced(league).find((t) => !run.seats.includes(t));
        if (instead === undefined) {
          block(run, 'double-winner', `${club(team)} would come into ${here} twice, and ${obj(cup)} has nobody left to give${league === undefined ? ', and its fill names no backup league' : `, and neither has {league:${league}}`} (open question 6).`);
          return;
        }
        how = `the best-placed club of {league:${league}} that was not in, because ${obj(cup)} had nobody left to give`;
      }
      seatAtStart(run, seat, instead);
      from.set(instead, cup);
      find('info', 'fallback', run.comp.id, run.node.id, `${here}: ${club(team)} were named twice, so the place went to ${club(instead)}, ${how}.`);
    }
  };

  for (const row of model.rows.tasks) {
    const action = row[TASK_COL.action] ?? '';
    if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
    const run = runs.get(toInt(row[TASK_COL.target]));
    // Once one group of a competition cannot be seated the competition is not played, and what
    // its later tasks would do with a half-filled competition says nothing.
    if (!run || run.blocked !== null || stopped.has(run.comp.id)) continue;
    switch (action) {
      case 'FillWithTeam': {
        const slot = toInt(row[TASK_COL.p1]);
        const team = toInt(row[TASK_COL.p2]);
        if (!(slot >= 1 && slot <= run.seats.length) || Number.isNaN(team)) break; // the validator reports a bad row
        const there = run.seats[slot - 1] ?? null;
        if (there !== null) {
          find('error', 'slot.twice', run.comp.id, run.node.id, `Place ${slot} of ${obj(run.node.id)} is given to two clubs at the start of the season: ${club(there)} and ${club(team)}.`);
        } else seatAtStart(run, slot - 1, team);
        break;
      }
      case 'FillFromLeague': fillFromLeague(run, row, false); break;
      case 'FillFromLeagueInOrder': fillFromLeague(run, row, true); break;
      case 'FillFromCompTable': fillFromTable(run, row, false); break;
      case 'FillFromCompTableBackupLeague': fillFromTable(run, row, true); break;
      case 'FillFromTopCoefficientCountry':
      case 'FillFromTopYear5CoefficientCountry': block(run, 'coefficient', WHY.coefficient); break;
      case 'FillFromSpecialTeamsWithNation': block(run, 'task', WHY.special); break;
      case 'FillFromLeagueMaxFromCountry': block(run, 'task', WHY.maxFromCountry); break;
      case 'FillFromCompTablePosBackupSameLeague': block(run, 'task', WHY.posBackup); break;
      default: block(run, 'task', `${obj(run.node.id)} is filled by ${action}, a task the simulator has no reading for.`);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. what cannot be played, and why
  // ---------------------------------------------------------------------------
  for (const run of runList) {
    if (run.blocked !== null || stopped.has(run.comp.id)) continue;
    const here = obj(run.node.id);
    if (isInvited(model, run.comp) || run.kind === 'friendly') {
      block(run, 'invited', WHY.invited);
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
    if (run.kind === 'pot') playPot(run, teams);
    else if (run.kind === 'table') playTable(run, teams);
    else playTie(run, teams);
    run.done = true;
    if (run.firstDay !== null && run.seatedDay !== null && run.firstDay <= run.seatedDay) {
      find('warn', 'calendar.order', run.comp.id, run.node.id,
        `${obj(run.node.id)} starts on {day:${run.firstDay}}, but who plays in it is only known after {day:${run.seatedDay}}.`);
    }
  };

  /** Send the clubs of a finished group on, as advancement.txt says. */
  const deliver = (run: Run): void => {
    const out = idx.advFrom.get(run.node.id) ?? [];
    if (out.length === 0) return;
    // Position 0 draws a club at random (CONFIRMED, CLAUDE.md §4.4). A club that leaves by its
    // place is not in the draw.
    const byPlace = new Set(out.map((r) => toInt(r[1])).filter((p) => p >= 1));
    const drawn = rngFor('draw-out', run.node.id).shuffle(run.order.filter((_, i) => !byPlace.has(i + 1)));
    let next = 0;
    const when = later(run.lastDay, run.seatedDay);
    const missing: number[] = [];
    for (const row of out) {
      const place = toInt(row[1]);
      const to = runs.get(toInt(row[2]));
      const slot = toInt(row[3]);
      if (Number.isNaN(place) || !to || !(slot >= 1 && slot <= to.seats.length)) continue;
      const team = place === 0 ? drawn[next++] : run.order[place - 1];
      if (team === undefined) {
        missing.push(place);
        continue;
      }
      if (to.seats[slot - 1] !== null) continue; // filled twice: already reported
      to.seats[slot - 1] = team;
      to.known[slot - 1] = when;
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
    const carried = new Set<string>();
    const walk = (id: number): void => {
      for (const row of idx.settings.get(id) ?? []) if (NOT_APPLIED.includes(row[1] ?? '')) carried.add(row[1]!);
      for (const child of model.nodes.get(id)?.children ?? []) walk(child);
    };
    walk(compId);
    if (carried.size > 0) {
      find('info', 'rule.ignored', compId, compId,
        `${obj(compId)} carries ${listed([...carried])}, which the simulator does not apply. Who meets whom there may differ from the game.`);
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

  return { index, year, start, end: { leagues, tables }, comps, groups, matches, moves, findings };
}
