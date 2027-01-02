/**
 * Vooruitkijken: which items apply at a moment or touch a window, period-aware — a nightly
 * work is only "dicht" inside one of its `periods` — plus the 7-day strip of an entity page
 * (worst verdict per day with counts). Pure functions; unit-tested in web/test/forecast.test.mjs.
 *
 * Items are `{ f, d }` pairs as in an EntityFile; `d` may be null when the page only has the
 * index or the GeoJSON (v2 data, the map panel), in which case `per` items get the
 * "op bepaalde tijden" hint instead of a false certainty. The wording of the answer lives in
 * data/answer.ts.
 */
import { parsePeriods, type Period } from './periods';
import { parseTimeline, periodsFromTimeline } from './timeline';
import { DAY_PARTS, MS, dayWindow, isActiveAt, localDateKey, overlapsWindow, startOfDay, toMs, type DayPart, type TimeSpan } from './time';
import type { Category, ItemDetail, ItemFeature } from './types';
import { VERDICT_SEVERITY, countLevels, verdictFor, worseLevel, type VehicleMode, type Verdict, type VerdictLevel } from './verdict';

export interface ForecastItem {
  f: ItemFeature;
  d?: ItemDetail | null;
}

export const STRIP_DAYS = 7;
/** The strip on road and place pages: two weeks, so "volgende week dinsdag" is in it (owner decision 4). */
export const PAGE_STRIP_DAYS = 14;

/** Categories that are a snapshot of the traffic situation right now (live.geojson). */
export const LIVE_CATEGORIES: ReadonlySet<Category> = new Set<Category>(['file', 'incident', 'brug']);
/** How far ahead a live snapshot still counts as "there": a file at 14:00 says nothing about 10:00 tomorrow. */
export const LIVE_HORIZON_MS = MS.hour;

/**
 * False for an open-ended file, incident or bridge opening when the asked moment lies more
 * than an hour past `now`: the pipeline publishes them as "happening now", not as a forecast.
 * Everything with an end date, and every planned measure, is judged on its span alone.
 */
export function liveAppliesAt(p: { cat: Category; end?: string | null }, at: number, now: number): boolean {
  if (!LIVE_CATEGORIES.has(p.cat) || p.end) return true;
  return at <= now + LIVE_HORIZON_MS;
}

/**
 * The moment that `liveAppliesAt` is asked about for a window that starts at `from`. One that starts on
 * a later day is about that day, also within the hour: at 23:30 the bridge that was open then counted
 * for all of "morgen" (25 December 2026).
 */
export function liveAskedFrom(from: number, now: number): number {
  return from >= startOfDay(now, 1) ? Number.POSITIVE_INFINITY : from;
}

/**
 * When the item applies. Contract v4: taken from the timeline when there is one — it is built
 * from every record's own validity, whereas `periods` in v3 data came from the main record only.
 */
export function periodsOf(item: ForecastItem): readonly Period[] {
  if (item.f.properties.per !== true) return [];
  const segments = parseTimeline(item.d?.tl);
  if (segments.length > 0) return parsePeriods(periodsFromTimeline(segments));
  return item.d?.periods ? parsePeriods(item.d.periods) : [];
}

/** Past this moment the item's working times are not known (contract v4 `tlTo`); NaN if unknown. */
function knownUntil(item: ForecastItem): number {
  return item.d?.tlTo ? Date.parse(item.d.tlTo) : Number.NaN;
}

/** Active at `at`: inside [start, end] and, when recurring periods are known, inside one of them. */
export function isActiveAtMoment(span: TimeSpan, periods: readonly Period[], at: number): boolean {
  if (!isActiveAt(span, at)) return false;
  if (periods.length === 0) return true;
  return periods.some((p) => p.start <= at && at < p.end);
}

/**
 * Touches the window [from, to]: overlaps it and, when periods are known, one period does too —
 * or the window reaches past `knownUntil`, where the item may still apply and the verdict will
 * say "nog niet bekend" rather than the item silently dropping out. What ends the moment the
 * window starts is over (`overlapsWindow`).
 */
export function touchesWindow(span: TimeSpan, periods: readonly Period[], from: number, to: number, knownUntilMs = Number.NaN): boolean {
  if (!overlapsWindow(span, from, to)) return false;
  if (periods.length === 0) return true;
  if (Number.isFinite(knownUntilMs) && to > knownUntilMs) return true;
  return periods.some((p) => p.start <= to && p.end > from);
}

