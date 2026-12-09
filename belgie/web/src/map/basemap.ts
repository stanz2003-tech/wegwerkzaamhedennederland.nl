/**
 * Basemap resolution with fallbacks:
 *   1. OpenFreeMap "positron" style fetched at runtime, re-painted (restyle.ts)
 *   2. local copy of the same style (public/styles/openfreemap-positron.json), re-painted: the
 *      style document is the part that can change or disappear upstream
 *   3. raster WMTS "GRB grijs" of Digitaal Vlaanderen (used when OpenFreeMap's tiles fail with
 *      5xx at runtime as well); it covers Flanders and Brussels only
 * Plus a static tile mosaic for browsers without WebGL2 (MapLibre cannot start there).
 */
import type { StyleSpecification } from 'maplibre-gl';
import { PALETTE, boldLabelFont, isStyleSpecification, overlayInsertionPoint, repaintStyle, type BasemapTheme } from './restyle';

export type BasemapKind = 'openfreemap' | 'openfreemap-local' | 'raster';

export interface ResolvedBasemap {
  style: StyleSpecification;
  kind: BasemapKind;
  theme: BasemapTheme;
  /** Font stack for our own labels (cluster counts) that the style's glyph server can serve. */
  labelFont: string[];
  /** Layer id our overlays are inserted before (labels stay on top). */
  beforeId: string | undefined;
}

const OPENFREEMAP_HOST = 'tiles.openfreemap.org';
export const OPENFREEMAP_STYLE_URL = `https://${OPENFREEMAP_HOST}/styles/positron`;
export const OPENFREEMAP_GLYPHS = `https://${OPENFREEMAP_HOST}/fonts/{fontstack}/{range}.pbf`;
/** One upstream style serves both themes: restyle.ts sets every colour. */
export const LOCAL_STYLE_URL = '/styles/openfreemap-positron.json';
/** GRB basiskaart in grey, WMTS with the Google tile grid (KVP, so row = y and column = x). */
export const RASTER_TILE_URL =
  'https://geo.api.vlaanderen.be/GRB/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=grb_bsk_grijs&STYLE=&FORMAT=image/png' +
  '&TILEMATRIXSET=GoogleMapsVL&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
export const RASTER_ATTRIBUTION = '© Digitaal Vlaanderen, GRB-basiskaart';
/** The GRB tile matrix set ends at level 21; below 7 a tile is mostly outside Flanders. */
const RASTER_MAX_ZOOM = 20;

const STYLE_TIMEOUT_MS = 6000;

async function fetchStyle(url: string, timeoutMs = STYLE_TIMEOUT_MS): Promise<StyleSpecification> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`style ${res.status}`);
    const json: unknown = await res.json();
    if (!isStyleSpecification(json)) throw new Error('style: onverwachte structuur');
    return json;
  } finally {
    clearTimeout(timer);
  }
}

/** An OpenMapTiles style in our palette, ready for MapLibre. */
export function resolveVector(style: StyleSpecification, theme: BasemapTheme, kind: 'openfreemap' | 'openfreemap-local'): ResolvedBasemap {
  const painted = repaintStyle(style, theme);
  return { style: painted, kind, theme, labelFont: boldLabelFont(painted), beforeId: overlayInsertionPoint(painted) };
}

/** Raster WMTS "GRB grijs" as a last-resort vector-free style. */
export function rasterStyle(theme: BasemapTheme): ResolvedBasemap {
  const style: StyleSpecification = {
    version: 8,
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {
      'grb-grijs': {
        type: 'raster',
        tiles: [RASTER_TILE_URL],
        tileSize: 256,
        minzoom: 0,
        maxzoom: RASTER_MAX_ZOOM,
        attribution: RASTER_ATTRIBUTION,
      },
    },
    layers: [
      { id: 'ww-background', type: 'background', paint: { 'background-color': PALETTE[theme].land } },
      {
        id: 'grb-grijs',
        type: 'raster',
        source: 'grb-grijs',
        paint: theme === 'dark' ? { 'raster-brightness-max': 0.35, 'raster-saturation': -1 } : { 'raster-opacity': 0.9 },
      },
    ],
  };
  return { style, kind: 'raster', theme, labelFont: ['Noto Sans Bold'], beforeId: undefined };
}

