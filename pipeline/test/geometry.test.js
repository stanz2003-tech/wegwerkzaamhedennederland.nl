import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bboxOf, buildGeometry, inNl, isNearLine, metersApart, midpoint, NL_BBOX, parsePosList, round5, roundCoord, runsAlong } from '../src/geometry.js';
import { createVild } from '../src/vild.js';
import { VILD_SAMPLE } from './helpers.js';

const vild = createVild(VILD_SAMPLE);
const vildPoint = (a) => vild.point(a.p) ?? vild.point(a.s);

test('posList is lat-first and becomes [lon, lat]', () => {
  assert.deepEqual(parsePosList('52.1 4.9 52.2 5.0'), [
    [4.9, 52.1],
    [5.0, 52.2],
  ]);
  assert.deepEqual(parsePosList(' 52.1   4.9 '), [[4.9, 52.1]]);
  assert.deepEqual(parsePosList('52.1 4.9 53'), [[4.9, 52.1]]);
  assert.deepEqual(parsePosList('abc'), []);
});

test('rounding to 5 decimals', () => {
  assert.equal(round5(4.9473721234), 4.94737);
  assert.deepEqual(roundCoord([5.123456789, 52.987654321]), [5.12346, 52.98765]);
});

test('bbox membership', () => {
  assert.equal(inNl([5, 52]), true);
  assert.equal(inNl([3.31, 47.97]), false);
  assert.deepEqual([...NL_BBOX], [3.2, 50.5, 7.3, 53.7]);
});

test('single line → LineString, rounded, consecutive duplicates removed', () => {
  const { geometry, dropped } = buildGeometry([
    { kind: 'line', line: [[4.9473721, 52.2860171], [4.947372, 52.286017], [4.9455, 52.286]] },
  ]);
  assert.deepEqual(geometry, { type: 'LineString', coordinates: [[4.94737, 52.28602], [4.9455, 52.286]] });
  assert.equal(dropped, 0);
});

test('several distinct lines → MultiLineString; identical lines de-duplicated', () => {
  const a = [[4.9, 52.1], [4.95, 52.15]];
  const b = [[5.1, 52.3], [5.2, 52.4], [5.3, 52.5]];
  const { geometry } = buildGeometry([
    { kind: 'line', line: a },
    { kind: 'line', line: a },
    { kind: 'line', line: b },
  ]);
  assert.equal(geometry?.type, 'MultiLineString');
  assert.equal(geometry?.coordinates.length, 2);
});

test('lines win over points; points used when there is no line', () => {
  const both = buildGeometry([
    { kind: 'point', point: [4.9, 52.1] },
    { kind: 'line', line: [[4.9, 52.1], [4.95, 52.15]] },
  ]);
  assert.equal(both.geometry?.type, 'LineString');
  const onlyPoint = buildGeometry([{ kind: 'point', point: [4.9123456, 52.1] }]);
  assert.deepEqual(onlyPoint.geometry, { type: 'Point', coordinates: [4.91235, 52.1] });
});

test('vertices outside NL are clipped and counted; whole line outside is dropped', () => {
  const clipped = buildGeometry([{ kind: 'line', line: [[3.31, 47.97], [4.9, 52.1], [4.95, 52.15]] }]);
  assert.deepEqual(clipped.geometry?.coordinates, [[4.9, 52.1], [4.95, 52.15]]);
  assert.equal(clipped.dropped, 1);
  const gone = buildGeometry([{ kind: 'line', line: [[3.31, 47.97], [3.32, 47.98]] }]);
  assert.equal(gone.geometry, null);
  assert.equal(gone.dropped, 1);
  const pointOutside = buildGeometry([{ kind: 'point', point: [10, 48] }]);
  assert.equal(pointOutside.geometry, null);
  assert.equal(pointOutside.dropped, 1);
});

