import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { main, parseCli } from '../bin/run.js';
import { groupEntities, roadKey } from '../src/entities.js';
import { entityFiles } from '../src/output.js';
import { GIPOD_FLOOR, mergeDescribedWorks, runPipeline } from '../src/pipeline.js';
import { ROAD_SNAPSHOT_DEFAULT_MAX_AGE_MIN, ROAD_SNAPSHOT_MAX_AGE_MIN } from '../src/road-snapshot.js';
import { roadSources } from '../src/road-sources.js';
import { pinnedId, PINNED_SHARD, withPinnedId } from '../src/shard-pin.js';
import { verkeerscentrumSource } from '../src/verkeerscentrum/index.js';
import { FIXTURES, GIPOD_FIXTURE, gipodBundle, memoryLog, NOW, NOW_MS, routedFetch } from './helpers.js';

const VC_FIXTURE = join(FIXTURES, 'vc-datex3.xml');
const FROM_FILE = { gipod: GIPOD_FIXTURE, verkeerscentrum: VC_FIXTURE };
/** Every source of the real run from a saved answer. */
const ALL_FROM_FILE = { ...FROM_FILE, awv: join(FIXTURES, 'awv-innames.json'), 'awv-omleidingen': join(FIXTURES, 'awv-omleidingen.json') };
/** No test may reach the network: whatever is asked answers 404. */
const offline = routedFetch([]);
const DETAIL_SHARDS = 32;
/** The row of the Dutch pipeline (pipeline/src/output.js). Its last two, `both` and `ban`, have no Belgian source: they stay null. */
const INDEX_ROW_LENGTH = 24;
const noSleep = async () => {};

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'be-pipeline-'));
}

/** @param {string} dir @param {string} rel */
function readJson(dir, rel) {
  return JSON.parse(readFileSync(join(dir, rel), 'utf8'));
}

/** The shard function of the site (`web/src/data/detail.ts`), written out again. */
function shardOfId(/** @type {string} */ id) {
  return Number.parseInt(createHash('sha1').update(id).digest('hex').slice(0, 8), 16) % DETAIL_SHARDS;
}

