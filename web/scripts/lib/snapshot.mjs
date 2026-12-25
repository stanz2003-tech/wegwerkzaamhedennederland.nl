/**
 * Server-visible content: at build time, road, place and street pages get the answer card, the count, the
 * first 20 roadworks and the question block ("Is de A2 vandaag dicht?", "Is er morgen een weg dicht
 * in Mildam?"), from the same data files the pages load in
 * the browser (`DATA_BASE` roads/<slug>.json and gemeenten/<slug>.json), computed with the same
 * TypeScript functions (web/src/ui/entity-snapshot.ts, ui/road-questions.ts). The lists
 * /afsluitingen/, /vandaag/ and /dit-weekend/ get their summary and first rows (ui/list-sections.ts),
 * bridge pages their openings of the coming week (ui/bridge-openings.ts).
 *
 * Why: search engines and AI crawlers read the HTML as served. Until 2026-10 that held only
 * template text and a hidden "Geen meldingen voor …", while ~90% of the clicks come from searches
 * for a street or place (docs/groei-onderzoek-2026-10.md, fase 2). The page script replaces the
 * snapshot with the live data at once; the snapshot names the moment of its data.
 *
 * Never throws: a file that fails to load falls back to the index rows (as the page does), and
 * without data no page gets a snapshot (the page then renders as before).
 */

import { fingerprint, itemsFingerprint } from './lastmod.mjs';
import { factsTitle, meldingFactsHtml, meldingSummary, summaryHtml } from './melding-facts.mjs';
import { importSrc } from './ts-loader.mjs';

const FETCH_TIMEOUT_MS = 30_000;
const CONCURRENCY = 16;
/** The whole fetch phase: a hanging data host must not run the deploy past its 20 minutes. */
const BUDGET_MS = 5 * 60_000;
const MAX_REPORTED_FAILURES = 5;

/**
 * GET a JSON file: the parsed body, null on 404 (no file = no items, or v2 data), throws otherwise.
 */
