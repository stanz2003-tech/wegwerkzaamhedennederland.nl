import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDiversionRows, DETOUR_MAX_POINTS, detourOf, lengthM, longestChain } from '../src/gipod/detour.js';
import { addZoneRows, drawnZones, labelsOf, parentOf, reduceZoneGeometry } from '../src/gipod/group.js';
import { diversionFilter, fetchLayer, GIPOD_WFS_URL, hindranceFilter, MAX_PAGES, wfsUrl } from '../src/gipod/wfs.js';
import { gipodBundle, NOW_MS, routedFetch } from './helpers.js';

const noSleep = async () => {};

test('wfsUrl asks for JSON in WGS84, a page size and a start index', () => {
  const url = new URL(wfsUrl({ layer: 'HINDER', filter: "ZoneType = 'HinderZone'", startIndex: 10_000 }));

  assert.equal(`${url.origin}${url.pathname}`, GIPOD_WFS_URL);
  assert.equal(url.searchParams.get('typeNames'), 'GIPOD:HINDER');
  assert.equal(url.searchParams.get('srsName'), 'EPSG:4326');
  assert.equal(url.searchParams.get('outputFormat'), 'application/json');
  assert.equal(url.searchParams.get('count'), '10000');
  assert.equal(url.searchParams.get('startIndex'), '10000');
  assert.equal(url.searchParams.get('CQL_FILTER'), "ZoneType = 'HinderZone'");
  assert.equal(url.searchParams.has('propertyName'), false);
});

test('wfsUrl limits the attributes when a list is given', () => {
  const url = new URL(wfsUrl({ layer: 'INNAME', properties: ['GipodId', 'Description'] }));

  assert.equal(url.searchParams.get('propertyName'), 'GipodId,Description');
});

test('hindranceFilter keeps what ended less than an hour ago or starts within the horizon, with a consequence for traffic', () => {
  const filter = hindranceFilter(NOW_MS, 30);

  assert.ok(filter.startsWith("HindranceEnd >= '2026-12-07T19:30:00Z' AND HindranceStart <= '2027-01-06T20:30:00Z' AND ("), filter);
  assert.ok(filter.includes("Consequences LIKE '%emotoriseerd verkeer%'"));
  assert.ok(filter.includes("Consequences LIKE '%ietsers%'"));
});

test('diversionFilter only asks for detours for motorised traffic', () => {
  assert.ok(diversionFilter(NOW_MS, 30).endsWith("Consequences LIKE '%Omleiding gemotoriseerd verkeer%'"));
});

test('fetchLayer pages with startIndex until a page comes back short', async () => {
  const pages = [[{ id: 1 }, { id: 2 }], [{ id: 3 }, { id: 4 }], [{ id: 5 }]];
  const { fetchImpl, calls } = routedFetch([['GIPOD/wfs', (url) => ({ features: pages[Number(new URL(url).searchParams.get('startIndex')) / 2] })]]);
  /** @type {number[]} */
  const seen = [];

  const result = await fetchLayer({ layer: 'HINDER', pageSize: 2 }, (features) => seen.push(...features.map((f) => f.id)), { fetchImpl, sleep: noSleep });

  assert.deepEqual(result, { rows: 5, pages: 3 });
  assert.deepEqual(seen, [1, 2, 3, 4, 5]);
  assert.equal(calls.length, 3);
});

test('fetchLayer fails on an answer without features and on a layer that never ends', async () => {
  const broken = routedFetch([['GIPOD/wfs', { type: 'ExceptionReport' }]]);
  const endless = routedFetch([['GIPOD/wfs', { features: [{ id: 1 }] }]]);

  await assert.rejects(fetchLayer({ layer: 'HINDER' }, () => {}, { fetchImpl: broken.fetchImpl, sleep: noSleep }), /answer without features/);
  await assert.rejects(fetchLayer({ layer: 'HINDER', pageSize: 1 }, () => {}, { fetchImpl: endless.fetchImpl, sleep: noSleep }), /more than/);
  assert.equal(endless.calls.length, MAX_PAGES);
});

