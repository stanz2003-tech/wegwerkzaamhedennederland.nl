/**
 * Time phrases: "until Sat 3 Oct 10:00", "starts Fri 2 Oct 22:00", "Wed 30 Sep 20:00–05:00" —
 * when a measure bites, said from the moment or the window the reader asked about, never from "now".
 * The answer card, the list rows and the detail banner all take their time words from here, so
 * they cannot contradict each other.
 *
 * Safety: a phrase that names an end can suggest a reopening. So
 *   - for a closure the end is the end of the run of back-to-back stretches that are as heavy as
 *     the asked one or heavier ("dicht, then dicht again" ends where the second one ends);
 *   - a lighter verdict never reaches past a heavier stretch: "until Fri 22:00, then road
 *     closed", not "until Sun 06:00" with the closure hidden inside;
 *   - nothing past `tlTo` (where the working times stop being known) is stated as an end;
 *   - without a timeline or periods the end is the end of the whole item: the latest possible
 *     end, so the map (which has no detail, `d: null`) errs on the late side.
 * An end that is not known is said as unknown; nothing is guessed.
 *
 * Dates: an instant at 00:00 London is a date without a time (Street Manager publishes many
 * permits that way; the pipeline stores an end date as the next midnight). Such an end reads
 * "until the end of Fri 11 Dec", such a start "starts Sat 12 Sep": never "00:00" on its own.
 * Words come from data/words.ts (fixed lists, never Intl).
 *
 * Labels only: every level comes from `itemVerdict`, unchanged. Pure; unit-tested in
 * web/test/time-phrase.test.mjs.
 */
import { itemVerdict, periodsOf, type ForecastItem } from './forecast';
import { itemInterval, toMs, zonedParts } from './time';
import { parseTimeline, segmentAt, segmentsIn, type TimeSegment } from './timeline';
import { VERDICT_SEVERITY, type VehicleMode, type VerdictLevel } from './verdict';
import { clockLabel, dayLabel, dayTimeLabel as wordsDayTimeLabel, endDayLabel, isLondonMidnight } from './words';

/** Said when the source gave no end. */
export const OPEN_END_PHRASE = 'no end date given';

/** Two stretches closer than this are back-to-back (the pipeline cuts at whole minutes). */
const TOUCH_MS = 60_000;
const DAY_MS = 86_400_000;
/** A window up to this long is "a day" (a day cell, "today"); 25 h covers the DST day. */
const DAY_WINDOW_MS = 25 * 3_600_000;

/**
 * "Sat 3 Oct 10:00"; "Sun 19 Dec 2032 16:00" when the date is in another year than `ref` or more
 * than ~10 months from it (a Dutch cycle-path closure read "until Sun 19 Dec 17:00" while it ran
 * until 2032). `ref` is the moment the phrase is said from; it defaults to now.
 */
export function dayTimeLabel(ms: number, ref: number = Date.now()): string {
  return wordsDayTimeLabel(ms, ref);
}

/** A start: "Sat 12 Sep 22:00", or "Sat 12 Sep" for a date without a time (London midnight). */
function startLabel(ms: number, ref: number): string {
  return isLondonMidnight(ms) ? dayLabel(ms, ref) : dayTimeLabel(ms, ref);
}

/** An end: "Sat 12 Sep 22:00", or "the end of Fri 11 Dec" for an end at London midnight. */
function endLabel(ms: number, ref: number): string {
  return isLondonMidnight(ms) ? `the end of ${endDayLabel(ms, ref)}` : dayTimeLabel(ms, ref);
}

function severity(level: VerdictLevel): number {
  return VERDICT_SEVERITY.indexOf(level);
}

function isClosure(level: VerdictLevel): boolean {
  return level === 'dicht' || level === 'rijbaan';
}

/**
 * What holds from a moment on, before it is worded:
 *   until    the run ends at `end` (before `tlTo`); `after` names what follows back-to-back
 *   atLeast  the run reaches `tlTo`: closed at least until then, unknown after it
 *   open     the run has no end
 *   overdue  a Street Manager permit whose end date has passed without a completion notice
 *            (`d.overrun`): it was due to finish at `due`; nobody knows when it will
 *   starts   the measure does not bite at the moment; it begins at `at`
 * null when nothing true can be said (over, or past what the timeline knows).
 */
