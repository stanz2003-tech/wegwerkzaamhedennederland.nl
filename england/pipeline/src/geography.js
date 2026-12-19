/**
 * Where an item lies: area (county or unitary authority), region, place.
 *
 * - Street Manager permits name their highway authority by SWA code; `static/areas.json` maps
 *   that code to the area (`bin/build-areas.js` derived the mapping from where each authority's
 *   permits lie).
 * - National Highways and TfL items have coordinates only: the area is the one whose outline
 *   contains the point. The outlines are the ONS "ultra generalised" boundaries, good to about
 *   500 metres, so a point just outside every outline takes the nearest area.
 * - A place is the gazetteer's town name within an area; `static/places.json` holds the ones the
 *   site has pages for, with slugs that never change.
 */

import { placeLabel } from './text.js';

/** @typedef {import('./street-manager.js').Area} Area */
/** @typedef {{ name: string, slug?: string }} Place */
/** @typedef {Area & { swa: string[], bbox: [number, number, number, number], polys: number[][][] }} AreaEntry */
/** @typedef {{ code: string, name: string, slug: string }} RegionEntry */
/** @typedef {{ key: string, name: string, slug: string, area: string, lon: number, lat: number, n: number }} PlaceEntry */

/** A point this far (degrees of latitude, about 3 km) outside an outline still belongs to it. */
const NEAR_DEG = 0.03;
/** Town names in the gazetteer that are not a place to make a page for. */
const NOT_A_PLACE = new Set(['LONDON', 'GREATER LONDON', 'UNKNOWN', 'N/A', 'NA', 'NONE', 'NOT APPLICABLE']);

/**
 * Registry key of a town name: upper case, single spaces, without full stops or apostrophes
 * ("ST. HELENS" and "ST HELENS" are the same town, and so are "KING'S LYNN" and "KINGS LYNN").
 * @param {string} town
 */
export function placeKey(town) {
  return town.replace(/\./g, ' ').replace(/['’]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/**
 * @param {{ areas: AreaEntry[], regions: RegionEntry[] }} areasFile
 * @param {{ places: PlaceEntry[] }} placesFile
 */
export function createGeography(areasFile, placesFile) {
  /** @type {Map<string, Area>} */
  const bySwa = new Map();
  /** @type {{ area: Area, bbox: [number, number, number, number], polys: number[][][] }[]} */
  const shapes = [];
  for (const entry of areasFile.areas) {
    const area = Object.freeze({ code: entry.code, name: entry.name, slug: entry.slug, region: entry.region, regionCode: entry.regionCode });
    for (const code of entry.swa) bySwa.set(code, area);
    shapes.push({ area, bbox: entry.bbox, polys: entry.polys });
  }
  /** @type {Map<string, Place>} */
  const places = new Map();
  for (const p of placesFile.places) places.set(`${p.area}|${p.key}`, Object.freeze({ name: p.name, slug: p.slug }));

  return {
    areas: areasFile.areas.map(({ code, name, slug, region, regionCode }) => ({ code, name, slug, region, regionCode })),
    regions: areasFile.regions,

    /** @param {string} swaCode @returns {Area | undefined} */
    areaOfSwa: (swaCode) => bySwa.get(swaCode),

    /** @param {[number, number]} lonLat @returns {Area | undefined} */
    areaAt(lonLat) {
      if (!Array.isArray(lonLat) || !Number.isFinite(lonLat[0]) || !Number.isFinite(lonLat[1])) return undefined;
      const [lon, lat] = lonLat;
      for (const shape of shapes) {
        if (inBox(lon, lat, shape.bbox, 0) && shape.polys.some((rings) => inPolygon(lon, lat, rings))) return shape.area;
      }
      // Degrees of longitude are shorter than degrees of latitude: stretch them to compare.
      const lonScale = Math.cos((lat * Math.PI) / 180);
      let best;
      let bestDistance = NEAR_DEG;
      for (const shape of shapes) {
        if (!inBox(lon, lat, shape.bbox, NEAR_DEG / lonScale)) continue;
        const d = distanceToOutline(lon, lat, shape.polys, lonScale);
        if (d < bestDistance) {
          best = shape.area;
          bestDistance = d;
        }
      }
      return best;
    },

    /**
     * @param {string | undefined} town
     * @param {Area | undefined} area
     * @returns {Place | undefined}
     */
    placeOf(town, area) {
      if (!town) return undefined;
      const key = placeKey(town);
      if (key === '' || NOT_A_PLACE.has(key)) return undefined;
      return (area ? places.get(`${area.slug}|${key}`) : undefined) ?? { name: placeLabel(town) };
    },
  };
}

/** @param {number} lon @param {number} lat @param {[number, number, number, number]} bbox @param {number} margin */
function inBox(lon, lat, [west, south, east, north], margin) {
  return lon >= west - margin && lon <= east + margin && lat >= south - margin && lat <= north + margin;
}

/**
 * Even-odd rule over all rings, so a point in a hole is outside.
 * @param {number} lon @param {number} lat
 * @param {number[][]} rings  each ring a flat list lon, lat, lon, lat, …
 */
function inPolygon(lon, lat, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i];
      const yi = ring[i + 1];
      const xj = ring[j];
      const yj = ring[j + 1];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Shortest distance from the point to any edge, in degrees of latitude.
 * @param {number} lon @param {number} lat @param {number[][][]} polys @param {number} lonScale
 */
function distanceToOutline(lon, lat, polys, lonScale) {
  let best = Infinity;
  for (const rings of polys) {
    for (const ring of rings) {
      for (let i = 2; i < ring.length; i += 2) {
        const ax = (ring[i - 2] - lon) * lonScale;
        const ay = ring[i - 1] - lat;
        const bx = (ring[i] - lon) * lonScale;
        const by = ring[i + 1] - lat;
        const dx = bx - ax;
        const dy = by - ay;
        const lengthSquared = dx * dx + dy * dy;
        const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < best) best = d;
      }
    }
  }
  return best;
}
