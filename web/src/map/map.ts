/**
 * The main map: basemap (with fallbacks), overlay sources/layers, hover + click + selection via
 * feature-state, camera helpers with panel-aware padding. WebGL2 failure → static fallback.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import '../styles/map.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {
  Map as MlMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type ErrorEvent,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  type PaddingOptions,
} from 'maplibre-gl';
import type { BBox } from '../data/filter';
import { bboxOf, padBbox } from '../data/filter';
import type { ItemFeature } from '../data/types';
import { attributionOptions, keepAttributionCompact } from './attribution';
import { MAP_LOCALE } from './locale';
import { isPdokTileFailure, loadBasemap, loadOpenFreeMap, renderStaticFallback, type BasemapKind, type ResolvedBasemap } from './basemap';
import { HIT_LAYERS, LAYERS, SRC_LINES, SRC_POINTS, ensureOverlay, setDetourData, setOverlayData, splitFeatures, updateOverlayData, type SplitData } from './layers';
import { unionBbox } from '../data/filter';
import { announceMap } from './ready';
import { ensureRoadOutline, setRoadOutlineData, type RoadLines } from './road-outline';
import { ensureRouteOverlay, setRouteData, type RouteDrawing } from './route-layers';
import { createResizeGate, type ResizeGate } from './resize-gate';
import { addSisterPins } from './sister-sites';
import type { BasemapTheme } from './restyle';

/**
 * MapLibre 6 loads its worker from `new URL('./maplibre-gl-worker.mjs', import.meta.url)`,
 * a path that neither the dev dep-optimizer nor the production bundle emits (it 404s, and the
 * style then never finishes loading). Vite's `?worker&url` bundles the worker with its shared
 * chunk and gives us the emitted URL, which we hand to MapLibre before creating any map.
 */
setWorkerUrl(workerUrl);

export const NL_CENTER: [number, number] = [5.29, 52.13];
export const NL_ZOOM = 7.2;
export const NL_BOUNDS: BBox = [3.2, 50.5, 7.3, 53.7];
/**
 * The land area, from Cadzand to Vaals and up to the Wadden: the first frame on a phone, where
 * NL_BOUNDS with its sea margin left Zeeland, Brabant and Limburg under the sheet (mobiel-11).
 */
export const NL_LAND_BOUNDS: BBox = [3.35, 50.75, 7.23, 53.56];
/**
 * Keeps the camera near the Netherlands. The south edge leaves room below Limburg: on a phone the
 * first frame puts the country above the half-open sheet, so the camera centre lies far south of
 * it, and at 48.5° the bounds pushed Zeeland and Limburg back under the sheet (mobiel-11).
 * The west edge lets England come out from under the panel on desktop, where its "Nu ook
 * beschikbaar" pin stands (map/sister-sites.ts).
 */
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [-6, 46],
  [12.5, 55.5],
];
const TILE_FAILURES_BEFORE_FALLBACK = 3;
const FLY_MS = 600;

export interface AppMapCallbacks {
  onSelect(id: string | null): void;
  onHover(id: string | null): void;
  onMoveEnd(): void;
  onBasemap?(kind: BasemapKind): void;
}

export interface AppMapInit {
  container: HTMLElement;
  theme: BasemapTheme;
  center: [number, number];
  zoom: number;
  attribution: string;
  reducedMotion: boolean;
  callbacks: AppMapCallbacks;
}

interface FeatureRef {
  source: string;
  id: string;
}

export class AppMap {
  readonly map: MlMap;
  private resolved: ResolvedBasemap;
  private data: SplitData;
  private sourceOf = new Map<string, string>();
  private selectedRef: FeatureRef | null = null;
  private hoverRef: FeatureRef | null = null;
  private tileFailures = 0;
  private switchingBasemap = false;
  private readonly callbacks: AppMapCallbacks;
  private readonly reducedMotion: boolean;
  private padding: PaddingOptions = { top: 24, right: 24, bottom: 24, left: 24 };
  /** Set by the first camera move the user makes (drag, zoom, wheel); program moves do not count. */
  private moved = false;
  /** Every resize of the map goes through here, so none cuts off a pinch (map/resize-gate.ts). */
  private readonly resizeGate: ResizeGate;

