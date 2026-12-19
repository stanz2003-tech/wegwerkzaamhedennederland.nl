/**
 * Unit tests for web/src/data/time-phrase.ts: the "until Sat 3 Oct 10:00" under the answer, after
 * every closed specific, in the list rows and in the detail banner.
 *
 * The safety guard comes first. A time phrase that names an end can suggest a reopening, so:
 *   - back-to-back closed phases report the end of the LAST one;
 *   - a lighter verdict never reaches past a heavier stretch that follows it;
 *   - nothing past `tlTo` is ever stated as an end;
 * and a randomised check over many timelines proves those rules hold for every moment, not only
 * for the hand-written cases.
 *
 * Dates are London wall-clock times: in October 2026 (before the 25th) London is UTC+1.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { forecast, timePhrase, verdict } from './helpers/src.mjs';

const { phraseAt, phraseIn, factAt, OPEN_END_PHRASE } = timePhrase;
const { itemVerdict } = forecast;
const { VERDICT_SEVERITY } = verdict;

const ms = (iso) => Date.parse(iso);
const HOUR = 3_600_000;

/** An item with a timeline; start/end of the item follow the timeline unless given. */
function item(tl, extra = {}, props = {}) {
  const ends = tl.map((r) => r[1]);
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-0.3, 51.4] },
      properties: {
        id: 't1', cat: 'werk', sev: 3, title: 'M25 J10 to J11', road: 'M25', src: 'National Highways', imp: 'dicht', per: true,
        start: tl[0]?.[0] ?? '2026-10-01T00:00:00Z',
        ...(ends.includes('') ? {} : { end: ends.sort().at(-1) }),
        ...props,
      },
    },
    d: { tl, ...extra },
  };
}

/** An item without a timeline: the span (and periods) only. */
const plain = (props, d = null) => ({ f: { type: 'Feature', geometry: { type: 'Point', coordinates: [-1.5, 53.8] }, properties: { id: 'p', cat: 'werk', sev: 2, title: 'x', src: 's', imp: 'dicht', ...props } }, d });

// Friday 2 October 2026 22:00 London (BST, UTC+1) and the Saturday after.
const FRI_22 = '2026-10-02T21:00:00Z';
const SAT_06 = '2026-10-03T05:00:00Z';
const SAT_10 = '2026-10-03T09:00:00Z';
const SAT_14 = '2026-10-03T13:00:00Z';

describe('phraseAt: the run around the moment', () => {
  it('two back-to-back closed phases give the end of the second one', () => {
    const x = item([[FRI_22, SAT_06, 'dicht'], [SAT_06, SAT_10, 'dicht', ['car', 'bicycle']]]);
    assert.equal(phraseAt(x, 'car', ms(FRI_22) + HOUR), 'until Sat 3 Oct 10:00');
  });

  it('a closure followed by a heavier one runs on: one direction, then the whole road', () => {
    const x = item([[FRI_22, SAT_06, 'rijbaan'], [SAT_06, SAT_10, 'dicht']]);
    assert.equal(phraseAt(x, 'car', ms(FRI_22) + HOUR), 'until Sat 3 Oct 10:00');
  });

  it('closed then passable: "until X, then open, delays possible"', () => {
    const x = item([[FRI_22, SAT_06, 'dicht'], [SAT_06, SAT_10, 'hinder']]);
    assert.equal(phraseAt(x, 'car', ms(FRI_22) + HOUR), 'until Sat 3 Oct 06:00, then open, delays possible');
  });

  it('a lighter verdict never swallows a heavier stretch that follows it', () => {
    const x = item([[FRI_22, SAT_06, 'hinder'], [SAT_06, SAT_10, 'dicht']]);
    assert.equal(phraseAt(x, 'car', ms(FRI_22) + HOUR), 'until Sat 3 Oct 06:00, then road closed');
  });

  it('a phase that does not concern the driver is named after the run', () => {
    const x = item([[FRI_22, SAT_06, 'dicht'], [SAT_06, SAT_10, 'dicht', ['bicycle']]]);
    assert.equal(phraseAt(x, 'car', ms(FRI_22) + HOUR), "until Sat 3 Oct 06:00, then doesn't apply to you");
  });

  it('an open end says so instead of guessing', () => {
    const x = item([[FRI_22, '', 'rijbaan']]);
    assert.equal(phraseAt(x, 'car', ms(SAT_10)), OPEN_END_PHRASE);
    assert.equal(OPEN_END_PHRASE, 'no end date given');
  });

  it('a gap gives the next start; the next stretch for drivers wins over one for cyclists', () => {
    const x = item([[FRI_22, SAT_06, 'dicht'], [SAT_10, SAT_14, 'dicht']]);
    assert.equal(phraseAt(x, 'car', ms(SAT_06) + HOUR), 'starts Sat 3 Oct 10:00');
    assert.equal(phraseAt(x, 'car', ms(FRI_22) - HOUR), 'starts Fri 2 Oct 22:00');
    const cycle = item([[FRI_22, SAT_06, 'dicht', ['bicycle']], [SAT_10, SAT_14, 'dicht']]);
    assert.equal(phraseAt(cycle, 'car', ms(FRI_22) - HOUR), 'starts Sat 3 Oct 10:00');
  });

  it('after the last stretch nothing is said', () => {
    const x = item([[FRI_22, SAT_06, 'dicht']]);
    assert.equal(phraseAt(x, 'car', ms(SAT_14)), '');
  });
});

