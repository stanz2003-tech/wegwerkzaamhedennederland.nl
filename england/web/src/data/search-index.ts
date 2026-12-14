/**
 * Search: local matching over index rows (road, title, area, place) and over the page registry
 * (places and areas from /entity-pages.json), then postcodes.io for towns, villages and
 * postcodes (https://postcodes.io; free, no key, Open Government Licence data).
 *
 * The local parts are pure. The postcodes.io part sends nothing but the typed query (or its first
 * letters, for a typo): no cookies, no referrer, no other parameter that says anything about the
 * reader. Every answer is checked for the expected shape before it is used.
 */
import { normalizeText } from './filter';
import type { IndexItem } from './index';
import { parseRoadNumber } from './road-number';
import { REGIONS, type Category, type RoadType } from './types';

export interface LocalHit {
  kind: 'item';
  id: string;
  title: string;
  road: string | null;
  roadType: RoadType | null;
  gemeente: string | null;
  woonplaats: string | null;
  cat: Category;
  active: boolean;
  lon: number;
  lat: number;
  score: number;
  /** The whole row: the suggestion shows its verdict and when, exactly as the list row does. */
  item: IndexItem;
}

/**
 * A place, an area or a postcode. `type` is the kind of page it can open:
 *   - 'woonplaats': a town, village or suburb (contract code, as items carry it);
 *   - 'gemeente': an area (county, unitary authority, metropolitan district, London borough);
 *   - 'postcode': a postcode; it only frames the map.
 */
export interface PlaceHit {
  kind: 'place';
  /** 'place:<OS code>', 'postcode:<postcode>', 'area:<slug>' or 'town:<slug>' (registry). */
  id: string;
  /** The line as shown: "Ashford, Kent", "SY1 1HH". */
  name: string;
  type: string;
  /** The place's own name ("Ashford"), the area's name ("Kent") or the postcode. */
  label: string;
  /** The area the place lies in, written as the area registry writes it ("Westminster", "Hull"). */
  gemeente: string | null;
  /** The region name as in types.ts REGIONS ("East of England"). */
  region: string | null;
  /** The settlement type from Ordnance Survey, lower-case ("town", "village"); null otherwise. */
  placeType: string | null;
  /** The page slug when the hit comes from the page registry. */
  slug?: string;
  /** WGS84, when the answer carried it (a postcode needs `lookupPlace` first). */
  lon: number | null;
  lat: number | null;
  /** The best guess for a typo: shown as "Did you mean Shrewsbury?". */
  didYouMean?: boolean;
}

export type SearchHit = LocalHit | PlaceHit;

/** "M25", "a1 (m)", "B1234" → the canonical road number; null when the query is not one. */
export function normalizeRoadQuery(q: string): string | null {
  return parseRoadNumber(q);
}

/** A road as compared in search: the canonical number, or the lower-cased text. */
function roadKey(road: string): string {
  return (parseRoadNumber(road) ?? road.trim()).toLowerCase();
}

/** Scores an index item against the query; higher is better, 0 = no match. */
export function scoreItem(it: IndexItem, query: string): number {
  const q = normalizeText(query);
  if (!q) return 0;
  const nTitle = normalizeText(it.title);
  const nRoad = it.road ? roadKey(it.road) : '';
  const nArea = it.gemeente ? normalizeText(it.gemeente) : '';
  const nPlace = it.woonplaats ? normalizeText(it.woonplaats) : '';
  const roadQ = normalizeRoadQuery(q);

  let score = 0;
  if (roadQ && nRoad === roadQ.toLowerCase()) score += 100;
  else if (nRoad && nRoad === q) score += 100;
  else if (nRoad && nRoad.startsWith(q)) score += 40;

  if (nPlace === q || nArea === q) score += 60;
  else if (nPlace.startsWith(q) || nArea.startsWith(q)) score += 35;
  else if (nPlace.includes(q) || nArea.includes(q)) score += 15;

  if (nTitle.startsWith(q)) score += 30;
  else if (nTitle.includes(q)) score += 20;

  // Multi-word queries: every term must appear somewhere.
  const terms = q.split(/\s+/).filter(Boolean);
  if (terms.length > 1) {
    const hay = `${nRoad} ${nTitle} ${nArea} ${nPlace}`;
    if (!terms.every((t) => hay.includes(t))) return 0;
    score += 10;
  }
  if (score > 0 && it.active) score += 5;
  return score;
}

