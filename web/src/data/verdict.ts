/**
 * The verdict: what a measure means for *you* — a car driver, a lorry driver or a cyclist —
 * in one short Dutch phrase. Pure functions; unit-tested in web/test/verdict.test.mjs.
 *
 * Input is the v3 impact data (`imp`, `veh`, `per`, `spd`, `lc`) that the pipeline puts on
 * every item, plus whatever the detail shard adds (`to`, `delay`, `queueM`, `periods`).
 * v2 data has none of that: `imp` is then read as `onbekend` and the verdict says so.
 */
import type { Period } from './periods';
import { dailyWord, parsePeriods, summarizePeriods } from './periods';
import { heavier, parseTimeline, periodsFromTimeline, segmentAt, segmentsIn, type TimeSegment } from './timeline';
import { SIDE_CLOSURE_SUBS, type Category, type DelayBand, type Impact, type Vehicle } from './types';

/** Who is asking. Stored in the URL as `?v=` and in localStorage. */
export type VehicleMode = 'auto' | 'vracht' | 'fiets';

export const VEHICLE_MODES: readonly { id: VehicleMode; label: string; title: string }[] = [
  { id: 'auto', label: 'Auto', title: "Wat betekent dit voor auto's?" },
  { id: 'vracht', label: 'Vracht', title: 'Wat betekent dit voor vrachtverkeer?' },
  { id: 'fiets', label: 'Fiets', title: 'Wat betekent dit voor fietsers en brommers?' },
];

export const DEFAULT_VEHICLE_MODE: VehicleMode = 'auto';

export function isVehicleMode(v: string | null | undefined): v is VehicleMode {
  return v === 'auto' || v === 'vracht' || v === 'fiets';
}

/** `nvt` = the measure does not apply to the chosen vehicle group at all. */
export type VerdictLevel = 'dicht' | 'rijbaan' | 'hinder' | 'geen' | 'nvt' | 'onbekend';

