/**
 * Which entity pages have roadworks to show, from the live data at build time (`DATA_BASE`).
 *
 * On the Dutch sister site (2026-10-16), 1,522 of 3,274 place pages showed nothing: their text
 * was the shared template with only the name swapped. Search engines call that thin content and
 * AdSense rejects sites for it. Such pages stay online (the map and the lists link to them), but
 * load no ads while they are quiet, and after 60 quiet days get `noindex, follow` and leave the
 * sitemap (index-state.mjs), until the data has something for them again.
 *
 * A data outage must never take pages out of Google: nothing is thin without data (no DATA_BASE,
 * a failed fetch), with an index that looks broken (too few rows), or when Street Manager (the
 * source of almost every place's works) failed in the run that wrote the files. The page model
 * adds one more guard: if most areas would be thin, the data is not believed (pages.mjs).
 */
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Below this many index rows the data is treated as broken; a normal day has about 28,000. */
export const MIN_INDEX_ROWS = 1000;

/** What makes a place worth a page. Incidents come and go within the hour. */
export const LASTING_CATEGORIES = new Set(['werk', 'afsluiting', 'evenement', 'overig']);

/** The source most pages depend on (meta.json `sources`). */
const MAIN_SOURCE = 'streetManager';

const FETCH_TIMEOUT_MS = 30_000;

// Positions in an IndexRow (src/data/types.ts).
const ROW_CAT = 1;
const ROW_ROAD = 5;
const ROW_AREA = 7;
const ROW_PLACE = 8;

/** Same algorithm as `slugify()` in src/data/types.ts: "King's Lynn" → "kings-lynn". */
export function slugify(input) {
  return String(input)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Same as `normalizeText()` in src/data/filter.ts, which the place pages match names with:
 * "King's Lynn" = "Kings Lynn", "St. Albans" = "St Albans", "Stoke-on-Trent" = "Stoke on Trent".
 * test/page-activity.test.mjs holds the two side by side.
 */
export function normalizeName(input) {
  return String(input)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[\s-]+/g, ' ')
    .trim();
}

const ROAD_TEXT = /^([mab])\s*0*([1-9]\d{0,3})\s*(\(\s*m\s*\))?$/i;

/** Same as `parseRoadNumber()` in src/data/road-number.ts: "a 014" → "A14", "a1 (m)" → "A1(M)". */
export function roadKey(road) {
  const m = ROAD_TEXT.exec(String(road ?? '').trim());
  if (!m) return null;
  const letter = m[1].toUpperCase();
  if (m[3] && letter !== 'A') return null;
  return `${letter}${m[2]}${m[3] ? '(M)' : ''}`;
}

/**
 * A place page reads the file of its area (`gemeenten/<area>.json`) and keeps the items whose
 * place name matches; this key does the same, from the area's and the place's names.
 */
export function placeKey(areaName, placeName) {
  return `${normalizeName(areaName)}|${normalizeName(placeName)}`;
}

/**
 * @typedef {object} Activity
 * @property {string | null} generated   index/all.json `generated`
 * @property {number} rows               rows in the index
 * @property {Set<string>} areas          area names (normalised) with at least one lasting item
 * @property {Set<string>} places         `placeKey(area, place)` with at least one lasting item
 * @property {Set<string>} roads          `roadKey()`s with at least one lasting item
 */

function sourceFailed(meta, name) {
  return Boolean(meta && typeof meta === 'object' && meta.sources?.[name]?.ok === false);
}

/**
 * @param {{ index: unknown, meta?: unknown }} data  parsed index/all.json and meta.json
 * @returns {Activity | null}  null when the data is not to be judged by: then no page is thin
 */