test('AlertC-only records fall back to the VILD point of the primary location', () => {
  const r = buildGeometry([{ kind: 'alertc', alertC: { p: '22370', dir: 'positive' } }], vildPoint);
  assert.deepEqual(r.geometry, { type: 'Point', coordinates: [5.71723, 50.84086] });
  assert.equal(r.fallback, true);
  const secondary = buildGeometry([{ kind: 'alertc', alertC: { p: '8888', s: '10568' } }], vildPoint);
  assert.deepEqual(secondary.geometry?.coordinates, [4.94287, 52.29207]);
  const outside = buildGeometry([{ kind: 'alertc', alertC: { p: '9999' } }], vildPoint);
  assert.equal(outside.geometry, null);
  const unknown = buildGeometry([{ kind: 'alertc', alertC: { p: '1' } }], vildPoint);
  assert.equal(unknown.geometry, null);
  const noResolver = buildGeometry([{ kind: 'alertc', alertC: { p: '22370' } }]);
  assert.equal(noResolver.geometry, null);
});

test('midpoint: point itself, half-length of a line, longest part of a multi line', () => {
  assert.deepEqual(midpoint({ type: 'Point', coordinates: [5, 52] }), [5, 52]);
  assert.deepEqual(midpoint({ type: 'LineString', coordinates: [[4, 52], [6, 52]] }), [5, 52]);
  assert.deepEqual(midpoint({ type: 'LineString', coordinates: [[4, 52], [4.5, 52], [6, 52]] }), [5, 52]);
  const multi = midpoint({ type: 'MultiLineString', coordinates: [[[4, 52], [4.1, 52]], [[6, 53], [7, 53]]] });
  assert.deepEqual(multi, [6.5, 53]);
  assert.deepEqual(midpoint({ type: 'LineString', coordinates: [[4, 52]] }), [4, 52]);
});

test('bboxOf', () => {
  assert.deepEqual(bboxOf({ type: 'Point', coordinates: [5, 52] }), [5, 52, 5, 52]);
  assert.deepEqual(bboxOf({ type: 'LineString', coordinates: [[4, 51], [6, 53]] }), [4, 51, 6, 53]);
  assert.deepEqual(bboxOf({ type: 'MultiLineString', coordinates: [[[4, 51], [5, 52]], [[6, 53], [3.5, 50.6]]] }), [3.5, 50.6, 6, 53]);
});

test('2026-11-13: orientAlong turns a line that runs against the stretch, and nothing else', async () => {
  const { orientAlong } = await import('../src/geometry.js');
  // The A27 from Gorinchem (north) to Werkendam (south): the stretch runs south-west.
  const from = [4.95, 51.83];
  const to = [4.92, 51.8];
  const southward = [[4.95, 51.83], [4.94, 51.82], [4.92, 51.8]];
  const northward = [...southward].reverse();

  // Already the way of travel: the very same object comes back.
  const along = { type: 'LineString', coordinates: southward };
  assert.equal(orientAlong(along, from, to), along);

  // Against it: turned round, the input untouched.
  const againstLine = { type: 'LineString', coordinates: northward };
  assert.deepEqual(orientAlong(againstLine, from, to), { type: 'LineString', coordinates: southward });
  assert.deepEqual(againstLine.coordinates, northward, 'the input is not mutated');

  // Per part of a MultiLineString; a part across the stretch (a ramp) and a short piece stay.
  const across = [[4.93, 51.815], [4.96, 51.8]];
  const short = [[4.94, 51.82], [4.9401, 51.8201]];
  const multi = { type: 'MultiLineString', coordinates: [northward, southward, across, short] };
  assert.deepEqual(orientAlong(multi, from, to).coordinates, [southward, southward, across, short]);
  const fine = { type: 'MultiLineString', coordinates: [southward, across] };
  assert.equal(orientAlong(fine, from, to), fine);

  // Nothing to go on: no stretch, a stretch too short to have a direction, a point, no geometry.
  assert.equal(orientAlong(againstLine, undefined, to), againstLine);
  assert.equal(orientAlong(againstLine, from, undefined), againstLine);
  assert.equal(orientAlong(againstLine, from, [4.9501, 51.8301]), againstLine);
  const point = { type: 'Point', coordinates: [4.95, 51.83] };
  assert.equal(orientAlong(point, from, to), point);
  assert.equal(orientAlong(null, from, to), null);
});

