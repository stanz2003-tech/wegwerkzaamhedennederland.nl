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

function closure(id, title, end, extra = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [4.97, 51.83] },
      properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start: '2026-12-01T06:00:00Z', ...(end ? { end } : {}), imp: 'dicht', src: 'Gemeente Gorinchem', ...extra },
    },
    d: { id, src: 'Gemeente Gorinchem' },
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

  it('for a window the part that lasts longest inside it speaks', () => {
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
