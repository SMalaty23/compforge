/**
 * Which club of the game is a club of the real world? (CLAUDE.md section 9.)
 *
 * Claude's design. A club is matched on its own (`auto`) only when its name and something
 * else agree: the country its league is in, its city, the year it was founded. Everything
 * that only looks alike goes on a review list, and a club with nothing alike is "not in
 * the game". What Samer decided by hand (`confirmed`, `rejected`) is never changed here.
 *
 * It is pure: the same world and the same game tables give the same result.
 */
import type { FcClub, FcIndex } from './fc.ts';
import { nationFor } from './fc.ts';
import { bestNameScore, fold, NAME_SCORE, nameForms, nameKeys, placeWords, similarity, type NameForms, type NameKind } from './names.ts';
import type { ClubMatch, MatchCandidate, WorldClub, WorldData } from './types.ts';

/** How a club of the game stands to a real club on one point. */
type Country = 'same' | 'unknown' | 'other';
type Point = 'same' | 'differs' | 'unknown';

export interface ClubResult {
  clubId: string;
  match: ClubMatch;
  candidates: MatchCandidate[];
}

export interface MatchRun {
  /** For every country of the world: the nation of the game it is, or null. */
  nations: { countryId: string; nationId: number | null }[];
  clubs: ClubResult[];
}

export interface MatchOptions {
  /** How many candidates to keep for a club. Default 5. */
  keep?: number;
}

const NAME_WORDS: Readonly<Record<NameKind, string>> = {
  same: 'same name',
  'same-words': 'same name but for the club words',
  'plus-place': 'same name but for the city',
  inside: 'one name is inside the other',
  similar: 'similar name',
  'shares-word': 'shares a word of the name',
};

/** Two city names are the same when they read the same but for accents, or nearly so ("Kobenhavn", "Kobenhaven"). */
function comparePoint(a: string | null, b: string | null): Point {
  if (a === null || b === null) return 'unknown';
  const x = fold(a);
  const y = fold(b);
  if (x === '' || y === '') return 'unknown';
  return x === y || similarity(x, y) >= 0.85 ? 'same' : 'differs';
}

interface Scored {
  club: FcClub;
  name: number;
  country: Country;
  city: Point;
  founded: Point;
  score: number;
  why: string;
  /** Sure enough to use without anybody looking. */
  sure: boolean;
}

function weigh(real: WorldClub, nation: number | null, fc: FcClub, realForms: readonly NameForms[]): Scored | null {
  const name = bestNameScore(realForms, fc.forms, placeWords(real.city, fc.city));
  const country: Country = fc.nationId === null || nation === null ? 'unknown' : fc.nationId === nation ? 'same' : 'other';
  const city = comparePoint(real.city, fc.city);
  const founded: Point = real.founded === null || fc.founded === null ? 'unknown' : real.founded === fc.founded ? 'same' : 'differs';
  const agree = (city === 'same' ? 1 : 0) + (founded === 'same' ? 1 : 0);
  const clash = (city === 'differs' ? 1 : 0) + (founded === 'differs' ? 1 : 0);
  const strong = name.score >= NAME_SCORE.strong;

  // Is it worth a look at all?
  let worthALook: boolean;
  // Another name, but the same country, city and year: the game has some clubs under a made-up name.
  if (name.kind === null) worthALook = country === 'same' && agree === 2;
  // One shared word is little ("United"): the city or the year has to say so too.
  else if (name.kind === 'shares-word') worthALook = country !== 'other' && agree >= 1;
  // Abroad only the very name counts, unless both the city and the year say it is another club.
  else if (country === 'other') worthALook = strong && clash < 2;
  else worthALook = true;
  if (!worthALook) return null;

  // Sure enough to use: the same name, and the country, the city or the year with it. A name
  // that is only inside the other ("Hoffenheim II") is never sure: it is often a second team.
  const sure =
    (country === 'same' && strong && clash < 2) ||
    (country === 'unknown' && strong && agree >= 1 && clash === 0) ||
    (strong && agree === 2);

  const raw =
    0.7 * name.score +
    (country === 'same' ? 0.15 : country === 'unknown' ? 0.05 : 0) +
    (city === 'same' ? 0.1 : city === 'differs' ? -0.05 : 0) +
    (founded === 'same' ? 0.05 : founded === 'differs' ? -0.05 : 0);
  const score = Math.round(Math.min(1, Math.max(0, raw)) * 1000) / 1000;

  const why = [
    name.kind === null ? 'another name' : NAME_WORDS[name.kind],
    country === 'same' ? 'same country' : country === 'other' ? `in another country in the game (${fc.leagueName})` : fc.nationId === null ? `in a league of no one country (${fc.leagueName})` : 'its country is not in the game',
    city === 'same' ? `same city (${fc.city})` : city === 'differs' ? `another city (${fc.city})` : null,
    founded === 'same' ? `both founded ${fc.founded}` : founded === 'differs' ? `founded ${fc.founded} in the game` : null,
  ].filter((part): part is string => part !== null).join('; ');

  return { club: fc, name: name.score, country, city, founded, score, why, sure };
}

/** The clubs that only ever play in women's competitions. */
function womenClubs(world: WorldData): Set<string> {
  const women = new Set<string>();
  const men = new Set<string>();
  for (const comp of world.competitions) {
    const into = comp.women ? women : men;
    for (const season of comp.seasons) {
      for (const club of season.clubs) into.add(club);
      for (const table of season.tables) for (const row of table.rows) into.add(row.clubId);
    }
  }
  for (const club of men) women.delete(club);
  return women;
}

const decided = (match: ClubMatch | null): match is ClubMatch => match !== null && (match.status === 'confirmed' || match.status === 'rejected');

