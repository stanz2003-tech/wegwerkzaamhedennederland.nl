/**
 * Place mode as the map page drives it: entering and leaving it, a place picked in the search
 * box, the entity-page manifest that names a `?place=` / `?area=` slug, and the "Did you mean …?"
 * of the empty list. main.ts owns the state and hands this module what it needs (`PlaceHost`), so the
 * page entry does not grow with every mode. The pure parts live in ui/place-mode.ts.
 */
import { entityPagesNow, loadEntityPages, type EntityPages } from '../data/entity-pages';
import type { PlaceHit, PlaceLocation } from '../data/search-index';
import type { HistoryMarker, PlaceRef, UrlState } from '../data/url-state';
import type { AppMap } from '../map/map';
import type { DidYouMean } from './list';
import { createDidYouMean, placeFromHit, resolvePlace } from './place-mode';

export interface LeaveOptions {
  /** The caller moves on to something else (a place, a deep-linked item) that speaks for itself. */
  quiet?: boolean;
  /** A history entry of its own (default; the "× All places" button), not on the back button. */
  push?: boolean;
  /** Move the focus (default); not when the caller decides where it goes. */
  focus?: boolean;
}

export const QUIETLY: LeaveOptions = { quiet: true, push: false, focus: false };
const STEP: HistoryMarker = { wegwerk: true };
/** The longest an idle callback may wait once the page has loaded. */
const IDLE_TIMEOUT_MS = 3000;

/** Runs `cb` after `load`, at an idle moment (or soon, where the browser cannot tell). */
function whenPageIdle(cb: () => void): void {
  const idle = (): void => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => cb(), { timeout: IDLE_TIMEOUT_MS });
    else window.setTimeout(cb, 0);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}

export interface PlaceHost {
  url(): UrlState;
  setUrl(next: UrlState): void;
  dataOk(): boolean;
  render(): void;
  syncUrl(push: HistoryMarker | false): void;
  map(): AppMap | null;
  setQuery(q: string): void;
  /** Runs a place hit through the search box's own pick (lookup + frame + `pick`). */
  pickInSearch(hit: PlaceHit): void;
  /** Closes an open item without a history entry. */
  deselect(): void;
  leaveRoad(o: LeaveOptions): void;
  /** Answer in view, headline focused, spoken; `withMap`: the sheet at half on a phone. */
  showAnswer(withMap: boolean): void;
  /** Focus after leaving a subject, then speak unless quiet. */
  afterLeave(o: LeaveOptions): void;
  /** Re-paint an open detail (its link to the place page needs the manifest). */
  repaintDetail(): void;
  /** The sheet down to its handle, for a zoom-only pick on a phone. */
  peek(): void;
}

export interface PlaceController {
  /** The place of place mode once its name is known; a bare URL slug is not applied yet. */
  active(): PlaceRef | null;
  enter(place: PlaceRef, fit: boolean): void;
  exit(o?: LeaveOptions): void;
  /** A place, area or postcode from the search box. */
  pick(loc: PlaceLocation | null, zoom: number, hit: PlaceHit): void;
  /** Whether the map should be fitted to the place's items now (once). */
  takeFit(): boolean;
  wantFit(): void;
  /** The `didYouMean` option of the empty text-filter list, when a guess is known. */
  didYouMeanOpt(query: string): { didYouMean?: DidYouMean };
}

export function createPlaceController(host: PlaceHost): PlaceController {
  let pendingFit = false;

  const active = (): PlaceRef | null => {
    const p = host.url().place;
    return p && p.name ? p : null;
  };

  const enter = (place: PlaceRef, fit: boolean): void => {
    host.setUrl({ ...host.url(), place, road: null, query: '', route: null });
    pendingFit = fit;
    host.setQuery(place.name);
    host.deselect();
    host.render();
    host.syncUrl(STEP);
    host.showAnswer(true);
  };

  const exit = (o: LeaveOptions = {}): void => {
    host.setUrl({ ...host.url(), place: null });
    host.setQuery('');
    pendingFit = false;
    host.render();
    host.syncUrl(o.push === false ? false : STEP);
    host.afterLeave(o);
  };

  /** Frames the picked location; after the sheet moved, so the camera padding is the final one. */
  const frame = (loc: PlaceLocation | null, zoom: number): void => {
    const map = host.map();
    if (loc?.bbox) map?.fitBBox(loc.bbox, zoom);
    else if (loc) map?.flyTo(loc.center, zoom);
  };

  const pick = (loc: PlaceLocation | null, zoom: number, hit: PlaceHit): void => {
    const place = placeFromHit(hit, entityPagesNow());
    if (place) {
      enter(place, !loc);
      frame(loc, zoom);
      return;
    }
    // A postcode stays zoom-only.
    if (host.url().road) host.leaveRoad(QUIETLY);
    if (host.url().place) exit(QUIETLY);
    if (loc) host.peek();
    frame(loc, zoom);
  };

  const didYouMean = createDidYouMean((q) => {
    if (host.url().query === q && host.dataOk()) host.render();
  });

  // The manifest names a `?place=` / `?area=` slug and says which place and road pages exist (the
  // "day by day" links on the answer cards stay hidden until it is here, and when it fails; the
  // render below adds them). An unknown slug is dropped from the URL.
  const applyManifest = (pages: EntityPages | null): void => {
    const ref = host.url().place;
    if (ref) {
      const place = resolvePlace(ref, pages);
      if (!ref.name && place) {
        host.setQuery(place.name);
        pendingFit = true;
      }
      host.setUrl({ ...host.url(), place });
      host.syncUrl(false);
    }
    if (!host.dataOk()) return;
    host.render();
    host.repaintDetail();
  };
  // A place in the URL needs its name now; otherwise the manifest (some 6,700 places) waits until
  // the map is up, so it never competes with the start data. A search asks for it sooner.
  const loadManifest = (): void => void loadEntityPages().then(applyManifest);
  if (host.url().place) loadManifest();
  else whenPageIdle(loadManifest);

  return {
    active,
    enter,
    exit,
    pick,
    takeFit() {
      const fit = pendingFit;
      pendingFit = false;
      return fit;
    },
    wantFit() {
      pendingFit = true;
    },
    didYouMeanOpt(query) {
      const hit = didYouMean(query);
      return hit ? { didYouMean: { label: hit.label, onPick: () => host.pickInSearch(hit) } } : {};
    },
  };
}
