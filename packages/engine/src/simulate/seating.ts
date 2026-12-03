/**
 * Who is where when a season begins: the season-start tasks of tasks.txt, applied in file
 * order (CLAUDE.md §4.5).
 *
 * The simulator plays a season from this, and the screens name the clubs of a pot or a tie
 * from it, so both read the tasks the same way.
 *
 * Nothing is made up here. A task whose rule is not known (CLAUDE.md §12) closes its group
 * and its competition: what the tasks after it would do with a half-filled competition says
 * nothing, so they are not applied.
 */
import { setting, slotCount, type CompNode, type Model, type Row } from '../model.ts';
import { TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { competitions, groupKind, teamGroups, type GroupKind } from './structure.ts';
import type { SeasonStart, SimCode, SimSeverity, SimWhy } from './types.ts';

/** Where the club in a place came from. */
export type SeatOrigin =
  /** `FillWithTeam`: the task names the club. */
  | { kind: 'team' }
  /**
   * `FillFromLeague` / `FillFromLeagueInOrder`. `place` is the club's place in the league's table
   * as the season starts, counted from 1 (CONFIRMED, Samer: a league's clubs go in by that order).
   */
  | { kind: 'league'; league: number; place: number }
  /** `FillFromCompTable` / `FillFromCompTableBackupLeague`: a place of last season's final table of a competition. */
  | { kind: 'table'; comp: number; place: number }
  /**
   * A club that came in because the one a table names was in already (a double winner).
   * `of` is that club and `named` the table place that named it a second time. The club here is
   * the next one of the cup's table (`cupPlace`), or, when the cup had nobody left to give, the
   * best-placed club of the backup league (`league`). CONFIRMED, Samer; CLAUDE.md §4.5.
   */
  | { kind: 'instead'; of: number; named: { comp: number; place: number }; cup: number; cupPlace: number | null; league: number | null };

export interface StartSeat {
  team: number;
  origin: SeatOrigin;
}

export interface StartBlock {
  why: SimWhy;
  /** A message template (see `renderText`). */
  text: string;
}

export interface StartGroup {
  id: number;
  comp: number;
  kind: GroupKind;
  /** One per place, place 1 first. Null: no task seats a club there (advancement brings one, or nobody does). */
  seats: (StartSeat | null)[];
  /** Places (counted from 0) that advancement.txt sends a club into. */
  advanced: ReadonlySet<number>;
  /** Why the tasks could not seat this group, when a rule of the game is not known. */
  blocked: StartBlock | null;
  /**
   * Every season-start task that fills this group was applied, so `seats` is who is there when
   * the season begins. False for a group that is blocked, and for one whose tasks come after
   * the task that stopped its competition.
   */
  settled: boolean;
}

export interface StartFinding {
  sev: SimSeverity;
  code: SimCode;
  comp: number;
  /** The group it is about. */
  id: number;
  msg: string;
}

export interface Seating {
  /** Every group that holds clubs, of the competitions that were asked for, in tree order. */
  groups: Map<number, StartGroup>;
  /** The first group of each competition that could not be seated. Tasks of that competition after it were not applied. */
  stopped: Map<number, number>;
  findings: StartFinding[];
}

const WHY = {
  coefficient: 'Its clubs come by country coefficient rank, and no file says which rank a country holds (open question 5).',
  special: 'It takes special teams by nation (FillFromSpecialTeamsWithNation), and which teams those are is not known.',
  maxFromCountry: 'It takes clubs with FillFromLeagueMaxFromCountry, and what the numbers of that task mean is not known.',
  posBackup: 'It takes a club with FillFromCompTablePosBackupSameLeague, and what that task does is not known (open question 6).',
} as const;

/**
 * Apply the season-start fill tasks. `due` says which competitions are played this season
 * (the simulator leaves out the World Cup in a year without one); every competition by default.
 * The model and `start` are only read.
 */
export function seatSeasonStart(model: Model, start: SeasonStart, due: (comp: CompNode) => boolean = () => true): Seating {
  const obj = (id: number): string => `{obj:${id}}`;
  const club = (team: number): string => `{team:${team}}`;
  const findings: StartFinding[] = [];
  const stopped = new Map<number, number>();

  interface Open extends StartGroup {
    advanced: Set<number>;
  }
  const groups = new Map<number, Open>();
  for (const comp of competitions(model)) {
    if (!due(comp)) continue;
    for (const node of teamGroups(model, comp.id)) {
      groups.set(node.id, {
        id: node.id, comp: comp.id, kind: groupKind(model, node),
        seats: Array.from({ length: slotCount(model, node.id) }, () => null),
        advanced: new Set(), blocked: null, settled: true,
      });
    }
  }
  for (const row of model.rows.advancement) {
    const slot = toInt(row[3]);
    if (slot >= 1) groups.get(toInt(row[2]))?.advanced.add(slot - 1);
  }

  const find = (sev: SimSeverity, code: SimCode, group: Open, msg: string): void => {
    findings.push({ sev, code, comp: group.comp, id: group.id, msg });
  };
  const block = (group: Open, why: SimWhy, text: string): void => {
    if (group.blocked !== null) return;
    group.blocked = { why, text };
    group.settled = false;
    if (!stopped.has(group.comp)) stopped.set(group.comp, group.id);
  };
  const clubsOf = (group: Open): (number | null)[] => group.seats.map((seat) => seat?.team ?? null);
  /** Places that are still empty and that advancement does not fill, in order. */
  const freeSeats = (group: Open): number[] => group.seats.flatMap((seat, i) => (seat === null && !group.advanced.has(i) ? [i] : []));
  /** The clubs every competition holds so far. */
  const inCompetition = new Map<number, Set<number>>();
  const seat = (group: Open, place: number, team: number, origin: SeatOrigin): void => {
    group.seats[place] = { team, origin };
    const set = inCompetition.get(group.comp) ?? new Set<number>();
    set.add(team);
    inCompetition.set(group.comp, set);
  };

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

  const fillFromLeague = (group: Open, row: Row, inOrder: boolean): void => {
    const league = toInt(row[TASK_COL.p1]);
    const here = obj(group.id);
    if (!inOrder && (row[TASK_COL.p2] ?? '0') !== '0') {
      // Stock uses a second number only for the two MLS conferences (CLAUDE.md §4.5).
      block(group, 'conference', `Which clubs of {league:${league}} go into ${here} is not known: FillFromLeague has a second number here, ${row[TASK_COL.p2]} (open question 7).`);
      return;
    }
    // A club that is already in the competition does not come a second time (CONFIRMED from data:
    // the Copa del Rey seats four clubs from last season's tables first, then fills a pot of 18
    // from the league of 20 and from the 22 of the league below, and a pot of 20 from that league
    // again. 16 + 2 and 20: the numbers only fit when every club comes once).
    const table = start.leagues.get(league) ?? [];
    const already = inCompetition.get(group.comp) ?? new Set<number>();
    const clubs = table.flatMap((team, i) => (already.has(team) ? [] : [{ team, place: i + 1 }]));
    const free = freeSeats(group);
    // The clubs go in by the league's table order, the top club in the first free place, and a
    // pot with fewer places than the league has clubs takes the top of the table (CONFIRMED,
    // Samer, for FillFromLeague; FillFromLeagueInOrder says it in its name). The table is the one
    // that stands when the season starts (CONFIRMED, Samer, 2 Dec 2026): `start.leagues`, see
    // readLeagues. A league's own table is another matter: there every club must have a place.
    if (clubs.length > free.length && group.kind === 'table') {
      const over = clubs.slice(free.length).map((c) => club(c.team));
      find('error', 'fill.overflow', group,
        `{league:${league}} has ${clubs.length} clubs and ${here} has room for ${free.length}: ${over.join(', ')} ${over.length === 1 ? 'has' : 'have'} no place.`);
    }
    free.forEach((place, i) => {
      const next = clubs[i];
      if (next !== undefined) seat(group, place, next.team, { kind: 'league', league, place: next.place });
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

  const fillFromTable = (group: Open, row: Row, backup: boolean): void => {
    const source = toInt(row[TASK_COL.p1]);
    const count = toInt(row[backup ? TASK_COL.p3 : TASK_COL.p2]);
    const backupLeague = backup ? toInt(row[TASK_COL.p2]) : NaN;
    const here = obj(group.id);
    if (!model.nodes.has(source) || Number.isNaN(count) || count < 1) return; // the validator reports a bad row
    if ((tableReaders.get(`${group.comp}:${source}`)?.size ?? 0) > 1) {
      // Stock: four EURO pots of 6 each ask the qualifiers for 6.
      block(group, 'shared-table', `Several groups of {obj:${group.comp}} each take clubs from the final table of ${obj(source)}. Whether each takes the next ones is not known (open question 6).`);
      return;
    }
    const table = start.tables.get(source) ?? [];
    const read = readPlaces.get(group.id) ?? new Set<string>();
    readPlaces.set(group.id, read);
    const from = cameFrom.get(group.id) ?? new Map<number, number>();
    cameFrom.set(group.id, from);
    const backups = backupOf.get(group.id) ?? new Map<number, number>();
    backupOf.set(group.id, backups);
    if (backup && !Number.isNaN(backupLeague)) backups.set(source, backupLeague);

    // First the clubs the table names that are not in yet, in the table's order.
    const twice: { team: number; place: number }[] = [];
    for (let place = 1; place <= count; place++) {
      // A second fill from the same table adds only the places the first did not take (CLAUDE.md §4.5).
      const key = `${source}:${place}`;
      if (read.has(key)) continue;
      read.add(key);
      const team = table[place - 1] ?? null;
      if (team === null) {
        block(group, 'empty-table', `Last season's table of ${obj(source)} has no club in place ${place}, so nobody is there to come into ${here}.`);
        return;
      }
      if (clubsOf(group).includes(team)) {
        twice.push({ team, place });
        continue;
      }
      const free = freeSeats(group)[0];
      if (free === undefined) return;
      seat(group, free, team, { kind: 'table', comp: source, place });
      from.set(team, source);
    }

    // Then a club for every place whose own club was in already: a double winner. Stock does this
    // itself (CLAUDE.md §4.5). CONFIRMED (Samer): the cup's runner-up takes the place; and when the
    // cup has nobody left to give, the best-placed club of the backup league its fill names.
    // That club takes the next free place, after the clubs this fill named once (CONFIRMED, Samer,
    // 2 Dec 2026: with Barcelona winning the Copa and LaLiga, Barcelona meet Atlético, LaLiga's
    // third, and Real Madrid, its second, meet the Copa's runner-up).
    const isCup = (comp: number | undefined): comp is number => comp !== undefined && setting(model, comp, 'comp_type') === 'CUP';
    for (const { team, place } of twice) {
      const free = freeSeats(group)[0];
      if (free === undefined) return;
      const cups = [...new Set([from.get(team), source])].filter(isCup);
      const cup = cups.length === 1 ? cups[0]! : undefined;
      if (cup === undefined) {
        block(group, 'double-winner', `${club(team)} would come into ${here} twice. The cup's runner-up takes such a place, and of the tables that name the club ${cups.length === 0 ? 'none is' : 'more than one is'} a cup's, so who comes in is not known (open question 6).`);
        return;
      }
      const cupTable = start.tables.get(cup) ?? [];
      const seated = clubsOf(group);
      let instead = cupTable.find((t): t is number => t !== null && !seated.includes(t));
      let how = `the next club in last season's table of ${obj(cup)}`;
      let league: number | null = null;
      if (instead === undefined) {
        const named = backups.get(cup);
        instead = named === undefined ? undefined : bestPlaced(named).find((t) => !seated.includes(t));
        if (instead === undefined) {
          block(group, 'double-winner', `${club(team)} would come into ${here} twice, and ${obj(cup)} has nobody left to give${named === undefined ? ', and its fill names no backup league' : `, and neither has {league:${named}}`} (open question 6).`);
          return;
        }
        league = named!;
        how = `the best-placed club of {league:${named}} that was not in, because ${obj(cup)} had nobody left to give`;
      }
      seat(group, free, instead, {
        kind: 'instead', of: team, named: { comp: source, place }, cup,
        cupPlace: league === null ? cupTable.indexOf(instead) + 1 : null, league,
      });
      from.set(instead, cup);
      find('info', 'fallback', group, `${here}: ${club(team)} were named twice, so the place went to ${club(instead)}, ${how}.`);
    }
  };

  for (const row of model.rows.tasks) {
    const action = row[TASK_COL.action] ?? '';
    if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
    const group = groups.get(toInt(row[TASK_COL.target]));
    if (!group) continue;
    // Once one group of a competition cannot be seated, what its later tasks would do with a
    // half-filled competition says nothing.
    if (group.blocked !== null || stopped.has(group.comp)) {
      group.settled = false;
      continue;
    }
    switch (action) {
      case 'FillWithTeam': {
        const slot = toInt(row[TASK_COL.p1]);
        const team = toInt(row[TASK_COL.p2]);
        if (!(slot >= 1 && slot <= group.seats.length) || Number.isNaN(team)) break; // the validator reports a bad row
        const there = group.seats[slot - 1] ?? null;
        if (there !== null) {
          find('error', 'slot.twice', group, `Place ${slot} of ${obj(group.id)} is given to two clubs at the start of the season: ${club(there.team)} and ${club(team)}.`);
        } else seat(group, slot - 1, team, { kind: 'team' });
        break;
      }
      case 'FillFromLeague': fillFromLeague(group, row, false); break;
      case 'FillFromLeagueInOrder': fillFromLeague(group, row, true); break;
      case 'FillFromCompTable': fillFromTable(group, row, false); break;
      case 'FillFromCompTableBackupLeague': fillFromTable(group, row, true); break;
      case 'FillFromTopCoefficientCountry':
      case 'FillFromTopYear5CoefficientCountry': block(group, 'coefficient', WHY.coefficient); break;
      case 'FillFromSpecialTeamsWithNation': block(group, 'task', WHY.special); break;
      case 'FillFromLeagueMaxFromCountry': block(group, 'task', WHY.maxFromCountry); break;
      case 'FillFromCompTablePosBackupSameLeague': block(group, 'task', WHY.posBackup); break;
      default: block(group, 'task', `${obj(group.id)} is filled by ${action}, a task the simulator has no reading for.`);
    }
  }

  return { groups, stopped, findings };
}

