/**
 * The hours of one place in one row of the agenda (data/agenda-days.ts): "tot 16:00", "07:00–16:00"
 * and "vanaf 07:00 tot vr 2 apr 17:00" for a day, "vr 15 jan 21:00 – ma 18 jan 05:00" for the weekend.
 * A road that is shut for everyone at night and one way by day has the hours of the full closure:
 * "tot 05:00 en 20:00–05:00, verder in één richting". Pure; unit-tested in web/test/agenda-days.test.mjs.
 */
import { fullClosures, shutWay, type ShutWay } from './closed-runs';
import { liveAppliesAt, type ForecastItem } from './forecast';
import { MS, zonedParts } from './time';
import { atLeastLabel, clockLabel, edgeOf, endLabel, knownEdges, stretchLabel, streetClosures, wholeWindowLabel, without, type ClosedStretch } from './time-phrase';
import type { VehicleMode } from './verdict';

export interface Span {
  from: number;
  to: number;
}

export interface SlotSpans {
  /** Midnight at which the row starts. */
  firstDay: number;
  /** What it is about: a road that is shut then is in the row. */
  judged: Span;
  /** Where its hours are told: for the weekend from Friday evening to Monday morning. */
  told: Span;
  isWeekend: boolean;
}

export interface SlotHours {
  way: ShutWay;
  /** '' when it is shut all the time the row is about. */
  text: string;
  /** The same without the end of a closure that goes on: "vanaf 07:00". */
  short: string;
  /** What '' means, beside a place with other hours: "hele dag". */
  whole: string;
  /** Shut only at night, as far as it is in the days of the row. */
  isAtNight: boolean;
}

const TOUCH_MS = 60_000;
/** Far enough to find the end of a closure that later meldingen prolong. */
const LONGEST_RUN_MS = 365 * MS.day;
const [EVENING_HOUR, MORNING_HOUR] = [18, 7];
const LONGEST_NIGHT_MS = (24 - EVENING_HOUR + MORNING_HOUR) * MS.hour;

function isShort(s: ClosedStretch): boolean {
  return s.end - s.start < MS.day;
}

function covers(s: ClosedStretch, { from, to }: Span): boolean {
  return s.start <= from + TOUCH_MS && s.end >= to - TOUCH_MS;
}

/** From the evening or later until seven at the latest. */
export function isNight(s: ClosedStretch): boolean {
  if (s.end - s.start > LONGEST_NIGHT_MS) return false;
  const [start, end] = [zonedParts(s.start), zonedParts(s.end)];
  return (start.hour >= EVENING_HOUR || start.hour < MORNING_HOUR) && end.hour * 60 + end.minute <= MORNING_HOUR * 60;
}

/** Behind "vanaf 07:00": " tot vr 2 apr 17:00", ", minstens t/m di 2 feb"; '' when nobody gave an end. */
function goesOn(s: ClosedStretch, edges: readonly number[]): string {
  const edge = edgeOf(s, edges);
  if (edge !== undefined) return `, ${atLeastLabel(edge)}`;
  return Number.isFinite(s.end) ? ` ${endLabel(s.end)}` : '';
}

/** One closure in the words of the slot, up to where it says from when. */
function runLabel(s: ClosedStretch, slot: SlotSpans): string {
  if (slot.isWeekend) return stretchLabel(s, slot.told.from, slot.told.to);
  // Also one from 23:59: with a minute to spare it read "23:59–06:00" on both days (the N209, 12 January 2027).
  if (s.start < slot.firstDay) return `tot ${clockLabel(s.end)}`;
  return isShort(s) ? `${clockLabel(s.start)}–${clockLabel(s.end)}` : `vanaf ${clockLabel(s.start)}`;
}

/** The longest closures, by the clock: "o.a. 11:00–11:10 en 13:00–13:10" left out the night (the A7, 24 September 2026). */
function longestOf(runs: readonly ClosedStretch[], count: number): ClosedStretch[] {
  const longest = [...runs].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, count);
  return runs.filter((s) => longest.includes(s));
}

function runsLabel(runs: readonly ClosedStretch[], slot: SlotSpans, edges: readonly number[], hasEnds: boolean): string {
  const parts = longestOf(runs, MAX_PARTS).map((s) => {
    const label = runLabel(s, slot);
    return hasEnds && label.startsWith('vanaf ') ? `${label}${goesOn(s, edges)}` : label;
  });
  const and = slot.isWeekend ? ', ' : ' en ';
  const text = `${runs.length > MAX_PARTS ? 'o.a. ' : ''}${parts.join(and)}`;
  // Up to and including the next midnight, where the pipeline also cuts a timeline off.
  const isCut = edges.some((edge) => edge > slot.judged.from && edge <= slot.told.to + TOUCH_MS);
  return text && isCut ? `${text}, daarna nog niet bekend` : text;
}

