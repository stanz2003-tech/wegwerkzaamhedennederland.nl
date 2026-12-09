/**
 * The shapes every router dialect (data/routing.ts for Valhalla, data/routing-geoapify.ts)
 * shares, apart so the two modules do not import each other.
 */
import { inRouteBounds } from './region';
import type { LonLat } from './route-match';
import type { VehicleMode } from './verdict';

/** A route through Belgium has a few thousand points; far more means a broken answer. */
export const MAX_ROUTE_POINTS = 100_000;
/** Router points outside Belgium and its margin (data/region.ts) are not a route for this site. */
export { inRouteBounds };

export interface Stop {
  /** What the user picked: "Drongen", "Veldstraat 1, 9000 Gent". */
  name: string;
  lon: number;
  lat: number;
}

export interface RouteRequest {
  from: Stop;
  to: Stop;
  mode: VehicleMode;
  /** Points the route must not pass (each snaps to the road it lies on). */
  avoid?: readonly LonLat[];
  alternates?: number;
}

export interface RouteOption {
  /** [lon, lat] polyline from start to end. */
  coords: LonLat[];
  distanceM: number;
  durationS: number;
}

export class RoutingError extends Error {
  /** 'none' = no route exists between the points (not a technical failure). */
  readonly kind: 'none' | 'failed';

  constructor(message: string, kind: 'none' | 'failed') {
    super(message);
    this.name = 'RoutingError';
    this.kind = kind;
  }
}
