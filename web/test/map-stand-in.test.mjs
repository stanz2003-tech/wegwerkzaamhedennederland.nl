/**
 * Stand-in dots for short closures (web/src/map/stand-in.ts, used by splitFeatures).
 *
 * Why this file exists: on 21 Dec 2026 Stan could not find "Kerckelant dicht in Werkendam" on the
 * Altena page map. The closure is 14 m long; at the page zoom (11, ~47 m per pixel) MapLibre drew
 * it smaller than one pixel, and on the national map every street closure vanished the same way.
 * A line that is too short to see now also gets a dot on its middle, faded out once the line
 * itself is long enough on screen.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './helpers/src.mjs';

const standIn = await import(new URL('../src/map/stand-in.ts', import.meta.url).href);
const layers = await import(new URL('../src/map/layers.ts', import.meta.url).href);
const styleCheck = await import(new URL('../src/map/style-check.ts', import.meta.url).href);

const { lineLengthM, standInPoint, STANDIN_MAX_M } = standIn;
const { splitFeatures, overlayLayers, LAYERS, featureDiff } = layers;

// Kerckelant, Werkendam: about 14 m (two points 0.0002° of latitude apart ≈ 22 m; use 0.000126°).
const kerckelant = {
  type: 'Feature',
  properties: { id: 'kerckelant', cat: 'afsluiting', title: 'Kerckelant, Werkendam' },
  geometry: { type: 'MultiLineString', coordinates: [[[4.8871, 51.8102], [4.8871, 51.810326]]] },
};
const a27 = {
  type: 'Feature',
  properties: { id: 'a27', cat: 'werk', title: 'A27 · Hooipolder → Gorinchem' },
  geometry: { type: 'LineString', coordinates: [[4.93, 51.69], [4.95, 51.78], [4.97, 51.86]] },
};
const point = {
  type: 'Feature',
  properties: { id: 'hank', cat: 'werk', title: 'Buitendijk, Hank' },
  geometry: { type: 'Point', coordinates: [4.9, 51.73] },
};

describe('lineLengthM', () => {
  it('measures a short street closure in metres', () => {
    const m = lineLengthM(kerckelant.geometry);
    assert.ok(m > 12 && m < 16, `got ${m}`);
  });

  it('adds up every part of a MultiLineString', () => {
    const two = { type: 'MultiLineString', coordinates: [kerckelant.geometry.coordinates[0], kerckelant.geometry.coordinates[0]] };
    assert.ok(Math.abs(lineLengthM(two) - 2 * lineLengthM(kerckelant.geometry)) < 0.01);
  });
});

describe('standInPoint', () => {
  it('gives a short line a dot halfway along it, carrying its length', () => {
    const s = standInPoint(kerckelant);
    assert.equal(s.geometry.type, 'Point');
    assert.equal(s.properties.id, 'kerckelant');
    assert.equal(s.properties.title, 'Kerckelant, Werkendam');
    assert.ok(s.properties.len > 12 && s.properties.len < 16);
    const [lon, lat] = s.geometry.coordinates;
    assert.equal(lon, 4.8871);
    assert.ok(lat > 51.8102 && lat < 51.810326);
  });

  it('leaves long lines and points alone', () => {
    assert.ok(lineLengthM(a27.geometry) > STANDIN_MAX_M);
    assert.equal(standInPoint(a27), null);
    assert.equal(standInPoint(point), null);
  });

  it('puts the dot on the longest part of a MultiLineString, not between the parts', () => {
    const f = {
      ...kerckelant,
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [[5.0, 52.0], [5.0, 52.00005]],
          [[5.1, 52.0], [5.1, 52.0004]],
        ],
      },
    };
    const [lon, lat] = standInPoint(f).geometry.coordinates;
    assert.equal(lon, 5.1);
    assert.ok(Math.abs(lat - 52.0002) < 1e-9);
  });

  it('returns the same object for the same feature, so a refresh sends no re-adds', () => {
    assert.equal(standInPoint(kerckelant), standInPoint(kerckelant));
  });
});

describe('splitFeatures with stand-ins', () => {
  it('adds a dot for a short line to the point source and keeps the line', () => {
    const { lines, points, standIns } = splitFeatures([kerckelant, a27, point]);
    assert.deepEqual(lines.features.map((f) => f.id), ['kerckelant', 'a27']);
    assert.deepEqual(points.features.map((f) => f.id).sort(), ['hank', 'kerckelant']);
    assert.deepEqual([...standIns], ['kerckelant']);
  });

  it('diffs to nothing when the same items come again', () => {
    const a = splitFeatures([kerckelant, a27, point]);
    const b = splitFeatures([kerckelant, a27, point]);
    assert.deepEqual(featureDiff(a.points, b.points), {});
  });
});

describe('stand-in visibility on the map', () => {
  const byId = new Map(overlayLayers({ theme: 'light', labelFont: ['x'], cluster: false }).map((l) => [l.id, l]));

  it('fades the dot by length and zoom inside one zoom curve', () => {
    const opacity = byId.get(LAYERS.points).paint['circle-opacity'];
    assert.equal(opacity[0], 'interpolate');
    assert.match(JSON.stringify(opacity), /"len"/);
    assert.deepEqual(styleCheck.checkLayers([...byId.values()]).map((p) => p.message), []);
  });
});
