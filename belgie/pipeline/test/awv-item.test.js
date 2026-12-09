import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detoursByInname } from '../src/awv/detour.js';
import { acceptInname, buildAwvItem, detourOfInname, innameIdOf, kindLine, measuresLine, roadOfInname } from '../src/awv/item.js';
import { defaultRoadLookup } from '../src/wegen/index.js';

/** Real cut of `awv:Werf_Innames` and `awv:Werf_Lokale_omleidingen`, 2026-12-08 23:35 Belgian time. */
const INNAMES = JSON.parse(readFileSync(new URL('./fixtures/awv-innames.json', import.meta.url), 'utf8')).features;
const DETOURS = JSON.parse(readFileSync(new URL('./fixtures/awv-omleidingen.json', import.meta.url), 'utf8')).features;
const NOW_MS = Date.parse('2026-12-08T22:35:41Z');
const DAY_MS = 86_400_000;

const real = (shortId) => structuredClone(INNAMES.find((f) => f.id.startsWith(`Werf_Innames.${shortId}`)));
const withProps = (feature, properties) => ({ ...feature, properties: { ...feature.properties, ...properties } });
const ctx = (extra = {}) => ({ nowMs: NOW_MS, roads: defaultRoadLookup(), detours: detoursByInname(DETOURS), ...extra });
const build = (shortId, properties = {}, extra = {}) => buildAwvItem(withProps(real(shortId), properties), ctx(extra));

/** A road lookup that knows every road and answers a match with a fixed hit. */
function stubRoads(hit) {
  /** @type {object[]} */
  const asked = [];
  return { asked, info: () => ({}), matchRoad: (g) => (asked.push(g), hit && { part: 'main', along: 1, towards: () => 'Leuven', ...hit }) };
}

// ---- status ----

for (const [shortId, status] of [['62bcf27e', 'Geannuleerd'], ['aa696807', 'NietConcreetGepland'], ['205062c6', 'Uitgevoerd'], ['82cfd3d8', 'InOpmaak']]) {
  test(`a real inname with status ${status} is never published`, () => {
    const feature = real(shortId);

    assert.equal(feature.properties.Status, status);
    assert.deepEqual(buildAwvItem(feature, ctx()), { skip: 'status', unknown: [] });
  });
}

for (const [shortId, status, state] of [['3d61e11b', 'InUitvoering', 'active'], ['082f9744', 'ConcreetVoorUitvoering', 'active'], ['4215c3c9', 'ConcreetGepland', 'active'], ['76a47950', 'ConcreetVoorUitvoering', 'upcoming']]) {
  test(`a real inname with status ${status} is published as ${state}`, () => {
    const feature = real(shortId);

    const { item } = buildAwvItem(feature, ctx());

    assert.equal(feature.properties.Status, status);
    assert.equal(item.state, state);
    assert.equal(item.role, 'planning');
  });
}

test('a status nobody decided on is not published and comes back as "unknownStatus"', () => {
  assert.deepEqual(build('3d61e11b', { Status: 'Gepland' }), { skip: 'unknownStatus', unknown: [] });
  assert.deepEqual(build('3d61e11b', { Status: null }), { skip: 'unknownStatus', unknown: [] });
});

// ---- real innames ----