export function searchLocal(items: readonly IndexItem[], query: string, limit = 6): LocalHit[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const hits: LocalHit[] = [];
  for (const it of items) {
    const score = scoreItem(it, q);
    if (score <= 0) continue;
    hits.push({
      kind: 'item',
      id: it.id,
      title: it.title,
      road: it.road,
      roadType: it.roadType,
      gemeente: it.gemeente,
      woonplaats: it.woonplaats,
      cat: it.cat,
      active: it.active,
      lon: it.lon,
      lat: it.lat,
      score,
      item: it,
    });
  }
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'en-GB'));
  return hits.slice(0, limit);
}

/* ------------------------------- page registry ------------------------------- */

/** What the registry search needs of a place or area page (data/entity-pages.ts). */
export interface RegistryEntry {
  slug: string;
  name: string;
  /** The area of a place; the region of an area. */
  parent: string | null;
}

/** How well a name matches: exact, at the start, at a word, anywhere (longer queries only). */
function nameScore(name: string, q: string): number {
  const n = normalizeText(name);
  if (n === q) return 100;
  if (n.startsWith(q)) return 60;
  if (n.includes(` ${q}`)) return 40;
  if (q.length >= 4 && n.includes(q)) return 20;
  return 0;
}

/**
 * Places or areas of the page registry whose name matches the query, best first. These hits open
 * a page; they carry no coordinates (the page and the map frame the items themselves).
 */
export function searchRegistry(entries: readonly RegistryEntry[], query: string, kind: 'woonplaats' | 'gemeente', limit = 4): PlaceHit[] {
  const q = normalizeText(query);
  if (q.length < 2) return [];
  const scored: { e: RegistryEntry; score: number }[] = [];
  for (const e of entries) {
    const score = nameScore(e.name, q);
    if (score > 0) scored.push({ e, score });
  }
  const line = (e: RegistryEntry): string => (e.parent ? `${e.name}, ${e.parent}` : e.name);
  scored.sort((a, b) => b.score - a.score || line(a.e).localeCompare(line(b.e), 'en-GB'));
  return scored.slice(0, limit).map(({ e }) => ({
    kind: 'place',
    id: `${kind === 'gemeente' ? 'area' : 'town'}:${e.slug}`,
    name: e.parent ? `${e.name}, ${e.parent}` : e.name,
    type: kind,
    label: e.name,
    gemeente: kind === 'gemeente' ? e.name : e.parent,
    region: kind === 'gemeente' ? e.parent : null,
    placeType: null,
    slug: e.slug,
    lon: null,
    lat: null,
  }));
}

/* --------------------------------- postcodes.io --------------------------------- */

export const POSTCODES_IO = 'https://api.postcodes.io';
/** A suggestion that takes longer than this is not worth waiting for. */
export const SEARCH_TIMEOUT_MS = 8000;
/** postcodes.io answers at most this many places per query. */
const PLACES_LIMIT = 10;
/** The typo retry asks for every place that starts with the first letters of the query. */
const FUZZY_PREFIX = 4;
const FUZZY_LIMIT = 100;

/**
 * What a suggest call is for: `places` (the search box), `postcodes` (the search box, when the
 * query looks like one), `towns` (the typo retry of place mode) and `stops` (a start or
 * destination of the route planner: a postcode or a place).
 */
export type PlaceTypes = 'places' | 'postcodes' | 'towns' | 'stops';

/** A full or partial UK postcode: "SY1", "SY1 1", "SY1 1HH", "sw1a1aa". */
const POSTCODE_START = /^[a-z]{1,2}\d[a-z\d]?(?:\s*\d[a-z]{0,2})?$/i;

/** Whether the query reads as (the start of) a postcode and not as a road number ("M25", "B1"). */
export function looksLikePostcode(query: string): boolean {
  const q = query.trim();
  if (!POSTCODE_START.test(q)) return false;
  return !(parseRoadNumber(q) !== null && !/\s/.test(q));
}

/** "sy11hh" / "SY1  1hh" → "SY1 1HH"; partial postcodes are only upper-cased and single-spaced. */
export function formatPostcode(raw: string): string {
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(compact)) return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

const OS_TYPE_RANK: Record<string, number> = { city: 0, town: 1, village: 2, 'suburban area': 3, hamlet: 4, 'other settlement': 5 };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
/** A coordinate in range, rounded to 5 decimals (about 1 m, as the data files write them). */
const coord = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 1e5) / 1e5 : null);

