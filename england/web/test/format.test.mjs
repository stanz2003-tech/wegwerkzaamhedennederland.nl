/**
 * Unit tests for web/src/ui/format.ts (en-GB formatting: dates in Europe/London, durations,
 * status lines, labels, numbers), against england/docs/style-guide.md.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TRAFFIC_MANAGEMENT } from '../../pipeline/src/street-manager.js';
import { format, types } from './helpers/src.mjs';

const {
  asOfLabel, delayLabel, directionLabel, esc, fmtDate, fmtDateTimeFull, fmtDay, fmtDayTime, fmtDayTimeYear,
  fmtDuration, fmtPeriod, fmtPeriodMs, fmtRemaining, fmtTime, fmtWeekdayShort, formatCount, lanesLabel,
  overrunStatus, plural, probabilityLabel, queueLabel, relatedIds, relatedNote, sourceLabel, speedLimitLabel,
  statusLine, subLabel, vehiclesLabel, backgroundPhrase,
} = format;

const ms = (iso) => Date.parse(iso);
/** Wednesday 9 September 2026, 13:00 London (BST). */
const NOW = ms('2026-09-09T12:00:00Z');
/** Saturday 12 September 2026, 22:00 London (BST). */
const SAT_22 = ms('2026-09-12T21:00:00Z');
/** Monday 5 January 2026, 08:05 London (GMT). */
const WINTER = ms('2026-01-05T08:05:00Z');

describe('date and time formatting (Europe/London, en-GB)', () => {
  it('formats times in London time in both summer and winter', () => {
    assert.equal(fmtTime(SAT_22), '22:00');
    assert.equal(fmtTime(WINTER), '08:05');
  });

  it('formats days as "Sat 12 Sep"', () => {
    assert.equal(fmtDay(SAT_22), 'Sat 12 Sep');
    assert.equal(fmtDay(WINTER), 'Mon 5 Jan');
  });

  it('formats day + time without a comma', () => {
    assert.equal(fmtDayTime(SAT_22), 'Sat 12 Sep 22:00');
    assert.equal(fmtDayTime(WINTER), 'Mon 5 Jan 08:05');
  });

  it('adds the year only when it is not the year of now', () => {
    assert.equal(fmtDayTimeYear(SAT_22, NOW), 'Sat 12 Sep 22:00');
    assert.equal(fmtDayTimeYear(ms('2027-12-31T15:00:00Z'), NOW), 'Fri 31 Dec 2027 15:00');
  });

  it('formats long dates and full date-times', () => {
    assert.equal(fmtDate(SAT_22), '12 September 2026');
    assert.equal(fmtDateTimeFull(SAT_22), 'Saturday 12 September 2026 at 22:00');
  });

  it('formats a short weekday', () => {
    assert.equal(fmtWeekdayShort(SAT_22), 'Sat');
    assert.equal(fmtWeekdayShort(WINTER), 'Mon');
  });

  it('says when a list was made: "As of Mon 23 Nov 14:10"', () => {
    assert.equal(asOfLabel(ms('2026-11-23T14:10:00Z')), 'As of Mon 23 Nov 14:10');
    assert.equal(asOfLabel(Number.NaN), '');
  });

  it('shows a dash for an unusable timestamp', () => {
    for (const fn of [fmtTime, fmtDay, fmtDayTime, fmtDate, fmtDateTimeFull, fmtWeekdayShort]) {
      assert.equal(fn(Number.NaN), '–');
      assert.equal(fn(Number.POSITIVE_INFINITY), '–');
    }
  });
});

describe('fmtDuration', () => {
  it('formats minutes, hours, days, weeks, months and years', () => {
    assert.equal(fmtDuration(0), 'less than 1 min');
    assert.equal(fmtDuration(20_000), 'less than 1 min');
    assert.equal(fmtDuration(30_000), '1 min'); // rounds up to the nearest minute
    assert.equal(fmtDuration(45 * 60_000), '45 min');
    assert.equal(fmtDuration(135 * 60_000), '2 hr 15 min');
    assert.equal(fmtDuration(2 * 3_600_000), '2 hr');
    assert.equal(fmtDuration(24 * 3_600_000), '1 day');
    assert.equal(fmtDuration(3 * 86_400_000), '3 days');
    assert.equal(fmtDuration(20 * 86_400_000), '3 weeks');
    assert.equal(fmtDuration(70 * 86_400_000), '2 months');
    assert.equal(fmtDuration(400 * 86_400_000), '13 months');
    assert.equal(fmtDuration(547 * 86_400_000), '1 year');
    assert.equal(fmtDuration(800 * 86_400_000), '2 years');
  });

  it('returns nothing for negative or non-finite input', () => {
    assert.equal(fmtDuration(-5), '');
    assert.equal(fmtDuration(Number.NaN), '');
    assert.equal(fmtDuration(Number.POSITIVE_INFINITY), '');
  });
});

