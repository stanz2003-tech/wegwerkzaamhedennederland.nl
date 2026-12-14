/**
 * Links between the big map and the road / place pages that carry the question along: the
 * moment or day (`?t=` / `?day=` + `&part=`) and, where it is not the default, the vehicle mode
 * (`?v=`). A driver who picked Saturday 08:00 on /road/m25/ must land on the map with the same
 * question, and the other way round, or the verdict on the next screen differs from the one they
 * just read.
 *
 * An exact moment travels as `?t=2026-10-03T08:00`, a strip day or a date (+ part) as
 * `?day=2026-10-06&part=morning` (url-state.ts `setWhenParams`, the same writer the map and the
 * pages use). The map's `?t=today` / `?t=tomorrow` open the page on that strip day.
 * Pure string building; no DOM. scripts/lib/text.mjs builds the same links at build time.
 */
import { roadSlug } from '../data/road-number';
import { MAP_PARAMS, roadPath } from '../data/routes';
import { localDateKey, startOfDay } from '../data/time';
import { formatLocalDateTime, setWhenParams, type UrlState, type WhenParams } from '../data/url-state';
import { DEFAULT_VEHICLE_MODE, type VehicleMode } from '../data/verdict';
import type { ForecastSelection } from './forecast-block';

/** The "When?" choice of an entity page as URL parameters: `t` for a moment, `day` (+ `part`) for a day. */
export function whenParamsOf(selection: ForecastSelection): WhenParams {
  if (selection.kind === 'moment') return { moment: selection.at, day: null, part: null };
  if (selection.kind === 'day') return { moment: null, day: localDateKey(selection.cell.from), part: null };
  if (selection.kind === 'window') return { moment: null, day: selection.date, part: selection.part };
  return { moment: null, day: null, part: null };
}

/** `t=2026-10-03T08:00` / `day=2026-10-06`; `v=` only for a mode other than the default; empty for "now". */
export function mapContextQuery(mode: VehicleMode, selection: ForecastSelection): string {
  const params = new URLSearchParams();
  if (mode !== DEFAULT_VEHICLE_MODE) params.set('v', mode);
  setWhenParams(params, whenParamsOf(selection));
  return params.toString().replace(/%3A/g, ':');
}

/** Appends query parts (each already `k=v[&k=v]`, empty ones skipped) to a path. */
export function withQuery(path: string, ...parts: readonly (string | undefined)[]): string {
  const q = parts.filter((p): p is string => typeof p === 'string' && p !== '').join('&');
  if (!q) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${q}`;
}

/** What a page links to on the map; the place kinds are contract codes (woonplaats = place, gemeente = area). */
export type MapTarget = { kind: 'road'; slug: string } | { kind: 'woonplaats' | 'gemeente'; slug: string };

/**
 * A link from a page to the map: its state after `#` (`/#id=x&t=today`), which the map moves into
 * the query string on load (url-state.ts `adoptHashState`). To a crawler every such link is `/`,
 * so the pages never hand search engines thousands of `/?id=` and `/?c=` URLs robots.txt blocks.
 * Empty parts are skipped; without any part the link is plain `/`.
 */
export function mapHashHref(...parts: readonly (string | undefined)[]): string {
  const q = parts.filter((p): p is string => typeof p === 'string' && p !== '').join('&');
  return q ? `/#${q}` : '/';
}

/** The map parameter that opens road mode, place mode or area mode. */
function targetParam(target: MapTarget): string {
  if (target.kind === 'road') return MAP_PARAMS.road;
  return target.kind === 'woonplaats' ? MAP_PARAMS.place : MAP_PARAMS.area;
}

/**
 * "On the big map": road mode for a road, place mode for a place or an area (`place=` / `area=`,
 * read by the map's place mode). `extra` keeps the camera of the pre-rendered link (`c=…&z=…`)
 * so the map opens on the place even where place mode cannot resolve the slug.
 */
export function entityMapHref(target: MapTarget, context: string, extra = ''): string {
  return mapHashHref(`${targetParam(target)}=${encodeURIComponent(target.slug)}`, extra, context);
}

/** `c=…&z=…` of a pre-rendered map link (`/#c=-1.5,52.4&z=12`, or the query form `/?c=…`); empty when it has none. */
export function cameraParams(href: string | null | undefined): string {
  if (!href) return '';
  const i = href.search(/[?#]/);
  if (i < 0) return '';
  const params = new URLSearchParams(href.slice(i + 1));
  const out: string[] = [];
  for (const key of ['c', 'z']) {
    const v = params.get(key);
    if (v) out.push(`${key}=${v}`);
  }
  return out.join('&');
}

/** The part of the map's URL state a road-page link carries. */
export type MapQuestion = Pick<UrlState, 'mode' | 'time' | 'moment' | 'day' | 'part'>;

/** The strip days a map time window stands for on a page: today and tomorrow only. */
function isStripDayWindow(time: UrlState['time']): time is 'today' | 'tomorrow' {
  return time === 'today' || time === 'tomorrow';
}

/**
 * Map road mode → /road/<slug>/ with the same moment or day: `?t=` for an exact moment, `?day=`
 * (+ `&part=`) for a picked date, and `today` / `tomorrow`, which the road page opens as that
 * strip day. Other windows (tonight, this weekend) have no single strip day and are left out
 * rather than approximated.
 */
export function roadPageHref(road: string, q: MapQuestion): string {
  const parts: string[] = [];
  if (q.mode !== DEFAULT_VEHICLE_MODE) parts.push(`v=${q.mode}`);
  if (q.moment !== null && Number.isFinite(q.moment)) parts.push(`t=${formatLocalDateTime(q.moment)}`);
  else if (q.day) parts.push(q.part ? `${MAP_PARAMS.day}=${q.day}&${MAP_PARAMS.part}=${q.part}` : `${MAP_PARAMS.day}=${q.day}`);
  else if (isStripDayWindow(q.time)) parts.push(`t=${q.time}`);
  return withQuery(roadPath(roadSlug(road)), parts.join('&'));
}

/**
 * The day an entity page opens on: `?day=` (+ `&part=`), or the strip day of the map's
 * `?t=today` / `?t=tomorrow`; null for "now" and an exact moment (the block reads `moment` itself).
 */
export function dayFromUrl(url: Pick<UrlState, 'time' | 'moment' | 'day' | 'part'>, now: number): { date: string; part: UrlState['part'] } | null {
  if (url.moment !== null) return null;
  if (url.day) return { date: url.day, part: url.part };
  if (!isStripDayWindow(url.time)) return null;
  return { date: localDateKey(startOfDay(now, url.time === 'tomorrow' ? 1 : 0)), part: null };
}