/** Names postcodes.io writes differently from the area registry (england/pipeline/static/areas.json). */
const AREA_NAMES: Readonly<Record<string, string>> = {
  'kingston upon hull': 'Hull',
  durham: 'County Durham',
};

/**
 * An area name as the registry writes it: "City of Westminster" → "Westminster", "Bristol, City
 * of" → "Bristol", "City of Kingston upon Hull" → "Hull". "City of London" is a name in its own
 * right and stays.
 */
export function registryAreaName(raw: string | null): string | null {
  if (!raw) return null;
  let name = raw.trim().replace(/,\s*(City|County) of$/i, '');
  if (!/^City of London$/i.test(name)) name = name.replace(/^City of\s+/i, '');
  return AREA_NAMES[normalizeText(name)] ?? name;
}

const REGION_BY_KEY: ReadonlyMap<string, string> = new Map([
  ...Object.values(REGIONS).map((name): [string, string] => [normalizeText(name), name]),
  // postcodes.io writes the ONS region "East of England" as "Eastern" for places.
  ['eastern', REGIONS.E12000006 ?? 'East of England'],
]);

/** A region name as types.ts REGIONS writes it; null outside England. */
export function registryRegionName(raw: string | null): string | null {
  return raw ? (REGION_BY_KEY.get(normalizeText(raw)) ?? null) : null;
}

/**
 * The area of a place result: the county or unitary authority, except where that is a
 * metropolitan county or Greater London, which have no page: then the district or borough.
 */
function placeArea(r: Record<string, unknown>): string | null {
  const county = text(r.county_unitary);
  const countyType = text(r.county_unitary_type);
  const district = text(r.district_borough);
  if (county && (countyType === 'County' || countyType === 'UnitaryAuthority')) return registryAreaName(county);
  return registryAreaName(district ?? county);
}

/** One result of `/places` as a PlaceHit; null when it lacks a name or a position. Exported for the tests. */
export function placeHitFromPlace(r: unknown): PlaceHit | null {
  if (!isRecord(r)) return null;
  const code = text(r.code);
  const name = text(r.name_1);
  const lon = coord(r.longitude, -180, 180);
  const lat = coord(r.latitude, -90, 90);
  if (!code || !name || lon === null || lat === null) return null;
  const area = placeArea(r);
  return {
    kind: 'place',
    id: `place:${code}`,
    name: area && normalizeText(area) !== normalizeText(name) ? `${name}, ${area}` : name,
    type: 'woonplaats',
    label: name,
    gemeente: area,
    region: registryRegionName(text(r.region)),
    placeType: text(r.local_type)?.toLowerCase() ?? null,
    lon,
    lat,
  };
}

/** A postcode from `/autocomplete` as a PlaceHit, without a position yet. */
function postcodeHit(postcode: string): PlaceHit {
  return { kind: 'place', id: `postcode:${postcode}`, name: postcode, type: 'postcode', label: postcode, gemeente: null, region: null, placeType: null, lon: null, lat: null };
}

/** The `result` array of a postcodes.io answer `{ status: 200, result: [...] | null }`; null for any other shape. */
function resultList(json: unknown): unknown[] | null {
  if (!isRecord(json) || json.status !== 200) return null;
  if (json.result === null) return [];
  return Array.isArray(json.result) ? json.result : null;
}

/** The places of a `/places` answer, in England only (the site covers England). */
export function parsePlacesResponse(json: unknown): PlaceHit[] {
  const list = resultList(json);
  if (list === null) throw new Error('postcodes.io places: unexpected answer');
  return list
    .filter((r) => isRecord(r) && r.country === 'England')
    .map(placeHitFromPlace)
    .filter((h): h is PlaceHit => h !== null);
}

/**
 * The postcodes of an `/autocomplete` answer that really start with what was typed: the service
 * ignores the space, so "SY1 1" also returns "SY11 1AA". Postcodes in another form are dropped.
 */
export function parseAutocompleteResponse(json: unknown, query: string): PlaceHit[] {
  const list = resultList(json);
  if (list === null) throw new Error('postcodes.io autocomplete: unexpected answer');
  const typed = formatPostcode(query);
  const spaced = /\s/.test(typed);
  const want = spaced ? typed : typed.replace(/\s+/g, '');
  return list
    .filter((p): p is string => typeof p === 'string' && /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/.test(p))
    .filter((p) => (spaced ? p : p.replace(' ', '')).startsWith(want))
    .map(postcodeHit);
}

