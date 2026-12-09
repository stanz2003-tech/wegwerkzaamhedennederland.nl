import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { geocodeKey, geocodePoints, geolocationUrl, MAX_FAILURES_IN_A_ROW, parseLocation, readGeocodeCache } from '../src/geocode.js';
import { createRegistries, loadRegistries, PLACE_MAX_DISTANCE_M } from '../src/registries.js';
import { memoryLog, routedFetch } from './helpers.js';

const noSleep = async () => {};
/** A real answer of the Geolocation API (2026-12-08), cut to what is read. */
const RONSEWEG = {
  LocationResult: [
    {
      Municipality: 'Oudenaarde',
      Zipcode: '9700',
      Thoroughfarename: 'Ronseweg',
      Housenumber: '56',
      FormattedAddress: 'Ronseweg 56, 9700 Oudenaarde',
      Location: { Lat_WGS84: 50.82943372001809, Lon_WGS84: 3.6043966809062367 },
    },
  ],
};
const POINT = { lon: 3.60386, lat: 50.82961 };

function tempCache() {
  return join(mkdtempSync(join(tmpdir(), 'be-geocode-')), 'geocode.json');
}

test('geocodeKey rounds to four decimals and geolocationUrl asks latitude first', () => {
  assert.equal(geocodeKey(3.603864, 50.829618), '3.6039,50.8296');
  assert.equal(geolocationUrl(3.603864, 50.829618), 'https://geo.api.vlaanderen.be/geolocation/v4/Location?latlon=50.82962,3.60386');
});

test('parseLocation reads street, postcode and municipality of the nearest address', () => {
  assert.deepEqual(parseLocation(RONSEWEG, POINT), { s: 'Ronseweg', z: '9700', m: 'Oudenaarde' });
});

test('parseLocation gives nothing for an address far from the point or an empty answer', () => {
  assert.deepEqual(parseLocation(RONSEWEG, { lon: 3.61, lat: 50.84 }), {});
  assert.deepEqual(parseLocation({ LocationResult: [] }, POINT), {});
  assert.deepEqual(parseLocation(null, POINT), {});
});

test('geocodePoints asks each new point once, remembers the answer and asks nothing the next time', async () => {
  const cachePath = tempCache();
  const { fetchImpl, calls } = routedFetch([['geolocation/v4/Location', RONSEWEG]]);

  const first = await geocodePoints([POINT, POINT], { cachePath, fetchImpl, sleep: noSleep });
  const second = await geocodePoints([POINT], { cachePath, fetchImpl, sleep: noSleep });

  assert.deepEqual(first.stats, { points: 1, cached: 0, asked: 1, failed: 0, waiting: 0 });
  assert.deepEqual(first.lookup(POINT.lon, POINT.lat), { s: 'Ronseweg', z: '9700', m: 'Oudenaarde' });
  assert.deepEqual(second.stats, { points: 1, cached: 1, asked: 0, failed: 0, waiting: 0 });
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].includes('@'), 'only a coordinate is sent');
});

test('geocodePoints asks at most the given number of new points, in the order given', async () => {
  const cachePath = tempCache();
  const { fetchImpl, calls } = routedFetch([['geolocation/v4/Location', { LocationResult: [] }]]);
  const points = [1, 2, 3, 4, 5].map((n) => ({ lon: 4 + n / 100, lat: 51 }));

  const { stats, lookup } = await geocodePoints(points, { cachePath, max: 2, fetchImpl, sleep: noSleep });

  assert.deepEqual(stats, { points: 5, cached: 0, asked: 2, failed: 0, waiting: 3 });
  assert.deepEqual(calls.map((url) => url.split('latlon=')[1]).sort(), ['51.00000,4.01000', '51.00000,4.02000']);
  assert.deepEqual(lookup(4.01, 51), {}, 'asked, no address: remembered as empty');
  assert.equal(lookup(4.05, 51), undefined);
});

test('geocodePoints only reads the cache when lookups are switched off', async () => {
  const cachePath = tempCache();
  writeFileSync(cachePath, JSON.stringify({ version: 1, entries: { '3.6039,50.8296': { s: 'Ronseweg', z: '9700' } } }));
  const { fetchImpl, calls } = routedFetch([]);

  const { stats, lookup } = await geocodePoints([POINT, { lon: 4, lat: 51 }], { cachePath, enabled: false, fetchImpl });

  assert.equal(calls.length, 0);
  assert.deepEqual(stats, { points: 2, cached: 1, asked: 0, failed: 0, waiting: 1 });
  assert.equal(lookup(POINT.lon, POINT.lat)?.s, 'Ronseweg');
});

