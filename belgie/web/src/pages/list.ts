/**
 * Entry script for the seven list pages (template `web/templates/list.html`).
 *
 * `afsluitingen`, `files`, `vandaag` and `dit-weekend` are data-driven: they load the index
 * (plus live.geojson for the files page), filter by category and time window, and render the
 * result in batches. `wegen` and `plaatsen` are fully pre-rendered by the generator; there we
 * only add a small state label next to the existing links ("rijbaan dicht gemeld") and never
 * touch that markup itself.
 *
 * A province page (template `province.html`, scripts/lib/province-pages.mjs) is `vandaag` for one
 * province: `data-prov` names it, `data-prov-code` its index file (index/prov/BE-VAN.json), and the
 * links to its gemeenten and roads get the same state labels as on /plaatsen/ and /wegen/.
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
import { slugify } from '../data/types';
import type { VerdictLevel } from '../data/verdict';
import { renderEntityList, renderEntityNotice, renderEntitySkeleton } from '../ui/entity-list';
import { formatCount, plural } from '../ui/format';
import { listView } from '../ui/list-sections';
import type { DataList } from '../ui/list-summary';
import { bodyAttr, bootPage, setEmptyVisible, setText, showListNotice, stampUpdated, startEntityList } from '../ui/page-boot';
import { roadStateHtml, worstActiveByKey } from '../ui/road-state';
import { FILTER_LABELS, mountListFilter } from './list-filter';

const DATA_NOTICE = 'De actuele meldingen konden niet worden geladen. Probeer het later nog eens of bekijk de kaart.';

type PrerenderedList = 'wegen' | 'plaatsen';

/** Whether a page needs live.geojson merged in (which items it shows: ui/list-sections.ts). */
interface ListConfig {
  /** Merge live.geojson so files/incidents show up even if the index lags behind. */
  live: boolean;
}

const CONFIG: Record<DataList, ListConfig> = {
  afsluitingen: { live: false },
  files: { live: true },
  vandaag: { live: true },
  weekend: { live: true },
};

function isDataList(v: string | undefined): v is DataList {
  return v === 'afsluitingen' || v === 'files' || v === 'vandaag' || v === 'weekend';
}

function isPrerenderedList(v: string | undefined): v is PrerenderedList {
  return v === 'wegen' || v === 'plaatsen';
}

const list = bodyAttr('list');
/** The province of a province page; undefined on the national lists. */
const prov = bodyAttr('prov');
const provCode = bodyAttr('provCode');
const itemsEl = document.getElementById('list-items');
if (itemsEl && isDataList(list)) startEntityList(itemsEl, (el) => renderEntitySkeleton(el, 5));

const boot = bootPage();

// The pre-rendered lists are long (342 gemeenten, 550 N-roads): a filter field on top (zoek-9).
const groupsEl = document.querySelector<HTMLElement>('.list-groups');
if (groupsEl && isPrerenderedList(list)) mountListFilter(groupsEl, FILTER_LABELS[list]);

/* ------------------------------ data-driven lists ----------------------------- */

/** Live features that the index does not know yet, as index items (so they render identically). */
async function liveExtras(known: ReadonlySet<string>): Promise<IndexItem[]> {
  const features = await loadLive();
  const extras: IndexItem[] = [];
  for (const f of features) {
    const p = f.properties;
    if (known.has(p.id)) continue;
    const row: unknown = [
      p.id,
      p.cat,
      p.sub ?? null,
      p.sev,
      p.title,
      p.road ?? null,
      p.roadType ?? null,
      p.gemeente ?? null,
      p.woonplaats ?? null,
      p.prov ?? null,
      p.start,
      p.end ?? null,
      f.geometry.type === 'Point' ? (f.geometry.coordinates[0] ?? 0) : 0,
      f.geometry.type === 'Point' ? (f.geometry.coordinates[1] ?? 0) : 0,
      p.closed === true ? 1 : 0,
      p.hind ?? null,
      1,
      // Contract v3 positions; `imp` is absent in v2 files and then read as `onbekend`.
      p.imp ?? 'onbekend',
      p.veh ?? null,
      p.per ? 1 : 0,
      p.spd ?? null,
      p.lc ?? null,
    ];
    if (isIndexRow(row)) extras.push(indexItemFromRow(row));
  }
  return extras;
}

