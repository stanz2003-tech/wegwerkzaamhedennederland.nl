import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadSources } from '../src/road-sources.js';
import { loadVerkeerscentrum, SOURCE_NAME, VC_URL, verkeerscentrumSource, withUserAgent } from '../src/verkeerscentrum/index.js';
import { feedXml, laneRecord, recordXml, readVcFixture, situationXml, VC_FIXTURE, VC_NOW_MS } from './fixtures/vc-xml.js';

const noSleep = async () => {};
const offline = (extra = {}) => loadVerkeerscentrum({ nowMs: VC_NOW_MS, fromFile: { [SOURCE_NAME]: VC_FIXTURE }, ...extra });
/** @param {string} xml @param {any[]} [calls] */
const serving = (xml, calls = []) => async (url, init) => {
  calls.push({ url, init });
  return new Response(xml, { status: 200, headers: { 'content-type': 'application/xml' } });
};

test('offline run over the real cut of 2026-12-07: seven items, two situations without geometry', async () => {
  const { items, meta } = await offline();

  assert.deepEqual(meta, {
    url: VC_URL,
    ok: true,
    publicationTime: '2026-12-07T20:06:02.205Z',
    situations: 9,
    unknownTypes: {},
    skipped: { nogeom: 2 },
    droppedGeometries: 0,
    withRoad: 7,
  });
  assert.deepEqual(
    items.map((i) => `${i.id} ${i.role} ${i.cat} ${i.props.imp} ${i.props.road} ${i.geometry.type}`),
    [
      'VC_EVT22485646 planning werk hinder R22 LineString',
      'VC_EVT22511469 planning werk hinder N774 LineString',
      'VC_EVT22582104 planning afsluiting hinder E34 LineString',
      'VC_EVT22583483 planning werk hinder N264 LineString',
      'VC_EVT22592969 planning werk hinder N47 Point',
      'VC_EVT22594659 planning werk hinder E314 Point',
      'VC_EVT22594669 live file hinder R1 LineString',
    ],
  );
});

test('the real queue on the R1 in Antwerp: live, open ended, 1194 m, drawn with the traffic', async () => {
  const { items } = await offline();

  const jam = items.find((i) => i.id === 'VC_EVT22594669');

  assert.deepEqual(jam.props, {
    id: 'VC_EVT22594669',
    cat: 'file',
    sub: 'queuingTraffic',
    sev: 1,
    title: 'R1',
    road: 'R1',
    roadType: 'R',
    start: '2026-12-07T20:05:00Z',
    prob: 'certain',
    src: 'Vlaams Verkeerscentrum',
    imp: 'hinder',
  });
  assert.deepEqual(jam.detail, { id: 'VC_EVT22594669', queueM: 1194, src: 'Vlaams Verkeerscentrum', upd: '2026-12-07T20:06:00Z' });
  assert.equal(jam.state, 'active');
  // The feed starts at Lambert x 150234.9 (east) and ends at 149471.6 (west): the item is reversed.
  assert.ok(jam.geometry.coordinates[0][0] < jam.geometry.coordinates.at(-1)[0]);
});

test('the real closed ramp of the E34 (EVT22582104) is hindrance, not a closed motorway', async () => {
  const { items } = await offline();

  const ramp = items.find((i) => i.id === 'VC_EVT22582104');

  assert.deepEqual([ramp.cat, ramp.props.imp, ramp.props.sub, ramp.props.closed, ramp.props.road], ['afsluiting', 'hinder', 'sideCarriagewayClosed', undefined, 'E34']);
  assert.equal(ramp.props.start, '2026-11-29T15:02:00Z');
  assert.equal(ramp.props.end, '2026-12-19T04:00:00Z');
  assert.deepEqual(ramp.detail.ms, [{ t: 'roadClosed' }]);
});

test('the municipality of the orchestrator ends up in title, props and provCode', async () => {
  /** @type {number[][]} */
  const asked = [];
  const gemeenteOf = (lon, lat) => (asked.push([lon, lat]), { naam: 'Antwerpen', prov: 'Antwerpen', provCode: 'BE-VAN' });

  const { items } = await offline({ gemeenteOf });
  const jam = items.find((i) => i.id === 'VC_EVT22594669');

  assert.equal(jam.props.title, 'R1 · Antwerpen');
  assert.equal(jam.props.gemeente, 'Antwerpen');
  assert.equal(jam.provCode, 'BE-VAN');
  assert.equal(asked.length, 7);
  assert.ok(asked.some(([lon, lat]) => lon === jam.mid[0] && lat === jam.mid[1]));
});