test('geocodePoints does not remember a failed lookup and stops asking when the service is down', async () => {
  const cachePath = tempCache();
  const { fetchImpl, calls } = routedFetch([['geolocation/v4/Location', () => new Response('down', { status: 503 })]]);
  const log = memoryLog();
  const points = Array.from({ length: 40 }, (_, n) => ({ lon: 4 + n / 100, lat: 51 }));

  const { stats, lookup } = await geocodePoints(points, { cachePath, fetchImpl, sleep: noSleep, log });

  assert.ok(stats.failed >= MAX_FAILURES_IN_A_ROW && stats.failed < 40, String(stats.failed));
  assert.ok(calls.length < 40 * 2);
  assert.equal(lookup(4, 51), undefined);
  assert.equal(readGeocodeCache(cachePath).size, 0);
  assert.ok(log.lines.some((line) => line.message === 'geocoding stopped for this run'));
});

test('geocodePoints with prune forgets points that are no longer asked for, and writes sorted keys', async () => {
  const cachePath = tempCache();
  writeFileSync(cachePath, JSON.stringify({ version: 1, entries: { '9.0000,9.0000': { s: 'Weg' }, '3.6039,50.8296': { s: 'Ronseweg' } } }));
  const { fetchImpl } = routedFetch([['geolocation/v4/Location', { LocationResult: [] }]]);

  await geocodePoints([{ lon: 3.5, lat: 50.8 }, POINT], { cachePath, prune: true, fetchImpl, sleep: noSleep });

  assert.equal(readFileSync(cachePath, 'utf8'), '{"version":1,"entries":{"3.5000,50.8000":{},"3.6039,50.8296":{"s":"Ronseweg"}}}');
});

test('readGeocodeCache starts empty on a broken file or another version', () => {
  const cachePath = tempCache();
  const log = memoryLog();
  writeFileSync(cachePath, '{broken');

  assert.equal(readGeocodeCache(cachePath, log).size, 0);
  assert.equal(log.lines.length, 1);
  writeFileSync(cachePath, JSON.stringify({ version: 0, entries: { a: {} } }));
  assert.equal(readGeocodeCache(cachePath).size, 0);
});

test('the committed registries find the municipality of a point and nothing at sea', () => {
  const registries = loadRegistries();

  const oudenaarde = registries.gemeenteOf(3.60386, 50.82961);

  assert.equal(registries.gemeenten.length, 285);
  assert.equal(oudenaarde?.naam, 'Oudenaarde');
  assert.equal(oudenaarde?.provCode, 'BE-VOV');
  assert.equal(registries.gemeenteOf(2.9, 51.5), undefined);
  assert.equal(registries.gemeenteOf(4.3517, 50.8466), undefined, 'Brussels is not in Flanders');
  assert.ok(registries.wegen.some((road) => road.road === 'E40'));
});

test('placeOf gives the place of a postcode with one place, and the village core for a shared postcode', () => {
  const gemeente = { code: '1', naam: 'Stad', slug: 'stad', prov: 'Antwerpen', provCode: 'BE-VAN', lon: 4, lat: 51 };
  const place = (/** @type {string} */ naam, /** @type {object} */ extra) => ({ code: '2000', naam, slug: naam.toLowerCase(), gemeente: 'Stad', gemeenteCode: '1', prov: 'Antwerpen', provCode: 'BE-VAN', lon: 4, lat: 51, ...extra });
  const registries = createRegistries({
    plaatsen: {
      gemeenten: [gemeente],
      woonplaatsen: [place('Stad', { approx: true }), place('Dorp', { lon: 4.03, lat: 51 }), place('Gehucht', { lon: 4.06, lat: 51, codes: ['2000', '2001'] }), place('Alleen', { code: '2500' })],
    },
    geo: { gemeenten: [] },
  });
  const nearDorp = 4.03 + (PLACE_MAX_DISTANCE_M / 2 / 111_320) * 1.5;

  assert.equal(registries.placeOf('2500', 5, 52)?.naam, 'Alleen');
  assert.equal(registries.placeOf('2000', nearDorp, 51)?.naam, 'Dorp');
  assert.equal(registries.placeOf('2000', 4.0, 51), undefined, 'the town itself has no coordinate of its own');
  assert.equal(registries.placeOf('2001', 4.06, 51)?.naam, 'Gehucht');
  assert.equal(registries.placeOf('9999', 4, 51), undefined);
  assert.equal(registries.placeOf(undefined, 4, 51), undefined);
  assert.deepEqual(registries.wegen, []);
});
