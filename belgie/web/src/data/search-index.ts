/**
 * Search: local matching over index rows (road, title, gemeente, deelgemeente), the site's own
 * list of gemeenten and deelgemeenten (data/place-match.ts) and the Flemish Geolocation API for
 * streets and addresses (data/geolocation.ts). The matching and ordering are pure; only
 * `suggestPlaces` and `locatePlace` ask something, through sources a test can replace.
 */
import { loadEntityPages } from './entity-pages';
import { normalizeRoad, normalizeText } from './filter';
import { geoLocate } from './geolocation';
import type { IndexItem } from './index';
import type { PlaceHit, PlaceLocation } from './place-hit';
import { guessPlaces, matchPlaces, placeEntries, placeKey, type PlaceEntry, type PlaceLists } from './place-match';
import { parseRoadNumber } from './road-type';
import type { Category, RoadType } from './types';

export type { PlaceHit, PlaceLocation } from './place-hit';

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

export type SearchHit = LocalHit | PlaceHit;

/** Normalises "e 40" / "E040" → "E40" for road matching; null when not a road number. */
export function normalizeRoadQuery(q: string): string | null {
  return parseRoadNumber(q);
}

/** Scores an index item against the query; higher is better, 0 = no match. */
export function scoreItem(it: IndexItem, query: string): number {
  const q = normalizeText(query);
  if (!q) return 0;
  const nTitle = normalizeText(it.title);
  const nRoad = it.road ? normalizeRoad(it.road).toLowerCase() : '';
  const nGemeente = it.gemeente ? normalizeText(it.gemeente) : '';
  const nPlaats = it.woonplaats ? normalizeText(it.woonplaats) : '';
  const roadQ = normalizeRoadQuery(q);

  let score = 0;
  if (roadQ && nRoad === roadQ.toLowerCase()) score += 100;
  else if (nRoad && nRoad === q) score += 100;
  else if (nRoad && nRoad.startsWith(q)) score += 40;

  if (nPlaats === q || nGemeente === q) score += 60;
  else if (nPlaats.startsWith(q) || nGemeente.startsWith(q)) score += 35;
  else if (nPlaats.includes(q) || nGemeente.includes(q)) score += 15;

  if (nTitle.startsWith(q)) score += 30;
  else if (nTitle.includes(q)) score += 20;

  // Multi-word queries: every term must appear somewhere.
  const terms = q.split(/\s+/).filter(Boolean);
  if (terms.length > 1) {
    const hay = `${nRoad} ${nTitle} ${nGemeente} ${nPlaats}`;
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
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'nl'));
  return hits.slice(0, limit);
}

/* ------------------------------ places and streets ------------------------------ */

/**
 * What a suggest call is for: the search box asks places and streets separately (see search.ts),
 * "towns" is the typo check, "stops" a start or destination of the route planner.
 */
export type PlaceTypes = 'places' | 'streets' | 'towns' | 'stops';

/** Where places come from; the tests replace both. */
export interface PlaceSources {
  /** The gemeenten and deelgemeenten of the site's manifest; empty when it could not be loaded. */
  entries(): Promise<readonly PlaceEntry[]>;
  /** The Geolocation API: gemeenten, streets and addresses, each with its position. */
  locate(query: string, signal?: AbortSignal): Promise<PlaceHit[]>;
}

const entriesOf = new WeakMap<PlaceLists, readonly PlaceEntry[]>();

async function manifestEntries(): Promise<readonly PlaceEntry[]> {
  const pages = await loadEntityPages();
  if (!pages) return [];
  let entries = entriesOf.get(pages);
  if (!entries) {
    entries = placeEntries(pages);
    entriesOf.set(pages, entries);
  }
  return entries;
}

let lastLocate: { key: string; promise: Promise<PlaceHit[]> } | null = null;

/**
 * One request per text: the search box asks for places and for streets at the same moment, and
 * both answers come out of the same five results.
 */
