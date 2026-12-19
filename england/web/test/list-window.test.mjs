/**
 * Regression tests for the window semantics of the data-driven list pages (England:
 * /road-closures/, /today/, /tonight/, /this-weekend/; docs/web-port.md "Pages and URLs").
 *
 * On the Dutch sister site every page once counted "overlaps the window" as "active now", so its
 * weekend page reported 4,544 items as active for a weekend — nearly all of them years-long
 * measures that merely cross Friday 20:00. Street Manager's standing permits make the same mistake
 * easy here. These tests pin down the split (`groupByWindow` against the *calendar* bounds of the
 * window, Europe/London) and the sentence that names it. England has no queue data, so the Dutch
 * /files/ page and its tests are gone (web-port.md "Removed"); /tonight/ is new.
 *
 * The groupByWindow blocks are the data layer (data/filter.ts) and call it with the window id
 * itself; the page-to-window map and the summary sentences live in ui/list-summary.ts.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filter, format, listSummary as summaryModule, time } from './helpers/src.mjs';

const { groupByWindow } = filter;
const { backgroundPhrase } = format;
const { MS } = time;

/** Wednesday 2026-09-09, 13:00 in Europe/London (BST). */
const WED = Date.parse('2026-09-09T12:00:00Z');
/** Saturday 2026-09-12, 13:00 London — inside the Friday 20:00 → Monday 06:00 weekend. */
const SAT = Date.parse('2026-09-12T12:00:00Z');

const iso = (ms) => new Date(ms).toISOString();
const item = (id, startMs, endMs) => ({ id, start: iso(startMs), end: endMs === null ? null : iso(endMs) });

/** A measure that has been standing for years and runs for years more. */
const semiPermanent = (id, now) => item(id, now - 900 * MS.day, now + 900 * MS.day);

const ids = (list) => list.map((i) => i.id);

/** The list page (a `LIST_WINDOW` key) that shows time window `win`. */
const pageFor = (win) => Object.keys(summaryModule.LIST_WINDOW).find((k) => summaryModule.LIST_WINDOW[k] === win);

describe('list pages use the window the page is about', () => {
  it('maps the pages to the closures week, today, tonight and the weekend, and has no queue page', () => {
    const { LIST_WINDOW } = summaryModule;
    assert.deepEqual(Object.values(LIST_WINDOW).sort(), ['7d', 'today', 'tonight', 'weekend']);
    assert.equal(Object.values(LIST_WINDOW).includes('now'), false, 'a queue page (window "now") does not exist in England');
    assert.equal('files' in LIST_WINDOW, false);
  });

  it('names the collapsed background group once for the whole site', () => {
    const { BACKGROUND_TITLE, LIST_TITLES, LIST_WINDOW } = summaryModule;
    assert.match(BACKGROUND_TITLE, /for some time|for a while|longer/i);
    for (const id of Object.keys(LIST_WINDOW)) {
      assert.ok(LIST_TITLES[id].backgroundNote.length > 20, `${id} explains the group`);
      assert.ok(LIST_TITLES[id].active.length > 0, `${id} has an active heading`);
    }
  });
});

describe('/this-weekend/ counts what changes in the weekend', () => {
  const items = [
    item('weekend-closure', Date.parse('2026-09-11T20:00:00Z'), Date.parse('2026-09-13T04:00:00Z')),
    item('starts-saturday-night', Date.parse('2026-09-12T20:00:00Z'), Date.parse('2026-09-13T04:00:00Z')),
    semiPermanent('lane-restriction', SAT),
    semiPermanent('multi-year-closure', SAT),
    item('next-week', Date.parse('2026-09-15T06:00:00Z'), Date.parse('2026-09-15T16:00:00Z')),
    item('last-week', Date.parse('2026-09-01T06:00:00Z'), Date.parse('2026-09-02T16:00:00Z')),
  ];

  const groups = groupByWindow(items, 'weekend', SAT);

  it('keeps only the measures that start or end inside the weekend as changes', () => {
    assert.deepEqual(ids(groups.changes), ['weekend-closure', 'starts-saturday-night']);
  });

  it('moves the semi-permanent measures to the background group', () => {
    assert.deepEqual(ids(groups.background), ['lane-restriction', 'multi-year-closure']);
  });

  it('drops what does not touch the weekend at all', () => {
    const kept = new Set([...ids(groups.changes), ...ids(groups.background)]);
    assert.equal(kept.has('next-week'), false);
    assert.equal(kept.has('last-week'), false);
  });

  it('never puts one item in both groups', () => {
    const overlap = ids(groups.changes).filter((id) => ids(groups.background).includes(id));
    assert.deepEqual(overlap, []);
  });

  it('starts the weekend at Friday 20:00 London, not 20:00 UTC', () => {
    // 19:30 UTC on Friday is 20:30 BST: inside the weekend.
    const fridayEvening = [item('friday-2030', Date.parse('2026-09-11T19:30:00Z'), Date.parse('2026-09-11T23:00:00Z'))];
    assert.deepEqual(ids(groupByWindow(fridayEvening, 'weekend', SAT).changes), ['friday-2030']);
  });

  it('says what the list is instead of counting it', () => {
    const page = pageFor('weekend');
    const full = summaryModule.listSummary(page, { changes: 2, active: 1, upcoming: 1, background: 2 });
    assert.match(full, /this weekend/i);
    assert.match(full, /most serious first/i);
    assert.doesNotMatch(full, /\d/, 'no numbers');
    assert.match(summaryModule.listSummary(page, { changes: 0, active: 0, upcoming: 0, background: 0 }), /nothing.*this weekend/i);
  });
});

