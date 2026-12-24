import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nightsOf } from '../src/nights.js';

/** RWS01_SP468734_D2, the A12: Monday 18 January 2027 21:00 to Friday 22 January 05:00. */
const WEEK = { start: '2027-01-18T20:00:00Z', end: '2027-01-22T04:00:00Z' };
const WORDS = 'De A12 is dicht. Er is een omleiding ingesteld.\nZoekvenster A12 HRR Niewerbrug-Harmelen nachtelijke afsluitingen';

test('2026-12-24: "nachtelijke afsluitingen" from Monday evening to Friday morning are four nights', () => {
  assert.deepEqual(nightsOf(WEEK, WORDS), [
    ['2027-01-18T20:00:00Z', '2027-01-19T04:00:00Z'],
    ['2027-01-19T20:00:00Z', '2027-01-20T04:00:00Z'],
    ['2027-01-20T20:00:00Z', '2027-01-21T04:00:00Z'],
    ['2027-01-21T20:00:00Z', '2027-01-22T04:00:00Z'],
  ]);
  for (const words of ['A12 nachtafsluitingen', 'De A12 is 4 nachten dicht', 'Drie nachten werk aan de A12']) assert.equal(nightsOf(WEEK, words)?.length, 4, words);
});

test('the clock change moves a night by an hour, not its hours', () => {
  // Saturday 27 March 2027 23:00 to Monday 29 March 05:00: the clock goes forward on Sunday morning.
  assert.deepEqual(nightsOf({ start: '2027-03-27T22:00:00Z', end: '2027-03-29T03:00:00Z' }, WORDS), [
    ['2027-03-27T22:00:00Z', '2027-03-28T03:00:00Z'],
    ['2027-03-28T21:00:00Z', '2027-03-29T03:00:00Z'],
  ]);
  // And back on Sunday 31 October 2027.
  assert.deepEqual(nightsOf({ start: '2027-10-30T18:00:00Z', end: '2027-11-01T04:00:00Z' }, WORDS), [
    ['2027-10-30T18:00:00Z', '2027-10-31T04:00:00Z'],
    ['2027-10-31T19:00:00Z', '2027-11-01T04:00:00Z'],
  ]);
});

test('no nights: other words, more than nights, times of its own, or a window that does not run from evening to morning', () => {
  for (const words of ['De A12 is dicht. Er is een omleiding ingesteld.', 'Nachtafsluiting A12 HRR', 'Nachtelijke afsluitingen en een weekendafsluiting', '4 dagen en 3 nachten', 'Nachtelijke afsluitingen, daarna dag en nacht', '3 nachten, continu']) {
    assert.equal(nightsOf(WEEK, words), undefined, words);
  }
  assert.equal(nightsOf({ ...WEEK, periods: [['2027-01-18T20:00:00Z', '2027-01-19T04:00:00Z']] }, WORDS), undefined, 'its own working times say it better');
  assert.equal(nightsOf({ start: '2027-01-18T20:00:00Z', end: '2027-01-19T04:00:00Z' }, WORDS), undefined, 'one night is its window');
  assert.equal(nightsOf({ start: '2027-01-18T08:00:00Z', end: WEEK.end }, WORDS), undefined, 'starts in the morning');
  assert.equal(nightsOf({ start: WEEK.start, end: '2027-01-22T12:00:00Z' }, WORDS), undefined, 'ends in the afternoon');
  for (const rec of [{ start: WEEK.start }, { end: WEEK.end }, { start: 'x', end: 'y' }]) assert.equal(nightsOf(rec, WORDS), undefined);
});
