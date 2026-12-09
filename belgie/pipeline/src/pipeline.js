/**
 * Orchestrator of the Belgian pipeline: GIPOD plus every source of `road-sources.js` → the files
 * of the data contract. A road source that fails is replaced by its last good items for a while
 * (road-snapshot.js), then left out; GIPOD below its floor stops the run with exit 2, so the last
 * good data stays online.
 */

import { toMinuteIso, UPCOMING_DAYS } from '../../../pipeline/src/time.js';
import { silentLogger } from '../../../pipeline/src/log.js';
import { overlapsInTime, saysAsMuch, withoutDoubles } from './doubles.js';
import { loadGipod, SOURCE_NAME as GIPOD } from './gipod/source.js';
import { GIPOD_WFS_URL } from './gipod/wfs.js';
import { errorMessage } from './http.js';
import { writeOutputs } from './output.js';
import { loadRegistries } from './registries.js';
import { loadRoadSnapshot, saveRoadSnapshot } from './road-snapshot.js';
import { roadSources } from './road-sources.js';
import { withPinnedId } from './shard-pin.js';
import { cleanText } from './text.js';

/**
 * What every source gets.
 * @typedef {object} SourceContext
 * @property {number} nowMs                                   the moment of the run (`--now`)
 * @property {typeof fetch} fetchImpl
 * @property {string} cacheDir                                `--cache`; `<cacheDir>/last/` is not committed
 * @property {Record<string, string>} fromFile                source name → local file (`--from-file name=path`)
 * @property {{ debug(m: string, f?: object): void, info(m: string, f?: object): void, warn(m: string, f?: object): void, error(m: string, f?: object): void }} log
 * @property {import('./registries.js').Registries} registries   `{ gemeenten, woonplaatsen, wegen, gemeenteOf, placeOf }`
 * @property {(lon: number, lat: number) => import('./registries.js').Gemeente | undefined} gemeenteOf   `{ code, naam, slug, prov, provCode, lon, lat }`
 */

/**
 * @typedef {object} SourceResult
 * @property {object[]} items   items of the contract; an item may carry a top-level `gipodId` (the GIPOD id of the
 *                              work it describes): it is then left out when GIPOD publishes that work with a verdict
 * @property {Record<string, any>} meta                       `SourceMeta`: `{ url, ok, situations, error?, publicationTime?, unknownTypes? }`
 */

/**
 * @typedef {object} RunOptions
 * @property {string} outDir
 * @property {string=} cacheDir
 * @property {string=} now                ISO; default: the clock
 * @property {Record<string, string>=} fromFile
 * @property {boolean=} geocode           false: streets from the cache only
 * @property {number=} geocodeMax
 * @property {number=} gipodMaxAgeMin     replay the last GIPOD fetch when younger; 0 = always fetch
 * @property {boolean=} verbose
 * @property {typeof fetch=} fetchImpl
 * @property {SourceContext['log']=} log
 * @property {import('./registries.js').Registries=} registries
 * @property {readonly { name: string, load: (ctx: SourceContext) => Promise<SourceResult> }[]=} sources   default: `roadSources`
 * @property {number=} gipodFloor
 * @property {(ms: number) => Promise<void>=} sleep
 */

export const CATEGORIES = Object.freeze(['werk', 'afsluiting', 'file', 'incident', 'brug', 'evenement', 'overig']);
/**
 * Fewer GIPOD items than this is not Flanders on an ordinary day but a broken answer: on
 * 2026-12-07 there were about 15,000. A run from a local file has no floor.
 */
export const GIPOD_FLOOR = 4000;
/** Sources whose items change by the minute: their details are kept in one shard (shard-pin.js). */
export const PINNED_SOURCES = Object.freeze(['verkeerscentrum']);
/** Sources whose planned items make way for an item of another source about the same work (doubles.js). */
export const YIELDING_SOURCES = Object.freeze(['verkeerscentrum']);
/** Free text of an item's detail, cleaned once more for every road source. */
const FREE_TEXT_FIELDS = Object.freeze(['desc', 'detour', 'gevolg']);
export const DEFAULT_CACHE_DIR = 'cache';
const RSS_SAMPLE_MS = 250;
const MB = 1024 * 1024;