test('two runs over the same input give the same output', async () => {
  const a = await offline();
  const b = await offline();

  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('online: one request to the feed with the neutral User-Agent, items as from a file', async () => {
  /** @type {any[]} */
  const calls = [];

  const { items, meta } = await loadVerkeerscentrum({ nowMs: VC_NOW_MS, fetchImpl: serving(readVcFixture(), calls), sleep: noSleep });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.verkeerscentrum.be/uitwisseling/datex2v3full');
  assert.equal(calls[0].init.headers['user-agent'], 'wegwerk-be-pipeline');
  assert.equal(meta.ok, true);
  assert.equal(items.length, 7);
});

test('withUserAgent keeps the other headers and options of the request', async () => {
  /** @type {any[]} */
  const calls = [];
  const wrapped = withUserAgent(async (url, init) => (calls.push(init), new Response('')));

  await wrapped('https://example.test', { headers: { 'user-agent': 'someone else', 'accept-encoding': 'identity' }, redirect: 'follow' });
  await wrapped('https://example.test');

  assert.deepEqual(calls[0], { headers: { 'user-agent': 'wegwerk-be-pipeline', 'accept-encoding': 'identity' }, redirect: 'follow' });
  assert.deepEqual(calls[1], { headers: { 'user-agent': 'wegwerk-be-pipeline' } });
});

test('unknown record and management types are counted in meta.unknownTypes', async () => {
  const xml = feedXml([
    situationXml('A', [recordXml({ type: 'WinterDrivingManagement' }), recordXml({ type: 'WinterDrivingManagement', id: '1-A-X' })]),
    situationXml('B', [laneRecord('brandNewType')]),
    situationXml('C', [laneRecord('roadClosed', { end: '2026-12-01T00:00:00.000+01:00' })]),
  ]);

  const { items, meta } = await loadVerkeerscentrum({ nowMs: VC_NOW_MS, fetchImpl: serving(xml), roads: { matchRoad: () => undefined } });

  assert.deepEqual(meta.unknownTypes, { WinterDrivingManagement: 2, 'RoadOrCarriagewayOrLaneManagement:brandNewType': 1 });
  assert.deepEqual(meta.skipped, { ended: 1 });
  assert.deepEqual(items.map((i) => [i.id, i.cat, i.props.imp, i.props.title]), [
    ['VC_A', 'overig', 'onbekend', 'Verkeersmaatregel'],
    ['VC_B', 'overig', 'onbekend', 'Verkeersmaatregel'],
  ]);
});

test('a server error does not throw: no items, ok false and the reason, after the retries', async () => {
  let requests = 0;
  /** @type {string[]} */
  const warnings = [];
  const fetchImpl = async () => (requests++, new Response('down', { status: 503 }));

  const { items, meta } = await loadVerkeerscentrum({ nowMs: VC_NOW_MS, fetchImpl, sleep: noSleep, log: { warn: (m) => warnings.push(m), debug: () => {} } });

  assert.deepEqual(items, []);
  assert.deepEqual(meta, { url: VC_URL, ok: false, situations: 0, unknownTypes: {}, error: 'HTTP 503' });
  assert.equal(requests, 3);
  assert.ok(warnings.length >= 1);
});

test('a network failure, a broken document and a missing file come back as meta.error', async () => {
  const offlineNet = await loadVerkeerscentrum({ fetchImpl: async () => Promise.reject(new TypeError('fetch failed')), sleep: noSleep });
  const broken = await loadVerkeerscentrum({ nowMs: VC_NOW_MS, fetchImpl: serving(readVcFixture().slice(0, 5000)) });
  const missing = await loadVerkeerscentrum({ fromFile: { [SOURCE_NAME]: `${VC_FIXTURE}.nope` } });

  assert.deepEqual([offlineNet.meta.ok, offlineNet.meta.error, offlineNet.items.length], [false, 'fetch failed', 0]);
  assert.equal(broken.meta.ok, false);
  assert.match(broken.meta.error, /unclosed|unexpected/i);
  assert.deepEqual(broken.items, []);
  assert.equal(missing.meta.ok, false);
  assert.match(missing.meta.error, /not found|ENOENT/i);
});

test('road-sources lists the source under its name', () => {
  assert.equal(verkeerscentrumSource.name, 'verkeerscentrum');
  assert.equal(verkeerscentrumSource.load, loadVerkeerscentrum);
  assert.ok(roadSources.includes(verkeerscentrumSource));
});
