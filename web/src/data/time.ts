/**
 * Time logic: activity, time-window filtering and Europe/Amsterdam calendar helpers.
 * Pure functions only (no DOM, no fetch) so they can be unit-tested with node:test.
 *
 * v2 contract: the GeoJSON properties carry only `start`/`end`; the pipeline already decides
 * which items are active now (werk-actueel / live) and which are upcoming (werk-gepland).
 * Recurring sub-periods live in the detail shard and are only used for display.
 */
import { perObject } from './lazy';

export const TIME_ZONE = 'Europe/Amsterdam';

export type TimeWindowId = 'nu' | 'vandaag' | 'morgen' | 'weekend' | '7d' | '30d';

export const TIME_WINDOWS: readonly { id: TimeWindowId; label: string; title: string }[] = [
  { id: 'nu', label: 'Nu', title: 'Alleen wat op dit moment actief is' },
  { id: 'vandaag', label: 'Vandaag', title: 'Actief of startend voor het einde van vandaag' },
  { id: 'morgen', label: 'Morgen', title: 'Alles wat morgen geldt of start' },
  { id: 'weekend', label: 'Dit weekend', title: 'Van vrijdag 20:00 tot maandag 06:00' },
  { id: '7d', label: '7 dagen', title: 'De komende zeven dagen' },
  { id: '30d', label: '30 dagen', title: 'De komende dertig dagen' },
];

/** The windows offered in the "Wanneer?" row of the map panel (the rest serve the list pages). */
export const WHEN_WINDOWS: readonly TimeWindowId[] = ['nu', 'vandaag', 'morgen', 'weekend'];

export const DEFAULT_TIME_WINDOW: TimeWindowId = 'nu';

export function isTimeWindowId(value: string): value is TimeWindowId {
  return TIME_WINDOWS.some((w) => w.id === value);
}

const MS_MINUTE = 60_000;
const MS_HOUR = 60 * MS_MINUTE;
const MS_DAY = 24 * MS_HOUR;

export const MS = { minute: MS_MINUTE, hour: MS_HOUR, day: MS_DAY } as const;

/** Weekend window as agreed in the build contract: Friday 20:00 → Monday 06:00. */
export const WEEKEND_START_HOUR = 20;
export const WEEKEND_END_HOUR = 6;

/** Parses an ISO timestamp; returns NaN for absent/invalid values. */
export function toMs(iso: string | null | undefined): number {
  if (!iso) return Number.NaN;
  return Date.parse(iso);
}

export interface Interval {
  start: number;
  /** +Infinity when open ended. */
  end: number;
}

export interface TimeSpan {
  start: string;
  end?: string | null;
}

/**
 * An end twenty years or more after the start, and still far off ("31 december 2099", "9999-12-30"),
 * only fills a field the form insists on; it is no answer to "tot wanneer?".
 */
const PLACEHOLDER_SPAN_MS = 20 * 365 * MS_DAY;
const PLACEHOLDER_FROM = Date.UTC(2045, 0, 1);

/** Returns the [start,end] interval of an item; end is +Infinity when absent or a placeholder. */
export const itemInterval: (p: TimeSpan) => Readonly<Interval> = perObject((p: TimeSpan) => {
  const start = toMs(p.start);
  const endMs = toMs(p.end);
  const noEnd = Number.isNaN(endMs) || (endMs >= PLACEHOLDER_FROM && endMs - start >= PLACEHOLDER_SPAN_MS);
  return {
    start: Number.isNaN(start) ? Number.NEGATIVE_INFINITY : start,
    end: noEnd ? Number.POSITIVE_INFINITY : endMs,
  };
});

/** Active = start <= now && (end == null || end > now): at the minute it ends the road is open again. */
export function isActiveAt(p: TimeSpan, now: number): boolean {
  const { start, end } = itemInterval(p);
  return start <= now && end > now;
}

/**
 * True when the item overlaps the window [from, to]. What ends the moment the window starts is
 * over: a closure until 00:00 coloured the whole next day red (2026-12-24).
 */
