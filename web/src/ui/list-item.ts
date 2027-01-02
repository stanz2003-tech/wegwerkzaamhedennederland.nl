/**
 * Shared list-item component: used as <button> in the app panel and as <a href="/#id=…"> on the
 * generated pages. Verdict-first, two lines so a list of dozens can be scanned (overzicht-8):
 *   line 1  verdict pill + road badge + section ("Rijbaan dicht [A27] Lunetten → Nieuwegein · Houten")
 *   line 2  category icon (named for screen readers) + when + "richting X" + the verdict detail
 *           ("tot di 29 sep 05:00 · richting Utrecht · 1 rijstrook dicht · max 70 km/u"); the
 *           when counts from the chosen moment or day when the reader looks ahead
 *           (data/time-phrase.ts)
 * The wegbeheerder is in the detail only; the category no longer repeats the pill in words.
 * A row that opens in place (`disclosure`) keeps line 2 to the when: on a phone the rest ran off
 * the end of the line, and its opened part says it in full (ui/row-facts.ts).
 */
import type { ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { midpointOf } from '../data/filter';
import { withoutContact } from '../data/safe-text';
import { MS, startOfDay, toMs } from '../data/time';
import { closesLaterPhrase, phraseAt, phraseIn, runLeft } from '../data/time-phrase';
import { itemPlaceName } from '../data/way-name';
import type { Category, Hindrance, Impact, ItemDetail, ItemFeature, ItemProperties, RoadType, Vehicle } from '../data/types';
import { cleanVehicles, hoursOutsideOf, isImpact, isPeriodHint, verdictFor, type Verdict, type VehicleMode } from '../data/verdict';
import { roadBadge } from './badge';
import { CATEGORY_META } from './categories';
import { esc, fmtDayTimeYear, fmtTime, kindLabel, statusLine, whenLabel } from './format';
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
  hind: Hindrance | null;
  src: string | null;
  /** Contract v3 impact data (v2: `onbekend`, nulls). */
  imp: Impact;
  veh: Vehicle[] | null;
  /** Shut for these groups in the publisher's own words only (`ItemProperties.ban`). */
  ban?: Vehicle[] | null;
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
    title: withoutContact(p.title),
    road: p.road ?? null,
    roadType: p.roadType ?? null,
    gemeente: p.gemeente ?? null,
    woonplaats: p.woonplaats ?? null,
    start: p.start,
    end: p.end ?? null,
    closed: p.closed === true,
    hind: p.hind ?? null,
    src: p.src,
    imp: isImpact(p.imp) ? p.imp : 'onbekend',
    veh: cleanVehicles(p.veh),
    ban: cleanVehicles(p.ban),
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
    title: withoutContact(it.title),
    road: it.road,
    roadType: it.roadType,
    gemeente: it.gemeente,
    woonplaats: it.woonplaats,
    start: it.start,
    end: it.end,
    closed: it.closed,
    hind: it.hind,
    src: null,
    imp: it.imp,
    veh: it.veh,
    ban: it.ban ?? null,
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
  /** Render as the `<summary>` of a row that opens in place (ui/entity-row.ts). */
  disclosure?: boolean;
  selected?: boolean;
  /** Stagger index for the entrance animation (only the first few get one). */
  index?: number;
  /** Vehicle mode the verdict pill is computed for (default: auto). */
  mode?: VehicleMode;
  /** The caller has the detail: the times that are not in these options, nobody gave. */
  hasDetail?: boolean;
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
  /**
   * The stretch the pill is about when that is not the asked moment: a planned measure is judged
   * over its own run (data/forecast.ts `aheadWindow`). The "when" still counts from `at`.
   */
  judge?: { from: number; to: number };
  /** Contract v4 timeline and its horizon, when the caller has the detail. */
  tl?: unknown;
  tlTo?: string;
  /**
   * The "when" text, when the caller has worded it already (a grouped row lists the dates of its
   * members, ui/list-group.ts). Without it the row words it itself: from the chosen moment or day
   * (`at` / `window`) when that is not now, else from now.
   */
  whenText?: string;
  /** A short extra on line 2 ("3 delen van deze straat"). */
  note?: string;
  /** Length and delay of a queue, from the detail. */
  queueM?: number;
  delaySec?: number;
  /** The place the page is about: no row repeats it, and a street without a number needs no icon. */
  here?: string;
  /** The road the page is about: its rows need no sign. */
  onRoad?: string;
}

