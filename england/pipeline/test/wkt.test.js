import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bngToWgs84 } from '../src/bng.js';
import { wktToGeometry } from '../src/wkt.js';

/** @param {number} actual @param {number} expected @param {number} tolerance */
function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
}

test('a point becomes a GeoJSON point in WGS84 (Elmsett Road, Aldham, Suffolk)', () => {
  const out = wktToGeometry('POINT(605207.890323267 245598.703577761)');

  assert.equal(out?.geometry.type, 'Point');
  const [lon, lat] = /** @type {[number, number]} */ (out?.geometry.coordinates);
  // Aldham lies at about 52.07 N, 0.98 E.
  near(lat, 52.07, 0.02);
  near(lon, 0.98, 0.03);
  assert.deepEqual(out?.mid, [lon, lat]);
});

test('a line keeps its points and gets the point halfway along as midpoint', () => {
  const out = wktToGeometry('LINESTRING(579741.976591595 114193.955129503,579769.676963547 114135.005257144)');

  assert.equal(out?.geometry.type, 'LineString');
  assert.deepEqual(out?.geometry.coordinates, [bngToWgs84(579741.976591595, 114193.955129503), bngToWgs84(579769.676963547, 114135.005257144)]);
  assert.deepEqual(out?.mid, bngToWgs84((579741.976591595 + 579769.676963547) / 2, (114193.955129503 + 114135.005257144) / 2));
});

test('the midpoint of a bent line lies on the line, not between its ends', () => {
  // 100 m east, then 300 m north: halfway along is 100 m up the second leg.
  const out = wktToGeometry('LINESTRING(400000 300000,400100 300000,400100 300300)');

  assert.deepEqual(out?.mid, bngToWgs84(400100, 300100));
});

test('points on a straight stretch are dropped, bends are kept', () => {
  const straight = Array.from({ length: 50 }, (_, i) => `${400000 + i * 10} 300000`).join(',');
  const out = wktToGeometry(`LINESTRING(${straight},400490 300200)`);

  assert.equal(out?.geometry.type, 'LineString');
  assert.deepEqual(out?.geometry.coordinates, [bngToWgs84(400000, 300000), bngToWgs84(400490, 300000), bngToWgs84(400490, 300200)]);
});

test('a line whose points all coincide is a point', () => {
  const out = wktToGeometry('LINESTRING(400000 300000,400000 300000,400000.2 300000.1)');

  assert.equal(out?.geometry.type, 'Point');
});

test('a small works area becomes the point in its middle (East Street, Leyland)', () => {
  const out = wktToGeometry(
    'POLYGON((354616.242066154 422430.075493691,354614.141278752 422430.425493691,354614.316344369 422438.650493691,354612.215556968 422438.825493691,354612.915819435 422431.125493691,354610.815032033 422430.425493691,354610.99009765 422428.325493691,354616.242066154 422427.975493691,354616.242066154 422430.075493691))',
  );

  assert.equal(out?.geometry.type, 'Point');
  const [lon, lat] = /** @type {[number, number]} */ (out?.geometry.coordinates);
  // Leyland, Lancashire: about 53.69 N, 2.69 W.
  near(lat, 53.69, 0.02);
  near(lon, -2.69, 0.03);
});

test('a large works area keeps its outline, so the map shows how far it reaches', () => {
  const out = wktToGeometry('POLYGON((400000 300000,400400 300000,400400 300010,400000 300010,400000 300000))');

  assert.equal(out?.geometry.type, 'LineString');
  const coords = /** @type {[number, number][]} */ (out?.geometry.coordinates);
  assert.equal(coords.length, 5);
  assert.deepEqual(coords[0], coords[4]);
  assert.deepEqual(out?.mid, bngToWgs84(400200, 300005));
});

test('lower case and extra spaces are read too', () => {
  const out = wktToGeometry('  point ( 605207.89   245598.70 ) ');

  assert.equal(out?.geometry.type, 'Point');
});

test('anything that is not a usable location gives null', () => {
  for (const bad of ['', 'POINT(abc def)', 'POINT(605207)', 'MULTIPOINT((1 2),(3 4))', 'POINT(0 0)', 'LINESTRING()', 'POLYGON((400000 300000,400400 300000))', 'POINT(9e99 1)', null, undefined, 42]) {
    assert.equal(wktToGeometry(/** @type {any} */ (bad)), null, String(bad));
  }
});

test('a line with a point outside England is dropped as a whole rather than drawn across the sea', () => {
  assert.equal(wktToGeometry('LINESTRING(400000 300000,0 0)'), null);
});
