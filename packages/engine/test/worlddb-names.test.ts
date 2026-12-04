import { describe, expect, it } from 'vitest';
import { compareNames, editDistance, fold, nameForms, similarity } from '../src/index.ts';
import { NAME_SCORE, placeWords } from '../src/worlddb/names.ts';

const kind = (a: string, b: string, ...places: string[]): string | null => compareNames(nameForms(a), nameForms(b), placeWords(...places)).kind;
const score = (a: string, b: string, ...places: string[]): number => compareNames(nameForms(a), nameForms(b), placeWords(...places)).score;

describe('club names: folding', () => {
  it('takes case, accents and punctuation off', () => {
    expect(fold('1. FC Köln')).toBe('1 fc koln');
    expect(fold('1.FC Köln')).toBe('1 fc koln');
    expect(fold('A.S. Roma')).toBe('as roma');
    expect(fold("Queen's Park")).toBe('queens park');
    expect(fold('Brighton & Hove Albion')).toBe('brighton and hove albion');
    expect(fold('  Paris   Saint-Germain ')).toBe('paris saint germain');
    expect(fold('Fenerbahçe')).toBe('fenerbahce');
    expect(fold('İstanbul')).toBe('istanbul');
    expect(fold('Qarabağ FK')).toBe('qarabag fk');
    expect(fold('Breiðablik')).toBe('breidablik');
    expect(fold('Lech Poznań')).toBe('lech poznan');
    expect(fold('Śląsk Wrocław')).toBe('slask wroclaw');
    expect(fold('Malmö FF / Rosengård')).toBe('malmo ff rosengard');
    expect(fold('...')).toBe('');
  });

  it('leaves club words and the numbers of a name out of the words, but keeps a name made only of them', () => {
    expect(nameForms('GNK Dinamo Zagreb')).toEqual({ full: 'gnk dinamo zagreb', words: ['dinamo', 'zagreb'], core: 'dinamo zagreb' });
    expect(nameForms('1. FSV Mainz 05').words).toEqual(['mainz']);
    expect(nameForms('TSV 1860 München').words).toEqual(['munchen']);
    expect(nameForms('Atlético de Madrid').words).toEqual(['atletico', 'madrid']);
    expect(nameForms('Al Ahly').words).toEqual(['ahly']);
    // "2" is somebody's second team, not part of a name.
    expect(nameForms('Example Town 2').words).toEqual(['example', 'town', '2']);
    expect(nameForms('FC').words).toEqual(['fc']);
    expect(nameForms('').words).toEqual([]);
  });
});

describe('club names: distance', () => {
  it('counts edits', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('abcdef', 'uvwxyz', 2)).toBe(3);
    expect(similarity('olympiakos', 'olympiacos')).toBeCloseTo(0.9);
    expect(similarity('', '')).toBe(1);
  });
});

describe('club names: how alike', () => {
  it('knows the same name under its spellings', () => {
    expect(kind('Fenerbahçe', 'FENERBAHCE')).toBe('same');
    expect(kind('Al-Ahli', 'Al Ahli')).toBe('same');
    expect(kind('GNK Dinamo Zagreb', 'Dinamo Zagreb')).toBe('same-words');
    expect(kind('Bayer 04 Leverkusen', 'Bayer Leverkusen')).toBe('same-words');
    expect(kind('Atlético Madrid', 'Atlético de Madrid')).toBe('same-words');
    expect(kind('Praha Slavia', 'Slavia Praha')).toBe('same-words');
    expect(score('GNK Dinamo Zagreb', 'Dinamo Zagreb')).toBeGreaterThanOrEqual(NAME_SCORE.strong);
  });

  it('tells a club written with its city from a club with something else behind its name', () => {
    expect(kind('Ajax Amsterdam', 'Ajax', 'Amsterdam')).toBe('plus-place');
    expect(score('Ajax Amsterdam', 'Ajax', 'Amsterdam')).toBeGreaterThanOrEqual(NAME_SCORE.strong);
    expect(kind('Ajax Amsterdam', 'Ajax')).toBe('inside');
    // A second team is "inside" its first team, never the same name.
    expect(kind('Example Town II', 'Example Town', 'Example')).toBe('inside');
    expect(kind('Example Town 2', 'Example Town')).toBe('inside');
    expect(score('Example Town II', 'Example Town')).toBeLessThan(NAME_SCORE.strong);
  });

  it('takes near spellings as similar, not as the same', () => {
    expect(kind('Olympiakos', 'Olympiacos')).toBe('similar');
    expect(kind('Olympiakos Piraeus', 'Olympiacos FC', 'Piraeus')).toBe('similar');
    expect(score('Olympiakos', 'Olympiacos')).toBeLessThan(NAME_SCORE.strong);
    // One letter in a short word is another name.
    expect(kind('Al Ahly', 'Al Ahli')).toBe(null);
  });

  it('counts one shared word as the weakest kind, and a shared city as nothing', () => {
    expect(kind('Bayern Munich', 'FC Bayern München')).toBe('shares-word');
    expect(kind('Harbour United', 'Mill Town United')).toBe('shares-word');
    // Two names that differ by two letters are similar, whatever the words mean.
    expect(kind('Northtown United', 'Southtown United')).toBe('similar');
    expect(kind('Sheffield Rovers', 'Sheffield Albion', 'Sheffield')).toBe(null);
    expect(kind('Zamalek', 'Pyramids')).toBe(null);
    expect(kind('', 'Ajax')).toBe(null);
    // One short word says nothing: "AS" is in many names.
    expect(kind('AS', 'AS Roma')).toBe(null);
  });
});