test('metersApart measures to the line, not to its vertices', () => {
  const road = /** @type {const} */ ({ type: 'LineString', coordinates: [[5, 52], [5, 53]] });
  const m = (geometry) => Math.round(metersApart(road, geometry));
  assert.equal(m({ type: 'Point', coordinates: [5, 52.4] }), 0, 'halfway a line of two vertices');
  assert.ok(Math.abs(m({ type: 'Point', coordinates: [5.01, 52.5] }) - 678) < 5);
  assert.equal(m({ type: 'MultiLineString', coordinates: [[[6, 52], [6.1, 52]], [[5, 52.9], [5.1, 52.9]]] }), 0, 'the nearest part counts');
  assert.equal(Math.round(metersApart({ type: 'Point', coordinates: [5, 52.4] }, road)), 0, 'either way round');
  assert.equal(m({ type: 'LineString', coordinates: [[4.9, 53.001], [5, 53.001]] }), 111, 'beyond the end');
});

test('metersApart copes with a line of thousands of points', () => {
  const long = { type: 'LineString', coordinates: Array.from({ length: 5000 }, (_, i) => [5 + i / 1e5, 52]) };
  const parts = { type: 'MultiLineString', coordinates: Array.from({ length: 30 }, (_, i) => [[5, 52.01 + i / 1000], [5.05, 52.01 + i / 1000]]) };
  assert.equal(Math.round(metersApart(long, parts) / 10), 111);
});

test('how much of one line runs along another: a shared stretch, not the junction where two meet', () => {
  const at = (/** @type {number} */ km, east = 0) => [4.9 + east / 68.6, 51.7 + km / 111.32];
  const line = (/** @type {number} */ a, /** @type {number} */ b, east = 0) => ({ type: 'LineString', coordinates: [at(a, east), at(b, east)] });
  const near = (/** @type {any} */ a, /** @type {any} */ b) => runsAlong(a, b, 60).metres;
  assert.equal(near(line(0, 10), line(0, 10)), 10_000);
  assert.deepEqual(runsAlong(line(0, 10), line(5, 20), 20), { metres: 5_000, share: 0.5 });
  assert.deepEqual(runsAlong(line(5, 20), line(0, 10), 20), { metres: 5_000, share: 50 / 150 });
  assert.equal(near(line(0, 10), line(6, 20, 0.03)), 4_100, 'the other carriageway, 30 m to the east; its end counts with what lies within 60 m');
  assert.equal(near(line(0, 10), line(0, 10, 0.1)), 0, '100 m to the east');
  assert.equal(near(line(0, 10), line(10, 20)), 100, 'they meet');
  assert.equal(near({ type: 'Point', coordinates: at(3) }, line(0, 10)), 100, 'a point is one step');
  assert.equal(near({ type: 'MultiLineString', coordinates: [line(0, 1).coordinates, line(2, 3).coordinates] }, line(0, 10)), 2_000);
});

test('near a line is what the distance to it says, also beside a long straight and past its end', () => {
  const at = (/** @type {number} */ km, east = 0) => /** @type {[number, number]} */ ([4.9 + east / 68.6, 51.7 + km / 111.32]);
  const road = [at(0), at(5), at(5, 3)];
  const points = [at(2.5, 0.014), at(2.5, 0.016), at(-0.014), at(-0.016), at(5.014, 1.5), at(5.016, 1.5), at(4, 0.5), at(0)];
  for (const p of points) {
    const m = metersApart({ type: 'Point', coordinates: p }, { type: 'LineString', coordinates: road });
    assert.equal(isNearLine(p, road, 15), m <= 15, `${m} metres`);
  }
  assert.deepEqual(points.map((p) => isNearLine(p, road, 15)), [true, false, true, false, true, false, false, true]);
  assert.equal(isNearLine(at(0), [at(0.01)], 15), true, 'a line of one point');
});
