/**
 * Reverse geocoding with the Flemish Geolocation API (Digitaal Vlaanderen, no key): the street
 * and the postcode of a point. Answers are kept in `cache/geocode.json`, keyed by the coordinate
 * rounded to four decimals (about ten metres), so a hindrance is asked once in its life. A run
 * asks for a bounded number of new points; whatever has no answer yet is published without a
 * street and gets one in a later run.
 */

import { existsSync, readFileSync } from 'node:fs';
import { writeFileAtomic } from '../../../pipeline/src/output.js';
import { errorMessage, fetchJson, mapLimit } from './http.js';

export const GEOLOCATION_URL = 'https://geo.api.vlaanderen.be/geolocation/v4/Location';
export const DEFAULT_GEOCODE_MAX = 400;
export const GEOCODE_CONCURRENCY = 4;
/** An address farther from the point than this says nothing about the street the point is in. */
export const ADDRESS_MAX_DISTANCE_M = 150;
/** This many failed lookups in a row: the service is down, stop asking for this run. */
export const MAX_FAILURES_IN_A_ROW = 8;
const CACHE_VERSION = 1;
const KEY_DECIMALS = 4;
const M_PER_DEG = 111_320;
const LOOKUP_TIMEOUT_MS = 10_000;

/**
 * What is kept per point. An empty object means: asked, and there is no address near it.
 * @typedef {{ s?: string, z?: string, m?: string }} GeoEntry   street, postcode, municipality
 */

/** @typedef {{ lon: number, lat: number }} GeoPoint */

/** @param {number} lon @param {number} lat */
export function geocodeKey(lon, lat) {
  return `${lon.toFixed(KEY_DECIMALS)},${lat.toFixed(KEY_DECIMALS)}`;
}

/** @param {number} lon @param {number} lat */
export function geolocationUrl(lon, lat) {
  return `${GEOLOCATION_URL}?latlon=${lat.toFixed(5)},${lon.toFixed(5)}`;
}

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * The first result of a Geolocation answer, when it lies near the point that was asked.
 * @param {unknown} body
 * @param {GeoPoint} point
 * @returns {GeoEntry}
 */
export function parseLocation(body, point) {
  const result = /** @type {any} */ (body)?.LocationResult?.[0];
  if (!result || typeof result !== 'object') return {};
  const lat = Number(result.Location?.Lat_WGS84);
  const lon = Number(result.Location?.Lon_WGS84);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const kx = Math.cos((point.lat * Math.PI) / 180);
    const distance = Math.hypot((lon - point.lon) * kx, lat - point.lat) * M_PER_DEG;
    if (distance > ADDRESS_MAX_DISTANCE_M) return {};
  }
  /** @type {GeoEntry} */
  const entry = {};
  const street = text(result.Thoroughfarename);
  const zip = text(result.Zipcode);
  const municipality = text(result.Municipality);
  if (street) entry.s = street;
  if (zip) entry.z = zip;
  if (municipality) entry.m = municipality;
  return entry;
}

/**
 * @param {string} path
 * @param {{ warn(m: string, f?: object): void }=} log
 * @returns {Map<string, GeoEntry>} empty when the file is missing or unreadable
 */
export function readGeocodeCache(path, log) {
  if (!existsSync(path)) return new Map();
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed?.version !== CACHE_VERSION || typeof parsed.entries !== 'object' || parsed.entries === null) return new Map();
    return new Map(Object.entries(parsed.entries));
  } catch (err) {
    log?.warn('geocode cache unreadable, starting empty', { error: errorMessage(err) });
    return new Map();
  }
}

/**
 * Sorted by key, so the same entries always give the same file.
 * @param {string} path
 * @param {Map<string, GeoEntry>} entries
 */
export function writeGeocodeCache(path, entries) {
  /** @type {Record<string, GeoEntry>} */
  const sorted = {};
  for (const key of [...entries.keys()].sort()) sorted[key] = /** @type {GeoEntry} */ (entries.get(key));
  writeFileAtomic(path, JSON.stringify({ version: CACHE_VERSION, entries: sorted }));
}

/**
 * Ask the service for the points, a few at a time. A failed lookup is not remembered, so the
 * next run asks again.
 * @param {(GeoPoint & { key: string })[]} points
 * @param {import('./http.js').FetchJsonOptions} options
 * @returns {Promise<{ answers: Map<string, GeoEntry>, failed: number }>}
 */
async function askService(points, options) {
  /** @type {Map<string, GeoEntry>} */
  const answers = new Map();
  let failed = 0;
  let failuresInARow = 0;
  await mapLimit(points, GEOCODE_CONCURRENCY, async (point) => {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) return;
    try {
      const body = await fetchJson(geolocationUrl(point.lon, point.lat), { timeoutMs: LOOKUP_TIMEOUT_MS, retries: 1, ...options });
      answers.set(point.key, parseLocation(body, point));
      failuresInARow = 0;
    } catch (err) {
      failed++;
      failuresInARow++;
      if (failuresInARow === MAX_FAILURES_IN_A_ROW) options.log?.warn('geocoding stopped for this run', { error: errorMessage(err) });
    }
  });
  return { answers, failed };
}

/**
 * The street and postcode of every point that is known, asking for at most `max` new ones (in
 * the order given: put the points that matter most first). With `prune` the cache is cut back
 * to the points of this call, so it does not keep what GIPOD no longer has.
 * @param {GeoPoint[]} points
 * @param {object} options
 * @param {string} options.cachePath
 * @param {boolean=} options.enabled     false: cache only
 * @param {number=} options.max
 * @param {boolean=} options.prune
 * @param {typeof fetch=} options.fetchImpl
 * @param {(ms: number) => Promise<void>=} options.sleep
 * @param {{ warn(m: string, f?: object): void }=} options.log
 * @returns {Promise<{ lookup: (lon: number, lat: number) => GeoEntry | undefined, stats: { points: number, cached: number, asked: number, failed: number, waiting: number } }>}
 */
export async function geocodePoints(points, { cachePath, enabled = true, max = DEFAULT_GEOCODE_MAX, prune = false, fetchImpl, sleep, log }) {
  const cache = readGeocodeCache(cachePath, log);
  /** @type {Map<string, GeoPoint & { key: string }>} */
  const wanted = new Map();
  for (const point of points) {
    const key = geocodeKey(point.lon, point.lat);
    if (!wanted.has(key)) wanted.set(key, { key, lon: point.lon, lat: point.lat });
  }
  const missing = [...wanted.values()].filter((point) => !cache.has(point.key));
  const toAsk = enabled ? missing.slice(0, Math.max(0, max)) : [];
  const { answers, failed } = toAsk.length > 0 ? await askService(toAsk, { fetchImpl, sleep, log }) : { answers: new Map(), failed: 0 };

  /** @type {Map<string, GeoEntry>} */
  const next = new Map();
  for (const [key, entry] of cache) if (!prune || wanted.has(key)) next.set(key, entry);
  for (const [key, entry] of answers) next.set(key, entry);
  if (answers.size > 0 || next.size !== cache.size) writeGeocodeCache(cachePath, next);

  return {
    lookup: (lon, lat) => next.get(geocodeKey(lon, lat)),
    stats: { points: wanted.size, cached: wanted.size - missing.length, asked: toAsk.length, failed, waiting: missing.length - answers.size },
  };
}
