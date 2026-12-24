/**
 * Shared list-item component: used as <button> in the app panel and as <a href="/#id=…"> on the
 * generated pages. Verdict-first, two lines so a list of dozens can be scanned (overzicht-8):
 *   line 1  verdict pill + road badge + section ("Rijbaan dicht [A27] Lunetten → Nieuwegein · Houten")
 *   line 2  category icon (named for screen readers) + when + "richting X" + the verdict detail
 *           ("tot di 29 sep 05:00 · richting Utrecht · 1 rijstrook dicht · max 70 km/u"); the
 *           when counts from the chosen moment or day when the reader looks ahead
 *           (data/time-phrase.ts)
 * The wegbeheerder is in the detail only; the category no longer repeats the pill in words.
 */
import type { ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { midpointOf } from '../data/filter';
import { MS, toMs } from '../data/time';
import { closesLaterPhrase, phraseAt, phraseIn, runLeft } from '../data/time-phrase';
import type { Category, Hindrance, Impact, ItemDetail, ItemFeature, ItemProperties, RoadType, Vehicle } from '../data/types';
import { cleanVehicles, hoursOutsideOf, isImpact, verdictFor, type Verdict, type VehicleMode } from '../data/verdict';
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
  hind: Hindrance | null;
  src: string | null;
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
    hind: p.hind ?? null,
    src: p.src,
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
    hind: it.hind,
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
  /** Vehicle mode the verdict pill is computed for (default: auto). */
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
    ...(opts.tl ? { tl: opts.tl } : {}),
    ...(opts.tlTo ? { tlTo: opts.tlTo } : {}),
    ...(opts.window ? { window: opts.window } : opts.judge ? { window: opts.judge } : { now: opts.at ?? now }),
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
  };
  const properties = { ...m, sub: m.sub ?? undefined, end: m.end ?? undefined } as unknown as ItemProperties;
  return { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties }, d: Object.keys(d).length > 0 ? (d as ItemDetail) : null };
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

/**
 * The row's "when" (vooruit-3, taal-3): with a day picked, the stretches of that day ("wo 30 sep
 * 20:00–05:00", "hele dag"); at a chosen moment, how long what applies then lasts ("tot za 3 okt
 * 10:00"); otherwise the clock-time label from now. Falls back to the span label from the chosen
 * moment when the phrase has nothing to say. `later`: it names a closure to come; `saysHours`: with
 * the hours the pill's detail is about.
 */
function rowWhen(m: ListItemModel, now: number, opts: ListItemOptions, verdict: Verdict): { text: string; ref: number; later?: boolean; saysHours?: boolean } {
  const span = { start: m.start, end: m.end };
  const mode = opts.mode ?? 'auto';
  if (opts.window) {
    const text = opts.whenText ?? phraseIn(forecastItemOf(m, opts), mode, opts.window.from, opts.window.to);
    return { text: text || whenLabel(span, opts.window.from), ref: opts.window.from };
  }
  const at = opts.at ?? now;
  if (opts.whenText !== undefined) return { text: opts.whenText, ref: at };
  const run = runAhead(m, now, opts);
  const hours = hoursOutsideOf(verdict.detail);
  const later = run ? closesLaterPhrase(forecastItemOf(m, opts), mode, run, run.from, hours) : '';
  // The closure and its hours come first: they are what the reader is after.
  if (hours !== null && later.endsWith(hours)) return { text: `${later} · ${whenLabel(span, at)}`, ref: at, later: true, saysHours: true };
  if (later) return { text: `${whenLabel(span, at)}, ${later}`, ref: at, later: true };
  if (Math.abs(at - now) < SAME_MOMENT_MS) return { text: whenLabel(span, now), ref: now };
  return { text: phraseAt(forecastItemOf(m, opts), mode, at) || whenLabel(span, at), ref: at };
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

export function renderListItem(m: ListItemModel, now: number, opts: ListItemOptions = {}): string {
  const meta = CATEGORY_META[m.cat];
  const span = { start: m.start, end: m.end };
  const verdict = listItemVerdict(m, now, opts);
  const when = rowWhen(m, now, opts, verdict);
  const status = statusLine(span, when.ref);

  const where: string[] = [];
  if (opts.from && opts.to) where.push(`${opts.from} → ${opts.to}`);
  else where.push(sectionOf(m));
  const place = placeTag(m);
  if (place && !where.join(' ').toLowerCase().includes(place.toLowerCase())) where.push(place);
  const whereText = where.join(' · ');

  const sep = ' <span aria-hidden="true">·</span> ';
  const line2: string[] = [`<span class="item__when item__when--${status.kind}">${esc(when.text)}</span>`];
  const dir = directionText(verdict, opts);
  if (dir) line2.push(`<span>${esc(dir)}</span>`);
  // "weg dicht vanaf za 23 jan · alleen voor fietsers" would make the closure one for cyclists only.
  const detail = when.later && verdict.level === 'nvt' && verdict.detail ? `nu ${verdict.detail}` : verdict.detail;
  if (detail && !when.saysHours) line2.push(`<span class="item__verdict-detail">${esc(detail)}</span>`);
  if (opts.note) line2.push(`<span class="item__note">${esc(opts.note)}</span>`);
  const cat = categoryName(m);

  const tag = opts.href ? 'a' : 'button';
  // A row opens the details; it is not a toggle, so no aria-pressed ("schakelknop, niet
  // ingedrukt" on every row). The open row is marked current instead (toeg-13).
  const attrs = opts.href ? `href="${esc(opts.href)}"` : `type="button"${opts.selected ? ' aria-current="true"' : ''}`;
  const style = opts.index !== undefined && opts.index < 8 ? ` style="--i:${opts.index}"` : '';
  const badge = m.road
    ? `<span class="item__badge" data-road="${esc(m.road)}" title="Alleen de ${esc(m.road)} tonen">${roadBadge(m.road, m.roadType, { size: 'sm', place: m.woonplaats ?? m.gemeente })}</span>`
    : roadBadge(null, m.roadType, { size: 'sm', place: m.woonplaats ?? m.gemeente });
  return `<${tag} class="item${opts.selected ? ' is-selected' : ''}" data-id="${esc(m.id)}" data-cat="${m.cat}" data-verdict="${verdict.level}" ${attrs}${style}>
    <span class="item__body">
      <span class="item__where">${renderVerdictPill(verdict, { size: 'sm' })}${badge}<span class="item__title" title="${esc(whereText)}">${esc(whereText)}</span></span>
      <span class="item__meta"><span class="item__cat" title="${esc(cat)}">${meta.icon}<span class="sr-only">${esc(cat)}</span></span><span class="item__facts${when.later ? ' item__facts--wrap' : ''}">${line2.join(sep)}</span></span>
    </span>
    <span class="item__chevron" aria-hidden="true"></span>
  </${tag}>`;
}