/** Calls postcodes.io: only the query in the URL, no cookies, no referrer, a timeout on top of the caller's signal. */
async function getJson(url: string, signal?: AbortSignal): Promise<{ status: number; json: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS);
  const onAbort = (): void => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await globalThis.fetch(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    const json: unknown = await res.json().catch(() => null);
    // An unknown postcode is a 404 with a JSON body: an answer, not a failure.
    if (!res.ok && res.status !== 404) throw new Error(`postcodes.io ${res.status}`);
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Places found by the last suggest calls, so a pick does not ask the service again. */
const seenPlaces = new Map<string, PlaceHit>();
const MAX_SEEN = 200;

function remember(hits: readonly PlaceHit[]): void {
  for (const h of hits) {
    if (h.lon === null || h.lat === null) continue;
    if (seenPlaces.size >= MAX_SEEN) seenPlaces.delete(seenPlaces.keys().next().value ?? '');
    seenPlaces.set(h.id, h);
  }
}

/** Ranks settlements: a city before a town before a village; the service's order otherwise. */
function bySize(hits: readonly PlaceHit[]): PlaceHit[] {
  return hits
    .map((h, i) => ({ h, i }))
    .sort((a, b) => (OS_TYPE_RANK[a.h.placeType ?? ''] ?? 9) - (OS_TYPE_RANK[b.h.placeType ?? ''] ?? 9) || a.i - b.i)
    .map((x) => x.h);
}

/** Edit distance (Levenshtein) between two short strings. */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

/** The places whose name is a small typo away from the query ("Shrewsbry" → Shrewsbury), closest first. */
export function typoMatches(hits: readonly PlaceHit[], query: string): PlaceHit[] {
  const q = normalizeText(query);
  const max = q.length <= 5 ? 1 : 2;
  return bySize(hits)
    .map((h) => ({ h, d: editDistance(normalizeText(h.label), q) }))
    .filter((x) => x.d <= max)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.h);
}

async function suggestPostcodes(q: string, rows: number, signal?: AbortSignal): Promise<PlaceHit[]> {
  if (!looksLikePostcode(q)) return [];
  const typed = formatPostcode(q);
  const { json } = await getJson(`${POSTCODES_IO}/postcodes/${encodeURIComponent(typed)}/autocomplete`, signal);
  return parseAutocompleteResponse(json, typed).slice(0, rows);
}

async function suggestSettlements(q: string, rows: number, fuzzy: boolean, signal?: AbortSignal): Promise<PlaceHit[]> {
  // A road number or a postcode is no place name: do not send it.
  if (/\d/.test(q)) return [];
  const ask = fuzzy ? normalizeText(q).slice(0, FUZZY_PREFIX) : q;
  if (ask.length < (fuzzy ? 3 : 2)) return [];
  const limit = fuzzy ? FUZZY_LIMIT : PLACES_LIMIT;
  const { json } = await getJson(`${POSTCODES_IO}/places?q=${encodeURIComponent(ask)}&limit=${limit}`, signal);
  const hits = parsePlacesResponse(json);
  remember(hits);
  return (fuzzy ? typoMatches(hits, q) : bySize(hits)).slice(0, rows);
}

/**
 * Towns, villages and postcodes for the query. `fuzzy` is the typo retry, only asked when nothing
 * else was found: it asks for the places that start with the first letters and keeps those a
 * small typo away. Throws on a network failure or an answer of the wrong shape.
 */
export async function suggestPlaces(query: string, signal?: AbortSignal, rows = 6, types: PlaceTypes = 'places', fuzzy = false): Promise<PlaceHit[]> {
  const q = query.trim().slice(0, 100);
  if (q.length < 2) return [];
  if (types === 'postcodes') return suggestPostcodes(q, rows, signal);
  if (types === 'stops' && looksLikePostcode(q)) return suggestPostcodes(q, rows, signal);
  return suggestSettlements(q, rows, fuzzy, signal);
}

/* ------------------------------ aliases and typos ------------------------------ */

/**
 * Names people type that postcodes.io does not find first: applied before the query is sent.
 * Keys are compared after normalizeText. Checked against postcodes.io on 9 Dec 2026: "Hull"
 * ranks the village Hull Bridge first, "Brum" finds nothing.
 */
export const ALIASES: Readonly<Record<string, string>> = {
  hull: 'Kingston upon Hull',
  brum: 'Birmingham',
};

/** The official name for an alias ("Hull" → "Kingston upon Hull"); the query itself otherwise. */
export function applyAlias(query: string): string {
  return ALIASES[normalizeText(query)] ?? query;
}