/**
 * The quoted sentence itself closes both directions — the same wordings the pipeline reads
 * (impact.js `BOTH_WAYS_CLOSED_RE`, `saysBothWays`), also "in beide richtingen te worden afgesloten".
 * "Verkeer in beide richtingen omgeleid" does not.
 */
const BOTH_WAYS_QUOTE_RE =
  /\bbeide (?:rij)?richtingen (?:(?:is|zijn|te|worden|volledig|geheel) )*(?:afgesloten|dicht|gestremd)\b|\b(?:afgesloten|dicht|gestremd) in beide (?:rij)?richtingen\b|\b(?:volledig|geheel|helemaal|compleet) (?:afgesloten|dicht)\b(?!.*\brichting\b)/i;
const NAMES_BOTH_WAYS_RE = /\bbeide (?:rij)?richtingen\b/i;

/**
 * "De N7 is volledig afgesloten" stood in one melding for each direction, each for another night
 * (6 and 7 October 2026): with a direction of its own the words must name both.
 */
function quoteShutsBothWays(quote: string, d: ItemDetail): boolean {
  return BOTH_WAYS_QUOTE_RE.test(quote) && (!d.dir || NAMES_BOTH_WAYS_RE.test(quote));
}

/**
 * The detail says the closure holds for both directions: Melvin's label, the road authority's
 * text, or a twin melding for the other direction (pipeline/src/both-ways.js).
 */
export function closedBothWays(d: ItemDetail | null | undefined): boolean {
  if (!d) return false;
  if (/\bbeide richtingen\b/i.test(d.gevolg ?? '')) return true;
  return (d.chk ?? []).some((c) => c.c === 'paar-beide' || c.c === 'tekst-beide' || (c.c === 'tekst-dicht' && quoteShutsBothWays(c.q ?? '', d)));
}

/** `closedBothWays` for an item, also without its detail (the map): its feature says so too. */
export function shutsBothWays({ f, d }: ForecastItem): boolean {
  return f.properties.both === 'melding' || closedBothWays(d);
}

/**
 * The verdict of an item for a mode, using whatever detail is available. `at` asks about one
 * moment; `window` about a stretch of time (a day in the strip) — then the heaviest phase inside
 * the window decides, not the heaviest phase of the whole measure.
 */
export function itemVerdict(item: ForecastItem, mode: VehicleMode, at?: number, window?: { from: number; to: number }): Verdict {
  const d = item.d ?? null;
  return verdictFor(item.f.properties, mode, {
    ...(d ? { hasDetail: true } : {}),
    ...(d?.to ? { to: d.to } : {}),
    ...(shutsBothWays(item) ? { both: true } : {}),
    ...(d?.delay ? { delay: d.delay } : {}),
    ...(typeof d?.delaySec === 'number' ? { delaySec: d.delaySec } : {}),
    ...(typeof d?.queueM === 'number' ? { queueM: d.queueM } : {}),
    periods: d?.periods ?? null,
    ...(d?.tl ? { tl: d.tl } : {}),
    ...(d?.tlTo ? { tlTo: d.tlTo } : {}),
    ...(at !== undefined ? { now: at } : {}),
    ...(at === undefined && window ? { window } : {}),
  });
}

/** How far past its start a planned measure without an end is judged; the lists look as far ahead. */
const OPEN_END_LOOK_MS = 30 * MS.day;

/**
 * What a measure that has yet to start is judged on: its own run, from start to end and no further
 * than its working times are known (`tlTo`). Null once it runs: then the asked moment decides.
 * Judged at the moment of reading, a weekend closure of next month read "Geen hinder · buiten
 * werktijden" in the list "Gepland" (2026-12-24: 158 rows).
 */
export function aheadWindow(span: TimeSpan, at: number, tlTo?: string | null): { from: number; to: number } | null {
  const from = toMs(span.start);
  if (!Number.isFinite(from) || from <= at) return null;
  const end = toMs(span.end);
  const to = Number.isFinite(end) ? Math.max(end, from) : from + OPEN_END_LOOK_MS;
  const known = toMs(tlTo);
  return { from, to: Number.isFinite(known) && known > from ? Math.min(to, known - 1) : to };
}

/* ------------------------------ moment / window ------------------------------ */

export interface AnsweredItem {
  item: ForecastItem;
  verdict: Verdict;
  /** When it shuts the road inside the asked window (data/closed-places.ts). Absent for one moment: what applies then is shut together. */
  shut?: readonly { start: number; end: number }[];
}

