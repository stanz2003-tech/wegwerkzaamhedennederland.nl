/**
 * Closures that come back or have yet to start, and the edges of what is known (data/time-phrase.ts).
 * All cases are from the review of 25 December 2026: the end of the published working times stood on
 * the page as the end of the works, "en nog 2 keer" hid four months of closure, and a part of a day
 * was called "hele dag".
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answer, forecast, time, timePhrase, verdict } from './helpers/src.mjs';

const { closedPhrase, comingPhrase, factAt, holdsPhrase, knownEdges, periodPhrase, phraseInAny, streetClosures, streetPhraseIn, untilPhrase } = timePhrase;
const ms = (iso) => Date.parse(iso);
/** Friday 25 December 2026, 13:30 in the Netherlands. */
const NOW = ms('2026-12-25T12:30:00Z');
const YEAR = 365 * 86_400_000;

let seq = 0;
function item(props = {}, d = {}) {
  seq += 1;
  const id = `x${seq}`;
  return {
    f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5.1, 52] }, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title: 'Dorpsstraat, Castricum', gemeente: 'Castricum', woonplaats: 'Castricum', src: 'Gemeente', imp: 'dicht', start: '2026-12-01T06:00:00Z', ...props } },
    d: d && { id, ...d },
  };
}
/** A melding with working times: [from, to, level?][]. */
function works(rows, props = {}, d = {}) {
  return item({ per: true, start: rows[0][0], end: rows[rows.length - 1][1], ...props }, { tl: rows.map(([from, to, level = 'dicht', veh]) => [from, to, level, ...(veh ? [veh] : [])]), ...d });
}
const comingFor = (mode, street) => comingPhrase(streetClosures(street, mode, NOW, NOW + YEAR), knownEdges(street, mode));
const coming = (...street) => comingFor('auto', street);

describe('the end of a closure is not part of it', () => {
  // Dorpsstraat, Castricum: asked about 18:00 the page said "dicht, tot vr 1 jan 18:00".
  const end = ms('2027-01-01T17:00:00Z');
  const day = item({ start: '2027-01-01T05:00:00Z', end: '2027-01-01T17:00:00Z' });
  const weekly = item({ start: '2026-12-25T05:00:00Z', end: '2027-01-08T17:00:00Z', per: true }, { periods: ['2026-12-25', '2027-01-01', '2027-01-08'].map((d) => [`${d}T05:00:00Z`, `${d}T17:00:00Z`]) });

  it('at the minute it ends the road is not shut any more', () => {
    for (const x of [day, weekly]) {
      assert.equal(answer.answerFor([x], 'auto', { kind: 'moment', at: end - 60_000 }, { kind: 'gemeente', name: 'Castricum' }, NOW).level, 'dicht');
      assert.equal(answer.answerFor([x], 'auto', { kind: 'moment', at: end }, { kind: 'gemeente', name: 'Castricum' }, NOW).closedCount, 0);
    }
    assert.equal(time.isActiveAt(day.f.properties, end), false);
    assert.equal(forecast.isActiveAtMoment(weekly.f.properties, forecast.periodsOf(weekly), end), false);
    assert.equal(verdict.verdictFor(weekly.f.properties, 'auto', { periods: weekly.d.periods, now: end }).level, 'geen');
  });

  it('and the time phrase is about what comes next', () => {
    assert.equal(factAt(day, 'auto', end), null);
    assert.deepEqual(factAt(weekly, 'auto', end), { kind: 'starts', at: ms('2027-01-08T05:00:00Z') });
  });
});

