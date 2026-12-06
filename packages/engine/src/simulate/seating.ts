/**
 * Who is where when a season begins: the season-start fill tasks of tasks.txt, applied
 * (CLAUDE.md §4.5; ENTRY.md, Samer's paper on team entry).
 *
 * This is the resolver ENTRY.md §5.1 asks for. It says who lands in which place, and for
 * every fill row what the row did: whom it seated, whom it passed over and why, and how many
 * clubs it still had to give when its group was full. The simulator plays a season from it,
 * the validator checks the rows with it, and the screens name the clubs of a pot or a tie
 * from it, so all of them read the tasks the same way.
 *
 * The competitions are taken in the order of tasks.txt, but one that depends on another
 * (`advance_teamcompdependency`) after the one it depends on; inside a competition the rows
 * go in file order (ENTRY.md §1, §8).
 *
 * How sure each reading is (`EntryOutcome.reading`):
 *  - `confirmed`: Samer has said what the game does (CLAUDE.md §4.5): a league's clubs go in
 *    by the table as it stands, a club that is in already does not come again, a fill takes
 *    the next free places, a table fill takes the first n of last season's table, a double
 *    winner's place goes to the cup's runner-up, a row that names a backup league gives the
 *    place of a club that is in already to that league's next club, and a nation row searches
 *    every list of the competition's kind.
 *  - `paper`: ENTRY.md's reading, which the paper itself marks INFERRED. The numbers of stock
 *    fit it; no test in the game has shown it. These are: `FillFromLeagueMaxFromCountry` as
 *    "the next n of the league, while its country has fewer than the cap in the competition";
 *    `FillFromCompTablePosBackupSameLeague` with the club's own league as the backup; a table
 *    that one competition reads more than once, each row taking the next places; and leaving
 *    out the clubs of a competition this one depends on.
 *  - `own`: the dry run's own reading, where no file says and nobody knows. There is one: a
 *    nation row that has more clubs to pick from than it takes. Samer allowed it on
 *    5 Dec 2026: the clubs of the competition's own list first, then the file's order.
 *
 * Apart from that one order, nothing is made up here. A row whose rule or whose data is not
 * known closes its group and its competition: what the rows after it would do with a
 * half-filled competition says nothing, so they are not applied. That is so for the
 * coefficient rows (no file says which rank a country holds, CLAUDE.md §12 item 5).
 */
