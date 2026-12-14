import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { NH_URL } from '../src/nh.js';
import { runPipeline } from '../src/pipeline.js';
import { loadState } from '../src/state.js';
import { TFL_URL } from '../src/tfl.js';

const NH_SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/nh-closures.json', import.meta.url), 'utf8'));
const TFL_SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/tfl-disruptions.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-08T12:00:00Z');
const RECEIVER = { url: 'https://receiver.example.workers.dev', token: 'test-token-not-a-secret' };
const MINUTE = 60_000;
/** The test receiver sends one permit for the map; the real floor (thousands) is for England as a whole. */
const FLOORS = { streetManager: 1 };

const dirs = /** @type {string[]} */ ([]);
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'roadworks-run-'));
  dirs.push(dir);
  return dir;
}

/**
 * A Street Manager permit in compact form, in Ashford (Kent).
 * @param {string} ref @param {number} er @param {Record<string, unknown>} [over]
 */
function permit(ref, er, over = {}) {
  return { ref, er, et: '2026-12-08T09:58:00.000Z', ev: 'WORK_START', ws: 'in_progress', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'Kent County Council', hac: null, po: 'SOUTHERN WATER', sn: 'BANK STREET', an: null, tn: 'ASHFORD', usrn: '22300123', geo: 'POINT(601200 142700)', wc: 'standard', at: 'Utility repair and maintenance works', s: '2026-12-07T00:00:00.000Z', e: '2026-12-11T00:00:00.000Z', st: null, en: null, as: '2026-12-08T09:58:00.000Z', ae: null, ttro: 'Yes', ts: 'No', wlt: 'Carriageway', cf: null, rc: '4', ...over };
}

/**
 * A fake internet: the receiver, National Highways and TfL, each of which can be switched off.
 * @param {{ records?: unknown[], down?: string[], gap?: boolean, nhFeatures?: unknown[] }} [options]
 */
function internet({ records = [permit('KC001', 5), permit('KC002', 6, { tm: 'some_carriageway_incursion', sn: 'HIGH STREET' })], down = [], gap = false, nhFeatures = NH_SAMPLE.features } = {}) {
  /** @type {string[]} */
  const asked = [];
  /** @param {string | URL} input */
  const fetchImpl = async (input) => {
    const url = String(input);
    asked.push(url);
    const answer = (/** @type {string} */ name, /** @type {unknown} */ body) => (down.includes(name) ? new Response('down', { status: 503 }) : new Response(JSON.stringify(body), { status: 200 }));
    if (url.startsWith(RECEIVER.url)) return answer('receiver', url.includes('after=') ? { records: [], next: null, more: false, gap } : { records, next: '20261208:2', more: false });
    if (url.startsWith(NH_URL)) return answer('nh', { type: 'FeatureCollection', features: nhFeatures });
    if (url.startsWith(TFL_URL)) return answer('tfl', TFL_SAMPLE);
    return new Response('unknown host', { status: 404 });
  };
  return { fetchImpl, asked };
}

/** @param {string} dir @param {string} rel */
function read(dir, rel) {
  return JSON.parse(readFileSync(join(dir, rel), 'utf8'));
}

/** @param {{ fetchImpl: typeof fetch }} net @param {Partial<Parameters<typeof runPipeline>[0]>} [over] */
function run(net, over = {}) {
  return runPipeline({ outDir: tempDir(), stateDir: tempDir(), nowMs: NOW, receiver: RECEIVER, fetchImpl: net.fetchImpl, floors: FLOORS, ...over });
}