export function buildActivity({ index, meta }, { warn = console.warn } = {}) {
  if (sourceFailed(meta, MAIN_SOURCE)) {
    warn('[gen-pages] Street Manager failed in the last data run: every page stays indexable');
    return null;
  }
  const rows = index && typeof index === 'object' && Array.isArray(index.rows) ? index.rows : null;
  if (!rows) {
    warn('[gen-pages] index/all.json has no rows: every page stays indexable');
    return null;
  }
  if (rows.length < MIN_INDEX_ROWS) {
    warn(`[gen-pages] index/all.json has only ${rows.length} rows (at least ${MIN_INDEX_ROWS}): every page stays indexable`);
    return null;
  }
  const areas = new Set();
  const places = new Set();
  const roads = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || !LASTING_CATEGORIES.has(row[ROW_CAT])) continue;
    const road = roadKey(row[ROW_ROAD]);
    if (road) roads.add(road);
    const area = row[ROW_AREA];
    if (typeof area !== 'string' || area === '') continue;
    areas.add(normalizeName(area));
    const place = row[ROW_PLACE];
    if (typeof place === 'string' && place !== '') places.add(placeKey(area, place));
  }
  return { generated: typeof index.generated === 'string' ? index.generated : null, rows: rows.length, areas, places, roads };
}

/**
 * True when the page would show no lasting roadworks today.
 * @param {{ type: string, kind?: string, entity?: any }} page  a page from buildModel()
 * @param {Activity | null} activity
 */
export function isThinPage(page, activity) {
  if (!activity) return false;
  if (page.type === 'place' && page.kind === 'gemeente') return !activity.areas.has(normalizeName(page.entity.name));
  if (page.type === 'place' && page.kind === 'woonplaats') return !activity.places.has(placeKey(page.areaName ?? '', page.entity.name));
  if (page.type === 'road') {
    const key = roadKey(page.entity?.road);
    return key !== null && !activity.roads.has(key);
  }
  return false;
}

/**
 * `fetch` for a data base that is a folder on disk (a local pipeline run, `file:` URL or path):
 * Node's fetch cannot read files. Answers like a server: 200 with the file, 404 without it.
 */
export function diskFetch(root) {
  return async (url) => {
    const rel = String(url).slice(root.length);
    try {
      const body = await readFile(join(root, decodeURIComponent(rel)), 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(body) };
    } catch {
      return { ok: false, status: 404, json: async () => null };
    }
  };
}

/**
 * The data base and the fetch to read it with: `https://…/v1/` with the global fetch, a folder or
 * `file:` URL with `diskFetch`. Null without a data base.
 */
export function dataSource(dataBase, fetchImpl = globalThis.fetch) {
  if (!dataBase) return null;
  const raw = dataBase.startsWith('file:') ? fileURLToPath(dataBase) : dataBase;
  const local = dataBase.startsWith('file:') || isAbsolute(raw) || raw.startsWith('.');
  if (!local) return { base: raw.endsWith('/') ? raw : `${raw}/`, fetchImpl };
  const base = raw.replace(/[\\/]+$/, '') + '/';
  return { base, fetchImpl: diskFetch(base) };
}

export async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Fetches index/all.json and meta.json from the published data (`DATA_BASE`, e.g.
 * https://data.roadworksengland.co.uk/v1/, or a local folder). Never throws; null without
 * DATA_BASE or index.
 * @returns {Promise<{ index: any, meta: any, source: { base: string, fetchImpl: Function } } | null>}
 */
export async function loadLiveFiles({ dataBase, fetchImpl = globalThis.fetch, warn = console.warn } = {}) {
  const source = dataSource(dataBase, fetchImpl);
  if (!source) return null;
  const [index, meta] = await Promise.allSettled(['index/all.json', 'meta.json'].map((f) => fetchJson(source.base + f, source.fetchImpl)));
  if (index.status === 'rejected') {
    warn(`[gen-pages] live data not loaded (${index.reason?.message ?? index.reason}): every page stays indexable`);
    return null;
  }
  if (meta.status === 'rejected') warn(`[gen-pages] meta.json not loaded (${meta.reason?.message ?? meta.reason})`);
  return { index: index.value, meta: meta.status === 'fulfilled' ? meta.value : null, source };
}

/** `loadLiveFiles` + `buildActivity`. Never throws. @returns {Promise<Activity | null>} */
export async function loadActivity({ dataBase, fetchImpl = globalThis.fetch, warn = console.warn } = {}) {
  const files = await loadLiveFiles({ dataBase, fetchImpl, warn });
  return files ? buildActivity(files, { warn }) : null;
}
