import { describe, expect, it } from 'vitest';
import { fold, humanizeConstant, monthSpan, numberRanges, ordinal, ordinalRange, ordinalRanges, plural, scheduleDate } from '../src/model/format.ts';

const DASH = String.fromCharCode(0x2013);

describe('format', () => {
  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 24, 101, 111].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '24th', '101st', '111th'],
    );
    expect(ordinalRange(3, 8)).toBe(`3rd ${DASH} 8th`);
    expect(ordinalRange(12, 12)).toBe('12th');
  });

  it('compacts runs of numbers', () => {
    expect(numberRanges([4, 1, 2, 3])).toBe(`1${DASH}4`);
    expect(numberRanges([1, 3, 4, 4, 9])).toBe(`1, 3${DASH}4, 9`);
    expect(ordinalRanges([3, 4, 5, 6, 16])).toBe(`3rd ${DASH} 6th, 16th`);
    expect(numberRanges([])).toBe('');
  });

  it('counts with the right noun', () => {
    expect(plural(1, 'club')).toBe('1 club');
    expect(plural(24, 'club')).toBe('24 clubs');
    expect(plural(1925, 'object')).toBe('1,925 objects');
    expect(plural(2, 'country', 'countries')).toBe('2 countries');
  });

  it('makes the files\' own constants readable without changing the words', () => {
    expect(humanizeConstant('PRIMARY_REGIONAL_CUP_SLOT')).toBe('Primary regional cup slot');
    expect(humanizeConstant('APERTURA')).toBe('Apertura');
  });

  it('folds accents for search', () => {
    expect(fold('Türkiye')).toBe('turkiye');
    expect(fold('Côte d\'Ivoire')).toBe('cote d\'ivoire');
  });

  it('puts schedule days on the confirmed 2026/27 calendar: day 238 is Sunday 23 Aug 2026', () => {
    expect(scheduleDate(238).toISOString().slice(0, 10)).toBe('2026-08-23');
    expect(scheduleDate(238).getUTCDay()).toBe(0);
    expect(scheduleDate(0).toISOString().slice(0, 10)).toBe('2025-12-28');
    expect(monthSpan(236, 500)).toBe(`Aug ${DASH} May`);
    expect(monthSpan(503, 508)).toBe('May');
  });
});
