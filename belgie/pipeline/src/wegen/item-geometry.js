/**
 * Item geometry for the road sources: Lambert 72 lines and points in, the contract's GeoJSON
 * (WGS84, 5 decimals) plus the representative midpoint out. Lines win over points, like in the
 * Dutch pipeline (pipeline/src/geometry.js): a line says more on a map.
 */

import { lineToWgs84, looksLikeLambert72, pointToWgs84 } from '../geo/lambert72.js';
import { lineLength, pointAtHalf } from './lines.js';

/** @typedef {{ type: 'Point', coordinates: [number, number] } | { type: 'LineString', coordinates: [number, number][] } | { type: 'MultiLineString', coordinates: [number, number][][] }} ItemGeometry */

/** @param {readonly (readonly number[])[]} line */
function lineKey(line) {
  const a = line[0];
  const b = line[line.length - 1];
  return `${line.length}:${a[0]},${a[1]}:${b[0]},${b[1]}`;
}

/** @param {readonly (readonly number[])[]} line */
function usableLine(line) {
  return line.filter((c) => Array.isArray(c) && looksLikeLambert72(c[0], c[1]));
}

/**
 * @param {object} input
 * @param {readonly (readonly (readonly number[])[])[]} [input.lines]   Lambert 72 lines `[[x, y, …], …]`
 * @param {readonly (readonly number[])[]} [input.points]               Lambert 72 points
 * @returns {{ geometry: ItemGeometry | null, mid?: [number, number], dropped: number }}
 *   `dropped` counts lines and points that held coordinates outside the Lambert 72 range
 */
export function itemGeometry({ lines = [], points = [] }) {
  let dropped = 0;
  /** @type {(readonly number[])[][]} */
  const kept = [];
  const seen = new Set();
  for (const line of lines) {
    const usable = usableLine(line);
    if (usable.length < line.length) dropped += 1;
    if (usable.length < 2) continue;
    const key = lineKey(usable);
    if (seen.has(key) || seen.has(lineKey([...usable].reverse()))) continue;
    seen.add(key);
    kept.push(usable);
  }
  const all = kept.map((l) => ({ lambert: l, wgs: lineToWgs84(l) }));
  const converted = all.filter((l) => l.wgs.length >= 2);
  // A line of no length is a point location (83 of 938 AWV innames on 2026-12-08).
  const collapsed = all.filter((l) => l.wgs.length === 1).map((l) => l.lambert[0]);
  if (converted.length > 0) {
    const longest = converted.reduce((best, l) => (lineLength(l.lambert) > lineLength(best.lambert) ? l : best));
    const half = pointAtHalf(longest.lambert.map((c) => /** @type {[number, number]} */ ([c[0], c[1]])));
    const mid = pointToWgs84(half[0], half[1]);
    if (converted.length === 1) return { geometry: { type: 'LineString', coordinates: converted[0].wgs }, mid, dropped };
    return { geometry: { type: 'MultiLineString', coordinates: converted.map((l) => l.wgs) }, mid, dropped };
  }
  for (const p of [...collapsed, ...points]) {
    if (!Array.isArray(p) || !looksLikeLambert72(p[0], p[1])) {
      dropped += 1;
      continue;
    }
    const coordinates = pointToWgs84(p[0], p[1]);
    return { geometry: { type: 'Point', coordinates }, mid: coordinates, dropped };
  }
  return { geometry: null, dropped };
}

/**
 * Remove undefined properties (the contract omits nulls). Returns a new object.
 * @template {Record<string, unknown>} T
 * @param {T} obj
 * @returns {T}
 */
export function compact(obj) {
  return /** @type {T} */ (Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null)));
}
