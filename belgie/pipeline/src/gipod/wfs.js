/**
 * The GIPOD WFS (`https://geo.api.vlaanderen.be/GIPOD/wfs`, GeoServer, no key): request URLs, the
 * server-side filters and paging. One request returns at most 10,000 rows and `resultType=hits`
 * is capped at the same number, so the only way to get everything is to page with `startIndex`
 * until a page comes back short.
 *
 * Which layers (checked against the live service on 2026-12-07):
 *   HINDER     one row per zone with its polygon, `Consequences` (the labels joined by ";"),
 *              `HindranceConsequenceOf` (…/works/, …/groundworks/ or …/events/<id>), description,
 *              owner, start, end and last-modified. Everything an item needs, once per zone.
 *              HINDERGEVOLG repeats the polygon for every consequence (10,000 rows = 32 MB) and
 *              lacks `HindranceConsequenceOf`, so it is not used.
 *   OMLEIDING  one row per detour with its line and the audiences joined in `Consequences`.
 *   INNAME     works, groundworks and events; only `GipodId` and `Description` are read, for
 *              the description of the work a hindrance belongs to.
 */

import { fetchJson } from '../http.js';
import { MOTOR_DIVERSION, RELEVANCE_PATTERNS } from './taxonomy.js';

export const GIPOD_WFS_URL = 'https://geo.api.vlaanderen.be/GIPOD/wfs';
export const PAGE_SIZE = 10_000;
/** A run that needs more pages than this is not looking at the GIPOD we know (≈ 2 + 1 + 7). */
export const MAX_PAGES = 40;
/** Ended longer ago than this: not shown any more (same grace as the Dutch pipeline). */
export const ENDED_GRACE_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** @param {number} ms */
function isoSeconds(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * "Still running, or starting within the horizon", on the given start and end attributes.
 * @param {number} nowMs @param {number} horizonDays @param {string} startField @param {string} endField
 */
export function windowFilter(nowMs, horizonDays, startField, endField) {
  return `${endField} >= '${isoSeconds(nowMs - ENDED_GRACE_MS)}' AND ${startField} <= '${isoSeconds(nowMs + horizonDays * DAY_MS)}'`;
}

/**
 * Zones in the time window with at least one consequence for motorised traffic or cyclists.
 * @param {number} nowMs @param {number} horizonDays
 */
export function hindranceFilter(nowMs, horizonDays) {
  const relevant = RELEVANCE_PATTERNS.map((pattern) => `Consequences LIKE '%${pattern}%'`).join(' OR ');
  return `${windowFilter(nowMs, horizonDays, 'HindranceStart', 'HindranceEnd')} AND (${relevant})`;
}

/**
 * Detours for motorised traffic of hindrances in the time window.
 * @param {number} nowMs @param {number} horizonDays
 */
export function diversionFilter(nowMs, horizonDays) {
  return `${windowFilter(nowMs, horizonDays, 'HindranceStart', 'HindranceEnd')} AND Consequences LIKE '%${MOTOR_DIVERSION}%'`;
}

/**
 * @param {object} request
 * @param {string} request.layer          "HINDER", "OMLEIDING", "INNAME"
 * @param {string=} request.filter        CQL
 * @param {string[]=} request.properties  attributes to return; omit for all, geometry included
 * @param {number=} request.startIndex
 * @param {number=} request.pageSize
 */
export function wfsUrl({ layer, filter, properties, startIndex = 0, pageSize = PAGE_SIZE }) {
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: `GIPOD:${layer}`,
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    count: String(pageSize),
    startIndex: String(startIndex),
  });
  if (properties) params.set('propertyName', properties.join(','));
  if (filter) params.set('CQL_FILTER', filter);
  return `${GIPOD_WFS_URL}?${params.toString()}`;
}

/**
 * Every feature of a layer that matches the filter, page by page. `onPage` gets each page as it
 * arrives, so the caller can reduce the rows and let go of the 25 MB of JSON before the next one.
 * @param {Parameters<typeof wfsUrl>[0]} request
 * @param {(features: any[]) => void} onPage
 * @param {import('../http.js').FetchJsonOptions} [options]
 * @returns {Promise<{ rows: number, pages: number }>}
 */
export async function fetchLayer(request, onPage, options = {}) {
  const pageSize = request.pageSize ?? PAGE_SIZE;
  let rows = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = /** @type {any} */ (await fetchJson(wfsUrl({ ...request, pageSize, startIndex: page * pageSize }), options));
    if (!body || !Array.isArray(body.features)) throw new Error(`GIPOD ${request.layer}: answer without features`);
    onPage(body.features);
    rows += body.features.length;
    if (body.features.length < pageSize) return { rows, pages: page + 1 };
  }
  throw new Error(`GIPOD ${request.layer}: more than ${MAX_PAGES} pages`);
}
