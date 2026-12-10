/**
 * Filler players (Samer, 10 Dec 2026: "also let it so if the teamm doesnt have a enough five it
 * filler players"): made-up players for the places of a squad that no real list fills.
 *
 * What is Samer's (his answers of 10 Dec 2026, CLAUDE.md §12):
 *  - a filler's first and last name come from two different real players of the team's country (the
 *    game's own players and the lists the scraper read from Wikipedia), never one real player's whole
 *    name, and his country is the team's; a country with no names to draw on borrows its region's
 *    ("Mixed names, team's country");
 *  - a short squad is filled up to 27 players for a club and 26 for a national team ("27 a club, 26 a
 *    national team");
 *  - a club made before gets fillers only on a button ("A button");
 *  - a national team's fillers are kept among the free agents, as its other made players are; a club's
 *    are not ("National teams' fillers").
 *
 * This file has the names. Where fillers stand is `layOverSquad` and `fillSquad` (squad.ts) for a club
 * and `nationalSquad` (national.ts) for a national team; they are rated like every made player
 * (`rateSquad`, PLAYERS.md). The rest here is Claude's, said rule by rule:
 *  1. A nation's names are the first and last names of the game's men of that nationality (`gender` 0:
 *     the game keeps its women players under the same nationalities) and of the players the world
 *     database's lists give that country (clubs' squad lists by the FIFA code they write, men's national
 *     teams' lists by their country), each real player once. A player known by one name ("Zizo") gives none.
 *  2. A nation with fewer than 20 first names or 20 last names of its own also takes its region's: the
 *     nations of the regional union the world database names for its national team (WAFU, SAFF ...),
 *     else of its confederation (nations.txt), else every player of the game. Its own names then weigh
 *     as much as all the borrowed ones together.
 *  3. A name is picked by the filler's player id: a first name and a last name, each as often as real
 *     players have it, that share no word and are not the whole name of a real player of the names used
 *     or of another filler of the project.
 *
 * Pure: the tables and the world arrive as data.
 */
import type { PlayerName } from './club.ts';
import { columnIndex, type Db } from './db.ts';
import { nationOfFifaCode } from './fifa.ts';
import { mix32 } from './made-players.ts';
import { splitName } from './squad.ts';
import { toInt } from './util.ts';
import { fcNations, nationFor } from './worlddb/fc.ts';
import { fold } from './worlddb/names.ts';
import type { WorldData } from './worlddb/types.ts';

/** How many players fillers make a club's squad up to (Samer, 10 Dec 2026: "27 a club"): the middle squad of the game's 611 club teams. */
export const FILLER_CLUB_SIZE = 27;

/** A real player's name as the game keeps names: what a filler's name is made of. */
export interface NameParts {
  first: string;
  last: string;
}

/** The names a nation's fillers are made from (`fillerNames`). */
export interface FillerNames {
  nation: number;
  /** First names and last names, each as often as the real players it comes from have it (and the nation's own weighted up when it borrows). */
  firsts: readonly string[];
  lasts: readonly string[];
  /** The whole names of the real players the names come from, folded: a filler never gets one. */
  taken: ReadonlySet<string>;
  /** How many real players of the nation itself the names come from. */
  own: number;
  /** Where the names it borrows come from, when it has too few of its own: its regional union (`WAFU`), its confederation, or the whole game. */
  borrowed: { from: 'region' | 'confederation' | 'game'; region: string | null; nations: number } | null;
}

/** A nation's own names suffice when they hold this many different first names and as many last names (Claude's). */
export const FILLER_NAMES_ENOUGH = 20;

/** The folded whole name of a player, as `taken` and a project's fillers keep it. */
export function fillerKey(name: Pick<PlayerName, 'first' | 'last'>): string {
  return fold(`${name.first} ${name.last}`);
}

const words = (text: string): string[] => fold(text).split(' ').filter((w) => w !== '');

/** A name that a filler can be made from: two parts, neither empty, that are not one name written twice ("Zizo Zizo"). */
function usable(name: NameParts): boolean {
  const first = name.first.trim();
  const last = name.last.trim();
  if (first === '' || last === '' || /[\t\r\n]/.test(first + last)) return false;
  return fold(first) !== fold(last);
}

