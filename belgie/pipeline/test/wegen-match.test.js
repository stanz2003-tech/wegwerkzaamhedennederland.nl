import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { lineToWgs84 } from '../src/geo/lambert72.js';
import { buildRoadData } from '../src/wegen/build.js';
import { chainage, nextPlaceAhead } from '../src/wegen/direction.js';
import { createRoadLookup, defaultRoadLookup, matchRoad, registryRoadOfIdent8, STATIC_DIR } from '../src/wegen/index.js';
import { createRoadMatcher, samplesOf } from '../src/wegen/match.js';

const features = JSON.parse(readFileSync(new URL('./fixtures/wegen-beheersegmenten.json', import.meta.url), 'utf8')).features;
const data = buildRoadData(features, { version: 'test' });
const lookup = createRoadLookup(data);

/** A stretch of a real segment as a WGS84 line. @param {string} ident8 @param {number} from @param {number} to */
function stretch(ident8, from, to) {
  const f = features.find((x) => x.properties.Ident8 === ident8);
  return lineToWgs84(f.geometry.coordinates.slice(from, to));
}

test('matchRoad finds the E40 for a line on the A10 carriageway towards Oostende', () => {
  // Arrange: direction 1 of the A10 runs with rising kilometre posts, from Brugge to Oostende
  const geometry = { type: 'LineString', coordinates: stretch('A0100001', 20, 60) };

  // Act
  const hit = lookup.matchRoad(geometry);

  // Assert
  assert.equal(hit.road, 'E40');
  assert.equal(hit.type, 'E');
  assert.equal(hit.slug, 'e40');
  assert.equal(hit.admin, 'A10');
  assert.equal(hit.confidence, 1);
  assert.ok(hit.distanceM < 16, `${hit.distanceM} m`);
  assert.equal(hit.along, 1);
  assert.equal(hit.towards(1), 'Oostende');
});

test('matchRoad tells the carriageways apart: the other one leads to Brugge', () => {
  // Arrange: AWV stores direction 2 with rising posts as well, so reverse it to drive along it
  const geometry = { type: 'LineString', coordinates: stretch('A0100002', 100, 160).reverse() };

  const hit = lookup.matchRoad(geometry);

  assert.equal(hit.road, 'E40');
  assert.equal(hit.along, 1);
  assert.equal(hit.towards(1), 'Brugge');
});

test('a line drawn against the traffic of its carriageway has along -1 and names the place only for that traffic', () => {
  // The Verkeerscentrum feed draws its lines from the head of a measure back to its tail.
  const geometry = { type: 'LineString', coordinates: stretch('A0100001', 20, 60).reverse() };

  const hit = lookup.matchRoad(geometry);

  assert.equal(hit.along, -1);
  assert.equal(hit.towards(-1), 'Oostende');
  assert.equal(hit.towards(1), undefined);
});

test('matchRoad matches a point and cannot tell its direction', () => {
  const [lon, lat] = stretch('N0600001', 30, 31)[0];

  const hit = lookup.matchRoad({ type: 'Point', coordinates: [lon, lat] });

  assert.equal(hit.road, 'N60');
  assert.equal(hit.type, 'N');
  assert.equal(hit.along, 0);
  assert.equal(hit.towards(1), undefined);
});

test('matchRoad recognises a ramp as part of its road, without a direction', () => {
  const geometry = { type: 'LineString', coordinates: stretch('A0100411', 0, 22) };

  const hit = lookup.matchRoad(geometry);

  assert.equal(hit.road, 'E40');
  assert.equal(hit.along, 0);
  assert.equal(hit.admin, undefined);
});

test('matchRoad returns undefined away from every road and for unusable input', () => {
  assert.equal(lookup.matchRoad({ type: 'Point', coordinates: [4.0, 51.0] }), undefined);
  assert.equal(lookup.matchRoad(null), undefined);
  assert.equal(lookup.matchRoad({ type: 'LineString', coordinates: [] }), undefined);
  assert.equal(lookup.matchRoad({ type: 'Point' }), undefined);
});

test('a line that only crosses a road does not get its number', () => {
  // Arrange: 2 km straight across the N60, at right angles
  const [lon, lat] = stretch('N0600001', 30, 31)[0];
  const crossing = { type: 'LineString', coordinates: [[lon - 0.014, lat - 0.002], [lon + 0.014, lat + 0.002]] };

  assert.equal(lookup.matchRoad(crossing), undefined);
});

test('a MultiLineString is matched over all its parts', () => {
  const geometry = { type: 'MultiLineString', coordinates: [stretch('N0600001', 5, 20), stretch('N0600001', 30, 50)] };

  assert.equal(lookup.matchRoad(geometry).road, 'N60');
});

