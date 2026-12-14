/**
 * The entity-page manifest (`/entity-pages.json`, written by scripts/gen-pages.mjs from the same
 * lists the pages come from): which /road/, /roadworks/ (place) and /area/ pages exist. The map
 * uses it to resolve `?place=<slug>` back to a name and to link to a page only when that page
 * exists.
 *
 * Shape: `{ v: 1, roads: [slug], places: [{ slug, name, area }], areas: [{ slug, name, region? }] }`.
 * `area` of a place is the area's name ("Kent"), as items carry it in `gemeente`.
 *
 * It is a deploy artifact of the site, not of the data host, so it is fetched from the site
 * origin, never from `dataBase()`. When it cannot be loaded every lookup answers "no page": links
 * are then hidden, never broken.
 */
import { normalizeText } from './filter';

export const ENTITY_PAGES_URL = '/entity-pages.json';

/** A place page (/roadworks/<slug>/). `gemeente` is the name of its area (contract field name). */
export interface WoonplaatsPage {
  slug: string;
  name: string;
  gemeente: string | null;
}

/** An area page (/area/<slug>/): a county, unitary authority, metropolitan district or London borough. */
export interface GemeentePage {
  slug: string;
  name: string;
  /** The area's region name ("South East"), when the manifest has it. */
  region: string | null;
}

export interface EntityPages {
  hasRoadPage(slug: string): boolean;
  /**
   * The page of a place by name. Many names occur in more than one area (Ashford in Surrey, Kent
   * and Devon); those need the area (from the search hit or the item's own area) and stay
   * unresolved without it.
   */
  findWoonplaats(name: string, gemeente?: string | null): WoonplaatsPage | null;
  findGemeente(name: string): GemeentePage | null;
  /** True when more than one place carries this name ("Ashford"): matching then needs the area. */
  isAmbiguousWoonplaats(name: string): boolean;
  woonplaatsBySlug(slug: string): WoonplaatsPage | null;
  gemeenteBySlug(slug: string): GemeentePage | null;
  /** Every place page, in manifest order: what the search box matches typed names against. */
  allPlaces(): readonly WoonplaatsPage[];
  /** Every area page, in manifest order. */
  allAreas(): readonly GemeentePage[];
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

function placeOf(v: unknown): WoonplaatsPage | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isStr(o.slug) || !isStr(o.name)) return null;
  return { slug: o.slug, name: o.name, gemeente: isStr(o.area) ? o.area : null };
}

function areaOf(v: unknown): GemeentePage | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  return isStr(o.slug) && isStr(o.name) ? { slug: o.slug, name: o.name, region: isStr(o.region) ? o.region : null } : null;
}

function group<T>(list: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of list) {
    const k = key(t);
    const bucket = out.get(k);
    if (bucket) bucket.push(t);
    else out.set(k, [t]);
  }
  return out;
}

/** Validates the manifest and indexes it; null when it does not have the expected shape. */
export function entityPagesFrom(json: unknown): EntityPages | null {
  if (!json || typeof json !== 'object') return null;
  const o = json as Record<string, unknown>;
  if (o.v !== 1 || !Array.isArray(o.roads) || !Array.isArray(o.places) || !Array.isArray(o.areas)) return null;
  const roads = new Set(o.roads.filter(isStr));
  const places = o.places.map(placeOf).filter((w): w is WoonplaatsPage => w !== null);
  const areas = o.areas.map(areaOf).filter((g): g is GemeentePage => g !== null);
  const placesByName = group(places, (w) => normalizeText(w.name));
  const areaByName = new Map(areas.map((g) => [normalizeText(g.name), g]));
  const placeBySlug = new Map(places.map((w) => [w.slug, w]));
  const areaBySlug = new Map(areas.map((g) => [g.slug, g]));
  return {
    hasRoadPage: (slug) => roads.has(slug),
    findWoonplaats(name, gemeente) {
      const candidates = placesByName.get(normalizeText(name)) ?? [];
      if (candidates.length === 1) return candidates[0] ?? null;
      if (!gemeente) return null;
      const area = normalizeText(gemeente);
      const inArea = candidates.filter((w) => w.gemeente !== null && normalizeText(w.gemeente) === area);
      return inArea.length === 1 ? (inArea[0] ?? null) : null;
    },
    findGemeente: (name) => areaByName.get(normalizeText(name)) ?? null,
    isAmbiguousWoonplaats: (name) => (placesByName.get(normalizeText(name))?.length ?? 0) > 1,
    woonplaatsBySlug: (slug) => placeBySlug.get(slug) ?? null,
    gemeenteBySlug: (slug) => areaBySlug.get(slug) ?? null,
    allPlaces: () => places,
    allAreas: () => areas,
  };
}

let cached: Promise<EntityPages | null> | null = null;
let loaded: EntityPages | null = null;

/**
 * Loads the manifest once per page view. A failure resolves to null (and is retried on the next
 * call), so a missing file only hides the links.
 */
export function loadEntityPages(fetchImpl: typeof fetch = fetch): Promise<EntityPages | null> {
  if (cached) return cached;
  cached = fetchImpl(ENTITY_PAGES_URL, { credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) throw new Error(`${ENTITY_PAGES_URL} ${res.status}`);
      const pages = entityPagesFrom(await res.json());
      if (!pages) throw new Error(`${ENTITY_PAGES_URL} does not have the expected shape`);
      loaded = pages;
      return pages;
    })
    .catch((err: unknown) => {
      console.warn('[roadworks] page manifest not loaded:', err instanceof Error ? err.message : String(err));
      cached = null;
      return null;
    });
  return cached;
}

/** The manifest when it has already arrived (for synchronous renders such as the detail view). */
export function entityPagesNow(): EntityPages | null {
  return loaded;
}
