/**
 * English (en-GB) formatting helpers: dates and times in Europe/London, durations, status lines,
 * labels. Every word comes from data/words.ts (fixed word lists, never Intl), so the site reads
 * the same in every browser. The wording follows england/docs/style-guide.md.
 * Pure functions; safe to unit-test in Node.
 *
 * Dates without a time: Street Manager publishes many starts and ends as a date; the pipeline
 * stores such an end as the next London midnight. An instant at 00:00 London is therefore printed
 * as a day ("until the end of Fri 11 Dec", "starts Mon 14 Dec"), never as "00:00".
 */
import { duePhrase } from '../data/time-phrase';
import {
  MS,
  SHORT_HORIZON_MS,
  isActiveAt,
  isLongRunning,
  itemInterval,
  nextStartAfter,
  toMs,
  zonedParts,
  type TimeSpan,
} from '../data/time';
import type { Category, DelayBand, Direction, ItemDetail, Probability, ReportedMeasure } from '../data/types';
import { SIDE_CLOSURE_SUBS } from '../data/types';
import {
  WEEKDAYS_SHORT,
  clockLabel,
  countLabel,
  dateLabel,
  dayLabel,
  dayTimeLabel,
  distanceWords,
  durationWords,
  endDayLabel,
  fullDateLabel,
  isLondonMidnight,
  lastDayOf,
  plural as pluralWords,
  remainingWords,
  speedWords,
} from '../data/words';
import { CATEGORY_META } from './categories';

/** Shown for a timestamp that cannot be read. */
const NO_TIME = '–';

/** "21:45" */
export function fmtTime(ms: number): string {
  return Number.isFinite(ms) ? clockLabel(ms) : NO_TIME;
}

/** "Sat 12 Sep" */
export function fmtDay(ms: number): string {
  return Number.isFinite(ms) ? dayLabel(ms) : NO_TIME;
}

/** "Sat 12 Sep 22:00" */
export function fmtDayTime(ms: number): string {
  return Number.isFinite(ms) ? dayTimeLabel(ms) : NO_TIME;
}

/** "Sat 12 Sep 22:00", or "Wed 31 May 2028 16:00" when the year is not the one of `now`. */
export function fmtDayTimeYear(ms: number, now: number): string {
  return Number.isFinite(ms) ? dayTimeLabel(ms, now) : NO_TIME;
}

/** "12 September 2026" */
export function fmtDate(ms: number): string {
  return Number.isFinite(ms) ? dateLabel(ms) : NO_TIME;
}

/** "Saturday 12 September 2026 at 22:00" */
export function fmtDateTimeFull(ms: number): string {
  return Number.isFinite(ms) ? fullDateLabel(ms) : NO_TIME;
}

/** "Mon" */
export function fmtWeekdayShort(ms: number): string {
  return Number.isFinite(ms) ? (WEEKDAYS_SHORT[zonedParts(ms).weekday] ?? NO_TIME) : NO_TIME;
}

/**
 * Compact duration: "45 min", "2 hr 15 min", "3 days", "6 weeks", "4 months", "2 years".
 * Negative or non-finite input → "".
 */
export function fmtDuration(ms: number): string {
  return durationWords(ms);
}

/** "2 hr 15 min left"; "" when open ended or over. */
export function fmtRemaining(endMs: number, now: number): string {
  return remainingWords(endMs, now);
}

/** "As of Mon 23 Nov 14:10": when the list on a page was made. */
export function asOfLabel(ms: number, now?: number): string {
  return Number.isFinite(ms) ? `As of ${dayTimeLabel(ms, now)}` : '';
}

/* ------------------------------ ends and starts ------------------------------ */

/** A start: "Sat 12 Sep 22:00", or "Sat 12 Sep" for a date without a time. */
function startWords(ms: number, now?: number): string {
  return isLondonMidnight(ms) ? dayLabel(ms, now) : dayTimeLabel(ms, now);
}

/** An end: "Sat 12 Sep 22:00", or "the end of Fri 11 Dec" for an end at London midnight. */
function endWords(ms: number, now?: number): string {
  return isLondonMidnight(ms) ? `the end of ${endDayLabel(ms, now)}` : dayTimeLabel(ms, now);
}

/** A far end as a date: "until 31 May 2031", "until the end of 30 May 2031" at midnight. */
function untilDate(end: number): string {
  return isLondonMidnight(end) ? `until the end of ${dateLabel(lastDayOf(end))}` : `until ${dateLabel(end)}`;
}

