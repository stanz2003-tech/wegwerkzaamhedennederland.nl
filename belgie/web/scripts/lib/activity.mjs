/**
 * Which entity pages have roadworks to show, from the live data at build time (`DATA_BASE`).
 *
 * A place or road page with nothing to show is the shared template with only the name swapped.
 * Search engines call that thin content, and AdSense rejects sites for it. Those pages stay online
 * (the map and the lists link to them), but get `noindex, follow`, leave the sitemap and load no
 * ads, until the data has something for them again. The Deploy workflow rebuilds daily so this
 * follows the data.
 *
 * A road page is judged like a place page, on works, closures and events on that road. Motorways
 * and rings (E, A, R) stay indexed whatever happens (pages.mjs): "is er iets op de E40?" is a real
 * question, also when the answer is no. A data outage must never take pages out of Google, so
 * nothing is thin without data (no DATA_BASE, a failed fetch) or with an index that looks broken
 * (too few rows, a failed planning source). The page model adds one more guard: if most gemeenten
 * would be thin, the data is not believed (pages.mjs, buildModel).
 */

/** Below this many index rows the data is treated as broken (a source that died, a test set). */
export const MIN_INDEX_ROWS = 1000;

/** The key in `meta.sources` of the source with the planned works (GIPOD); without it most pages look empty. */
export const PLANNING_SOURCE = 'gipod';

/** What makes a place worth a page. Files and incidents come and go within the hour. */
export const LASTING_CATEGORIES = new Set(['werk', 'afsluiting', 'evenement', 'overig']);

const FETCH_TIMEOUT_MS = 30_000;

// Positions in an IndexRow (web/src/data/types.ts).
const ROW_CAT = 1;
const ROW_ROAD = 5;
const ROW_GEMEENTE = 7;
const ROW_WOONPLAATS = 8;

/** Same algorithm as `slugify()` in web/src/data/types.ts and pipeline/src/slug.js. */
export function slugify(input) {
  return String(input)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Same as `normalizeText()` in web/src/data/filter.ts, which the place pages match names with. */
export function normalizeName(input) {
  return String(input)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Same as `roadKey()` in web/src/data/entity.ts, which the road pages match items with: the
 * letter plus the number, ignoring a suffix. "E40 a" → "E40", "n 070" → "N70"; null otherwise.
 */
export function roadKey(road) {
  const m = /^([EARN])\s*0*(\d{1,3})/i.exec(String(road ?? '').trim());
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : null;
}

/**
 * A woonplaats page reads the file of its gemeente (`gemeenten/<slug>.json`, matched on the
 * gemeente slug) and keeps the items whose woonplaats name matches; this key does the same.
 */
export function woonplaatsKey(gemeente, woonplaats) {
  return `${slugify(gemeente)}|${normalizeName(woonplaats)}`;
}

/**
 * @typedef {object} Activity
 * @property {string | null} generated       index/all.json `generated`
 * @property {number} rows                   rows in the index
 * @property {Set<string>} gemeenten          gemeente slugs with at least one lasting item
 * @property {Set<string>} woonplaatsen       `woonplaatsKey()`s with at least one lasting item
 * @property {Set<string>} roads              `roadKey()`s with at least one lasting item
 */

/** `meta.json` says whether a source failed in the run that wrote the files (pipeline.js). */
function sourceFailed(meta, name) {
  return Boolean(meta && typeof meta === 'object' && meta.sources?.[name]?.ok === false);
}

/**
 * @param {{ index: unknown, meta?: unknown }} data  parsed index/all.json and meta.json
 * @returns {Activity | null}  null when the index is unusable: then no page counts as thin
 */
export function buildActivity({ index, meta }, { warn = console.warn } = {}) {
  if (sourceFailed(meta, PLANNING_SOURCE)) {
    warn("[gen-pages] de GIPOD-bron faalde in de laatste run – alle pagina's blijven indexeerbaar");
    return null;
  }
  const rows = index && typeof index === 'object' && Array.isArray(index.rows) ? index.rows : null;
  if (!rows) {
    warn("[gen-pages] index/all.json heeft geen rijen – alle pagina's blijven indexeerbaar");
    return null;
  }
  if (rows.length < MIN_INDEX_ROWS) {
    warn(`[gen-pages] index/all.json heeft maar ${rows.length} rijen (minimaal ${MIN_INDEX_ROWS}) – alle pagina's blijven indexeerbaar`);
    return null;
  }

  const gemeenten = new Set();
  const woonplaatsen = new Set();
  const roads = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || !LASTING_CATEGORIES.has(row[ROW_CAT])) continue;
    const road = roadKey(row[ROW_ROAD]);
    if (road) roads.add(road);
    const gemeente = row[ROW_GEMEENTE];
    if (typeof gemeente !== 'string' || gemeente === '') continue;
    gemeenten.add(slugify(gemeente));
    const woonplaats = row[ROW_WOONPLAATS];
    if (typeof woonplaats === 'string' && woonplaats !== '') woonplaatsen.add(woonplaatsKey(gemeente, woonplaats));
  }

  return {
    generated: typeof index.generated === 'string' ? index.generated : null,
    rows: rows.length,
    gemeenten,
    woonplaatsen,
    roads,
  };
}

/**
 * True when the page would show no roadworks today.
 * @param {{ type: string, kind?: string, entity?: any }} page  a page from buildModel()
 * @param {Activity | null} activity
 */
export function isThinPage(page, activity) {
  if (!activity) return false;
  if (page.type === 'place' && page.kind === 'gemeente') return !activity.gemeenten.has(slugify(page.entity.naam));
  if (page.type === 'place' && page.kind === 'woonplaats') {
    return !activity.woonplaatsen.has(woonplaatsKey(page.entity.gemeente ?? '', page.entity.naam));
  }
  if (page.type === 'road') {
    // An entry that is not a road number (should not occur) is left alone rather than judged empty.
    const key = roadKey(page.entity?.road);
    return key !== null && !activity.roads.has(key);
  }
  return false;
}

export async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Fetches index/all.json and meta.json from the published data (`DATA_BASE`). Never throws; null
 * without DATA_BASE or index.
 * @returns {Promise<{ index: any, meta: any } | null>}
 */
export async function loadLiveFiles({ dataBase, fetchImpl = globalThis.fetch, warn = console.warn } = {}) {
  if (!dataBase) return null;
  const base = dataBase.endsWith('/') ? dataBase : `${dataBase}/`;
  const [index, meta] = await Promise.allSettled(['index/all.json', 'meta.json'].map((f) => fetchJson(base + f, fetchImpl)));
  if (index.status === 'rejected') {
    warn(`[gen-pages] live data niet geladen (${index.reason?.message ?? index.reason}) – alle pagina's blijven indexeerbaar`);
    return null;
  }
  if (meta.status === 'rejected') warn(`[gen-pages] meta.json niet geladen (${meta.reason?.message ?? meta.reason})`);
  return { index: index.value, meta: meta.status === 'fulfilled' ? meta.value : null };
}

/** `loadLiveFiles` + `buildActivity`. Never throws. @returns {Promise<Activity | null>} */
export async function loadActivity({ dataBase, fetchImpl = globalThis.fetch, warn = console.warn } = {}) {
  const files = await loadLiveFiles({ dataBase, fetchImpl, warn });
  return files ? buildActivity(files, { warn }) : null;
}
