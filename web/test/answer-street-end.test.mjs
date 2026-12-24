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
    assert.match(a.specifics[1], /^Warder: dicht in één richting · .*tot vr 24 dec 2027 00:00$/);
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