import { entryCount, entryRuleOf, isEntryRow, type EntryRule } from '../entry.ts';
import { setting, settingsAll, slotCount, type CompNode, type Model } from '../model.ts';
import { TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { competitions, groupKind, teamGroups, type GroupKind } from './structure.ts';
import type { SeasonStart, SimCode, SimSeverity, SimWhy } from './types.ts';
import { nationPool } from './world.ts';

/** Where the club in a place came from. */
export type SeatOrigin =
  /** `FillWithTeam`: the task names the club. */
  | { kind: 'team' }
  /**
   * `FillFromLeague` / `FillFromLeagueInOrder` / `FillFromLeagueMaxFromCountry`. `place` is the
   * club's place in the league's table as the season starts, counted from 1 (CONFIRMED, Samer:
   * a league's clubs go in by that order).
   */
  | { kind: 'league'; league: number; place: number }
  /** A place of last season's final table of a competition (`FillFromCompTable` and the two with a backup). */
  | { kind: 'table'; comp: number; place: number }
  /**
   * A club that came in because the one a table names was in already (a double winner).
   * `of` is that club and `named` the table place that named it a second time. The club here is
   * the next one of the cup's table (`cupPlace`), or, when the cup had nobody left to give, the
   * best-placed club of the backup league (`league`). CONFIRMED, Samer; CLAUDE.md §4.5.
   *
   * `backup`: the row itself names the league (`FillFromCompTableBackupLeague`), and that
   * league's best-placed club came straight away, without the cup being asked for its next
   * club (CONFIRMED, Samer, 5 Dec 2026). `cup` is then the competition whose table named the club.
   *
   * `own`: the row names no league; the backup is the league the named club plays in
   * (`FillFromCompTablePosBackupSameLeague`, ENTRY.md §2.6). `cup` is then the competition whose
   * table named the club. `parent`: the named club was not in this competition but in one it
   * depends on, which is that competition (ENTRY.md §1).
   */
  | {
    kind: 'instead'; of: number; named: { comp: number; place: number }; cup: number; cupPlace: number | null; league: number | null;
    backup?: true; own?: true; parent?: number;
  }
  /**
   * `FillFromSpecialTeamsWithNation`: a club of a nation out of teamnationlinks.txt. `list` is
   * the list its row is in (a league id: 1003, the Libertadores' own list).
   */
  | { kind: 'nation'; nation: number; list: number };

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

/** How sure the reading is that a row was applied by (see the head of this file). */
export type EntryReading = 'confirmed' | 'paper' | 'own';

/** Why a row passed a club over. */
export type PassedWhy =
  /** The club is in this competition already. */
  | 'in'
  /** The club is in a competition this one depends on (`advance_teamcompdependency`). */
  | 'parent'
  /** Its country has as many clubs in the competition as the row allows. */
  | 'cap';

/** What one fill row did (ENTRY.md §5.1: who lands where, plus every skip, fallback and overflow). */
export interface EntryOutcome {
  /** Index of the row in tasks.txt. */
  row: number;
  /** The competition and the group it fills (compobj ids). */
  comp: number;
  group: number;
  rule: EntryRule;
  /**
   * `applied`: the row was read and its clubs are seated.
   * `unknown`: what the row does, or what it needs to know, is not known. Its competition stops here.
   * `unreached`: an earlier row of its competition could not be read, so this one was not applied.
   * `bad`: a row the validator reports: no such group, a place the group does not have, a place given twice.
   */
  state: 'applied' | 'unknown' | 'unreached' | 'bad';
  /** Null when the row was not applied. */
  reading: EntryReading | null;
  /** How many clubs it asks for. Null for a whole league. */
  asked: number | null;
  /** Free places of its group when its turn came. */
  room: number;
  /** The clubs it seated, in the order it seated them. `place` counts from 1. */
  seated: { place: number; team: number }[];
  /** The clubs it passed over, in order. */
  passed: { team: number; why: PassedWhy }[];
  /**
   * How many clubs it still had to give, or still asked for, when its group was full. A row
   * with `over` and nobody seated is a fallback that was not needed this season.
   */
  over: number;
  /** Why not, as a message template, when the state is `unknown`. */
  why: string | null;
}

export interface Seating {
  /** Every group that holds clubs, of the competitions that were asked for, in tree order. */
  groups: Map<number, StartGroup>;
  /** The first group of each competition that could not be seated. Tasks of that competition after it were not applied. */
  stopped: Map<number, number>;
  findings: StartFinding[];
  /** What every fill row did, in the order of tasks.txt. Rows of a competition that was not asked for are left out. */
  rows: EntryOutcome[];
}

const WHY = {
  coefficient: 'Its clubs come by country coefficient rank, and no file says which rank a country holds (open question 5).',
  special: 'It takes clubs of a nation out of teamnationlinks.txt (FillFromSpecialTeamsWithNation), and that table or leagues.txt is not loaded.',
} as const;

/** The competitions a competition depends on (`advance_teamcompdependency` on the competition), as compobj ids. */
export function dependsOn(model: Model, compId: number): number[] {
  return settingsAll(model, compId, 'advance_teamcompdependency').map(toInt).filter((id) => model.nodes.has(id));
}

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
  const dueComps = new Set<number>();
  for (const comp of competitions(model)) {
    if (!due(comp)) continue;
    dueComps.add(comp.id);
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
  const block = (group: Open, out: EntryOutcome, why: SimWhy, text: string): void => {
    out.state = 'unknown';
    out.reading = null;
    out.why = text;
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
  const seat = (group: Open, out: EntryOutcome, place: number, team: number, origin: SeatOrigin): void => {
    group.seats[place] = { team, origin };
    out.seated.push({ place: place + 1, team });
    const set = inCompetition.get(group.comp) ?? new Set<number>();
    set.add(team);
    inCompetition.set(group.comp, set);
  };
  const paper = (out: EntryOutcome): void => {
    out.reading = 'paper';
  };

  // ---- the competitions a competition depends on (ENTRY.md §1: their clubs do not come here) ----
  const parentLists = new Map<number, number[]>();
  const parentsOf = (comp: number): number[] => {
    const known = parentLists.get(comp);
    if (known) return known;
    const seen = new Set<number>();
    const walk = (id: number): void => {
      for (const parent of dependsOn(model, id)) {
        if (parent === comp || seen.has(parent)) continue;
        seen.add(parent);
        walk(parent);
      }
    };
    walk(comp);
    parentLists.set(comp, [...seen]);
    return [...seen];
  };
  /** The competition a club is in already, among those `comp` depends on. */
  const parentWith = (comp: number, team: number): number | undefined => parentsOf(comp).find((p) => inCompetition.get(p)?.has(team));
  /** A competition `comp` depends on whose clubs are not all known, because it could not be seated. */
  const parentStopped = (comp: number): number | undefined => parentsOf(comp).find((p) => stopped.has(p));
  const waitsFor = (group: Open, out: EntryOutcome): boolean => {
    const parent = parentStopped(group.comp);
    if (parent === undefined) return false;
    block(group, out, 'waits', `The clubs of ${obj(parent)} do not come into ${obj(group.comp)} (advance_teamcompdependency), and who is in ${obj(parent)} is not known.`);
    return true;
  };

  // ---- which country a club counts for ----
  const leagueOf = new Map<number, number>();
  for (const [league, clubs] of start.leagues) for (const team of clubs) if (!leagueOf.has(team)) leagueOf.set(team, league);
  /**
   * A club counts for its league's country. A club of a list of teamnationlinks.txt (the Rest
   * of World clubs, the CONMEBOL clubs) counts for the nation its row there gives it. A row of
   * that file about a club that plays in another league is not read: stock has 14 (the Welsh
   * clubs of the English leagues, the Canadian ones of MLS), and for a league's places a club
   * goes with its league. That last part is Claude's reading.
   */
  const nationOf = (team: number): number | null => {
    const book = start.nations;
    if (!book) return null;
    const league = leagueOf.get(team);
    const special = book.special.get(team);
    if (special && (league === undefined || special.list === league)) return special.nation;
    return league === undefined ? null : book.leagues.get(league) ?? null;
  };

  const fillFromLeague = (group: Open, out: EntryOutcome, rule: Extract<EntryRule, { kind: 'league' }>): void => {
    const league = rule.league;
    const here = obj(group.id);
    if (!rule.inOrder && rule.part !== 0) {
      // Stock uses a second number only for the two MLS conferences (CLAUDE.md §4.5).
      block(group, out, 'conference', `Which clubs of {league:${league}} go into ${here} is not known: FillFromLeague has a second number here, ${rule.part} (open question 7).`);
      return;
    }
    if (waitsFor(group, out)) return;
    // A club that is already in the competition does not come a second time (CONFIRMED from data:
    // the Copa del Rey seats four clubs from last season's tables first, then fills a pot of 18
    // from the league of 20 and from the 22 of the league below, and a pot of 20 from that league
    // again. 16 + 2 and 20: the numbers only fit when every club comes once).
    const table = start.leagues.get(league) ?? [];
    const already = inCompetition.get(group.comp) ?? new Set<number>();
    const clubs: { team: number; place: number }[] = [];
    table.forEach((team, i) => {
      if (already.has(team)) out.passed.push({ team, why: 'in' });
      else if (parentWith(group.comp, team) !== undefined) {
        // ENTRY.md §1 (INFERRED): the clubs of a competition this one depends on are left out.
        out.passed.push({ team, why: 'parent' });
        paper(out);
      } else clubs.push({ team, place: i + 1 });
    });
    const free = freeSeats(group);
    // The clubs go in by the league's table order, the top club in the first free place, and a
    // pot with fewer places than the league has clubs takes the top of the table (CONFIRMED,
    // Samer, for FillFromLeague; FillFromLeagueInOrder says it in its name). The table is the one
    // that stands when the season starts (CONFIRMED, Samer, 2 Dec 2026): `start.leagues`, see
    // readLeagues. A league's own table is another matter: there every club must have a place.
    out.over = Math.max(0, clubs.length - free.length);
    if (clubs.length > free.length && group.kind === 'table') {
      const over = clubs.slice(free.length).map((c) => club(c.team));
      find('error', 'fill.overflow', group,
        `{league:${league}} has ${clubs.length} clubs and ${here} has room for ${free.length}: ${over.join(', ')} ${over.length === 1 ? 'has' : 'have'} no place.`);
    }
    free.forEach((place, i) => {
      const next = clubs[i];
      if (next !== undefined) seat(group, out, place, next.team, { kind: 'league', league, place: next.place });
    });
  };

  /**
   * `FillFromLeagueMaxFromCountry league, count, cap`, as ENTRY.md §2.7 reads it (INFERRED): the
   * next `count` clubs of the league's table that are not in, for as long as the league's
   * country has fewer than `cap` clubs in the whole competition. Stock fits it: the women's
   * Champions League gives the English league 2 and 1 places with a cap of 3, and one more with
   * a cap of 4, which only comes when last season's winner is an English club that took a
   * place of its own.
   */
  const fillCapped = (group: Open, out: EntryOutcome, rule: Extract<EntryRule, { kind: 'leagueCapped' }>): void => {
    const nation = start.nations?.leagues.get(rule.league);
    if (nation === undefined) {
      block(group, out, 'task', `${obj(group.id)} takes clubs of {league:${rule.league}} up to a number for its country (FillFromLeagueMaxFromCountry), and which country that league is in takes leagues.txt, which is not loaded or does not have it.`);
      return;
    }
    if (waitsFor(group, out)) return;
    paper(out);
    const table = start.leagues.get(rule.league) ?? [];
    const already = inCompetition.get(group.comp) ?? new Set<number>();
    let ofNation = [...already].filter((team) => nationOf(team) === nation).length;
    let taken = 0;
    for (let i = 0; i < table.length && taken < rule.count; i++) {
      const team = table[i]!;
      if (already.has(team)) {
        out.passed.push({ team, why: 'in' });
        continue;
      }
      if (parentWith(group.comp, team) !== undefined) {
        out.passed.push({ team, why: 'parent' });
        continue;
      }
      if (ofNation >= rule.cap) {
        out.passed.push({ team, why: 'cap' });
        break;
      }
      const free = freeSeats(group)[0];
      if (free === undefined) {
        out.over = rule.count - taken;
        break;
      }
      seat(group, out, free, team, { kind: 'league', league: rule.league, place: i + 1 });
      taken++;
      ofNation++;
    }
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

  /**
   * `FillFromSpecialTeamsWithNation count, nation`: clubs of a nation out of teamnationlinks.txt
   * (ENTRY.md §2.10). CONFIRMED (Samer, 5 Dec 2026): every list of the competition's kind is
   * searched, the men's club lists for a men's competition and the women's for a women's, never
   * a list of national teams. Stock fits it: with the two CONMEBOL lists read together every pot
   * of the Libertadores and of the Sudamericana is exactly full, and with its own list alone the
   * Libertadores' qualifying pot is one club short.
   *
   * Which of a nation's clubs come first is in no file. The dry run takes the clubs of the
   * competition's own list first (the list whose id is its asset id: 1003 for the
   * Libertadores), then the others, each in the order of the file (`nationPool`). That is its
   * own reading, which Samer allowed on 5 Dec 2026; a row that had more clubs to pick from
   * than it seated says so (`own`).
   */
  const fillFromNation = (group: Open, out: EntryOutcome, rule: Extract<EntryRule, { kind: 'nation' }>): void => {
    const book = start.nations;
    if (!book || book.pool === null) {
      block(group, out, 'task', WHY.special);
      return;
    }
    if (waitsFor(group, out)) return;
    const already = inCompetition.get(group.comp) ?? new Set<number>();
    // The clubs that can still come, in the order they are taken. A club that is passed over is
    // only written down while the row is still looking for clubs.
    const open: { team: number; list: number }[] = [];
    for (const row of nationPool(model, book, group.comp, rule.nation)) {
      const parent = already.has(row.team) ? undefined : parentWith(group.comp, row.team);
      if (already.has(row.team) || parent !== undefined) {
        if (open.length >= rule.count) continue;
        out.passed.push({ team: row.team, why: parent === undefined ? 'in' : 'parent' });
        // ENTRY.md §1 (INFERRED): the clubs of a competition this one depends on are left out.
        if (parent !== undefined) paper(out);
        continue;
      }
      open.push(row);
    }
    let taken = 0;
    for (const row of open.slice(0, rule.count)) {
      const free = freeSeats(group)[0];
      if (free === undefined) {
        out.over = rule.count - taken;
        break;
      }
      seat(group, out, free, row.team, { kind: 'nation', nation: rule.nation, list: row.list });
      taken++;
    }
    // More clubs could have come than did: which ones came is the order's doing.
    if (taken > 0 && open.length > taken) out.reading = 'own';
  };

  /** How many places of a table each competition has read so far: `<comp>:<source>` -> places. */
  const readSoFar = new Map<string, number>();
  /** The table each club of a group came from at the start of the season: group -> club -> competition. */
  const cameFrom = new Map<number, Map<number, number>>();
  /** The backup league a fill of a group named next to a table: group -> competition -> league. */
  const backupOf = new Map<number, Map<number, number>>();

  const fillFromTable = (
    group: Open, out: EntryOutcome, source: number, count: number, backup: number | 'own' | null,
  ): void => {
    const here = obj(group.id);
    if (!model.nodes.has(source) || Number.isNaN(count) || count < 1) {
      out.state = 'bad'; // the validator reports the row
      out.reading = null;
      return;
    }
    if (waitsFor(group, out)) return;
    if (backup === 'own') paper(out);
    const table = start.tables.get(source) ?? [];
    const cursor = `${group.comp}:${source}`;
    // A table one competition reads more than once: each row takes the next places (ENTRY.md §2.4,
    // INFERRED). Stock has it twice. The four EURO pots of 6 each ask the qualifiers for 6, and
    // the qualifiers keep 24 places. The Asian Champions League asks the Indian league for 1 and
    // then for 2, the league keeps 3 places, and the pot has room for two of the three.
    if ((readSoFar.get(cursor) ?? 0) > 0) paper(out);
    const from = cameFrom.get(group.id) ?? new Map<number, number>();
    cameFrom.set(group.id, from);
    const backups = backupOf.get(group.id) ?? new Map<number, number>();
    backupOf.set(group.id, backups);
    if (typeof backup === 'number' && !Number.isNaN(backup)) backups.set(source, backup);

    // First the clubs the table names that are not in yet, in the table's order.
    const twice: { team: number; place: number; parent: number | undefined }[] = [];
    for (let taken = 0; taken < count; taken++) {
      // A fill stops when its group is full (ENTRY.md §1; the Indian league's third club above).
      if (freeSeats(group).length === 0) {
        out.over = count - taken;
        break;
      }
      const place = (readSoFar.get(cursor) ?? 0) + 1;
      const team = table[place - 1] ?? null;
      if (team === null) {
        block(group, out, 'empty-table', `Last season's table of ${obj(source)} has no club in place ${place}, so nobody is there to come into ${here}.`);
        return;
      }
      readSoFar.set(cursor, place);
      const parent = parentWith(group.comp, team);
      if (clubsOf(group).includes(team) || parent !== undefined) {
        out.passed.push({ team, why: parent === undefined ? 'in' : 'parent' });
        if (parent !== undefined) paper(out);
        twice.push({ team, place, parent });
        continue;
      }
      const free = freeSeats(group)[0];
      if (free === undefined) return;
      seat(group, out, free, team, { kind: 'table', comp: source, place });
      from.set(team, source);
    }

    // Then a club for every place whose own club was in already: a double winner. Stock does this
    // itself (CLAUDE.md §4.5). Who comes depends on the row.
    //  - A row that names a backup league (`FillFromCompTableBackupLeague`): that league's
    //    best-placed club that is not in (CONFIRMED, Samer, 5 Dec 2026: "The league's next club").
    //  - A row that names none (`FillFromCompTable`): the cup's runner-up takes the place; and
    //    when the cup has nobody left to give, the best-placed club of the backup league that
    //    the cup's own fill of this group names (CONFIRMED, Samer, 30 Nov 2026).
    // That club takes the next free place, after the clubs this fill named once (CONFIRMED, Samer,
    // 2 Dec 2026: with Barcelona winning the Copa and LaLiga, Barcelona meet Atlético, LaLiga's
    // third, and Real Madrid, its second, meet the Copa's runner-up).
    const isCup = (comp: number | undefined): comp is number => comp !== undefined && setting(model, comp, 'comp_type') === 'CUP';
    const isIn = (team: number): boolean => clubsOf(group).includes(team) || parentWith(group.comp, team) !== undefined;
    for (const { team, place, parent } of twice) {
      const free = freeSeats(group)[0];
      if (free === undefined) return;
      const extra = parent === undefined ? {} : { parent };
      const wasIn = parent === undefined ? 'were in already' : `are in ${obj(parent)}`;
      if (backup === 'own') {
        // ENTRY.md §2.6 (INFERRED from the task's name): the backup is the league the club plays in.
        const league = leagueOf.get(team);
        const instead = league === undefined ? undefined : bestPlaced(league).find((t) => !isIn(t));
        if (league === undefined || instead === undefined) {
          block(group, out, 'double-winner', `${club(team)} would come into ${here} twice, and ${league === undefined ? 'the league it plays in is not known' : `{league:${league}} has no club left that is not in`}.`);
          return;
        }
        seat(group, out, free, instead, { kind: 'instead', of: team, named: { comp: source, place }, cup: source, cupPlace: null, league, own: true, ...extra });
        find('info', 'fallback', group, `${here}: ${club(team)} ${wasIn}, so the place went to ${club(instead)}, the best-placed club of {league:${league}} that was not in.`);
        continue;
      }
      if (backup !== null) {
        const instead = Number.isNaN(backup) ? undefined : bestPlaced(backup).find((t) => !isIn(t));
        if (instead === undefined) {
          block(group, out, 'double-winner', `${club(team)} would come into ${here} twice, and {league:${backup}}, the backup league the row names, has no club left that is not in.`);
          return;
        }
        seat(group, out, free, instead, { kind: 'instead', of: team, named: { comp: source, place }, cup: source, cupPlace: null, league: backup, backup: true, ...extra });
        // A later row that names this club again finds it as a club of this table's row.
        from.set(instead, source);
        find('info', 'fallback', group, `${here}: ${club(team)} ${wasIn}, so the place went to ${club(instead)}, the best-placed club of {league:${backup}} that was not in.`);
        continue;
      }
      const cups = [...new Set([from.get(team), source])].filter(isCup);
      const cup = cups.length === 1 ? cups[0]! : undefined;
      if (cup === undefined) {
        block(group, out, 'double-winner', `${club(team)} would come into ${here} twice. The cup's runner-up takes such a place, and of the tables that name the club ${cups.length === 0 ? 'none is' : 'more than one is'} a cup's, so who comes in is not known (open question 6).`);
        return;
      }
      const cupTable = start.tables.get(cup) ?? [];
      let instead = cupTable.find((t): t is number => t !== null && !isIn(t));
      let how = `the next club in last season's table of ${obj(cup)}`;
      let league: number | null = null;
      if (instead === undefined) {
        const named = backups.get(cup);
        instead = named === undefined ? undefined : bestPlaced(named).find((t) => !isIn(t));
        if (instead === undefined) {
          block(group, out, 'double-winner', `${club(team)} would come into ${here} twice, and ${obj(cup)} has nobody left to give${named === undefined ? ', and its fill names no backup league' : `, and neither has {league:${named}}`} (open question 6).`);
          return;
        }
        league = named!;
        how = `the best-placed club of {league:${named}} that was not in, because ${obj(cup)} had nobody left to give`;
      }
      seat(group, out, free, instead, {
        kind: 'instead', of: team, named: { comp: source, place }, cup,
        cupPlace: league === null ? cupTable.indexOf(instead) + 1 : null, league, ...extra,
      });
      from.set(instead, cup);
      find('info', 'fallback', group, parent === undefined
        ? `${here}: ${club(team)} were named twice, so the place went to ${club(instead)}, ${how}.`
        : `${here}: ${club(team)} are in ${obj(parent)}, so the place went to ${club(instead)}, ${how}.`);
    }
  };

  // ---- the rows, competition by competition ----
  interface Line {
    index: number;
    comp: number;
    target: number;
    rule: EntryRule;
  }
  const lines = new Map<number, Line[]>();
  model.rows.tasks.forEach((row, index) => {
    if (!isEntryRow(row)) return;
    const target = toInt(row[TASK_COL.target]);
    // A row belongs to the competition its group is in; a row without a group, to the one it is written for.
    const comp = groups.get(target)?.comp ?? toInt(row[TASK_COL.comp]);
    if (!dueComps.has(comp)) return;
    const list = lines.get(comp) ?? [];
    list.push({ index, comp, target, rule: entryRuleOf(row) });
    lines.set(comp, list);
  });
  const order: number[] = [];
  const visited = new Set<number>();
  const visit = (comp: number): void => {
    if (visited.has(comp)) return;
    visited.add(comp);
    for (const parent of dependsOn(model, comp)) if (lines.has(parent)) visit(parent);
    order.push(comp);
  };
  for (const comp of lines.keys()) visit(comp);

  const rows: EntryOutcome[] = [];
  for (const comp of order) {
    for (const line of lines.get(comp) ?? []) {
      const { rule } = line;
      const group = groups.get(line.target);
      const out: EntryOutcome = {
        row: line.index, comp, group: line.target, rule, state: 'applied', reading: 'confirmed',
        asked: entryCount(rule), room: group ? freeSeats(group).length : 0, seated: [], passed: [], over: 0, why: null,
      };
      rows.push(out);
      if (!group) {
        out.state = 'bad';
        out.reading = null;
        continue;
      }
      // Once one group of a competition cannot be seated, what its later tasks would do with a
      // half-filled competition says nothing.
      if (group.blocked !== null || stopped.has(group.comp)) {
        group.settled = false;
        out.state = 'unreached';
        out.reading = null;
        continue;
      }
      switch (rule.kind) {
        case 'team': {
          const there = rule.slot >= 1 && rule.slot <= group.seats.length ? group.seats[rule.slot - 1] ?? null : undefined;
          if (there === undefined) {
            out.state = 'bad'; // the validator reports a place the group does not have
            out.reading = null;
          } else if (there !== null) {
            out.state = 'bad';
            out.reading = null;
            find('error', 'slot.twice', group, `Place ${rule.slot} of ${obj(group.id)} is given to two clubs at the start of the season: ${club(there.team)} and ${club(rule.team)}.`);
          } else seat(group, out, rule.slot - 1, rule.team, { kind: 'team' });
          break;
        }
        case 'league': fillFromLeague(group, out, rule); break;
        case 'leagueCapped': fillCapped(group, out, rule); break;
        case 'table': fillFromTable(group, out, rule.comp, rule.count, null); break;
        case 'tableBackupLeague': fillFromTable(group, out, rule.comp, rule.count, rule.league); break;
        case 'tableBackupOwnLeague': fillFromTable(group, out, rule.comp, rule.count, 'own'); break;
        case 'coefficient':
        case 'coefficientSeason': block(group, out, 'coefficient', WHY.coefficient); break;
        case 'nation': fillFromNation(group, out, rule); break;
        case 'unknown': block(group, out, 'task', `${obj(group.id)} is filled by ${rule.action || 'a task with no name'}${rule.action in KNOWN_SHAPES ? ', with numbers that task does not have in stock' : ', a task the simulator has no reading for'}.`); break;
      }
    }
  }
  rows.sort((a, b) => a.row - b.row);

  return { groups, stopped, findings, rows };
}

/** The fill actions `entryRuleOf` knows. A row of one of them that it could not read has cells stock never has there. */
const KNOWN_SHAPES: Readonly<Record<string, true>> = {
  FillFromLeague: true, FillFromLeagueInOrder: true, FillWithTeam: true, FillFromCompTable: true,
  FillFromCompTableBackupLeague: true, FillFromCompTablePosBackupSameLeague: true, FillFromLeagueMaxFromCountry: true,
  FillFromTopCoefficientCountry: true, FillFromTopYear5CoefficientCountry: true, FillFromSpecialTeamsWithNation: true,
};