/** Place shown next to the section: woonplaats when it adds information beyond the title, else gemeente. */
export function placeTag(m: Pick<ListItemModel, 'title' | 'gemeente' | 'woonplaats'>): string | null {
  const t = m.title.toLowerCase();
  if (m.woonplaats && !t.includes(m.woonplaats.toLowerCase())) return m.woonplaats;
  if (m.gemeente && !t.includes(m.gemeente.toLowerCase())) return m.gemeente;
  return null;
}

/** "Vinkeveen → Holendrecht" from "A2 · Vinkeveen → Holendrecht"; the full title otherwise. */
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
  return verdictFor(m, opts.mode ?? 'auto', {
    periods: opts.periods ?? null,
    ...(opts.hasDetail ? { hasDetail: true } : {}),
    ...(opts.tl ? { tl: opts.tl } : {}),
    ...(opts.tlTo ? { tlTo: opts.tlTo } : {}),
    ...(opts.window ? { window: opts.window } : opts.judge ? { window: opts.judge } : { now: opts.at ?? now }),
    ...(opts.to ? { to: opts.to } : {}),
    ...(opts.both ? { both: true } : {}),
    ...(opts.queueM !== undefined ? { queueM: opts.queueM } : {}),
    ...(opts.delaySec !== undefined ? { delaySec: opts.delaySec } : {}),
  });
}

/** The row as the time-phrase module reads it: the same inputs the pill's verdict uses. */
function forecastItemOf(m: ListItemModel, opts: ListItemOptions): ForecastItem {
  const d = {
    ...(opts.periods ? { periods: opts.periods } : {}),
    ...(opts.tl ? { tl: opts.tl } : {}),
    ...(opts.tlTo ? { tlTo: opts.tlTo } : {}),
    ...(opts.to ? { to: opts.to } : {}),
  };
  const properties = { ...m, sub: m.sub ?? undefined, end: m.end ?? undefined } as unknown as ItemProperties;
  return { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties }, d: opts.hasDetail || Object.keys(d).length > 0 ? (d as ItemDetail) : null };
}

/** Within a minute of now counts as now (the panel passes `at = now` for "Nu"). */
const SAME_MOMENT_MS = 60_000;

/**
 * The stretch in which the row's road may still shut: the whole run of a planned measure
 * (`judge`), or what is left of one that runs already and lets traffic through now. Null when it
 * is shut now. Hours in the pill do not say it: "Geen hinder · buiten werktijden (21:00–05:00)"
 * leaves open what happens in them, and they can be those of lighter work.
 */
function runAhead(m: ListItemModel, now: number, opts: ListItemOptions): { from: number; to: number } | null {
  if (opts.judge) return opts.judge;
  const at = opts.at ?? now;
  if (Math.abs(at - now) >= SAME_MOMENT_MS || !(toMs(m.start) <= at)) return null;
  const { level } = listItemVerdict(m, now, opts);
  if (level === 'dicht' || level === 'rijbaan') return null;
  return runLeft(forecastItemOf(m, opts), at);
}

interface RowWhen {
  text: string;
  /** The moment the text is about. */
  ref: number;
  /** It names a closure to come. */
  later?: boolean;
  /** With the hours that the pill's detail is about. */
  saysHours?: boolean;
  /** It is since when a queue or an accident is there; of an accident also what it is. */
  live?: boolean;
}

/**
 * "ongeval · sinds 04:55": nobody publishes when a queue or an accident ends, so what it is and since
 * when is the news. On 2 January 2027 the 17 rows of /files/ all said "einde niet opgegeven".
 */
function liveWhen(m: ListItemModel, now: number): string {
  const start = toMs(m.start);
  if ((m.cat !== 'file' && m.cat !== 'incident') || m.end || !(start <= now)) return '';
  const since = `sinds ${start >= startOfDay(now) ? fmtTime(start) : fmtDayTimeYear(start, now)}`;
  return m.cat === 'incident' ? `${kindLabel(m.cat, m.sub).toLowerCase()} · ${since}` : since;
}

