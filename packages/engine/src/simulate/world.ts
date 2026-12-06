/**
 * What the simulator reads from the files before the first season: who is in which league,
 * how strong each club is, and how every competition ended last season.
 */
import { columnIndex, type Db, type Table } from '../db.ts';
import { indexes, setting, type Model } from '../model.ts';
import { toInt } from '../util.ts';
import type { NationBook, PoolRow, SeasonStart } from './types.ts';

/** The loaded tables by lower-case name: a database, or the part of one the validator is given. */
export interface Tables {
  tables: ReadonlyMap<string, Table>;
}

/**
 * `overallrating` of every club in teams.txt. That this column is the club's strength is
 * read off its name and its values; it is only used to tilt the random results.
 */
export function readRatings(db: Db): Map<number, number> {
  const out = new Map<number, number>();
  const teams = db.tables.get('teams');
  if (!teams) return out;
  const id = columnIndex(teams, 'teamid');
  const rating = columnIndex(teams, 'overallrating');
  if (id === -1 || rating === -1) return out;
  for (const row of teams.rows) {
    const team = toInt(row[id]);
    const value = toInt(row[rating]);
    if (!Number.isNaN(team) && !Number.isNaN(value)) out.set(team, value);
  }
  return out;
}

/**
 * The clubs of every league in table order, from leagueteamlinks.txt (CLAUDE.md §4B): by
 * `currenttableposition`, and in file order where two clubs share a place (a league with two
 * conferences counts its places twice).
 *
 * This is "the table as it stands" when the season starts, which is the order a pot is seated
 * by (CONFIRMED, Samer, 2 Dec 2026; CLAUDE.md §4.5). Where a league has not kicked off the
 * column is roughly alphabetical, so that is who gets the first places of a pot.
 */
export function readLeagues(db: Tables): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const links = db.tables.get('leagueteamlinks');
  if (!links) return out;
  const teamAt = columnIndex(links, 'teamid');
  const leagueAt = columnIndex(links, 'leagueid');
  const placeAt = columnIndex(links, 'currenttableposition');
  if (teamAt === -1 || leagueAt === -1) return out;
  const rows: { team: number; league: number; place: number; line: number }[] = [];
  links.rows.forEach((row, line) => {
    const team = toInt(row[teamAt]);
    const league = toInt(row[leagueAt]);
    if (Number.isNaN(team) || Number.isNaN(league)) return;
    const place = placeAt === -1 ? NaN : toInt(row[placeAt]);
    rows.push({ team, league, place: Number.isNaN(place) ? Infinity : place, line });
  });
  rows.sort((a, b) => a.place - b.place || a.line - b.line);
  for (const { team, league } of rows) {
    const list = out.get(league);
    if (list) list.push(team);
    else out.set(league, [team]);
  }
  return out;
}

/** initteams.txt as tables: for every competition, last season's places, champion first (CLAUDE.md §4.7). */
export function readTables(model: Model): Map<number, (number | null)[]> {
  const out = new Map<number, (number | null)[]>();
  for (const [comp, rows] of indexes(model).initteams) {
    const table: (number | null)[] = [];
    for (const row of rows) {
      const index = toInt(row[1]);
      const team = toInt(row[2]);
      if (Number.isNaN(index) || index < 0) continue;
      while (table.length <= index) table.push(null);
      table[index] = Number.isNaN(team) || team < 0 ? null : team;
    }
    out.set(comp, table);
  }
  return out;
}

/**
 * Which country a league and a club count for: `countryid` of leagues.txt, and the rows of
 * teamnationlinks.txt (`leagueid, teamid, nationid`). Undefined without leagues.txt.
 */
export function readNations(db: Tables): NationBook | undefined {
  const leagues = db.tables.get('leagues');
  if (!leagues) return undefined;
  const idAt = columnIndex(leagues, 'leagueid');
  const countryAt = columnIndex(leagues, 'countryid');
  if (idAt === -1 || countryAt === -1) return undefined;
  const womenAt = columnIndex(leagues, 'iswomencompetition');
  const internationalAt = columnIndex(leagues, 'isinternationalleague');
  const byLeague = new Map<number, number>();
  const lists = new Map<number, { women: boolean; international: boolean }>();
  for (const row of leagues.rows) {
    const league = toInt(row[idAt]);
    const country = toInt(row[countryAt]);
    if (!Number.isNaN(league) && !Number.isNaN(country)) byLeague.set(league, country);
    if (!Number.isNaN(league)) lists.set(league, { women: womenAt !== -1 && row[womenAt] === '1', international: internationalAt !== -1 && row[internationalAt] === '1' });
  }
  const special = new Map<number, { list: number; nation: number }>();
  let pool: PoolRow[] | null = null;
  const links = db.tables.get('teamnationlinks');
  if (links) {
    const listAt = columnIndex(links, 'leagueid');
    const teamAt = columnIndex(links, 'teamid');
    const nationAt = columnIndex(links, 'nationid');
    if (listAt !== -1 && teamAt !== -1 && nationAt !== -1) {
      pool = [];
      for (const row of links.rows) {
        const list = toInt(row[listAt]);
        const team = toInt(row[teamAt]);
        const nation = toInt(row[nationAt]);
        if (Number.isNaN(list) || Number.isNaN(team) || Number.isNaN(nation) || special.has(team)) continue;
        special.set(team, { list, nation });
        pool.push({ list, team, nation });
      }
    }
  }
  return { leagues: byLeague, special, pool, lists };
}

/**
 * The clubs of a nation that a competition can take with `FillFromSpecialTeamsWithNation`
 * (ENTRY.md §2.10), in the order the dry run takes them.
 *
 * Which clubs: CONFIRMED (Samer, 5 Dec 2026), every list of the competition's kind. A men's
 * competition searches the men's club lists (in stock 76, 1003 and 1014), a women's one the
 * women's (2226); a list of national teams (78, 2136) is never searched. What a list is comes
 * from its row in leagues.txt, so a list that is no league there is not searched either.
 *
 * In which order is in no file. The dry run's own reading, which Samer allowed the same day:
 * the clubs of the competition's own list first, the list whose id is the competition's asset
 * id (1003 for the Libertadores), then the clubs of the other lists, each in the order of the
 * file.
 */
export function nationPool(model: Model, book: NationBook, comp: number, nation: number): PoolRow[] {
  const women = setting(model, comp, 'is_women_competition') === 'true';
  const own = toInt(setting(model, comp, 'asset_id'));
  const rows = (book.pool ?? []).filter((row) => {
    if (row.nation !== nation) return false;
    const kind = book.lists.get(row.list);
    return kind !== undefined && !kind.international && kind.women === women;
  });
  return [...rows.filter((row) => row.list === own), ...rows.filter((row) => row.list !== own)];
}

/** What the first season starts from, as the files have it. */
export function stockStart(model: Model, db: Tables): SeasonStart {
  const nations = readNations(db);
  return { leagues: readLeagues(db), tables: readTables(model), ...(nations ? { nations } : {}) };
}
