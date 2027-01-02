/**
 * App entry: wires the map, the panel (vehicle mode, search, filters, "Wanneer?", answer card,
 * list, detail) and the top bar around ONE question: "Kan ik erdoor?"
 *
 * Every filter is strict and shared — whatever the list shows is exactly what the map shows:
 * category chips, vehicle relevance, road mode (`?weg=a27`) or place mode (`?plaats=almkerk`) and
 * the chosen moment. Outside road and place mode the list follows the map viewport. The verdict
 * for the chosen vehicle mode colours the map, leads every list row and the detail, and is
 * summarised in one sentence above the list (in road and place mode: the answer card).
 *
 * Flow: URL state → map (PDOK basemap with fallbacks) → meta + werk-actueel + live → layers →
 * filters/list → detail on select. `werk-gepland.geojson` is loaded lazily the first time a
 * window beyond "Nu" or a future moment is chosen; `live.geojson` + `meta.json` refresh every
 * 90 s while the document is visible. URL state is written back debounced (replaceState); a
 * road, a place (ui/place-controller.ts) or an opened item gets its own history entry, so the
 * phone's back gesture undoes that step instead of leaving the site. The pure filtering lives in
 * ui/map-selection.ts, the answers in ui/map-answers.ts, the detail in ui/detail-controller.ts.
 */
import './styles/base.css';
import './styles/components.css';
import './styles/answer-card.css';
import './styles/place-search.css';
import './styles/route.css';
import './styles/chrome.css';
// map.css + the MapLibre stylesheet come in via src/map/map.ts.
import './styles/panel.css';
import './styles/panel-controls.css';
import './styles/app.css';

import site from '../site.config.json';
import { clearDetailCache } from './data/detail';
import { matchesRoad } from './data/entity';
import { bboxIntersects, bboxOf, countByCategory, type BBox, type SortId } from './data/filter';
import { loadIndexAll, rowsToItems, type IndexItem } from './data/index';
import { entityPagesNow } from './data/entity-pages';
import { DataLoadError, loadLiveRefresh, loadStartData } from './data/load';
import { DEFAULT_TIME_WINDOW } from './data/time';
import type { Category, ItemFeature } from './data/types';
import { adoptHashState, normalizeRoadParam, readStoredMode, readUrlState, storeMode, withoutPast, writeUrlState, type HistoryMarker, type UrlState } from './data/url-state';
import { verdictFor } from './data/verdict';
import { AppMap, NL_CENTER, NL_LAND_BOUNDS, NL_ZOOM } from './map/map';
import { loadAdsForMap, renewableSlot, wireCmpLinks } from './ui/ads';
import { reserveAnchorRoom } from './ui/bottom-anchor';
import { mountSavedPlaces } from './ui/saved-places';
import { createPanelAd } from './ui/panel-ad';
import { announce } from './ui/announce';
import { mountAnalytics } from './ui/analytics';
import { mountEmbed } from './ui/embed-bar';
import { mountCategoryChips } from './ui/chips';
import { mountSortSelect, mountSwitch } from './ui/controls';
import { createDetailController } from './ui/detail-controller';
import { mountLegend } from './ui/legend';
import { mountList } from './ui/list';
import { clearMapNotice, renderUpdatedLine, showMapNotice, wireUitlegLinks } from './ui/map-page';
import { modelFromFeature } from './ui/list-item';
import { relevanceLabel } from './ui/copy';
import { mountModeSelect } from './ui/mode-select';
import { mountPanel } from './ui/panel';
import { mountPanelLayout } from './ui/panel-layout';
import { renderMapAnswers } from './ui/map-answers';
import { judge, needsGepland as needsGeplandFor, orderForList, selectForQuestion, whenShowing, withVerdict } from './ui/map-selection';
import { lookupDeepLink } from './ui/deep-link';
import { dayWindowOf, type PanelAnswerEls } from './ui/panel-answer';
import { pickOfUrl } from './ui/date-pick';
import { mountSearch } from './ui/search';
import { QUIETLY, createPlaceController, type LeaveOptions } from './ui/place-controller';
import { createRouteController } from './ui/route-controller';
import { createMapData } from './ui/map-data';
import { placeMatcher, placeSubject, resolvePlace } from './ui/place-mode';
import { currentTheme, onThemeChange, prefersReducedMotion } from './ui/theme';
import { showToast } from './ui/toast';
import { renderStaleBanner } from './ui/stale-banner';
import { liveStatusFromMeta, mountTopbar, staleDataLabel, type LiveStatus } from './ui/topbar';
import { mountWhenControl } from './ui/when-control';
import { createPaintScheduler } from './ui/after-paint';
import { horizonMs } from './data/horizon';
import { createRoadOutline } from './ui/road-outline';

