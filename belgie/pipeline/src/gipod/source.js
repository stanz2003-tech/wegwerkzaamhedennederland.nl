/**
 * Source "gipod": every hindrance for motorised traffic or cyclists on Flemish streets.
 *
 * A full fetch is 40 MB over three layers and GIPOD changes by the hour, not by the minute, so
 * the finished items of a fetch are kept in `<cache>/last/gipod.json` and replayed for
 * `maxAgeMin` minutes. A replay returns the very same items (their state as of the fetch), so
 * every file made from GIPOD items alone is byte-identical and is not uploaded again.
 */

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeFileAtomic } from '../../../../pipeline/src/output.js';
import { toMinuteIso } from '../../../../pipeline/src/time.js';
import { geocodePoints } from '../geocode.js';
import { errorMessage } from '../http.js';
import { addDiversionRows } from './detour.js';
import { addZoneRows } from './group.js';
import { buildDraft, finalizeDraft } from './item.js';
import { diversionFilter, fetchLayer, GIPOD_WFS_URL, hindranceFilter, windowFilter } from './wfs.js';

export const SOURCE_NAME = 'gipod';
export const DEFAULT_MAX_AGE_MIN = 30;
export const HORIZON_DAYS = 30;
/** When GIPOD does not answer, the last fetch may stand in for this long. */
export const STALE_FALLBACK_MS = 6 * 60 * 60 * 1000;
export const SNAPSHOT_FILE = join('last', 'gipod.json');
export const GEOCODE_CACHE_FILE = 'geocode.json';
const SNAPSHOT_VERSION = 1;
const WFS_TIMEOUT_MS = 180_000;
const MINUTE_MS = 60_000;

/**
 * @typedef {object} GipodOptions
 * @property {number=} maxAgeMin     replay the last fetch when it is younger than this; 0 = always fetch
 * @property {boolean=} geocode      false: streets from the cache only
 * @property {number=} geocodeMax    new lookups per fetch
 * @property {(ms: number) => Promise<void>=} sleep
 */

/** @typedef {{ hinder: any[], omleiding: any[], inname: any[] }} GipodBundle */

/** @param {Record<string, number>} tally @param {string} key */
function count(tally, key) {
  tally[key] = (tally[key] ?? 0) + 1;
}

/**
 * @param {string} path
 * @returns {{ fetchedAt: number, meta: Record<string, any>, items: object[] } | undefined}
 */
