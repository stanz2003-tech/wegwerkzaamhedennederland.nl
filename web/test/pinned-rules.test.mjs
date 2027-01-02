/**
 * Rules that no other test pins: each case below fails on one small mistake in the module that is
 * named with it, a mistake that all existing tests let through (review of 25 December 2026).
 * Everybody and every street in here is made up.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agenda, answer, bridgeSelect, crossingClosure, entity, entityFile, entityList, entitySections, lasting, safeText, stripModel, time, wayName } from './helpers/src.mjs';

/** Dutch winter time to ms: at('01-05', '20:00') is Tuesday 5 January 2027. */
const at = (day, clock = '00:00') => Date.parse(`${day.startsWith('12') ? '2026' : '2027'}-${day}T${clock}:00+01:00`);
const iso = (day, clock) => new Date(at(day, clock)).toISOString();
/** Friday 25 December 2026, 13:30. */
const NOW = at('12-25', '13:30');
const HORIZON = at('01-25');
/** Working times are known until this moment; the measure goes on. */
const EDGE = { tlTo: iso('01-25') };
const LONG_END = ['03-12', '17:00'];
const LONG = { start: iso('12-01', '07:00'), end: iso(...LONG_END) };

let seq = 0;
function melding(props, d = {}, geometry = { type: 'Point', coordinates: [5.1, 52] }) {
  seq += 1;
  const id = `g${seq}`;
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title: 'Dorpsstraat, Castricum', gemeente: 'Castricum', woonplaats: 'Castricum', src: 'Gemeente', imp: 'dicht', ...LONG, ...props } },
    d: d === null ? null : { id, ...d },
  };
}
const named = (street, place = 'Castricum') => ({ title: `${street}, ${place}`, woonplaats: place });
/** Shut from `a` to `b`, both [day, clock]. */
const shut = (a, b, props = {}, d = {}, geometry) => melding({ start: iso(...a), end: iso(...b), ...props }, d, geometry);
/** Shut in the given stretches [[from, to, level?]…]. */
const works = (rows, props = {}, d = {}, geometry) => melding({ per: true, ...props }, { tl: rows.map(([a, b, level = 'dicht']) => [iso(...a), iso(...b), level]), ...d }, geometry);
const DAY = 86_400_000;
const nights = (from, count) => Array.from({ length: count }, (_, i) => {
  const day = (n) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(at(from, '12:00') + n * DAY).slice(5);
  return [[day(i), '21:00'], [day(i + 1), '05:00']];
});
const piece = (lon, lat) => ({ type: 'LineString', coordinates: [[lon, lat], [lon + 0.004, lat]] });
const stretch = (road, from, to, a, b, props = {}, d = {}, geometry) => shut(a, b, { road, roadType: 'N', title: `${road} · ${from} → ${to}`, imp: 'rijbaan', ...props }, { from, to, ...d }, geometry);