const REFRESH_MS = 90_000;
/** Upper bound on list models; the list itself renders in batches of 40. */
const LIST_MAX = 800;
/** Desktop: room between the floating panel and what the camera fits. */
const PANEL_GAP_PX = 24;
/** Phone only: low enough that the whole country fits above the half-open sheet (mobiel-11). */
const MOBILE_MIN_ZOOM = 5.4;
/** Below this viewport height the half sheet cannot show the answer under the sticky header. */
const SHORT_VIEWPORT_PX = 620;

function el<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Element ${selector} ontbreekt in de pagina`);
  return node;
}

/* ------------------------------------------------------------------ state */

const reducedMotion = prefersReducedMotion();
// Page links to the map carry their state after `#` (url-state.ts `adoptHashState`).
adoptHashState();
let url: UrlState = withoutPast(readUrlState(), Date.now());
// The vehicle mode sticks across visits unless the URL says otherwise.
if (!window.location.search.includes('v=')) {
  const stored = readStoredMode();
  if (stored) url = { ...url, mode: stored };
}
let sort: SortId = 'impact';
/** "Alleen wat voor … geldt": hide the items that do not apply to the vehicle mode. */
let hideNvt = true;
const data = createMapData({
  needsGepland: () => needsGepland(),
  onGepland: () => render(),
  onGeplandError: () => showToast('De geplande werkzaamheden konden niet worden geladen.', 'error'),
});
let dataOk = false;
let map: AppMap | null = null;
let localItems: Promise<readonly IndexItem[]> | null = null;
/** Set when road mode was entered before the map/data were ready: fit once they are. */
let pendingRoadFit = false;
/** Set when a text filter was typed (or came in the URL): fit the map to its matches once. */
let pendingQueryFit = url.query !== '';
let liveStatus: LiveStatus = { kind: 'loading' };
/** Road mode draws the whole course of the road softly under the items. */
const roadOutline = createRoadOutline(() => map);

/* ------------------------------------------------------------------ chrome */

mountEmbed();
const topbar = mountTopbar();
mountAnalytics();
mountSavedPlaces();
wireCmpLinks(() => showToast('Er worden nu geen advertenties of advertentiecookies gebruikt.'));

const stageEl = el<HTMLElement>('[data-stage]');
const mapEl = el<HTMLElement>('[data-map]');
const mapErrorEl = el<HTMLElement>('[data-map-error]');
const panelEl = el<HTMLElement>('[data-panel]');
const handleEl = el<HTMLElement>('[data-sheet-handle]');
const listEl = el<HTMLElement>('[data-list]');
const detailEl = el<HTMLElement>('[data-detail]');
const summaryEl = el<HTMLElement>('[data-summary]');
const answerEl = el<HTMLElement>('[data-answer]');
const staleEl = el<HTMLElement>('[data-stale]');
const hiddenBtn = el<HTMLButtonElement>('[data-hidden]');
const closedRoadsEl = el<HTMLElement>('[data-closed-roads]');
const listHeading = el<HTMLElement>('#list-heading');
const routeSlot = el<HTMLElement>('[data-route]');
const answerEls: PanelAnswerEls = { panel: panelEl, answer: answerEl, summary: summaryEl, hiddenBtn };

/** The data state everywhere it shows: the topbar pill, the banner above the answer, the card. */
function setLive(status: LiveStatus): void {
  liveStatus = status;
  topbar.setLive(status);
  renderStaleBanner(staleEl, status);
}
setLive({ kind: 'loading' });

/* ------------------------------------------------------------------ helpers */

function catSet(): Set<Category> | null {
  return url.cats ? new Set(url.cats) : null;
}

function needsGepland(now = Date.now()): boolean {
  return needsGeplandFor(url, now) || url.route !== null; // a trip can meet work that starts on the way
}

const allItems = (): ItemFeature[] => data.items();
const ensureGepland = (): Promise<void> => data.ensureGepland();

function mapBounds(): BBox | null {
  return map ? map.getBBox() : null;
}

/** The moment every verdict is computed for. */
function momentAt(now: number): number {
  return url.moment ?? now;
}

const STEP: HistoryMarker = { wegwerk: true };

/**
 * Writes the state to the address bar. `push`: this was a step the back button should undo
 * (a road, a place, an opened item; mobiel-5); everything else replaces the current entry.
 */
