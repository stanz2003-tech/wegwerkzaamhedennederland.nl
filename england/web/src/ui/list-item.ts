/**
 * Shared list-item component: used as <button> in the app panel and as <a href="/#id=…"> on the
 * generated pages. Verdict-first, two lines so a list of dozens can be scanned:
 *   line 1  verdict pill + road badge + section ("Closed in one direction [M25] Jct 2 to Jct 3 · Kent")
 *   line 2  category icon (named for screen readers) + when + "towards X" + the verdict detail
 *           ("until Tue 29 Sep 05:00 · towards Dartford · 1 lane closed · 50 mph limit"); the
 *           when counts from the chosen moment or day when the reader looks ahead
 *           (data/time-phrase.ts). A permit whose start is not confirmed says so ("start not
 *           confirmed").
 * The highway authority is in the detail only; the category does not repeat the pill in words.
 */
import type { ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { midpointOf } from '../data/filter';
import { phraseAt, phraseIn } from '../data/time-phrase';
import type { Category, Impact, ItemDetail, ItemFeature, ItemProperties, Probability, RoadType, Vehicle } from '../data/types';
import { cleanVehicles, DEFAULT_VEHICLE_MODE, isImpact, verdictFor, type Verdict, type VehicleMode } from '../data/verdict';
import { roadBadge } from './badge';
import { CATEGORY_META } from './categories';
import { esc, kindLabel, statusLine, whenLabel } from './format';
import { renderVerdictPill } from './verdict-pill';

export interface ListItemModel {
  id: string;
  cat: Category;
  sub: string | null;
  sev: number;
  title: string;
  road: string | null;
  roadType: RoadType | null;
  gemeente: string | null;
  woonplaats: string | null;
  start: string;
  end: string | null;
  closed: boolean;
  src: string | null;
  /** `probable`: a Street Manager permit whose start is not confirmed. Not in the index rows. */
  prob?: Probability | null;
  /** Contract v3 impact data (v2: `onbekend`, nulls). */
  imp: Impact;
  veh: Vehicle[] | null;
  per: boolean;
  spd: number | null;
  lc: number | null;
  /** Representative point [lon, lat] when known: lets the list fold one street's parts (ui/list-group.ts). */
  pos?: readonly [number, number] | null;
}

export function modelFromProps(p: ItemProperties): ListItemModel {
  return {
    id: p.id,
    cat: p.cat,
    sub: p.sub ?? null,
    sev: p.sev,
    title: p.title,
    road: p.road ?? null,
    roadType: p.roadType ?? null,
    gemeente: p.gemeente ?? null,
    woonplaats: p.woonplaats ?? null,
    start: p.start,
    end: p.end ?? null,
    closed: p.closed === true,
    src: p.src,
    prob: p.prob ?? null,
    imp: isImpact(p.imp) ? p.imp : 'onbekend',
    veh: cleanVehicles(p.veh),
    per: p.per === true,
    spd: typeof p.spd === 'number' ? p.spd : null,
    lc: typeof p.lc === 'number' ? p.lc : null,
  };
}

export function modelFromIndexItem(it: IndexItem): ListItemModel {
  return {
    id: it.id,
    cat: it.cat,
    sub: it.sub,
    sev: it.sev,
    title: it.title,
    road: it.road,
    roadType: it.roadType,
    gemeente: it.gemeente,
    woonplaats: it.woonplaats,
    start: it.start,
    end: it.end,
    closed: it.closed,
    src: null,
    imp: it.imp,
    veh: it.veh,
    per: it.per,
    spd: it.spd,
    lc: it.lc,
    pos: it.lon === 0 && it.lat === 0 ? null : [it.lon, it.lat],
  };
}

/** The model of a map feature, with the midpoint of its geometry as its position. */
export function modelFromFeature(f: ItemFeature): ListItemModel {
  return { ...modelFromProps(f.properties), pos: midpointOf(f.geometry) };
}

export interface ListItemOptions {
  /** Render as a link to this href instead of a button. */
  href?: string;
  selected?: boolean;
  /** Stagger index for the entrance animation (only the first few get one). */
  index?: number;
  /** Vehicle mode the verdict pill is computed for (default: car). */
  mode?: VehicleMode;
  /** Recurring periods when the caller has them (EntityFile / detail shard). */
  periods?: readonly (readonly [string, string])[] | null;
  /** Direction / section from the detail, when known. */
  to?: string;
  /** The detail says the closure holds for both directions (data/forecast.ts `closedBothWays`). */
  both?: boolean;
  from?: string;
  /** The moment the verdict is asked for (period check); defaults to `now`. */
  at?: number;
  /** A window instead of a moment (a day picked in the strip); wins over `at`. */
  window?: { from: number; to: number };
  /** Contract v4 timeline and its horizon, when the caller has the detail. */
  tl?: unknown;
  tlTo?: string;
  /**
   * The "when" text, when the caller has worded it already (a grouped row lists the dates of its
   * members, ui/list-group.ts). Without it the row words it itself: from the chosen moment or day
   * (`at` / `window`) when that is not now, else from now.
   */
  whenText?: string;
  /** A short extra on line 2 ("3 parts of this street"). */
  note?: string;
  /**
   * A Street Manager permit past its end date without a completion notice (`ItemDetail.overrun`)
   * and the end date that passed (`due`), when the caller has the detail.
   */
  overrun?: boolean;
  due?: string | null;
}

/** The tag of a permit whose start is not confirmed (lower case: it sits mid-line). */
export const START_NOT_CONFIRMED_TAG = 'start not confirmed';

/** Place shown next to the section: the town when it adds information beyond the title, else the area. */
export function placeTag(m: Pick<ListItemModel, 'title' | 'gemeente' | 'woonplaats'>): string | null {
  const t = m.title.toLowerCase();
  if (m.woonplaats && !t.includes(m.woonplaats.toLowerCase())) return m.woonplaats;
  if (m.gemeente && !t.includes(m.gemeente.toLowerCase())) return m.gemeente;
  return null;
}

/** "Jct 2 to Jct 3" from "M25 · Jct 2 to Jct 3"; the full title otherwise. */
export function sectionOf(m: Pick<ListItemModel, 'title' | 'road'>): string {
  if (m.road) {
    const prefix = `${m.road} · `;
    if (m.title.toLowerCase().startsWith(prefix.toLowerCase())) return m.title.slice(prefix.length).trim();
  }
  return m.title;
}

/**
 * The verdict a row's pill shows. Exported so a list can order or batch its rows by exactly the
 * pill the reader will see, never by a verdict computed some other way.
 */
export function listItemVerdict(m: ListItemModel, now: number, opts: ListItemOptions = {}): Verdict {
  return verdictFor(m, opts.mode ?? DEFAULT_VEHICLE_MODE, {
    periods: opts.periods ?? null,
    ...(opts.overrun ? { overrun: true, due: opts.due ?? null } : {}),
    ...(opts.tl ? { tl: opts.tl } : {}),
    ...(opts.tlTo ? { tlTo: opts.tlTo } : {}),
    ...(opts.window ? { window: opts.window } : { now: opts.at ?? now }),
    ...(opts.to ? { to: opts.to } : {}),
    ...(opts.both ? { both: true } : {}),
  });
}

/** The row as the time-phrase module reads it: the same inputs the pill's verdict uses. */
function forecastItemOf(m: ListItemModel, opts: ListItemOptions): ForecastItem {
  const d = {
    ...(opts.periods ? { periods: opts.periods } : {}),
    ...(opts.tl ? { tl: opts.tl } : {}),
    ...(opts.tlTo ? { tlTo: opts.tlTo } : {}),
    ...(opts.to ? { to: opts.to } : {}),
    ...(opts.overrun ? { overrun: true, ...(opts.due ? { due: opts.due } : {}) } : {}),
  };
  const properties = { ...m, sub: m.sub ?? undefined, end: m.end ?? undefined } as unknown as ItemProperties;
  return { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties }, d: Object.keys(d).length > 0 ? (d as ItemDetail) : null };
}

