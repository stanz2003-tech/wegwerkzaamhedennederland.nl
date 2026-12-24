/**
 * The detour route a wegbeheerder published with a measure (`ItemDetail.detourGeom`): whether it is
 * a line we can use, whom it is for, and the Google Maps link along it. Shared by the map card, the
 * rows of the road and place pages, and the build. Pure, no DOM.
 */
import type { ItemDetail } from './types';
import { othersNoun } from './verdict';

export type LonLat = [number, number];

/** Up to `count` evenly spaced interior indices of a polyline with `n` points (never the ends). */
export function waypointIndices(n: number, count = 3): number[] {
  if (n <= 2 || count <= 0) return [];
  const interior = n - 2;
  const k = Math.min(count, interior);
  const out: number[] = [];
  for (let i = 1; i <= k; i++) {
    const idx = Math.round((i * (n - 1)) / (k + 1));
    if (idx > 0 && idx < n - 1 && !out.includes(idx)) out.push(idx);
  }
  return out;
}

/**
 * Google Maps directions along the signed detour: origin/destination = first/last point, at most
 * three evenly spaced waypoints in between (`|` encoded as %7C). Google Maps knows nothing about
 * the detour itself; we only send the route along its points. No departure time: the URL API
 * cannot carry one.
 */
export function detourMapsUrl(coords: readonly LonLat[], travelMode: 'driving' | 'bicycling' = 'driving'): string | null {
  if (coords.length < 2) return null;
  const fmt = (c: LonLat): string => `${c[1].toFixed(5)},${c[0].toFixed(5)}`;
  const first = coords[0] as LonLat;
  const last = coords[coords.length - 1] as LonLat;
  const via = waypointIndices(coords.length)
    .map((i) => coords[i])
    .filter((c): c is LonLat => c !== undefined)
    .map(fmt);
  const waypoints = via.length ? `&waypoints=${via.join('%7C')}` : '';
  return `https://www.google.com/maps/dir/?api=1&origin=${fmt(first)}&destination=${fmt(last)}${waypoints}&travelmode=${travelMode}`;
}

/** A line of at least two [lon, lat] points; the data file is input, and a broken point would throw. */
function isLine(line: unknown): line is LonLat[] {
  return Array.isArray(line) && line.length >= 2 && line.every((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
}

export interface DetourRoute {
  coords: readonly LonLat[];
  href: string;
  /** "fietsers": whom the route is for when cars may not follow it; null for a car route. */
  audience: string | null;
  /** The text of the link: "Omleiding in Google Maps", "Omleiding voor fietsers in Google Maps". */
  label: string;
}

/** The published route of a melding, or null when there is none to follow. */
export function detourRoute(d: Pick<ItemDetail, 'detourGeom' | 'detourVeh'> | null | undefined): DetourRoute | null {
  const coords: unknown = d?.detourGeom;
  if (!isLine(coords)) return null;
  const veh = d?.detourVeh ?? [];
  const cycling = veh.length > 0 && veh.every((v) => v === 'bicycle' || v === 'moped');
  const href = detourMapsUrl(coords, cycling ? 'bicycling' : 'driving');
  if (!href) return null;
  const audience = veh.length > 0 ? othersNoun(veh) : null;
  return { coords, href, audience, label: `Omleiding ${audience ? `voor ${audience} ` : ''}in Google Maps` };
}
