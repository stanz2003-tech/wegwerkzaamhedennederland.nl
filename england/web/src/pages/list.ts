/**
 * Entry script for the list pages (template `templates/list.html`).
 *
 * The data lists (`data-list` = a key of ui/list-summary.ts `LIST_WINDOW`: road closures, today,
 * tonight, this weekend) load the index (plus live.geojson for the window pages), keep what
 * belongs to the page and render it in batches (ui/list-sections.ts). `roads`, `places` and
 * `areas` are fully pre-rendered by the generator; there we only add a small state label next to
 * the existing links ("closed somewhere") and never touch that markup itself.
 *
 * A region page (template `region.html`) is the today list for one region: `data-region` names
 * it, `data-region-code` its index file (index/prov/E12000008.json), and the links to its areas,
 * places and roads get the same state labels as on /areas/, /places/ and /roads/.
 */
import '../styles/base.css';
import '../styles/chrome.css';
import '../styles/components.css';
import '../styles/entity-list.css';
import '../styles/pages.css';
import '../styles/list-filter.css';

import { dedupeItems, roadKey } from '../data/entity';
import { normalizeText } from '../data/filter';
import { indexItemFromRow, loadIndexAll, loadIndexProv, rowsToItems, type IndexItem } from '../data/index';
import { isIndexRow, loadLive } from '../data/load';
import { PAGE_PREFIX } from '../data/routes';
import { slugify, type ItemFeature } from '../data/types';
import type { VerdictLevel } from '../data/verdict';
import { renderEntityList, renderEntityNotice, renderEntitySkeleton } from '../ui/entity-list';
import { listView } from '../ui/list-sections';
import { isDataList, LIST_WINDOW, type DataList } from '../ui/list-summary';
import { DATA_NOTICE, bodyAttr, bootPage, setEmptyVisible, setText, showListNotice, stampUpdated, startEntityList } from '../ui/page-boot';
import { roadStateHtml, worstActiveByKey } from '../ui/road-state';
import { FILTER_LABELS, mountListFilter, type PrerenderedList } from './list-filter';

const UNAVAILABLE_NOTICE = "This list isn't available.";

/** Link prefixes of the pre-rendered lists (data/routes.ts). */
const ROAD_PREFIX = `/${PAGE_PREFIX.road}/`;
const PLACE_PREFIX = `/${PAGE_PREFIX.place}/`;
const AREA_PREFIX = `/${PAGE_PREFIX.area}/`;

function isPrerenderedList(v: string | undefined): v is PrerenderedList {
  return v === 'roads' || v === 'places' || v === 'areas';
}

/**
 * Whether a list merges live.geojson in, so incidents show up even when the index lags behind:
 * the window pages do; the closures page (7 days ahead) lists planned closures only.
 */
function needsLive(id: DataList): boolean {
  return LIST_WINDOW[id] !== '7d';
}

const list = bodyAttr('list');
/** The region of a region page (its name, as the index rows carry it); undefined on the national lists. */
const region = bodyAttr('region');
const regionCode = bodyAttr('regionCode');
const itemsEl = document.getElementById('list-items');
if (itemsEl && isDataList(list)) startEntityList(itemsEl, (el) => renderEntitySkeleton(el, 5));

const boot = bootPage();

// The pre-rendered lists are long (hundreds of places and A roads): a filter field on top.
const groupsEl = document.querySelector<HTMLElement>('.list-groups');
if (groupsEl && isPrerenderedList(list)) mountListFilter(groupsEl, FILTER_LABELS[list]);

/* ------------------------------ data-driven lists ----------------------------- */

/** One live feature as a positional index row (data/types.ts IndexRow); `hind` is always null. */
function rowOfFeature(f: ItemFeature): unknown[] {
  const p = f.properties;
  const point = f.geometry.type === 'Point' ? f.geometry.coordinates : null;
  return [
    p.id, p.cat, p.sub ?? null, p.sev, p.title, p.road ?? null, p.roadType ?? null,
    p.gemeente ?? null, p.woonplaats ?? null, p.prov ?? null, p.start, p.end ?? null,
    point?.[0] ?? 0, point?.[1] ?? 0, p.closed === true ? 1 : 0, null, 1,
    p.imp ?? 'onbekend', p.veh ?? null, p.per ? 1 : 0, p.spd ?? null, p.lc ?? null,
  ];
}

/** Live features that the index does not know yet, as index items (so they render identically). */
async function liveExtras(known: ReadonlySet<string>): Promise<IndexItem[]> {
  const features = await loadLive();
  const extras: IndexItem[] = [];
  for (const f of features) {
    if (known.has(f.properties.id)) continue;
    const row = rowOfFeature(f);
    if (isIndexRow(row)) extras.push(indexItemFromRow(row));
  }
  return extras;
}

/** On a region page only that region's rows (its own file, or the whole index as fallback). */
function inRegion(rows: IndexItem[]): IndexItem[] {
  return region ? rows.filter((it) => it.prov === region) : rows;
}

