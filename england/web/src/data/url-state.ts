/**
 * URL state: `?cat=werk,afsluiting&t=7d&z=9.2&c=-0.128,51.507&id=<id>&q=<search>`, plus one
 * subject: `road=m25` (the road page slug, `a1-m` for the A1(M)), or `place=shrewsbury` /
 * `area=kent`, or a route `from=-2.75430,52.70817,Shrewsbury&to=0.87109,51.14844,Ashford`
 * (lon,lat,name; the name may hold commas). A route wins over road and place. The parameter names
 * are routes.ts `MAP_PARAMS`; the Dutch site's names (weg, plaats, gemeente, van, naar, dag,
 * deel) and any other unknown parameter or value are ignored.
 *
 * `t` carries either a time window (time.ts `TimeWindowId`: now, today, tomorrow, tonight,
 * weekend, 7d, 30d) or an exact moment as a `datetime-local` value in Europe/London
 * (`t=2026-09-20T14:00`). `day` (+ optional `part`) asks about a whole calendar day or a part of
 * it as a window (`?day=2026-10-06&part=morning`): a date without a time gets the heaviest
 * verdict of that day, not the verdict of one guessed hour. `t` with a moment wins over `day`.
 * `v` is the vehicle mode the verdicts are computed for (default `car`, then not written; the
 * England site has no vehicle switch, so only an old or hand-made link carries it).
 * Parsing/serialising are pure; reading/writing the address bar are thin wrappers.
 */
import { parseRoadNumber, roadFromSlug, roadSlug } from './road-number';
import { MAP_PARAMS } from './routes';
import type { Stop } from './routing';
import type { Category } from './types';
import { CATEGORIES } from './types';
import { DEFAULT_TIME_WINDOW, isDateKey, isDayPart, isTimeWindowId, zonedParts, zonedToMs, type DayPart, type TimeWindowId } from './time';
import { DEFAULT_VEHICLE_MODE, isVehicleMode, type VehicleMode } from './verdict';

export interface UrlState {
  /** Selected categories; `null` = all (nothing written to the URL). */
  cats: Category[] | null;
  time: TimeWindowId;
  /** Exact moment (epoch ms) chosen with the date picker; overrides `time` when set. */
  moment: number | null;
  /** A calendar day (`YYYY-MM-DD`, Europe/London) asked about as a window; null without `?day=`. */
  day: string | null;
  /** Narrows `day` to a day part; null = the whole day. */
  part: DayPart | null;
  zoom: number | null;
  center: [number, number] | null;
  id: string | null;
  query: string;
  mode: VehicleMode;
  /** Road mode (`?road=m25`): only that road's items, with the answer card on top. The road number ("A1(M)"). */
  road: string | null;
  /**
   * Place mode (`?place=shrewsbury` / `?area=kent`): only that place's items, with the answer
   * card on top. Never together with `road`. Parsing only knows the slug; the name comes from the
   * entity-page manifest (data/entity-pages.ts), so `name` is '' until then.
   */
  place: PlaceRef | null;
  /** Route mode (`?from=…&to=…`): only the items on the route, with the route card on top. */
  route: RouteStops | null;
}

export interface RouteStops {
  from: Stop;
  to: Stop;
}

/** A place (`woonplaats`, a /roadworks/ page) or an area (`gemeente`, an /area/ page): contract codes. */
export interface PlaceRef {
  kind: 'woonplaats' | 'gemeente';
  slug: string;
  name: string;
  /** The area of a place, when known: it tells two places with one name apart (Ashford). */
  gemeente?: string | null;
}

export const DEFAULT_URL_STATE: UrlState = {
  cats: null,
  time: DEFAULT_TIME_WINDOW,
  moment: null,
  day: null,
  part: null,
  zoom: null,
  center: null,
  id: null,
  query: '',
  mode: DEFAULT_VEHICLE_MODE,
  road: null,
  place: null,
  route: null,
};

/** "m25" / "a1-m" (a road page slug) or "M25" / "A1(M)" → the road number; null otherwise. */
export function normalizeRoadParam(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return roadFromSlug(raw) ?? parseRoadNumber(raw);
}