function syncUrl(push: HistoryMarker | false = false): void {
  if (map) {
    url = { ...url, zoom: map.getZoom(), center: map.getCenter() };
  }
  writeUrlState(url, push ? { push: true, marker: push } : {});
}

/** Camera padding so `fitBounds` keeps the feature clear of the panel / sheet. */
function updatePadding(): void {
  if (!map) return;
  const mobile = panel.isMobile();
  map.setPadding({
    top: 24,
    right: 24,
    bottom: mobile ? Math.min(panel.coveredPx() + 16, Math.round(stageEl.clientHeight * 0.6)) : 24,
    // The panel is wider on a wide screen (tokens.css --panel-w): measure it instead of assuming.
    left: mobile ? 24 : panelEl.offsetLeft + panelEl.offsetWidth + PANEL_GAP_PX,
  });
}

/* ------------------------------------------------------------------ rendering */

/** Signature of the dataset handed to the map, so panning does not re-upload the GeoJSON. */
let lastMapKey = '';
/** The road or place the "Wanneer?" row was last folded for ('' = none). */
let lastSubject = '';
/** What the last render put on screen, in the form a screen reader should hear it. */
let lastAnswerText = '';

function render(): void {
  const now = Date.now();
  const at = momentAt(now);
  const items = allItems();
  const cats = catSet();

  // 1. time, 2. route (judged over the whole trip), road or place, 3. text, 4. relevance, 5. categories.
  const route = routes.selection(now);
  const dayWin = route?.window ?? dayWindowOf(url, now);
  const place = places.active();
  const inPlace = place ? placeMatcher(place, entityPagesNow()) : null;
  // A new road or place: on a phone "Wanneer?" folds into one line above the answer card. Only
  // on a change of subject, so a refresh or another moment never folds a row the reader opened.
  const subject = url.road ?? (place ? `${place.kind}:${place.slug}` : '');
  const newSubject = subject !== lastSubject;
  if (newSubject) {
    lastSubject = subject;
    when.setCompact(subject !== '');
  }
  const { base, roadAll, placeAll } = route ? { base: route.base, roadAll: [], placeAll: [] } : selectForQuestion(items, url, inPlace, now);
  const judged = judge(base, url.mode, at, dayWin);
  const relevant = hideNvt ? judged.filter((j) => j.level !== 'nvt') : judged;
  chips.setCounts(countByCategory(relevant.map((j) => j.f)));
  const forMap = cats ? relevant.filter((j) => cats.has(j.f.properties.cat)) : relevant;

  const mapKey = `${at}|${url.time}|${url.day ?? ''}|${url.part ?? ''}|${url.cats?.join(',') ?? '*'}|${url.query}|${url.mode}|${hideNvt}|${url.road ?? ''}|${place?.slug ?? ''}|${route?.key ?? ''}|${forMap.length}|${items.length}`;
  if (mapKey !== lastMapKey) {
    lastMapKey = mapKey;
    map?.setItems(forMap.map(withVerdict));
    map?.setSelected(detail.selected()?.properties.id ?? null);
  }
  roadOutline.show(url.road);

  // Outside road mode the list follows the viewport; in road mode it is the whole road, and with
  // a text filter it is every match: "Almkerk" typed with the camera on Amsterdam must not answer
  // "In beeld: geen meldingen" while Almkerk has a closure (zoek-3).
  const bounds = url.road || url.query || place || route ? null : mapBounds();
  const inView = bounds ? forMap.filter((j) => bboxIntersects(bboxOf(j.f.geometry) ?? bounds, bounds)) : forMap;
  const ordered = route && sort === 'impact' ? route.order(inView.map((j) => j.f)) : orderForList(inView, sort, map?.getCenter() ?? null, now, url.road);
  const models = ordered.slice(0, LIST_MAX).map(modelFromFeature);
  if (route?.pending) route.pending === 'loading' ? list.setLoading() : list.setNotice('Zonder route weten we nog niet wat erop ligt.');
  else list.setItems(models, now, detail.selected()?.properties.id ?? null, {
    mode: url.mode,
    at,
    ...(dayWin ? { window: dayWin } : {}),
    total: ordered.length,
    ...(route ? { emptyIn: 'op je route' } : place || url.road ? { emptyIn: place ? `in ${placeSubject(place)}` : `op de ${url.road}` } : {}),
    ...(url.query ? { emptyQuery: url.query, ...(ordered.length === 0 ? places.didYouMeanOpt(url.query) : {}) } : {}),
  });

  // The sentence above the list counts what is in view including the items the relevance
  // switch hides, so it can say how many were hidden and for whom.
  const inViewAll = (cats ? judged.filter((j) => cats.has(j.f.properties.cat)) : judged).filter(
    (j) => !bounds || bboxIntersects(bboxOf(j.f.geometry) ?? bounds, bounds),
  );
  const answers = renderMapAnswers({
    els: answerEls,
    closedRoadsEl,
    url,
    place,
    inViewAll: inViewAll.map((j) => j.f),
    roadAll,
    placeAll,
    cats,
    total: ordered.length,
    hideNvt,
    zoom: map?.getZoom() ?? url.zoom ?? NL_ZOOM,
    dataAsOf: staleDataLabel(liveStatus, now),
    pages: entityPagesNow(),
    now,
    onExitRoad: () => exitRoad(),
    onExitPlace: () => places.exit(),
    onNow: () => backToNow(),
  });
  layout.setFilters({ cats, hideNvt, hidden: answers.hidden });
  lastAnswerText = routes.paint(now) ?? answers.text;
  routes.fitOnce();

  if (pendingRoadFit && map && url.road && forMap.length > 0) {
    pendingRoadFit = false;
    map.fitToFeatures(forMap.map((j) => j.f));
  }
  if (map && place && forMap.length > 0 && places.takeFit()) {
    map.fitToFeatures(forMap.map((j) => j.f));
  }
  if (pendingQueryFit && map && url.query && forMap.length > 0) {
    pendingQueryFit = false;
    map.fitToFeatures(forMap.map((j) => j.f));
  }
  // However the road or place came (a pick, a link from a road page, the back button): its answer
  // starts right under the header, not under the "Route plannen" bar.
  if (newSubject && subject !== '') panel.scrollTo(answerEl);
}