describe('phraseAt: tlTo is a hard stop', () => {
  // tlTo = Fri 9 Oct 22:00 London: past it the working times are not known.
  const TL_TO = '2026-10-09T21:00:00Z';

  it('a run that reaches tlTo says "until at least <tlTo>, not yet known after that"', () => {
    const x = item([[FRI_22, TL_TO, 'dicht']], { tlTo: TL_TO });
    assert.equal(phraseAt(x, 'car', ms(SAT_10)), 'until at least Fri 9 Oct 22:00, not yet known after that');
  });

  it('a stretch published past tlTo is still cut at tlTo', () => {
    const x = item([[FRI_22, '2026-10-20T20:00:00Z', 'dicht']], { tlTo: TL_TO });
    const fact = factAt(x, 'car', ms(SAT_10));
    assert.deepEqual(fact, { kind: 'atLeast', until: ms(TL_TO) });
  });

  it('a moment past tlTo gets no phrase at all (the verdict says it is not known yet)', () => {
    const x = item([[FRI_22, TL_TO, 'dicht']], { tlTo: TL_TO });
    assert.equal(phraseAt(x, 'car', ms(TL_TO) + HOUR), '');
  });

  it('an open last stretch with a tlTo: the open end is reported, never a date past tlTo', () => {
    const x = item([[FRI_22, '', 'dicht']], { tlTo: TL_TO });
    assert.equal(phraseAt(x, 'car', ms(SAT_10)), OPEN_END_PHRASE);
  });
});

describe('phraseAt without a timeline', () => {
  it('uses the item end: the latest possible end (the map has d: null)', () => {
    const x = plain({ start: FRI_22, end: SAT_10, per: true });
    assert.equal(phraseAt(x, 'car', ms(SAT_06)), 'until Sat 3 Oct 10:00');
    assert.equal(phraseAt(plain({ start: FRI_22 }), 'car', ms(SAT_06)), OPEN_END_PHRASE);
    assert.equal(phraseAt(x, 'car', ms(FRI_22) - HOUR), 'starts Fri 2 Oct 22:00');
  });

  it('with periods (National Highways nights): the end of the running block, or the next start', () => {
    const periods = [[FRI_22, SAT_06], ['2026-10-03T21:00:00Z', '2026-10-04T05:00:00Z']];
    const x = plain({ start: FRI_22, end: '2026-10-04T05:00:00Z', per: true }, { periods });
    assert.equal(phraseAt(x, 'car', ms(FRI_22) + HOUR), 'until Sat 3 Oct 06:00');
    assert.equal(phraseAt(x, 'car', ms(SAT_14)), 'starts Sat 3 Oct 22:00');
  });

  it('NH-00532305-001-A38 (1 Dec 2026): nights 20:00–06:00 UTC read 20:00 and 06:00 in winter', () => {
    const periods = [['2026-12-01T20:00:00Z', '2026-12-02T06:00:00Z'], ['2026-12-02T20:00:00Z', '2026-12-03T06:00:00Z']];
    const x = plain({ id: 'NH-00532305-001-A38', sub: 'exitSlipRoadClosed', imp: 'hinder', start: periods[0][0], end: periods[1][1], per: true }, { periods });
    assert.equal(phraseAt(x, 'car', ms('2026-12-01T12:00:00Z')), 'starts Tue 1 Dec 20:00');
    assert.equal(phraseAt(x, 'car', ms('2026-12-01T23:00:00Z')), 'until Wed 2 Dec 06:00');
  });
});

