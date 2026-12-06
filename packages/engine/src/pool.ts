/**
 * A nation's pool of clubs (ENTRY.md §2.10, Samer's paper; CLAUDE.md §4B): the rows of
 * teamnationlinks.txt, which a `FillFromSpecialTeamsWithNation` task takes its clubs from.
 * Samer decided on 5 Dec 2026 that CompForge writes the table whole, like the other tables,
 * "so that a CAF pool is a new league row plus a row for each of its clubs".
 *
 * The league row is `addLeague`'s (league.ts). This file writes the rows of the clubs:
 * `leagueid, teamid, nationid`, which are the list a club is under, the club, and the nation
 * it counts for.
 *
 * What the stock table shows, and what a new row keeps to:
 *  - a list is a league of leagues.txt (all six lists of stock are);
 *  - a nation is a row of nations.txt;
 *  - a team has one row at most (174 rows, 174 teams);
 *  - the table is in `teamid` order, so a new row goes where its team id belongs.
 * A new row names a team of teams.txt. Stock itself has two rows that do not (130000 and
 * 130001 in list 76); they stay as they are.
 *
 * What nobody knows, so nothing here decides it: whether a club of a pool has to play in the
 * league of its list. Stock has both. Every club of lists 1003, 1014 and 2226 plays in that
 * league; 12 clubs of list 76 play in a real league (the Welsh clubs of the English leagues,
 * the Canadian ones of MLS).
 *
 * Nothing is changed in place. The database that comes back shares every table but
 * teamnationlinks with the one passed in, which stays what was read from disk (CLAUDE.md §0.2).
 */
import { columnIndex, replaceTables, type Db, type Table } from './db.ts';
import type { Tables } from './simulate/world.ts';
import { toInt } from './util.ts';

/** A club of a pool: a team of teams.txt and the nation it counts for. */
export interface PoolClub {
  team: number;
  /** `nationid` of nations.txt (Morocco: 129). */
  nation: number;
}

export interface PoolSpec {
  /**
   * The list the rows go under: `leagueid` of teamnationlinks.txt. It is a league of
   * leagues.txt, so the list of a new competition has its row written first (`addLeague`). A
   * competition's own list has its asset id (stock: 1003 for the Libertadores).
   */
  list: number;
  /** The clubs, each with its nation. A team that already has a row cannot be given another. */
  clubs: readonly PoolClub[];
}

/** The three columns of teamnationlinks.txt. A table with another one is not written: what a new row needs there is not known. */
const COLUMNS: readonly string[] = ['leagueid', 'teamid', 'nationid'];

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function fail(msg: string): never {
  throw new Error(`addPool: ${msg}`);
}

function table(db: Db, name: string, why: string): Table {
  return db.tables.get(name) ?? fail(`${name}.txt is not loaded, ${why}`);
}

function column(t: Table, name: string): number {
  const i = columnIndex(t, name);
  return i === -1 ? fail(`${t.name}.txt has no "${name}" column`) : i;
}

function ids(t: Table, name: string): Set<number> {
  const at = column(t, name);
  const out = new Set<number>();
  for (const row of t.rows) {
    const id = toInt(row[at]);
    if (!Number.isNaN(id)) out.add(id);
  }
  return out;
}

