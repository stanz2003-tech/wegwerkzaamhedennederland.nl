/**
 * Entry script for /road/<slug>/ (template `templates/road.html`).
 *
 * Loads `roads/<slug>.json` (every notice of the road with geometry and full detail, incl.
 * recurring `periods`) and answers "Is the M25 closed on <date>?" with the forecast block under
 * the heading. When that file is absent (a road without notices) it falls back to index/all.json
 * filtered on the road number + live.geojson for the real geometry of incidents. Without
 * JavaScript the pre-rendered page stays as it is.
 */
import '../styles/base.css';
import '../styles/chrome.css';
import '../styles/components.css';
import '../styles/answer-card.css';
import '../styles/entity-list.css';
import '../styles/pages.css';
import '../styles/answer-bar.css';

import { bboxOf, unionBbox, type BBox } from '../data/filter';
import { itemsOnRoadLoose, parseBbox } from '../data/entity';
import { slugFromPath } from '../data/entity-file';
import { loadIndexAll, rowsToItems } from '../data/index';
import { loadLive } from '../data/load';
import { roadSlug } from '../data/road-number';
import { PAGE_PREFIX } from '../data/routes';
import { ROAD_TYPES, type RoadType } from '../data/types';
import { readUrlState } from '../data/url-state';
import type { EntityView } from '../map/entity-map';
import { renderEntityNotice, renderEntitySkeleton } from '../ui/entity-list';
import { DATA_NOTICE, bodyAttr, bootPage, dataAsOfLabel, showListNotice, stampUpdated, startEntityList } from '../ui/page-boot';
import { releaseForecastSlot } from '../ui/forecast-slot';
import { updateQuestionBlock } from '../ui/question-block';
import { roadQuestions } from '../ui/road-questions';
import { horizonMs } from '../data/horizon';
import { loadEntitySource, pagePoint, runEntityPage, sourceFromIndex, type EntitySource } from './entity-page';

/** Zoom around the road's point when the page has no bbox and no geometry. */
const ROAD_POINT_ZOOM = 9;

const road = bodyAttr('road');
const roadType = roadTypeOf(bodyAttr('roadType'));
const listEl = document.getElementById('entity-list');
const forecastEl = document.getElementById('entity-forecast');
startEntityList(listEl, (el) => renderEntitySkeleton(el, 4));

const boot = bootPage();

/** `data-road-type` as a road type (M, A, B, lokaal); null for anything else. */
function roadTypeOf(attr: string | undefined): RoadType | null {
  return ROAD_TYPES.find((t) => t === attr) ?? null;
}

function mapView(bbox: BBox | null, point: [number, number] | null): EntityView {
  if (bbox) return { bbox };
  if (point) return { center: point, zoom: ROAD_POINT_ZOOM };
  return {};
}

async function fallbackSource(roadNumber: string): Promise<EntitySource | null> {
  const [indexRes, liveRes] = await Promise.allSettled([loadIndexAll(), loadLive()]);
  if (indexRes.status === 'rejected') {
    console.warn('[roadworks] index not loaded:', indexRes.reason);
    return null;
  }
  const rows = itemsOnRoadLoose(rowsToItems(indexRes.value.rows), roadNumber);
  return sourceFromIndex(rows, liveRes.status === 'fulfilled' ? liveRes.value : []);
}

async function main(): Promise<void> {
  const meta = await boot.meta;
  stampUpdated(meta);
  const dataAsOf = dataAsOfLabel(meta);

  if (!road) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  const slug = slugFromPath(window.location.pathname, `/${PAGE_PREFIX.road}/`) ?? roadSlug(road);
  const source = (await loadEntitySource('road', slug)) ?? (await fallbackSource(road));
  if (!source) {
    showListNotice(listEl, DATA_NOTICE, renderEntityNotice);
    return;
  }

  updateQuestionBlock((now) => roadQuestions(source.items, road, now, horizonMs()), meta);

  const bbox =
    parseBbox(bodyAttr('bbox')) ??
    unionBbox(source.items.map((it) => bboxOf(it.f.geometry)).filter((b): b is BBox => b !== null));

  await runEntityPage({
    subject: { kind: 'road', name: road },
    roadType,
    url: readUrlState(),
    source,
    view: mapView(bbox, pagePoint()),
    listEl,
    forecastEl,
    mapTarget: { kind: 'road', slug },
    ...(dataAsOf ? { dataAsOf } : {}),
  });
}

// Whatever happened, the reserved forecast slot must not stay a skeleton.
boot.adsAfter(main().finally(() => releaseForecastSlot(forecastEl)));
