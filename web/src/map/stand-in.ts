/**
 * Stand-in dots for short closures.
 *
 * A street closure is often 10–50 m long. At the zoom of a gemeente map (~47 m per pixel) or the
 * national map, MapLibre draws such a line smaller than a pixel, so it is simply not there
 * (Kerckelant in Werkendam, 14 m, 21 Dec 2026). Every line shorter than `STANDIN_MAX_M` therefore
 * also gets a point on its middle in the point source: it shows as a dot, counts in the clusters
 * of the national map and is clickable like any point. `standInOpacity` fades it out per zoom once
 * the line itself is `STANDIN_PX` long on screen.
 */
import type { ExpressionSpecification } from 'maplibre-gl';
import type { ItemFeature } from '../data/types';

/** Lines up to this length get a dot; longer ones are visible as a line from zoom 8 on. */
export const STANDIN_MAX_M = 1500;
/** On-screen length (px) from which the line itself is clear enough and the dot fades out. */
export const STANDIN_PX = 12;
/** Metres per pixel at zoom 0 at the latitude of the Netherlands (52.2°): 156543 · cos 52.2°. */
const M_PER_PX_Z0 = 95950;
const ZOOM_STOPS = [6, 8, 10, 11, 12, 13, 14, 15, 16, 17] as const;

type Line = [number, number][];
type LineGeometry = { type: 'LineString'; coordinates: Line } | { type: 'MultiLineString'; coordinates: Line[] };

const DEG = Math.PI / 180;
const EARTH_M = 6371000;

function segmentM(a: [number, number], b: [number, number]): number {
  const x = (b[0] - a[0]) * DEG * Math.cos(((a[1] + b[1]) / 2) * DEG);
  const y = (b[1] - a[1]) * DEG;
  return Math.hypot(x, y) * EARTH_M;
}

function partLengthM(part: Line): number {
  let m = 0;
  for (let i = 1; i < part.length; i++) m += segmentM(part[i - 1] as [number, number], part[i] as [number, number]);
  return m;
}

function partsOf(g: LineGeometry): Line[] {
  return g.type === 'LineString' ? [g.coordinates] : g.coordinates;
}

/** Length of a line in metres (all parts of a MultiLineString added up). */
export function lineLengthM(g: LineGeometry): number {
  return partsOf(g).reduce((sum, part) => sum + partLengthM(part), 0);
}

/** The point halfway along `part`. */
function halfway(part: Line): [number, number] | null {
  const total = partLengthM(part);
  let left = total / 2;
  for (let i = 1; i < part.length; i++) {
    const a = part[i - 1] as [number, number];
    const b = part[i] as [number, number];
    const m = segmentM(a, b);
    if (m >= left && m > 0) {
      const t = left / m;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= m;
  }
  const first = part[0];
  return first ? [first[0], first[1]] : null;
}

// Keyed by geometry: the same item from the same file gets the same stand-in object, so
// `featureDiff` sees an unchanged geometry and a refresh does not re-send every dot (INP).
const cache = new WeakMap<object, { props: object; standIn: ItemFeature | null }>();

/** A dot on the middle of a short line (on its longest part); null for points and long lines. */
export function standInPoint(f: ItemFeature): ItemFeature | null {
  const g = f.geometry as { type: string };
  if (g.type !== 'LineString' && g.type !== 'MultiLineString') return null;
  const hit = cache.get(g);
  if (hit && hit.props === f.properties) return hit.standIn;
  const line = g as LineGeometry;
  const len = lineLengthM(line);
  let standIn: ItemFeature | null = null;
  if (len < STANDIN_MAX_M) {
    const longest = partsOf(line).reduce<Line | null>((best, part) => (!best || partLengthM(part) > partLengthM(best) ? part : best), null);
    const at = longest ? halfway(longest) : null;
    if (at) {
      const geometry = hit?.standIn?.geometry ?? { type: 'Point' as const, coordinates: at };
      standIn = {
        type: 'Feature',
        id: f.properties.id,
        geometry,
        properties: { ...f.properties, len: Math.round(len * 10) / 10 } as ItemFeature['properties'],
      } as ItemFeature;
    }
  }
  cache.set(g, { props: f.properties, standIn });
  return standIn;
}

type Addend = number | ExpressionSpecification;

/**
 * `base` while the feature is a real point, or a stand-in whose line is shorter than
 * `STANDIN_PX` on screen at that zoom; 0 otherwise. One zoom curve, outermost (style-check.ts).
 */
export function standInOpacity(base: Addend): ExpressionSpecification {
  const stops: (number | ExpressionSpecification)[] = [];
  for (const z of ZOOM_STOPS) {
    const maxLen = (STANDIN_PX * M_PER_PX_Z0) / 2 ** z;
    stops.push(z, ['case', ['!', ['has', 'len']], base, ['<', ['get', 'len'], maxLen], base, 0] as ExpressionSpecification);
  }
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}