function showFatal(message: string): void {
  showMapNotice(mapErrorEl, message, () => void start(true));
  list.setError(message);
  setLive({ kind: 'error' });
}

/* ------------------------------------------------------------------ announcements */

/**
 * Speaks the answer on screen after a user action (never from moveend or the refresh; see
 * ui/announce.ts). When the choice needs the planned works that are still loading, the answer
 * on screen is not complete yet: "morgen: Geen hinder gemeld" spoken before werk-gepland arrived
 * would be a false all-clear, so we wait for it — and say nothing if it fails (the toast does).
 */
function announceAnswer(): void {
  if (!dataOk) return;
  const geplandLoad = data.geplandPending();
  if (needsGepland() && !data.geplandLoaded() && geplandLoad) {
    void geplandLoad.then(() => {
      if (data.geplandLoaded()) announce(lastAnswerText);
    });
    return;
  }
  announce(lastAnswerText);
}

/* ------------------------------------------------------------------ road and place mode */

/**
 * After entering a road or place: the answer in view, its headline focused and spoken. `withMap`
 * (place mode, owner decision 3): on a phone the sheet goes back to half, also from the full
 * sheet the search box opened, so the place shows on the map above the answer.
 */
function showAnswer(withMap = false, card: HTMLElement = answerEl): void {
  // On a short phone the half sheet is all sticky header: open it fully so the answer shows.
  const short = panel.isMobile() && window.innerHeight < SHORT_VIEWPORT_PX;
  if (withMap && panel.isMobile() && !short) panel.snap('half');
  else panel.ensureAtLeast(short ? 'full' : 'half');
  card.querySelector<HTMLElement>('.answer__headline')?.focus({ preventScroll: true });
  panel.scrollTo(card);
  announceAnswer();
}

function enterRoad(road: string, fit = true, push = true): void {
  const key = normalizeRoadParam(road) ?? road.trim().toUpperCase();
  if (!key) return;
  url = { ...url, road: key, place: null, query: '', route: null };
  pendingQueryFit = false;
  search.setQuery(key);
  if (detail.selected()) selectItem(null, false);
  pendingRoadFit = fit;
  render();
  syncUrl(push ? STEP : false);
  showAnswer();
}

/** `push` (default): "Alle wegen" is a step of its own; not when the caller moves on to something else. */
function exitRoad(o: LeaveOptions = {}): void {
  url = { ...url, road: null };
  search.setQuery('');
  pendingRoadFit = false;
  render();
  syncUrl(o.push === false ? false : STEP);
  afterLeave(o);
}

