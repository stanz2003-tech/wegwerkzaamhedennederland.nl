import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadGipod, readSnapshot, SNAPSHOT_FILE, STALE_FALLBACK_MS } from '../src/gipod/source.js';
import { loadRegistries } from '../src/registries.js';
import { GIPOD_FIXTURE, gipodBundle, memoryLog, NOW_MS, routedFetch } from './helpers.js';

const registries = loadRegistries();
const noSleep = async () => {};
const MINUTE_MS = 60_000;
const GEO_ANSWER = { LocationResult: [] };

/** @param {Partial<import('../src/pipeline.js').SourceContext>} [extra] */
function context(extra = {}) {
  return {
    nowMs: NOW_MS,
    fetchImpl: routedFetch([]).fetchImpl,
    cacheDir: mkdtempSync(join(tmpdir(), 'be-gipod-')),
    fromFile: {},
    log: memoryLog(),
    registries,
    gemeenteOf: registries.gemeenteOf,
    ...extra,
  };
}

/** The live service, answering every layer from the fixture. */
function liveService() {
  const bundle = gipodBundle();
  const layer = (/** @type {string} */ url) => new URL(url).searchParams.get('typeNames');
  return routedFetch([
    ['GIPOD/wfs', (/** @type {string} */ url) => ({ features: layer(url) === 'GIPOD:HINDER' ? bundle.hinder : layer(url) === 'GIPOD:OMLEIDING' ? bundle.omleiding : bundle.inname })],
    ['geolocation/v4/Location', GEO_ANSWER],
  ]);
}

test('loadGipod from a local bundle publishes the relevant hindrances, sorted by id, without touching the network', async () => {
  const ctx = context({ fromFile: { gipod: GIPOD_FIXTURE } });

  const { items, meta } = await loadGipod(ctx, { geocode: false });

  assert.equal(items.length, 14);
  assert.deepEqual(items.map((/** @type {any} */ item) => item.id), [...items.map((/** @type {any} */ item) => item.id)].sort());
  assert.equal(meta.ok, true);
  assert.equal(meta.situations, 16);
  assert.equal(meta.rows, 18);
  assert.equal(meta.items, 14);
  assert.deepEqual(meta.skipped, { placeholder: 1, irrelevant: 1 });
  assert.deepEqual(meta.placeholders, { kept: 1, dropped: 1 });
  assert.deepEqual(meta.unknownTypes, {});
  assert.equal(meta.reused, false);
  assert.equal(existsSync(join(ctx.cacheDir, SNAPSHOT_FILE)), false, 'a run from a file leaves no snapshot');
});

test('loadGipod fetches the three layers with a time window, asks for streets within the budget and keeps a snapshot', async () => {
  const service = liveService();
  const ctx = context({ fetchImpl: service.fetchImpl });

  const { items, meta } = await loadGipod(ctx, { geocodeMax: 5, sleep: noSleep });

  const wfsCalls = service.calls.filter((url) => url.includes('GIPOD/wfs')).map((url) => new URL(url).searchParams);
  assert.deepEqual(wfsCalls.map((params) => params.get('typeNames')), ['GIPOD:HINDER', 'GIPOD:OMLEIDING', 'GIPOD:INNAME']);
  assert.match(wfsCalls[0].get('CQL_FILTER') ?? '', /^HindranceEnd >= '2026-12-07T19:30:00Z'/);
  assert.equal(wfsCalls[2].get('propertyName'), 'GipodId,Description');
  assert.equal(service.calls.filter((url) => url.includes('geolocation')).length, 5);
  assert.deepEqual(meta.geocode, { points: 14, cached: 0, asked: 5, failed: 0, waiting: 9 });
  assert.equal(meta.pages, 3);
  assert.equal(meta.publicationTime, '2026-12-07T20:30:00Z');
  const snapshot = readSnapshot(join(ctx.cacheDir, SNAPSHOT_FILE));
  assert.equal(snapshot?.fetchedAt, NOW_MS);
  assert.deepEqual(snapshot?.items, JSON.parse(JSON.stringify(items)));
  assert.ok(!readFileSync(join(ctx.cacheDir, SNAPSHOT_FILE), 'utf8').includes('voorbeeld.be'), 'no contact details in the snapshot');
});

test('loadGipod replays the last fetch within the maximum age: same items, no request, reused = true', async () => {
  const service = liveService();
  const ctx = context({ fetchImpl: service.fetchImpl });
  const first = await loadGipod(ctx, { geocode: false, sleep: noSleep });
  const callsAfterFetch = service.calls.length;

  const replay = await loadGipod({ ...ctx, nowMs: NOW_MS + 29 * MINUTE_MS }, { geocode: false, maxAgeMin: 30, sleep: noSleep });

  assert.equal(service.calls.length, callsAfterFetch);
  assert.equal(replay.meta.reused, true);
  assert.equal(JSON.stringify(replay.items), JSON.stringify(first.items), 'byte-identical items, state as of the fetch');
  assert.equal(replay.meta.publicationTime, '2026-12-07T20:30:00Z', 'the age of the data, not of the run');
});