export interface Selection {
  /** Relevant items (not `nvt`), worst verdict first. */
  items: AnsweredItem[];
  worst: VerdictLevel | null;
  /** Items that applied in time but not to the mode. */
  hidden: AnsweredItem[];
}

/** Either one exact moment or a calendar window (the "Wanneer?" chips). */
export type When = { kind: 'moment'; at: number } | { kind: 'window'; from: number; to: number };

function collect(
  items: readonly ForecastItem[],
  mode: VehicleMode,
  inTime: (item: ForecastItem) => boolean,
  at?: number,
  window?: { from: number; to: number },
): Selection {
  const out: AnsweredItem[] = [];
  const hidden: AnsweredItem[] = [];
  let worst: VerdictLevel | null = null;
  for (const item of items) {
    if (!inTime(item)) continue;
    const verdict = itemVerdict(item, mode, at, window);
    if (verdict.level === 'nvt') {
      hidden.push({ item, verdict });
      continue;
    }
    out.push({ item, verdict });
    worst = worseLevel(worst, verdict.level);
  }
  out.sort((a, b) => VERDICT_SEVERITY.indexOf(a.verdict.level) - VERDICT_SEVERITY.indexOf(b.verdict.level));
  return { items: out, worst, hidden };
}

/**
 * What applies at one exact moment (the datetime-local input). Inclusion is by the item's span
 * only: a nightly work between two of its periods stays listed, and the verdict says
 * "Geen hinder · buiten werktijden (ma–vr 21:00–05:00)" — the driver learns the work exists
 * and when it bites, instead of it silently vanishing at noon.
 */
export function selectAtMoment(items: readonly ForecastItem[], mode: VehicleMode, at: number, now = at): Selection {
  return collect(items, mode, (item) => isActiveAt(item.f.properties, at) && liveAppliesAt(item.f.properties, at, now), at);
}

/** What touches a window ("vandaag", "dit weekend"). */
export function selectInWindow(items: readonly ForecastItem[], mode: VehicleMode, from: number, to: number, now = from): Selection {
  const asked = liveAskedFrom(from, now);
  return collect(
    items,
    mode,
    (item) => touchesWindow(item.f.properties, periodsOf(item), from, to, knownUntil(item)) && liveAppliesAt(item.f.properties, asked, now),
    undefined,
    { from, to },
  );
}

/** `now` lets the live snapshot rule work; omitted, it equals the asked moment (no exclusion). */
export function selectWhen(items: readonly ForecastItem[], mode: VehicleMode, when: When, now?: number): Selection {
  return when.kind === 'moment' ? selectAtMoment(items, mode, when.at, now ?? when.at) : selectInWindow(items, mode, when.from, when.to, now ?? when.from);
}

/* --------------------------------- day strip --------------------------------- */

export interface DayCell {
  /** Calendar bounds of the day in Europe/Amsterdam. */
  from: number;
  to: number;
  /** Worst verdict among the relevant items, null when nothing touches the day. */
  worst: VerdictLevel | null;
  counts: Record<VerdictLevel, number>;
  /** Ids of the items that touch the day and are relevant for the mode. */
  ids: string[];
}

/**
 * One cell per day from today (`now`) for `days` days. Items that do not apply to the mode
 * (`nvt`) are left out entirely: a car driver must not see a red day because of a cycle path.
 * Today's cell is judged from `now` on: a night closure that ended at 05:00 must not colour the
 * afternoon red. The cell keeps its calendar bounds for the label.
 */
export function dayStrip(items: readonly ForecastItem[], mode: VehicleMode, now: number, days = STRIP_DAYS): DayCell[] {
  const cells: DayCell[] = [];
  for (let i = 0; i < days; i++) {
    const from = startOfDay(now, i);
    const to = startOfDay(now, i + 1) - 1;
    const sel = selectInWindow(items, mode, Math.max(from, now), to, now);
    cells.push({
      from,
      to,
      worst: sel.worst,
      counts: countLevels(sel.items.map((x) => x.verdict.level)),
      ids: sel.items.map((x) => x.item.f.properties.id),
    });
  }
  return cells;
}

/** Items of a strip cell, in the order of the input list. */
export function itemsForCell(items: readonly ForecastItem[], cell: DayCell): ForecastItem[] {
  const ids = new Set(cell.ids);
  return items.filter((it) => ids.has(it.f.properties.id));
}

/** Day label for a strip cell: "vandaag", "morgen", else the caller's short weekday+day. */
export function relativeDayLabel(cell: DayCell, now: number, fallback: string): string {
  if (cell.from === startOfDay(now)) return 'vandaag';
  if (cell.from === startOfDay(now, 1)) return 'morgen';
  return fallback;
}

