/**
 * "Welke wegen zijn dicht?" in the answer card (data/closed-places.ts). Until 24 Dec 2026 a place
 * with several closures read "Weg dicht op meerdere plekken, o.a. Jacob Catslaan", or named one
 * street as if it were the only one: /gemeente/gorinchem/ said "Tiende Penninglaan dicht" while
 * nine more streets were shut, all in the same town. The card counts the streets, names the first
 * three with their end, and says how many more there are.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { agenda, answer as mod, answerCard } from './helpers/src.mjs';

const { answerFor, areaSentence } = mod;
const NOW = Date.parse('2026-12-24T11:00:00Z');
const nu = { kind: 'moment', at: NOW };
const gemeente = { kind: 'gemeente', name: 'Gorinchem' };

function melding(id, title, end, props = {}, d = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [4.97, 51.83] },
      properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start: '2026-12-01T06:00:00Z', ...(end ? { end } : {}), imp: 'dicht', src: 'Gemeente Gorinchem', ...props },
    },
    d: d === null ? null : { id, src: 'Gemeente Gorinchem', ...d },
  };
}
const TIENDE_A = melding('a', 'Tiende Penninglaan, Gorinchem', '2026-12-24T15:00:00Z');
const TIENDE_B = melding('b', 'Tiende Penninglaan, Gorinchem', '2027-04-16T15:00:00Z', { start: '2026-12-10T06:00:00Z' });
const BANNEWEG = melding('c', 'Banneweg, Gorinchem', '2027-01-08T15:00:00Z', { start: '2026-12-11T06:00:00Z' });
const SPIJKSEDIJK = melding('d', 'Spijksedijk, Dalem', '2027-02-05T15:00:00Z', { woonplaats: 'Dalem', start: '2026-12-12T06:00:00Z' });
const HINDER = melding('h', 'Haarweg, Gorinchem', '2027-02-05T15:00:00Z', { imp: 'hinder', lc: 1, cat: 'werk' });

describe('a place with closed streets', () => {
  it('counts the streets, not the meldingen, and gives each of the first three its end', () => {
    const a = answerFor([TIENDE_A, TIENDE_B, BANNEWEG, SPIJKSEDIJK, HINDER], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, '3 wegen dicht');
    assert.equal(a.timePhrase, '', 'no single end for three streets');
    assert.deepEqual([...a.specifics].sort(), ['Banneweg: tot vr 8 jan 16:00', 'Spijksedijk, Dalem: tot vr 5 feb 16:00', 'Tiende Penninglaan: een deel tot vr 16 apr 17:00'], 'another town is named; the hinder is for the list');
    assert.equal(a.closedLeft, 0);
    assert.equal(a.level, 'dicht');
  });

  it('one closed street: headline and time say it all, no line repeats them', () => {
    const a = answerFor([BANNEWEG, HINDER], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, 'Banneweg dicht');
    assert.equal(a.timePhrase, 'tot vr 8 jan 16:00');
    assert.deepEqual(a.specifics, []);
    const elsewhere = answerFor([SPIJKSEDIJK], 'auto', nu, gemeente, NOW);
    assert.equal(elsewhere.headline, 'Spijksedijk dicht in Dalem');
    assert.equal(answerFor([melding('x', 'Banneweg, Gorinchem', null, {}, { gevolg: 'Weg dicht in beide richtingen' })], 'auto', nu, gemeente, NOW).headline, 'Banneweg dicht', 'a street that is shut is shut both ways: not said');
  });

  it('more than three: the first three, and how many more', () => {
    const more = ['Dalemwal', 'Eind', 'Haarstraat'].map((s, i) => melding(`m${i}`, `${s}, Gorinchem`, '2027-01-20T15:00:00Z'));
    const a = answerFor([TIENDE_A, BANNEWEG, SPIJKSEDIJK, ...more], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, '6 wegen dicht');
    assert.equal(a.specifics.length, 3);
    assert.equal(a.closedLeft, 3);
  });

  it('one direction is said where it holds: in the headline when it holds for all, else in the line', () => {
    const one = melding('e', 'Korte Dijk, Gorinchem', '2027-01-08T15:00:00Z', { imp: 'rijbaan' });
    const two = melding('f', 'Lange Dijk, Gorinchem', '2027-01-09T15:00:00Z', { imp: 'rijbaan' });
    assert.equal(answerFor([one], 'auto', nu, gemeente, NOW).headline, 'Korte Dijk dicht in één richting');
    const both = answerFor([one, two], 'auto', nu, gemeente, NOW);
    assert.equal(both.headline, '2 wegen dicht in één richting');
    assert.ok(both.specifics.includes('Korte Dijk: tot vr 8 jan 16:00'), both.specifics.join(' | '));
    const mixed = answerFor([two, BANNEWEG], 'auto', nu, gemeente, NOW);
    assert.equal(mixed.headline, '2 wegen dicht');
    assert.deepEqual(mixed.specifics, ['Banneweg: tot vr 8 jan 16:00', 'Lange Dijk: in één richting, tot za 9 jan 16:00']);
  });

  it('a numbered road counts once, however many stretches of it are shut', () => {
    const north = melding('n1', 'N214 · Wijngaarden → Goudriaan', '2027-01-08T15:00:00Z', { road: 'N214', roadType: 'N' }, { from: 'Wijngaarden', to: 'Goudriaan' });
    const south = melding('n2', 'N214 · Langerak → Noordeloos', '2027-01-08T15:00:00Z', { road: 'N214', roadType: 'N' }, { from: 'Langerak', to: 'Noordeloos' });
    const a = answerFor([north, south, BANNEWEG], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, '2 wegen dicht');
    assert.equal(a.timePhrase, 'tot vr 8 jan 16:00');
    assert.deepEqual([...a.specifics].sort(), ['Banneweg', 'N214: op 2 plekken']);
    assert.deepEqual([...answerFor([north, BANNEWEG], 'auto', nu, gemeente, NOW).specifics].sort(), ['Banneweg', 'N214 Wijngaarden → Goudriaan']);
  });

  it('a numbered road that is the only closed one: its stretches, as on its own page', () => {
    const north = melding('n1', 'N214 · Wijngaarden → Goudriaan', '2027-01-08T15:00:00Z', { road: 'N214', roadType: 'N' }, { from: 'Wijngaarden', to: 'Goudriaan' });
    const south = melding('n2', 'N214 · Langerak → Noordeloos', '2027-01-09T15:00:00Z', { road: 'N214', roadType: 'N' }, { from: 'Langerak', to: 'Noordeloos' });
    const a = answerFor([north, south], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, 'N214 dicht op 2 plekken');
    assert.deepEqual([...a.specifics].sort(), ['Langerak → Noordeloos: tot za 9 jan 16:00', 'Wijngaarden → Goudriaan: tot vr 8 jan 16:00']);
    assert.equal(answerFor([north], 'auto', nu, gemeente, NOW).headline, 'N214 dicht tussen Wijngaarden en Goudriaan, richting Goudriaan');
  });

  it('a city road goes by the name of its street', () => {
    const s = melding('s1', 's113 · Middenweg', '2027-01-08T15:00:00Z', { road: 's113', roadType: 'S' }, { from: 'Hugo de Vrieslaan' });
    assert.equal(answerFor([s], 'auto', nu, gemeente, NOW).headline, 'Middenweg dicht');
    assert.ok(answerFor([s, TIENDE_B], 'auto', nu, gemeente, NOW).specifics.includes('Middenweg: tot vr 8 jan 16:00'));
  });

  it('a closure without a name counts, and gets a line only when there is room', () => {
    const nameless = melding('z', 'Overige, Dalem', '2027-01-08T15:00:00Z', { woonplaats: 'Dalem' });
    const a = answerFor([nameless, TIENDE_B], 'auto', nu, gemeente, NOW);
    assert.equal(a.headline, '2 wegen dicht');
    assert.deepEqual(a.specifics, ['Tiende Penninglaan: tot vr 16 apr 17:00', 'Een weg in Dalem: tot vr 8 jan 16:00']);
    const full = answerFor([nameless, TIENDE_B, BANNEWEG, SPIJKSEDIJK], 'auto', nu, gemeente, NOW);
    assert.equal(full.specifics.some((s) => s.startsWith('Een weg')), false);
    assert.equal(full.closedLeft, 1);
  });

  it('the same end for every street is said once', () => {
    const a = answerFor([BANNEWEG, melding('g', 'Eind, Gorinchem', '2027-01-08T15:00:00Z')], 'auto', nu, gemeente, NOW);
    assert.equal(a.timePhrase, 'tot vr 8 jan 16:00');
    assert.deepEqual([...a.specifics].sort(), ['Banneweg', 'Eind']);
  });
});

describe('a closure that comes back', () => {
  const nights = [['2026-12-23T20:00:00Z', '2026-12-24T12:00:00Z'], ['2026-12-24T20:00:00Z', '2026-12-25T12:00:00Z'], ['2026-12-25T20:00:00Z', '2026-12-26T12:00:00Z']];
  const props = { per: true, start: nights[0][0] };
  it('says so next to the end of this one: "tot" alone would promise that it is over', () => {
    const regular = melding('p', 'Banneweg, Gorinchem', nights[2][1], props, { periods: nights });
    const a = answerFor([regular], 'auto', nu, gemeente, NOW);
    assert.equal(a.timePhrase, 'tot do 24 dec 13:00 (elke nacht 21:00–13:00, t/m vr 25 dec)');
    const odd = melding('q', 'Banneweg, Gorinchem', '2027-01-12T12:00:00Z', props, { periods: [nights[0], ['2026-12-29T07:00:00Z', '2026-12-29T09:00:00Z'], ['2027-01-12T10:00:00Z', '2027-01-12T12:00:00Z']] });
    assert.equal(answerFor([odd], 'auto', nu, gemeente, NOW).timePhrase, 'tot do 24 dec 13:00, daarna nog 2 keer dicht t/m di 12 jan');
    const day = 86_400_000;
    const weekdays = [0, 1, 4, 5, 6, 7, 8].map((n) => [new Date(Date.parse('2026-12-24T08:00:00Z') + n * day).toISOString(), new Date(Date.parse('2026-12-24T15:00:00Z') + n * day).toISOString()]);
    const office = melding('w', 'Banneweg, Gorinchem', weekdays[6][1], { per: true, start: weekdays[0][0] }, { periods: weekdays });
    assert.equal(answerFor([office], 'auto', nu, gemeente, NOW).timePhrase, 'tot do 24 dec 16:00 (ma–vr 09:00–16:00, t/m vr 1 jan)');
    const once = melding('t', 'Banneweg, Gorinchem', '2026-12-29T09:00:00Z', props, { periods: [nights[0], ['2026-12-29T07:00:00Z', '2026-12-29T09:00:00Z']] });
    assert.equal(answerFor([once], 'auto', nu, gemeente, NOW).timePhrase, 'tot do 24 dec 13:00, daarna weer dicht di 29 dec 08:00–10:00');
    const last = melding('s', 'Banneweg, Gorinchem', nights[0][1], props, { periods: [['2026-12-22T20:00:00Z', '2026-12-23T12:00:00Z'], nights[0]] });
    assert.equal(answerFor([last], 'auto', nu, gemeente, NOW).timePhrase, 'tot do 24 dec 13:00', 'the last one: nothing follows');
  });
  it('a detail without times is no place to look for them', () => {
    const bare = melding('r', 'Banneweg, Gorinchem', nights[2][1], props, {});
    assert.equal(answerFor([bare], 'auto', nu, gemeente, NOW).timePhrase, 'tot za 26 dec 13:00 (niet de hele tijd)');
  });
  it('without the detail (the map) the hint stays', () => {
    const map = melding('r', 'Banneweg, Gorinchem', nights[2][1], props, null);
    assert.equal(answerFor([map], 'auto', nu, gemeente, NOW).timePhrase, 'tot za 26 dec 13:00 (niet de hele tijd; tijden in het detail)');
  });
});

describe('a road with several closed stretches', () => {
  const road = { kind: 'road', name: 'A27' };
  const stretch = (id, from, to, imp, end = '2027-01-08T15:00:00Z', d = {}) => melding(id, `A27 · ${from} → ${to}`, end, { road: 'A27', roadType: 'A', imp, gemeente: 'Altena' }, { from, to, ...d });

  it('says on how many places, and the common end once', () => {
    const a = answerFor([stretch('a', 'Noordeloos', 'Gorinchem', 'rijbaan'), stretch('b', 'Hooipolder', 'Geertruidenberg', 'dicht'), stretch('c', 'Oosterhout', 'Hank', 'rijbaan')], 'auto', nu, road, NOW);
    assert.equal(a.headline, 'Dicht op 3 plekken');
    assert.equal(a.timePhrase, 'tot vr 8 jan 16:00');
    assert.equal(a.specifics[0], 'Hooipolder → Geertruidenberg', 'the heaviest first; the arrow says which way');
    assert.equal(a.specifics.length, 3);
    assert.equal(a.closedLeft, 0);
  });

  it('different ends stand in the lines; one direction for all stands in the headline', () => {
    const a = answerFor([stretch('a', 'Noordeloos', 'Gorinchem', 'rijbaan'), stretch('c', 'Oosterhout', 'Hank', 'rijbaan', '2027-01-09T15:00:00Z')], 'auto', nu, road, NOW);
    assert.equal(a.headline, 'Dicht in één richting op 2 plekken');
    assert.equal(a.timePhrase, '');
    assert.deepEqual([...a.specifics].sort(), ['Noordeloos → Gorinchem: tot vr 8 jan 16:00', 'Oosterhout → Hank: tot za 9 jan 16:00']);
  });

  it('both directions of one stretch are one place, and that place is not "in één richting"', () => {
    const [there, back, other] = [stretch('a', 'Hank', 'Gorinchem', 'rijbaan'), stretch('b', 'Gorinchem', 'Hank', 'rijbaan', '2027-01-09T15:00:00Z'), stretch('c', 'Oosterhout', 'Hooipolder', 'rijbaan', '2027-01-10T15:00:00Z')];
    const a = answerFor([there, back, other], 'auto', nu, road, NOW);
    assert.equal(a.headline, 'Dicht op 2 plekken');
    assert.deepEqual([...a.specifics].sort(), ['Gorinchem → Hank: tot za 9 jan 16:00', 'Hank → Gorinchem: tot vr 8 jan 16:00', 'Oosterhout → Hooipolder: tot zo 10 jan 16:00']);
    assert.equal(a.closedLeft, 0);
    const pair = answerFor([there, stretch('b', 'Gorinchem', 'Hank', 'rijbaan')], 'auto', nu, road, NOW);
    assert.equal(pair.headline, 'Dicht tussen Hank en Gorinchem, in beide richtingen', 'two one-way closures of one stretch close the road');
    assert.equal(pair.timePhrase, 'tot vr 8 jan 16:00');
    assert.equal(pair.subline, '');
    assert.deepEqual(pair.specifics, []);
    const three = answerFor([there, stretch('b', 'Gorinchem', 'Hank', 'rijbaan'), other], 'auto', nu, road, NOW);
    assert.ok(three.specifics.includes('Gorinchem–Hank: beide richtingen, tot vr 8 jan 16:00'), three.specifics.join(' | '));
  });

  it('without an arrow the direction is said when it is known', () => {
    const point = (id, props, d) => melding(id, 'N271 · Arcen', '2027-01-08T15:00:00Z', { road: 'N271', roadType: 'N', imp: 'rijbaan', woonplaats: 'Arcen', gemeente: 'Venlo', ...props }, d);
    const subject = { kind: 'road', name: 'N271' };
    const signs = melding('g', 'N271 · Verminderd aantal rijstroken Afsluiting rijbaan een richting', '2027-06-25T15:00:00Z', { road: 'N271', roadType: 'N', imp: 'dicht', woonplaats: undefined, gemeente: 'Gennep' }, { gevolg: 'Weg dicht in beide richtingen' });
    const a = answerFor([point('a', {}, { to: 'Venlo' }), signs], 'auto', nu, subject, NOW);
    assert.equal(a.headline, 'Dicht op 2 plekken');
    assert.deepEqual(a.specifics, ['In de gemeente Gennep: beide richtingen, tot vr 25 jun 17:00', 'Bij Arcen: richting Venlo, tot vr 8 jan 16:00'], 'sign words are no place');
  });

  // The N206 in Leiden, 24 December 2026: one melding for each direction, neither with a named end.
  it('without an arrow the direction of the record tells whether both ways are shut', () => {
    const leiden = (id, d) => melding(id, 'N206 · Leiden', '2027-01-08T15:00:00Z', { road: 'N206', roadType: 'N', imp: 'rijbaan', woonplaats: 'Leiden' }, d);
    const headline = (...items) => answerFor(items, 'auto', nu, { kind: 'road', name: 'N206' }, NOW).headline;
    assert.equal(headline(leiden('l1', { dir: 'positive' }), leiden('l2', { dir: 'negative' })), 'Dicht ter hoogte van Leiden, in beide richtingen');
    assert.equal(headline(leiden('l1', { dir: 'positive', to: 'Leiderdorp' }), leiden('l2', { dir: 'positive', to: 'Zoeterwoude' })), 'Dicht in één richting bij Leiden, richting Leiderdorp');
    const further = melding('l3', 'N206 · Katwijk', '2027-02-12T15:00:00Z', { road: 'N206', roadType: 'N', imp: 'rijbaan', woonplaats: 'Katwijk' }, { dir: 'positive' });
    const two = answerFor([leiden('l1', { dir: 'positive' }), leiden('l2', { dir: 'negative' }), further], 'auto', nu, { kind: 'road', name: 'N206' }, NOW);
    assert.deepEqual([...two.specifics].sort(), ['Bij Katwijk: in één richting, tot vr 12 feb 16:00', 'Bij Leiden: beide richtingen, tot vr 8 jan 16:00']);
  });

  // The N862 and the N206 on 24 December 2026: "Bij Klazienaveen: beide richtingen, een deel tot ma
  // 15 feb" and right under it "Bij Klazienaveen: in één richting, tot zo 28 feb".
  it('a place that is shut both ways is one line, with the last end and what follows', () => {
    const point = (road, place) => (id, end, props, d) => melding(id, `${road} · ${place}`, end, { road, roadType: 'N', woonplaats: place, ...props }, d);
    const both = { gevolg: 'Weg dicht in beide richtingen' };
    const near = point('N862', 'Klazienaveen');
    const one = near('k1', '2027-02-28T15:00:00Z', { imp: 'rijbaan' }, { dir: 'positive' });
    const full = near('k2', '2027-01-04T05:00:00Z', {}, { ...both, dir: 'positive' });
    const next = near('k3', '2027-02-15T05:00:00Z', { start: '2027-01-04T05:00:00Z' }, { ...both, dir: 'positive' });
    const n862 = answerFor([one, full, next], 'auto', nu, { kind: 'road', name: 'N862' }, NOW);
    assert.equal(n862.headline, 'Dicht ter hoogte van Klazienaveen, in beide richtingen');
    assert.equal(n862.timePhrase, 'een deel tot ma 15 feb 06:00, daarna dicht in één richting');
    assert.deepEqual(n862.specifics, []);
    // A melding for each direction keeps it shut both ways after the full closure.
    const leiden = point('N206', 'Leiden');
    const pair = [leiden('p1', '2028-12-31T15:00:00Z', { imp: 'rijbaan' }, { dir: 'negative' }), leiden('p2', '2027-05-31T21:59:00Z', { imp: 'rijbaan' }, { dir: 'positive' })];
    const n206 = answerFor([...pair, leiden('p3', '2027-02-12T16:00:00Z', {}, both)], 'auto', nu, { kind: 'road', name: 'N206' }, NOW);
    assert.equal(n206.timePhrase, 'een deel tot ma 31 mei 23:59, daarna dicht in één richting');
    assert.deepEqual(n206.specifics, []);
    // The N3 at Papendrecht: with an arrow in the label too. "Dicht op 3 plekken", three lines and
    // then "en nog 1 plek": a stretch with a line for both ways and one for a single direction.
    const n3 = (id, from, to, end, props, d) => melding(id, `N3 · ${from} → ${to}`, end, { road: 'N3', roadType: 'N', gemeente: 'Papendrecht', ...props }, { from, to, ...d });
    const stretch = [n3('d1', 'Papendrecht', 'Staart', '2027-04-21T03:00:00Z', {}, { ...both, dir: 'negative' }), n3('d2', 'Papendrecht', 'Staart', '2027-04-21T21:59:00Z', { imp: 'rijbaan' }, { dir: 'negative' })];
    const elsewhere = n3('d3', 'Sliedrecht', 'Dubbeldam', '2027-03-01T15:00:00Z', {}, { ...both, dir: 'positive' });
    const several = answerFor([...stretch, elsewhere], 'auto', nu, { kind: 'road', name: 'N3' }, NOW);
    assert.equal(several.headline, 'Dicht op 2 plekken');
    assert.deepEqual([...several.specifics].sort(), ['Dubbeldam–Sliedrecht: beide richtingen, tot ma 1 mrt 16:00', 'Papendrecht–Staart: beide richtingen, tot wo 21 apr 05:00, daarna dicht in één richting']);
    assert.equal(several.closedLeft, 0);
  });

  it('"dicht bij Hank" can be read as "close to Hank": then "ter hoogte van"', () => {
    const hank = melding('hk', 'A27 · Hank', '2027-01-08T15:00:00Z', { road: 'A27', roadType: 'A', woonplaats: 'Hank' });
    assert.equal(answerFor([hank], 'auto', nu, { kind: 'road', name: 'A27' }, NOW).headline, 'Dicht ter hoogte van Hank');
    assert.equal(answerFor([hank], 'auto', nu, { kind: 'gebied', name: '' }, NOW).headline, 'A27 dicht ter hoogte van Hank');
    assert.equal(answerFor([{ ...hank, f: { ...hank.f, properties: { ...hank.f.properties, imp: 'rijbaan' } } }], 'auto', nu, { kind: 'road', name: 'A27' }, NOW).headline, 'Dicht in één richting bij Hank');
  });

  it('each direction on its own melding, then all of it: the end is that of the whole closure', () => {
    const way = (id, from, to, dir, props = {}) => melding(id, `N206 · ${from} → ${to}`, '2027-01-08T15:00:00Z', { road: 'N206', roadType: 'N', imp: 'rijbaan', ...props }, { from, to, dir });
    const there = way('w1', 'Leiden', 'Katwijk', 'positive');
    const back = way('w2', 'Katwijk', 'Leiden', 'negative');
    const next = melding('w3', 'N206 · Leiden → Katwijk', '2027-02-12T15:00:00Z', { road: 'N206', roadType: 'N', start: '2027-01-08T15:00:00Z' }, { from: 'Leiden', to: 'Katwijk', dir: 'positive', gevolg: 'Weg dicht in beide richtingen' });
    const a = answerFor([there, back, next], 'auto', nu, { kind: 'road', name: 'N206' }, NOW);
    assert.equal(a.headline, 'Dicht tussen Leiden en Katwijk, in beide richtingen');
    assert.equal(a.timePhrase, 'een deel tot vr 12 feb 16:00');
    const longer = { ...back, f: { ...back.f, properties: { ...back.f.properties, end: '2027-01-22T15:00:00Z' } } };
    const apart = answerFor([there, longer], 'auto', nu, { kind: 'road', name: 'N206' }, NOW);
    assert.deepEqual([...apart.specifics].sort(), ['Katwijk → Leiden: tot vr 22 jan 16:00', 'Leiden → Katwijk: tot vr 8 jan 16:00']);
  });

  // The A6 on 23 September 2026: "Emmeloord → Lemmer: tot zo 27 sep 19:30", and from that minute the same
  // stretch was shut both ways until Monday morning, by a melding that is filed under another town.
  it('what shuts the same stretch next is said, also when it is filed under another town', () => {
    const a6 = (id, place, start, end, props, d) =>
      melding(id, `A6 · ${place}`, end, { road: 'A6', roadType: 'A', start, woonplaats: undefined, gemeente: place, ...props }, { from: 'Emmeloord', to: 'Lemmer', dir: 'positive', ...d });
    const shut = a6('s1', 'Noordoostpolder', '2026-12-05T05:00:00Z', '2026-12-27T18:30:00Z', { imp: 'rijbaan' });
    const next = (props, d) => a6('s2', 'Rutten', '2026-12-27T18:30:00Z', '2026-12-28T05:00:00Z', props, d);
    const until = (...items) => answerFor(items, 'auto', nu, { kind: 'road', name: 'A6' }, NOW).timePhrase;
    assert.equal(until(shut, next({}, { gevolg: 'Weg dicht in beide richtingen' })), 'tot zo 27 dec 19:30, daarna weg dicht');
    const back = a6('s3', 'Rutten', '2027-01-02T20:00:00Z', '2027-01-03T05:00:00Z', { imp: 'rijbaan' });
    assert.equal(until(shut, back), 'tot zo 27 dec 19:30, daarna weer dicht za 2 jan 21:00–06:00', 'the A76 at Geleen');
    // Nothing of it is about this way, this stretch or this spot.
    assert.equal(until(shut, next({ imp: 'rijbaan' }, { from: 'Lemmer', to: 'Emmeloord', dir: 'negative' })), 'tot zo 27 dec 19:30');
    assert.equal(until(shut, next({}, { from: 'Lemmer', to: 'Joure', gevolg: 'Weg dicht in beide richtingen' })), 'tot zo 27 dec 19:30');
    const far = next({}, { gevolg: 'Weg dicht in beide richtingen' });
    assert.equal(until(shut, { ...far, f: { ...far.f, geometry: { type: 'Point', coordinates: [4.97, 51.93] } } }), 'tot zo 27 dec 19:30');
  });

  // /weg/n35/?dag=2027-01-21 (seen on 25 December 2026): "Recreatiepark Hellendoorn–Rijssen: beide richtingen" twice, by the
  // arrow of one title and by the town of another, and the third closure of that night was only counted.
  it('one stretch under two keys is said once; the count stays the one of the map', () => {
    const both = { gevolg: 'Weg dicht in beide richtingen' };
    const twice = [stretch('a', 'Hank', 'Gorinchem', 'dicht', undefined, both), melding('b', 'A27 · Rijksweg A27', '2027-01-08T15:00:00Z', { road: 'A27', roadType: 'A', woonplaats: 'Hank' }, { from: 'Hank', to: 'Gorinchem', ...both })];
    const two = answerFor([...twice, stretch('c', 'Oosterhout', 'Hooipolder', 'dicht')], 'auto', nu, road, NOW);
    assert.equal(two.headline, 'Dicht op 3 plekken');
    assert.deepEqual([...two.specifics].sort(), ['Gorinchem–Hank: beide richtingen', 'Oosterhout → Hooipolder']);
    assert.equal(two.closedLeft, 1, 'the numbers add up: two lines and one more in the list');
    const three = answerFor([...twice, stretch('c', 'Oosterhout', 'Hooipolder', 'dicht'), stretch('d', 'Lexmond', 'Vianen', 'dicht')], 'auto', nu, road, NOW);
    assert.deepEqual([...three.specifics].sort(), ['Gorinchem–Hank: beide richtingen', 'Lexmond → Vianen', 'Oosterhout → Hooipolder'], 'the line it took is free for another');
    assert.equal(three.closedLeft, 1);
  });

  // /brug/buitenrustbrug/ (25 December 2026): "Buitenrustbrug dicht" and under it "Op de brug: max 30 km/u".
  it('no speed limit or queue for a stretch that nobody can drive', () => {
    const slow = (id, props = {}) => melding(id, 'A27 · Hank → Gorinchem', '2027-01-08T15:00:00Z', { road: 'A27', roadType: 'A', imp: 'hinder', cat: 'werk', sub: 'roadworks', spd: 30, ...props }, { from: 'Hank', to: 'Gorinchem', dir: 'negative' });
    const elsewhere = { ...slow('e'), f: { ...slow('e').f, properties: { ...slow('e').f.properties, title: 'A27 · Lexmond → Vianen' } }, d: { id: 'e', from: 'Lexmond', to: 'Vianen' } };
    const full = stretch('a', 'Hank', 'Gorinchem', 'dicht');
    const shut = answerFor([full, slow('s'), elsewhere], 'auto', nu, road, NOW);
    assert.deepEqual([shut.specifics, shut.moreCount], [['Lexmond → Vianen: max 30 km/u'], 0]);
    const oneWay = answerFor([stretch('a', 'Gorinchem', 'Hank', 'rijbaan', undefined, { dir: 'positive' }), slow('s')], 'auto', nu, road, NOW);
    assert.equal(oneWay.specifics.some((line) => line.endsWith('max 30 km/u')), true, 'the other direction is open, at that speed');
  });

  it('a melding you can pass is a line on a road, but not when it only repeats the headline', () => {
    const lane = melding('l', 'A27 · Hank', '2027-01-08T15:00:00Z', { road: 'A27', roadType: 'A', imp: 'hinder', cat: 'werk', sub: 'roadworks', lc: 1, woonplaats: 'Hank' });
    const bare = melding('m', 'A27 · Hagestein → Houten', '2027-01-08T15:00:00Z', { road: 'A27', roadType: 'A', imp: 'hinder', cat: 'werk', sub: 'roadworks' }, { from: 'Hagestein', to: 'Houten' });
    assert.deepEqual(answerFor([bare, lane], 'auto', nu, road, NOW).specifics, ['Bij Hank: 1 rijstrook dicht']);
    const closed = answerFor([bare, lane, stretch('a', 'Noordeloos', 'Gorinchem', 'dicht')], 'auto', nu, road, NOW);
    assert.equal(closed.headline, 'Dicht tussen Noordeloos en Gorinchem, richting Gorinchem');
    assert.deepEqual(closed.specifics, ['Bij Hank: 1 rijstrook dicht']);
  });
});

// The A29 on 23 September 2026: "Dicht in de gemeente Hoeksche Waard, einde niet opgegeven" while the
// Haringvlietbrug was open for a ship. Nobody publishes the end of an opening; the reason says enough.
describe('a bridge that is open for ships', () => {
  const opening = (title, props = {}, d = {}) => melding('o', title, undefined, { cat: 'brug', sub: 'bridgeSwingInOperation', start: '2026-12-24T10:55:00Z', ...props }, d);
  const card = (items, subject) => {
    const a = answerFor(items, 'auto', nu, subject, NOW);
    return [a.headline, a.timePhrase, ...a.specifics];
  };
  const onRoad = (road, place, props) => card([opening(`${road} · ${place}`, { road, roadType: road[0], woonplaats: 'Zaandam', ...props })], { kind: 'road', name: road });
  const OPEN = 'brug open voor de scheepvaart';

  it('a road page names the bridge, and says why it is shut', () => {
    assert.deepEqual(onRoad('A29', 'Haringvlietbrug', { woonplaats: undefined, gemeente: 'Hoeksche Waard' }), ['Dicht op de Haringvlietbrug', OPEN]);
    assert.deepEqual(onRoad('N388', 'Brug over het Van Starkenborghkanaal'), ['Dicht op de brug over het Van Starkenborghkanaal', OPEN]);
    assert.deepEqual(onRoad('A27', 'Merwedebrug bij Gorinchem'), ['Dicht op de Merwedebrug bij Gorinchem', OPEN]);
    assert.deepEqual(onRoad('A9', 'Schipholbrug (Rijksweg A9)'), ['Dicht op de Schipholbrug', OPEN]);
    assert.deepEqual(onRoad('N515', 'Brugstraat, Zaandam'), ['Dicht ter hoogte van Zaandam', OPEN], 'a street is no bridge');
    // The title when the address lookup of that run failed: "Dicht op de brug open".
    assert.deepEqual(onRoad('N458', 'Brug open'), ['Dicht ter hoogte van Zaandam', OPEN]);
    assert.deepEqual(onRoad('N458', 'Brug open', { woonplaats: undefined, gemeente: undefined }), ['Dicht', OPEN]);
  });

  // /gemeente/haarlemmermeer/: "A44 Kaagbrug: in één richting, brug open voor de scheepvaart".
  it('nobody gets over it, whatever the direction of its place on the map', () => {
    const kaagbrug = opening('A44 · Kaagbrug', { road: 'A44', roadType: 'A', woonplaats: undefined }, { dir: 'positive' });
    assert.ok(card([kaagbrug, BANNEWEG], gemeente).includes(`A44 Kaagbrug: ${OPEN}`), card([kaagbrug, BANNEWEG], gemeente).join(' | '));
    assert.equal(agenda.agendaRows([kaagbrug], 'auto', { kind: 'road', name: 'A44' }, NOW)[0].text, 'op de Kaagbrug (nu)');
  });

  it('so does the map, a place page and the page of the bridge', () => {
    const juliana = opening('N515 · Julianabrug', { road: 'N515', roadType: 'N', woonplaats: 'Zaandam' });
    assert.deepEqual(card([juliana], { kind: 'gebied', name: '' }), ['N515 dicht op de Julianabrug', OPEN]);
    assert.deepEqual(card([opening('Buitenhaven, Gorinchem')], gemeente), ['Buitenhaven dicht', OPEN]);
    const crossing = { name: 'Julianabrug', on: 'op de brug', beside: 'vlak bij de brug', spotOf: () => 'op', pathOf: () => null, isPart: () => false };
    assert.deepEqual(card([juliana], { kind: 'road', name: 'N515', crossing }), ['Julianabrug dicht', 'open voor de scheepvaart'], 'not "brug dicht, brug open"');
  });

  // 2 January 2027: an opening of the Botlekbrug shut the A15, which goes on through the tunnel beside it.
  it('a bridge beside its road has its own name and no road number', () => {
    const botlek = opening('Botlekbrug', { woonplaats: 'Botlek Rotterdam', gemeente: 'Rotterdam' }, { street: 'Rijksweg A15' });
    for (const subject of [{ kind: 'gebied', name: '' }, { kind: 'gebied', name: 'Rotterdam' }]) assert.deepEqual(card([botlek], subject), ['Botlekbrug dicht in Botlek Rotterdam', OPEN]);
    assert.ok(card([botlek, BANNEWEG], gemeente).includes(`Botlekbrug, Botlek Rotterdam: ${OPEN}`), card([botlek, BANNEWEG], gemeente).join(' | '));
  });

  it('works close to it keep their own line and end', () => {
    const works = melding('w', 'N515 · Zaandam', '2027-01-08T15:00:00Z', { road: 'N515', roadType: 'N', woonplaats: 'Zaandam', imp: 'rijbaan' }, { dir: 'positive' });
    const juliana = opening('N515 · Julianabrug', { road: 'N515', roadType: 'N', woonplaats: 'Zaandam' });
    assert.deepEqual(card([works, juliana], { kind: 'road', name: 'N515' }), ['Dicht ter hoogte van Zaandam', '', `Op de Julianabrug: ${OPEN}`, 'Bij Zaandam: in één richting, tot vr 8 jan 16:00']);
    // In one street: the end is that of the works, when those shut it just as much.
    const street = (imp) => card([opening('Buitenhaven, Gorinchem'), melding('w', 'Buitenhaven, Gorinchem', '2027-01-08T15:00:00Z', { imp })], gemeente);
    assert.deepEqual(street('dicht'), ['Buitenhaven dicht', 'tot vr 8 jan 16:00']);
    assert.deepEqual(street('rijbaan'), ['Buitenhaven dicht', 'einde niet opgegeven'], 'one way is open again after the ship, and nobody says when');
  });

  it('two bridges in one town keep their own name, the headline is about the town', () => {
    const bridges = ['Julianabrug', 'Wilhelminabrug'].map((name) => opening(`N515 · ${name}`, { id: name, road: 'N515', roadType: 'N', woonplaats: 'Zaandam' }));
    assert.deepEqual(card(bridges, { kind: 'road', name: 'N515' }), ['Dicht ter hoogte van Zaandam', OPEN, 'Op de Julianabrug', 'Op de Wilhelminabrug']);
  });

  it('a question about today does not forget the bridge that is open now', () => {
    const tonight = melding('w', 'Buitenhaven, Gorinchem', '2027-01-08T15:00:00Z', { start: '2026-12-24T19:00:00Z' });
    const today = { kind: 'window', from: Date.parse('2026-12-23T23:00:00Z'), to: Date.parse('2026-12-24T23:00:00Z') - 1 };
    const a = answerFor([tonight, opening('Buitenhaven, Gorinchem')], 'auto', today, gemeente, NOW);
    assert.deepEqual([a.headline, a.timePhrase], ['Buitenhaven dicht', 'vanaf do 24 dec 11:55'], 'not "vanaf 20:00"');
  });

  // /brug/haringvlietbrug/?dag=2026-10-08, asked while it was open: "hele dag" for two nights.
  it('a question about a later day does', () => {
    const nights = [['2026-12-28T19:00:00Z', '2026-12-29T04:00:00Z'], ['2026-12-29T19:00:00Z', '2026-12-30T04:00:00Z']];
    const works = melding('w', 'Buitenhaven, Gorinchem', '2026-12-30T04:00:00Z', { start: '2026-12-28T19:00:00Z', per: true }, { periods: nights });
    const tuesday = { kind: 'window', from: Date.parse('2026-12-28T23:00:00Z'), to: Date.parse('2026-12-29T23:00:00Z') - 1 };
    const hours = (...items) => answerFor(items, 'auto', tuesday, gemeente, NOW).timePhrase;
    assert.equal(hours(works), 'tot di 29 dec 05:00, di 29 dec 20:00–05:00');
    assert.equal(hours(works, opening('Buitenhaven, Gorinchem')), hours(works));
    const at = (...items) => answerFor(items, 'auto', { kind: 'moment', at: Date.parse('2026-12-28T20:00:00Z') }, gemeente, NOW).timePhrase;
    assert.equal(at(works, opening('Buitenhaven, Gorinchem')), at(works));
  });
});

describe('the card points to the closures it does not name', () => {
  const more = (answer) => {
    const html = answerCard.renderAnswerCard({ road: null, subject: 'x', whenLabel: 'nu', mode: 'auto', answer, total: answer.items.length, exit: false });
    return (/<p class="answer__more">[\s\S]*?<\/p>/.exec(html)?.[0] ?? '').replace(/<[^>]+>/g, '').trim();
  };
  const streets = (n) => Array.from({ length: n }, (_, i) => melding(`s${i}`, `Straat ${i}, Gorinchem`, '2027-01-20T15:00:00Z'));

  it('with what the headline counts: streets in a town, places on a road', () => {
    assert.equal(more(answerFor(streets(6), 'auto', nu, gemeente, NOW)), 'en nog 3 wegen in de lijst ↓');
    assert.equal(more(answerFor(streets(4), 'auto', nu, gemeente, NOW)), 'en nog 1 weg in de lijst ↓');
    const road = [['Hank', 'Gorinchem'], ['Oosterhout', 'Hooipolder'], ['Lexmond', 'Vianen'], ['Houten', 'Hagestein']].map(([from, to], i) => melding(`r${i}`, `A27 · ${from} → ${to}`, '2027-01-20T15:00:00Z', { road: 'A27', roadType: 'A' }, { from, to }));
    assert.equal(more(answerFor(road, 'auto', nu, { kind: 'road', name: 'A27' }, NOW)), 'en nog 1 plek in de lijst ↓');
  });

  it('every closure named: the number of meldingen when there are more than three, else nothing', () => {
    assert.equal(more(answerFor(streets(3), 'auto', nu, gemeente, NOW)), '');
    const lanes = Array.from({ length: 3 }, (_, i) => melding(`h${i}`, `Laan ${i}, Gorinchem`, '2027-01-20T15:00:00Z', { imp: 'hinder', cat: 'werk', lc: 1 }));
    assert.equal(more(answerFor([...streets(2), ...lanes], 'auto', nu, gemeente, NOW)), '5 meldingen in de lijst ↓');
  });
});

describe('the map and the page say the same number', () => {
  const data = loadFixtureData();
  it('with and without the detail, on every road and gemeente of the fixture', () => {
    let several = 0;
    for (const file of fixtureFiles().filter((f) => /^(roads|gemeenten)\//.test(f))) {
      const items = readJson(file).items;
      const subject = file.startsWith('roads/') ? { kind: 'road', name: items[0]?.f.properties.road ?? '' } : { kind: 'gemeente', name: items[0]?.f.properties.gemeente ?? '' };
      for (const when of [{ kind: 'moment', at: data.now }, { kind: 'window', from: data.now, to: data.now + 7 * 86_400_000 }]) {
        const page = answerFor(items, 'auto', when, subject, data.now);
        const map = answerFor(items.map((x) => ({ f: x.f, d: null })), 'auto', when, subject, data.now);
        if (page.level !== map.level) continue; // the working times are only in the detail
        assert.equal(map.closedCount, page.closedCount, file);
        if (page.closedCount > 1) several += 1;
      }
    }
    assert.ok(several > 0, `the fixture holds several closures at once (${several})`);
  });

  it('the sentence over the list counts the same roads', () => {
    const items = [TIENDE_A, TIENDE_B, BANNEWEG, SPIJKSEDIJK, HINDER];
    assert.equal(areaSentence(answerFor(items, 'auto', nu, { kind: 'gebied', name: '' }, NOW), 'In Gorinchem'), 'In Gorinchem: 3 wegen dicht, 1 plek met hinder');
  });
});
