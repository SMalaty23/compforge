/**
 * The matcher against the game's own clubs (the reference export). The clubs it is asked
 * about are clubs of the game under their own names, or made up: every expectation is
 * worked out from the tables, so a title update that renames a club does not turn it red.
 */
import { describe, expect, it } from 'vitest';
import { countMatches, fcIndex, mappedTeam, matchWorld, nationFor, withMatches, type FcClub, type FcIndex, type WorldClub, type WorldData } from '../src/index.ts';
import { club, competition, country, loadWorldDb, season } from './worlddb-helpers.ts';

const fc: FcIndex = fcIndex(loadWorldDb());
const countryId = (c: FcClub): string | null => (c.nationId === null ? null : `N${c.nationId}`);
const countries = fc.nations.filter((n) => n.iso2 !== null).map((n) => country(`N${n.nationId}`, n.name, { iso2: n.iso2, fcNationId: n.nationId }));

/** Every club of the game as a real club: its shown name, and its city, year and country when `full`. */
function selfWorld(full: boolean): WorldData {
  const clubs = fc.clubs.map((c) => club(String(c.teamId), c.name, countryId(c), full ? { city: c.city, founded: c.founded } : {}));
  const ids = (women: boolean): string[] => fc.clubs.filter((c) => c.women === women).map((c) => String(c.teamId));
  return {
    countries,
    clubs,
    competitions: [competition('men', 'Men', null, [season(2026, ids(false))]), competition('women', 'Women', null, [season(2026, ids(true))], { women: true })],
  };
}

const ownTeam = (c: WorldClub): number => Number(c.id.slice('test:'.length));

/** A world of a few clubs, all men's unless a women's competition lists them. */
function worldOf(clubs: WorldClub[], women: string[] = []): WorldData {
  return { countries, clubs, competitions: women.length === 0 ? [] : [competition('w', 'Women', null, [season(2026, women)], { women: true })] };
}

function matchOne(c: WorldClub, women = false): WorldClub {
  const world = worldOf([c], women ? [c.id.slice('test:'.length)] : []);
  return withMatches(world, matchWorld(world, fc)).clubs[0]!;
}

/** A men's club of a real country whose name no other club of the game shares a word with: safe to play with. */
const loner: FcClub = (() => {
  const found = fc.clubs.find((c) => {
    if (c.women || c.nationId === null || c.city === null || c.founded === null) return false;
    const words = new Set(c.forms.flatMap((f) => f.words));
    return ![...fc.clubs].some((o) => o !== c && o.forms.some((f) => f.words.some((w) => words.has(w))));
  });
  if (!found) throw new Error('no club with a name of its own in the reference export');
  return found;
})();

describe('the game side of the match', () => {
  it('lists clubs, not national teams', () => {
    expect(fc.clubs.length).toBeGreaterThan(700);
    expect(fc.clubs.length).toBe(fc.byTeam.size);
    const db = loadWorldDb();
    const leagues = db.tables.get('leagues')!;
    const at = (name: string): number => leagues.header.indexOf(name);
    const international = new Set(leagues.rows.filter((r) => r[at('isinternationalleague')] === '1').map((r) => Number(r[at('leagueid')])));
    expect(international.size).toBeGreaterThan(0);
    expect(fc.clubs.filter((c) => international.has(c.leagueId))).toEqual([]);
    expect(fc.clubs.some((c) => c.women)).toBe(true);
    // A league of no real country (Rest of World) says nothing about where its clubs are from.
    expect(fc.clubs.some((c) => c.nationId === null && c.city !== null)).toBe(true);
    for (const c of fc.clubs) expect(c.forms.length, c.name).toBeGreaterThan(0);
  });

  it('finds the nation of a country by its ISO code, and by its name where the code is shared', () => {
    const egypt = fc.nations.find((n) => n.iso2 === 'EG')!;
    expect(egypt.nationId).toBe(111);
    expect(nationFor({ name: 'Egypt', iso2: 'EG', fcNationId: null }, fc.nations)).toBe(111);
    expect(nationFor({ name: 'whatever the source calls it', iso2: 'eg', fcNationId: null }, fc.nations)).toBe(111);
    // GB is four nations in nations.txt: the name decides.
    const british = fc.nations.filter((n) => n.iso2 === 'GB');
    expect(british.length).toBe(4);
    for (const n of british) expect(nationFor({ name: n.name, iso2: 'GB', fcNationId: null }, fc.nations)).toBe(n.nationId);
    expect(nationFor({ name: 'Great Britain', iso2: 'GB', fcNationId: null }, fc.nations)).toBe(null);
    expect(nationFor({ name: 'Nowhere', iso2: 'ZZ', fcNationId: null }, fc.nations)).toBe(null);
    expect(nationFor({ name: egypt.name, iso2: null, fcNationId: null }, fc.nations)).toBe(111);
    // What a bundle or Samer said stands, as long as the game has that nation.
    expect(nationFor({ name: 'Nowhere', iso2: 'ZZ', fcNationId: 111 }, fc.nations)).toBe(111);
    expect(nationFor({ name: 'Egypt', iso2: 'EG', fcNationId: 999_999 }, fc.nations)).toBe(null);
  });

  it('has no club in Egypt: every Egyptian club is new to the game', () => {
    expect(fc.byNation.get(111)).toBeUndefined();
  });
});