export type TimeFact =
  | { kind: 'until'; end: number; after: string | null }
  | { kind: 'atLeast'; until: number }
  | { kind: 'open' }
  | { kind: 'overdue'; due: number }
  | { kind: 'starts'; at: number }
  | null;

/**
 * "was due to finish on Fri 27 Nov" for a date-only due date (stored as the next London
 * midnight), "was due to finish on Fri 27 Nov at 16:30" otherwise.
 */
export function duePhrase(due: number, ref: number = Date.now()): string {
  if (isLondonMidnight(due)) return `was due to finish on ${endDayLabel(due, ref)}`;
  return `was due to finish on ${dayLabel(due, ref)} at ${clockLabel(due)}`;
}

function endFact(end: number, knownUntil: number, after: string | null): TimeFact {
  if (!Number.isFinite(end)) return { kind: 'open' };
  if (Number.isFinite(knownUntil) && end >= knownUntil) return { kind: 'atLeast', until: knownUntil };
  return { kind: 'until', end, after };
}

/** The stretch that starts where `end` is, if any (never one that ends before it). */
function touching(segments: readonly TimeSegment[], end: number): TimeSegment | undefined {
  return segments.find((s) => Math.abs(s.start - end) < TOUCH_MS && s.end > end);
}

function timelineAt(item: ForecastItem, mode: VehicleMode, at: number, segments: readonly TimeSegment[], knownUntil: number): TimeFact {
  // Past tlTo the verdict itself says that the working times are not known yet.
  if (Number.isFinite(knownUntil) && at >= knownUntil) return null;
  const seg = segmentAt(segments, at);
  if (!seg) {
    // In a gap: the next stretch that concerns this mode, else simply the next one.
    const later = segments.filter((s) => s.start >= at);
    const next = later.find((s) => itemVerdict(item, mode, s.start).level !== 'nvt') ?? later[0];
    return next ? { kind: 'starts', at: next.start } : null;
  }
  const level = itemVerdict(item, mode, at).level;
  let end = seg.end;
  let after: string | null = null;
  while (Number.isFinite(end) && !(Number.isFinite(knownUntil) && end >= knownUntil)) {
    const next = touching(segments, end);
    if (!next) break;
    const v = itemVerdict(item, mode, Math.max(next.start, end));
    // Same level: one run. Heavier after a closure: still closed, so the run goes on (saying
    // "until X" there would suggest a reopening). Anything else ends the run and is named; a
    // heavier stretch after a lighter one is never swallowed by it.
    const merge = v.level === level || (isClosure(level) && severity(v.level) < severity(level));
    if (!merge) {
      after = v.label.toLowerCase();
      break;
    }
    end = next.end;
  }
  return endFact(end, knownUntil, after);
}

function spanAt(item: ForecastItem, at: number, knownUntil: number): TimeFact {
  const { start, end } = itemInterval(item.f.properties);
  if (at < start) return { kind: 'starts', at: start };
  if (at > end) return null;
  const periods = periodsOf(item);
  if (periods.length === 0) return endFact(end, knownUntil, null);
  const inside = periods.find((p) => p.start <= at && at <= p.end);
  if (!inside) {
    const next = periods.find((p) => p.start > at);
    return next ? { kind: 'starts', at: next.start } : null;
  }
  const following = (stop: number): (typeof periods)[number] | undefined => periods.find((x) => Math.abs(x.start - stop) < TOUCH_MS && x.end > stop);
  let stop = inside.end;
  for (let p = following(stop); p; p = following(stop)) stop = p.end;
  return endFact(stop, knownUntil, null);
}

/** An overrunning permit (only known from the detail): overdue once it has started. */
function overdueAt(item: ForecastItem, at: number): TimeFact | undefined {
  if (!item.d?.overrun) return undefined;
  const due = toMs(item.d.due ?? null);
  if (!Number.isFinite(due)) return undefined;
  const { start } = itemInterval(item.f.properties);
  return at < start ? { kind: 'starts', at: start } : { kind: 'overdue', due };
}

/** What holds at `at` for this mode; see `TimeFact`. */
export function factAt(item: ForecastItem, mode: VehicleMode, at: number): TimeFact {
  const overdue = overdueAt(item, at);
  if (overdue) return overdue;
  const segments = parseTimeline(item.d?.tl);
  const knownUntil = toMs(item.d?.tlTo ?? null);
  return segments.length > 0 ? timelineAt(item, mode, at, segments, knownUntil) : spanAt(item, at, knownUntil);
}

