import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildVcItem, titleOf, windowOf } from '../src/verkeerscentrum/item.js';
import { VC_NOW_MS } from './fixtures/vc-xml.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const iso = (ms) => new Date(ms).toISOString();
/** Lambert 72, drawn against the traffic like the feed does. */
const FEED_LINE = [
  [166000, 172000],
  [165500, 172100],
  [165000, 172200],
];

const lane = (type, extra = {}) => ({
  id: '1-M-X',
  type: 'RoadOrCarriagewayOrLaneManagement',
  lane: type,
  prob: 'certain',
  ver: '2026-12-07T12:00:00.000+01:00',
  start: '2026-12-07T10:00:30.000+01:00',
  end: '2026-12-20T18:00:00.000+01:00',
  loc: { line: FEED_LINE },
  ...extra,
});

/** A road lookup that answers with a fixed hit and remembers what it was asked. */
function stubRoads(hit) {
  /** @type {any[]} */
  const asked = [];
  /** @type {number[]} */
  const towardsArgs = [];
  return {
    asked,
    towardsArgs,
    matchRoad: (geometry) => {
      asked.push(geometry);
      return hit && { distanceM: 2, confidence: 1, along: 1, admin: 'A3', slug: 'e40', part: 'main', ...hit, towards: (a) => (towardsArgs.push(a), hit.to) };
    },
  };
}

const E40 = { road: 'E40', type: 'E', to: 'Leuven' };
const bertem = () => ({ naam: 'Bertem', prov: 'Vlaams-Brabant', provCode: 'BE-VBR' });
const build = (recs, options = {}) => buildVcItem({ id: 'EVT1', ver: '2026-12-07T12:30:00.000+01:00', recs, ...options.situation }, { nowMs: VC_NOW_MS, roads: stubRoads(E40), gemeenteOf: bertem, ...options.ctx });

test('a lane closure becomes a complete planning item: "E40 · Bertem, richting Leuven"', () => {
  const { item, unknown } = build([lane('laneClosures', { lanesRestricted: 1, lanesOperational: 2 })]);

  assert.deepEqual(unknown, []);
  assert.deepEqual(item, {
    id: 'VC_EVT1',
    role: 'planning',
    state: 'active',
    cat: 'werk',
    geometry: item.geometry,
    mid: item.mid,
    provCode: 'BE-VBR',
    props: {
      id: 'VC_EVT1',
      cat: 'werk',
      sub: 'laneClosures',
      sev: 1,
      title: 'E40 · Bertem, richting Leuven',
      road: 'E40',
      roadType: 'E',
      gemeente: 'Bertem',
      prov: 'Vlaams-Brabant',
      start: '2026-12-07T09:00:00Z',
      end: '2026-12-20T17:00:00Z',
      prob: 'certain',
      src: 'Vlaams Verkeerscentrum',
      imp: 'hinder',
      lc: 1,
    },
    detail: {
      id: 'VC_EVT1',
      lanes: { closed: 1, open: 2 },
      to: 'Leuven',
      src: 'Vlaams Verkeerscentrum',
      ms: [{ t: 'laneClosures', n: 1 }],
      upd: '2026-12-07T11:30:00Z',
    },
  });
});

test('the line is turned round so it runs with the traffic, in WGS84 with five decimals', () => {
  const roads = stubRoads(E40);

  const { item } = build([lane('laneClosures')], { ctx: { roads } });
  const coords = item.geometry.coordinates;

  assert.equal(item.geometry.type, 'LineString');
  assert.equal(coords.length, 3);
  // The feed starts in the east (x 166000) and the traffic drives east: the item starts in the west.
  assert.ok(coords[0][0] < coords[2][0]);
  assert.ok(coords.flat().every((v) => Number(v.toFixed(5)) === v));
  assert.ok(Math.abs(coords[0][0] - 4.582) < 0.01 && Math.abs(coords[0][1] - 50.859) < 0.01, JSON.stringify(coords[0]));
  assert.deepEqual(item.mid, coords[1]);
  assert.deepEqual(roads.asked, [item.geometry]);
  assert.deepEqual(roads.towardsArgs, [1]);
});

test('the input situation is not changed', () => {
  const recs = [lane('laneClosures')];
  const before = JSON.stringify(recs);

  build(recs);

  assert.equal(JSON.stringify(recs), before);
  assert.deepEqual(FEED_LINE[0], [166000, 172000]);
});

