/**
 * A made player's abilities from a real FC 27 player of his position at his rating
 * (PLAYERS.md §4). Samer decided on 9 Dec 2026: a made league plays at the level of a league of
 * the game ("Like Saudi Pro League" for Egypt), and a made player's abilities come from "a real
 * player at his level". The rest is Claude's design, said rule by rule:
 *
 *  1. The level's clubs are rated by `teams.overallrating`; the made clubs take those ratings,
 *     strongest first, in the order they are made in, filled in evenly when the two leagues
 *     have another number of clubs (`filledIn`).
 *  2. A made player's target rating is his club's rating plus what the game's squads usually
 *     have at his place, with a small change of −2 to +2 made from his id (`placeTarget`).
 *     The eleven's targets are then nudged a point at a time until the club's overall, worked
 *     out from them (`teamRatings`), is its rating.
 *  3. His model player is a player of the men's club leagues of the game with the same main
 *     position and that rating (`modelPool`, `pickModel`), picked by the made player's id, and
 *     no two made players of a project share one. Where nobody free is rated so, the nearest is
 *     taken; `addClub` moves his attributes to the target.
 *
 * Pure: the tables arrive as data.
 */
import { SHEET_BENCH_END, SHEET_ELEVEN, type ClubPlayerSpec, type ClubSpec } from './club.ts';
import { columnIndex, type Db, type Table } from './db.ts';
import { attributesOf, formulaOf, overallOf, teamRatings, type FormationLines } from './ratings.ts';
import { plural, toInt } from './util.ts';

