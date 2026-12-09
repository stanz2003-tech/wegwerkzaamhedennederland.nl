/**
 * Road source "awv": planned and running works of the Agentschap Wegen en Verkeer on regional
 * roads and motorways (open data, modellicentie gratis hergebruik Vlaanderen v1.0). Two layers of
 * one WFS: `awv:Werf_Innames` (what is taken of the road, when) and
 * `awv:Werf_Lokale_omleidingen` (the detour lines). `load(ctx)` never throws.
 *
 * Checked on 2026-12-08:
 *  - `CQL_FILTER` works on dates and status; the filter below gave 2,288 → about 940 innames;
 *  - `srsName=EPSG:4326` works but the server rounds to three decimals (about 100 m), so the
 *    geometry is asked in EPSG:31370 (millimetres) and converted here;
 *  - the response is not paged (numberMatched = numberReturned).
 */

import { readFile } from 'node:fs/promises';
import { UPCOMING_DAYS } from '../../../../pipeline/src/time.js';
import { errorMessage, fetchJson, mapLimit } from '../http.js';
import { defaultRoadLookup } from '../wegen/index.js';
import { detoursByInname } from './detour.js';
import { acceptInname, buildAwvItem, innameIdOf } from './item.js';
import { brusselsLocalIso } from './time.js';
import { EXCLUDED_STATUSES } from './verdict.js';

export const SOURCE_NAME = 'awv';
/** Key in `ctx.fromFile` for a saved `Werf_Lokale_omleidingen` response (optional). */
export const DETOURS_FILE_KEY = 'awv-omleidingen';
export const AWV_WFS = 'https://opendata.apps.mow.vlaanderen.be/opendata-geoserver/awv/wfs';
const INNAMES_LAYER = 'awv:Werf_Innames';
const DETOURS_LAYER = 'awv:Werf_Lokale_omleidingen';
const DAY_MS = 86_400_000;
/** Inname ids per detour request: keeps the URL under 4 kB. */
const DETOUR_BATCH = 80;
const DETOUR_CONCURRENCY = 3;

/** @param {string} layer @param {string} cql */
function wfsUrl(layer, cql) {
  return `${AWV_WFS}?service=WFS&version=2.0.0&request=GetFeature&typeNames=${layer}&outputFormat=application/json&CQL_FILTER=${encodeURIComponent(cql)}`;
}

/**
 * Innames that end after now and start within 30 days, without the statuses that are never
 * published. The layer's timestamps are Belgian local time, so the bounds are too.
 * @param {number} nowMs
 */
export function innamesUrl(nowMs) {
  const statuses = EXCLUDED_STATUSES.map((s) => `'${s}'`).join(',');
  return wfsUrl(INNAMES_LAYER, `Inname_tot_datum >= '${brusselsLocalIso(nowMs)}' AND Inname_van_datum <= '${brusselsLocalIso(nowMs + UPCOMING_DAYS * DAY_MS)}' AND Status NOT IN (${statuses})`);
}

/** @param {string[]} innameIds uuids */
export function detoursUrl(innameIds) {
  return wfsUrl(DETOURS_LAYER, `Inname_ID IN (${innameIds.map((id) => `'${id.replace(/[^0-9a-f-]/gi, '')}'`).join(',')})`);
}

/** @param {unknown} body @returns {{ features: any[], timeStamp?: string, numberMatched?: number }} */
function asCollection(body) {
  const fc = /** @type {any} */ (body);
  if (!fc || !Array.isArray(fc.features)) throw new Error('not a GeoJSON FeatureCollection');
  return fc;
}

/** @param {string} path */
async function readCollectionFile(path) {
  return asCollection(JSON.parse(await readFile(path, 'utf8')));
}

/** @param {import('../road-sources.js').RoadSourceContext} ctx */
function fetchOptions(ctx) {
  return { fetchImpl: ctx.fetchImpl, log: ctx.log, sleep: ctx.sleep };
}

/**
 * The detour rows for the given innames. Offline runs read them from a file or do without.
 * @param {import('../road-sources.js').RoadSourceContext} ctx
 * @param {string[]} innameIds
 * @returns {Promise<any[]>}
 */