test('a closed carriageway of the N146 in Hoogstraten: afsluiting, rijbaan, with the detour for all traffic', () => {
  const { item, unknown } = build('b675b49e', {}, { gemeenteOf: () => ({ naam: 'Hoogstraten', prov: 'Antwerpen', provCode: 'BE-VAN' }) });

  assert.deepEqual(unknown, []);
  assert.deepEqual(item.props, {
    id: 'AWV_56618_b675b49e',
    cat: 'afsluiting',
    sub: 'carriagewayClosures',
    sev: 2,
    title: 'Hoogstraten N146 rijbaan schuin verbreden zodat borduurs/klinkers niet meer uit gereden worden.',
    road: 'N146',
    roadType: 'N',
    gemeente: 'Hoogstraten',
    prov: 'Antwerpen',
    start: '2026-11-22T23:00:00Z',
    end: '2027-02-26T22:59:00Z',
    closed: true,
    src: 'Agentschap Wegen en Verkeer',
    imp: 'rijbaan',
  });
  assert.equal(item.id, 'AWV_56618_b675b49e');
  assert.equal(item.cat, 'afsluiting');
  assert.equal(item.gipodId, 21003461);
  assert.equal(item.provCode, 'BE-VAN');
  // A line of no length in the layer: a point on the map.
  assert.deepEqual(item.geometry, { type: 'Point', coordinates: [4.70398, 51.45794] });
  assert.deepEqual(item.mid, [4.70398, 51.45794]);
  assert.equal(item.detail.desc, 'Soort werk: structureel onderhoud (andere)');
  assert.equal(item.detail.detour, 'Er is een omleiding voor alle verkeer.');
  assert.equal(item.detail.upd, '2026-11-17T07:21:00Z');
  assert.ok(item.detail.detourGeom.length >= 2 && item.detail.detourGeom.length <= 12);
  assert.ok(item.detail.detourGeom.every(([lon, lat]) => Math.abs(lon - 4.7) < 0.1 && Math.abs(lat - 51.46) < 0.1));
});

test('a closed ramp of the E403 (Ident8 A0171031) is hindrance with sub "sideCarriagewayClosed", not a closed motorway', () => {
  const { item } = build('76a47950');

  assert.equal(real('76a47950').properties.Innametypes, 'Volledige rijbaan');
  assert.deepEqual([item.cat, item.props.imp, item.props.sub, item.props.closed, item.props.sev], ['werk', 'hinder', 'sideCarriagewayClosed', undefined, 1]);
  assert.deepEqual([item.props.road, item.props.roadType], ['E403', 'E']);
  assert.equal(item.props.start, '2026-12-23T20:00:00Z');
  assert.equal(item.detail.to, undefined);
});

test('two lanes of the A12 towards Brussels: lc 2, one lane open, direction from the carriageway', () => {
  const { item } = build('4c6b9992');

  assert.equal(real('4c6b9992').properties.Ident8, 'A0120002');
  assert.deepEqual([item.props.road, item.props.roadType, item.props.imp, item.props.sub, item.props.lc], ['A12', 'A', 'hinder', 'laneClosures', 2]);
  assert.deepEqual(item.detail.lanes, { closed: 2, open: 1 });
  assert.equal(item.detail.to, 'Brussel');
  assert.equal(item.detail.desc, 'Soort werk: opmetingen en inspecties (bermen, kunstwerken, rijbaan excl. riolering)\nMaatregelen: doorgang: 1 rijstrook; snelheidsbeperking');
});

test('hard shoulder and verge with a speed limit on the E313: hindrance because of the limit, towards Hasselt', () => {
  const { item } = build('082f9744');

  assert.deepEqual([item.props.road, item.props.imp, item.props.sub, item.props.lc], ['E313', 'hinder', 'speedRestrictionInOperation', undefined]);
  assert.equal(item.props.start, '2026-12-07T06:00:00Z');
  assert.equal(item.props.end, '2026-12-18T17:00:00Z');
  assert.equal(item.detail.to, 'Hasselt');
});

test('summer time: an inname that starts on 21 April at midnight starts at 22:00 UTC the day before', () => {
  const { item } = build('460bc0c5');

  assert.equal(real('460bc0c5').properties.Inname_van_datum, '2026-04-21T00:00:00');
  assert.equal(item.props.start, '2026-04-20T22:00:00Z');
  assert.equal(item.props.end, '2026-12-30T23:00:00Z');
});