/** The rows of the page: its index file, plus the live extras where the page needs them. */
async function loadListRows(id: DataList): Promise<IndexItem[] | null> {
  let rows: IndexItem[];
  try {
    const index = await (region ? loadIndexProv(regionCode) : loadIndexAll());
    rows = inRegion(rowsToItems(index.rows));
  } catch (err) {
    console.warn('[roadworks] index not loaded:', err instanceof Error ? err.message : String(err));
    return null;
  }
  if (!needsLive(id)) return rows;
  try {
    return dedupeItems([...rows, ...inRegion(await liveExtras(new Set(rows.map((r) => r.id))))]);
  } catch (err) {
    console.warn('[roadworks] live.geojson not loaded:', err instanceof Error ? err.message : String(err));
    return rows;
  }
}

async function renderDataList(id: DataList): Promise<IndexItem[]> {
  const rows = await loadListRows(id);
  if (!rows) {
    showListNotice(itemsEl, DATA_NOTICE, renderEntityNotice);
    return [];
  }
  const now = Date.now();
  const view = listView(id, rows, now);
  setText('list-summary', view.summary);
  setListAnswer(view.motorwayAnswer);
  setEmptyVisible('list-empty', view.counts.changes === 0 && view.counts.background === 0);

  if (itemsEl) {
    renderEntityList(itemsEl, view.sections, now);
    if (view.motorwayHtml) itemsEl.insertAdjacentHTML('afterbegin', view.motorwayHtml);
  }
  return rows;
}

/** The motorways in one sentence under the heading (the window pages); hidden when there are none. */
function setListAnswer(text: string): void {
  const el = document.getElementById('list-answer');
  if (!el) return;
  el.textContent = text;
  el.hidden = text === '';
}

/* ----------------------------- pre-rendered lists ---------------------------- */

/**
 * Puts a small label NEXT TO a pre-rendered link, once. Never inside it: text inside the badge
 * link runs on from the road number ("A1" + "29" reads "A129"), and the link's own markup must
 * stay exactly what the generator wrote.
 */
function addSiblingLabel(a: HTMLAnchorElement, html: string): void {
  if (!html || a.dataset.stateLabel === '1') return;
  a.dataset.stateLabel = '1';
  a.insertAdjacentHTML('afterend', html);
  // The badge rows lay their <li> out with `display: contents`; this keeps badge and label together.
  a.parentElement?.classList.add('has-state');
}

function slugFromHref(href: string, prefix: string): string | null {
  if (!href.startsWith(prefix)) return null;
  const rest = href.slice(prefix.length).replace(/\/$/, '');
  return rest === '' || rest.includes('/') ? null : rest;
}

function decorate(prefix: string, worst: ReadonlyMap<string, VerdictLevel>, keyOf: (slug: string, a: HTMLAnchorElement) => string | null): void {
  document.querySelectorAll<HTMLAnchorElement>(`.list-groups a[href^="${prefix}"]`).forEach((a) => {
    const slug = slugFromHref(a.getAttribute('href') ?? '', prefix);
    if (!slug) return;
    const key = keyOf(slug, a);
    addSiblingLabel(a, roadStateHtml(key ? worst.get(key) : null));
  });
}

function decorateRoads(rows: readonly IndexItem[], now: number): void {
  const worst = worstActiveByKey(rows, (it) => {
    const key = roadKey(it.road);
    return key ? [key] : [];
  }, now);
  decorate(ROAD_PREFIX, worst, (slug) => roadKey(slug));
}

/** Keyed by both the normalised name and the slug, so either lookup works. */
function keysOfName(name: string | null): string[] {
  return name ? [normalizeText(name), slugify(name)] : [];
}

function decoratePlaces(rows: readonly IndexItem[], now: number): void {
  const places = worstActiveByKey(rows, (it) => keysOfName(it.woonplaats), now);
  const byText = (slug: string, a: HTMLAnchorElement): string => normalizeText(a.textContent ?? '') || slug;
  decorate(PLACE_PREFIX, places, (slug, a) => (places.has(byText(slug, a)) ? byText(slug, a) : slug));
}

function decorateAreas(rows: readonly IndexItem[], now: number): void {
  const areas = worstActiveByKey(rows, (it) => keysOfName(it.gemeente), now);
  // An area link may read "All roadworks in Kent": look it up by its data-area, else its slug.
  decorate(AREA_PREFIX, areas, (slug, a) => (a.dataset.area ? normalizeText(a.dataset.area) : slug));
}

async function renderPrerendered(id: PrerenderedList): Promise<void> {
  try {
    const rows = rowsToItems((await loadIndexAll()).rows);
    const now = Date.now();
    if (id === 'roads') decorateRoads(rows, now);
    else {
      // /places/ groups its places under area headings that link to the area page.
      if (id === 'places') decoratePlaces(rows, now);
      decorateAreas(rows, now);
    }
  } catch (err) {
    // The page is complete without the hints; stay quiet.
    console.warn('[roadworks] current state not added:', err instanceof Error ? err.message : String(err));
  }
}

async function main(): Promise<void> {
  stampUpdated(await boot.meta);
  if (isDataList(list)) {
    const rows = await renderDataList(list);
    // A region page: the state of its areas, places and roads next to their links, from its own rows.
    if (region && rows.length > 0) {
      const now = Date.now();
      decorateAreas(rows, now);
      decoratePlaces(rows, now);
      decorateRoads(rows, now);
    }
    return;
  }
  if (isPrerenderedList(list)) {
    await renderPrerendered(list);
    return;
  }
  if (itemsEl) renderEntityNotice(itemsEl, UNAVAILABLE_NOTICE);
}

boot.adsAfter(main());
