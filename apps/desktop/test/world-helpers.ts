/**
 * What a world database holds, for the tests, as the app is handed it: a few countries with
 * clubs of the game under their own names (read from the game's tables) and made-up ones,
 * each looked up by the engine's matcher. No page of any website is in these tests.
 */
import { fcIndex, matchWorld, withMatches, type FcClub, type FcIndex, type FcNation, type WorldData, type WorldPlayer, type WorldPosition } from '@compforge/engine';
import { club, competition, country, season } from '../../../packages/engine/test/worlddb-helpers.ts';
import { builtNationKey } from '../src/model/nation-build.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';

export { club, competition, country, season };

let index: FcIndex | undefined;

/** The game's clubs as the matcher sees them. */
export function gameIndex(): FcIndex {
  index ??= fcIndex(stockWorkspace().db);
  return index;
}

/** A world with every club looked up in the game, as the dev server hands it over. */
export function lookedUp(world: WorldData): WorldData {
  return withMatches(world, matchWorld(world, gameIndex()));
}

export interface Sample {
  world: WorldData;
  /** A nation that is in the compdata tree, and two of its men's clubs that have a city and a founding year. */
  nation: FcNation;
  first: FcClub;
  second: FcClub;
}

let sample: Sample | undefined;

/**
 * Three countries:
 *   AA  a country of the game ("Top league": one of its clubs under its own name, a second
 *       team of it and a made-up club; and a cup)
 *   EG  Egypt, which the game's database has but compdata does not (three made-up clubs)
 *   ZZ  a country the game does not have at all
 */
export function sampleWorld(): Sample {
  if (sample) return sample;
  const fc = gameIndex();
  const ctx = stockCtx();
  let picked: [FcNation, FcClub, FcClub] | undefined;
  for (const nation of fc.nations) {
    if (builtNationKey(ctx, nation.nationId) === null) continue;
    const good = (fc.byNation.get(nation.nationId) ?? []).filter((c) => !c.women && c.city !== null && c.founded !== null);
    if (good.length >= 2) {
      picked = [nation, good[0]!, good[1]!];
      break;
    }
  }
  if (!picked) throw new Error('no country with two clubs in the reference export');
  const [nation, first, second] = picked;
  const place = (position: number, clubId: string): WorldData['competitions'][number]['seasons'][number]['tables'][number]['rows'][number] =>
    ({ position, clubId: `test:${clubId}`, played: 4, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: 12 - position * 3, note: null });
  const world: WorldData = {
    countries: [country('AA', nation.name, { iso2: nation.iso2 }), country('EG', 'Egypt'), country('ZZ', 'Nowhere')],
    clubs: [
      club('known', first.name, 'AA', { city: first.city, founded: first.founded, colors: ['#112233', '#ffffff'] }),
      club('second-team', `${first.name} II`, 'AA', { city: first.city, founded: first.founded }),
      club('made-up', 'Zzyzx Qwertyuiop', 'AA', { city: 'Xanadu', founded: 1901 }),
      club('e1', 'Example Nile', 'EG', { city: 'Cairo', founded: 1907 }),
      club('e2', 'Example Delta', 'EG', { city: 'Tanta', founded: 1911 }),
      club('e3', 'Example Canal', 'EG'),
    ],
    competitions: [
      competition('L1', 'Top league', 'AA', [
        season(2026, ['known', 'second-team', 'made-up'], { format: { teams: 3, games: 2, relegation: 1, champion: true } }),
        season(2025, ['made-up', 'known'], { finished: true, tables: [{ stage: '', rows: [place(1, 'made-up'), place(2, 'known')] }] }),
      ]),
      competition('CUP', 'The cup', 'AA', [season(2026, ['known', 'made-up'])], { kind: 'cup', tier: null }),
      competition('E1', 'Example premier league', 'EG', [season(2026, ['e1', 'e2', 'e3'], { format: { teams: 3, games: 2 } })]),
    ],
  };
  sample = { world: lookedUp(world), nation, first, second };
  return sample;
}

export interface ImportSample {
  world: WorldData;
  /** A nation that is in the compdata tree, and three of its men's clubs that have a city and a founding year. */
  nation: FcNation;
  first: FcClub;
  second: FcClub;
  third: FcClub;
  /** A tier of that nation the game has no league at. */
  tier: number;
}

let importSample: ImportSample | undefined;