test('a full run: three sources in, every file out, the state and the cursor kept', async () => {
  const net = internet();
  const outDir = tempDir();
  const stateDir = tempDir();
  writeFileSync(join(stateDir, 'permits.ndjson'), `${JSON.stringify(permit('KC000', 3, { ws: 'planned', as: null, ev: 'PERMIT_GRANTED', s: '2026-12-10T00:00:00.000Z', e: '2026-12-12T00:00:00.000Z' }))}\n`);

  const result = await runPipeline({ outDir, stateDir, nowMs: NOW, receiver: RECEIVER, fetchImpl: net.fetchImpl, floors: FLOORS, stateFile: 'permits.ndjson' });

  assert.equal(result.exitCode, 0, result.summary);
  assert.match(result.summary, /^ok /);
  const meta = read(outDir, 'meta.json');
  assert.equal(meta.generated, '2026-12-08T12:00:00Z');
  // situations: the open permits in the state; items: what of them is on the map.
  assert.deepEqual(
    { ok: meta.sources.streetManager.ok, messages: meta.sources.streetManager.messages, situations: meta.sources.streetManager.situations, items: meta.sources.streetManager.items },
    { ok: true, messages: 2, situations: 3, items: 2 },
  );
  assert.deepEqual([meta.sources.nationalHighways.ok, meta.sources.nationalHighways.situations, meta.sources.nationalHighways.reused], [true, NH_SAMPLE.features.length, false]);
  assert.deepEqual([meta.sources.tfl.ok, meta.sources.tfl.situations], [true, TFL_SAMPLE.length]);
  assert.deepEqual(meta.horizon, { days: 30, until: '2027-01-07T12:00:00Z' });
  assert.deepEqual(meta.minor, { at: '2026-12-08T12:00:00Z', due: true });
  assert.deepEqual(meta.entities, { at: '2026-12-08T12:00:00Z', due: true });
  assert.ok(meta.runMs > 0 && meta.peakRssMb > 0, 'run time and memory are in the published meta');

  const actueel = read(outDir, 'werk-actueel.geojson').features.map((/** @type {{ id: string }} */ f) => f.id);
  const gepland = read(outDir, 'werk-gepland.geojson').features.map((/** @type {{ id: string }} */ f) => f.id);
  const live = read(outDir, 'live.geojson').features.map((/** @type {{ id: string }} */ f) => f.id);
  assert.ok(actueel.includes('SM-KC001'));
  assert.ok(gepland.includes('SM-KC000'));
  assert.ok(actueel.some((id) => id.startsWith('TIMS-')));
  assert.ok([...actueel, ...gepland].some((id) => id.startsWith('NH-')));
  assert.ok(live.includes('TIMS-239354'));
  assert.deepEqual([...actueel].sort(), actueel);
  assert.equal(meta.counts.incident, live.length);
  assert.equal(meta.upcoming.werk + meta.upcoming.afsluiting + meta.upcoming.evenement, gepland.length);

  // The tier-2 permit is in the minor works of its area, not on the map.
  assert.equal([...actueel, ...gepland].includes('SM-KC002'), false);
  assert.deepEqual(read(outDir, 'minor/kent.json').rows.map((/** @type {unknown[]} */ row) => row[0]), ['High Street']);
  assert.equal(read(outDir, 'gemeenten/kent.json').items.some((/** @type {{ f: { id: string } }} */ e) => e.f.id === 'SM-KC001'), true);

  const state = await loadState(join(stateDir, 'permits.ndjson'));
  assert.deepEqual([...state.keys()].sort(), ['KC000', 'KC001', 'KC002']);
  assert.deepEqual(read(stateDir, 'cursor.json'), { after: '20261208:2' });
  assert.equal(read(stateDir, 'nh.json').fetched, '2026-12-08T12:00:00Z');
  assert.equal(read(stateDir, 'meta.json').generated, meta.generated);
});

test('the next run asks from the cursor, reuses a fresh National Highways download and leaves the minor works', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const net = internet();
  const outDir = tempDir();

  const result = await run(net, { stateDir, outDir, nowMs: NOW + 20 * MINUTE });

  assert.equal(result.exitCode, 0, result.summary);
  assert.ok(net.asked.some((url) => url.startsWith(`${RECEIVER.url}/export?after=20261208%3A2`)));
  assert.equal(net.asked.some((url) => url.startsWith(NH_URL)), false);
  const meta = read(outDir, 'meta.json');
  assert.deepEqual([meta.sources.nationalHighways.ok, meta.sources.nationalHighways.reused], [true, true]);
  assert.deepEqual(meta.minor, { at: '2026-12-08T12:00:00Z', due: false });
  assert.deepEqual(meta.entities, { at: '2026-12-08T12:00:00Z', due: false });
  assert.equal(meta.sources.streetManager.messages, 0);
  assert.equal('gap' in meta.sources.streetManager, false);
  // Still the same permits on the map.
  assert.ok(read(outDir, 'werk-actueel.geojson').features.some((/** @type {{ id: string }} */ f) => f.id === 'SM-KC001'));
});

