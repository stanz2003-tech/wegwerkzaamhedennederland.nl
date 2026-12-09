/**
 * Where this site is about: Flanders, with the Brussels region it surrounds. Every bound the app
 * uses (first camera frame, how far the map pans, which coordinates in a page or a link are
 * plausible) lives here. Pure; unit-tested in test/region.test.mjs.
 *
 * Boxes are `[west, south, east, north]` in WGS84.
 */
export type RegionBox = [west: number, south: number, east: number, north: number];

/** The data area: Flanders from De Panne to Voeren, Brussels included, with a small margin. */
export const REGION_BOUNDS: RegionBox = [2.5, 50.65, 5.95, 51.55];

/** The land itself, without the margin: the first frame of the map on a phone. */
export const REGION_LAND_BOUNDS: RegionBox = [2.54, 50.68, 5.92, 51.51];

export const REGION_CENTER: [number, number] = [4.3, 51.03];
export const REGION_ZOOM = 8.2;
/** Flanders fills a phone screen at this zoom; further out there is nothing to see. */
export const REGION_MIN_ZOOM = 6.5;

/**
 * How far the camera may pan: Belgium and a strip of its neighbours. The south edge leaves room
 * below the region: on a phone the first frame puts it above the half-open sheet, so the camera
 * centre lies well south of it.
 */
export const REGION_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-1.5, 47.5],
  [10, 53.6],
];

/** A start or destination of a route: anywhere in Belgium (people drive into Flanders too). */
export const STOP_BOUNDS = { west: 2.3, east: 6.6, south: 49.4, north: 51.7 } as const;

/** Points of a computed route: Belgium with a margin for a stretch through a neighbouring country. */
export const ROUTE_BOUNDS = { west: 0.5, east: 9.0, south: 48.5, north: 53.0 } as const;

function inside(b: { west: number; east: number; south: number; north: number }, lon: number, lat: number): boolean {
  return lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
}

/** Whether a point lies in the data area (Flanders and Brussels, with its margin). */
export function inRegion(lon: number, lat: number): boolean {
  const [west, south, east, north] = REGION_BOUNDS;
  return inside({ west, south, east, north }, lon, lat);
}

/** Whether a point can be a route stop: in or near Belgium. */
export function inStopBounds(lon: number, lat: number): boolean {
  return inside(STOP_BOUNDS, lon, lat);
}

/** Whether a point of a router's answer is plausible for a route through Belgium. */
export function inRouteBounds([lon, lat]: readonly [number, number]): boolean {
  return inside(ROUTE_BOUNDS, lon, lat);
}

/** The plausible range of a `data-lon` / `data-lat` of a generated page. */
export const PAGE_LON_RANGE: readonly [number, number] = [REGION_BOUNDS[0], REGION_BOUNDS[2]];
export const PAGE_LAT_RANGE: readonly [number, number] = [REGION_BOUNDS[1], REGION_BOUNDS[3]];