/**
 * The words for a `TimeFact`; '' for null. `ref` is the moment the phrase is said from (for the
 * year rule of `dayTimeLabel`); it defaults to now.
 */
export function factPhrase(fact: TimeFact, ref: number = Date.now()): string {
  if (!fact) return '';
  switch (fact.kind) {
    case 'open':
      return OPEN_END_PHRASE;
    case 'overdue':
      return `${duePhrase(fact.due, ref)}, no completion notice yet`;
    case 'starts':
      return `starts ${startLabel(fact.at, ref)}`;
    case 'atLeast':
      return `until at least ${endLabel(fact.until, ref)}, not yet known after that`;
    default:
      return `until ${endLabel(fact.end, ref)}${fact.after ? `, then ${fact.after}` : ''}`;
  }
}

/**
 * How long what applies at `at` lasts: "until Sat 3 Oct 10:00", "until Sat 3 Oct 06:00, then open,
 * delays possible", "until the end of Fri 11 Dec" (a date-only end), "until at least …, not yet
 * known after that", "no end date given", "was due to finish on Fri 27 Nov, no completion notice
 * yet" (an overrunning permit), or "starts Fri 2 Oct 22:00" when the measure does not bite at `at` yet. '' when nothing true can be said (over, or past what the timeline knows).
 */
export function phraseAt(item: ForecastItem, mode: VehicleMode, at: number): string {
  return factPhrase(factAt(item, mode, at), at);
}

/* ---------------------------------- windows ---------------------------------- */

interface Stretch {
  start: number;
  end: number;
}

