import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { distanceToGeometryM, DOUBLE_MAX_DISTANCE_M, withoutDoubles } from '../src/doubles.js';
import { runPipeline } from '../src/pipeline.js';
import { GIPOD_FIXTURE, NOW, routedFetch } from './helpers.js';

/** A line along the E40, about 280 m east of [4.4, 51.2]. */
const NEAR_LINE = { type: 'LineString', coordinates: [[4.404, 51.19], [4.404, 51.21]] };

/** @param {string} id @param {Record<string, any>} overrides @param {Record<string, any>} props */
function roadItem(id, overrides = {}, props = {}) {
  return {
    id,
    role: 'planning',
    state: 'active',
    cat: 'werk',
    geometry: { type: 'Point', coordinates: [4.4, 51.2] },
    mid: [4.4, 51.2],
    props: { id, cat: 'werk', sev: 1, title: `E40 ${id}`, road: 'E40', roadType: 'E', start: '2026-12-01T00:00:00Z', end: '2026-12-20T00:00:00Z', src: 'Nep', imp: 'hinder', ...props },
    detail: { id, src: 'Nep', upd: '2026-12-01T00:00:00Z' },
    ...overrides,
  };
}

/** @param {string} name @param {any[]} items */
const source = (name, items) => ({ name, load: async () => ({ items, meta: { url: 'https://example.test', ok: true, situations: items.length } }) });

/** @param {any[]} sources */
async function run(sources) {
  const outDir = mkdtempSync(join(tmpdir(), 'be-doubles-'));
  const result = await runPipeline({ outDir, cacheDir: mkdtempSync(join(tmpdir(), 'be-doubles-cache-')), now: NOW, fromFile: { gipod: GIPOD_FIXTURE }, geocode: false, sources, fetchImpl: routedFetch([]).fetchImpl });
  const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(join(outDir, rel), 'utf8'));
  const ids = ['werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson'].flatMap((rel) => read(rel).features.map((/** @type {any} */ f) => String(f.id)));
  return { outDir, result, read, ids };
}

test('distanceToGeometryM measures to the nearest part of a point, a line and several lines', () => {
  assert.equal(Math.round(distanceToGeometryM([4.4, 51.2], { type: 'Point', coordinates: [4.4, 51.2] })), 0);
  assert.equal(Math.round(distanceToGeometryM([4.4, 51.2], NEAR_LINE) / 10), 28);
  assert.equal(Math.round(distanceToGeometryM([4.4, 51.2], { type: 'MultiLineString', coordinates: [[[5, 51], [5, 51.1]], NEAR_LINE.coordinates] }) / 10), 28);
  assert.equal(Math.round(distanceToGeometryM([4.4, 51.22], NEAR_LINE) / 100), 11, 'past the end of the line: to its end point');
  assert.equal(distanceToGeometryM([4.4, 51.2], { type: 'Polygon', coordinates: [] }), Number.POSITIVE_INFINITY);
  assert.ok(DOUBLE_MAX_DISTANCE_M >= 280);
});

test('withoutDoubles drops a planned item of a yielding source next to another item on the same road and period', () => {
  const awv = roadItem('AWV_1', { geometry: NEAR_LINE, mid: [4.404, 51.2] });
  const items = [
    awv,
    roadItem('VC_same'),
    roadItem('VC_live', { role: 'live' }),
    roadItem('VC_far', { geometry: { type: 'Point', coordinates: [4.5, 51.2] }, mid: [4.5, 51.2] }),
    roadItem('VC_later', { state: 'upcoming' }, { start: '2026-12-21T00:00:00Z', end: undefined }),
    roadItem('VC_other_road', {}, { road: 'E 19' }),
    roadItem('VC_no_road', {}, { road: undefined }),
  ];

  const result = withoutDoubles(items, new Set(items.map((item) => item.id).filter((id) => id.startsWith('VC_'))));

  assert.deepEqual(result.doubles, ['VC_same']);
  assert.deepEqual(result.items.map((item) => item.id), ['AWV_1', 'VC_live', 'VC_far', 'VC_later', 'VC_other_road', 'VC_no_road']);
  assert.equal(items.length, 7, 'the list given is not changed');
});