describe('/today/ separates today from the standing situation', () => {
  it('counts a measure that starts later today as a change and a years-long one as background', () => {
    const items = [
      item('this-evening', Date.parse('2026-09-09T18:00:00Z'), Date.parse('2026-09-09T21:00:00Z')),
      item('since-monday-short', WED - 2 * MS.day, WED + 2 * MS.day),
      semiPermanent('since-2024', WED),
    ];
    const groups = groupByWindow(items, 'today', WED);
    assert.deepEqual(ids(groups.changes), ['this-evening', 'since-monday-short']);
    assert.deepEqual(ids(groups.background), ['since-2024']);
  });

  it('says what the list is, without numbers', () => {
    const page = pageFor('today');
    const full = summaryModule.listSummary(page, { changes: 34, active: 12, upcoming: 22, background: 4729 });
    assert.match(full, /today/i);
    assert.match(full, /most serious first/i);
    assert.doesNotMatch(full, /\d/, 'no numbers');
    assert.match(summaryModule.listSummary(page, { changes: 0, active: 0, upcoming: 0, background: 0 }), /nothing.*today/i);
  });
});

describe('/tonight/ shows the overnight closures', () => {
  // Tonight is 18:00 today → 06:00 tomorrow London (time.ts), the hours of National Highways'
  // overnight motorway closures.
  const items = [
    item('m25-overnight', Date.parse('2026-09-09T20:00:00Z'), Date.parse('2026-09-10T04:00:00Z')),
    item('daytime-only', WED - 6 * MS.hour, WED + 3 * MS.hour),
    semiPermanent('standing-permit', WED),
    item('tomorrow-night', Date.parse('2026-09-10T20:00:00Z'), Date.parse('2026-09-11T04:00:00Z')),
  ];
  const groups = groupByWindow(items, 'tonight', WED);

  it('keeps the overnight closure and drops what ends before the evening or starts tomorrow night', () => {
    assert.deepEqual(ids(groups.changes), ['m25-overnight']);
  });

  it('parks the standing permit in the background group', () => {
    assert.deepEqual(ids(groups.background), ['standing-permit']);
  });
});

describe('/road-closures/ uses the seven-day horizon', () => {
  const items = [
    item('ends-in-two-days', WED - 3 * MS.day, WED + 2 * MS.day),
    item('starts-friday', WED + 2 * MS.day, WED + 3 * MS.day),
    item('starts-in-ten-days', WED + 10 * MS.day, WED + 11 * MS.day),
    semiPermanent('multi-year-closure', WED),
  ];
  const groups = groupByWindow(items, '7d', WED);

  it('treats a closure that ends or starts within a week as news', () => {
    assert.deepEqual(ids(groups.changes), ['ends-in-two-days', 'starts-friday']);
  });

  it('parks the multi-year closures in the background group', () => {
    assert.deepEqual(ids(groups.background), ['multi-year-closure']);
  });

  it('spells out both halves of the count', () => {
    const page = pageFor('7d');
    const full = summaryModule.listSummary(page, { changes: 40, active: 12, upcoming: 28, background: 3024 });
    assert.match(full, /^12 /);
    assert.match(full, / · 28 /);
    assert.ok(full.endsWith(backgroundPhrase(3024)), full);
    assert.match(summaryModule.listSummary(page, { changes: 0, active: 0, upcoming: 0, background: 0 }), /no closures/i);
    const backgroundOnly = summaryModule.listSummary(page, { changes: 0, active: 0, upcoming: 0, background: 7 });
    assert.match(backgroundOnly, /nothing/i);
    assert.ok(backgroundOnly.endsWith(backgroundPhrase(7)), backgroundOnly);
  });
});

describe('backgroundPhrase', () => {
  it('is grammatical in the singular and groups thousands the British way', () => {
    assert.equal(backgroundPhrase(1), '1 long-term measure has been in place for some time');
    assert.equal(backgroundPhrase(2), '2 long-term measures have been in place for some time');
    assert.equal(backgroundPhrase(4729), '4,729 long-term measures have been in place for some time');
  });

  it('is the same sentence the closures summary ends with', () => {
    assert.ok(summaryModule.listSummary(pageFor('7d'), { changes: 1, active: 1, upcoming: 0, background: 12 }).endsWith(backgroundPhrase(12)));
  });
});
