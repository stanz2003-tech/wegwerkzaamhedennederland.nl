/**
 * The verdict: what a measure means for a driver, in one short phrase ("Road closed", "Closed in
 * one direction", "Open, delays possible"). Pure functions; unit-tested in web/test/verdict.test.mjs.
 * Wording: docs/style-guide.md "Verdicts".
 *
 * Input is the impact data (`imp`, `veh`, `per`, `spd`, `lc`) that the pipeline puts on every
 * item, plus whatever the detail shard adds (`dir`/`to`, `periods`, `overrun`/`due`).
 *
 * The site answers for drivers: there is no vehicle switch. The mode machinery stays (default
 * 'car') because the timeline, the lists and the route planner pass a mode through, and a
 * measure for another kind of road user (a closed footpath) must still read "doesn't apply".
 */
import type { Period } from './periods';
import { parsePeriods, summarizePeriods } from './periods';
import { heavier, parseTimeline, periodsFromTimeline, segmentAt, segmentsIn, type TimeSegment } from './timeline';
import { SIDE_CLOSURE_SUBS, type Category, type DelayBand, type Impact, type Vehicle } from './types';
import { clockLabel, dayLabel, distanceWords, endDayLabel, isLondonMidnight, speedWords } from './words';

/** Who is asking. Stored in the URL as `?v=` and in localStorage; the site itself only uses 'car'. */
export type VehicleMode = 'car' | 'lorry' | 'bicycle';

export const VEHICLE_MODES: readonly { id: VehicleMode; label: string; title: string }[] = [
  { id: 'car', label: 'Car', title: 'What does this mean for drivers?' },
  { id: 'lorry', label: 'Lorry', title: 'What does this mean for lorries?' },
  { id: 'bicycle', label: 'Bicycle', title: 'What does this mean for cyclists?' },
];

export const DEFAULT_VEHICLE_MODE: VehicleMode = 'car';

export function isVehicleMode(v: string | null | undefined): v is VehicleMode {
  return v === 'car' || v === 'lorry' || v === 'bicycle';
}

/** `nvt` = the measure does not apply to the chosen vehicle group at all. */
export type VerdictLevel = 'dicht' | 'rijbaan' | 'hinder' | 'geen' | 'nvt' | 'onbekend';

export interface Verdict {
  level: VerdictLevel;
  /** Short headline: "Road closed", "Open, delays possible", "Footpath closed". */
  label: string;
  /** One line of specifics: "1 lane closed · 40mph speed limit · only Mon–Fri 21:00–05:00". */
  detail?: string;
}

/** Order used for "worst verdict of the day": lower index = worse. `nvt` never wins. */
export const VERDICT_SEVERITY: readonly VerdictLevel[] = ['dicht', 'rijbaan', 'hinder', 'onbekend', 'geen', 'nvt'];

export interface VerdictMeta {
  /** Legend / pill wording. */
  label: string;
  /** One-line meaning for the legend. */
  meaning: string;
  /** CSS custom property that colours the pill (append-only block in tokens.css). */
  color: string;
}

/** The CSS custom property of a level: `--v-<code>` (tokens.css). */
const colorOf = (level: VerdictLevel): string => `--v-${level}`;

export const VERDICT_META: Record<VerdictLevel, VerdictMeta> = {
  dicht: { label: 'Road closed', meaning: "You can't get through; follow the diversion.", color: colorOf('dicht') },
  rijbaan: { label: 'Closed in one direction', meaning: 'One direction is closed. The other way is open unless it has its own notice.', color: colorOf('rijbaan') },
  hinder: { label: 'Open, delays possible', meaning: 'You can get through, with traffic lights, a closed lane, a narrower road or a lower speed limit.', color: colorOf('hinder') },
  geen: { label: 'No disruption', meaning: "The works don't take up any of the road.", color: colorOf('geen') },
  nvt: { label: "Doesn't apply to you", meaning: 'The measure only affects another kind of road user.', color: colorOf('nvt') },
  onbekend: { label: 'Impact unclear', meaning: "The notice doesn't say clearly whether you can get through. Don't assume you can.", color: colorOf('onbekend') },
};

/** The pill of a closed footpath or bridleway (`veh: ['pedestrian']`): it never blocks a driver. */
export const FOOTPATH_CLOSED_LABEL = 'Footpath closed';

