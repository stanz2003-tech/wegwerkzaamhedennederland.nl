/**
 * Pure building blocks of `bin/build-plaatsen.js`: the municipality registry and its polygons
 * from VRBG2025 `RefgemG10`, and the places (deelgemeenten) from Basisregisters postinfo. The
 * shapes match the Dutch `pipeline/static/plaatsen.json`, so the web generator reads them as is.
 */

import { slugify } from '../../../pipeline/src/slug.js';
import { largestRing, pointInPolygon, ringCentroid } from './geo/polygon.js';
import { round5, roundLine } from './geo/simplify.js';
import { titleCase } from './text.js';

/**
 * Flemish provinces by the first digit of the NIS code of a municipality (2 also holds Brussels
 * and Walloon Brabant, but those municipalities are not in VRBG).
 * @type {Readonly<Record<string, { prov: string, provCode: string }>>}
 */
export const PROVINCE_BY_NIS_DIGIT = Object.freeze({
  1: { prov: 'Antwerpen', provCode: 'BE-VAN' },
  2: { prov: 'Vlaams-Brabant', provCode: 'BE-VBR' },
  3: { prov: 'West-Vlaanderen', provCode: 'BE-VWV' },
  4: { prov: 'Oost-Vlaanderen', provCode: 'BE-VOV' },
  7: { prov: 'Limburg', provCode: 'BE-VLI' },
});

export const PROVINCE_CODES = Object.freeze(['BE-VAN', 'BE-VBR', 'BE-VLI', 'BE-VOV', 'BE-VWV']);

const MIN_RING_POINTS = 4;
/** A street found for "<postcode> <place>" counts when its name starts like the place name. */
const NAME_STEM_LENGTH = 5;

/**
 * @typedef {object} GemeenteEntry
 * @property {string} code      NIS code
 * @property {string} naam
 * @property {string} slug
 * @property {string} prov
 * @property {string} provCode
 * @property {number} lon
 * @property {number} lat
 */

/**
 * @typedef {object} PlaceEntry
 * @property {string} code      postcode
 * @property {string} naam
 * @property {string} slug
 * @property {string} gemeente
 * @property {string} gemeenteCode
 * @property {string} prov
 * @property {string} provCode
 * @property {number} lon
 * @property {number} lat
 * @property {string[]=} codes  every postcode of the place, when it has more than one (`code` is the lowest)
 * @property {true=} approx     the coordinate is that of the municipality, not of the place
 */

/** @typedef {{ code: string, naam: string, polygons: number[][][][] }} GemeenteGeo */

/**
 * @param {string} nis
 * @returns {{ prov: string, provCode: string } | undefined}
 */
export function provinceOfNis(nis) {
  return PROVINCE_BY_NIS_DIGIT[nis.charAt(0)];
}

/**
 * The polygons of a GeoJSON Polygon or MultiPolygon, rounded to 5 decimals; rings that collapse
 * are dropped. Shared borders stay shared: the same vertex rounds to the same value.
 * @param {{ type: string, coordinates: any } | null | undefined} geometry
 * @returns {number[][][][]}
 */
export function roundedPolygons(geometry) {
  if (!geometry) return [];
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  /** @type {number[][][][]} */
  const out = [];
  for (const polygon of polygons) {
    const rings = polygon.map((/** @type {number[][]} */ ring) => roundLine(ring)).filter((/** @type {number[][]} */ ring) => ring.length >= MIN_RING_POINTS);
    if (rings.length > 0 && rings[0].length >= MIN_RING_POINTS) out.push(rings);
  }
  return out;
}

/**
 * A point to centre a map on: the centroid of the largest part, or — when that falls outside the
 * municipality (a crescent) — the vertex of the outline nearest to it.
 * @param {number[][][][]} polygons
 * @returns {[number, number]}
 */
export function labelPoint(polygons) {
  const outer = largestRing(polygons.map((polygon) => polygon[0]));
  if (!outer) throw new Error('labelPoint: no polygon');
  const centroid = ringCentroid(outer);
  const polygon = polygons.find((p) => p[0] === outer) ?? [outer];
  if (pointInPolygon(centroid, polygon)) return [round5(centroid[0]), round5(centroid[1])];
  let best = outer[0];
  let bestSq = Infinity;
  for (const point of outer) {
    const dSq = (point[0] - centroid[0]) ** 2 + (point[1] - centroid[1]) ** 2;
    if (dSq < bestSq) {
      best = point;
      bestSq = dSq;
    }
  }
  return [round5(best[0]), round5(best[1])];
}

/**
 * @param {{ properties: Record<string, unknown>, geometry: any }[]} features   RefgemG10 features (EPSG:4326)
 * @returns {{ gemeenten: GemeenteEntry[], geo: GemeenteGeo[] }} both sorted by name
 */
