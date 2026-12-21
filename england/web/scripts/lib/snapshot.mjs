/**
 * A snapshot of the data written into the HTML of road, area, place, street, region and list
 * pages at build time: the answer card, the first rows of the list, the questions block and, on
 * place pages, the smaller works without traffic management (`minor/<area>.json`, docs/spec.md §3).
 *
 * Search engines and AdSense's reviewers read the HTML as served; a page whose roadworks only
 * appear after its script ran reads to them as an empty template. The markup comes from the same
 * modules the page script renders with (src/ui/entity-snapshot.ts, road-questions.ts,
 * list-sections.ts), so the script replaces it with the live answer without a visible jump. A page
 * never says "nothing found" in its HTML unless the data said so: without data it gets no snapshot.
 */
import { fingerprint, itemsFingerprint } from './lastmod.mjs';
import { factsTitle, noticeFactsHtml } from './notice-facts.mjs';
import { importSrc } from './ts-loader.mjs';

const FETCH_TIMEOUT_MS = 30_000;
const CONCURRENCY = 16;
/** The whole fetch phase: a hanging data host must not run the deploy past its time limit. */
const BUDGET_MS = 5 * 60_000;
const MAX_REPORTED_FAILURES = 5;

/** Smaller works written into a place page; the rest is a count. */
export const MINOR_ROWS = 40;

/** The list pages with a snapshot (src/ui/list-summary.ts `DataList`). */
const SNAPSHOT_LISTS = new Set(['closures', 'today', 'tonight', 'weekend']);

