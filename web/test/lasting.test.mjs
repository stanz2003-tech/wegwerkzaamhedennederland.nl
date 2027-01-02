/**
 * The closures a meta description may name (data/lasting.ts). Google shows a description for days
 * after it read the page: in the week of 23 November 2026, with the build day in the title and "Stand
 * ma 23 nov 05:41" in the description, the CTR of the motorway pages fell from 2.0% to 1.4% while the
 * N-roads rose. So only what still holds a week after the build, with its date; what has no day to
 * name is counted.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lasting } from './helpers/src.mjs';

/** Thursday 24 December 2026, 12:00 in the Netherlands. */
const NOW = Date.parse('2026-12-24T11:00:00Z');
const gemeente = { kind: 'gemeente', name: 'Gorinchem' };
const road = { kind: 'road', name: 'A27' };
const LONG = '2026-12-01T06:00:00Z';

function melding(id, title, start, end, props = {}, d = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [4.97, 51.83] },
      properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start, ...(end ? { end } : {}), imp: 'dicht', src: 'Gemeente Gorinchem', ...props },
    },
    d: { id, src: 'Gemeente Gorinchem', ...d },
  };
}
const street = (name, start, end, props, d) => melding(name, `${name}, Gorinchem`, start, end, props, d);
const stretch = (from, to, start, end, props = {}) => melding(`${from}-${to}`, `A27 · ${from} → ${to}`, start, end, { road: 'A27', roadType: 'A', imp: 'rijbaan', woonplaats: undefined, ...props }, { from, to });
const found = (items, subject = gemeente, mode = 'auto', horizon) => lasting.lastingClosures(items, mode, subject, NOW, horizon);
const lines = (...args) => found(...args).named.map((c) => `${c.name} | ${c.when}`);
/** The way the authority files one direction of a road. */
const way = (item, dir, d = {}) => ({ ...item, d: { ...item.d, dir, ...d } });
const onRoad = (id, title, start, end, props = {}, d = {}) => melding(id, title, start, end, { road: 'N862', roadType: 'N', ...props }, d);