describe('dates without a time (Street Manager): never "00:00"', () => {
  it('an end date reads "until the end of" the day before the stored midnight (SM-5A001P-015522-02)', () => {
    // "Churchill Place, Willington", give and take, end 2026-12-12T00:00Z with dateOnly 'e' (1 Dec 2026 run).
    const x = plain({ id: 'SM-5A001P-015522-02', sub: 'give_and_take', imp: 'hinder', start: '2026-12-07T08:00:00Z', end: '2026-12-12T00:00:00Z' }, { dateOnly: 'e' });
    assert.equal(phraseAt(x, 'car', ms('2026-12-09T12:00:00Z')), 'until the end of Fri 11 Dec');
  });

  it('in summer the London midnight is 23:00 UTC', () => {
    const x = plain({ start: '2026-09-07T07:00:00Z', end: '2026-09-12T23:00:00Z' });
    assert.equal(phraseAt(x, 'car', ms('2026-09-09T12:00:00Z')), 'until the end of Sat 12 Sep');
  });

  it('a start date reads as the day alone', () => {
    const x = plain({ start: '2026-12-14T00:00:00Z', end: '2026-12-19T00:00:00Z' }, { dateOnly: 'se' });
    assert.equal(phraseAt(x, 'car', ms('2026-12-09T12:00:00Z')), 'starts Mon 14 Dec');
    // In a window the whole span is a date range: Mon 14 Dec up to and including Fri 18 Dec.
    assert.equal(phraseIn(x, 'car', ms('2026-12-09T12:00:00Z'), ms('2027-01-08T12:00:00Z')), 'Mon 14 Dec to Fri 18 Dec');
    const oneDay = plain({ start: '2026-12-14T00:00:00Z', end: '2026-12-15T00:00:00Z' }, { dateOnly: 'se' });
    assert.equal(phraseIn(oneDay, 'car', ms('2026-12-09T12:00:00Z'), ms('2027-01-08T12:00:00Z')), 'Mon 14 Dec');
  });

  it('an end in another year carries the year', () => {
    const x = plain({ start: '2026-12-07T08:00:00Z', end: '2027-01-09T00:00:00Z' }, { dateOnly: 'e' });
    assert.equal(phraseAt(x, 'car', ms('2026-12-09T12:00:00Z')), 'until the end of Fri 8 Jan 2027');
  });
});

describe('overrunning permits: no completion notice yet', () => {
  it('says when it was due to finish instead of "no end date given" (SM-5B100EVC169747-03, Cobbold Street, Ipswich)', () => {
    // Real record of the 1 Dec 2026 run: imp onbekend, no end, due 2026-11-28T00:00Z (a date).
    const x = plain({ id: 'SM-5B100EVC169747-03', imp: 'onbekend', start: '2026-11-20T00:00:00Z', src: 'Believ' }, { overrun: true, due: '2026-11-28T00:00:00Z', dateOnly: 'e' });
    assert.equal(phraseAt(x, 'car', ms('2026-12-01T12:00:00Z')), 'was due to finish on Fri 27 Nov, no completion notice yet');
    assert.equal(timePhrase.duePhrase(ms('2026-11-27T16:30:00Z'), ms('2026-12-01T12:00:00Z')), 'was due to finish on Fri 27 Nov at 16:30');
  });

  it('without the detail (the map) the open end is all that can be said', () => {
    const x = plain({ imp: 'onbekend', start: '2026-11-20T00:00:00Z' });
    assert.equal(phraseAt(x, 'car', ms('2026-12-01T12:00:00Z')), OPEN_END_PHRASE);
  });
});

