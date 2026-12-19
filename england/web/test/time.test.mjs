/** Unit tests for web/src/data/time.ts (activity, time windows, Europe/London calendar). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { time } from './helpers/src.mjs';

const {
  DEFAULT_TIME_WINDOW, MS, TIME_WINDOWS, TONIGHT_END_HOUR, TONIGHT_START_HOUR, WHEN_WINDOWS, ageMinutes,
  isActiveAt, isTimeWindowId, itemInterval, matchesTimeWindow, nextStartAfter, overlapsWindow, startOfDay,
  timeWindowBounds, timeWindowRange, toMs, wallClockKey, zonedParts, zonedToMs,
} = time;

/** Wednesday 9 September 2026, 13:00 Europe/London (BST). */
const WED = Date.parse('2026-09-09T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

describe('toMs / itemInterval', () => {
  it('parses ISO timestamps and reports NaN for missing or invalid input', () => {
    assert.equal(toMs('2026-09-09T12:00:00Z'), WED);
    assert.ok(Number.isNaN(toMs(null)));
    assert.ok(Number.isNaN(toMs(undefined)));
    assert.ok(Number.isNaN(toMs('')));
    assert.ok(Number.isNaN(toMs('no date')));
  });

  it('treats a missing end as open ended', () => {
    const open = itemInterval({ start: '2026-09-09T10:00:00Z' });
    assert.equal(open.start, Date.parse('2026-09-09T10:00:00Z'));
    assert.equal(open.end, Number.POSITIVE_INFINITY);
  });

  it('treats an unparsable start as minus infinity', () => {
    assert.equal(itemInterval({ start: 'broken', end: '2026-09-09T13:00:00Z' }).start, Number.NEGATIVE_INFINITY);
  });
});

describe('isActiveAt', () => {
  const item = { start: '2026-09-09T10:00:00Z', end: '2026-09-09T14:00:00Z' };

  it('is active inside the interval, inclusive on both edges', () => {
    assert.equal(isActiveAt(item, WED), true);
    assert.equal(isActiveAt(item, Date.parse('2026-09-09T10:00:00Z')), true);
    assert.equal(isActiveAt(item, Date.parse('2026-09-09T14:00:00Z')), true);
  });

  it('is not active before the start or after the end', () => {
    assert.equal(isActiveAt(item, Date.parse('2026-09-09T09:59:00Z')), false);
    assert.equal(isActiveAt(item, Date.parse('2026-09-09T14:01:00Z')), false);
  });

  it('stays active forever without an end', () => {
    assert.equal(isActiveAt({ start: '2020-01-01T00:00:00Z' }, WED), true);
  });
});

describe('overlapsWindow / nextStartAfter', () => {
  it('overlaps when the item touches the window', () => {
    const item = { start: '2026-09-20T00:00:00Z', end: '2026-09-21T00:00:00Z' };
    assert.equal(overlapsWindow(item, WED, Date.parse('2026-09-20T00:00:00Z')), true);
    assert.equal(overlapsWindow(item, WED, Date.parse('2026-09-19T23:59:00Z')), false);
  });

  it('returns the start only when it lies in the future', () => {
    assert.equal(nextStartAfter({ start: '2026-09-20T00:00:00Z' }, WED), Date.parse('2026-09-20T00:00:00Z'));
    assert.equal(nextStartAfter({ start: '2026-09-01T00:00:00Z' }, WED), null);
  });
});

describe('Europe/London calendar helpers', () => {
  it('reports zoned parts with a Sunday-based weekday index', () => {
    assert.deepEqual(zonedParts(WED), { year: 2026, month: 9, day: 9, hour: 13, minute: 0, weekday: 3 });
  });

  it('converts wall-clock time to UTC in both summer and winter time', () => {
    assert.equal(iso(zonedToMs(2026, 7, 1, 12, 0)), '2026-07-01T11:00:00.000Z'); // BST, UTC+1
    assert.equal(iso(zonedToMs(2026, 1, 1, 12, 0)), '2026-01-01T12:00:00.000Z'); // GMT, UTC+0
  });

  it('maps a wall-clock time that does not exist (spring forward) to a real instant', () => {
    // 2026-03-29 01:00 → 02:00 London: 01:30 does not exist and becomes 02:30 BST.
    const ms = zonedToMs(2026, 3, 29, 1, 30);
    assert.equal(iso(ms), '2026-03-29T01:30:00.000Z');
    assert.equal(zonedParts(ms).hour, 2);
  });

  it('startOfDay returns London midnight, not UTC midnight, in summer', () => {
    assert.equal(iso(startOfDay(WED)), '2026-09-08T23:00:00.000Z');
    assert.equal(iso(startOfDay(WED, 1)), '2026-09-09T23:00:00.000Z');
    assert.equal(iso(startOfDay(Date.parse('2026-01-15T12:00:00Z'))), '2026-01-15T00:00:00.000Z');
  });

  it('wallClockKey uses London time, so the same UTC hour differs per season', () => {
    assert.equal(wallClockKey(Date.parse('2026-09-12T19:00:00Z')), '20:00');
    assert.equal(wallClockKey(Date.parse('2026-01-12T19:00:00Z')), '19:00');
    assert.equal(wallClockKey(Date.parse('2026-09-12T19:05:00Z')), '20:05');
  });
});

describe('timeWindowRange', () => {
  it('now is a zero-width window', () => {
    assert.deepEqual(timeWindowRange('now', WED), { from: WED, to: WED });
  });

  it('today runs until the last millisecond of the London day', () => {
    const { from, to } = timeWindowRange('today', WED);
    assert.equal(from, WED);
    assert.equal(iso(to), '2026-09-09T22:59:59.999Z');
  });

  it('tomorrow is the whole next London day', () => {
    const { from, to } = timeWindowRange('tomorrow', WED);
    assert.equal(iso(from), '2026-09-09T23:00:00.000Z');
    assert.equal(iso(to), '2026-09-10T22:59:59.999Z');
  });

  it('7d and 30d are simple offsets', () => {
    assert.equal(timeWindowRange('7d', WED).to - WED, 7 * MS.day);
    assert.equal(timeWindowRange('30d', WED).to - WED, 30 * MS.day);
  });

  it('weekend looks ahead to Friday 20:00 → Monday 06:00 London on a weekday', () => {
    const { from, to } = timeWindowRange('weekend', WED);
    assert.equal(iso(from), '2026-09-11T19:00:00.000Z'); // Friday 20:00 BST
    assert.equal(iso(to), '2026-09-14T05:00:00.000Z'); // Monday 06:00 BST
    assert.equal(to - from, 58 * MS.hour);
  });

  it('weekend clamps `from` to now while the weekend is running', () => {
    const sat = Date.parse('2026-09-12T12:00:00Z');
    const sun = Date.parse('2026-09-13T12:00:00Z');
    const monEarly = Date.parse('2026-09-14T04:00:00Z'); // Monday 05:00 London, still inside
    for (const now of [sat, sun, monEarly]) {
      const { from, to } = timeWindowRange('weekend', now);
      assert.equal(from, now, `from clamped for ${iso(now)}`);
      assert.equal(iso(to), '2026-09-14T05:00:00.000Z');
    }
  });

  it('weekend looks ahead again once Monday 06:00 London has passed', () => {
    const monLate = Date.parse('2026-09-14T06:00:00Z'); // Monday 07:00 London
    assert.equal(iso(timeWindowRange('weekend', monLate).from), '2026-09-18T19:00:00.000Z');
  });

  it('weekend keeps the London wall clock across the DST switch', () => {
    const { from, to } = timeWindowRange('weekend', Date.parse('2026-10-22T10:00:00Z'));
    assert.equal(zonedParts(from).hour, 20);
    assert.equal(zonedParts(to).hour, 6);
  });
});

describe('tonight (18:00 → 06:00 London)', () => {
  it('runs from 18:00 today to 06:00 tomorrow, clamped to now', () => {
    assert.equal(TONIGHT_START_HOUR, 18);
    assert.equal(TONIGHT_END_HOUR, 6);
    const b = timeWindowBounds('tonight', WED);
    assert.equal(iso(b.from), '2026-09-09T17:00:00.000Z'); // 18:00 BST
    assert.equal(iso(b.to), '2026-09-10T05:00:00.000Z'); // 06:00 BST
    assert.deepEqual(timeWindowRange('tonight', WED), b, 'before 18:00 nothing to clamp');
    const at22 = Date.parse('2026-09-09T21:00:00Z');
    assert.deepEqual(timeWindowRange('tonight', at22), { from: at22, to: b.to });
  });

  it('before 06:00 it is the night in progress, not the next one', () => {
    const at3 = Date.parse('2026-09-10T02:00:00Z'); // Thu 03:00 BST
    const b = timeWindowBounds('tonight', at3);
    assert.equal(iso(b.from), '2026-09-09T17:00:00.000Z');
    assert.equal(iso(b.to), '2026-09-10T05:00:00.000Z');
    // From 06:00 on, tonight is the coming evening.
    const at6 = Date.parse('2026-09-10T05:00:00Z');
    assert.equal(iso(timeWindowBounds('tonight', at6).from), '2026-09-10T17:00:00.000Z');
  });

  it('matches a National Highways overnight closure (NH-00532305-001-A38, nights 20:00–06:00 UTC, 1 Dec 2026)', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    const night = { start: '2026-12-01T20:00:00Z', end: '2026-12-02T06:00:00Z' };
    const nextNight = { start: '2026-12-02T20:00:00Z', end: '2026-12-03T06:00:00Z' };
    assert.equal(matchesTimeWindow(night, 'tonight', now), true);
    assert.equal(matchesTimeWindow(nextNight, 'tonight', now), false);
  });
});

