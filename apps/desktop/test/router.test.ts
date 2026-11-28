import { describe, expect, it } from 'vitest';
import { bracketHref, competitionHref, INTERNATIONAL, parseHash, worldHref } from '../src/router.ts';

describe('router', () => {
  it('reads every kind of address', () => {
    expect(parseHash('')).toEqual({ screen: 'world', key: null });
    expect(parseHash('#/world/UEFA/ENGL')).toEqual({ screen: 'world', key: 'UEFA/ENGL' });
    expect(parseHash('#/world/db:111')).toEqual({ screen: 'world', key: 'db:111' });
    expect(parseHash(`#/world/${INTERNATIONAL}`)).toEqual({ screen: 'world', key: INTERNATIONAL });
    expect(parseHash('#/competition/UEFA/ENGL/C13')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C13', view: 'fan' });
    expect(parseHash('#/competition/UEFA/ENGL/C13?view=data')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C13', view: 'data' });
    expect(parseHash('#/competition')).toEqual({ screen: 'competition', path: null, view: 'fan' });
    expect(parseHash('#/bracket')).toEqual({ screen: 'bracket', path: null, round: null });
    expect(parseHash('#/bracket/UEFA/ENGL/C201')).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: null });
    expect(parseHash('#/bracket/UEFA/ENGL/C201?round=S7')).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: 'S7' });
    expect(parseHash('#/builder')).toEqual({ screen: 'builder' });
    expect(parseHash('#/something-else')).toEqual({ screen: 'world', key: null });
  });

  it('writes addresses it can read back, including a repeated short name (`~2`)', () => {
    for (const key of ['UEFA/ENGL', 'UEFA', 'db:111', INTERNATIONAL]) expect(parseHash(worldHref(key))).toEqual({ screen: 'world', key });
    for (const p of ['UEFA/ENGL/C13', 'CCAF/C90010', 'UEFA/X/C1~2']) {
      expect(parseHash(competitionHref(p))).toEqual({ screen: 'competition', path: p, view: 'fan' });
      expect(parseHash(competitionHref(p, 'data'))).toEqual({ screen: 'competition', path: p, view: 'data' });
    }
    for (const round of [null, 'S7', 'Q5']) {
      expect(parseHash(bracketHref('UEFA/ENGL/C201', round))).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round });
    }
    expect(worldHref(null)).toBe('#/world');
    expect(competitionHref(null)).toBe('#/competition');
    expect(bracketHref(null)).toBe('#/bracket');
  });
});