  private constructor(map: MlMap, resolved: ResolvedBasemap, init: AppMapInit) {
    this.map = map;
    this.resolved = resolved;
    this.data = splitFeatures([]);
    this.callbacks = init.callbacks;
    this.reducedMotion = init.reducedMotion;
    this.resizeGate = createResizeGate({
      size: () => {
        // MapLibre's own measure (Map._containerDimensions), so "same size" means the same to both.
        const el = map.getContainer();
        return [Math.floor(el.clientWidth) || 400, Math.floor(el.clientHeight) || 300];
      },
      resize: () => {
        map.resize();
        // As MapLibre's own resize tracking does: draw the new size now, not on the next frame.
        map.redraw();
      },
    });
    this.wire();
  }

  /**
   * Creates the map. Returns null when WebGL2 is unavailable; the container then shows a static
   * fallback with a message.
   */
  static async create(init: AppMapInit): Promise<AppMap | null> {
    const resolved = await loadBasemap(init.theme);
    let map: MlMap;
    try {
      map = new MlMap({
        container: init.container,
        style: resolved.style,
        center: init.center,
        zoom: init.zoom,
        minZoom: 6,
        maxZoom: 17.5,
        maxBounds: MAX_BOUNDS,
        // Compact + collapsed on every viewport; see map/attribution.ts.
        attributionControl: attributionOptions(init.attribution),
        locale: MAP_LOCALE,
        maplibreLogo: false,
        fadeDuration: init.reducedMotion ? 0 : 300,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        validateStyle: false,
        // Its own ResizeObserver resizes in the middle of a pinch and so ends it; AppMap watches
        // the container itself and holds a resize back while fingers are on the map.
        trackResize: false,
      });
    } catch {
      renderStaticFallback(
        init.container,
        { center: init.center, zoom: init.zoom },
        'Deze browser ondersteunt geen WebGL2, dat nodig is voor de interactieve kaart. Je ziet een statische kaart; de lijst hiernaast werkt gewoon.',
        '<a href="/afsluitingen/">Actuele afsluitingen</a> · <a href="/files/">Files</a> · <a href="/wegen/">Per weg</a>',
      );
      return null;
    }
    map.touchZoomRotate.disableRotation();
    keepAttributionCompact(map);
    map.addControl(new NavigationControl({ showCompass: false, visualizePitch: false }), 'bottom-right');
    map.getCanvas().setAttribute('aria-label', 'Kaart van Nederland met wegwerkzaamheden, afsluitingen en files');
    addSisterPins(map, Marker);
    const app = new AppMap(map, resolved, init);
    init.callbacks.onBasemap?.(resolved.kind);
    announceMap(init.container, map);
    await app.ready();
    return app;
  }

  get basemapKind(): BasemapKind {
    return this.resolved.kind;
  }

  private ready(): Promise<void> {
    if (this.map.isStyleLoaded()) return Promise.resolve();
    return new Promise((resolve) => {
      this.map.once('style.load', () => resolve());
    });
  }

  /* ---------------------------------- wiring ---------------------------------- */

