/**
 * Small, pure helpers around a fetched basemap style: is it a style at all, where do our overlays
 * go, and which font can our own labels use. No maplibre-gl import here so it can be unit-tested
 * in Node.
 */
import type { StyleSpecification } from 'maplibre-gl';

export type BasemapTheme = 'light' | 'dark';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isStyleSpecification(v: unknown): v is StyleSpecification {
  return isPlainObject(v) && v.version === 8 && Array.isArray(v.layers) && isPlainObject(v.sources);
}

/**
 * Id of the layer our overlays are inserted before: the first of the labels at the end of the
 * style, so labels stay on top and no road or building is drawn over our lines and points. A
 * style can have a label early on (OpenFreeMap's dark style names water before its roads);
 * inserting there would put every road above the closures. Undefined: on top of everything.
 */
export function overlayInsertionPoint(style: StyleSpecification): string | undefined {
  const layers = style.layers;
  let first = layers.length;
  while (first > 0 && layers[first - 1]?.type === 'symbol') first--;
  return layers[first]?.id;
}

const EXPRESSION_WORDS = new Set(['match', 'literal', 'get', 'case', 'coalesce']);

/** Picks a bold font stack that the style's glyph server can serve. */
export function boldLabelFont(style: StyleSpecification): string[] {
  const fonts = new Set<string>();
  const collect = (v: unknown): void => {
    if (typeof v === 'string') fonts.add(v);
    else if (Array.isArray(v)) v.forEach(collect);
  };
  for (const l of style.layers) {
    if (l.type !== 'symbol' || !l.layout) continue;
    collect((l.layout as Record<string, unknown>)['text-font']);
  }
  const list = [...fonts].filter((f) => !EXPRESSION_WORDS.has(f) && !/^\W|\d/.test(f));
  const bold = list.find((f) => /bold/i.test(f));
  if (bold) return [bold];
  const first = list.find((f) => /sans|regular/i.test(f));
  return first ? [first] : ['Noto Sans Bold'];
}
