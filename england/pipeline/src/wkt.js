/**
 * Street Manager `works_location_coordinates` → GeoJSON in WGS84.
 *
 * The field is WKT in British National Grid metres (EPSG:27700). Measured on the November 2026
 * archive: POINT 59%, LINESTRING 36%, POLYGON 4.5%, nothing else. The data contract knows points
 * and lines only, so a works area (polygon) becomes the point in its middle when it is small and
 * its outline when it is large enough to show on a map how far the works reach.
 */

import { bngToWgs84, inEngland } from './bng.js';
import { halfwayPoint, simplifyLine } from './lines.js';

/** @typedef {[number, number]} Pair  easting, northing in metres, or lon, lat in degrees */
/** @typedef {{ type: 'Point', coordinates: Pair } | { type: 'LineString', coordinates: Pair[] }} Geometry */

/** Points closer together than this are the same point. */
const SAME_POINT_M = 0.5;
/** A point this close to the straight line between its neighbours adds nothing at street scale. */
const SIMPLIFY_M = 1.5;
/** Works areas with a longer diagonal than this keep their outline. */
const OUTLINE_MIN_M = 25;

const WKT = /^\s*(POINT|LINESTRING|POLYGON)\s*\(([\s\S]*)\)\s*$/i;

/**
 * @param {unknown} wkt
 * @returns {{ geometry: Geometry, mid: Pair } | null}  null when there is no usable location
 */
export function wktToGeometry(wkt) {
  if (typeof wkt !== 'string') return null;
  const match = WKT.exec(wkt);
  if (!match) return null;
  const kind = match[1].toUpperCase();

  if (kind === 'POINT') {
    const points = parsePoints(match[2]);
    if (!points || points.length !== 1) return null;
    return pointResult(points[0]);
  }

  if (kind === 'LINESTRING') {
    const points = parsePoints(match[2]);
    if (!points) return null;
    return lineResult(dedupe(points), false);
  }

  // POLYGON: the first ring is the outline; holes do not occur in works areas and are ignored.
  const ring = /^\s*\(([^()]*)\)/.exec(match[2]);
  const points = ring ? parsePoints(ring[1]) : null;
  if (!points || points.length < 4) return null;
  return lineResult(dedupe(points), true);
}

/**
 * "x y, x y, …" → pairs; null when a pair is malformed or there are none.
 * @param {string} text
 * @returns {Pair[] | null}
 */
function parsePoints(text) {
  /** @type {Pair[]} */
  const out = [];
  for (const part of text.split(',')) {
    const nums = part.trim().split(/\s+/);
    if (nums.length < 2) return null;
    const x = Number(nums[0]);
    const y = Number(nums[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || nums[0] === '' || nums[1] === '') return null;
    out.push([x, y]);
  }
  return out.length > 0 ? out : null;
}

/** @param {Pair[]} points  consecutive points closer than SAME_POINT_M collapse into the first */
function dedupe(points) {
  /** @type {Pair[]} */
  const out = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < SAME_POINT_M) continue;
    out.push(p);
  }
  return out;
}

/** @param {Pair} point */
function pointResult(point) {
  const lonLat = toLonLat(point);
  if (!lonLat) return null;
  return { geometry: /** @type {Geometry} */ ({ type: 'Point', coordinates: lonLat }), mid: lonLat };
}

/**
 * @param {Pair[]} points  grid metres, without consecutive duplicates
 * @param {boolean} isArea  the points are the outline of a works area
 */
function lineResult(points, isArea) {
  if (points.length === 0) return null;
  if (isArea) {
    const centre = centroid(points);
    if (diagonal(points) < OUTLINE_MIN_M || points.length < 3) return pointResult(centre);
    const first = points[0];
    const last = points[points.length - 1];
    const closed = first[0] === last[0] && first[1] === last[1] ? points : [...points, first];
    return convertLine(simplifyLine(closed, SIMPLIFY_M), centre);
  }
  if (points.length === 1 || diagonal(points) < SAME_POINT_M) return pointResult(points[0]);
  return convertLine(simplifyLine(points, SIMPLIFY_M), halfwayPoint(points));
}

/** @param {Pair[]} points @param {Pair} midGrid */
function convertLine(points, midGrid) {
  /** @type {Pair[]} */
  const coordinates = [];
  for (const p of points) {
    const lonLat = toLonLat(p);
    // One broken point would draw a line across the sea; the whole location is unusable then.
    if (!lonLat) return null;
    coordinates.push(lonLat);
  }
  const mid = toLonLat(midGrid);
  if (!mid) return null;
  return { geometry: /** @type {Geometry} */ ({ type: 'LineString', coordinates }), mid };
}

/** @param {Pair} point @returns {Pair | null} */
function toLonLat([easting, northing]) {
  const lonLat = bngToWgs84(easting, northing);
  return lonLat && inEngland(lonLat) ? lonLat : null;
}

/** @param {Pair[]} points  length of the bounding box diagonal in metres */
function diagonal(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/**
 * Middle of the bounding box: stable, and inside or next to any works area drawn along a street.
 * @param {Pair[]} points
 * @returns {Pair}
 */
function centroid(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}
