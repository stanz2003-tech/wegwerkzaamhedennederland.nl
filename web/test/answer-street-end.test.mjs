/**
 * "Tot wanneer?" for a street that is shut in parts (2026-12-24). The card of Gorinchem said
 * "Tiende Penninglaan, tot do 24 dec" while another part of the same street stayed closed until
 * 16 April; the same on 14 of the 248 gemeente pages with a closure. The end of a street is the end
 * of its last closure, and one street is one line.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answer as mod } from './helpers/src.mjs';

const { answerFor } = mod;
const NOW = Date.parse('2026-12-24T11:00:00Z');
const nu = { kind: 'moment', at: NOW };

function closure(id, title, end, extra = {}, detail = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [4.97, 51.83] },
      properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start: '2026-12-01T06:00:00Z', ...(end ? { end } : {}), imp: 'dicht', src: 'Gemeente Gorinchem', ...extra },
    },
    d: { id, src: 'Gemeente Gorinchem', ...detail },
  };
}
const gemeente = { kind: 'gemeente', name: 'Gorinchem' };
const partA = closure('a', 'Tiende Penninglaan, Gorinchem', '2026-12-24T15:00:00Z');
const partB = closure('b', 'Tiende Penninglaan, Gorinchem', '2027-04-16T15:00:00Z', { start: '2026-12-10T06:00:00Z' });

describe('the end of a street that is shut in parts', () => {
  it('names the last end, and says that it holds for a part', () => {
    const a = answerFor([partA, partB], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, 'Tiende Penninglaan dicht');
    assert.equal(a.timePhrase, 'een deel tot vr 16 apr 17:00');
    assert.deepEqual(a.specifics, ['Tiende Penninglaan: weg dicht · een deel tot vr 16 apr 17:00'], 'one street, one line');
    // The input order does not matter.
    assert.equal(answerFor([partB, partA], 'auto', nu, gemeente, NOW).timePhrase, a.timePhrase);
  });

  it('a part without an end leaves the end open', () => {
    const open = closure('c', 'Tiende Penninglaan, Gorinchem', null);
    assert.equal(answerFor([partA, open], 'auto', nu, gemeente, NOW).timePhrase, 'een deel: einde niet opgegeven');
  });

  it('the same end twice is one plain end; a street elsewhere with the same name stays apart', () => {
    const twin = closure('d', 'Tiende Penninglaan, Gorinchem', '2026-12-24T15:00:00Z');
    assert.equal(answerFor([partA, twin], 'auto', nu, gemeente, NOW).timePhrase, 'tot do 24 dec 16:00');
    const elsewhere = closure('e', 'Tiende Penninglaan, Dalem', '2027-04-16T15:00:00Z', { woonplaats: 'Dalem' });
    const a = answerFor([partA, elsewhere], 'auto', nu, gemeente, NOW);
    assert.equal(a.timePhrase, 'tot do 24 dec 16:00');
    assert.equal(a.specifics.length, 2);
  });

  it('for a day that one part fills: "hele dag"', () => {
    const day = { kind: 'window', from: Date.parse('2026-12-24T11:00:00Z'), to: Date.parse('2026-12-24T22:59:59Z') };
    assert.equal(answerFor([partA, partB], 'auto', day, gemeente, NOW).timePhrase, 'hele dag');
  });

  it('three streets get three lines, however many parts the first one has', () => {
    const items = [partA, partB, closure('f', 'Banneweg, Gorinchem', '2027-01-08T15:00:00Z'), closure('g', 'Spijksedijk, Gorinchem', '2027-02-05T15:00:00Z')];
    const a = answerFor(items, 'auto', nu, gemeente, NOW);
    assert.equal(a.specifics.length, 3);
    assert.equal(new Set(a.specifics.map((s) => s.split(':')[0])).size, 3);
    assert.equal(a.moreCount, 0);
  });

  it('a road stretch keeps the end of its own direction', () => {
    const north = closure('h', 'A27 · Hooipolder → Gorinchem', '2026-12-24T15:00:00Z', { road: 'A27', imp: 'rijbaan' });
    const south = closure('i', 'A27 · Hooipolder → Gorinchem', '2027-04-16T15:00:00Z', { road: 'A27', imp: 'rijbaan', start: '2026-12-10T06:00:00Z' });
    assert.equal(answerFor([north, south], 'auto', nu, { kind: 'road', name: 'A27' }, NOW).timePhrase, 'tot do 24 dec 16:00');
  });
});

/**
 * Found by the review of the first version of this rule (2026-12-24): with one line per street, the
 * melding with the most closed hours spoke for the whole street. The Lombardkade in Rotterdam shut
 * that same night and its page said "Eerstvolgende afsluiting: vanaf ma 4 jan 07:00".
 */
