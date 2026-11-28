/**
 * Where the app is, kept in the URL hash so every screen is a plain link:
 *
 *   #/world/UEFA/ENGL            a nation (compobj path)
 *   #/world/UEFA                 a confederation
 *   #/world/db:111               a nation that is only in the database
 *   #/world/~international       competitions under the root
 *   #/competition/UEFA/ENGL/C13  a competition, `?view=data` for the Compdata view
 *
 * Paths, not ids: ids change whenever the tree is renumbered (CLAUDE.md section 4.1).
 */
export { INTERNATIONAL } from './model/world.ts';

export type Screen = 'world' | 'competition' | 'bracket' | 'simulate' | 'builder';

export type Route =
  | { screen: 'world'; key: string | null }
  | { screen: 'competition'; path: string | null; view: 'fan' | 'data' }
  | { screen: 'bracket' | 'simulate' | 'builder' };

export function parseHash(hash: string): Route {
  const [rawPath = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const segments = rawPath.split('/').filter((s) => s !== '').map((s) => decodeURIComponent(s));
  const [screen, ...rest] = segments;
  const tail = rest.length > 0 ? rest.join('/') : null;
  switch (screen) {
    case 'competition':
      return { screen, path: tail, view: new URLSearchParams(query).get('view') === 'data' ? 'data' : 'fan' };
    case 'bracket':
    case 'simulate':
    case 'builder':
      return { screen };
    default:
      return { screen: 'world', key: tail };
  }
}

const encodePath = (path: string): string => path.split('/').map((s) => encodeURIComponent(s)).join('/');

export function worldHref(key: string | null): string {
  return key === null || key === '' ? '#/world' : `#/world/${encodePath(key)}`;
}

export function competitionHref(path: string | null, view: 'fan' | 'data' = 'fan'): string {
  if (path === null) return '#/competition';
  return `#/competition/${encodePath(path)}${view === 'data' ? '?view=data' : ''}`;
}

export function screenHref(screen: 'bracket' | 'simulate' | 'builder'): string {
  return `#/${screen}`;
}