describe('DST: the last Sundays of March and October, 2026 and 2027', () => {
  const { dayWindow } = time;
  const hours = (w) => (w.to + 1 - w.from) / MS.hour;
  const cases = [
    // [year, date of the switch, hours of that day, weekend hours, tonight-before hours]
    { name: 'spring 2026', date: '2026-03-29', thursday: '2026-03-26T10:00:00Z', saturday: '2026-03-28T12:00:00Z', day: 23, weekend: 57, tonight: 11 },
    { name: 'autumn 2026', date: '2026-10-25', thursday: '2026-10-22T10:00:00Z', saturday: '2026-10-24T12:00:00Z', day: 25, weekend: 59, tonight: 13 },
    { name: 'spring 2027', date: '2027-03-28', thursday: '2027-03-25T10:00:00Z', saturday: '2027-03-27T12:00:00Z', day: 23, weekend: 57, tonight: 11 },
    { name: 'autumn 2027', date: '2027-10-31', thursday: '2027-10-28T10:00:00Z', saturday: '2027-10-30T12:00:00Z', day: 25, weekend: 59, tonight: 13 },
  ];

  for (const c of cases) {
    it(`${c.name}: ${c.date} has ${c.day} hours and the windows keep the London wall clock`, () => {
      const day = dayWindow(c.date);
      assert.equal(hours(day), c.day);
      assert.equal(zonedParts(day.from).hour, 0);
      assert.equal(zonedParts(day.to + 1).hour, 0);
      const nextDate = new Date(Date.parse(`${c.date}T12:00:00Z`) + MS.day).toISOString().slice(0, 10);
      assert.equal(time.localDateKey(day.to + 1), nextDate);

      const weekend = timeWindowBounds('weekend', Date.parse(c.thursday));
      assert.equal((weekend.to - weekend.from) / MS.hour, c.weekend);
      assert.equal(zonedParts(weekend.from).weekday, 5);
      assert.equal(zonedParts(weekend.from).hour, 20);
      assert.equal(zonedParts(weekend.to).weekday, 1);
      assert.equal(zonedParts(weekend.to).hour, 6);

      const tonight = timeWindowBounds('tonight', Date.parse(c.saturday));
      assert.equal((tonight.to - tonight.from) / MS.hour, c.tonight);
      assert.equal(zonedParts(tonight.from).hour, 18);
      assert.equal(zonedParts(tonight.to).hour, 6);
    });
  }

  it('autumn 2026 in UTC: Fri 20:00 BST → Mon 06:00 GMT; the night part of 25 Oct is 7 hours', () => {
    const { from, to } = timeWindowRange('weekend', Date.parse('2026-10-22T10:00:00Z'));
    assert.equal(iso(from), '2026-10-23T19:00:00.000Z');
    assert.equal(iso(to), '2026-10-26T06:00:00.000Z');
    const w = dayWindow('2026-10-25');
    assert.equal(iso(w.from), '2026-10-24T23:00:00.000Z');
    assert.equal(iso(w.to + 1), '2026-10-26T00:00:00.000Z');
    const night = dayWindow('2026-10-25', 'night');
    assert.equal(night.to + 1 - night.from, 7 * MS.hour);
    assert.equal(iso(dayWindow('2026-10-25', 'evening').from), '2026-10-25T18:00:00.000Z');
  });

  it('spring 2027 in UTC: Fri 20:00 GMT → Mon 06:00 BST; the night part of 28 Mar is 5 hours', () => {
    const { from, to } = timeWindowRange('weekend', Date.parse('2027-03-25T10:00:00Z'));
    assert.equal(iso(from), '2027-03-26T20:00:00.000Z');
    assert.equal(iso(to), '2027-03-29T05:00:00.000Z');
    const night = dayWindow('2027-03-28', 'night');
    assert.equal(night.to + 1 - night.from, 5 * MS.hour);
  });
});

