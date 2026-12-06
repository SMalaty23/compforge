/**
 * The pool of a designed competition (ENTRY.md §2.10, Samer's paper; CLAUDE.md §4B): the
 * clubs Samer adds for the nations its rows take clubs of. Samer decided on 5 Dec 2026 that
 * CompForge writes teamnationlinks.txt whole, "so that a CAF pool is a new league row plus a
 * row for each of its clubs".
 *
 * This file works out the two things from the design. The engine writes them (`addLeague`,
 * `addPool`). Nothing here knows React or the disk.
 *
 *  - The list is the competition's own: its id is the competition's asset id, as lists 1003
 *    and 1014 are the Libertadores' and the Sudamericana's. So the dry run takes its clubs
 *    first (`nationPool`).
 *  - Its row in leagues.txt is made like a stock list of clubs of the same kind, a
 *    competition's own first (stock: 1003). Its level is that list's. Its country is the
 *    nation that stands for the competition's confederation where nations.txt has one
 *    (CONMEBOL, 225, which the two CONMEBOL lists have; AFC, 226), else Rest of World (211),
 *    which the two Rest of World lists have. CAF, UEFA, CONCACAF and OFC have no such nation.
 *
 * All of that is Claude's reading of "look at what exists and copy it": no file says what a
 * list's country does.
 */
import {
  columnIndex, LEVEL, likeList, setting, toInt,
  type Db, type LeagueRowSpec, type Model, type PoolSpec,
} from '@compforge/engine';
import { partsOf, poolOf, type Design } from './design.ts';

/** `nationid` of "Rest of World" in nations.txt: the country of lists 76 and 2226. */
export const REST_OF_WORLD = 211;

export interface PoolPlan {
  /** Which of the design's competitions, counted from 0. */
  part: number;
  /** The list the clubs go under: the competition's asset id. */
  list: number;
  /** The list's row in leagues.txt, when the database does not have that league yet. */
  league: LeagueRowSpec | null;
  /** The rows of teamnationlinks.txt, or null when they cannot be worked out (`error` says why). */
  pool: PoolSpec | null;
  error: string | null;
}

/** A number an object carries itself in settings.txt, not one it takes from what it sits in. */
function ownSetting(model: Model, id: number, key: string): number | null {
  const row = model.rows.settings.find((r) => toInt(r[0]) === id && r[1] === key);
  const value = row ? toInt(row[2]) : NaN;
  return Number.isNaN(value) ? null : value;
}

/**
 * The confederation a competition sits under, as nations.txt numbers it, or null (a competition
 * of the root, or a confederation nothing gives the number of). It is the confederation's own
 * `confederation_id`, which is the number nations.txt has for its nations in every case stock
 * has. Stock's AFC carries no such row; there it is the confederation that nations.txt gives
 * the first nation under it.
 */
function confederationOf(db: Db, model: Model, comp: number): number | null {
  let node = model.nodes.get(comp);
  for (let guard = 0; node && guard < 8; guard++) {
    if (node.level === LEVEL.CONFED) {
      const own = ownSetting(model, node.id, 'confederation_id');
      if (own !== null) return own;
      const nations = db.tables.get('nations');
      const [idAt, confedAt] = nations ? [columnIndex(nations, 'nationid'), columnIndex(nations, 'confederation')] : [-1, -1];
      if (!nations || idAt === -1 || confedAt === -1) return null;
      for (const child of node.children) {
        const nation = model.nodes.get(child)?.level === LEVEL.NATION ? ownSetting(model, child, 'nation_id') : null;
        const row = nation === null ? undefined : nations.rows.find((r) => toInt(r[idAt]) === nation);
        const confed = row ? toInt(row[confedAt]) : NaN;
        if (!Number.isNaN(confed)) return confed;
      }
      return null;
    }
    node = model.nodes.get(node.parent);
  }
  return null;
}

/**
 * The country a new list gets: the one nation of nations.txt that has no country code and
 * belongs to the competition's confederation, else Rest of World, else null.
 */
function listCountry(db: Db, model: Model, comp: number): number | null {
  const nations = db.tables.get('nations');
  if (!nations) return null;
  const [idAt, isoAt, confedAt] = [columnIndex(nations, 'nationid'), columnIndex(nations, 'isocountrycode'), columnIndex(nations, 'confederation')];
  if (idAt === -1) return null;
  const confed = confederationOf(db, model, comp);
  if (confed !== null && isoAt !== -1 && confedAt !== -1) {
    const own = nations.rows.filter((r) => (r[isoAt] ?? '') === '' && toInt(r[confedAt]) === confed);
    if (own.length === 1) return toInt(own[0]![idAt]);
  }
  return nations.rows.some((r) => toInt(r[idAt]) === REST_OF_WORLD) ? REST_OF_WORLD : null;
}

/**
 * What one competition of a design writes for its pool, or null when it adds no club. `db` is
 * the database so far (with the leagues the project has written), `model` the model with the
 * competition in it, `comp` its object id there.
 */
export function poolPlanOf(db: Db, model: Model, design: Design, part: number, comp: number): PoolPlan | null {
  const clubs = poolOf(design, part);
  const made = partsOf(design)[part];
  if (clubs.length === 0 || made === undefined) return null;
  const list = made.number;
  const pool: PoolSpec = { list, clubs };
  // The database has a league of that number already: the rows go under it, and no row is written for it.
  if (db.leagueIds?.has(list)) return { part, list, league: null, pool, error: null };

  const women = setting(model, comp, 'is_women_competition') === 'true';
  const assetIds = new Set(model.rows.settings.filter((r) => r[1] === 'asset_id').map((r) => toInt(r[2])));
  const like = likeList(db, women, (id) => assetIds.has(id));
  if (like === null) {
    return { part, list, league: null, pool: null, error: `The database has no list of ${women ? "women's" : "men's"} clubs in teamnationlinks.txt to make this one like.` };
  }
  const leagues = db.tables.get('leagues')!;
  const likeRow = leagues.rows.find((r) => toInt(r[columnIndex(leagues, 'leagueid')]) === like)!;
  const level = toInt(likeRow[columnIndex(leagues, 'level')]);
  const country = listCountry(db, model, comp) ?? toInt(likeRow[columnIndex(leagues, 'countryid')]);
  const name = made.name.trim() === '' ? `List ${list}` : made.name.trim();
  return { part, list, league: { leagueId: list, like, countryId: country, level: Number.isNaN(level) ? 1 : level, name, clubs: [] }, pool, error: null };
}
