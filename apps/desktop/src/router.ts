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
 *   #/bracket/UEFA/ENGL/C201     a competition's knockout rounds, `?round=S7` to start at a round
 *   #/builder/d3                 the Builder, with one of the project's designs open
 *
 * Paths, not ids: ids change whenever the tree is renumbered (CLAUDE.md section 4.1).
 */
export { INTERNATIONAL } from './model/world.ts';

export type Screen = 'world' | 'competition' | 'bracket' | 'simulate' | 'builder';

export type CompetitionViewName = 'fan' | 'structure' | 'data';

export type Route =
  | { screen: 'world'; key: string | null }
  /** `focus` is a stage or group inside the competition (`S3/G1`), picked on the Structure board. */
  | { screen: 'competition'; path: string | null; view: CompetitionViewName; focus: string | null }
  /** `round` is a stage's short name (`S7`): the round the bracket starts at. */
  | { screen: 'bracket'; path: string | null; round: string | null }
  /** `design` is the id of the design that is open (`d3`). */
  | { screen: 'builder'; design: string | null }
  | { screen: 'simulate' };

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
    case 'bracket':
      return { screen, path: tail, round: params.get('round') };
    case 'builder':
      return { screen, design: rest[0] !== undefined && /^d\d+$/.test(rest[0]) ? rest[0] : null };
    case 'simulate':
      return { screen };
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

export function bracketHref(path: string | null, round: string | null = null): string {
  if (path === null) return '#/bracket';
  return `#/bracket/${encodePath(path)}${round === null ? '' : `?round=${encodeURIComponent(round)}`}`;
}

export function builderHref(design: string | null = null): string {
  return design === null ? '#/builder' : `#/builder/${encodeURIComponent(design)}`;
}

export function screenHref(screen: 'simulate'): string {
  return `#/${screen}`;
}