test('an inname without lanes, measures, road number and GIPOD id is "onbekend" and still complete', () => {
  const { item } = build('5f6ae1a1');

  assert.deepEqual(item, {
    id: 'AWV_39855_5f6ae1a1',
    role: 'planning',
    state: 'active',
    cat: 'werk',
    geometry: item.geometry,
    mid: item.mid,
    props: { id: 'AWV_39855_5f6ae1a1', cat: 'werk', sub: 'maintenanceWork', sev: 1, title: 'R0_GEOSONDA_grondsondering Rà', start: '2021-11-20T23:00:00Z', end: '2026-12-30T23:00:00Z', src: 'Agentschap Wegen en Verkeer', imp: 'onbekend' },
    detail: { id: 'AWV_39855_5f6ae1a1', desc: 'Soort werk: opmetingen en inspecties (bermen, kunstwerken, rijbaan excl. riolering)', src: 'Agentschap Wegen en Verkeer', upd: '2026-11-04T14:00:00Z' },
  });
});

test('a ramp of the E17 without GIPOD id carries no gipodId; a cycle path is hindrance for cyclists', () => {
  const ramp = build('48bebbea').item;
  const cyclePath = build('3d61e11b').item;

  assert.equal('gipodId' in ramp, false);
  assert.deepEqual([ramp.props.road, ramp.props.sub], ['E17', 'sideCarriagewayClosed']);
  assert.equal(ramp.detail.detour, 'Er is een omleiding voor voertuigen tot 3,5 ton, voertuigen boven 3,5 ton, voertuigen boven 7,5 ton.');
  assert.deepEqual([cyclePath.props.road, cyclePath.props.imp, cyclePath.props.veh, cyclePath.props.sub], ['N8', 'hinder', ['bicycle'], 'cyclePathWorks']);
});

test('a description of several lines: the first line is the title, the whole text the description', () => {
  const { item } = build('34643e64');

  assert.equal(item.props.title, 'Structureel onderhoud - Herstelling betonplaten');
  assert.equal(item.state, 'upcoming');
  assert.equal(item.geometry.type, 'MultiLineString');
  assert.equal(item.geometry.coordinates.length, 2);
  assert.deepEqual(item.detail.desc.split('\n').slice(0, 2), ['Structureel onderhoud - Herstelling betonplaten', 'N5 Waterloosesteenweg te Sint-Genesius-Rode']);
  assert.match(item.detail.desc, /\nSoort werk: structureel onderhoud \(rijbaan excl\. riolering\)\nMaatregelen: doorgang: 1 rijstrook; snelheidsbeperking$/);
});

test('no item value is null or undefined and coordinates have five decimals', () => {
  for (const feature of INNAMES) {
    const { item } = buildAwvItem(feature, ctx());
    if (!item) continue;
    assert.doesNotMatch(JSON.stringify(item), /null/);
    assert.ok(JSON.stringify(item.geometry.coordinates).match(/-?\d+\.\d+/g).every((n) => n.split('.')[1].length <= 5));
  }
});

// ---- road and direction ----

test('roadOfInname: Ident8 → road on the signs; ramps are "side"; B- and T-roads and roads without a page give nothing', () => {
  const roads = defaultRoadLookup();

  assert.deepEqual(roadOfInname('N3680001', roads), { road: 'N368', type: 'N', dir: 1, part: 'main' });
  assert.deepEqual(roadOfInname('A0100002', roads), { road: 'E40', type: 'E', dir: 2, part: 'main' });
  assert.deepEqual(roadOfInname('A0171031', roads), { road: 'E403', type: 'E', dir: 1, part: 'side' });
  assert.deepEqual(roadOfInname('R1a2', roads), { road: 'R1', type: 'R', part: 'main' });
  assert.deepEqual(roadOfInname(' r1t2 ', roads), { road: 'R1', type: 'R', part: 'main' });
  for (const none of ['B4010001', 'T0010001', null, undefined, '', 'N9990001', 'X1a2', 42]) assert.equal(roadOfInname(none, roads), undefined, String(none));
});