test('records with the same line give one LineString, different lines a MultiLineString, lines win over points', () => {
  const other = [
    [160000, 172500],
    [159000, 172600],
  ];

  const same = build([lane('laneClosures'), lane('newRoadworksLayout')]).item;
  const two = build([lane('laneClosures'), lane('newRoadworksLayout', { loc: { line: other } }), lane('narrowLanes', { loc: { point: [150000, 170000] } })]).item;
  const point = build([lane('laneClosures', { loc: { point: [166000, 172000] } })]).item;

  assert.equal(same.geometry.type, 'LineString');
  assert.equal(two.geometry.type, 'MultiLineString');
  assert.equal(two.geometry.coordinates.length, 2);
  assert.equal(point.geometry.type, 'Point');
  assert.deepEqual(point.mid, point.geometry.coordinates);
});

test('a situation without usable geometry is skipped as "nogeom"', () => {
  const none = build([lane('laneClosures', { loc: undefined })]);
  const outside = build([lane('laneClosures', { loc: { point: [4.5, 50.9] } })]);

  assert.deepEqual(none, { skip: 'nogeom', unknown: [], dropped: 0 });
  assert.equal(outside.skip, 'nogeom');
  assert.equal(outside.dropped, 1);
});

test('without a road match and without a municipality the title falls back on the category', () => {
  const { item } = build([lane('roadClosed')], { ctx: { roads: stubRoads(undefined), gemeenteOf: undefined } });

  assert.equal(item.props.title, 'Weg afgesloten');
  assert.equal(item.props.road, undefined);
  assert.equal(item.props.roadType, undefined);
  assert.equal(item.props.gemeente, undefined);
  assert.equal(item.provCode, undefined);
  assert.equal(item.detail.to, undefined);
});

test('titleOf: road and municipality, direction only with a road, category fallback, at most 120 characters', () => {
  assert.equal(titleOf({ road: 'E40', gemeente: 'Bertem', to: 'Leuven', cat: 'werk' }), 'E40 · Bertem, richting Leuven');
  assert.equal(titleOf({ road: 'N60', cat: 'werk' }), 'N60');
  assert.equal(titleOf({ road: 'E429', gemeente: 'Halle', to: 'Halle', cat: 'file' }), 'E429 · Halle');
  assert.equal(titleOf({ gemeente: 'Gent', to: 'Brussel', cat: 'file' }), 'Gent');
  assert.equal(titleOf({ cat: 'file' }), 'File');
  assert.equal(titleOf({ cat: 'incident' }), 'Incident');
  assert.equal(titleOf({ cat: 'nieuw' }), 'Verkeersmaatregel');
  assert.equal(titleOf({ road: 'E40', gemeente: 'x'.repeat(200), cat: 'werk' }).length, 120);
});

test('a road closure on the main line is dicht, closed and severity 3', () => {
  const { item } = build([lane('roadClosed'), lane('laneClosures')]);

  assert.deepEqual([item.cat, item.props.imp, item.props.closed, item.props.sev, item.props.sub], ['afsluiting', 'dicht', true, 3, 'roadClosed']);
});

test('a closure on a ramp or connector of a motorway is hindrance with sub "sideCarriagewayClosed" (EVT22582104, 2026-12-07)', () => {
  const side = build([lane('roadClosed')], { ctx: { roads: stubRoads({ ...E40, part: 'side', to: undefined }) } }).item;
  const sideOfN = build([lane('roadClosed')], { ctx: { roads: stubRoads({ road: 'N60', type: 'N', part: 'side' }) } }).item;
  const laneOnSide = build([lane('laneClosures')], { ctx: { roads: stubRoads({ ...E40, part: 'side' }) } }).item;

  assert.deepEqual([side.cat, side.props.imp, side.props.sub, side.props.closed, side.props.sev], ['afsluiting', 'hinder', 'sideCarriagewayClosed', undefined, 1]);
  assert.deepEqual([sideOfN.props.imp, sideOfN.props.closed], ['dicht', true]);
  assert.equal(laneOnSide.props.sub, 'laneClosures');
});

test('the window runs from the first start to the last end and is open ended when one record is', () => {
  const a = { start: '2026-12-01T08:00:00+01:00', end: '2026-12-10T18:00:00+01:00' };
  const b = { start: '2026-11-20T08:00:00+01:00', end: '2026-12-24T18:00:00+01:00' };

  assert.deepEqual(windowOf([a, b]), { start: '2026-11-20T07:00:00.000Z', end: '2026-12-24T17:00:00.000Z' });
  assert.deepEqual(windowOf([a, { start: b.start }]), { start: '2026-11-20T07:00:00.000Z', end: undefined });
  assert.deepEqual(windowOf([{ start: 'gisteren' }]), { start: undefined, end: undefined });
  assert.deepEqual(windowOf([]), { start: undefined, end: undefined });
});