const row = (position: number, clubId: string): WorldData['competitions'][number]['seasons'][number]['tables'][number]['rows'][number] =>
  ({ position, clubId: `test:${clubId}`, played: null, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note: null });

/**
 * A world for "import a league":
 *   AA  a country of the game: its top league (the game has one at that tier), a league at
 *       a tier the game has none at (two clubs of the game, a second team that waits for a
 *       look, a made-up club; last season: the made-up club first), a women's league, a cup
 *   EG  Egypt: a top league of three made-up clubs whose last season ended in two tables,
 *       a second league, and a league the source gives no tier for
 *   ZZ  a country the game does not have, with a league
 */
export function importWorld(): ImportSample {
  if (importSample) return importSample;
  const fc = gameIndex();
  const ctx = stockCtx();
  let picked: [FcNation, FcClub, FcClub, FcClub] | undefined;
  for (const nation of fc.nations) {
    if (builtNationKey(ctx, nation.nationId) === null) continue;
    const good = (fc.byNation.get(nation.nationId) ?? []).filter((c) => !c.women && c.city !== null && c.founded !== null);
    if (good.length >= 3) {
      picked = [nation, good[0]!, good[1]!, good[2]!];
      break;
    }
  }
  if (!picked) throw new Error('no country with three clubs in the reference export');
  const [nation, first, second, third] = picked;
  const levels = new Set([...ctx.leagues.values()].filter((l) => l.countryId === nation.nationId && !l.women).map((l) => l.level));
  let tier = 2;
  while (levels.has(tier)) tier++;
  const own = (c: FcClub): Partial<WorldData['clubs'][number]> => ({ city: c.city, founded: c.founded });
  const world: WorldData = {
    countries: [country('AA', nation.name, { iso2: nation.iso2 }), country('EG', 'Egypt'), country('ZZ', 'Nowhere')],
    clubs: [
      club('known', first.name, 'AA', own(first)),
      club('other', second.name, 'AA', own(second)),
      club('third', third.name, 'AA', own(third)),
      club('second-team', `${first.name} II`, 'AA', own(first)),
      club('made-up', 'Zzyzx Qwertyuiop', 'AA', { city: 'Xanadu', founded: 1901 }),
      club('e1', 'Example Nile', 'EG', { city: 'Cairo', founded: 1907 }),
      club('e2', 'Example Delta', 'EG', { city: 'Tanta', founded: 1911 }),
      club('e3', 'Example Canal', 'EG'),
      club('z1', 'Nowhere United', 'ZZ'),
      club('z2', 'Nowhere City', 'ZZ'),
    ],
    competitions: [
      competition('T1', 'Top league', 'AA', [season(2026, ['known', 'other', 'made-up'])]),
      competition('T2', 'Second league', 'AA', [
        season(2026, ['known', 'second-team', 'made-up', 'other'], { format: { teams: 4, games: 3, promotion: 1 } }),
        season(2025, ['made-up', 'known', 'second-team', 'other'], {
          finished: true, tables: [{ stage: '', rows: [row(1, 'made-up'), row(2, 'known'), row(3, 'second-team'), row(4, 'other')] }],
        }),
      ], { tier }),
      competition('W1', 'Women league', 'AA', [season(2026, ['known', 'other'])], { women: true }),
      competition('CUP', 'The cup', 'AA', [season(2026, ['known', 'made-up'])], { kind: 'cup', tier: null }),
      competition('ONE', 'A league of one', 'AA', [season(2026, ['known'])], { tier: tier + 1 }),
      competition('OLD', 'A league of last year', 'AA', [season(2025, ['known', 'other'])], { tier: tier + 2 }),
      competition('E1', 'Example premier league', 'EG', [
        season(2026, ['e1', 'e2', 'e3'], { format: { teams: 3 } }),
        season(2025, ['e1', 'e2', 'e3'], {
          finished: true,
          tables: [{ stage: 'Championship group', rows: [row(1, 'e1'), row(2, 'e2')] }, { stage: 'Relegation group', rows: [row(1, 'e3')] }],
        }),
      ]),
      competition('E2', 'Example second league', 'EG', [season(2026, ['e2', 'e3'], { format: { games: 2 } })], { tier: 2 }),
      competition('E0', 'Example league of no tier', 'EG', [season(2026, ['e1', 'e3'], { format: { games: 2 } })], { tier: null }),
      competition('Z1', 'Nowhere league', 'ZZ', [season(2026, ['z1', 'z2'])]),
    ],
  };
  importSample = { world: lookedUp(world), nation, first, second, third, tier };
  return importSample;
}

