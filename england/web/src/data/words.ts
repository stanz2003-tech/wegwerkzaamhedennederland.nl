/**
 * The fixed English word lists and the basic labels built from them (docs/style-guide.md
 * "Numbers, dates and times"). Every visitor-facing date, clock time, duration, distance and
 * count goes through here, via ui/format.ts and data/time-phrase.ts.
 *
 * Words come from these lists, never from `Intl.DateTimeFormat`: browsers disagree on en-GB
 * abbreviations ("Sep" vs "Sept"). Intl is only used (in data/time.ts) for the numeric
 * wall-clock parts in Europe/London.
 */
import { MS, zonedParts } from './time';

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/** A date further away than this (about 10 months) carries its year. */
export const YEAR_SHOWN_AFTER_MS = 300 * MS.day;

const METRES_PER_MILE = 1609.344;
const METRES_PER_YARD = 0.9144;
/** Below this many miles a distance is given in yards. */
const YARDS_BELOW_MILES = 0.2;
/** From this many miles on a distance is given in whole miles. */
const WHOLE_MILES_FROM = 10;

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Whether a date needs its year: another year than now, or more than ~10 months away. */
export function needsYear(ms: number, nowMs?: number): boolean {
  if (nowMs === undefined || !Number.isFinite(nowMs)) return false;
  return zonedParts(ms).year !== zonedParts(nowMs).year || Math.abs(ms - nowMs) > YEAR_SHOWN_AFTER_MS;
}

/** "21:00", "06:30", "00:00" (24-hour clock, London). */
export function clockLabel(ms: number): string {
  const p = zonedParts(ms);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** "Sat 13 Sep"; "Sat 13 Sep 2031" when `needsYear`. */
export function dayLabel(ms: number, nowMs?: number): string {
  const p = zonedParts(ms);
  const base = `${WEEKDAYS_SHORT[p.weekday]} ${p.day} ${MONTHS_SHORT[p.month - 1]}`;
  return needsYear(ms, nowMs) ? `${base} ${p.year}` : base;
}

/** "Sat 13 Sep 22:00"; "Sat 13 Sep 2031 22:00" when `needsYear`. */
export function dayTimeLabel(ms: number, nowMs?: number): string {
  return `${dayLabel(ms, nowMs)} ${clockLabel(ms)}`;
}

/** "13 September 2026". */
export function dateLabel(ms: number): string {
  const p = zonedParts(ms);
  return `${p.day} ${MONTHS_LONG[p.month - 1]} ${p.year}`;
}

/** "Saturday 13 September 2026 at 22:00". */
export function fullDateLabel(ms: number): string {
  const p = zonedParts(ms);
  return `${WEEKDAYS_LONG[p.weekday]} ${dateLabel(ms)} at ${clockLabel(ms)}`;
}

/**
 * Whether an instant is midnight in London. Street Manager publishes many starts and ends as a
 * date without a time; the pipeline stores a date-only end as the next midnight (the works may
 * run to the end of that day), so such an instant must never be printed as "00:00".
 */
export function isLondonMidnight(ms: number): boolean {
  if (!Number.isFinite(ms)) return false;
  const p = zonedParts(ms);
  return p.hour === 0 && p.minute === 0;
}

/** The instant that names the last day of a period ending at `endMs`: a midnight end is the day before. */
export function lastDayOf(endMs: number): number {
  return isLondonMidnight(endMs) ? endMs - 1 : endMs;
}

/** "Fri 12 Dec" for an end at Sat 13 Dec 00:00 (used as "until the end of Fri 12 Dec"). */
export function endDayLabel(endMs: number, nowMs?: number): string {
  return dayLabel(lastDayOf(endMs), nowMs);
}

/** "1,250" (digits, thousands with a comma). */
export function countLabel(n: number): string {
  if (!Number.isFinite(n)) return '';
  const sign = n < 0 ? '-' : '';
  return sign + String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "1 closure", "2 closures", "1,250 roadworks" — both forms written out, never "closure(s)". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${countLabel(n)} ${n === 1 ? one : many}`;
}

/** "45 min", "2 hr 15 min", "3 hr", "1 day", "3 days", "6 weeks", "4 months", "2 years"; "" when invalid. */
export function durationWords(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const minutes = Math.round(ms / MS.minute);
  if (minutes < 1) return 'less than 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes - hours * 60;
    return rest > 0 ? `${hours} hr ${rest} min` : `${hours} hr`;
  }
  const days = Math.round(hours / 24);
  if (days < 14) return plural(days, 'day');
  const weeks = Math.round(days / 7);
  if (weeks < 9) return plural(weeks, 'week');
  const months = Math.round(days / 30.4);
  if (months < 18) return plural(months, 'month');
  return plural(Math.round(days / 365), 'year');
}

/** "2 hr 15 min left"; "" when the end is unknown or passed. */
export function remainingWords(endMs: number, nowMs: number): string {
  if (!Number.isFinite(endMs) || endMs <= nowMs) return '';
  return `${durationWords(endMs - nowMs)} left`;
}

/** "150 yards", "1.2 miles", "1 mile", "12 miles" (metres in); "" when invalid. */
export function distanceWords(metres: number): string {
  if (!Number.isFinite(metres) || metres < 0) return '';
  const miles = metres / METRES_PER_MILE;
  if (miles < YARDS_BELOW_MILES) return `${Math.max(10, Math.round(metres / METRES_PER_YARD / 10) * 10)} yards`;
  if (miles < WHOLE_MILES_FROM) {
    const tenths = Math.round(miles * 10) / 10;
    const text = Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1);
    return tenths === 1 ? '1 mile' : `${text} miles`;
  }
  return plural(Math.round(miles), 'mile');
}

/** "40mph" (no space, as on GOV.UK); "" when invalid. */
export function speedWords(mph: number): string {
  return Number.isFinite(mph) && mph > 0 ? `${Math.round(mph)}mph` : '';
}