function locateOnce(query: string, signal?: AbortSignal): Promise<PlaceHit[]> {
  const key = normalizeText(query);
  if (lastLocate?.key === key) return lastLocate.promise;
  const entry = { key, promise: geoLocate(query, signal) };
  lastLocate = entry;
  entry.promise.catch(() => {
    if (lastLocate === entry) lastLocate = null;
  });
  return entry.promise;
}

export const DEFAULT_PLACE_SOURCES: PlaceSources = { entries: manifestEntries, locate: locateOnce };

/**
 * Our own places first, then what the API adds. A gemeente both know is one row: ours, with the
 * API's position and outline when our list has none.
 */
export function mergePlaces(local: readonly PlaceHit[], remote: readonly PlaceHit[]): PlaceHit[] {
  const remoteGemeente = new Map(remote.filter((h) => h.type === 'gemeente').map((h) => [placeKey(h.label), h]));
  const known = new Set<string>();
  const merged = local.map((h): PlaceHit => {
    if (h.type !== 'gemeente') return h;
    const key = placeKey(h.label);
    known.add(key);
    const loc = remoteGemeente.get(key)?.loc;
    return loc && (!h.loc || h.loc.bbox === null) ? { ...h, loc: { ...loc, name: h.name } } : h;
  });
  return [...merged, ...remote.filter((h) => h.type !== 'gemeente' || !known.has(placeKey(h.label)))];
}

/**
 * Places, streets or addresses for a text. `fuzzy` asks for the names a typing error most
 * likely means ("Mechlen" → Mechelen), from our own list only: the API matches letter by letter.
 * A failing API costs the streets and addresses, never our own places.
 */
export async function suggestPlaces(
  query: string,
  signal?: AbortSignal,
  rows = 6,
  types: PlaceTypes = 'places',
  fuzzy = false,
  sources: PlaceSources = DEFAULT_PLACE_SOURCES,
): Promise<PlaceHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (types === 'streets') return (await sources.locate(q, signal)).filter((h) => h.type === 'weg').slice(0, rows);
  const entries = await sources.entries();
  if (fuzzy) return guessPlaces(entries, q, rows);
  const local = matchPlaces(entries, q, rows);
  let remote: PlaceHit[] = [];
  try {
    remote = await sources.locate(q, signal);
  } catch (err) {
    // Without a place of our own there is nothing to show: the caller hears that the lookup failed.
    if (local.length === 0) throw err;
  }
  return mergePlaces(local, types === 'stops' ? remote : remote.filter((h) => h.type === 'gemeente')).slice(0, rows);
}

/**
 * Where a hit is. A street, an address and an API gemeente know it already; a place from our
 * own list without a position asks the API for its gemeente (a deelgemeente has no outline of
 * its own there, so the map frames the gemeente it lies in). Null when nothing is found.
 */
export async function locatePlace(hit: PlaceHit, signal?: AbortSignal, sources: PlaceSources = DEFAULT_PLACE_SOURCES): Promise<PlaceLocation | null> {
  if (hit.loc) return hit.loc;
  if (hit.type !== 'gemeente' && hit.type !== 'woonplaats') return null;
  const gemeente = hit.gemeente ?? hit.label;
  const found = (await sources.locate(gemeente, signal)).find((h) => h.type === 'gemeente' && placeKey(h.label) === placeKey(gemeente));
  return found?.loc ? { ...found.loc, name: hit.name, type: hit.type } : null;
}

/* ------------------------------ aliases and typos ------------------------------ */

/**
 * Names people type for a Flemish city that neither our list nor the API knows: the French or
 * English name. Applied before the query is used; keys are compared after normalizeText.
 */