/**
 * The row's "when" (vooruit-3, taal-3): with a day picked, the stretches of that day ("wo 30 sep
 * 20:00–05:00", "hele dag"); at a chosen moment, how long what applies then lasts ("tot za 3 okt
 * 10:00"); otherwise the clock-time label from now. Falls back to the span label from the chosen
 * moment when the phrase has nothing to say.
 */
function rowWhen(m: ListItemModel, now: number, opts: ListItemOptions, verdict: Verdict): RowWhen {
  const span = { start: m.start, end: m.end };
  const mode = opts.mode ?? 'auto';
  if (opts.window) {
    const text = opts.whenText ?? phraseIn(forecastItemOf(m, opts), mode, opts.window.from, opts.window.to);
    // The pill already says that the times are in the detail; the dates of the works are then the news.
    return { text: text && !isPeriodHint(text) ? text : whenLabel(span, opts.window.from), ref: opts.window.from };
  }
  const at = opts.at ?? now;
  if (opts.whenText !== undefined) return { text: opts.whenText, ref: at };
  const run = runAhead(m, now, opts);
  const hours = hoursOutsideOf(verdict.detail);
  const later = run ? closesLaterPhrase(forecastItemOf(m, opts), mode, run, run.from, hours) : '';
  // The closure and its hours come first: they are what the reader is after.
  if (hours !== null && later.endsWith(hours)) return { text: `${later} · ${whenLabel(span, at)}`, ref: at, later: true, saysHours: true };
  if (later) return { text: `${whenLabel(span, at)}, ${later}`, ref: at, later: true };
  const live = Math.abs(at - now) < SAME_MOMENT_MS ? liveWhen(m, now) : '';
  if (live) return { text: live, ref: now, live: true };
  if (Math.abs(at - now) < SAME_MOMENT_MS) return { text: whenLabel(span, now), ref: now };
  return { text: phraseAt(forecastItemOf(m, opts), mode, at) || whenLabel(span, at), ref: at };
}

/** The row's "when" on its own, for the lines the build writes (ui/entity-lines.ts). */
export function rowWhenText(m: ListItemModel, now: number, opts: ListItemOptions = {}): string {
  return rowWhen(m, now, opts, listItemVerdict(m, now, opts)).text;
}

/**
 * "Werkzaamheden · asfalteren": what the category icon stands for, for its title and screen
 * readers. A sub type that only repeats the effect ("rijbaan afgesloten") is left out (P7,
 * taal-2): next to "Geldt niet voor auto's" on a cycle-path closure it contradicted the pill.
 */