function afterLeave(o: LeaveOptions): void {
  // On a phone a focused input brings up the keyboard and the full sheet, while "Alle wegen"
  // asks for the map: there the focus goes to the list heading instead.
  if (o.focus !== false) {
    if (panel.isMobile()) listHeading.focus({ preventScroll: true });
    else search.focus();
  }
  if (!o.quiet) announceAnswer();
}

const places = createPlaceController({
  url: () => url,
  setUrl: (next) => (url = next),
  dataOk: () => dataOk,
  render,
  syncUrl,
  map: () => map,
  setQuery: (q) => search.setQuery(q),
  pickInSearch: (hit) => search.pickPlace(hit),
  deselect: () => detail.selected() && selectItem(null, false),
  leaveRoad: exitRoad,
  showAnswer,
  afterLeave,
  repaintDetail: () => detail.selected() && paintDetail(),
  peek: () => panel.snap('peek'),
});

const routes = createRouteController(
  {
    url: () => url,
    setUrl: (next) => (url = next),
    render,
    syncUrl,
    map: () => map,
    items: () => data.everything(),
    dataVersion: () => `${data.lastRefresh()}|${data.geplandLoaded()}`,
    ensureGepland: () => ensureGepland().then(() => data.geplandLoaded()),
    clearSearch: () => search.setQuery(''),
    deselect: () => detail.selected() && selectItem(null, false),
    showAnswer: (withMap) => showAnswer(withMap, routeSlot),
    afterLeave,
    dataAsOf: (now) => staleDataLabel(liveStatus, now),
    dataOk: () => dataOk,
    expand: (target) => (panel.isMobile() ? panel.snap('full') : panel.ensureAtLeast('half'), panel.scrollTo(target)),
  },
  { panel: panelEl, slot: routeSlot },
);

/* ------------------------------------------------------------------ detail view */

/** The ad under an opened melding (ui/panel-ad.ts); null when this page shows no ads. */
const panelAdSlot = renewableSlot(panelEl.querySelector<HTMLElement>('[data-ad-slot="panel"]'));
const panelAd = panelAdSlot ? createPanelAd(panelAdSlot) : null;

const detail = createDetailController({
  url: () => url,
  setUrl: (next) => (url = next),
  item: (id) => data.find(id) ?? null,
  map: () => map,
  syncUrl,
  enterRoad: (road) => enterRoad(road),
  setDetail: (open) => layout.setDetail(open),
  focusBack: () => layout.focusBack(),
  listSelected: (id) => list.setSelected(id),
  focusRow: (id) => list.focusItem(id),
  makeRoom: () => {
    panel.ensureAtLeast('half');
    updatePadding();
  },
  opened: () => panelAd?.meldingOpened(),
  closed: () => panelAd?.meldingClosed(),
  detailEl,
  listEl,
});
const selectItem = detail.select;
const paintDetail = detail.paint;

/* ------------------------------------------------------------------ UI mounts */

const panel = mountPanel(panelEl, handleEl, stageEl);
// Google's anchor ad at the bottom of the screen: the stage (map and sheet) ends above it.
reserveAnchorRoom(document.documentElement);
panel.onChange(() => {
  updatePadding();
  map?.resize();
});

const layout = mountPanelLayout(
  {
    panel: panelEl,
    filters: el<HTMLDetailsElement>('[data-filters]'),
    filtersSummary: el<HTMLElement>('[data-filters-summary]'),
    detailBar: el<HTMLElement>('[data-detail-bar]'),
    detail: detailEl,
  },
  panel,
  { onBack: () => detail.close(), onShare: () => void detail.share() },
);

const afterPaint = createPaintScheduler();
/** Its own queue: a moveend must never swallow a pending question change. */
const afterMove = createPaintScheduler();

/** The answer, list and detail on screen belong to the previous question (see questionChanged). */
function setUpdating(on: boolean): void {
  panelEl.classList.toggle('is-updating', on);
  for (const region of [answerEl, listEl, detailEl]) region.toggleAttribute('aria-busy', on);
}

/**
 * After the user changed the question (vehicle, moment, day): load what it needs, repaint list,
 * map and detail, write the URL and speak the new answer. The repaint waits until the tapped
 * chip or button has been painted (ui/after-paint.ts, INP); until then the old answer is dimmed
 * and busy, so it is never read as the answer to the new question.
 */
function questionChanged(): void {
  if (needsGepland()) void ensureGepland();
  setUpdating(true);
  afterPaint.schedule(() => {
    try {
      render();
      if (detail.selected()) paintDetail();
    } finally {
      setUpdating(false);
    }
    syncUrl();
    announceAnswer();
  });
}