test('a run more than a week after the last: the receiver had dropped messages, and meta.json says so', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  /** @type {string[]} */
  const warnings = [];
  const log = { info: () => {}, warn: (/** @type {string} */ message) => warnings.push(message) };
  const outDir = tempDir();

  const result = await run(internet({ gap: true }), { stateDir, outDir, nowMs: NOW + 8 * 24 * 60 * MINUTE, log });

  assert.equal(result.exitCode, 0, result.summary);
  assert.equal(read(outDir, 'meta.json').sources.streetManager.gap, true);
  assert.ok(warnings.some((message) => message.includes('replay the monthly archive')));
});

test('an hour later the road and area files are due again, the minor works not yet', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const early = tempDir();
  await run(internet(), { stateDir, outDir: early, nowMs: NOW + 40 * MINUTE });
  const outDir = tempDir();

  await run(internet(), { stateDir, outDir, nowMs: NOW + 60 * MINUTE });

  assert.deepEqual(read(early, 'meta.json').entities, { at: '2026-12-08T12:00:00Z', due: false });
  const meta = read(outDir, 'meta.json');
  assert.deepEqual(meta.entities, { at: '2026-12-08T13:00:00Z', due: true });
  assert.deepEqual(meta.minor, { at: '2026-12-08T12:00:00Z', due: false });
});

test('six hours later the minor works are due again, and National Highways is fetched anew', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const net = internet();
  const outDir = tempDir();

  await run(net, { stateDir, outDir, nowMs: NOW + 6 * 60 * MINUTE });

  assert.deepEqual(read(outDir, 'meta.json').minor, { at: '2026-12-08T18:00:00Z', due: true });
  assert.ok(net.asked.some((url) => url.startsWith(NH_URL)));
});

test('a source that is down: the others are published, the last good download stands in for a while', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });

  const outDir = tempDir();
  const result = await run(internet({ down: ['receiver', 'nh', 'tfl'] }), { stateDir, outDir, nowMs: NOW + 90 * MINUTE });

  assert.equal(result.exitCode, 0, result.summary);
  const meta = read(outDir, 'meta.json');
  assert.deepEqual([meta.sources.streetManager.ok, meta.sources.streetManager.error], [false, 'receiver answered 503']);
  // Permits come from the state, which does not depend on the receiver being up.
  assert.ok(read(outDir, 'werk-actueel.geojson').features.some((/** @type {{ id: string }} */ f) => f.id === 'SM-KC001'));
  assert.deepEqual([meta.sources.nationalHighways.ok, meta.sources.nationalHighways.reused, meta.sources.nationalHighways.error], [false, true, 'National Highways feed answered 503']);
  assert.ok(read(outDir, 'werk-gepland.geojson').features.some((/** @type {{ id: string }} */ f) => f.id.startsWith('NH-')));
  // TfL is live: a download older than an hour is not shown.
  assert.deepEqual([meta.sources.tfl.ok, meta.sources.tfl.reused, meta.sources.tfl.situations], [false, false, 0]);
  assert.equal(read(outDir, 'live.geojson').features.length, 0);
  // The cursor did not move.
  assert.deepEqual(read(stateDir, 'cursor.json'), { after: '20261208:2' });
});

test('TfL down for less than an hour: the last list stands in', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const outDir = tempDir();

  await run(internet({ down: ['tfl'] }), { stateDir, outDir, nowMs: NOW + 40 * MINUTE });

  const meta = read(outDir, 'meta.json');
  assert.deepEqual([meta.sources.tfl.ok, meta.sources.tfl.reused, meta.sources.tfl.situations], [false, true, TFL_SAMPLE.length]);
  assert.ok(read(outDir, 'live.geojson').features.length > 0);
});

