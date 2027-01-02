/**
 * How a melding lies towards one point, the bridge or tunnel of a page: how far away, and whether
 * it runs past it on both sides. Flat projection around the point: exact enough for the few
 * kilometres that matter here. Pure; unit-tested in web/test/bridge-select.test.mjs and
 * web/test/crossing-closure.test.mjs.
 */
import { perObject } from './lazy';
import type { ItemGeometry } from './types';

const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LON_EQ = 111.32;

/** Kilometres east and north of the point. */
type Vec = readonly [number, number];
type Segment = readonly [Vec, Vec];
type Line = readonly (readonly number[])[];

function linesOf(g: ItemGeometry): Line[] {
  if (g.type === 'Point') return [[g.coordinates]];
  if (g.type === 'LineString') return [g.coordinates];
  return g.coordinates;
}

/** The geometry as pieces of line around the point; a single vertex is a piece without length. */
function segmentsAround(g: ItemGeometry, [lon0, lat0]: Vec): Segment[] {
  const kx = KM_PER_DEG_LON_EQ * Math.cos((lat0 * Math.PI) / 180);
  const xy = ([lon, lat]: readonly number[]): Vec | null => {
    if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    // An index row without a location.
    if (lon === 0 && lat === 0) return null;
    return [(lon - lon0) * kx, (lat - lat0) * KM_PER_DEG_LAT];
  };
  return linesOf(g).flatMap((line): Segment[] => {
    const points = line.map(xy).filter((p): p is Vec => p !== null);
    const [only] = points;
    if (only && points.length === 1) return [[only, only]];
    return points.slice(1).map((b, i): Segment => [points[i] as Vec, b]);
  });
}

/** The spot on a piece of line nearest to the point. */
function footOn([a, b]: Segment): Vec {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/**
 * Shortest distance in km from `point` to the geometry: to any segment of a line, so a line that
 * crosses the point is at 0 whatever its vertices. Infinity for a geometry without coordinates or
 * at 0,0 (an index row without a location).
 */
export function distanceToGeometryKm(g: ItemGeometry, point: Vec): number {
  return segmentsAround(g, point).reduce((best, s) => Math.min(best, Math.hypot(...footOn(s))), Number.POSITIVE_INFINITY);
}

interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}

const boxOf = perObject((g: ItemGeometry): Box => {
  const points = linesOf(g).flat();
  const [lons, lats] = [points.map(([lon = Number.NaN]) => lon), points.map(([, lat = Number.NaN]) => lat)];
  return { west: Math.min(...lons), south: Math.min(...lats), east: Math.max(...lons), north: Math.max(...lats) };
});

/** The boxes around the two lie further apart than `km`; false when a coordinate is missing. */
function isFarApart(a: Box, b: Box, km: number): boolean {
  const northward = Math.max(a.south - b.north, b.south - a.north) * KM_PER_DEG_LAT;
  // A degree of longitude is shortest in the far north of the two: never "far" for what is near.
  const kmPerDegLon = KM_PER_DEG_LON_EQ * Math.cos((Math.max(a.north, b.north) * Math.PI) / 180);
  return northward > km || Math.max(a.west - b.east, b.west - a.east) * kmPerDegLon > km;
}

/**
 * Whether two meldingen come within `km` of each other, from each point of the one to the line of
 * the other: near enough to tell one stretch of a road from the next. It stops at the first point
 * that does; the agenda of Rotterdam asks it some thousand times.
 */
export function isWithinKm(a: ItemGeometry, b: ItemGeometry, km: number): boolean {
  if (isFarApart(boxOf(a), boxOf(b), km)) return false;
  const isNear = (g: ItemGeometry, other: ItemGeometry): boolean =>
    linesOf(g).some((line) => line.some(([lon, lat]) => typeof lon === 'number' && typeof lat === 'number' && distanceToGeometryKm(other, [lon, lat]) <= km));
  return isNear(a, b) || isNear(b, a);
}

/** Where a piece of line crosses the circle around `centre`, as directions seen from there. */
function crossingsOf([a, b]: Segment, centre: Vec, radiusKm: number): Vec[] {
  const [ax, ay] = [a[0] - centre[0], a[1] - centre[1]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const [qa, qb, qc] = [dx * dx + dy * dy, 2 * (ax * dx + ay * dy), ax * ax + ay * ay - radiusKm * radiusKm];
  const disc = qb * qb - 4 * qa * qc;
  if (qa === 0 || disc < 0) return [];
  return [-1, 1]
    .map((sign) => (-qb + sign * Math.sqrt(disc)) / (2 * qa))
    .filter((t) => t >= 0 && t <= 1)
    .map((t): Vec => [(ax + t * dx) / radiusKm, (ay + t * dy) / radiusKm]);
}

/** Opposite sides: the directions differ by more than 120 degrees, so a bend in the road is allowed. */
const OPPOSITE_COS = -0.5;

/**
 * True when the geometry goes on for `reachKm` on both sides of its spot nearest to the point: a
 * closure that runs over the bridge, not one that ends or starts there.
 */
export function runsPast(g: ItemGeometry, point: Vec, reachKm: number): boolean {
  const segments = segmentsAround(g, point);
  const [first, ...rest] = segments.map(footOn);
  if (!first) return false;
  const foot = rest.reduce((best, f) => (Math.hypot(...f) < Math.hypot(...best) ? f : best), first);
  const directions = segments.flatMap((s) => crossingsOf(s, foot, reachKm));
  return directions.some((u) => directions.some((v) => u[0] * v[0] + u[1] * v[1] < OPPOSITE_COS));
}
