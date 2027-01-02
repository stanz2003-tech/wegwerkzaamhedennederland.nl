import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annotateConsistency } from '../src/consistency.js';
import { buildItem, finalizeItem } from '../src/item.js';
import { createRoadCourses } from '../src/road-course.js';
import { loadTunnels } from '../src/tunnel-elsewhere.js';
import { createVild } from '../src/vild.js';
import { fixture, parseSnippet, VILD_SAMPLE } from './helpers.js';

const NOW_MS = Date.parse('2026-09-10T12:00:00Z');
/** No AlertC in these fixtures, so the VILD table is never consulted. */
const NO_VILD = { point: () => undefined, describe: () => undefined };

/**
 * The real Zwolle `carriagewayClosures` record (afsl.xml) with the publisher's text
 * replaced by the 's-Gravenhage wording: a local street whose comment names a motorway.
 * @param {string} src
 */
async function localStreetMentioningMotorway(src) {
  const [situation] = await parseSnippet(fixture('afsl.xml').replace('Gemeente Zwolle', src));
  situation.recs[0].comments = [
    { type: 'warning', text: 'A4 · Breedtebeperking < 2m' },
    { type: 'other', text: 'Vrachtverkeer > ? Ton, grote omleiding Snelweg A4zuid -> Zonweg' },
  ];
  const built = buildItem(situation, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
  assert.ok(built.item, 'fixture builds an item');
  return built.item;
}

const GEO = { straat: 'Binckhorstlaan', woonplaats: "'s-Gravenhage", gemeente: "'s-Gravenhage", prov: 'Zuid-Holland', provCode: 'PV28' };

test("a gemeente closure of a local street that mentions the A4 is lokaal and therefore dicht (NDW03_232949, Gemeente 's-Gravenhage)", async () => {
  // Arrange
  const item = await localStreetMentioningMotorway("Gemeente 's-Gravenhage");

  // Act
  finalizeItem(item, GEO, NOW_MS);

  // Assert
  assert.equal(item.props.road, undefined, 'the A4 is a landmark in the text, not the road');
  assert.equal(item.props.roadType, 'lokaal');
  assert.equal(item.props.imp, 'dicht', 'one carriageway on a local street: the street is closed');
  assert.equal(item.props.src, "Gemeente 's-Gravenhage");
  // the publisher's own short comment stays the title (with the place appended, as for every local item)
  assert.equal(item.props.title, "A4 · Breedtebeperking < 2m, 's-Gravenhage");
});

test('the same record published by Rijkswaterstaat keeps the A4 from its text: roadType A, imp rijbaan', async () => {
  const item = await localStreetMentioningMotorway('WNZ [RWS West-Nederland Zuid]');

  finalizeItem(item, GEO, NOW_MS);

  assert.equal(item.props.src, 'Rijkswaterstaat');
  assert.equal(item.props.road, 'A4');
  assert.equal(item.props.roadType, 'A');
  assert.equal(item.props.imp, 'rijbaan');
  assert.match(item.props.title, /^A4/);
});

test('a gemeente item that was not geocoded still never lands on a motorway — a gemeente does not manage the A4', async () => {
  const item = await localStreetMentioningMotorway("Gemeente 's-Gravenhage");

  finalizeItem(item, undefined, NOW_MS);

  assert.equal(item.props.road, undefined);
  assert.equal(item.props.roadType, 'lokaal');
});

test('a live measure gets no timeline: what the live feed publishes is in force now (RWS01_SM1174006_D2_WWA)', async () => {
  // The real shape: a closure record whose validPeriod — the planned slot — ended at 18:00, still in
  // the live feed at 18:04. With a timeline the site read "Geen hinder · buiten werktijden".
  const [situation] = await parseSnippet(fixture('afsl.xml'));
  const rec = situation.recs[0];
  rec.start = '2026-09-10T09:00:00Z';
  rec.end = undefined;
  rec.periods = [['2026-09-10T10:00:00Z', '2026-09-10T11:00:00Z']];
  const now = Date.parse('2026-09-10T11:04:00Z');
  const built = buildItem(situation, 'live', { vild: NO_VILD, nowMs: now });
  assert.ok(built.item, 'still published: the live feed says it is in force');

  finalizeItem(built.item, GEO, now);

  assert.equal(built.item.props.per, undefined);
  assert.equal(built.item.detail.periods, undefined);
  assert.equal(built.item.detail.tl, undefined);
  assert.equal(built.item.props.imp, 'dicht');
});

test('an opening without a VILD location gets the number and the name of the bridge (Haringvlietbrug, 2026-09-23)', async () => {
  const now = Date.parse('2026-09-08T15:55:00Z');
  const opening = async (vild, geo, bridge) => {
    const [situation] = await parseSnippet(fixture('bridge.xml').replaceAll('MOS01', 'ODS01'));
    const { item } = buildItem(situation, 'live', { vild, nowMs: now });
    assert.ok(item);
    const { props, detail } = finalizeItem(item, geo, now, { bridge });
    return [props.road, props.roadType, props.title, props.imp, detail.street];
  };
  const a29 = { straat: 'A29', gemeente: 'Hoeksche Waard', prov: 'Zuid-Holland', provCode: 'PV28' };
  const goudseweg = { straat: 'Goudseweg', woonplaats: 'Bodegraven', gemeente: 'Bodegraven-Reeuwijk', prov: 'Zuid-Holland', provCode: 'PV28' };

  assert.deepEqual(await opening(NO_VILD, a29, { road: 'A29', name: 'Haringvlietbrug' }), ['A29', 'A', 'A29 · Haringvlietbrug', 'dicht', undefined]);
  assert.deepEqual(await opening(NO_VILD, goudseweg, { road: 'N458' }), ['N458', 'N', 'N458 · Goudseweg, Bodegraven', 'dicht', undefined]);
  assert.deepEqual(await opening(NO_VILD, goudseweg, undefined), [undefined, 'lokaal', 'Goudseweg, Bodegraven', 'dicht', 'Goudseweg']);
  // A location of its own says the road; the register knows the name by which people call the bridge.
  const filed = { point: () => undefined, describe: () => ({ road: 'N207', from: 'Aarkanaal' }) };
  assert.deepEqual(await opening(filed, goudseweg, undefined), ['N207', 'N', 'N207 · Aarkanaal', 'dicht', undefined]);
  assert.deepEqual(await opening(filed, goudseweg, { road: 'N207', name: 'Zegerbrug' }), ['N207', 'N', 'N207 · Zegerbrug', 'dicht', undefined]);
  // The Lage Euvelgunnerbrug in Groningen: its own location says a street, the course of the N7 lies 14 metres beside it.
  const osloweg = { straat: 'Osloweg', woonplaats: 'Groningen', gemeente: 'Groningen', prov: 'Groningen', provCode: 'PV20' };
  const street = { point: () => undefined, describe: () => ({ road: 'x021', from: 'Lage Euvelgunnerbrug' }) };
  assert.deepEqual(await opening(street, osloweg, { road: 'N7' }), await opening(street, osloweg, undefined));
  assert.equal((await opening(street, osloweg, { road: 'N7' }))[0], undefined);
});

test('an opening is not in the road its nearest street is named after: the Botlekbrug beside the tunnel of the A15 (2027-01-02)', async () => {
  const now = Date.parse('2026-09-08T15:55:00Z');
  const rijkswegA15 = { straat: 'Rijksweg A15', woonplaats: 'Botlek Rotterdam', gemeente: 'Rotterdam', prov: 'Zuid-Holland', provCode: 'PV28' };
  // MOS01 reads "Rijkswaterstaat / NDW", which may name a motorway; ODS01 may not.
  for (const publisher of ['MOS01', 'ODS01']) {
    const opening = async (bridge) => {
      const [situation] = await parseSnippet(fixture('bridge.xml').replaceAll('MOS01', publisher));
      const { item } = buildItem(situation, 'live', { vild: NO_VILD, nowMs: now });
      assert.ok(item);
      const { props } = finalizeItem(item, rijkswegA15, now, { bridge });
      return [props.road, props.roadType, props.title, props.imp];
    };
    assert.deepEqual(await opening({ name: 'Botlekbrug' }), [undefined, 'lokaal', 'Botlekbrug, Botlek Rotterdam', 'dicht'], publisher);
    assert.deepEqual(await opening({ road: 'A15' }), ['A15', 'A', 'A15 · Rijksweg A15, Botlek Rotterdam', 'dicht'], publisher);
    assert.deepEqual(await opening(undefined), [undefined, 'lokaal', 'Rijksweg A15, Botlek Rotterdam', 'dicht'], publisher);
  }
});

test('a bridge for cyclists shuts no street for cars, and says which bridge it is (Ringersbrug in Alkmaar, 2027-01-02)', async () => {
  const now = Date.parse('2026-09-08T15:55:00Z');
  const opening = async (bridge) => {
    const [situation] = await parseSnippet(fixture('bridge.xml'));
    const { item } = buildItem(situation, 'live', { vild: NO_VILD, nowMs: now });
    assert.ok(item);
    return finalizeItem(item, { straat: 'Kanaalkade', woonplaats: 'Alkmaar', gemeente: 'Alkmaar' }, now, { bridge }).props;
  };
  const cyclists = await opening({ name: 'Ringersbrug', veh: ['bicycle', 'moped'] });
  assert.deepEqual([cyclists.title, cyclists.imp, cyclists.veh], ['Ringersbrug, Alkmaar', 'dicht', ['bicycle', 'moped']]);
  const everyone = await opening({ name: 'Friesebrug' });
  assert.deepEqual([everyone.title, everyone.imp, everyone.veh], ['Friesebrug, Alkmaar', 'dicht', undefined]);
});

test('a location in the table that is another place gives no number, no names and no direction (NDW03_658302, 2027-01-02)', async () => {
  // The Oude Spoorbaan in Leiderdorp, filed on the nearest point of the N445: "N445 · Hoogmade → Leiden".
  const table = { point: () => undefined, describe: () => ({ road: 'N445', from: 'Hoogmade', to: 'Leiden', dir: 'positive' }) };
  const spoorbaan = { straat: 'Oude Spoorbaan', woonplaats: 'Leiderdorp', gemeente: 'Leiderdorp' };
  const closure = async (courses, src = 'Gemeente Leiderdorp') => {
    const [situation] = await parseSnippet(fixture('afsl.xml').replace('Gemeente Zwolle', src));
    situation.recs[0].comments = [{ type: 'warning', text: 'Weg dicht in beide richtingen' }];
    const { item } = buildItem(situation, 'planning', { vild: table, nowMs: NOW_MS });
    assert.ok(item);
    item.geometry = { type: 'LineString', coordinates: [[4.53879, 52.17543], [4.53594, 52.17479], [4.53224, 52.17403], [4.53147, 52.17389]] };
    const { props, detail } = finalizeItem(item, spoorbaan, NOW_MS, { courses });
    return [props.road, props.roadType, props.title, detail.from, detail.to, detail.dir, detail.street];
  };
  const courses = createRoadCourses();
  assert.deepEqual(await closure(courses), [undefined, 'lokaal', 'Oude Spoorbaan, Leiderdorp', undefined, undefined, undefined, 'Oude Spoorbaan']);
  const asFiled = ['N445', 'N', 'N445 · Hoogmade → Leiden', 'Hoogmade', 'Leiden', 'positive', undefined];
  assert.deepEqual(await closure(courses, 'WNZ [RWS West-Nederland Zuid]'), asFiled, 'Rijkswaterstaat knows its own roads');
  assert.deepEqual(await closure(undefined), asFiled, 'without the course of the roads');
});

test('a street that turns out to be a numbered road stays shut for both directions (N710 Rietweg, September 2026)', async () => {
  // One closure record of a carriageway: in a street that is the street, on an N-road one direction of it.
  const closure = async (street, text) => {
    const [situation] = await parseSnippet(fixture('afsl.xml'));
    situation.recs[0].comments = text ? [{ type: 'warning', text }] : [];
    const { item } = buildItem(situation, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
    assert.ok(item);
    item.geometry = { type: 'LineString', coordinates: [[6.05836, 51.86021], [6.05922, 51.86021]] };
    const { props } = finalizeItem(item, { straat: street, woonplaats: 'Beek', gemeente: 'Berg en Dal' }, NOW_MS, { courses: createRoadCourses() });
    return [props.road, props.roadType, props.imp];
  };
  assert.deepEqual(await closure('Heerbaan'), ['N840', 'N', 'dicht'], 'nobody called it the N840');
  assert.deepEqual(await closure('N840'), ['N840', 'N', 'rijbaan']);
});

test('a planning item whose closure phase runs today is active, even when the main record lists no block today', async () => {
  // AND01_32A834BD256640AD8DAD3C850DA52ACC on 2026-09-23: the roadClosed record runs 14 Sep to
  // 9 Oct, the main record's blocks only start on 12 Oct. Reading the main record alone filed the
  // item under "gepland", off the map for "Nu".
  const [situation] = await parseSnippet(fixture('afsl.xml'));
  const main = situation.recs[0];
  main.start = '2026-09-01T05:00:00Z';
  main.end = '2026-10-30T15:00:00Z';
  main.periods = [['2026-10-12T05:00:00Z', '2026-10-30T15:00:00Z']];
  const closure = { ...main, id: `${main.id}_closure`, type: 'RoadOrCarriagewayOrLaneManagement', lane: 'roadClosed', start: '2026-09-01T05:00:00Z', end: '2026-10-09T15:00:00Z', periods: undefined, comments: [] };
  situation.recs.push(closure);

  const built = buildItem(situation, 'planning', { vild: NO_VILD, nowMs: NOW_MS });

  assert.equal(built.item?.state, 'active');
});

test('RWS title and from/to follow the direction of travel: real A27 twin closures (NLRWS_0005459577 / NLRWS_0005454210)', async () => {
  // actueel_beeld 2026-10-12: one lorry ban per carriageway between Werkendam and Avelingen.
  // AlertC primary = head (downstream), secondary = tail; the gml line runs tail → head.
  // 5459577: p=8318 Avelingen, s=8316 Werkendam, positive, line south → north = northbound.
  const situations = await parseSnippet(fixture('rws_direction.xml'));
  const now = Date.parse('2026-10-12T12:00:00Z');
  const vild = createVild(VILD_SAMPLE);
  const byId = Object.fromEntries(
    situations.map((s) => {
      const built = buildItem(s, 'live', { vild, nowMs: now });
      assert.ok(built.item, `${s.id} builds an item`);
      finalizeItem(built.item, undefined, now);
      return [s.id, built.item];
    }),
  );
  const north = byId.NLRWS_0005459577;
  const south = byId.NLRWS_0005454210;

  assert.equal(north.props.title, 'A27 · Werkendam → Industriegebied Avelingen');
  assert.equal(north.detail.from, 'Werkendam');
  assert.equal(north.detail.to, 'Industriegebied Avelingen');
  assert.equal(north.detail.dir, 'positive');
  assert.equal(south.props.title, 'A27 · Industriegebied Avelingen → Werkendam');
  assert.equal(south.detail.from, 'Industriegebied Avelingen');
  assert.equal(south.detail.to, 'Werkendam');
  // the line itself runs from → to: the northbound one starts in the south
  const [nStart, nEnd] = [north.geometry.coordinates[0], north.geometry.coordinates.at(-1)];
  assert.ok(nStart[1] < nEnd[1], 'northbound line starts at Werkendam (south)');
  const [sStart, sEnd] = [south.geometry.coordinates[0], south.geometry.coordinates.at(-1)];
  assert.ok(sStart[1] > sEnd[1], 'southbound line starts at Avelingen (north)');
});

test('Melvin\'s "Weg dicht in beide richtingen" without a closure record closes the street and is kept for the site (NDW03_615169, Delft)', async () => {
  // Arrange: the real Zwolle record, reduced to what the Delft situation publishes — a works record
  // with Melvin's label and a speed limit, no closure record.
  const [situation] = await parseSnippet(fixture('afsl.xml'));
  const [rec] = situation.recs;
  situation.recs = [
    { ...rec, type: 'MaintenanceWorks', lane: undefined, comments: [{ type: 'warning', text: 'Weg dicht in beide richtingen' }, { type: 'other', text: 'Werkvakken max 40 meter' }] },
    { ...rec, id: `${rec.id}_S`, type: 'SpeedManagement', lane: undefined, speed: 30, comments: [] },
  ];
  const built = buildItem(situation, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
  assert.ok(built.item);

  // Act
  const item = finalizeItem(built.item, GEO, NOW_MS);

  // Assert
  assert.equal(item.props.imp, 'dicht');
  assert.equal(item.detail.gevolg, 'Weg dicht in beide richtingen');
  assert.deepEqual(item.qa?.gevolg, { key: 'weg dicht in beide richtingen', text: 'Weg dicht in beide richtingen' });
  assert.equal(item.qa?.by, 'gevolg');
});

test('2026-12-24: the label on a melding for a whole calendar year with detour routes is no closure of a year (NDW03_663014, IJ-Tunnel)', async () => {
  const year = { start: '2025-12-31T23:00:00Z', end: '2026-12-30T23:00:00Z' };
  const built = async (window, withRoute = true) => {
    const [situation] = await parseSnippet(fixture('afsl.xml'));
    const [rec] = situation.recs;
    situation.recs = [
      { ...rec, ...window, periods: undefined, type: 'MaintenanceWorks', lane: undefined, comments: [{ type: 'warning', text: 'Weg dicht in beide richtingen' }] },
      ...(withRoute ? [{ ...rec, ...window, id: `${rec.id}_R`, periods: undefined, type: 'ReroutingManagement', rerouteType: 'useIntersectionOrJunction', lane: undefined, comments: [{ type: 'other', text: 'Prins Hendrikkade - S101' }] }] : []),
    ];
    const { item } = buildItem(situation, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
    assert.ok(item);
    return finalizeItem(item, GEO, NOW_MS);
  };
  const tunnel = await built(year);
  assert.equal(tunnel.props.imp, 'onbekend');
  assert.equal(tunnel.qa?.by, 'jaar');
  assert.equal(tunnel.detail.gevolg, 'Weg dicht in beide richtingen', 'the publisher\'s own word stays readable');
  // Without routes (Lopikerweg oost), or for any other run of a year and more, the label counts as before.
  assert.equal((await built(year, false)).props.imp, 'dicht');
  assert.equal((await built({ ...year, end: '2027-01-26T23:00:00Z' })).props.imp, 'dicht');
});

/**
 * Review 2026-10-16: a works record with Melvin's label, one working period and an umbrella over the
 * rest of the month, plus closure records built from the real Zwolle record (afsl.xml). NOW_MS
 * (10 September) lies after the working period, under the umbrella.
 */
async function umbrellaSituation({ label = true, closures }) {
  const [situation] = await parseSnippet(fixture('afsl.xml'));
  const [rec] = situation.recs;
  const window = { start: '2026-09-08T05:00:00Z', end: '2026-09-30T15:00:00Z' };
  const periods = [
    ['2026-09-08T05:00:00Z', '2026-09-30T15:00:00Z'],
    ['2026-09-09T05:00:00Z', '2026-09-09T14:00:00Z'],
  ];
  const comments = label ? [{ type: 'warning', text: 'Weg dicht in beide richtingen' }] : [];
  situation.recs = [
    { ...rec, ...window, periods, type: 'MaintenanceWorks', lane: undefined, comments },
    ...closures.map((c, i) => ({ ...rec, ...window, id: `${rec.id}_${i}`, comments: [], ...c })),
  ];
  const built = buildItem(situation, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
  assert.ok(built.item);
  return finalizeItem(built.item, GEO, NOW_MS);
}

/**
 * A Rijkswaterstaat planning parent as they file it: works and a detour, the closure only in words.
 * @param {{ road: string, start: string, end: string, carriageway?: string, comment: string, cause?: string }} o
 * @param {object} [known]
 */
async function rwsInWords({ road, start, end, carriageway, comment, cause }, known) {
  const [situation] = await parseSnippet(fixture('afsl.xml').replace('Gemeente Zwolle', 'ZN [RWS Zuid-Nederland]'));
  const [first] = situation.recs;
  const locs = first.locs.map((l) => ({ ...l, carriageway }));
  const works = { ...first, type: 'MaintenanceWorks', lane: undefined, vehicles: undefined, periods: undefined, start, end, locs, comments: [{ type: 'warning', text: comment }], causeDesc: cause };
  const detour = { id: 'detour', type: 'ReroutingManagement', roadNr: road, start, end, locs };
  const built = buildItem({ ...situation, recs: [works, detour] }, 'planning', { vild: NO_VILD, nowMs: Date.parse(start) });
  assert.ok(built.item, 'fixture builds an item');
  return finalizeItem(built.item, undefined, Date.parse(start), known);
}

test('2026-12-24: works on the connector to a closed N57 leave the A58 open; on the main carriageway they do not', async () => {
  // RWS01_SP465601_D2, the night of 28 September 2026: the A58 had two lanes open both ways.
  const night = { road: 'A58', start: '2026-09-28T19:00:00Z', end: '2026-09-29T04:00:00Z', comment: 'Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten.', cause: 'A58 verbindingsweg Middelburg' };
  const item = await rwsInWords({ ...night, carriageway: 'connectingCarriageway' });
  assert.equal(item.props.road, 'A58');
  assert.equal(item.props.imp, 'hinder');
  assert.equal((await rwsInWords({ ...night, carriageway: 'mainCarriageway' })).props.imp, 'dicht');
});

test('2027-01-02: a shut tunnel further on leaves this road open, and the words stay to be read (RWS01_SP469809, N62)', async () => {
  const sluiskil = { road: 'N62', start: '2027-01-11T20:00:00Z', end: '2027-05-09T03:00:00Z', comment: 'Westerscheldetunnel dicht. Verkeer wordt gedoseerd toegelaten middels blokrijden en/of wordt omgeleid via Antwerpen.' };
  assert.equal((await rwsInWords(sluiskil)).props.imp, 'rijbaan', 'without the register the words count');
  const { props, detail } = await rwsInWords(sluiskil, { tunnels: loadTunnels() });
  assert.equal(props.imp, 'hinder');
  assert.match(detail.desc, /^Westerscheldetunnel dicht\./);
  assert.equal(detail.tl, undefined, 'at every moment');
});

test('2026-12-24: a week of night closures in words is shut in the nights and not by day (RWS01_SP468734, A12)', async () => {
  const item = await rwsInWords({ road: 'A12', start: '2027-01-18T20:00:00Z', end: '2027-01-22T04:00:00Z', comment: 'De A12 is dicht. Er is een omleiding ingesteld.', cause: 'Zoekvenster A12 HRR nachtelijke afsluitingen' });
  assert.equal(item.props.imp, 'rijbaan');
  assert.deepEqual(item.detail.periods, [
    ['2027-01-18T20:00:00Z', '2027-01-19T04:00:00Z'],
    ['2027-01-19T20:00:00Z', '2027-01-20T04:00:00Z'],
    ['2027-01-20T20:00:00Z', '2027-01-21T04:00:00Z'],
    ['2027-01-21T20:00:00Z', '2027-01-22T04:00:00Z'],
  ]);
  assert.equal(item.detail.tl, undefined, 'the same verdict in every night');
});

test('review 2026-10-16: "weg dicht" + one working period + umbrella reads dicht after that period (Voorweg), and says so', async () => {
  const periods = [
    ['2026-09-08T05:00:00Z', '2026-09-30T15:00:00Z'],
    ['2026-09-09T05:00:00Z', '2026-09-09T14:00:00Z'],
  ];
  const closures = [{ lane: 'carriagewayClosures', periods }];
  const filled = await umbrellaSituation({ closures });
  assert.equal(filled.props.imp, 'dicht');
  assert.equal(filled.props.veh, undefined);
  assert.equal(filled.qa?.periode, true);
  // Without the label the umbrella stays unknown, as before.
  const plain = await umbrellaSituation({ label: false, closures });
  assert.equal(plain.props.imp, 'onbekend');
  assert.equal(plain.qa?.periode, undefined);
});

test('review 2026-10-16: an umbrella over a closure for only some vehicles is never filled — no "Geldt niet voor auto\'s" where it read "onduidelijk"', async () => {
  // The umbrella sits on a closure for heavy traffic; the closure for cars has no periods of its own and
  // only applies in the working period. Filling the umbrella with the heavy-traffic closure would tell
  // drivers the road is open to them after that period.
  const periods = [
    ['2026-09-08T05:00:00Z', '2026-09-30T15:00:00Z'],
    ['2026-09-09T05:00:00Z', '2026-09-09T14:00:00Z'],
  ];
  const item = await umbrellaSituation({
    closures: [
      { lane: 'carriagewayClosures', vehicles: ['lorry', 'bus', 'agriculturalVehicle'], periods },
      { lane: 'roadClosed', vehicles: ['car', 'bus', 'bicycle', 'lorry'], periods: undefined },
    ],
  });
  assert.equal(item.props.imp, 'onbekend');
  assert.equal(item.props.veh, undefined, 'unknown for every kind of traffic');
  assert.equal(item.qa?.periode, undefined);
});

// 2026-12-04: Search Console shows that people search for the street ("nedereindseweg nieuwegein
// afgesloten") and land on a gemeente page with 80 meldingen. The geocoded street was only used
// inside the title, where a publisher's own comment replaces it; a page per closed street needs
// the name itself.
test('a local melding carries its geocoded street in the detail', async () => {
  // Arrange
  const item = await localStreetMentioningMotorway("Gemeente 's-Gravenhage");

  // Act
  finalizeItem(item, GEO, NOW_MS);

  // Assert
  assert.equal(item.detail.street, 'Binckhorstlaan');
});

test('a melding on a numbered road carries no street: its road number already says where', async () => {
  // Arrange: the same record published by Rijkswaterstaat reads the A4 as its road.
  const item = await localStreetMentioningMotorway('Rijkswaterstaat');

  // Act
  finalizeItem(item, GEO, NOW_MS);

  // Assert
  assert.equal(item.props.road, 'A4');
  assert.equal(item.detail.street, undefined);
});

test('a melding that could not be geocoded carries no street', async () => {
  // Arrange
  const item = await localStreetMentioningMotorway("Gemeente 's-Gravenhage");

  // Act
  finalizeItem(item, undefined, NOW_MS);

  // Assert
  assert.equal(item.detail.street, undefined);
});

// 2026-12-24: the site opens the published route in Google Maps; it has to know when that route is
// not one for cars (src/detour.js).
test('the detail says whom the detour route is for, only when it is not for cars', async () => {
  const [situation] = await parseSnippet(fixture('rijbaan_omleiding.xml'));
  const nowMs = Date.parse('2026-10-15T12:00:00Z'); // days before this one starts
  const detailFor = (vehicles) => {
    const recs = situation.recs.map((r) => (r.type === 'ReroutingManagement' ? { ...r, vehicles } : r));
    const { item } = buildItem({ ...situation, recs }, 'planning', { vild: NO_VILD, nowMs });
    return finalizeItem(item, GEO, nowMs).detail;
  };
  assert.ok(detailFor(undefined).detourGeom);
  assert.equal('detourVeh' in detailFor(undefined), false);
  assert.equal('detourVeh' in detailFor(['car', 'lorry']), false);
  assert.deepEqual(detailFor(['bicycle']).detourVeh, ['bicycle']);
});

// Found by the review of 2026-12-24: the cycle path at Almkerk (N322) got the car route.
test('a cycle path that is shut gets the route for cyclists, not the one for cars before it', async () => {
  const route = (id, vehicle, lat) => `<sit:situationRecord xsi:type="sit:ReroutingManagement" id="${id}">
    ${vehicle ? `<sit:forVehiclesWithCharacteristicsOf><com:vehicleType>${vehicle}</com:vehicleType></sit:forVehiclesWithCharacteristicsOf>` : ''}
    <sit:alternativeRoute xsi:type="loc:LinearLocation"><loc:gmlLineString><loc:posList>${lat} 5.0 ${lat} 5.1</loc:posList></loc:gmlLineString></sit:alternativeRoute></sit:situationRecord>`;
  const closure = (vehicle) => `<sit:situation id="T"><sit:situationRecord xsi:type="sit:RoadOrCarriagewayOrLaneManagement" id="T_1">
    <sit:validity><com:validityTimeSpecification><com:overallStartTime>2026-10-20T06:00:00Z</com:overallStartTime><com:overallEndTime>2026-11-20T15:00:00Z</com:overallEndTime></com:validityTimeSpecification></sit:validity>
    <sit:locationReference xsi:type="loc:PointLocation"><loc:pointByCoordinates><loc:pointCoordinates><loc:latitude>51.8</loc:latitude><loc:longitude>4.96</loc:longitude></loc:pointCoordinates></loc:pointByCoordinates></sit:locationReference>
    ${vehicle ? `<sit:forVehiclesWithCharacteristicsOf><com:vehicleType>${vehicle}</com:vehicleType></sit:forVehiclesWithCharacteristicsOf>` : ''}
    <sit:roadOrCarriagewayOrLaneManagementType>roadClosed</sit:roadOrCarriagewayOrLaneManagementType></sit:situationRecord>
    ${route('T_2', '', 51.7)}${route('T_3', 'bicycle', 51.9)}</sit:situation>`;
  const nowMs = Date.parse('2026-10-15T12:00:00Z');
  const detailFor = async (vehicle) => {
    const [situation] = await parseSnippet(closure(vehicle));
    const { item } = buildItem(situation, 'planning', { vild: NO_VILD, nowMs });
    const { props, detail } = finalizeItem(item, GEO, nowMs);
    return [props.imp, props.veh, detail.detourGeom, detail.detourVeh];
  };
  assert.deepEqual(await detailFor('bicycle'), ['dicht', ['bicycle'], [[5, 51.9], [5.1, 51.9]], ['bicycle']]);
  assert.deepEqual(await detailFor(''), ['dicht', undefined, [[5, 51.7], [5.1, 51.7]], undefined], 'for all traffic: the route cars may follow');
});

// The review of 2026-12-25: the first route of a closure was 40 metres long, the one after it led around.
test('a route that leads nowhere is not published; the next one that does is', async () => {
  const [situation] = await parseSnippet(fixture('rijbaan_omleiding.xml'));
  const nowMs = Date.parse('2026-10-15T12:00:00Z');
  const real = situation.recs.find((r) => r.detourLine);
  const [lon, lat] = real.detourLine[0];
  const stub = { ...real, id: 'STUB', detourLine: [[lon, lat], [lon + 0.0005, lat]] };
  const detailWith = (...routes) => {
    const recs = [...situation.recs.filter((r) => r.type !== 'ReroutingManagement'), ...routes];
    const { item } = buildItem({ ...situation, recs }, 'planning', { vild: NO_VILD, nowMs });
    return finalizeItem(item, GEO, nowMs).detail;
  };
  assert.deepEqual(detailWith(stub, real).detourGeom, detailWith(real).detourGeom);
  const without = detailWith({ ...stub, vehicles: ['bicycle'] });
  assert.deepEqual(['detourGeom' in without, 'detourVeh' in without], [false, false]);
});

// The A20 at Maassluis, 23 September 2026: the exit is shut, and the way round is to turn at the next one: six
// kilometres over the A20 itself. The line of the melding is the A20, not the exit.
test('a route over the road itself stays when that road is not shut', async () => {
  const nowMs = Date.parse('2026-10-15T12:00:00Z');
  const detailFor = async (measure) => {
    const [situation] = await parseSnippet(`<sit:situation id="T"><sit:situationRecord xsi:type="sit:RoadOrCarriagewayOrLaneManagement" id="T_1">
      <sit:validity><com:validityTimeSpecification><com:overallStartTime>2026-10-20T06:00:00Z</com:overallStartTime><com:overallEndTime>2026-11-20T15:00:00Z</com:overallEndTime></com:validityTimeSpecification></sit:validity>
      <sit:locationReference xsi:type="loc:LinearLocation"><loc:gmlLineString><loc:posList>51.9 4.2 51.9 4.3</loc:posList></loc:gmlLineString></sit:locationReference>
      <sit:roadOrCarriagewayOrLaneManagementType>${measure}</sit:roadOrCarriagewayOrLaneManagementType></sit:situationRecord>
      <sit:situationRecord xsi:type="sit:ReroutingManagement" id="T_2">
      <sit:alternativeRoute xsi:type="loc:LinearLocation"><loc:gmlLineString><loc:posList>51.9 4.21 51.9 4.29</loc:posList></loc:gmlLineString></sit:alternativeRoute></sit:situationRecord></sit:situation>`);
    const { item } = buildItem(situation, 'planning', { vild: NO_VILD, nowMs });
    const { props, detail } = finalizeItem(item, GEO, nowMs);
    return [props.imp, detail.detourGeom];
  };
  assert.deepEqual(await detailFor('laneClosures'), ['hinder', [[4.21, 51.9], [4.29, 51.9]]]);
  assert.deepEqual(await detailFor('roadClosed'), ['dicht', undefined]);
});

test('a comment that is cut off in the title is in the description as a whole', async () => {
  const [situation] = await parseSnippet(fixture('afsl.xml'));
  const publish = (/** @type {string} */ text) => {
    const recs = situation.recs.map((r) => ({ ...r, comments: [{ type: 'warning', text }, { type: 'other', text: 'Nieuwe riolering.' }] }));
    const { item } = buildItem({ ...situation, recs }, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
    assert.ok(item);
    return finalizeItem(item, GEO, NOW_MS);
  };
  // Seen 2026-12-25: with the street in front the end of the sentence ("maandag t/m vrijdag") was published nowhere.
  const comment = 'De brandweer rijdt via het centrum, afsluitingen hier alleen in overleg en alleen op maandag t/m vrijdag na 16.00 uur';
  const cut = publish(comment);
  assert.match(cut.props.title, /…$/);
  assert.equal(cut.detail.desc, `${comment}\nNieuwe riolering.`);

  const whole = publish('Onderhoud aan de weg');
  assert.match(whole.props.title, /Onderhoud aan de weg/);
  assert.equal(whole.detail.desc, 'Nieuwe riolering.', 'a comment that is the title is not repeated');
});

test('contact details stay out of the title, the description, the detour and the quotes; the verdict still reads every word', async () => {
  const [situation] = await parseSnippet(fixture('afsl.xml'));
  // No closure record, only a detour: the publisher's sentence says the road is shut, and it holds a phone number.
  const { lane, vehicles, ...works } = situation.recs[0];
  const recs = [
    {
      ...works,
      type: 'MaintenanceWorks',
      causeDesc: 'Contactpersoon Jan Jansen',
      comments: [
        { type: 'warning', text: 'Jan Jansen, projectleider: 06-12345678' },
        { type: 'other', text: 'De weg is dicht, bel Jan Jansen op 06-12345678.\nNieuwe riolering.' },
      ],
    },
    { ...works, id: 'DET', type: 'ReroutingManagement', detour: 'Omleiding via de Dorpsstraat.\nVragen: jan@example.nl', comments: undefined },
  ];
  assert.ok(lane && !vehicles, 'the fixture is a closure for all traffic');
  const { item } = buildItem({ ...situation, recs }, 'planning', { vild: NO_VILD, nowMs: NOW_MS });
  assert.ok(item);
  finalizeItem(item, GEO, NOW_MS);
  annotateConsistency([item]);

  assert.equal(item.props.title, "Binckhorstlaan, 's-Gravenhage");
  // Without an address the cause is the next candidate for the title.
  const nowhere = buildItem({ ...situation, recs }, 'planning', { vild: NO_VILD, nowMs: NOW_MS }).item;
  assert.doesNotMatch(finalizeItem(nowhere, undefined, NOW_MS).props.title, /Jansen|Contact/);
  assert.equal(item.detail.desc, 'De weg is dicht.\nNieuwe riolering.');
  assert.equal(item.detail.detour, 'Omleiding via de Dorpsstraat.');
  assert.equal(item.props.imp, 'dicht', '"De weg is dicht" counts, whatever else the sentence holds');
  assert.deepEqual(item.detail.chk, [{ c: 'tekst-dicht', q: 'De weg is dicht.' }], 'the reason stays, without the rest of the sentence');
  assert.doesNotMatch(JSON.stringify([item.props, item.detail]), /Jansen|12345678|example/);
});

/**
 * A gemeente melding of four weeks: works with their own words, and the measures of the data.
 * @param {{ comment: string, measures: object[], periods?: [string, string][], role?: 'planning'|'live', road?: string }} o
 * @param {object} [known]
 */
async function inTheirWords({ comment, measures, periods, role = 'planning', road }, known) {
  const [situation] = await parseSnippet(fixture('afsl.xml').replace('Gemeente Zwolle', road ? 'Provincie Overijssel' : 'Gemeente Zwolle'));
  const [first] = situation.recs;
  const base = { ...first, lane: undefined, vehicles: undefined, comments: [], start: '2027-01-04T06:00:00Z', end: '2027-01-29T15:00:00Z', roadNr: road };
  const works = { ...base, type: 'MaintenanceWorks', periods, comments: [{ type: 'warning', text: comment }] };
  situation.recs = [works, ...measures.map((m, i) => ({ ...base, id: `${first.id}_${i}`, periods: undefined, ...m }))];
  const nowMs = Date.parse('2027-01-05T09:00:00Z');
  const built = buildItem(situation, role, { vild: NO_VILD, nowMs });
  assert.ok(built.item, 'fixture builds an item');
  const item = finalizeItem(built.item, GEO, nowMs, known);
  annotateConsistency([item]);
  return item;
}
const SPEED_30 = { type: 'SpeedManagement', speedType: 'speedRestrictionInOperation', speed: 30 };
const SHUT = { type: 'RoadOrCarriagewayOrLaneManagement', lane: 'roadClosed' };

test('2027-01-02: "Weg dicht voor fietsers" leaves the verdict for cars, and names who is shut out', async () => {
  const { props, detail } = await inTheirWords({ comment: 'Weg dicht voor fietsers en voetgangers', measures: [SPEED_30] });
  assert.equal(props.imp, 'hinder');
  assert.deepEqual(props.ban, ['bicycle']);
  assert.deepEqual(detail.chk, [{ c: 'tekst-groep', q: 'Weg dicht voor fietsers en voetgangers' }]);
  assert.equal((await inTheirWords({ comment: 'Voetpad gestremd', measures: [SPEED_30] })).props.ban, undefined);
});

test('2027-01-02: "Weg gestremd" over a speed limit is no "Doorrijden mogelijk" any more, and no "Weg dicht" either', async () => {
  const { props, detail } = await inTheirWords({ comment: 'Weg gestremd ter hoogte van nummer 11', measures: [SPEED_30] });
  assert.equal(props.imp, 'onbekend');
  assert.equal(props.spd, 30, 'what the data does say stays');
  assert.deepEqual(detail.chk, [{ c: 'tekst-sluit', q: 'Weg gestremd ter hoogte van nummer 11' }]);
  assert.equal((await inTheirWords({ comment: 'Voetpad gestremd', measures: [SPEED_30] })).props.imp, 'hinder');
  // The data shuts it already: nothing to add.
  const shut = await inTheirWords({ comment: 'Weg gestremd ter hoogte van nummer 11', measures: [SHUT] });
  assert.equal(shut.props.imp, 'dicht');
  assert.equal(shut.detail.chk, undefined);
});

test('the words do not say in which phase the street is shut: then no phase reads as open', async () => {
  const phases = [{ ...SPEED_30, end: '2027-01-15T15:00:00Z' }, { ...SPEED_30, vehicles: ['lorry'], start: '2027-01-15T15:00:00Z' }];
  const comment = 'Tijdens een van de fases is de straat volledig gestremd';
  const plain = await inTheirWords({ comment: 'Werk in twee fases', measures: phases });
  assert.ok(plain.detail.tl, 'two verdicts after each other');
  const { props, detail } = await inTheirWords({ comment, measures: phases });
  assert.equal(props.imp, 'onbekend');
  assert.equal(detail.tl, undefined);
});

test('hours that stand in the words only: shut for the whole time, and "niet de hele tijd" (Spoorbaanweg, until 2030)', async () => {
  const comment = 'Gesloten verklaring Molenweg van ma t/m vr vanaf 16.00 uur tot 18.30 uur muv ontheffingshouders en hulpdiensten';
  const { props, detail } = await inTheirWords({ comment, measures: [SHUT] });
  assert.equal(props.imp, 'dicht', 'words never open a road');
  assert.equal(props.per, true);
  assert.equal(detail.periods, undefined, 'no hours of our own making');
  assert.deepEqual(detail.chk, [{ c: 'tekst-soms', q: comment }]);

  const blocks = [['2027-01-05T15:00:00Z', '2027-01-05T17:30:00Z'], ['2027-01-06T15:00:00Z', '2027-01-06T17:30:00Z']];
  const known = await inTheirWords({ comment, measures: [SHUT], periods: blocks });
  assert.equal(known.detail.periods.length, 2);
  assert.equal(known.detail.chk, undefined, 'the data has the hours');

  // What the live feed publishes is in force now.
  const live = await inTheirWords({ comment, measures: [SHUT], role: 'live' });
  assert.equal(live.props.per, undefined);
  assert.deepEqual(live.detail.chk, [{ c: 'tekst-soms', q: comment }]);
});

test('on a numbered road the name of a bridge in it counts (RWS01_SP470475_D2, N764)', async () => {
  const melding = { comment: 'Molenbrug dicht', measures: [SPEED_30], road: 'N764' };
  const seen = [];
  const { props, detail } = await inTheirWords(melding, { bridgesIn: (road) => (seen.push(road), ['Molenbrug']) });
  assert.deepEqual(seen, ['N764']);
  assert.equal(props.road, 'N764');
  assert.equal(props.imp, 'onbekend');
  assert.deepEqual(detail.chk, [{ c: 'tekst-sluit', q: 'Molenbrug dicht' }]);
  assert.equal((await inTheirWords(melding)).props.imp, 'hinder', 'no bridge of that name in this road');
});
