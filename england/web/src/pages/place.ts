/**
 * Entry script for /roadworks/<place>/ and /area/<area>/ (template `templates/place.html`).
 *
 * Loads `gemeenten/<area>.json` — for a place the file of its area, filtered on the place name —
 * and answers "Can I get through Shrewsbury on <date>?" with the forecast block. Falls back to
 * the region shard of the index (index/prov/<E12…>.json, then index/all.json) filtered on the
 * place or area name when the file is absent. The contract codes stay Dutch: `woonplaats` is a
 * place, `gemeente` an area.
 */
import '../styles/base.css';
import '../styles/chrome.css';
import '../styles/components.css';
import '../styles/answer-card.css';
import '../styles/entity-list.css';
import '../styles/pages.css';
import '../styles/answer-bar.css';

import { slugFromPath } from '../data/entity-file';
import { normalizeText } from '../data/filter';
import { itemsInGemeente, itemsInWoonplaats, loadIndexAll, loadIndexProv, rowsToItems, type IndexItem } from '../data/index';
import { loadLive } from '../data/load';
import { PAGE_PREFIX } from '../data/routes';
import type { EntityItem, IndexFile } from '../data/types';
import { slugify } from '../data/types';
import { readUrlState } from '../data/url-state';
import { renderEntityNotice, renderEntitySkeleton } from '../ui/entity-list';
import { DATA_NOTICE, bodyAttr, bootPage, dataAsOfLabel, showListNotice, stampUpdated, startEntityList } from '../ui/page-boot';
import { releaseForecastSlot } from '../ui/forecast-slot';
import { updateQuestionBlock } from '../ui/question-block';
import { placeQuestions } from '../ui/road-questions';
import { horizonMs } from '../data/horizon';
import { loadEntitySource, pagePoint, runEntityPage, sourceFromIndex, type EntitySource } from './entity-page';

const ZOOM_PLACE = 12;
const ZOOM_AREA = 10;

const kind = bodyAttr('placeKind') === 'gemeente' ? 'gemeente' : 'woonplaats';
const name = bodyAttr('placeName');
const area = bodyAttr('area') ?? (kind === 'gemeente' ? name : undefined);
const regionCode = bodyAttr('regionCode');

const listEl = document.getElementById('entity-list');
const forecastEl = document.getElementById('entity-forecast');
startEntityList(listEl, (el) => renderEntitySkeleton(el, 4));

const boot = bootPage();

/** Region shard first; the full index is the fallback when the shard is missing. */
async function loadRows(): Promise<IndexFile> {
  try {
    return await loadIndexProv(regionCode);
  } catch (err) {
    console.warn('[roadworks] region index not loaded, using the full index:', err instanceof Error ? err.message : String(err));
    return loadIndexAll();
  }
}

function filterForPlace(all: readonly IndexItem[], placeName: string): IndexItem[] {
  return kind === 'gemeente' ? itemsInGemeente(all, placeName) : itemsInWoonplaats(all, placeName);
}

async function fallbackSource(placeName: string): Promise<EntitySource | null> {
  const [indexRes, liveRes] = await Promise.allSettled([loadRows(), loadLive()]);
  if (indexRes.status === 'rejected') {
    console.warn('[roadworks] index not loaded:', indexRes.reason);
    return null;
  }
  const rows = filterForPlace(rowsToItems(indexRes.value.rows), placeName);
  return sourceFromIndex(rows, liveRes.status === 'fulfilled' ? liveRes.value : []);
}

/** The area file to load: /area/<slug>/ itself, or for a place the area the build names (slug first, else its name). */
function areaSlugOf(placeName: string): string | null {
  if (kind === 'gemeente') return slugFromPath(window.location.pathname, `/${PAGE_PREFIX.area}/`) ?? slugify(placeName);
  return bodyAttr('areaSlug') ?? (area ? slugify(area) : null);
}

/** The page's own slug, for "On the big map" (`place=` / `area=`). */
function ownSlug(placeName: string): string {
  const prefix = kind === 'gemeente' ? PAGE_PREFIX.area : PAGE_PREFIX.place;
  return slugFromPath(window.location.pathname, `/${prefix}/`) ?? slugify(placeName);
}

async function main(): Promise<void> {
  const meta = await boot.meta;
  stampUpdated(meta);
  const dataAsOf = dataAsOfLabel(meta);

  if (!name) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  const w = normalizeText(name);
  const filter = kind === 'woonplaats' ? (it: EntityItem): boolean => it.f.properties.woonplaats !== undefined && normalizeText(it.f.properties.woonplaats) === w : undefined;
  const source = (await loadEntitySource('gemeente', areaSlugOf(name), filter)) ?? (await fallbackSource(name));
  if (!source) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  updateQuestionBlock((now) => placeQuestions(source.items, { kind, name }, now, horizonMs()), meta);

  const point = pagePoint();
  const view = point ? { center: point, zoom: kind === 'gemeente' ? ZOOM_AREA : ZOOM_PLACE } : {};

  await runEntityPage({
    subject: { kind, name },
    url: readUrlState(),
    source,
    view,
    listEl,
    forecastEl,
    mapTarget: { kind, slug: ownSlug(name) },
    ...(dataAsOf ? { dataAsOf } : {}),
  });
}

// Whatever happened, the reserved forecast slot must not stay a skeleton.
boot.adsAfter(main().finally(() => releaseForecastSlot(forecastEl)));
