/**
 * Where the app is, kept in the URL hash so every screen is a plain link:
 *
 *   #/world/UEFA/ENGL            a nation (compobj path)
 *   #/world/UEFA                 a confederation
 *   #/world/db:111               a nation that is only in the database
 *   #/world/~international       competitions under the root
 *   #/competition/UEFA/ENGL/C13  a competition; `?view=structure` for the Structure board (with
 *                                `&focus=S3/G1` for the stage or group that is picked) and
 *                                `?view=data` for the Compdata view
 *   #/bracket/UEFA/ENGL/C201     a competition's knockout rounds, `?round=S7` to start at a round,
 *                                `&run=3` to show dry run 3 on it
 *   #/builder/d3                 the Builder, with one of the project's designs open
 *   #/simulate                   the dry run: `?season=2` for the second season, `&week=14` for a
 *                                week of it, `&seed=7` for another run, `&scope=UEFA/ENGL` for the
 *                                country the panels show
 *   #/import/EG/<competition>    what data/world.db holds: a country of it (by its code there),
 *                                and one of that country's competitions (by its id there)
 *   #/kits/20001                 the painted kits of the clubs CompForge makes, with one club
 *                                open (by its team id)
 *   #/national/conf:CAF/136      the men's national teams: a group of nations (`conf:CAF`, `arab`,
 *                                or the project's own `g1`) and one of its nations (by its nation id)
 *
 * Paths, not ids: ids change whenever the tree is renumbered (CLAUDE.md section 4.1).
 */
export { INTERNATIONAL } from './model/world.ts';

export type Screen = 'world' | 'competition' | 'bracket' | 'simulate' | 'builder' | 'import' | 'kits' | 'national';

export type CompetitionViewName = 'fan' | 'structure' | 'data';

export type Route =
  | { screen: 'world'; key: string | null }
  /** `focus` is a stage or group inside the competition (`S3/G1`), picked on the Structure board. */
  | { screen: 'competition'; path: string | null; view: CompetitionViewName; focus: string | null }
  /**
   * `round` is a stage's short name (`S7`): the round the bracket starts at. `run` is the dry
   * run that is drawn onto the bracket; without it the bracket shows the structure only.
   */
  | { screen: 'bracket'; path: string | null; round: string | null; run?: BracketRunRoute }
  /** `design` is the id of the design that is open (`d3`). */
  | { screen: 'builder'; design: string | null }
  /** `country` and `competition` are ids of the world database (`EG`, `<source>:<id>`), not of the game. */
  | { screen: 'import'; country: string | null; competition: string | null }
  /** `team` is the team id of the made club whose kits are open. */
  | { screen: 'kits'; team: number | null }
  /** `group` is a group of nations (`conf:CAF`, `arab`, `g1`), `nation` a nation id of nations.txt. */
  | { screen: 'national'; group: string | null; nation: number | null }
  | SimulateRoute;

/** A dry run shown on the Bracket screen, by its seed. */
export interface BracketRunRoute {
  seed: number;
}

/** The dry run that is on screen. Everything has a default, so `#/simulate` alone is a whole address. */
export interface SimulateRoute {
  screen: 'simulate';
  /** The season, counted from 0. */
  season: number;
  /** The week of the season, counted from 0. Null is the end of the season. */
  week: number | null;
  /** The seed of the random numbers: the same seed is the same run. */
  seed: number;
  /** The nation the panels show (`UEFA/ENGL`). Null follows the World screen. */
  scope: string | null;
}

export const SIMULATE_DEFAULTS: SimulateRoute = { screen: 'simulate', season: 0, week: null, seed: 1, scope: null };

/** A whole number from an address, or the fallback when it is not one or is below `min`. */
function wholeNumber(text: string | null, min: number, fallback: number): number {
  if (text === null || !/^\d{1,9}$/.test(text)) return fallback;
  const n = Number(text);
  return n >= min ? n : fallback;
}

