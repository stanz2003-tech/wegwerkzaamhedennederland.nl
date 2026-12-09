import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DERIVED_SEVERITY, isSideClosure, SIDE_CLOSURE_SUB } from '../src/wegen/item-common.js';
import { compact, itemGeometry } from '../src/wegen/item-geometry.js';

const A = [
  [166000, 172000],
  [165500, 172100],
  [165000, 172200],
];
const B = [
  [160000, 172500],
  [159000, 172600],
];

test('one Lambert 72 line becomes a WGS84 LineString with five decimals and its half-way point', () => {
  const { geometry, mid, dropped } = itemGeometry({ lines: [A] });

  assert.equal(geometry.type, 'LineString');
  assert.equal(geometry.coordinates.length, 3);
  assert.ok(geometry.coordinates.flat().every((v) => Number(v.toFixed(5)) === v));
  assert.ok(Math.abs(geometry.coordinates[0][0] - 4.596) < 0.01 && Math.abs(geometry.coordinates[0][1] - 50.857) < 0.01);
  assert.deepEqual(mid, geometry.coordinates[1]);
  assert.equal(dropped, 0);
});

test('the same line twice, also reversed, is kept once; different lines give a MultiLineString with the mid on the longest', () => {
  const once = itemGeometry({ lines: [A, A, [...A].reverse()] });
  const two = itemGeometry({ lines: [B, A] });

  assert.equal(once.geometry.type, 'LineString');
  assert.equal(two.geometry.type, 'MultiLineString');
  assert.equal(two.geometry.coordinates.length, 2);
  assert.deepEqual(two.mid, once.mid);
});

test('extra ordinates (z, m) are ignored', () => {
  const flat = itemGeometry({ lines: [A] });
  const withZ = itemGeometry({ lines: [A.map((c) => [...c, 12.5, 3])] });

  assert.deepEqual(withZ.geometry, flat.geometry);
});

test('lines win over points; without lines the first usable point is the geometry', () => {
  const both = itemGeometry({ lines: [A], points: [[150000, 170000]] });
  const point = itemGeometry({ points: [[4.5, 50.9], [150000, 170000]] });

  assert.equal(both.geometry.type, 'LineString');
  assert.equal(point.geometry.type, 'Point');
  assert.deepEqual(point.mid, point.geometry.coordinates);
  assert.equal(point.dropped, 1);
});

test('coordinates outside the Lambert 72 range are dropped and counted; nothing usable gives no geometry', () => {
  const partly = itemGeometry({ lines: [[...A, [4.5, 50.9]]] });
  const nothing = itemGeometry({ lines: [[[4.5, 50.9], [4.6, 50.9]], [[166000, 172000]]], points: [null] });
  const empty = itemGeometry({});

  assert.equal(partly.geometry.coordinates.length, 3);
  assert.equal(partly.dropped, 1);
  assert.deepEqual(nothing, { geometry: null, dropped: 2 });
  assert.deepEqual(empty, { geometry: null, dropped: 0 });
});

test('the input lines are not changed', () => {
  const before = JSON.stringify(A);

  itemGeometry({ lines: [A, B] });

  assert.equal(JSON.stringify(A), before);
});

test('compact returns a new object without undefined and null', () => {
  const input = { a: 1, b: undefined, c: null, d: 0, e: '', f: false };

  const out = compact(input);

  assert.deepEqual(out, { a: 1, d: 0, e: '', f: false });
  assert.notEqual(out, input);
  assert.ok('b' in input);
});

test('a closure on a ramp of a motorway or ring is a side closure; on the main line or on an N-road it is not', () => {
  assert.equal(SIDE_CLOSURE_SUB, 'sideCarriagewayClosed');
  assert.equal(isSideClosure('dicht', { type: 'E', part: 'side' }), true);
  assert.equal(isSideClosure('rijbaan', { type: 'A', part: 'side' }), true);
  assert.equal(isSideClosure('rijbaan', { type: 'R', part: 'side' }), true);
  assert.equal(isSideClosure('dicht', { type: 'E', part: 'main' }), false);
  assert.equal(isSideClosure('dicht', { type: 'N', part: 'side' }), false);
  assert.equal(isSideClosure('hinder', { type: 'E', part: 'side' }), false);
  assert.equal(isSideClosure('dicht', undefined), false);
  assert.deepEqual(DERIVED_SEVERITY, { dicht: 3, rijbaan: 2, hinder: 1, geen: 0, onbekend: 1 });
});