describe('matching real clubs to the game', () => {
  it('finds every club of the game under its own name, city, year and country', () => {
    const world = selfWorld(true);
    const after = withMatches(world, matchWorld(world, fc));
    // Two clubs that are the same in every point cannot be told apart, and must not be guessed.
    const twin = (c: FcClub): string => [c.women, c.nationId, c.forms[0]!.full, c.city, c.founded].join('|');
    const twins = new Map<string, number>();
    for (const c of fc.clubs) twins.set(twin(c), (twins.get(twin(c)) ?? 0) + 1);
    let unique = 0;
    for (const real of after.clubs) {
      const own = fc.byTeam.get(ownTeam(real))!;
      if (twins.get(twin(own)) === 1) {
        unique++;
        expect(real.match, own.name).toMatchObject({ status: 'auto', teamId: own.teamId });
      } else {
        expect(real.match?.status, own.name).toBe('review');
      }
    }
    expect(unique).toBeGreaterThan(fc.clubs.length - 10);
  });

  it('never takes a wrong club on the name alone', () => {
    const world = selfWorld(false);
    const after = withMatches(world, matchWorld(world, fc));
    const counts = countMatches(after.clubs);
    expect(counts.missing).toBe(0);
    for (const real of after.clubs) {
      const own = fc.byTeam.get(ownTeam(real))!;
      // Sure only where the league says which country the club is in.
      if (real.match?.status === 'auto') {
        expect(real.match.teamId, own.name).toBe(own.teamId);
        expect(own.nationId, own.name).not.toBe(null);
      } else {
        expect(real.match?.status, own.name).toBe('review');
        expect(real.candidates.map((c) => c.teamId), own.name).toContain(own.teamId);
      }
    }
    expect(counts.matched).toBeGreaterThan(600);
  });

  it('says "not in the game" for a club nothing looks like', () => {
    const made = matchOne(club('x', 'Zzyzx Qwertyuiop', 'N111', { city: 'Xanadu', founded: 1901 }));
    expect(made.match).toEqual({ status: 'none', teamId: null, score: null, why: null });
    expect(made.candidates).toEqual([]);
    expect(mappedTeam(made)).toBe(null);
  });

  it('takes a name with club words, and a name with the city, as the same club', () => {
    const base = { city: loner.city, founded: loner.founded };
    for (const name of [`FC ${loner.name}`, loner.name.toUpperCase(), `${loner.name} ${loner.city}`]) {
      const real = matchOne(club('x', name, countryId(loner), base));
      expect(real.match, name).toMatchObject({ status: 'auto', teamId: loner.teamId });
      expect(mappedTeam(real)).toBe(loner.teamId);
    }
  });

  it('sends a second team to the review list instead of matching it to the first team', () => {
    const real = matchOne(club('x', `${loner.name} II`, countryId(loner), { city: loner.city, founded: loner.founded }));
    expect(real.match).toMatchObject({ status: 'review', teamId: loner.teamId });
    expect(real.match?.why).toContain('one name is inside the other');
    expect(mappedTeam(real)).toBe(null);
  });

  it('does not match a club abroad on its name when the city and the year say it is another club', () => {
    const elsewhere = fc.nations.find((n) => n.iso2 !== null && n.nationId !== loner.nationId)!;
    const other = matchOne(club('x', loner.name, `N${elsewhere.nationId}`, { city: 'Xanadu', founded: (loner.founded ?? 1900) + 7 }));
    expect(other.match?.status).toBe('none');
    // The very same club listed under another country (a club that plays in its neighbour's league) is found.
    const same = matchOne(club('x', loner.name, `N${elsewhere.nationId}`, { city: loner.city, founded: loner.founded }));
    expect(same.match).toMatchObject({ status: 'auto', teamId: loner.teamId });
    expect(same.match?.why).toContain('in another country in the game');
    // With nothing but the name it is for somebody to look at.
    const bare = matchOne(club('x', loner.name, `N${elsewhere.nationId}`));
    expect(bare.match).toMatchObject({ status: 'review', teamId: loner.teamId });
  });

  it('puts a club the game has under another name on the review list when country, city and year agree', () => {
    const real = matchOne(club('x', 'Zzyzx Qwertyuiop', countryId(loner), { city: loner.city, founded: loner.founded }));
    expect(real.match?.status).toBe('review');
    expect(real.candidates.map((c) => c.teamId)).toContain(loner.teamId);
    expect(real.candidates.find((c) => c.teamId === loner.teamId)?.why).toContain('another name');
  });

  it("keeps men's and women's clubs of one name apart", () => {
    const key = (c: FcClub): string => `${c.nationId}|${c.forms[0]!.full}`;
    const men = new Map(fc.clubs.filter((c) => !c.women && c.nationId !== null).map((c) => [key(c), c]));
    const pairs = fc.clubs.filter((c) => c.women && men.has(key(c))).map((w) => [men.get(key(w))!, w] as const);
    expect(pairs.length).toBeGreaterThan(10);
    for (const [man, woman] of pairs.slice(0, 12)) {
      expect(matchOne(club('x', man.name, countryId(man)), false).match, man.name).toMatchObject({ status: 'auto', teamId: man.teamId });
      expect(matchOne(club('x', woman.name, countryId(woman)), true).match, woman.name).toMatchObject({ status: 'auto', teamId: woman.teamId });
    }
  });

  it('gives a club of the game to one club of a source only', () => {
    const exact = club('a', loner.name, countryId(loner), { city: loner.city, founded: loner.founded });
    const loose = club('b', `FC ${loner.name}`, countryId(loner));
    const world = worldOf([loose, exact]);
    const after = withMatches(world, matchWorld(world, fc));
    const byId = new Map(after.clubs.map((c) => [c.id, c]));
    expect(byId.get('test:a')!.match).toMatchObject({ status: 'auto', teamId: loner.teamId });
    expect(byId.get('test:b')!.match).toMatchObject({ status: 'review', teamId: loner.teamId });
    expect(byId.get('test:b')!.match?.why).toContain(`${loner.name} fits the same club of the game`);

    // Two that fit equally well are both for somebody to look at.
    const twins = worldOf([club('a', loner.name, countryId(loner)), club('b', loner.name, countryId(loner))]);
    expect(withMatches(twins, matchWorld(twins, fc)).clubs.map((c) => c.match?.status)).toEqual(['review', 'review']);

    // Another source's club is another list: both keep the club.
    const other = { ...club('c', loner.name, countryId(loner)), id: 'else:c', source: 'else' };
    const two = worldOf([club('a', loner.name, countryId(loner)), other]);
    expect(withMatches(two, matchWorld(two, fc)).clubs.map((c) => c.match?.status)).toEqual(['auto', 'auto']);
  });

  it('never changes what was decided by hand, and a confirmed club keeps its club of the game', () => {
    const rejected = club('a', loner.name, countryId(loner), { match: { status: 'rejected', teamId: null, score: null, why: null } });
    const confirmed = club('b', 'Zzyzx Qwertyuiop', countryId(loner), { match: { status: 'confirmed', teamId: loner.teamId, score: null, why: null } });
    const late = club('c', loner.name, countryId(loner));
    const world = worldOf([rejected, confirmed, late]);
    const run = matchWorld(world, fc);
    const byId = new Map(withMatches(world, run).clubs.map((c) => [c.id, c]));
    expect(byId.get('test:a')!.match).toEqual(rejected.match);
    // The review list is still there, in case the decision is taken back.
    expect(byId.get('test:a')!.candidates.map((c) => c.teamId)).toContain(loner.teamId);
    expect(byId.get('test:b')!.match).toEqual(confirmed.match);
    expect(byId.get('test:c')!.match).toMatchObject({ status: 'review', teamId: loner.teamId });
    expect(countMatches([...byId.values()])).toEqual({ clubs: 3, matched: 1, review: 1, missing: 1, unmatched: 0 });
  });

  it('gives the same result for the same input, and says which nation each country is', () => {
    const world = selfWorld(true);
    const a = matchWorld(world, fc);
    const b = matchWorld(world, fc);
    expect(b).toEqual(a);
    expect(a.nations.length).toBe(countries.length);
    for (const n of a.nations) expect(`N${n.nationId}`).toBe(n.countryId);
    expect(a.clubs.every((r) => r.candidates.length <= 5)).toBe(true);
    expect(matchWorld(world, fc, { keep: 1 }).clubs.every((r) => r.candidates.length <= 1)).toBe(true);
  });
});