/** Slugs as gen-pages writes them (types.ts `slugify`): lower-case ASCII words joined by "-". */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** `?place=` / `?area=` → a place reference without a name yet (the manifest supplies it). */
export function parsePlaceParam(params: URLSearchParams): PlaceRef | null {
  const place = params.get(MAP_PARAMS.place)?.trim().toLowerCase() ?? '';
  if (place && place.length <= 80 && SLUG_RE.test(place)) return { kind: 'woonplaats', slug: place, name: '' };
  const area = params.get(MAP_PARAMS.area)?.trim().toLowerCase() ?? '';
  if (area && area.length <= 80 && SLUG_RE.test(area)) return { kind: 'gemeente', slug: area, name: '' };
  return null;
}

/**
 * Loose bounds around England (lon -6.4 to 1.8, lat 49.9 to 55.8, with a margin): a route stop
 * outside them is a typo or a forged link.
 */
const STOP_BOUNDS = { west: -6.5, east: 1.9, south: 49.8, north: 55.9 } as const;
const MAX_STOP_NAME = 80;
/**
 * What a place or address name can hold. The name comes from a link anyone can craft and is shown
 * in the card's question, so anything else (":", "@", digits-only phone numbers stay possible but
 * short) is dropped: escaping stops scripts, this keeps a forged link from writing a message.
 */
const STOP_NAME_DROP = /[^\p{L}\p{M}\d .,'()/&-]/gu;

/** Whether a point lies in or near England. */
export function inStopBounds(lon: number, lat: number): boolean {
  return lon >= STOP_BOUNDS.west && lon <= STOP_BOUNDS.east && lat >= STOP_BOUNDS.south && lat <= STOP_BOUNDS.north;
}

/** `-2.75430,52.70817,Shrewsbury` → a stop; null when malformed or outside England. */
export function parseStopParam(raw: string | null | undefined): Stop | null {
  if (!raw) return null;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:,(.*))?$/.exec(raw);
  if (!m) return null;
  const lon = Number(m[1]);
  const lat = Number(m[2]);
  if (!inStopBounds(lon, lat)) return null;
  const name = (m[3] ?? '').replace(STOP_NAME_DROP, '').replace(/\s+/g, ' ').trim().slice(0, MAX_STOP_NAME);
  return { lon, lat, name: name || `${lat.toFixed(4)}, ${lon.toFixed(4)}` };
}

export function formatStopParam(stop: Stop): string {
  return `${stop.lon.toFixed(5)},${stop.lat.toFixed(5)},${stop.name}`;
}

function parseRouteParams(params: URLSearchParams): RouteStops | null {
  const from = parseStopParam(params.get(MAP_PARAMS.from));
  const to = parseStopParam(params.get(MAP_PARAMS.to));
  return from && to ? { from, to } : null;
}

const CATEGORY_SET = new Set<string>(CATEGORIES);
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function parseCats(raw: string | null): Category[] | null {
  if (raw === null || raw.trim() === '') return null;
  const cats = raw
    .split(',')
    .map((c) => c.trim())
    .filter((c): c is Category => CATEGORY_SET.has(c));
  if (cats.length === 0 || cats.length === CATEGORIES.length) return null;
  return Array.from(new Set(cats));
}

function parseNumber(raw: string | null, min: number, max: number): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

/** `2026-09-20T14:00` (Europe/London wall clock) → epoch ms; null when malformed. */
export function parseLocalDateTime(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = LOCAL_DATETIME.exec(raw.trim());
  if (!m) return null;
  const [year, month, day, hour, minute] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  if ([year, month, day, hour, minute].some((n) => n === undefined || Number.isNaN(n))) return null;
  if ((month ?? 0) < 1 || (month ?? 0) > 12 || (day ?? 0) < 1 || (day ?? 0) > 31 || (hour ?? 0) > 23 || (minute ?? 0) > 59) return null;
  const ms = zonedToMs(year ?? 0, month ?? 1, day ?? 1, hour ?? 0, minute ?? 0);
  return Number.isFinite(ms) ? ms : null;
}

