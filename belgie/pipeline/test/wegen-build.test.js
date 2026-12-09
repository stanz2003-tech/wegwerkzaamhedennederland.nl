import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatLijnen, formatWegen, pageUrl, readSegments } from '../bin/build-wegen.js';
import { buildRoadData, groupSegments, linesOfRoad } from '../src/wegen/build.js';
import { chainByMeasure, lineLength, pointAtHalf, simplify } from '../src/wegen/lines.js';

/** Real awv:Beheersegmenten features (EPSG:31370), cut on 2026-12-07: E40 near Oostende and near
 *  Tienen, N60 south of Gent, one ramp of the A10, one B-road and one malformed Ident8. */
const FIXTURE = new URL('./fixtures/wegen-beheersegmenten.json', import.meta.url);
const features = JSON.parse(readFileSync(FIXTURE, 'utf8')).features;

test('simplify keeps the ends and drops points within the tolerance', () => {
  const line = [[0, 0], [50, 4], [100, 0], [150, 60], [200, 0]];

  assert.deepEqual(simplify(line, 15), [[0, 0], [100, 0], [150, 60], [200, 0]]);
  assert.deepEqual(simplify([[0, 0], [1, 1]], 15), [[0, 0], [1, 1]]);
});

test('chainByMeasure joins segments that meet, in order of the kilometre posts', () => {
  // Arrange: three pieces given out of order, the last one after a gap of 500 m
  const segments = [
    [[100, 0, 0.1], [200, 0, 0.2]],
    [[0, 0, 0], [100, 0, 0.1]],
    [[700, 0, 0.7], [800, 0, 0.8]],
  ];

  // Act
  const lines = chainByMeasure(segments);

  // Assert
  assert.deepEqual(lines, [[[0, 0], [100, 0], [200, 0]], [[700, 0], [800, 0]]]);
});

test('chainByMeasure turns a segment that was drawn against the kilometre posts', () => {
  const lines = chainByMeasure([[[200, 0, 0.2], [100, 0, 0.1]], [[0, 0, 0], [100, 0, 0.1]]]);

  assert.deepEqual(lines, [[[0, 0], [100, 0], [200, 0]]]);
});

test('pointAtHalf and lineLength measure along the line', () => {
  assert.equal(lineLength([[0, 0], [30, 40], [30, 140]]), 150);
  assert.deepEqual(pointAtHalf([[0, 0], [30, 40], [30, 140]]), [30, 65]);
  assert.deepEqual(pointAtHalf([[5, 5]]), [5, 5]);
});

test('groupSegments skips B-roads and malformed Ident8 values', () => {
  const grouped = groupSegments(features);

  assert.deepEqual([...grouped.keys()].sort(), ['A10', 'A3', 'N60']);
  assert.deepEqual([...grouped.get('A10').keys()].sort(), ['000', '041']);
});

test('linesOfRoad keeps both carriageways of a motorway, each in its direction of travel', () => {
  // Act
  const lines = linesOfRoad('A3', groupSegments(features).get('A3'), 15);

  // Assert: three segments per direction chain into one line per direction
  assert.deepEqual(lines.map((l) => l.dir), [1, 2]);
  const [up, down] = lines.map((l) => l.line);
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 60;
  assert.ok(near(up[0], down[down.length - 1]) && near(up[up.length - 1], down[0]), 'direction 2 runs the other way');
});

test('linesOfRoad keeps one direction of an N-road and starts a new line at a gap', () => {
  const lines = linesOfRoad('N60', groupSegments(features).get('N60'), 15);

  assert.deepEqual(lines.map((l) => l.dir), [1, 1]);
});

test('buildRoadData files the A10 and the A3 together as the E40', () => {
  // Act
  const { wegen, lijnen } = buildRoadData(features, { version: '2026-12-07' });

  // Assert
  assert.deepEqual(wegen.roads.map((r) => r.road), ['E40', 'N60']);
  const e40 = wegen.roads[0];
  assert.equal(e40.type, 'E');
  assert.equal(e40.slug, 'e40');
  assert.deepEqual(e40.aliases, ['A3', 'A10']);
  assert.deepEqual(e40.names, ['Brussel → Leuven → Luik', 'Brussel → Gent → Oostende']);
  assert.deepEqual(lijnen.roads.E40.adm, ['A10', 'A10', 'A3', 'A3']);
  assert.equal(lijnen.roads.E40.lines.length, 4);
  assert.equal(lijnen.roads.E40.extra.length, 1, 'the ramp is only there for matching');
  assert.equal(lijnen.roads.N60.adm, undefined);
});

test('buildRoadData writes WGS84 with 5 decimals, a bbox around the lines and a point on the road', () => {
  const { wegen, lijnen } = buildRoadData(features, { version: '2026-12-07' });
  const n60 = wegen.roads.find((r) => r.road === 'N60');
  const coords = lijnen.roads.N60.lines.flat();

  for (const [lon, lat] of coords) {
    assert.ok(lon > 3.5 && lon < 3.8 && lat > 50.8 && lat < 51.1, `${lon},${lat}`);
    assert.equal(lon, Math.round(lon * 1e5) / 1e5);
  }
  assert.equal(n60.points, coords.length);
  assert.ok(n60.lon >= n60.bbox[0] && n60.lon <= n60.bbox[2] && n60.lat >= n60.bbox[1] && n60.lat <= n60.bbox[3]);
  assert.deepEqual(Object.keys(n60), ['road', 'slug', 'type', 'names', 'lon', 'lat', 'bbox', 'points', 'aliases']);
});

test('buildRoadData is deterministic and independent of the order of the features', () => {
  const a = buildRoadData(features, { version: 'x' });
  const b = buildRoadData([...features].reverse(), { version: 'x' });

  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('the formatted files parse back to what was built', () => {
  const { wegen, lijnen } = buildRoadData(features, { version: '2026-12-07' });

  assert.deepEqual(JSON.parse(formatWegen(wegen)), wegen);
  assert.deepEqual(JSON.parse(formatLijnen(lijnen)), lijnen);
  assert.equal(formatWegen(wegen).split('\n').length, wegen.roads.length + 7);
});

test('readSegments reads saved WFS pages and counts a repeated feature once', () => {
  const path = FIXTURE.pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const read = readSegments([decodeURIComponent(path), decodeURIComponent(path)]);

  assert.equal(read.length, features.length);
});

test('pageUrl asks the Beheersegmenten layer for one sorted page', () => {
  const url = new URL(pageUrl(4000));

  assert.equal(url.searchParams.get('typeNames'), 'awv:Beheersegmenten');
  assert.equal(url.searchParams.get('startIndex'), '4000');
  assert.equal(url.searchParams.get('sortBy'), 'Ident8');
});