/** The typo hits for "Did you mean …?": the closest first, flagged `didYouMean`. */
export function didYouMeanHits(fuzzy: readonly PlaceHit[]): PlaceHit[] {
  const [best, ...rest] = fuzzy;
  return best ? [{ ...best, didYouMean: true }, ...rest] : [];
}

/* ------------------------------ suggestion order ------------------------------ */

/** "M25" from a name such as "M25 J10" or "A1(M), Stevenage"; null when none. */
export function roadFromName(name: string): string | null {
  const m = /(?:^|[\s,(/])([MAB]\s?\d{1,4}(?:\s?\(M\))?)(?=$|[\s,)/])/i.exec(name);
  return m ? normalizeRoadQuery(m[1] ?? '') : null;
}

export type SearchOption = { kind: 'query'; query: string } | { kind: 'road'; road: string } | LocalHit | PlaceHit;

/** A line of the dropdown: a selectable option, or a heading / note that arrow keys skip. */
export type SearchRow = { kind: 'option'; index: number } | { kind: 'heading'; label: string } | { kind: 'note'; text: string };

export interface OrderInput {
  /** What was searched for (after `applyAlias`). */
  query: string;
  /** The road number the query is, when it is one. */
  road: string | null;
  /** Places and areas: from the page registry (`searchRegistry`) and from postcodes.io. */
  places: readonly PlaceHit[];
  local: readonly LocalHit[];
  /** Postcodes, when the query looks like one. */
  postcodes: readonly PlaceHit[];
  /** The typo retry, only asked when everything else came back empty. */
  fuzzy?: readonly PlaceHit[];
}

export interface OrderedOptions {
  options: SearchOption[];
  rows: SearchRow[];
  /** The preselected option (Enter picks it), -1 for none. */
  active: number;
}

export const MAX_LOCAL_OPTIONS = 3;
/** A place before an area before a postcode; among places a city before a town before a village. */
const PLACE_RANK: Record<string, number> = { woonplaats: 0, gemeente: 1, postcode: 2 };

export function noResultText(query: string): string {
  return `No road or place found for “${query}”. Try a road number (M25, A14) or a town, village or postcode.`;
}

/** One hit per place: a registry page and the postcodes.io place with the same name and area are one row. */
function distinctPlaces(places: readonly PlaceHit[]): PlaceHit[] {
  const out: PlaceHit[] = [];
  for (const p of places) {
    const key = `${p.type}|${normalizeText(p.label)}|${normalizeText(p.gemeente ?? '')}`;
    const twin = out.findIndex((o) => `${o.type}|${normalizeText(o.label)}|${normalizeText(o.gemeente ?? '')}` === key);
    if (twin === -1) out.push(p);
    // Keep the page slug and the coordinates together.
    else out[twin] = { ...(out[twin] as PlaceHit), slug: out[twin]?.slug ?? p.slug, lon: out[twin]?.lon ?? p.lon, lat: out[twin]?.lat ?? p.lat, placeType: out[twin]?.placeType ?? p.placeType };
  }
  return out;
}

/**
 * The dropdown, in the order people mean:
 *   (a) the road option when the query is a road number (preselected);
 *   (b) places and areas whose name starts with the query, the town first, preselected on an
 *       exact name;
 *   (c) "Roadworks and closures": up to three items; places that only contain the query come
 *       after them under "Places";
 *   (d) "Postcodes";
 *   (e) "Filter the list by …" last.
 * With no hit at all: the typo guesses ("Did you mean Shrewsbury?" preselected), or a note that
 * explains what to type — and then no filter row, which could only lead to an empty list.
 * Items that share a label stay apart here: their when-text tells them apart. Rows that would
 * read exactly the same are folded before this, in ui/search.ts `distinctRows`.
 */