test('a line drawn against the traffic of a motorway carriageway is turned round and gets its direction', () => {
  const feature = real('4c6b9992');
  const same = buildAwvItem(feature, ctx({ roads: stubRoads({ road: 'A12', along: 1 }) })).item;
  const against = buildAwvItem(feature, ctx({ roads: stubRoads({ road: 'A12', along: -1 }) })).item;

  assert.deepEqual(against.geometry.coordinates, [...same.geometry.coordinates].reverse());
  assert.deepEqual(against.mid, same.mid);
  assert.equal(same.detail.to, 'Leuven');
  assert.equal(against.detail.to, 'Leuven');
});

test('on an N-road the last digit of Ident8 tells the side: 2 drives against the stored line; no direction name', () => {
  const dir2 = real('34643e64');
  const dir1 = withProps(dir2, { Ident8: 'N0050001' });
  const drawnWithLine = stubRoads({ road: 'N5', along: 1 });
  const plain = buildAwvItem(dir1, ctx({ roads: drawnWithLine })).item;

  const turned = buildAwvItem(dir2, ctx({ roads: drawnWithLine })).item;

  assert.deepEqual(turned.geometry.coordinates, plain.geometry.coordinates.map((line) => [...line].reverse()));
  assert.equal(turned.detail.to, undefined);
  assert.equal(plain.detail.to, undefined);
});

test('the line is left as drawn when the match is another road, a ramp or says nothing about direction', () => {
  const feature = real('4c6b9992');
  const asDrawn = buildAwvItem(feature, ctx({ roads: stubRoads(undefined) })).item;

  for (const hit of [{ road: 'R0', along: -1 }, { road: 'A12', along: -1, part: 'side' }, { road: 'A12', along: 0 }]) {
    const item = buildAwvItem(feature, ctx({ roads: stubRoads(hit) })).item;
    assert.deepEqual(item.geometry, asDrawn.geometry);
    assert.equal(item.detail.to, undefined);
  }
});

test('points and ramps are not laid over the road lines at all', () => {
  const point = stubRoads({ road: 'N146', along: -1 });
  const ramp = stubRoads({ road: 'E403', along: -1 });

  buildAwvItem(real('b675b49e'), ctx({ roads: point }));
  buildAwvItem(real('76a47950'), ctx({ roads: ramp }));

  assert.deepEqual(point.asked, []);
  assert.deepEqual(ramp.asked, []);
});

test('a closed carriageway under a loose road code ("R1t2", the Kennedytunnel) stays a closed carriageway', () => {
  const { item } = build('8a6bc0ee', { Ident8: 'R1t2', Innametypes: 'Volledige rijbaan', Milderende_maatregelen: 'Omleidingen: alle' });

  assert.deepEqual([item.props.road, item.cat, item.props.imp, item.props.closed, item.props.sub], ['R1', 'afsluiting', 'rijbaan', true, 'carriagewayClosures']);
});

// ---- window, ids, geometry ----

test('ended more than an hour ago, starting after 30 days, or without a start: not published', () => {
  const feature = real('3d61e11b');
  const local = (ms) => new Date(ms + 3_600_000).toISOString().slice(0, 19); // winter time

  assert.equal(acceptInname(withProps(feature, { Inname_tot_datum: local(NOW_MS - 2 * 3_600_000) }), NOW_MS).skip, 'ended');
  assert.equal(acceptInname(withProps(feature, { Inname_tot_datum: local(NOW_MS - 1_800_000) }), NOW_MS).state, 'active');
  assert.equal(acceptInname(withProps(feature, { Inname_van_datum: local(NOW_MS + 31 * DAY_MS), Inname_tot_datum: local(NOW_MS + 40 * DAY_MS) }), NOW_MS).skip, 'future');
  assert.equal(acceptInname(withProps(feature, { Inname_van_datum: local(NOW_MS + 29 * DAY_MS), Inname_tot_datum: local(NOW_MS + 40 * DAY_MS) }), NOW_MS).state, 'upcoming');
  assert.equal(acceptInname(withProps(feature, { Inname_van_datum: null }), NOW_MS).skip, 'invalid');
  assert.equal(acceptInname(withProps(feature, { Inname_van_datum: 'binnenkort' }), NOW_MS).skip, 'invalid');
});