describe('matchesTimeWindow', () => {
  const active = { start: '2026-09-09T10:00:00Z', end: '2026-09-09T18:00:00Z' };
  const laterToday = { start: '2026-09-09T20:00:00Z', end: '2026-09-09T21:30:00Z' };
  const tomorrow = { start: '2026-09-10T06:00:00Z', end: '2026-09-10T15:00:00Z' };
  const nextWeekend = { start: '2026-09-12T08:00:00Z', end: '2026-09-12T16:00:00Z' };
  const farFuture = { start: '2026-11-01T08:00:00Z', end: '2026-11-02T16:00:00Z' };

  it('now behaves exactly like isActiveAt', () => {
    for (const item of [active, laterToday, tomorrow, farFuture]) {
      assert.equal(matchesTimeWindow(item, 'now', WED), isActiveAt(item, WED));
    }
  });

  it('today includes what still starts today but not tomorrow', () => {
    assert.equal(matchesTimeWindow(active, 'today', WED), true);
    assert.equal(matchesTimeWindow(laterToday, 'today', WED), true);
    assert.equal(matchesTimeWindow(tomorrow, 'today', WED), false);
    assert.equal(matchesTimeWindow(tomorrow, 'tomorrow', WED), true);
  });

  it('tonight includes the evening works and leaves the daytime ones out', () => {
    assert.equal(matchesTimeWindow(laterToday, 'tonight', WED), true);
    assert.equal(matchesTimeWindow(active, 'tonight', WED), true, 'ends at 19:00 BST, after 18:00');
    assert.equal(matchesTimeWindow(tomorrow, 'tonight', WED), false, 'starts at 07:00 BST, after 06:00');
  });

  it('weekend only matches items overlapping Friday 20:00 → Monday 06:00', () => {
    assert.equal(matchesTimeWindow(nextWeekend, 'weekend', WED), true);
    assert.equal(matchesTimeWindow(tomorrow, 'weekend', WED), false);
    assert.equal(matchesTimeWindow(active, 'weekend', WED), false);
  });

  it('7d and 30d widen the window', () => {
    assert.equal(matchesTimeWindow(farFuture, '7d', WED), false);
    assert.equal(matchesTimeWindow(farFuture, '30d', WED), false);
    assert.equal(matchesTimeWindow({ start: '2026-09-30T08:00:00Z' }, '30d', WED), true);
    assert.equal(matchesTimeWindow({ start: '2026-09-13T08:00:00Z' }, '7d', WED), true);
  });
});