/** When something ended: "Wed 2 Sep 16:00", or "Fri 27 Nov" for a date-only end. */
function endedWords(end: number, now: number): string {
  return isLondonMidnight(end) ? endDayLabel(end, now) : dayTimeLabel(end, now);
}

/* ---------------------------------- status ---------------------------------- */

/** Wording for a long-running (semi-permanent) measure — used in the status line and as a tag. */
export const LONG_RUNNING_LABEL = 'Long-term measure';
/** Same wording mid-sentence. */
export const LONG_RUNNING_LABEL_LOWER = 'long-term measure';
/** Compact marker in the list, next to the category tag. */
export const LONG_RUNNING_TAG = 'long-term';

/** No completion notice yet; said after the due date. */
const NO_COMPLETION = 'no completion notice yet';

export interface StatusLine {
  kind: 'active' | 'upcoming' | 'past';
  /** Short text, e.g. "Active now · 2 hr 15 min left" */
  text: string;
}

/** What the status helpers read of the detail: an overrunning Street Manager permit. */
export type OverrunInfo = Pick<ItemDetail, 'overrun' | 'due'> | null | undefined;

function isOverrunning(p: TimeSpan, now: number, d: OverrunInfo): boolean {
  return d?.overrun === true && isActiveAt(p, now);
}

/**
 * The status of works past their end date without a completion notice:
 * "Was due to finish on Fri 27 Nov. No completion notice yet." A midnight `due` names the day
 * before (the permit ran to the end of that day).
 */