test('withoutDoubles keeps two items of the same yielding source and an open-ended neighbour counts', () => {
  const twins = [roadItem('VC_1'), roadItem('VC_2')];
  const open = [roadItem('AWV_1', {}, { end: undefined, road: 'e40' }), roadItem('VC_1', { state: 'upcoming' }, { start: '2027-01-02T00:00:00Z' })];

  const heavier = [roadItem('AWV_1'), roadItem('VC_1', { cat: 'afsluiting' }, { imp: 'dicht' }), roadItem('VC_2', {}, { imp: 'geen' })];

  assert.deepEqual(withoutDoubles(heavier, new Set(['VC_1', 'VC_2'])).doubles, ['VC_2'], 'a closure does not make way for "hinder"');
  assert.deepEqual(withoutDoubles(twins, new Set(['VC_1', 'VC_2'])).doubles, []);
  assert.deepEqual(withoutDoubles(open, new Set(['VC_1'])).doubles, ['VC_1']);
});

test('the orchestrator leaves a planned Verkeerscentrum item out when AWV describes the same work; live items stay', async () => {
  const vc = source('verkeerscentrum', [roadItem('VC_WERK'), roadItem('VC_FILE', { role: 'live', cat: 'file' }), roadItem('VC_VER', { geometry: { type: 'Point', coordinates: [4.5, 51.2] }, mid: [4.5, 51.2] })]);
  const awv = source('awv', [roadItem('AWV_1', { geometry: NEAR_LINE, mid: [4.404, 51.2] })]);

  const { result, read, ids } = await run([vc, awv]);

  assert.equal(result.exitCode, 0, result.summary);
  const vcIds = ids.filter((id) => id.startsWith('VC_')).map((id) => id.replace(/-\d+$/, ''));
  assert.deepEqual(vcIds.sort(), ['VC_FILE', 'VC_VER']);
  assert.ok(ids.includes('AWV_1'));
  const meta = read('meta.json');
  assert.equal(meta.doubles, 1);
  assert.equal(meta.sources.verkeerscentrum.doubles, 1);
  assert.equal(meta.sources.awv.doubles, undefined);
  assert.equal(read('roads/e40.json').items.length, 3);
});

test('free text of a road source leaves without contact details or the person in charge (shape of an AWV item)', async () => {
  const detail = {
    id: 'AWV_9',
    desc: 'Herstel wegdek N70\nWerfleider: Jan Janssens\nJan Janssens\n0470 12 34 56\nFase 2',
    detour: 'Volg de omleiding via de N16.\nVragen: jan.janssens@voorbeeld.be',
    gevolg: 'Rijstrook afgesloten',
    lanes: { closed: 1 },
    src: 'Agentschap Wegen en Verkeer',
    upd: '2026-12-01T00:00:00Z',
  };
  const awv = source('awv', [roadItem('AWV_9', { detail }, { road: 'N70', roadType: 'N' }), roadItem('AWV_10', { detail: { id: 'AWV_10', desc: 'Jan Janssens\n0470 12 34 56', upd: '2026-12-01T00:00:00Z' } })]);

  const { outDir } = await run([awv]);

  const shards = readdirSync(join(outDir, 'detail')).map((name) => readFileSync(join(outDir, 'detail', name), 'utf8'));
  const all = shards.join('\n');
  assert.equal(/Janssens|0470|voorbeeld\.be|Werfleider/.test(all), false);
  const published = shards.map((text) => JSON.parse(text)).flatMap((shard) => Object.values(shard.items ?? shard)).filter((d) => /^AWV_/.test(/** @type {any} */ (d).id));
  const nine = /** @type {any} */ (published.find((d) => /** @type {any} */ (d).id === 'AWV_9'));
  const ten = /** @type {any} */ (published.find((d) => /** @type {any} */ (d).id === 'AWV_10'));
  assert.equal(nine.desc, 'Herstel wegdek N70\nFase 2');
  assert.equal(nine.detour, 'Volg de omleiding via de N16.');
  assert.deepEqual(Object.keys(nine), ['id', 'desc', 'detour', 'gevolg', 'lanes', 'src', 'upd']);
  assert.deepEqual(Object.keys(ten), ['id', 'upd'], 'a text that was only a contact is left out');
});