const CASTRICUM = { kind: 'gemeente', name: 'Castricum' };
const road = (name) => ({ kind: 'road', name });
const rows = (items, subject = CASTRICUM, now = NOW) => agenda.agendaRows(items, 'auto', subject, now, HORIZON).map((r) => `${r.label}: ${r.text}`);
const soon = (items, subject, now) => rows(items, subject, now).at(-1).replace(/^Binnenkort: /, '');
const ask = (items, when, subject = CASTRICUM, now = NOW) => answer.answerFor(items, 'auto', when, subject, now, HORIZON);
const nowOf = (items, subject, now = NOW) => {
  const a = ask(items, { kind: 'moment', at: now }, subject, now);
  return [a.headline, a.timePhrase, ...a.specifics].filter(Boolean);
};
const dayOf = (items, day, subject) => ask(items, { kind: 'window', ...time.dayWindow(day) }, subject);
const text = (html) => html.replace(/<br>/g, ' / ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

describe('agenda: "Binnenkort" and the days above it', () => {
  it('begins with the closure that comes first (agenda-coming.ts, the sort)', () => {
    const items = [shut(['01-10', '08:00'], ['01-12', '17:00'], named('Kerkstraat')), shut(['01-03', '08:00'], ['01-04', '17:00'], { ...named('Dorpsstraat'), imp: 'rijbaan' })];
    assert.equal(soon(items), 'zo 3 jan 08:00 – ma 4 jan 17:00: Dorpsstraat in één richting, daarna nog 1 weg');
  });

  it('a street that shuts one way first and completely later keeps its first dates', () => {
    const items = [shut(['01-05', '08:00'], ['01-05', '17:00'], { imp: 'rijbaan' }), shut(['01-09', '08:00'], ['01-20', '17:00'], { imp: 'rijbaan' }), shut(['01-10', '08:00'], ['01-11', '17:00'])];
    assert.equal(soon(items), 'di 5 jan 08:00–17:00, en za 9 – wo 20 jan: Dorpsstraat in één richting, helemaal dicht zo 10 jan 08:00 – ma 11 jan 17:00');
  });

  it('never ends a closure where only the known times end (atLeastLabel, lastDayOf)', () => {
    const open = works([[['01-04', '08:00'], ['01-25', '00:00']]], named('Kerkstraat'), EDGE);
    assert.equal(soon([open, shut(['01-04', '10:00'], ['01-04', '16:00'], named('Dorpsstraat'))]), 'ma 4 jan: Kerkstraat (minstens t/m zo 24 jan) en Dorpsstraat (10:00–16:00)');
    assert.equal(soon([open, shut(['01-04', '10:00'], ['01-24', '23:00'], named('Dorpsstraat'))]), 'vanaf ma 4 jan: Kerkstraat en Dorpsstraat');
  });

  it('on Wednesday the closure of Friday evening is still to come (agenda-days.ts, toldBy)', () => {
    const wednesday = at('12-30', '12:00');
    const items = [shut(['01-01', '21:00'], ['01-01', '23:00'], named('Dorpsstraat')), shut(['01-02', '08:00'], ['01-02', '17:00'], named('Kerkstraat'))];
    assert.equal(soon(items, CASTRICUM, wednesday), 'vr 1 jan 21:00–23:00: Dorpsstraat');
  });

  it('in the night to Monday "dit weekend" is the next one, with its hours', () => {
    assert.ok(rows([shut(['01-02', '08:00'], ['01-02', '17:00'])], CASTRICUM, at('12-28', '02:00')).includes('Dit weekend: Dorpsstraat (za 2 jan 08:00–17:00)'));
  });

  it('three places that all shut at 15:00 say so once', () => {
    const items = ['Leiden', 'Katwijk', 'Noordwijk'].map((place, i) => shut(['12-25', '15:00'], [`01-0${i + 7}`, '05:00'], { road: 'N206', roadType: 'N', title: `N206 · ${place}`, woonplaats: place, gemeente: place }, {}, piece(4.4 + i / 10, 52.2)));
    assert.equal(rows(items, road('N206'))[0], 'Vandaag: bij Leiden en 2 andere plekken (vanaf 15:00)');
  });

  it('an accident without an end does not swallow the hours of Saturday', () => {
    const items = [melding({ cat: 'incident', sub: 'accident', start: iso('12-25', '12:30'), end: null, ...named('Kerkstraat') }), shut(['12-26', '08:00'], ['12-26', '17:00'], named('Kerkstraat'))];
    assert.deepEqual(rows(items).slice(0, 2), ['Vandaag: Kerkstraat (nu)', 'Dit weekend: Kerkstraat (za 26 dec 08:00–17:00)']);
  });

  it('two rows with the same words stay two when one of them is a lighter closure', () => {
    const items = [works([[['12-20', '08:00'], ['12-26', '00:00']], [['12-26', '00:00'], ['01-08', '17:00'], 'rijbaan']]), ...['Kerkstraat', 'Molenweg'].map((s) => shut(['12-20', '08:00'], ['01-08', '17:00'], { ...named(s), imp: 'rijbaan' }))];
    assert.deepEqual(agenda.agendaRows(items, 'auto', CASTRICUM, NOW, HORIZON).slice(0, 2).map((r) => [r.label, r.level]), [['Vandaag', 'dicht'], ['Dit weekend', 'rijbaan']]);
  });

  it('says that the times after the weekend are not known yet (slot-hours.ts, isCut)', () => {
    const items = [works([[['12-26', '08:00'], ['12-26', '17:00']]], {}, { tlTo: iso('12-27', '12:00') })];
    assert.equal(rows(items)[1], 'Dit weekend: Dorpsstraat (za 26 dec 08:00–17:00, daarna nog niet bekend)');
  });

  it('a night that is running keeps its hours (slot-hours.ts, isShort)', () => {
    assert.match(rows([works(nights('12-20', 14))], CASTRICUM, at('12-25', '23:00'))[0], /Dorpsstraat \(21:00–05:00\)$/);
  });
});

describe('the closures of the meta description (lasting.ts)', () => {
  const namesOf = (items, subject) => lasting.lastingClosures(items, 'auto', subject, NOW, HORIZON).named.map((c) => `${c.name} (${c.when})`);

  it('what is shut now, and for years, comes before works that run already but shut the street later', () => {
    const items = [works([[['01-04', '07:00'], ['02-12', '17:00']]], { ...named('Molenweg'), start: iso('12-20', '07:00'), end: iso('02-12', '17:00') }), shut(['12-01', '07:00'], ['12-31', '17:00'], { ...named('Dorpsstraat'), end: '2028-07-02T15:00:00Z' })];
    assert.deepEqual(namesOf(items, CASTRICUM), ['Dorpsstraat (tot zo 2 jul 2028)', 'Molenweg (ma 4 jan – vr 12 feb)']);
  });

  it('a closure that ends in eight days still counts', () => {
    assert.deepEqual(namesOf([shut(['12-20', '08:00'], ['01-02', '17:00'])], CASTRICUM), ['Dorpsstraat (tot za 2 jan)']);
  });

  it('on a road what shuts first comes first, also when it is one way only', () => {
    const place = (name, lon) => [{ road: 'N206', roadType: 'N', title: `N206 · ${name}`, woonplaats: name, gemeente: name }, piece(lon, 52.2)];
    const [leiden, atLeiden] = place('Leiden', 4.4);
    const [katwijk, atKatwijk] = place('Katwijk', 4.6);
    const items = [shut(['01-10', '08:00'], ['01-20', '17:00'], leiden, {}, atLeiden), shut(['01-03', '08:00'], ['01-20', '17:00'], { ...katwijk, imp: 'rijbaan' }, {}, atKatwijk)];
    assert.deepEqual(namesOf(items, road('N206')), ['bij Katwijk in één richting (zo 3 – wo 20 jan)', 'bij Leiden (zo 10 – wo 20 jan)']);
  });
});

describe('when: where the known times end, and the year (time-phrase.ts)', () => {
  const today = [['12-25', '08:00'], ['12-26', '17:00']];
  const later = [[['01-05', '20:00'], ['01-06', '05:00']], [['01-08', '10:00'], ['01-08', '16:00']], [['01-12', '09:00'], ['01-12', '15:00']]];

  it('an end a year from now carries its year', () => {
    assert.deepEqual(nowOf([shut(['12-01', '08:00'], ['12-26', '17:00'], { end: '2027-12-31T16:00:00Z' })]), ['Dorpsstraat dicht', 'tot vr 31 dec 2027 17:00']);
  });

  it('counts "minstens" and promises no last day while more is to follow', () => {
    assert.equal(nowOf([works([today, ...later], {}, EDGE)])[1], 'tot za 26 dec 17:00, daarna nog minstens 3 keer dicht');
    assert.equal(nowOf([works([today, later[0]], {}, EDGE)])[1], 'tot za 26 dec 17:00, daarna in elk geval weer dicht di 5 jan 20:00–05:00');
    assert.equal(soon([works(nights('01-04', 20), {}, EDGE)]), 'vanaf ma 4 jan, elke nacht 21:00–05:00: Dorpsstraat');
  });

  it('a last closure until midnight ends on its own day', () => {
    assert.equal(nowOf([works([today, later[0], later[1], [['01-12', '08:00'], ['01-13', '00:00']]])])[1], 'tot za 26 dec 17:00, daarna nog 3 keer dicht t/m di 12 jan');
  });

  it('a long closure after a night runs on past the edge: "minstens t/m", no count', () => {
    const start = [['01-05', '20:30'], ['01-06', '04:00']];
    assert.equal(soon([works([start, [['01-11', '07:00'], ['01-25', '00:00']]], {}, EDGE)]), 'di 5 jan 20:30–04:00, en vanaf ma 11 jan, minstens t/m zo 24 jan: Dorpsstraat');
    assert.equal(soon([works([start, [['01-11', '07:00'], ['01-18', '17:00']]], {}, EDGE)]), 'di 5 jan 20:30–04:00, en nog minstens 1 keer, o.a. ma 11 – ma 18 jan: Dorpsstraat');
  });

  it('exactly 24 hours are two days, not "21:00–21:00"', () => {
    const items = [shut(['01-05', '21:00'], ['01-06', '21:00'])];
    assert.match(soon(items), /^di 5 jan 21:00 – wo 6 jan 21:00/);
  });

  it('what comes after it: the full closure is named when both start together', () => {
    const next = [['01-05', '08:00'], ['01-05', '17:00']];
    assert.equal(nowOf([shut(...today), shut(...next, { imp: 'rijbaan' }), shut(...next)])[1], 'tot za 26 dec 17:00, daarna weer dicht di 5 jan 08:00–17:00');
  });

  it('three meldingen that take over at midnight and at four are one closure', () => {
    const items = [shut(['12-28', '20:00'], ['12-29', '00:00']), shut(['12-29', '00:00'], ['12-29', '04:00']), shut(['12-29', '04:00'], ['12-29', '08:00'])];
    assert.equal(dayOf(items, '2026-12-28').timePhrase, 'ma 28 dec 20:00–08:00');
  });

  const cellsOf = (items) => JSON.stringify(stripModel.buildStripModel(items, 'auto', NOW, CASTRICUM));
  it('the strip: 24 hours from 21:00 begin at 21:00, and a closure until midnight is not of the next day', () => {
    assert.match(cellsOf([shut(['01-05', '21:00'], ['01-06', '21:00'])]), /vanaf 21:00/);
    assert.doesNotMatch(cellsOf([works([[['12-28', '08:00'], ['12-29', '00:00']], [['12-29', '10:00'], ['12-29', '12:00']]])]), /tot 00:00 en/);
  });

  it('after "nog niet bekend" nothing is promised about the other direction', () => {
    const items = [works([[['01-24', '06:00'], ['01-24', '10:00']]], {}, { tlTo: iso('01-24', '12:00') }), shut(['12-20', '08:00'], LONG_END, { imp: 'rijbaan' })];
    assert.doesNotMatch(dayOf(items, '2027-01-24').timePhrase, /niet bekend.*één richting/);
  });

  it('on the map a melding without its times never makes it "hele dag"', () => {
    const bare = (props) => melding(props, null);
    const items = [bare({ per: true, start: iso('12-20', '08:00'), end: iso('01-20', '17:00') }), bare({ start: iso('12-25', '08:00'), end: iso('12-26', '12:00') })];
    assert.equal(dayOf(items, '2026-12-26').timePhrase, 'niet de hele tijd; tijden in het detail');
    const oneWay = [bare({ per: true, start: iso('12-20', '08:00'), end: iso('12-26', '17:00') }), bare({ start: iso('12-20', '08:00'), imp: 'rijbaan' })];
    assert.equal(dayOf(oneWay, '2026-12-26').timePhrase, 'niet de hele tijd; tijden in het detail');
  });
});

describe('which way, and how many places (closed-places.ts, closed-ways.ts)', () => {
  const span = [['12-20', '08:00'], ['01-05', '05:00']];
  const molenlanden = { kind: 'gemeente', name: 'Molenlanden' };
  const at214 = (from, to, dir, lon, end = span[1], props = {}) => stretch('N214', from, to, span[0], end, { woonplaats: from, gemeente: 'Molenlanden', ...props }, { dir }, piece(lon, 51.8));

  it('shut one way now, both ways later: the direction of now', () => {
    const item = works([[['12-20', '08:00'], ['01-05', '05:00'], 'rijbaan'], [['01-05', '05:00'], ['01-10', '05:00']]], { road: 'N206', roadType: 'N', title: 'N206 · Leiden → Katwijk', woonplaats: 'Leiden' }, { from: 'Leiden', to: 'Katwijk', dir: 'a', gevolg: 'dicht in beide richtingen' });
    assert.equal(nowOf([item], road('N206'))[0], 'Dicht in één richting tussen Leiden en Katwijk, richting Katwijk');
  });

  const leiden = (from, to, a, b, props = {}, d = {}) => stretch('N206', from, to, a, b, { woonplaats: 'Leiden', gemeente: 'Leiden', ...props }, d);
  it('there and back with one that says both ways: until the first of them opens (sidesOf)', () => {
    const items = [leiden('Leiden', 'Katwijk', span[0], ['01-15', '17:00'], { imp: 'dicht' }, { dir: 'a', gevolg: 'dicht in beide richtingen' }), leiden('Katwijk', 'Leiden', span[0], ['01-20', '05:00'], {}, { dir: 'b' })];
    assert.deepEqual(nowOf(items, road('N206')), ['Dicht tussen Leiden en Katwijk, in beide richtingen', 'tot vr 15 jan 17:00, daarna dicht in één richting']);
  });

  it('two closures that each shut both ways are no pair of directions, whatever their code says', () => {
    const bothWays = (from, to, dir, lon, end) => { const x = at214(from, to, dir, lon, end, { imp: 'dicht' }); return { ...x, d: { ...x.d, gevolg: 'dicht in beide richtingen' } }; };
    const items = [bothWays('Wijngaarden', 'Goudriaan', 'a', 4.7, ['01-15', '17:00']), bothWays('Noordeloos', 'Arkel', 'b', 4.9, ['01-20', '05:00']), shut(span[0], ['01-08', '17:00'], named('Botersloot', 'Noordeloos'))];
    assert.ok(nowOf(items, molenlanden).includes('N214: op 2 plekken, een deel tot wo 20 jan 05:00'), nowOf(items, molenlanden).join(' | '));
  });

  it('the other direction takes over: a part of it stays shut', () => {
    const items = [leiden('Leiden', 'Katwijk', span[0], ['12-26', '17:00'], {}, { dir: 'a' }), leiden('Leiden', 'Katwijk', ['12-26', '08:00'], span[1], {}, { dir: 'b', chk: [{ c: 'paar-beide' }] })];
    assert.equal(nowOf(items, { kind: 'gemeente', name: 'Leiden' })[1], 'een deel tot di 5 jan 05:00');
  });

  it('with and without a code for the direction, the same way', () => {
    const a10 = (to, d) => stretch('A10', 'Watergraafsmeer', to, ...span, { woonplaats: 'Amsterdam', gemeente: 'Amsterdam', title: 'A10 · Amsterdam' }, d);
    assert.equal(nowOf([a10('Amstel', { dir: 'a' }), a10('De Nieuwe Meer', {})], road('A10'))[0], 'Dicht in één richting tussen Watergraafsmeer en Amstel, richting Amstel');
  });

  it('the line of a road keeps its number, and only its own closures', () => {
    const both = [leiden('Leiden', 'Katwijk', ...span, {}, { dir: 'a' }), leiden('Katwijk', 'Leiden', ...span, {}, { dir: 'b' }), shut(span[0], ['01-08', '05:00'])];
    assert.match(nowOf(both, { kind: 'gebied', name: '' }).join(' | '), /N206 Katwijk–Leiden: beide richtingen, tot di 5 jan 05:00/);
    const items = [at214('Wijngaarden', 'Goudriaan', 'a', 4.7, span[1], { imp: 'dicht' }), shut(span[0], ['01-04', '05:00'], { road: 'N214', roadType: 'N', title: 'N214 · Noordeloos', woonplaats: 'Noordeloos', gemeente: 'Molenlanden' }, {}, piece(4.9, 51.8)), shut(['01-06', '08:00'], ['01-08', '17:00'], named('Botersloot', 'Noordeloos'), {}, piece(4.9, 51.8))];
    assert.doesNotMatch(nowOf(items, molenlanden).join(' | '), /daarna weer dicht/);
  });

  it('places are counted once, also with a melding for each direction', () => {
    const n206 = (name, i) => shut(span[0], [`01-0${i + 2}`, '05:00'], { road: 'N206', roadType: 'N', title: `N206 · ${name}`, woonplaats: name, gemeente: name }, {}, piece(4.4 + i / 10, 52.2));
    const zilk = (from, to, end, dir) => stretch('N206', from, to, span[0], end, { woonplaats: 'De Zilk', gemeente: 'Noordwijk' }, { dir }, piece(4.9, 52.3));
    const a = ask([...['Leiden', 'Katwijk', 'Noordwijk', 'Voorhout'].map(n206), zilk('Hillegom', 'De Zilk', ['01-08', '05:00'], 'a'), zilk('De Zilk', 'Hillegom', ['01-09', '05:00'], 'b')], { kind: 'moment', at: NOW }, road('N206'));
    assert.deepEqual([a.headline, a.specifics.length, a.moreCount], ['Dicht op 5 plekken', 3, 2]);
  });

  it('two stretches that are shut in different directions carry none together', () => {
    const items = [at214('Wijngaarden', 'Goudriaan', 'a', 4.7), at214('Noordeloos', 'Arkel', 'b', 4.9), shut(span[0], ['01-08', '17:00'], { ...named('Botersloot', 'Noordeloos'), imp: 'rijbaan' })];
    assert.deepEqual(nowOf(items, molenlanden), ['2 wegen dicht in één richting', 'N214: op 2 plekken, tot di 5 jan 05:00', 'Botersloot, Noordeloos: tot vr 8 jan 17:00']);
  });

  it('two stretches towards the same town, on each side of it, are not "richting" that town', () => {
    const items = [at214('Wijngaarden', 'Goudriaan', 'a', 4.7), at214('Noordeloos', 'Goudriaan', 'b', 4.9), shut(span[0], ['01-08', '17:00'], named('Botersloot', 'Noordeloos'))];
    assert.ok(nowOf(items, molenlanden).includes('N214: op 2 plekken, in één richting, tot di 5 jan 05:00'), nowOf(items, molenlanden).join(' | '));
  });

  it('in an area without a name two places on one road count as two', () => {
    const dicht = { imp: 'dicht' };
    const items = [at214('Wijngaarden', 'Goudriaan', 'a', 4.7, span[1], dicht), at214('Noordeloos', 'Arkel', 'b', 4.9, ['01-07', '05:00'], dicht), shut(span[0], ['01-08', '17:00'], named('Botersloot', 'Noordeloos'))];
    assert.equal(nowOf(items, { kind: 'gebied', name: '' })[0], 'Dicht op 3 plekken');
  });

  const n99 = (a, b, lon) => stretch('N99', 'Assen', 'Oranjekanaal', a, b, { imp: 'dicht', woonplaats: 'Assen', gemeente: 'Assen' }, { gevolg: 'dicht in beide richtingen' }, piece(lon, 52.9));
  const again = [['01-06', '20:00'], ['01-07', '05:00']];
  it('the same stretch 600 m on shuts it again, eight kilometres on is another place', () => {
    assert.equal(nowOf([n99(...span, 6.5), n99(...again, 6.5125)], road('N99'))[1], 'tot di 5 jan 05:00, daarna weer dicht wo 6 jan 20:00–05:00');
    assert.equal(nowOf([n99(...span, 6.5), n99(...again, 6.7)], road('N99'))[1], 'tot di 5 jan 05:00');
    assert.equal(nowOf([n99(...span, 6.5), n99(...again, 6.7)], { kind: 'gemeente', name: 'Assen' })[1], 'tot di 5 jan 05:00');
  });
});

describe('the bridge: its own words, and how near is near (crossing-closure.ts)', () => {
  const MERWEDE = { slug: 'merwedebrug-bij-gorinchem', name: 'Merwedebrug bij Gorinchem', road: 'A27', lon: 4.94241, lat: 51.8273 };
  const profile = bridgeSelect.bridgeProfile(MERWEDE);
  const KM_LAT = 1 / 110.574;
  const KM_LON = 1 / (111.32 * Math.cos((51.8273 * Math.PI) / 180));
  /** A line through these points, in km east and north of the middle of the bridge. */
  const line = (...points) => ({ type: 'LineString', coordinates: points.map(([x, y]) => [MERWEDE.lon + x * KM_LON, MERWEDE.lat + y * KM_LAT]) });
  const onA27 = (title, geometry, end = ['01-02', '17:00']) => shut(['12-24', '20:00'], end, { road: 'A27', roadType: 'A', cat: 'werk', title, imp: 'hinder' }, {}, geometry);
  const past = line([0, 3], [0, -3]);
  const levelOf = (words, end) => crossingClosure.asOnCrossing(onA27(words, past, end), profile).f.properties.imp;
  const spotOf = (geometry, title = 'A27 · Werkendam') => crossingClosure.crossingSpot(onA27(title, geometry), profile);

  it('what a melding says of the bridge itself counts, a denial or another road does not', () => {
    assert.equal(levelOf("De Merwedebrug is voor auto's en fietsers dicht."), 'dicht');
    assert.equal(levelOf('De Merwedebrug is in beide richtingen dicht richting Breda en Utrecht.'), 'dicht');
    assert.equal(levelOf('De Merwedebrug is geen moment afgesloten.'), 'hinder');
    assert.equal(levelOf('De Merwedebrug blijft open en de A27 is dicht.'), 'hinder');
  });

  it('one night in ten days of works is no closure of ten days, a melding of one night is one', () => {
    assert.equal(levelOf('In de nacht is de Merwedebrug dicht.'), 'hinder');
    assert.equal(levelOf('Vannacht is de Merwedebrug dicht.', ['12-25', '06:00']), 'dicht');
  });

  it('its own words put it on the bridge, wherever its line begins', () => {
    assert.equal(spotOf(line([0, -0.3], [0, -4]), 'De Merwedebrug is dicht.'), 'op');
    assert.equal(spotOf(line([0, -0.3], [0, -4])), 'bij');
  });

  it('from 15 m of the middle, or 300 m on both sides beside it, is on it; a road that passes at 300 m is not', () => {
    assert.equal(spotOf(line([0, -0.015], [0, -4])), 'op');
    assert.equal(spotOf(line([0.09, 0.3], [0.09, -0.3])), 'op');
    assert.equal(spotOf(line([0.3, 2], [0.3, -2])), 'bij');
  });
});

describe('no name of a person on a page (safe-text.ts, way-name.ts)', () => {
  it('a summary with somebody in it is no summary', () => {
    for (const s of ['Rioolwerkzaamheden JANSEN', 'Rioolwerkzaamheden JAN SMIT', 'Rioolwerkzaamheden, bel piet', 'Rioolwerkzaamheden, aanspreekpunt piet', 'Rioolwerkzaamheden, uitvoerder piet']) assert.equal(safeText.safeSummary(s), null, s);
  });

  it('a street name with somebody in it is no street name, and a date is no phone number', () => {
    const nameOf = (title) => safeText.safeName(melding({ title, gemeente: 'Zeist', woonplaats: 'Zeist' }));
    assert.equal(nameOf('Dhr Jansen Dorpsstraat, Zeist'), '');
    assert.equal(safeText.withoutContact('Dorpsstraat 05-01-2027 12-01-2027, Zeist'), 'Dorpsstraat 05-01-2027 12-01-2027, Zeist');
  });

  it('a sentence is no name of a street', () => {
    const inZeist = (title) => melding({ title: `${title}, Zeist`, gemeente: 'Zeist', woonplaats: 'Zeist' });
    assert.equal(safeText.safeName(inZeist('Vernieuwen van de kabels en leidingen onder de stoep rond het hele plein')), '');
    assert.equal(wayName.itemPlaceName(inZeist('Oude weg langs de spoorlijn achter het station west')), null);
    assert.equal(wayName.itemPlaceName(inZeist('Verklaring Zijdvang')), null);
  });
});

describe('the list: folded rows, opened rows and their order', () => {
  const listOf = (items, opts = {}) => {
    const index = items.map((x) => entityFile.indexItemFromFeature(x.f, NOW));
    const { active, upcoming } = entity.splitForEntity(index, NOW);
    const listOpts = { mode: 'auto', at: NOW, details: new Map(items.map((x) => [x.f.properties.id, x.d])), disclosure: true, coming: !opts.window, here: 'Castricum', ...opts };
    const sections = opts.window ? [{ title: 'Dag', items: index }] : entitySections.entitySections({ subjectKind: 'gemeente', mode: 'auto', active, upcoming, now: NOW, listOpts });
    return text(entityList.renderSectionsHtml(sections, NOW, listOpts).html);
  };
  const kanaal = (end, lon) => shut(['12-20', '08:00'], end, named('Kanaaldijk'), {}, { type: 'Point', coordinates: [lon, 52] });

  it('parts of a street fold into one row only when they lie together and end together', () => {
    assert.match(listOf([kanaal(['01-08', '17:00'], 5.1), kanaal(['01-08', '17:00'], 5.1146)]), /2 delen van deze straat/);
    assert.doesNotMatch(listOf([kanaal(['01-08', '17:00'], 5.1), kanaal(['01-08', '17:00'], 5.144)]), /2 delen/);
    assert.doesNotMatch(listOf([kanaal(['01-08', '17:00'], 5.1), kanaal(['01-20', '17:00'], 5.1)]), /2 delen/);
  });

  it('the row of the parts speaks of the one that is shut longest, also ahead and on a picked day', () => {
    const part = (rows) => works(rows, { ...named('Kanaaldijk'), start: iso('01-05', '08:00'), end: iso('02-20', '17:00') });
    assert.match(listOf([part([[['01-05', '08:00'], ['01-06', '17:00']]]), part([[['01-05', '08:00'], ['01-20', '17:00']]])]), /di 5 jan 08:00 – wo 20 jan 17:00 · 2 delen/);
    const both = (rows) => works(rows, { ...named('Kanaaldijk'), start: iso('12-20', '08:00'), end: iso('02-20', '17:00') });
    const picked = [both([[['12-25', '08:00'], ['12-27', '17:00']], [['01-06', '08:00'], ['01-06', '10:00']]]), both([[['12-25', '08:00'], ['12-26', '17:00']], [['01-06', '08:00'], ['01-16', '17:00']]])];
    assert.match(listOf(picked, { window: time.dayWindow('2027-01-06') }), /vanaf wo 6 jan 08:00 · 2 delen/);
  });

  it('an opened row tells that there is more to come than it knows', () => {
    assert.match(listOf([works([[['01-05', '20:30'], ['01-06', '04:00']], [['01-11', '07:00'], ['01-25', '00:00']]], {}, EDGE)]), /en vanaf ma 11 jan, minstens t\/m zo 24 jan/);
    const five = [['01-04', '08:00', '16:00'], ['01-06', '09:00', '15:00'], ['01-08', '10:00', '15:00'], ['01-12', '10:00', '11:00'], ['01-14', '07:00', '19:00']].map(([day, a, b]) => [[day, a], [day, b]]);
    assert.match(listOf([works(five, {}, EDGE)]), /en nog minstens 2 keer \/ vanaf ma 25 jan nog niet bekend/);
    assert.match(listOf([works(nights('12-27', 28), {}, EDGE)]), /elke nacht 21:00–05:00 \/ vanaf ma 25 jan nog niet bekend/);
  });

  it('a measure without a known effect still shows its days', () => {
    const item = melding({ per: true, imp: 'onbekend', start: iso('12-20', '07:00'), end: iso('01-20', '17:00') }, { periods: [[iso('12-26', '08:00'), iso('12-26', '17:00')], [iso('01-05', '08:00'), iso('01-05', '17:00')]] });
    assert.match(listOf([item]), /Tijden za 26 dec 08:00–17:00 \/ di 5 jan 08:00–17:00/);
  });

  it('what is still to come stands in the order of the first closure, not of the works', () => {
    const items = [works([[['01-10', '08:00'], ['01-12', '17:00']]], { ...named('Kerkstraat'), start: iso('01-02', '07:00'), end: iso('01-20', '17:00') }), shut(['01-05', '08:00'], ['01-08', '17:00'], named('Molenweg')), shut(['12-20', '08:00'], ['01-08', '17:00'])];
    const list = listOf(items);
    assert.ok(list.indexOf('Molenweg') < list.indexOf('Kerkstraat'), list);
  });

  it('the line of a report on a numbered road does not take the name of a street beside it', () => {
    const hinder = (props, d) => shut(['12-20', '08:00'], ['01-08', '17:00'], { cat: 'werk', sub: 'roadworks', sev: 2, imp: 'hinder', ...props }, d);
    const items = [...Array.from({ length: 5 }, (_, i) => hinder(named(`Straat ${i}`))), hinder({ road: 'N206', roadType: 'N', title: 'N206 maaien van de berm, Castricum' }, { street: 'Kerkpad', desc: 'Werk aan Kerkpad' }), shut(['12-20', '08:00'], ['01-08', '17:00'], named('Kerkstraat'))];
    assert.match(listOf(items), /N206 maaien van de berm: doorrijden mogelijk/);
  });

  it('an accident has no detour to miss, and two without a place are not one street', () => {
    const accident = (clock) => melding({ cat: 'incident', sub: 'accident', start: iso('12-25', clock), end: null, ...named('Ongeval') }, {}, { type: 'Point', coordinates: [0, 0] });
    const list = listOf([accident('12:30'), accident('12:40')]);
    assert.doesNotMatch(list, /Omleiding niet opgegeven|2 delen/);
  });
});