export function categoryName(m: Pick<ListItemModel, 'cat' | 'sub' | 'spd'>): string {
  const name = kindLabel(m.cat, m.sub, { spd: m.spd });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** "richting Utrecht" when the detail names a direction that neither the section nor the verdict already says. */
function directionText(verdict: Verdict, opts: ListItemOptions): string | null {
  if (!opts.to || opts.from) return null;
  const text = `richting ${opts.to}`;
  return (verdict.detail ?? '').includes(text) ? null : text;
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** "Brink" from "Brink, Deventer" on the page of Deventer; another kern keeps its name. */
function withoutPlace(text: string, here: string | undefined): string {
  const tail = here ? `, ${here.toLowerCase()}` : '';
  return tail && text.toLowerCase().endsWith(tail) ? text.slice(0, -tail.length) : text;
}

/** The place next to the section; a page about a place or a road leaves out what tells nothing there. */
function placeBeside(m: ListItemModel, opts: ListItemOptions): string | null {
  if (opts.here) return m.woonplaats && !sameName(m.woonplaats, opts.here) ? m.woonplaats : null;
  if (opts.onRoad) return opts.from && opts.to ? null : m.woonplaats;
  return placeTag(m);
}

/**
 * "Weena · Stadhoudersweg → Hofplein": a street without a number keeps its name, the card above the
 * list calls it by that (Rotterdam, 25 December 2026). A numbered road has its sign.
 */
function stretchText(m: ListItemModel, opts: ListItemOptions, ends: string): string {
  const street = m.road ? null : itemPlaceName(forecastItemOf(m, opts));
  return street && !ends.toLowerCase().includes(street.toLowerCase()) ? `${street} · ${ends}` : ends;
}

/** "Lunetten → Nieuwegein · Houten": where the row is about, without what the page says already. */
function whereText(m: ListItemModel, opts: ListItemOptions): string {
  const section = opts.from && opts.to ? stretchText(m, opts, `${opts.from} → ${opts.to}`) : withoutPlace(sectionOf(m), opts.here);
  const place = placeBeside(m, opts);
  // A title that only said whom to call is empty, and one of "N206, Zoeterwoude" repeats the sign: then
  // the place, else what kind of melding it is.
  if (section === '' || (m.road && sameName(section, m.road))) return place ?? categoryName(m);
  return place && !section.toLowerCase().includes(place.toLowerCase()) ? `${section} · ${place}` : section;
}

/** Line 2 after the when. A row that opens leaves it to its facts; a queue is its length and delay. */
function extraHtml(m: ListItemModel, verdict: Verdict, when: RowWhen, opts: ListItemOptions): string[] {
  const dir = opts.disclosure ? null : directionText(verdict, opts);
  const detail = (opts.disclosure && m.cat !== 'file') || when.saysHours ? undefined : verdict.detail;
  // "weg dicht vanaf za 23 jan · alleen voor fietsers" would make the closure one for cyclists only.
  const now = when.later && verdict.level === 'nvt' ? 'nu ' : '';
  return [
    ...(dir ? [`<span>${esc(dir)}</span>`] : []),
    ...(detail ? [`<span class="item__verdict-detail">${esc(now + detail)}</span>`] : []),
    ...(opts.note ? [`<span class="item__note">${esc(opts.note)}</span>`] : []),
  ];
}

/** The road sign of the row; '' where the page itself is that sign. */
function signHtml(m: ListItemModel, opts: ListItemOptions): string {
  if (m.road ? opts.onRoad && sameName(m.road, opts.onRoad) : opts.here) return '';
  const sign = roadBadge(m.road, m.roadType, { size: 'sm', place: m.woonplaats ?? m.gemeente });
  // In the panel the badge opens road mode; in a row that opens in place it is only the sign.
  return m.road && !opts.disclosure ? `<span class="item__badge" data-road="${esc(m.road)}" title="Alleen de ${esc(m.road)} tonen">${sign}</span>` : sign;
}

export function renderListItem(m: ListItemModel, now: number, opts: ListItemOptions = {}): string {
  const meta = CATEGORY_META[m.cat];
  const span = { start: m.start, end: m.end };
  const verdict = listItemVerdict(m, now, opts);
  const when = rowWhen(m, now, opts, verdict);
  const status = statusLine(span, when.ref);
  const where = whereText(m, opts);
  const sep = ' <span aria-hidden="true">·</span> ';
  const line2 = [`<span class="item__when item__when--${status.kind}">${esc(when.text)}</span>`, ...extraHtml(m, verdict, when, opts)];
  const cat = categoryName(m);
  const spoken = when.live && m.cat === 'incident' ? '' : `<span class="sr-only">${esc(cat)}</span>`;
  const wraps = when.later || when.live ? ' item__facts--wrap' : '';

  const tag = opts.disclosure ? 'summary' : opts.href ? 'a' : 'button';
  // A row opens the details; it is not a toggle, so no aria-pressed ("schakelknop, niet
  // ingedrukt" on every row). The open row is marked current instead (toeg-13).
  const button = `type="button"${opts.selected ? ' aria-current="true"' : ''}`;
  const attrs = opts.disclosure ? '' : opts.href ? `href="${esc(opts.href)}"` : button;
  const style = opts.index !== undefined && opts.index < 8 ? ` style="--i:${opts.index}"` : '';
  return `<${tag} class="item${opts.selected ? ' is-selected' : ''}" data-id="${esc(m.id)}" data-cat="${m.cat}" data-verdict="${verdict.level}" ${attrs}${style}>
    <span class="item__body">
      <span class="item__where">${renderVerdictPill(verdict, { size: 'sm' })}${signHtml(m, opts)}<span class="item__title" title="${esc(where)}">${esc(where)}</span></span>
      <span class="item__meta"><span class="item__cat" title="${esc(cat)}">${meta.icon}${spoken}</span><span class="item__facts${wraps}">${line2.join(sep)}</span></span>
    </span>
    <span class="item__chevron" aria-hidden="true"></span>
  </${tag}>`;
}