export function matchWorld(world: WorldData, fc: FcIndex, options: MatchOptions = {}): MatchRun {
  const keep = options.keep ?? 5;
  const nations = world.countries.map((c) => ({ countryId: c.id, nationId: nationFor(c, fc.nations) }));
  const nationOf = new Map(nations.map((n) => [n.countryId, n.nationId]));
  const women = womenClubs(world);

  const scoredOf = new Map<string, Scored[]>();
  const results: ClubResult[] = [];
  for (const real of world.clubs) {
    const nation = real.countryId === null ? null : (nationOf.get(real.countryId) ?? null);
    const forms = [real.name, real.officialName, real.shortName]
      .filter((t): t is string => t !== null && t.trim() !== '')
      .map(nameForms)
      .filter((f, i, all) => f.full !== '' && all.findIndex((x) => x.full === f.full) === i);

    // Who could it be at all: a club that shares the start of a word, or one of its country.
    const pool = new Set<FcClub>(nation === null ? [] : (fc.byNation.get(nation) ?? []));
    for (const key of nameKeys(forms)) for (const club of fc.byKey.get(key) ?? []) pool.add(club);

    const isWomen = women.has(real.id);
    const scored: Scored[] = [];
    for (const club of pool) {
      if (club.women !== isWomen) continue;
      const s = weigh(real, nation, club, forms);
      if (s !== null) scored.push(s);
    }
    scored.sort((a, b) => b.score - a.score || a.club.teamId - b.club.teamId);
    scoredOf.set(real.id, scored);

    const candidates: MatchCandidate[] = scored.slice(0, keep).map((s) => ({ teamId: s.club.teamId, score: s.score, why: s.why }));
    if (decided(real.match)) {
      results.push({ clubId: real.id, match: real.match, candidates });
      continue;
    }
    // Several clubs of the game can fit ("TSG Hoffenheim" and "TSG Hoffenheim II" share a city
    // and a founding year). The one whose name fits best is taken; a tie is for somebody to look at.
    const allSure = scored.filter((s) => s.sure);
    const bestName = Math.max(0, ...allSure.map((s) => s.name));
    const sure = allSure.filter((s) => s.name === bestName);
    const best = scored[0];
    let match: ClubMatch;
    if (best === undefined) match = { status: 'none', teamId: null, score: null, why: null };
    else if (sure.length === 1) match = { status: 'auto', teamId: sure[0]!.club.teamId, score: sure[0]!.score, why: sure[0]!.why };
    else if (sure.length > 1) match = { status: 'review', teamId: best.club.teamId, score: best.score, why: `${sure.length} clubs of the game fit; ${best.why}` };
    else match = { status: 'review', teamId: best.club.teamId, score: best.score, why: best.why };
    results.push({ clubId: real.id, match, candidates });
  }

  // One club of the game is one club of a source: when two real clubs of the same source
  // land on it, the clearly better one keeps it and the other goes on the review list.
  const byId = new Map(world.clubs.map((c) => [c.id, c]));
  const claims = new Map<string, ClubResult[]>();
  for (const r of results) {
    if (r.match.teamId === null || r.match.status === 'review') continue;
    const key = `${byId.get(r.clubId)!.source}\n${r.match.teamId}`;
    const list = claims.get(key);
    if (list) list.push(r);
    else claims.set(key, [r]);
  }
  for (const list of claims.values()) {
    if (list.length < 2) continue;
    const taken = list.find((r) => r.match.status === 'confirmed');
    const autos = list.filter((r) => r.match.status === 'auto').sort((a, b) => (b.match.score ?? 0) - (a.match.score ?? 0));
    const winner = taken ?? (autos.length > 1 && autos[0]!.match.score === autos[1]!.match.score ? undefined : autos[0]);
    for (const r of autos) {
      if (r === winner) continue;
      const other = winner ?? autos.find((x) => x !== r)!;
      r.match = { ...r.match, status: 'review', why: `${byId.get(other.clubId)!.name} fits the same club of the game; ${r.match.why ?? ''}`.replace(/; $/, '') };
    }
  }
  return { nations, clubs: results };
}

/** A world with a run's results put in: what the store hands back after writing them. */
export function withMatches(world: WorldData, run: MatchRun): WorldData {
  const nationOf = new Map(run.nations.map((n) => [n.countryId, n.nationId]));
  const resultOf = new Map(run.clubs.map((r) => [r.clubId, r]));
  return {
    countries: world.countries.map((c) => ({ ...c, fcNationId: c.fcNationId ?? nationOf.get(c.id) ?? null })),
    competitions: world.competitions,
    clubs: world.clubs.map((c) => {
      const r = resultOf.get(c.id);
      return r ? { ...c, match: r.match, candidates: r.candidates } : c;
    }),
    // The national teams are not looked up here: a national team is matched to the game when it is made (national.ts).
    ...(world.nationalTeams !== undefined ? { nationalTeams: world.nationalTeams } : {}),
  };
}

export interface MatchCounts {
  clubs: number;
  /** `auto` and `confirmed`: in the game. */
  matched: number;
  review: number;
  /** `none` and `rejected`: not in the game. */
  missing: number;
  /** Nobody has looked yet. */
  unmatched: number;
}

export function countMatches(clubs: readonly Pick<WorldClub, 'match'>[]): MatchCounts {
  const out: MatchCounts = { clubs: clubs.length, matched: 0, review: 0, missing: 0, unmatched: 0 };
  for (const { match } of clubs) {
    if (match === null) out.unmatched++;
    else if (match.status === 'auto' || match.status === 'confirmed') out.matched++;
    else if (match.status === 'review') out.review++;
    else out.missing++;
  }
  return out;
}