describe('fmtRemaining and statusLine', () => {
  it('says how long something still runs', () => {
    assert.equal(fmtRemaining(ms('2026-09-09T14:15:00Z'), NOW), '2 hr 15 min left');
    assert.equal(fmtRemaining(ms('2026-09-09T12:45:00Z'), NOW), '45 min left');
    assert.equal(fmtRemaining(Number.POSITIVE_INFINITY, NOW), '');
  });

  it('describes an active item with its remaining time', () => {
    const line = statusLine({ start: '2026-09-09T06:00:00Z', end: '2026-09-09T14:15:00Z' }, NOW);
    assert.deepEqual(line, { kind: 'active', text: 'Active now · 2 hr 15 min left' });
  });

  it('describes an active item without an end', () => {
    assert.deepEqual(statusLine({ start: '2026-09-09T06:00:00Z' }, NOW), { kind: 'active', text: 'Active now · no end date given' });
    assert.deepEqual(statusLine({ start: '2024-01-01T00:00:00Z' }, NOW), { kind: 'active', text: 'Long-term measure · end date unknown' });
  });

  it('an end more than a week away is "until the end of" its last day; a date-only end names the day before midnight', () => {
    assert.equal(statusLine({ start: '2026-09-04T06:00:00Z', end: '2026-09-25T15:00:00Z' }, NOW).text, 'Active now · until the end of Fri 25 Sep');
    assert.equal(statusLine({ start: '2026-09-04T06:00:00Z', end: '2026-09-25T23:00:00Z' }, NOW).text, 'Active now · until the end of Fri 25 Sep');
  });

  it('a long-term measure gives its end as a date', () => {
    assert.equal(statusLine({ start: '2024-01-01T00:00:00Z', end: '2031-05-31T15:00:00Z' }, NOW).text, 'Long-term measure · until 31 May 2031');
    assert.equal(statusLine({ start: '2024-01-01T00:00:00Z', end: '2031-05-31T23:00:00Z' }, NOW).text, 'Long-term measure · until the end of 31 May 2031');
  });

  it('describes an upcoming item with day + time within a week and a date beyond', () => {
    assert.deepEqual(statusLine({ start: '2026-09-12T21:00:00Z' }, NOW), { kind: 'upcoming', text: 'Starts Sat 12 Sep 22:00' });
    assert.deepEqual(statusLine({ start: '2026-10-12T21:00:00Z' }, NOW), { kind: 'upcoming', text: 'Starts 12 October 2026' });
  });

  it('a start date without a time is the day alone, never "00:00"', () => {
    assert.equal(statusLine({ start: '2026-09-11T23:00:00Z' }, NOW).text, 'Starts Sat 12 Sep');
  });

  it('describes a finished item', () => {
    const line = statusLine({ start: '2026-09-01T06:00:00Z', end: '2026-09-02T15:00:00Z' }, NOW);
    assert.deepEqual(line, { kind: 'past', text: 'Ended · Wed 2 Sep 16:00' });
  });
});

describe('overrunning permits (Street Manager, no completion notice)', () => {
  // SM-5B100EVC169747-03, Cobbold Street, Ipswich (1 Dec 2026 run): no end, due 2026-11-28T00:00Z.
  const span = { start: '2026-11-20T00:00:00Z' };
  const detail = { overrun: true, due: '2026-11-28T00:00:00Z' };
  const AT = ms('2026-12-01T12:00:00Z');

  it('says when it was due to finish, the day before a midnight due date', () => {
    assert.equal(overrunStatus(detail.due, AT), 'Was due to finish on Fri 27 Nov. No completion notice yet.');
    assert.deepEqual(statusLine(span, AT, detail), { kind: 'active', text: 'Was due to finish on Fri 27 Nov. No completion notice yet.' });
    assert.equal(format.whenLabel(span, AT, detail), 'was due to finish on Fri 27 Nov, no completion notice yet');
  });

  it('a due time with a clock keeps it; an unknown due date still says there is no notice', () => {
    assert.equal(overrunStatus(ms('2026-11-27T16:30:00Z'), AT), 'Was due to finish on Fri 27 Nov at 16:30. No completion notice yet.');
    assert.equal(overrunStatus(undefined, AT), 'Past its end date. No completion notice yet.');
  });

  it('without the detail (the map) it is an open end', () => {
    assert.equal(statusLine(span, AT).text, 'Active now · no end date given');
  });
});

