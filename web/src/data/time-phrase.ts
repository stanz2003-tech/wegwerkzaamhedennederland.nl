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
import { itemInterval, toMs, zonedParts } from './time';
import { parseTimeline, segmentAt, segmentsIn, type TimeSegment } from './timeline';
import { VERDICT_SEVERITY, type VehicleMode, type VerdictLevel } from './verdict';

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

function dayLabel(ms: number): string {
  return withYear(clean(DAY_FMT.format(ms)), ms);
}

function clockLabel(ms: number): string {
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
  if (at > end) return null;
  const periods = periodsOf(item);
  if (periods.length === 0) return endFact(end, knownUntil, null);
  const inside = periods.find((p) => p.start <= at && at <= p.end);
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
  const knownUntil = toMs(item.d?.tlTo ?? null);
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

function mergeStretches(list: readonly Stretch[]): Stretch[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: Stretch[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start - last.end <= TOUCH_MS) out[out.length - 1] = { start: last.start, end: Math.max(last.end, s.end) };
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

/** "hele dag", "het hele weekend" (a window that ends on a Monday), else "de hele periode". */
function wholeWindowLabel(from: number, to: number): string {
  if (to - from <= DAY_WINDOW_MS) return 'hele dag';
  return zonedParts(to).weekday === 1 ? 'het hele weekend' : 'de hele periode';
}

/** "wo 30 sep 20:00–05:00", "vr 2 okt 22:00 – ma 5 okt 05:00", "tot …", "vanaf …". */
function stretchLabel(s: Stretch, from: number, to: number): string {
  const startsBefore = s.start < from - TOUCH_MS;
  const endsAfter = !Number.isFinite(s.end) || s.end > to + TOUCH_MS;
  const short = Number.isFinite(s.end) && s.end - s.start < DAY_MS;
  if (startsBefore && !endsAfter) return `tot ${dayTimeLabel(s.end)}`;
  if (!Number.isFinite(s.end) || (endsAfter && !short)) return `vanaf ${dayTimeLabel(s.start)}`;
  return short ? `${dayLabel(s.start)} ${clockLabel(s.start)}–${clockLabel(s.end)}` : `${dayTimeLabel(s.start)} – ${dayTimeLabel(s.end)}`;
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
  const span = itemInterval(item.f.properties);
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

/** When the street goes from open one way to shut both ways between `at` and `until`; null when it does not. */
function shutFrom(street: readonly ForecastItem[], mode: VehicleMode, at: number, until: number): number | null {
  const runs = mergeStretches(street.flatMap((item) => closedStretches(item, mode, at, until, 'dicht')));
  // Shut both ways already: a next melding that takes over then is no news.
  if (runs.some((s) => s.start <= at + TOUCH_MS)) return null;
  return runs.map((s) => s.start).find((start) => start < until - TOUCH_MS) ?? null;
}

/** What still shuts the street in one direction at `at`: a melding that has yet to start does not. */
function oneWayAt(street: readonly ForecastItem[], mode: VehicleMode, at: number): string {
  const shut = street.filter((item) => closedStretches(item, mode, at, at + TOUCH_MS).length > 0);
  return shut.map((item) => itemVerdict(item, mode, at)).find((v) => v.level === 'rijbaan')?.label.toLowerCase() ?? '';
}

/**
 * "Tot wanneer?" for a street that several meldingen shut, asked at one moment about the closure
 * `own`. Its meldingen can be about different parts, so a later end than its own holds for "een
 * deel": naming the first end said "tot do 24 dec" for a street that stayed shut until April. A
 * street that is still shut in one direction when the full closure ends says that too.
 */
export function streetPhraseAt(own: ForecastItem, street: readonly ForecastItem[], mode: VehicleMode, at: number): string {
  // Most streets have one melding, and its own phrase already names what follows it.
  if (street.length < 2) return phraseAt(own, mode, at);
  const { level } = itemVerdict(own, mode, at);
  if (level !== 'dicht' && level !== 'rijbaan') return phraseAt(own, mode, at);
  const last = lastClosure(own, street, mode, at, level);
  // Shut in one direction now and completely before that ends: the start of that is the news.
  const full = level === 'rijbaan' ? shutFrom(street, mode, at, last.until) : null;
  if (full !== null) return `tot ${dayTimeLabel(full)}, daarna weg dicht`;
  const fact = factAt(last.item, mode, last.at);
  const stays = level === 'dicht' && fact?.kind === 'until' ? oneWayAt(street, mode, fact.end + TOUCH_MS) : '';
  const text = factPhrase(fact?.kind === 'until' && stays ? { ...fact, after: stays } : fact);
  if (last.item === own) return text;
  return Number.isFinite(last.until) ? `een deel ${text}` : `een deel: ${text}`;
}

/* --------------------------------- strip days -------------------------------- */

/** One run of a strip day: "tot 05:30" (since before the day), "21:00–05:30", "vanaf 21:00". */
function runLabel(s: Stretch, day: { from: number }): string {
  if (s.start < day.from - TOUCH_MS) return `tot ${clockLabel(s.end)}`;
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
 * covers the window, else up to two stretches ("wo 30 sep 20:00–05:00"), "o.a. …" when there
 * are more. Only the stretches with the window's verdict level or a heavier one count, so the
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
 */
export function phraseInAny(items: readonly ForecastItem[], mode: VehicleMode, from: number, to: number, street: readonly ForecastItem[] = items): string {
  const judged = items.map((item) => ({ item, level: itemVerdict(item, mode, undefined, { from, to }).level }));
  const level = VERDICT_SEVERITY.find((l) => judged.some((x) => x.level === l)) ?? 'nvt';
  if (level === 'nvt' || level === 'geen') return '';
  const heaviest = judged.filter((x) => x.level === level).map((x) => x.item);
  const knownUntil = Math.min(...heaviest.map((item) => toMs(item.d?.tlTo ?? null)).filter(Number.isFinite));
  const unknownTail = knownUntil < to;
  const inWindow = mergeStretches(heaviest.flatMap((item) => windowStretches(item, mode, from, to, level)));
  const merged = level === 'dicht' || level === 'rijbaan' ? mergeStretches(inWindow.map((s) => ({ start: s.start, end: opensAt(street, mode, s.end, level) }))) : inWindow;
  if (merged.length === 0) return unknownTail ? `na ${dayTimeLabel(knownUntil)} nog niet bekend` : '';
  if (merged.some((s) => s.start <= from + TOUCH_MS && s.end >= to - TOUCH_MS)) return wholeWindowLabel(from, to);
  const parts = merged.map((s) => stretchLabel(s, from, to));
  const text = parts.length > 2 ? `o.a. ${parts.slice(0, 2).join(', ')}` : parts.join(', ');
  return unknownTail ? `${text}, daarna nog niet bekend` : text;
}