test('a wider tolerance can be asked for', () => {
  const [lon, lat] = stretch('N0600001', 30, 31)[0];
  const beside = { type: 'Point', coordinates: [lon + 0.001, lat] }; // about 70 m east

  assert.equal(lookup.matchRoad(beside), undefined);
  assert.equal(lookup.matchRoad(beside, { toleranceM: 120 }).road, 'N60');
});

test('samplesOf spreads at most 40 samples over a long line', () => {
  const samples = samplesOf({ type: 'LineString', coordinates: [[3.0, 51.0], [3.5, 51.0]] });

  assert.ok(samples.length >= 39 && samples.length <= 41, String(samples.length));
  assert.equal(samplesOf({ type: 'LineString', coordinates: [[3, 51], [3, 51]] }).length, 1);
});

test('createRoadMatcher survives a lines file without roads', () => {
  assert.equal(createRoadMatcher({})({ type: 'Point', coordinates: [4, 51] }), undefined);
});

test('chainage measures along the line and the distance to it', () => {
  const got = chainage([[0, 0], [100, 0], [100, 100]], [130, 50]);

  assert.equal(got.along, 150);
  assert.equal(got.off, 30);
});

test('nextPlaceAhead skips the place you are at and ends with the last place on the road', () => {
  const line = data.lijnen.roads.E40.lines[data.lijnen.roads.E40.adm.indexOf('A10')];

  assert.equal(nextPlaceAhead('A10', line, line[0]), 'Oostende');
  assert.equal(nextPlaceAhead('A10', line, line[line.length - 1]), undefined, 'nothing lies beyond the end');
  assert.equal(nextPlaceAhead('N60', line, line[0]), undefined, 'no nodes for N-roads');
  assert.equal(nextPlaceAhead(undefined, line, line[0]), undefined);
});

// --- the committed registry ---------------------------------------------------------------

test('the committed registry has every road Flemish drivers search by number', () => {
  const wegen = JSON.parse(readFileSync(`${STATIC_DIR}/wegen.json`, 'utf8'));
  const roads = new Map(wegen.roads.map((r) => [r.road, r]));

  for (const road of ['E40', 'E17', 'E19', 'E313', 'E314', 'E34', 'E403', 'E411', 'E429', 'A12', 'A19', 'R0', 'R1', 'R2', 'R4', 'R6', 'R8', 'N60', 'N8', 'N9']) {
    assert.ok(roads.has(road), road);
  }
  assert.deepEqual(roads.get('E40').aliases, ['A3', 'A10', 'A18']);
  assert.deepEqual(roads.get('E34').aliases, ['A11', 'A21']);
  assert.deepEqual(roads.get('E19').aliases, ['A1', 'A7']);
  assert.equal(roads.get('R0').names[0], 'Ring rond Brussel');
  assert.equal(new Set(wegen.roads.map((r) => r.slug)).size, wegen.roads.length, 'slugs are unique');
  for (const r of wegen.roads) assert.match(r.type, /^[EARN]$/);
});

test('the committed lines file covers the registry and stays small', () => {
  const wegen = JSON.parse(readFileSync(`${STATIC_DIR}/wegen.json`, 'utf8'));
  const lijnen = JSON.parse(readFileSync(`${STATIC_DIR}/wegen-lijnen.json`, 'utf8'));

  assert.deepEqual(Object.keys(lijnen.roads), wegen.roads.map((r) => r.road));
  assert.ok(statSync(`${STATIC_DIR}/wegen-lijnen.json`).size < 2_500_000);
  for (const [road, value] of Object.entries(lijnen.roads)) {
    assert.ok(value.lines.length > 0, road);
    if (value.adm) assert.equal(value.adm.length, value.lines.length, road);
  }
});

test('matchRoad over the committed files: Grote Markt of Antwerp is on no numbered road, the Kennedytunnel is on the R1', () => {
  assert.equal(matchRoad({ type: 'Point', coordinates: [4.39916, 51.22131] }), undefined);
  const r1 = defaultRoadLookup().info('R1');
  assert.equal(matchRoad({ type: 'Point', coordinates: [r1.lon, r1.lat] }).road, 'R1');
});

test('registryRoadOfIdent8 only returns roads that have a registry entry', () => {
  assert.equal(registryRoadOfIdent8('A0100001').road, 'E40');
  assert.equal(registryRoadOfIdent8('N3290011'), undefined, 'N329 is a stub without a main line');
  assert.equal(registryRoadOfIdent8('B4010001'), undefined);
});
