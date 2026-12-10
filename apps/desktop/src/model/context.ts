/**
 * Everything the screens read from: the compdata model plus the few database tables the
 * UI needs, indexed once. Pure data, no React and no disk, so the same code runs in the
 * app and in the tests.
 *
 * Column names are the FET export's own (CLAUDE.md section 4B). A table or a column that
 * is not there simply leaves its lookup empty: the screens then show ids instead of names.
 */
import { columnIndex, toInt, type Db, type Model, type NationGroup, type Table } from '@compforge/engine';

/** One row of leagues.txt. `id` is the league id that tasks and the pyramid settings use. */
export interface League {
  id: number;
  /** Tier inside its country: 1 is the top flight. */
  level: number;
  countryId: number;
  /** leagues.txt `leaguename`, e.g. "England Premier League (1)". Only a fallback: names come from the language strings. */
  name: string;
  women: boolean;
  /** `isinternationalleague`: the league of the national teams (stock has two, one of them the women's). */
  international: boolean;
}

export interface Team {
  id: number;
  /** teams.txt `teamname`. Only a fallback: names come from the language strings. */
  name: string;
  /** Club colours as CSS `rgb(...)`, or null when the row has none. */
  color1: string | null;
  color2: string | null;
  overall: number | null;
}

/** One row of leagueteamlinks.txt: a club in its league this season. */
export interface LeagueLink {
  teamId: number;
  leagueId: number;
  /**
   * `currenttableposition`: the club's place in its league as FET exported it. It is not always
   * 1 to n (MLS and Argentina's league count 1 to 15 twice, one run per conference), and before a
   * league has kicked off it is not alphabetical either.
   */
  position: number;
  /** `previousyeartableposition`, in the league named by `prevLeagueId`. */
  prevPosition: number;
  prevLeagueId: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export interface Nation {
  id: number;
  name: string;
  /** nations.txt `confederation`, the same number as the compdata `confederation_id` setting. */
  confederation: number;
  iso: string;
}

export interface Ctx {
  model: Model;
  db: Db;
  leagues: Map<number, League>;
  teams: Map<number, Team>;
  /** Clubs of a league in table order. */
  links: Map<number, LeagueLink[]>;
  nations: Map<number, Nation>;
  /**
   * Local display names by string id, from the project file (CLAUDE.md section 4.9).
   * They fix what CompForge shows, not what the game shows. Empty in M1.
   */
  nameOverrides: ReadonlyMap<string, string>;
  /** The groups of nations the project makes (Samer, 9 Dec 2026: "sort them"). The confederations and "Arab" are every project's (`builtInGroups`). */
  groups: readonly NationGroup[];
  /** Scratch space for derived values. Dropped with the context, so it never outlives its data. */
  cache: Map<string, unknown>;
}

function columns<K extends string>(table: Table | undefined, names: readonly K[]): { rows: string[][]; at: Record<K, number> } | null {
  if (!table) return null;
  const at = {} as Record<K, number>;
  for (const n of names) at[n] = columnIndex(table, n);
  return { rows: table.rows, at };
}

const int = (row: readonly string[], col: number): number => (col === -1 ? NaN : toInt(row[col]));
const num = (row: readonly string[], col: number): number => {
  const n = int(row, col);
  return Number.isNaN(n) ? 0 : n;
};

function rgb(row: readonly string[], r: number, g: number, b: number): string | null {
  const parts = [int(row, r), int(row, g), int(row, b)];
  return parts.every((p) => p >= 0 && p <= 255) ? `rgb(${parts.join(', ')})` : null;
}

function readLeagues(db: Db): Map<number, League> {
  const out = new Map<number, League>();
  const t = columns(db.tables.get('leagues'), ['leagueid', 'level', 'countryid', 'leaguename', 'iswomencompetition', 'isinternationalleague']);
  if (!t) return out;
  for (const row of t.rows) {
    const id = int(row, t.at.leagueid);
    if (Number.isNaN(id)) continue;
    out.set(id, {
      id,
      level: int(row, t.at.level),
      countryId: int(row, t.at.countryid),
      name: t.at.leaguename === -1 ? '' : (row[t.at.leaguename] ?? ''),
      women: t.at.iswomencompetition !== -1 && row[t.at.iswomencompetition] === '1',
      international: t.at.isinternationalleague !== -1 && row[t.at.isinternationalleague] === '1',
    });
  }
  return out;
}

function readTeams(db: Db): Map<number, Team> {
  const out = new Map<number, Team>();
  const t = columns(db.tables.get('teams'), [
    'teamid', 'teamname', 'overallrating',
    'teamcolor1r', 'teamcolor1g', 'teamcolor1b', 'teamcolor2r', 'teamcolor2g', 'teamcolor2b',
  ]);
  if (!t) return out;
  for (const row of t.rows) {
    const id = int(row, t.at.teamid);
    if (Number.isNaN(id)) continue;
    const overall = int(row, t.at.overallrating);
    out.set(id, {
      id,
      name: t.at.teamname === -1 ? '' : (row[t.at.teamname] ?? ''),
      color1: rgb(row, t.at.teamcolor1r, t.at.teamcolor1g, t.at.teamcolor1b),
      color2: rgb(row, t.at.teamcolor2r, t.at.teamcolor2g, t.at.teamcolor2b),
      overall: Number.isNaN(overall) ? null : overall,
    });
  }
  return out;
}

function readLinks(db: Db): Map<number, LeagueLink[]> {
  const out = new Map<number, LeagueLink[]>();
  const t = columns(db.tables.get('leagueteamlinks'), [
    'teamid', 'leagueid', 'currenttableposition', 'previousyeartableposition', 'prevleagueid',
    'nummatchesplayed', 'points', 'homewins', 'awaywins', 'homedraws', 'awaydraws', 'homelosses', 'awaylosses',
    'homegf', 'awaygf', 'homega', 'awayga',
  ]);
  if (!t) return out;
  for (const row of t.rows) {
    const teamId = int(row, t.at.teamid);
    const leagueId = int(row, t.at.leagueid);
    if (Number.isNaN(teamId) || Number.isNaN(leagueId)) continue;
    const link: LeagueLink = {
      teamId,
      leagueId,
      position: int(row, t.at.currenttableposition),
      prevPosition: int(row, t.at.previousyeartableposition),
      prevLeagueId: int(row, t.at.prevleagueid),
      played: num(row, t.at.nummatchesplayed),
      won: num(row, t.at.homewins) + num(row, t.at.awaywins),
      drawn: num(row, t.at.homedraws) + num(row, t.at.awaydraws),
      lost: num(row, t.at.homelosses) + num(row, t.at.awaylosses),
      goalsFor: num(row, t.at.homegf) + num(row, t.at.awaygf),
      goalsAgainst: num(row, t.at.homega) + num(row, t.at.awayga),
      points: num(row, t.at.points),
    };
    const list = out.get(leagueId);
    if (list) list.push(link);
    else out.set(leagueId, [link]);
  }
  // Table order. Clubs with the same position (two conferences in one league) keep file order.
  const rank = (l: LeagueLink): number => (Number.isNaN(l.position) ? Infinity : l.position);
  for (const list of out.values()) {
    const order = new Map(list.map((l, i) => [l, i]));
    list.sort((a, b) => rank(a) - rank(b) || order.get(a)! - order.get(b)!);
  }
  return out;
}

function readNations(db: Db): Map<number, Nation> {
  const out = new Map<number, Nation>();
  const t = columns(db.tables.get('nations'), ['nationid', 'nationname', 'confederation', 'isocountrycode']);
  if (!t) return out;
  for (const row of t.rows) {
    const id = int(row, t.at.nationid);
    if (Number.isNaN(id)) continue;
    out.set(id, {
      id,
      name: t.at.nationname === -1 ? '' : (row[t.at.nationname] ?? ''),
      confederation: int(row, t.at.confederation),
      iso: t.at.isocountrycode === -1 ? '' : (row[t.at.isocountrycode] ?? ''),
    });
  }
  return out;
}

export function createCtx(model: Model, db: Db, nameOverrides: ReadonlyMap<string, string> = new Map(), groups: readonly NationGroup[] = []): Ctx {
  return {
    model,
    db,
    leagues: readLeagues(db),
    teams: readTeams(db),
    links: readLinks(db),
    nations: readNations(db),
    nameOverrides,
    groups,
    cache: new Map(),
  };
}

/** Compute once per context. `key` must name the value and its arguments. */
export function cached<T>(ctx: Ctx, key: string, make: () => T): T {
  if (ctx.cache.has(key)) return ctx.cache.get(key) as T;
  const value = make();
  ctx.cache.set(key, value);
  return value;
}