export function orderOptions(input: OrderInput): OrderedOptions {
  const options: SearchOption[] = [];
  const rows: SearchRow[] = [];
  let active = -1;
  const add = (o: SearchOption): number => {
    options.push(o);
    rows.push({ kind: 'option', index: options.length - 1 });
    return options.length - 1;
  };
  const q = normalizeText(input.query);
  const local = input.local.slice(0, MAX_LOCAL_OPTIONS);
  const places = distinctPlaces(input.places);
  const found = input.road !== null || places.length + local.length + input.postcodes.length > 0;

  if (input.road) active = add({ kind: 'road', road: input.road });

  const rank = (p: PlaceHit): number => PLACE_RANK[p.type] ?? 9;
  const size = (p: PlaceHit): number => OS_TYPE_RANK[p.placeType ?? ''] ?? 9;
  const ranked = places
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || size(a.p) - size(b.p) || a.i - b.i)
    .map((x) => x.p);
  const leading = ranked.filter((p) => normalizeText(p.label).startsWith(q));
  const other = places.filter((p) => !leading.includes(p));
  for (const p of leading) {
    const i = add(p);
    if (active < 0 && normalizeText(p.label) === q) active = i;
  }

  if (!found) {
    const fuzzy = didYouMeanHits(input.fuzzy ?? []);
    if (fuzzy.length === 0) {
      rows.push({ kind: 'note', text: noResultText(input.query) });
      return { options, rows, active };
    }
    for (const p of fuzzy.slice(0, 4)) {
      const i = add(p);
      if (active < 0) active = i;
    }
    return { options, rows, active };
  }

  if (local.length > 0) {
    rows.push({ kind: 'heading', label: 'Roadworks and closures' });
    for (const hit of local) add(hit);
  }
  if (other.length > 0) {
    rows.push({ kind: 'heading', label: 'Places' });
    for (const p of other) add(p);
  }
  if (input.postcodes.length > 0) {
    rows.push({ kind: 'heading', label: 'Postcodes' });
    for (const p of input.postcodes) {
      const i = add(p);
      if (active < 0 && normalizeText(p.label) === q) active = i;
    }
  }
  add({ kind: 'query', query: input.query });
  return { options, rows, active };
}

/* --------------------------------- one place --------------------------------- */

export interface PlaceLocation {
  name: string;
  /** 'postcode', or the settlement type ('city', 'town', 'village' …) for `zoomForPlaceType`. */
  type: string;
  center: [number, number];
  /** postcodes.io gives no outline: always null (kept for the map's framing code). */
  bbox: [number, number, number, number] | null;
  /** The area, as the registry writes it. */
  gemeente: string | null;
}

function locationOfPlace(h: PlaceHit): PlaceLocation | null {
  if (h.lon === null || h.lat === null) return null;
  return { name: h.label, type: h.placeType ?? h.type, center: [h.lon, h.lat], bbox: null, gemeente: h.gemeente };
}

/** The answer of `/postcodes/{postcode}` as a location; null for an unknown (404) or odd answer. */
export function parsePostcodeResponse(json: unknown): PlaceLocation | null {
  if (!isRecord(json) || json.status !== 200 || !isRecord(json.result)) return null;
  const r = json.result;
  const postcode = text(r.postcode);
  const lon = coord(r.longitude, -180, 180);
  const lat = coord(r.latitude, -90, 90);
  if (!postcode || lon === null || lat === null) return null;
  return { name: postcode, type: 'postcode', center: [lon, lat], bbox: null, gemeente: registryAreaName(text(r.admin_county) ?? text(r.admin_district)) };
}

/**
 * Where a picked hit lies. A place found by `suggestPlaces` is answered from memory; a postcode
 * and an unknown place are asked from postcodes.io; anything else is null.
 */
export async function lookupPlace(id: string, signal?: AbortSignal): Promise<PlaceLocation | null> {
  const seen = seenPlaces.get(id);
  if (seen) return locationOfPlace(seen);
  if (id.startsWith('postcode:')) {
    const postcode = formatPostcode(id.slice('postcode:'.length));
    const { json } = await getJson(`${POSTCODES_IO}/postcodes/${encodeURIComponent(postcode)}`, signal);
    return parsePostcodeResponse(json);
  }
  if (id.startsWith('place:')) {
    const code = id.slice('place:'.length);
    if (!/^[a-z0-9]{1,40}$/i.test(code)) return null;
    const { json } = await getJson(`${POSTCODES_IO}/places/${encodeURIComponent(code)}`, signal);
    const hit = isRecord(json) && json.status === 200 ? placeHitFromPlace(json.result) : null;
    return hit ? locationOfPlace(hit) : null;
  }
  return null;
}

/** Sensible zoom for a place without an outline. */
export function zoomForPlaceType(type: string): number {
  switch (type) {
    case 'gemeente':
      return 10;
    case 'city':
      return 11;
    case 'town':
    case 'woonplaats':
      return 12.5;
    case 'village':
    case 'suburban area':
    case 'other settlement':
      return 14;
    case 'hamlet':
      return 14.5;
    case 'postcode':
      return 16;
    default:
      return 12;
  }
}