describe('a street with several meldingen', () => {
  const DAY = 86_400_000;
  const street = { kind: 'straat', name: 'Lombardkade' };
  const month = { kind: 'window', from: NOW, to: NOW + 30 * DAY };
  const sunday = { kind: 'window', from: Date.parse('2027-01-02T23:00:00Z'), to: Date.parse('2027-01-03T22:59:59Z') };
  const nights = closure('n', 'Lombardkade, Gorinchem', '2026-12-29T04:00:00Z', { per: true, start: '2026-12-24T18:00:00Z' }, {
    periods: [['2026-12-24T18:00:00Z', '2026-12-25T03:00:00Z'], ['2026-12-25T18:00:00Z', '2026-12-26T04:00:00Z'], ['2026-12-28T18:00:00Z', '2026-12-29T04:00:00Z']],
  });
  const works = closure('w', 'Lombardkade, Gorinchem', '2027-06-30T15:00:00Z', { start: '2027-01-04T06:00:00Z' });

  it('a window starts with the first closure, however long a later one lasts', () => {
    const phrase = 'o.a. do 24 dec 19:00–04:00, vr 25 dec 19:00–05:00';
    assert.equal(answerFor([works, nights], 'auto', month, street, NOW).timePhrase, phrase);
    assert.equal(answerFor([nights, works], 'auto', month, gemeente, NOW).timePhrase, phrase);
  });

  it('a day names the hours of every part', () => {
    const early = closure('e1', 'Grotekerksbuurt, Gorinchem', '2027-01-03T15:00:00Z');
    const evening = closure('e2', 'Grotekerksbuurt, Gorinchem', '2027-01-03T21:00:00Z', { start: '2027-01-03T16:00:00Z' });
    const a = answerFor([early, evening], 'auto', sunday, gemeente, NOW);
    assert.equal(a.timePhrase, 'tot zo 3 jan 16:00, zo 3 jan 17:00–22:00');
    assert.deepEqual(a.specifics, ['Grotekerksbuurt: weg dicht · tot zo 3 jan 16:00, zo 3 jan 17:00–22:00']);
  });

  it('two parts that follow each other shut it the whole day', () => {
    const first = closure('f1', 'Kroeskarper, Gorinchem', '2027-01-03T06:00:00Z');
    const second = closure('f2', 'Kroeskarper, Gorinchem', '2027-02-05T15:00:00Z', { start: '2027-01-03T06:00:00Z' });
    assert.equal(answerFor([first, second], 'auto', sunday, gemeente, NOW).timePhrase, 'hele dag');
  });

  it('never the working hours of one part next to the end of another', () => {
    const office = Array.from({ length: 60 }, (_, i) => Date.parse('2026-12-21T06:00:00Z') + i * DAY)
      .filter((t) => ![0, 6].includes(new Date(t).getUTCDay()))
      .map((t) => [new Date(t).toISOString(), new Date(t + 9 * 3_600_000).toISOString()]);
    const daytime = closure('d1', 'Vredebestlaan, Gorinchem', office.at(-1)[1], { per: true }, { periods: office });
    const always = closure('d2', 'Vredebestlaan, Gorinchem', '2027-03-31T14:00:00Z');
    for (const items of [[daytime, always], [always, daytime]]) {
      const a = answerFor(items, 'auto', nu, gemeente, NOW);
      assert.deepEqual(a.specifics.length, 1);
      assert.doesNotMatch(a.specifics[0], /ma–vr|07:00/, 'the road is shut at night and at the weekend too');
      assert.match(a.specifics[0], /tot wo 31 mrt 16:00$/);
    }
  });

  it('the end of the full closure is not the end of a part that is shut in one direction', () => {
    const full = closure('g1', 'Warder, Gorinchem', '2027-01-22T15:00:00Z');
    const oneWay = closure('g2', 'Warder, Gorinchem', '2027-12-23T23:00:00Z', { imp: 'rijbaan' });
    const a = answerFor([oneWay, full], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, 'Warder dicht');
    assert.equal(a.timePhrase, 'tot vr 22 jan 16:00, daarna dicht in één richting');
    assert.equal(a.specifics.length, 2);
    assert.match(a.specifics[0], /^Warder: weg dicht · tot vr 22 jan 16:00, daarna dicht in één richting$/);
    assert.match(a.specifics[1], /^Warder: dicht in één richting · .*tot vr 24 dec (?:2027 )?00:00$/);
  });

  it('a one-direction part that has yet to start does not follow the full closure', () => {
    const now = closure('k1', 'Edisonweg, Gorinchem', '2027-01-15T15:00:00Z');
    const later = closure('k2', 'Edisonweg, Gorinchem', '2027-01-19T21:00:00Z', { imp: 'rijbaan', start: '2027-01-19T17:00:00Z' });
    for (const items of [[now, later], [later, now]]) {
      assert.equal(answerFor(items, 'auto', nu, gemeente, NOW).timePhrase, 'tot vr 15 jan 16:00', 'the street is open from 15 to 19 January');
    }
    // One that starts the moment the full closure ends does.
    const next = closure('k3', 'Edisonweg, Gorinchem', '2027-01-19T21:00:00Z', { imp: 'rijbaan', start: '2027-01-15T15:00:00Z' });
    assert.equal(answerFor([now, next], 'auto', nu, gemeente, NOW).timePhrase, 'tot vr 15 jan 16:00, daarna dicht in één richting');
  });

  it('one direction now, shut both ways before that ends: that start is the news', () => {
    // Willemsweg, Hoorn (24 Dec 2026): "tot vr 7 mei 16:00", while it shuts completely on 18 January.
    const oneWay = closure('m1', 'Willemsweg, Gorinchem', '2027-05-07T14:00:00Z', { imp: 'rijbaan' });
    const full = closure('m2', 'Willemsweg, Gorinchem', '2027-02-22T15:00:00Z', { start: '2027-01-18T06:00:00Z' });
    for (const items of [[oneWay, full], [full, oneWay]]) {
      assert.equal(answerFor(items, 'auto', nu, gemeente, NOW).timePhrase, 'tot ma 18 jan 07:00, daarna weg dicht');
    }
  });

  it('one that ends a minute after the full closure does not follow it', () => {
    // Zeelandbrug (September 2026): one melding until 23:59, the other direction's until 00:00.
    const full = closure('r1', 'Zeelandbrug, Gorinchem', '2027-01-11T22:59:00Z');
    const oneWay = closure('r2', 'Zeelandbrug, Gorinchem', '2027-01-11T23:00:00Z', { imp: 'rijbaan' });
    for (const items of [[full, oneWay], [oneWay, full]]) {
      assert.equal(answerFor(items, 'auto', nu, gemeente, NOW).timePhrase, 'tot ma 11 jan 23:59');
    }
  });

  it('a next full closure is no news for a street that is shut both ways already', () => {
    // Willemsweg, Hoorn, from 4 January 2027: "weg dicht" and "in één richting … daarna weg dicht" under each other.
    const oneWay = closure('s1', 'Willemsweg, Gorinchem', '2027-05-07T14:00:00Z', { imp: 'rijbaan' });
    const first = closure('s2', 'Willemsweg, Gorinchem', '2027-01-29T15:00:00Z', { start: '2027-01-04T06:00:00Z' });
    const second = closure('s3', 'Willemsweg, Gorinchem', '2027-02-22T15:00:00Z', { start: '2027-01-18T06:00:00Z' });
    const january = { kind: 'moment', at: Date.parse('2027-01-08T11:00:00Z') };
    const { specifics } = answerFor([oneWay, first, second], 'auto', january, gemeente, NOW);
    assert.match(specifics[0], /^Willemsweg: weg dicht · een deel tot ma 22 feb 16:00, daarna dicht in één richting$/);
    assert.match(specifics.find((s) => /: dicht in één richting/.test(s)), /tot vr 7 mei 16:00$/);
  });

  it('a closure that stops at 23:59 and goes on at 00:00 is one closure', () => {
    // Rijnsburgerweg, Leiden: "een deel tot di 12 jan 21:29" for a street shut without a break until 15 February.
    const first = closure('n1', 'Rijnsburgerweg, Gorinchem', '2027-01-11T22:59:00Z');
    const second = closure('n2', 'Rijnsburgerweg, Gorinchem', '2027-02-15T06:00:00Z', { start: '2027-01-11T23:00:00Z' });
    assert.equal(answerFor([first, second], 'auto', nu, gemeente, NOW).timePhrase, 'een deel tot ma 15 feb 07:00');
  });

  it('never the hours of the melding that runs now next to an end that another one gives', () => {
    const nights = Array.from({ length: 40 }, (_, i) => [new Date(Date.parse('2026-12-23T20:30:00Z') + i * DAY).toISOString(), new Date(Date.parse('2026-12-24T05:30:00Z') + i * DAY).toISOString()]);
    const nightly = closure('o1', 'Rijnsburgerweg, Gorinchem', nights.at(-1)[1], { per: true }, { periods: nights });
    const takesOver = closure('o2', 'Rijnsburgerweg, Gorinchem', '2027-02-15T06:00:00Z', { start: '2026-12-25T05:00:00Z' });
    const tonight = { kind: 'moment', at: Date.parse('2026-12-24T22:00:00Z') };
    const [line] = answerFor([nightly, takesOver], 'auto', tonight, gemeente, NOW).specifics;
    assert.match(line, /een deel tot ma 15 feb 07:00$/);
    assert.doesNotMatch(line, /21:30/, 'the street is shut by day as well');
    // Only the hours go: which way it is shut still holds.
    const bothWays = { ...nightly, d: { ...nightly.d, gevolg: 'Weg dicht in beide richtingen' } };
    const [kept] = answerFor([bothWays, { ...takesOver, d: { ...takesOver.d, gevolg: 'Weg dicht in beide richtingen' } }], 'auto', tonight, gemeente, NOW).specifics;
    assert.equal(kept, 'Rijnsburgerweg: weg dicht · beide richtingen · een deel tot ma 15 feb 07:00');
  });

  it('never "niet de hele tijd" next to "hele dag"', () => {
    // 69 of the 2.263 lines for three days on 24 Dec 2026: a weekend closure asked for on its Saturday.
    const weekends = [['2027-01-08T19:00:00Z', '2027-01-11T04:00:00Z'], ['2027-01-22T19:00:00Z', '2027-01-25T04:00:00Z']];
    const marktplein = closure('q1', 'Marktplein, Gorinchem', '2027-01-25T04:00:00Z', { start: '2027-01-08T19:00:00Z', per: true }, { periods: weekends });
    const saturday = { kind: 'window', from: Date.parse('2027-01-08T23:00:00Z'), to: Date.parse('2027-01-09T23:00:00Z') };
    assert.deepEqual(answerFor([marktplein], 'auto', saturday, gemeente, NOW).specifics, ['Marktplein: weg dicht · hele dag']);
  });

  it('never "niet de hele tijd" next to a closure that lasts as long as the times are known', () => {
    // Floraweg, Roelofarendsveen (24 Dec 2026): shut without a break up to the last known moment,
    // and no list of times in the detail to point at.
    const floraweg = closure('q2', 'Floraweg, Gorinchem', '2028-02-15T16:00:00Z', { per: true }, { tlTo: '2027-01-23T23:00:00Z' });
    assert.deepEqual(answerFor([floraweg], 'auto', nu, gemeente, NOW).specifics, ['Floraweg: weg dicht · tot minstens zo 24 jan 00:00, daarna nog niet bekend']);
    // Shut again after the printed end: the hint is true, and needed.
    const zandvoort = closure('q3', 'Zeeweg, Gorinchem', '2027-01-08T16:00:00Z', { per: true }, { periods: [['2026-12-24T06:00:00Z', '2027-01-05T16:00:00Z'], ['2027-01-06T06:00:00Z', '2027-01-08T16:00:00Z']] });
    assert.match(answerFor([zandvoort], 'auto', nu, gemeente, NOW).specifics[0], /niet de hele tijd.* · tot di 5 jan 17:00$/);
  });

  it('a street page: its meldingen are about that one street, whatever they are called', () => {
    const first = closure('p1', 'Tunneltje, Gorinchem', '2027-01-11T15:00:00Z');
    const second = closure('p2', 'Vervangen riolering, Gorinchem', '2027-02-15T06:00:00Z', { start: '2027-01-11T06:00:00Z' });
    assert.equal(answerFor([first, second], 'auto', nu, { kind: 'straat', name: 'Banneweg' }, NOW).timePhrase, 'een deel tot ma 15 feb 07:00');
  });

  it('a line about another street on a street page keeps the times of that street', () => {
    // Drunen, 2 October 2026: the page of the Spoorlaan gave its own end to the Statenlaan as well.
    const own = closure('r1', 'Spoorlaan, Gorinchem', '2027-01-19T06:00:00Z');
    const other = closure('r2', 'Statenlaan, Gorinchem', '2027-01-08T16:00:00Z');
    const page = { kind: 'straat', name: 'Spoorlaan' };
    assert.deepEqual(answerFor([own, other], 'auto', nu, page, NOW).specifics, ['Spoorlaan: weg dicht · tot di 19 jan 07:00', 'Statenlaan: weg dicht · tot vr 8 jan 17:00']);
    // Without a line of its own the melding is what shuts this street, and the next one goes on with it
    // (Morssingel in Leiden, shut under the name of the Schipholweg).
    const next = closure('r3', 'Werkzaamheden, Gorinchem', '2027-02-15T06:00:00Z', { start: '2027-01-08T16:00:00Z' });
    assert.deepEqual(answerFor([other, next], 'auto', nu, page, NOW).specifics, ['Statenlaan: weg dicht · een deel tot ma 15 feb 07:00']);
  });

  it('a day with both: the headline gives the hours of the full closure', () => {
    const oneWay = closure('h1', 'Warder, Gorinchem', '2027-01-03T17:00:00Z', { imp: 'rijbaan', start: '2027-01-03T05:00:00Z' });
    const full = closure('h2', 'Warder, Gorinchem', '2027-01-03T22:00:00Z', { start: '2027-01-03T19:00:00Z' });
    const a = answerFor([oneWay, full], 'auto', sunday, gemeente, NOW);
    assert.equal(a.timePhrase, 'zo 3 jan 20:00–23:00');
    assert.ok(a.specifics.some((s) => /één richting.*zo 3 jan 06:00–18:00/.test(s)), a.specifics.join(' | '));
  });

  it('a melding that takes over before the first one ends moves the end', () => {
    const now = closure('i1', 'Edisonweg, Gorinchem', '2027-01-15T15:00:00Z');
    const next = closure('i2', 'Edisonweg, Gorinchem', '2027-05-07T14:00:00Z', { start: '2027-01-11T06:00:00Z' });
    assert.equal(answerFor([now, next], 'auto', nu, gemeente, NOW).timePhrase, 'een deel tot vr 7 mei 16:00');
    const third = closure('i3', 'Edisonweg, Gorinchem', '2027-09-03T14:00:00Z', { start: '2027-05-07T14:00:00Z' });
    assert.equal(answerFor([third, next, now], 'auto', nu, gemeente, NOW).timePhrase, 'een deel tot vr 3 sep 16:00');
    // One that starts after a gap does not: the street is open in between.
    const later = closure('i4', 'Edisonweg, Gorinchem', '2027-05-07T14:00:00Z', { start: '2027-01-18T06:00:00Z' });
    assert.equal(answerFor([now, later], 'auto', nu, gemeente, NOW).timePhrase, 'tot vr 15 jan 16:00');
  });

  it('working times that stop being known do not hide the part that is still shut', () => {
    const known = closure('j1', 'Banneweg, Gorinchem', '2027-06-01T15:00:00Z', { per: true }, { tl: [['2027-01-03T06:00Z', '2027-01-03T10:00Z', 'dicht']], tlTo: '2027-01-03T11:00:00Z' });
    const evening = closure('j2', 'Banneweg, Gorinchem', '2027-01-03T21:00:00Z', { start: '2027-01-03T16:00:00Z' });
    assert.equal(answerFor([known, evening], 'auto', sunday, gemeente, NOW).timePhrase, 'zo 3 jan 07:00–11:00, zo 3 jan 17:00–22:00, daarna nog niet bekend');
  });
});