/** On a province page only that province's rows (its own file, or the whole index as fallback). */
function inProvince(rows: IndexItem[]): IndexItem[] {
  return prov ? rows.filter((it) => it.prov === prov) : rows;
}

async function renderDataList(id: DataList): Promise<IndexItem[]> {
  const cfg = CONFIG[id];
  let rows: IndexItem[];
  try {
    const index = await (prov ? loadIndexProv(provCode) : loadIndexAll());
    rows = inProvince(rowsToItems(index.rows));
  } catch (err) {
    console.warn('[wegwerk] index niet geladen:', err instanceof Error ? err.message : String(err));
    showListNotice(itemsEl, DATA_NOTICE, renderEntityNotice);
    return [];
  }

  if (cfg.live) {
    try {
      rows = dedupeItems([...rows, ...inProvince(await liveExtras(new Set(rows.map((r) => r.id))))]);
    } catch (err) {
      console.warn('[wegwerk] live.geojson niet geladen:', err instanceof Error ? err.message : String(err));
    }
  }

  const now = Date.now();
  const view = listView(id, rows, now);
  setText('list-summary', view.summary);
  setListAnswer(view.motorwayAnswer);
  setEmptyVisible('list-empty', view.counts.changes === 0 && view.counts.background === 0);

  if (itemsEl) {
    renderEntityList(itemsEl, view.sections, now, { linkQuery: view.linkQuery });
    if (view.motorwayHtml) itemsEl.insertAdjacentHTML('afterbegin', view.motorwayHtml);
  }
  return rows;
}

/** The motorways in one sentence under the heading (/vandaag/, /dit-weekend/); hidden when there are none. */
function setListAnswer(text: string): void {
  const el = document.getElementById('list-answer');
  if (!el) return;
  el.textContent = text;
  el.hidden = text === '';
}

/* ----------------------------- pre-rendered lists ---------------------------- */

/**
 * Puts a small label NEXT TO a pre-rendered link, once. Never inside it: text inside the badge
 * link ran on from the road number ("A1" + "29" read "A129"), and the link's own markup must stay
 * exactly what the generator wrote.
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
  decorate('/weg/', worst, (slug) => roadKey(slug));
}

function decoratePlaces(rows: readonly IndexItem[], now: number): void {
  // Keyed by both the normalised name and the slug, so either lookup works.
  const keysOfName = (name: string | null): string[] => (name ? [normalizeText(name), slugify(name)] : []);
  const places = worstActiveByKey(rows, (it) => keysOfName(it.woonplaats), now);
  const gemeenten = worstActiveByKey(rows, (it) => keysOfName(it.gemeente), now);
  const byText = (slug: string, a: HTMLAnchorElement): string => normalizeText(a.textContent ?? '') || slug;
  decorate('/plaats/', places, (slug, a) => (places.has(byText(slug, a)) ? byText(slug, a) : slug));
  // The gemeente link reads "Alle werkzaamheden in de gemeente X": look it up by its slug.
  decorate('/gemeente/', gemeenten, (slug, a) => (a.dataset.gemeente ? normalizeText(a.dataset.gemeente) : slug));
}

async function decorateRoadsOrPlaces(id: 'wegen' | 'plaatsen'): Promise<void> {
  const index = await loadIndexAll();
  const rows = rowsToItems(index.rows);
  if (id === 'wegen') decorateRoads(rows, Date.now());
  else decoratePlaces(rows, Date.now());
}

async function renderPrerendered(id: PrerenderedList): Promise<void> {
  try {
    await decorateRoadsOrPlaces(id);
  } catch (err) {
    // The page is complete without the hints; stay quiet.
    console.warn('[wegwerk] actuele stand niet toegevoegd:', err instanceof Error ? err.message : String(err));
  }
}

async function main(): Promise<void> {
  stampUpdated(await boot.meta);
  if (isDataList(list)) {
    const rows = await renderDataList(list);
    // A province page: the state of its gemeenten and roads next to their links, from its own rows.
    if (prov && rows.length > 0) {
      decoratePlaces(rows, Date.now());
      decorateRoads(rows, Date.now());
    }
    return;
  }
  if (isPrerenderedList(list)) {
    await renderPrerendered(list);
    return;
  }
  if (itemsEl) renderEntityNotice(itemsEl, 'Deze lijst is niet beschikbaar.');
}

boot.adsAfter(main());
