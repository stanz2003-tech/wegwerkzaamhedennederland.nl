import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bngToOsgb36, bngToWgs84, inEngland, ENGLAND_BBOX } from '../src/bng.js';

/** @param {number} actual @param {number} expected @param {number} tolerance @param {string} what */
function near(actual, expected, tolerance, what) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`);
}

test('the projection step matches the Ordnance Survey worked example', () => {
  // "A guide to coordinate systems in Great Britain", annexe C: E 651409.903 N 313177.270
  // is 52°39'27.2531"N 1°43'4.5177"E on the Airy 1830 ellipsoid (OSGB36).
  const { lat, lon } = bngToOsgb36(651409.903, 313177.27);
  near(lat, 52 + 39 / 60 + 27.2531 / 3600, 1e-8, 'latitude');
  near(lon, 1 + 43 / 60 + 4.5177 / 3600, 1e-8, 'longitude');
});

test('converts a grid reference to WGS84 [lon, lat] within the accuracy of the Helmert shift', () => {
  // Landmarks with well-known WGS84 positions; the 7-parameter shift is good to about 5 m,
  // the expected values to a few metres more.
  const cases = [
    { name: 'Royal Observatory Greenwich (Airy transit circle)', e: 538880, n: 177322, lon: -0.0015, lat: 51.4778 },
    { name: '10 Downing Street', e: 530041, n: 179902, lon: -0.1276, lat: 51.5034 },
    { name: 'Blackpool Tower', e: 330616, n: 436049, lon: -3.0553, lat: 53.8159 },
  ];
  for (const c of cases) {
    const [lon, lat] = bngToWgs84(c.e, c.n);
    near(lon, c.lon, 0.0005, `${c.name} longitude`);
    near(lat, c.lat, 0.0005, `${c.name} latitude`);
  }
});

test('the datum shift moves a point by roughly a hundred metres, in the known direction', () => {
  // In England WGS84 lies west and a little north-east of OSGB36 for the same grid reference:
  // without the shift every roadwork would sit some 100 m off its street.
  const osgb = bngToOsgb36(530041, 179902);
  const [lon, lat] = bngToWgs84(530041, 179902);
  assert.ok(lon < osgb.lon, 'WGS84 longitude is west of the OSGB36 one');
  near(osgb.lon - lon, 0.0016, 0.0004, 'longitude shift near London');
  near(lat - osgb.lat, 0.0005, 0.0003, 'latitude shift near London');
});

test('rounds to five decimals, like every coordinate in the data files', () => {
  const [lon, lat] = bngToWgs84(530041, 179902);
  assert.equal(lon, Math.round(lon * 1e5) / 1e5);
  assert.equal(lat, Math.round(lat * 1e5) / 1e5);
});

test('rejects what is not a grid reference', () => {
  assert.equal(bngToWgs84(Number.NaN, 179902), null);
  assert.equal(bngToWgs84(530041, Number.POSITIVE_INFINITY), null);
  // Outside the national grid: negative, or far beyond its 700 km by 1,300 km.
  assert.equal(bngToWgs84(-5, 179902), null);
  assert.equal(bngToWgs84(530041, 2_000_000), null);
  // A swapped longitude/latitude pair is not a grid reference either.
  assert.equal(bngToWgs84(-0.1276, 51.5034), null);
});

test('knows whether a WGS84 point lies in the box around England', () => {
  assert.equal(ENGLAND_BBOX.length, 4);
  assert.equal(inEngland([-0.1276, 51.5034]), true); // London
  assert.equal(inEngland([-1.6178, 54.9783]), true); // Newcastle upon Tyne
  assert.equal(inEngland([-5.0527, 50.2632]), true); // Truro
  assert.equal(inEngland([-3.1883, 55.9533]), false); // Edinburgh
  assert.equal(inEngland([4.9, 52.37]), false); // Amsterdam
  assert.equal(inEngland([-6.26, 53.35]), false); // Dublin
});