async function fetchEntity(url, fetchImpl, budget) {
  const signal = budget ? AbortSignal.any([AbortSignal.timeout(FETCH_TIMEOUT_MS), budget]) : AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const res = await fetchImpl(url, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** One retry: a single slow response (two of 960 in a test run) should not cost a page its list. */
async function fetchEntityRetry(url, fetchImpl, budget) {
  try {
    return await fetchEntity(url, fetchImpl, budget);
  } catch (err) {
    if (budget?.aborted) throw err;
    return fetchEntity(url, fetchImpl, budget);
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
 * Loads the entity files of these road and gemeente slugs. Per slug: the items array, `null` when
 * the file does not exist (404), `undefined` when it failed to load or did not validate.
 * @returns {Promise<{ roads: Map<string, any[] | null | undefined>, gemeenten: Map<string, any[] | null | undefined>, failed: number }>}
 */
export async function loadEntityFiles({ dataBase, roads, gemeenten, fetchImpl = globalThis.fetch, warn = console.warn, isEntityFile, budgetMs = BUDGET_MS }) {
  const budget = AbortSignal.timeout(budgetMs);
  const base = dataBase.endsWith('/') ? dataBase : `${dataBase}/`;
  const jobs = [...roads.map((slug) => ({ kind: 'roads', slug })), ...gemeenten.map((slug) => ({ kind: 'gemeenten', slug }))];
  let failed = 0;
  const results = await pool(jobs, CONCURRENCY, async ({ kind, slug }) => {
    try {
      if (budget.aborted) throw new Error('tijdbudget op');
      const json = await fetchEntityRetry(`${base}${kind}/${encodeURIComponent(slug)}.json`, fetchImpl, budget);
      if (json === null) return null;
      if (isEntityFile && !isEntityFile(json)) throw new Error('geen geldig entiteitsbestand');
      return json.items;
    } catch (err) {
      failed++;
      if (failed <= MAX_REPORTED_FAILURES) warn(`[gen-pages] ${kind}/${slug}.json niet geladen (${err?.message ?? err}) – val terug op de index`);
      return undefined;
    }
  });
  if (failed > MAX_REPORTED_FAILURES) warn(`[gen-pages] … en nog ${failed - MAX_REPORTED_FAILURES} entiteitsbestanden niet geladen`);
  const out = { roads: new Map(), gemeenten: new Map(), failed };
  jobs.forEach((job, i) => out[job.kind].set(job.slug, results[i]));
  return out;
}

/** The TypeScript modules the snapshots are computed with. */
export async function loadSnapshotModules() {
  const [snapshot, questions, entity, entityFile, index, filter, types, format, load, listSections, entityList, bridgeOpenings, bridgeSelect, street, forecast, detail, checkNotes] = await Promise.all([
    importSrc('ui/entity-snapshot.ts'),
    importSrc('ui/road-questions.ts'),
    importSrc('data/entity.ts'),
    importSrc('data/entity-file.ts'),
    importSrc('data/index.ts'),
    importSrc('data/filter.ts'),
    importSrc('data/types.ts'),
    importSrc('ui/format.ts'),
    importSrc('data/load.ts'),
    importSrc('ui/list-sections.ts'),
    importSrc('ui/entity-list.ts'),
    importSrc('ui/bridge-openings.ts'),
    importSrc('data/bridge-select.ts'),
    importSrc('data/street.ts'),
    importSrc('data/forecast.ts'),
    importSrc('ui/detail.ts'),
    importSrc('ui/check-notes.ts'),
  ]);
  return { snapshot, questions, entity, entityFile, index, filter, types, format, load, listSections, entityList, bridgeOpenings, bridgeSelect, street, forecast, detail, checkNotes };
}

/** The list pages with a snapshot; /files/ has none: a traffic jam of 06:41 says nothing later. */
const SNAPSHOT_LISTS = new Set(['afsluitingen', 'vandaag', 'weekend']);
const BRIDGE_DAYS = 7;
/** Openings written into a bridge page; a busy bridge has well over a hundred a week. */
export const BRIDGE_SNAPSHOT_SLOTS = 30;

const LIST_WHEN = { vandaag: 'voor vandaag', weekend: 'voor dit weekend' };

/** "2.433 afsluitingen nu dicht · …" as the page says it, or a count where its line is an intro. */
function listStampText(id, view, format) {
  if (/[0-9]/.test(view.summary)) return view.summary;
  const n = (count, one, many) => `${format.formatCount(count)} ${count === 1 ? one : many}`;
  const parts = [`${n(view.counts.changes, 'melding', 'meldingen')} ${LIST_WHEN[id] ?? ''}`.trim()];
  if (view.counts.background > 0) parts.push(`${n(view.counts.background, 'langdurige maatregel loopt', 'langdurige maatregelen lopen')} al langer`);
  return parts.join(' · ');
}

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The items a road or place page shows (`{ f, d }`), from its entity file or, like the page script
 * does without one, from the index points; null for other pages.
 */
function createItemSource({ mods, live, files }) {
  const rows = Array.isArray(live.index?.rows) ? mods.index.rowsToItems(live.index.rows) : [];
  const fromIndex = (list) => list.map((it) => ({ f: mods.entity.featureFromIndexItem(it), d: null }));
  const sanitize = (items) => mods.entityFile.sanitizeEntityItems({ items }).map((it) => ({ f: it.f, d: it.d }));
  const fileItems = (kind, slug) => {
    const items = files?.[kind]?.get(slug);
    return Array.isArray(items) ? sanitize(items) : null;
  };
  const gemeenteCache = new Map();
  const gemeenteItems = (slug, name) => {
    if (!gemeenteCache.has(slug)) gemeenteCache.set(slug, fileItems('gemeenten', slug) ?? fromIndex(mods.index.itemsInGemeente(rows, name)));
    return gemeenteCache.get(slug);
  };

  const itemsFor = (page) => {
    const e = page.entity;
    if (page.type === 'road') return fileItems('roads', e.slug) ?? fromIndex(mods.entity.itemsOnRoadLoose(rows, e.road));
    // A street page: the meldingen of its gemeente's file that lie on the street and name it
    // (web/src/data/street.ts). The index knows no street, so without the file there are none.
    if (page.type === 'street') return gemeenteItems(e.gemeenteSlug, e.gemeente).filter(mods.street.onStreet(e.street, e.woonplaats));
    if (page.kind === 'gemeente') return gemeenteItems(e.slug, e.naam);
    if (page.kind === 'woonplaats') {
      if (!e.gemeente) return fromIndex(mods.index.itemsInWoonplaats(rows, e.naam));
      const w = mods.filter.normalizeText(e.naam);
      const inGemeente = gemeenteItems(mods.types.slugify(e.gemeente), e.gemeente);
      return inGemeente.filter((it) => it.f.properties.woonplaats !== undefined && it.f.properties.woonplaats !== null && mods.filter.normalizeText(it.f.properties.woonplaats) === w);
    }
    return null;
  };

  // A bridge in a road: its road's file plus the meldingen without a road number of its gemeente,
  // narrowed by the same selection the page uses (web/src/data/bridge-select.ts, bridge-road.ts).
  const noRoadRows = () => rows.filter((it) => !it.road);
  const bridgeItems = (page) => {
    const e = page.entity;
    const profile = mods.bridgeSelect.bridgeProfile(e);
    const near = (it) => mods.filter.haversineKm(profile.point, [it.lon, it.lat]) <= BRIDGE_FALLBACK_KM;
    const onRoad = (page.roadSlug ? fileItems('roads', page.roadSlug) : null) ?? fromIndex(mods.entity.itemsOnRoadLoose(rows, e.road));
    const fromGemeente = page.gemeenteSlug ? fileItems('gemeenten', page.gemeenteSlug) : null;
    const noRoad = fromGemeente ? fromGemeente.filter((it) => !it.f.properties.road) : fromIndex(noRoadRows().filter(near));
    return { profile, items: mods.bridgeSelect.selectBridgeItems([...onRoad, ...noRoad], profile) };
  };
  return { rows, itemsFor, bridgeItems };
}

/** Index rows without a road number further than this from a bridge cannot count for it (bridge-select.ts). */
const BRIDGE_FALLBACK_KM = 6;
const isRoadBridgePage = (page) => page.type === 'bridge' && typeof page.entity.road === 'string' && page.entity.road.trim() !== '';

/**
 * Builds `fingerprintFor(page)` for the sitemap's <lastmod> (lastmod.mjs): what a road, place or
 * bridge page shows, as a short hash; null without data to judge (that build changes nothing).
 * @param {object} p   as for createSnapshotter
 */
export function createFingerprinter({ mods, live, files, now }) {
  if (!live) return null;
  const { itemsFor, bridgeItems } = createItemSource({ mods, live, files });
  const bridgeList = Array.isArray(live.bridges?.bridges) ? live.bridges.bridges : null;
  return (page) => {
    if (page.type === 'bridge') {
      if (!bridgeList) return null;
      // The schedule as the feed publishes it: the 7-day window around `now` and `openNow` move
      // with the clock alone, which made every busy bridge "changed" on every build.
      const entry = bridgeList.find((b) => b && b.id === page.entity.id);
      const openings = Array.isArray(entry?.openings) ? entry.openings : [];
      // A bridge in a road also shows the meldingen on and around it.
      if (isRoadBridgePage(page)) return fingerprint(['brug', openings, itemsFingerprint(bridgeItems(page).items, now)]);
      return fingerprint(['brug', openings]);
    }
    const items = page.type === 'road' || page.type === 'place' || page.type === 'street' ? itemsFor(page) : null;
    return items ? itemsFingerprint(items, now) : null;
  };
}

/**
 * Builds `snapshotFor(page, { mapHref })` for buildModel: the snapshot of a road, place, list or
 * bridge page, or null when there is nothing to base it on.
 * @param {object} p
 * @param {Awaited<ReturnType<typeof loadSnapshotModules>>} p.mods
 * @param {{ index: any, meta: any } | null} p.live   loadLiveFiles() result
 * @param {Awaited<ReturnType<typeof loadEntityFiles>> | null} p.files
 * @param {number} p.now
 */
export function createSnapshotter({ mods, live, files, now }) {
  if (!live) return null;
  const { rows, itemsFor, bridgeItems } = createItemSource({ mods, live, files });
  const generated = Date.parse(live.meta?.generated ?? live.index?.generated ?? '');
  const asOf = mods.format.fmtDayTime(Number.isFinite(generated) ? generated : now);
  const horizon = Date.parse(live.meta?.horizon?.until ?? '');
  const horizonMs = Number.isFinite(horizon) ? horizon : undefined;

  const listSnapshot = (list, listRows = rows, mapHref = '/') => {
    if (!SNAPSHOT_LISTS.has(list) || listRows.length === 0) return null;
    const view = mods.listSections.listView(list, listRows, now);
    const listOpts = view.linkQuery ? { linkQuery: view.linkQuery } : {};
    const { html, more } = mods.entityList.renderSectionsHtml(view.sections, now, listOpts, mods.snapshot.SNAPSHOT_ROWS);
    const stamp = `<p class="entity-snapshot__stamp">Stand van ${escapeHtml(asOf)}: ${escapeHtml(listStampText(list, view, mods.format))}</p>`;
    const moreLine = more > 0 ? `<p class="entity-snapshot__more">En nog ${more === 1 ? '1 melding' : `${mods.format.formatCount(more)} meldingen`}: <a href="${escapeHtml(mapHref)}">bekijk ze op de kaart</a>.</p>` : '';
    return { summary: view.summary, listHtml: `${stamp}${view.motorwayHtml}${html}${moreLine}`, asOf, motorways: view.motorways, motorwayAnswer: view.motorwayAnswer };
  };

  const bridgeList = Array.isArray(live.bridges?.bridges) ? live.bridges.bridges : null;
  const bridgeSnapshot = (page) => {
    const entry = bridgeList?.find((b) => b && b.id === page.entity.id);
    if (!entry) return null;
    const openings = mods.bridgeOpenings.parseOpenings(entry, now, BRIDGE_DAYS);
    const next = openings.find((o) => o.start >= now);
    let text;
    if (entry.openNow === true) text = `Stand van ${asOf}: de brug stond open voor de scheepvaart.`;
    else if (openings.length > 0) {
      const n = openings.length === 1 ? '1 geplande opening' : `${openings.length} geplande openingen`;
      text = `Stand van ${asOf}: ${n} in de komende ${BRIDGE_DAYS} dagen, de eerste ${mods.format.fmtDayTime(next?.start ?? openings[0].start)}.`;
    } else return null;
    // For the FAQ answer only a start still to come: "de eerste <verleden>" next to "gepland" read wrong.
    const first = next ? mods.format.fmtDayTime(next.start) : '';
    // The openings themselves, by date: the page names "vandaag" and "nu open" once its script runs.
    const shown = openings.slice(0, BRIDGE_SNAPSHOT_SLOTS);
    const rest = openings.length - shown.length;
    const days = mods.bridgeOpenings.openingsHtml(shown, now, { relativeDays: false });
    const more = rest > 0 ? `<li class="bridge-openings__notice">En nog ${rest === 1 ? '1 opening' : `${rest} openingen`} later deze week.</li>` : '';
    // The numbers behind the stamp, for the page's own answer to "Wanneer gaat … open?" (text.mjs bridgeFaq).
    const opening = { count: openings.length, first, openNow: entry.openNow === true };
    return { openingsHtml: `<li class="bridge-openings__notice">${escapeHtml(text)}</li>${days}${more}`, asOf, opening };
  };

  /** The answer card and list of a bridge in a road, plus its openings when it has any. */
  const roadBridgeSnapshot = (page, mapHref) => {
    const { profile, items } = bridgeItems(page);
    const roadType = ['A', 'N', 'S', 'E', 'lokaal'].includes(page.roadType) ? page.roadType : null;
    const bridge = mods.bridgeSelect.bridgeWithArticle(page.entity.name);
    const snap = mods.snapshot.entitySnapshot({ items, subject: mods.bridgeSelect.bridgeSubject(profile), roadType, now, horizonMs, asOf, mapHref, bridge });
    const openings = bridgeSnapshot(page);
    return { ...snap, openingsHtml: openings?.openingsHtml ?? '', opening: openings?.opening ?? null, asOf };
  };

  /** "vr 20 nov 07:00 – vr 18 dec 17:00"; with the year when it is not this one. */
  const spanLabel = (p) => {
    const start = mods.format.fmtDayTimeYear(Date.parse(p.start), now);
    const end = Date.parse(p.end ?? '');
    return Number.isFinite(end) ? `${start} – ${mods.format.fmtDayTimeYear(end, now)}` : `vanaf ${start}, einde niet opgegeven`;
  };

  /**
   * A street page (street-pages.mjs): the card asks about the street, the block answers the four
   * questions about it, and `closure` holds the facts of the melding the page exists for.
   */
  const streetSnapshot = (page, mapHref) => {
    const e = page.entity;
    const items = itemsFor(page);
    const snap = mods.snapshot.entitySnapshot({ items, subject: { kind: 'straat', name: e.street }, roadType: null, now, horizonMs, asOf, mapHref, bridge: `${e.named} in ${e.woonplaats}` });
    const questions = mods.questions.streetQuestions(items, e.street, e.named, now, horizonMs);
    const answerOf = (id) => questions.find((q) => q.id === id)?.a ?? '';
    const main = items.find((it) => mods.street.earnsStreetPage(it.f.properties, now)) ?? items[0] ?? null;
    const closure = main
      ? {
          period: spanLabel(main.f.properties),
          kind: mods.format.kindLabel(main.f.properties.cat, main.f.properties.sub),
          src: String(main.d?.src ?? main.f.properties.src ?? '').trim(),
          detour: typeof main.d?.detour === 'string' ? main.d.detour.trim() : '',
        }
      : null;
    return {
      ...snap,
      questionsHtml: mods.questions.renderRoadQuestions(questions, `stand van ${asOf}`),
      todayAnswer: answerOf('vandaag'),
      howLong: answerOf('hoelang'),
      weekend: { q: questions.find((q) => q.id === 'weekend')?.q ?? '', a: answerOf('weekend') },
      closure,
      asOf,
    };
  };

  return (page, { mapHref }) => {
    if (page.type === 'list') return listSnapshot(page.list);
    if (page.type === 'street') return streetSnapshot(page, mapHref);
    // A province page is /vandaag/ for the rows of its province (province-pages.mjs).
    if (page.type === 'province') return listSnapshot('vandaag', rows.filter((it) => it.prov === page.entity.name), mapHref);
    if (isRoadBridgePage(page)) return roadBridgeSnapshot(page, mapHref);
    if (page.type === 'bridge') return bridgeSnapshot(page);
    if (page.type !== 'road' && page.type !== 'place') return null;
    const items = itemsFor(page);
    if (!items) return null;
    const e = page.entity;
    const subject = page.type === 'road' ? { kind: 'road', name: e.road } : { kind: page.kind, name: e.naam };
    const roadType = page.type === 'road' && ['A', 'N', 'S', 'E', 'lokaal'].includes(e.type) ? e.type : null;
    const snap = mods.snapshot.entitySnapshot({ items, subject, roadType, now, horizonMs, asOf, mapHref });
    // A place with nothing reported gets no question block: its card already says "Niets gemeld",
    // and four times "Nee, … in <plaats>" would be the same sentences on ~2,000 pages again.
    const questions =
      page.type === 'road'
        ? mods.questions.roadQuestions(items, e.road, now, horizonMs)
        : snap.count > 0
          ? mods.questions.placeQuestions(items, subject, now, horizonMs)
          : [];
    const questionsHtml = questions.length > 0 ? mods.questions.renderRoadQuestions(questions, `stand van ${asOf}`) : '';
    // "Ja. Rijbaan dicht bij …" for the meta description of a motorway page (text.mjs roadDescription).
    const todayAnswer = page.type === 'road' ? questions.find((q) => q.id === 'vandaag')?.a ?? '' : '';
    // The weekend question and answer, for the line under the answer card (groei-onderzoek 2026-11 §2.3).
    const weekendQ = questions.find((q) => q.id === 'weekend');
    const weekend = weekendQ ? { q: weekendQ.q, a: weekendQ.a } : null;
    const factsHtml = meldingFactsHtml(items, { mods, now, title: factsTitle(subject), asOf });
    const here = page.type === 'road' ? `op de ${e.road}` : page.kind === 'gemeente' ? `in de gemeente ${e.naam}` : `in ${e.naam}`;
    const summary = summaryHtml(meldingSummary(items, { mods, now }), { mods, now, here, asOf, count: snap.count });
    return { ...snap, questionsHtml, todayAnswer, weekend, factsHtml, summaryHtml: summary, asOf };
  };
}
