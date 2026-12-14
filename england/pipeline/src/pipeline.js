/**
 * One run: restore the permit state, read what is new from the receiver, fetch National Highways
 * and TfL, turn everything into items and write the data files (docs/spec.md §2).
 *
 * Exit codes: 0 ok · 1 the output cannot be written · 2 validation floor: so few Street Manager
 * items that the state must have been lost; nothing is published and nothing is saved, so the
 * last good files stay online and the next run reads the same messages again.
 *
 * What the state folder holds between runs (the workflow keeps it in R2 under `_state/`):
 *   permits.ndjson.gz  the latest record of every permit (state.js)
 *   cursor.json        where the receiver is to continue
 *   nh.json, tfl.json  the last good download of each feed, to stand in when it is down
 *   meta.json          the meta of the last run (when the road and area files and the minor
 *                      works were last due for upload)
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGeography } from './geography.js';
import { silentLogger } from './log.js';
import { fetchNhFeatures, NH_URL, nhItems } from './nh.js';
import { writeFileAtomic, writeOutputs } from './output.js';
import { fetchPermitRecords } from './receiver.js';
import { loadState, saveState } from './state.js';
import { applyRecord, PLANNED_DAYS, permitToItem, TRAFFIC_MANAGEMENT } from './street-manager.js';
import { fetchTflDisruptions, TFL_URL, tflItems } from './tfl.js';
import { DAY_MS, toMinuteIso, toMs } from './time.js';

/** @typedef {import('./item.js').Item} Item */
/** @typedef {import('./street-manager.js').PermitRecord} PermitRecord */
/** @typedef {import('./street-manager.js').Tombstone} Tombstone */
/** @typedef {{ url: string, ok: boolean, situations: number, items?: number, gap?: boolean, reused?: boolean, fetched?: string, error?: string, messages?: number, complete?: boolean, days?: number }} SourceMeta */

const STATIC = (/** @type {string} */ name) => fileURLToPath(new URL(`../static/${name}`, import.meta.url));
const HOUR_MS = 60 * 60 * 1000;
/** The National Highways list changes once a day; a download younger than this is reused. */
const NH_FRESH_MS = HOUR_MS;
/** How long the last National Highways list stands in when the feed is down. */
const NH_STAND_IN_MS = 36 * HOUR_MS;
/** TfL is about now: its last list stands in for an hour at most. */
const TFL_STAND_IN_MS = HOUR_MS;
/**
 * How often the uploader sends the files that change on nearly every run but are not about the
 * next twenty minutes. R2's free tier is one million writes a month for the whole account, and
 * the Dutch site used 610,000 of it in December 2026 (spec §6). Measured on the November archive:
 * at the morning peak about 100 of the 153 area files change every 20 minutes and 139 in an hour.
 *   entities: roads/ and gemeenten/, the files of the road and area pages (and place pages)
 *   minor:    minor/, the small works per area, baked into pages at build time
 */
const ENTITIES_EVERY_MS = HOUR_MS;
const MINOR_EVERY_MS = 6 * HOUR_MS;
/** National Highways publishes closures 14 days ahead (the site says so). */
const NH_DAYS = 14;
/**
 * Fewer Street Manager items than this and the state was lost: on 1 December 2026 the
 * November archive gave about 25,000 (works in progress and planned in the next 30 days).
 */
export const STREET_MANAGER_FLOOR = 5000;
/**
 * Fewer Street Manager items than this share of the run before (within a day) and the state is
 * probably damaged: a stale or partial copy. Works do not end that fast; a real drop is accepted
 * with `acceptDrop` (bin/run.js --accept-drop).
 */
export const STREET_MANAGER_DROP_SHARE = 0.6;
const DROP_CHECK_MS = 24 * HOUR_MS;
/** A National Highways answer below this share of the last good list is not believed while that list can stand in. */
const NH_MIN_SHARE = 0.3;
const CATEGORIES = ['werk', 'afsluiting', 'file', 'incident', 'brug', 'evenement', 'overig'];

/**
 * @typedef {object} RunOptions
 * @property {string} outDir
 * @property {string} stateDir
 * @property {number=} nowMs
 * @property {{ url: string, token: string }=} receiver   absent: Street Manager only from the state
 * @property {typeof fetch=} fetchImpl
 * @property {{ streetManager: number }=} floors
 * @property {boolean=} acceptDrop  publish even when Street Manager items fell far below the run before
 * @property {string=} stateFile    name in the state folder (default permits.ndjson.gz)
 * @property {ReturnType<typeof createGeography>=} geo
 * @property {{ road: string, slug: string }[]=} roads
 * @property {{ name: string, slug: string }[]=} areas
 * @property {ReturnType<import('./log.js').createLogger>=} log
 */

