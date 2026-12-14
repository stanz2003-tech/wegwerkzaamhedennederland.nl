import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLocalMidnight, londonClock, nextLocalMidnight, publishedPeriods, startOfLocalDay, toMinuteIso, toMs, windowState } from '../src/time.js';

const ms = (/** @type {string} */ iso) => Date.parse(iso);

test('midnight in London is 00:00Z in winter and 23:00Z in summer', () => {
  assert.equal(isLocalMidnight(ms('2026-12-01T00:00:00.000Z')), true);
  assert.equal(isLocalMidnight(ms('2026-08-09T23:00:00.000Z')), true);
  assert.equal(isLocalMidnight(ms('2026-08-10T00:00:00.000Z')), false);
  assert.equal(isLocalMidnight(ms('2026-12-01T00:00:30.000Z')), false);
  assert.equal(isLocalMidnight(ms('2026-12-01T08:00:00.000Z')), false);
});

test('start of the day follows the London clock', () => {
  assert.equal(startOfLocalDay(ms('2026-12-01T15:30:10Z')), ms('2026-12-01T00:00:00Z'));
  assert.equal(startOfLocalDay(ms('2026-08-10T10:00:00Z')), ms('2026-08-09T23:00:00Z'));
  // Just after midnight in summer is still the previous day in UTC.
  assert.equal(startOfLocalDay(ms('2026-08-09T23:30:00Z')), ms('2026-08-09T23:00:00Z'));
});

test('the days the clocks change are 23 and 25 hours long', () => {
  // 29 March 2026: clocks go forward at 01:00Z. 25 October 2026: back at 01:00Z.
  assert.equal(startOfLocalDay(ms('2026-03-29T12:00:00Z')), ms('2026-03-29T00:00:00Z'));
  assert.equal(nextLocalMidnight(ms('2026-03-29T00:00:00Z')), ms('2026-03-29T23:00:00Z'));
  assert.equal(startOfLocalDay(ms('2026-10-25T12:00:00Z')), ms('2026-10-24T23:00:00Z'));
  assert.equal(nextLocalMidnight(ms('2026-10-24T23:00:00Z')), ms('2026-10-26T00:00:00Z'));
  assert.equal(startOfLocalDay(ms('2026-10-25T23:30:00Z')), ms('2026-10-24T23:00:00Z'));
});

test('the next midnight after a moment at midnight is a day later', () => {
  assert.equal(nextLocalMidnight(ms('2026-12-03T00:00:00Z')), ms('2026-12-04T00:00:00Z'));
  assert.equal(nextLocalMidnight(ms('2026-12-03T17:45:00Z')), ms('2026-12-04T00:00:00Z'));
});

test('londonClock gives the local date and time', () => {
  assert.deepEqual(londonClock(ms('2026-08-09T23:30:00Z')), { date: '2026-08-10', hour: 0, minute: 30 });
  assert.deepEqual(londonClock(ms('2026-12-31T23:59:00Z')), { date: '2026-12-31', hour: 23, minute: 59 });
});

test('toMs and toMinuteIso reject what is not a time', () => {
  assert.equal(toMs(undefined), undefined);
  assert.equal(toMs(''), undefined);
  assert.equal(toMs('not a date'), undefined);
  assert.equal(toMs(12), undefined);
  assert.equal(toMinuteIso('2026-11-10T08:46:32.337Z'), '2026-11-10T08:46:00Z');
  assert.equal(toMinuteIso(ms('2026-11-10T08:46:59Z')), '2026-11-10T08:46:00Z');
  assert.equal(toMinuteIso('nope'), undefined);
  assert.equal(toMinuteIso(Number.NaN), undefined);
});

test('windowState: one window', () => {
  const now = ms('2026-12-08T12:00:00Z');
  assert.equal(windowState({ start: '2026-12-01T00:00Z', end: '2026-12-20T00:00Z' }, now), 'active');
  assert.equal(windowState({ start: '2026-12-01T00:00Z' }, now), 'active');
  assert.equal(windowState({ start: '2026-12-10T00:00Z', end: '2026-12-20T00:00Z' }, now), 'upcoming');
  assert.equal(windowState({ start: '2027-02-10T00:00Z', end: '2027-02-20T00:00Z' }, now), 'future');
  assert.equal(windowState({ start: '2026-12-01T00:00Z', end: '2026-12-08T10:00Z' }, now), 'ended');
  // Within the hour of grace after the end the item is still shown as active.
  assert.equal(windowState({ start: '2026-12-01T00:00Z', end: '2026-12-08T11:30Z' }, now), 'active');
  assert.equal(windowState({}, now), 'invalid');
});

test('windowState: nightly periods', () => {
  const nights = /** @type {[string, string][]} */ ([
    ['2026-12-07T21:00Z', '2026-12-08T06:00Z'],
    ['2026-12-08T21:00Z', '2026-12-09T06:00Z'],
  ]);
  const item = { start: '2026-12-07T21:00Z', end: '2026-12-09T06:00Z', periods: nights };
  assert.equal(windowState(item, ms('2026-12-08T12:00:00Z')), 'upcoming');
  assert.equal(windowState(item, ms('2026-12-08T22:00:00Z')), 'active');
  assert.equal(windowState(item, ms('2026-12-09T08:00:00Z')), 'ended');
  assert.equal(windowState({ ...item, periods: [['bad', 'worse']] }, ms('2026-12-08T12:00:00Z')), 'active');
});

test('publishedPeriods drops nights before today, merges overlap and sorts', () => {
  const now = ms('2026-12-08T12:00:00Z');
  const out = publishedPeriods(
    [
      [ms('2026-12-09T21:00Z'), ms('2026-12-10T06:00Z')],
      [ms('2026-12-06T21:00Z'), ms('2026-12-07T06:00Z')],
      [ms('2026-12-07T21:00Z'), ms('2026-12-08T06:00Z')],
      [ms('2026-12-08T21:00Z'), ms('2026-12-09T05:00Z')],
      [ms('2026-12-09T04:00Z'), ms('2026-12-09T06:00Z')],
      [ms('2026-12-11T06:00Z'), ms('2026-12-11T06:00Z')],
    ],
    now,
  );

  assert.deepEqual(out, [
    ['2026-12-07T21:00:00Z', '2026-12-08T06:00:00Z'],
    ['2026-12-08T21:00:00Z', '2026-12-09T06:00:00Z'],
    ['2026-12-09T21:00:00Z', '2026-12-10T06:00:00Z'],
  ]);
});
