/**
 * The fixed English word lists (web/src/data/words.ts) and road numbers (data/road-number.ts),
 * exactly as docs/style-guide.md writes them. Times are London wall-clock times, so the summer
 * cases are one hour off UTC and the winter cases are not.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { roadNumber, words } from './helpers/src.mjs';

const {
  clockLabel, countLabel, dateLabel, dayLabel, dayTimeLabel, distanceWords, durationWords, endDayLabel,
  fullDateLabel, isLondonMidnight, lastDayOf, needsYear, plural, remainingWords, speedWords,
} = words;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Sat 12 Sep 2026 22:00 BST = 21:00 UTC.
const SAT_22 = Date.UTC(2026, 8, 12, 21, 0);
const NOW = Date.UTC(2026, 8, 9, 11, 0);

describe('dates and clock times', () => {
  it('writes the style-guide formats in London time', () => {
    assert.equal(clockLabel(SAT_22), '22:00');
    assert.equal(clockLabel(Date.UTC(2026, 11, 12, 6, 30)), '06:30', 'winter: London = UTC');
    assert.equal(dayLabel(SAT_22), 'Sat 12 Sep');
    assert.equal(dayTimeLabel(SAT_22), 'Sat 12 Sep 22:00');
    assert.equal(dateLabel(SAT_22), '12 September 2026');
    assert.equal(fullDateLabel(SAT_22), 'Saturday 12 September 2026 at 22:00');
  });

  it('uses the short month "Sep", never "Sept", and Mon..Sun', () => {
    const labels = Array.from({ length: 7 }, (_, i) => dayLabel(Date.UTC(2026, 8, 14 + i, 12)));
    assert.deepEqual(labels, ['Mon 14 Sep', 'Tue 15 Sep', 'Wed 16 Sep', 'Thu 17 Sep', 'Fri 18 Sep', 'Sat 19 Sep', 'Sun 20 Sep']);
  });

  it('adds the year for another year or more than ~10 months away', () => {
    assert.equal(dayLabel(SAT_22, NOW), 'Sat 12 Sep');
    assert.equal(dayTimeLabel(Date.UTC(2031, 8, 13, 21), NOW), 'Sat 13 Sep 2031 22:00');
    assert.equal(dayLabel(Date.UTC(2027, 0, 2, 12), Date.UTC(2026, 11, 9, 12)), 'Sat 2 Jan 2027', 'next year');
    assert.equal(needsYear(SAT_22), false, 'no "now": no year');
  });

  it('a midnight end names the day before (date-only ends from Street Manager)', () => {
    // End stored as Sat 12 Dec 00:00 London: the works may run to the end of Fri 11 Dec.
    const end = Date.UTC(2026, 11, 12, 0, 0);
    assert.equal(isLondonMidnight(end), true);
    assert.equal(endDayLabel(end), 'Fri 11 Dec');
    assert.equal(lastDayOf(end), end - 1);
    // Summer: London midnight is 23:00 UTC the day before.
    const summer = Date.UTC(2026, 8, 12, 23, 0);
    assert.equal(isLondonMidnight(summer), true);
    assert.equal(endDayLabel(summer), 'Sat 12 Sep');
    assert.equal(isLondonMidnight(Date.UTC(2026, 8, 13, 0, 0)), false, '00:00 UTC in summer is 01:00 London');
    assert.equal(endDayLabel(SAT_22), 'Sat 12 Sep', 'an end with a time keeps its own day');
  });
});

describe('numbers, durations, distances, speeds', () => {
  it('counts with a comma and writes both plural forms', () => {
    assert.equal(countLabel(1250), '1,250');
    assert.equal(countLabel(28814), '28,814');
    assert.equal(countLabel(7), '7');
    assert.equal(plural(1, 'closure'), '1 closure');
    assert.equal(plural(2, 'closure'), '2 closures');
    assert.equal(plural(1250, 'roadwork'), '1,250 roadworks');
    assert.equal(plural(2, 'lorry', 'lorries'), '2 lorries');
  });

  it('durations as the style guide lists them', () => {
    assert.equal(durationWords(20 * 1000), 'less than 1 min');
    assert.equal(durationWords(45 * MIN), '45 min');
    assert.equal(durationWords(2 * HOUR + 15 * MIN), '2 hr 15 min');
    assert.equal(durationWords(3 * HOUR), '3 hr');
    assert.equal(durationWords(DAY), '1 day');
    assert.equal(durationWords(3 * DAY), '3 days');
    assert.equal(durationWords(42 * DAY), '6 weeks');
    assert.equal(durationWords(30 * 7 * DAY), '7 months');
    assert.equal(durationWords(122 * DAY), '4 months');
    assert.equal(durationWords(365 * 2 * DAY), '2 years');
    assert.equal(durationWords(-1), '');
    assert.equal(remainingWords(NOW + 2 * HOUR + 15 * MIN, NOW), '2 hr 15 min left');
    assert.equal(remainingWords(Number.NaN, NOW), '');
  });

  it('distances in yards below 0.2 miles, one decimal up to 10 miles, whole miles above', () => {
    assert.equal(distanceWords(137), '150 yards');
    assert.equal(distanceWords(3), '10 yards');
    assert.equal(distanceWords(1931), '1.2 miles');
    assert.equal(distanceWords(1609), '1 mile');
    assert.equal(distanceWords(3219), '2 miles');
    assert.equal(distanceWords(19312), '12 miles');
    assert.equal(distanceWords(Number.NaN), '');
  });

  it('speeds in mph without a space', () => {
    assert.equal(speedWords(40), '40mph');
    assert.equal(speedWords(0), '');
  });
});

describe('road numbers', () => {
  const { parseRoadNumber, roadFromSlug, roadSlug, roadTypeOf } = roadNumber;

  it('reads M, A and B roads and keeps the (M) of a motorway stretch', () => {
    assert.equal(parseRoadNumber('M25'), 'M25');
    assert.equal(parseRoadNumber(' m 25 '), 'M25');
    assert.equal(parseRoadNumber('a1(m)'), 'A1(M)');
    assert.equal(parseRoadNumber('A1 (M)'), 'A1(M)');
    assert.equal(parseRoadNumber('A1081'), 'A1081');
    assert.equal(parseRoadNumber('b1234'), 'B1234');
    assert.equal(parseRoadNumber('A014'), 'A14');
    assert.equal(parseRoadNumber('M25(M)'), null, 'only an A road has motorway stretches');
    assert.equal(parseRoadNumber('N57'), null, 'a Dutch road number is not a road here');
    assert.equal(parseRoadNumber('A12345'), null);
    assert.equal(parseRoadNumber('High Street'), null);
    assert.equal(parseRoadNumber(null), null);
  });

  it('slugs match pipeline/static/roads.json both ways', () => {
    assert.equal(roadSlug('A1(M)'), 'a1-m');
    assert.equal(roadSlug('M25'), 'm25');
    assert.equal(roadFromSlug('a1-m'), 'A1(M)');
    assert.equal(roadFromSlug('a404-m'), 'A404(M)');
    assert.equal(roadFromSlug('m25'), 'M25');
    assert.equal(roadFromSlug('m25-m'), null);
    assert.equal(roadFromSlug('a2'), 'A2');
    assert.equal(roadFromSlug('weg'), null);
  });

  it('an A road with (M) is a motorway', () => {
    assert.equal(roadTypeOf('A1(M)'), 'M');
    assert.equal(roadTypeOf('M6'), 'M');
    assert.equal(roadTypeOf('A14'), 'A');
    assert.equal(roadTypeOf('B1234'), 'B');
  });
});