export interface Verdict {
  level: VerdictLevel;
  /** Short Dutch headline: "Weg dicht", "Doorrijden mogelijk", "Geldt niet voor auto's". */
  label: string;
  /** One line of specifics: "1 rijstrook dicht · max 70 km/u · alleen ma–vr 22:00–05:00". */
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

export const VERDICT_META: Record<VerdictLevel, VerdictMeta> = {
  dicht: { label: 'Weg dicht', meaning: 'Je kunt er niet langs; volg de omleiding.', color: '--v-dicht' },
  // "Rijbaan dicht" until 2026-11-12. Readers took "rijbaan" for a lane, and the label could not
  // say whether you get through; "één richting" is what the data means.
  rijbaan: { label: 'Dicht in één richting', meaning: 'Eén rijrichting is dicht; de andere kant op kun je door, tenzij daar een eigen melding voor staat. Rijd je de dichte kant op, volg dan de omleiding.', color: '--v-rijbaan' },
  hinder: { label: 'Doorrijden mogelijk', meaning: 'Je kunt er langs, met minder rijstroken, een lagere snelheid of vertraging. Staat er “Oprit dicht”, “Afrit dicht” of “Verbindingsweg dicht”, dan is alleen dat deel dicht en rijd je op de weg zelf door.', color: '--v-hinder' },
  geen: { label: 'Geen hinder', meaning: 'De melding heeft geen merkbaar gevolg voor het verkeer.', color: '--v-geen' },
  nvt: { label: 'Geldt niet voor jou', meaning: 'De maatregel geldt alleen voor een ander soort verkeer.', color: '--v-nvt' },
  onbekend: { label: 'Gevolgen onduidelijk', meaning: 'De wegbeheerder meldt niet duidelijk of en wanneer je erdoor kunt. Ga er niet van uit dat het kan.', color: '--v-onbekend' },
};

/* --------------------------------- vehicles --------------------------------- */

const MODE_GROUPS: Record<VehicleMode, readonly Vehicle[]> = {
  auto: ['car'],
  vracht: ['lorry'],
  fiets: ['bicycle', 'moped'],
};

const MODE_NOT_FOR: Record<VehicleMode, string> = {
  auto: "Geldt niet voor auto's",
  vracht: 'Geldt niet voor vrachtverkeer',
  fiets: 'Geldt niet voor fietsers',
};

/** "Geldt niet voor auto's": the pill of an `nvt` item, also used as the heading over those items. */
export function modeNotFor(mode: VehicleMode): string {
  return MODE_NOT_FOR[mode];
}

const MODE_NOT_NAMED: Record<VehicleMode, string> = {
  auto: "Auto's niet genoemd",
  vracht: 'Vrachtverkeer niet genoemd',
  fiets: 'Fietsers niet genoemd',
};

/** "Fietsers niet genoemd": the pill and the heading for lists that name cars and leave the mode out. */
export function modeNotNamed(mode: VehicleMode): string {
  return MODE_NOT_NAMED[mode];
}

const VEHICLE_ONLY: Record<Vehicle, string> = {
  car: "alleen auto's",
  lorry: 'alleen vrachtverkeer',
  bicycle: 'alleen voor het fietspad',
  moped: 'alleen voor het fietspad',
  bus: 'alleen bussen',
  agricultural: 'alleen landbouwverkeer',
  other: 'alleen overig verkeer',
};

const VEHICLE_NOUN: Record<Vehicle, string> = {
  car: "auto's",
  lorry: 'vrachtverkeer',
  bicycle: 'fietsers',
  moped: 'brommers',
  bus: 'bussen',
  agricultural: 'landbouwverkeer',
  other: 'overig verkeer',
};

const IMPACTS: readonly Impact[] = ['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'];
const VEHICLES: readonly Vehicle[] = ['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'other'];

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

/**
 * The list names cars and leaves this group out. That is no word about them: of a road shut for
 * cars, lorries and buses nobody said that cyclists can pass (24 Dec 2026: 45 meldingen, 38 of them
 * closures; in some the text even sends cyclists round). A list of only cyclists or only lorries
 * is a measure for them alone.
 */
export function leavesUnnamed(veh: readonly Vehicle[] | null | undefined, mode: VehicleMode): boolean {
  return mode !== 'auto' && (veh ?? []).includes('car') && !appliesToMode(veh, mode);
}

/** "auto's, vrachtverkeer en bussen" */
function vehicleNouns(veh: readonly Vehicle[]): string {
  const nouns = Array.from(new Set(veh.map((v) => VEHICLE_NOUN[v])));
  return nouns.length < 2 ? (nouns[0] ?? '') : `${nouns.slice(0, -1).join(', ')} en ${nouns[nouns.length - 1]}`;
}

/** "alleen voor het fietspad", "alleen vrachtverkeer", "alleen bussen en landbouwverkeer". */
export function onlyForLabel(veh: readonly Vehicle[]): string {
  const uniq = Array.from(new Set(veh.map((v) => VEHICLE_ONLY[v])));
  return uniq.length === 1 ? (uniq[0] ?? '') : `alleen ${vehicleNouns(veh)}`;
}

/** "brug voor fietsers en brommers", "spoorbrug": whose bridge it is that is open for a ship (data/bridge-over.ts). */
function bridgeOfLabel(veh: readonly Vehicle[]): string {
  return veh.every((v) => v === 'other') ? 'spoorbrug' : `brug voor ${vehicleNouns(veh)}`;
}

/** The verdict for a mode that the list of a measure does not hold. */
function verdictForOthers(veh: readonly Vehicle[], mode: VehicleMode, cat: Category): Verdict {
  if (leavesUnnamed(veh, mode)) return { level: 'nvt', label: MODE_NOT_NAMED[mode], detail: `gemeld voor ${vehicleNouns(veh)}` };
  return { level: 'nvt', label: MODE_NOT_FOR[mode], detail: cat === 'brug' ? bridgeOfLabel(veh) : onlyForLabel(veh) };
}

/** True for the `nvt` of a list that names cars and not the mode (`leavesUnnamed`). */
export function isNotNamed(verdict: Verdict): boolean {
  return verdict.level === 'nvt' && Object.values(MODE_NOT_NAMED).includes(verdict.label);
}

/** Plural noun for the mode, used in count lines: "12 meldingen alleen voor fietsers verborgen". */
export function modeNoun(mode: VehicleMode): string {
  return mode === 'auto' ? "auto's" : mode === 'vracht' ? 'vrachtverkeer' : 'fietsers';
}

/** Who the hidden items ARE for, given the mode that hides them. */
export function othersNoun(veh: readonly Vehicle[] | null | undefined): string {
  if (!veh || veh.length === 0) return 'ander verkeer';
  const nouns = Array.from(new Set(veh.map((v) => (v === 'moped' ? 'fietsers' : VEHICLE_NOUN[v]))));
  if (nouns.length === 1) return nouns[0] ?? 'ander verkeer';
  return 'ander verkeer';
}

/* ---------------------------------- input ----------------------------------- */

/**
 * Everything the verdict reads. Both `ItemProperties` (GeoJSON) and `IndexItem` (index rows)
 * satisfy it; the optional detail fields come from the detail shard or an EntityFile.
 */
export interface VerdictInput {
  cat: Category;
  /** The item's sub type: names the closed part when only a ramp or connector is closed (`SIDE_CLOSURE_SUBS`). */
  sub?: string | null;
  imp?: Impact | null;
  veh?: readonly Vehicle[] | null;
  per?: boolean | 0 | 1 | null;
  spd?: number | null;
  lc?: number | null;
  /** `samen`: another melding shuts the other direction (`ItemProperties.both`). */
  both?: 'melding' | 'samen' | null;
  /** Shut for these groups in the publisher's own words only (`ItemProperties.ban`). */
  ban?: readonly Vehicle[] | null;
}

export interface VerdictDetail {
  to?: string;
  /** The closure holds for both directions of travel (the label, the text or a twin melding says so). */
  both?: boolean;
  delay?: DelayBand;
  delaySec?: number;
  queueM?: number;
  /** Recurring sub-periods, when the detail shard / EntityFile has been loaded. */
  periods?: readonly (readonly [string, string])[] | null;
  /** Contract v4 timeline (`ItemDetail.tl`): the verdict per stretch of time. */
  tl?: unknown;
  /** Contract v4 (`ItemDetail.tlTo`): past this moment the timeline is not known. */
  tlTo?: string | null;
  /** The detail is loaded: the times that are not in here, nobody gave. */
  hasDetail?: boolean;
  /** The moment the question is asked; defaults to "no moment" (period check skipped). */
  now?: number;
  /**
   * A window instead of a moment (a day in the strip, "dit weekend"): the verdict is then the
   * heaviest stretch inside the window, not the heaviest of the whole measure — otherwise the day
   * pill said "dicht" for a day on which the only closure phase was already over.
   */
  window?: { from: number; to: number };
}

const DELAY_TEXT: Record<DelayBand, string | null> = {
  negligible: null,
  upToTenMinutes: 'tot 10 min vertraging',
  betweenTenMinutesAndThirtyMinutes: '10–30 min vertraging',
  betweenThirtyMinutesAndOneHour: '30–60 min vertraging',
  betweenOneHourAndThreeHours: '1–3 uur vertraging',
  longerThanThreeHours: 'meer dan 3 uur vertraging',
};

/**
 * The measure has gaps but their pattern is not known (yet). Not "op bepaalde tijden": read right
 * after "Doorrijden mogelijk" that said "you can only pass at certain times" — the reverse of
 * what is meant. Not "werktijden" either: it also covers events.
 */
export const PERIOD_HINT = 'niet de hele tijd; tijden in het detail';
/** The same of a measure whose detail is there and holds no times: whoever opened the Hamelweg for them found none. */
const NO_TIMES_HINT = 'niet de hele tijd';

/** "niet de hele tijd", with where the times are when this copy of the measure does not say that there are none. */
export const unknownTimesHint = (isDetailKnown: boolean): string => (isDetailKnown ? NO_TIMES_HINT : PERIOD_HINT);

export const isPeriodHint = (text: string | undefined): boolean => text === PERIOD_HINT || text === NO_TIMES_HINT;

function kmLabel(metres: number): string {
  if (metres < 1000) return `${Math.round(metres / 50) * 50} m`;
  return `${new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 }).format(metres / 1000)} km`;
}

/** "1 rijstrook dicht", "max 70 km/u": what a measure you can pass takes away of the road. */
export function roadLeftParts(item: Pick<VerdictInput, 'lc' | 'spd'>): string[] {
  const lanes = typeof item.lc === 'number' && item.lc > 0 ? [`${item.lc} ${item.lc === 1 ? 'rijstrook' : 'rijstroken'} dicht`] : [];
  const speed = typeof item.spd === 'number' && item.spd > 0 ? [`max ${item.spd} km/u`] : [];
  return [...lanes, ...speed];
}

function hinderDetail(item: VerdictInput, d: VerdictDetail): string | undefined {
  const parts: string[] = [];
  if (item.cat === 'file') {
    const bits = ['file'];
    if (typeof d.queueM === 'number' && d.queueM > 0) bits.push(kmLabel(d.queueM));
    if (typeof d.delaySec === 'number' && d.delaySec > 0) bits.push(`${Math.max(1, Math.round(d.delaySec / 60))} min`);
    parts.push(bits.join(', '));
  } else {
    parts.push(...roadLeftParts(item));
    if (typeof d.delaySec === 'number' && d.delaySec > 0) parts.push(`${Math.max(1, Math.round(d.delaySec / 60))} min vertraging`);
    else if (d.delay && DELAY_TEXT[d.delay]) parts.push(DELAY_TEXT[d.delay] ?? '');
  }
  return parts.length ? parts.join(' · ') : undefined;
}

/** "Afrit dicht" for an item whose closure only closes that part of the road; null otherwise. */
export function sideClosureLabel(sub: string | null | undefined): string | null {
  return sub && Object.hasOwn(SIDE_CLOSURE_SUBS, sub) ? SIDE_CLOSURE_SUBS[sub as keyof typeof SIDE_CLOSURE_SUBS] : null;
}

/**
 * One sentence under the verdict in the detail view: what it means for someone who wants to drive
 * there. Only for the closures, where "dicht" alone leaves open what exactly is shut. `road` is
 * the road number when the item has one ("A27").
 */
export function verdictMeaning(v: Verdict, item: VerdictInput, d: Pick<VerdictDetail, 'to' | 'both'> = {}, road?: string | null): string {
  const theRoad = road ? `de ${road}` : 'de weg';
  if (v.level === 'dicht') {
    if (item.cat === 'brug') return 'Even wachten: de brug staat open voor de scheepvaart.';
    return d.both ? 'De weg is in beide richtingen dicht. Je kunt er niet langs; volg de omleiding.' : 'Je kunt er niet langs; volg de omleiding.';
  }
  if (v.level === 'rijbaan') {
    const which = d.to ? `${road ? `De ${road}` : 'De weg'} is richting ${d.to} dicht` : 'Eén rijrichting is dicht';
    return `${which}. ${item.both === 'samen' ? 'Ook de andere kant op is een afsluiting gemeld.' : 'De andere kant op kun je door, tenzij daar een eigen melding voor staat.'}`;
  }
  const side = v.level === 'hinder' ? sideClosureLabel(item.sub) : null;
  if (side) {
    const part = side.replace(/ dicht$/, '').toLowerCase();
    // "de op- en afrit" are two things: "zijn dicht".
    const verb = / en /.test(part) ? 'zijn' : 'is';
    return `Alleen de ${part} ${verb} dicht. Op ${theRoad} zelf rijd je door, tenzij een andere melding iets anders zegt.`;
  }
  return '';
}

/** "ma–vr 22:00–05:00" when the periods form a regular pattern, else null. */
function periodPattern(periods: VerdictDetail['periods'], now: number | undefined): string | null {
  if (!periods || periods.length === 0) return null;
  const s = summarizePeriods(periods, now ?? 0);
  return s.kind === 'pattern' ? `${s.days} ${s.from}–${s.to}` : null;
}

/**
 * The pattern as a clause after the verdict: "Weg dicht, alleen ma–vr 22:00–05:00"; a daily one
 * reads "elke nacht 22:00–05:00" / "elke dag 07:00–16:00". Unknown pattern: the generic hint.
 */
export function periodHint(periods: VerdictDetail['periods'], now: number | undefined): string {
  const pattern = periodPattern(periods, now);
  if (!pattern) return PERIOD_HINT;
  return dailyInWords(pattern) ?? `alleen ${pattern}`;
}

/** "dagelijks 22:00–05:00" as "elke nacht 22:00–05:00"; null for a pattern of certain days. */
function dailyInWords(pattern: string): string | null {
  const [, from = '', to = ''] = /^dagelijks (\d\d:\d\d)–(\d\d:\d\d)$/.exec(pattern) ?? [];
  return from === '' ? null : `${dailyWord(from, to)} ${from}–${to}`;
}

/**
 * The hours in a detail that says it is outside them, as they read after "weg dicht": "elke nacht
 * 21:00–05:00", "ma–vr 09:00–16:00". Null when the detail names none.
 */
export function hoursOutsideOf(detail: string | undefined): string | null {
  const [, pattern] = /^buiten werktijden \((.+)\)$/.exec(detail ?? '') ?? [];
  return pattern === undefined ? null : (dailyInWords(pattern) ?? pattern);
}

/** How the detail of a "Geen hinder" verdict starts when the measure simply is not at work then. */
const OUTSIDE_HOURS = 'buiten werktijden';

/** "buiten werktijden (ma–vr 22:00–05:00)", or without the brackets when no pattern is known. */
function outsideHours(periods: VerdictDetail['periods'], now: number | undefined): string {
  const pattern = periodPattern(periods, now);
  return pattern ? `${OUTSIDE_HOURS} (${pattern})` : OUTSIDE_HOURS;
}

/** True for "Geen hinder" that holds only because the asked moment lies between the working hours. */
export function isOutsideHours(verdict: Verdict): boolean {
  return verdict.level === 'geen' && (verdict.detail ?? '').startsWith(OUTSIDE_HOURS);
}

function insidePeriod(periods: readonly Period[], now: number): boolean {
  return periods.some((p) => p.start <= now && now < p.end);
}

/** Like time.ts `overlapsWindow`: a period that ends the moment the window starts is over. */
function touchesPeriod(periods: readonly Period[], from: number, to: number): boolean {
  return periods.some((p) => p.start <= to && p.end > from);
}

/** Wording for a question past the end of what the timeline knows. */
export const BEYOND_TIMELINE_LABEL = 'Werktijden nog niet bekend';

function beyondTimeline(tlTo: string): Verdict {
  const d = new Date(tlTo);
  const datum = Number.isFinite(d.getTime())
    ? new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' }).format(d)
    : null;
  return {
    level: 'onbekend',
    label: BEYOND_TIMELINE_LABEL,
    detail: datum ? `de werktijden zijn bekend tot ${datum}` : 'de werktijden verder vooruit zijn nog niet gepubliceerd',
  };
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
  if (veh && veh.length > 0 && !appliesToMode(veh, mode)) return verdictForOthers(veh, mode, item.cat);
  // "Weg dicht voor fietsers", and no record of it: for a cyclist at no moment "Doorrijden mogelijk".
  const isShutInWords = (imp === 'hinder' || imp === 'geen') && (item.ban ?? []).length > 0 && appliesToMode(item.ban, mode);
  switch (isShutInWords ? 'onbekend' : imp) {
    case 'dicht':
      // "Weg dicht · richting Utrecht" read as one direction for a road that is shut both ways.
      return { level: 'dicht', label: 'Weg dicht', detail: join(d.both ? 'beide richtingen' : d.to ? `richting ${d.to}` : undefined, per) };
    case 'rijbaan':
      return { level: 'rijbaan', label: VERDICT_META.rijbaan.label, detail: join(d.to ? `richting ${d.to}` : undefined, per) };
    case 'hinder':
      // Only a ramp, a connector or a parallel carriageway is closed: say which, in the pill.
      return { level: 'hinder', label: sideClosureLabel(item.sub) ?? 'Doorrijden mogelijk', detail: join(hinderDetail(item, d), per) };
    case 'geen':
      return { level: 'geen', label: 'Geen hinder', detail: per };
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
  // The period clause only means something when the measure really has gaps; a continuous
  // measure whose verdict merely changes per phase gets no pattern suffix.
  const per = derived.length > 1 ? periodHint(derived, d.now) : undefined;

  if (typeof d.now === 'number') {
    const seg = segmentAt(segments, d.now);
    if (!seg) return { level: 'geen', label: 'Geen hinder', detail: outsideHours(derived, d.now) };
    return impactVerdict(seg.imp, seg.veh, item, mode, d, per);
  }
  if (d.window) {
    const inside = segmentsIn(segments, d.window.from, d.window.to);
    if (inside.length === 0) return { level: 'geen', label: 'Geen hinder', detail: outsideHours(derived, d.window.from) };
    const forMode = inside.filter((s) => !s.veh || appliesToMode(s.veh, mode));
    if (forMode.length === 0) return verdictForOthers(Array.from(new Set(inside.flatMap((s) => s.veh ?? []))), mode, item.cat);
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
 * 1. `veh` present and the mode's groups are not in it → `nvt` ("Geldt niet voor auto's"),
 *    with a detail naming who it IS for ("alleen voor het fietspad"); a list that names cars but
 *    not the mode says only that ("Fietsers niet genoemd").
 * 2. Recurring periods known and a moment given, moment outside every period → `geen`
 *    ("Geen hinder · buiten werktijden (ma–vr 22:00–05:00)").
 * 3. Otherwise `imp` decides; `per` appends the pattern ("alleen ma–vr 22:00–05:00") or the
 *    generic hint ("niet de hele tijd; tijden in het detail").
 *
 * Contract v4, when a moment or a window is asked:
 * 0a. The moment (or the start of the window) lies at or past `tlTo` → `onbekend` "Werktijden
 *     nog niet bekend": the list of working times simply stops there, so silence is not "no hindrance".
 *     The `nvt` check (1) comes first: an item that never concerns the mode stays `nvt`.
 * 0b. A timeline is known → the stretch that covers the moment (or the heaviest one inside the
 *     window) decides, with its own vehicle groups. The measure's overall `imp`/`veh` is the
 *     heaviest phase of all and would paint the Paul Krugerkade "dicht voor iedereen" on a day on
 *     which only the cycle path is closed.
 * 0c. A window that reaches past `tlTo` is never lighter than `onbekend`: the part past
 *     it may hold the closure.
 */
export function verdictFor(item: VerdictInput, mode: VehicleMode, d: VerdictDetail = {}): Verdict {
  // `veh` on the item is everyone the measure concerns in any of its stretches, so a mode outside
  // it is `nvt` at every moment — also past the end of what the timeline knows.
  const veh = item.veh && item.veh.length > 0 ? item.veh : null;
  if (veh && !appliesToMode(veh, mode)) return verdictForOthers(veh, mode, item.cat);
  const tlToMs = d.tlTo ? Date.parse(d.tlTo) : Number.NaN;
  const knowsUntil = Number.isFinite(tlToMs) ? tlToMs : Number.NaN;
  const askedFrom = typeof d.now === 'number' ? d.now : d.window?.from;
  if (d.tlTo && Number.isFinite(knowsUntil) && typeof askedFrom === 'number' && askedFrom >= knowsUntil) {
    return beyondTimeline(d.tlTo);
  }
  const verdict = knownVerdict(item, mode, d);
  const reachesPast = d.tlTo && Number.isFinite(knowsUntil) && typeof d.now !== 'number' && d.window && d.window.to >= knowsUntil;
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
    return { level: 'geen', label: 'Geen hinder', detail: outsideHours(d.periods, d.now) };
  }
  // A day picked in the strip on which none of the blocks falls: the day pill counts the item as
  // "geen", so the row under it must say so too instead of the measure's heaviest verdict.
  if (periods.length > 0 && typeof d.now !== 'number' && d.window && !touchesPeriod(periods, d.window.from, d.window.to)) {
    return { level: 'geen', label: 'Geen hinder', detail: outsideHours(d.periods, d.window.from) };
  }
  const per = hasPer ? timesHint(d) : undefined;
  const imp: Impact = isImpact(item.imp) ? item.imp : 'onbekend';
  // The mode check on `veh` already happened in verdictFor, so it is not repeated here.
  return impactVerdict(imp, null, item, mode, d, per);
}

/**
 * What to say of the times of a measure that comes and goes. One whose detail has a horizon and no
 * timeline is the same all of that time and changes only after it: nothing.
 */
function timesHint(d: VerdictDetail): string | undefined {
  const isWithoutTimes = d.hasDetail === true && (d.periods ?? []).length === 0 && !d.tl;
  if (!isWithoutTimes) return periodHint(d.periods, d.now ?? d.window?.from);
  return d.tlTo ? undefined : unknownTimesHint(true);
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

/** "2 dicht · 5 hinder" — only the levels that occur, worst first, `nvt`/`geen` last. */
export function countsLine(counts: Record<VerdictLevel, number>): string {
  const parts: string[] = [];
  for (const level of VERDICT_SEVERITY) {
    const n = counts[level];
    if (n <= 0 || level === 'nvt') continue;
    parts.push(`${n} ${level === 'onbekend' ? 'onbekend' : level}`);
  }
  return parts.join(' · ');
}