describe('window ids and data age', () => {
  it('accepts only the seven known ids, with English labels', () => {
    for (const w of TIME_WINDOWS) assert.equal(isTimeWindowId(w.id), true);
    assert.deepEqual(TIME_WINDOWS.map((w) => w.id), ['now', 'today', 'tomorrow', 'tonight', 'weekend', '7d', '30d']);
    assert.deepEqual(TIME_WINDOWS.map((w) => w.label), ['Now', 'Today', 'Tomorrow', 'Tonight', 'This weekend', '7 days', '30 days']);
    assert.equal(isTimeWindowId('never'), false);
    assert.equal(isTimeWindowId('nu'), false, 'the Dutch ids are gone');
    assert.equal(isTimeWindowId('vandaag'), false);
    assert.equal(isTimeWindowId(''), false);
    assert.equal(DEFAULT_TIME_WINDOW, 'now');
    for (const id of WHEN_WINDOWS) assert.equal(isTimeWindowId(id), true);
  });

  it('ageMinutes measures the distance to `generated`', () => {
    assert.equal(ageMinutes('2026-09-09T11:30:00Z', WED), 30);
    assert.equal(ageMinutes('2026-09-09T12:00:00Z', WED), 0);
    assert.ok(Number.isNaN(ageMinutes('unknown', WED)));
  });
});

