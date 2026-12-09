/**
 * Road source "verkeerscentrum": what is happening now on the Flemish motorways and main roads
 * (DATEX II v3 of the Vlaams Verkeerscentrum, refreshed every minute, modellicentie gratis
 * hergebruik Vlaanderen v1.0). `load(ctx)` never throws: a failed download or a broken document
 * comes back as `meta.ok = false` with the reason, and no items.
 */

import { fetchFeed, openLocalFile } from '../../../../pipeline/src/fetch.js';
import { errorMessage, USER_AGENT } from '../http.js';
import { defaultRoadLookup } from '../wegen/index.js';
import { buildVcItem } from './item.js';
import { parseVcFeed } from './parse.js';

export const SOURCE_NAME = 'verkeerscentrum';
export const VC_URL = 'https://www.verkeerscentrum.be/uitwisseling/datex2v3full';

/**
 * What `load` reads from the orchestrator's context. Everything is optional.
 * @typedef {object} RoadSourceContext
 * @property {number=} nowMs                                   default: the clock
 * @property {typeof fetch=} fetchImpl                         default: global fetch
 * @property {Record<string, string>=} fromFile                source name → local file, for offline runs
 * @property {{ warn(m: string, f?: object): void, debug(m: string, f?: object): void }=} log
 * @property {((lon: number, lat: number) => { naam: string, prov?: string, provCode?: string } | undefined)=} gemeenteOf
 * @property {{ matchRoad: (geometry: object) => import('../wegen/index.js').RoadHit | undefined }=} roads   default: the committed road lines
 * @property {(ms: number) => Promise<void>=} sleep             between download retries (tests)
 */

/**
 * The Dutch `fetchFeed` sends its own User-Agent; this source identifies itself neutrally.
 * @param {typeof fetch} fetchImpl
 * @param {string} userAgent
 * @returns {typeof fetch}
 */
export function withUserAgent(fetchImpl, userAgent = USER_AGENT) {
  return (url, init = {}) => fetchImpl(url, { ...init, headers: { ...(init.headers ?? {}), 'user-agent': userAgent } });
}

/**
 * @param {RoadSourceContext} ctx
 * @returns {Promise<{ stream?: AsyncIterable<string>, error?: string }>}
 */
async function openFeed(ctx) {
  const local = ctx.fromFile?.[SOURCE_NAME];
  if (local) return { stream: openLocalFile(local) };
  const res = await fetchFeed(VC_URL, { fetchImpl: withUserAgent(ctx.fetchImpl ?? fetch), log: ctx.log, sleep: ctx.sleep });
  return res.status === 'ok' && res.stream ? { stream: res.stream } : { error: res.error ?? `unexpected status ${res.status}` };
}

/** @param {string | undefined} time */
function isoOrUndefined(time) {
  const ms = time ? Date.parse(time) : Number.NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace('.000Z', 'Z') : undefined;
}

/** @param {Record<string, number>} tally @param {string} key */
function count(tally, key) {
  return { ...tally, [key]: (tally[key] ?? 0) + 1 };
}

/**
 * @param {RoadSourceContext} [ctx]
 * @returns {Promise<{ items: object[], meta: object }>}
 */
export async function loadVerkeerscentrum(ctx = {}) {
  const base = { url: VC_URL, ok: false, situations: 0, unknownTypes: {} };
  try {
    const feed = await openFeed(ctx);
    if (!feed.stream) return { items: [], meta: { ...base, error: feed.error } };
    const itemCtx = { nowMs: ctx.nowMs ?? Date.now(), roads: ctx.roads ?? defaultRoadLookup(), gemeenteOf: ctx.gemeenteOf };
    /** @type {object[]} */
    const items = [];
    let unknownTypes = {};
    let skipped = {};
    let dropped = 0;
    const parsed = await parseVcFeed(feed.stream, (situation) => {
      const built = buildVcItem(situation, itemCtx);
      for (const type of built.unknown) unknownTypes = count(unknownTypes, type);
      dropped += built.dropped;
      if (built.item) items.push(built.item);
      else if (built.skip) skipped = count(skipped, built.skip);
    });
    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const withRoad = items.filter((i) => i.props.road).length;
    return {
      items,
      meta: { url: VC_URL, ok: true, publicationTime: isoOrUndefined(parsed.publicationTime), situations: parsed.count, unknownTypes, skipped, droppedGeometries: dropped, withRoad },
    };
  } catch (err) {
    ctx.log?.warn('verkeerscentrum failed', { error: errorMessage(err) });
    return { items: [], meta: { ...base, error: errorMessage(err) } };
  }
}

export const verkeerscentrumSource = Object.freeze({ name: SOURCE_NAME, load: loadVerkeerscentrum });