test('parentOf reads the kind and the id of the work, groundwork or event a hindrance belongs to', () => {
  assert.deepEqual(parentOf('https://gipod.api.vlaanderen.be/api/v1/works/21026149;'), { kind: 'work', id: '21026149' });
  assert.deepEqual(parentOf('https://gipod.api.vlaanderen.be/api/v1/groundworks/16366532;'), { kind: 'groundwork', id: '16366532' });
  assert.deepEqual(parentOf('https://gipod.api.vlaanderen.be/api/v1/events/13857879;'), { kind: 'event', id: '13857879' });
  assert.equal(parentOf(null), undefined);
  assert.equal(parentOf('iets anders'), undefined);
});

test('reduceZoneGeometry keeps closed outer rings of 5 decimals and the centroid of the largest one', () => {
  const small = [[[4.0, 51.0], [4.0001, 51.0], [4.0001, 51.0001], [4.0, 51.0001], [4.0, 51.0]]];
  const large = [[[4.01, 51.0], [4.012, 51.0], [4.012, 51.001], [4.01, 51.001], [4.01, 51.0]], [[4.0105, 51.0002], [4.0108, 51.0002], [4.0108, 51.0004], [4.0105, 51.0002]]];

  const reduced = reduceZoneGeometry({ type: 'MultiPolygon', coordinates: [small, large] });

  assert.equal(reduced?.rings.length, 2, 'holes are not drawn');
  assert.deepEqual(reduced?.rings[0][0], reduced?.rings[0].at(-1));
  assert.ok(Math.abs((reduced?.centroid[0] ?? 0) - 4.011) < 1e-5 && Math.abs((reduced?.centroid[1] ?? 0) - 51.0005) < 1e-5, JSON.stringify(reduced?.centroid));
  assert.ok((reduced?.areaM2 ?? 0) > 10_000);
  assert.equal(reduceZoneGeometry(null), undefined);
  assert.equal(reduceZoneGeometry({ type: 'Point', coordinates: [4, 51] }), undefined);
});

test('addZoneRows makes one hindrance per HindranceGipodId from the real rows and never copies contact fields', () => {
  const { hinder } = gipodBundle();
  /** @type {Map<number, import('../src/gipod/group.js').Hindrance>} */
  const hindrances = new Map();

  const stats = addZoneRows(hindrances, hinder);

  assert.deepEqual(stats, { rows: 18, noGeometry: 0, duplicates: 0 });
  assert.equal(hindrances.size, 16);
  const antwerpen = hindrances.get(21053759);
  assert.equal(antwerpen?.zones.length, 3);
  assert.equal(antwerpen?.parentKind, 'groundwork');
  assert.equal(antwerpen?.parentId, '7416335');
  assert.equal(antwerpen?.severe, true, 'severe as soon as one zone is');
  assert.equal(antwerpen?.owner, 'Stad Antwerpen - Stadsontwikkeling');
  assert.equal(antwerpen?.start, '2026-12-07T06:00:00Z');
  assert.equal(antwerpen?.modified, '2026-11-26T00:21:41.428Z');
  assert.ok(!JSON.stringify([...hindrances.values()]).includes('Contact'));
  assert.equal(hindrances.get(21032898)?.description, undefined, 'an empty description is no description');
});

test('addZoneRows counts a zone it saw before and a row without a polygon', () => {
  const { hinder } = gipodBundle();
  const hindrances = new Map();

  addZoneRows(hindrances, hinder.slice(0, 2));
  const stats = addZoneRows(hindrances, [hinder[0], { ...hinder[1], geometry: null, properties: { ...hinder[1].properties, ZoneId: 'nieuw' } }, { properties: {} }]);

  assert.deepEqual(stats, { rows: 2, noGeometry: 1, duplicates: 1 });
  assert.equal(hindrances.size, 2);
});