/**
 * N862, Klazienaveen (24 Dec 2026): "tot ma 4 jan 06:00", while the next melding of that stretch
 * took over that same minute and ran until 15 February. A road had no successors at all.
 */
describe('a stretch of a numbered road that meldingen shut one after the other', () => {
  const stretch = (id, start, end) => closure(id, 'N862 · Klazienaveen', end, { road: 'N862', gemeente: 'Emmen', woonplaats: 'Klazienaveen', start }, { gevolg: 'Weg dicht in beide richtingen' });
  const first = stretch('n1', '2026-12-01T06:00:00Z', '2027-01-04T05:00:00Z');
  const next = stretch('n2', '2027-01-04T05:00:00Z', '2027-02-15T05:00:00Z');
  const pages = [{ kind: 'road', name: 'N862' }, { kind: 'gemeente', name: 'Emmen' }, { kind: 'woonplaats', name: 'Klazienaveen' }];

  it('the end is that of the one that takes over', () => {
    for (const page of pages) assert.equal(answerFor([first, next], 'auto', nu, page, NOW).timePhrase, 'een deel tot ma 15 feb 06:00', page.kind);
  });

  it('the day on which it takes over is one line, shut all day', () => {
    const day = { kind: 'window', from: Date.parse('2027-01-03T23:00:00Z'), to: Date.parse('2027-01-04T22:59:59.999Z') };
    const a = answerFor([first, next], 'auto', day, pages[0], NOW);
    assert.equal(a.timePhrase, 'hele dag');
    assert.deepEqual(a.specifics, ['Bij Klazienaveen: weg dicht · beide richtingen · hele dag']);
  });

  it('another stretch of the road is not its successor', () => {
    const elsewhere = closure('n3', 'N862 · Emmen', '2027-02-15T05:00:00Z', { road: 'N862', gemeente: 'Emmen', woonplaats: 'Emmen', start: '2027-01-04T05:00:00Z' });
    assert.equal(answerFor([first, elsewhere], 'auto', nu, pages[0], NOW).timePhrase, 'tot ma 4 jan 06:00');
  });
});