function mergeStretches(list: readonly Stretch[]): Stretch[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: Stretch[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start - last.end < TOUCH_MS) out[out.length - 1] = { start: last.start, end: Math.max(last.end, s.end) };
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

/** "all day", "all weekend" (a window that ends on a Monday), else "the whole period". */
function wholeWindowLabel(from: number, to: number): string {
  if (to - from <= DAY_WINDOW_MS) return 'all day';
  return zonedParts(to).weekday === 1 ? 'all weekend' : 'the whole period';
}

/** "Sat 12 Sep 22:00 to Mon 14 Sep 05:00"; "Sat 12 Sep to Mon 14 Sep" for date-only ends. */
function rangeLabel(start: number, end: number, ref: number): string {
  if (isLondonMidnight(start) && isLondonMidnight(end)) {
    const first = dayLabel(start, ref);
    const last = endDayLabel(end, ref);
    return first === last ? first : `${first} to ${last}`;
  }
  return `${startLabel(start, ref)} to ${endLabel(end, ref)}`;
}

/** "Wed 30 Sep 20:00–05:00", "Fri 2 Oct 22:00 to Mon 5 Oct 05:00", "until …", "from …". */
function stretchLabel(s: Stretch, from: number, to: number): string {
  const startsBefore = s.start < from - TOUCH_MS;
  const endsAfter = !Number.isFinite(s.end) || s.end > to + TOUCH_MS;
  const short = Number.isFinite(s.end) && s.end - s.start < DAY_MS;
  if (startsBefore && !endsAfter) return `until ${endLabel(s.end, from)}`;
  if (!Number.isFinite(s.end) || (endsAfter && !short)) return `from ${startLabel(s.start, from)}`;
  return short ? `${dayLabel(s.start, from)} ${clockLabel(s.start)}–${clockLabel(s.end)}` : rangeLabel(s.start, s.end, from);
}

/** Two parts as they are; more as the first two and "and more". */
function firstParts(parts: readonly string[], join: string): string {
  return parts.length > 2 ? `${parts[0]}, ${parts[1]} and more` : parts.join(join);
}

/** The stretches inside the window that carry the window's verdict level or a heavier one. */
function windowStretches(item: ForecastItem, mode: VehicleMode, from: number, to: number, level: VerdictLevel): Stretch[] {
  const segments = parseTimeline(item.d?.tl);
  if (segments.length > 0) {
    return segmentsIn(segments, from, to).filter((s) => {
      const l = itemVerdict(item, mode, Math.max(s.start, from)).level;
      return l !== 'nvt' && l !== 'geen' && severity(l) <= severity(level);
    });
  }
  const periods = periodsOf(item);
  if (periods.length > 0) return periods.filter((p) => p.start <= to && p.end >= from);
  const span = itemInterval(item.f.properties);
  return span.start <= to && span.end >= from ? [span] : [];
}

/* --------------------------------- strip days -------------------------------- */

/** One run of a strip day: "until 05:30" (since before the day), "21:00–05:30", "from 21:00". */
function runLabel(s: Stretch, day: { from: number }): string {
  if (s.start < day.from - TOUCH_MS) return `until ${clockLabel(s.end)}`;
  if (!Number.isFinite(s.end) || s.end - s.start >= DAY_MS) return `from ${clockLabel(s.start)}`;
  return `${clockLabel(s.start)}–${clockLabel(s.end)}`;
}

/**
 * When `level` (or heavier) holds on one day of the 14-day strip, in the real clock times of the
 * items: "21:00–05:30" (into the next morning), "until 05:30" (since before the day), "from 21:00"
 * (no end within a day), "all day"; two runs joined by "and", "… and more" after the first two. The stretches of
 * all `items` (timeline, periods, else the whole span) are merged, also across midnight and a day
 * beyond the cell, so a run is never cut short. The day-part hours this replaces said "18:00–24:00"
 * for a closure from 21:00 to 05:30 (review 2026-10-16). `day` is the calendar day; `judged` the
 * part of it the cell answers for (from now on for today). Null when no run touches `judged`.
 */
export function daySpan(
  items: readonly ForecastItem[],
  mode: VehicleMode,
  level: VerdictLevel,
  day: { from: number; to: number },
  judged: { from: number; to: number },
): string | null {
  const from = day.from - DAY_MS;
  const to = day.to + DAY_MS;
  const runs = mergeStretches(items.flatMap((it) => windowStretches(it, mode, from, to, level))).filter((s) => s.start <= judged.to && s.end > judged.from);
  if (runs.length === 0) return null;
  // "all day" is about the calendar day: at 22:40 a closure from 21:00 covers the rest of today,
  // and still is a night closure.
  if (runs.some((s) => s.start <= day.from + TOUCH_MS && s.end >= day.to - TOUCH_MS)) return 'all day';
  const text = firstParts(runs.map((s) => runLabel(s, day)), ' and ');
  // Past `tlTo` the working times are not known: "until 05:00" alone would suggest a reopening.
  // Up to and including the next midnight, where the pipeline also cuts a timeline off.
  const unknownTail = items.some((it) => {
    const knownUntil = toMs(it.d?.tlTo ?? null);
    return Number.isFinite(knownUntil) && knownUntil > judged.from && knownUntil <= day.to + TOUCH_MS;
  });
  return unknownTail ? `${text}, not yet known after that` : text;
}

/** "not yet known after Fri 9 Oct 22:00"; "not yet known from Fri 9 Oct" at a London midnight. */
function unknownAfterLabel(knownUntil: number, ref: number): string {
  return isLondonMidnight(knownUntil) ? `not yet known from ${dayLabel(knownUntil, ref)}` : `not yet known after ${dayTimeLabel(knownUntil, ref)}`;
}

/**
 * When the measure bites inside the window [from, to]: "all day" / "all weekend" when it covers
 * the window, else up to two stretches ("Wed 30 Sep 20:00–05:00"), "… and more" when there are
 * more. Only the stretches with the window's verdict level or a heavier one count, so the
 * phrase belongs to the pill next to it. '' when nothing applies (outside the working times,
 * or not for this mode).
 */
export function phraseIn(item: ForecastItem, mode: VehicleMode, from: number, to: number): string {
  const level = itemVerdict(item, mode, undefined, { from, to }).level;
  if (level === 'nvt' || level === 'geen') return '';
  const knownUntil = toMs(item.d?.tlTo ?? null);
  const unknownTail = Number.isFinite(knownUntil) && knownUntil < to;
  const merged = mergeStretches(windowStretches(item, mode, from, to, level));
  if (merged.length === 0) return unknownTail ? unknownAfterLabel(knownUntil, from) : '';
  if (merged.some((s) => s.start <= from + TOUCH_MS && s.end >= to - TOUCH_MS)) return wholeWindowLabel(from, to);
  const text = firstParts(merged.map((s) => stretchLabel(s, from, to)), ', ');
  return unknownTail ? `${text}, not yet known after that` : text;
}
