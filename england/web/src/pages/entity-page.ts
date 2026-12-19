/**
 * Shared logic of the road, area, place and street pages: load the entity file when it exists
 * (geometry + full detail incl. `periods`), fall back to the index (+ live.geojson) otherwise,
 * and drive the forecast block, the list and the small map from one set of items.
 */
import type { AnswerSubject } from '../data/answer';
import { featureFromIndexItem, parseCoord, splitForEntity } from '../data/entity';
import { indexItemFromFeature, loadEntityFile } from '../data/entity-file';
import type { ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import type { EntityItem, ItemDetail, ItemFeature, RoadType } from '../data/types';
import { setWhenParams, type UrlState } from '../data/url-state';
import { DEFAULT_VEHICLE_MODE, verdictFor, type VehicleMode } from '../data/verdict';
import type { EntityMap, EntityView } from '../map/entity-map';
import { mountPageMap, upgradeMapGeometry } from '../ui/entity-map-mount';
import { mountAnswerBar } from '../ui/answer-bar';
import { roadBadge } from '../ui/badge';
import { renderEntityList, renderEntityNotice } from '../ui/entity-list';
import { entitySections } from '../ui/entity-sections';
import { mountForecastBlock, type ForecastState } from '../ui/forecast-block';
import { focusNotice, noticeFromHash } from '../ui/notice-focus';
import { cameraParams, dayFromUrl, entityMapHref, mapContextQuery, mapHashHref, whenParamsOf, type MapTarget } from '../ui/map-link';
import { bodyAttr, setEmptyVisible } from '../ui/page-boot';

/** England with a margin (data/url-state.ts STOP_BOUNDS): a page point outside it is ignored. */
const PAGE_LON: readonly [number, number] = [-6.5, 1.9];
const PAGE_LAT: readonly [number, number] = [49.8, 55.9];

/** The page's own point (`data-lon` / `data-lat` on `<body>`), or null when absent or outside England. */
export function pagePoint(): [number, number] | null {
  const lon = parseCoord(bodyAttr('lon'), PAGE_LON[0], PAGE_LON[1]);
  const lat = parseCoord(bodyAttr('lat'), PAGE_LAT[0], PAGE_LAT[1]);
  return lon !== null && lat !== null ? [lon, lat] : null;
}

export interface EntitySource {
  /** Items with geometry and detail (EntityFile) or index points and no detail (fallback). */
  items: ForecastItem[];
  /** True when the EntityFile was used (real geometry for every item, periods available). */
  fromEntityFile: boolean;
}

/** Loads the entity file; null when it does not exist (no items) or fails. */
export async function loadEntitySource(kind: 'road' | 'gemeente', slug: string | null, filter?: (it: EntityItem) => boolean): Promise<EntitySource | null> {
  if (!slug) return null;
  try {
    const file = await loadEntityFile(kind, slug);
    if (!file) return null;
    const items = (filter ? file.items.filter(filter) : file.items).map((it) => ({ f: it.f, d: it.d }));
    return { items, fromEntityFile: true };
  } catch (err) {
    console.warn('[roadworks] entity file not loaded, using the index:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Fallback source: index rows (representative points) plus live features for their real lines. */
export function sourceFromIndex(rows: readonly IndexItem[], live: readonly ItemFeature[]): EntitySource {
  const liveById = new Map(live.map((f) => [f.properties.id, f]));
  return {
    items: rows.map((it) => ({ f: liveById.get(it.id) ?? featureFromIndexItem(it), d: null })),
    fromEntityFile: false,
  };
}

export function detailsOf(source: EntitySource): Map<string, ItemDetail> {
  const m = new Map<string, ItemDetail>();
  for (const it of source.items) if (it.d) m.set(it.f.properties.id, it.d);
  return m;
}

/** Initial vehicle mode of a page: the one in the URL, car by default (the site answers for drivers). */
export function initialMode(url: UrlState): VehicleMode {
  return url.mode;
}

export interface EntityPageOptions {
  subject: AnswerSubject;
  roadType?: RoadType | null;
  url: UrlState;
  source: EntitySource;
  view: EntityView;
  listEl: HTMLElement | null;
  forecastEl: HTMLElement | null;
  linkQuery?: string;
  /** What "On the big map" opens: road mode, or place mode for a woonplaats / gemeente (place / area). */
  mapTarget?: MapTarget;
  /** "20:17" while the data is stale: the answer for "now" then names that moment. */
  dataAsOf?: string;
}

/**
 * Writes `?t=` / `?day=` (and `?v=` for a mode other than car) back to the address bar so the page state can be shared, with
 * the same writer the map and the links to it use (ui/map-link.ts).
 */
function syncPageUrl(state: ForecastState): void {
  const params = new URLSearchParams(window.location.search);
  if (state.mode === DEFAULT_VEHICLE_MODE) params.delete('v');
  else params.set('v', state.mode);
  setWhenParams(params, whenParamsOf(state.selection));
  const qs = params.toString().replace(/%3A/g, ':');
  const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(null, '', next);
}

/** The forecast block's label for "now" (ui/forecast-block.ts `whenLabel`). */
const NOW_LABEL = 'now';

/** "Today", "Tomorrow", "Sat 3 Oct", "Sat 3 Oct 08:00": the heading of the list for a picked day or moment. */
export function selectionTitle(whenLabel: string): string {
  return whenLabel.charAt(0).toUpperCase() + whenLabel.slice(1);
}

/** "Nothing listed for today.", "Nothing listed for Sat 3 Oct.": the list for a picked day without rows. */
export function nothingListedText(whenLabel: string): string {
  return `Nothing listed for ${whenLabel}.`;
}

/**
 * The feature the entity map draws: the item plus its verdict level for the paint expressions.
 * Uses the same inputs as the list (timeline, and the day window when a day is picked), so the map
 * and the list next to it never disagree about the same item.
 */
function judged(items: readonly ForecastItem[], mode: VehicleMode, at: number, window?: { from: number; to: number }): ItemFeature[] {
  return items.map((it) => ({
    ...it.f,
    properties: {
      ...it.f.properties,
      v: verdictFor(it.f.properties, mode, {
        periods: it.d?.periods ?? null,
        ...(it.d?.tl ? { tl: it.d.tl } : {}),
        ...(it.d?.tlTo ? { tlTo: it.d.tlTo } : {}),
        ...(window ? { window } : { now: at }),
      }).level,
    } as ItemFeature['properties'],
  }));
}

/**
 * Wires the forecast block, the list, the map and its links of an entity page around one source.
 * Returns once the initial render is done; the map keeps loading in the background.
 */
export async function runEntityPage(opts: EntityPageOptions): Promise<void> {
  const { source, listEl } = opts;
  const now = Date.now();
  const rows = source.items.map((it) => indexItemFromFeature(it.f));
  const { active, upcoming } = splitForEntity(rows, now);
  const details = detailsOf(source);

  setEmptyVisible('entity-empty', active.length === 0 && upcoming.length === 0);

  let map: EntityMap | null = null;
  const byId = new Map(rows.map((r) => [r.id, r]));

  /** Renders the list for `state`; returns the ids it lists (also those behind "Show more"). */
  const renderList = (state: ForecastState): ReadonlySet<string> => {
    if (!listEl) return new Set();
    const listOpts = {
      mode: state.mode,
      at: state.at,
      ...(state.window ? { window: state.window } : {}),
      details,
      revealClosures: true,
      mapQuery: mapContextQuery(state.mode, state.selection),
      ...(opts.linkQuery ? { linkQuery: opts.linkQuery } : {}),
    };
    if (state.items === null) {
      const sections = entitySections({ subjectKind: opts.subject.kind, mode: state.mode, active, upcoming, now, listOpts });
      renderEntityList(listEl, sections, now, listOpts);
      return new Set(sections.flatMap((s) => s.items.map((it) => it.id)));
    }
    const listed = state.items.map((it) => byId.get(it.f.properties.id)).filter((it): it is IndexItem => it !== undefined);
    renderEntityList(listEl, [{ title: selectionTitle(state.whenLabel), items: listed }], now, listOpts);
    if (listed.length === 0) renderEntityNotice(listEl, nothingListedText(state.whenLabel));
    return new Set(listed.map((it) => it.id));
  };

  // "On the big map" next to the small map: the same question on the big map.
  const mapLink = document.getElementById('entity-map-link');
  const camera = cameraParams(mapLink?.getAttribute('href'));
  const syncMapLink = (state: ForecastState): void => {
    if (mapLink && opts.mapTarget) mapLink.setAttribute('href', entityMapHref(opts.mapTarget, mapContextQuery(state.mode, state.selection), opts.mapTarget.kind === 'road' ? '' : camera));
    // A page without a map mode of its own: the big map on the same spot, with the same question.
    else if (mapLink && camera) mapLink.setAttribute('href', mapHashHref(camera, mapContextQuery(state.mode, state.selection)));
  };

  const bar = opts.forecastEl ? mountAnswerBar(opts.forecastEl, opts.subject.kind === 'road' ? roadBadge(opts.subject.name, opts.roadType ?? null, { size: 'sm' }) : '') : null;
  const syncBar = (state: ForecastState): void => {
    bar?.update(state.whenLabel === NOW_LABEL && opts.dataAsOf ? `now (data as of ${opts.dataAsOf})` : state.whenLabel);
  };

  let state: ForecastState;
  const onState = (next: ForecastState): void => {
    state = next;
    renderList(next);
    map?.setItems(judged(source.items, next.mode, next.at, next.window));
    syncPageUrl(next);
    syncMapLink(next);
    syncBar(next);
  };

  const mode = initialMode(opts.url);
  state = {
    mode,
    selection: opts.url.moment ? { kind: 'moment', at: opts.url.moment } : { kind: 'all' },
    at: opts.url.moment ?? now,
    items: null,
    whenLabel: NOW_LABEL,
  };

  if (opts.forecastEl) {
    const block = mountForecastBlock(opts.forecastEl, {
      items: source.items,
      subject: opts.subject,
      roadType: opts.roadType ?? null,
      mode: state.mode,
      moment: opts.url.moment,
      // `?day=` (+ `&part=`), or the strip day of the map's `?t=today` / `?t=tomorrow`.
      day: dayFromUrl(opts.url, now),
      ...(opts.dataAsOf ? { dataAsOf: opts.dataAsOf } : {}),
      onChange: onState,
    });
    state = block.getState();
  }
  const shown = renderList(state);
  syncMapLink(state);
  syncBar(state);
  // Came from the map's detail view (#notice=<id>): open on that notice. Only when this list
  // shows it: one that ended, or falls on another day, leaves the list as it is.
  const fromMap = noticeFromHash(location.hash);
  if (fromMap && listEl && shown.has(fromMap)) focusNotice(listEl, fromMap);

  map = await mountPageMap(judged(source.items, state.mode, state.at, state.window), opts.view, {
    contextQuery: () => mapContextQuery(state.mode, state.selection),
  });
  if (map && !source.fromEntityFile) {
    // The index only knows a point per measure; the real line geometry arrives afterwards.
    const live = source.items.map((it) => it.f).filter((f) => f.geometry.type !== 'Point');
    void upgradeMapGeometry(map, rows, { geometry: live });
  }
}