/** Within a minute of now counts as now (the panel passes `at = now` for "Now"). */
const SAME_MOMENT_MS = 60_000;

/** The overrun facts of the options in the shape format.ts reads. */
function overrunOf(opts: ListItemOptions): Pick<ItemDetail, 'overrun' | 'due'> | null {
  return opts.overrun ? { overrun: true, ...(opts.due ? { due: opts.due } : {}) } : null;
}

/**
 * The row's "when": with a day picked, the stretches of that day ("Wed 30 Sep 20:00–05:00",
 * "all day"); at a chosen moment, how long what applies then lasts ("until Sat 3 Oct 10:00");
 * otherwise the clock-time label from now. Falls back to the span label from the chosen moment
 * when the phrase has nothing to say.
 */
function rowWhen(m: ListItemModel, now: number, opts: ListItemOptions): { text: string; ref: number } {
  const span = { start: m.start, end: m.end };
  const mode = opts.mode ?? DEFAULT_VEHICLE_MODE;
  const overrun = overrunOf(opts);
  if (opts.window) {
    const text = opts.whenText ?? phraseIn(forecastItemOf(m, opts), mode, opts.window.from, opts.window.to);
    return { text: text || whenLabel(span, opts.window.from, overrun), ref: opts.window.from };
  }
  const at = opts.at ?? now;
  if (opts.whenText !== undefined) return { text: opts.whenText, ref: at };
  if (Math.abs(at - now) < SAME_MOMENT_MS) return { text: whenLabel(span, now, overrun), ref: now };
  return { text: phraseAt(forecastItemOf(m, opts), mode, at) || whenLabel(span, at, overrun), ref: at };
}