describe('phraseIn: the stretches inside a window', () => {
  // Wed 30 Sep 2026, London.
  const WED = { from: ms('2026-09-29T23:00:00Z'), to: ms('2026-09-30T22:59:59Z') };
  const nights = [
    ['2026-09-29T19:00:00Z', '2026-09-30T04:00:00Z', 'rijbaan'],
    ['2026-09-30T19:00:00Z', '2026-10-01T04:00:00Z', 'rijbaan'],
  ];

  it('a nightly closure on one day: the evening stretch with clock times, the morning one as "until"', () => {
    assert.equal(phraseIn(item(nights), 'car', WED.from, WED.to), 'until Wed 30 Sep 05:00, Wed 30 Sep 20:00–05:00');
  });

  it('a stretch covering the whole window is "all day" / "all weekend"', () => {
    const allWeek = item([['2026-09-28T00:00:00Z', '2026-10-06T00:00:00Z', 'dicht']]);
    assert.equal(phraseIn(allWeek, 'car', WED.from, WED.to), 'all day');
    assert.equal(phraseIn(allWeek, 'car', ms('2026-10-02T19:00:00Z'), ms('2026-10-05T05:00:00Z')), 'all weekend');
    assert.equal(phraseIn(allWeek, 'car', ms('2026-09-29T12:00:00Z'), ms('2026-10-03T12:00:00Z')), 'the whole period');
  });

  it('more than two stretches: the first two "and more"', () => {
    const many = item([
      ['2026-10-02T19:00:00Z', '2026-10-02T21:00:00Z', 'dicht'],
      ['2026-10-03T19:00:00Z', '2026-10-03T21:00:00Z', 'dicht'],
      ['2026-10-04T19:00:00Z', '2026-10-04T21:00:00Z', 'dicht'],
    ]);
    assert.equal(phraseIn(many, 'car', ms('2026-10-02T10:00:00Z'), ms('2026-10-05T05:00:00Z')), 'Fri 2 Oct 20:00–22:00, Sat 3 Oct 20:00–22:00 and more');
  });

  it('a stretch longer than a day inside the window is a range with "to"', () => {
    const long = item([['2026-10-02T21:00:00Z', '2026-10-05T04:00:00Z', 'dicht']]);
    assert.equal(phraseIn(long, 'car', ms('2026-10-01T10:00:00Z'), ms('2026-10-08T10:00:00Z')), 'Fri 2 Oct 22:00 to Mon 5 Oct 05:00');
  });

  it("only the stretches with the pill's level or heavier count", () => {
    const mixed = item([
      ['2026-09-30T06:00:00Z', '2026-09-30T10:00:00Z', 'hinder'],
      ['2026-09-30T19:00:00Z', '2026-10-01T04:00:00Z', 'dicht'],
    ]);
    assert.equal(phraseIn(mixed, 'car', WED.from, WED.to), 'Wed 30 Sep 20:00–05:00');
  });

  it('says nothing when the window does not concern drivers', () => {
    const cycle = item([['2026-09-30T06:00:00Z', '2026-09-30T10:00:00Z', 'dicht', ['bicycle']]], {}, { veh: ['bicycle'] });
    assert.equal(phraseIn(cycle, 'car', WED.from, WED.to), '');
  });

  it('a window reaching past tlTo says that the rest is not known', () => {
    const x = item([['2026-09-30T07:00:00Z', '2026-09-30T11:00:00Z', 'dicht']], { tlTo: '2026-09-30T12:00:00Z' });
    assert.equal(phraseIn(x, 'car', WED.from, WED.to), 'Wed 30 Sep 08:00–12:00, not yet known after that');
  });

  it('without a timeline the item span is clipped to the window', () => {
    const x = plain({ id: 'n', imp: 'rijbaan', start: '2026-09-30T19:00:00Z', end: '2026-10-01T04:00:00Z' });
    assert.equal(phraseIn(x, 'car', WED.from, WED.to), 'Wed 30 Sep 20:00–05:00');
  });
});

/* ----------------------------- randomised safety ----------------------------- */

