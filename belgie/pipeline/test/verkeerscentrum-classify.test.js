import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifySituation, IMPACT_RANK, LANE_MANAGEMENT, recordImpact, reportedMeasures } from '../src/verkeerscentrum/classify.js';

const lane = (type, extra = {}) => ({ id: 'r', type: 'RoadOrCarriagewayOrLaneManagement', lane: type, ...extra });
const classify = (...recs) => classifySituation({ id: 'S', recs });

/** What belgie/README.md prescribes for the management types in the feed of 2026-12-07. */
const README_VERDICTS = [
  ['roadClosed', 'dicht', 'afsluiting'],
  ['carriagewayClosures', 'rijbaan', 'afsluiting'],
  ['laneClosures', 'hinder', 'werk'],
  ['narrowLanes', 'hinder', 'werk'],
  ['newRoadworksLayout', 'hinder', 'werk'],
  ['doNotUseSpecifiedLanesOrCarriageways', 'hinder', 'werk'],
  ['singleAlternateLineTraffic', 'hinder', 'werk'],
];

for (const [type, imp, cat] of README_VERDICTS) {
  test(`management type ${type} is ${imp} in category ${cat}`, () => {
    const verdict = classify(lane(type));

    assert.equal(verdict.imp, imp);
    assert.equal(verdict.cat, cat);
    assert.equal(verdict.sub, type);
    assert.equal(verdict.role, 'planning');
    assert.equal(verdict.closed, imp === 'dicht' || imp === 'rijbaan');
    assert.deepEqual(verdict.unknown, []);
  });
}

test('every management type of the table maps onto a verdict the contract knows', () => {
  for (const [type, imp] of Object.entries(LANE_MANAGEMENT)) {
    assert.ok(Object.hasOwn(IMPACT_RANK, imp), `${type} → ${imp}`);
    assert.deepEqual(recordImpact(lane(type)), { imp });
  }
});

test('a management type that is not in the table is "onbekend" and reported, also when it is named like an Object method', () => {
  assert.deepEqual(recordImpact(lane('brandNewType')), { imp: 'onbekend', unknown: 'RoadOrCarriagewayOrLaneManagement:brandNewType' });
  assert.deepEqual(recordImpact(lane('constructor')), { imp: 'onbekend', unknown: 'RoadOrCarriagewayOrLaneManagement:constructor' });
  assert.deepEqual(recordImpact(lane(undefined)), { imp: 'onbekend' });
});

test('an unknown record type becomes overig with verdict onbekend and is reported per record', () => {
  const verdict = classify({ id: 'a', type: 'WinterDrivingManagement' }, { id: 'b', type: 'WinterDrivingManagement' });

  assert.equal(verdict.cat, 'overig');
  assert.equal(verdict.imp, 'onbekend');
  assert.equal(verdict.sub, 'winterDrivingManagement');
  assert.equal(verdict.role, 'planning');
  assert.deepEqual(verdict.unknown, ['WinterDrivingManagement', 'WinterDrivingManagement']);
});

test('a situation without records is overig and onbekend', () => {
  const verdict = classifySituation({ id: 'S', recs: [] });

  assert.equal(verdict.cat, 'overig');
  assert.equal(verdict.imp, 'onbekend');
  assert.equal(verdict.sub, undefined);
  assert.deepEqual(verdict.ms, []);
});

test('the heaviest record decides: a road closure among lane closures is dicht', () => {
  const verdict = classify(lane('laneClosures', { lanesRestricted: 1 }), lane('roadClosed'), lane('newRoadworksLayout'));

  assert.equal(verdict.imp, 'dicht');
  assert.equal(verdict.cat, 'afsluiting');
  assert.equal(verdict.sub, 'roadClosed');
  assert.equal(verdict.closed, true);
});

test('"onbekend" outranks "geen" but not "hinder"', () => {
  assert.equal(classify(lane('hardShoulderRunningInOperation'), lane('other')).imp, 'onbekend');
  assert.equal(classify(lane('other'), lane('narrowLanes')).imp, 'hinder');
  assert.equal(classify(lane('rushHourLaneInOperation')).imp, 'geen');
});

test('a queue is category file and live, also with a lane closure in the same situation', () => {
  const verdict = classify(lane('laneClosures'), { id: 'q', type: 'AbnormalTraffic', traffic: 'queuingTraffic', queue: 1200 });

  assert.equal(verdict.cat, 'file');
  assert.equal(verdict.role, 'live');
  assert.equal(verdict.imp, 'hinder');
  assert.equal(verdict.sub, 'queuingTraffic');
});

test('accidents and obstructions are incidents, named after their specific type', () => {
  const accident = classify({ id: 'a', type: 'Accident', accident: 'multivehicleAccident' }, lane('laneClosures'));
  const vague = classify({ id: 'a', type: 'Accident', accident: 'other' });
  const brokenDown = classify({ id: 'v', type: 'VehicleObstruction', vehObs: 'brokenDownVehicle' });
  const object = classify({ id: 'o', type: 'GeneralObstruction', obstruction: 'objectOnTheRoad' });

  assert.deepEqual([accident.cat, accident.role, accident.imp, accident.sub], ['incident', 'live', 'hinder', 'multivehicleAccident']);
  assert.equal(vague.sub, 'accident');
  assert.equal(brokenDown.sub, 'brokenDownVehicle');
  assert.equal(object.cat, 'incident');
});

