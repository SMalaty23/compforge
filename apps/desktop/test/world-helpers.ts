/**
 * What a world database holds, for the tests, as the app is handed it: a few countries with
 * clubs of the game under their own names (read from the game's tables) and made-up ones,
 * each looked up by the engine's matcher. No page of any website is in these tests.
 */
import { fcIndex, matchWorld, withMatches, type FcClub, type FcIndex, type FcNation, type WorldData } from '@compforge/engine';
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
