/**
 * The Geolocation API of Digitaal Vlaanderen (v4, open, no key): gemeenten, streets and
 * addresses in Flanders and Brussels, each with its position. What it does not do, and the site
 * therefore does itself (data/place-match.ts): deelgemeenten ("Drongen" answers "Gent"), typing
 * errors, and names without their hyphen ("Sint Niklaas").
 */
import type { PlaceHit, PlaceLocation, PlaceType } from './place-hit';
import { inStopBounds } from './region';

export const GEOLOCATION_URL = 'https://geo.api.vlaanderen.be/geolocation/v4/Location';
/** The API never returns more than five results, whatever `c` says. */
export const GEOLOCATION_MAX = 5;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** "basisregisters_gemeente", "urbis_straat", "basisregisters_huisnummer_…" → our place type. */
export function placeTypeOf(locationType: unknown): PlaceType {
  const t = typeof locationType === 'string' ? locationType.toLowerCase() : '';
  if (t.includes('gemeente')) return 'gemeente';
  if (t.includes('straat')) return 'weg';
  return 'adres';
}

function lonLat(v: unknown): [number, number] | null {
  if (!isObject(v)) return null;
  const lon = v.Lon_WGS84;
  const lat = v.Lat_WGS84;
  if (typeof lon !== 'number' || typeof lat !== 'number' || !inStopBounds(lon, lat)) return null;
  return [lon, lat];
}

/** The bounding box, or null for a single point (an address) or a broken box. */
function bboxOf(v: unknown): [number, number, number, number] | null {
  if (!isObject(v)) return null;
  const low = lonLat(v.LowerLeft);
  const high = lonLat(v.UpperRight);
  if (!low || !high || high[0] <= low[0] || high[1] <= low[1]) return null;
  return [low[0], low[1], high[0], high[1]];
}

/** One `LocationResult` as a PlaceHit; null when it has no usable name or position. */
export function placeHitFromResult(result: unknown): PlaceHit | null {
  if (!isObject(result)) return null;
  const center = lonLat(result.Location);
  const type = placeTypeOf(result.LocationType);
  const gemeente = str(result.Municipality);
  const name = str(result.FormattedAddress) ?? gemeente;
  if (!center || !name) return null;
  const label = type === 'gemeente' ? (gemeente ?? name) : name;
  const loc: PlaceLocation = { name, type, center, bbox: bboxOf(result.BoundingBox) };
  const id = typeof result.ID === 'number' || typeof result.ID === 'string' ? String(result.ID) : name;
  return { kind: 'place', id: `geo:${type}:${id}`, name, type, label, gemeente, loc };
}

/** The hits in a response body, in the API's own order. */
export function placeHitsFromResponse(json: unknown): PlaceHit[] {
  const results = isObject(json) && Array.isArray(json.LocationResult) ? json.LocationResult : [];
  return results.map(placeHitFromResult).filter((h): h is PlaceHit => h !== null);
}

/** Up to five gemeenten, streets and addresses for a text. Rejects on a network or server error. */
export async function geoLocate(query: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<PlaceHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const res = await fetchImpl(`${GEOLOCATION_URL}?q=${encodeURIComponent(q)}&c=${GEOLOCATION_MAX}`, signal ? { signal } : {});
  if (!res.ok) throw new Error(`Geolocation ${res.status}`);
  return placeHitsFromResponse(await res.json());
}