describe('where the working times stop being known the works do not stop', () => {
  // Edammerweg, Volendam: works until 12 March, hours published up to and including 24 January. The
  // page said "ma 18 jan 08:00 – ma 25 jan 00:00", a day later on every next day.
  const EDGE = '2027-01-24T23:00:00Z';
  const edammerweg = works([['2026-12-07T07:00:00Z', '2027-01-18T07:00:00Z', 'hinder'], ['2027-01-18T07:00:00Z', EDGE]], { end: '2027-03-12T16:00:00Z' }, { tlTo: EDGE });

  it('a closure still to come that reaches that day has no end yet', () => {
    assert.equal(closedPhrase(edammerweg, 'auto', NOW, NOW + YEAR), 'vanaf ma 18 jan 08:00, minstens t/m zo 24 jan');
    assert.equal(coming(edammerweg), 'vanaf ma 18 jan 08:00, minstens t/m zo 24 jan');
  });

  it('also when the last hours end a minute before it, and with the clock when it falls within a day', () => {
    const minute = works([['2027-01-18T07:00:00Z', '2027-01-24T22:59:00Z']], { end: '2027-03-12T16:00:00Z' }, { tlTo: EDGE });
    assert.equal(coming(minute), 'vanaf ma 18 jan 08:00, minstens t/m zo 24 jan');
    const noon = works([['2027-01-18T07:00:00Z', '2027-01-23T11:00:00Z']], { end: '2027-03-12T16:00:00Z' }, { tlTo: '2027-01-23T11:00:00Z' });
    assert.equal(coming(noon), 'vanaf ma 18 jan 08:00, tot minstens za 23 jan 12:00');
  });

  it('a melding without separate hours is known up to that day too', () => {
    // Dillenburgstraat, Breda: "ma 4 jan 08:00 – wo 24 mrt 17:00", while the hours change after 24 January.
    const breda = item({ per: true, start: '2027-01-04T07:00:00Z', end: '2027-03-24T16:00:00Z' }, { tlTo: EDGE });
    assert.equal(closedPhrase(breda, 'auto', NOW, NOW + YEAR), 'vanaf ma 4 jan 08:00, minstens t/m zo 24 jan');
    assert.equal(coming(breda), 'vanaf ma 4 jan 08:00, minstens t/m zo 24 jan');
  });

  it('one that is shut already says until when at least', () => {
    const now = works([['2026-12-07T07:00:00Z', EDGE]], { end: '2027-03-12T16:00:00Z' }, { tlTo: EDGE });
    assert.equal(closedPhrase(now, 'auto', NOW, NOW + YEAR), 'minstens t/m zo 24 jan');
  });

  // "ma 4 jan: Wattstraat (t/m do 14 jan) en Laan van de Heilige Lambertus (ma–vr 07:00–18:00)", 's-Gravenzande.
  it('every working day without a known last one gets no last day', () => {
    const days = [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22].map((d) => String(d).padStart(2, '0'));
    const hours = days.map((d) => [`2027-01-${d}T06:00:00Z`, `2027-01-${d}T17:00:00Z`]);
    const phraseOf = (x) => periodPhrase(streetClosures([x], 'auto', NOW, NOW + YEAR), knownEdges([x], 'auto'));
    assert.equal(phraseOf(works(hours, { end: '2027-03-12T16:00:00Z' }, { tlTo: EDGE })), 'ma–vr 07:00–18:00');
    assert.equal(phraseOf(works(hours)), 't/m vr 22 jan, ma–vr 07:00–18:00');
  });

  it('a closure that ends before that day keeps its end, and so does one of works that stop there', () => {
    const before = works([['2027-01-18T07:00:00Z', '2027-01-20T16:00:00Z'], ['2027-01-20T16:00:00Z', EDGE, 'hinder']], { end: '2027-03-12T16:00:00Z' }, { tlTo: EDGE });
    assert.equal(coming(before), 'ma 18 jan 08:00 – wo 20 jan 17:00');
    const done = works([['2027-01-18T07:00:00Z', EDGE]]);
    assert.equal(coming(done), 'ma 18 jan 08:00 – ma 25 jan 00:00');
  });

  it('a day after it: the hours are not known, so not "hele dag"', () => {
    const breda = item({ per: true, start: '2027-01-04T07:00:00Z', end: '2027-03-24T16:00:00Z' }, { tlTo: EDGE });
    const day = time.dayWindow('2027-02-01');
    assert.equal(phraseInAny([breda], 'auto', day.from, day.to), 'na ma 25 jan 00:00 nog niet bekend');
  });
});