/** Peak resident memory of the run, sampled. */
function rssSampler() {
  let peak = process.memoryUsage().rss;
  const sample = () => {
    peak = Math.max(peak, process.memoryUsage().rss);
  };
  const timer = setInterval(sample, RSS_SAMPLE_MS);
  timer.unref();
  return {
    peakMb: () => {
      sample();
      return Math.round(peak / MB);
    },
    stop: () => clearInterval(timer),
  };
}

/** @param {unknown} item */
function isItem(item) {
  const i = /** @type {any} */ (item);
  return (
    typeof i?.id === 'string' &&
    (i.role === 'planning' || i.role === 'live') &&
    (i.state === 'active' || i.state === 'upcoming') &&
    typeof i.cat === 'string' &&
    typeof i.geometry?.type === 'string' &&
    Array.isArray(i.mid) &&
    Number.isFinite(i.mid[0]) &&
    Number.isFinite(i.mid[1]) &&
    typeof i.props?.title === 'string' &&
    typeof i.props?.start === 'string' &&
    typeof i.detail?.upd === 'string'
  );
}

/**
 * Insert `entries` after key `after`, or at the end when the key is missing.
 * @param {Record<string, unknown>} obj @param {string} after @param {Record<string, unknown>} entries
 */
function insertAfter(obj, after, entries) {
  if (!Object.hasOwn(obj, after)) return { ...obj, ...entries };
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    out[key] = value;
    if (key === after) Object.assign(out, entries);
  }
  return out;
}

/**
 * An item of a road source that lacks its municipality gets it from its centre.
 * @param {any} item @param {SourceContext['gemeenteOf']} gemeenteOf
 */
function withPlace(item, gemeenteOf) {
  if (item.props.gemeente && item.provCode) return item;
  const place = gemeenteOf(item.mid[0], item.mid[1]);
  if (!place) return item;
  const props = item.props.gemeente ? item.props : insertAfter(item.props, Object.hasOwn(item.props, 'roadType') ? 'roadType' : 'title', { gemeente: place.naam, prov: place.prov });
  return { ...item, provCode: item.provCode ?? place.provCode, props };
}

/**
 * Whatever a source did with its texts: no e-mail address, phone number or contact person leaves
 * the pipeline. The cleaning is the same for every source and changes nothing in a clean text.
 * @param {any} item
 */
function withCleanText(item) {
  const entries = Object.entries(item.detail).flatMap(([key, value]) => {
    if (!FREE_TEXT_FIELDS.includes(key) || typeof value !== 'string') return [[key, value]];
    const clean = cleanText(value);
    return clean === undefined ? [] : [[key, clean]];
  });
  return { ...item, detail: Object.fromEntries(entries) };
}

/**
 * Run one road source. Whatever goes wrong, the answer is a result: a failed source has no items.
 * @param {{ name: string, load: (ctx: SourceContext) => Promise<SourceResult> }} source
 * @param {SourceContext} ctx
 * @returns {Promise<SourceResult & { invalid: number }>}
 */
async function loadRoadSource(source, ctx) {
  try {
    const result = await source.load(ctx);
    const all = Array.isArray(result?.items) ? result.items : [];
    const valid = all.filter(isItem).map((item) => withCleanText(withPlace(item, ctx.gemeenteOf)));
    const items = PINNED_SOURCES.includes(source.name) ? valid.map((item) => withPinnedId(item)) : valid;
    return { items, meta: { situations: items.length, ...result?.meta }, invalid: all.length - valid.length };
  } catch (err) {
    ctx.log.warn('source failed', { source: source.name, error: errorMessage(err) });
    return { items: [], meta: { url: '', ok: false, situations: 0, error: errorMessage(err) }, invalid: 0 };
  }
}

/**
 * A road source, with its last good items standing in when it fails (road-snapshot.js). The meta
 * of a stand-in run keeps `ok: false` and the error, and says `stale: true` and how old the items are.
 * @param {{ name: string, load: (ctx: SourceContext) => Promise<SourceResult> }} source
 * @param {SourceContext} ctx
 * @returns {Promise<SourceResult & { invalid: number }>}
 */
async function runRoadSource(source, ctx) {
  const result = await loadRoadSource(source, ctx);
  if (result.meta.ok !== false) {
    try {
      saveRoadSnapshot(ctx.cacheDir, source.name, ctx.nowMs, result.items);
    } catch (err) {
      ctx.log.warn('could not keep the last items of a source', { source: source.name, error: errorMessage(err) });
    }
    return result;
  }
  const last = loadRoadSnapshot(ctx.cacheDir, source.name, ctx.nowMs);
  if (!last) return result;
  ctx.log.warn('source failed, its last items stand in', { source: source.name, ageMin: last.ageMin });
  return { ...result, items: last.items, meta: { ...result.meta, stale: true, staleAgeMin: last.ageMin, situations: last.items.length } };
}

