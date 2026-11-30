/** Small text helpers shared by the view models. */

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

const EN_DASH = String.fromCharCode(0x2013);

/** `3rd – 8th`, or just `3rd` for a single place. */
export function ordinalRange(from: number, to: number): string {
  return from === to ? ordinal(from) : `${ordinal(from)} ${EN_DASH} ${ordinal(to)}`;
}

/** Sorted numbers as compact ranges: [1,2,3,5] -> "1-3, 5" (with an en dash). */
export function numberRanges(values: readonly number[]): string {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(i === j ? String(sorted[i]) : `${sorted[i]}${EN_DASH}${sorted[j]}`);
    i = j;
  }
  return parts.join(', ');
}

/** Same as `numberRanges` but with ordinals: [3,4,5,6,7,8] -> "3rd – 8th". */
export function ordinalRanges(values: readonly number[]): string {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(ordinalRange(sorted[i]!, sorted[j]!));
    i = j;
  }
  return parts.join(', ');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
}

/** `PRIMARY_REGIONAL_CUP_SLOT` -> "Primary regional cup slot". The file's own word, only easier to read. */
export function humanizeConstant(value: string): string {
  const words = value.toLowerCase().split('_').filter((w) => w !== '').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Lower case without accents, for search. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// ---------------------------------------------------------------------------
// schedule calendar
// ---------------------------------------------------------------------------

/**
 * Day 0 of schedule.txt for the stock 2026/27 season is Sunday 28 Dec 2025
 * (CONFIRMED, CLAUDE.md section 4.6: the Premier League opens on day 236..238 = 21..23 Aug 2026).
 * The rule for other seasons is only INFERRED, so this is used for the stock season alone.
 */
const DAY_ZERO_UTC = Date.UTC(2025, 11, 28);
const MS_PER_DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function scheduleDate(day: number): Date {
  return new Date(DAY_ZERO_UTC + day * MS_PER_DAY);
}

/** "Aug – May" for a first and last schedule day (months only). */
export function monthSpan(firstDay: number, lastDay: number): string {
  const a = MONTHS[scheduleDate(firstDay).getUTCMonth()]!;
  const b = MONTHS[scheduleDate(lastDay).getUTCMonth()]!;
  return a === b ? a : `${a} ${EN_DASH} ${b}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** A later season is shown 52 weeks on for every season, which keeps each game on its weekday. */
const DAYS_PER_SEASON = 364;

/**
 * The date of a schedule day in the season `seasonsOn` after the stock one. Only the stock
 * season's dates are confirmed; a later season is the same calendar moved on by 52 weeks.
 */
export function seasonDate(day: number, seasonsOn = 0): Date {
  return scheduleDate(day + seasonsOn * DAYS_PER_SEASON);
}

/** "Sat 9 Jan 2027", or "Sat 9 Jan" without the year. */
export function dayLabel(day: number, seasonsOn = 0, withYear = true): string {
  const date = seasonDate(day, seasonsOn);
  const text = `${WEEKDAYS[date.getUTCDay()]!} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]!}`;
  return withYear ? `${text} ${date.getUTCFullYear()}` : text;
}

/** "17 – 23 Aug 2026", "31 Aug – 6 Sep 2026", "28 Dec 2026 – 3 Jan 2027": a first and a last day. */
export function daySpan(firstDay: number, lastDay: number, seasonsOn = 0): string {
  const a = seasonDate(firstDay, seasonsOn);
  const b = seasonDate(lastDay, seasonsOn);
  const month = (d: Date): string => MONTHS[d.getUTCMonth()]!;
  const end = `${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`;
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${a.getUTCDate()} ${month(a)} ${a.getUTCFullYear()} ${EN_DASH} ${end}`;
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${a.getUTCDate()} ${month(a)} ${EN_DASH} ${end}`;
  return a.getUTCDate() === b.getUTCDate() ? end : `${a.getUTCDate()} ${EN_DASH} ${end}`;
}

/** The month a schedule day is in, as "Aug", and the year. */
export function monthOf(day: number, seasonsOn = 0): { label: string; month: number; year: number } {
  const date = seasonDate(day, seasonsOn);
  return { label: MONTHS[date.getUTCMonth()]!, month: date.getUTCMonth(), year: date.getUTCFullYear() };
}

/** The week a schedule day is in, Monday to Sunday, as a running number (day % 7 is 0 on a Sunday, CLAUDE.md section 4.6). */
export function weekOfDay(day: number): number {
  return Math.floor((day - 1) / 7);
}

/** The Monday and the Sunday of a running week number. */
export function weekDays(week: number): { first: number; last: number } {
  return { first: week * 7 + 1, last: week * 7 + 7 };
}
