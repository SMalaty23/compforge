/**
 * The validator's rules about team entry: the season-start fill tasks (ENTRY.md §7, Samer's
 * paper; CLAUDE.md §5). Each rule was checked against the stock files first, where all of
 * them hold.
 *
 * From the rows alone:
 *  - [E] `entry.target`: a fill task whose target is not a group.
 *  - [E] `entry.slot`: `FillWithTeam` names a place its group does not have.
 *  - [E] `entry.slot-twice`: two `FillWithTeam` rows give one place of a group away.
 *  - [E] `entry.team-twice`: one team is fixed into two places of a competition.
 *  - [E] `entry.table-short`: clubs are taken from a competition's final table that no
 *    `UpdateTable` task writes, or from more places than it writes, or than initteams.txt
 *    has rows for.
 *
 * With the database:
 *  - [E] `entry.nation`: `FillFromSpecialTeamsWithNation` names a nation nations.txt does not have.
 *  - [W] `entry.pool-short`: that nation has fewer clubs than the row asks for in the lists of
 *    teamnationlinks.txt that the competition searches (`nationPool`: the men's club lists for
 *    a men's competition, the women's for a women's; CONFIRMED, Samer, 5 Dec 2026). It takes
 *    leagues.txt, which says what a list is.
 *  - [W] `entry.fixed-mover`: a club that `FillWithTeam` names plays in a league clubs go up
 *    or down from, so next season it may be in another division while the row still names it.
 *
 * With the resolver (simulate/seating.ts), which needs leagueteamlinks.txt:
 *  - [E] `entry.empty`: places of a group that neither a fill nor advancement brings a club to.
 *    A group no fill task names at all is held to it too, but for the two kinds of competition
 *    the game fills itself: the pre-season tournaments and the friendlies (stock's 13 such groups).
 *  - [W] `entry.dead`: a fill row that can never seat anybody, because rows that name their
 *    clubs take every place before it.
 *
 * The other rules of the paper are older rules of the validator: a team id that teams.txt
 * does not have (`team.missing`), a league that leagues.txt does not have or that has no
 * clubs (`league.missing`, `league.empty`). Two of the paper's rules are not here. "The same
 * club can enter two competitions that run on the same dates" is what the dry run reports as
 * a club with two games on one day, and Samer said on 30 Nov 2026 that this is a note. And
 * "coefficient rows edited" needs the rows they were copied from, which the Builder has.
 *
 * What is Samer's and what is Claude's: the rules are the paper's, and which lists a nation's
 * pool is counted over is Samer's answer to the paper's question 2. One thing is Claude's. A
 * row is called dead only when it can be shown from the rows (the paper says "can never fill
 * anything"; stock has no such row, so its "info if stock has the same row" never comes up).
 */
import type { Table } from './db.ts';
import { entriesOf, entryCells, type Entry } from './entry.ts';
import { compOf, indexes, nodeLabel, setting, slotCount, type Model } from './model.ts';
import { LEVEL, TASK_COL } from './schema.ts';
import { seatSeasonStart, type EntryOutcome } from './simulate/seating.ts';
import { nationPool, readNations, stockStart } from './simulate/world.ts';
import { fmt, plural, toInt } from './util.ts';
import type { DbLookup } from './validate-db.ts';
import type { AddIssue } from './validate.ts';

const LEVEL_NAME: Readonly<Record<number, string>> = {
  0: 'the root', 1: 'a confederation', 2: 'a nation', 3: 'a competition', 4: 'a stage', 5: 'a group', 6: 'a pre-season tournament',
};

/** The settings that send a club to another league, or may (CLAUDE.md §4.2, §8). */
const MOVING_PLACES: readonly string[] = ['info_slot_promo', 'info_slot_releg', 'info_slot_promo_poss', 'info_slot_releg_poss'];

const column = (table: Table | undefined, name: string): number => (table ? table.header.indexOf(name) : -1);

