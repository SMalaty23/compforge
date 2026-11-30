import { describe, expect, it } from 'vitest';
import {
  dayLabel, daySpan, fold, humanizeConstant, monthOf, monthSpan, numberRanges, ordinal, ordinalRange, ordinalRanges, plural, scheduleDate, seasonDate,
  weekDays, weekOfDay,
} from '../src/model/format.ts';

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

  it('names a schedule day as a date, in the stock season and in the seasons after it', () => {
    // Day 238 is Sunday 23 August 2026 (CONFIRMED, CLAUDE.md section 4.6).
    expect(dayLabel(238)).toBe('Sun 23 Aug 2026');
    expect(dayLabel(236, 0, false)).toBe('Fri 21 Aug');
    // A later season is the same calendar 52 weeks on, so the weekday stays.
    expect(dayLabel(238, 1)).toBe('Sun 22 Aug 2027');
    expect(seasonDate(238, 2).getUTCDay()).toBe(scheduleDate(238).getUTCDay());
    expect(monthOf(238)).toEqual({ label: 'Aug', month: 7, year: 2026 });
    expect(monthOf(3)).toEqual({ label: 'Dec', month: 11, year: 2025 });
  });

  it('writes a first and a last day as one span', () => {
    expect(daySpan(232, 238)).toBe(`17 ${DASH} 23 Aug 2026`);
    expect(daySpan(246, 252)).toBe(`31 Aug ${DASH} 6 Sep 2026`);
    expect(daySpan(365, 371)).toBe(`28 Dec 2026 ${DASH} 3 Jan 2027`);
    expect(daySpan(238, 238)).toBe('23 Aug 2026');
    expect(daySpan(232, 238, 1)).toBe(`16 ${DASH} 22 Aug 2027`);
  });

  it('counts weeks from Monday to Sunday', () => {
    // 238 is a Sunday: it closes the week that 232, a Monday, opens.
    expect([232, 233, 237, 238].map(weekOfDay)).toEqual([33, 33, 33, 33]);
    expect(weekOfDay(239)).toBe(34);
    expect(weekOfDay(231)).toBe(32);
    expect(weekDays(33)).toEqual({ first: 232, last: 238 });
    expect(scheduleDate(weekDays(33).first).getUTCDay()).toBe(1);
    expect(scheduleDate(weekDays(33).last).getUTCDay()).toBe(0);
    for (const day of [0, 1, 7, 8, 100, 625]) {
      const { first, last } = weekDays(weekOfDay(day));
      expect(day >= first && day <= last).toBe(true);
    }
  });
});