/**
 * One work, one item (belgie/README.md, "AWV Werf → item"): a road-source item that names the
 * GIPOD work it describes (`gipodId`) is left out when GIPOD already publishes a hindrance of
 * that work that says at least as much, for the same vehicles, in an overlapping period
 * (doubles.js `saysAsMuch`, `overlapsInTime`). Its road number goes to those GIPOD items, which
 * have none, also when the road-source item stays.
 * @param {any[]} published   items so far (GIPOD items carry `parentId`, the id of their work)
 * @param {any[]} incoming    items of a road source
 * @returns {{ published: any[], kept: any[], merged: number }}
 */
export function mergeDescribedWorks(published, incoming) {
  /** @type {Map<string, any[]>} */
  const byWork = new Map();
  for (const item of published) {
    if (item.parentId === undefined || item.props.imp === 'onbekend') continue;
    byWork.set(String(item.parentId), [...(byWork.get(String(item.parentId)) ?? []), item]);
  }
  /** @type {Map<string, { road: string, roadType: string }>} */
  const roadFor = new Map();
  const kept = incoming.filter((item) => {
    const twins = item.gipodId === undefined ? undefined : byWork.get(String(item.gipodId));
    if (!twins) return true;
    for (const twin of twins) if (item.props.road && !roadFor.has(twin.id)) roadFor.set(twin.id, { road: item.props.road, roadType: item.props.roadType });
    return !twins.some((twin) => saysAsMuch(twin, item) && overlapsInTime(twin, item));
  });
  const withRoad = published.map((item) => {
    const hit = roadFor.get(item.id);
    if (!hit || item.props.road) return item;
    const { roadType: _local, ...rest } = item.props;
    return { ...item, props: insertAfter(rest, 'title', { road: hit.road, roadType: hit.roadType }) };
  });
  return { published: withRoad, kept, merged: incoming.length - kept.length };
}

/** @param {any[]} items */
function countByCat(items) {
  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(CATEGORIES.map((cat) => [cat, 0]));
  for (const item of items) counts[item.cat] = (counts[item.cat] ?? 0) + 1;
  return counts;
}

/** @param {Record<string, any>} sources */
function mergedUnknownTypes(sources) {
  /** @type {Record<string, number>} */
  const merged = {};
  for (const name of Object.keys(sources)) {
    for (const [type, n] of Object.entries(sources[name]?.unknownTypes ?? {})) merged[type] = (merged[type] ?? 0) + Number(n);
  }
  return merged;
}

