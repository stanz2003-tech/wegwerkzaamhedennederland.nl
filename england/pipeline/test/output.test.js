import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { EMPTY_GENERATED, REGION_CODES, indexRowOf, shardOf, writeOutputs } from '../src/output.js';

const dirs = /** @type {string[]} */ ([]);
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function outDir() {
  const dir = mkdtempSync(join(tmpdir(), 'roadworks-out-'));
  dirs.push(dir);
  return dir;
}

/** @param {string} dir @param {string} rel */
function read(dir, rel) {
  return JSON.parse(readFileSync(join(dir, rel), 'utf8'));
}

/**
 * @param {string} id
 * @param {Record<string, unknown>} [props]
 * @param {Partial<import('../src/item.js').Item>} [rest]
 * @returns {import('../src/item.js').Item}
 */
function item(id, props = {}, rest = {}) {
  return {
    id,
    role: 'planning',
    state: 'active',
    cat: 'werk',
    geometry: { type: 'Point', coordinates: [-1.5, 52.5] },
    mid: [-1.5, 52.5],
    provCode: 'E12000005',
    props: { id, cat: 'werk', sev: 2, title: `Street of ${id}`, gemeente: 'Warwickshire', prov: 'West Midlands', start: '2026-12-01T08:00:00Z', end: '2026-12-20T18:00:00Z', src: 'Somebody', imp: 'hinder', ...props },
    detail: { id, src: 'Somebody', upd: '2026-12-05T10:00:00Z' },
    ...rest,
  };
}

const AREAS = [
  { name: 'Warwickshire', slug: 'warwickshire' },
  { name: 'Kent', slug: 'kent' },
  { name: 'Hull', slug: 'hull' },
];
const ROADS = [
  { road: 'M6', slug: 'm6' },
  { road: 'A1(M)', slug: 'a1-m' },
  { road: 'M25', slug: 'm25' },
];
const META = { sources: {}, counts: {}, upcoming: {}, dropped: 0, unknownTypes: {} };
const GENERATED = '2026-12-07T20:00:00Z';

function sample() {
  return {
    actueel: [item('SM-B1', { road: 'M6', roadType: 'M', closed: true, imp: 'dicht', cat: 'afsluiting', sub: 'road_closure', sev: 3 }), item('TIMS-9', { gemeente: 'Kent', prov: 'South East' }, { provCode: 'E12000008' })],
    gepland: [item('NH-1-A1M', { road: 'A1(M)', roadType: 'M', per: true, start: '2026-12-10T21:00:00Z' }, { state: 'upcoming' }), item('SM-A0', { gemeente: undefined, prov: undefined }, { provCode: undefined, state: 'upcoming' })],
    live: [item('TIMS-7', { cat: 'incident', gemeente: 'Kent', prov: 'South East' }, { role: 'live', cat: 'incident', provCode: 'E12000008' })],
  };
}

test('every file of the contract is written, listed in the manifest with its sha1', () => {
  const dir = outDir();
  const manifest = writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });

  const files = Object.keys(manifest);
  for (const rel of ['werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson', 'index/all.json', 'meta.json', 'detail/00.json', 'detail/07.json', 'roads/m6.json', 'gemeenten/hull.json']) assert.ok(files.includes(rel), rel);
  // Eight detail shards, not the Dutch 32: every shard changes on every run, and R2 writes are
  // counted (spec §6). A shard is about 180 KB gzipped, less than a Dutch one.
  assert.deepEqual(files.filter((rel) => rel.startsWith('detail/')), ['detail/00.json', 'detail/01.json', 'detail/02.json', 'detail/03.json', 'detail/04.json', 'detail/05.json', 'detail/06.json', 'detail/07.json']);
  for (const code of REGION_CODES) assert.ok(files.includes(`index/prov/${code}.json`), code);
  assert.equal(files.some((rel) => rel.startsWith('bruggen')), false);
  for (const [rel, sha] of Object.entries(manifest)) assert.equal(createHash('sha1').update(readFileSync(join(dir, rel))).digest('hex'), sha, rel);
  assert.deepEqual(read(dir, 'manifest.json'), manifest);
  assert.deepEqual(Object.keys(read(dir, 'manifest.json')), [...files].sort());
});

test('rows go to the index of their region, items without a region to "_"', () => {
  const dir = outDir();
  writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });

  const ids = (/** @type {string} */ rel) => read(dir, rel).rows.map((/** @type {unknown[]} */ row) => row[0]);
  // Active (actueel, then live) before planned, as on the Dutch site.
  assert.deepEqual(ids('index/all.json'), ['SM-B1', 'TIMS-9', 'TIMS-7', 'NH-1-A1M', 'SM-A0']);
  assert.deepEqual(ids('index/prov/E12000005.json'), ['SM-B1', 'NH-1-A1M']);
  assert.deepEqual(ids('index/prov/E12000008.json'), ['TIMS-9', 'TIMS-7']);
  assert.deepEqual(ids('index/prov/_.json'), ['SM-A0']);
  assert.deepEqual(ids('index/prov/E12000001.json'), []);
  assert.equal(read(dir, 'index/all.json').generated, GENERATED);
});

test('an index row has the 22 positions of the contract', () => {
  const row = indexRowOf(item('SM-B1', { road: 'M6', roadType: 'M', closed: true, imp: 'dicht', per: true, woonplaats: 'Rugby' }), 1);

  assert.deepEqual(row, ['SM-B1', 'werk', null, 2, 'Street of SM-B1', 'M6', 'M', 'Warwickshire', 'Rugby', 'West Midlands', '2026-12-01T08:00:00Z', '2026-12-20T18:00:00Z', -1.5, 52.5, 1, null, 1, 'dicht', null, 1, null, null]);
});