  private wire(): void {
    const map = this.map;
    map.on('style.load', () => this.installOverlay());
    // A diffed setStyle drops our layers without firing `style.load` again; `ensureOverlay` is
    // idempotent, so re-asserting on every style change keeps the overlay alive either way.
    map.on('styledata', () => this.installOverlay());
    map.on('error', (e) => this.handleError(e));
    map.on('moveend', () => this.callbacks.onMoveEnd());
    // Only user gestures carry the DOM event that caused them.
    map.on('movestart', (e) => {
      if ((e as { originalEvent?: Event }).originalEvent) this.moved = true;
    });
    map.on('mousemove', (e) => this.handleMove(e));
    map.on('mouseout', () => this.setHover(null, true));
    map.on('click', (e) => void this.handleClick(e));
    map.on('touchend', () => this.setHover(null, true));
    // The fingers on the map, for the resize gate. Passive: MapLibre handles the gesture itself.
    const canvas = map.getCanvasContainer();
    const count = (e: TouchEvent): void => this.resizeGate.touches(e.targetTouches.length);
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
      canvas.addEventListener(type, count, { passive: true });
    }
    if ('ResizeObserver' in window) new ResizeObserver(() => this.resizeGate.request()).observe(map.getContainer());
  }

  private detour: [number, number][] | null = null;
  private route: RouteDrawing | null = null;
  private outline: RoadLines | null = null;

  private installOverlay(): void {
    ensureOverlay(this.map, this.data, {
      theme: this.resolved.theme,
      labelFont: this.resolved.labelFont,
      beforeId: this.resolved.beforeId,
      cluster: true,
    });
    setOverlayData(this.map, this.data);
    setDetourData(this.map, this.detour);
    ensureRouteOverlay(this.map, this.resolved.theme);
    setRouteData(this.map, this.route);
    ensureRoadOutline(this.map, this.resolved.theme);
    setRoadOutlineData(this.map, this.outline);
    this.applySelected();
  }

  /** Draws the course of the road of road mode as a soft band (null removes it). */
  setRoadOutline(lines: RoadLines | null): void {
    this.outline = lines;
    setRoadOutlineData(this.map, lines);
  }

  /** Draws the routes of route mode (null removes them). */
  setRoute(drawing: RouteDrawing | null): void {
    this.route = drawing;
    setRouteData(this.map, drawing);
  }

  /** Draws the detour of the open detail as a dashed line (null removes it). */
  setDetour(coords: readonly [number, number][] | null): void {
    this.detour = coords ? coords.map((c) => [c[0], c[1]]) : null;
    setDetourData(this.map, this.detour);
  }

  /** Fits the camera to the union of the features' bounds (no-op for an empty list). */
  fitToFeatures(features: readonly ItemFeature[], maxZoom = 12): void {
    const boxes: BBox[] = [];
    for (const f of features) {
      const bb = bboxOf(f.geometry);
      if (bb) boxes.push(bb);
    }
    const union = unionBbox(boxes);
    if (union) this.fitBBox(union, maxZoom);
  }

  private handleError(e: ErrorEvent): void {
    if (this.resolved.kind !== 'pdok' && this.resolved.kind !== 'pdok-local') return;
    if (!isPdokTileFailure(e.error)) return;
    this.tileFailures += 1;
    if (this.tileFailures >= TILE_FAILURES_BEFORE_FALLBACK && !this.switchingBasemap) {
      this.switchingBasemap = true;
      void loadOpenFreeMap(this.resolved.theme)
        .then((resolved) => this.applyBasemap(resolved))
        .catch(() => undefined)
        .finally(() => {
          this.switchingBasemap = false;
        });
    }
  }

  private applyBasemap(resolved: ResolvedBasemap): void {
    this.resolved = resolved;
    // `diff: false`: another basemap means other sources, sprite and glyphs, and only a full
    // reload reliably fires `style.load` again so the overlay is reinstalled.
    this.map.setStyle(resolved.style, { diff: false });
    this.callbacks.onBasemap?.(resolved.kind);
  }

  async setTheme(theme: BasemapTheme): Promise<void> {
    if (theme === this.resolved.theme) return;
    const resolved = await loadBasemap(theme, { avoidPdok: this.resolved.kind === 'openfreemap' });
    this.applyBasemap(resolved);
  }

  /* ----------------------------------- data ----------------------------------- */

  setItems(items: readonly ItemFeature[]): void {
    const next = splitFeatures(items);
    this.sourceOf = new Map(items.map((f) => [f.properties.id, f.geometry.type === 'Point' ? SRC_POINTS : SRC_LINES]));
    updateOverlayData(this.map, this.data, next);
    this.data = next;
    this.applySelected();
  }

  private refOf(id: string): FeatureRef | null {
    const source = this.sourceOf.get(id);
    return source ? { source, id } : null;
  }

  private setState(ref: FeatureRef | null, key: 'hover' | 'selected', on: boolean): void {
    if (!ref || !this.map.getSource(ref.source)) return;
    this.map.setFeatureState({ source: ref.source, id: ref.id }, { [key]: on });
    // A short line also has a stand-in dot in the point source: hover and select it as well.
    if (ref.source === SRC_LINES && this.data.standIns.has(ref.id) && this.map.getSource(SRC_POINTS)) {
      this.map.setFeatureState({ source: SRC_POINTS, id: ref.id }, { [key]: on });
    }
  }

  private applySelected(): void {
    if (this.selectedRef) this.setState(this.selectedRef, 'selected', true);
  }

  setSelected(id: string | null): void {
    if (this.selectedRef) this.setState(this.selectedRef, 'selected', false);
    this.selectedRef = id ? this.refOf(id) : null;
    this.applySelected();
  }

  setHover(id: string | null, fromMap = false): void {
    const next = id ? this.refOf(id) : null;
    if (this.hoverRef?.id === next?.id) return;
    if (this.hoverRef) this.setState(this.hoverRef, 'hover', false);
    this.hoverRef = next;
    if (this.hoverRef) this.setState(this.hoverRef, 'hover', true);
    this.map.getCanvas().style.cursor = next && fromMap ? 'pointer' : '';
  }

  /* -------------------------------- interaction -------------------------------- */

  private featuresAt(e: MapMouseEvent): MapGeoJSONFeature[] {
    const present = HIT_LAYERS.filter((id) => this.map.getLayer(id));
    if (present.length === 0) return [];
    return this.map.queryRenderedFeatures(e.point, { layers: present });
  }

  private handleMove(e: MapMouseEvent): void {
    const features = this.featuresAt(e);
    const first = features[0];
    if (!first) {
      this.setHover(null, true);
      return;
    }
    if (first.layer.id === LAYERS.clusters) {
      this.setHover(null, true);
      this.map.getCanvas().style.cursor = 'pointer';
      return;
    }
    const id = typeof first.properties?.id === 'string' ? first.properties.id : null;
    this.setHover(id, true);
    if (id) this.callbacks.onHover(id);
  }

  private async handleClick(e: MapMouseEvent): Promise<void> {
    const features = this.featuresAt(e);
    const first = features[0];
    if (!first) {
      this.callbacks.onSelect(null);
      return;
    }
    if (first.layer.id === LAYERS.clusters) {
      const clusterId = first.properties?.cluster_id;
      const source = this.map.getSource<GeoJSONSource>(SRC_POINTS);
      if (typeof clusterId === 'number' && source && first.geometry.type === 'Point') {
        const zoom = await source.getClusterExpansionZoom(clusterId);
        const [lon, lat] = first.geometry.coordinates;
        this.map.easeTo({ center: [lon ?? 0, lat ?? 0], zoom: Math.min(zoom + 0.2, 16), duration: this.duration(FLY_MS) });
      }
      return;
    }
    const id = typeof first.properties?.id === 'string' ? first.properties.id : null;
    if (id) this.callbacks.onSelect(id);
  }

  /* ---------------------------------- camera ---------------------------------- */

  setPadding(padding: PaddingOptions): void {
    this.padding = padding;
  }

  /** Whether the user has moved the camera himself since the map was created. */
  get userMoved(): boolean {
    return this.moved;
  }

  setMinZoom(zoom: number): void {
    this.map.setMinZoom(zoom);
  }

  private duration(ms: number): number {
    return this.reducedMotion ? 0 : ms;
  }

  fitToFeature(f: ItemFeature, maxZoom = 14.5): void {
    const bb = bboxOf(f.geometry);
    if (!bb) return;
    this.fitBBox(bb, maxZoom);
  }

  /** `padding` overrides the panel-aware camera padding for this one fit. */
  fitBBox(bb: BBox, maxZoom = 14.5, padding: PaddingOptions = this.padding): void {
    const [w, s, e, n] = padBbox(bb, 0.004);
    this.map.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding, maxZoom, duration: this.duration(FLY_MS) },
    );
  }

  flyTo(center: [number, number], zoom: number): void {
    this.map.flyTo({ center, zoom, padding: this.padding, duration: this.duration(FLY_MS) });
  }

  /** Visible bounds as [w, s, e, n]. */
  getBBox(): BBox {
    const b = this.map.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }

  getCenter(): [number, number] {
    const c = this.map.getCenter();
    return [c.lng, c.lat];
  }

  getZoom(): number {
    return this.map.getZoom();
  }

  /** Resizes the map to its container: at once, or after the pinch in progress (map/resize-gate.ts). */
  resize(): void {
    this.resizeGate.request();
  }
}