export function parseHash(hash: string): Route {
  const [rawPath = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const segments = rawPath.split('/').filter((s) => s !== '').map((s) => decodeURIComponent(s));
  const [screen, ...rest] = segments;
  const tail = rest.length > 0 ? rest.join('/') : null;
  const params = new URLSearchParams(query);
  switch (screen) {
    case 'competition': {
      const asked = params.get('view');
      const view: CompetitionViewName = asked === 'data' || asked === 'structure' ? asked : 'fan';
      const focus = params.get('focus');
      return { screen, path: tail, view, focus: view === 'structure' && focus !== null && focus !== '' ? focus : null };
    }
    case 'bracket': {
      // A run is on the bracket only when the address names one: `run=3`.
      const seed = wholeNumber(params.get('run'), 0, -1);
      if (seed === -1) return { screen, path: tail, round: params.get('round') };
      return { screen, path: tail, round: params.get('round'), run: { seed } };
    }
    case 'builder':
      return { screen, design: rest[0] !== undefined && /^d\d+$/.test(rest[0]) ? rest[0] : null };
    case 'import':
      return { screen, country: rest[0] ?? null, competition: rest[0] !== undefined && rest[1] !== undefined ? rest[1] : null };
    case 'kits':
      return { screen, team: rest[0] !== undefined && /^\d{1,9}$/.test(rest[0]) ? Number(rest[0]) : null };
    case 'national':
      return {
        screen,
        group: rest[0] !== undefined && /^(conf:[A-Z]{2,8}|arab|all|g\d{1,6})$/.test(rest[0]) ? rest[0] : null,
        nation: rest[1] !== undefined && /^\d{1,6}$/.test(rest[1]) ? Number(rest[1]) : null,
      };
    case 'simulate': {
      const week = wholeNumber(params.get('week'), 1, 0);
      const scope = params.get('scope');
      return {
        screen,
        season: wholeNumber(params.get('season'), 1, 1) - 1,
        week: week === 0 ? null : week - 1,
        seed: wholeNumber(params.get('seed'), 0, SIMULATE_DEFAULTS.seed),
        scope: scope !== null && scope !== '' ? scope : null,
      };
    }
    default:
      return { screen: 'world', key: tail };
  }
}

const encodePath = (path: string): string => path.split('/').map((s) => encodeURIComponent(s)).join('/');

export function worldHref(key: string | null): string {
  return key === null || key === '' ? '#/world' : `#/world/${encodePath(key)}`;
}

export function competitionHref(path: string | null, view: CompetitionViewName = 'fan', focus: string | null = null): string {
  if (path === null) return '#/competition';
  const query = view === 'fan' ? '' : `?view=${view}${view === 'structure' && focus !== null && focus !== '' ? `&focus=${encodePath(focus)}` : ''}`;
  return `#/competition/${encodePath(path)}${query}`;
}

export function bracketHref(path: string | null, round: string | null = null, run: BracketRunRoute | null = null): string {
  if (path === null) return '#/bracket';
  const query = [
    round !== null && `round=${encodeURIComponent(round)}`,
    run !== null && `run=${run.seed}`,
  ].filter((part): part is string => typeof part === 'string');
  return `#/bracket/${encodePath(path)}${query.length === 0 ? '' : `?${query.join('&')}`}`;
}

export function builderHref(design: string | null = null): string {
  return design === null ? '#/builder' : `#/builder/${encodeURIComponent(design)}`;
}

export function screenHref(screen: 'simulate'): string {
  return `#/${screen}`;
}

/** A country of the world database, and one of its competitions. Each id is one part of the address, whatever is in it. */
export function importHref(country: string | null = null, competition: string | null = null): string {
  if (country === null || country === '') return '#/import';
  return `#/import/${encodeURIComponent(country)}${competition === null || competition === '' ? '' : `/${encodeURIComponent(competition)}`}`;
}

/** The Kits screen, with the kits of one made club open (by its team id). */
export function kitsHref(team: number | null = null): string {
  return team === null ? '#/kits' : `#/kits/${team}`;
}

/** The National teams screen: a group of nations, and one of its nations. */
export function nationalHref(group: string | null = null, nation: number | null = null): string {
  if (group === null || group === '') return '#/national';
  return `#/national/${encodeURIComponent(group)}${nation === null ? '' : `/${nation}`}`;
}

/** The address of a dry run. Only what differs from the defaults is written, always in the same order. */
export function simulateHref(route: Partial<Omit<SimulateRoute, 'screen'>> = {}): string {
  const r = { ...SIMULATE_DEFAULTS, ...route };
  const query = [
    r.season > 0 && `season=${r.season + 1}`,
    r.week !== null && `week=${r.week + 1}`,
    r.seed !== SIMULATE_DEFAULTS.seed && `seed=${r.seed}`,
    r.scope !== null && `scope=${encodePath(r.scope)}`,
  ].filter((part): part is string => typeof part === 'string');
  return query.length === 0 ? '#/simulate' : `#/simulate?${query.join('&')}`;
}
