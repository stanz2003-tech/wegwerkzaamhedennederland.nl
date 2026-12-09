/**
 * Re-painting an OpenMapTiles style (OpenFreeMap "positron") to the "Bord" palette: warm paper
 * land, muted water, quiet roads, neutral road-number shields, and Dutch place names. One upstream
 * style serves both themes: every colour is set here, by the layer's source layer, type and id.
 * The rules are generic on purpose, so a layer the upstream style adds or renames still gets a
 * colour of the theme instead of staying light on a dark map.
 * No maplibre-gl import here so it can be unit-tested in Node (test/basemap.test.mjs).
 */
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

export type BasemapTheme = 'light' | 'dark';

export interface BasemapPalette {
  land: string;
  water: string;
  forest: string;
  built: string;
  rock: string;
  building: string;
  roadMajor: string;
  roadMid: string;
  roadMinor: string;
  roadTunnel: string;
  cyclePath: string;
  casingMajor: string;
  casingMid: string;
  casingMinor: string;
  casingTunnel: string;
  rail: string;
  railDash: string;
  border: string;
  labelText: string;
  placeText: string;
  labelHalo: string;
  waterLabel: string;
  /** Shield of a motorway or ring number (E40, A12, R0). */
  shieldA: string;
  shieldAText: string;
  /** Shield of a regional road number (N60). */
  shieldN: string;
  shieldNText: string;
}

export const PALETTE: Record<BasemapTheme, BasemapPalette> = {
  light: {
    land: '#F4F1EA',
    water: '#BFD9E8',
    forest: '#E7EBDF',
    built: '#EBE7DF',
    rock: '#DEDCD6',
    building: '#E5E0D6',
    roadMajor: '#FFFFFF',
    roadMid: '#FDFCF9',
    roadMinor: '#FAF8F3',
    roadTunnel: '#E8E5DE',
    cyclePath: '#E4E1D8',
    casingMajor: '#AEB3BB',
    casingMid: '#C8CBD0',
    casingMinor: '#DAD9D3',
    casingTunnel: '#D0CEC7',
    rail: '#B3B2AC',
    railDash: '#F4F1EA',
    border: '#A5A9B1',
    labelText: '#5C616B',
    placeText: '#2E323A',
    labelHalo: '#F4F1EA',
    waterLabel: '#6A8CA5',
    shieldA: '#6B717C',
    shieldAText: '#FFFFFF',
    shieldN: '#E2E0D8',
    shieldNText: '#1B1B1F',
  },
  dark: {
    land: '#1B1E24',
    water: '#16303F',
    forest: '#1D2321',
    built: '#212429',
    rock: '#2A2D33',
    building: '#262A31',
    roadMajor: '#4B5159',
    roadMid: '#3C4149',
    roadMinor: '#343941',
    roadTunnel: '#2A2E36',
    cyclePath: '#2A2E36',
    casingMajor: '#0E1013',
    casingMid: '#121418',
    casingMinor: '#15171B',
    casingTunnel: '#1B1E24',
    rail: '#4A4F58',
    railDash: '#1B1E24',
    border: '#4A4F58',
    labelText: '#B5BAC3',
    placeText: '#E6E3DC',
    labelHalo: '#1B1E24',
    waterLabel: '#7FA3BD',
    shieldA: '#5B6470',
    shieldAText: '#FFFFFF',
    shieldN: '#C2C6CD',
    shieldNText: '#1B1B1F',
  },
};

/** Layers that add noise here or cannot occur in Belgium (US shields, tram and service tracks, ice). */
export const HIDDEN_LAYER_IDS: readonly string[] = [
  'highway-shield-us-interstate',
  'road_shield_us',
  'railway_transit',
  'railway_transit_dashline',
  'railway_service',
  'railway_service_dashline',
  'landcover_ice_shelf',
  'landcover_glacier',
];

/** Road numbers from the zoom at which a province fills the screen (upstream: 11). */
const SHIELD_MIN_ZOOM = 8;

/** The id of the road-number layer of the upstream style. */
export const SHIELD_LAYER_ID = 'highway-shield-non-us';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const get = (prop: string): ExpressionSpecification => ['get', prop];

/**
 * The name as Flemish signs and people write it: "Brussel", "Luik", "Rijsel". OpenStreetMap's
 * `name` of a bilingual place is "Bruxelles - Brussel", and the upstream style prefers English
 * ("Brussels", "Ghent", "Antwerp").
 */