const modeSelect = mountModeSelect(el<HTMLElement>('[data-mode]'), url.mode, (mode) => {
  url = { ...url, mode };
  storeMode(mode);
  relevance.setLabel(relevanceLabel(mode));
  questionChanged();
});

const list = mountList(listEl, {
  onSelect: (id) => selectItem(id),
  onHover: (id) => map?.setHover(id),
  onReset: () => {
    url = { ...url, cats: null, time: DEFAULT_TIME_WINDOW, moment: null, day: null, part: null, query: '', road: null, place: null };
    hideNvt = true;
    chips.setSelected(null);
    when.setSelected(DEFAULT_TIME_WINDOW);
    when.setPick(null);
    relevance.set(true);
    search.setQuery('');
    render();
    syncUrl();
    announceAnswer();
  },
  onRetry: () => void start(true),
  onRoad: (road) => enterRoad(road),
  reveal: (row) => panel.scrollTo(row, 'nearest'),
  onClearQuery: () => {
    url = { ...url, query: '' };
    pendingQueryFit = false;
    search.setQuery('');
    render();
    syncUrl();
    search.focus();
  },
});

const chips = mountCategoryChips(el<HTMLElement>('[data-cats]'), (cats) => {
  url = { ...url, cats: cats ? [...cats] : null };
  render();
  syncUrl();
  announceAnswer();
});

/** "Terug naar nu" in the answer card: the question goes back to this moment. */
function backToNow(): void {
  url = { ...url, time: DEFAULT_TIME_WINDOW, moment: null, day: null, part: null };
  when.setSelected(DEFAULT_TIME_WINDOW);
  when.setPick(null);
  questionChanged();
}

const when = mountWhenControl(
  el<HTMLElement>('[data-when]'),
  { time: url.time, pick: pickOfUrl(url) },
  {
    onChange: (id) => {
      url = { ...url, time: id, moment: null, day: null, part: null };
      questionChanged();
    },
    onPick: (pick) => {
      url = {
        ...url,
        moment: pick?.kind === 'moment' ? pick.at : null,
        day: pick?.kind === 'day' ? pick.date : null,
        part: pick?.kind === 'day' ? pick.part : null,
      };
      questionChanged();
    },
  },
);

const relevance = mountSwitch(el<HTMLElement>('[data-relevant]'), relevanceLabel(url.mode), true, (on) => {
  hideNvt = on;
  render();
});

closedRoadsEl.addEventListener('click', (e) => {
  const road = (e.target as HTMLElement).closest<HTMLElement>('[data-road]')?.dataset.road;
  if (road) enterRoad(road);
});

hiddenBtn.addEventListener('click', () => {
  hideNvt = false;
  relevance.set(false);
  render();
});

const sortSelect = mountSortSelect(el<HTMLElement>('[data-sort]'), sort, (id) => {
  sort = id;
  render();
});

mountLegend(el<HTMLElement>('[data-legend]'));

const search = mountSearch(el<HTMLElement>('[data-search]'), {
  localItems: () => (localItems ??= loadIndexAll()
    .then((f) => rowsToItems(f.rows))
    .catch(() => {
      localItems = null;
      return [] as readonly IndexItem[];
    })),
  onPickItem: (hit) => {
    if (data.byId(hit.id)) {
      selectItem(hit.id);
      return;
    }
    void resolveDeepLink(hit.id, true);
  },
  onPickPlace: (loc, zoom, hit) => places.pick(loc, zoom, hit),
  onPickRoad: (road) => enterRoad(road),
  onQuery: (q) => {
    if (url.road && q === '') {
      exitRoad();
      return;
    }
    if (url.place && q === '') {
      places.exit();
      return;
    }
    // A typed text filter replaces place and route mode: one subject at a time.
    url = { ...url, query: q, place: q ? null : url.place, route: q ? null : url.route };
    pendingQueryFit = q !== '';
    render();
    syncUrl();
  },
  // On a phone the keyboard takes the lower half of the screen: open the sheet fully so the
  // search box sits at the top and the suggestions above the keyboard (mobiel-4).
  onFocus: () => (panel.isMobile() ? panel.snap('full') : panel.ensureAtLeast('half')),
  // The suggestions show the verdict the list row shows: same vehicle, same moment.
  context: () => {
    const now = Date.now();
    const day = dayWindowOf(url, now);
    return { mode: url.mode, at: momentAt(now), ...(day ? { window: day } : {}) };
  },
});

