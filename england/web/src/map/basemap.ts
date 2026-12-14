/**
 * Basemap resolution: OpenFreeMap only (keyless vector tiles, docs/spec.md).
 *   1. the OpenFreeMap style for the theme (positron by day, dark by night)
 *   2. positron, when the dark style is unavailable
 *   3. a plain background without tiles, so our own lines and points still show
 * Plus a static notice for browsers without WebGL2 (MapLibre cannot start there).
 */
import type { StyleSpecification } from 'maplibre-gl';
import { boldLabelFont, isStyleSpecification, overlayInsertionPoint, type BasemapTheme } from './restyle';

export type BasemapKind = 'openfreemap' | 'plain';

export interface ResolvedBasemap {
  style: StyleSpecification;
  kind: BasemapKind;
  theme: BasemapTheme;
  /** Font stack for our own labels (cluster counts) that the style's glyph server can serve. */
  labelFont: string[];
  /** Layer id our overlays are inserted before (labels stay on top). */
  beforeId: string | undefined;
}

const OPENFREEMAP_STYLES = 'https://tiles.openfreemap.org/styles';
export const OPENFREEMAP_STYLE_URL: Record<BasemapTheme, string> = {
  light: `${OPENFREEMAP_STYLES}/positron`,
  dark: `${OPENFREEMAP_STYLES}/dark`,
};
/** Glyphs for the plain style's cluster counts; the same server the vector styles use. */
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const PLAIN_LABEL_FONT = ['Noto Sans Bold'];
const PLAIN_BACKGROUND: Record<BasemapTheme, string> = { light: '#F4F1EA', dark: '#1B1E24' };

const STYLE_TIMEOUT_MS = 6000;

async function fetchStyle(url: string, timeoutMs = STYLE_TIMEOUT_MS): Promise<StyleSpecification> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`style ${res.status}`);
    const json: unknown = await res.json();
    if (!isStyleSpecification(json)) throw new Error('style: unexpected structure');
    return json;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The style without the sources' own credits: site.config.json `attribution` names OpenFreeMap,
 * OpenMapTiles and OpenStreetMap already, and the control would otherwise say it twice.
 */
function withoutSourceCredits(style: StyleSpecification): StyleSpecification {
  const sources = Object.fromEntries(
    Object.entries(style.sources).map(([id, src]) => {
      if (!('attribution' in src)) return [id, src];
      const { attribution: _credit, ...rest } = src;
      return [id, rest];
    }),
  ) as StyleSpecification['sources'];
  return { ...style, sources };
}

function resolved(fetched: StyleSpecification, theme: BasemapTheme): ResolvedBasemap {
  const style = withoutSourceCredits(fetched);
  return { style, kind: 'openfreemap', theme, labelFont: boldLabelFont(style), beforeId: overlayInsertionPoint(style) };
}

/** A background without tiles: the last resort, so the overlays still have somewhere to draw. */
export function plainStyle(theme: BasemapTheme): ResolvedBasemap {
  const style: StyleSpecification = {
    version: 8,
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {},
    layers: [{ id: 'rw-background', type: 'background', paint: { 'background-color': PLAIN_BACKGROUND[theme] } }],
  };
  return { style, kind: 'plain', theme, labelFont: PLAIN_LABEL_FONT, beforeId: undefined };
}

/** Resolves the best available basemap for the theme; never rejects. */
export async function loadBasemap(theme: BasemapTheme): Promise<ResolvedBasemap> {
  const urls = theme === 'dark' ? [OPENFREEMAP_STYLE_URL.dark, OPENFREEMAP_STYLE_URL.light] : [OPENFREEMAP_STYLE_URL.light];
  for (const url of urls) {
    try {
      return resolved(await fetchStyle(url), theme);
    } catch {
      // try the next style
    }
  }
  return plainStyle(theme);
}

/* ------------------------------ no-WebGL fallback ------------------------------ */

/**
 * Replaces the map with a notice, for browsers without WebGL2. There is no raster tile service
 * to draw a picture with, so the notice stands on the plain map background. `view` is kept for
 * callers; `message` is plain text; `linkHtml` is trusted markup (our own links).
 */
export function renderStaticFallback(
  container: HTMLElement,
  _view: { center: [number, number]; zoom: number },
  message: string,
  linkHtml = '',
): void {
  const wrap = document.createElement('div');
  wrap.className = 'map-static';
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
