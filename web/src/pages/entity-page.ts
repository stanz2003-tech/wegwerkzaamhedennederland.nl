/**
 * Shared logic of the road and place pages: load the EntityFile of contract v3 when it exists
 * (geometry + full detail incl. `periods`) with what goes on now from live.geojson, fall back to
 * the index (+ live.geojson) otherwise, and drive the forecast block, the list and the small map
 * from one set of items.
 */
import type { AnswerSubject } from '../data/answer';
import { featureFromIndexItem, splitForEntity } from '../data/entity';
import { indexItemFromFeature, loadEntityFile } from '../data/entity-file';
import type { ForecastItem } from '../data/forecast';
import type { IndexItem } from '../data/index';
import { belongsTo, withLive } from '../data/live-items';
import { LIVE_WAIT_MS, loadLiveFile, within } from '../data/load';
import type { ItemDetail, ItemFeature, LiveFile, RoadType } from '../data/types';
import { readStoredMode, setWhenParams, storeMode, withoutPast, type UrlState } from '../data/url-state';
import { verdictFor, type VehicleMode } from '../data/verdict';
import type { EntityMap, EntityView } from '../map/entity-map';
import { mountPageMap, upgradeMapGeometry } from '../ui/entity-map-mount';
import { mountAnswerBar } from '../ui/answer-bar';
import { roadBadge } from '../ui/badge';
import { renderEntityList, renderEntityNotice, type EntityListOptions } from '../ui/entity-list';
import { judgedStretch, saidByPage } from '../ui/entity-row';
import { entitySections } from '../ui/entity-sections';
import { mountForecastBlock, type ForecastState } from '../ui/forecast-block';
import { focusMelding, meldingFromHash } from '../ui/melding-focus';
import { cameraParams, dayFromUrl, entityMapHref, mapContextQuery, mapHashHref, whenParamsOf, type MapTarget } from '../ui/map-link';
import { openFirstRow, rememberOpen, restoreOpen, type OpenState } from '../ui/open-rows';
import { setEmptyVisible } from '../ui/page-boot';
import { nothingReported, pickedTitle } from '../ui/when-words';

export interface EntitySource {
  /** Items with geometry and detail (EntityFile) or index points and no detail (fallback). */
  items: ForecastItem[];
  /** True when the EntityFile was used (real geometry for every item, periods available). */
  fromEntityFile: boolean;
}

let liveFile: Promise<LiveFile | null> | null = null;

/** live.geojson, once for the page; null when it does not load. */
function loadLiveOnce(): Promise<LiveFile | null> {
  liveFile ??= loadLiveFile().catch((err: unknown) => {
    console.warn('[wegwerk] live.geojson niet geladen:', err instanceof Error ? err.message : String(err));
    return null;
  });
  return liveFile;
}

/** What a page shows of a file, and whether that can be what passes within the hour. */
interface EntityFilter {
  keep?: (it: ForecastItem) => boolean;
  /** Only works and closures: the page then does without live.geojson. */
  lastingOnly?: boolean;
}

