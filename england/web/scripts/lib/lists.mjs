/**
 * The registries the pages are built from: england/pipeline/static/{roads,places,areas}.json
 * (docs/spec.md §4, §7). Slugs in them are permanent: search engines and other sites link to them.
 *
 * A missing or unreadable registry falls back to a small sample, so a checkout without the
 * pipeline (and the tests) still builds; the build summary says so.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const REGISTRY_FILES = Object.freeze({ roads: 'roads.json', places: 'places.json', areas: 'areas.json' });

/**
 * A place earns its own page when its registry counts show steady work there: at least this many
 * works with traffic management (`t`), or this many permits in all (`n`). The counts come from the
 * registry build, not from today's data, so a page does not appear and vanish with every deploy.
 * On 1 Dec 2026 this gave 3,0xx of the 6,629 places that are not an area of their own; the others
 * are covered by their area page (and still have a map search hit).
 */
export const PLACE_MIN_WORKS = 2;
export const PLACE_MIN_PERMITS = 50;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SAMPLE = Object.freeze({
  regions: [
    { code: 'E12000006', name: 'East of England', slug: 'east-of-england' },
    { code: 'E12000007', name: 'London', slug: 'london' },
    { code: 'E12000008', name: 'South East', slug: 'south-east' },
  ],
  areas: [
    { code: 'E10000016', name: 'Kent', slug: 'kent', region: 'South East', regionCode: 'E12000008', bbox: [-0.137, 50.91, 1.45, 51.48] },
    { code: 'E10000020', name: 'Norfolk', slug: 'norfolk', region: 'East of England', regionCode: 'E12000006', bbox: [0.15, 52.35, 1.75, 52.99] },
    { code: 'E09000033', name: 'Westminster', slug: 'westminster', region: 'London', regionCode: 'E12000007', bbox: [-0.216, 51.484, -0.111, 51.54] },
  ],
  places: [
    { name: 'Ashford', slug: 'ashford-kent', area: 'kent', lon: 0.86939, lat: 51.14887, n: 165, t: 15 },
    { name: 'Maidstone', slug: 'maidstone', area: 'kent', lon: 0.52186, lat: 51.27264, n: 420, t: 31 },
    { name: "King's Lynn", slug: 'kings-lynn', area: 'norfolk', lon: 0.40925, lat: 52.75469, n: 161, t: 16 },
    { name: 'Ab Kettleby', slug: 'ab-kettleby', area: 'norfolk', lon: 0.5, lat: 52.7, n: 12, t: 1 },
    { name: 'Westminster', slug: 'westminster', area: 'westminster', lon: -0.1357, lat: 51.4975, n: 900, t: 80, same: true },
  ],
  roads: [
    { road: 'M25', slug: 'm25', type: 'M' },
    { road: 'M20', slug: 'm20', type: 'M' },
    { road: 'A2', slug: 'a2', type: 'A' },
    { road: 'A47', slug: 'a47', type: 'A' },
  ],
});

/** A copy of the sample registries, for tests and a checkout without the pipeline. */
export function sampleRegistries() {
  return structuredClone({ ...SAMPLE, sample: true });
}

function readJson(path, warn) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    warn(`[gen-pages] ${path} could not be read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

const validRoad = (r) => r && nonEmpty(r.road) && SLUG.test(r.slug ?? '') && (r.type === 'M' || r.type === 'A' || r.type === 'B');
const validRegion = (r) => r && nonEmpty(r.name) && SLUG.test(r.slug ?? '') && nonEmpty(r.code);
const validArea = (a) => a && nonEmpty(a.name) && SLUG.test(a.slug ?? '') && nonEmpty(a.regionCode);
const validPlace = (p) => p && nonEmpty(p.name) && SLUG.test(p.slug ?? '') && nonEmpty(p.area) && isNum(p.lon) && isNum(p.lat);

/** Only what the pages use: the area polygons stay out of memory. */
function slimArea(a) {
  return { code: a.code, name: a.name, slug: a.slug, region: a.region ?? null, regionCode: a.regionCode, bbox: Array.isArray(a.bbox) ? a.bbox : null };
}

function slimPlace(p) {
  return { name: p.name, slug: p.slug, area: p.area, lon: p.lon, lat: p.lat, n: isNum(p.n) ? p.n : 0, t: isNum(p.t) ? p.t : 0, ...(p.same === true ? { same: true } : {}) };
}

/**
 * Reads the three registries from `staticDir` (england/pipeline/static). Any file missing or
 * empty: the whole sample, so pages never mix a real and a sample registry.
 * @returns {{ roads: object[], places: object[], areas: object[], regions: object[], sample: boolean }}
 */
export function loadRegistries({ staticDir, warn = console.warn }) {
  const roadsJson = readJson(join(staticDir, REGISTRY_FILES.roads), warn);
  const placesJson = readJson(join(staticDir, REGISTRY_FILES.places), warn);
  const areasJson = readJson(join(staticDir, REGISTRY_FILES.areas), warn);
  const roads = (roadsJson?.roads ?? []).filter(validRoad).map((r) => ({ road: r.road, slug: r.slug, type: r.type }));
  const areas = (areasJson?.areas ?? []).filter(validArea).map(slimArea);
  const regions = (areasJson?.regions ?? []).filter(validRegion).map((r) => ({ code: r.code, name: r.name, slug: r.slug }));
  const places = (placesJson?.places ?? []).filter(validPlace).map(slimPlace);
  if (roads.length === 0 || areas.length === 0 || regions.length === 0 || places.length === 0) {
    warn(`[gen-pages] registries in ${staticDir} missing or empty: building from the sample`);
    return sampleRegistries();
  }
  return { roads, places, areas, regions, sample: false };
}

/** True when a place gets its own page (see PLACE_MIN_WORKS). An area's namesake never does. */
export function earnsPlacePage(place) {
  if (!place || place.same === true) return false;
  return (place.t ?? 0) >= PLACE_MIN_WORKS || (place.n ?? 0) >= PLACE_MIN_PERMITS;
}

/** Great-circle distance in km. */
export function distanceKm(lon1, lat1, lon2, lat2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/** The number of a road for sorting: "A1(M)" → 1, "M25" → 25. */
export function roadNumber(road) {
  const m = /(\d+)/.exec(String(road ?? ''));
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

/** Motorways first, then by number; "A1" before "A1(M)". */
export function compareRoads(a, b) {
  const ta = a.type === 'M' ? 0 : a.type === 'A' ? 1 : 2;
  const tb = b.type === 'M' ? 0 : b.type === 'A' ? 1 : 2;
  return ta - tb || roadNumber(a.road) - roadNumber(b.road) || a.road.localeCompare(b.road, 'en-GB');
}

/** The `n` items of `candidates` (with lon/lat) nearest to `item`, nearest first. */
export function nearestByCentroid(item, candidates, n) {
  return candidates
    .filter((c) => c !== item && isNum(c.lon) && isNum(c.lat))
    .map((c) => ({ c, d: distanceKm(item.lon, item.lat, c.lon, c.lat) }))
    .sort((x, y) => x.d - y.d)
    .slice(0, n)
    .map((x) => x.c);
}