/* --------------------------------- vehicles --------------------------------- */

const MODE_GROUPS: Record<VehicleMode, readonly Vehicle[]> = {
  car: ['car'],
  lorry: ['lorry'],
  bicycle: ['bicycle', 'moped'],
};

/** "Doesn't apply to you": the pill of an `nvt` item, also used as the heading over those items. */
export function modeNotFor(_mode: VehicleMode): string {
  return VERDICT_META.nvt.label;
}

const VEHICLE_NOUN: Record<Vehicle, string> = {
  car: 'cars',
  lorry: 'lorries',
  bicycle: 'cyclists',
  moped: 'mopeds',
  bus: 'buses',
  agricultural: 'farm vehicles',
  pedestrian: 'pedestrians',
  other: 'other traffic',
};

const IMPACTS: readonly Impact[] = ['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'];
const VEHICLES: readonly Vehicle[] = ['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'pedestrian', 'other'];

export function isImpact(v: unknown): v is Impact {
  return typeof v === 'string' && (IMPACTS as readonly string[]).includes(v);
}

export function isVehicle(v: unknown): v is Vehicle {
  return typeof v === 'string' && (VEHICLES as readonly string[]).includes(v);
}

/** Keeps only known vehicle groups; null when nothing (valid) is left. */
export function cleanVehicles(v: unknown): Vehicle[] | null {
  if (!Array.isArray(v)) return null;
  const out = v.filter(isVehicle);
  return out.length > 0 ? Array.from(new Set(out)) : null;
}

/** True when a measure for these vehicle groups applies to the mode. Absent/empty = everyone. */
export function appliesToMode(veh: readonly Vehicle[] | null | undefined, mode: VehicleMode): boolean {
  if (!veh || veh.length === 0) return true;
  return MODE_GROUPS[mode].some((g) => veh.includes(g));
}

/** True when only pedestrians are concerned: a closed footpath or bridleway. */
export function isFootpathOnly(veh: readonly Vehicle[] | null | undefined): boolean {
  return !!veh && veh.length > 0 && veh.every((v) => v === 'pedestrian');
}

/** "pedestrians only", "lorries only", "buses and farm vehicles only"; cyclists and mopeds are one group. */
export function onlyForLabel(veh: readonly Vehicle[]): string {
  const nouns = Array.from(new Set(veh.map((v) => (v === 'moped' ? VEHICLE_NOUN.bicycle : VEHICLE_NOUN[v]))));
  if (nouns.length === 0) return '';
  const last = nouns.pop();
  return nouns.length === 0 ? `${last} only` : `${nouns.join(', ')} and ${last} only`;
}

/** Plural noun for the mode, used in count lines: "12 notices for cyclists only hidden". */
export function modeNoun(mode: VehicleMode): string {
  return mode === 'car' ? 'drivers' : mode === 'lorry' ? 'lorries' : 'cyclists';
}

/** Who the hidden items ARE for, given the mode that hides them. */
export function othersNoun(veh: readonly Vehicle[] | null | undefined): string {
  if (!veh || veh.length === 0) return 'other road users';
  const nouns = Array.from(new Set(veh.map((v) => (v === 'moped' ? VEHICLE_NOUN.bicycle : VEHICLE_NOUN[v]))));
  return nouns.length === 1 ? (nouns[0] ?? 'other road users') : 'other road users';
}

/* ---------------------------------- input ----------------------------------- */

/**
 * Everything the verdict reads. Both `ItemProperties` (GeoJSON) and `IndexItem` (index rows)
 * satisfy it; the optional detail fields come from the detail shard or an EntityFile.
 */
export interface VerdictInput {
  cat: Category;
  /** The item's sub type: names the closed part when only a slip road or link road is closed (`SIDE_CLOSURE_SUBS`). */
  sub?: string | null;
  imp?: Impact | null;
  veh?: readonly Vehicle[] | null;
  per?: boolean | 0 | 1 | null;
  spd?: number | null;
  lc?: number | null;
}

export interface VerdictDetail {
  to?: string;
  /** The closure holds for both directions of travel (`dir: 'both'`, the text, or a twin notice). */
  both?: boolean;
  delay?: DelayBand;
  delaySec?: number;
  queueM?: number;
  /** Recurring sub-periods, when the detail shard / EntityFile has been loaded. */
  periods?: readonly (readonly [string, string])[] | null;
  /** Contract timeline (`ItemDetail.tl`): the verdict per stretch of time. */
  tl?: unknown;
  /** Contract (`ItemDetail.tlTo`): past this moment the timeline is not known. */
  tlTo?: string | null;
  /**
   * A Street Manager permit past its end date without a completion notice (`ItemDetail.overrun`),
   * with the end date that passed (`due`). Whether the works are still there is not known.
   */
  overrun?: boolean;
  due?: string | null;
  /** The moment the question is asked; defaults to "no moment" (period check skipped). */
  now?: number;
  /**
   * A window instead of a moment (a day in the strip, "this weekend"): the verdict is then the
   * heaviest stretch inside the window, not the heaviest of the whole measure.
   */
  window?: { from: number; to: number };
}

const DELAY_TEXT: Record<DelayBand, string | null> = {
  negligible: null,
  upToTenMinutes: 'up to 10 min delay',
  betweenTenMinutesAndThirtyMinutes: '10–30 min delay',
  betweenThirtyMinutesAndOneHour: '30–60 min delay',
  betweenOneHourAndThreeHours: '1–3 hr delay',
  longerThanThreeHours: 'more than 3 hr delay',
};

/**
 * The measure has gaps but their pattern is not known (yet). Not "at certain times": read right
 * after "Open, delays possible" that says the reverse of what is meant.
 */
export const PERIOD_HINT = 'not all the time; times in the details';

function minutesLabel(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

function hinderDetail(item: VerdictInput, d: VerdictDetail): string | undefined {
  const parts: string[] = [];
  if (item.cat === 'file') {
    const bits = ['queue'];
    if (typeof d.queueM === 'number' && d.queueM > 0) bits.push(distanceWords(d.queueM));
    if (typeof d.delaySec === 'number' && d.delaySec > 0) bits.push(minutesLabel(d.delaySec));
    parts.push(bits.join(', '));
  } else {
    if (typeof item.lc === 'number' && item.lc > 0) parts.push(`${item.lc} ${item.lc === 1 ? 'lane' : 'lanes'} closed`);
    if (typeof item.spd === 'number' && item.spd > 0) parts.push(`${speedWords(item.spd)} speed limit`);
    if (typeof d.delaySec === 'number' && d.delaySec > 0) parts.push(`${minutesLabel(d.delaySec)} delay`);
    else if (d.delay && DELAY_TEXT[d.delay]) parts.push(DELAY_TEXT[d.delay] ?? '');
  }
  return parts.length ? parts.join(' · ') : undefined;
}

/** "Exit slip road closed" for an item whose closure only closes that part of the road; null otherwise. */
export function sideClosureLabel(sub: string | null | undefined): string | null {
  return sub && Object.hasOwn(SIDE_CLOSURE_SUBS, sub) ? SIDE_CLOSURE_SUBS[sub as keyof typeof SIDE_CLOSURE_SUBS] : null;
}

/**
 * One sentence under the verdict in the detail view: what it means for someone who wants to drive
 * there. Only where the pill alone leaves open what exactly is shut. `road` is the road number
 * when the item has one ("M25").
 */
export function verdictMeaning(v: Verdict, item: VerdictInput, d: Pick<VerdictDetail, 'to' | 'both'> = {}, road?: string | null): string {
  if (v.level === 'nvt' && v.label === FOOTPATH_CLOSED_LABEL) {
    return 'Only the footpath is closed. This notice does not close the road.';
  }
  if (v.level === 'dicht') {
    return d.both ? "The road is closed in both directions. You can't get through; follow the diversion." : "You can't get through; follow the diversion.";
  }
  if (v.level === 'rijbaan') {
    const which = d.to ? `${road ? `The ${road}` : 'The road'} is closed towards ${d.to}` : 'One direction is closed';
    return `${which}. The other way is open unless it has its own notice.`;
  }
  const side = v.level === 'hinder' ? sideClosureLabel(item.sub) : null;
  if (side) {
    const part = side.replace(/ closed$/, '').toLowerCase();
    // "the entry and exit slip roads" are two things: "are closed".
    const verb = / and |roads$/.test(part) ? 'are' : 'is';
    return `Only the ${part} ${verb} closed. You can still use ${road ? `the ${road}` : 'the main road'} itself, unless another notice says otherwise.`;
  }
  return '';
}

/** "Mon–Fri 21:00–05:00" when the periods form a regular pattern, else null. */
function periodPattern(periods: VerdictDetail['periods'], now: number | undefined): string | null {
  if (!periods || periods.length === 0) return null;
  const s = summarizePeriods(periods, now ?? 0);
  return s.kind === 'pattern' ? `${s.days} ${s.from}–${s.to}` : null;
}

/**
 * The pattern as a clause after the verdict: "Road closed · only Mon–Fri 21:00–05:00"; a daily
 * one reads "every night 20:00–06:00" / "every day 07:00–16:00". Unknown pattern: the generic hint.
 */
export function periodHint(periods: VerdictDetail['periods'], now: number | undefined): string {
  const pattern = periodPattern(periods, now);
  if (!pattern) return PERIOD_HINT;
  const daily = /^daily (\d\d:\d\d)–(\d\d:\d\d)$/.exec(pattern);
  if (daily) return `${(daily[1] ?? '') > (daily[2] ?? '') ? 'every night' : 'every day'} ${daily[1]}–${daily[2]}`;
  return `only ${pattern}`;
}

/** "outside the closure times (Mon–Fri 21:00–05:00)", or without the brackets when no pattern is known. */
function outsideHours(periods: VerdictDetail['periods'], now: number | undefined): string {
  const pattern = periodPattern(periods, now);
  return pattern ? `outside the closure times (${pattern})` : 'outside the closure times';
}

function insidePeriod(periods: readonly Period[], now: number): boolean {
  return periods.some((p) => p.start <= now && now <= p.end);
}

function touchesPeriod(periods: readonly Period[], from: number, to: number): boolean {
  return periods.some((p) => p.start <= to && p.end >= from);
}

/** Wording for a question past the end of what the timeline knows. */
export const BEYOND_TIMELINE_LABEL = 'Times not known yet';

function beyondTimeline(tlTo: string): Verdict {
  const ms = Date.parse(tlTo);
  return {
    level: 'onbekend',
    label: BEYOND_TIMELINE_LABEL,
    detail: Number.isFinite(ms) ? `times are known until ${dayLabel(ms)}` : 'times further ahead have not been published yet',
  };
}

/**
 * "was due to finish on Fri 27 Nov, no completion notice yet". A midnight `due` is a date-only
 * end (the pipeline stores the next midnight), so it names the day before and no clock time.
 * Same words as time-phrase.ts `duePhrase` (which cannot be imported here: it imports this module).
 */
export function overrunDetail(due: string | null | undefined): string {
  const ms = due ? Date.parse(due) : Number.NaN;
  if (!Number.isFinite(ms)) return 'past its end date, no completion notice yet';
  const when = isLondonMidnight(ms) ? endDayLabel(ms) : `${dayLabel(ms)} at ${clockLabel(ms)}`;
  return `was due to finish on ${when}, no completion notice yet`;
}

/** The verdict of a measure that only concerns other road users. */
function notForMode(imp: Impact | null, veh: readonly Vehicle[]): Verdict {
  if (isFootpathOnly(veh) && (imp === 'dicht' || imp === 'rijbaan')) {
    return { level: 'nvt', label: FOOTPATH_CLOSED_LABEL, detail: onlyForLabel(veh) };
  }
  return { level: 'nvt', label: VERDICT_META.nvt.label, detail: onlyForLabel(veh) };
}

/** The verdict wording for one impact, shared by the whole-measure and the per-stretch path. */
function impactVerdict(
  imp: Impact,
  veh: readonly Vehicle[] | null,
  item: VerdictInput,
  mode: VehicleMode,
  d: VerdictDetail,
  per: string | undefined,
): Verdict {
  if (veh && veh.length > 0 && !appliesToMode(veh, mode)) return notForMode(imp, veh);
  switch (imp) {
    case 'dicht':
      // "Road closed · towards Guildford" would read as one direction for a road shut both ways.
      return { level: 'dicht', label: VERDICT_META.dicht.label, detail: join(d.both ? 'both directions' : d.to ? `towards ${d.to}` : undefined, per) };
    case 'rijbaan':
      return { level: 'rijbaan', label: VERDICT_META.rijbaan.label, detail: join(d.to ? `towards ${d.to}` : undefined, per) };
    case 'hinder':
      // Only a slip road, a link road or a parallel carriageway is closed: say which, in the pill.
      return { level: 'hinder', label: sideClosureLabel(item.sub) ?? VERDICT_META.hinder.label, detail: join(hinderDetail(item, d), per) };
    case 'geen':
      return { level: 'geen', label: VERDICT_META.geen.label, detail: per };
    default:
      return { level: 'onbekend', label: VERDICT_META.onbekend.label, detail: per };
  }
}

/**
 * The verdict from the timeline, or null when the timeline does not decide (no timeline, or
 * neither a moment nor a window was asked).
 */
function timelineVerdict(item: VerdictInput, mode: VehicleMode, d: VerdictDetail, segments: readonly TimeSegment[]): Verdict | null {
  if (segments.length === 0) return null;
  const derived = periodsFromTimeline(segments);
  // The period clause only means something when the measure really has gaps.
  const per = derived.length > 1 ? periodHint(derived, d.now) : undefined;

  if (typeof d.now === 'number') {
    const seg = segmentAt(segments, d.now);
    if (!seg) return { level: 'geen', label: VERDICT_META.geen.label, detail: outsideHours(derived, d.now) };
    return impactVerdict(seg.imp, seg.veh, item, mode, d, per);
  }
  if (d.window) {
    const inside = segmentsIn(segments, d.window.from, d.window.to);
    if (inside.length === 0) return { level: 'geen', label: VERDICT_META.geen.label, detail: outsideHours(derived, d.window.from) };
    const forMode = inside.filter((s) => !s.veh || appliesToMode(s.veh, mode));
    if (forMode.length === 0) {
      const veh = Array.from(new Set(inside.flatMap((s) => s.veh ?? [])));
      return notForMode(inside.reduce(heavier).imp, veh);
    }
    const worst = forMode.reduce(heavier);
    return impactVerdict(worst.imp, worst.veh, item, mode, d, per);
  }
  return null;
}

function join(...parts: (string | undefined)[]): string | undefined {
  const filled = parts.filter((p): p is string => typeof p === 'string' && p !== '');
  return filled.length ? filled.join(' · ') : undefined;
}

/* --------------------------------- verdict ---------------------------------- */

/**
 * The verdict of one item for one vehicle mode.
 *
 * 1. `veh` present and the mode's groups are not in it → `nvt` ("Doesn't apply to you", or
 *    "Footpath closed" for a closed footpath), with a detail naming who it IS for.
 * 2. An overrunning permit (detail `overrun`): it was due to finish and no completion notice came
 *    in. The pipeline decides how much that still counts (england/pipeline/src/street-manager.js):
 *    up to two days late it keeps its impact, marked probable; later it is `onbekend` ("Impact
 *    unclear", with the due date as its detail). The verdict follows the item, so the panel says
 *    what the list and the map say; the time phrase names the due date (time-phrase.ts).
 * 3. Recurring periods known and a moment given, moment outside every period → `geen`
 *    ("No disruption · outside the closure times (daily 20:00–06:00)").
 * 4. Otherwise `imp` decides; `per` appends the pattern ("only Mon–Fri 21:00–05:00") or the
 *    generic hint.
 *
 * With a timeline (`tl`), when a moment or a window is asked:
 * 0a. The moment (or the start of the window) lies at or past `tlTo` → `onbekend` "Times not
 *     known yet". The `nvt` check comes first.
 * 0b. The stretch that covers the moment (or the heaviest one inside the window) decides.
 * 0c. A window that reaches past `tlTo` is never lighter than `onbekend`.
 */
export function verdictFor(item: VerdictInput, mode: VehicleMode, d: VerdictDetail = {}): Verdict {
  // `veh` on the item is everyone the measure concerns in any of its stretches, so a mode outside
  // it is `nvt` at every moment.
  const veh = item.veh && item.veh.length > 0 ? item.veh : null;
  if (veh && !appliesToMode(veh, mode)) return notForMode(isImpact(item.imp) ? item.imp : null, veh);
  if (d.overrun && (!isImpact(item.imp) || item.imp === 'onbekend')) {
    return { level: 'onbekend', label: VERDICT_META.onbekend.label, detail: overrunDetail(d.due) };
  }
  const tlToMs = d.tlTo ? Date.parse(d.tlTo) : Number.NaN;
  const askedFrom = typeof d.now === 'number' ? d.now : d.window?.from;
  if (d.tlTo && Number.isFinite(tlToMs) && typeof askedFrom === 'number' && askedFrom >= tlToMs) {
    return beyondTimeline(d.tlTo);
  }
  const verdict = knownVerdict(item, mode, d);
  const reachesPast = d.tlTo && Number.isFinite(tlToMs) && typeof d.now !== 'number' && d.window && d.window.to >= tlToMs;
  if (reachesPast && d.tlTo && VERDICT_SEVERITY.indexOf(verdict.level) > VERDICT_SEVERITY.indexOf('onbekend')) {
    return beyondTimeline(d.tlTo);
  }
  return verdict;
}

/** The verdict inside the known part of the measure (verdictFor minus the `tlTo` checks). */
function knownVerdict(item: VerdictInput, mode: VehicleMode, d: VerdictDetail): Verdict {
  const fromTimeline = timelineVerdict(item, mode, d, parseTimeline(d.tl));
  if (fromTimeline) return fromTimeline;

  const hasPer = item.per === true || item.per === 1;
  const periods = hasPer && d.periods && d.periods.length > 0 ? parsePeriods(d.periods) : [];
  if (periods.length > 0 && typeof d.now === 'number' && !insidePeriod(periods, d.now)) {
    return { level: 'geen', label: VERDICT_META.geen.label, detail: outsideHours(d.periods, d.now) };
  }
  // A day picked in the strip on which none of the periods falls: the day pill counts the item as
  // "geen", so the row under it must say so too instead of the measure's heaviest verdict.
  if (periods.length > 0 && typeof d.now !== 'number' && d.window && !touchesPeriod(periods, d.window.from, d.window.to)) {
    return { level: 'geen', label: VERDICT_META.geen.label, detail: outsideHours(d.periods, d.window.from) };
  }
  const per = hasPer ? periodHint(d.periods, d.now ?? d.window?.from) : undefined;
  const imp: Impact = isImpact(item.imp) ? item.imp : 'onbekend';
  // The mode check on `veh` already happened in verdictFor, so it is not repeated here.
  return impactVerdict(imp, null, item, mode, d, per);
}

/** Worse of two levels (`nvt` loses against everything). */
export function worseLevel(a: VerdictLevel | null, b: VerdictLevel): VerdictLevel {
  if (a === null) return b;
  return VERDICT_SEVERITY.indexOf(b) < VERDICT_SEVERITY.indexOf(a) ? b : a;
}

/** Is the item relevant for the mode at all (not `nvt`)? */
export function isRelevantFor(item: VerdictInput, mode: VehicleMode): boolean {
  return appliesToMode(item.veh ?? null, mode);
}

/** Counts per level over a list of verdicts (used by the day strip and the legend counts). */
export function countLevels(levels: readonly VerdictLevel[]): Record<VerdictLevel, number> {
  const counts: Record<VerdictLevel, number> = { dicht: 0, rijbaan: 0, hinder: 0, geen: 0, nvt: 0, onbekend: 0 };
  for (const l of levels) counts[l] += 1;
  return counts;
}

const COUNT_WORDS: Record<Exclude<VerdictLevel, 'nvt'>, string> = {
  dicht: 'closed',
  rijbaan: 'closed one way',
  hinder: 'open with delays',
  onbekend: 'unclear',
  geen: 'no disruption',
};

/** "2 closed · 5 open with delays" — only the levels that occur, worst first, `nvt` left out. */
export function countsLine(counts: Record<VerdictLevel, number>): string {
  const parts: string[] = [];
  for (const level of VERDICT_SEVERITY) {
    const n = counts[level];
    if (n <= 0 || level === 'nvt') continue;
    parts.push(`${n} ${COUNT_WORDS[level]}`);
  }
  return parts.join(' · ');
}