describe('"en nog 2 keer" does not hide a long closure', () => {
  // Westerscheldetunnel: two nights in the first week of January, then shut from 11 January to 14 May.
  const NIGHTS = [['2027-01-05T19:30:00Z', '2027-01-06T03:00:00Z'], ['2027-01-06T19:30:00Z', '2027-01-07T03:00:00Z']];
  const MONTHS = ['2027-01-10T23:00:00Z', '2027-05-14T04:00:00Z'];

  it('the long one is named beside the first', () => {
    assert.equal(coming(works(NIGHTS), works([MONTHS])), 'di 5 jan 20:30–04:00, en nog 2 keer, o.a. ma 11 jan – vr 14 mei');
    assert.equal(coming(works([NIGHTS[0]]), works([MONTHS])), 'di 5 jan 20:30–04:00, en ma 11 jan – vr 14 mei');
    assert.equal(closedPhrase(works([...NIGHTS, MONTHS]), 'auto', NOW, NOW + YEAR), 'di 5 jan 20:30–04:00, en nog 2 keer, o.a. ma 11 jan – vr 14 mei');
  });

  it('without an end, or known in part, it says from when', () => {
    assert.equal(coming(works([NIGHTS[0]]), item({ start: MONTHS[0] })), 'di 5 jan 20:30–04:00, en vanaf ma 11 jan');
    const edge = '2027-01-24T23:00:00Z';
    assert.equal(coming(works([NIGHTS[0]]), works([[MONTHS[0], edge]], { end: MONTHS[1] }, { tlTo: edge })), 'di 5 jan 20:30–04:00, en vanaf ma 11 jan, minstens t/m zo 24 jan');
  });

  it('closures of about the same length are counted', () => {
    assert.equal(coming(works([NIGHTS[0], ['2027-01-08T19:30:00Z', '2027-01-09T05:00:00Z']])), 'di 5 jan 20:30–04:00, en nog 1 keer');
    const weekends = works([['2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z'], ['2027-01-22T21:00:00Z', '2027-01-25T04:00:00Z']]);
    assert.equal(coming(weekends), 'vr 15 jan 22:00 – ma 18 jan 05:00, en nog 1 keer');
  });

  it('nor after the closure of now', () => {
    const now = ['2026-12-24T20:00:00Z', '2026-12-26T04:00:00Z'];
    const street = [works([now, ...NIGHTS, MONTHS])];
    assert.equal(untilPhrase(street[0], street, 'auto', NOW), 'tot za 26 dec 05:00, daarna nog 3 keer dicht, o.a. ma 11 jan – vr 14 mei');
    // The long one is not the last: until when it goes on is said too.
    const more = [works([now, MONTHS, ['2027-05-20T19:30:00Z', '2027-05-21T03:00:00Z']])];
    assert.equal(untilPhrase(more[0], more, 'auto', NOW), 'tot za 26 dec 05:00, daarna nog 2 keer dicht t/m vr 21 mei, o.a. ma 11 jan – vr 14 mei');
  });
});

describe('works for other traffic', () => {
  // /weg/n757/ (23 September 2026): "vanaf do 24 sep, ma–vr 07:00–16:00" for works that end on 9 October.
  // What had no known end was the work on the cycle path beside it.
  it('leave the end of a closure as it is known', () => {
    const edge = '2027-01-24T23:00:00Z';
    const shut = works([['2027-01-04T06:00:00Z', '2027-01-04T15:00:00Z'], ['2027-01-13T06:00:00Z', '2027-01-13T15:00:00Z']]);
    const path = works([['2026-12-01T06:00:00Z', edge, 'dicht', ['bicycle']]], { veh: ['bicycle'], end: '2027-03-12T16:00:00Z' }, { tlTo: edge });
    assert.equal(coming(shut, path), 'ma 4 jan 07:00–16:00, en nog 1 keer');
    assert.match(comingFor('fiets', [shut, path]), /minstens/, 'for a cyclist it is not known');
  });
});

describe('what comes after a closure', () => {
  // N294 at Geleen: "elke nacht 19:00–06:00, t/m za 9 jan", with the last night starting on Friday.
  it('"elke nacht, t/m" names the last evening, not the morning after it', () => {
    const nights = ['24', '25', '26'].map((day) => [`2026-12-${day}T18:00:00Z`, `2026-12-${String(Number(day) + 1)}T05:00:00Z`]);
    const street = [works(nights)];
    assert.equal(untilPhrase(street[0], street, 'auto', ms('2026-12-24T19:00:00Z')), 'tot vr 25 dec 06:00 (elke nacht 19:00–06:00, t/m za 26 dec)');
  });

  // N324 at Nederasselt: "tot do 24 sep 05:00, daarna dicht in één richting", shut both ways again that evening.
  it('open one way in between: when it is shut completely again', () => {
    const oneWay = item({ imp: 'rijbaan', start: '2026-12-01T06:00:00Z', end: '2027-01-29T16:00:00Z' });
    const evening = (day, start = 19) => [`2026-12-${day}T${start}:00:00Z`, `2026-12-${String(Number(day) + 1)}T04:00:00Z`];
    const evenings = (...days) => works(days.map((day) => evening(day)));
    const at = ms('2026-12-24T20:00:00Z');
    const say = (own) => untilPhrase(own, [own, oneWay], 'auto', at);
    assert.equal(say(evenings('24', '25')), 'tot vr 25 dec 05:00, daarna dicht in één richting, weer helemaal dicht vr 25 dec 20:00–05:00');
    assert.equal(say(evenings('24', '25', '26')), 'tot vr 25 dec 05:00, daarna dicht in één richting (helemaal dicht elke nacht 20:00–05:00, t/m za 26 dec)');
    assert.equal(say(works([evening('24'), evening('26', 21), evening('29')])), 'tot vr 25 dec 05:00, daarna dicht in één richting, nog 2 keer helemaal dicht t/m wo 30 dec');
    assert.equal(say(evenings('24')), 'tot vr 25 dec 05:00, daarna dicht in één richting');
  });
});