/** @param {any[]} items */
function byId(items) {
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * GIPOD, then the road sources one after the other.
 * @param {SourceContext} ctx @param {RunOptions} options
 */
async function loadSources(ctx, options) {
  /** @type {Record<string, any>} */
  const sourcesMeta = {};
  /** @type {any[]} */
  let items = [];
  let invalid = 0;
  try {
    const gipod = await loadGipod(ctx, { maxAgeMin: options.gipodMaxAgeMin, geocode: options.geocode, geocodeMax: options.geocodeMax, sleep: options.sleep });
    items = gipod.items;
    sourcesMeta[GIPOD] = gipod.meta;
  } catch (err) {
    ctx.log.error('gipod failed', { error: errorMessage(err) });
    sourcesMeta[GIPOD] = { url: GIPOD_WFS_URL, ok: false, situations: 0, items: 0, error: errorMessage(err) };
  }
  const seen = new Set(items.map((item) => item.id));
  /** @type {Map<string, string>} */
  const yielding = new Map();
  let merged = 0;
  for (const source of options.sources ?? roadSources) {
    const result = await runRoadSource(source, ctx);
    const fresh = result.items.filter((/** @type {any} */ item) => !seen.has(item.id));
    for (const item of fresh) seen.add(item.id);
    const described = mergeDescribedWorks(items, fresh);
    items = [...described.published, ...described.kept];
    merged += described.merged;
    invalid += result.invalid + (result.items.length - fresh.length);
    sourcesMeta[source.name] = described.merged > 0 ? { ...result.meta, mergedIntoGipod: described.merged } : result.meta;
    if (YIELDING_SOURCES.includes(source.name)) for (const item of described.kept) yielding.set(item.id, source.name);
  }
  const single = withoutDoubles(items, new Set(yielding.keys()));
  for (const id of single.doubles) {
    const name = /** @type {string} */ (yielding.get(id));
    sourcesMeta[name] = { ...sourcesMeta[name], doubles: Number(sourcesMeta[name].doubles ?? 0) + 1 };
  }
  return { items: single.items, sourcesMeta, invalid, merged, doubles: single.doubles.length };
}

/**
 * @param {RunOptions} options
 * @returns {Promise<{ exitCode: 0 | 1 | 2, summary: string, meta?: Record<string, any> }>}
 */
export async function runPipeline(options) {
  const startedAt = Date.now();
  const sampler = rssSampler();
  try {
    const nowMs = options.now ? Date.parse(options.now) : Date.now();
    if (!Number.isFinite(nowMs)) return { exitCode: 1, summary: `error --now is not a date: ${options.now}` };
    const log = options.log ?? silentLogger;
    const registries = options.registries ?? loadRegistries();
    /** @type {SourceContext} */
    const ctx = { nowMs, fetchImpl: options.fetchImpl ?? fetch, cacheDir: options.cacheDir ?? DEFAULT_CACHE_DIR, fromFile: options.fromFile ?? {}, log, registries, gemeenteOf: registries.gemeenteOf };

    const { items, sourcesMeta, invalid, merged, doubles } = await loadSources(ctx, options);
    const failed = Object.keys(sourcesMeta).filter((name) => sourcesMeta[name].ok !== true);
    if (failed.length === Object.keys(sourcesMeta).length) {
      return { exitCode: 1, summary: `error all sources failed: ${failed.map((name) => `${name}=${sourcesMeta[name].error ?? 'unknown'}`).join(' ')}` };
    }
    const gipodItems = Number(sourcesMeta[GIPOD].items ?? 0);
    const floor = ctx.fromFile[GIPOD] ? 1 : options.gipodFloor ?? GIPOD_FLOOR;
    if (gipodItems < floor) {
      return { exitCode: 2, summary: `invalid validation floor failed: ${GIPOD}=${gipodItems}<${floor}${sourcesMeta[GIPOD].error ? ` (${sourcesMeta[GIPOD].error})` : ''}` };
    }

    const actueel = byId(items.filter((item) => item.role === 'planning' && item.state === 'active'));
    const gepland = byId(items.filter((item) => item.role === 'planning' && item.state === 'upcoming'));
    const live = byId(items.filter((item) => item.role === 'live'));
    const dropped = invalid + Object.keys(sourcesMeta).reduce((sum, name) => sum + Number(sourcesMeta[name].dropped ?? 0), 0);
    /** @type {Record<string, any>} */
    const meta = {
      sources: sourcesMeta,
      counts: countByCat([...actueel, ...live]),
      upcoming: countByCat(gepland),
      dropped,
      merged,
      doubles,
      unknownTypes: mergedUnknownTypes(sourcesMeta),
      horizon: { days: UPCOMING_DAYS, until: toMinuteIso(nowMs + UPCOMING_DAYS * 24 * 60 * 60 * 1000) },
      runMs: Date.now() - startedAt,
      peakRssMb: sampler.peakMb(),
    };
    try {
      writeOutputs({ outDir: options.outDir, generated: /** @type {string} */ (toMinuteIso(nowMs)), actueel, gepland, live, roads: registries.wegen, gemeenten: registries.gemeenten, meta });
    } catch (err) {
      return { exitCode: 1, summary: `error writing outputs: ${errorMessage(err)}` };
    }
    const unknown = Object.keys(meta.unknownTypes).length;
    const summary =
      `ok active=${actueel.length} upcoming=${gepland.length} live=${live.length} dropped=${dropped} merged=${merged} unknownTypes=${unknown} ` +
      `gipod=${sourcesMeta[GIPOD].reused ? 'reused' : 'fetched'}${failed.length > 0 ? ` failed=${failed.join(',')}` : ''} ms=${Date.now() - startedAt} rssMb=${sampler.peakMb()}`;
    return { exitCode: 0, summary, meta };
  } finally {
    sampler.stop();
  }
}