async function readDetours(ctx, innameIds) {
  if (ctx.fromFile?.[SOURCE_NAME]) {
    const file = ctx.fromFile[DETOURS_FILE_KEY];
    return file ? (await readCollectionFile(file)).features : [];
  }
  /** @type {string[][]} */
  const batches = [];
  for (let i = 0; i < innameIds.length; i += DETOUR_BATCH) batches.push(innameIds.slice(i, i + DETOUR_BATCH));
  const pages = await mapLimit(batches, DETOUR_CONCURRENCY, async (batch) => asCollection(await fetchJson(detoursUrl(batch), fetchOptions(ctx))).features);
  return pages.flat();
}

/** @param {Record<string, number>} tally @param {string} key */
function count(tally, key) {
  return { ...tally, [key]: (tally[key] ?? 0) + 1 };
}

/** @param {unknown} time */
function isoOrUndefined(time) {
  const ms = typeof time === 'string' ? Date.parse(time) : Number.NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/**
 * @param {any[]} features
 * @param {import('./item.js').AwvContext} itemCtx
 */
function buildItems(features, itemCtx) {
  /** @type {Map<string, any>} */
  const byId = new Map();
  let unknownTypes = {};
  let skipped = {};
  let statuses = {};
  for (const feature of features) {
    const status = String(feature?.properties?.Status ?? 'null');
    statuses = count(statuses, status);
    const built = buildAwvItem(feature, itemCtx);
    for (const type of built.unknown) unknownTypes = count(unknownTypes, type);
    if (built.skip === 'unknownStatus') unknownTypes = count(unknownTypes, `Status:${status}`);
    if (built.skip) skipped = count(skipped, built.skip);
    else if (byId.has(built.item.id)) skipped = count(skipped, 'duplicate');
    else byId.set(built.item.id, built.item);
  }
  const items = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { items, unknownTypes, skipped, statuses };
}

/**
 * @param {import('../road-sources.js').RoadSourceContext} [ctx]
 * @returns {Promise<{ items: object[], meta: object }>}
 */
export async function loadAwv(ctx = {}) {
  const nowMs = ctx.nowMs ?? Date.now();
  const url = `${AWV_WFS}?typeNames=${INNAMES_LAYER}`;
  try {
    const local = ctx.fromFile?.[SOURCE_NAME];
    const fc = local ? await readCollectionFile(local) : asCollection(await fetchJson(innamesUrl(nowMs), fetchOptions(ctx)));
    const wanted = fc.features.filter((f) => !acceptInname(f, nowMs).skip).map(innameIdOf);
    /** @type {{ rows: any[], error?: string }} */
    const detours = await readDetours(ctx, wanted).then(
      (rows) => ({ rows }),
      (err) => ({ rows: [], error: errorMessage(err) }),
    );
    if (detours.error) ctx.log?.warn('awv detours failed, items go without', { error: detours.error });
    const built = buildItems(fc.features, { nowMs, roads: ctx.roads ?? defaultRoadLookup(), detours: detoursByInname(detours.rows), gemeenteOf: ctx.gemeenteOf });
    const meta = {
      url,
      ok: true,
      publicationTime: isoOrUndefined(fc.timeStamp),
      situations: fc.features.length,
      unknownTypes: built.unknownTypes,
      skipped: built.skipped,
      statuses: built.statuses,
      withRoad: built.items.filter((i) => i.props.road).length,
      withDetour: built.items.filter((i) => i.detail.detourGeom).length,
      ...(detours.error ? { detourError: detours.error } : {}),
      ...(typeof fc.numberMatched === 'number' && fc.numberMatched > fc.features.length ? { truncated: fc.numberMatched } : {}),
    };
    return { items: built.items, meta };
  } catch (err) {
    ctx.log?.warn('awv failed', { error: errorMessage(err) });
    return { items: [], meta: { url, ok: false, situations: 0, unknownTypes: {}, error: errorMessage(err) } };
  }
}

export const awvSource = Object.freeze({ name: SOURCE_NAME, load: loadAwv });