/** A squad list of made-up players: so many keepers, backs, midfielders and forwards, numbered from 1. */
export function squadList(tag: string, counts: readonly [gk: number, df: number, mf: number, fw: number], nation: string | null = 'EGY'): WorldPlayer[] {
  const kinds: [WorldPosition, string][] = [['GK', 'Keeper'], ['DF', 'Back'], ['MF', 'Middle'], ['FW', 'Front']];
  const out: WorldPlayer[] = [];
  kinds.forEach(([position, word], k) => {
    for (let i = 0; i < counts[k]!; i++) out.push({ name: `${word} ${tag}${out.length + 1}`, number: out.length + 1, position, nation, sourceId: null });
  });
  return out;
}

let clubsSample: WorldData | undefined;

/**
 * A world for making clubs: Egypt with a top league of four made-up clubs, none of them in
 * the game.
 *   n1 Nile City            three letters from the source, colours, a founding year, a squad list of 25
 *   n2 Delta Stars          a founding year, a squad list of 16
 *   n3 Canal Bank of Sinai  no squad list, no colours, no founding year
 *   n4 Delta Port           colours, a squad list of 20
 * 2026/27: a table after 3 games (n2, n1, n4, n3). 2025/26 is over: n1, n3, n2, then n5,
 * a club that went down.
 */
export function clubsWorld(): WorldData {
  if (clubsSample) return clubsSample;
  const none = { status: 'none' as const, teamId: null, score: null, why: null };
  const played = (position: number, clubId: string): ReturnType<typeof row> => ({ ...row(position, clubId), played: 3, points: 10 - position * 2 });
  const world: WorldData = {
    countries: [country('EG', 'Egypt', { fcNationId: 111 })],
    clubs: [
      club('n1', 'Nile City', 'EG', { shortName: 'NCY', founded: 1931, colors: ['#cc0000', '#ffffff'], squad: squadList('Nile', [3, 8, 8, 6]) }),
      club('n2', 'Delta Stars', 'EG', { founded: 1950, squad: squadList('Delta', [2, 5, 5, 4], 'NGA') }),
      club('n3', 'Canal Bank of Sinai', 'EG'),
      club('n4', 'Delta Port', 'EG', { colors: ['#0044aa'], squad: squadList('Port', [2, 7, 7, 4]) }),
      club('n5', 'Oasis Rovers', 'EG'),
    ].map((c) => ({ ...c, match: none })),
    competitions: [
      competition('N1', 'Nile league', 'EG', [
        season(2026, ['n1', 'n2', 'n3', 'n4'], { format: { teams: 4, games: 2 }, tables: [{ stage: '', rows: [played(1, 'n2'), played(2, 'n1'), played(3, 'n4'), played(4, 'n3')] }] }),
        season(2025, ['n1', 'n2', 'n3', 'n5'], { finished: true, tables: [{ stage: '', rows: [row(1, 'n1'), row(2, 'n3'), row(3, 'n2'), row(4, 'n5')] }] }),
      ]),
    ],
  };
  clubsSample = world;
  return clubsSample;
}

/**
 * The same world with a 2025/26 that was split, as Egypt's was: a regular season of five
 * (n1, n3, n2, n5, n4), then a championship group of the top two, which n3 won, and a
 * relegation group of the other three (n4, n2, n5). So it ended n3, n1, n4, n2, n5.
 */
export function splitWorld(): WorldData {
  const world = clubsWorld();
  return {
    ...world,
    competitions: world.competitions.map((c) => ({
      ...c,
      seasons: c.seasons.map((s) => (s.season !== 2025 ? s : {
        ...s,
        clubs: ['n1', 'n3', 'n2', 'n5', 'n4'].map((id) => `test:${id}`),
        tables: [
          { stage: 'Championship play-offs', rows: [row(1, 'n3'), row(2, 'n1')] },
          { stage: 'Regular season', rows: [row(1, 'n1'), row(2, 'n3'), row(3, 'n2'), row(4, 'n5'), row(5, 'n4')] },
          { stage: 'Relegation play-offs', rows: [row(1, 'n4'), row(2, 'n2'), row(3, 'n5')] },
        ],
      })),
    })),
  };
}