export const DUTCH_NAME: ExpressionSpecification = ['coalesce', get('name:nl'), get('name:latin'), get('name')];

/** The letter a road number starts with ("E40" → "E"); '' for a junction number such as "10". */
const REF_LETTER: ExpressionSpecification = ['slice', ['to-string', get('ref')], 0, 1];
const MOTORWAY_LETTERS = ['E', 'A', 'R'];
const ROAD_LETTERS = [...MOTORWAY_LETTERS, 'N'];

function withPaint(layer: LayerSpecification, paint: Record<string, unknown>): LayerSpecification {
  const current = 'paint' in layer && isPlainObject(layer.paint) ? layer.paint : {};
  return { ...layer, paint: { ...current, ...paint } } as LayerSpecification;
}

function withLayout(layer: LayerSpecification, layout: Record<string, unknown>): LayerSpecification {
  const current = 'layout' in layer && isPlainObject(layer.layout) ? layer.layout : {};
  return { ...layer, layout: { ...current, ...layout } } as LayerSpecification;
}

function sourceLayerOf(layer: LayerSpecification): string {
  const v = (layer as { 'source-layer'?: unknown })['source-layer'];
  return typeof v === 'string' ? v : '';
}

function fillColour(layer: LayerSpecification, p: BasemapPalette): string {
  const id = layer.id;
  switch (sourceLayerOf(layer)) {
    case 'water':
      return p.water;
    case 'park':
    case 'landcover':
      return p.forest;
    case 'landuse':
      return id.includes('park') ? p.forest : p.built;
    case 'building':
      return p.building;
    case 'aeroway':
      return p.rock;
    default:
      // Piers and other road areas, and anything new: the land itself, so it never stands out.
      return p.land;
  }
}

function repaintFill(layer: LayerSpecification, p: BasemapPalette): LayerSpecification {
  const colour = fillColour(layer, p);
  const outline = sourceLayerOf(layer) === 'building' ? { 'fill-outline-color': p.casingMinor } : {};
  return withPaint(layer, { 'fill-color': colour, ...outline });
}

function roadColour(id: string, p: BasemapPalette): string {
  const casing = id.includes('casing');
  if (id.includes('tunnel')) return casing ? p.casingTunnel : p.roadTunnel;
  if (id.includes('motorway')) return casing ? p.casingMajor : p.roadMajor;
  if (id.includes('major')) return casing ? p.casingMid : p.roadMid;
  if (casing) return p.casingMinor;
  if (id.includes('path')) return p.cyclePath;
  if (id.includes('pier')) return p.land;
  return p.roadMinor;
}

function lineColour(layer: LayerSpecification, p: BasemapPalette): string {
  const id = layer.id;
  switch (sourceLayerOf(layer)) {
    case 'waterway':
      return p.water;
    case 'boundary':
      return p.border;
    case 'aeroway':
      return p.rock;
    case 'transportation':
      if (id.includes('rail')) return id.includes('dash') ? p.railDash : p.rail;
      return roadColour(id, p);
    default:
      return p.casingMinor;
  }
}

function repaintLine(layer: LayerSpecification, p: BasemapPalette): LayerSpecification {
  return withPaint(layer, { 'line-color': lineColour(layer, p) });
}

/**
 * Road numbers as a text with a thick halo instead of the sprite's white box (which glares on the
 * dark map): grey for a motorway or ring, light for a regional road. Junction numbers ("10",
 * "6a") share the layer upstream and are left out: only E-, A-, R- and N-numbers are a road.
 */
