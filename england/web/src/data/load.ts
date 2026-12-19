/**
 * Loading the pipeline output (docs/spec.md "Data contract"). Every fetch has a timeout, a
 * structural check and an English error message. Essential at start: meta.json + the active works
 * collection; live.geojson is optional (a warning), the planned collection is lazy.
 *
 * The minor-works files (`minor/<area>.json`) have a loader here but are never fetched at start:
 * R2 reads and the visitor's data budget are both tight, so only a page that shows minor works
 * asks for its own area's file.
 */
import type { EntityFile, IndexFile, IndexRow, ItemCollection, ItemFeature, Meta, MinorFile, MinorRow, SentStamp } from './types';
import { DATA_FILES } from './types';
import { setHorizonFromMeta } from './horizon';
import { reloadIfDataNewer } from './version';

const FETCH_TIMEOUT_MS = 20_000;

export class DataLoadError extends Error {
  readonly file: string;
  readonly status: number | null;

  constructor(message: string, file: string, status: number | null = null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DataLoadError';
    this.file = file;
    this.status = status;
  }
}

/**
 * Base URL of the data files, always with a trailing slash. `import.meta.env` only exists in a
 * Vite build; outside it (node tests, build scripts) the default applies.
 */
export function dataBase(): string {
  const env = (import.meta.env as ImportMetaEnv | undefined)?.VITE_DATA_BASE as string | undefined;
  const base = env && env.trim() !== '' ? env.trim() : '/data/';
  return base.endsWith('/') ? base : `${base}/`;
}

export function dataUrl(file: string): string {
  return `${dataBase()}${file}`;
}