/**
 * @param {RunOptions} options
 * @returns {Promise<{ exitCode: 0 | 1 | 2, summary: string, meta?: Record<string, unknown> }>}
 */
export async function runPipeline(options) {
  const started = Date.now();
  const { outDir, stateDir, nowMs = Date.now(), receiver, fetchImpl = fetch, floors = { streetManager: STREET_MANAGER_FLOOR }, acceptDrop = false, stateFile = 'permits.ndjson.gz', log = silentLogger } = options;
  const registries = loadRegistries(options);
  const statePath = join(stateDir, stateFile);
  const generated = /** @type {string} */ (toMinuteIso(nowMs));

  const state = await loadState(statePath);
  const permits = await readReceiver(state, stateDir, receiver, fetchImpl);
  const nh = await readCached({ file: join(stateDir, 'nh.json'), nowMs, freshMs: NH_FRESH_MS, standInMs: NH_STAND_IN_MS, download: () => fetchNhFeatures({ fetchImpl }), doubt: nhDoubt });
  const tfl = await readCached({ file: join(stateDir, 'tfl.json'), nowMs, freshMs: 0, standInMs: TFL_STAND_IN_MS, download: () => fetchTflDisruptions({ fetchImpl }) });
  for (const [name, read] of Object.entries({ receiver: permits, nationalHighways: nh, tfl })) if (read.error) log.warn('source failed', { source: name, error: read.error, reused: 'reused' in read ? read.reused : undefined });
  if (permits.gap) log.warn('receiver dropped messages before this run read them: replay the monthly archive');

  const sm = streetManagerItems(state, nowMs, registries.geo);
  if (sm.items.length < floors.streetManager) {
    return { exitCode: 2, summary: `invalid street manager items=${sm.items.length} < ${floors.streetManager} (state records=${state.size})` };
  }
  const previousMeta = readJson(join(stateDir, 'meta.json'));
  const before = recentItems(previousMeta, nowMs);
  if (!acceptDrop && before && sm.items.length < before.items * STREET_MANAGER_DROP_SHARE) {
    return { exitCode: 2, summary: `invalid street manager items fell from ${before.items} to ${sm.items.length} since ${before.generated} (state records=${state.size}); --accept-drop publishes anyway` };
  }
  const fromNh = nhItems(nh.list, { nowMs, geo: registries.geo, fetchedMs: toMs(nh.fetched) });
  const fromTfl = tflItems(tfl.list, { nowMs, geo: registries.geo });

  const all = [...sm.items, ...fromNh.items, ...fromTfl.items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const actueel = all.filter((item) => item.role === 'planning' && item.state === 'active');
  const gepland = all.filter((item) => item.role === 'planning' && item.state === 'upcoming');
  const live = all.filter((item) => item.role === 'live');

  const minor = refresh(previousMeta?.minor, nowMs, MINOR_EVERY_MS);
  const entities = refresh(previousMeta?.entities, nowMs, ENTITIES_EVERY_MS);
  /** @type {Record<string, SourceMeta>} */
  const sources = {
    streetManager: {
      url: 'Street Manager (DfT) via receiver',
      ok: permits.ok,
      situations: sm.permits,
      items: sm.items.length,
      messages: permits.messages,
      ...(permits.complete === false ? { complete: false } : {}),
      // Messages were missed: replay the archive of the month (docs/handleiding.md).
      ...(permits.gap ? { gap: true } : {}),
      ...(permits.error ? { error: permits.error } : {}),
      // Since when the receiver fails: bin/health.js turns the run red after a while.
      ...(permits.ok ? {} : { failingSince: failingSince(previousMeta) ?? generated }),
    },
    nationalHighways: { url: NH_URL, ...sourceMeta(nh), situations: nh.list.length, days: NH_DAYS },
    tfl: { url: TFL_URL, ...sourceMeta(tfl), situations: tfl.list.length },
  };
  const meta = {
    sources,
    counts: countByCat([...actueel, ...live]),
    upcoming: countByCat(gepland),
    horizon: { days: PLANNED_DAYS, until: toMinuteIso(nowMs + PLANNED_DAYS * DAY_MS) },
    dropped: (sm.skipped.nogeom ?? 0) + fromNh.stats.bad + fromTfl.stats.bad,
    unknownTypes: sm.unknownTypes,
    // When the uploader last sent (`due`: sends this run) the road and area files and the minor works.
    entities,
    minor,
    // Up to here: the uploads and the state that follow are not in it.
    runMs: Date.now() - started,
    peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
  };

  try {
    writeOutputs({ outDir, generated, actueel, gepland, live, roads: registries.roads, areas: registries.areas, minor: sm.minor, meta });
  } catch (err) {
    return { exitCode: 1, summary: `error writing outputs: ${err instanceof Error ? err.message : String(err)}` };
  }

  // The state before the cursor: a cursor that runs ahead of the state would lose messages.
  const kept = await saveState(statePath, state, nowMs);
  if (permits.cursor) writeFileAtomic(join(stateDir, 'cursor.json'), JSON.stringify({ after: permits.cursor }));
  writeFileAtomic(join(stateDir, 'meta.json'), JSON.stringify({ generated, ...meta }));
  const totalMs = Date.now() - started;
  log.info('run details', { skipped: sm.skipped, nh: fromNh.stats, tfl: fromTfl.stats, state: kept });

  const summary =
    `ok sm=${sm.items.length}(+${permits.messages}${permits.ok ? '' : ' down'}) nh=${fromNh.items.length}${nh.ok ? '' : nh.reused ? '(stand-in)' : '(down)'} ` +
    `tfl=${fromTfl.items.length}${tfl.ok ? '' : tfl.reused ? '(stand-in)' : '(down)'} active=${actueel.length} upcoming=${gepland.length} live=${live.length} ` +
    `entities=${entities.due ? 'due' : 'kept'} minor=${minor.due ? 'due' : 'kept'} state=${kept.kept} ms=${totalMs} rss=${Math.round(process.resourceUsage().maxRSS / 1024)}MB`;
  return { exitCode: 0, summary, meta };
}

/**
 * Whether a group of files is due this run, and the time of its last upload.
 * @param {unknown} previous  the group's `{ at, due }` in the meta of the last run
 * @param {number} nowMs @param {number} everyMs
 * @returns {{ at: string, due: boolean }}
 */
function refresh(previous, nowMs, everyMs) {
  const lastMs = toMs(isRecord(previous) ? previous.at : undefined);
  const due = lastMs === undefined || nowMs - lastMs >= everyMs;
  return { at: /** @type {string} */ (toMinuteIso(due || lastMs === undefined ? nowMs : lastMs)), due };
}

/** @param {RunOptions} options */
function loadRegistries(options) {
  const areasFile = options.areas && options.geo ? undefined : JSON.parse(readFileSync(STATIC('areas.json'), 'utf8'));
  const geo = options.geo ?? createGeography(areasFile, JSON.parse(readFileSync(STATIC('places.json'), 'utf8')));
  const areas = options.areas ?? areasFile.areas.map((/** @type {{ name: string, slug: string }} */ area) => ({ name: area.name, slug: area.slug }));
  const roadsFile = existsSync(STATIC('roads.json')) ? JSON.parse(readFileSync(STATIC('roads.json'), 'utf8')) : { roads: [] };
  return { geo, areas, roads: options.roads ?? roadsFile.roads };
}

/**
 * New messages into the state. A receiver that is down or not configured leaves the state as it is.
 * @param {Map<string, PermitRecord | Tombstone>} state @param {string} stateDir
 * @param {{ url: string, token: string } | undefined} receiver @param {typeof fetch} fetchImpl
 */
async function readReceiver(state, stateDir, receiver, fetchImpl) {
  const saved = readJson(join(stateDir, 'cursor.json'));
  const after = isRecord(saved) && typeof saved.after === 'string' ? saved.after : undefined;
  if (!receiver) return { ok: false, messages: 0, cursor: undefined, error: 'no receiver configured' };
  try {
    const read = await fetchPermitRecords({ ...receiver, after, fetchImpl });
    for (const record of read.records) applyRecord(state, record);
    return { ok: true, messages: read.records.length, cursor: read.cursor, complete: read.complete, gap: read.gap };
  } catch (err) {
    return { ok: false, messages: 0, cursor: undefined, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * A feed with its last good download as stand-in.
 * @param {{ file: string, nowMs: number, freshMs: number, standInMs: number, download: () => Promise<unknown[]>, doubt?: (list: unknown[], cached: unknown[]) => string | undefined }} options
 * @returns {Promise<{ list: unknown[], ok: boolean, reused: boolean, fetched?: string, error?: string }>}
 */
async function readCached({ file, nowMs, freshMs, standInMs, download, doubt }) {
  const cached = readJson(file);
  const cachedMs = isRecord(cached) ? toMs(cached.fetched) : undefined;
  const cachedList = isRecord(cached) && Array.isArray(cached.list) ? cached.list : undefined;
  const age = cachedMs === undefined ? Infinity : nowMs - cachedMs;
  if (cachedList && age >= 0 && age < freshMs) return { list: cachedList, ok: true, reused: true, fetched: toMinuteIso(cachedMs) };
  try {
    const list = await download();
    // While the last good list can stand in, an answer far shorter than it is not believed.
    const reason = cachedList && age >= 0 && age <= standInMs && doubt ? doubt(list, cachedList) : undefined;
    if (reason) throw new Error(reason);
    const fetched = /** @type {string} */ (toMinuteIso(nowMs));
    writeFileAtomic(file, JSON.stringify({ fetched, list }));
    return { list, ok: true, reused: false, fetched };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    if (cachedList && age >= 0 && age <= standInMs) return { list: cachedList, ok: false, reused: true, fetched: toMinuteIso(cachedMs), error };
    return { list: [], ok: false, reused: false, error };
  }
}

/** @param {unknown[]} list @param {unknown[]} cached */
function nhDoubt(list, cached) {
  if (list.length === 0) return 'National Highways feed: an answer with no closures';
  if (list.length < cached.length * NH_MIN_SHARE) return `National Highways feed: ${list.length} closures where the last good list had ${cached.length}`;
  return undefined;
}

/**
 * The Street Manager item count of the run before, when that run was less than a day ago.
 * @param {unknown} meta @param {number} nowMs
 * @returns {{ items: number, generated: string } | undefined}
 */
function recentItems(meta, nowMs) {
  if (!isRecord(meta) || typeof meta.generated !== 'string' || !isRecord(meta.sources) || !isRecord(meta.sources.streetManager)) return undefined;
  const items = meta.sources.streetManager.items;
  const at = toMs(meta.generated);
  if (typeof items !== 'number' || at === undefined || nowMs - at > DROP_CHECK_MS) return undefined;
  return { items, generated: meta.generated };
}

/** When the receiver started failing, from the run before. @param {unknown} meta @returns {string | undefined} */
function failingSince(meta) {
  if (!isRecord(meta) || !isRecord(meta.sources) || !isRecord(meta.sources.streetManager)) return undefined;
  const since = meta.sources.streetManager.failingSince;
  return typeof since === 'string' ? since : undefined;
}

/** @param {{ ok: boolean, reused: boolean, fetched?: string, error?: string }} read */
function sourceMeta(read) {
  return { ok: read.ok, reused: read.reused, ...(read.fetched ? { fetched: read.fetched } : {}), ...(read.error ? { error: read.error } : {}) };
}

/**
 * @param {Map<string, PermitRecord | Tombstone>} state @param {number} nowMs
 * @param {ReturnType<typeof createGeography>} geo
 */
function streetManagerItems(state, nowMs, geo) {
  /** @type {Item[]} */
  const items = [];
  /** @type {Map<string, unknown[][]>} */
  const minor = new Map();
  /** @type {Record<string, number>} */
  const skipped = {};
  /** @type {Record<string, number>} */
  const unknownTypes = {};
  let permits = 0;
  for (const record of state.values()) {
    if ('x' in record) continue;
    permits++;
    const out = permitToItem(record, { nowMs, geo });
    if (out.skip) skipped[out.skip] = (skipped[out.skip] ?? 0) + 1;
    if (out.minor) {
      const rows = minor.get(out.minor.area) ?? [];
      rows.push(out.minor.row);
      minor.set(out.minor.area, rows);
    }
    if (!out.item) continue;
    items.push(out.item);
    const type = String(out.item.props.sub);
    if (!(type in TRAFFIC_MANAGEMENT)) unknownTypes[type] = (unknownTypes[type] ?? 0) + 1;
  }
  for (const rows of minor.values()) rows.sort(byText);
  return { items, minor, skipped, unknownTypes, permits };
}

/** @param {unknown[]} a @param {unknown[]} b */
function byText(a, b) {
  const textA = JSON.stringify(a);
  const textB = JSON.stringify(b);
  return textA < textB ? -1 : textA > textB ? 1 : 0;
}

/** @param {Item[]} items */
function countByCat(items) {
  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(CATEGORIES.map((cat) => [cat, 0]));
  for (const item of items) counts[item.cat] = (counts[item.cat] ?? 0) + 1;
  return counts;
}

/** @param {string} path @returns {unknown}  undefined when missing or not JSON */
function readJson(path) {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // A damaged file counts as missing: the run fetches anew.
    return undefined;
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