test('details are sharded by the sha1 of the id', () => {
  const dir = outDir();
  writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });

  for (const id of ['SM-B1', 'TIMS-9', 'NH-1-A1M', 'SM-A0', 'TIMS-7']) {
    const shard = read(dir, `detail/${String(shardOf(id)).padStart(2, '0')}.json`);
    assert.equal(shard[id].id, id);
  }
});

test('entity files: one per road and area of the registries, items matched by road number and area name', () => {
  const dir = outDir();
  writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });

  const m6 = read(dir, 'roads/m6.json');
  assert.deepEqual([m6.kind, m6.key, m6.slug, m6.generated], ['road', 'M6', 'm6', '2026-12-05T10:00:00Z']);
  assert.deepEqual(m6.items.map((/** @type {{ f: { id: string } }} */ e) => e.f.id), ['SM-B1']);
  assert.deepEqual(m6.items[0].d, { id: 'SM-B1', src: 'Somebody', upd: '2026-12-05T10:00:00Z' });
  assert.equal(m6.items[0].f.type, 'Feature');
  assert.deepEqual(read(dir, 'roads/a1-m.json').items.map((/** @type {{ f: { id: string } }} */ e) => e.f.id), ['NH-1-A1M']);

  const kent = read(dir, 'gemeenten/kent.json');
  assert.deepEqual([kent.kind, kent.key, kent.slug], ['gemeente', 'Kent', 'kent']);
  // Active first, then by start, then by id.
  assert.deepEqual(kent.items.map((/** @type {{ f: { id: string } }} */ e) => e.f.id), ['TIMS-7', 'TIMS-9']);
  assert.deepEqual(read(dir, 'gemeenten/warwickshire.json').items.map((/** @type {{ f: { id: string } }} */ e) => e.f.id), ['SM-B1', 'NH-1-A1M']);

  // Nothing on it: an empty file with a fixed time, so a quiet road never keeps old items online.
  assert.deepEqual(read(dir, 'roads/m25.json'), { generated: EMPTY_GENERATED, kind: 'road', key: 'M25', slug: 'm25', items: [] });
  assert.deepEqual(read(dir, 'gemeenten/hull.json').items, []);
});

test('entity files of roads and areas that left the registries are removed', () => {
  const dir = outDir();
  mkdirSync(join(dir, 'roads'), { recursive: true });
  mkdirSync(join(dir, 'gemeenten'), { recursive: true });
  writeFileSync(join(dir, 'roads/m999.json'), '{}');
  writeFileSync(join(dir, 'gemeenten/atlantis.json'), '{}');
  writeFileSync(join(dir, 'roads/notes.txt'), 'kept');

  writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });

  assert.equal(existsSync(join(dir, 'roads/m999.json')), false);
  assert.equal(existsSync(join(dir, 'gemeenten/atlantis.json')), false);
  assert.equal(existsSync(join(dir, 'roads/notes.txt')), true);
});

test('minor works: one file per area, also when empty, with no run time in it', () => {
  const dir = outDir();
  const minor = new Map([['kent', [['High Street', 'Ashford', 'some_carriageway_incursion', 'BT', '2026-12-07T08:00:00Z', '2026-12-09T17:00:00Z', 1]]]]);

  const manifest = writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, minor, meta: META });

  assert.deepEqual(read(dir, 'minor/kent.json'), { area: 'kent', rows: minor.get('kent') });
  assert.deepEqual(read(dir, 'minor/hull.json'), { area: 'hull', rows: [] });
  assert.ok(manifest['minor/warwickshire.json']);
  // Rows of an area that is not in the registry are not written anywhere.
  const other = outDir();
  writeOutputs({ outDir: other, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, minor: new Map([['atlantis', [['x']]]]), meta: META });
  assert.equal(existsSync(join(other, 'minor/atlantis.json')), false);
  assert.equal(readdirSync(join(other, 'minor')).length, 3);
});

test('without minor rows no minor files are written', () => {
  const dir = outDir();
  const manifest = writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });

  assert.equal(existsSync(join(dir, 'minor')), false);
  assert.equal(Object.keys(manifest).some((rel) => rel.startsWith('minor/')), false);
});

test('meta.json carries the run time and the data version', () => {
  const dir = outDir();
  writeOutputs({ outDir: dir, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: { ...META, dropped: 3 } });

  assert.deepEqual(read(dir, 'meta.json'), { generated: GENERATED, version: '4', ...META, dropped: 3 });
});

test('the same items give the same bytes, whatever the run time', () => {
  const first = outDir();
  const second = outDir();
  const a = writeOutputs({ outDir: first, generated: GENERATED, ...sample(), roads: ROADS, areas: AREAS, meta: META });
  const b = writeOutputs({ outDir: second, generated: '2026-12-07T20:20:00Z', ...sample(), roads: ROADS, areas: AREAS, meta: META });

  const changed = Object.keys(a).filter((rel) => a[rel] !== b[rel]);
  // Only the files that carry the run time: meta and the indexes.
  assert.deepEqual(changed.sort(), ['index/all.json', ...REGION_CODES.map((code) => `index/prov/${code}.json`), 'meta.json'].sort());
});