/** The leagues of the database that clubs go up or down from: a league competition played in them has such places. */
function movingLeagues(model: Model): Set<number> {
  const out = new Set<number>();
  const comps = new Set<number>();
  for (const row of model.rows.settings) {
    if (!MOVING_PLACES.includes(row[1] ?? '')) continue;
    const comp = compOf(model, toInt(row[0]));
    if (comp && setting(model, comp.id, 'comp_type') === 'LEAGUE') comps.add(comp.id);
  }
  for (const entry of entriesOf(model)) {
    if (entry.rule.kind !== 'league') continue;
    const comp = compOf(model, entry.target);
    if (comp && comps.has(comp.id)) out.add(entry.rule.league);
  }
  return out;
}

export function validateEntry(model: Model, db: DbLookup | undefined, add: AddIssue): void {
  const idx = indexes(model);
  const entries = entriesOf(model);
  const action = (entry: Entry): string => entryCells(entry.rule).action;
  const line = (entry: Entry): number => entry.row + 1;
  const compId = (entry: Entry): number => compOf(model, entry.target)?.id ?? entry.comp;

  // --- [E] a fill whose target is not a group; [E] FillWithTeam: a place the group does not have, a place given twice ---
  const groups = new Set<number>();
  const fixedPlace = new Map<string, Entry>();
  const fixedTeam = new Map<string, Entry>();
  for (const entry of entries) {
    const node = model.nodes.get(entry.target);
    if (!node) continue; // an id that does not exist is reported with the references
    if (node.level !== LEVEL.GROUP) {
      add('error', 'entry.target', 'tasks', node.id,
        `${action(entry)} on ${nodeLabel(model, node.id)}: a fill task puts clubs into a group, and this is ${LEVEL_NAME[node.level] ?? `level ${node.level}`}`, line(entry));
      continue;
    }
    groups.add(node.id);
    if (entry.rule.kind !== 'team') continue;
    const places = slotCount(model, node.id);
    if (entry.rule.slot < 1 || entry.rule.slot > places) {
      add('error', 'entry.slot', 'tasks', node.id,
        `FillWithTeam puts team ${entry.rule.team} into place ${fmt(entry.rule.slot)} of ${nodeLabel(model, node.id)}, which has ${plural(places, 'place')}`, line(entry));
    } else {
      const key = `${node.id}:${entry.rule.slot}`;
      const first = fixedPlace.get(key);
      if (first && first.rule.kind === 'team') {
        add('error', 'entry.slot-twice', 'tasks', node.id,
          `Place ${fmt(entry.rule.slot)} of ${nodeLabel(model, node.id)} is given to two teams: ${first.rule.team} (tasks line ${fmt(line(first))}) and ${entry.rule.team}`, line(entry));
      } else fixedPlace.set(key, entry);
    }
    const teamKey = `${compId(entry)}:${entry.rule.team}`;
    const before = fixedTeam.get(teamKey);
    if (before) {
      add('error', 'entry.team-twice', 'tasks', node.id,
        `Team ${entry.rule.team} is fixed into two places of ${nodeLabel(model, compId(entry))}: ${nodeLabel(model, before.target)} (tasks line ${fmt(line(before))}) and ${nodeLabel(model, node.id)}`, line(entry));
    } else fixedTeam.set(teamKey, entry);
  }

  // --- [E] clubs taken from a final table that is not written, or from more places than it has ---
  // A competition that reads a table more than once reads on (ENTRY.md §2.4), so what it needs is the sum.
  const wanted = new Map<string, { comp: number; source: number; count: number; entry: Entry }>();
  for (const entry of entries) {
    const rule = entry.rule;
    if (rule.kind !== 'table' && rule.kind !== 'tableBackupLeague' && rule.kind !== 'tableBackupOwnLeague') continue;
    if (!model.nodes.has(rule.comp) || !(rule.count >= 1)) continue;
    const key = `${compId(entry)}:${rule.comp}`;
    const sum = wanted.get(key);
    if (sum) sum.count += rule.count;
    else wanted.set(key, { comp: compId(entry), source: rule.comp, count: rule.count, entry });
  }
  const written = new Map<number, Set<number>>();
  for (const row of model.rows.tasks) {
    if (row[TASK_COL.action] !== 'UpdateTable' || row[TASK_COL.when] !== 'end') continue;
    const comp = toInt(row[TASK_COL.target]);
    const place = toInt(row[TASK_COL.p3]);
    if (Number.isNaN(comp) || Number.isNaN(place)) continue;
    const set = written.get(comp) ?? new Set<number>();
    set.add(place);
    written.set(comp, set);
  }
  for (const { comp, source, count, entry } of wanted.values()) {
    const places = written.get(source) ?? new Set<number>();
    const kept = new Set((idx.initteams.get(source) ?? []).map((row) => toInt(row[1])).filter((index) => index >= 0));
    const who = `${nodeLabel(model, comp)} takes ${plural(count, 'club')} from the final table of ${nodeLabel(model, source)}`;
    const unwritten = Array.from({ length: count }, (_, i) => i + 1).filter((place) => !places.has(place));
    const unkept = Array.from({ length: count }, (_, i) => i + 1).filter((place) => !kept.has(place - 1));
    if (places.size === 0) {
      add('error', 'entry.table-short', 'tasks', comp,
        `${who}, and no UpdateTable task of ${nodeLabel(model, source)} writes that table, so nobody is ever in it`, line(entry));
    } else if (unwritten.length > 0) {
      add('error', 'entry.table-short', 'tasks', comp,
        `${who}, and no UpdateTable task writes place ${unwritten.map(fmt).join(', ')} of it (it writes ${plural(places.size, 'place')})`, line(entry));
    } else if (unkept.length > 0) {
      add('error', 'entry.table-short', 'initteams', comp,
        `${who}, and initteams.txt has no row for place ${unkept.map(fmt).join(', ')} of it, so in the first season nobody comes from there`, line(entry));
    }
  }

  const tables = db?.tables;
  if (!tables) return;

  // --- [E] a nation that nations.txt does not have; [W] a nation with fewer clubs in the lists than asked for ---
  const nations = tables.get('nations');
  const nationAt = column(nations, 'nationid');
  const known = nations && nationAt !== -1 ? new Set(nations.rows.map((row) => toInt(row[nationAt]))) : null;
  // What a list of teamnationlinks.txt is, a men's or a women's or one of national teams, is
  // in leagues.txt. Without it nothing says which clubs a row can take, and the pool is not judged.
  const book = readNations({ tables });
  for (const entry of entries) {
    if (entry.rule.kind !== 'nation' || !groups.has(entry.target)) continue;
    const { nation, count } = entry.rule;
    if (known && !known.has(nation)) {
      add('error', 'entry.nation', 'tasks', entry.target,
        `FillFromSpecialTeamsWithNation on ${nodeLabel(model, entry.target)} asks for clubs of nation ${nation}, which is not in nations.txt`, line(entry));
      continue;
    }
    if (!book || book.pool === null) continue;
    const comp = compId(entry);
    const has = nationPool(model, book, comp, nation).length;
    if (has < count) {
      const lists = setting(model, comp, 'is_women_competition') === 'true' ? "women's" : "men's";
      add('warn', 'entry.pool-short', 'tasks', entry.target,
        `FillFromSpecialTeamsWithNation on ${nodeLabel(model, entry.target)} asks for ${plural(count, 'club')} of nation ${nation}, and the ${lists} club lists of teamnationlinks.txt have ${fmt(has)} of that nation`, line(entry));
    }
  }

  const teamLinks = tables.get('leagueteamlinks');
  if (!teamLinks) return;

  // --- [W] FillWithTeam names a club of a league that clubs go up or down from ---
  const teamAt = column(teamLinks, 'teamid');
  const leagueAt = column(teamLinks, 'leagueid');
  const moving = movingLeagues(model);
  if (teamAt !== -1 && leagueAt !== -1 && moving.size > 0) {
    const leagueOf = new Map<number, number>();
    for (const row of teamLinks.rows) leagueOf.set(toInt(row[teamAt]), toInt(row[leagueAt]));
    const perComp = new Map<number, { teams: number[]; leagues: Set<number>; first: Entry }>();
    for (const entry of entries) {
      if (entry.rule.kind !== 'team' || !groups.has(entry.target)) continue;
      const league = leagueOf.get(entry.rule.team);
      if (league === undefined || !moving.has(league)) continue;
      const comp = compId(entry);
      const found = perComp.get(comp) ?? { teams: [], leagues: new Set<number>(), first: entry };
      found.teams.push(entry.rule.team);
      found.leagues.add(league);
      perComp.set(comp, found);
    }
    for (const [comp, { teams, leagues, first }] of perComp) {
      add('warn', 'entry.fixed-mover', 'tasks', comp,
        `${nodeLabel(model, comp)} names ${plural(teams.length, 'club')} by FillWithTeam that ${teams.length === 1 ? 'plays' : 'play'} in a league clubs go up or down from (league ${[...leagues].join(', ')}). The rows never change: a club that changes division is still named next season.`,
        line(first));
    }
  }

  // --- the resolver: [E] places nobody comes to; [W] a row that can never seat anybody ---
  const seating = seatSeasonStart(model, stockStart(model, { tables }));
  const byGroup = new Map<number, EntryOutcome[]>();
  for (const row of seating.rows) byGroup.set(row.group, [...(byGroup.get(row.group) ?? []), row]);
  for (const [groupId, rows] of byGroup) {
    const group = seating.groups.get(groupId);
    if (!group) continue; // not a group that holds clubs: reported above
    // One whole league into the table of its league competition is the older rule's (league.clubs).
    const comp = compOf(model, groupId);
    const ownTable = rows.length === 1 && rows[0]!.rule.kind === 'league' && rows[0]!.rule.part === 0 && !rows[0]!.rule.inOrder
      && group.advanced.size === 0 && comp !== undefined && setting(model, comp.id, 'comp_type') === 'LEAGUE';
    const free = group.seats.filter((seat, i) => seat === null && !group.advanced.has(i)).length;
    if (group.settled && free > 0 && !ownTable) {
      const brought = rows.reduce((n, r) => n + r.seated.length, 0);
      add('error', 'entry.empty', 'tasks', groupId,
        `${nodeLabel(model, groupId)} has ${plural(group.seats.length, 'place')} and its fill tasks bring ${plural(brought, 'club')}${group.advanced.size > 0 ? `, with ${plural(group.advanced.size, 'place')} filled by advancement` : ''}: ${plural(free, 'place')} ${free === 1 ? 'has' : 'have'} nobody when the season starts`,
        rows[rows.length - 1]!.row + 1);
    }
    if (!group.settled && rows.every((r) => r.state !== 'bad')) {
      // Not seated, because a rule is not known. What the rows ask for at most is still known.
      let most = 0;
      for (const r of rows) {
        const asked = r.asked ?? (r.rule.kind === 'league' ? db.leagueSizes?.get(r.rule.league) : undefined);
        most = asked === undefined ? Infinity : most + asked;
      }
      const room = group.seats.length - group.advanced.size;
      if (most < room) {
        add('error', 'entry.empty', 'tasks', groupId,
          `${nodeLabel(model, groupId)} has ${plural(room, 'place')} to fill and its fill tasks ask for ${plural(most, 'club')} at most`, rows[rows.length - 1]!.row + 1);
      }
    }
    rows.forEach((row, i) => {
      if (row.state !== 'applied' || row.room > 0 || row.rule.kind === 'team') return;
      if (!rows.slice(0, i).every((earlier) => earlier.rule.kind === 'team')) return;
      add('warn', 'entry.dead', 'tasks', groupId,
        `${entryCells(row.rule).action} on ${nodeLabel(model, groupId)} can never seat anybody: every place is taken before it, by advancement or by rows that name their teams`, row.row + 1);
    });
  }

  // A group no fill task names at all: its clubs have to come by advancement. The game fills two kinds of competition
  // itself, and stock has no other group like this: its 11 pre-season tournaments and its 2 friendlies.
  for (const [groupId, group] of seating.groups) {
    if (byGroup.has(groupId) || group.kind === 'friendly') continue;
    if (compOf(model, groupId)?.level !== LEVEL.COMP) continue;
    const free = group.seats.filter((seat, i) => seat === null && !group.advanced.has(i)).length;
    if (free === 0) continue;
    add('error', 'entry.empty', 'tasks', groupId,
      `${nodeLabel(model, groupId)} has ${plural(group.seats.length, 'place')} and no fill task${group.advanced.size > 0 ? `, with ${plural(group.advanced.size, 'place')} filled by advancement` : ''}: ${free === group.seats.length ? 'nobody comes into it' : `${plural(free, 'place')} ${free === 1 ? 'has' : 'have'} nobody`} when the season starts`);
  }
}
