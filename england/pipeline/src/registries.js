/**
 * Building blocks for the static registries (`bin/build-areas.js`, `bin/build-places.js`):
 * `static/areas.json` (153 counties and unitary authorities with their region, outline and
 * highway authority codes) and `static/places.json` (towns and villages with a page).
 *
 * Both registries are append-only where URLs are concerned: a slug that has been published
 * never changes, because Google and other people's links point at it.
 */

import { slugify } from './slug.js';
import { placeLabel } from './text.js';

/** Share of an authority's works that must lie in one area before the authority is mapped to it. */
const AUTHORITY_MIN_SHARE = 0.6;
/** Fewer works than this say nothing about where an authority is. */
const AUTHORITY_MIN_WORKS = 20;
const DECIMALS = 1e4;

/** Area names the ONS writes differently from everyday use. */
const AREA_NAMES = new Map([['Kingston upon Hull, City of', 'Hull']]);

/**
 * @param {string} onsName  CTYUA name, e.g. "Bristol, City of"
 * @returns {string}
 */
export function areaName(onsName) {
  const known = AREA_NAMES.get(onsName);
  if (known) return known;
  return onsName
    .replace(/, (City|County) of$/, '')
    .replace(/\bSt\. /g, 'St ')
    .trim();
}

/**
 * GeoJSON Polygon or MultiPolygon → polygons → rings → flat `lon, lat, lon, lat, …`, rounded to
 * four decimals (about 10 metres; the source outlines are generalised to 500).
 * @param {{ type?: string, coordinates?: unknown } | null | undefined} geometry
 * @returns {number[][][]}
 */
export function flatPolys(geometry) {
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return [];
  const polygons = /** @type {number[][][][]} */ (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);
  return polygons.map((rings) => rings.map((ring) => ring.flatMap(([lon, lat]) => [round4(lon), round4(lat)])));
}

/**
 * @param {number[][][]} polys
 * @returns {[number, number, number, number]}  west, south, east, north
 */
export function bboxOf(polys) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const rings of polys) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        if (ring[i] < west) west = ring[i];
        if (ring[i] > east) east = ring[i];
        if (ring[i + 1] < south) south = ring[i + 1];
        if (ring[i + 1] > north) north = ring[i + 1];
      }
    }
  }
  return [west, south, east, north];
}

/**
 * @typedef {{ name: string, total: number, byArea: Map<string, number> }} AuthorityVotes
 */

/**
 * Highway authority (SWA code) → area, decided by where its works lie. National Highways and
 * Transport for London work across many areas and stay unmapped: their items get their area from
 * their coordinates.
 * @param {Map<string, AuthorityVotes>} votes
 */
export function mapAuthorities(votes) {
  /** @type {{ swa: string, area: string, name: string, share: number, total: number }[]} */
  const mapped = [];
  /** @type {{ swa: string, name: string, total: number, reason: 'few' | 'spread', top?: string, share?: number }[]} */
  const unmapped = [];
  for (const [swa, vote] of votes) {
    if (vote.total < AUTHORITY_MIN_WORKS) {
      unmapped.push({ swa, name: vote.name, total: vote.total, reason: 'few' });
      continue;
    }
    let top = '';
    let topCount = 0;
    for (const [area, count] of vote.byArea) {
      if (count > topCount) {
        top = area;
        topCount = count;
      }
    }
    const share = Math.round((topCount / vote.total) * 1000) / 1000;
    if (share >= AUTHORITY_MIN_SHARE) mapped.push({ swa, area: top, name: vote.name, share, total: vote.total });
    else unmapped.push({ swa, name: vote.name, total: vote.total, reason: 'spread', top, share });
  }
  const bySwa = (/** @type {{ swa: string }} */ a, /** @type {{ swa: string }} */ b) => Number(a.swa) - Number(b.swa);
  return { mapped: mapped.sort(bySwa), unmapped: unmapped.sort(bySwa) };
}