/** Small deterministic PRNG (mulberry32), so a failure can be replayed. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IMPACTS = ['dicht', 'rijbaan', 'hinder', 'geen'];
const sev = (level) => VERDICT_SEVERITY.indexOf(level);
const closure = (level) => level === 'dicht' || level === 'rijbaan';

function randomItem(rand) {
  const t0 = ms('2026-10-01T00:00:00Z');
  let t = t0 + Math.floor(rand() * 24) * HOUR;
  const tl = [];
  const n = 2 + Math.floor(rand() * 6);
  for (let i = 0; i < n; i++) {
    if (rand() < 0.3) t += (1 + Math.floor(rand() * 10)) * HOUR; // a gap
    const end = t + (1 + Math.floor(rand() * 30)) * HOUR;
    const open = i === n - 1 && rand() < 0.15;
    const veh = rand() < 0.2 ? ['bicycle'] : rand() < 0.1 ? ['car'] : undefined;
    tl.push([new Date(t).toISOString(), open ? '' : new Date(end).toISOString(), IMPACTS[Math.floor(rand() * IMPACTS.length)], ...(veh ? [veh] : [])]);
    t = end;
  }
  const tlTo = rand() < 0.4 ? new Date(t0 + Math.floor(rand() * 200) * HOUR).toISOString() : undefined;
  return { x: item(tl, tlTo ? { tlTo } : {}), t0, last: t, tlTo: tlTo ? ms(tlTo) : Number.NaN };
}

describe('daySpan: the real hours of a strip day (review 2026-10-16)', () => {
  const { daySpan } = timePhrase;
  // Fri 2 Oct 2026, London (UTC+1): the calendar day, and judged from 14:00 on as today.
  const FRI = { from: ms('2026-10-01T23:00:00Z'), to: ms('2026-10-02T22:59:59.999Z') };
  const FRI_FROM_14 = { from: ms('2026-10-02T13:00:00Z'), to: FRI.to };
  const SAT = { from: ms('2026-10-02T23:00:00Z'), to: ms('2026-10-03T22:59:59.999Z') };
  const night = item([['2026-10-02T20:00:00Z', '2026-10-03T04:30:00Z', 'dicht']]); // Fri 21:00 – Sat 05:30

  it('a night closure: its own hours on the evening it starts, not the part "18:00–24:00"', () => {
    assert.equal(daySpan([night], 'car', 'dicht', FRI, FRI_FROM_14), '21:00–05:30');
  });

  it('the morning after: "until 05:30"', () => {
    assert.equal(daySpan([night], 'car', 'dicht', SAT, SAT), 'until 05:30');
  });

  it('late in the evening the closure still has its own hours, not "all day" for the rest of today', () => {
    const at2240 = { from: ms('2026-10-02T21:40:00Z'), to: FRI.to };
    assert.equal(daySpan([night], 'car', 'dicht', FRI, at2240), '21:00–05:30');
  });

  it('a timeline cut at midnight still ends where the closure ends', () => {
    const cut = item([['2026-10-02T20:00:00Z', '2026-10-02T23:00:00Z', 'dicht'], ['2026-10-02T23:00:00Z', '2026-10-03T04:30:00Z', 'dicht']]);
    assert.equal(daySpan([cut], 'car', 'dicht', FRI, FRI_FROM_14), '21:00–05:30');
  });

  it('several items at the level merge into one run; a lighter stretch does not count', () => {
    const early = item([['2026-10-02T19:00:00Z', '2026-10-02T20:00:00Z', 'hinder'], ['2026-10-02T20:00:00Z', '2026-10-03T04:00:00Z', 'dicht']]);
    const later = item([['2026-10-02T21:00:00Z', '2026-10-03T05:00:00Z', 'dicht']], {}, { id: 't2' });
    assert.equal(daySpan([early, later], 'car', 'dicht', FRI, FRI_FROM_14), '21:00–06:00');
  });

  it('a closure that covers the day is "all day"; one that runs on for days starts "from"', () => {
    const week = item([['2026-09-28T00:00:00Z', '2026-10-06T00:00:00Z', 'dicht']]);
    assert.equal(daySpan([week], 'car', 'dicht', FRI, FRI_FROM_14), 'all day');
    const long = item([['2026-10-02T20:00:00Z', '2026-10-05T04:00:00Z', 'dicht']]);
    assert.equal(daySpan([long], 'car', 'dicht', FRI, FRI_FROM_14), 'from 21:00');
    const open = item([['2026-10-02T20:00:00Z', '', 'dicht']]);
    assert.equal(daySpan([open], 'car', 'dicht', FRI, FRI_FROM_14), 'from 21:00');
  });

  it('two runs on one day: the end of last night and tonight', () => {
    const nights = item([['2026-10-01T20:00:00Z', '2026-10-02T04:00:00Z', 'dicht'], ['2026-10-02T20:00:00Z', '2026-10-03T04:00:00Z', 'dicht']]);
    assert.equal(daySpan([nights], 'car', 'dicht', FRI, FRI), 'until 05:00 and 21:00–05:00');
    assert.equal(daySpan([nights], 'car', 'dicht', FRI, FRI_FROM_14), '21:00–05:00', 'a run that is over before now is not named');
  });

  it('more than two runs: the first two "and more"', () => {
    const three = item([
      ['2026-10-01T20:00:00Z', '2026-10-02T04:00:00Z', 'dicht'],
      ['2026-10-02T10:00:00Z', '2026-10-02T11:00:00Z', 'dicht'],
      ['2026-10-02T20:00:00Z', '2026-10-03T04:00:00Z', 'dicht'],
    ]);
    assert.equal(daySpan([three], 'car', 'dicht', FRI, FRI), 'until 05:00, 11:00–12:00 and more');
  });

  it('where the working times stop being known, the line says so instead of suggesting a reopening', () => {
    const known = item([['2026-10-02T20:00:00Z', '2026-10-03T04:00:00Z', 'dicht']], { tlTo: '2026-10-03T04:00:00Z' }, { end: '2026-10-10T00:00:00Z' });
    assert.equal(daySpan([known], 'car', 'dicht', SAT, SAT), 'until 05:00, not yet known after that');
    assert.equal(daySpan([known], 'car', 'dicht', FRI, FRI_FROM_14), '21:00–05:00', 'the day before, tlTo lies in the next day');
    // A timeline may also end at a London midnight, clipping the last stretch there: "21:00–00:00"
    // alone would be a false end.
    const toMidnight = item([['2026-10-02T20:00:00Z', '2026-10-02T23:00:00Z', 'dicht']], { tlTo: '2026-10-02T23:00:00Z' }, { end: '2026-10-10T00:00:00Z' });
    assert.equal(daySpan([toMidnight], 'car', 'dicht', FRI, FRI_FROM_14), '21:00–00:00, not yet known after that');
  });

  it('null when nothing at the level touches the judged window', () => {
    assert.equal(daySpan([night], 'car', 'dicht', SAT, { from: ms('2026-10-03T08:00:00Z'), to: SAT.to }), null);
    assert.equal(daySpan([], 'car', 'dicht', FRI, FRI), null);
  });
});

describe('randomised: the stated end never suggests a reopening that is not there', () => {
  it('holds for 400 random timelines at every hour', () => {
    const rand = rng(20261003);
    let checked = 0;
    for (let k = 0; k < 400; k++) {
      const { x, t0, last, tlTo } = randomItem(rand);
      for (let at = t0; at < last + 2 * HOUR; at += HOUR) {
        const fact = factAt(x, 'car', at);
        if (!fact || fact.kind === 'starts') continue;
        const level = itemVerdict(x, 'car', at).level;
        const runEnd = fact.kind === 'until' ? fact.end : fact.kind === 'atLeast' ? fact.until : Math.min(last + 2 * HOUR, Number.isFinite(tlTo) ? tlTo : Infinity);
        // Never a stated end past what the timeline knows.
        if (Number.isFinite(tlTo) && fact.kind === 'until') assert.ok(fact.end < tlTo, `end past tlTo (seed item ${k})`);
        if (fact.kind === 'atLeast') assert.equal(fact.until, tlTo);
        // Inside the run: the same level, or heavier while closed — a lighter verdict never
        // hides a heavier stretch, and a closure is never "until X" while a lighter moment sits inside.
        for (let t = at; t < runEnd; t += 15 * 60_000) {
          const l = itemVerdict(x, 'car', t).level;
          const ok = l === level || (closure(level) && sev(l) < sev(level));
          assert.ok(ok, `item ${k}: at ${new Date(at).toISOString()} level ${level}, but ${l} at ${new Date(t).toISOString()} before the stated end`);
        }
        // Right at the stated end the run really stops: a closure stated to end at X is not
        // still (as) closed at X. ("No disruption until X" followed by a gap is still no
        // disruption; that is no reopening, so the lightest levels are not held to this.)
        if (fact.kind === 'until' && sev(level) <= sev('hinder')) {
          const l = itemVerdict(x, 'car', fact.end).level;
          const continues = l === level || (closure(level) && sev(l) < sev(level));
          assert.ok(!continues, `item ${k}: the run goes on past the stated end ${new Date(fact.end).toISOString()}`);
        }
        checked += 1;
      }
    }
    assert.ok(checked > 2000, `enough moments were checked (${checked})`);
  });
});

it('a date more than ten months away carries its year, a near one does not', () => {
  const ref = Date.parse('2026-12-09T12:00:00Z');
  assert.equal(timePhrase.dayTimeLabel(Date.parse('2032-12-19T16:00:00Z'), ref), 'Sun 19 Dec 2032 16:00');
  assert.equal(timePhrase.dayTimeLabel(Date.parse('2026-12-19T16:00:00Z'), ref), 'Sat 19 Dec 16:00');
  assert.doesNotMatch(timePhrase.dayTimeLabel(Date.now() + 86_400_000), /20\d\d/, 'tomorrow, said from now, has no year unless it is New Year');
});