test('National Highways down for more than 36 hours: no closures of theirs rather than old ones', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const outDir = tempDir();

  await run(internet({ down: ['nh'] }), { stateDir, outDir, nowMs: NOW + 37 * 60 * MINUTE });

  const meta = read(outDir, 'meta.json');
  assert.deepEqual([meta.sources.nationalHighways.ok, meta.sources.nationalHighways.reused, meta.sources.nationalHighways.situations], [false, false, 0]);
});

// Review 14 Dec 2026: a receiver that stopped answering (wrong token, Worker gone) left every
// run green while the map froze. meta.json now says since when it fails, so the workflow can
// turn red after a while (bin/health.js).
test('the receiver failing: meta.json keeps since when, and forgets it once the receiver answers', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });

  const first = tempDir();
  await run(internet({ down: ['receiver'] }), { stateDir, outDir: first, nowMs: NOW + 20 * MINUTE });
  assert.equal(read(first, 'meta.json').sources.streetManager.failingSince, '2026-12-08T12:20:00Z');

  const second = tempDir();
  await run(internet({ down: ['receiver'] }), { stateDir, outDir: second, nowMs: NOW + 40 * MINUTE });
  assert.equal(read(second, 'meta.json').sources.streetManager.failingSince, '2026-12-08T12:20:00Z');

  const third = tempDir();
  await run(internet(), { stateDir, outDir: third, nowMs: NOW + 60 * MINUTE });
  assert.equal(read(third, 'meta.json').sources.streetManager.ok, true);
  assert.equal('failingSince' in read(third, 'meta.json').sources.streetManager, false);
});

// Review 14 Dec 2026: ArcGIS can answer 200 with no features while it restarts. That was kept as
// the good list for an hour, and every motorway closure left the site.
test('an empty or far too short National Highways answer does not replace the last good list', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const full = NH_SAMPLE.features.length;

  const empty = tempDir();
  await run(internet({ nhFeatures: [] }), { stateDir, outDir: empty, nowMs: NOW + 90 * MINUTE });
  const meta = read(empty, 'meta.json');
  assert.deepEqual([meta.sources.nationalHighways.ok, meta.sources.nationalHighways.reused, meta.sources.nationalHighways.situations], [false, true, full]);
  assert.match(meta.sources.nationalHighways.error, /no closures/);
  assert.ok(read(empty, 'werk-gepland.geojson').features.some((/** @type {{ id: string }} */ f) => f.id.startsWith('NH-')));

  const short = tempDir();
  await run(internet({ nhFeatures: NH_SAMPLE.features.slice(0, 1) }), { stateDir, outDir: short, nowMs: NOW + 180 * MINUTE });
  assert.deepEqual([read(short, 'meta.json').sources.nationalHighways.ok, read(short, 'meta.json').sources.nationalHighways.situations], [false, full]);
  assert.match(read(short, 'meta.json').sources.nationalHighways.error, /1 closures where the last good list had/);
});

test('a short National Highways list is believed once the last good one is too old to stand in', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const outDir = tempDir();

  await run(internet({ nhFeatures: NH_SAMPLE.features.slice(0, 1) }), { stateDir, outDir, nowMs: NOW + 37 * 60 * MINUTE });

  const meta = read(outDir, 'meta.json');
  assert.deepEqual([meta.sources.nationalHighways.ok, meta.sources.nationalHighways.situations], [true, 1]);
});

// Review 14 Dec 2026: the floor of 5,000 against ~28,000 items let a mostly lost state publish.
test('Street Manager items far below the run before: nothing is published, unless that is accepted', async () => {
  const many = Array.from({ length: 10 }, (_, i) => permit(`KC1${i}`, 10 + i, { sn: `STREET ${i}` }));
  const stateDir = tempDir();
  await run(internet({ records: many }), { stateDir });
  // The permit file is replaced by one with only three of them, as from a stale or damaged copy.
  const partial = tempDir();
  await run(internet({ records: many.slice(0, 3) }), { stateDir: partial });
  copyFileSync(join(partial, 'permits.ndjson.gz'), join(stateDir, 'permits.ndjson.gz'));

  const outDir = tempDir();
  const result = await run(internet({ records: [] }), { stateDir, outDir, nowMs: NOW + 20 * MINUTE });
  assert.equal(result.exitCode, 2);
  assert.match(result.summary, /^invalid street manager items fell from 10 to 3/);
  assert.equal(existsSync(join(outDir, 'meta.json')), false);

  const accepted = await run(internet({ records: [] }), { stateDir, nowMs: NOW + 20 * MINUTE, acceptDrop: true });
  assert.equal(accepted.exitCode, 0, accepted.summary);
});