describe('fmtPeriod', () => {
  it('collapses a period inside one day', () => {
    assert.equal(fmtPeriod('2026-09-12T21:00:00Z', '2026-09-12T22:30:00Z'), 'Sat 12 Sep 22:00–23:30');
  });

  it('spells out both ends across days, joined by "to"', () => {
    assert.equal(fmtPeriod('2026-09-12T21:00:00Z', '2026-09-14T04:00:00Z'), 'Sat 12 Sep 22:00 to Mon 14 Sep 05:00');
    // NH-00532305-001-A38 (1 Dec 2026): a night 20:00–06:00 UTC is 20:00–06:00 GMT.
    assert.equal(fmtPeriod('2026-12-01T20:00:00Z', '2026-12-02T06:00:00Z'), 'Tue 1 Dec 20:00 to Wed 2 Dec 06:00');
  });

  it('says "from" without an end', () => {
    assert.equal(fmtPeriod('2026-09-12T21:00:00Z', null), 'from Sat 12 Sep 22:00');
    assert.equal(fmtPeriod('2026-09-12T21:00:00Z', undefined), 'from Sat 12 Sep 22:00');
  });

  it('never prints 00:00 for a date without a time', () => {
    assert.equal(fmtPeriod('2026-12-14T00:00:00Z', '2026-12-19T00:00:00Z'), 'Mon 14 Dec to Fri 18 Dec');
    assert.equal(fmtPeriod('2026-12-14T00:00:00Z', '2026-12-15T00:00:00Z'), 'Mon 14 Dec');
    assert.equal(fmtPeriod('2026-12-14T00:00:00Z', null), 'from Mon 14 Dec');
    assert.equal(fmtPeriod('2026-12-07T08:00:00Z', '2026-12-12T00:00:00Z'), 'Mon 7 Dec 08:00 to the end of Fri 11 Dec');
    assert.equal(fmtPeriod('2026-12-01T20:00:00Z', '2026-12-02T00:00:00Z'), 'Tue 1 Dec 20:00 to midnight');
  });

  it('fmtPeriodMs behaves the same for epoch input', () => {
    assert.equal(fmtPeriodMs(SAT_22, ms('2026-09-12T22:30:00Z')), 'Sat 12 Sep 22:00–23:30');
    assert.equal(fmtPeriodMs(SAT_22, ms('2026-09-14T04:00:00Z')), 'Sat 12 Sep 22:00 to Mon 14 Sep 05:00');
    assert.equal(fmtPeriodMs(SAT_22, Number.POSITIVE_INFINITY), 'from Sat 12 Sep 22:00');
  });
});