/** @param {string} dir @returns {string[]} relative paths of every file, with forward slashes */
function listFiles(dir, prefix = '') {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? listFiles(dir, `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]));
}

/**
 * GIPOD and the Verkeerscentrum from their fixtures.
 * @param {Partial<import('../src/pipeline.js').RunOptions>} [extra]
 */
async function runFromFixtures(extra = {}) {
  const outDir = tempDir();
  const result = await runPipeline({ outDir, cacheDir: tempDir(), now: NOW, fromFile: FROM_FILE, geocode: false, sources: [verkeerscentrumSource], fetchImpl: offline.fetchImpl, sleep: noSleep, ...extra });
  return { outDir, result };
}

/** A road source with one item, for the orchestrator tests. */
function fakeSource(/** @type {Record<string, any>} */ overrides = {}, name = 'nep') {
  const item = {
    id: 'NEP_1',
    role: 'planning',
    state: 'active',
    cat: 'werk',
    geometry: { type: 'Point', coordinates: [4.4, 51.2] },
    mid: [4.4, 51.2],
    props: { id: 'NEP_1', cat: 'werk', sev: 1, title: 'A12 Antwerpen', road: 'A12', roadType: 'A', start: '2026-12-01T00:00:00Z', src: 'Nep', imp: 'hinder' },
    detail: { id: 'NEP_1', src: 'Nep', upd: '2026-12-01T00:00:00Z' },
    ...overrides,
  };
  return { name, load: async () => ({ items: [item], meta: { url: 'https://example.test', ok: true, situations: 1 } }) };
}

test('a run from the fixtures writes every file of the contract and one summary line', async () => {
  const { outDir, result } = await runFromFixtures();

  assert.equal(result.exitCode, 0, result.summary);
  assert.match(result.summary, /^ok active=16 upcoming=4 live=1 dropped=0 merged=0 unknownTypes=0 gipod=fetched ms=\d+ rssMb=\d+$/);
  const files = listFiles(outDir);
  for (const rel of ['werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson', 'index/all.json', 'bruggen.json', 'meta.json', 'manifest.json']) assert.ok(files.includes(rel), rel);
  for (const code of ['BE-VAN', 'BE-VBR', 'BE-VLI', 'BE-VOV', 'BE-VWV', '_']) assert.ok(files.includes(`index/prov/${code}.json`), code);
  assert.equal(files.filter((rel) => rel.startsWith('detail/')).length, DETAIL_SHARDS);
  assert.ok(files.includes('detail/00.json') && files.includes('detail/31.json'));
  assert.equal(files.filter((rel) => rel.startsWith('gemeenten/')).length, 285, 'a file for every municipality, also without items');
  assert.ok(files.includes('roads/e40.json') && files.includes('roads/r1.json'));
  assert.deepEqual(readJson(outDir, 'bruggen.json'), { generated: '1970-01-01T00:00Z', bridges: [] });
});

test('the three collections split the items by role and state, and every feature carries its id and verdict', async () => {
  const { outDir } = await runFromFixtures();

  const actueel = readJson(outDir, 'werk-actueel.geojson');
  const gepland = readJson(outDir, 'werk-gepland.geojson');
  const live = readJson(outDir, 'live.geojson');

  assert.equal(actueel.type, 'FeatureCollection');
  assert.equal(actueel.features.length, 16);
  assert.deepEqual(gepland.features.map((/** @type {any} */ f) => f.id), ['GIPOD_19110696', 'GIPOD_21028672', 'GIPOD_21049990', 'GIPOD_21070682']);
  assert.equal(live.features.length, 1);
  assert.equal(live.features[0].properties.cat, 'file');
  for (const feature of [...actueel.features, ...gepland.features, ...live.features]) {
    assert.equal(feature.id, feature.properties.id);
    assert.ok(['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'].includes(feature.properties.imp), feature.id);
    assert.ok(['Point', 'LineString', 'MultiLineString'].includes(feature.geometry.type), feature.id);
    assert.ok(feature.properties.title.length > 0 && feature.properties.title.length <= 120, feature.id);
  }
  assert.ok(!JSON.stringify([actueel, gepland, live]).match(/@|voorbeeld\.be|Janssens|Pieters|470123456|0470\/|Contact/), 'no contact details');
});

test('the index has 24 positions per row and its province files add up to it', async () => {
  const { outDir } = await runFromFixtures();

  const all = readJson(outDir, 'index/all.json');
  const perProvince = ['BE-VAN', 'BE-VBR', 'BE-VLI', 'BE-VOV', 'BE-VWV', '_'].map((code) => readJson(outDir, `index/prov/${code}.json`).rows.length);

  assert.equal(all.rows.length, 21);
  for (const row of all.rows) assert.equal(row.length, INDEX_ROW_LENGTH);
  assert.deepEqual(perProvince, [6, 6, 1, 5, 3, 0]);
  const asse = all.rows.find((/** @type {any[]} */ row) => row[0] === 'GIPOD_21032898');
  assert.deepEqual(asse, ['GIPOD_21032898', 'afsluiting', 'roadClosed', 3, 'Asse', null, 'lokaal', 'Asse', null, 'Vlaams-Brabant', '2026-11-26T23:00:00Z', '2026-12-11T22:59:00Z', asse[12], asse[13], 1, null, 1, 'dicht', null, 0, null, null, null, null]);
  const planned = all.rows.find((/** @type {any[]} */ row) => row[0] === 'GIPOD_21070682');
  assert.equal(planned[16], 0, 'not active yet');
  assert.equal(all.generated, '2026-12-07T20:06:00Z', 'the latest update among the rows, not the run time');
  assert.equal(readJson(outDir, 'index/prov/_.json').generated, '1970-01-01T00:00Z');
});

test('every detail is in the shard its id hashes to, and Verkeerscentrum details share one shard', async () => {
  const { outDir } = await runFromFixtures();
  const ids = readJson(outDir, 'index/all.json').rows.map((/** @type {any[]} */ row) => row[0]);
  /** @type {Record<string, any>[]} */
  const shards = Array.from({ length: DETAIL_SHARDS }, (_, i) => readJson(outDir, `detail/${String(i).padStart(2, '0')}.json`));

  for (const id of ids) {
    const detail = shards[shardOfId(id)][id];
    assert.equal(detail?.id, id);
    assert.ok(typeof detail.src === 'string' && typeof detail.upd === 'string', id);
  }
  assert.equal(shards.reduce((sum, shard) => sum + Object.keys(shard).length, 0), ids.length);
  const vcIds = ids.filter((/** @type {string} */ id) => id.startsWith('VC_'));
  assert.equal(vcIds.length, 7);
  assert.deepEqual([...new Set(vcIds.map(shardOfId))], [PINNED_SHARD]);
  assert.deepEqual(Object.keys(shards[PINNED_SHARD]), Object.keys(shards[PINNED_SHARD]).sort());
});

test('entity files hold the feature and the detail of the items of a road or municipality', async () => {
  const { outDir } = await runFromFixtures();

  const antwerpen = readJson(outDir, 'gemeenten/antwerpen.json');
  const r1 = readJson(outDir, 'roads/r1.json');
  const aalst = readJson(outDir, 'gemeenten/aalst.json');

  assert.equal(antwerpen.kind, 'gemeente');
  assert.equal(antwerpen.key, 'Antwerpen');
  assert.deepEqual(antwerpen.items.map((/** @type {any} */ entry) => entry.f.id).sort(), ['GIPOD_20957648', 'GIPOD_21053759', 'VC_EVT22594669-28']);
  assert.equal(antwerpen.items[0].d.id, antwerpen.items[0].f.id);
  assert.equal(r1.kind, 'road');
  assert.equal(r1.items.length, 1);
  assert.deepEqual(aalst, { generated: '1970-01-01T00:00Z', kind: 'gemeente', key: 'Aalst', slug: 'aalst', items: [] });
});

test('meta.json says what ran, what was counted and until when the plan looks ahead', async () => {
  const { outDir, result } = await runFromFixtures();

  const meta = readJson(outDir, 'meta.json');

  assert.equal(meta.generated, '2026-12-07T20:30:00Z');
  assert.equal(meta.version, '4');
  assert.deepEqual(Object.keys(meta.sources), ['gipod', 'verkeerscentrum']);
  assert.equal(meta.sources.gipod.ok, true);
  assert.equal(meta.sources.gipod.reused, false);
  assert.equal(meta.sources.gipod.situations, 16);
  assert.equal(meta.sources.verkeerscentrum.ok, true);
  assert.deepEqual(meta.counts, { werk: 9, afsluiting: 6, file: 1, incident: 0, brug: 0, evenement: 1, overig: 0 });
  assert.deepEqual(meta.upcoming, { werk: 2, afsluiting: 0, file: 0, incident: 0, brug: 0, evenement: 2, overig: 0 });
  assert.equal(meta.dropped, 0);
  assert.deepEqual(meta.unknownTypes, {});
  assert.deepEqual(meta.horizon, { days: 30, until: '2027-01-06T20:30:00Z' });
  assert.ok(Number.isInteger(meta.runMs) && Number.isInteger(meta.peakRssMb));
  assert.deepEqual(result.meta?.counts, meta.counts);
});

test('the manifest lists every file but itself with the sha1 of its bytes, sorted', async () => {
  const { outDir } = await runFromFixtures();

  const manifest = readJson(outDir, 'manifest.json');

  assert.deepEqual(Object.keys(manifest), listFiles(outDir).filter((rel) => rel !== 'manifest.json').sort());
  for (const [rel, hash] of Object.entries(manifest)) {
    assert.equal(hash, createHash('sha1').update(readFileSync(join(outDir, rel))).digest('hex'), rel);
  }
});

test('two runs over the same input give the same bytes, and only meta.json knows the time of the run', async () => {
  const first = await runFromFixtures();
  const second = await runFromFixtures({ now: '2026-12-07T20:31:00Z' });

  const a = readJson(first.outDir, 'manifest.json');
  const b = readJson(second.outDir, 'manifest.json');

  assert.deepEqual(Object.keys(a).filter((rel) => a[rel] !== b[rel]), ['meta.json']);
});

test('a run in which only the road source changed leaves every GIPOD-only file untouched', async () => {
  const cacheDir = tempDir();
  const bundle = gipodBundle();
  const gipod = (/** @type {string} */ url) => ({ features: url.includes('HINDER') ? bundle.hinder : url.includes('OMLEIDING') ? bundle.omleiding : bundle.inname });
  const { fetchImpl, calls } = routedFetch([['GIPOD/wfs', gipod]]);
  const base = { cacheDir, geocode: false, gipodFloor: 1, fetchImpl, sleep: noSleep };
  const first = tempDir();
  const second = tempDir();

  const fetched = await runPipeline({ ...base, outDir: first, now: NOW, sources: [fakeSource()] });
  const replayed = await runPipeline({ ...base, outDir: second, now: '2026-12-07T20:40:00Z', sources: [fakeSource({ detail: { id: 'NEP_1', src: 'Nep', desc: 'Nu met tekst', upd: '2026-12-07T20:39:00Z' } })] });

  assert.match(fetched.summary, /gipod=fetched/);
  assert.match(replayed.summary, /gipod=reused/);
  assert.equal(calls.length, 3, 'GIPOD was asked once');
  assert.equal(readJson(second, 'meta.json').sources.gipod.reused, true);
  const a = readJson(first, 'manifest.json');
  const b = readJson(second, 'manifest.json');
  const changed = Object.keys(a).filter((rel) => a[rel] !== b[rel]);
  assert.deepEqual(changed, [`detail/${String(shardOfId('NEP_1')).padStart(2, '0')}.json`, 'gemeenten/antwerpen.json', 'index/all.json', 'index/prov/BE-VAN.json', 'meta.json', 'roads/a12.json']);
});

test('a road source that throws or answers nonsense is left out, the run goes on', async () => {
  const log = memoryLog();
  const broken = { name: 'kapot', load: async () => Promise.reject(new Error('no route to host')) };
  const nonsense = { name: 'onzin', load: async () => ({ items: [{ id: 5 }, null, 'x'], meta: { url: 'https://example.test', ok: true } }) };

  const { outDir, result } = await runFromFixtures({ sources: [broken, nonsense, fakeSource()], log });

  assert.equal(result.exitCode, 0);
  assert.match(result.summary, /failed=kapot/);
  const meta = readJson(outDir, 'meta.json');
  assert.equal(meta.sources.kapot.ok, false);
  assert.equal(meta.sources.kapot.error, 'no route to host');
  assert.equal(meta.dropped, 3, 'three things that are not items');
  assert.ok(log.lines.some((line) => line.message === 'source failed'));
  assert.equal(readJson(outDir, 'roads/a12.json').items.length, 1);
});

// Code review 2026-12-09: one AWV timeout took ~900 items off the site for ten minutes, and
// every road and municipality file changed twice for it (R2 writes).
test('a road source that fails gets its last good items back for a while, without the ones that ended since', async () => {
  const cacheDir = tempDir();
  const ending = { id: 'NEP_2', role: 'planning', state: 'active', cat: 'werk', geometry: { type: 'Point', coordinates: [4.41, 51.2] }, mid: [4.41, 51.2], props: { id: 'NEP_2', cat: 'werk', sev: 1, title: 'A12 Antwerpen kort', road: 'A12', roadType: 'A', start: '2026-12-01T00:00:00Z', end: '2026-12-07T20:40:00Z', src: 'Nep', imp: 'hinder' }, detail: { id: 'NEP_2', src: 'Nep', upd: '2026-12-01T00:00:00Z' } };
  const good = fakeSource();
  const twoItems = { name: 'nep', load: async () => { const r = await good.load(); return { ...r, items: [...r.items, ending] }; } };
  const down = { name: 'nep', load: async () => ({ items: [], meta: { url: 'https://example.test', ok: false, situations: 0, error: 'HTTP 503' } }) };
  const later = (/** @type {number} */ minutes) => new Date(NOW_MS + minutes * 60_000).toISOString();

  const first = await runFromFixtures({ cacheDir, sources: [twoItems] });
  const soon = await runFromFixtures({ cacheDir, now: later(20), sources: [down] });
  const tooLate = await runFromFixtures({ cacheDir, now: later(ROAD_SNAPSHOT_DEFAULT_MAX_AGE_MIN + 1), sources: [down] });

  assert.equal(readJson(first.outDir, 'werk-actueel.geojson').features.some((/** @type {any} */ f) => f.id === 'NEP_2'), true);
  assert.equal(ROAD_SNAPSHOT_MAX_AGE_MIN.verkeerscentrum < ROAD_SNAPSHOT_MAX_AGE_MIN.awv, true, 'live queues age faster than planned works');
  assert.equal(soon.result.exitCode, 0);
  const ids = readJson(soon.outDir, 'werk-actueel.geojson').features.map((/** @type {any} */ f) => f.id);
  assert.equal(ids.includes('NEP_1'), true, 'the last good item stands in');
  assert.equal(ids.includes('NEP_2'), false, 'an item that ended since is not replayed');
  const meta = readJson(soon.outDir, 'meta.json').sources.nep;
  assert.equal(meta.ok, false);
  assert.equal(meta.stale, true);
  assert.equal(meta.error, 'HTTP 503');
  assert.equal(readJson(tooLate.outDir, 'werk-actueel.geojson').features.some((/** @type {any} */ f) => f.id === 'NEP_1'), false, 'too old: left out');
});

test('an item of a road source gets its municipality from its centre, and a double id is published once', async () => {
  const twin = fakeSource({}, 'tweeling');

  const { outDir } = await runFromFixtures({ sources: [fakeSource(), twin] });

  const row = readJson(outDir, 'index/all.json').rows.filter((/** @type {any[]} */ r) => r[0] === 'NEP_1');
  assert.equal(row.length, 1);
  assert.equal(row[0][7], 'Antwerpen');
  assert.equal(row[0][9], 'Antwerpen');
  assert.equal(readJson(outDir, 'index/prov/BE-VAN.json').rows.some((/** @type {any[]} */ r) => r[0] === 'NEP_1'), true);
  assert.equal(readJson(outDir, 'meta.json').dropped, 1);
});

test('a work that GIPOD already publishes with a verdict is not published twice; its road number goes to the GIPOD item', async () => {
  // Work 16366532 is the parent of GIPOD_19916456 (Oudenaarde, rijbaan); 16209592 that of the Gent placeholder (onbekend).
  const same = fakeSource({ id: 'NEP_1', gipodId: 16366532, props: { id: 'NEP_1', cat: 'werk', sev: 1, title: 'N60 Oudenaarde', road: 'N60', roadType: 'N', start: '2026-12-01T00:00:00Z', src: 'Nep', imp: 'hinder' } });
  const unclear = fakeSource({ id: 'NEP_2', gipodId: 16209592, props: { id: 'NEP_2', cat: 'werk', sev: 1, title: 'R4 Gent', road: 'R4', roadType: 'R', start: '2026-12-01T00:00:00Z', src: 'Nep', imp: 'rijbaan' }, detail: { id: 'NEP_2', src: 'Nep', upd: '2026-12-01T00:00:00Z' } }, 'nep2');

  const { outDir, result } = await runFromFixtures({ sources: [same, unclear] });

  assert.match(result.summary, / merged=1 /);
  const meta = readJson(outDir, 'meta.json');
  assert.equal(meta.merged, 1);
  assert.equal(meta.sources.nep.mergedIntoGipod, 1);
  const features = readJson(outDir, 'werk-actueel.geojson').features;
  assert.equal(features.some((/** @type {any} */ f) => f.id === 'NEP_1'), false);
  const oudenaarde = features.find((/** @type {any} */ f) => f.id === 'GIPOD_19916456');
  assert.deepEqual(Object.keys(oudenaarde.properties).slice(4, 8), ['title', 'road', 'roadType', 'gemeente']);
  assert.equal(oudenaarde.properties.road, 'N60');
  assert.equal(oudenaarde.properties.roadType, 'N');
  assert.equal(oudenaarde.properties.imp, 'rijbaan', 'the verdict of GIPOD stands');
  assert.equal(readJson(outDir, 'roads/n60.json').items.length, 1);
  assert.equal(features.some((/** @type {any} */ f) => f.id === 'NEP_2'), true, 'GIPOD has no verdict there, so the road source speaks');
  assert.equal(JSON.stringify(features).includes('parentId'), false, 'the link between the two is not published');
});

test('mergeDescribedWorks leaves items without a GIPOD work, and GIPOD items that have a road, alone', () => {
  const gipod = { id: 'GIPOD_1', parentId: '77', props: { id: 'GIPOD_1', sev: 1, title: 'x', road: 'N1', roadType: 'N', start: '2026-12-01T00:00:00Z', imp: 'hinder' } };
  const other = { id: 'GIPOD_2', parentId: '77', props: { id: 'GIPOD_2', sev: 1, title: 'y', roadType: 'lokaal', start: '2026-12-01T00:00:00Z', imp: 'dicht' } };
  const awv = (/** @type {string} */ id, /** @type {number | undefined} */ gipodId) => ({ id, gipodId, props: { id, title: 'z', road: 'N9', roadType: 'N', start: '2026-12-01T00:00:00Z', imp: 'hinder' } });

  const result = mergeDescribedWorks([gipod, other], [awv('A', 77), awv('B', undefined), awv('C', 78)]);

  assert.deepEqual(result.kept.map((item) => item.id), ['B', 'C']);
  assert.equal(result.merged, 1);
  assert.equal(result.published[0], gipod);
  assert.deepEqual(result.published[1].props, { id: 'GIPOD_2', sev: 1, title: 'y', road: 'N9', roadType: 'N', start: '2026-12-01T00:00:00Z', imp: 'dicht' });
  assert.equal(other.props.roadType, 'lokaal', 'the item given is not changed');
});

// Code review 2026-12-09: the AWV twin was dropped whatever GIPOD said, so a closed carriageway
// could show as "hinder", or disappear today because GIPOD only had the phase of next month.
test('mergeDescribedWorks keeps the road-source item when GIPOD says less, later, or only for some vehicles', () => {
  const gipod = (/** @type {Record<string, any>} */ props) => ({ id: 'GIPOD_1', parentId: '77', props: { id: 'GIPOD_1', sev: 1, title: 'x', roadType: 'lokaal', start: '2026-12-01T00:00:00Z', imp: 'hinder', ...props } });
  const awv = { id: 'AWV_1', gipodId: 77, props: { id: 'AWV_1', title: 'z', road: 'N9', roadType: 'N', start: '2026-12-05T00:00:00Z', end: '2026-12-20T00:00:00Z', imp: 'rijbaan' } };

  const lighter = mergeDescribedWorks([gipod({})], [awv]);
  const later = mergeDescribedWorks([gipod({ imp: 'dicht', start: '2027-01-10T00:00:00Z' })], [awv]);
  const bikesOnly = mergeDescribedWorks([gipod({ imp: 'dicht', veh: ['bicycle', 'moped'] })], [awv]);
  const heavier = mergeDescribedWorks([gipod({ imp: 'dicht', end: '2026-12-31T00:00:00Z' })], [awv]);

  assert.deepEqual([lighter.merged, later.merged, bikesOnly.merged], [0, 0, 0]);
  assert.equal(lighter.kept[0], awv);
  assert.equal(lighter.published[0].props.road, 'N9', 'the GIPOD item still gets the road number');
  assert.equal(heavier.merged, 1, 'GIPOD says at least as much in the same period: one item');
});

test('the real list of road sources runs offline from saved answers of every source', async () => {
  const { outDir, result } = await runFromFixtures({ sources: undefined, fromFile: ALL_FROM_FILE });

  assert.equal(result.exitCode, 0);
  assert.match(result.summary, /^ok active=31 upcoming=9 live=1 dropped=0 merged=0 unknownTypes=0 gipod=fetched ms=/);
  const meta = readJson(outDir, 'meta.json');
  assert.deepEqual(Object.keys(meta.sources), ['gipod', ...roadSources.map((source) => source.name)]);
  for (const name of Object.keys(meta.sources)) assert.equal(meta.sources[name].ok, true, name);
  assert.deepEqual(offline.calls, [], 'nothing was asked of the network');
});

test('GIPOD below its floor stops the run with exit 2 and writes nothing', async () => {
  const empty = routedFetch([['GIPOD/wfs', { features: [] }]]);
  const outDir = tempDir();

  const result = await runPipeline({ outDir, cacheDir: tempDir(), now: NOW, geocode: false, fetchImpl: empty.fetchImpl, sources: [fakeSource()], sleep: noSleep });

  assert.equal(result.exitCode, 2);
  assert.equal(result.summary, `invalid validation floor failed: gipod=0<${GIPOD_FLOOR}`);
  assert.deepEqual(readdirSync(outDir), []);
});

test('GIPOD down without an earlier fetch is exit 2 while a road source works, exit 1 when nothing works', async () => {
  const down = routedFetch([]);
  const broken = { name: 'kapot', load: async () => Promise.reject(new Error('down')) };
  const options = { cacheDir: tempDir(), now: NOW, geocode: false, fetchImpl: down.fetchImpl, sleep: noSleep };

  const partly = await runPipeline({ ...options, outDir: tempDir(), sources: [fakeSource()] });
  const nothing = await runPipeline({ ...options, outDir: tempDir(), sources: [broken] });

  assert.equal(partly.exitCode, 2);
  assert.match(partly.summary, /gipod=0<4000 \(HTTP 404/);
  assert.equal(nothing.exitCode, 1);
  assert.match(nothing.summary, /^error all sources failed: gipod=HTTP 404.* kapot=down$/);
});

test('an unusable --now or output directory is an error, not a crash', async () => {
  const blocked = join(tempDir(), 'file');
  writeFileSync(blocked, 'x');

  assert.equal((await runPipeline({ outDir: tempDir(), now: 'gisteren' })).exitCode, 1);
  const result = await runPipeline({ outDir: join(blocked, 'out'), cacheDir: tempDir(), now: NOW, fromFile: FROM_FILE, geocode: false, sources: [] });
  assert.equal(result.exitCode, 1);
  assert.match(result.summary, /^error writing outputs: /);
});

test('an entity file of an earlier run that no registry knows any more is removed', async () => {
  const outDir = tempDir();
  mkdirSync(join(outDir, 'roads'), { recursive: true });
  writeFileSync(join(outDir, 'roads', 'n99999.json'), '{}');

  await runPipeline({ outDir, cacheDir: tempDir(), now: NOW, fromFile: FROM_FILE, geocode: false, sources: [verkeerscentrumSource] });

  assert.equal(existsSync(join(outDir, 'roads', 'n99999.json')), false);
  assert.equal(existsSync(join(outDir, 'roads', 'e40.json')), true);
});

test('groupEntities files an item under its road, also by an administrative alias, and under its municipality', () => {
  const item = (/** @type {string} */ id, /** @type {Record<string, any>} */ props) => ({ id, state: 'active', props: { id, start: '2026-12-01T00:00:00Z', ...props }, detail: { id } });
  const roads = [{ road: 'E40', slug: 'e40', type: 'E', aliases: ['A10', 'A3'] }, { road: 'N60', slug: 'n60', type: 'N' }];
  const gemeenten = [{ naam: 'Sint-Niklaas', slug: 'sint-niklaas' }, { naam: 'Gent', slug: 'gent' }];

  const groups = groupEntities([item('a', { road: 'A10', gemeente: 'Gent' }), item('b', { road: 'e 40' }), item('c', { road: 'N999', gemeente: 'Sint-Niklaas' })], roads, gemeenten);

  assert.deepEqual(groups.map((g) => [g.kind, g.slug, g.items.map((i) => i.id)]), [['road', 'e40', ['a', 'b']], ['gemeente', 'gent', ['a']], ['gemeente', 'sint-niklaas', ['c']]]);
  assert.equal(roadKey(' n 60 '), 'N60');
  assert.equal(roadKey(''), undefined);
  assert.equal(roadKey(undefined), undefined);
  assert.deepEqual(Object.keys(entityFiles([], roads, gemeenten)), ['roads/e40.json', 'roads/n60.json', 'gemeenten/sint-niklaas.json', 'gemeenten/gent.json']);
});

test('pinnedId gives an id a suffix that puts it in the fixed shard, the same every time', () => {
  const id = pinnedId('VC_EVT22594669');

  assert.equal(id, 'VC_EVT22594669-28');
  assert.equal(shardOfId(id), PINNED_SHARD);
  assert.equal(shardOfId(pinnedId('VC_EVT1', 7)), 7);
  const item = { id: 'VC_EVT1', props: { id: 'VC_EVT1', title: 'x' }, detail: { id: 'VC_EVT1', upd: 'y' } };
  const pinned = withPinnedId(item);
  assert.equal(pinned.props.id, pinned.id);
  assert.equal(pinned.detail.id, pinned.id);
  assert.equal(item.id, 'VC_EVT1', 'the item given is not changed');
});

test('parseCli reads every flag, and --force means: always fetch GIPOD', () => {
  const cli = parseCli(['--out', 'o', '--cache', 'c', '--now', NOW, '--from-file', 'gipod=a=b.json', '--from-file', 'verkeerscentrum=v.xml', '--no-geocode', '--geocode-max', '50', '--gipod-max-age', '45', '--verbose']);

  assert.deepEqual(cli, {
    help: false,
    options: { outDir: 'o', cacheDir: 'c', now: NOW, fromFile: { gipod: 'a=b.json', verkeerscentrum: 'v.xml' }, geocode: false, geocodeMax: 50, gipodMaxAgeMin: 45, verbose: true },
  });
  assert.equal(/** @type {any} */ (parseCli(['--out', 'o', '--force', '--gipod-max-age', '45'])).options.gipodMaxAgeMin, 0);
  assert.equal(/** @type {any} */ (parseCli(['--out', 'o'])).options.gipodMaxAgeMin, undefined);
  assert.deepEqual(parseCli(['--help']), { help: true });
  assert.throws(() => parseCli([]), /--out <dir> is required/);
  assert.throws(() => parseCli(['--out', 'o', '--from-file', 'geen-is-teken']), /name=path/);
  assert.throws(() => parseCli(['--out', 'o', '--geocode-max', '1.5']), /non-negative integer/);
  assert.throws(() => parseCli(['--out', 'o', '--gipod-max-age', 'lang']), /non-negative integer/);
  assert.throws(() => parseCli(['--out', 'o', '--now', 'gisteren']), /ISO date/);
});

test('the CLI prints one summary line on stdout and returns the exit code of the run', async () => {
  const capture = () => {
    let text = '';
    return { write: (/** @type {string} */ s) => (text += s), text: () => text };
  };
  const stdout = capture();
  const stderr = capture();
  const outDir = tempDir();

  const code = await main(['--out', outDir, '--cache', tempDir(), '--now', NOW, '--from-file', `gipod=${GIPOD_FIXTURE}`, '--from-file', `verkeerscentrum=${VC_FIXTURE}`, '--from-file', `awv=${ALL_FROM_FILE.awv}`, '--from-file', `awv-omleidingen=${ALL_FROM_FILE['awv-omleidingen']}`, '--no-geocode'], { stdout, stderr });

  assert.equal(code, 0);
  assert.match(stdout.text(), /^ok active=31 upcoming=9 live=1 .*\n$/);
  assert.equal(stdout.text().trim().split('\n').length, 1);
  assert.equal(readJson(outDir, 'meta.json').generated, '2026-12-07T20:30:00Z');

  const usage = capture();
  assert.equal(await main(['--help'], { stdout: usage, stderr }), 0);
  assert.match(usage.text(), /--gipod-max-age/);
  const errors = capture();
  assert.equal(await main([], { stdout, stderr: errors }), 1);
  assert.match(errors.text(), /--out <dir> is required/);
  const crashed = capture();
  assert.equal(await main(['--out', outDir], { stdout: crashed, stderr, run: async () => Promise.reject(new Error('boem')) }), 1);
  assert.equal(crashed.text(), 'error boem\n');
  assert.equal(NOW_MS, Date.parse(NOW));
});