export function overlapsWindow(p: TimeSpan, from: number, to: number): boolean {
  const { start, end } = itemInterval(p);
  return start <= to && end > from;
}

/** Start when it lies at/after `now`, else null. */
export function nextStartAfter(p: TimeSpan, now: number): number | null {
  const s = toMs(p.start);
  return !Number.isNaN(s) && s >= now ? s : null;
}

/* ------------------------------------------------------------------------ */
/* Europe/Amsterdam calendar helpers                                        */
/* ------------------------------------------------------------------------ */

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

/**
 * How far Amsterdam is ahead of UTC, per hour of UTC (it only changes on the hour). The working
 * times of a melding are looked up hundreds of times per page, and asking the browser's calendar
 * each time took three quarters of the time of the day strip (Rotterdam: 970 ms, 2026-12-24).
 */
const offsets = new Map<number, number>();
/** More hours than a page ever asks about; a build that runs for minutes must not grow forever. */
const MAX_OFFSETS = 50_000;

function offsetAt(ms: number): number {
  const hour = Math.floor(ms / MS_HOUR);
  const known = offsets.get(hour);
  if (known !== undefined) return known;
  const start = hour * MS_HOUR;
  const parts = partsFormatter.formatToParts(new Date(start));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const offset = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute')) - start;
  if (offsets.size >= MAX_OFFSETS) offsets.clear();
  offsets.set(hour, offset);
  return offset;
}

export function zonedParts(ms: number): ZonedParts {
  const local = new Date(ms + offsetAt(ms));
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    weekday: local.getUTCDay(),
  };
}

/** Milliseconds since epoch for a wall-clock time in Europe/Amsterdam. */
export function zonedToMs(year: number, month: number, day: number, hour = 0, minute = 0): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // Two-pass correction handles DST transitions (offset is +1h or +2h).
  let ms = guess;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(ms);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    ms += guess - asUtc;
  }
  return ms;
}

/** Local midnight (start of the day) in Europe/Amsterdam for the given instant plus `dayOffset` days. */
export function startOfDay(ms: number, dayOffset = 0): number {
  const p = zonedParts(ms);
  return zonedToMs(p.year, p.month, p.day + dayOffset);
}

/* ------------------------------------------------------------------------ */
/* Calendar days and day parts ("?dag=2026-10-06&deel=ochtend")              */
/* ------------------------------------------------------------------------ */

export type DayPart = 'nacht' | 'ochtend' | 'middag' | 'avond';

/** The four parts of a day, as offered next to the date input and drawn in every strip cell. */
export const DAY_PARTS: readonly { id: DayPart; label: string; fromHour: number; toHour: number }[] = [
  { id: 'nacht', label: 'Nacht', fromHour: 0, toHour: 6 },
  { id: 'ochtend', label: 'Ochtend', fromHour: 6, toHour: 12 },
  { id: 'middag', label: 'Middag', fromHour: 12, toHour: 18 },
  { id: 'avond', label: 'Avond', fromHour: 18, toHour: 24 },
];

export function isDayPart(value: string | null | undefined): value is DayPart {
  return DAY_PARTS.some((p) => p.id === value);
}

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` → its numbers, or null when malformed or not a real calendar date (31 Feb). */
function dateKeyParts(date: string): { year: number; month: number; day: number } | null {
  const m = DATE_KEY.exec(date);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** True for a real calendar date written as `YYYY-MM-DD` (the value of an `<input type="date">`). */
export function isDateKey(value: string | null | undefined): value is string {
  return typeof value === 'string' && dateKeyParts(value) !== null;
}

/** The Europe/Amsterdam calendar date of an instant as `YYYY-MM-DD`. */
export function localDateKey(ms: number): string {
  const p = zonedParts(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${p.year}-${two(p.month)}-${two(p.day)}`;
}

/**
 * The window a date (and optionally a day part) stands for, in Europe/Amsterdam: [00:00, 24:00)
 * of that day, or [06:00, 12:00) for "ochtend". `to` is the last millisecond, as in the strip
 * cells. Built with zonedToMs, so the DST days hold 23 or 25 hours. Null for a malformed date.
 */