async function fetchOnce(url, fetchImpl, budget) {
  const signal = AbortSignal.any([AbortSignal.timeout(FETCH_TIMEOUT_MS), budget]);
  const res = await fetchImpl(url, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** One retry: a single slow response should not cost a page its list. */
async function fetchRetry(url, fetchImpl, budget) {
  try {
    return await fetchOnce(url, fetchImpl, budget);
  } catch (err) {
    if (budget.aborted) throw err;
    return fetchOnce(url, fetchImpl, budget);
  }
}

/** Runs `task` over `list` with at most `limit` at a time; results in input order. */
async function pool(list, limit, task) {
  const out = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await task(list[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

/**
 * The data file of each kind (src/data/types.ts DATA_FILES): `road` and `gemeente` are the
 * contract codes of a road and an area, `minor` the smaller works of an area.
 */
export const DATA_FILE_OF = Object.freeze({
  road: (slug) => `roads/${encodeURIComponent(slug)}.json`,
  gemeente: (slug) => `gemeenten/${encodeURIComponent(slug)}.json`,
  minor: (slug) => `minor/${encodeURIComponent(slug)}.json`,
});

/**
 * Loads data files per slug (DATA_FILE_OF). Per slug: the validated content, `null` when the file
 * does not exist (404), `undefined` when it failed to load or did not validate.
 * @param {object} p
 * @param {{ base: string, fetchImpl: Function }} p.source   activity.mjs dataSource()
 * @param {{ kind: 'road' | 'gemeente' | 'minor', slug: string }[]} p.jobs
 * @param {(kind: string, json: unknown) => unknown} p.accept   the content to keep, or throws
 * @returns {Promise<{ road: Map, gemeente: Map, minor: Map, failed: number }>}
 */
export async function loadDataFiles({ source, jobs, accept, warn = console.warn, budgetMs = BUDGET_MS }) {
  const budget = AbortSignal.timeout(budgetMs);
  let failed = 0;
  const results = await pool(jobs, CONCURRENCY, async ({ kind, slug }) => {
    const file = DATA_FILE_OF[kind](slug);
    try {
      if (budget.aborted) throw new Error('time budget used up');
      const json = await fetchRetry(source.base + file, source.fetchImpl, budget);
      return json === null ? null : accept(kind, json);
    } catch (err) {
      failed++;
      if (failed <= MAX_REPORTED_FAILURES) warn(`[gen-pages] ${file} not loaded (${err?.message ?? err})`);
      return undefined;
    }
  });
  if (failed > MAX_REPORTED_FAILURES) warn(`[gen-pages] … and ${failed - MAX_REPORTED_FAILURES} more data files not loaded`);
  const out = { road: new Map(), gemeente: new Map(), minor: new Map(), failed };
  jobs.forEach((job, i) => out[job.kind].set(job.slug, results[i]));
  return out;
}

/** The TypeScript modules the snapshots are computed with. */
export async function loadSnapshotModules() {
  const names = {
    snapshot: 'ui/entity-snapshot.ts',
    questions: 'ui/road-questions.ts',
    entity: 'data/entity.ts',
    entityFile: 'data/entity-file.ts',
    index: 'data/index.ts',
    filter: 'data/filter.ts',
    format: 'ui/format.ts',
    load: 'data/load.ts',
    listSections: 'ui/list-sections.ts',
    entityList: 'ui/entity-list.ts',
    street: 'data/street.ts',
    words: 'data/words.ts',
    // The "What's happening" block (notice-facts.mjs): the verdict at a closure's start and the
    // diversion link of the map card.
    forecast: 'data/forecast.ts',
    detail: 'ui/detail.ts',
  };
  const entries = await Promise.all(Object.entries(names).map(async ([key, file]) => [key, await importSrc(file)]));
  return Object.fromEntries(entries);
}

/** What loadDataFiles keeps of each file, checked with src/data/load.ts. */
export function acceptDataFile(mods) {
  return (kind, json) => {
    if (kind === 'minor') {
      if (!mods.load.isMinorFile(json)) throw new Error('not a valid minor-works file');
      return mods.load.sanitizeMinorRows(json);
    }
    if (!mods.load.isEntityFile(json)) throw new Error('not a valid entity file');
    return json.items;
  };
}

const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The items each page shows (`{ f, d }`), from its data file or, like the page script does
 * without one, from the index points.
 */
function createItemSource({ mods, live, files }) {
  const rows = Array.isArray(live.index?.rows) ? mods.index.rowsToItems(live.index.rows) : [];
  const fromIndex = (list) => list.map((it) => ({ f: mods.entity.featureFromIndexItem(it), d: null }));
  const sanitize = (items) => mods.entityFile.sanitizeEntityItems({ items }).map((it) => ({ f: it.f, d: it.d }));
  const fileItems = (kind, slug) => {
    const items = files?.[kind]?.get(slug);
    return Array.isArray(items) ? sanitize(items) : null;
  };
  const areaCache = new Map();
  const areaItems = (slug, name) => {
    if (!areaCache.has(slug)) areaCache.set(slug, fileItems('gemeente', slug) ?? fromIndex(mods.index.itemsInGemeente(rows, name)));
    return areaCache.get(slug);
  };
  const samePlace = (name) => {
    const w = mods.filter.normalizeText(name);
    return (it) => typeof it.f.properties.woonplaats === 'string' && mods.filter.normalizeText(it.f.properties.woonplaats) === w;
  };

  const itemsFor = (page) => {
    const e = page.entity;
    if (page.type === 'road') return fileItems('road', e.slug) ?? fromIndex(mods.entity.itemsOnRoadLoose(rows, e.road));
    // A street page: the notices of its area's file on the street that name it (src/data/street.ts).
    if (page.type === 'street') return areaItems(e.areaSlug, e.areaName).filter(mods.street.onStreet(e.street, e.place));
    if (page.type !== 'place') return null;
    if (page.kind === 'gemeente') return areaItems(e.slug, e.name);
    return areaItems(page.areaSlug, page.areaName).filter(samePlace(e.name));
  };

  /** The smaller works of an area page (all) or a place page (its own), active first, then soonest. */
  const minorFor = (page) => {
    if (page.type !== 'place') return null;
    const all = files?.minor?.get(page.kind === 'gemeente' ? page.entity.slug : page.areaSlug);
    if (!Array.isArray(all)) return null;
    const own = page.kind === 'gemeente' ? all : all.filter((r) => typeof r[1] === 'string' && mods.filter.normalizeText(r[1]) === mods.filter.normalizeText(page.entity.name));
    return [...own].sort((a, b) => b[6] - a[6] || a[4].localeCompare(b[4]) || a[0].localeCompare(b[0], 'en-GB'));
  };
  return { rows, itemsFor, minorFor };
}

/**
 * `fingerprintFor(page)` for the sitemap's <lastmod> (lastmod.mjs): what an entity page shows, as
 * a short hash; null without data to judge (then that build changes nothing).
 */
export function createFingerprinter({ mods, live, files, now }) {
  if (!live) return null;
  const { itemsFor, minorFor } = createItemSource({ mods, live, files });
  return (page) => {
    const items = itemsFor(page);
    if (!items) return null;
    const minor = minorFor(page);
    return minor && minor.length > 0 ? fingerprint([itemsFingerprint(items, now), minor.slice(0, MINOR_ROWS)]) : itemsFingerprint(items, now);
  };
}

/** "Mon 7 Dec – Fri 18 Dec", "from Mon 7 Dec, no end date given". */
function spanWords(words, startIso, endIso, now) {
  const start = Date.parse(startIso ?? '');
  const end = Date.parse(endIso ?? '');
  const s = Number.isFinite(start) ? words.dayLabel(start, now) : '';
  if (!Number.isFinite(end)) return s ? `from ${s}, no end date given` : 'no dates given';
  const e = words.endDayLabel(end, now);
  return s === e || !s ? e : `${s} – ${e}`;
}

/** The smaller works as a list, at most MINOR_ROWS rows, with a count of the rest. */
function minorHtml(mods, rows, now, showPlace) {
  if (!rows || rows.length === 0) return '';
  const shown = rows.slice(0, MINOR_ROWS);
  const items = shown.map((r) => {
    const [street, place, type, promoter, start, end, active] = r;
    const where = showPlace && place ? `${street}, ${place}` : street;
    const kind = mods.format.subLabel ? mods.format.subLabel(type) : type;
    const state = active ? '<span class="minor-works__now">Now</span> ' : '';
    return `<li class="minor-works__item">${state}<strong>${escapeHtml(where)}</strong> <span class="minor-works__meta">${escapeHtml([kind, promoter, spanWords(mods.words, start, end, now)].filter(Boolean).join(' · '))}</span></li>`;
  });
  const rest = rows.length - shown.length;
  const more = rest > 0 ? `<li class="minor-works__more">And ${escapeHtml(mods.words.countLabel(rest))} more.</li>` : '';
  return `<ul class="minor-works__list">${items.join('')}${more}</ul>`;
}

/** Promoters of the smaller works, most first. */
function promotersOf(rows) {
  const tally = new Map();
  for (const r of rows) if (r[3]) tally.set(r[3], (tally.get(r[3]) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

/**
 * `snapshotFor(page, { mapHref })` for buildModel: the snapshot of an entity, region or list page,
 * or null when there is nothing to base it on.
 * @param {object} p
 * @param {Awaited<ReturnType<typeof loadSnapshotModules>>} p.mods
 * @param {{ index: any, meta: any } | null} p.live   loadLiveFiles() result
 * @param {Awaited<ReturnType<typeof loadDataFiles>> | null} p.files
 * @param {number} p.now
 */
export function createSnapshotter({ mods, live, files, now }) {
  if (!live) return null;
  const { rows, itemsFor, minorFor } = createItemSource({ mods, live, files });
  const generated = Date.parse(live.meta?.generated ?? live.index?.generated ?? '');
  const asOf = mods.format.fmtDayTime(Number.isFinite(generated) ? generated : now);
  const horizon = Date.parse(live.meta?.horizon?.until ?? '');
  const horizonMs = Number.isFinite(horizon) ? horizon : undefined;
  const stamp = `As of ${asOf}`;

  const listSnapshot = (list, listRows = rows, mapHref = '/') => {
    if (!SNAPSHOT_LISTS.has(list) || listRows.length === 0) return null;
    const view = mods.listSections.listView(list, listRows, now);
    const { html, more } = mods.entityList.renderSectionsHtml(view.sections, now, {}, mods.snapshot.SNAPSHOT_ROWS);
    const head = `<p class="entity-snapshot__stamp">${escapeHtml(`${stamp}: ${view.summary}`)}</p>`;
    const moreLine = mods.snapshot.moreLineHtml(more, mapHref);
    return { summary: view.summary, listHtml: `${head}${view.motorwayHtml}${html}${moreLine}`, asOf, motorways: view.motorways, motorwayAnswer: view.motorwayAnswer, counts: view.counts };
  };

  const answerOf = (questions, id) => questions.find((q) => q.id === id)?.a ?? '';

  const streetSnapshot = (page, mapHref) => {
    const e = page.entity;
    const items = itemsFor(page);
    const snap = mods.snapshot.entitySnapshot({ items, subject: { kind: 'street', name: e.street }, roadType: null, now, horizonMs, asOf, mapHref, subjectLabel: `${e.named} in ${e.place}` });
    const questions = mods.questions.streetQuestions(items, e.street, e.named, now, horizonMs);
    const main = items.find((it) => mods.street.earnsStreetPage(it.f.properties, now)) ?? items[0] ?? null;
    const p = main?.f.properties;
    const end = Date.parse(p?.end ?? '');
    const closure = main
      ? {
          period: spanWords(mods.words, p.start, p.end, now),
          until: Number.isFinite(end) ? mods.words.endDayLabel(end, now) : '',
          kind: mods.format.kindLabel(p.cat, p.sub),
          src: String(main.d?.src ?? p.src ?? '').trim(),
          detour: typeof main.d?.detour === 'string' ? main.d.detour.trim() : '',
        }
      : null;
    return {
      ...snap,
      questions,
      questionsHtml: questions.length > 0 ? mods.questions.renderRoadQuestions(questions, stamp) : '',
      todayAnswer: answerOf(questions, 'today'),
      weekend: questions.find((q) => q.id === 'weekend') ?? null,
      closure,
      asOf,
    };
  };

  const entitySnapshot = (page, mapHref) => {
    const items = itemsFor(page);
    if (!items) return null;
    const e = page.entity;
    const isRoad = page.type === 'road';
    const subject = isRoad ? { kind: 'road', name: e.road } : { kind: page.kind, name: e.name };
    const snap = mods.snapshot.entitySnapshot({ items, subject, roadType: isRoad ? e.type : null, now, horizonMs, asOf, mapHref });
    // A place with nothing reported gets no question block: its card already says so, and four
    // times "No" would be the same sentences on hundreds of pages again.
    const questions = isRoad ? mods.questions.roadQuestions(items, e.road, now, horizonMs) : snap.count > 0 ? mods.questions.placeQuestions(items, subject, now, horizonMs) : [];
    const minorRows = minorFor(page) ?? [];
    const bbox = isRoad ? mods.entity.bboxOfItems(items.map((it) => mods.entityFile.indexItemFromFeature(it.f, now))) : null;
    return {
      ...snap,
      questions,
      questionsHtml: questions.length > 0 ? mods.questions.renderRoadQuestions(questions, stamp) : '',
      todayAnswer: answerOf(questions, 'today'),
      weekend: questions.find((q) => q.id === 'weekend') ?? null,
      factsHtml: noticeFactsHtml(items, { mods, now, title: factsTitle(subject), asOf }),
      minor: { count: minorRows.length, promoters: promotersOf(minorRows), html: minorHtml(mods, minorRows, now, page.kind === 'gemeente') },
      roads: roadsOf(items),
      bbox,
      asOf,
    };
  };

  return (page, { mapHref }) => {
    if (page.type === 'list') return listSnapshot(page.list, rows, mapHref);
    // A region page is /today/ for the rows of its region (region-pages.mjs); index rows carry the
    // region's name in `prov` ("South East", seen 1 Dec 2026).
    if (page.type === 'region') return listSnapshot('today', rows.filter((it) => it.prov === page.entity.name), mapHref);
    if (page.type === 'street') return streetSnapshot(page, mapHref);
    if (page.type === 'road' || page.type === 'place') return entitySnapshot(page, mapHref);
    return null;
  };
}

/** Road numbers among the items, most items first: the roads an area or place page links to. */
function roadsOf(items) {
  const tally = new Map();
  for (const it of items) {
    const road = it.f.properties.road;
    if (typeof road === 'string' && road !== '') tally.set(road, (tally.get(road) ?? 0) + 1);
  }
  return [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([road, count]) => ({ road, count }));
}
