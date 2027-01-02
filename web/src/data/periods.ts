/**
 * Summarising recurring sub-periods of an item ("ma–vr 22:00–05:00") or listing the next few.
 * Pure; unit-tested.
 */
import { perObject } from './lazy';
import { MS, toMs, wallClockKey, zonedParts } from './time';

export interface Period {
  start: number;
  end: number;
}

export type PeriodSummary =
  | { kind: 'none' }
  | {
      kind: 'pattern';
      /** e.g. "ma–vr" or "vr, za" */
      days: string;
      /** e.g. "22:00" */
      from: string;
      /** e.g. "05:00" */
      to: string;
      /** First start and last end of the whole series. */
      first: number;
      last: number;
      count: number;
    }
  | { kind: 'list'; items: readonly Period[]; more: number };

/** The working times as published: [start, end] in ISO, '' for an open end. */
export type PeriodPairs = readonly (readonly [string, string])[];

const DAY_SHORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'] as const;
/** Monday-first order used for ranges. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const readPeriods = perObject((periods: PeriodPairs): readonly Period[] => {
  const out: Period[] = [];
  for (const [s, e] of periods) {
    const start = toMs(s);
    const end = e === '' ? Number.POSITIVE_INFINITY : toMs(e);
    if (Number.isFinite(start) && !Number.isNaN(end) && end >= start) out.push({ start, end });
  }
  return out.sort((a, b) => a.start - b.start);
});

/**
 * Validated, sorted periods. An end of '' is an open end (the block runs on without a known end)
 * and is read as +Infinity: dropping it made a moment inside the last, open block read "Geen
 * hinder · buiten werktijden".
 */
export function parsePeriods(periods: PeriodPairs | undefined | null): readonly Period[] {
  return periods ? readPeriods(periods) : [];
}

/** Formats a set of weekdays (0 = Sunday) as "ma–vr", "za, zo" or "dagelijks". */
export function formatWeekdaySet(days: ReadonlySet<number>): string {
  if (days.size === 7) return 'dagelijks';
  const ordered = DAY_ORDER.filter((d) => days.has(d));
  if (ordered.length === 0) return '';
  const idx = ordered.map((d) => DAY_ORDER.indexOf(d));
  const contiguous = idx.every((v, i) => i === 0 || v === (idx[i - 1] ?? -1) + 1);
  if (contiguous && ordered.length >= 3) {
    const first = ordered[0] ?? 0;
    const last = ordered[ordered.length - 1] ?? 0;
    return `${DAY_SHORT[first]}–${DAY_SHORT[last]}`;
  }
  return ordered.map((d) => DAY_SHORT[d]).join(', ');
}

/** Work that starts at or after this, or ends by `NIGHT_ENDS`, is night work. */
const NIGHT_STARTS = '17:00';
const NIGHT_ENDS = '07:00';

/** The word for daily hours: "elke nacht" 21:00–05:00, "elke dag" 07:00–16:00 and 11:00–00:00. */
export function dailyWord(from: string, to: string): 'elke nacht' | 'elke dag' {
  const isNight = from > to ? from >= NIGHT_STARTS && to !== '00:00' : to <= NIGHT_ENDS;
  return isNight ? 'elke nacht' : 'elke dag';
}

/** Calendar day number of a moment in Europe/Amsterdam (consecutive days differ by 1). */
function dayNumber(ms: number): number {
  const p = zonedParts(ms);
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / MS.day);
}

/**
 * True when the periods fall on every `days` weekday between the first and the last: with a week
 * skipped, "ma–wo 09:30–15:30" would name days on which nothing happens.
 */
function coversEveryDay(source: readonly Period[], days: ReadonlySet<number>): boolean {
  const starts = new Set(source.map((p) => dayNumber(p.start)));
  const last = Math.max(...starts);
  for (let d = Math.min(...starts); d <= last; d += 1) {
    if (days.has(new Date(d * MS.day).getUTCDay()) && !starts.has(d)) return false;
  }
  return true;
}

/**
 * Detects a regular pattern: ≥ 3 periods that all start and end at the same wall-clock times,
 * each last less than 24 h and skip none of their weekdays. Otherwise lists the first `maxList`
 * periods not yet ended.
 */
export function summarizePeriods(
  periods: PeriodPairs | undefined,
  now: number,
  maxList = 5,
): PeriodSummary {
  const all = parsePeriods(periods);
  if (all.length === 0) return { kind: 'none' };
  const relevant = all.filter((p) => p.end >= now);
  const source = relevant.length > 0 ? relevant : all;

  // An open end has no wall-clock time, so a series with one is never a regular pattern.
  if (source.length >= 3 && source.every((p) => Number.isFinite(p.end))) {
    const startKey = wallClockKey(source[0]?.start ?? 0);
    const endKey = wallClockKey(source[0]?.end ?? 0);
    const regular = source.every(
      (p) => p.end - p.start < MS.day && wallClockKey(p.start) === startKey && wallClockKey(p.end) === endKey,
    );
    const days = new Set<number>(source.map((p) => zonedParts(p.start).weekday));
    if (regular && coversEveryDay(source, days)) {
      return {
        kind: 'pattern',
        days: formatWeekdaySet(days),
        from: startKey,
        to: endKey,
        first: source[0]?.start ?? 0,
        last: source[source.length - 1]?.end ?? 0,
        count: source.length,
      };
    }
  }
  return { kind: 'list', items: source.slice(0, maxList), more: Math.max(0, source.length - maxList) };
}