test('an inname without end date is open ended', () => {
  const { item } = build('3d61e11b', { Inname_tot_datum: null });

  assert.equal(item.state, 'active');
  assert.equal('end' in item.props, false);
});

test('without Werf_ID or feature id there is no stable item id: skipped as "noid"', () => {
  assert.equal(build('3d61e11b', { Werf_ID: null }).skip, 'noid');
  assert.equal(buildAwvItem({ ...real('3d61e11b'), id: undefined }, ctx()).skip, 'noid');
  assert.equal(buildAwvItem(undefined, ctx()).skip, 'unknownStatus');
});

test('innameIdOf strips the layer name from the feature id', () => {
  assert.equal(innameIdOf({ id: 'Werf_Innames.b675b49e-0000' }), 'b675b49e-0000');
  assert.equal(innameIdOf({ id: 'abc' }), 'abc');
  assert.equal(innameIdOf({ id: 12 }), '');
  assert.equal(innameIdOf(null), '');
});

test('geometry that is missing or outside Belgium gives no item; a LineString and a Point are accepted', () => {
  const feature = real('3d61e11b');

  assert.equal(buildAwvItem({ ...feature, geometry: null }, ctx()).skip, 'nogeom');
  assert.equal(buildAwvItem({ ...feature, geometry: { type: 'Polygon', coordinates: [] } }, ctx()).skip, 'nogeom');
  assert.equal(buildAwvItem({ ...feature, geometry: { type: 'Point', coordinates: [4.4, 51.2] } }, ctx()).skip, 'nogeom');
  assert.equal(buildAwvItem({ ...feature, geometry: { type: 'Point', coordinates: [48443, 171813] } }, ctx()).item.geometry.type, 'Point');
  assert.equal(buildAwvItem({ ...feature, geometry: { type: 'MultiPoint', coordinates: [[48443, 171813]] } }, ctx()).item.geometry.type, 'Point');
  assert.equal(buildAwvItem({ ...feature, geometry: { type: 'LineString', coordinates: [[48443, 171813], [48543, 171813]] } }, ctx()).item.geometry.type, 'LineString');
});

// ---- texts ----

test('without a description the title is road and municipality, or "Wegenwerken"', () => {
  const gemeenteOf = () => ({ naam: 'Ieper' });

  assert.equal(build('3d61e11b', { Omschrijving: null }, { gemeenteOf }).item.props.title, 'N8 · Ieper');
  assert.equal(build('3d61e11b', { Omschrijving: '  ', Ident8: null }).item.props.title, 'Wegenwerken');
});

test('phone numbers and e-mail addresses never reach the item', () => {
  const { item } = build('3d61e11b', { Omschrijving: 'Herstelling voegen N8\nContact werfleider: 0470 12 34 56 of jan.peeters@example.be\nDuur: drie weken' });

  const json = JSON.stringify(item);
  assert.equal(item.props.title, 'Herstelling voegen N8');
  assert.doesNotMatch(json, /0470|example\.be|@/);
  assert.match(item.detail.desc, /Duur: drie weken/);
});

test('a title is cut at 120 characters and the full text kept as description', () => {
  const long = `Vernieuwen van de toplaag ${'en de onderlaag '.repeat(12)}van de rijbaan`;

  const { item } = build('3d61e11b', { Omschrijving: long });

  assert.ok(item.props.title.length <= 120 && item.props.title.endsWith('…'));
  assert.ok(item.detail.desc.startsWith(long));
});

test('kindLine: the kind of work with at most three objects, "Mobiel" left out', () => {
  assert.equal(kindLine('(Her)aanleg - Rijbaan incl. riolering'), 'Soort werk: (her)aanleg (rijbaan incl. riolering)');
  assert.equal(kindLine('Structureel onderhoud - Bomen - Mobiel'), 'Soort werk: structureel onderhoud (bomen)');
  assert.equal(kindLine('(Her)aanleg - Afschermende constructies, Bermen, Bomen, Kunstwerken'), 'Soort werk: (her)aanleg');
  assert.equal(kindLine('Herstelling'), 'Soort werk: herstelling');
  assert.equal(kindLine(null), undefined);
  assert.equal(kindLine(' '), undefined);
});