describe('dayWindow / localDateKey / windowFromNow', () => {
  const { dayWindow, localDateKey, windowFromNow, isDateKey, isDayPart, DAY_PARTS } = time;

  it('a whole day runs from London midnight to the last millisecond before the next one', () => {
    const w = dayWindow('2026-09-09');
    assert.equal(iso(w.from), '2026-09-08T23:00:00.000Z');
    assert.equal(iso(w.to + 1), '2026-09-09T23:00:00.000Z');
    assert.equal(w.from, startOfDay(WED));
  });

  it('day parts cover the day without gaps or overlap, with English ids and labels', () => {
    assert.deepEqual(DAY_PARTS.map((p) => p.id), ['night', 'morning', 'afternoon', 'evening']);
    assert.deepEqual(DAY_PARTS.map((p) => p.label), ['Night', 'Morning', 'Afternoon', 'Evening']);
    const day = dayWindow('2026-09-09');
    const parts = DAY_PARTS.map((p) => dayWindow('2026-09-09', p.id));
    assert.equal(parts[0].from, day.from);
    assert.equal(parts[3].to, day.to);
    for (let i = 1; i < parts.length; i++) assert.equal(parts[i].from, parts[i - 1].to + 1);
    assert.equal(iso(dayWindow('2026-09-09', 'morning').from), '2026-09-09T05:00:00.000Z');
    assert.equal(iso(dayWindow('2026-09-09', 'morning').to + 1), '2026-09-09T11:00:00.000Z');
  });

  it('rejects malformed and impossible dates and unknown parts', () => {
    assert.equal(dayWindow('2026-02-30'), null);
    assert.equal(dayWindow('9-9-2026'), null);
    assert.equal(isDateKey('2026-09-09'), true);
    assert.equal(isDateKey('2026-13-01'), false);
    assert.equal(isDayPart('afternoon'), true);
    assert.equal(isDayPart('middag'), false, 'the Dutch ids are gone');
    assert.equal(isDayPart('lunch'), false);
  });

  it('localDateKey is the London calendar date', () => {
    assert.equal(localDateKey(WED), '2026-09-09');
    assert.equal(localDateKey(Date.parse('2026-09-09T22:30:00Z')), '2026-09-09', '23:30 BST is still the 9th');
    assert.equal(localDateKey(Date.parse('2026-09-09T23:30:00Z')), '2026-09-10');
    assert.equal(localDateKey(Date.parse('2026-12-09T23:30:00Z')), '2026-12-09', 'winter: London = UTC');
  });

  it('windowFromNow clamps today and keeps future windows whole', () => {
    const today = dayWindow('2026-09-09');
    assert.deepEqual(windowFromNow(today, WED), { from: WED, to: today.to });
    const later = dayWindow('2026-09-12');
    assert.deepEqual(windowFromNow(later, WED), later);
    const past = dayWindow('2026-09-01');
    assert.deepEqual(windowFromNow(past, WED), { from: past.to, to: past.to });
  });
});