describe('impact labels', () => {
  it('prefers an exact delay in minutes over the band', () => {
    assert.equal(delayLabel('upToTenMinutes', undefined), 'up to 10 minutes');
    assert.equal(delayLabel('upToTenMinutes', 1140), '19 min');
    assert.equal(delayLabel(undefined, 30), '1 min');
    assert.equal(delayLabel(undefined, 0), null);
    assert.equal(delayLabel(undefined, undefined), null);
    assert.equal(delayLabel('longerThanThreeHours', undefined), 'more than 3 hours');
  });

  it('gives queue lengths in yards and miles, never kilometres', () => {
    assert.equal(queueLabel(100), '110 yards');
    assert.equal(queueLabel(1609.344), '1 mile');
    assert.equal(queueLabel(2000), '1.2 miles');
    assert.equal(queueLabel(20_000), '12 miles');
    assert.equal(queueLabel(0), null);
    assert.equal(queueLabel(undefined), null);
  });

  it('names a speed limit in mph', () => {
    assert.equal(speedLimitLabel(40), '40mph speed limit');
    assert.equal(speedLimitLabel(0), null);
    assert.equal(speedLimitLabel(undefined), null);
  });

  it('labels lanes in plain words, never "0 lanes closed"', () => {
    assert.equal(lanesLabel({ closed: 1, open: 2, total: 3 }), '1 of 3 lanes closed');
    assert.equal(lanesLabel({ closed: 1, open: 1 }), '1 of 2 lanes closed');
    assert.equal(lanesLabel({ closed: 2 }), '2 lanes closed');
    assert.equal(lanesLabel({ closed: 1 }), '1 lane closed');
    assert.equal(lanesLabel({ closed: 0, open: 1 }), 'all lanes open');
    assert.equal(lanesLabel({ open: 2 }), '2 lanes open');
    assert.equal(lanesLabel({ total: 2 }), '2 lanes');
    assert.equal(lanesLabel({ total: 1 }), '1 lane');
    assert.equal(lanesLabel(undefined), null);
    assert.equal(lanesLabel({}), null);
  });

  it('prefers from → to over the coded direction, and says "towards"', () => {
    assert.equal(directionLabel('both', 'J10', 'J11'), 'J10 → J11');
    assert.equal(directionLabel(undefined, 'Ipswich'), 'from Ipswich (direction not given)');
    assert.equal(directionLabel(undefined, undefined, 'Guildford'), 'towards Guildford');
    assert.equal(directionLabel('positive'), null, 'coded directions mean nothing to a driver');
    assert.equal(directionLabel('negative'), null);
    assert.equal(directionLabel('both'), 'both directions');
    assert.equal(directionLabel(undefined), null);
  });

  it('labels probability in plain words', () => {
    assert.equal(probabilityLabel('certain'), 'certain');
    assert.equal(probabilityLabel('probable'), 'Start not confirmed yet');
    assert.equal(probabilityLabel('riskOf'), 'May not go ahead');
    assert.equal(probabilityLabel(undefined), null);
  });

  it('a recent overrun is "probable" too, but its start is long confirmed: no start line (9 Dec 2026)', () => {
    // The pipeline marks both an unconfirmed start and a permit up to two days past its end as
    // probable (street-manager.js). For the second the due-date line says what is uncertain.
    assert.equal(probabilityLabel('probable', { overrun: true }), null);
    assert.equal(probabilityLabel('probable', { overrun: false }), 'Start not confirmed yet');
  });

  it('labels vehicles in plain words, each label once', () => {
    assert.equal(vehiclesLabel(['lorry', 'bicycle']), 'lorries, cyclists');
    assert.equal(vehiclesLabel(['pedestrian']), 'pedestrians');
    assert.equal(vehiclesLabel(['lorry', 'heavyGoodsVehicle', 'bicycle']), 'lorries, cyclists');
    // A type the site has no word for never reaches the page as a code.
    assert.equal(vehiclesLabel(['someNewType']), 'other traffic');
    assert.equal(vehiclesLabel([]), null);
    assert.equal(vehiclesLabel(undefined), null);
  });
});

describe('subLabel: every sub the England pipeline produces has words', () => {
  it('labels every Street Manager traffic management type (england/pipeline/src/street-manager.js)', () => {
    for (const code of Object.keys(TRAFFIC_MANAGEMENT)) {
      const label = subLabel(code);
      assert.ok(label && !label.includes('_'), `label for ${code}`);
    }
  });

  it('uses the style-guide wording', () => {
    assert.equal(subLabel('road_closure'), 'Road closed');
    assert.equal(subLabel('two_way_signals'), 'Two-way temporary traffic lights');
    assert.equal(subLabel('multi_way_signals'), 'Multi-way temporary traffic lights');
    assert.equal(subLabel('give_and_take'), 'Give and take (narrow road, no lights)');
    assert.equal(subLabel('priority_working'), 'Priority signs (one direction gives way)');
    assert.equal(subLabel('stop_go_boards'), 'Stop/go boards');
    // The real data says convoy_workings (1 Dec 2026: 7 permits); the style guide convoy_working.
    assert.equal(subLabel('convoy_workings'), 'Convoy working (you follow a lead vehicle)');
    assert.equal(subLabel('convoy_working'), 'Convoy working (you follow a lead vehicle)');
    // 752 permits on 1 Dec 2026.
    assert.equal(subLabel('temp_obstruction_15_minute_delay'), 'Temporary obstruction (delays of up to 15 minutes)');
  });

  it('labels the National Highways and TfL measures and every side closure as types.ts names it', () => {
    for (const sub of ['laneClosures', 'roadClosed', 'carriagewayClosures', 'contraflow', 'temporaryTrafficLights']) assert.ok(subLabel(sub), sub);
    for (const [sub, label] of Object.entries(types.SIDE_CLOSURE_SUBS)) assert.equal(subLabel(sub), label);
  });

  it('returns null for anything unknown, including object keys', () => {
    assert.equal(subLabel('somethingNew'), null);
    assert.equal(subLabel('toString'), null);
    assert.equal(subLabel(null), null);
  });
});