function repaintShield(layer: LayerSpecification, p: BasemapPalette): LayerSpecification {
  const motorway: ExpressionSpecification = ['in', REF_LETTER, ['literal', MOTORWAY_LETTERS]];
  const isRoad: ExpressionSpecification = ['in', REF_LETTER, ['literal', ROAD_LETTERS]];
  const current = (layer as { filter?: unknown }).filter;
  const filter = current === undefined ? isRoad : ['all', current, isRoad];
  const painted = withPaint(layer, {
    'text-color': ['case', motorway, p.shieldAText, p.shieldNText],
    'text-halo-color': ['case', motorway, p.shieldA, p.shieldN],
    'text-halo-width': ['case', motorway, 6, 4],
    'text-halo-blur': 0,
  });
  const laidOut = withLayout(painted, { 'icon-image': '', 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': false, 'text-ignore-placement': false });
  return { ...laidOut, filter, minzoom: SHIELD_MIN_ZOOM } as LayerSpecification;
}

function repaintSymbol(layer: LayerSpecification, p: BasemapPalette): LayerSpecification {
  if (layer.id === SHIELD_LAYER_ID) return repaintShield(layer, p);
  const source = sourceLayerOf(layer);
  const water = source === 'water_name' || source === 'waterway';
  const colour = source === 'place' ? p.placeText : water ? p.waterLabel : p.labelText;
  const painted = withPaint(layer, { 'text-color': colour, 'text-halo-color': p.labelHalo, 'text-halo-width': source === 'place' ? 1.2 : 1, 'text-halo-blur': 0 });
  const layout = 'layout' in layer && isPlainObject(layer.layout) ? layer.layout : {};
  // Every label that shows a name shows the Dutch one; a layer without a text stays as it is.
  return 'text-field' in layout ? withLayout(painted, { 'text-field': DUTCH_NAME }) : painted;
}

function repaintLayer(layer: LayerSpecification, theme: BasemapTheme): LayerSpecification {
  const p = PALETTE[theme];
  if (HIDDEN_LAYER_IDS.includes(layer.id)) return withLayout(layer, { visibility: 'none' });
  switch (layer.type) {
    case 'fill':
      return repaintFill(layer, p);
    case 'line':
      return repaintLine(layer, p);
    case 'symbol':
      return repaintSymbol(layer, p);
    case 'background':
      return withPaint(layer, { 'background-color': p.land });
    default:
      return layer;
  }
}

/** The sources a layer still uses: an unused one (the upstream relief raster) is left out. */
function usedSources(style: StyleSpecification): StyleSpecification['sources'] {
  const used = new Set(style.layers.map((l) => ('source' in l && typeof l.source === 'string' ? l.source : '')));
  return Object.fromEntries(Object.entries(style.sources).filter(([id]) => used.has(id)));
}

/** Returns a new style object with our palette applied; the input is not mutated. */
export function repaintStyle(style: StyleSpecification, theme: BasemapTheme): StyleSpecification {
  const layers = style.layers.map((l) => repaintLayer(l, theme));
  const hasBackground = layers.some((l) => l.type === 'background');
  const background: LayerSpecification[] = hasBackground
    ? []
    : [{ id: 'ww-background', type: 'background', paint: { 'background-color': PALETTE[theme].land } }];
  return { ...style, sources: usedSources(style), layers: [...background, ...layers] };
}

/** True when the style looks like a MapLibre style document. */
export function isStyleSpecification(v: unknown): v is StyleSpecification {
  return isPlainObject(v) && v.version === 8 && Array.isArray(v.layers) && isPlainObject(v.sources);
}

/** Id of the layer our overlays are inserted before: the first label layer, so every name stays on top. */
export function overlayInsertionPoint(style: StyleSpecification): string | undefined {
  return style.layers.find((l) => l.type === 'symbol' && (l.layout as { visibility?: unknown } | undefined)?.visibility !== 'none')?.id;
}

/** Picks a bold font stack that the style's glyph server can serve. */
export function boldLabelFont(style: StyleSpecification): string[] {
  const fonts = new Set<string>();
  for (const l of style.layers) {
    if (l.type !== 'symbol' || !l.layout) continue;
    const tf = (l.layout as Record<string, unknown>)['text-font'];
    const collect = (v: unknown): void => {
      if (typeof v === 'string') fonts.add(v);
      else if (Array.isArray(v)) v.forEach(collect);
    };
    collect(tf);
  }
  const list = [...fonts].filter((f) => !['match', 'literal', 'get', 'case', 'coalesce'].includes(f) && !/^\W|\d/.test(f));
  const bold = list.find((f) => /bold/i.test(f));
  if (bold) return [bold];
  const first = list.find((f) => /sans|regular/i.test(f));
  return first ? [first] : [FALLBACK_LABEL_FONT];
}

/** A bold stack OpenFreeMap's glyph server has, for a style without any label of its own. */
export const FALLBACK_LABEL_FONT = 'Noto Sans Bold';