test('loadGipod fetches again when the snapshot is too old or the maximum age is 0', async () => {
  const service = liveService();
  const ctx = context({ fetchImpl: service.fetchImpl });
  await loadGipod(ctx, { geocode: false, sleep: noSleep });
  const perFetch = service.calls.length;

  const older = await loadGipod({ ...ctx, nowMs: NOW_MS + 30 * MINUTE_MS }, { geocode: false, maxAgeMin: 30, sleep: noSleep });
  const forced = await loadGipod({ ...ctx, nowMs: NOW_MS + 31 * MINUTE_MS }, { geocode: false, maxAgeMin: 0, sleep: noSleep });

  assert.equal(older.meta.reused, false);
  assert.equal(forced.meta.reused, false);
  assert.equal(service.calls.length, perFetch * 3);
});

test('loadGipod falls back on the last fetch when GIPOD does not answer, and says so', async () => {
  const service = liveService();
  const ctx = context({ fetchImpl: service.fetchImpl });
  const first = await loadGipod(ctx, { geocode: false, sleep: noSleep });
  const down = routedFetch([['GIPOD/wfs', () => new Response('down', { status: 503 })]]);
  const log = memoryLog();

  const fallback = await loadGipod({ ...ctx, log, fetchImpl: down.fetchImpl, nowMs: NOW_MS + 45 * MINUTE_MS }, { geocode: false, sleep: noSleep });

  assert.equal(fallback.meta.reused, true);
  assert.equal(fallback.meta.stale, true);
  assert.match(fallback.meta.error, /HTTP 503/);
  assert.equal(JSON.stringify(fallback.items), JSON.stringify(first.items));
  assert.ok(log.lines.some((line) => line.level === 'warn' && line.message.startsWith('gipod failed')));
  await assert.rejects(
    loadGipod({ ...ctx, fetchImpl: down.fetchImpl, nowMs: NOW_MS + STALE_FALLBACK_MS + MINUTE_MS }, { geocode: false, sleep: noSleep }),
    /HTTP 503/,
    'after six hours the old copy no longer stands in',
  );
});

test('loadGipod fails without a snapshot when GIPOD does not answer, and ignores a broken snapshot', async () => {
  const down = routedFetch([['GIPOD/wfs', () => new Response('down', { status: 503 })]]);
  const ctx = context({ fetchImpl: down.fetchImpl });

  await assert.rejects(loadGipod(ctx, { geocode: false, sleep: noSleep }), /HTTP 503/);
  writeFileSync(join(ctx.cacheDir, 'broken.json'), '{');
  assert.equal(readSnapshot(join(ctx.cacheDir, 'broken.json')), undefined);
  assert.equal(readSnapshot(join(ctx.cacheDir, 'missing.json')), undefined);
  await assert.rejects(loadGipod(context({ fromFile: { gipod: join(ctx.cacheDir, 'broken.json') } }), {}), /JSON|Unexpected|Expected/);
});

test('loadGipod names the place of the postcode only when it lies in the municipality of the item', async () => {
  const answer = (/** @type {string} */ url) => {
    const [lat, lon] = (new URL(url).searchParams.get('latlon') ?? '').split(',').map(Number);
    // Boechout (2530, one place) for its own item, and the same postcode for an item in Oostende.
    const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 0.01;
    const known = near(lon, 4.48) && near(lat, 51.16) ? 'Molenlei' : near(lon, 2.92) && near(lat, 51.2) ? 'Kruidenstraat' : undefined;
    return { LocationResult: known ? [{ Municipality: 'x', Zipcode: '2530', Thoroughfarename: known, Location: { Lat_WGS84: lat, Lon_WGS84: lon } }] : [] };
  };
  const bundle = gipodBundle();
  const service = routedFetch([
    ['GIPOD/wfs', (/** @type {string} */ url) => ({ features: url.includes('HINDER') ? bundle.hinder : [] })],
    ['geolocation/v4/Location', answer],
  ]);

  const { items } = await loadGipod(context({ fetchImpl: service.fetchImpl }), { sleep: noSleep });

  const boechout = /** @type {any} */ (items.find((/** @type {any} */ item) => item.id === 'GIPOD_21026153'));
  const oostende = /** @type {any} */ (items.find((/** @type {any} */ item) => item.id === 'GIPOD_21008579'));
  assert.equal(boechout.props.title, 'Molenlei, Boechout');
  assert.equal(boechout.props.woonplaats, 'Boechout');
  assert.equal(boechout.detail.street, 'Molenlei');
  assert.equal(oostende.props.woonplaats, undefined);
  assert.equal(oostende.props.title, 'Kruidenstraat, Oostende');
});