describe('sourceLabel: who does the works', () => {
  it('keeps a promoter name, tidies whitespace, and spells out the national sources', () => {
    assert.equal(sourceLabel('Thames Water'), 'Thames Water');
    assert.equal(sourceLabel('  Cadent   Gas Limited '), 'Cadent Gas Limited');
    assert.equal(sourceLabel('National Highways'), 'National Highways');
    assert.equal(sourceLabel('TfL'), 'Transport for London');
    assert.equal(sourceLabel(null), '');
  });
});

describe('numbers and escaping', () => {
  it('formats numbers with a comma for thousands', () => {
    assert.equal(formatCount(1_234_567), '1,234,567');
    assert.equal(formatCount(0), '0');
  });

  it('pluralises with the formatted count; the plural defaults to one + "s"', () => {
    assert.equal(plural(1, 'closure'), '1 closure');
    assert.equal(plural(0, 'closure'), '0 closures');
    assert.equal(plural(2367, 'notice', 'notices'), '2,367 notices');
    assert.equal(plural(3, 'roadworks', 'roadworks'), '3 roadworks');
  });

  it('names long-term measures in one sentence', () => {
    assert.equal(backgroundPhrase(1), '1 long-term measure has been in place for some time');
    assert.equal(backgroundPhrase(4729), '4,729 long-term measures have been in place for some time');
  });

  it('escapes every character that matters in HTML', () => {
    assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
    assert.equal(esc(null), '');
    assert.equal(esc(undefined), '');
    assert.equal(esc(5), '5');
  });
});

describe('merged double publications (ItemDetail.related)', () => {
  it('says in plain words that one work stood in the data more than once, without ids', () => {
    assert.equal(relatedNote(['SM-5A001P-015522-01']), 'These works appeared twice in the data; we show them as one notice.');
    assert.equal(relatedNote(['SM-A-01', 'SM-A-02']), 'These works appeared three times in the data; we show them as one notice.');
    assert.equal(relatedNote(['SM-5A001P-015522-01'])?.includes('SM-'), false, 'the ids go in the reference line');
    assert.deepEqual(relatedIds(['', 'NH-00532305-001-A38']), ['NH-00532305-001-A38']);
  });

  it('stays silent when nothing was merged', () => {
    assert.equal(relatedNote(undefined), null);
    assert.equal(relatedNote([]), null);
    assert.equal(relatedNote(['', '  ']), null, 'empty ids are not a merge');
  });
});

describe('whenLabel and statusAt in clock times', () => {
  const { whenLabel, statusAt } = format;

  it('a running measure ending within a week says until when, not "… left"', () => {
    assert.equal(whenLabel({ start: '2026-09-09T06:00:00Z', end: '2026-09-09T14:15:00Z' }, NOW), 'until Wed 9 Sep 15:15');
    assert.equal(whenLabel({ start: '2026-09-04T06:00:00Z', end: '2026-09-25T15:00:00Z' }, NOW), 'until the end of Fri 25 Sep');
  });

  it('a date-only end within a week: "until the end of" (SM-5A001P-015522-02, Churchill Place, 9 Dec 2026)', () => {
    assert.equal(whenLabel({ start: '2026-12-07T08:00:00Z', end: '2026-12-12T00:00:00Z' }, ms('2026-12-09T12:00:00Z')), 'until the end of Fri 11 Dec');
  });

  it('future: "starts …"; no end: "no end date given"', () => {
    assert.equal(whenLabel({ start: '2026-09-12T21:00:00Z' }, NOW), 'starts Sat 12 Sep 22:00');
    assert.equal(whenLabel({ start: '2026-09-11T23:00:00Z' }, NOW), 'starts Sat 12 Sep');
    assert.equal(whenLabel({ start: '2026-09-09T06:00:00Z' }, NOW), 'no end date given');
    assert.equal(whenLabel({ start: '2024-01-01T00:00:00Z' }, NOW), 'long-term · no end date given');
    assert.equal(whenLabel({ start: '2024-01-01T00:00:00Z', end: '2031-05-31T15:00:00Z' }, NOW), 'long-term · until 31 May 2031');
  });

  it('counts from the moment it is given, not from today', () => {
    // At Sat 12 Sep 23:00 the same span runs and ends within a week.
    assert.equal(whenLabel({ start: '2026-09-12T21:00:00Z', end: '2026-09-14T04:00:00Z' }, ms('2026-09-12T22:00:00Z')), 'until Mon 14 Sep 05:00');
  });

  it('statusAt says "Active now" only for now, else names the chosen moment', () => {
    // Ends Thu 29 Oct 16:00 GMT (after the clocks go back on the 25th).
    const span = { start: '2026-09-04T06:00:00Z', end: '2026-10-29T16:00:00Z' };
    assert.equal(statusAt(span, NOW, NOW).text, 'Active now · until the end of Thu 29 Oct');
    assert.deepEqual(statusAt(span, NOW, ms('2026-10-21T11:00:00Z')), { kind: 'active', text: 'On Wed 21 Oct at 12:00: in progress (until the end of Thu 29 Oct)' });
    assert.equal(
      statusAt({ start: '2026-09-12T21:00:00Z', end: '2026-09-13T04:00:00Z' }, NOW, ms('2026-09-10T11:00:00Z')).text,
      'On Thu 10 Sep at 12:00: not started yet (starts Sat 12 Sep 22:00)',
    );
    assert.equal(
      statusAt({ start: '2026-09-01T06:00:00Z', end: '2026-09-02T15:00:00Z' }, NOW, ms('2026-09-05T11:00:00Z')).text,
      'On Sat 5 Sep at 12:00: already ended (Wed 2 Sep 16:00)',
    );
  });
});