export async function fetchJson<T>(file: string, validate: (v: unknown) => v is T, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(dataUrl(file), { signal: controller.signal, cache: 'no-cache' });
    if (!res.ok) throw new DataLoadError(`${file}: HTTP ${res.status}`, file, res.status);
    const json: unknown = await res.json();
    if (!validate(json)) throw new DataLoadError(`${file}: unexpected structure`, file);
    return json;
  } catch (err) {
    if (err instanceof DataLoadError) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    throw new DataLoadError(`${file}: ${reason}`, file, null, { cause: err });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/* ------------------------------- validators ------------------------------- */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isItemCollection(v: unknown): v is ItemCollection {
  return isRecord(v) && v.type === 'FeatureCollection' && Array.isArray(v.features);
}

function isSentStamp(v: unknown): v is SentStamp {
  return isRecord(v) && typeof v.at === 'string' && typeof v.due === 'boolean';
}

/**
 * meta.json. `generated` and `counts` are required; the optional groups (`sources`, `horizon`,
 * the `entities`/`minor` send stamps) must have their shape when present, so a broken stamp
 * never reaches a page as "list as of undefined".
 */
export function isMeta(v: unknown): v is Meta {
  if (!isRecord(v) || typeof v.generated !== 'string' || !isRecord(v.counts)) return false;
  if (v.sources !== undefined && !isRecord(v.sources)) return false;
  if (isRecord(v.sources) && !Object.values(v.sources).every((src) => src === undefined || isRecord(src))) return false;
  if (v.horizon !== undefined && !(isRecord(v.horizon) && typeof v.horizon.until === 'string')) return false;
  if (v.entities !== undefined && !isSentStamp(v.entities)) return false;
  if (v.minor !== undefined && !isSentStamp(v.minor)) return false;
  return true;
}

/** Accepts both the 17-column row and the 22-column row (positions 17–21 are optional). */
export function isIndexRow(r: unknown): r is IndexRow {
  return Array.isArray(r) && r.length >= 17 && typeof r[0] === 'string' && typeof r[1] === 'string' && typeof r[4] === 'string';
}

/** `roads/<slug>.json` / `gemeenten/<area-slug>.json` (`kind` is a contract code: 'road' | 'gemeente'). */
export function isEntityFile(v: unknown): v is EntityFile {
  return (
    isRecord(v) &&
    typeof v.generated === 'string' &&
    (v.kind === 'road' || v.kind === 'gemeente') &&
    typeof v.key === 'string' &&
    Array.isArray(v.items)
  );
}

export function isIndexFile(v: unknown): v is IndexFile {
  return isRecord(v) && typeof v.generated === 'string' && Array.isArray(v.rows);
}

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** One row of `minor/<area>.json`: `[street, place|null, type, promoter, start, end|null, 0|1]`. */
export function isMinorRow(r: unknown): r is MinorRow {
  return (
    Array.isArray(r) &&
    r.length === 7 &&
    isText(r[0]) &&
    (r[1] === null || isText(r[1])) &&
    isText(r[2]) &&
    isText(r[3]) &&
    isText(r[4]) &&
    (r[5] === null || isText(r[5])) &&
    (r[6] === 0 || r[6] === 1)
  );
}

/** `minor/<area>.json`: the file is valid when it names its area and holds a rows array. */
export function isMinorFile(v: unknown): v is MinorFile {
  return isRecord(v) && isText(v.area) && Array.isArray(v.rows);
}

/** Drops malformed minor-works rows instead of failing the whole area. */
export function sanitizeMinorRows(file: MinorFile): MinorRow[] {
  return (file.rows as readonly unknown[]).filter(isMinorRow);
}

/** Keeps only features with a usable geometry and the required properties. */
export function sanitizeFeatures(fc: ItemCollection): ItemFeature[] {
  return fc.features.filter((f): f is ItemFeature => {
    if (!f || !f.geometry || !f.properties) return false;
    const g = f.geometry;
    if (g.type !== 'Point' && g.type !== 'LineString' && g.type !== 'MultiLineString') return false;
    const p = f.properties;
    return typeof p.id === 'string' && typeof p.cat === 'string' && typeof p.start === 'string' && typeof p.title === 'string';
  });
}

/* --------------------------------- loaders -------------------------------- */

export interface StartData {
  meta: Meta;
  actueel: ItemFeature[];
  live: ItemFeature[];
  /** Files that failed to load (non-essential ones). */
  warnings: string[];
}

export async function loadMeta(signal?: AbortSignal): Promise<Meta> {
  const meta = await fetchJson(DATA_FILES.meta, isMeta, signal);
  // Every page reaches meta.json through here, so this is the one place the data horizon has to
  // be recorded for the answer logic (see data/horizon.ts).
  setHorizonFromMeta(meta);
  // And the one place a tab that outlived a contract change notices it (see data/version.ts).
  reloadIfDataNewer(meta);
  return meta;
}

export async function loadCollection(file: string, signal?: AbortSignal): Promise<ItemFeature[]> {
  const fc = await fetchJson(file, isItemCollection, signal);
  return sanitizeFeatures(fc);
}

export async function loadLive(signal?: AbortSignal): Promise<ItemFeature[]> {
  return loadCollection(DATA_FILES.live, signal);
}

export async function loadActueel(signal?: AbortSignal): Promise<ItemFeature[]> {
  return loadCollection(DATA_FILES.werkActueel, signal);
}

export async function loadGepland(signal?: AbortSignal): Promise<ItemFeature[]> {
  return loadCollection(DATA_FILES.werkGepland, signal);
}

function reasonText(r: PromiseRejectedResult): string {
  return r.reason instanceof Error ? r.reason.message : String(r.reason);
}

/** Loads what the map needs at start; throws only when meta or werk-actueel fail. */
export async function loadStartData(signal?: AbortSignal): Promise<StartData> {
  const [metaRes, actueelRes, liveRes] = await Promise.allSettled([
    loadMeta(signal),
    loadCollection(DATA_FILES.werkActueel, signal),
    loadLive(signal),
  ]);
  if (metaRes.status === 'rejected') throw metaRes.reason;
  if (actueelRes.status === 'rejected') throw actueelRes.reason;
  const warnings: string[] = [];
  let live: ItemFeature[] = [];
  if (liveRes.status === 'fulfilled') live = liveRes.value;
  else warnings.push(reasonText(liveRes));
  return { meta: metaRes.value, actueel: actueelRes.value, live, warnings };
}

export interface LiveRefresh {
  meta: Meta;
  live: ItemFeature[];
}

/** Periodic refresh of the small files (meta + live). */
export async function loadLiveRefresh(signal?: AbortSignal): Promise<LiveRefresh> {
  const [meta, live] = await Promise.all([loadMeta(signal), loadLive(signal)]);
  return { meta, live };
}

const minorCache = new Map<string, Promise<MinorFile | null>>();

/**
 * Minor works of one area (`minor/<area-slug>.json`), malformed rows dropped. A 404 (an area the
 * pipeline has not written yet) resolves to null; other failures reject and are not cached. Only
 * called on demand, never at start-up.
 */
export function loadMinorFile(areaSlug: string, signal?: AbortSignal): Promise<MinorFile | null> {
  const file = DATA_FILES.minor(areaSlug);
  const cached = minorCache.get(file);
  if (cached) return cached;
  const p = fetchJson(file, isMinorFile, signal)
    .then((m): MinorFile => ({ area: m.area, rows: sanitizeMinorRows(m) }))
    .catch((err: unknown) => {
      if (err instanceof DataLoadError && err.status === 404) return null;
      minorCache.delete(file);
      throw err;
    });
  minorCache.set(file, p);
  return p;
}