test('measuresLine: the measures as published, "1 rijstroken" made singular', () => {
  assert.equal(measuresLine(['Doorgang: 1 rijstroken versmald', 'Snelheidsbeperking']), 'Maatregelen: doorgang: 1 rijstrook versmald; snelheidsbeperking');
  assert.equal(measuresLine(['Doorgang: 11 rijstroken']), 'Maatregelen: doorgang: 11 rijstroken');
  assert.equal(measuresLine([]), undefined);
});

test('detourOfInname: who the detour is for comes from the measures, the line from the detour layer', () => {
  const line = [[4.7, 51.4], [4.71, 51.41]];
  const drawn = [{ id: 'a', line, lengthM: 1300 }];

  assert.deepEqual(detourOfInname(['alle'], drawn), { detour: 'Er is een omleiding voor alle verkeer.', detourGeom: line });
  assert.deepEqual(detourOfInname(['>3,5t', 'fietsers'], undefined), { detour: 'Er is een omleiding voor voertuigen boven 3,5 ton, fietsers.', detourGeom: undefined });
  assert.deepEqual(detourOfInname([], drawn), { detour: 'Er is een omleiding voor gemotoriseerd verkeer.', detourGeom: line });
  assert.deepEqual(detourOfInname([], undefined), {});
});

// ---- detours ----

test('detours: only what cars may follow, one line of at most 12 points in WGS84 per row', () => {
  const byInname = detoursByInname(DETOURS);
  // Inname 54080781… has a detour for cyclists and one for motorised traffic.
  const mixed = [...byInname.entries()].find(([id]) => id.startsWith('54080781'))[1];

  assert.equal(DETOURS.length, 5);
  assert.equal(DETOURS.filter((f) => f.properties.Type_weggebruiker === 'FIETSERS').length, 1);
  assert.equal(byInname.size, 4);
  assert.equal(mixed.length, 1);
  for (const list of byInname.values()) {
    for (const d of list) {
      assert.ok(d.line.length >= 2 && d.line.length <= 12);
      assert.ok(d.line.every(([lon, lat]) => lon > 2.5 && lon < 6 && lat > 50.6 && lat < 51.6));
      assert.ok(d.lengthM > 50);
    }
  }
});

test('detours: rows without inname, for cyclists only, without usable line or listed twice are left out', () => {
  const row = (id, properties, geometry = { type: 'LineString', coordinates: [[150000, 200000], [150500, 200000]] }) => ({ id, properties: { Inname_ID: 'x', Type_weggebruiker: 'ALLE_WEGGEBRUIKERS', ...properties }, geometry });

  const byInname = detoursByInname([
    row('a', {}),
    row('a', {}),
    row('b', { Type_weggebruiker: 'FIETSERS' }),
    row('c', { Type_weggebruiker: 'GEMOTORISEERD_VERKEER_MEER_DAN_3500kg,GEMOTORISEERD_VERKEER_MEER_DAN_7500kg' }),
    row('d', { Type_weggebruiker: 'GEMOTORISEERD_VERKEER_MINDER_DAN_3500kg,FIETSERS', Inname_ID: 'y' }),
    row('e', { Inname_ID: null }),
    row('f', {}, null),
    row('g', {}, { type: 'MultiLineString', coordinates: [[[4.4, 51.2], [4.5, 51.2]], 'x'] }),
    row('h', { Type_weggebruiker: null }),
    null,
  ]);

  assert.deepEqual([...byInname.keys()], ['x', 'y']);
  assert.deepEqual(byInname.get('x').map((d) => d.id), ['a']);
  assert.ok(Math.abs(byInname.get('x')[0].lengthM - 500) <= 2);
  assert.equal(byInname.get('y')[0].line.length, 2);
});