/** teamnationlinks as it will be, or null when the pool has no club. Checks everything first. */
function plan(db: Db, spec: PoolSpec): Table | null {
  if (!isInt(spec.list) || spec.list < 1) fail(`the list must be a league id, got ${JSON.stringify(spec.list)}`);
  const clubs: readonly unknown[] = Array.isArray(spec.clubs) ? spec.clubs : fail('"clubs" must be a list of { team, nation }');
  const wanted = new Map<number, number>();
  for (const club of clubs) {
    if (!isRecord(club) || !isInt(club.team) || club.team < 1) fail(`${JSON.stringify(club)} is not a club of a pool: it needs a team id and a nation id`);
    if (!isInt(club.nation) || club.nation < 0) fail(`team ${club.team} needs the id of the nation it counts for, got ${JSON.stringify(club.nation)}`);
    if (wanted.has(club.team)) fail(`team ${club.team} is listed twice`);
    wanted.set(club.team, club.nation);
  }

  const links = table(db, 'teamnationlinks', 'so there is no table to write the clubs into');
  const at = { list: column(links, 'leagueid'), team: column(links, 'teamid'), nation: column(links, 'nationid') };
  const other = links.header.filter((name) => !COLUMNS.includes(name));
  if (other.length > 0) fail(`teamnationlinks.txt has ${other.length === 1 ? 'a column' : 'columns'} this version does not know (${other.join(', ')}); what a new row needs there is not known`);

  const lists = ids(table(db, 'leagues', 'so nothing says which lists there are'), 'leagueid');
  if (!lists.has(spec.list)) fail(`list ${spec.list} is not a league of leagues.txt. A list is a league there, so its row is written first`);
  if (wanted.size === 0) return null;

  const teams = ids(table(db, 'teams', 'so nothing says which teams there are'), 'teamid');
  const nations = ids(table(db, 'nations', 'so nothing says which nations there are'), 'nationid');
  for (const [team, nation] of wanted) {
    if (!teams.has(team)) fail(`team ${team} is not in teams.txt`);
    if (!nations.has(nation)) fail(`nation ${nation} is not in nations.txt`);
  }
  for (const row of links.rows) {
    const team = toInt(row[at.team]);
    if (wanted.has(team)) fail(`team ${team} already has a row in teamnationlinks.txt (list ${row[at.list] ?? ''}, nation ${row[at.nation] ?? ''}); a team has one row`);
  }

  // Stock is in teamid order: each row goes in front of the first team with a higher id.
  const rows = [...links.rows];
  for (const [team, nation] of [...wanted].sort((a, b) => a[0] - b[0])) {
    const row: string[] = links.header.map(() => '');
    row[at.list] = String(spec.list);
    row[at.team] = String(team);
    row[at.nation] = String(nation);
    const next = rows.findIndex((r) => toInt(r[at.team]) > team);
    rows.splice(next === -1 ? rows.length : next, 0, row);
  }
  return { ...links, rows };
}

/** Throws, with a message that says what to change, when the pool cannot be written. */
export function checkPool(db: Db, spec: PoolSpec): void {
  plan(db, spec);
}

/**
 * The database with the clubs of the pool in teamnationlinks, one row each. Everything is
 * checked before anything is made, and `db` itself is never changed. A pool with no club
 * gives `db` back as it is.
 */
export function addPool(db: Db, spec: PoolSpec): Db {
  const links = plan(db, spec);
  return links === null ? db : replaceTables(db, [links]);
}

/** A list of teamnationlinks.txt as leagues.txt has it. */
export interface PoolList {
  /** `leagueid`: the list's id in both tables. */
  list: number;
  name: string;
  /** Its teams are women's teams (`iswomencompetition`). */
  women: boolean;
  /** Its teams are national teams (`isinternationalleague`): a nation row never searches it. */
  international: boolean;
  /** How many rows of teamnationlinks.txt are under it. */
  rows: number;
}

/** Every league of leagues.txt that has rows in teamnationlinks.txt, in the order of leagues.txt. Empty when either table is missing. */
export function poolLists(db: Tables): PoolList[] {
  const leagues = db.tables.get('leagues');
  const links = db.tables.get('teamnationlinks');
  if (!leagues || !links) return [];
  const listAt = columnIndex(links, 'leagueid');
  const idAt = columnIndex(leagues, 'leagueid');
  if (listAt === -1 || idAt === -1) return [];
  const nameAt = columnIndex(leagues, 'leaguename');
  const womenAt = columnIndex(leagues, 'iswomencompetition');
  const internationalAt = columnIndex(leagues, 'isinternationalleague');
  const count = new Map<number, number>();
  for (const row of links.rows) {
    const list = toInt(row[listAt]);
    if (!Number.isNaN(list)) count.set(list, (count.get(list) ?? 0) + 1);
  }
  const out: PoolList[] = [];
  for (const row of leagues.rows) {
    const list = toInt(row[idAt]);
    const rows = count.get(list);
    if (rows === undefined) continue;
    out.push({
      list, rows, name: nameAt === -1 ? '' : (row[nameAt] ?? ''),
      women: womenAt !== -1 && row[womenAt] === '1', international: internationalAt !== -1 && row[internationalAt] === '1',
    });
  }
  return out;
}

/**
 * The stock list a new list's row in leagues.txt is made like (`addLeague`): a list of clubs
 * of the same kind, men's or women's, never one of national teams. A list that is a
 * competition's own comes first (`own` says which leagues are; stock: 1003, the Libertadores'),
 * then the others in the order of leagues.txt. Null when the tables have no such list.
 *
 * In stock the choice changes nothing but the two cells `addLeague` is given anyway (`level`
 * and `countryid`): the three men's lists (76, 1003, 1014) agree in every other cell, and the
 * women have one list (2226).
 */
export function likeList(db: Tables, women: boolean, own: (list: number) => boolean = () => false): number | null {
  const lists = poolLists(db).filter((l) => !l.international && l.women === women);
  return (lists.find((l) => own(l.list)) ?? lists[0])?.list ?? null;
}
