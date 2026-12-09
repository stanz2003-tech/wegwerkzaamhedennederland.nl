/**
 * `awv:Werf_Lokale_omleidingen` → the detours per inname, in the shape the GIPOD module uses
 * (src/gipod/detour.js), so both sources give the same sentence and the same 12-point line.
 *
 * `Type_weggebruiker` on 2026-12-08 (1,813 rows): the three motorised classes together 812,
 * ALLE_WEGGEBRUIKERS 496, FIETSERS 394, combinations of single classes 110, empty 2. Only a
 * detour that cars may follow is drawn: a cyclists' or lorry detour would send drivers wrong.
 */

import { lambert72ToWgs84, looksLikeLambert72 } from '../geo/lambert72.js';
import { roundLine, thinToMax } from '../geo/simplify.js';
import { DETOUR_MAX_POINTS, lengthM, longestChain } from '../gipod/detour.js';

const FOR_CARS = new Set(['ALLE_WEGGEBRUIKERS', 'GEMOTORISEERD_VERKEER_MINDER_DAN_3500kg']);

/** @param {unknown} value */
function isForCars(value) {
  return typeof value === 'string' && value.split(',').some((v) => FOR_CARS.has(v.trim()));
}

/** @param {any} geometry @returns {number[][][]} Lambert 72 parts */
function partsOf(geometry) {
  if (geometry?.type === 'LineString') return [geometry.coordinates];
  if (geometry?.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

/** @param {unknown} part @returns {number[][]} WGS84, unusable positions left out */
function toWgs84(part) {
  if (!Array.isArray(part)) return [];
  return part.filter((c) => Array.isArray(c) && looksLikeLambert72(c[0], c[1])).map((c) => lambert72ToWgs84(c[0], c[1]));
}

/**
 * @param {any[]} features   Werf_Lokale_omleidingen features, geometry in EPSG:31370
 * @returns {Map<string, import('../gipod/detour.js').Diversion[]>} per `Inname_ID`
 */
export function detoursByInname(features) {
  /** @type {Map<string, import('../gipod/detour.js').Diversion[]>} */
  const byInname = new Map();
  for (const feature of features) {
    const p = feature?.properties;
    const innameId = typeof p?.Inname_ID === 'string' ? p.Inname_ID : '';
    if (!innameId || !isForCars(p.Type_weggebruiker)) continue;
    const chain = longestChain(partsOf(feature.geometry).map(toWgs84));
    const line = roundLine(thinToMax(chain, DETOUR_MAX_POINTS));
    if (line.length < 2) continue;
    const id = String(feature.id ?? '');
    const list = byInname.get(innameId) ?? [];
    if (list.some((d) => d.id === id)) continue;
    byInname.set(innameId, [...list, { id, line, lengthM: Math.round(lengthM(chain)) }]);
  }
  return byInname;
}