/**
 * "Roadworks · resurfacing": what the category icon stands for, for its title and screen
 * readers. A sub type that only repeats the effect ("road closure") is left out: next to
 * "Doesn't apply to you" on a footpath closure it contradicted the pill.
 */
export function categoryName(m: Pick<ListItemModel, 'cat' | 'sub' | 'spd'>): string {
  const name = kindLabel(m.cat, m.sub, { spd: m.spd });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** "towards Dartford" when the detail names a direction that neither the section nor the verdict already says. */
function directionText(verdict: Verdict, opts: ListItemOptions): string | null {
  if (!opts.to || opts.from) return null;
  const text = `towards ${opts.to}`;
  return (verdict.detail ?? '').includes(text) ? null : text;
}

/** The verdict detail, unless the when text already says it (an overrunning permit's due date). */
function verdictDetailText(verdict: Verdict, whenText: string): string | null {
  const detail = verdict.detail ?? '';
  if (!detail) return null;
  return whenText.toLowerCase().includes(detail.toLowerCase()) ? null : detail;
}

/** "start not confirmed" for a permit whose start is not confirmed; an overrun has started. */
function startTag(m: ListItemModel, opts: ListItemOptions): string | null {
  return m.prob === 'probable' && !opts.overrun ? START_NOT_CONFIRMED_TAG : null;
}

export function renderListItem(m: ListItemModel, now: number, opts: ListItemOptions = {}): string {
  const meta = CATEGORY_META[m.cat];
  const span = { start: m.start, end: m.end };
  const when = rowWhen(m, now, opts);
  const status = statusLine(span, when.ref, overrunOf(opts));
  const verdict = listItemVerdict(m, now, opts);

  const where: string[] = [];
  if (opts.from && opts.to) where.push(`${opts.from} → ${opts.to}`);
  else where.push(sectionOf(m));
  const place = placeTag(m);
  if (place && !where.join(' ').toLowerCase().includes(place.toLowerCase())) where.push(place);
  const whereText = where.join(' · ');

  const sep = ' <span aria-hidden="true">·</span> ';
  const line2: string[] = [`<span class="item__when item__when--${status.kind}">${esc(when.text)}</span>`];
  const startText = startTag(m, opts);
  if (startText) line2.push(`<span class="item__note item__note--start">${esc(startText)}</span>`);
  const dir = directionText(verdict, opts);
  if (dir) line2.push(`<span>${esc(dir)}</span>`);
  const detail = verdictDetailText(verdict, when.text);
  if (detail) line2.push(`<span class="item__verdict-detail">${esc(detail)}</span>`);
  if (opts.note) line2.push(`<span class="item__note">${esc(opts.note)}</span>`);
  const cat = categoryName(m);

  const tag = opts.href ? 'a' : 'button';
  // A row opens the details; it is not a toggle, so no aria-pressed ("toggle button, not
  // pressed" on every row). The open row is marked current instead.
  const attrs = opts.href ? `href="${esc(opts.href)}"` : `type="button"${opts.selected ? ' aria-current="true"' : ''}`;
  const style = opts.index !== undefined && opts.index < 8 ? ` style="--i:${opts.index}"` : '';
  const badge = m.road
    ? `<span class="item__badge" data-road="${esc(m.road)}" title="Show only the ${esc(m.road)}">${roadBadge(m.road, m.roadType, { size: 'sm', place: m.woonplaats ?? m.gemeente })}</span>`
    : roadBadge(null, m.roadType, { size: 'sm', place: m.woonplaats ?? m.gemeente });
  return `<${tag} class="item${opts.selected ? ' is-selected' : ''}" data-id="${esc(m.id)}" data-cat="${m.cat}" data-verdict="${verdict.level}" ${attrs}${style}>
    <span class="item__body">
      <span class="item__where">${renderVerdictPill(verdict, { size: 'sm' })}${badge}<span class="item__title" title="${esc(whereText)}">${esc(whereText)}</span></span>
      <span class="item__meta"><span class="item__cat" title="${esc(cat)}">${meta.icon}<span class="sr-only">${esc(cat)}</span></span><span class="item__facts">${line2.join(sep)}</span></span>
    </span>
    <span class="item__chevron" aria-hidden="true"></span>
  </${tag}>`;
}
