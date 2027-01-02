/**
 * Time phrases: "tot za 3 okt 10:00", "begint vr 2 okt 22:00", "wo 30 sep 20:00–05:00" — when a
 * measure bites, said from the moment or the window the reader asked about, never from "now".
 * The answer card, the list rows and the detail banner all take their time words from here, so
 * they cannot contradict each other.
 *
 * Safety: a phrase that names an end can suggest a reopening. So
 *   - for a closure the end is the end of the run of back-to-back stretches that are as heavy as
 *     the asked one or heavier ("dicht, then dicht again" ends where the second one ends);
 *   - a lighter verdict never reaches past a heavier stretch: "doorrijden mogelijk tot vr 22:00,
 *     daarna weg dicht", not "tot zo 06:00" with the closure hidden inside;
 *   - nothing past `tlTo` (where the working times stop being known) is stated as an end;
 *   - without a timeline or periods the end is the end of the whole item: the latest possible
 *     end, so the map (which has no detail, `d: null`) errs on the late side.
 * An end that is not known is said as unknown; nothing is guessed.
 *
 * Labels only: every level comes from `itemVerdict`, unchanged. Pure; unit-tested in
 * web/test/time-phrase.test.mjs.
 */
import { itemVerdict, periodsOf, type ForecastItem } from './forecast';
import { dailyWord, summarizePeriods } from './periods';
import { DAY_PARTS, dayWindow, itemInterval, localDateKey, startOfDay, toMs, zonedParts } from './time';
import { parseTimeline, segmentAt, segmentsIn, type TimeSegment } from './timeline';
import { VERDICT_META, VERDICT_SEVERITY, appliesToMode, unknownTimesHint, type Verdict, type VehicleMode, type VerdictLevel } from './verdict';

/** Said when the wegbeheerder gave no end. */
export const OPEN_END_PHRASE = 'einde niet opgegeven';

/** Two stretches closer than this are back-to-back (the pipeline cuts at whole minutes). */
const TOUCH_MS = 60_000;
const DAY_MS = 86_400_000;
/** A window up to this long is "a day" (a day cell, "vandaag"); 25 h covers the DST day. */
const DAY_WINDOW_MS = 25 * 3_600_000;

// Kept local: data/ modules do not import from ui/ (verdict.ts and answer.ts do the same).
// The output matches ui/format.ts fmtDayTime / fmtDay / fmtTime.
const TZ = 'Europe/Amsterdam';
const DAY_TIME_FMT = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const DAY_FMT = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const TIME_FMT = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

function clean(s: string): string {
  return s.replace(/\./g, '').replace(/,\s*/g, ' ').replace(' om ', ' ').trim();
}

/**
 * Beyond this, "zo 19 dec" stops being unambiguous: the cycle-path closure on the Merwedebrug read
 * "Tot zo 19 dec 17:00" while it runs until 19 December 2032.
 */
const YEAR_AFTER_MS = 300 * DAY_MS;
const YEAR_FMT = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, year: 'numeric' });

function withYear(label: string, ms: number): string {
  return ms - Date.now() > YEAR_AFTER_MS ? `${label} ${YEAR_FMT.format(ms)}` : label;
}

/** "za 3 okt 10:00"; "zo 19 dec 17:00 2032" when the date is more than ~10 months away */
export function dayTimeLabel(ms: number): string {
  const label = clean(DAY_TIME_FMT.format(ms));
  if (ms - Date.now() <= YEAR_AFTER_MS) return label;
  // The year goes with the date, not after the clock: "zo 19 dec 2032 17:00".
  const clock = clockLabel(ms);
  return `${withYear(label.slice(0, label.length - clock.length).trim(), ms)} ${clock}`;
}

/** "za 3 okt" */
export function dayLabel(ms: number): string {
  return withYear(clean(DAY_FMT.format(ms)), ms);
}

/** "za 26 – zo 27 dec", "do 31 dec – vr 1 jan"; one day is "do 24 dec". */
export function dayRangeLabel(from: number, to: number): string {
  const [first, last] = [dayLabel(from), dayLabel(to)];
  if (first === last) return first;
  const month = last.split(' ').slice(2).join(' ');
  return `${first.endsWith(` ${month}`) ? first.slice(0, -month.length - 1) : first} – ${last}`;
}

