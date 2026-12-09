import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lambert72ToWgs84 } from '../src/geo/lambert72.js';
import { parseVcFeed } from '../src/verkeerscentrum/parse.js';
import { el, feedXml, readVcFixture, recordXml, situationXml, streamOf } from './fixtures/vc-xml.js';

/** @param {string} xml @param {number} [chunkSize] */
async function parse(xml, chunkSize) {
  /** @type {import('../src/verkeerscentrum/parse.js').VcSituation[]} */
  const situations = [];
  const result = await parseVcFeed(streamOf(xml, chunkSize), (s) => situations.push(s));
  return { ...result, situations, byId: new Map(situations.map((s) => [s.id, s])) };
}

test('reads the publication time and every situation of the real feed cut (2026-12-07)', async () => {
  const { publicationTime, count, situations } = await parse(readVcFixture());

  assert.equal(publicationTime, '2026-12-07T21:06:02.205+01:00');
  assert.equal(count, 9);
  assert.deepEqual(
    situations.map((s) => s.id),
    ['EVT22582104', 'EVT22485646', 'EVT22594669', 'EVT22594659', 'EVT22594144', 'EVT22592969', 'EVT22511469', 'EVT22583429', 'EVT22583483'],
  );
});

test('a queue keeps its type, length, times and the Lambert 72 line in the order of the feed', async () => {
  const { byId } = await parse(readVcFixture());

  const jam = byId.get('EVT22594669');
  const rec = jam.recs[0];

  assert.equal(jam.ver, '2026-12-07T21:06:00.020+01:00');
  assert.equal(jam.recs.length, 1);
  assert.equal(rec.id, '22594669-M-LS2');
  assert.equal(rec.type, 'AbnormalTraffic');
  assert.equal(rec.traffic, 'queuingTraffic');
  assert.equal(rec.queue, 1194);
  assert.equal(rec.prob, 'certain');
  assert.equal(rec.validity, 'active');
  assert.equal(rec.start, '2026-12-07T21:05:00.335+01:00');
  assert.equal(rec.end, undefined);
  assert.equal(rec.loc.line.length, 30);
  assert.deepEqual(rec.loc.line[0], [150234.9, 210537.77]);
  assert.deepEqual(rec.loc.line.at(-1), [149471.62, 211438.27]);
  assert.deepEqual(rec.loc.alertC, { p: '11118', s: '11120', dir: 'positive', table: '601' });
});

test('pointByCoordinates: latitude is the Lambert northing and longitude the easting', async () => {
  const { byId } = await parse(readVcFixture());

  const point = byId.get('EVT22594659').recs[0].loc.point;
  const [lon, lat] = lambert72ToWgs84(point[0], point[1]);

  assert.deepEqual(point, [168827.8, 171912.6]);
  // The E314 near Leuven; with the axes swapped the point lands in Wallonia.
  assert.ok(Math.abs(lon - 4.636) < 0.001 && Math.abs(lat - 50.857) < 0.001, `${lon}, ${lat}`);
});

test('a point with an AlertC code keeps both', async () => {
  const { byId } = await parse(readVcFixture());

  const rec = byId.get('EVT22592969').recs[0];

  assert.equal(rec.type, 'GeneralNetworkManagement');
  assert.equal(rec.gnm, 'temporaryTrafficLights');
  assert.deepEqual(rec.loc, { point: [130486.08, 193026.02], alertC: { p: '22213', dir: 'negative', table: '601' } });
});

test('an empty location reference and an empty posList give a record without location', async () => {
  const { byId } = await parse(readVcFixture());

  const noLocation = byId.get('EVT22594144');
  const emptyLine = byId.get('EVT22583429');

  assert.equal(noLocation.recs.length, 3);
  assert.ok(noLocation.recs.every((r) => r.loc === undefined));
  assert.equal(emptyLine.recs[0].loc, undefined);
  assert.equal(emptyLine.recs[0].end, '2026-12-18T00:00:00.000+01:00');
});

test('lane counts, maintenance fields and management types are read per record', async () => {
  const { byId } = await parse(readVcFixture());

  const closure = byId.get('EVT22485646').recs;
  const works = byId.get('EVT22594144').recs[0];

  assert.deepEqual(closure.map((r) => r.lane), ['laneClosures', 'newRoadworksLayout']);
  assert.equal(closure[0].lanesRestricted, 2);
  assert.equal(closure[1].lanesRestricted, undefined);
  assert.equal(byId.get('EVT22511469').recs[0].lanesOperational, 1);
  assert.equal(works.type, 'MaintenanceWorks');
  assert.equal(works.maint, 'roadworks');
  assert.equal(works.maintAction, 'slowMoving');
  assert.equal(byId.get('EVT22582104').recs[0].lane, 'roadClosed');
});

test('the result does not depend on how the stream is cut into chunks', async () => {
  const xml = readVcFixture();

  const whole = await parse(xml, xml.length);
  const pieces = await parse(xml, 137);
  /** @type {object[]} */
  const fromBuffers = [];
  await parseVcFeed([Buffer.from(xml.slice(0, 5000)), Buffer.from(xml.slice(5000))], (s) => fromBuffers.push(s));

  assert.deepEqual(pieces.situations, whole.situations);
  assert.deepEqual(fromBuffers, whole.situations);
});