/** Loads the EntityFile; null when it does not exist (v2 data / no items) or fails. */
export async function loadEntitySource(kind: 'road' | 'gemeente', slug: string | null, { keep, lastingOnly }: EntityFilter = {}): Promise<EntitySource | null> {
  if (!slug) return null;
  try {
    const live = lastingOnly ? null : loadLiveOnce();
    const file = await loadEntityFile(kind, slug);
    if (!file) return null;
    const items = withLive(file.items, live && (await within(live, LIVE_WAIT_MS)), belongsTo(file));
    return { items: keep ? items.filter(keep) : items, fromEntityFile: true };
  } catch (err) {
    console.warn('[wegwerk] entiteitsbestand niet geladen, val terug op de index:', err instanceof Error ? err.message : String(err));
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

/** Initial vehicle mode of a page: `?v=` wins, then the stored choice, then auto. */
export function initialMode(url: UrlState): VehicleMode {
  if (window.location.search.includes('v=')) return url.mode;
  return readStoredMode() ?? url.mode;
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
  /** A bridge page: the bridge with its article, for the question of the answer card. */
  bridge?: string;
  /** The place of a street page's street: its rows need not repeat it. */
  place?: string;
  /** What "Op de grote kaart" opens: road mode, or place mode for a woonplaats / gemeente. */
  mapTarget?: MapTarget;
  /** "20:17" while the data is stale: the answer for "nu" then names that moment. */
  dataAsOf?: string;
}

/**
 * Writes `?v=` / `?t=` / `?dag=` back to the address bar so the page state can be shared, with
 * the same writer the map and the links to it use (ui/map-link.ts).
 */
function syncPageUrl(state: ForecastState): void {
  const params = new URLSearchParams(window.location.search);
  if (state.mode === 'auto') params.delete('v');
  else params.set('v', state.mode);
  setWhenParams(params, whenParamsOf(state.selection));
  const qs = params.toString().replace(/%3A/g, ':');
  const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(null, '', next);
}

/** What the list and the map are asked: with a day or moment picked about then, else also ahead. */
function questionOf(state: ForecastState): Pick<EntityListOptions, 'mode' | 'at' | 'window' | 'coming'> {
  return { mode: state.mode, at: state.at, coming: state.items === null, ...(state.window ? { window: state.window } : {}) };
}

/**
 * The feature the entity map draws: the item plus its verdict level for the paint expressions.
 * Uses the same inputs as the list (timeline, the day window when a day is picked, a planned
 * measure over its own run, a running one over its next closure), so the map and the list next to
 * it never disagree about the same item.
 */
function judged(items: readonly ForecastItem[], state: ForecastState, now: number): ItemFeature[] {
  return items.map((it) => {
    const asked = state.window ?? judgedStretch(it, now, questionOf(state));
    return {
      ...it.f,
      properties: {
        ...it.f.properties,
        v: verdictFor(it.f.properties, state.mode, {
          periods: it.d?.periods ?? null,
          ...(it.d?.tl ? { tl: it.d.tl } : {}),
          ...(it.d?.tlTo ? { tlTo: it.d.tlTo } : {}),
          ...(asked ? { window: asked } : { now: state.at }),
        }).level,
      } as ItemFeature['properties'],
    };
  });
}

/** The street pages the build made for this page: it links to each of them (ui/entity-row.ts). */
function streetPageHrefs(): ReadonlySet<string> {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="/straat/"]'), (a) => a.getAttribute('href') ?? '');
  return new Set(links.filter((href) => href !== '' && href !== window.location.pathname));
}

/** The melding whose row in this list has the keyboard focus. */
function focusedRow(listEl: HTMLElement): string | null {
  const row = document.activeElement?.closest<HTMLElement>('summary[data-id]');
  return row && listEl.contains(row) ? (row.dataset.id ?? null) : null;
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
  // Read before the first render: the list the build wrote holds some of these links.
  const streetHrefs = streetPageHrefs();

  /** Fills the list for `state`; returns the ids it lists (also those behind its buttons). */
  const fillList = (listEl: HTMLElement, state: ForecastState, asked: OpenState['rows']): ReadonlySet<string> => {
    const listOpts: EntityListOptions = {
      ...questionOf(state),
      details,
      disclosure: true,
      revealClosures: true,
      asked,
      streetHrefs,
      ...saidByPage(opts.subject, opts),
      mapQuery: mapContextQuery(state.mode, state.selection),
      ...(opts.linkQuery ? { linkQuery: opts.linkQuery } : {}),
    };
    if (state.items === null) {
      const sections = entitySections({ subjectKind: opts.subject.kind, mode: state.mode, active, upcoming, now, listOpts });
      renderEntityList(listEl, sections, now, listOpts);
      return new Set(sections.flatMap((s) => s.items.map((it) => it.id)));
    }
    const listed = state.items.map((it) => byId.get(it.f.properties.id)).filter((it): it is IndexItem => it !== undefined);
    renderEntityList(listEl, [{ title: pickedTitle(state.whenLabel), items: listed }], now, listOpts);
    if (listed.length === 0) renderEntityNotice(listEl, nothingReported(state.whenLabel, state.mode));
    return new Set(listed.map((it) => it.id));
  };

  let opened: OpenState | null = null;
  /** Renders the list for `state`; what the reader had opened stays open. */
  const renderList = (state: ForecastState): ReadonlySet<string> => {
    if (!listEl) return new Set();
    opened = rememberOpen(listEl, focusedRow(listEl), opened);
    const ids = fillList(listEl, state, opened.rows);
    restoreOpen(listEl, opened);
    return ids;
  };

  // "Op de grote kaart" next to the small map: the same question on the big map (zoek-10).
  const mapLink = document.getElementById('entity-map-link');
  const camera = cameraParams(mapLink?.getAttribute('href'));
  const syncMapLink = (state: ForecastState): void => {
    if (mapLink && opts.mapTarget) mapLink.setAttribute('href', entityMapHref(opts.mapTarget, mapContextQuery(state.mode, state.selection), opts.mapTarget.kind === 'road' ? '' : camera));
    // A bridge: the big map on the same spot, with the same question (no road mode: that frames the whole road).
    else if (mapLink && camera) mapLink.setAttribute('href', mapHashHref(camera, mapContextQuery(state.mode, state.selection)));
  };

  const bar = opts.forecastEl ? mountAnswerBar(opts.forecastEl, opts.subject.kind === 'road' ? roadBadge(opts.subject.name, opts.roadType ?? null, { size: 'sm' }) : '') : null;
  const syncBar = (state: ForecastState): void => {
    bar?.update(state.whenLabel === 'nu' && opts.dataAsOf ? `nu (gegevens van ${opts.dataAsOf})` : state.whenLabel);
  };

  let state: ForecastState;
  const onState = (next: ForecastState): void => {
    state = next;
    storeMode(next.mode);
    renderList(next);
    map?.setItems(judged(source.items, next, now));
    syncPageUrl(next);
    syncMapLink(next);
    syncBar(next);
  };

  const mode = initialMode(opts.url);
  const url = withoutPast(opts.url, now);
  state = {
    mode,
    selection: url.moment ? { kind: 'moment', at: url.moment } : { kind: 'all' },
    at: url.moment ?? now,
    items: null,
    whenLabel: 'nu',
  };

  if (opts.forecastEl) {
    const block = mountForecastBlock(opts.forecastEl, {
      items: source.items,
      subject: opts.subject,
      roadType: opts.roadType ?? null,
      ...(opts.bridge ? { bridge: opts.bridge } : {}),
      mode: state.mode,
      moment: url.moment,
      // `?dag=` (+ `&deel=`), or the strip day of the map's `?t=vandaag` / `?t=morgen`.
      day: dayFromUrl(url, now),
      ...(opts.dataAsOf ? { dataAsOf: opts.dataAsOf } : {}),
      onChange: onState,
    });
    state = block.getState();
  }
  const shown = renderList(state);
  if (listEl && opts.subject.kind === 'straat') openFirstRow(listEl);
  if (url !== opts.url) syncPageUrl(state);
  syncMapLink(state);
  syncBar(state);
  // Came from "Meer over deze werkzaamheden" on the map (#melding=<id>): open on that melding.
  // Only when this list shows it: one that ended, or falls on another day, leaves the list as it is.
  const fromMap = meldingFromHash(location.hash);
  if (fromMap && listEl && shown.has(fromMap)) focusMelding(listEl, fromMap);

  map = await mountPageMap(judged(source.items, state, now), opts.view, {
    contextQuery: () => mapContextQuery(state.mode, state.selection),
  });
  if (map && !source.fromEntityFile) {
    // The index only knows a point per measure; the real line geometry arrives afterwards.
    const live = source.items.map((it) => it.f).filter((f) => f.geometry.type !== 'Point');
    void upgradeMapGeometry(map, rows, { geometry: live });
  }
}