search.setQuery(url.road ?? url.query);
sortSelect.set(sort);
chips.setSelected(catSet());
modeSelect.set(url.mode);

wireUitlegLinks(reducedMotion);

/* ------------------------------------------------------------------ data */

/** Bumped by every deep link, so a slow werk-gepland load never opens a link the reader has left. */
let deepLinkSeq = 0;

/**
 * Opens the item behind `?id=` (a page link, a shared link, a search pick, the back button), also
 * when it is planned and werk-gepland still has to load (ui/deep-link.ts). `push`: picked by the user.
 */
async function resolveDeepLink(id: string, push = false): Promise<void> {
  const seq = ++deepLinkSeq;
  const openBefore = detail.selected();
  // An item that is already loaded opens at once, as before; only the others wait for werk-gepland.
  const known = data.find(id);
  const found = known ? ({ kind: 'found', feature: known } as const) : await lookupDeepLink(id, data);
  // The reader moved on while werk-gepland loaded (another link, the back button, an item tapped).
  if (seq !== deepLinkSeq || detail.selected() !== openBefore) return;
  if (found.kind !== 'found') {
    // 'unknown': werk-gepland failed to load, and its own toast already says so.
    if (found.kind === 'gone') showToast('Deze melding staat niet meer in de actuele gegevens.', 'error');
    url = { ...url, id: null };
    syncUrl();
    return;
  }
  ensureItemVisible(found.feature);
  selectItem(id, true, push && !detail.selected());
}

/** Relaxes the filters so a deep-linked item is actually on the map. */
function ensureItemVisible(feature: ItemFeature): void {
  const now = Date.now();
  const p = feature.properties;
  const showAt = whenShowing(p, url, now);
  if (showAt) {
    url = { ...url, ...showAt };
    when.setSelected(url.time);
    when.setPick(pickOfUrl(url));
    // A planned item shows at its start: the answer for that moment needs werk-gepland too.
    if (needsGepland(now)) void ensureGepland();
  }
  const cats = catSet();
  if (cats && !cats.has(p.cat)) {
    url = { ...url, cats: null };
    chips.setSelected(null);
  }
  if (url.road && !matchesRoad(p.road, url.road)) exitRoad(QUIETLY);
  const place = places.active();
  if (place && !placeMatcher(place, entityPagesNow())(p)) places.exit(QUIETLY);
  if (hideNvt && verdictFor(p, url.mode, {}).level === 'nvt') {
    hideNvt = false;
    relevance.set(false);
  }
  render();
}

async function start(retry = false): Promise<void> {
  if (retry) {
    clearMapNotice(mapErrorEl);
    list.setLoading();
    setLive({ kind: 'loading' });
  }
  try {
    const loaded = await loadStartData();
    dataOk = true;
    data.setStart(loaded);
    clearMapNotice(mapErrorEl);
    setLive(liveStatusFromMeta(loaded.meta));
    when.setHorizon(horizonMs());
    renderUpdatedLine(loaded.meta);
    if (needsGepland()) void ensureGepland();
    if (url.road) pendingRoadFit = true;
    if (url.place) places.wantFit();
    render();
    for (const warning of loaded.warnings) {
      showToast(`Onderdeel niet geladen: ${warning}`, 'error');
    }
    if (url.id) void resolveDeepLink(url.id);
  } catch (err) {
    dataOk = false;
    const message = err instanceof DataLoadError ? err.message : err instanceof Error ? err.message : 'Onbekende fout';
    showFatal(message);
  }
}

async function refresh(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  try {
    const next = await loadLiveRefresh();
    clearDetailCache();
    data.setLive(next);
    setLive(liveStatusFromMeta(next.meta));
    when.setHorizon(horizonMs());
    when.refresh();
    renderUpdatedLine(next.meta);
    render();
    const open = detail.selected();
    if (open && !data.find(open.properties.id)) selectItem(null);
  } catch {
    // One failed refresh is not stale data: judge the age of what we have, so the warning appears
    // once it is really older than STALE_AFTER_MINUTES (owner decision: 30 minutes).
    const meta = data.meta();
    if (meta) {
      setLive(liveStatusFromMeta(meta));
      render();
    }
  }
}

/* ------------------------------------------------------------------ boot */

/** Fits Cadzand to Vaals above the sheet: top padding 8, bottom exactly what the sheet covers. */
function frameCountry(): void {
  if (!map || map.userMoved || !panel.isMobile()) return;
  map.resize();
  map.fitBBox(NL_LAND_BOUNDS, 9, { top: 8, right: 16, bottom: panel.coveredPx() + 8, left: 16 });
}