export interface LoadBasemapOptions {
  /** Skip OpenFreeMap altogether (used after its tiles started failing). */
  avoidVector?: boolean;
}

/** Resolves the best available basemap for the theme; never rejects. */
export async function loadBasemap(theme: BasemapTheme, opts: LoadBasemapOptions = {}): Promise<ResolvedBasemap> {
  if (opts.avoidVector) return rasterStyle(theme);
  try {
    return resolveVector(await fetchStyle(OPENFREEMAP_STYLE_URL), theme, 'openfreemap');
  } catch {
    // fall through
  }
  try {
    return resolveVector(await fetchStyle(LOCAL_STYLE_URL), theme, 'openfreemap-local');
  } catch {
    return rasterStyle(theme);
  }
}

/* --------------------------- runtime tile failure --------------------------- */

interface ErrorLike {
  message?: string;
  status?: number;
  url?: string;
}

/**
 * True for an OpenFreeMap vector-tile or TileJSON request that failed server-side (5xx) or at
 * network level. A failed glyph or sprite only costs a label and is no reason to drop the map.
 */
export function isVectorTileFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as ErrorLike;
  const url = typeof e.url === 'string' ? e.url : '';
  if (!url.includes(OPENFREEMAP_HOST) || !url.includes('/planet')) return false;
  if (typeof e.status === 'number') return e.status >= 500;
  return /failed to fetch|networkerror|load failed/i.test(e.message ?? '');
}

/* ------------------------------ no-WebGL fallback ------------------------------ */

const TILE_PX = 256;

function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * 2 ** z;
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z;
}

/**
 * Renders a static mosaic of WMTS tiles with a message, for browsers without WebGL2.
 * `message` is plain text; `linkHtml` is trusted markup (our own links).
 */
export function renderStaticFallback(
  container: HTMLElement,
  view: { center: [number, number]; zoom: number },
  message: string,
  linkHtml = '',
): void {
  const z = Math.max(0, Math.min(RASTER_MAX_ZOOM, Math.round(view.zoom)));
  const width = container.clientWidth || 800;
  const height = container.clientHeight || 500;
  const cx = lonToTileX(view.center[0], z);
  const cy = latToTileY(view.center[1], z);
  const cols = Math.ceil(width / TILE_PX) + 2;
  const rows = Math.ceil(height / TILE_PX) + 2;
  const x0 = Math.floor(cx) - Math.floor(cols / 2);
  const y0 = Math.floor(cy) - Math.floor(rows / 2);
  const offsetX = width / 2 - (cx - x0) * TILE_PX;
  const offsetY = height / 2 - (cy - y0) * TILE_PX;
  const max = 2 ** z;

  const wrap = document.createElement('div');
  wrap.className = 'map-static';
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', 'Statische kaart van Vlaanderen');
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tx = x0 + c;
      const ty = y0 + r;
      if (ty < 0 || ty >= max) continue;
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.width = TILE_PX;
      img.height = TILE_PX;
      img.src = RASTER_TILE_URL.replace('{z}', String(z))
        .replace('{x}', String(((tx % max) + max) % max))
        .replace('{y}', String(ty));
      img.style.transform = `translate(${Math.round(offsetX + c * TILE_PX)}px, ${Math.round(offsetY + r * TILE_PX)}px)`;
      wrap.appendChild(img);
    }
  }
  const notice = document.createElement('div');
  notice.className = 'map-static__notice';
  notice.setAttribute('role', 'status');
  const text = document.createElement('p');
  text.textContent = message;
  notice.appendChild(text);
  if (linkHtml) {
    const links = document.createElement('p');
    links.innerHTML = linkHtml;
    notice.appendChild(links);
  }
  wrap.appendChild(notice);
  container.replaceChildren(wrap);
}