function add(map: Map<number, NameParts[]>, seen: Map<number, Set<string>>, nation: number, name: NameParts): void {
  if (!usable(name)) return;
  const key = fillerKey(name);
  let keys = seen.get(nation);
  if (!keys) seen.set(nation, keys = new Set());
  if (keys.has(key)) return;
  keys.add(key);
  const list = map.get(nation);
  const parts = { first: name.first.trim(), last: name.last.trim() };
  if (list) list.push(parts);
  else map.set(nation, [parts]);
}

/**
 * The names of real players, by nation (rule 1): the game's players by `nationality`, then the world
 * database's clubs' squad lists by the FIFA code each player has, then its national teams' lists by
 * their country. A player who is on two of them counts once. Order: as the files have them.
 */
export function namesByNation(db: Db, world?: WorldData | null): Map<number, NameParts[]> {
  const out = new Map<number, NameParts[]>();
  const seen = new Map<number, Set<string>>();
  const players = db.tables.get('players');
  const names = db.tables.get('playernames');
  if (players && names) {
    const text = new Map<string, string>();
    const [nameId, nameText] = [columnIndex(names, 'nameid'), columnIndex(names, 'name')];
    for (const row of names.rows) text.set(row[nameId] ?? '', row[nameText] ?? '');
    const at = { nation: columnIndex(players, 'nationality'), first: columnIndex(players, 'firstnameid'), last: columnIndex(players, 'lastnameid'), gender: columnIndex(players, 'gender') };
    for (const row of players.rows) {
      const nation = toInt(row[at.nation]);
      // Men only: a filler is a man, and the game keeps its women players under the same nationalities (Algeria: 64 men, 8 women).
      if (Number.isNaN(nation) || (at.gender !== -1 && row[at.gender] !== '0')) continue;
      add(out, seen, nation, { first: text.get(row[at.first] ?? '') ?? '', last: text.get(row[at.last] ?? '') ?? '' });
    }
  }
  if (world) {
    const nations = fcNations(db);
    const byCode = new Map<string, number | null>();
    for (const club of world.clubs) {
      for (const p of club.squad) {
        const code = p.nation?.trim().toUpperCase() ?? '';
        if (code === '') continue;
        if (!byCode.has(code)) byCode.set(code, nationOfFifaCode(code, nations));
        const nation = byCode.get(code);
        if (nation !== null && nation !== undefined) add(out, seen, nation, splitName(p.name));
      }
    }
    for (const team of world.nationalTeams ?? []) {
      const nation = nationFor({ name: team.name, iso2: team.countryId.slice(0, 2), fcNationId: null }, nations);
      if (nation === null) continue;
      for (const p of team.squad) add(out, seen, nation, splitName(p.name));
    }
  }
  return out;
}

const distinct = (parts: readonly NameParts[], side: 'first' | 'last'): number => new Set(parts.map((p) => fold(p[side]))).size;
const enough = (parts: readonly NameParts[]): boolean => distinct(parts, 'first') >= FILLER_NAMES_ENOUGH && distinct(parts, 'last') >= FILLER_NAMES_ENOUGH;

/** Each nation's confederation, from nations.txt. */
function confederations(db: Db): Map<number, number> {
  const out = new Map<number, number>();
  const nations = db.tables.get('nations');
  if (!nations) return out;
  const [id, confed] = [columnIndex(nations, 'nationid'), columnIndex(nations, 'confederation')];
  if (id === -1 || confed === -1) return out;
  for (const row of nations.rows) out.set(toInt(row[id]), toInt(row[confed]));
  return out;
}