export function dayWindow(date: string, part: DayPart | null = null): { from: number; to: number } | null {
  const d = dateKeyParts(date);
  if (!d) return null;
  const p = part ? DAY_PARTS.find((x) => x.id === part) : undefined;
  const fromHour = p?.fromHour ?? 0;
  const toHour = p?.toHour ?? 24;
  const from = zonedToMs(d.year, d.month, d.day, fromHour);
  const to = toHour === 24 ? zonedToMs(d.year, d.month, d.day + 1) - 1 : zonedToMs(d.year, d.month, d.day, toHour) - 1;
  return { from, to };
}

/**
 * The part of a window still ahead: today's cell and today's chosen date are judged from `now`
 * on, as the strip does — a night closure that ended at 05:00 must not colour the afternoon.
 * A window wholly in the past collapses onto its last millisecond.
 */
export function windowFromNow(w: { from: number; to: number }, now: number): { from: number; to: number } {
  return { from: Math.max(w.from, Math.min(now, w.to)), to: w.to };
}

/** "HH:MM" wall-clock key in Europe/Amsterdam (used to detect recurring patterns). */
export function wallClockKey(ms: number): string {
  const p = zonedParts(ms);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * Calendar bounds [from, to] of a time window, *without* the "nothing in the past" clamp that
 * `timeWindowRange` applies. Use these to decide what actually starts or ends inside the window
 * (see `windowRelevance`): on Saturday the clamped window would start at "now", which would make
 * a closure that started on Friday evening look like a background measure.
 */
export function timeWindowBounds(id: TimeWindowId, now: number): { from: number; to: number } {
  switch (id) {
    case 'nu':
      return { from: now, to: now };
    case 'vandaag':
      return { from: startOfDay(now), to: startOfDay(now, 1) - 1 };
    case 'morgen':
      return { from: startOfDay(now, 1), to: startOfDay(now, 2) - 1 };
    case '7d':
      return { from: now, to: now + 7 * MS_DAY };
    case '30d':
      return { from: now, to: now + 30 * MS_DAY };
    case 'weekend': {
      const p = zonedParts(now);
      // Offset (in days) from today to the Friday that anchors the relevant weekend:
      // Sat/Sun/early-Monday look back to the weekend in progress, other days look ahead.
      let fridayOffset: number;
      if (p.weekday === 6) fridayOffset = -1;
      else if (p.weekday === 0) fridayOffset = -2;
      else if (p.weekday === 1 && p.hour < WEEKEND_END_HOUR) fridayOffset = -3;
      else fridayOffset = (5 - p.weekday + 7) % 7;
      return {
        from: zonedToMs(p.year, p.month, p.day + fridayOffset, WEEKEND_START_HOUR),
        // The last millisecond, as of a day: works that start at 06:00 on Monday stood on /dit-weekend/.
        to: zonedToMs(p.year, p.month, p.day + fridayOffset + 3, WEEKEND_END_HOUR) - 1,
      };
    }
    default:
      return { from: now, to: now };
  }
}

/**
 * Window [from, to] for a time chip, clamped so nothing in the past is reported.
 * "weekend" covers Friday 20:00 → Monday 06:00 of the current weekend when we are inside it,
 * otherwise the coming one.
 */
export function timeWindowRange(id: TimeWindowId, now: number): { from: number; to: number } {
  const { from, to } = timeWindowBounds(id, now);
  return { from: Math.max(from, now), to };
}

/** Does the item match the selected time chip at `now`? */
export function matchesTimeWindow(p: TimeSpan, id: TimeWindowId, now: number): boolean {
  return timeWindowTest(id, now)(p);
}

/**
 * `matchesTimeWindow` for many items: the window is worked out once. Its Europe/Amsterdam day
 * bounds go through Intl, and doing that per item cost ~300 ms over the ~12,000 map items on
 * every tap of Vandaag, Morgen or Dit weekend (INP).
 */
export function timeWindowTest(id: TimeWindowId, now: number): (p: TimeSpan) => boolean {
  if (id === 'nu') return (p) => isActiveAt(p, now);
  const { from, to } = timeWindowRange(id, now);
  return (p) => overlapsWindow(p, from, to);
}

/* ------------------------------------------------------------------------ */
/* How long does a measure run? (semi-permanent vs. real-time)              */
/* ------------------------------------------------------------------------ */

/** Everything that changes within a week gets a precise duration ("nog 3 dagen"). */
export const SHORT_HORIZON_MS = 7 * MS_DAY;
/** Beyond a month a measure is no longer planned work but a standing situation. */
export const MEDIUM_RUN_MS = 30 * MS_DAY;
/** Beyond three months we call it a long-running (semi-permanent) measure. */
export const LONG_RUN_MS = 90 * MS_DAY;

/**
 * Length of the measure in ms. With a known end that is `end - start`; when the end is open all
 * we honestly know is how long it has been running already, so an open-ended item that started
 * ten minutes ago counts as short (a traffic jam) and one from 2019 as long-running.
 */
export function measureLengthMs(p: TimeSpan, now: number): number {
  const { start, end } = itemInterval(p);
  if (!Number.isFinite(start)) return 0;
  if (Number.isFinite(end)) return Math.max(0, end - start);
  return Math.max(0, now - start);
}

/**
 * True for semi-permanent measures (width restrictions, multi-year closures).
 *
 * `threshold` lets a caller be stricter than the 90-day default. The "vandaag" and "dit weekend"
 * pages use `MEDIUM_RUN_MS`: someone asking what happens this weekend wants the works that start,
 * end or change then, not the width restriction that has stood since spring. Those measures are
 * not hidden — the page shows them in a counted, collapsed group.
 */
export function isLongRunning(p: TimeSpan, now: number, threshold: number = LONG_RUN_MS): boolean {
  return measureLengthMs(p, now) >= threshold;
}

/** Distance in ms to the nearest moment the item changes (its start or its end). */
export function msToNearestChange(p: TimeSpan, now: number): number {
  const { start, end } = itemInterval(p);
  let best = Number.POSITIVE_INFINITY;
  if (Number.isFinite(start)) best = Math.min(best, Math.abs(start - now));
  if (Number.isFinite(end)) best = Math.min(best, Math.abs(end - now));
  return best;
}

/* ------------------------------------------------------------------------ */
/* What actually changes inside a window? ("vandaag", "dit weekend")         */
/* ------------------------------------------------------------------------ */

/**
 * - `changes`     the item starts, ends or has a sub-period inside the window — news;
 * - `background`  it is active across the whole window without changing — a measure that was
 *                 already there before the window and is still there after it;
 * - `outside`     no overlap at all.
 */
export type WindowRelevance = 'changes' | 'background' | 'outside';

export interface WindowRelevanceOptions {
  /** Recurring sub-periods from the detail shard as ISO pairs, when known. */
  periods?: readonly (readonly [string, string])[] | null;
}

function insideWindow(ms: number, from: number, to: number): boolean {
  return Number.isFinite(ms) && ms >= from && ms <= to;
}

/** Classifies an item against the calendar bounds of a window (use `timeWindowBounds`). */
export function windowRelevance(
  p: TimeSpan,
  from: number,
  to: number,
  opts: WindowRelevanceOptions = {},
): WindowRelevance {
  if (!overlapsWindow(p, from, to)) return 'outside';
  const { start, end } = itemInterval(p);
  if (insideWindow(start, from, to) || insideWindow(end, from, to)) return 'changes';
  for (const period of opts.periods ?? []) {
    if (insideWindow(toMs(period[0]), from, to) || insideWindow(toMs(period[1]), from, to)) return 'changes';
  }
  return 'background';
}

/** Age of the data in minutes (NaN when unparsable). */
export function ageMinutes(generatedIso: string, now: number): number {
  const g = toMs(generatedIso);
  return Number.isNaN(g) ? Number.NaN : (now - g) / MS_MINUTE;
}