test('an open ended queue is a live item without end, with queue length and delay', () => {
  const { item } = build([{ id: 'q', type: 'AbnormalTraffic', traffic: 'queuingTraffic', queue: 1194, delaySec: 420, start: iso(VC_NOW_MS - 5 * 60000), loc: { line: FEED_LINE } }]);

  assert.deepEqual([item.role, item.state, item.cat, item.props.imp, item.props.sub], ['live', 'active', 'file', 'hinder', 'queuingTraffic']);
  assert.equal(item.props.end, undefined);
  assert.equal(item.detail.queueM, 1194);
  assert.equal(item.detail.delaySec, 420);
});

test('what ended more than an hour ago, starts after 30 days or has no times is skipped', () => {
  const ended = build([lane('laneClosures', { start: iso(VC_NOW_MS - 5 * DAY_MS), end: iso(VC_NOW_MS - 2 * HOUR_MS) })]);
  const justEnded = build([lane('laneClosures', { start: iso(VC_NOW_MS - 5 * DAY_MS), end: iso(VC_NOW_MS - HOUR_MS / 2) })]);
  const future = build([lane('laneClosures', { start: iso(VC_NOW_MS + 31 * DAY_MS), end: iso(VC_NOW_MS + 40 * DAY_MS) })]);
  const invalid = build([lane('laneClosures', { start: undefined, end: undefined })]);

  assert.equal(ended.skip, 'ended');
  assert.equal(ended.item, undefined);
  assert.equal(justEnded.item.state, 'active');
  assert.equal(future.skip, 'future');
  assert.equal(invalid.skip, 'invalid');
});

test('works that start within 30 days are upcoming; a live record that has not started is skipped', () => {
  const start = iso(VC_NOW_MS + 3 * DAY_MS);

  const works = build([lane('roadClosed', { start, end: iso(VC_NOW_MS + 4 * DAY_MS) })]);
  const accident = build([{ id: 'a', type: 'Accident', accident: 'accident', start, loc: { line: FEED_LINE } }]);

  assert.equal(works.item.state, 'upcoming');
  assert.equal(works.item.role, 'planning');
  assert.equal(accident.skip, 'notlive');
});

test('an unknown record type still gives an item (overig, onbekend) and is reported', () => {
  const { item, unknown } = build([{ id: 'w', type: 'WinterDrivingManagement', start: iso(VC_NOW_MS - HOUR_MS), loc: { line: FEED_LINE } }]);

  assert.deepEqual(unknown, ['WinterDrivingManagement']);
  assert.deepEqual([item.cat, item.props.imp, item.props.sev, item.props.title], ['overig', 'onbekend', 1, 'E40 · Bertem, richting Leuven']);
});

test('severity of the feed wins when it is given; speed, vehicles, comment and detour reach the item', () => {
  const recs = [
    lane('roadClosed', { vehicles: ['lorry'], comment: 'Brug in herstelling', detour: 'Volg de letter B' }),
    { id: 's', type: 'SpeedManagement', speedType: 'speedRestrictionInOperation', speed: 70, start: iso(VC_NOW_MS - HOUR_MS), ver: '2026-12-07T19:45:10.000+01:00', loc: { line: FEED_LINE } },
  ];

  const { item } = build(recs, { situation: { sev: 'highest' } });

  assert.equal(item.props.sev, 4);
  assert.deepEqual(item.props.veh, ['lorry']);
  assert.equal(item.props.spd, 70);
  assert.equal(item.detail.speed, 70);
  assert.deepEqual(item.detail.vehicles, ['lorry']);
  assert.equal(item.detail.desc, 'Brug in herstelling');
  assert.equal(item.detail.detour, 'Volg de letter B');
  assert.equal(item.props.end, undefined);
  assert.equal(item.detail.upd, '2026-12-07T18:45:00Z');
  assert.equal(build(recs, { situation: { sev: 'toString' } }).item.props.sev, 3);
});

test('no value of an item is null or undefined', () => {
  const { item } = build([lane('laneClosures')], { ctx: { roads: stubRoads(undefined), gemeenteOf: () => undefined } });

  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    assert.notEqual(value, null);
    assert.notEqual(value, undefined);
    if (typeof value === 'object') for (const [k, v] of Object.entries(value)) (assert.notEqual(v, undefined, k), walk(v));
  };
  walk(item);
});