test('an accident that closes the road is an incident with verdict dicht', () => {
  const verdict = classify({ id: 'a', type: 'Accident', accident: 'accident' }, lane('roadClosed'));

  assert.equal(verdict.cat, 'incident');
  assert.equal(verdict.imp, 'dicht');
  assert.equal(verdict.closed, true);
});

test('maintenance works alone are werk with hindrance, named after the kind of work', () => {
  const verdict = classify({ id: 'w', type: 'MaintenanceWorks', maint: 'roadsideWork' });

  assert.deepEqual([verdict.cat, verdict.imp, verdict.sub, verdict.role], ['werk', 'hinder', 'roadsideWork', 'planning']);
  assert.equal(classify({ id: 'w', type: 'ConstructionWorks' }).sub, 'maintenanceWork');
});

test('temporary traffic lights are hindrance; network management that says "other" is onbekend', () => {
  const lights = classify({ id: 'g', type: 'GeneralNetworkManagement', gnm: 'temporaryTrafficLights' });
  const other = classify({ id: 'g', type: 'GeneralNetworkManagement', gnm: 'other' });

  assert.deepEqual([lights.cat, lights.imp, lights.sub], ['werk', 'hinder', 'temporaryTrafficLights']);
  assert.deepEqual([other.cat, other.imp], ['werk', 'onbekend']);
  assert.deepEqual(other.unknown, []);
});

test('a speed limit is hindrance and carries the lowest limit', () => {
  const verdict = classify({ id: 's', type: 'SpeedManagement', speedType: 'speedRestrictionInOperation', speed: 70 }, { id: 't', type: 'SpeedManagement', speed: 50 });

  assert.deepEqual([verdict.cat, verdict.imp, verdict.spd, verdict.sub], ['werk', 'hinder', 50, 'speedRestrictionInOperation']);
});

test('a diversion or an event on its own is no hindrance', () => {
  const reroute = classify({ id: 'r', type: 'ReroutingManagement', rerouteType: 'followDiversionSigns' });
  const event = classify({ id: 'e', type: 'PublicEvent', event: 'marathon' });

  assert.deepEqual([reroute.cat, reroute.imp, reroute.sub], ['overig', 'geen', 'followDiversionSigns']);
  assert.deepEqual([event.cat, event.imp, event.sub], ['evenement', 'geen', 'marathon']);
});

test('lanes closed is the highest count, lanes open the lowest; zero and missing counts are ignored', () => {
  const verdict = classify(lane('laneClosures', { lanesRestricted: 1, lanesOperational: 2 }), lane('laneClosures', { lanesRestricted: 2, lanesOperational: 1 }), lane('narrowLanes', { lanesRestricted: 0 }));

  assert.equal(verdict.lc, 2);
  assert.equal(verdict.open, 1);
  assert.equal(classify(lane('laneClosures')).lc, undefined);
});

test('the works sub type is the measure a driver notices most', () => {
  assert.equal(classify(lane('newRoadworksLayout'), lane('narrowLanes'), lane('laneClosures')).sub, 'laneClosures');
  assert.equal(classify(lane('newRoadworksLayout'), lane('singleAlternateLineTraffic')).sub, 'singleAlternateLineTraffic');
  assert.equal(classify(lane('carriagewayClosures'), lane('laneClosures')).sub, 'carriagewayClosures');
});

test('vehicle groups are given only when every deciding record names vehicles', () => {
  const lorries = classify(lane('roadClosed', { vehicles: ['heavyGoodsVehicle', 'lorry', 'bus'] }), lane('laneClosures'));
  const everyone = classify(lane('roadClosed', { vehicles: ['lorry'] }), lane('roadClosed'));
  const any = classify(lane('roadClosed', { vehicles: ['anyVehicle'] }));
  const odd = classify(lane('roadClosed', { vehicles: ['tram', 'bicycle', 'toString'] }));

  assert.deepEqual(lorries.veh, ['lorry', 'bus']);
  assert.equal(everyone.veh, undefined);
  assert.equal(any.veh, undefined);
  assert.deepEqual(odd.veh, ['bicycle', 'other']);
});

test('the measures are listed as published: once each, without "other", at most eight', () => {
  const recs = [
    lane('laneClosures', { lanesRestricted: 2 }),
    lane('laneClosures', { lanesRestricted: 2 }),
    lane('other'),
    { id: 'g', type: 'GeneralNetworkManagement', gnm: 'other' },
    { id: 's', type: 'SpeedManagement', speedType: 'speedRestrictionInOperation', speed: 70, vehicles: ['lorry'] },
    { id: 'w', type: 'MaintenanceWorks', maint: 'roadworks' },
    { id: 'r', type: 'ReroutingManagement', rerouteType: 'followDiversionSigns' },
  ];
  const many = Array.from({ length: 12 }, (_, i) => lane('laneClosures', { lanesRestricted: i + 1 }));

  assert.deepEqual(reportedMeasures(recs), [{ t: 'laneClosures', n: 2 }, { t: 'speedRestrictionInOperation', veh: ['lorry'], spd: 70 }, { t: 'followDiversionSigns' }]);
  assert.equal(reportedMeasures(many).length, 8);
});