/** A 32-bit mix of a whole number: the same number gives the same result everywhere, and near numbers give far ones. */
export function mix32(n: number): number {
  let x = n >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
/** Two different numbers out of one id: one for his change of rating, one for his pick. */
const SPREAD_SALT = 0x2545f491;
const PICK_SALT = 0x5bd1e995;

/**
 * The men's club leagues of the game (PLAYERS.md §3.5): a league of leagues.txt that is not a
 * women's or an international one, of a nation that has a country code in nations.txt. Stock
 * has 34, with 611 teams. Left out are the national teams, Rest of World, the free agents, the
 * created players, the CONMEBOL lists, the youth, "FIFA Twist", 5v5 and the "Classic" teams.
 */
export function clubLeagueIds(db: Db): number[] {
  const leagues = db.tables.get('leagues');
  const nations = db.tables.get('nations');
  if (!leagues || !nations) return [];
  const at = (t: Table, name: string): number => columnIndex(t, name);
  const coded = new Set<number>();
  for (const row of nations.rows) if ((row[at(nations, 'isocountrycode')] ?? '').trim() !== '') coded.add(toInt(row[at(nations, 'nationid')]));
  const out: number[] = [];
  for (const row of leagues.rows) {
    if (row[at(leagues, 'iswomencompetition')] !== '0' || row[at(leagues, 'isinternationalleague')] !== '0') continue;
    if (coded.has(toInt(row[at(leagues, 'countryid')]))) out.push(toInt(row[at(leagues, 'leagueid')]));
  }
  return out;
}

/** A player a made player's abilities can come from. */
export interface PoolPlayer {
  playerId: number;
  /** His main position (`preferredposition1`). */
  position: number;
  /** What his attributes give at his position (`overallOf`): his overall without what a reputation adds. */
  rating: number;
  /** The club he plays for. */
  teamId: number;
}

export interface ModelPool {
  players: ReadonlyMap<number, PoolPlayer>;
  /** position -> rating -> player ids, lowest first. */
  byRating: ReadonlyMap<number, ReadonlyMap<number, readonly number[]>>;
}

const pools = new WeakMap<Table, { key: string; pool: ModelPool }>();

/**
 * The players of the men's club leagues, by position and rating. `without` are teams whose
 * players are no models: the clubs a project makes, which may play in a league that counts
 * (CompForge writes Egypt's league as a men's club league of a nation with a country code).
 * Kept per players table, so asking again costs nothing.
 */
export function modelPool(db: Db, without: ReadonlySet<number> = new Set()): ModelPool {
  const players = db.tables.get('players');
  const links = db.tables.get('teamplayerlinks');
  const leagueLinks = db.tables.get('leagueteamlinks');
  const empty: ModelPool = { players: new Map(), byRating: new Map() };
  if (!players || !links || !leagueLinks) return empty;
  const key = JSON.stringify([clubLeagueIds(db), [...without].sort((a, b) => a - b), links.rows.length, leagueLinks.rows.length]);
  const kept = pools.get(players);
  if (kept?.key === key) return kept.pool;

  const leagues = new Set(clubLeagueIds(db));
  const teamLeague = new Map<number, number>();
  for (const row of leagueLinks.rows) teamLeague.set(toInt(row[columnIndex(leagueLinks, 'teamid')]), toInt(row[columnIndex(leagueLinks, 'leagueid')]));
  const clubOf = new Map<number, number>();
  const [linkTeam, linkPlayer] = [columnIndex(links, 'teamid'), columnIndex(links, 'playerid')];
  for (const row of links.rows) {
    const team = toInt(row[linkTeam]);
    if (without.has(team) || !leagues.has(teamLeague.get(team) ?? NaN)) continue;
    const player = toInt(row[linkPlayer]);
    if (!clubOf.has(player)) clubOf.set(player, team);
  }
  const out = new Map<number, PoolPlayer>();
  const byRating = new Map<number, Map<number, number[]>>();
  const [idAt, positionAt] = [columnIndex(players, 'playerid'), columnIndex(players, 'preferredposition1')];
  for (const row of players.rows) {
    const playerId = toInt(row[idAt]);
    const teamId = clubOf.get(playerId);
    if (teamId === undefined) continue;
    const position = toInt(row[positionAt]);
    const rating = overallOf(attributesOf(players, row), position);
    if (rating === null || Number.isNaN(rating)) continue;
    out.set(playerId, { playerId, position, rating, teamId });
    let ratings = byRating.get(position);
    if (!ratings) byRating.set(position, ratings = new Map());
    const ids = ratings.get(rating);
    if (ids) ids.push(playerId);
    else ratings.set(rating, [playerId]);
  }
  for (const ratings of byRating.values()) for (const ids of ratings.values()) ids.sort((a, b) => a - b);
  const pool: ModelPool = { players: out, byRating };
  pools.set(players, { key, pool });
  return pool;
}

/**
 * The model player of a made player (PLAYERS.md §4.2): among the free players of the pool with
 * his position and his target rating, the one his id picks; where nobody free has that rating,
 * among those nearest to it (both sides at once). Null when the pool has nobody of the position.
 *
 * His id gives every candidate a score, and the highest wins ("rendezvous" hashing). So the
 * pick does not depend on who else is free: a player keeps his model as long as that player is
 * free, whatever other made players take, and a club rated again for the same rating gets the
 * same players back.
 */
export function pickModel(pool: ModelPool, position: number, target: number, seed: number, used: ReadonlySet<number>): PoolPlayer | null {
  const ratings = pool.byRating.get(position);
  if (!ratings || ratings.size === 0) return null;
  const key = mix32((seed ^ PICK_SALT) >>> 0);
  const score = (id: number): number => mix32((key ^ Math.imul(id, 0x9e3779b1)) >>> 0);
  for (let d = 0; d <= 99; d++) {
    let best: number | null = null;
    let bestScore = -1;
    for (const rating of d === 0 ? [target] : [target - d, target + d]) {
      for (const id of ratings.get(rating) ?? []) {
        if (used.has(id)) continue;
        const s = score(id);
        if (s > bestScore || (s === bestScore && id < best!)) {
          best = id;
          bestScore = s;
        }
      }
    }
    if (best !== null) return pool.players.get(best)!;
  }
  return null;
}

/** Where a made player stands in his squad: in the eleven, on the bench, or in reserve. */
export type SquadPlace = 'eleven' | 'bench' | 'reserve';

/**
 * What the game's squads usually have at each place against the team's overall (PLAYERS.md
 * §3.5: the medians over the 611 men's club teams of stock), in hundredths of a point.
 */
export const PLACE_OFFSET: Readonly<Record<SquadPlace, number>> = { eleven: 70, bench: -350, reserve: -860 };
/** How far a player's target is moved from that, either way, by his id: 2 points, in hundredths. */
export const TARGET_SPREAD = 200;
/** No target is set below or above these: the pool has players of every position at both ends. */
export const TARGET_MIN = 40;
export const TARGET_MAX = 92;

/** A made player's change of rating, −2.00 to +2.00 in hundredths, from his id. */
export function spreadOf(playerId: number): number {
  return (mix32((playerId ^ SPREAD_SALT) >>> 0) % (2 * TARGET_SPREAD + 1)) - TARGET_SPREAD;
}

/** A made player's target rating: his club's rating, plus the usual for his place, plus his change, rounded half up. */
export function placeTarget(clubRating: number, place: SquadPlace, playerId: number): number {
  const at = Math.floor((100 * clubRating + PLACE_OFFSET[place] + spreadOf(playerId) + 50) / 100);
  return Math.min(TARGET_MAX, Math.max(TARGET_MIN, at));
}

/** The team ratings of a league of the game (`teams.overallrating`), strongest first. */
export function leagueRatings(db: Db, leagueId: number): number[] {
  const teams = db.tables.get('teams');
  const links = db.tables.get('leagueteamlinks');
  if (!teams || !links) return [];
  const inLeague = new Set<number>();
  for (const row of links.rows) if (toInt(row[columnIndex(links, 'leagueid')]) === leagueId) inLeague.add(toInt(row[columnIndex(links, 'teamid')]));
  const out: number[] = [];
  for (const row of teams.rows) {
    if (!inLeague.has(toInt(row[columnIndex(teams, 'teamid')]))) continue;
    const rating = toInt(row[columnIndex(teams, 'overallrating')]);
    if (!Number.isNaN(rating)) out.push(rating);
  }
  return out.sort((a, b) => b - a);
}

/**
 * `n` ratings from `ratings` (strongest first), the first and the last as they are and the
 * ones between filled in evenly, rounded half up (PLAYERS.md §4.1). The same number of clubs
 * gives the ratings themselves.
 */
export function filledIn(ratings: readonly number[], n: number): number[] {
  const m = ratings.length;
  if (m === 0 || n <= 0) return [];
  if (n === 1) return [ratings[0]!];
  return Array.from({ length: n }, (_, i) => {
    // Place i of n on a scale of m, in whole hundredths of a step, so that nothing is lost to rounding.
    const scaled = Math.round((i * (m - 1) * 100) / (n - 1));
    const low = Math.floor(scaled / 100);
    const high = Math.min(m - 1, low + 1);
    const part = scaled - low * 100;
    return Math.floor((ratings[low]! * (100 - part) + ratings[high]! * part + 50) / 100);
  });
}

/** One made player as `rateSquad` sees him. */
export interface RatedPlayer {
  playerId: number;
  place: SquadPlace;
  /** The main position of the like-player he is laid over: his own. */
  position: number;
  target: number;
}

/** A club's sheet and formation, as `rateSquad` needs them. */
interface ClubShape {
  /** player id -> his first place on the sheet. */
  slot: Map<number, number>;
  /** player id -> `preferredposition1`. */
  position: Map<number, number>;
  /** The formation's position codes of places 0 to 10, and its lines. */
  codes: number[];
  lines: FormationLines;
  /** The players of places 0 to 10 of the sheet, -1 where the sheet names nobody. */
  eleven: number[];
}

function shapeOf(db: Db, like: number): ClubShape {
  const need = (name: string): Table => {
    const t = db.tables.get(name);
    if (!t) throw new Error(`rateSquad: ${name}.txt is not loaded`);
    return t;
  };
  const sheets = need('default_teamsheets');
  const formations = need('formations');
  const players = need('players');
  const links = need('teamplayerlinks');
  const sheet = sheets.rows.find((r) => toInt(r[columnIndex(sheets, 'teamid')]) === like);
  if (!sheet) throw new Error(`rateSquad: club ${like} has no team sheet`);
  const formation = formations.rows.find((r) => toInt(r[columnIndex(formations, 'teamid')]) === like);
  if (!formation) throw new Error(`rateSquad: club ${like} has no formation`);
  const slot = new Map<number, number>();
  const eleven: number[] = [];
  for (let i = 0; ; i++) {
    const at = columnIndex(sheets, `playerid${i}`);
    if (at === -1) break;
    const id = toInt(sheet[at]);
    if (i < SHEET_ELEVEN) eleven.push(id);
    if (id >= 0 && !slot.has(id)) slot.set(id, i);
  }
  const positionOf = positionsOf(players);
  const position = new Map<number, number>();
  const [linkTeam, linkPlayer] = [columnIndex(links, 'teamid'), columnIndex(links, 'playerid')];
  for (const r of links.rows) {
    if (toInt(r[linkTeam]) !== like) continue;
    const id = toInt(r[linkPlayer]);
    const at = positionOf.get(id);
    if (at !== undefined) position.set(id, at);
  }
  const codes = Array.from({ length: SHEET_ELEVEN }, (_, i) => toInt(formation[columnIndex(formations, `position${i}`)]));
  const count = (name: string): number => Number(formation[columnIndex(formations, name)] ?? 0) || 0;
  return { slot, position, codes, lines: { defenders: count('defenders'), midfielders: count('midfielders'), attackers: count('attackers') }, eleven };
}

/** Where each player of a made squad stands, by the like-club's sheet (as `addClub` seats them), with his position. */
export function squadPlaces(db: Db, spec: Pick<ClubSpec, 'like' | 'squad'>): { playerId: number; place: SquadPlace; position: number; slot: number }[] {
  const shape = shapeOf(db, spec.like);
  const firsts = new Set<number>();
  return spec.squad.map((p) => {
    const first = !firsts.has(p.like);
    firsts.add(p.like);
    const slot = first ? shape.slot.get(p.like) ?? -1 : -1;
    const place: SquadPlace = slot >= 0 && slot < SHEET_ELEVEN ? 'eleven' : slot >= SHEET_ELEVEN && slot < SHEET_BENCH_END ? 'bench' : 'reserve';
    return { playerId: p.playerId, place, position: shape.position.get(p.like) ?? NaN, slot };
  });
}

export interface RateOptions {
  pool: ModelPool;
  /** Model players that other made players have: nobody here gets one of them. */
  used: ReadonlySet<number>;
}

export interface RatedSquad {
  /** The squad with a model player and a target rating for every player whose position is rated. */
  squad: ClubPlayerSpec[];
  /** The club's ratings as worked out from the targets: its overall is the rating asked for, when that can be done. */
  ratings: ReturnType<typeof teamRatings>;
  /** Model players taken from another rating, because nobody free had his. */
  nearest: number;
  notes: string[];
}

/**
 * Every player of a made club with a target rating and a model player (PLAYERS.md §4.1, §4.2).
 * A player who has a model already, rated for the target he gets now, keeps it while it is in
 * the pool and free. The pick goes in the order of the squad, so the same squad, ratings and
 * free players give the same picks every time.
 */
export function rateSquad(db: Db, spec: Pick<ClubSpec, 'like' | 'squad'>, clubRating: number, options: RateOptions): RatedSquad {
  const shape = shapeOf(db, spec.like);
  const places = squadPlaces(db, spec);
  // A player of the tables (`existing`: a national team's players) keeps his abilities and his rating; only made players get a target.
  const target = new Map(places.filter((_p, i) => !spec.squad[i]!.existing).map((p) => [p.playerId, placeTarget(clubRating, p.place, p.playerId)]));
  const fixed = overallsOf(db, spec.squad.filter((p) => p.existing).map((p) => p.playerId));
  const ratingOf = (id: number): number => target.get(id) ?? fixed.get(id) ?? clubRating;

  // The eleven: the player at each of places 0 to 10, by the like-player the sheet names there.
  const firstOf = new Map<number, number>();
  for (const p of spec.squad) if (!firstOf.has(p.like)) firstOf.set(p.like, p.playerId);
  const eleven = shape.eleven.map((like, i) => ({ playerId: firstOf.get(like), code: shape.codes[i]! })).filter((e): e is { playerId: number; code: number } => e.playerId !== undefined);
  const rate = (): ReturnType<typeof teamRatings> => teamRatings(eleven.map((e) => ({ position: e.code, overall: ratingOf(e.playerId) })), shape.lines);
  // Nudge the made players of the eleven, a point at a time, until the club's overall is its rating: the player furthest below his mark first, or furthest above.
  const mark = (id: number): number => target.get(id)! * 100 - (100 * clubRating + PLACE_OFFSET.eleven);
  for (let guard = 0; guard < 200 && eleven.length > 0; guard++) {
    const now = rate().overall;
    if (now === clubRating) break;
    const up = now < clubRating;
    const movable = eleven.filter((e) => target.has(e.playerId) && (up ? target.get(e.playerId)! < TARGET_MAX : target.get(e.playerId)! > TARGET_MIN));
    if (movable.length === 0) break;
    movable.sort((a, b) => (up ? mark(a.playerId) - mark(b.playerId) : mark(b.playerId) - mark(a.playerId)) || a.playerId - b.playerId);
    const pick = movable[0]!.playerId;
    target.set(pick, target.get(pick)! + (up ? 1 : -1));
  }

  const used = new Set(options.used);
  let nearest = 0;
  let unrated = 0;
  const squad = spec.squad.map((p, i) => {
    if (p.existing) return p;
    const { model: _model, rating: _rating, ...rest } = p;
    const position = places[i]!.position;
    if (formulaOf(position) === null) {
      unrated++;
      return rest;
    }
    const want = target.get(p.playerId)!;
    const kept = p.model !== undefined && p.rating === want ? options.pool.players.get(p.model) : undefined;
    const model = kept && kept.position === position && !used.has(kept.playerId) ? kept : pickModel(options.pool, position, want, p.playerId, used);
    if (!model) {
      unrated++;
      return rest;
    }
    used.add(model.playerId);
    if (model.rating !== want) nearest++;
    return { ...rest, model: model.playerId, rating: want };
  });

  const notes: string[] = [];
  if (nearest > 0) {
    notes.push(`${plural(nearest, 'player')} ${nearest === 1 ? 'has' : 'have'} a model player of another rating, because nobody free of ${nearest === 1 ? 'his' : 'their'} position had ${nearest === 1 ? 'his' : 'theirs'}: the abilities are moved to it.`);
  }
  if (unrated > 0) notes.push(`${plural(unrated, 'player')} ${unrated === 1 ? 'keeps' : 'keep'} the like-player's abilities: nobody of ${unrated === 1 ? 'his' : 'their'} position is in the pool.`);
  return { squad, ratings: rate(), nearest, notes };
}

/** player id -> `overallrating`, for the players asked about that players.txt has. */
export function overallsOf(db: Db, ids: Iterable<number>): Map<number, number> {
  const out = new Map<number, number>();
  const players = db.tables.get('players');
  if (!players) return out;
  const wanted = new Set(ids);
  if (wanted.size === 0) return out;
  const [idAt, overallAt] = [columnIndex(players, 'playerid'), columnIndex(players, 'overallrating')];
  for (const row of players.rows) {
    const id = toInt(row[idAt]);
    if (wanted.has(id)) out.set(id, toInt(row[overallAt]));
  }
  return out;
}

const positions = new WeakMap<Table, Map<number, number>>();

/** player id -> his main position (`preferredposition1`), per players table. Kept, so asking again costs nothing. */
export function positionsOf(players: Table): ReadonlyMap<number, number> {
  let out = positions.get(players);
  if (out) return out;
  out = new Map();
  const [idAt, posAt] = [columnIndex(players, 'playerid'), columnIndex(players, 'preferredposition1')];
  for (const row of players.rows) out.set(toInt(row[idAt]), toInt(row[posAt]));
  positions.set(players, out);
  return out;
}

export interface ReplacedModel {
  teamId: number;
  playerId: number;
  /** The model player he had. */
  was: number;
  /** The one he has now; null when nobody of his position is in the pool, and he has the like-player's abilities. */
  now: number | null;
}

/**
 * Made players whose model player the files no longer have (PLAYERS.md §4.4: a title update
 * took him out of players.txt), or whose model plays another position than the like-player now,
 * with a new one picked the same way, at the rating they had. `pool` is only asked for when one
 * is needed. Everything else is as it was: a project that the files still fit comes back spec
 * for spec.
 */
export function refreshModels(db: Db, specs: readonly ClubSpec[], pool: ModelPool | (() => ModelPool)): { specs: ClubSpec[]; replaced: ReplacedModel[] } {
  const players = db.tables.get('players');
  if (!players) return { specs: [...specs], replaced: [] };
  const positionOf = positionsOf(players);
  let models: ModelPool | null = null;
  const poolNow = (): ModelPool => (models ??= typeof pool === 'function' ? pool() : pool);
  const used = new Set<number>();
  for (const spec of specs) for (const p of spec.squad) if (p.model !== undefined) used.add(p.model);
  const replaced: ReplacedModel[] = [];
  const out = specs.map((spec) => {
    let changed = false;
    const squad = spec.squad.map((p) => {
      if (p.model === undefined || p.rating === undefined) return p;
      const position = positionOf.get(p.like);
      if (position === undefined || positionOf.get(p.model) === position) return p;
      used.delete(p.model);
      const next = pickModel(poolNow(), position, p.rating, p.playerId, used);
      replaced.push({ teamId: spec.teamId, playerId: p.playerId, was: p.model, now: next?.playerId ?? null });
      changed = true;
      if (!next) {
        const { model: _m, rating: _r, ...rest } = p;
        return rest;
      }
      used.add(next.playerId);
      return { ...p, model: next.playerId };
    });
    return changed ? { ...spec, squad } : spec;
  });
  return { specs: out, replaced };
}

/** The names players go by (the one they are known by, else first and last name), from players.txt and playernames.txt. */
export function namesOfPlayers(db: Db, ids: Iterable<number>): Map<number, string> {
  const out = new Map<number, string>();
  const players = db.tables.get('players');
  const names = db.tables.get('playernames');
  if (!players || !names) return out;
  const wanted = new Set(ids);
  const text = new Map<string, string>();
  for (const r of names.rows) text.set(r[columnIndex(names, 'nameid')] ?? '', r[columnIndex(names, 'name')] ?? '');
  const at = (name: string): number => columnIndex(players, name);
  for (const r of players.rows) {
    const id = toInt(r[at('playerid')]);
    if (!wanted.has(id)) continue;
    const common = text.get(r[at('commonnameid')] ?? '') ?? '';
    out.set(id, common !== '' ? common : `${text.get(r[at('firstnameid')] ?? '') ?? ''} ${text.get(r[at('lastnameid')] ?? '') ?? ''}`.trim());
  }
  return out;
}