export const ALIASES: Readonly<Record<string, string>> = {
  ghent: 'Gent',
  gand: 'Gent',
  antwerp: 'Antwerpen',
  anvers: 'Antwerpen',
  bruges: 'Brugge',
  louvain: 'Leuven',
  malines: 'Mechelen',
  courtrai: 'Kortrijk',
  ostend: 'Oostende',
  ostende: 'Oostende',
  ypres: 'Ieper',
  alost: 'Aalst',
  brussels: 'Brussel',
  bruxelles: 'Brussel',
};

/** The Dutch name for an alias ("Ghent" → "Gent"); the query itself otherwise. */
export function applyAlias(query: string): string {
  const key = normalizeText(query).replace(/\s+/g, ' ');
  return ALIASES[key] ?? query;
}

/** The typo guesses for "Bedoelde je …?": the closest one first and flagged `didYouMean`. */
export function didYouMeanHits(fuzzy: readonly PlaceHit[]): PlaceHit[] {
  const [best, ...rest] = fuzzy;
  return best ? [{ ...best, didYouMean: true }, ...rest] : [];
}

/* ------------------------------ suggestion order ------------------------------ */

/** "N60" from a street name such as "N60, Oudenaarde" or "Ring R4"; null when none. */
export function roadFromName(name: string): string | null {
  const m = /(?:^|[\s,(])([EARN]\s?\d{1,3})(?=$|[\s,)])/i.exec(name);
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
  /** Gemeenten and deelgemeenten. */
  places: readonly PlaceHit[];
  local: readonly LocalHit[];
  /** Streets of the Geolocation API. */
  streets: readonly PlaceHit[];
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
/** A gemeente before the deelgemeente that carries its name: "Gent" is the city first. */
const PLACE_RANK: Record<string, number> = { gemeente: 0, woonplaats: 1 };

export function noResultText(query: string): string {
  return `Geen weg of plaats gevonden voor “${query}”. Probeer een wegnummer (E40, N60) of de naam van een gemeente.`;
}

/**
 * The dropdown, in the order people mean (zoek-4, zoek-5, zoek-8):
 *   (a) the road option when the query is a road number (preselected);
 *   (b) places whose name starts with the query, the gemeente first, preselected on an exact name;
 *   (c) "Meldingen": up to three items; places that only contain the query come after them;
 *   (d) "Straten": streets, without the ones that lead to the road option already shown and one
 *       per road number;
 *   (e) "Filter de lijst op …" last.
 * With no hit at all: the typo guesses ("Bedoelde je Mechelen?" preselected), or a note that
 * explains what to type — and then no "Filter de lijst", which could only lead to an empty list.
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
  const seenRoads = new Set<string>(input.road ? [input.road] : []);
  const streets = input.streets.filter((s) => {
    const r = roadFromName(s.name);
    if (!r) return true;
    if (seenRoads.has(r)) return false;
    seenRoads.add(r);
    return true;
  });
  const found = input.road !== null || input.places.length + local.length + streets.length > 0;

  if (input.road) active = add({ kind: 'road', road: input.road });

  const ranked = [...input.places].sort((a, b) => (PLACE_RANK[a.type] ?? 9) - (PLACE_RANK[b.type] ?? 9));
  const leading = ranked.filter((p) => normalizeText(p.label).startsWith(q));
  const other = input.places.filter((p) => !leading.includes(p));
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
    rows.push({ kind: 'heading', label: 'Meldingen' });
    for (const hit of local) add(hit);
  }
  if (other.length > 0) {
    rows.push({ kind: 'heading', label: 'Plaatsen' });
    for (const p of other) add(p);
  }
  if (streets.length > 0) {
    rows.push({ kind: 'heading', label: 'Straten' });
    for (const s of streets) add(s);
  }
  add({ kind: 'query', query: input.query });
  return { options, rows, active };
}

/** Sensible zoom for a place type when it has no outline. */
export function zoomForPlaceType(type: string): number {
  switch (type) {
    case 'gemeente':
      return 11;
    case 'woonplaats':
      return 12.5;
    case 'weg':
      return 14;
    case 'adres':
      return 16;
    default:
      return 12;
  }
}
