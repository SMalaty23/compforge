/**
 * A league written into FET's database tables (CLAUDE.md §4B). Samer decided that
 * CompForge writes these rows itself: the league's row in `leagues`, and in
 * `leagueteamlinks` the clubs that play in it.
 *
 * Both are made the way he asks for anything new: look at what exists and copy it.
 *
 *  - `leagues`: the row of an existing league with four cells of its own (`leagueid`,
 *    `countryid`, `level`, `leaguename`). What the other columns do (`leaguetimeslice`,
 *    the scarf, banner, flag and crowd-card switches) is not known, so they are those of
 *    the league it is made like. Stock keeps the table in `leagueid` order; the new row
 *    goes where its id belongs.
 *  - `leagueteamlinks`: stock has exactly one row per team, so a club that plays in the
 *    new league is MOVED there. Its row stays where it is (the file is in `artificialkey`
 *    order, and the key does not change) and only its `leagueid` cell changes. Its table
 *    position, its form and its last-season cells stay as FET exported them (CONFIRMED,
 *    Samer: "leave them as they are").
 *
 * Nothing is changed in place. The database that comes back shares every table and every
 * row that was not touched with the one passed in, which stays what was read from disk
 * (CLAUDE.md §0.2).
 */
import { columnIndex, replaceTables, type Db, type Table } from './db.ts';
import { toInt } from './util.ts';

export interface LeagueRowSpec {
  /** The new league's id: the number tasks fill from, usually its competition's asset id. */
  leagueId: number;
  /** `leagueid` of an existing league. Its row is copied; only the four cells below are the new league's own. */
  like: number;
  /** `countryid`: the nation id of its country (Egypt: 111). */
  countryId: number;
  /** Tier inside its country: 1 is the top flight. */
  level: number;
  /** `leaguename`, the way FET lists leagues: "Egypt Premier League (1)". */
  name: string;
  /** Team ids of the clubs that play in it. Each one leaves the league it is in now. */
  clubs: readonly number[];
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

function fail(msg: string): never {
  throw new Error(`addLeague: ${msg}`);
}

function table(db: Db, name: string, why: string): Table {
  return db.tables.get(name) ?? fail(`${name}.txt is not loaded, ${why}`);
}

function column(t: Table, name: string): number {
  const i = columnIndex(t, name);
  return i === -1 ? fail(`${t.name}.txt has no "${name}" column`) : i;
}

/** The tables as they will be: `leagues` always, `leagueteamlinks` when a club moves. Checks everything first. */
function plan(db: Db, spec: LeagueRowSpec): Table[] {
  if (!isInt(spec.leagueId) || spec.leagueId < 1) fail(`the league id must be a whole number from 1, got ${JSON.stringify(spec.leagueId)}`);
  if (!isInt(spec.like)) fail(`"like" must be the id of an existing league, got ${JSON.stringify(spec.like)}`);
  if (!isInt(spec.countryId) || spec.countryId < 0) fail(`the country must be a nation id, got ${JSON.stringify(spec.countryId)}`);
  if (!isInt(spec.level) || spec.level < 1) fail(`the level must be 1 (the top flight) or more, got ${JSON.stringify(spec.level)}`);
  const name = typeof spec.name === 'string' ? spec.name.trim() : '';
  if (name === '') fail('the league needs a name for the leagues table');
  if (/[\t\r\n]/.test(name)) fail('the name contains a tab or a line break, which the table cannot hold');

  const leagues = table(db, 'leagues', 'so there is no row to copy');
  const at = { id: column(leagues, 'leagueid'), country: column(leagues, 'countryid'), level: column(leagues, 'level'), name: column(leagues, 'leaguename') };
  const own = leagues.rows.find((r) => toInt(r[at.id]) === spec.leagueId);
  if (own) fail(`league ${spec.leagueId} is already in leagues.txt (${own[at.name] ?? ''})`);
  const like = leagues.rows.find((r) => toInt(r[at.id]) === spec.like) ?? fail(`there is no league ${spec.like} in leagues.txt to make it like`);

  const row = [...like];
  row[at.id] = String(spec.leagueId);
  // The supplied FC 27 table has only leagueid. If the input exposes an assetid
  // as well, never inherit it from the league used as the template.
  const asset = columnIndex(leagues, 'assetid');
  if (asset >= 0) row[asset] = row[at.id]!;
  row[at.country] = String(spec.countryId);
  row[at.level] = String(spec.level);
  row[at.name] = name;
  // Stock is in leagueid order: the row goes in front of the first league with a higher id.
  const leagueRows = [...leagues.rows];
  const next = leagueRows.findIndex((r) => toInt(r[at.id]) > spec.leagueId);
  leagueRows.splice(next === -1 ? leagueRows.length : next, 0, row);
  const out: Table[] = [{ ...leagues, rows: leagueRows }];

  const clubs: readonly unknown[] = Array.isArray(spec.clubs) ? spec.clubs : fail('"clubs" must be a list of team ids');
  const wanted = new Set<number>();
  for (const club of clubs) {
    if (!isInt(club)) fail(`${JSON.stringify(club)} is not a team id`);
    if (wanted.has(club)) fail(`team ${club} is listed twice`);
    wanted.add(club);
  }
  if (wanted.size === 0) return out;

  const links = table(db, 'leagueteamlinks', 'so there are no club rows to move');
  const team = column(links, 'teamid');
  const league = column(links, 'leagueid');
  const found = new Map<number, number[]>();
  links.rows.forEach((r, i) => {
    const id = toInt(r[team]);
    if (!wanted.has(id)) return;
    const list = found.get(id);
    if (list) list.push(i);
    else found.set(id, [i]);
  });
  const linkRows = [...links.rows];
  for (const club of wanted) {
    const rows = found.get(club) ?? [];
    if (rows.length === 0) fail(`team ${club} has no row in leagueteamlinks.txt, so there is nothing to move`);
    if (rows.length > 1) fail(`team ${club} has ${rows.length} rows in leagueteamlinks.txt; a club is moved only when it has one`);
    const moved = [...linkRows[rows[0]!]!];
    moved[league] = String(spec.leagueId);
    linkRows[rows[0]!] = moved;
  }
  out.push({ ...links, rows: linkRows });
  return out;
}

/** Throws, with a message that says what to change, when the league cannot be written. */
export function checkLeague(db: Db, spec: LeagueRowSpec): void {
  plan(db, spec);
}

/**
 * The database with the league in it: its row in `leagues`, and its clubs moved to it in
 * `leagueteamlinks`. Everything is checked before anything is made, and `db` itself is
 * never changed.
 */
export function addLeague(db: Db, spec: LeagueRowSpec): Db {
  return replaceTables(db, plan(db, spec));
}
