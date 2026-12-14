import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { restyle } from './helpers/src.mjs';

const { overlayInsertionPoint } = restyle;

/** @param {Array<[string, string]>} layers id and type */
const style = (layers) => ({ version: 8, sources: {}, layers: layers.map(([id, type]) => ({ id, type })) });

describe('overlayInsertionPoint', () => {
  it('a style with all labels at the end: before the first label', () => {
    assert.equal(overlayInsertionPoint(style([['background', 'background'], ['water', 'fill'], ['road', 'line'], ['road_label', 'symbol'], ['place', 'symbol']])), 'road_label');
  });

  // 14 Dec 2026: OpenFreeMap's dark style has its first label (water_name) eighth of 47 layers,
  // with every road after it. Inserted there, the closures and clusters lay under the roads.
  it('a label early in the style: after the last road, so no road is drawn over the closures', () => {
    const layers = [['background', 'background'], ['water', 'fill'], ['water_name', 'symbol'], ['building', 'fill'], ['highway_major', 'line'], ['boundary', 'line'], ['place_city', 'symbol'], ['place_country', 'symbol']];
    assert.equal(overlayInsertionPoint(style(layers)), 'place_city');
  });

  it('a style that ends with a line: on top of everything', () => {
    assert.equal(overlayInsertionPoint(style([['background', 'background'], ['label', 'symbol'], ['road', 'line']])), undefined);
  });

  it('a style without labels: on top of everything', () => {
    assert.equal(overlayInsertionPoint(style([['background', 'background'], ['road', 'line']])), undefined);
  });
});
