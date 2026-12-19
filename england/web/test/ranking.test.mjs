/**
 * Regression tests for the readable-duration wording, the impact ranking that demotes
 * semi-permanent measures, the neutral badge for roads without a number, and the window
 * split used by the "today" and "this weekend" pages. Times are Europe/London (BST in September).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readJson } from './helpers/fixtures.mjs';
import { badge, filter, format, time } from './helpers/src.mjs';

const { durationLabel, statusLine } = format;
const { MS, isLongRunning, measureLengthMs, msToNearestChange, timeWindowBounds, timeWindowRange, windowRelevance } = time;
const { changeBonus, compareByImpact, groupByWindow, impactScore, longRunPenalty, sortItems } = filter;

const NOW = Date.parse('2026-09-09T12:00:00Z'); // Wednesday 13:00 London

describe('measure length', () => {
  it('uses end - start when the end is known', () => {
    assert.equal(measureLengthMs({ start: '2026-09-09T06:00:00Z', end: '2026-09-09T18:00:00Z' }, NOW), 12 * MS.hour);
  });

  it('falls back to how long an open-ended item has been running', () => {
    assert.equal(measureLengthMs({ start: '2026-09-09T11:00:00Z' }, NOW), MS.hour);
    assert.equal(measureLengthMs({ start: '2026-09-20T11:00:00Z' }, NOW), 0);
  });

  it('calls a measure long-running from 90 days on', () => {
    assert.equal(isLongRunning({ start: '2026-06-01T12:00:00Z', end: '2026-09-10T12:00:00Z' }, NOW), true);
    assert.equal(isLongRunning({ start: '2026-08-12T12:00:00Z', end: '2026-09-30T12:00:00Z' }, NOW), false);
    assert.equal(isLongRunning({ start: '2024-01-01T00:00:00Z' }, NOW), true, 'open ended since 2024');
    assert.equal(isLongRunning({ start: '2026-09-09T11:40:00Z' }, NOW), false, 'an incident of twenty minutes is not long-running');
  });

  it('measures the distance to the nearest change', () => {
    assert.equal(msToNearestChange({ start: '2026-09-09T06:00:00Z', end: '2026-09-09T13:00:00Z' }, NOW), MS.hour);
    assert.equal(msToNearestChange({ start: '2026-09-10T12:00:00Z' }, NOW), MS.day);
    assert.equal(msToNearestChange({ start: '2019-01-01T00:00:00Z' }, NOW) > 1000 * MS.day, true);
  });
});

describe('statusLine wording', () => {
  it('keeps a precise duration for what ends within a week', () => {
    assert.deepEqual(statusLine({ start: '2026-09-09T06:00:00Z', end: '2026-09-09T14:15:00Z' }, NOW), {
      kind: 'active',
      text: 'Active now · 2 hr 15 min left',
    });
    assert.equal(
      statusLine({ start: '2026-09-08T06:00:00Z', end: '2026-09-12T06:00:00Z' }, NOW).text,
      'Active now · 3 days left',
    );
  });

  it('switches to a date beyond a week', () => {
    assert.deepEqual(statusLine({ start: '2026-09-04T06:00:00Z', end: '2026-09-25T15:00:00Z' }, NOW), {
      kind: 'active',
      text: 'Active now · until the end of Fri 25 Sep',
    });
  });

  it('calls a measure of more than 90 days long-running and prints its end date', () => {
    assert.deepEqual(statusLine({ start: '2021-03-01T00:00:00Z', end: '2031-05-31T22:00:00Z' }, NOW), {
      kind: 'active',
      text: 'Long-term measure · until 31 May 2031',
    });
    assert.equal(
      statusLine({ start: '2024-01-01T00:00:00Z' }, NOW).text,
      'Long-term measure · end date unknown',
      'no end date at all',
    );
  });

  it('leaves a fresh open-ended item alone', () => {
    assert.deepEqual(statusLine({ start: '2026-09-09T06:00:00Z' }, NOW), {
      kind: 'active',
      text: 'Active now · no end date given',
    });
  });

  it('marks a planned long-running measure in the Start line', () => {
    assert.equal(statusLine({ start: '2026-09-12T20:00:00Z' }, NOW).text, 'Starts Sat 12 Sep 21:00');
    assert.equal(
      statusLine({ start: '2026-09-12T20:00:00Z', end: '2027-12-31T22:00:00Z' }, NOW).text,
      'Starts Sat 12 Sep 21:00 · long-term measure',
    );
  });

  it('adds the year to a timestamp outside the current year', () => {
    assert.equal(format.fmtDayTimeYear(Date.parse('2026-09-12T20:00:00Z'), NOW), 'Sat 12 Sep 21:00');
    assert.equal(format.fmtDayTimeYear(Date.parse('2028-05-31T14:00:00Z'), NOW), 'Wed 31 May 2028 15:00');
    assert.equal(format.fmtDayTimeYear(Number.POSITIVE_INFINITY, NOW), '–');
  });

  it('gives the detail timeline the same words as the list line', () => {
    assert.equal(durationLabel({ start: '2026-09-09T06:00:00Z', end: '2026-09-09T18:00:00Z' }, NOW), '12 hr');
    assert.equal(durationLabel({ start: '2021-03-01T00:00:00Z', end: '2031-05-31T22:00:00Z' }, NOW), 'long-term measure');
    // An open end is said once, in the status line; the timeline middle stays empty.
    assert.equal(durationLabel({ start: '2026-09-09T06:00:00Z' }, NOW), '');
  });
});

describe('impact ranking', () => {
  const feature = (props) => ({
    type: 'Feature',
    id: props.id,
    geometry: { type: 'Point', coordinates: [-1.5, 52.5] },
    properties: { cat: 'werk', sev: 2, title: props.id, src: 'x', start: '2026-09-09T06:00:00Z', ...props },
  });

  it('penalises measures that have been standing for a month or more', () => {
    assert.equal(longRunPenalty({ start: '2026-09-09T06:00:00Z', end: '2026-09-10T06:00:00Z' }, NOW), 0);
    assert.equal(longRunPenalty({ start: '2026-08-01T06:00:00Z', end: '2026-10-01T06:00:00Z' }, NOW), 120);
    assert.equal(longRunPenalty({ start: '2021-01-01T06:00:00Z', end: '2031-01-01T06:00:00Z' }, NOW), 250);
  });

  it('rewards items that start or end soon', () => {
    assert.equal(changeBonus({ start: '2026-09-09T20:00:00Z' }, NOW), 20);
    assert.equal(changeBonus({ start: '2026-09-13T20:00:00Z' }, NOW), 10);
    assert.equal(changeBonus({ start: '2026-10-13T20:00:00Z' }, NOW), 0);
  });

  it('ranks a closure that starts tonight above a years-old lane restriction', () => {
    const semiPermanent = feature({
      id: 'lane-restriction',
      cat: 'afsluiting',
      sev: 4,
      start: '2019-06-01T00:00:00Z',
      end: '2031-05-31T22:00:00Z',
    });
    const tonight = feature({
      id: 'tonight',
      cat: 'afsluiting',
      sev: 2,
      start: '2026-09-09T20:00:00Z',
      end: '2026-09-10T04:00:00Z',
    });
    assert.equal(impactScore(semiPermanent.properties, NOW), 4 * 100 - 250);
    assert.equal(impactScore(tonight.properties, NOW), 2 * 100 + 20);
    assert.ok(compareByImpact(tonight.properties, semiPermanent.properties, NOW) < 0);
    assert.deepEqual(sortItems([semiPermanent, tonight], 'impact', null, NOW).map((f) => f.properties.id), [
      'tonight',
      'lane-restriction',
    ]);
  });

  it('still puts the most severe short measure first', () => {
    const heavy = feature({ id: 'heavy', cat: 'afsluiting', sev: 4, end: '2026-09-09T20:00:00Z' });
    const light = feature({ id: 'light', sev: 1, end: '2026-09-09T20:00:00Z' });
    assert.deepEqual(sortItems([light, heavy], 'impact', null, NOW).map((f) => f.properties.id), ['heavy', 'light']);
  });

  it('keeps the explicit sort orders untouched', () => {
    const early = feature({ id: 'early', sev: 1, end: '2026-09-09T20:00:00Z' });
    const late = feature({ id: 'late', sev: 4, start: '2026-09-20T06:00:00Z', end: '2026-09-21T20:00:00Z' });
    assert.deepEqual(sortItems([late, early], 'start', null, NOW).map((f) => f.properties.id), ['early', 'late']);
  });

  it('re-scores the same item for another `now` (the per-item score is cached per moment)', () => {
    // Same objects compared at two moments: the cache must not carry the first score over.
    const series = feature({ id: 'series', cat: 'afsluiting', sev: 2, start: '2026-09-09T20:00:00Z', end: '2026-09-10T04:00:00Z' });
    const plain = feature({ id: 'plain', cat: 'afsluiting', sev: 2, start: '2026-11-01T20:00:00Z', end: '2026-11-02T04:00:00Z' });
    assert.ok(compareByImpact(series.properties, plain.properties, NOW) < 0, 'tonight first, now');
    const LATER = Date.parse('2026-11-01T12:00:00Z');
    assert.ok(compareByImpact(series.properties, plain.properties, LATER) > 0, 'the November one first, later');
  });

  it('sorts the fixture data exactly like the comparator that scored on every comparison', () => {
    // The original comparator re-parsed and re-scored both items on every call; the cached one
    // must give the same order for the whole data set at several moments.
    const startMs = (p) => {
      const s = time.toMs(p.start);
      return Number.isNaN(s) ? Number.POSITIVE_INFINITY : s;
    };
    const reference = (a, b, now) =>
      impactScore(b, now) - impactScore(a, now) ||
      filter.CATEGORY_PRIORITY[a.cat] - filter.CATEGORY_PRIORITY[b.cat] ||
      startMs(a) - startMs(b) ||
      a.id.localeCompare(b.id);
    const all = ['werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson'].flatMap((f) => readJson(f).features);
    assert.ok(all.length > 20, `the England fixtures hold ${all.length} features`);
    const ids = (fs) => fs.map((f) => f.properties.id);
    for (const now of [NOW, NOW + 6 * MS.hour, NOW + 3 * MS.day, NOW + 60 * MS.day]) {
      const want = [...all].sort((a, b) => reference(a.properties, b.properties, now));
      assert.deepEqual(ids(sortItems(all, 'impact', null, now)), ids(want), new Date(now).toISOString());
      const byStart = [...all].sort((a, b) => startMs(a.properties) - startMs(b.properties) || reference(a.properties, b.properties, now));
      assert.deepEqual(ids(sortItems(all, 'start', null, now)), ids(byStart));
    }
  });

  it('defaults `now` to the current time so existing callers keep working', () => {
    assert.equal(sortItems([feature({ id: 'a' })], 'impact', null).length, 1);
  });
});

describe('window semantics for the "today" and "this weekend" pages', () => {
  const SAT = Date.parse('2026-09-12T12:00:00Z'); // Saturday 13:00 London, inside the weekend

  it('gives the calendar bounds of the weekend (Friday 20:00 to Monday 06:00 London), unclamped', () => {
    assert.equal(new Date(timeWindowBounds('weekend', SAT).from).toISOString(), '2026-09-11T19:00:00.000Z');
    assert.equal(new Date(timeWindowBounds('weekend', SAT).to).toISOString(), '2026-09-14T05:00:00.000Z');
    assert.equal(timeWindowRange('weekend', SAT).from, SAT, 'the clamped range still starts at now');
  });

  it('separates what changes in the window from what merely overlaps it', () => {
    const { from, to } = timeWindowBounds('weekend', SAT);
    const weekendClosure = { start: '2026-09-11T20:00:00Z', end: '2026-09-13T04:00:00Z' };
    const semiPermanent = { start: '2019-06-01T00:00:00Z', end: '2031-05-31T22:00:00Z' };
    const nextTuesday = { start: '2026-09-15T06:00:00Z', end: '2026-09-15T16:00:00Z' };
    assert.equal(windowRelevance(weekendClosure, from, to), 'changes');
    assert.equal(windowRelevance(semiPermanent, from, to), 'background');
    assert.equal(windowRelevance(nextTuesday, from, to), 'outside');
  });

  it('counts a recurring sub-period inside the window as a change', () => {
    const { from, to } = timeWindowBounds('weekend', SAT);
    const nightly = { start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z' };
    assert.equal(windowRelevance(nightly, from, to), 'background');
    assert.equal(
      windowRelevance(nightly, from, to, { periods: [['2026-09-12T20:00:00Z', '2026-09-13T04:00:00Z']] }),
      'changes',
    );
  });

  it('groups a list so the page can report truthful numbers', () => {
    const items = [
      { id: 'weekend', start: '2026-09-11T20:00:00Z', end: '2026-09-13T04:00:00Z' },
      { id: 'permanent', start: '2019-06-01T00:00:00Z', end: '2031-05-31T22:00:00Z' },
      { id: 'next-week', start: '2026-09-15T06:00:00Z', end: '2026-09-15T16:00:00Z' },
    ];
    const groups = groupByWindow(items, 'weekend', SAT);
    assert.deepEqual(groups.changes.map((i) => i.id), ['weekend']);
    assert.deepEqual(groups.background.map((i) => i.id), ['permanent']);
  });
});

// ui/badge.ts belongs to the UI port; these assertions describe the England badge it must give
// (docs/web-port.md: motorway blue, A road green, B road white; no initial for a street).
describe('badge without a road number', () => {
  it('never derives an initial from the place name', () => {
    assert.equal(badge.badgeText('A14'), 'A14');
    assert.equal(badge.badgeText(null), '');
    const html = badge.roadBadge(null, 'lokaal', { place: 'Shrewsbury' });
    assert.match(html, /badge--lokaal/);
    assert.match(html, /badge--glyph/);
    assert.match(html, /<svg/);
    assert.doesNotMatch(html, />S</);
    assert.match(html, /aria-label="Local road in Shrewsbury"/);
  });

  it('gives motorways, A roads and B roads their own badge', () => {
    assert.equal(badge.badgeKind('M25', 'M'), 'm');
    assert.equal(badge.badgeKind('A1(M)', 'M'), 'm', 'A1(M) is signed as a motorway');
    assert.equal(badge.badgeKind('A14', 'A'), 'a');
    assert.equal(badge.badgeKind('B1234', 'B'), 'b');
    const a = badge.roadBadge('A14', 'A', {});
    assert.match(a, /badge--a/);
    assert.doesNotMatch(a, /badge--glyph/);
    assert.match(a, />A14</);
    assert.equal(badge.badgeLabel('M25'), 'Road M25');
  });
});
