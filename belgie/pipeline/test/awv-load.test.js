import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { awvSource, AWV_WFS, detoursUrl, innamesUrl, loadAwv } from '../src/awv/index.js';
import { roadSources } from '../src/road-sources.js';

const INNAMES_FILE = fileURLToPath(new URL('./fixtures/awv-innames.json', import.meta.url));
const DETOURS_FILE = fileURLToPath(new URL('./fixtures/awv-omleidingen.json', import.meta.url));
const INNAMES = JSON.parse(readFileSync(INNAMES_FILE, 'utf8'));
const DETOURS = JSON.parse(readFileSync(DETOURS_FILE, 'utf8'));
const NOW_MS = Date.parse('2026-12-08T22:35:41Z');
const noSleep = async () => {};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const offline = (extra = {}) => loadAwv({ nowMs: NOW_MS, fromFile: { awv: INNAMES_FILE, 'awv-omleidingen': DETOURS_FILE }, ...extra });

/** A fetch that serves both layers and remembers the requests. */
function serving({ innames = INNAMES, detours = DETOURS, detourStatus = 200 } = {}) {
  /** @type {{ url: string, init: any }[]} */
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: decodeURIComponent(url), init });
    return url.includes('Werf_Lokale_omleidingen') ? json(detours, detourStatus) : json(innames);
  };
  return { calls, fetchImpl };
}

test('offline run over the real cut of 2026-12-08: 20 of 24 innames, four dropped for their status', async () => {
  const { items, meta } = await offline();

  assert.deepEqual(meta, {
    url: `${AWV_WFS}?typeNames=awv:Werf_Innames`,
    ok: true,
    publicationTime: '2026-12-08T22:35:41.446Z',
    situations: 24,
    unknownTypes: {},
    skipped: { status: 4 },
    statuses: { InUitvoering: 16, Uitgevoerd: 1, ConcreetGepland: 2, NietConcreetGepland: 1, ConcreetVoorUitvoering: 2, InOpmaak: 1, Geannuleerd: 1 },
    withRoad: 15,
    withDetour: 4,
  });
  assert.equal(items.length, 20);
  assert.deepEqual(items.map((i) => i.id), [...items.map((i) => i.id)].sort());
  assert.ok(items.every((i) => /^AWV_\d+_[0-9a-f]{8}$/.test(i.id) && i.id === i.props.id && i.id === i.detail.id));
  assert.ok(items.every((i) => i.role === 'planning' && (i.state === 'active' || i.state === 'upcoming')));
});

test('offline: verdicts, categories and road types of the cut', async () => {
  const { items } = await offline();
  const tally = (f) => items.reduce((m, i) => ({ ...m, [f(i)]: (m[f(i)] ?? 0) + 1 }), {});

  assert.deepEqual(tally((i) => i.props.imp), { hinder: 17, rijbaan: 2, onbekend: 1 });
  assert.deepEqual(tally((i) => i.cat), { werk: 18, afsluiting: 2 });
  assert.deepEqual(tally((i) => i.state), { active: 17, upcoming: 3 });
  assert.deepEqual(tally((i) => i.props.roadType ?? 'none'), { A: 2, E: 4, R: 4, N: 5, none: 5 });
  assert.equal(items.filter((i) => i.gipodId).length, 17);
});

test('offline without a detour file: the same items, no detour lines, no request', async () => {
  let requests = 0;

  const { items, meta } = await loadAwv({ nowMs: NOW_MS, fromFile: { awv: INNAMES_FILE }, fetchImpl: async () => (requests++, json({})) });

  assert.equal(requests, 0);
  assert.equal(items.length, 20);
  assert.equal(meta.withDetour, 0);
  assert.equal(items.find((i) => i.id === 'AWV_56618_b675b49e').detail.detour, 'Er is een omleiding voor alle verkeer.');
});

test('two runs over the same input give the same output, and the municipality lookup is used', async () => {
  const gemeenteOf = (lon, lat) => (lat > 51 ? { naam: 'Noord', prov: 'Antwerpen', provCode: 'BE-VAN' } : undefined);

  const a = await offline({ gemeenteOf });
  const b = await offline({ gemeenteOf });

  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(a.items.some((i) => i.props.gemeente === 'Noord' && i.provCode === 'BE-VAN'));
  assert.ok(a.items.some((i) => i.props.gemeente === undefined && i.provCode === undefined));
});

test('online: the innames are filtered on the server in Belgian local time, then the detours of the kept innames are asked', async () => {
  const { calls, fetchImpl } = serving();

  const { items, meta } = await loadAwv({ nowMs: NOW_MS, fetchImpl, sleep: noSleep });

  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].url,
    `${AWV_WFS}?service=WFS&version=2.0.0&request=GetFeature&typeNames=awv:Werf_Innames&outputFormat=application/json&CQL_FILTER=` +
      "Inname_tot_datum >= '2026-12-08T23:35:41' AND Inname_van_datum <= '2027-01-07T23:35:41' AND Status NOT IN ('Geannuleerd','NietConcreetGepland','Uitgevoerd','InOpmaak')",
  );
  assert.equal(decodeURIComponent(innamesUrl(NOW_MS)), calls[0].url);
  assert.ok(!calls[0].url.includes('srsName'), 'EPSG:4326 from this server has only three decimals');
  assert.match(calls[1].url, /typeNames=awv:Werf_Lokale_omleidingen.*CQL_FILTER=Inname_ID IN \('[0-9a-f-]{36}'(,'[0-9a-f-]{36}'){19}\)$/);
  assert.ok(calls.every((c) => c.init.headers['user-agent'] === 'wegwerk-be-pipeline'));
  assert.equal(items.length, 20);
  assert.equal(meta.withDetour, 4);
});

