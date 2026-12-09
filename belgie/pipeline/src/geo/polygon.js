/**
 * Planar polygon helpers on WGS84 `[lon, lat]` rings: bounding box, area, centroid and
 * point-in-polygon with a bounding-box prefilter. Flanders is small enough (2.5°E–6°E) to treat
 * degrees as a plane; only areas are scaled to metres so sizes can be compared and reported.
 */

/** @typedef {[number, number]} Point  `[lon, lat]` */
/** @typedef {number[][]} Ring          closed or open list of points */
/** @typedef {Ring[]} Polygon           outer ring followed by holes */
/** @typedef {[number, number, number, number]} Bbox  `[minLon, minLat, maxLon, maxLat]` */

const M_PER_DEG_LAT = 111_320;
const DEG = Math.PI / 180;
const NO_AREA = 1e-14;

/**
 * @param {Ring} ring
 * @returns {Bbox}
 */
export function bboxOf(ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

/**
 * Signed area in square degrees (shoelace); positive = counter-clockwise.
 * @param {Ring} ring
 */
function signedArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return sum / 2;
}

/**
 * Absolute area of a ring in m² (longitude scaled by the cosine of its latitude).
 * @param {Ring} ring
 */
export function ringAreaM2(ring) {
  if (ring.length < 3) return 0;
  const lat = ring[0][1];
  return Math.abs(signedArea(ring)) * M_PER_DEG_LAT * M_PER_DEG_LAT * Math.cos(lat * DEG);
}

/**
 * Area-weighted centroid; the mean of the points when the ring has no area (a line or a point).
 * Coordinates are taken relative to the first point so the shoelace sums keep their precision.
 * @param {Ring} ring
 * @returns {Point}
 */
export function ringCentroid(ring) {
  const [ox, oy] = ring[0];
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xj = ring[j][0] - ox;
    const yj = ring[j][1] - oy;
    const xi = ring[i][0] - ox;
    const yi = ring[i][1] - oy;
    const cross = xj * yi - xi * yj;
    area += cross;
    cx += (xj + xi) * cross;
    cy += (yj + yi) * cross;
  }
  if (Math.abs(area) < NO_AREA) return meanOf(ring);
  return [ox + cx / (3 * area), oy + cy / (3 * area)];
}

/** @param {Ring} ring @returns {Point} */
function meanOf(ring) {
  const last = ring[ring.length - 1];
  const closed = ring.length > 1 && ring[0][0] === last[0] && ring[0][1] === last[1];
  const points = closed ? ring.slice(0, -1) : ring;
  let sx = 0;
  let sy = 0;
  for (const [x, y] of points) {
    sx += x;
    sy += y;
  }
  return [sx / points.length, sy / points.length];
}

/**
 * The ring with the largest area; undefined for an empty list.
 * @param {Ring[]} rings
 * @returns {Ring | undefined}
 */
export function largestRing(rings) {
  let best;
  let bestArea = -1;
  for (const ring of rings) {
    const area = ringAreaM2(ring);
    if (area > bestArea) {
      best = ring;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Ray casting; a point exactly on an edge may land on either side.
 * @param {number[]} point
 * @param {Ring} ring
 */
function pointInRing(point, ring) {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * @param {number[]} point
 * @param {Polygon} polygon   outer ring first, then holes
 */
export function pointInPolygon(point, polygon) {
  if (polygon.length === 0 || !pointInRing(point, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i++) if (pointInRing(point, polygon[i])) return false;
  return true;
}

/**
 * Point-in-polygon lookup over many features. Every polygon keeps its bounding box, so a lookup
 * only runs the ray casting on the few polygons whose box contains the point.
 * @template T
 * @param {{ value: T, polygons: Polygon[] }[]} features
 * @returns {(lon: number, lat: number) => T | undefined}
 */
export function createLocator(features) {
  /** @type {{ bbox: Bbox, polygon: Polygon, value: T }[]} */
  const entries = [];
  for (const feature of features) {
    for (const polygon of feature.polygons) {
      if (polygon.length === 0) continue;
      entries.push({ bbox: bboxOf(polygon[0]), polygon, value: feature.value });
    }
  }
  return (lon, lat) => {
    for (const { bbox, polygon, value } of entries) {
      if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
      if (pointInPolygon([lon, lat], polygon)) return value;
    }
    return undefined;
  };
}