test('addZoneRows keeps every period of a recurring hindrance and its zone once (real pattern, weekly market 2026-12-07)', () => {
  const [row] = gipodBundle().hinder;
  const week = (/** @type {string} */ day) => ({ ...row, id: `HINDER.x-${day}`, properties: { ...row.properties, HindranceStart: `2026-12-${day}T05:00:00Z`, HindranceEnd: `2026-12-${day}T12:00:00Z` } });
  /** @type {Map<number, import('../src/gipod/group.js').Hindrance>} */
  const hindrances = new Map();

  const stats = addZoneRows(hindrances, [week('16'), week('09'), week('23'), week('09')]);

  const [market] = [...hindrances.values()];
  assert.deepEqual(stats, { rows: 4, noGeometry: 0, duplicates: 1 });
  assert.equal(market.zones.length, 1);
  assert.deepEqual(market.periods, [['2026-12-16T05:00:00Z', '2026-12-16T12:00:00Z'], ['2026-12-09T05:00:00Z', '2026-12-09T12:00:00Z'], ['2026-12-23T05:00:00Z', '2026-12-23T12:00:00Z']]);
  assert.equal(market.start, '2026-12-09T05:00:00Z');
  assert.equal(market.end, '2026-12-23T12:00:00Z');
});

test('drawnZones prefers the hinder zones and falls back to the work zones', () => {
  const zone = (/** @type {string} */ id, /** @type {string} */ type) => ({ id, type, labels: [], rings: [], areaM2: 1, centroid: /** @type {[number, number]} */ ([4, 51]) });

  assert.deepEqual(drawnZones({ id: 1, severe: false, zones: [zone('a', 'WerfZone'), zone('b', 'HinderZone')] }).map((z) => z.id), ['b']);
  assert.deepEqual(drawnZones({ id: 1, severe: false, zones: [zone('a', 'WerfZone')] }).map((z) => z.id), ['a']);
});

test('labelsOf gives every consequence of every zone once', () => {
  const hindrances = new Map();
  addZoneRows(hindrances, gipodBundle().hinder);

  assert.deepEqual(labelsOf(hindrances.get(21053759)), [
    'Beperkte doorgang voor voetgangers',
    'Geen doorgang voor fietsers',
    'Geen doorgang voor gemotoriseerd verkeer',
    'Handelaars moeilijk bereikbaar',
    'Geen doorgang voor voetgangers',
  ]);
});

test('longestChain joins parts that touch, in either direction, and leaves a loose part out', () => {
  const parts = [
    [[4.0, 51.0], [4.001, 51.0]],
    [[4.002, 51.0], [4.001, 51.0]],
    [[4.2, 51.2], [4.2001, 51.2]],
  ];

  const chain = longestChain(parts);

  assert.deepEqual(chain, [[4.0, 51.0], [4.001, 51.0], [4.002, 51.0]]);
  assert.ok(Math.abs(lengthM(chain) - 140) < 2, String(lengthM(chain)));
  assert.deepEqual(longestChain([]), []);
});

test('addDiversionRows keeps detours for motorised traffic, thinned to twelve points', () => {
  const { omleiding } = gipodBundle();
  const cyclistsOnly = { ...omleiding[0], properties: { ...omleiding[0].properties, DiversionId: 'x', Consequences: 'Omleiding (brom)fietsers' } };
  /** @type {Map<number, import('../src/gipod/detour.js').Diversion[]>} */
  const diversions = new Map();

  const used = addDiversionRows(diversions, [...omleiding, cyclistsOnly, omleiding[0]]);

  assert.equal(used, 2);
  const waas = diversions.get(20953382);
  assert.equal(waas?.length, 1);
  assert.ok((waas?.[0].line.length ?? 0) <= DETOUR_MAX_POINTS && (waas?.[0].line.length ?? 0) >= 2);
  assert.ok((waas?.[0].lengthM ?? 0) > 100);
});

test('detourOf writes a sentence and takes the longest line, whatever the order of the rows', () => {
  const short = { id: 'b', line: /** @type {[number, number][]} */ ([[4, 51], [4.001, 51]]), lengthM: 70 };
  const long = { id: 'a', line: /** @type {[number, number][]} */ ([[4, 51], [4.01, 51]]), lengthM: 700 };

  assert.deepEqual(detourOf(undefined), {});
  assert.deepEqual(detourOf([short]), { detour: 'Er is een omleiding voor gemotoriseerd verkeer.', detourGeom: short.line });
  assert.deepEqual(detourOf([short, long]), detourOf([long, short]));
  assert.equal(detourOf([short, long]).detourGeom, long.line);
  assert.match(detourOf([short, long]).detour ?? '', /^Er zijn 2 omleidingen/);
});