const MAX_PARTS = 2;

/** "hele dag", "het hele weekend", "de rest van de dag"; null when it is open at some hour of the slot. */
function wholeLabel(runs: readonly ClosedStretch[], slot: SlotSpans): string | null {
  const { from, to } = slot.told;
  if (runs.some((s) => covers(s, { from: slot.isWeekend ? from : slot.firstDay, to }))) return wholeWindowLabel(from, to);
  // At 22:40 a closure from 21:00 to 05:00 covers the rest of today, and still is a night closure.
  return runs.some((s) => covers(s, slot.told) && !isShort(s)) ? 'de rest van de dag' : null;
}

/** The closures that the slot tells about, as long as they really are. */
function toldRuns(street: readonly ForecastItem[], mode: VehicleMode, { told, firstDay }: SlotSpans): ClosedStretch[] {
  return streetClosures(street, mode, firstDay - 2 * MS.day, firstDay + LONGEST_RUN_MS).filter((s) => s.start <= told.to && s.end > told.from);
}

/** A closure as far as it lies in the slot, from `from` on. */
function pieceIn({ told }: SlotSpans, from = told.from): (s: ClosedStretch) => ClosedStretch {
  return (s) => ({ start: Math.max(s.start, from), end: Math.min(s.end, told.to + 1) });
}

const NOW = 'nu';

/**
 * The hours of a place that all meldingen of `street` shut in this slot, and which way it is shut then.
 * An open bridge or an accident without an end is shut "nu": next to works elsewhere it was "de rest
 * van de dag" (25 December 2026). What is planned there later that day is told with it.
 */
export function slotHours(street: readonly ForecastItem[], mode: VehicleMode, slot: SlotSpans): SlotHours {
  const planned = street.filter((item) => liveAppliesAt(item.f.properties, Number.POSITIVE_INFINITY, slot.told.from));
  const hours = plannedHours(planned, mode, slot);
  if (planned.length === street.length) return hours;
  const now = { start: slot.told.from, end: slot.told.from + TOUCH_MS };
  const isShutNow = (items: readonly ForecastItem[]): boolean => streetClosures(items, mode, now.start, now.end - 1).length > 0;
  if (isShutNow(planned) || !isShutNow(street)) return hours;
  const withNow = (text: string): string => (text ? `${NOW} en ${text}` : NOW);
  const way = shutWay(street, mode, [now, ...toldRuns(planned, mode, slot).map(pieceIn(slot))]);
  return { way, text: withNow(hours.text), short: withNow(hours.short), whole: '', isAtNight: false };
}

function plannedHours(street: readonly ForecastItem[], mode: VehicleMode, slot: SlotSpans): SlotHours {
  const { told, firstDay } = slot;
  const runs = toldRuns(street, mode, slot);
  const way = shutWay(street, mode, runs.map(pieceIn(slot)));
  const edges = knownEdges(street, mode);
  const label = (list: readonly ClosedStretch[], hasEnds: boolean): string => runsLabel(list, slot, edges, hasEnds);
  const whole = wholeLabel(runs, slot);
  const isAtNight = runs.length > 0 && runs.map(pieceIn(slot, Math.min(firstDay, told.from))).every(isNight);
  const isTold = (s: ClosedStretch): boolean => s.start <= told.to && s.end > told.from;
  const full = way.isPartly ? fullClosures(street, mode, firstDay - 2 * MS.day, firstDay + LONGEST_RUN_MS).filter(isTold) : [];
  if (full.length === 0) return { way, text: whole === null ? label(runs, true) : '', short: whole === null ? label(runs, false) : '', whole: whole ?? '', isAtNight };
  const rest = runs.flatMap((s) => without(s, full)).filter(isTold);
  const oneWay = whole === null ? `, in één richting ${label(rest, false)}` : ', verder in één richting';
  return { way: { ...shutWay(street, mode, full.map(pieceIn(slot))), mixed: '' }, text: `${label(full, true)}${oneWay}`, short: `${label(full, false)}${oneWay}`, whole: '', isAtNight };
}
