/**
 * The static registries (`static/plaatsen.json`, `gemeenten-geo.json`, `wegen.json`) and the
 * lookups built on them: which municipality a point lies in, and which place a postcode is.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocator } from './geo/polygon.js';

export const STATIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'static');
/**
 * A postcode shared by several places: the item gets the nearest one whose own coordinate is known,
 * when that is this close (the core of a village). Farther away nobody can tell without the
 * boundaries of the places, and no place is better than the wrong one: the title then names the
 * municipality.
 */
export const PLACE_MAX_DISTANCE_M = 800;
const M_PER_DEG = 111_320;

/**
 * @typedef {object} Gemeente
 * @property {string} code      NIS code
 * @property {string} naam
 * @property {string} slug
 * @property {string} prov      "Antwerpen"
 * @property {string} provCode  "BE-VAN"
 * @property {number} lon
 * @property {number} lat
 */

/**
 * @typedef {object} Woonplaats
 * @property {string} code            lowest postcode of the place
 * @property {string[]=} codes        every postcode, when there are several
 * @property {string} naam
 * @property {string} slug
 * @property {string} gemeente
 * @property {string} gemeenteCode
 * @property {string} prov
 * @property {string} provCode
 * @property {number} lon
 * @property {number} lat
 * @property {boolean=} approx        the coordinate is that of the municipality, not of the place
 */

/**
 * @typedef {object} RoadEntry
 * @property {string} road       as on the signs: "E40", "R1", "N60"
 * @property {string} slug
 * @property {string} type       E, A, R or N
 * @property {string[]=} aliases administrative numbers filed under this road: "A10"
 */

/**
 * @typedef {object} Registries
 * @property {Gemeente[]} gemeenten
 * @property {Woonplaats[]} woonplaatsen
 * @property {RoadEntry[]} wegen                                           empty when static/wegen.json is missing
 * @property {(lon: number, lat: number) => Gemeente | undefined} gemeenteOf
 * @property {(postcode: string | undefined, lon: number, lat: number) => Woonplaats | undefined} placeOf
 */

/** @param {string} path */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** @param {number} lon1 @param {number} lat1 @param {number} lon2 @param {number} lat2 */
function distanceM(lon1, lat1, lon2, lat2) {
  const kx = Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot((lon1 - lon2) * kx, lat1 - lat2) * M_PER_DEG;
}

/**
 * Postcode → the places that use it.
 * @param {Woonplaats[]} woonplaatsen
 * @returns {Map<string, Woonplaats[]>}
 */
function placesByPostcode(woonplaatsen) {
  /** @type {Map<string, Woonplaats[]>} */
  const byCode = new Map();
  for (const place of woonplaatsen) {
    for (const code of place.codes ?? [place.code]) {
      const list = byCode.get(code);
      if (list) list.push(place);
      else byCode.set(code, [place]);
    }
  }
  return byCode;
}

/**
 * The place of a postcode. One place: that one. Several (231 of the 529 Flemish postcodes): the
 * nearest place whose own coordinate is known, when it is within `PLACE_MAX_DISTANCE_M`.
 * @param {Map<string, Woonplaats[]>} byCode
 * @returns {Registries['placeOf']}
 */
function createPlaceOf(byCode) {
  return (postcode, lon, lat) => {
    const candidates = postcode ? byCode.get(postcode) : undefined;
    if (!candidates) return undefined;
    if (candidates.length === 1) return candidates[0];
    /** @type {Woonplaats | undefined} */
    let best;
    let bestDistance = PLACE_MAX_DISTANCE_M;
    for (const place of candidates) {
      if (place.approx) continue;
      const d = distanceM(lon, lat, place.lon, place.lat);
      if (d <= bestDistance) {
        best = place;
        bestDistance = d;
      }
    }
    return best;
  };
}

/**
 * @param {{ plaatsen: { gemeenten: Gemeente[], woonplaatsen: Woonplaats[] }, geo: { gemeenten: { code: string, polygons: number[][][][] }[] }, wegen?: { roads: RoadEntry[] } }} data
 * @returns {Registries}
 */
export function createRegistries({ plaatsen, geo, wegen }) {
  const byNis = new Map(plaatsen.gemeenten.map((g) => [g.code, g]));
  const features = [];
  for (const shape of geo.gemeenten) {
    const gemeente = byNis.get(shape.code);
    if (gemeente) features.push({ value: gemeente, polygons: shape.polygons });
  }
  return {
    gemeenten: plaatsen.gemeenten,
    woonplaatsen: plaatsen.woonplaatsen,
    wegen: wegen?.roads ?? [],
    gemeenteOf: createLocator(features),
    placeOf: createPlaceOf(placesByPostcode(plaatsen.woonplaatsen)),
  };
}

/**
 * The committed registries. `wegen.json` may be missing (it is built by `bin/build-wegen.js`):
 * the run then has no road pages.
 * @param {string} [staticDir]
 * @returns {Registries}
 */
export function loadRegistries(staticDir = STATIC_DIR) {
  const wegenPath = join(staticDir, 'wegen.json');
  return createRegistries({
    plaatsen: readJson(join(staticDir, 'plaatsen.json')),
    geo: readJson(join(staticDir, 'gemeenten-geo.json')),
    wegen: existsSync(wegenPath) ? readJson(wegenPath) : undefined,
  });
}