/* ---------------------------------- day parts --------------------------------- */
/*
 * What makes the cells of the strip differ from each other. Every helper below only calls
 * selectInWindow: no new verdict rule, no level of its own. The cell headline stays `cell.worst`
 * over ALL items; these helpers decide what is drawn beside it.
 */

export interface DayPartCell {
  part: DayPart;
  /** Nominal bounds of the part ("06:00–12:00"), for labels. */
  from: number;
  to: number;
  /** False for a part of today that is already over: it is not judged and drawn as past. */
  ahead: boolean;
  /** Heaviest verdict inside the part (from `now` on for today), without the excluded items. */
  worst: VerdictLevel | null;
}

interface PartWindow {
  part: DayPart;
  from: number;
  to: number;
  /** The judged window, from `now` on; null for a part that is over. */
  judged: { from: number; to: number } | null;
}

/** The four part windows of a strip cell (DST-safe: from the calendar date, not from +6 h steps). */
function partWindows(cell: Pick<DayCell, 'from'>, now: number): PartWindow[] {
  const date = localDateKey(cell.from);
  return DAY_PARTS.map((p) => {
    const w = dayWindow(date, p.id) ?? { from: cell.from, to: cell.from };
    return { part: p.id, from: w.from, to: w.to, judged: w.to < now ? null : { from: Math.max(w.from, now), to: w.to } };
  });
}

/**
 * Night (00–06), morning, afternoon and evening of a strip cell, each with the heaviest verdict of
 * the items in it — `selectInWindow` over the part, so the same rules as the cell itself.
 */
export function dayParts(items: readonly ForecastItem[], mode: VehicleMode, cell: Pick<DayCell, 'from'>, now: number): DayPartCell[] {
  return partWindows(cell, now).map((w) => ({
    part: w.part,
    from: w.from,
    to: w.to,
    ahead: w.judged !== null,
    worst: w.judged ? selectInWindow(items, mode, w.judged.from, w.judged.to, now).worst : null,
  }));
}

export interface ConstantItem {
  id: string;
  /** The level it has in every part of every day of the strip. */
  level: VerdictLevel;
}

/** Levels worth lifting out of the comparison; a constant "geen hinder" is no news either way. */
const CONSTANT_LEVELS: ReadonlySet<VerdictLevel> = new Set<VerdictLevel>(['dicht', 'rijbaan', 'hinder', 'onbekend']);

/** The one level `item` has in every window, or null as soon as two windows differ or one is empty. */
function sameLevelIn(item: ForecastItem, mode: VehicleMode, windows: readonly { from: number; to: number }[], now: number): VerdictLevel | null {
  let level: VerdictLevel | null = null;
  for (const w of windows) {
    const l = selectInWindow([item], mode, w.from, w.to, now).worst;
    if (l === null || (level !== null && l !== level)) return null;
    level = l;
  }
  return level;
}

/**
 * The items that are the same on every day of the strip: in every cell's `ids`, with the same
 * level in every cell AND in every part of every cell that is still ahead. The part condition is
 * stricter than "same level per day": it is what makes "every day, all day" true, so the sentence
 * of a day (ui/strip-model.ts) may tell them apart from what comes on top.
 * Heaviest first. Empty for a strip of fewer than two days.
 */
export function constantIds(cells: readonly DayCell[], items: readonly ForecastItem[], mode: VehicleMode, now: number): ConstantItem[] {
  const first = cells[0];
  if (!first || cells.length < 2) return [];
  const byId = new Map(items.map((it) => [it.f.properties.id, it]));
  const dayWindows = cells.map((c) => ({ from: Math.max(c.from, now), to: c.to }));
  const partWins = cells.flatMap((c) => partWindows(c, now).flatMap((w) => (w.judged ? [w.judged] : [])));
  const out: ConstantItem[] = [];
  for (const id of first.ids) {
    const item = byId.get(id);
    if (!item || !cells.every((c) => c.ids.includes(id))) continue;
    // Per day first (cheap), then per part.
    const level = sameLevelIn(item, mode, dayWindows, now);
    if (level === null || !CONSTANT_LEVELS.has(level)) continue;
    if (sameLevelIn(item, mode, partWins, now) === level) out.push({ id, level });
  }
  return out.sort((a, b) => VERDICT_SEVERITY.indexOf(a.level) - VERDICT_SEVERITY.indexOf(b.level));
}