export function buildGemeenten(features) {
  /** @type {GemeenteEntry[]} */
  const gemeenten = [];
  /** @type {GemeenteGeo[]} */
  const geo = [];
  for (const feature of features) {
    const code = String(feature.properties.NISCODE ?? '');
    const naam = String(feature.properties.NAAM ?? '');
    const province = provinceOfNis(code);
    const polygons = roundedPolygons(feature.geometry);
    if (!code || !naam || !province || polygons.length === 0) throw new Error(`buildGemeenten: unusable feature ${code} ${naam}`);
    const [lon, lat] = labelPoint(polygons);
    gemeenten.push({ code, naam, slug: slugify(naam), prov: province.prov, provCode: province.provCode, lon, lat });
    geo.push({ code, naam, polygons });
  }
  const byName = (/** @type {{ naam: string }} */ a, /** @type {{ naam: string }} */ b) => a.naam.localeCompare(b.naam, 'nl');
  return { gemeenten: gemeenten.sort(byName), geo: geo.sort(byName) };
}

/**
 * The written name of a postal name: capitals become a normal name, and a name that is the
 * municipality itself takes the spelling of the municipality.
 * @param {string} postnaam
 * @param {string} gemeente
 */
export function placeName(postnaam, gemeente) {
  const name = postnaam.trim();
  return name.toLowerCase() === gemeente.toLowerCase() ? gemeente : titleCase(name);
}

/**
 * Pick the coordinate of a place from the Geolocation API results for "<postcode> <name>": the
 * first street or address in that postcode whose street name starts like the place name
 * ("Drongenplein" for Drongen) and that lies inside the municipality.
 * @param {unknown} results                    `LocationResult` of the API
 * @param {{ code: string, naam: string }} place
 * @param {(lon: number, lat: number) => boolean} insideGemeente
 * @returns {[number, number] | undefined}
 */
export function pickPlaceCoordinate(results, place, insideGemeente) {
  if (!Array.isArray(results)) return undefined;
  const stem = slugify(place.naam).slice(0, NAME_STEM_LENGTH);
  for (const result of results) {
    if (!result || result.Zipcode !== place.code || typeof result.Thoroughfarename !== 'string') continue;
    if (!slugify(result.Thoroughfarename).startsWith(stem)) continue;
    const lon = Number(result.Location?.Lon_WGS84);
    const lat = Number(result.Location?.Lat_WGS84);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !insideGemeente(lon, lat)) continue;
    return [round5(lon), round5(lat)];
  }
  return undefined;
}

/**
 * @param {{ code: string, gemeenteCode: string, names: string[] }[]} postinfo   one entry per postcode
 * @param {GemeenteEntry[]} gemeenten
 * @param {(key: string) => [number, number] | undefined} coordinateOf   key = "<postcode>|<name>"
 * @returns {PlaceEntry[]} sorted by name, then postcode; slugs unique
 */
export function buildPlaces(postinfo, gemeenten, coordinateOf) {
  const byCode = new Map(gemeenten.map((g) => [g.code, g]));
  // A city has one name and many postcodes (Antwerpen 2000, 2018, 2020 …): one place, all codes.
  /** @type {Map<string, { naam: string, gemeente: GemeenteEntry, codes: string[] }>} */
  const grouped = new Map();
  for (const info of postinfo) {
    const gemeente = byCode.get(info.gemeenteCode);
    if (!gemeente) continue;
    for (const raw of info.names) {
      const naam = placeName(raw, gemeente.naam);
      if (!naam) continue;
      const key = `${gemeente.code}|${naam.toLowerCase()}`;
      const group = grouped.get(key) ?? { naam, gemeente, codes: [] };
      if (!group.codes.includes(info.code)) group.codes.push(info.code);
      grouped.set(key, group);
    }
  }
  /** @type {PlaceEntry[]} */
  const places = [];
  for (const { naam, gemeente, codes } of grouped.values()) {
    const sorted = [...codes].sort();
    const coordinate = sorted.map((code) => coordinateOf(`${code}|${naam}`)).find((c) => c !== undefined);
    places.push({
      code: sorted[0],
      naam,
      slug: slugify(naam),
      gemeente: gemeente.naam,
      gemeenteCode: gemeente.code,
      prov: gemeente.prov,
      provCode: gemeente.provCode,
      lon: coordinate ? coordinate[0] : gemeente.lon,
      lat: coordinate ? coordinate[1] : gemeente.lat,
      ...(sorted.length > 1 ? { codes: sorted } : {}),
      ...(coordinate ? {} : { approx: /** @type {true} */ (true) }),
    });
  }
  return disambiguateSlugs(places).sort((a, b) => a.naam.localeCompare(b.naam, 'nl') || a.code.localeCompare(b.code));
}

/**
 * Same rule as the Dutch registry: when places share a slug, all of them get the municipality
 * appended; what still collides gets the postcode as well.
 * @param {PlaceEntry[]} places
 * @returns {PlaceEntry[]}
 */
export function disambiguateSlugs(places) {
  const count = (/** @type {PlaceEntry[]} */ list) => {
    /** @type {Map<string, number>} */
    const map = new Map();
    for (const p of list) map.set(p.slug, (map.get(p.slug) ?? 0) + 1);
    return map;
  };
  const first = count(places);
  const withGemeente = places.map((p) => ((first.get(p.slug) ?? 0) > 1 ? { ...p, slug: `${p.slug}-${slugify(p.gemeente)}` } : p));
  const second = count(withGemeente);
  return withGemeente.map((p) => ((second.get(p.slug) ?? 0) > 1 ? { ...p, slug: `${p.slug}-${p.code}` } : p));
}
