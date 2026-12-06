import { describe, expect, it } from 'vitest';
import { bracketHref, builderHref, competitionHref, importHref, INTERNATIONAL, kitsHref, parseHash, screenHref, worldHref } from '../src/router.ts';

describe('router', () => {
  it('reads every kind of address', () => {
    expect(parseHash('')).toEqual({ screen: 'world', key: null });
    expect(parseHash('#/world/UEFA/ENGL')).toEqual({ screen: 'world', key: 'UEFA/ENGL' });
    expect(parseHash('#/world/db:111')).toEqual({ screen: 'world', key: 'db:111' });
    expect(parseHash(`#/world/${INTERNATIONAL}`)).toEqual({ screen: 'world', key: INTERNATIONAL });
    expect(parseHash('#/competition/UEFA/ENGL/C13')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C13', view: 'fan', focus: null });
    expect(parseHash('#/competition/UEFA/ENGL/C13?view=data')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C13', view: 'data', focus: null });
    expect(parseHash('#/competition/UEFA/ENGL/C13?view=structure')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C13', view: 'structure', focus: null });
    expect(parseHash('#/competition/UEFA/ENGL/C201?view=structure&focus=S6/G1')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C201', view: 'structure', focus: 'S6/G1' });
    // Something is picked only on the Structure board; an unknown view is the fan view.
    expect(parseHash('#/competition/UEFA/ENGL/C201?view=data&focus=S6/G1')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C201', view: 'data', focus: null });
    expect(parseHash('#/competition/UEFA/ENGL/C201?view=nope')).toEqual({ screen: 'competition', path: 'UEFA/ENGL/C201', view: 'fan', focus: null });
    expect(parseHash('#/competition')).toEqual({ screen: 'competition', path: null, view: 'fan', focus: null });
    expect(parseHash('#/bracket')).toEqual({ screen: 'bracket', path: null, round: null });
    expect(parseHash('#/bracket/UEFA/ENGL/C201')).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: null });
    expect(parseHash('#/bracket/UEFA/ENGL/C201?round=S7')).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: 'S7' });
    // A dry run on the bracket, by its seed.
    expect(parseHash('#/bracket/UEFA/ENGL/C201?run=3')).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: null, run: { seed: 3 } });
    expect(parseHash('#/bracket/UEFA/SCOT/C219?round=S2&run=1')).toEqual({ screen: 'bracket', path: 'UEFA/SCOT/C219', round: 'S2', run: { seed: 1 } });
    // An address from before the stand-ins went (both rules are known now) still opens: the old word is passed over.
    expect(parseHash('#/bracket/UEFA/SCOT/C219?round=S2&run=1&standins=pots,winners')).toEqual({ screen: 'bracket', path: 'UEFA/SCOT/C219', round: 'S2', run: { seed: 1 } });
    expect('run' in parseHash('#/bracket/UEFA/ENGL/C201?standins=pots')).toBe(false);
    // Nonsense is no run.
    expect(parseHash('#/bracket/UEFA/ENGL/C201?run=x')).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: null });
    expect(parseHash('#/builder')).toEqual({ screen: 'builder', design: null });
    expect(parseHash('#/builder/d3')).toEqual({ screen: 'builder', design: 'd3' });
    // Only a design id opens a design: anything else is the Builder with nothing open.
    expect(parseHash('#/builder/UEFA')).toEqual({ screen: 'builder', design: null });
    expect(parseHash('#/builder/d')).toEqual({ screen: 'builder', design: null });
    expect(parseHash('#/simulate')).toEqual({ screen: 'simulate', season: 0, week: null, seed: 1, scope: null });
    expect(parseHash('#/simulate?season=2&week=14&seed=7&scope=UEFA/SCOT')).toEqual({ screen: 'simulate', season: 1, week: 13, seed: 7, scope: 'UEFA/SCOT' });
    expect(parseHash('#/simulate?season=2&week=14&seed=7&standins=pots,winners&scope=UEFA/SCOT')).toEqual({ screen: 'simulate', season: 1, week: 13, seed: 7, scope: 'UEFA/SCOT' });
    // The world database: a country of it, and one of that country's competitions, by their ids there.
    expect(parseHash('#/import')).toEqual({ screen: 'import', country: null, competition: null });
    expect(parseHash('#/import/EG')).toEqual({ screen: 'import', country: 'EG', competition: null });
    expect(parseHash('#/import/GB-SCT/demo%3ASC2')).toEqual({ screen: 'import', country: 'GB-SCT', competition: 'demo:SC2' });
    // The painted kits, with one made club open by its team id. Anything that is not a number opens no club.
    expect(parseHash('#/kits')).toEqual({ screen: 'kits', team: null });
    expect(parseHash('#/kits/20001')).toEqual({ screen: 'kits', team: 20001 });
    expect(parseHash('#/kits/Al%20Ahly')).toEqual({ screen: 'kits', team: null });
    expect(parseHash('#/something-else')).toEqual({ screen: 'world', key: null });
  });

  it('writes addresses it can read back, including a repeated short name (`~2`)', () => {
    for (const key of ['UEFA/ENGL', 'UEFA', 'db:111', INTERNATIONAL]) expect(parseHash(worldHref(key))).toEqual({ screen: 'world', key });
    for (const p of ['UEFA/ENGL/C13', 'CCAF/C90010', 'UEFA/X/C1~2']) {
      expect(parseHash(competitionHref(p))).toEqual({ screen: 'competition', path: p, view: 'fan', focus: null });
      expect(parseHash(competitionHref(p, 'data'))).toEqual({ screen: 'competition', path: p, view: 'data', focus: null });
      expect(parseHash(competitionHref(p, 'structure'))).toEqual({ screen: 'competition', path: p, view: 'structure', focus: null });
      for (const focus of ['S3', 'S4/G1/SG2', 'S2/G1~2']) {
        expect(parseHash(competitionHref(p, 'structure', focus))).toEqual({ screen: 'competition', path: p, view: 'structure', focus });
      }
    }
    for (const round of [null, 'S7', 'Q5']) {
      expect(parseHash(bracketHref('UEFA/ENGL/C201', round))).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round });
    }
    expect(worldHref(null)).toBe('#/world');
    expect(competitionHref(null)).toBe('#/competition');
    expect(competitionHref('UEFA/ENGL/C201', 'structure', 'S6/G1')).toBe('#/competition/UEFA/ENGL/C201?view=structure&focus=S6/G1');
    // A focus means nothing outside the Structure view, so it is not written.
    expect(competitionHref('UEFA/ENGL/C201', 'data', 'S6/G1')).toBe('#/competition/UEFA/ENGL/C201?view=data');
    expect(bracketHref(null)).toBe('#/bracket');
    expect(bracketHref('UEFA/ENGL/C201', null, { seed: 3 })).toBe('#/bracket/UEFA/ENGL/C201?run=3');
    expect(bracketHref('UEFA/ENGL/C201', 'S7', { seed: 3 })).toBe('#/bracket/UEFA/ENGL/C201?round=S7&run=3');
    for (const run of [{ seed: 0 }, { seed: 12 }, { seed: 5 }]) {
      expect(parseHash(bracketHref('UEFA/ENGL/C201', 'S7', run))).toEqual({ screen: 'bracket', path: 'UEFA/ENGL/C201', round: 'S7', run });
    }
    expect(builderHref()).toBe('#/builder');
    expect(builderHref(null)).toBe('#/builder');
    expect(parseHash(builderHref('d12'))).toEqual({ screen: 'builder', design: 'd12' });
    expect(screenHref('simulate')).toBe('#/simulate');
    expect(kitsHref()).toBe('#/kits');
    expect(kitsHref(null)).toBe('#/kits');
    expect(parseHash(kitsHref(20001))).toEqual({ screen: 'kits', team: 20001 });
    expect(importHref()).toBe('#/import');
    expect(importHref('EG')).toBe('#/import/EG');
    expect(importHref(null, 'x:1')).toBe('#/import');
    // An id is one part of the address, whatever is in it: a colon, a slash, a question mark, a space.
    for (const [country, competition] of [['EG', null], ['GB-SCT', 'demo:SC2'], ['EG', 'a/b?c d#e&f=%'], ['X Y', 'wikidata:Q1']] as const) {
      expect(parseHash(importHref(country, competition))).toEqual({ screen: 'import', country, competition });
    }
  });
});