test('online: detours are asked 80 innames at a time', async () => {
  const base = INNAMES.features.find((f) => f.id.includes('3d61e11b'));
  const many = { ...INNAMES, features: Array.from({ length: 170 }, (_, n) => ({ ...base, id: `Werf_Innames.${String(n).padStart(8, '0')}-aaaa-bbbb-cccc-000000000000` })) };
  const { calls, fetchImpl } = serving({ innames: many, detours: { type: 'FeatureCollection', features: [] } });

  const { items } = await loadAwv({ nowMs: NOW_MS, fetchImpl });
  const detourCalls = calls.filter((c) => c.url.includes('Werf_Lokale_omleidingen'));

  assert.equal(items.length, 170);
  assert.deepEqual(detourCalls.map((c) => c.url.match(/'[0-9a-f-]{36}'/g).length).sort(), [10, 80, 80]);
  assert.ok(detourCalls.every((c) => c.url.length < 4500));
});

test('detoursUrl lets nothing but uuid characters into the filter', () => {
  const url = decodeURIComponent(detoursUrl(["abc-123') OR 1=1 --", 'DEF']));

  assert.ok(url.endsWith("CQL_FILTER=Inname_ID IN ('abc-12311--','DEF')"), url);
});

test('a failing detour layer costs the detour lines, not the items', async () => {
  /** @type {string[]} */
  const warnings = [];
  const { fetchImpl } = serving({ detours: { error: 'x' }, detourStatus: 500 });

  const { items, meta } = await loadAwv({ nowMs: NOW_MS, fetchImpl, sleep: noSleep, log: { warn: (m) => warnings.push(m), debug: () => {} } });

  assert.equal(meta.ok, true);
  assert.equal(items.length, 20);
  assert.equal(meta.withDetour, 0);
  assert.match(meta.detourError, /HTTP 500/);
  assert.ok(warnings.includes('awv detours failed, items go without'));
});

test('a failing innames layer does not throw: no items, ok false and the reason', async () => {
  let requests = 0;
  const down = await loadAwv({ nowMs: NOW_MS, fetchImpl: async () => (requests++, json({}, 503)), sleep: noSleep, log: { warn: () => {}, debug: () => {} } });
  const html = await loadAwv({ nowMs: NOW_MS, fetchImpl: async () => new Response('<html>onderhoud</html>'), sleep: noSleep });
  const notACollection = await loadAwv({ nowMs: NOW_MS, fetchImpl: async () => json({ exceptions: [] }) });
  const missingFile = await loadAwv({ fromFile: { awv: `${INNAMES_FILE}.nope` } });

  assert.deepEqual(down.items, []);
  assert.equal(requests, 3);
  assert.deepEqual({ ...down.meta, error: '' }, { url: `${AWV_WFS}?typeNames=awv:Werf_Innames`, ok: false, situations: 0, unknownTypes: {}, error: '' });
  assert.match(down.meta.error, /HTTP 503/);
  assert.equal(html.meta.ok, false);
  assert.equal(notACollection.meta.error, 'not a GeoJSON FeatureCollection');
  assert.match(missingFile.meta.error, /ENOENT/);
});

test('unknown statuses, lane types and measures are counted in meta.unknownTypes; a double id is kept once', async () => {
  const base = INNAMES.features.find((f) => f.id.includes('3d61e11b'));
  const variant = (id, properties) => ({ ...base, id: `Werf_Innames.${id}`, properties: { ...base.properties, ...properties } });
  const innames = {
    type: 'FeatureCollection',
    numberMatched: 9,
    features: [
      variant('00000001-a', { Status: 'Gepland' }),
      variant('00000002-a', { Status: 'Gepland' }),
      variant('00000003-a', { Innametypes: 'Tunnelbuis;Rijstrook 1' }),
      variant('00000004-a', { Milderende_maatregelen: 'Pendelbus om de 15 minuten' }),
      variant('00000005-a', {}),
      variant('00000005-b', {}),
    ],
  };

  const { items, meta } = await loadAwv({ nowMs: NOW_MS, fetchImpl: serving({ innames, detours: { features: [] } }).fetchImpl });

  assert.deepEqual(meta.unknownTypes, { 'Status:Gepland': 2, 'Innametype:Tunnelbuis': 1, 'Maatregel:Pendelbus om de N minuten': 1 });
  assert.deepEqual(meta.skipped, { unknownStatus: 2, duplicate: 1 });
  assert.deepEqual(meta.statuses, { Gepland: 2, InUitvoering: 4 });
  assert.equal(meta.truncated, 9);
  assert.equal(items.length, 3);
});

test('road-sources lists both sources, Verkeerscentrum first', () => {
  assert.deepEqual(roadSources.map((s) => s.name), ['verkeerscentrum', 'awv']);
  assert.equal(awvSource.load, loadAwv);
  assert.ok(Object.isFrozen(roadSources));
});