describe('lastingClosures', () => {
  it('a street that stays shut for a week or more, with the day it opens', () => {
    assert.deepEqual(lines([street('Banneweg', LONG, '2027-01-08T15:00:00Z')]), ['Banneweg | tot vr 8 jan']);
    assert.deepEqual(lines([street('Banneweg', LONG, '2026-12-30T15:00:00Z')]), [], 'over before Google shows it');
  });

  it('an end nobody gave is no end to promise, but the street counts', () => {
    // Lent, 24 December 2026: the card said "Griftdijk Noord dicht", the description named two streets of January and left it out.
    const { named, others } = found([street('Griftdijk Noord', LONG, null), street('Primulapad', '2027-01-04T06:00:00Z', '2027-01-22T15:00:00Z')]);
    assert.deepEqual(named, [{ name: 'Primulapad', when: 'ma 4 – vr 22 jan' }]);
    assert.equal(others, 1);
  });

  it('an end at midnight, or a minute before it: shut all that day', () => {
    // Zandvoort: "Kleine Krocht (tot vr 8 jan)" for a street that was shut until 23:59 on that Friday.
    assert.deepEqual(lines([street('Kleine Krocht', LONG, '2027-01-08T22:59:00Z')]), ['Kleine Krocht | t/m vr 8 jan']);
    assert.deepEqual(lines([street('Kleine Krocht', LONG, '2027-01-08T23:00:00Z')]), ['Kleine Krocht | t/m vr 8 jan']);
  });

  it('a closure still to come, from which day to which', () => {
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')]), ['Zwolseweg | ma 4 – vr 8 jan']);
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-09T06:00:00Z', '2027-01-09T15:00:00Z')]), ['Zwolseweg | za 9 jan']);
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-09T23:00:00Z', '2027-01-10T23:00:00Z')]), ['Zwolseweg | zo 10 jan'], 'an end at midnight belongs to the day before');
    assert.deepEqual(lines([street('Zwolseweg', '2026-12-26T06:00:00Z', '2026-12-28T15:00:00Z')]), [], 'over within the week');
  });

  // /tunnel/ij-tunnel/ (25 December 2026): "in de tunnel in beide richtingen (zo 3 – ma 4 jan)" for Sunday 23:00 to Monday 05:00.
  it('a single night has its hours: as two days it reads as shut on both', () => {
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-03T22:00:00Z', '2027-01-04T04:00:00Z')]), ['Zwolseweg | zo 3 jan 23:00–05:00']);
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-04T04:00:00Z', '2027-01-04T23:00:00Z')]), ['Zwolseweg | ma 4 jan'], '05:00–00:00 is a day, not a night');
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-03T23:30:00Z', '2027-01-04T04:00:00Z')]), ['Zwolseweg | ma 4 jan 00:30–05:00'], 'not "ma 4 jan": by day it is open');
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-03T11:00:00Z', '2027-01-04T08:00:00Z')]), ['Zwolseweg | zo 3 jan 12:00–09:00']);
    assert.deepEqual(lines([street('Zwolseweg', '2027-01-08T19:00:00Z', '2027-01-11T04:00:00Z')]), ['Zwolseweg | vr 8 – ma 11 jan'], 'a weekend is its days');
  });

  it('nights that come back say so; a closure without a pattern names its first time', () => {
    const night = (day) => [`2027-01-${day}T20:00:00Z`, `2027-01-${String(Number(day) + 1).padStart(2, '0')}T04:00:00Z`];
    const work = (periods, end) => street('Zwolseweg', periods[0][0], end, { per: true }, { periods });
    assert.deepEqual(lines([work(['04', '05', '06', '07', '08'].map(night), '2027-01-09T04:00:00Z')]), ['Zwolseweg | ma 4 – vr 8 jan, elke nacht 21:00–05:00']);
    assert.deepEqual(lines([work([night('04'), night('07')], '2027-01-08T04:00:00Z')]), ['Zwolseweg | ma 4 jan 21:00–05:00, en nog 1 keer']);
  });

  it('shut now and again later without a pattern: no single day to name, so it is counted', () => {
    const periods = [['2026-12-22T06:00:00Z', '2026-12-24T15:00:00Z'], ['2027-01-11T06:00:00Z', '2027-01-12T15:00:00Z']];
    const { named, others } = found([street('Eind', '2026-12-22T06:00:00Z', '2027-01-12T15:00:00Z', { per: true }, { periods })]);
    assert.deepEqual([named, others], [[], 1]);
  });

  it('names three at most and counts the others, up to the last day that is known completely', () => {
    const many = ['Aa', 'Bb', 'Cc', 'Dd', 'Ee'].map((name) => street(`${name}straat`, LONG, '2027-02-12T15:00:00Z'));
    const { named, others, through } = found(many);
    assert.deepEqual([named.length, others, through], [3, 2, '22 jan'], 'the thirtieth day is only known until noon');
    assert.equal(found(many, gemeente, 'auto', Date.parse('2027-01-15T11:00:00Z')).through, '14 jan');
    const onTheLastDay = street('Zwolseweg', '2027-01-23T06:00:00Z', '2027-02-05T15:00:00Z');
    assert.deepEqual([lines([onTheLastDay]), found([onTheLastDay]).others], [[], 0], 'not after the day the count goes up to');
  });

  it('an accident or an open bridge of this hour is neither named nor counted', () => {
    const accident = street('Banneweg', '2026-12-24T10:30:00Z', null, { cat: 'incident', sub: 'accident', live: true });
    assert.deepEqual([lines([accident]), found([accident]).others], [[], 0]);
  });

  it('a second melding that takes over counts for the end', () => {
    const next = street('Banneweg', '2026-12-29T15:00:00Z', '2027-02-12T15:00:00Z');
    next.f.properties.id = 'vervolg';
    assert.deepEqual(lines([street('Banneweg', LONG, '2026-12-29T15:00:00Z'), next]), ['Banneweg | tot vr 12 feb']);
  });

  it('on a road: what is shut now first, then by the day it starts, one direction with its arrow', () => {
    const items = [
      stretch('Hank', 'Nieuwendijk', '2027-01-15T19:00:00Z', '2027-01-18T04:00:00Z'),
      stretch('Lexmond', 'Noordeloos', '2027-01-08T19:00:00Z', '2027-01-11T04:00:00Z', { imp: 'dicht' }),
      stretch('Gorinchem', 'Werkendam', LONG, '2027-03-05T15:00:00Z'),
    ];
    assert.deepEqual(lines(items, road), [
      'Gorinchem → Werkendam | tot vr 5 mrt',
      'Lexmond → Noordeloos | vr 8 – ma 11 jan',
      'Hank → Nieuwendijk | vr 15 – ma 18 jan',
    ]);
  });

  it('one stretch that two meldingen name in their own way is one entry', () => {
    // The A2, January 2027: "Born–Urmond (vr 8 jan …), Born–Urmond (za 9 – zo 10 jan) en nog 2 plekken".
    const byArrow = melding('pijl', 'A2 · Born → Urmond', '2027-01-08T20:00:00Z', '2027-01-09T07:00:00Z', { road: 'A2', roadType: 'A', woonplaats: undefined });
    const byDetail = melding('detail', 'A2 · Rijksweg A2', '2027-01-09T20:00:00Z', '2027-01-10T07:00:00Z', { road: 'A2', roadType: 'A', woonplaats: 'Born' }, { from: 'Urmond', to: 'Born' });
    const { named, others } = found([byArrow, byDetail], { kind: 'road', name: 'A2' });
    assert.deepEqual([named.length, others], [1, 0]);
    assert.match(named[0].when, /^vr 8 jan 21:00–08:00, en nog 1 keer$/);
  });

  it('several stretches near one town are not placed on the first of them', () => {
    // The A10, January 2027: "Amstel–Amsterdam-Rivierenbuurt (…, en nog 2 keer)", while those two nights were on the north and the east side.
    const a10 = (id, from, to, start, end) => melding(id, 'A10 · Rijksweg A10', start, end, { road: 'A10', roadType: 'A', woonplaats: 'Amsterdam', imp: 'rijbaan' }, { from, to, dir: 'positive' });
    const far = (item, lat) => ({ ...item, f: { ...item.f, geometry: { type: 'Point', coordinates: [4.97, lat] } } });
    const items = [
      far(a10('zuid', 'Amstel', 'Rivierenbuurt', '2027-01-15T20:00:00Z', '2027-01-18T04:00:00Z'), 52.33),
      far(a10('noord', 'Volendam', 'Durgerdam', '2027-01-21T21:55:00Z', '2027-01-22T04:00:00Z'), 52.4),
    ];
    assert.deepEqual(lines(items, { kind: 'road', name: 'A10' }), ['bij Amsterdam op meerdere plekken in één richting | vr 15 jan 21:00 – ma 18 jan 05:00, en nog 1 keer']);
  });

  it('on a road the full closure counts, not the one-way works around it', () => {
    const n862 = { kind: 'road', name: 'N862' };
    const at = { woonplaats: 'Klazienaveen', gemeente: 'Emmen' };
    const oneWay = way(onRoad('een', 'N862 · Dordsestraat', LONG, '2027-02-28T15:00:00Z', { ...at, imp: 'rijbaan' }), 'positive');
    const full = onRoad('dicht', 'N862 · Dordsestraat', LONG, '2027-02-15T05:00:00Z', at);
    // 24 December 2026: "tot zo 28 feb", while the road opens one way on the 15th.
    assert.deepEqual(lines([oneWay, full], n862), ['bij Klazienaveen | tot ma 15 feb']);
    // The S113: shut one way until the end of 2027, and both ways from 4 January to 30 April.
    const later = onRoad('later', 'N862 · Dordsestraat', '2027-01-04T06:00:00Z', '2027-04-30T21:59:00Z', at);
    assert.deepEqual(lines([oneWay, later], n862), ['bij Klazienaveen | ma 4 jan – vr 30 apr']);
    // A full closure that is over within the week says nothing about the weeks after it.
    const tonight = onRoad('vanavond', 'N862 · Dordsestraat', '2026-12-24T19:00:00Z', '2026-12-25T04:00:00Z', at);
    assert.deepEqual(lines([oneWay, tonight], n862), ['bij Klazienaveen deels in beide richtingen | tot zo 28 feb']);
  });

  it('a melding for each direction: shut both ways until the first of them ends', () => {
    // The Buitenrustbrug in the N205: "in beide richtingen (tot ma 30 jun 2031)", for one direction of it 32 months too long.
    const ends = { from: 'Haarlem', to: 'Hoofddorp' };
    const pair = [
      way(onRoad('heen', 'N205 · Schipholweg', LONG, '2028-10-31T15:00:00Z', { road: 'N205', woonplaats: 'Haarlem' }), 'positive', ends),
      way(onRoad('terug', 'N205 · Schipholweg', LONG, '2031-06-30T15:00:00Z', { road: 'N205', woonplaats: 'Haarlem' }), 'negative', { from: ends.to, to: ends.from }),
    ];
    assert.deepEqual(lines(pair, { kind: 'road', name: 'N205' }), ['Haarlem–Hoofddorp | tot di 31 okt 2028']);
    assert.deepEqual(lines(pair, { kind: 'gemeente', name: 'Haarlem' }), ['N205 Haarlem–Hoofddorp | tot di 31 okt 2028']);
  });

  it('a closure that nobody named comes last: a description has room for one or two names', () => {
    const nameless = melding('A', 'Afsluiting, Dalem', LONG, '2027-04-16T15:00:00Z', { woonplaats: 'Dalem' });
    assert.deepEqual(lines([nameless, street('Banneweg', LONG, '2027-01-08T15:00:00Z')]), ['Banneweg | tot vr 8 jan', 'een weg in Dalem | tot vr 16 apr']);
    // Also after a street that only shuts later: without its own rule "shut now" would put it first.
    assert.deepEqual(lines([nameless, street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')]), ['Zwolseweg | ma 4 – vr 8 jan', 'een weg in Dalem | tot vr 16 apr']);
  });

  it('on a place page a street that is shut both ways, until that ends', () => {
    const oneWay = street('Banneweg', LONG, '2027-03-05T15:00:00Z', { imp: 'rijbaan' });
    assert.deepEqual([lines([oneWay]), found([oneWay]).others], [[], 0], 'you can still drive through it the other way');
    const full = street('Banneweg', LONG, '2027-01-08T15:00:00Z');
    full.f.properties.id = 'dicht';
    assert.deepEqual(lines([oneWay, full]), ['Banneweg | tot vr 8 jan']);
  });

  it('on a place page "weg dicht" for one direction of a numbered road, with that direction', () => {
    // Zuidwolde, 5 January 2027: "Afgesloten: A28 (di 5 – wo 6 jan)" for the carriageway to the south.
    const night = (id, day, d, props = {}) => melding(id, 'A28 · Zuidwolde', `2027-01-${day}T19:00:00Z`, `2027-01-${String(Number(day) + 1).padStart(2, '0')}T05:00:00Z`, { road: 'A28', roadType: 'A', ...props }, d);
    assert.deepEqual(lines([night('a', '05', { dir: 'negative', from: 'Zuidwolde' })]), ['A28 in één richting | di 5 jan 20:00–06:00']);
    assert.deepEqual(lines([night('b', '05', { dir: 'negative', from: 'Zuidwolde', to: 'De Wijk' })]), ['A28 Zuidwolde → De Wijk | di 5 jan 20:00–06:00']);
    assert.deepEqual(lines([night('c', '05', { from: 'Zuidwolde', gevolg: 'Weg dicht in beide richtingen' })]), ['A28 | di 5 jan 20:00–06:00']);
    // Another night the other way is not "in beide richtingen".
    const [there, back] = [{ dir: 'negative', from: 'Zuidwolde', to: 'De Wijk' }, { dir: 'positive', from: 'De Wijk', to: 'Zuidwolde' }];
    assert.deepEqual(lines([night('d', '05', there), night('e', '07', back)]), ['A28 De Wijk–Zuidwolde telkens in één richting | di 5 jan 20:00–06:00, en nog 1 keer']);
  });

  it('two places on a road are only "in één richting" when it is the same one', () => {
    const at = (id, from, dir, km) => {
      const item = melding(id, `A37 · ${from}`, '2027-01-05T19:00:00Z', '2027-01-06T05:00:00Z', { road: 'A37', roadType: 'A', woonplaats: from }, { dir, from });
      return { ...item, f: { ...item.f, geometry: { type: 'Point', coordinates: [6.7 + km * 0.015, 52.7] } } };
    };
    const coevorden = { kind: 'gemeente', name: 'Coevorden' };
    assert.deepEqual(lines([at('a', 'Dalerveen', 'negative', 0), at('b', 'Zwinderen', 'negative', 9)], coevorden), ['A37 op 2 plekken in één richting | di 5 jan 20:00–06:00']);
    assert.deepEqual(lines([at('a', 'Dalerveen', 'negative', 0), at('b', 'Zwinderen', 'positive', 9)], coevorden), ['A37 op 2 plekken telkens in één richting | di 5 jan 20:00–06:00']);
  });

  it('one of them without a direction in the record does not take the direction away', () => {
    // The A59 at Heusden, 25 September 2026: "op meerdere plekken" for the carriageway to Empel, with a slip road in between.
    const at = (id, km, props, d) => {
      const item = melding(id, 'A59 · Rijksweg A59', '2027-01-15T20:00:00Z', '2027-01-18T04:00:00Z', { road: 'A59', roadType: 'A', woonplaats: 'Drunen', ...props }, d);
      return { ...item, f: { ...item.f, geometry: { type: 'Point', coordinates: [5.1 + km * 0.0145, 51.69] } } };
    };
    const items = [at('oprit', 0, { imp: 'rijbaan' }, {}), at('west', 3, {}, { dir: 'positive', from: 'Labbegat', to: 'Empel' }), at('oost', 9, {}, { dir: 'positive', from: 'Drunen', to: 'Maaspoort' })];
    assert.deepEqual(lines(items, { kind: 'road', name: 'A59' }), ['bij Drunen op meerdere plekken in één richting | vr 15 – ma 18 jan']);
    assert.deepEqual(lines([...items, at('terug', 5, {}, { dir: 'negative', from: 'Empel', to: 'Labbegat' })], { kind: 'road', name: 'A59' }), ['bij Drunen op meerdere plekken telkens in één richting | vr 15 – ma 18 jan']);
  });

  it('one way for weeks and both ways now and then: until the last of it ends', () => {
    // Europoort, 23 September 2026: the A15 to Oostvoorne, shut until 17 October, was counted but not named for two nights in which the tunnel shut both ways.
    const a15 = (id, start, end, d = {}) => melding(id, 'A15 · Suurhoffbrug', start, end, { road: 'A15', roadType: 'A', woonplaats: 'Europoort' }, { dir: 'negative', from: 'Havens', to: 'Oostvoorne', ...d });
    const both = { gevolg: 'Weg dicht in beide richtingen' };
    const items = [a15('weken', LONG, '2027-01-17T04:00:00Z'), a15('nu', '2026-12-24T06:00:00Z', '2026-12-24T19:00:00Z', both), a15('straks', '2027-01-09T21:00:00Z', '2027-01-10T09:00:00Z', both)];
    assert.deepEqual(lines(items, { kind: 'woonplaats', name: 'Europoort' }), ['A15 Havens–Oostvoorne deels in beide richtingen | tot zo 17 jan']);
    assert.deepEqual(lines(items, { kind: 'road', name: 'A15' }), ['Havens–Oostvoorne deels in beide richtingen | tot zo 17 jan']);
  });

  it('never names the last day the working times are known as the end', () => {
    const tl = [['2026-12-01T06:00:00Z', '2027-01-23T11:00:00Z', 'dicht']];
    const known = street('Banneweg', LONG, '2027-04-16T15:00:00Z', {}, { tl, tlTo: '2027-01-23T11:00:00Z' });
    assert.deepEqual(lines([known]), ['Banneweg | tot minstens za 23 jan']);
    const toMidnight = street('Banneweg', LONG, '2027-04-16T15:00:00Z', {}, { tl: [['2026-12-01T06:00:00Z', '2027-01-23T23:00:00Z', 'dicht']], tlTo: '2027-01-23T23:00:00Z' });
    assert.deepEqual(lines([toMidnight]), ['Banneweg | minstens t/m za 23 jan']);
  });

  it('leaves out what does not close the road for this traffic, and what lies past the horizon', () => {
    assert.deepEqual(lines([street('Banneweg', LONG, '2027-01-08T15:00:00Z', { veh: ['bicycle'] })]), []);
    assert.deepEqual(lines([street('Banneweg', LONG, '2027-01-08T15:00:00Z', { imp: 'hinder' })]), []);
    const later = [street('Zwolseweg', '2027-01-20T06:00:00Z', '2027-01-22T15:00:00Z')];
    assert.deepEqual(lines(later, gemeente, 'auto', Date.parse('2027-01-15T11:00:00Z')), []);
    assert.equal(lines(later).length, 1);
  });
});

describe('shut for everyone on the days that are named, and one way at other times', () => {
  const n862 = { kind: 'road', name: 'N862' };
  const at = { woonplaats: 'Klazienaveen', gemeente: 'Emmen' };
  const oneWay = (start, end) => way(onRoad('een', 'N862 · Dordsestraat', start, end, { ...at, imp: 'rijbaan' }), 'positive');
  const full = (start, end) => onRoad('dicht', 'N862 · Dordsestraat', start, end, at);
  const said = (...items) => found(items, n862).named.map((c) => [c.when, c.tail].filter(Boolean).join(', '));
  const WEEKEND = ['2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z'];
  const NIGHT = ['2027-01-08T19:00:00Z', '2027-01-09T04:00:00Z'];

  // 2 January 2027: /weg/a8/ had "(vr 29 jan – ma 1 feb)" and no word about the two weekends before it;
  // /straat/europalaan-utrecht/ "Dicht ma 25 jan 20:00–05:00", and it stays shut one way until 15 March.
  it('says that one direction is shut then', () => {
    assert.deepEqual(said(full(...WEEKEND), oneWay('2027-01-08T21:00:00Z', '2027-01-11T04:00:00Z')), ['vr 15 – ma 18 jan, verder in één richting'], 'another weekend');
    assert.deepEqual(said(full(...NIGHT), oneWay(NIGHT[0], '2027-03-15T19:00:00Z')), ['vr 8 jan 20:00–05:00, verder in één richting'], 'weeks after it');
    assert.deepEqual(said(full(LONG, '2027-02-15T05:00:00Z'), oneWay(LONG, '2027-02-28T15:00:00Z')), ['tot ma 15 feb, verder in één richting'], 'it does not open on the 15th');
  });

  it('not for an hour around it, nor for what is over or later than anyone looks', () => {
    assert.deepEqual(said(full(...NIGHT), oneWay('2027-01-08T18:00:00Z', '2027-01-09T05:00:00Z')), ['vr 8 jan 20:00–05:00']);
    assert.deepEqual(said(full(...WEEKEND), oneWay('2026-12-25T21:00:00Z', '2026-12-28T04:00:00Z')), ['vr 15 – ma 18 jan'], 'over before Google shows it');
    assert.deepEqual(said(full(...WEEKEND), oneWay('2027-02-15T21:00:00Z', '2027-02-18T04:00:00Z')), ['vr 15 – ma 18 jan'], 'after the day the count goes up to');
  });

  // The Buitenrustbrug (N205) has "weg dicht" twice, until 2028 and until 2031, and the Europalaan for every
  // night and month of it. The places on the map differ in direction; that is no word that one side is open.
  it('not for a road that is reported shut without a direction: then all of it counts', () => {
    const silent = (dir, start, end) => ({ ...way(onRoad(dir, 'N205 · Buitenrustbrug', start, end, { road: 'N205', gemeente: 'Haarlem', woonplaats: 'Haarlem', imp: 'dicht' }), dir) });
    const items = [silent('negative', LONG, '2027-08-31T15:00:00Z'), silent('positive', LONG, '2027-03-31T15:00:00Z')];
    for (const subject of [{ kind: 'road', name: 'N205' }, { kind: 'woonplaats', name: 'Haarlem' }]) {
      assert.deepEqual(found(items, subject).named.map((c) => [c.when, c.tail]), [['tot di 31 aug', undefined]], subject.kind);
    }
  });

  it('on the page of the street, not on that of the town: there you can still drive through it', () => {
    const dicht = street('Europalaan', '2027-01-18T19:00:00Z', '2027-01-19T04:00:00Z');
    const half = street('Europalaan', '2027-01-18T19:00:00Z', '2027-03-15T19:00:00Z', { imp: 'rijbaan' });
    half.f.properties.id = 'een';
    assert.deepEqual(found([dicht, half], { kind: 'straat', name: 'Europalaan' }).named, [{ name: 'Europalaan', when: 'ma 18 jan 20:00–05:00', tail: 'verder in één richting' }]);
    assert.deepEqual(found([dicht, half]).named, [{ name: 'Europalaan', when: 'ma 18 jan 20:00–05:00' }]);
  });
});