/** Epoch ms → `2026-09-20T14:00` in Europe/London (the value of a `datetime-local` input). */
export function formatLocalDateTime(ms: number): string {
  const p = zonedParts(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`;
}

export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const zoom = parseNumber(params.get('z'), 0, 22);
  let center: [number, number] | null = null;
  const c = params.get('c');
  if (c) {
    const [lonRaw, latRaw] = c.split(',');
    const lon = parseNumber(lonRaw ?? null, -180, 180);
    const lat = parseNumber(latRaw ?? null, -90, 90);
    if (lon !== null && lat !== null) center = [lon, lat];
  }
  const t = params.get('t');
  const id = params.get('id');
  const v = params.get('v');
  const road = normalizeRoadParam(params.get(MAP_PARAMS.road));
  const moment = parseLocalDateTime(t);
  const dayParam = params.get(MAP_PARAMS.day);
  const day = moment === null && isDateKey(dayParam) ? dayParam : null;
  const partParam = params.get(MAP_PARAMS.part);
  const route = parseRouteParams(params);
  return {
    cats: parseCats(params.get('cat')),
    time: t && isTimeWindowId(t) ? t : DEFAULT_TIME_WINDOW,
    moment,
    day,
    part: day !== null && isDayPart(partParam) ? partParam : null,
    zoom,
    center,
    id: id && id.length <= 200 ? id : null,
    // A route is the subject: a text filter next to it would empty the list.
    query: route ? '' : (params.get('q') ?? '').slice(0, 100),
    mode: isVehicleMode(v) ? v : DEFAULT_VEHICLE_MODE,
    // One subject: a route, else a road, else a place.
    road: route ? null : road,
    place: route || road ? null : parsePlaceParam(params),
    route,
  };
}

/** Serialises to a query string without the leading "?" (empty when everything is default). */
export function serializeUrlState(state: UrlState): string {
  const params = new URLSearchParams();
  if (state.cats && state.cats.length > 0 && state.cats.length < CATEGORIES.length) {
    params.set('cat', [...state.cats].sort((a, b) => CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b)).join(','));
  }
  setWhenParams(params, state);
  if (state.zoom !== null && Number.isFinite(state.zoom)) params.set('z', state.zoom.toFixed(1));
  if (state.center) params.set('c', `${state.center[0].toFixed(3)},${state.center[1].toFixed(3)}`);
  if (state.id) params.set('id', state.id);
  if (state.query) params.set('q', state.query);
  if (state.mode !== DEFAULT_VEHICLE_MODE) params.set('v', state.mode);
  if (state.route) {
    params.set(MAP_PARAMS.from, formatStopParam(state.route.from));
    params.set(MAP_PARAMS.to, formatStopParam(state.route.to));
  } else if (state.road) params.set(MAP_PARAMS.road, roadSlug(state.road));
  else if (state.place) params.set(state.place.kind === 'gemeente' ? MAP_PARAMS.area : MAP_PARAMS.place, state.place.slug);
  // Keep commas and colons readable in the address bar.
  return params.toString().replace(/%2C/g, ',').replace(/%3A/g, ':');
}

/** The part of the state that says WHEN: a moment, a day (+ part) or a time window. */
export type WhenParams = Pick<UrlState, 'moment' | 'day' | 'part'> & { time?: TimeWindowId };

/**
 * Writes `t` / `day` / `part` into `params` and removes the ones that do not apply. Shared by the
 * map URL, the entity pages (`syncPageUrl`) and the links from a page to the map, so all of them
 * write a chosen day the same way.
 */
export function setWhenParams(params: URLSearchParams, s: WhenParams): void {
  params.delete('t');
  params.delete(MAP_PARAMS.day);
  params.delete(MAP_PARAMS.part);
  if (s.moment !== null && Number.isFinite(s.moment)) params.set('t', formatLocalDateTime(s.moment));
  else if (s.day !== null) {
    params.set(MAP_PARAMS.day, s.day);
    if (s.part) params.set(MAP_PARAMS.part, s.part);
  } else if (s.time !== undefined && s.time !== DEFAULT_TIME_WINDOW) params.set('t', s.time);
}

export function readUrlState(): UrlState {
  if (typeof window === 'undefined') return DEFAULT_URL_STATE;
  return parseUrlState(window.location.search);
}

/**
 * The map state keys the road, place and list pages put after `#` instead of `?` when they link to
 * the map (`/#id=…`, `/#c=…&z=…`, `/#road=m25`). A crawler ignores the fragment, so those links
 * are all `/` to Google: robots.txt keeps `/?id=`, `/?c=` and `/?b=` off limits (crawl budget),
 * and on the Dutch site every such link on a page made Google list another "indexed, though
 * blocked by robots.txt" URL (Search Console, 2026-11-09).
 */
const HASH_STATE_KEYS = new Set<string>(['id', 'c', 'z', 'v', 't', 'cat', 'q', ...Object.values(MAP_PARAMS)]);

/**
 * The query string a page link put in the hash (`#id=x&road=m25` → `id=x&road=m25`), or null when
 * the URL already has a query or the hash is not map state (`#how-it-works`, an anchor).
 */
export function hashToSearch(hash: string, search: string): string | null {
  if (search !== '' && search !== '?') return null;
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw === '' || !raw.includes('=')) return null;
  const keys = [...new URLSearchParams(raw).keys()];
  return keys.some((k) => HASH_STATE_KEYS.has(k)) ? raw : null;
}

/**
 * Before the map reads its state: moves map state from the hash into the query string, so the
 * rest of the app (and a link the reader copies) sees the usual `/?id=…`. Replaces the history
 * entry; the back button still returns to the page the link was on.
 */
export function adoptHashState(): void {
  if (typeof window === 'undefined') return;
  const qs = hashToSearch(window.location.hash, window.location.search);
  if (qs === null) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${qs}`);
}

let pending: ReturnType<typeof setTimeout> | null = null;
let pendingState: UrlState | null = null;
/** Entries this page view pushed; after a reload or a deep link it is 0. */
let pushes = 0;

/**
 * Marks the history entries this app pushed, so "Back" knows the previous entry is ours. The
 * property name is the Dutch site's; it is never shown, and the UI writes it in several places.
 */
export interface HistoryMarker {
  wegwerk: true;
  /** The entry was pushed by opening an item (main.ts `selectItem`). */
  detail?: boolean;
}

export function isHistoryMarker(v: unknown): v is HistoryMarker {
  return !!v && typeof v === 'object' && (v as { wegwerk?: unknown }).wegwerk === true;
}

export interface WriteUrlOptions {
  delayMs?: number;
  /**
   * A new history entry instead of replacing the current one, written at once: entering a road
   * or place, opening an item. The phone's back gesture then undoes that step instead of
   * leaving the site (mobiel-5). Camera, mode and time stay on the debounced replace.
   */
  push?: boolean;
  /** Stored as the entry's `history.state` with a push (default `{ wegwerk: true }`). */
  marker?: HistoryMarker;
}

function urlFor(state: UrlState): string {
  const qs = serializeUrlState(state);
  return `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
}

function currentUrl(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

/** Replaces the current entry and keeps its marker: a camera move must not unmark a pushed entry. */
function replaceNow(state: UrlState): void {
  const next = urlFor(state);
  if (next !== currentUrl()) window.history.replaceState(window.history.state, '', next);
}

/**
 * Writes the state to the address bar. By default with history.replaceState, debounced so map
 * moves do not spam the history; `{ push: true }` adds an entry at once. A pending replace is
 * written first, so the entry we leave keeps its last camera. Returns whether an entry was
 * pushed (not when the address would stay the same). A plain number is read as `delayMs`.
 */
export function writeUrlState(state: UrlState, opts: number | WriteUrlOptions = {}): boolean {
  if (typeof window === 'undefined') return false;
  const o: WriteUrlOptions = typeof opts === 'number' ? { delayMs: opts } : opts;
  if (pending) clearTimeout(pending);
  pending = null;
  if (o.push) {
    if (pendingState) replaceNow(pendingState);
    pendingState = null;
    const next = urlFor(state);
    if (next === currentUrl()) return false;
    window.history.pushState(o.marker ?? { wegwerk: true }, '', next);
    pushes += 1;
    return true;
  }
  pendingState = state;
  pending = setTimeout(() => {
    pending = null;
    const s = pendingState;
    pendingState = null;
    if (s) replaceNow(s);
  }, o.delayMs ?? 300);
  return false;
}

/**
 * Whether "Back" in the detail may step back in the history: only when this page view pushed
 * the entry of the open item. Its previous entry is then this site's list; after a reload or a
 * deep link "Back" must close the detail in place instead, never leave the site.
 */
export function detailStepBackAllowed(): boolean {
  if (typeof window === 'undefined' || pushes === 0) return false;
  const st: unknown = window.history.state;
  return isHistoryMarker(st) && st.detail === true;
}

/** Absolute deep link for one item (used by "Share"). */
export function itemDeepLink(id: string, origin = typeof window === 'undefined' ? '' : window.location.origin): string {
  return `${origin}/?id=${encodeURIComponent(id)}`;
}