async function boot(): Promise<void> {
  list.setLoading();
  // Data and basemap load in parallel: the list must never wait for PDOK.
  const started = start();
  map = await AppMap.create({
    container: mapEl,
    theme: currentTheme(),
    center: url.center ?? NL_CENTER,
    zoom: url.zoom ?? NL_ZOOM,
    attribution: site.attribution,
    reducedMotion,
    callbacks: {
      onSelect: (id) => selectItem(id, false),
      onHover: () => undefined,
      onMoveEnd: () => {
        // Road mode and a text filter list everything they match, wherever the camera is.
        // MapLibre fires moveend inside its own frame (and on every resize of the sheet): the
        // list follows once that frame is painted, not inside it (INP).
        if (!url.road && !url.query && !places.active() && !routes.active()) afterMove.schedule(render);
        syncUrl();
      },
      onBasemap: (kind) => {
        if (kind === 'openfreemap' || kind === 'raster') {
          showToast('De achtergrondkaart van het Kadaster is niet beschikbaar; we gebruiken een alternatief.');
        }
      },
    },
  });
  if (!map) {
    stageEl.dataset.noWebgl = '1';
    showToast('Deze browser kan de interactieve kaart niet tonen. De lijst werkt gewoon.', 'error');
  }
  roadOutline.apply();
  updatePadding();
  // Without a camera in the URL, frame the country in the part of the stage the panel leaves
  // free. On desktop that is the default zoom re-centred next to the panel (the BRT tiles only
  // carry water and terrain fills from zoom 7, so we do not zoom out below it); on a phone the
  // sheet covers half the stage, so there we fit the whole country into what is left.
  if (map && url.center === null && url.zoom === null && !url.road && !url.place && !url.route) {
    if (panel.isMobile()) {
      map.setMinZoom(MOBILE_MIN_ZOOM);
      frameCountry();
      // A turned phone gets the same frame again, until the user moved the map himself.
      window.addEventListener('orientationchange', () => window.setTimeout(frameCountry, 300));
    } else map.flyTo(NL_CENTER, NL_ZOOM);
  }
  onThemeChange((theme) => void map?.setTheme(theme));
  await started;
  // Only re-render when the data actually arrived: after a failure the list must keep the
  // error banner with its retry button instead of falling back to the empty state.
  if (map && dataOk) {
    // The first render may have run without a map; push the data into the new sources.
    lastMapKey = '';
    if (url.road) pendingRoadFit = true;
    if (url.place) places.wantFit();
    render();
    const open = detail.selected();
    if (open) {
      // A deep link can have its detail loaded before the map existed: re-apply the detour.
      map.fitToFeature(open);
      map.setDetour(detail.detour());
    }
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (detail.selected()) {
    e.preventDefault();
    detail.close();
    return;
  }
  if (panel.isMobile() && panel.getSnap() !== 'peek') {
    e.preventDefault();
    panel.snap('peek');
  }
});

window.setInterval(() => void refresh(), REFRESH_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - data.lastRefresh() > REFRESH_MS) void refresh();
});
/**
 * The back (and forward) button: restores the subject (road or place), the text filter and the
 * open item of that entry. Vehicle, moment, filters and camera stay as they are now — closing an
 * item with the back gesture must not also undo the vehicle chosen while it was open.
 */
window.addEventListener('popstate', () => {
  // A link still waiting for werk-gepland belongs to the entry the reader just left.
  deepLinkSeq++;
  const next = readUrlState();
  const before = { road: url.road, place: url.place };
  const samePlace = next.place && before.place?.kind === next.place.kind && before.place.slug === next.place.slug;
  const place = next.place ? (samePlace ? before.place : resolvePlace(next.place, entityPagesNow())) : null;
  url = { ...url, road: next.road, place, query: next.query, id: next.id };
  routes.restore(next.route);
  search.setQuery(url.road ?? place?.name ?? url.query);
  pendingRoadFit = url.road !== null && url.road !== before.road;
  if (place !== null && !samePlace) places.wantFit();
  render();
  if (next.id) {
    if (next.id !== detail.selected()?.properties.id) void resolveDeepLink(next.id);
  } else if (detail.selected()) selectItem(null);
  else syncUrl();
  if (panel.isMobile()) panel.snap('half');
});

// The AdSense script (Google's anchor ad, and the ad in an opened melding) only once the map and
// its data are there (ui/ads.ts `loadAdsForMap`).
const booted = boot();
loadAdsForMap(booted);