describe('kindLabel: no sub that repeats or contradicts the pill', () => {
  const { kindLabel } = format;
  // The category words are ui/categories.ts's; these tests only fix what kindLabel adds to them.
  const werk = kindLabel('werk', null);
  const afsluiting = kindLabel('afsluiting', null);

  it('hides the effect subs the verdict pill already says', () => {
    assert.equal(kindLabel('afsluiting', 'road_closure'), afsluiting);
    assert.equal(kindLabel('afsluiting', 'carriagewayClosures'), afsluiting);
    assert.equal(kindLabel('afsluiting', 'roadClosed'), afsluiting);
    assert.equal(kindLabel('werk', 'laneClosures'), werk);
    assert.equal(kindLabel('werk', 'exitSlipRoadClosed'), werk, 'the pill names the slip road');
  });

  it('a speed restriction is hidden only when the pill names the speed', () => {
    assert.equal(kindLabel('werk', 'speedRestrictionInOperation', { spd: 40 }), werk);
    assert.equal(kindLabel('werk', 'speedRestrictionInOperation'), `${werk} · Temporary speed limit`);
  });

  it('keeps how traffic is managed, which the pill does not say', () => {
    assert.equal(kindLabel('werk', 'two_way_signals'), `${werk} · Two-way temporary traffic lights`);
    assert.equal(kindLabel('werk', 'give_and_take'), `${werk} · Give and take (narrow road, no lights)`);
    assert.equal(kindLabel('werk', 'contraflow'), `${werk} · Contraflow`);
    assert.equal(kindLabel('werk', 'somethingNew'), werk);
  });
});

describe('reportedMeasureLabel: a measure exactly as the source filled it in', () => {
  const { reportedMeasureLabel } = format;

  it('names the measure, the part of the road and who it is for', () => {
    assert.equal(reportedMeasureLabel({ t: 'carriagewayClosures', cw: ['exitSlipRoad'] }), 'carriageway closed · on: exit slip road');
    assert.equal(
      reportedMeasureLabel({ t: 'carriagewayClosures', cw: ['mainCarriageway'], veh: ['lorry', 'bus'] }),
      'carriageway closed · on: main carriageway · for: lorries, buses',
    );
    assert.equal(reportedMeasureLabel({ t: 'laneClosures', n: 2, cw: ['mainCarriageway'] }), 'lane closed · 2 lanes · on: main carriageway');
    assert.equal(reportedMeasureLabel({ t: 'speedRestrictionInOperation', spd: 40 }), 'speed limit · 40mph');
    assert.equal(reportedMeasureLabel({ t: 'followDiversionSigns' }), 'signed diversion');
  });

  it('never hides a type or a carriageway it has no word for', () => {
    assert.equal(reportedMeasureLabel({ t: 'somethingNew', cw: ['busLane', 'busLane'] }), 'somethingNew · on: busLane');
  });
});
