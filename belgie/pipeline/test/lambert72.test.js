import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lambert72ToWgs84, lineToWgs84, looksLikeLambert72, parseLambertPosList } from '../src/geo/lambert72.js';

/**
 * Reference pairs from the geolocation service of Digitaal Vlaanderen
 * (https://geo.api.vlaanderen.be/geolocation/v4/Location?q=…, fetched 2026-12-07), which returns
 * every address in Lambert 72 and in WGS84. Spread over all five provinces, west to east.
 * [x, y, lon, lat, address]
 */
const REFERENCE = [
  [152123.94, 212373.85, 4.3991585915013829, 51.221305283234237, 'Grote Markt 1, Antwerpen'],
  [104675.59, 194021.93, 3.7223118887598012, 51.054580432988914, 'Korenmarkt 10, Gent'],
  [70079.03, 211646.43, 3.225067043143123, 51.209245245156566, 'Markt 1, Brugge'],
  [218069.68, 180350.97, 5.3370298403339884, 50.92946490011164, 'Grote Markt 1, Hasselt'],
  [173358.14, 174387.3, 4.700654596862476, 50.879379572550306, 'Grote Markt 1, Leuven'],
  [25487.08, 200748.6, 2.5908765577495685, 51.103425665306077, 'Zeedijk 10, De Panne'],
  [244817.13, 161555.59, 5.7125940000150983, 50.756777761435792, 'Dorpsstraat 1, Voeren'],
  [249707.45, 199291.49, 5.7921443853277443, 51.095118326760286, 'Markt 1, Maaseik'],
  [45751.8, 172292.0, 2.8882422600724214, 50.851680767138589, 'Grote Markt 1, Ieper'],
];

const M_PER_DEG_LAT = 111_320;

/** @param {[number, number]} a @param {[number, number]} b */
function metresApart(a, b) {
  const dx = (a[0] - b[0]) * M_PER_DEG_LAT * Math.cos((a[1] * Math.PI) / 180);
  const dy = (a[1] - b[1]) * M_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

test('lambert72ToWgs84 lands within a metre of the official coordinates in every province', () => {
  for (const [x, y, lon, lat, label] of REFERENCE) {
    // Act
    const got = lambert72ToWgs84(x, y);

    // Assert
    const off = metresApart(got, [lon, lat]);
    assert.ok(off < 1, `${label}: ${off.toFixed(2)} m off (${got.join(', ')})`);
  }
});

test('lambert72ToWgs84 returns [lon, lat], not [lat, lon]', () => {
  const [lon, lat] = lambert72ToWgs84(152123.94, 212373.85);

  assert.ok(lon > 4 && lon < 5, `lon ${lon}`);
  assert.ok(lat > 51 && lat < 52, `lat ${lat}`);
});

test('lambert72ToWgs84 rejects values that are not finite numbers', () => {
  assert.throws(() => lambert72ToWgs84(Number.NaN, 1), /finite/);
  assert.throws(() => lambert72ToWgs84(1, Infinity), /finite/);
});

test('looksLikeLambert72 tells projected metres from degrees', () => {
  assert.equal(looksLikeLambert72(190465.14, 65037.883), true);
  assert.equal(looksLikeLambert72(22000, 153000), true);
  assert.equal(looksLikeLambert72(4.4, 51.2), false);
  assert.equal(looksLikeLambert72(51.2, 4.4), false);
  assert.equal(looksLikeLambert72(Number.NaN, 4.4), false);
});

test('parseLambertPosList reads "x y x y" pairs and skips a dangling or broken value', () => {
  assert.deepEqual(parseLambertPosList('201014.31 220827.83 201072.0 220826.0'), [
    [201014.31, 220827.83],
    [201072.0, 220826.0],
  ]);
  assert.deepEqual(parseLambertPosList(' 1.5  2.5 3.5 '), [[1.5, 2.5]]);
  assert.deepEqual(parseLambertPosList('1 x 3 4'), [[3, 4]]);
  assert.deepEqual(parseLambertPosList(''), []);
});

test('lineToWgs84 rounds to 5 decimals, drops repeated vertices and leaves its input alone', () => {
  // Arrange: the second vertex is 2 cm from the first, the same point at 5 decimals
  const line = [
    [152123.94, 212373.85],
    [152123.96, 212373.85],
    [152223.94, 212373.85],
  ];
  const before = JSON.stringify(line);

  // Act
  const out = lineToWgs84(line);

  // Assert
  assert.equal(out.length, 2);
  for (const [lon, lat] of out) {
    assert.equal(lon, Math.round(lon * 1e5) / 1e5);
    assert.equal(lat, Math.round(lat * 1e5) / 1e5);
  }
  assert.equal(JSON.stringify(line), before);
});