describe('a closure that goes on after the part of the day that was asked', () => {
  // Middenweg, Heerhugowaard (29 Dec 2026): "09:00–12:00" for a morning, shut until 19:00.
  const morning = { kind: 'window', from: Date.parse('2026-12-29T05:00:00Z'), to: Date.parse('2026-12-29T10:59:59.999Z') };
  const until12 = closure('o1', 'Banneweg, Gorinchem', '2026-12-29T11:00:00Z', { start: '2026-12-29T08:00:00Z' });

  it('gets the end of the melding that takes over', () => {
    const until19 = closure('o2', 'Banneweg, Gorinchem', '2026-12-29T18:00:00Z', { start: '2026-12-29T11:00:00Z' });
    const a = answerFor([until12, until19], 'auto', morning, gemeente, NOW);
    assert.equal(a.timePhrase, 'di 29 dec 09:00–19:00');
    assert.deepEqual(a.specifics, ['Banneweg: weg dicht · di 29 dec 09:00–19:00']);
  });

  it('and only a start when that one lasts for weeks, without the hours of the first', () => {
    const weeks = closure('o3', 'Banneweg, Gorinchem', '2027-02-15T05:00:00Z', { start: '2026-12-29T11:00:00Z' });
    const hours = closure('o4', 'Banneweg, Gorinchem', '2026-12-31T11:00:00Z', { start: '2026-12-29T08:00:00Z', per: true }, { periods: [['2026-12-29T08:00:00Z', '2026-12-29T11:00:00Z'], ['2026-12-30T08:00:00Z', '2026-12-30T11:00:00Z'], ['2026-12-31T08:00:00Z', '2026-12-31T11:00:00Z']] });
    assert.deepEqual(answerFor([hours, weeks], 'auto', morning, gemeente, NOW).specifics, ['Banneweg: weg dicht · vanaf di 29 dec 09:00']);
  });
});