test('fields the feed of 2026-12-07 did not carry are read when they come: speed, vehicles, delay, detour, comment, severity', async () => {
  const comment = (type, nl, fr) =>
    `<sit:generalPublicComment><comment><values><value lang="fr">${fr}</value><value lang="nl">${nl}</value></values></comment><commentType>${type}</commentType></sit:generalPublicComment>`;
  const xml = feedXml([
    situationXml(
      'S1',
      [
        recordXml({
          type: 'SpeedManagement',
          end: '2026-12-08T06:00:00.000+01:00',
          body:
            comment('description', 'Asfalteringswerken', 'Travaux') +
            comment('internalNote', 'bel de ploegbaas', 'x') +
            `<sit:impact><sit:delays><sit:delayTimeValue>420</sit:delayTimeValue></sit:delays></sit:impact>` +
            `<sit:forVehiclesWithCharacteristicsOf><vehicleType>lorry</vehicleType><vehicleType>bus</vehicleType></sit:forVehiclesWithCharacteristicsOf>` +
            el('speedManagementType', 'speedRestrictionInOperation') +
            el('temporarySpeedLimit', '70.0'),
        }),
        recordXml({
          type: 'ReroutingManagement',
          id: '1-A-R',
          body: el('reroutingManagementType', 'followDiversionSigns') + `<sit:reroutingItineraryDescription><values><value lang="nl">Volg de letter B</value></values></sit:reroutingItineraryDescription>`,
        }),
      ],
      el('overallSeverity', 'high'),
    ),
  ]);

  const { situations } = await parse(xml);
  const [speed, reroute] = situations[0].recs;

  assert.equal(situations[0].sev, 'high');
  assert.equal(speed.type, 'SpeedManagement');
  assert.equal(speed.speedType, 'speedRestrictionInOperation');
  assert.equal(speed.speed, 70);
  assert.equal(speed.delaySec, 420);
  assert.deepEqual(speed.vehicles, ['lorry', 'bus']);
  assert.equal(speed.comment, 'Asfalteringswerken');
  assert.equal(speed.end, '2026-12-08T06:00:00.000+01:00');
  assert.equal(reroute.rerouteType, 'followDiversionSigns');
  assert.equal(reroute.detour, 'Volg de letter B');
});

test('incident records keep their specific type; a posList of one position is a point', async () => {
  const onePoint = `<sit:locationReference xsi:type="loc:PointLocation"><loc:gmlLineString srsName="EPSG:31370"><loc:posList>152000.5 212000.25</loc:posList></loc:gmlLineString></sit:locationReference>`;
  const xml = feedXml([
    situationXml('S2', [
      recordXml({ type: 'Accident', loc: onePoint, body: el('accidentType', 'multivehicleAccident') }),
      recordXml({ type: 'VehicleObstruction', body: el('vehicleObstructionType', 'brokenDownVehicle') }),
      recordXml({ type: 'GeneralObstruction', body: el('obstructionType', 'objectOnTheRoad') }),
      recordXml({ type: 'EnvironmentalObstruction', body: el('environmentalObstructionType', 'flooding') }),
      recordXml({ type: 'AnimalPresenceObstruction', body: el('animalPresenceType', 'animalsOnTheRoad') }),
      recordXml({ type: 'PublicEvent', body: el('publicEventType', 'marathon') }),
    ]),
  ]);

  const { situations } = await parse(xml);
  const recs = situations[0].recs;

  assert.deepEqual(recs[0].loc, { point: [152000.5, 212000.25] });
  assert.deepEqual(
    recs.map((r) => r.accident ?? r.vehObs ?? r.obstruction ?? r.envObs ?? r.animal ?? r.event),
    ['multivehicleAccident', 'brokenDownVehicle', 'objectOnTheRoad', 'flooding', 'animalsOnTheRoad', 'marathon'],
  );
  assert.equal(recs[1].loc.line.length, 3);
});

test('a record without xsi:type or id is kept as type "Unknown" and a non numeric value is left out', async () => {
  const xml = feedXml([`<pay:situation><sit:situationRecord>${el('queueLength', 'lang')}</sit:situationRecord></pay:situation>`]);

  const { situations } = await parse(xml);

  assert.deepEqual(situations, [{ id: '', recs: [{ id: '', type: 'Unknown' }] }]);
});

test('a document that is not well formed XML is rejected with the parser error', async () => {
  const xml = readVcFixture().slice(0, 6000);

  await assert.rejects(parse(xml), /unclosed tag|unexpected end/i);
  await assert.rejects(parse('<a><b></a>'), Error);
});

test('an empty document has no situations and no publication time', async () => {
  const result = await parse(feedXml([]).replace(/<publicationTime>.*<\/publicationTime>/, ''));

  assert.equal(result.count, 0);
  assert.equal(result.publicationTime, undefined);
});
