import assert from 'node:assert/strict';
import { test } from 'node:test';
import { halfwayPoint, joinLines, lineLength, simplifyLine } from '../src/lines.js';

test('joinLines: shuffled pieces of one street become one line', () => {
  // King William Street in the TfL feed of 7 December 2026: ten pieces of two points, in no
  // order, two of them drawn away from the same point.
  /** @type {[number, number][][]} */
  const pieces = [
    [[-0.088143, 51.51247], [-0.088264, 51.512631]],
    [[-0.087512, 51.511713], [-0.087758, 51.512023]],
    [[-0.088403, 51.512798], [-0.088458, 51.512879]],
    [[-0.087758, 51.512023], [-0.087868, 51.51215]],
    [[-0.088264, 51.512631], [-0.088403, 51.512798]],
    [[-0.087375, 51.511549], [-0.087512, 51.511713]],
    [[-0.086923, 51.510975], [-0.087155, 51.511294]],
    [[-0.086923, 51.510975], [-0.086663, 51.510914]],
    [[-0.087155, 51.511294], [-0.087375, 51.511549]],
    [[-0.087868, 51.51215], [-0.088143, 51.51247]],
  ];

  const lines = joinLines(pieces);

  assert.equal(lines.length, 1);
  assert.equal(lines[0].length, 11);
  const ends = [lines[0][0], lines[0][10]].map((p) => p.join(',')).sort();
  assert.deepEqual(ends, ['-0.086663,51.510914', '-0.088458,51.512879']);
});

test('joinLines: the outcome does not depend on the order or the direction of the pieces', () => {
  /** @type {[number, number][][]} */
  const pieces = [
    [[0, 0], [1, 0]],
    [[2, 0], [1, 0]],
    [[2, 0], [3, 1]],
    [[9, 9], [8, 9]],
  ];
  const shuffled = [pieces[3], [...pieces[2]].reverse(), pieces[0], pieces[1]];

  assert.deepEqual(joinLines(shuffled), joinLines(pieces));
  assert.equal(joinLines(pieces).length, 2);
});

test('joinLines: the same piece twice counts once, a fork ends a line, a single point is dropped', () => {
  /** @type {[number, number][][]} */
  const pieces = [
    [[0, 0], [1, 0]],
    [[1, 0], [0, 0]],
    [[1, 0], [2, 1]],
    [[1, 0], [2, -1]],
    [[5, 5]],
  ];

  const lines = joinLines(pieces);

  assert.equal(lines.length, 2);
  assert.equal(lines.reduce((n, line) => n + line.length, 0), 5);
});

test('joinLines: a ring is closed once', () => {
  /** @type {[number, number][][]} */
  const ring = [
    [[0, 0], [1, 0]],
    [[1, 0], [1, 1]],
    [[1, 1], [0, 0]],
  ];

  const lines = joinLines(ring);

  assert.equal(lines.length, 1);
  assert.equal(lines[0].length, 4);
  assert.deepEqual(lines[0][0], lines[0][3]);
});

test('halfwayPoint and lineLength measure along the line', () => {
  /** @type {[number, number][]} */
  const line = [[0, 0], [4, 0], [4, 2]];

  assert.equal(lineLength(line), 6);
  assert.deepEqual(halfwayPoint(line), [3, 0]);
  assert.deepEqual(halfwayPoint([[2, 2]]), [2, 2]);
});

test('simplifyLine drops points on a straight stretch and keeps the corner', () => {
  /** @type {[number, number][]} */
  const line = [[0, 0], [1, 0.001], [2, 0], [2, 2]];

  assert.deepEqual(simplifyLine(line, 0.01), [[0, 0], [2, 0], [2, 2]]);
});