export function readSnapshot(path) {
  if (!existsSync(path)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed?.version !== SNAPSHOT_VERSION || !Number.isFinite(parsed.fetchedAt) || !Array.isArray(parsed.items)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * The three layers from the live service, reduced page by page.
 * @param {number} nowMs
 * @param {import('../http.js').FetchJsonOptions} http
 */
async function fetchRows(nowMs, http) {
  /** @type {Map<number, import('./group.js').Hindrance>} */
  const hindrances = new Map();
  /** @type {Map<number, import('./detour.js').Diversion[]>} */
  const diversions = new Map();
  /** @type {Map<string, string>} */
  const workDescriptions = new Map();
  const stats = { rows: 0, noGeometry: 0, duplicates: 0, pages: 0 };
  const hinder = await fetchLayer({ layer: 'HINDER', filter: hindranceFilter(nowMs, HORIZON_DAYS) }, (features) => addStats(stats, addZoneRows(hindrances, features)), http);
  const omleiding = await fetchLayer({ layer: 'OMLEIDING', filter: diversionFilter(nowMs, HORIZON_DAYS) }, (features) => addDiversionRows(diversions, features), http);
  const wanted = new Set([...hindrances.values()].map((h) => h.parentId).filter((id) => id !== undefined));
  const inname = await fetchLayer(
    { layer: 'INNAME', filter: windowFilter(nowMs, HORIZON_DAYS, 'Start', 'End'), properties: ['GipodId', 'Description'] },
    (features) => addWorkDescriptions(workDescriptions, features, wanted),
    http,
  );
  return { hindrances, diversions, workDescriptions, stats: { ...stats, pages: hinder.pages + omleiding.pages + inname.pages } };
}

/** @param {{ rows: number, noGeometry: number, duplicates: number }} total @param {{ rows: number, noGeometry: number, duplicates: number }} page */
function addStats(total, page) {
  total.rows += page.rows;
  total.noGeometry += page.noGeometry;
  total.duplicates += page.duplicates;
}

/**
 * @param {Map<string, string>} into @param {any[]} features
 * @param {Set<string>=} wanted   keep only these ids (62,000 works are in the window, a few thousand are needed)
 */
function addWorkDescriptions(into, features, wanted) {
  for (const feature of features) {
    const id = feature?.properties?.GipodId;
    const description = feature?.properties?.Description;
    if (id === undefined || id === null || typeof description !== 'string' || description.length === 0) continue;
    if (wanted && !wanted.has(String(id))) continue;
    into.set(String(id), description);
  }
}

/**
 * The same structures from a local bundle `{ hinder, omleiding, inname }` (tests, offline runs).
 * @param {string} path
 */
function readBundle(path) {
  const bundle = /** @type {GipodBundle} */ (JSON.parse(readFileSync(path, 'utf8')));
  if (!Array.isArray(bundle?.hinder)) throw new Error('GIPOD bundle without "hinder" rows');
  const hindrances = new Map();
  const diversions = new Map();
  const workDescriptions = new Map();
  const stats = { ...addZoneRows(hindrances, bundle.hinder), pages: 0 };
  addDiversionRows(diversions, bundle.omleiding ?? []);
  addWorkDescriptions(workDescriptions, bundle.inname ?? []);
  return { hindrances, diversions, workDescriptions, stats };
}

/**
 * Hindrances → drafts, in id order, with the reasons for everything left out.
 * @param {Awaited<ReturnType<typeof fetchRows>>} rows
 * @param {import('./item.js').DraftContext} draftCtx
 */
function buildDrafts(rows, draftCtx) {
  /** @type {import('./item.js').Draft[]} */
  const drafts = [];
  /** @type {Record<string, number>} */
  const skipped = {};
  /** @type {Record<string, number>} */
  const unknownTypes = {};
  const placeholders = { kept: 0, dropped: 0 };
  for (const id of [...rows.hindrances.keys()].sort((a, b) => a - b)) {
    const built = buildDraft(/** @type {import('./group.js').Hindrance} */ (rows.hindrances.get(id)), draftCtx);
    if (built.placeholder) placeholders[built.placeholder]++;
    if (built.skip) count(skipped, built.skip);
    if (built.skip !== 'ended' && built.skip !== 'future' && built.skip !== 'invalid') for (const label of built.unknown) count(unknownTypes, label);
    if (built.draft) drafts.push(built.draft);
  }
  return { drafts, skipped, unknownTypes, placeholders };
}

/**
 * Whose street is asked first when the budget is short: what is in force now, heaviest first.
 * @param {import('./item.js').Draft[]} drafts
 */
function byGeocodePriority(drafts) {
  const rank = (/** @type {any} */ item) => (item.state === 'active' ? 0 : 10) - item.props.sev;
  return [...drafts].sort((a, b) => rank(a.item) - rank(b.item) || (/** @type {any} */ (a.item).id < /** @type {any} */ (b.item).id ? -1 : 1));
}

/**
 * @param {import('./item.js').Draft[]} drafts
 * @param {import('../pipeline.js').SourceContext} ctx
 * @param {{ enabled: boolean, max?: number, prune: boolean, sleep?: (ms: number) => Promise<void> }} options
 */
async function finalizeAll(drafts, ctx, options) {
  const points = byGeocodePriority(drafts).map((draft) => ({ lon: /** @type {any} */ (draft.item).mid[0], lat: /** @type {any} */ (draft.item).mid[1] }));
  const { lookup, stats } = await geocodePoints(points, {
    cachePath: join(ctx.cacheDir, GEOCODE_CACHE_FILE),
    enabled: options.enabled,
    max: options.max,
    prune: options.prune,
    fetchImpl: ctx.fetchImpl,
    sleep: options.sleep,
    log: ctx.log,
  });
  const items = drafts.map((draft) => {
    const item = /** @type {any} */ (draft.item);
    const [lon, lat] = item.mid;
    const entry = lookup(lon, lat);
    const place = ctx.registries.placeOf(entry?.z, lon, lat);
    // A postcode of the neighbouring municipality (a zone on the border) names the wrong place.
    const woonplaats = place && place.gemeente === item.props.gemeente ? place.naam : undefined;
    return finalizeDraft(draft, { street: entry?.s, woonplaats });
  });
  return { items, geocode: stats };
}

/**
 * @param {import('../pipeline.js').SourceContext} ctx
 * @param {GipodOptions} [options]
 * @returns {Promise<{ items: object[], meta: Record<string, any> }>}
 */
export async function loadGipod(ctx, options = {}) {
  const local = ctx.fromFile?.[SOURCE_NAME];
  const snapshotPath = join(ctx.cacheDir, SNAPSHOT_FILE);
  const snapshot = local ? undefined : readSnapshot(snapshotPath);
  const maxAgeMs = (options.maxAgeMin ?? DEFAULT_MAX_AGE_MIN) * MINUTE_MS;
  const age = snapshot ? ctx.nowMs - snapshot.fetchedAt : Number.POSITIVE_INFINITY;
  if (snapshot && age >= 0 && age < maxAgeMs) return { items: snapshot.items, meta: { ...snapshot.meta, reused: true } };

  let rows;
  try {
    rows = local ? readBundle(local) : await fetchRows(ctx.nowMs, { fetchImpl: ctx.fetchImpl, log: ctx.log, sleep: options.sleep, timeoutMs: WFS_TIMEOUT_MS });
  } catch (err) {
    if (snapshot && age >= 0 && age < STALE_FALLBACK_MS) {
      ctx.log.warn('gipod failed, replaying the last fetch', { error: errorMessage(err), ageMin: Math.round(age / MINUTE_MS) });
      return { items: snapshot.items, meta: { ...snapshot.meta, reused: true, stale: true, error: errorMessage(err) } };
    }
    throw err;
  }

  const built = buildDrafts(rows, { nowMs: ctx.nowMs, gemeenteOf: ctx.gemeenteOf, workDescriptions: rows.workDescriptions, diversions: rows.diversions });
  const { items, geocode } = await finalizeAll(built.drafts, ctx, { enabled: options.geocode !== false, max: options.geocodeMax, prune: !local, sleep: options.sleep });
  const meta = {
    url: GIPOD_WFS_URL,
    ok: true,
    publicationTime: toMinuteIso(ctx.nowMs),
    situations: rows.hindrances.size,
    rows: rows.stats.rows,
    pages: rows.stats.pages,
    noGeometry: rows.stats.noGeometry,
    duplicateRows: rows.stats.duplicates,
    items: items.length,
    skipped: built.skipped,
    placeholders: built.placeholders,
    unknownTypes: built.unknownTypes,
    geocode,
    reused: false,
  };
  if (!local) {
    mkdirSync(dirname(snapshotPath), { recursive: true });
    writeFileAtomic(snapshotPath, JSON.stringify({ version: SNAPSHOT_VERSION, fetchedAt: ctx.nowMs, meta, items }));
  }
  return { items, meta };
}