describe('a part of a day is not "hele dag"', () => {
  const day = item({ start: '2027-01-01T05:00:00Z', end: '2027-01-01T17:00:00Z' });
  const long = item({ end: '2027-06-30T15:00:00Z' });
  const say = (x, w) => phraseInAny([x], 'auto', w.from, w.to);

  it('each part has its own word', () => {
    const words = { nacht: 'de hele nacht', ochtend: 'de hele ochtend', middag: 'de hele middag', avond: 'de hele avond' };
    for (const [part, text] of Object.entries(words)) assert.equal(say(long, time.dayWindow('2027-01-01', part)), text);
    assert.equal(say(day, time.dayWindow('2027-01-01', 'ochtend')), 'de hele ochtend', 'Castricum: "Hele dag" for a street that opens at 18:00');
    assert.equal(say(day, time.dayWindow('2027-01-01')), 'vr 1 jan 06:00–18:00');
    assert.equal(say(long, time.dayWindow('2027-01-01')), 'hele dag');
  });

  it('for the rest of today: "hele dag" only when the whole day is shut, else the hours', () => {
    // Haarstraat, Rijssen, 15:11: "hele dag" in the card, "12:00–06:00" in the rows under it.
    const today = { from: ms('2026-12-25T14:11:00Z'), to: time.dayWindow('2026-12-25').to };
    assert.equal(say(item({ start: '2026-12-25T11:00:00Z', end: '2026-12-26T05:00:00Z' }), today), 'vr 25 dec 12:00–06:00');
    assert.equal(say(item({ start: '2026-12-25T11:00:00Z', end: '2027-01-26T05:00:00Z' }), today), 'vanaf vr 25 dec 12:00');
    assert.equal(say(long, today), 'hele dag');
    // The same for a part of today that has begun.
    const afternoon = { from: ms('2026-12-25T14:11:00Z'), to: time.dayWindow('2026-12-25', 'middag').to };
    assert.equal(say(long, afternoon), 'de hele middag');
    assert.equal(say(item({ start: '2026-12-25T13:30:00Z', end: '2026-12-25T18:00:00Z' }), afternoon), 'vr 25 dec 14:30–19:00');
  });
});

describe('on the map, without the working times', () => {
  // Gouda, 26 December: "4 wegen dicht, hele dag" with two streets that are not shut that day at all.
  const window = time.dayWindow('2026-12-26');
  const map = (props) => ({ ...item({ end: '2027-01-29T15:00:00Z', ...props }), d: null });
  const HINT = 'niet de hele tijd; tijden in het detail';

  it('a street that is shut at times is not shut "hele dag"', () => {
    assert.equal(phraseInAny([map({ per: true })], 'auto', window.from, window.to), HINT);
    assert.equal(streetPhraseIn([map({ per: true }), map({ per: true, imp: 'rijbaan' })], 'auto', window.from, window.to), HINT);
    assert.equal(phraseInAny([map({ per: true, start: '2026-12-26T18:00:00Z' })], 'auto', window.from, window.to), HINT);
    assert.equal(phraseInAny([map({})], 'auto', window.from, window.to), 'hele dag');
    const known = { ...map({ per: true }), d: { id: 'x' } };
    assert.equal(phraseInAny([known], 'auto', window.from, window.to), 'niet de hele tijd', 'its detail has no times either');
    assert.equal(phraseInAny([known, map({ per: true })], 'auto', window.from, window.to), HINT);
  });

  it('unless another melding shuts it all of that time', () => {
    assert.equal(phraseInAny([map({ per: true }), map({})], 'auto', window.from, window.to), 'hele dag');
  });
});

describe('a melding of which nobody says what it does', () => {
  // Galgeweg, Naaldwijk: works 09:00–16:00 for mopeds, and for cars "do 24 sep 16:00–09:00, en nog
  // 15 keer": the hours between the works.
  it('has no hours of its own in the list', () => {
    const between = works([['2027-01-04T08:00:00Z', '2027-01-04T15:00:00Z', 'dicht', ['moped']], ['2027-01-04T15:00:00Z', '2027-01-05T08:00:00Z', 'onbekend'], ['2027-01-05T08:00:00Z', '2027-01-05T15:00:00Z', 'dicht', ['moped']]]);
    assert.equal(holdsPhrase(between, 'auto', NOW, NOW + YEAR), '');
    // Published hours of works that are unclear throughout are real hours.
    const unclear = item({ imp: 'onbekend', per: true, start: '2026-12-31T06:00:00Z', end: '2026-12-31T16:00:00Z' }, { periods: [['2026-12-31T06:00:00Z', '2026-12-31T16:00:00Z']] });
    assert.equal(holdsPhrase(unclear, 'auto', NOW, NOW + YEAR), 'do 31 dec 07:00–17:00');
  });
});