test('a drop since a run more than a day ago is not held against the state', async () => {
  const many = Array.from({ length: 10 }, (_, i) => permit(`KC1${i}`, 10 + i, { sn: `STREET ${i}` }));
  const stateDir = tempDir();
  await run(internet({ records: many }), { stateDir });
  const partial = tempDir();
  await run(internet({ records: many.slice(0, 3) }), { stateDir: partial });
  copyFileSync(join(partial, 'permits.ndjson.gz'), join(stateDir, 'permits.ndjson.gz'));

  const result = await run(internet({ records: [] }), { stateDir, nowMs: NOW + 25 * 60 * MINUTE });

  assert.equal(result.exitCode, 0, result.summary);
});

test('without a receiver the state is still published, and the run says so', async () => {
  const stateDir = tempDir();
  await run(internet(), { stateDir });
  const outDir = tempDir();

  const result = await run(internet(), { stateDir, outDir, receiver: undefined, nowMs: NOW + 20 * MINUTE });

  assert.equal(result.exitCode, 0, result.summary);
  const meta = read(outDir, 'meta.json');
  assert.deepEqual([meta.sources.streetManager.ok, meta.sources.streetManager.error, meta.sources.streetManager.situations, meta.sources.streetManager.items], [false, 'no receiver configured', 2, 1]);
});

test('minor works are in a fixed order, unknown types are counted, a damaged download is fetched anew', async () => {
  const stateDir = tempDir();
  const outDir = tempDir();
  writeFileSync(join(stateDir, 'nh.json'), '{ "fetched": "2026-12-08T11:50:00Z", "list": [');
  const records = [
    permit('KC001', 5),
    permit('KC002', 6, { tm: 'some_carriageway_incursion', sn: 'HIGH STREET' }),
    permit('KC003', 7, { tm: 'no_carriageway_incursion', sn: 'ASH ROAD' }),
    permit('KC004', 8, { tm: 'hovercraft_diversion', sn: 'MILL LANE' }),
  ];
  const net = internet({ records });

  const result = await run(net, { stateDir, outDir });

  assert.equal(result.exitCode, 0, result.summary);
  assert.deepEqual(read(outDir, 'minor/kent.json').rows.map((/** @type {unknown[]} */ row) => row[0]), ['Ash Road', 'High Street']);
  const meta = read(outDir, 'meta.json');
  assert.deepEqual(meta.unknownTypes, { hovercraft_diversion: 1 });
  // A type nobody knows is shown, without a verdict.
  const unknown = read(outDir, 'werk-actueel.geojson').features.find((/** @type {{ id: string }} */ f) => f.id === 'SM-KC004');
  assert.equal(unknown.properties.imp, 'onbekend');
  assert.ok(net.asked.some((url) => url.startsWith(NH_URL)));
  assert.equal(meta.sources.nationalHighways.reused, false);
});

test('too few permits: nothing is published and the state and cursor stay as they were', async () => {
  const outDir = tempDir();
  const stateDir = tempDir();

  const result = await run(internet({ records: [permit('KC001', 5)] }), { outDir, stateDir, floors: { streetManager: 1000 } });

  assert.equal(result.exitCode, 2);
  assert.match(result.summary, /^invalid street manager items=1 < 1000/);
  assert.equal(existsSync(join(outDir, 'meta.json')), false);
  assert.equal(existsSync(join(stateDir, 'cursor.json')), false);
  assert.equal(existsSync(join(stateDir, 'permits.ndjson.gz')), false);
});

test('the output folder cannot be written: exit 1', async () => {
  const blocked = join(tempDir(), 'file-not-folder');
  writeFileSync(blocked, 'x');

  const result = await run(internet(), { outDir: blocked });

  assert.equal(result.exitCode, 1);
  assert.match(result.summary, /^error writing outputs/);
});
