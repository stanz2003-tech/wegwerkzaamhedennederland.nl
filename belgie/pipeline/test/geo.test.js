import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bboxOf, createLocator, largestRing, pointInPolygon, ringAreaM2, ringCentroid } from '../src/geo/polygon.js';
import { round5, roundLine, simplifyLine, simplifyRing, thinToMax } from '../src/geo/simplify.js';

/** A 0.01° square around (4, 51), closed, counter-clockwise. */
const SQUARE = [
  [4.0, 51.0],
  [4.01, 51.0],
  [4.01, 51.01],
  [4.0, 51.01],
  [4.0, 51.0],
];
const HOLE = [
  [4.004, 51.004],
  [4.006, 51.004],
  [4.006, 51.006],
  [4.004, 51.006],
  [4.004, 51.004],
];

test('bboxOf returns [minLon, minLat, maxLon, maxLat] of a ring', () => {
  assert.deepEqual(bboxOf(SQUARE), [4.0, 51.0, 4.01, 51.01]);
});

test('pointInPolygon is true inside the outer ring and false inside a hole', () => {
  const polygon = [SQUARE, HOLE];

  assert.equal(pointInPolygon([4.002, 51.002], polygon), true);
  assert.equal(pointInPolygon([4.005, 51.005], polygon), false);
  assert.equal(pointInPolygon([4.02, 51.005], polygon), false);
  assert.equal(pointInPolygon([4.002, 51.002], []), false);
});

test('ringCentroid of a square is its centre, whatever the winding', () => {
  const forward = ringCentroid(SQUARE);
  const backward = ringCentroid([...SQUARE].reverse());

  assert.ok(Math.abs(forward[0] - 4.005) < 1e-9 && Math.abs(forward[1] - 51.005) < 1e-9);
  assert.ok(Math.abs(backward[0] - 4.005) < 1e-9 && Math.abs(backward[1] - 51.005) < 1e-9);
});

test('ringCentroid of a degenerate ring falls back to the mean of its points', () => {
  const line = [
    [4, 51],
    [4.002, 51],
    [4, 51],
  ];

  const [lon, lat] = ringCentroid(line);

  assert.ok(Math.abs(lon - 4.001) < 1e-9 && lat === 51);
});

test('ringAreaM2 of a 0.01° square at 51°N is about 0.78 km²', () => {
  const area = ringAreaM2(SQUARE);

  assert.ok(area > 0.75e6 && area < 0.8e6, String(area));
  assert.equal(ringAreaM2([[4, 51]]), 0);
});

test('largestRing picks the ring with the largest area', () => {
  assert.equal(largestRing([HOLE, SQUARE]), SQUARE);
  assert.equal(largestRing([]), undefined);
});

test('createLocator finds the feature a point lies in and returns undefined outside all', () => {
  const east = SQUARE.map(([x, y]) => [x + 0.01, y]);
  const locate = createLocator([
    { value: 'west', polygons: [[SQUARE]] },
    { value: 'east', polygons: [[east]] },
  ]);

  assert.equal(locate(4.005, 51.005), 'west');
  assert.equal(locate(4.015, 51.005), 'east');
  assert.equal(locate(5, 51), undefined);
});

test('createLocator handles a municipality made of several polygons', () => {
  const far = SQUARE.map(([x, y]) => [x + 0.5, y + 0.5]);
  const locate = createLocator([{ value: 'two-parts', polygons: [[SQUARE], [far], []] }]);

  assert.equal(locate(4.505, 51.505), 'two-parts');
});

test('round5 rounds to five decimals', () => {
  assert.equal(round5(4.123456789), 4.12346);
  assert.equal(round5(51), 51);
});

test('roundLine rounds every point and drops consecutive duplicates', () => {
  const line = [
    [4.0000001, 51.0000001],
    [4.0000002, 51.0000002],
    [4.1, 51.1],
  ];

  assert.deepEqual(roundLine(line), [
    [4, 51],
    [4.1, 51.1],
  ]);
});

test('simplifyLine removes points that lie within the tolerance of the chord', () => {
  const line = [
    [4.0, 51.0],
    [4.001, 51.000001],
    [4.002, 51.0],
    [4.002, 51.002],
  ];

  const result = simplifyLine(line, 2);

  assert.deepEqual(result, [
    [4.0, 51.0],
    [4.002, 51.0],
    [4.002, 51.002],
  ]);
});

test('simplifyLine keeps a point that deviates more than the tolerance', () => {
  const line = [
    [4.0, 51.0],
    [4.001, 51.001],
    [4.002, 51.0],
  ];

  assert.equal(simplifyLine(line, 2).length, 3);
});

test('simplifyLine does not change its input', () => {
  const line = [
    [4.0, 51.0],
    [4.001, 51.0],
    [4.002, 51.0],
  ];
  const copy = JSON.stringify(line);

  simplifyLine(line, 5);

  assert.equal(JSON.stringify(line), copy);
});

test('simplifyRing keeps a ring closed and reduces a dense square to its corners', () => {
  const dense = [];
  for (let i = 0; i < 40; i++) dense.push([4 + i * 0.00025, 51]);
  for (let i = 0; i < 40; i++) dense.push([4.01, 51 + i * 0.00025]);
  for (let i = 0; i < 40; i++) dense.push([4.01 - i * 0.00025, 51.01]);
  for (let i = 0; i <= 40; i++) dense.push([4, 51.01 - i * 0.00025]);

  const ring = simplifyRing(dense, 3);

  assert.deepEqual(ring[0], ring[ring.length - 1]);
  assert.equal(ring.length, 5);
});

test('simplifyRing leaves a tiny ring recognisable instead of collapsing it', () => {
  const tiny = [
    [4, 51],
    [4.00001, 51],
    [4.00002, 51.00001],
    [4.00001, 51.00002],
    [4, 51.00001],
    [4, 51],
  ];

  const ring = simplifyRing(tiny, 50);

  assert.ok(ring.length >= 4);
  assert.deepEqual(ring[0], ring[ring.length - 1]);
});

test('thinToMax keeps first and last and at most the given number of points', () => {
  const line = Array.from({ length: 100 }, (_, i) => [4 + i * 0.001, 51 + Math.sin(i) * 0.001]);

  const result = thinToMax(line, 12);

  assert.ok(result.length <= 12);
  assert.deepEqual(result[0], line[0]);
  assert.deepEqual(result[result.length - 1], line[line.length - 1]);
});
