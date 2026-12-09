/**
 * The background map (src/map/basemap.ts, src/map/restyle.ts, src/map/attribution.ts).
 *
 * The map is OpenFreeMap's "positron" style (OpenStreetMap data in the OpenMapTiles schema),
 * repainted in our own palette for both themes. When its style cannot be fetched the copy in
 * public/styles/ is used; when its tiles fail, the grey GRB raster of Digitaal Vlaanderen. These
 * tests repaint that local copy, so they notice an upstream layer the repaint does not know.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { attribution, basemap, restyle } from './helpers/src.mjs';

const { DUTCH_NAME, HIDDEN_LAYER_IDS, PALETTE, SHIELD_LAYER_ID, boldLabelFont, isStyleSpecification, overlayInsertionPoint, repaintStyle } = restyle;
const { LOCAL_STYLE_URL, OPENFREEMAP_GLYPHS, OPENFREEMAP_STYLE_URL, RASTER_ATTRIBUTION, RASTER_TILE_URL, isVectorTileFailure, rasterStyle, resolveVector } = basemap;

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const upstream = JSON.parse(read(`../public${LOCAL_STYLE_URL}`));
const THEMES = ['light', 'dark'];
/** Every colour of a paint value, however deep it sits in an expression. */
const coloursIn = (v) => (typeof v === 'string' ? (/^(#|rgb|hsl)/i.test(v) ? [v.toUpperCase()] : []) : Array.isArray(v) ? v.flatMap(coloursIn) : v && typeof v === 'object' ? Object.values(v).flatMap(coloursIn) : []);
const COLOUR_PROPS = ['fill-color', 'fill-outline-color', 'line-color', 'text-color', 'text-halo-color', 'background-color'];

describe('the local copy of the style', () => {
  it('is a MapLibre style on the OpenMapTiles schema, served by OpenFreeMap', () => {
    assert.equal(isStyleSpecification(upstream), true);
    assert.match(upstream.sources.openmaptiles.url, /^https:\/\/tiles\.openfreemap\.org\//);
    assert.match(upstream.glyphs, /^https:\/\/tiles\.openfreemap\.org\/fonts\//);
    assert.ok(upstream.layers.length > 40);
  });

  it('is not a style document when a part is missing', () => {
    for (const v of [null, [], {}, { version: 8 }, { version: 7, layers: [], sources: {} }, { version: 8, layers: {}, sources: {} }]) {
      assert.equal(isStyleSpecification(v), false, JSON.stringify(v));
    }
  });
});

describe('repaintStyle', () => {
  for (const theme of THEMES) {
    const painted = repaintStyle(upstream, theme);
    const palette = new Set(Object.values(PALETTE[theme]).map((c) => c.toUpperCase()));

    it(`${theme}: every colour on the map is one of our palette`, () => {
      const foreign = [];
      for (const layer of painted.layers) {
        if (layer.layout?.visibility === 'none') continue;
        for (const prop of COLOUR_PROPS) {
          for (const c of coloursIn(layer.paint?.[prop])) if (!palette.has(c)) foreign.push(`${layer.id} ${prop} ${c}`);
        }
      }
      assert.deepEqual(foreign, []);
    });

    it(`${theme}: every fill, line and label has a colour of its own, none is left as upstream drew it`, () => {
      const missing = painted.layers
        .filter((l) => l.layout?.visibility !== 'none')
        .filter((l) => (l.type === 'fill' && !l.paint?.['fill-color']) || (l.type === 'line' && !l.paint?.['line-color']) || (l.type === 'symbol' && l.layout?.['text-field'] && !l.paint?.['text-color']))
        .map((l) => l.id);
      assert.deepEqual(missing, []);
    });

    it(`${theme}: the land is ours, also when upstream has no background layer`, () => {
      const background = painted.layers.filter((l) => l.type === 'background');
      assert.equal(background.length, 1);
      assert.equal(background[0].paint['background-color'], PALETTE[theme].land);
      const bare = repaintStyle({ ...upstream, layers: upstream.layers.filter((l) => l.type !== 'background') }, theme);
      assert.deepEqual(bare.layers[0], { id: 'ww-background', type: 'background', paint: { 'background-color': PALETTE[theme].land } });
    });
  }

  it('the two themes differ: the dark map is not the light one', () => {
    assert.notEqual(PALETTE.light.land, PALETTE.dark.land);
    assert.notDeepEqual(repaintStyle(upstream, 'light').layers, repaintStyle(upstream, 'dark').layers);
  });

  it('names are Dutch: "Brussel" and "Luik", not "Brussels" or "Liège"', () => {
    const painted = repaintStyle(upstream, 'light');
    const named = painted.layers.filter((l) => l.type === 'symbol' && l.id !== SHIELD_LAYER_ID && l.layout?.['text-field'] && l.layout.visibility !== 'none');
    assert.ok(named.length >= 5, `${named.length} name layers`);
    for (const l of named) assert.deepEqual(l.layout['text-field'], DUTCH_NAME, l.id);
    assert.deepEqual(DUTCH_NAME, ['coalesce', ['get', 'name:nl'], ['get', 'name:latin'], ['get', 'name']]);
  });

  it('road numbers: only E, A, R and N, as text on the map from the zoom of a province', () => {
    const shield = repaintStyle(upstream, 'light').layers.find((l) => l.id === SHIELD_LAYER_ID);
    assert.ok(shield, 'the upstream style still has its road-number layer');
    assert.equal(shield.minzoom, 8);
    assert.equal(shield.layout['icon-image'], '', 'no upstream sprite: the numbers are drawn as text with a halo');
    const filter = JSON.stringify(shield.filter);
    for (const letter of ['E', 'A', 'R', 'N']) assert.ok(filter.includes(`"${letter}"`), `${letter} in ${filter}`);
    assert.ok(coloursIn(shield.paint['text-color']).length > 0);
  });

  it('layers that cannot occur in Belgium, or only add noise, are hidden', () => {
    const painted = repaintStyle(upstream, 'dark');
    const present = HIDDEN_LAYER_IDS.filter((id) => upstream.layers.some((l) => l.id === id));
    assert.ok(present.length > 0, 'at least one of them is in the upstream style');
    for (const id of present) assert.equal(painted.layers.find((l) => l.id === id).layout.visibility, 'none', id);
  });

  it('drops a source no layer uses, and never changes the style it was given', () => {
    const before = JSON.stringify(upstream);
    const painted = repaintStyle(upstream, 'light');
    assert.equal(JSON.stringify(upstream), before, 'the input is not mutated');
    assert.deepEqual(Object.keys(painted.sources), ['openmaptiles']);
    assert.ok(Object.keys(upstream.sources).length >= 1);
  });
});

describe('where our own layers go, and their font', () => {
  it('under the first label, so every name stays on top of the meldingen', () => {
    const painted = repaintStyle(upstream, 'light');
    const beforeId = overlayInsertionPoint(painted);
    const at = painted.layers.findIndex((l) => l.id === beforeId);
    assert.ok(at > 0, beforeId);
    assert.equal(painted.layers[at].type, 'symbol');
    assert.equal(painted.layers.slice(0, at).some((l) => l.type === 'symbol' && l.layout?.visibility !== 'none'), false);
    assert.equal(overlayInsertionPoint({ version: 8, sources: {}, layers: [] }), undefined);
  });

  it('uses a bold font the glyph server has, also for a style without labels', () => {
    assert.deepEqual(boldLabelFont(upstream), ['Noto Sans Bold']);
    assert.deepEqual(boldLabelFont({ version: 8, sources: {}, layers: [] }), ['Noto Sans Bold']);
  });

  it('resolveVector hands MapLibre the repainted style with both', () => {
    const resolved = resolveVector(upstream, 'dark', 'openfreemap-local');
    assert.equal(resolved.kind, 'openfreemap-local');
    assert.equal(resolved.theme, 'dark');
    assert.deepEqual(resolved.labelFont, ['Noto Sans Bold']);
    assert.equal(resolved.beforeId, overlayInsertionPoint(resolved.style));
    assert.equal(resolved.style.layers.find((l) => l.type === 'background').paint['background-color'], PALETTE.dark.land);
  });
});

describe('the fallbacks', () => {
  it('first OpenFreeMap, then our copy of its style: both without a key', () => {
    assert.equal(OPENFREEMAP_STYLE_URL, 'https://tiles.openfreemap.org/styles/positron');
    assert.equal(LOCAL_STYLE_URL, '/styles/openfreemap-positron.json');
    for (const url of [OPENFREEMAP_STYLE_URL, OPENFREEMAP_GLYPHS, RASTER_TILE_URL]) assert.doesNotMatch(url, /key=|token=|apikey/i);
  });

  it('last the grey GRB raster of Digitaal Vlaanderen, on the Google tile grid', () => {
    assert.match(RASTER_TILE_URL, /^https:\/\/geo\.api\.vlaanderen\.be\/GRB\/wmts\?/);
    assert.match(RASTER_TILE_URL, /LAYER=grb_bsk_grijs/);
    assert.match(RASTER_TILE_URL, /TILEMATRIXSET=GoogleMapsVL&TILEMATRIX=\{z\}&TILEROW=\{y\}&TILECOL=\{x\}$/);
    for (const theme of THEMES) {
      const r = rasterStyle(theme);
      assert.equal(r.kind, 'raster');
      assert.equal(r.theme, theme);
      const [source] = Object.values(r.style.sources);
      assert.equal(source.type, 'raster');
      assert.deepEqual(source.tiles, [RASTER_TILE_URL]);
      assert.equal(source.attribution, RASTER_ATTRIBUTION);
      assert.equal(r.style.glyphs, OPENFREEMAP_GLYPHS, 'our own labels still need a font');
      assert.equal(r.style.layers[0].type, 'background');
      assert.equal(r.beforeId, undefined, 'a raster has no labels to stay under');
    }
  });

  it('only a failed tile or TileJSON request of OpenFreeMap counts towards the switch to the raster', () => {
    const tile = 'https://tiles.openfreemap.org/planet/20261202_001001_pt/8/131/85.pbf';
    assert.equal(isVectorTileFailure({ url: tile, status: 503 }), true);
    assert.equal(isVectorTileFailure({ url: 'https://tiles.openfreemap.org/planet', status: 500 }), true);
    assert.equal(isVectorTileFailure({ url: tile, message: 'Failed to fetch' }), true);
    assert.equal(isVectorTileFailure({ url: tile, status: 404 }), false, 'an empty tile at the edge of the data');
    assert.equal(isVectorTileFailure({ url: tile, message: 'AbortError' }), false);
    assert.equal(isVectorTileFailure({ url: 'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf', status: 503 }), false, 'a glyph only costs a label');
    assert.equal(isVectorTileFailure({ url: 'https://data.wegwerkzaamhedenbelgie.be/planet/x.pbf', status: 503 }), false);
    for (const v of [null, undefined, 'x', new Error('Failed to fetch')]) assert.equal(isVectorTileFailure(v), false);
  });
});

describe('attribution', () => {
  const site = JSON.parse(read('../site.config.json'));

  it('the map shows the data sources; the basemap names its own (OpenStreetMap, OpenMapTiles) once', () => {
    const { dataAttribution, attributionOptions } = attribution;
    const line = dataAttribution(site.attribution);
    assert.doesNotMatch(line, /Kaart:/);
    assert.match(line, /^Data: GIPOD \(Digitaal Vlaanderen\), Vlaams Verkeerscentrum, AWV · MapLibre$/);
    assert.deepEqual(attributionOptions(site.attribution), { compact: true, customAttribution: line });
    assert.equal(dataAttribution('Data: X'), 'Data: X');
  });

  it('the footer line names OpenStreetMap and every data source', () => {
    for (const name of ['OpenStreetMap', 'OpenMapTiles', 'GIPOD', 'Vlaams Verkeerscentrum', 'AWV']) assert.ok(site.attribution.includes(name), name);
    assert.doesNotMatch(site.attribution, /PDOK|Kadaster|NDW|Rijkswaterstaat/);
    assert.ok(read('../index.html').includes(site.attribution), 'index.html carries the same line');
  });
});