/** The nations of a nation's regional union, as the world database names one for its national team; null when it names none. */
function regionOf(db: Db, world: WorldData | null | undefined, nation: number): { region: string; nations: number[] } | null {
  const teams = world?.nationalTeams ?? [];
  if (teams.length === 0) return null;
  const all = fcNations(db);
  const zoneOf = new Map<number, string>();
  for (const team of teams) {
    const of = nationFor({ name: team.name, iso2: team.countryId.slice(0, 2), fcNationId: null }, all);
    const zone = team.zone?.trim() ?? '';
    if (of !== null && zone !== '') zoneOf.set(of, zone);
  }
  const zone = zoneOf.get(nation);
  if (zone === undefined) return null;
  return { region: zone, nations: [...zoneOf].filter(([n, z]) => n !== nation && z.toLowerCase() === zone.toLowerCase()).map(([n]) => n).sort((a, b) => a - b) };
}

/**
 * The names a nation's fillers are made from (rules 1 and 2). `byNation` is `namesByNation`, when the
 * caller has it already (it reads every player of the game); else it is read here, with the world when
 * one is given.
 */
export function fillerNames(db: Db, nation: number, options: { world?: WorldData | null; byNation?: ReadonlyMap<number, readonly NameParts[]> } = {}): FillerNames {
  const byNation = options.byNation ?? namesByNation(db, options.world);
  const own = [...(byNation.get(nation) ?? [])];
  const pool = (borrowed: readonly NameParts[], from: FillerNames['borrowed']): FillerNames => {
    // Its own names weigh as much as all the borrowed ones together (rule 2).
    const weight = own.length === 0 || borrowed.length === 0 ? 1 : Math.max(1, Math.round(borrowed.length / own.length));
    const firsts: string[] = [];
    const lasts: string[] = [];
    for (let i = 0; i < weight; i++) for (const p of own) firsts.push(p.first), lasts.push(p.last);
    for (const p of borrowed) firsts.push(p.first), lasts.push(p.last);
    return { nation, firsts, lasts, taken: new Set([...own, ...borrowed].map(fillerKey)), own: own.length, borrowed: from };
  };
  if (enough(own)) return pool([], null);

  const others = (nations: Iterable<number>): NameParts[] => [...nations].filter((n) => n !== nation).flatMap((n) => [...(byNation.get(n) ?? [])]);
  const region = regionOf(db, options.world, nation);
  if (region) {
    const borrowed = others(region.nations);
    if (enough([...own, ...borrowed])) return pool(borrowed, { from: 'region', region: region.region, nations: region.nations.length });
  }
  const confed = confederations(db);
  const mine = confed.get(nation);
  if (mine !== undefined && !Number.isNaN(mine)) {
    const nations = [...confed].filter(([n, c]) => c === mine && n !== nation).map(([n]) => n);
    const borrowed = others(nations);
    if (enough([...own, ...borrowed])) return pool(borrowed, { from: 'confederation', region: null, nations: nations.length });
  }
  const everyone = others(byNation.keys());
  return pool(everyone, { from: 'game', region: null, nations: byNation.size });
}

const PICK_SALT = 0x68e31da5;
const LAST_SALT = 0xb5297a4d;

/**
 * A filler's name (rule 3), picked by his player id: a first name and a last name of `names` that share
 * no word, and together are no real player's whole name (`names.taken`) and no other filler's (`used`,
 * folded as `fillerKey` folds them). The same id and the same names give the same name.
 */
export function fillerName(names: FillerNames, seed: number, used: { has(key: string): boolean } = new Set<string>()): PlayerName {
  const { firsts, lasts } = names;
  if (firsts.length > 0 && lasts.length > 0) {
    // A name another filler has is taken only when the names hold no other (a nation with very few).
    for (const avoidUsed of [true, false]) {
      for (let k = 0; k < 4096; k++) {
        const h = mix32((((seed ^ PICK_SALT) >>> 0) + Math.imul(k, 0x9e3779b1)) >>> 0);
        const first = firsts[h % firsts.length]!;
        const last = lasts[mix32((h ^ LAST_SALT) >>> 0) % lasts.length]!;
        const a = words(first);
        if (words(last).some((w) => a.includes(w))) continue;
        const key = fillerKey({ first, last });
        if (names.taken.has(key) || (avoidUsed && used.has(key))) continue;
        return { first, last };
      }
    }
  }
  // No names at all (players.txt is not loaded): a plain one that says what he is.
  return { first: 'Filler', last: String(seed) };
}