export function clockLabel(ms: number): string {
  return TIME_FMT.format(ms);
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
 *   starts   the measure does not bite at the moment; it begins at `at`
 * null when nothing true can be said (over, or past what the timeline knows).
 */
export type TimeFact =
  | { kind: 'until'; end: number; after: string | null }
  | { kind: 'atLeast'; until: number }
  | { kind: 'open' }
  | { kind: 'starts'; at: number }
  | null;

/** Up to where the working times of a melding are published; Infinity when all of them are. */
function knownUntilOf(item: ForecastItem): number {
  const until = toMs(item.d?.tlTo ?? null);
  return Number.isFinite(until) ? until : Number.POSITIVE_INFINITY;
}

function endFact(end: number, knownUntil: number, after: string | null): TimeFact {
  if (!Number.isFinite(end)) return { kind: 'open' };
  // Also a minute before it ("until 23:59"): there the list of times stops, not the work.
  if (Number.isFinite(knownUntil) && end >= knownUntil - TOUCH_MS) return { kind: 'atLeast', until: knownUntil };
  return { kind: 'until', end, after };
}

/**
 * The stretch that starts where `end` is, if any. Not one that is over within the minute: the
 * lighter work between "until 23:59" and "from 00:00" is no reopening.
 */
function touching(segments: readonly TimeSegment[], end: number): TimeSegment | undefined {
  return segments.find((s) => Math.abs(s.start - end) <= TOUCH_MS && s.end > end + TOUCH_MS);
}

function timelineAt(item: ForecastItem, mode: VehicleMode, at: number, segments: readonly TimeSegment[], knownUntil: number): TimeFact {
  // Past tlTo the verdict itself says "Nog niet bekend · de werktijden zijn bekend tot …".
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
    // "tot X" there would suggest a reopening). Anything else ends the run and is named; a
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
  if (at >= end || at >= knownUntil) return null;
  const periods = periodsOf(item);
  if (periods.length === 0) return endFact(end, knownUntil, null);
  const inside = periods.find((p) => p.start <= at && at < p.end);
  if (!inside) {
    const next = periods.find((p) => p.start > at);
    return next ? { kind: 'starts', at: next.start } : null;
  }
  const following = (stop: number): (typeof periods)[number] | undefined => periods.find((x) => Math.abs(x.start - stop) <= TOUCH_MS && x.end > stop);
  let stop = inside.end;
  for (let p = following(stop); p; p = following(stop)) stop = p.end;
  return endFact(stop, knownUntil, null);
}

/** What holds at `at` for this mode; see `TimeFact`. */
export function factAt(item: ForecastItem, mode: VehicleMode, at: number): TimeFact {
  const segments = parseTimeline(item.d?.tl);
  const knownUntil = knownUntilOf(item);
  return segments.length > 0 ? timelineAt(item, mode, at, segments, knownUntil) : spanAt(item, at, knownUntil);
}

/** The words for a `TimeFact`; '' for null. */
export function factPhrase(fact: TimeFact): string {
  if (!fact) return '';
  switch (fact.kind) {
    case 'open':
      return OPEN_END_PHRASE;
    case 'starts':
      return `begint ${dayTimeLabel(fact.at)}`;
    case 'atLeast':
      return `tot minstens ${dayTimeLabel(fact.until)}, daarna nog niet bekend`;
    default:
      return `tot ${dayTimeLabel(fact.end)}${fact.after ? `, daarna ${fact.after}` : ''}`;
  }
}

/**
 * How long what applies at `at` lasts: "tot za 3 okt 10:00", "tot za 3 okt 10:00, daarna
 * doorrijden mogelijk", "tot minstens …, daarna nog niet bekend", "einde niet opgegeven", or
 * "begint vr 2 okt 22:00" when the measure does not bite at `at` yet. '' when nothing true can
 * be said (over, or past what the timeline knows).
 */
export function phraseAt(item: ForecastItem, mode: VehicleMode, at: number): string {
  return factPhrase(factAt(item, mode, at));
}

/* ---------------------------------- windows ---------------------------------- */

interface Stretch {
  start: number;
  end: number;
}

/** In order, with what is back-to-back or overlaps joined. */
export function mergeStretches(list: readonly Stretch[]): Stretch[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: Stretch[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start - last.end <= TOUCH_MS) out[out.length - 1] = { start: last.start, end: Math.max(last.end, s.end) };
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

/** What people call the window, and from when on a closure has to hold to be called that. */
interface NamedWindow {
  from: number;
  label: string;
}

/**
 * "de hele ochtend", "hele dag", "het hele weekend" (a window that ends on a Monday), else "de hele
 * periode". Asked at 15:11 about today or this afternoon, a closure that began at 14:30 holds for all
 * that is left and still is not "hele dag" (Rijssen, 25 December 2026).
 */
function namedWindow(from: number, to: number): NamedWindow {
  if (to - from > DAY_WINDOW_MS) return { from, label: zonedParts(to).weekday === 1 ? 'het hele weekend' : 'de hele periode' };
  for (const { id, toHour } of DAY_PARTS) {
    const part = dayWindow(localDateKey(from), id);
    // The evening ends when the day does: only a window that starts with it is about the evening.
    const isPart = part !== null && Math.abs(part.to - to) <= TOUCH_MS && (toHour < 24 || Math.abs(part.from - from) <= TOUCH_MS);
    if (isPart) return { from: part.from, label: `de hele ${id}` };
  }
  return { from: startOfDay(from), label: 'hele dag' };
}

/** The words for a closure that holds for the whole window. */
export function wholeWindowLabel(from: number, to: number): string {
  return namedWindow(from, to).label;
}

/** "ma 4 – wo 6 jan", "ma 18 jan, hele dag"; null when the stretch is not made of whole days. */
function wholeDaysLabel(s: Stretch): string | null {
  if (clockLabel(s.start) !== '00:00' || !['00:00', '23:59'].includes(clockLabel(s.end))) return null;
  const days = dayRangeLabel(s.start, s.end - 1);
  return days === dayLabel(s.start) ? `${days}, hele dag` : days;
}

/** "tot vr 8 jan 16:00"; "t/m vr 8 jan" for an end at midnight or a minute before it. */
export function endLabel(end: number): string {
  return ['00:00', '23:59'].includes(clockLabel(end)) ? `t/m ${dayLabel(end - 1)}` : `tot ${dayTimeLabel(end)}`;
}

/** "wo 30 sep 20:00–05:00", "vr 2 okt 22:00 – ma 5 okt 05:00", "tot …", "vanaf …". */
export function stretchLabel(s: Stretch, from: number, to: number): string {
  const startsBefore = s.start < from - TOUCH_MS;
  const endsAfter = !Number.isFinite(s.end) || s.end > to + TOUCH_MS;
  const short = Number.isFinite(s.end) && s.end - s.start < DAY_MS;
  if (startsBefore && !endsAfter) return `tot ${dayTimeLabel(s.end)}`;
  if (!Number.isFinite(s.end) || (endsAfter && !short)) return `vanaf ${dayTimeLabel(s.start)}`;
  const days = wholeDaysLabel(s);
  if (days) return days;
  return short ? `${dayLabel(s.start)} ${clockLabel(s.start)}–${clockLabel(s.end)}` : `${dayTimeLabel(s.start)} – ${dayTimeLabel(s.end)}`;
}

/** "minstens t/m zo 24 jan", "tot minstens za 23 jan 12:00": there the published hours stop, not the closure. */
export function atLeastLabel(edge: number): string {
  return clockLabel(edge) === '00:00' ? `minstens t/m ${dayLabel(edge - 1)}` : `tot minstens ${dayTimeLabel(edge)}`;
}

/** The edge at which a stretch stops because the published hours do ("until 23:59" too), if any. */
export function edgeOf(s: Stretch, edges: readonly number[]): number | undefined {
  return edges.find((edge) => Math.abs(s.end - edge) <= TOUCH_MS);
}

/**
 * `stretchLabel` for one closure, seen from `from`: "vanaf ma 18 jan 08:00, minstens t/m zo 24 jan"
 * when it runs up to an edge; on the last known evening itself only that the end is not known yet.
 */
export function closureLabel(s: Stretch, from: number, edges: readonly number[]): string {
  const edge = edgeOf(s, edges);
  if (edge === undefined) return stretchLabel(s, from, Number.POSITIVE_INFINITY);
  if (s.start < from - TOUCH_MS) return atLeastLabel(edge);
  const until = dayLabel(s.start) === dayLabel(edge - 1) ? 'einde nog niet bekend' : atLeastLabel(edge);
  return `vanaf ${dayTimeLabel(s.start)}, ${until}`;
}

/** A long closure by its days: "ma 11 jan – vr 14 mei", "vanaf ma 11 jan". */
function daysLabel(s: Stretch, edges: readonly number[]): string {
  const edge = edgeOf(s, edges);
  if (edge !== undefined) return `vanaf ${dayLabel(s.start)}, ${atLeastLabel(edge)}`;
  return Number.isFinite(s.end) ? dayRangeLabel(s.start, s.end - 1) : `vanaf ${dayLabel(s.start)}`;
}

/** The longest of `others`, when it lasts over a day longer than the closure that is named first. */
function longRun(first: ClosedStretch, others: readonly ClosedStretch[]): ClosedStretch | null {
  const [longest] = [...others].sort((a, b) => b.end - b.start - (a.end - a.start));
  return longest && longest.end - longest.start > first.end - first.start + DAY_MS ? longest : null;
}

/**
 * ", en nog 2 keer" after the first closure. One that lasts much longer is named: at the
 * Westerscheldetunnel "di 5 jan 20:30–04:00, en nog 2 keer" hid four months (25 December 2026).
 */
function othersPhrase(first: Stretch, others: readonly Stretch[], edges: readonly number[], isPartlyKnown: boolean): string {
  if (others.length === 0) return '';
  const long = longRun(first, others);
  if (long && others.length === 1 && (!isPartlyKnown || edgeOf(long, edges) !== undefined)) return `, en ${daysLabel(long, edges)}`;
  return `, en nog ${isPartlyKnown ? 'minstens ' : ''}${others.length} keer${long ? `, o.a. ${daysLabel(long, edges)}` : ''}`;
}

/** The stretches inside the window that carry the window's verdict level or a heavier one; what ends as it starts is over. */
function windowStretches(item: ForecastItem, mode: VehicleMode, from: number, to: number, level: VerdictLevel): Stretch[] {
  const segments = parseTimeline(item.d?.tl);
  if (segments.length > 0) {
    return segmentsIn(segments, from, to).filter((s) => {
      const l = itemVerdict(item, mode, Math.max(s.start, from)).level;
      return l !== 'nvt' && l !== 'geen' && severity(l) <= severity(level);
    });
  }
  const periods = periodsOf(item);
  if (periods.length > 0) return periods.filter((p) => p.start <= to && p.end > from);
  // Without hours of its own it runs on without a gap, as far as is published.
  const { start, end } = itemInterval(item.f.properties);
  const span = { start, end: Math.min(end, knownUntilOf(item)) };
  return span.start <= to && span.end > from ? [span] : [];
}

/** A stretch of time during which a road is shut. */
export type ClosedStretch = Stretch;

/**
 * When the road is really shut for this mode inside [from, to]: only the closed stretches of the
 * measure, back-to-back ones joined, in order. A stretch keeps its own start and end, also where
 * they lie outside the window. Empty when nothing closes for this mode inside the window. With
 * `level` 'dicht' only the stretches where it is shut both ways.
 */
export function closedStretches(item: ForecastItem, mode: VehicleMode, from: number, to: number, level: 'dicht' | 'rijbaan' = 'rijbaan'): ClosedStretch[] {
  if (severity(itemVerdict(item, mode, undefined, { from, to }).level) > severity(level)) return [];
  return mergeStretches(windowStretches(item, mode, from, to, level));
}

/** When the heaviest thing a melding does inside [from, to] holds: its closures, else its hindrance. */
export function heldStretches(item: ForecastItem, mode: VehicleMode, from: number, to: number): ClosedStretch[] {
  const { level } = itemVerdict(item, mode, undefined, { from, to });
  return level === 'nvt' || level === 'geen' ? [] : mergeStretches(windowStretches(item, mode, from, to, level));
}

/** How far ahead a melding that lets traffic through now is searched for the hour the road shuts. */
const SHUTS_LATER_MS = 90 * DAY_MS;

/** What is left at `at` of a melding that runs then, as far as its times are known; null when nothing is. */
export function runLeft(item: ForecastItem, at: number): { from: number; to: number } | null {
  const ends = [toMs(item.f.properties.end ?? null), toMs(item.d?.tlTo ?? null) - 1, at + SHUTS_LATER_MS].filter(Number.isFinite);
  const to = Math.min(...ends);
  return to > at ? { from: at, to } : null;
}

/**
 * "weg dicht vanaf ma 18 jan 07:00" for a planned measure that shuts the road later than it starts
 * (`startsAt`): its verdict is that of its whole run (forecast.ts `aheadWindow`), and next to
 * "begint ma 4 jan 07:00" it read as two weeks of closure too many (13 meldingen on 2026-12-24).
 * '' when it shuts the road from the start, or not at all.
 *
 * With `hours` ("ma–vr 09:00–16:00", the pattern of its working hours) the closure is named with
 * them: "weg dicht ma–vr 09:00–16:00", and with its first day when that comes later than the
 * rhythm of the closures: "weg dicht vanaf ma 19 okt, ma–vr 09:00–16:00".
 */
export function closesLaterPhrase(item: ForecastItem, mode: VehicleMode, run: { from: number; to: number }, startsAt: number, hours: string | null = null): string {
  const { level, label } = itemVerdict(item, mode, undefined, run);
  if (level !== 'dicht' && level !== 'rijbaan') return '';
  const shut = closedStretches(item, mode, run.from, run.to, level);
  const [first] = shut;
  if (!first || first.start <= startsAt + TOUCH_MS) return '';
  const what = label.toLowerCase();
  // Hours that also cover lighter work say nothing about the closure alone.
  const isEveryHour = shut.length > 1 && mergeStretches(windowStretches(item, mode, run.from, run.to, 'hinder')).length === shut.length;
  if (hours === null || !isEveryHour) return `${what} vanaf ${dayTimeLabel(first.start)}`;
  const gaps = shut.slice(1).map((s, i) => s.start - (shut[i] as ClosedStretch).end);
  return first.start - startsAt <= Math.min(...gaps) ? `${what} ${hours}` : `${what} vanaf ${dayLabel(first.start)}, ${hours}`;
}

/* ------------------------ one street, several meldingen ----------------------- */

/** Until when what holds at `at` is known to last: Infinity without an end, -Infinity when nothing holds. */
function holdsUntil(item: ForecastItem, mode: VehicleMode, at: number): number {
  const fact = factAt(item, mode, at);
  if (!fact || fact.kind === 'starts') return Number.NEGATIVE_INFINITY;
  return fact.kind === 'until' ? fact.end : fact.kind === 'atLeast' ? fact.until : Number.POSITIVE_INFINITY;
}

/** The melding that keeps a street shut the longest, and the moment to ask it about. */
interface LastClosure {
  item: ForecastItem;
  at: number;
  until: number;
}

/**
 * Follows the closures of a street from the one that runs at `at` to the last one, as long as the
 * next one starts before the street would open: "tot vr 15 jan" was the end of the first melding,
 * while a second one took over on the 11th and ran until May (2026-12-24).
 */
function lastClosure(own: ForecastItem, street: readonly ForecastItem[], mode: VehicleMode, at: number, level: 'dicht' | 'rijbaan'): LastClosure {
  let last: LastClosure = { item: own, at, until: holdsUntil(own, mode, at) };
  while (Number.isFinite(last.until)) {
    const { until } = last;
    const longer = street
      .flatMap((item) => closedStretches(item, mode, at, until + TOUCH_MS, level).map((s) => ({ item, at: Math.max(s.start, at) })))
      .map((c) => ({ ...c, until: holdsUntil(c.item, mode, c.at) }))
      .reduce((best, c) => (c.until > best.until + TOUCH_MS ? c : best), last);
    if (longer === last) break;
    last = longer;
  }
  return last;
}

/** Until when these meldingen, all shut at `at`, keep a street shut without a break. */
export function shutUntil(closures: readonly ForecastItem[], mode: VehicleMode, at: number): number {
  return Math.max(...closures.map((own) => lastClosure(own, closures, mode, at, 'rijbaan').until));
}

/** When the street goes from open one way to shut both ways between `at` and `until`; null when it does not. */
function shutFrom(street: readonly ForecastItem[], mode: VehicleMode, at: number, until: number): number | null {
  const runs = mergeStretches(street.flatMap((item) => closedStretches(item, mode, at, until, 'dicht')));
  // Shut both ways already: a next melding that takes over then is no news.
  if (runs.some((s) => s.start <= at + TOUCH_MS)) return null;
  return runs.map((s) => s.start).find((start) => start < until - TOUCH_MS) ?? null;
}

/**
 * "Tot wanneer?" for a street or stretch that `own` shuts at `at`, over all its meldingen together
 * (`street`, also the ones that have yet to start).
 *   - They can be about different parts, so a later end than its own holds for "een deel": naming
 *     the first end said "tot do 24 dec" for a street that stayed shut until April.
 *   - The end alone promises an open road from then on, so what comes after it is said: "daarna
 *     dicht in één richting", "(elke nacht 21:00–13:00, t/m za 26 dec)", ", daarna weer dicht di
 *     29 dec 08:00–10:00", ", daarna nog 2 keer dicht t/m di 12 jan".
 *   - Open one way after it is no end of the full closures either: "daarna dicht in één richting,
 *     weer helemaal dicht vr 25 dec 20:00–05:00" (N324 at Nederasselt, September 2026).
 * `after`: the street as read for what comes back, when that is not how it is read for now.
 */
export function untilPhrase(own: ForecastItem, street: readonly ForecastItem[], mode: VehicleMode, at: number, after: readonly ForecastItem[] = street): string {
  const { level } = itemVerdict(own, mode, at);
  if (level !== 'dicht' && level !== 'rijbaan') return phraseAt(own, mode, at);
  const last = lastClosure(own, street, mode, at, level);
  // Shut in one direction now and completely before that ends: the start of that is the news.
  const full = level === 'rijbaan' ? shutFrom(street, mode, at, last.until) : null;
  if (full !== null) return `tot ${dayTimeLabel(full)}, daarna weg dicht`;
  const fact = factAt(last.item, mode, last.at);
  const part = last.item === own ? '' : Number.isFinite(last.until) ? 'een deel ' : 'een deel: ';
  if (fact?.kind !== 'until') return `${part}${factPhrase(fact)}`;
  const until = `${part}tot ${dayTimeLabel(fact.end)}`;
  const run = { at, end: fact.end, level };
  const stays = closureAt(street, mode, fact.end + TOUCH_MS);
  if (stays) return `${until}, daarna ${stays.label.toLowerCase()}${level === 'dicht' && stays.level === 'rijbaan' ? returnPhrase(after, mode, run, true) : ''}`;
  const again = returnPhrase(after, mode, run, false);
  if (again) return `${until}${again}`;
  return `${part}${factPhrase(fact)}${hasUnknownTimes(last.item) ? ` (${unknownTimesHint(Boolean(last.item.d))})` : ''}`;
}

/**
 * The moments at which the working times of these meldingen stop being known before the works end. Not
 * of works for other traffic: a cycle path took the end from the closure of the N757 (September 2026).
 */
export function knownEdges(street: readonly ForecastItem[], mode: VehicleMode): number[] {
  return street.filter((item) => appliesToMode(item.f.properties.veh, mode) && knownUntilOf(item) < itemInterval(item.f.properties).end).map(knownUntilOf);
}

/** How a closure that comes back is called: after the road opened, or while it stays shut one way. */
interface ReturnWords {
  then: string;
  again: string;
  shut: string;
  inPattern: string;
}
const OPENED: ReturnWords = { then: 'daarna ', again: 'weer dicht', shut: 'dicht', inPattern: '' };
const STILL_ONE_WAY: ReturnWords = { then: '', again: 'weer helemaal dicht', shut: 'helemaal dicht', inPattern: 'helemaal dicht ' };

/**
 * What shuts the street again after the run that ends at `run.end`; '' when nothing does. `isOneWay`:
 * it stays shut in one direction, and only the closures of the whole road count.
 */
function returnPhrase(street: readonly ForecastItem[], mode: VehicleMode, run: { at: number; end: number; level: VerdictLevel }, isOneWay: boolean): string {
  const words = isOneWay ? STILL_ONE_WAY : OPENED;
  const end = Math.max(...street.map((item) => itemInterval(item.f.properties).end));
  const runs = streetClosures(street, mode, run.at, Number.isFinite(end) ? end : run.at + RETURN_LOOK_MS, isOneWay ? 'dicht' : 'rijbaan');
  const later = runs.filter((s) => s.start > run.end);
  const [now] = runs;
  const [next] = later;
  const last = later[later.length - 1];
  if (!now || !next || !last) return '';
  const edges = knownEdges(street, mode);
  if (next === last) {
    const back = isOneWay ? `${words.again} ${closureLabel(next, run.at, edges)}` : oneReturn(street, mode, next, run, edges);
    return `, ${words.then}${edges.length > 0 ? 'in elk geval ' : ''}${back}`;
  }
  const atLeast = edges.length > 0 ? 'minstens ' : '';
  const pattern = closedPattern(runs, run.at);
  // "Elke nacht, t/m" goes with the evening on which the last one starts.
  if (pattern) return ` (${words.inPattern}${pattern}${Number.isFinite(last.end) ? `, ${atLeast}t/m ${dayLabel(last.start)}` : ''})`;
  const long = longRun(now, later);
  // An end at midnight belongs to the day before it; the long one shows its own end.
  const through = Number.isFinite(last.end) && !atLeast && long !== last ? ` t/m ${dayLabel(last.end - 1)}` : '';
  return `, ${words.then}nog ${atLeast}${later.length} keer ${words.shut}${through}${long ? `, o.a. ${daysLabel(long, edges)}` : ''}`;
}

/**
 * The one closure that comes back, by what it is: "weer dicht di 19 jan 18:00–22:00". Shut for everyone
 * in a part of it: those hours too. At the N240 one night made it "weg dicht" for a month, and one that
 * begins one way hid its full closure (12 January 2027).
 */
function oneReturn(street: readonly ForecastItem[], mode: VehicleMode, next: ClosedStretch, run: { at: number; level: VerdictLevel }, edges: readonly number[]): string {
  const full = streetClosures(street, mode, next.start, Math.min(next.end, next.start + RETURN_LOOK_MS) - 1, 'dicht');
  const level = without(next, full).length === 0 ? 'dicht' : 'rijbaan';
  const what = level === run.level ? OPENED.again : VERDICT_META[level].label.toLowerCase();
  const hours = level === 'rijbaan' && full.length > 0 ? `, helemaal dicht ${comingPhrase(full, edges)}` : '';
  return `${what} ${closureLabel(next, run.at, edges)}${hours}`;
}

/** The heaviest closure that runs at one moment (a verdict alone also speaks for a melding that has yet to start). */
function closureAt(street: readonly ForecastItem[], mode: VehicleMode, at: number): Verdict | undefined {
  const running = street.filter((item) => closedStretches(item, mode, at, at + TOUCH_MS).length > 0).map((item) => itemVerdict(item, mode, at));
  return running.find((v) => v.level === 'dicht') ?? running[0];
}

/**
 * The first closure after `at` of a measure that is not shut at `at`, when it starts within
 * `aheadMs`: works that run for months and shut the road one weekend are "Geen hinder · buiten
 * werktijden" until then, and that weekend is what the reader needs. Null when it is shut now, or
 * when nothing shuts it for this mode in time. The window ends just before the closure does, so a
 * verdict over it never picks up what follows.
 */
export function nextClosure(item: ForecastItem, mode: VehicleMode, at: number, aheadMs: number): { from: number; to: number } | null {
  if (isClosure(itemVerdict(item, mode, at).level)) return null;
  const next = closedStretches(item, mode, at, at + aheadMs).find((s) => s.start > at);
  if (!next) return null;
  return { from: next.start, to: Number.isFinite(next.end) ? next.end - 1 : next.start + aheadMs };
}

/**
 * When the road is shut inside [from, to], in one line: "vr 16 okt 21:00 – ma 19 okt 05:00", "za 17
 * okt 07:00–19:00", "vanaf vr 16 okt 21:00, einde niet opgegeven"; the first closed stretch, with
 * ", en nog 2 keer" for the others (`othersPhrase`). "minstens" when the working times stop being
 * known before the end. '' when nothing closes for this mode.
 */
export function closedPhrase(item: ForecastItem, mode: VehicleMode, from: number, to: number): string {
  return firstStretchPhrase(item, mode, closedStretches(item, mode, from, to), from, to);
}

/**
 * The same for a measure that shuts no road: when a closed ramp or a narrowed lane holds inside
 * [from, to]. '' for works of which only some hours are unclear: at the Galgeweg those were the
 * hours between the works, "do 24 sep 16:00–09:00, en nog 15 keer" (September 2026).
 */
export function holdsPhrase(item: ForecastItem, mode: VehicleMode, from: number, to: number): string {
  const { level } = itemVerdict(item, mode, undefined, { from, to });
  if (level === 'onbekend' && parseTimeline(item.d?.tl).length > 0) return '';
  return firstStretchPhrase(item, mode, heldStretches(item, mode, from, to), from, to);
}

function firstStretchPhrase(item: ForecastItem, mode: VehicleMode, stretches: readonly Stretch[], from: number, to: number): string {
  const [first, ...others] = stretches;
  if (!first) return '';
  const edges = knownEdges([item], mode);
  const label = closureLabel(first, from, edges);
  const text = Number.isFinite(first.end) ? label : `${label}, ${OPEN_END_PHRASE}`;
  return `${text}${othersPhrase(first, others, edges, edges.some((edge) => edge < to))}`;
}

/** When a street is shut inside [from, to], over all its meldingen: back-to-back closures are one. */
export function streetClosures(street: readonly ForecastItem[], mode: VehicleMode, from: number, to: number, level: 'dicht' | 'rijbaan' = 'rijbaan'): ClosedStretch[] {
  return mergeStretches(street.flatMap((item) => closedStretches(item, mode, from, to, level)));
}

/** "ma 4 – vr 8 jan, elke nacht 21:00–05:00" for closures that come back by a pattern, else ''. */
export function patternPhrase(runs: readonly ClosedStretch[], isPartlyKnown: boolean): string {
  const [first] = runs;
  const last = runs[runs.length - 1];
  const pattern = first ? closedPattern(runs, first.start) : null;
  if (!first || !last || !pattern) return '';
  return `${isPartlyKnown ? `vanaf ${dayLabel(first.start)}` : dayRangeLabel(first.start, last.start)}, ${pattern}`;
}

/**
 * Closures that are still to come (`streetClosures`), in a few words: "ma 4 jan 07:00 – vr 8 jan
 * 16:00", "ma 4 jan 07:00–16:00, en nog 2 keer", "ma 4 – vr 8 jan, elke nacht 21:00–05:00", "vanaf ma
 * 4 jan 07:00". `edges` (`knownEdges`): where the published hours stop, the closure has no end yet.
 */
export function comingPhrase(runs: readonly ClosedStretch[], edges: readonly number[]): string {
  const [first, ...others] = runs;
  if (!first) return '';
  const isPartlyKnown = edges.length > 0;
  const pattern = others.length > 0 ? patternPhrase(runs, isPartlyKnown) : '';
  return pattern || `${closureLabel(first, Number.NEGATIVE_INFINITY, edges)}${othersPhrase(first, others, edges, isPartlyKnown)}`;
}

/**
 * The same behind a name, in a text that has said on which day it starts: "08:00–12:00", "t/m di 4
 * mei", "t/m vr 15 jan, ma–vr 07:00–18:00", "t/m wo 6 jan, en ma 11 jan – vr 26 feb".
 */
export function periodPhrase(runs: readonly ClosedStretch[], edges: readonly number[]): string {
  const [first, ...others] = runs;
  const last = runs[runs.length - 1];
  if (!first || !last) return '';
  const isPartlyKnown = edges.length > 0;
  const pattern = others.length > 0 ? closedPattern(runs, first.start) : null;
  if (pattern) return isPartlyKnown ? pattern : `t/m ${dayLabel(last.start)}, ${pattern}`;
  return `${ownPeriod(first, edges)}${othersPhrase(first, others, edges, isPartlyKnown)}`;
}

/** One closure without the day on which it starts. */
function ownPeriod(run: ClosedStretch, edges: readonly number[]): string {
  const edge = edgeOf(run, edges);
  if (edge !== undefined) return atLeastLabel(edge);
  if (!Number.isFinite(run.end)) return OPEN_END_PHRASE;
  return run.end - run.start < DAY_MS ? `${clockLabel(run.start)}–${clockLabel(run.end)}` : `t/m ${dayLabel(run.end - 1)}`;
}

/** How far ahead the returning closures of a measure without an end are looked up. */
const RETURN_LOOK_MS = 365 * DAY_MS;

/** The measure has working times, but this copy of it does not hold them (the map: `d: null`), or nobody gave them. */
function hasUnknownTimes(item: ForecastItem): boolean {
  return Boolean(item.f.properties.per) && !Number.isFinite(knownUntilOf(item)) && periodsOf(item).length === 0 && parseTimeline(item.d?.tl).length === 0;
}

/**
 * "elke nacht 21:00–05:00", "ma–vr 09:00–16:00" when the closed stretches from now on follow a
 * pattern, else null. Three nights in a row are "elke nacht" here: the last date stands next to it.
 */
function closedPattern(stretches: readonly ClosedStretch[], at: number): string | null {
  const pairs = stretches.map((s): [string, string] => [new Date(s.start).toISOString(), Number.isFinite(s.end) ? new Date(s.end).toISOString() : '']);
  const pattern = summarizePeriods(pairs, at);
  if (pattern.kind !== 'pattern') return null;
  const lastStart = stretches[stretches.length - 1]?.start ?? pattern.first;
  const isDaily = Math.round((lastStart - pattern.first) / DAY_MS) + 1 === pattern.count;
  const days = isDaily ? dailyWord(pattern.from, pattern.to) : pattern.days;
  return `${days} ${pattern.from}–${pattern.to}`;
}

/* --------------------------------- strip days -------------------------------- */

/** One run of a strip day: "tot 05:30" (since before the day), "21:00–05:30", "vanaf 21:00". */
function runLabel(s: Stretch, day: { from: number }): string {
  if (s.start < day.from) return `tot ${clockLabel(s.end)}`;
  if (!Number.isFinite(s.end) || s.end - s.start >= DAY_MS) return `vanaf ${clockLabel(s.start)}`;
  return `${clockLabel(s.start)}–${clockLabel(s.end)}`;
}

/**
 * When `level` (or heavier) holds on one day of the 14-day strip, in the real clock times of the
 * items: "21:00–05:30" (into the next morning), "tot 05:30" (since before the day), "vanaf 21:00"
 * (no end within a day), "hele dag"; two runs joined by "en", "o.a." before more. The stretches of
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
  // "hele dag" is about the calendar day: at 22:40 a closure from 21:00 covers the rest of today,
  // and still is a night closure.
  if (runs.some((s) => s.start <= day.from + TOUCH_MS && s.end >= day.to - TOUCH_MS)) return 'hele dag';
  const parts = runs.map((s) => runLabel(s, day));
  const text = parts.length > 2 ? `o.a. ${parts.slice(0, 2).join(' en ')}` : parts.join(' en ');
  // Past `tlTo` the working times are not known: "tot 05:00" alone would suggest a reopening.
  // Up to and including the next midnight, where the pipeline also cuts a timeline off.
  const unknownTail = items.some((it) => {
    const knownUntil = toMs(it.d?.tlTo ?? null);
    return Number.isFinite(knownUntil) && knownUntil > judged.from && knownUntil <= day.to + TOUCH_MS;
  });
  return unknownTail ? `${text}, daarna nog niet bekend` : text;
}

/**
 * When the measure bites inside the window [from, to]: "hele dag" / "het hele weekend" when it
 * covers the window (`namedWindow`), else up to two stretches ("wo 30 sep 20:00–05:00"), "o.a. …"
 * when there are more. Only the stretches with the window's verdict level or a heavier one count, so the
 * phrase belongs to the pill next to it. '' when nothing applies (outside the working times,
 * or not for this mode).
 */
export function phraseIn(item: ForecastItem, mode: VehicleMode, from: number, to: number): string {
  return phraseInAny([item], mode, from, to);
}

/** When a street that is shut until `end` really opens: another of its meldingen can take over that same minute. */
function opensAt(street: readonly ForecastItem[], mode: VehicleMode, end: number, level: 'dicht' | 'rijbaan'): number {
  let until = end;
  while (Number.isFinite(until)) {
    const next = Math.max(until, ...street.flatMap((item) => closedStretches(item, mode, until, until + TOUCH_MS, level).map((s) => s.end)));
    if (next <= until + TOUCH_MS) break;
    until = next;
  }
  return until;
}

/**
 * The same for the meldingen of one street together: the times of all of them that carry the
 * heaviest level, in order. Letting one of them speak for the street named a closure of 4 January
 * for a street that shut that same night, and "tot zo 3 jan 16:00" for one that shut again an hour
 * later (2026-12-24). `street` also holds the meldingen outside the window: one of them can keep
 * the street shut after it ("09:00–12:00" for a morning, while the next one ran until 19:00).
 *
 * On the map a melding comes without its working times. It never says "hele dag" there: in Gouda
 * that stood beside two streets that were not shut that day at all (25 December 2026).
 */
export function phraseInAny(items: readonly ForecastItem[], mode: VehicleMode, from: number, to: number, street: readonly ForecastItem[] = items): string {
  const judged = items.map((item) => ({ item, level: itemVerdict(item, mode, undefined, { from, to }).level }));
  const level = VERDICT_SEVERITY.find((l) => judged.some((x) => x.level === l)) ?? 'nvt';
  if (level === 'nvt' || level === 'geen') return '';
  const heaviest = judged.filter((x) => x.level === level).map((x) => x.item);
  const isVague = heaviest.some(hasUnknownTimes);
  const timed = isVague ? heaviest.filter((item) => !hasUnknownTimes(item)) : heaviest;
  const others = isVague ? street.filter((item) => !hasUnknownTimes(item)) : street;
  const knownUntil = Math.min(...heaviest.map(knownUntilOf));
  const unknownTail = knownUntil < to;
  const inWindow = mergeStretches(timed.flatMap((item) => windowStretches(item, mode, from, to, level)));
  const merged = level === 'dicht' || level === 'rijbaan' ? mergeStretches(inWindow.map((s) => ({ start: s.start, end: opensAt(others, mode, s.end, level) }))) : inWindow;
  const whole = namedWindow(from, to);
  if (merged.some((s) => isWholeWindow(s, whole.from, to))) return whole.label;
  if (isVague) return unknownTimesHint(heaviest.every((item) => item.d));
  if (merged.length === 0) return unknownTail ? `na ${dayTimeLabel(knownUntil)} nog niet bekend` : '';
  const text = stretchesLabel(merged, from, to);
  return unknownTail ? `${text}, daarna nog niet bekend` : text;
}

function isWholeWindow(s: Stretch, from: number, to: number): boolean {
  return s.start <= from + TOUCH_MS && s.end >= to - TOUCH_MS;
}

function stretchesLabel(list: readonly Stretch[], from: number, to: number): string {
  const parts = list.map((s) => stretchLabel(s, from, to));
  return parts.length > 2 ? `o.a. ${parts.slice(0, 2).join(', ')}` : parts.join(', ');
}

/** When both are shut. */
export function sharedBy(a: readonly Stretch[], b: readonly Stretch[]): Stretch[] {
  return a.flatMap((x) => b.map((y) => ({ start: Math.max(x.start, y.start), end: Math.min(x.end, y.end) }))).filter((s) => s.end > s.start);
}

/** What is left of a stretch without the `cuts`. */
export function without(stretch: Stretch, cuts: readonly Stretch[]): Stretch[] {
  return cuts.reduce<Stretch[]>(
    (left, cut) =>
      left
        .flatMap((s) => [{ start: s.start, end: Math.min(s.end, cut.start) }, { start: Math.max(s.start, cut.end), end: s.end }])
        .filter((s) => s.end - s.start > TOUCH_MS),
    [stretch],
  );
}

/** One direction stays shut after the full closure whose end the phrase names ("20:00–05:00": shorter than a day, `stretchLabel`). */
function staysHalfShut(last: Stretch, street: readonly ForecastItem[], mode: VehicleMode): boolean {
  const end = opensAt(street, mode, last.end, 'dicht');
  return end - last.start < DAY_MS && opensAt(street, mode, end, 'rijbaan') > end + TOUCH_MS;
}

/**
 * `phraseInAny` for one closed street on the answer card, which has one line for it: beside the
 * hours of the full closure also when it is shut in one direction only, "zo 3 jan 20:00–23:00, in
 * één richting zo 3 jan 06:00–18:00". `closed` shut it inside the window, `street` is all of them.
 */
export function streetPhraseIn(closed: readonly ForecastItem[], mode: VehicleMode, from: number, to: number, street: readonly ForecastItem[] = closed): string {
  const text = phraseInAny(closed, mode, from, to, street);
  const shut = (level: 'dicht' | 'rijbaan'): Stretch[] => streetClosures(closed, mode, from, to, level);
  const full = shut('dicht');
  if (full.length === 0 || closed.some((item) => knownUntilOf(item) < to || hasUnknownTimes(item))) return text;
  const any = shut('rijbaan');
  const rest = any.flatMap((s) => without(s, full)).filter((s) => Math.min(s.end, to) - Math.max(s.start, from) > TOUCH_MS);
  if (rest.length === 0) {
    const last = full[full.length - 1];
    return last && text !== wholeWindowLabel(from, to) && staysHalfShut(last, street, mode) ? `${text}, daarna dicht in één richting` : text;
  }
  return `${text}, ${any.some((s) => isWholeWindow(s, from, to)) ? 'verder in één richting dicht' : `in één richting ${stretchesLabel(rest, from, to)}`}`;
}