export function overrunStatus(due: string | number | null | undefined, now: number): string {
  const ms = typeof due === 'number' ? due : toMs(due ?? null);
  if (!Number.isFinite(ms)) return 'Past its end date. No completion notice yet.';
  const phrase = duePhrase(ms, now);
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}. No completion notice yet.`;
}

/**
 * The one-line status shown in list items and the detail header. The wording follows how far
 * away the end is, because "13 years left" is honest but useless:
 *   ≤ 7 days   "Active now · 2 hr 15 min left" / "3 days left"
 *   ≤ 90 days  "Active now · until the end of Fri 25 Sep"
 *   > 90 days  "Long-term measure · until 31 May 2031"
 *   no end     "Active now · no end date given", or "Long-term measure · end date unknown" when it
 *              has already been running for months.
 *   overrun    "Was due to finish on Fri 27 Nov. No completion notice yet." (needs the detail)
 */
export function statusLine(p: TimeSpan, now: number, d?: OverrunInfo): StatusLine {
  const { end } = itemInterval(p);
  const long = isLongRunning(p, now);
  if (isOverrunning(p, now, d)) return { kind: 'active', text: overrunStatus(d?.due, now) };
  if (isActiveAt(p, now)) {
    if (!Number.isFinite(end)) {
      return long
        ? { kind: 'active', text: `${LONG_RUNNING_LABEL} · end date unknown` }
        : { kind: 'active', text: 'Active now · no end date given' };
    }
    if (end - now <= SHORT_HORIZON_MS) return { kind: 'active', text: `Active now · ${fmtRemaining(end, now)}` };
    if (long) return { kind: 'active', text: `${LONG_RUNNING_LABEL} · ${untilDate(end)}` };
    return { kind: 'active', text: `Active now · until the end of ${endDayLabel(end, now)}` };
  }
  const next = nextStartAfter(p, now);
  if (next !== null) {
    const when = next - now < 7 * MS.day ? startWords(next, now) : dateLabel(next);
    return { kind: 'upcoming', text: long ? `Starts ${when} · ${LONG_RUNNING_LABEL_LOWER}` : `Starts ${when}` };
  }
  if (Number.isFinite(end) && end < now) return { kind: 'past', text: `Ended · ${endedWords(end, now)}` };
  return { kind: 'upcoming', text: 'Planned' };
}

/**
 * The "when" of a list row, without the "Active now" preamble the verdict pill already implies,
 * in clock times rather than a countdown: "until Tue 29 Sep 05:00" / "until the end of Fri 25 Sep"
 * / "long-term · until 31 May 2031" / "starts Sat 12 Sep 22:00" / "no end date given" / "was due
 * to finish on Fri 27 Nov, no completion notice yet". `now` is the reference moment: the caller
 * passes the chosen moment when the reader looks ahead.
 */
export function whenLabel(p: TimeSpan, now: number, d?: OverrunInfo): string {
  const { end } = itemInterval(p);
  const long = isLongRunning(p, now);
  if (isOverrunning(p, now, d)) {
    const due = toMs(d?.due ?? null);
    return Number.isFinite(due) ? `${duePhrase(due, now)}, ${NO_COMPLETION}` : `past its end date, ${NO_COMPLETION}`;
  }
  if (isActiveAt(p, now)) {
    if (!Number.isFinite(end)) return long ? `${LONG_RUNNING_TAG} · no end date given` : 'no end date given';
    if (end - now <= SHORT_HORIZON_MS) return `until ${endWords(end, now)}`;
    if (long) return `${LONG_RUNNING_TAG} · ${untilDate(end)}`;
    return `until the end of ${endDayLabel(end, now)}`;
  }
  const next = nextStartAfter(p, now);
  if (next !== null) {
    const when = next - now < 7 * MS.day ? startWords(next, now) : dateLabel(next);
    return long ? `starts ${when} · ${LONG_RUNNING_TAG}` : `starts ${when}`;
  }
  if (Number.isFinite(end) && end < now) return `ended · ${endedWords(end, now)}`;
  return 'planned';
}

/**
 * Status relative to the chosen moment, for the detail: "Active now · …" when that moment is now,
 * else "On Wed 21 Oct at 12:00: in progress (until the end of Thu 29 Oct)".
 */
export function statusAt(p: TimeSpan, now: number, at: number, d?: OverrunInfo): StatusLine {
  if (Math.abs(at - now) < MS.minute) return statusLine(p, now, d);
  const s = statusLine(p, at, d);
  const when = `On ${dayLabel(at, now)} at ${clockLabel(at)}`;
  if (s.kind === 'active') return { kind: 'active', text: `${when}: in progress (${whenLabel(p, at, d)})` };
  if (s.kind === 'upcoming') return { kind: 'upcoming', text: `${when}: not started yet (${whenLabel(p, at, d)})` };
  return { kind: 'past', text: `${when}: already ended (${endedWords(itemInterval(p).end, at)})` };
}

/**
 * Middle label of the detail timeline. Kept in the same words as `statusLine` so the list line
 * and the timeline cannot contradict each other ("2 years left" vs "5 years").
 */
export function durationLabel(p: TimeSpan, now: number): string {
  const { start, end } = itemInterval(p);
  // An open end is said once, in the status line; the timeline does not repeat it.
  if (!Number.isFinite(end)) return '';
  if (isLongRunning(p, now)) return LONG_RUNNING_LABEL_LOWER;
  return fmtDuration(end - start);
}

/**
 * "Sat 12 Sep 22:00–23:30" on one day, "Sat 12 Sep 22:00 to Mon 14 Sep 05:00" across days,
 * "Mon 14 Dec to Fri 18 Dec" for dates without a time, "from Sat 12 Sep 22:00" without an end.
 */
export function fmtPeriodMs(start: number, end: number): string {
  if (!Number.isFinite(start)) return NO_TIME;
  if (!Number.isFinite(end)) return `from ${startWords(start)}`;
  if (isLondonMidnight(start) && isLondonMidnight(end)) {
    const first = dayLabel(start);
    const last = endDayLabel(end);
    return first === last ? first : `${first} to ${last}`;
  }
  if (fmtDay(start) === fmtDay(end)) return `${fmtDay(start)} ${fmtTime(start)}–${fmtTime(end)}`;
  // A night that runs to midnight: the evening of one day, without a "00:00".
  if (isLondonMidnight(end) && fmtDay(start) === endDayLabel(end)) return `${fmtDay(start)} ${fmtTime(start)} to midnight`;
  return `${startWords(start)} to ${endWords(end)}`;
}

/** `fmtPeriodMs` for ISO input; a missing or unreadable end is an open end. */
export function fmtPeriod(startIso: string, endIso: string | null | undefined): string {
  const end = toMs(endIso ?? null);
  return fmtPeriodMs(toMs(startIso), Number.isNaN(end) ? Number.POSITIVE_INFINITY : end);
}

/* ------------------------------- domain labels ------------------------------- */

const DELAY_LABELS: Record<DelayBand, string> = {
  negligible: 'no significant delay',
  upToTenMinutes: 'up to 10 minutes',
  betweenTenMinutesAndThirtyMinutes: '10 to 30 minutes',
  betweenThirtyMinutesAndOneHour: '30 to 60 minutes',
  betweenOneHourAndThreeHours: '1 to 3 hours',
  longerThanThreeHours: 'more than 3 hours',
};

/** "19 min" from seconds, else the band ("up to 10 minutes"); null when neither is known. */
export function delayLabel(band: DelayBand | undefined, seconds: number | undefined): string | null {
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
    const min = Math.round(seconds / 60);
    return min < 1 ? 'less than 1 min' : `${min} min`;
  }
  if (band && band in DELAY_LABELS) return DELAY_LABELS[band];
  return null;
}

/** Queue length in miles or yards: "1.2 miles", "150 yards"; null when unknown. */
export function queueLabel(metres: number | undefined): string | null {
  if (typeof metres !== 'number' || !Number.isFinite(metres) || metres <= 0) return null;
  return distanceWords(metres);
}

/** "40mph speed limit"; null when no speed is known. */
export function speedLimitLabel(mph: number | null | undefined): string | null {
  const words = typeof mph === 'number' ? speedWords(mph) : '';
  return words ? `${words} speed limit` : null;
}

const lanes = (n: number): string => pluralWords(n, 'lane');

/** "1 of 3 lanes closed" / "1 lane closed" / "all lanes open". Never "0 lanes closed". */
export function lanesLabel(laneInfo: ItemDetail['lanes']): string | null {
  if (!laneInfo) return null;
  const { closed, open, total } = laneInfo;
  if (closed === 0) return 'all lanes open';
  if (typeof closed === 'number') {
    const all = typeof total === 'number' ? total : typeof open === 'number' ? closed + open : null;
    if (all !== null && all > closed) return `${closed} of ${all} lanes closed`;
    return `${lanes(closed)} closed`;
  }
  if (typeof open === 'number') return `${lanes(open)} open`;
  if (typeof total === 'number') return lanes(total);
  return null;
}

/**
 * "Junction 10 → Junction 11" / "towards Guildford" / "from Ipswich (direction not given)".
 * The coded directions (positive/negative) mean nothing to a driver: null instead.
 */
export function directionLabel(dir: Direction | undefined, from?: string, to?: string): string | null {
  if (from && to) return `${from} → ${to}`;
  if (to) return `towards ${to}`;
  if (from) return `from ${from} (direction not given)`;
  if (dir === 'both') return 'both directions';
  return null;
}

const PROB_LABELS: Record<Probability, string> = {
  certain: 'certain',
  // England: a permit whose start date has passed without a notice that the works started.
  probable: 'Start not confirmed yet',
  riskOf: 'May not go ahead',
};

/**
 * Only an uncertain item gets a line; "certain" is what every other notice already is. An
 * overrunning permit (detail `overrun`) is "probable" because it may have finished, not because
 * its start is unconfirmed: its due-date line says that, so it gets no line here.
 */
export function probabilityLabel(p: Probability | undefined, detail: { overrun?: boolean } = {}): string | null {
  if (!p || (p === 'probable' && detail.overrun)) return null;
  return PROB_LABELS[p];
}

/** Short forms some feeds use for the two national sources. */
const SOURCE_ALIASES: Readonly<Record<string, string>> = {
  tfl: 'Transport for London',
  nh: 'National Highways',
  'national highways': 'National Highways',
  'transport for london': 'Transport for London',
};

/**
 * The readable name of who does the works or publishes them: a Street Manager promoter as it is
 * ("Thames Water", "BT"), "National Highways", "Transport for London". Whitespace is tidied.
 */
export function sourceLabel(src: string | null | undefined): string {
  const name = (src ?? '').replace(/\s+/g, ' ').trim();
  return SOURCE_ALIASES[name.toLowerCase()] ?? name;
}

/**
 * `sub` → label. Street Manager traffic management types (style guide, "Traffic management
 * wording"), the measure types of National Highways and TfL, and the side closures of types.ts.
 */
const SUB_LABELS: Readonly<Record<string, string>> = {
  // Street Manager traffic_management_type_ref
  road_closure: 'Road closed',
  contra_flow: 'Contraflow',
  lane_closure: 'Lane closed',
  multi_way_signals: 'Multi-way temporary traffic lights',
  two_way_signals: 'Two-way temporary traffic lights',
  convoy_working: 'Convoy working (you follow a lead vehicle)',
  // The real data spells it with an s (seen 1 December 2026).
  convoy_workings: 'Convoy working (you follow a lead vehicle)',
  stop_go_boards: 'Stop/go boards',
  priority_working: 'Priority signs (one direction gives way)',
  give_and_take: 'Give and take (narrow road, no lights)',
  temp_obstruction_15_minute_delay: 'Temporary obstruction (delays of up to 15 minutes)',
  some_carriageway_incursion: 'Works partly in the road',
  no_carriageway_incursion: 'Works off the road',
  // National Highways and TfL
  laneClosures: 'Lane closures',
  roadClosed: 'Road closed',
  carriagewayClosures: 'Carriageway closed',
  contraflow: 'Contraflow',
  temporaryTrafficLights: 'Temporary traffic lights',
  narrowLanes: 'Narrow lanes',
  speedRestrictionInOperation: 'Temporary speed limit',
  ...SIDE_CLOSURE_SUBS,
};

/** Human label for a `sub` (or a works code); null when unknown. */
export function subLabel(sub: string | null | undefined): string | null {
  if (!sub) return null;
  return Object.prototype.hasOwnProperty.call(SUB_LABELS, sub) ? (SUB_LABELS[sub] ?? null) : null;
}

/**
 * Sub types that only describe the effect, which the verdict pill already says in plain words
 * ("Road closed" over "Closure · Road closed"). Not here: the Street Manager ways of managing
 * traffic (lights, stop/go boards, give and take) and contraflow, which the pill does not say.
 */
const EFFECT_SUBS: ReadonlySet<string> = new Set([
  'road_closure',
  'roadClosed',
  'carriagewayClosures',
  'laneClosures',
  'narrowLanes',
  ...Object.keys(SIDE_CLOSURE_SUBS),
]);

/**
 * The muted kind line of a row or the detail: "Roadworks · Two-way temporary traffic lights",
 * "Road closure". A speed restriction is only left out when the speed is known, because only
 * then does the pill name it ("40mph speed limit").
 */
export function kindLabel(cat: Category, sub: string | null | undefined, opts: { spd?: number | null } = {}): string {
  const label = CATEGORY_META[cat].label;
  const text = subLabel(sub);
  const repeats = !!sub && (EFFECT_SUBS.has(sub) || (sub === 'speedRestrictionInOperation' && typeof opts.spd === 'number' && opts.spd > 0));
  if (!text || repeats) return label;
  return cat === 'file' || cat === 'incident' ? text : `${label} · ${text}`;
}

/**
 * Vehicle groups (`Vehicle`) and the vehicle types a source may name. A type missing here reads
 * "other traffic", never the raw code.
 */
const VEHICLE_LABELS: Readonly<Record<string, string>> = {
  car: 'cars',
  lorry: 'lorries',
  bicycle: 'cyclists',
  moped: 'mopeds',
  bus: 'buses',
  agricultural: 'farm vehicles',
  pedestrian: 'pedestrians',
  other: 'other traffic',
  heavyGoodsVehicle: 'lorries',
  heavyVehicle: 'lorries',
  articulatedVehicle: 'lorries',
  tanker: 'lorries',
  minibus: 'buses',
  carOrLightVehicle: 'cars',
  fourWheelDrive: 'cars',
  carWithTrailer: 'cars with trailers',
  carWithCaravan: 'cars with caravans',
  vehicleWithTrailer: 'vehicles with trailers',
  van: 'vans',
  motorhome: 'motorhomes',
  motorcycle: 'motorcycles',
  motorcycleWithSideCar: 'motorcycles',
  motorscooter: 'scooters',
  twoWheeledVehicle: 'two-wheelers',
  agriculturalVehicle: 'farm vehicles',
  constructionOrMaintenanceVehicle: 'works vehicles',
  emergencyVehicle: 'emergency vehicles',
  anyVehicle: 'all vehicles',
};

/** "lorries, cyclists"; each label once; null for none. */
export function vehiclesLabel(vehicles: string[] | undefined): string | null {
  if (!vehicles || vehicles.length === 0) return null;
  return Array.from(new Set(vehicles.map((v) => VEHICLE_LABELS[v] ?? 'other traffic'))).join(', ');
}

/** Measure type → words, as the source filled it in (`ItemDetail.ms`). */
const MEASURE_LABELS: Readonly<Record<string, string>> = {
  roadClosed: 'road closed',
  carriagewayClosures: 'carriageway closed',
  laneClosures: 'lane closed',
  lanesDeviated: 'lanes moved',
  narrowLanes: 'narrow lanes',
  contraflow: 'contraflow',
  singleAlternateLineTraffic: 'one lane, traffic takes turns',
  useOfSpecifiedLanesOrCarriagewaysAllowed: 'only signed lanes open',
  hardShoulderRunningInOperation: 'hard shoulder open to traffic',
  doNotUseSpecifiedLanesOrCarriageways: 'signed lanes not to be used',
  keepToTheLeft: 'keep left',
  keepToTheRight: 'keep right',
  speedRestrictionInOperation: 'speed limit',
  temporaryTrafficLights: 'temporary traffic lights',
  trafficBeingManuallyDirected: 'traffic control',
  followDiversionSigns: 'signed diversion',
  followLocalDiversion: 'local diversion',
  followSpecialMarkers: 'signed diversion',
  useIntersectionOrJunction: 'diversion via another junction',
  useEntry: 'diversion via another entry slip road',
  useExit: 'diversion via another exit slip road',
  rerouting: 'diversion',
};

/** Carriageway → the part of the road. */
const CARRIAGEWAY_LABELS: Readonly<Record<string, string>> = {
  mainCarriageway: 'main carriageway',
  entrySlipRoad: 'entry slip road',
  exitSlipRoad: 'exit slip road',
  slipRoads: 'entry and exit slip roads',
  connectingCarriageway: 'link road',
  parallelCarriageway: 'parallel carriageway',
  leftHandParallelCarriageway: 'parallel carriageway',
  rightHandParallelCarriageway: 'parallel carriageway',
  serviceRoad: 'service road',
  oppositeCarriageway: 'opposite carriageway',
  flyover: 'flyover',
  underpass: 'underpass',
};

/**
 * One measure exactly as the source filled it in: "carriageway closed · on: exit slip road · for:
 * lorries". An unknown type keeps its code: hiding it would be the one thing this line must not do.
 */
export function reportedMeasureLabel(m: ReportedMeasure): string {
  const parts = [MEASURE_LABELS[m.t] ?? m.t];
  if (typeof m.n === 'number' && m.n > 0) parts.push(lanes(m.n));
  const speed = typeof m.spd === 'number' ? speedWords(m.spd) : '';
  if (speed) parts.push(speed);
  const where = Array.from(new Set((m.cw ?? []).map((c) => CARRIAGEWAY_LABELS[c] ?? c)));
  if (where.length > 0) parts.push(`on: ${where.join(', ')}`);
  const who = vehiclesLabel(m.veh);
  if (who) parts.push(`for: ${who}`);
  return parts.join(' · ');
}

/** "1,234,567" */
export function formatCount(n: number): string {
  return countLabel(n);
}

/** `plural(1, 'closure')` → "1 closure", `plural(2367, 'roadworks', 'roadworks')` → "2,367 roadworks". */
export function plural(n: number, one: string, many?: string): string {
  return pluralWords(n, one, many);
}

/**
 * The tail of the closures summaries: "4,729 long-term measures have been in place for some time".
 * One sentence for every page, so they name the same thing the same way.
 */
export function backgroundPhrase(n: number): string {
  return n === 1
    ? '1 long-term measure has been in place for some time'
    : `${plural(n, LONG_RUNNING_LABEL_LOWER)} have been in place for some time`;
}

/** The merged source ids of `ItemDetail.related`, without empty entries. */
export function relatedIds(related: readonly string[] | undefined): string[] {
  return (related ?? []).filter((id) => typeof id === 'string' && id.trim() !== '');
}

/**
 * Explains a merged double publication in the detail view, in plain words; the ids go in the
 * small reference line, not in this sentence.
 */
export function relatedNote(related: readonly string[] | undefined): string | null {
  const n = relatedIds(related).length;
  if (n === 0) return null;
  const times = n === 1 ? 'twice' : n === 2 ? 'three times' : `${formatCount(n + 1)} times`;
  return `These works appeared ${times} in the data; we show them as one notice.`;
}

/** Escape text for insertion into innerHTML. */
export function esc(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
