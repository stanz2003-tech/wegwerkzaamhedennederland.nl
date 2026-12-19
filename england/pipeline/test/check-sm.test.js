import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSm, expectedOf } from '../bin/check-sm.js';

// Rules written apart from src/street-manager.js (9 December 2026): what a permit's latest
// message must look like on the map. Winter, so London time is UTC.
const NOW = Date.parse('2026-12-01T12:00:00Z');
const base = {
  ref: 'TEST-1', er: 1, et: '2026-11-30T09:00:00Z', ev: 'WORK_START', ws: 'in_progress', ps: 'granted', tm: 'road_closure', ctm: null,
  ha: 'KENT COUNTY COUNCIL', hac: '2275', po: 'Southern Water', sn: 'HIGH STREET', tn: 'ASHFORD', geo: 'POINT(600000 140000)',
  wc: 'standard', s: '2026-11-30T00:00:00.000Z', e: '2026-12-05T00:00:00.000Z', as: '2026-11-30T08:00:00.000Z', wlt: 'Carriageway',
};

test('a road closure in progress is an active closure', () => {
  assert.deepEqual(expectedOf(base, NOW), { state: 'active', imp: 'dicht', cat: 'afsluiting', type: 'road_closure' });
});

test('the current traffic management wins over the planned one', () => {
  assert.equal(expectedOf({ ...base, ctm: 'two_way_signals' }, NOW)?.imp, 'hinder');
});

test('past its end: up to two days as it was and probable, then unclear, after 14 days gone', () => {
  // A date-only end of 29 Nov runs to the end of that day: 1.5 days late at noon on 1 Dec.
  assert.deepEqual(expectedOf({ ...base, e: '2026-11-29T00:00:00.000Z' }, NOW), { state: 'active', imp: 'dicht', cat: 'afsluiting', type: 'road_closure', prob: 'probable', overrun: true });
  assert.deepEqual(expectedOf({ ...base, e: '2026-11-25T00:00:00.000Z' }, NOW), { state: 'active', imp: 'onbekend', cat: 'afsluiting', type: 'road_closure', overrun: true });
  assert.deepEqual(expectedOf({ ...base, e: '2026-11-10T00:00:00.000Z' }, NOW), { skip: 'stale' });
});

test('planned works: within 30 days upcoming, a start up to three days past unconfirmed', () => {
  const planned = { ...base, ws: 'planned', as: null, tm: 'multi_way_signals' };
  assert.deepEqual(expectedOf({ ...planned, s: '2026-12-10T00:00:00.000Z', e: '2026-12-12T00:00:00.000Z' }, NOW), { state: 'upcoming', imp: 'hinder', cat: 'werk', type: 'multi_way_signals' });
  assert.deepEqual(expectedOf({ ...planned, s: '2027-01-10T00:00:00.000Z', e: '2027-01-12T00:00:00.000Z' }, NOW), { skip: 'future' });
  assert.deepEqual(expectedOf({ ...planned, s: '2026-11-30T00:00:00.000Z', e: '2026-12-12T00:00:00.000Z' }, NOW), { state: 'active', imp: 'hinder', cat: 'werk', type: 'multi_way_signals', prob: 'probable' });
  assert.deepEqual(expectedOf({ ...planned, s: '2026-11-26T00:00:00.000Z', e: '2026-12-12T00:00:00.000Z' }, NOW), { skip: 'unstarted' });
  assert.deepEqual(expectedOf({ ...planned, ps: 'submitted', s: '2026-12-10T00:00:00.000Z' }, NOW), { skip: 'not granted' });
  assert.deepEqual(expectedOf({ ...planned, wc: 'paa', s: '2026-12-10T00:00:00.000Z' }, NOW), { skip: 'paa' });
});

test('what is never on the map: closed permits, National Highways closures, works beside the road', () => {
  assert.deepEqual(expectedOf({ ...base, ps: 'cancelled' }, NOW), { skip: 'permit over' });
  assert.deepEqual(expectedOf({ ...base, ws: 'completed' }, NOW), { skip: 'not running' });
  assert.deepEqual(expectedOf({ ref: 'TEST-1', er: 2, et: null, x: 1 }, NOW), { skip: 'tombstone' });
  assert.deepEqual(expectedOf({ ...base, hac: '11' }, NOW), { skip: 'nh-feed' });
  assert.deepEqual(expectedOf({ ...base, tm: 'some_carriageway_incursion' }, NOW), { skip: 'minor' });
  assert.deepEqual(expectedOf({ ...base, geo: null }, NOW), { skip: 'no geometry' });
});

test('a closed public footpath is works for pedestrians, not a road closure', () => {
  assert.deepEqual(expectedOf({ ...base, sn: 'FOOTPATH 12', wlt: 'Footpath' }, NOW), { state: 'active', imp: 'dicht', cat: 'werk', type: 'road_closure', veh: ['pedestrian'] });
});

test('an unknown traffic management type is shown with an unclear impact', () => {
  assert.deepEqual(expectedOf({ ...base, tm: 'something_new', ctm: null }, NOW), { state: 'active', imp: 'onbekend', cat: 'werk', type: 'something_new' });
});

test('compareSm sorts every disagreement into a group', () => {
  const expected = new Map([
    ['SM-A', { state: 'active', imp: 'dicht', cat: 'afsluiting', type: 'road_closure' }],
    ['SM-B', { state: 'upcoming', imp: 'hinder', cat: 'werk', type: 'lane_closure' }],
    ['SM-C', { state: 'active', imp: 'hinder', cat: 'werk', type: 'give_and_take' }],
  ]);
  const published = new Map([
    ['SM-A', { state: 'active', imp: 'hinder', cat: 'afsluiting', sub: 'road_closure' }],
    ['SM-B', { state: 'active', imp: 'hinder', cat: 'werk', sub: 'lane_closure' }],
    ['SM-D', { state: 'active', imp: 'hinder', cat: 'werk', sub: 'give_and_take' }],
  ]);
  const groups = compareSm(expected, published);
  assert.deepEqual(groups.missing.map((x) => x.id), ['SM-C']);
  assert.deepEqual(groups.extra.map((x) => x.id), ['SM-D']);
  assert.deepEqual(groups.impact.map((x) => x.id), ['SM-A']);
  assert.deepEqual(groups.state.map((x) => x.id), ['SM-B']);
  assert.equal(groups.agree, 0);
});