/**
 * @typedef {{ key: string, name: string, slug: string, area: string, lon: number, lat: number, n: number, same?: true }} PlaceEntry
 * @typedef {{ key: string, raw: string, area: string, n: number, lon: number, lat: number }} CountedPlace
 */

/**
 * Merge freshly counted towns into the existing registry.
 * - A registered place keeps its name and slug; only its count and position are refreshed.
 * - A new place needs at least `minCount` works. Its slug is its name; when that is taken, the
 *   name with the area behind it ("ashford-surrey"). Larger places choose first.
 * @param {PlaceEntry[]} existing
 * @param {CountedPlace[]} counted
 * @param {{ slug: string, name: string }[]} areas
 * @param {{ minCount: number }} options
 * @returns {{ places: PlaceEntry[], added: number }}
 */
export function mergePlaces(existing, counted, areas, { minCount }) {
  const areaSlugs = new Set(areas.map((a) => a.slug));
  /** @type {Map<string, PlaceEntry>} */
  const byId = new Map(existing.map((p) => [`${p.area}|${p.key}`, { ...p }]));
  const usedSlugs = new Set(existing.map((p) => p.slug));

  let added = 0;
  const bySize = [...counted].sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1));
  for (const c of bySize) {
    const id = `${c.area}|${c.key}`;
    const known = byId.get(id);
    if (known) {
      byId.set(id, { ...known, lon: c.lon, lat: c.lat, n: c.n });
      continue;
    }
    if (c.n < minCount || !areaSlugs.has(c.area)) continue;
    const name = placeLabel(c.raw);
    const plain = slugify(name);
    if (plain.length < 2) continue;
    const slug = usedSlugs.has(plain) ? `${plain}-${c.area}` : plain;
    if (usedSlugs.has(slug)) continue;
    usedSlugs.add(slug);
    byId.set(id, { key: c.key, name, slug, area: c.area, lon: c.lon, lat: c.lat, n: c.n, ...(plain === c.area ? { same: /** @type {true} */ (true) } : {}) });
    added++;
  }
  const places = [...byId.values()].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return { places, added };
}

/** @typedef {{ road: string, slug: string, type: 'M' | 'A' | 'B' }} RoadEntry */

const ROAD = /^([MAB])(\d{1,4})(\(M\))?$/;
const ROAD_TYPE_ORDER = { M: 0, A: 1, B: 2 };

/**
 * Add roads to the road registry (`static/roads.json`). Append-only: a road keeps its page when it
 * no longer appears in the sources. Motorways first, then A and B roads, each by number.
 * @param {RoadEntry[]} existing
 * @param {string[]} names  road numbers as the sources give them after reading: "M25", "A1(M)"
 * @returns {{ roads: RoadEntry[], added: number }}
 */
export function mergeRoads(existing, names) {
  /** @type {Map<string, RoadEntry>} */
  const byRoad = new Map(existing.map((entry) => [entry.road, entry]));
  let added = 0;
  for (const name of names) {
    const match = ROAD.exec(name);
    if (!match || byRoad.has(name)) continue;
    const type = /** @type {'M' | 'A' | 'B'} */ (match[1] === 'M' || match[3] ? 'M' : match[1]);
    byRoad.set(name, { road: name, slug: slugify(name), type });
    added++;
  }
  const roads = [...byRoad.values()].sort(byRoadOrder);
  return { roads, added };
}

/** @param {RoadEntry} a @param {RoadEntry} b */
function byRoadOrder(a, b) {
  const [, letterA, numberA, suffixA] = ROAD.exec(a.road) ?? [];
  const [, letterB, numberB, suffixB] = ROAD.exec(b.road) ?? [];
  const typeOrder = (/** @type {string} */ letter) => ROAD_TYPE_ORDER[/** @type {'M' | 'A' | 'B'} */ (letter)] ?? 3;
  return typeOrder(letterA) - typeOrder(letterB) || Number(numberA) - Number(numberB) || (suffixA ? 1 : 0) - (suffixB ? 1 : 0);
}

/** @param {number} value */
function round4(value) {
  return Math.round(value * DECIMALS) / DECIMALS;
}
