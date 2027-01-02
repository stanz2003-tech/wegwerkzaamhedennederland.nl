/**
 * What one closed street or stretch is called, and which way it is shut (data/closed-ways.ts), in
 * the lines of the answer card. Every case is a page of the reviewed version that named one direction
 * of a road that was shut both ways, gave the end or the return of the other direction, or put the
 * name of another town behind the number of the road.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agenda, answer } from './helpers/src.mjs';

const { answerFor } = answer;
const KM_LAT = 1 / 110.574;

let seq = 0;
/** `y`: kilometres north of a fixed point, to lay one stretch away from another. */
function melding({ title, imp = 'dicht', start, end, y = 0, veh, road, woonplaats, gemeente = 'Altena', ...d }) {
  seq += 1;
  const id = `x${seq}`;
  const geometry = { type: 'LineString', coordinates: [[5, 51.8 + y * KM_LAT], [5, 51.8 + (y + 0.5) * KM_LAT]] };
  const place = { gemeente, ...(woonplaats ? { woonplaats } : {}) };
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, start, ...(end ? { end } : {}), imp, src: 'Rijkswaterstaat', ...(veh ? { veh } : {}), ...(road ? { road } : {}), ...place } },
    d: { id, ...d },
  };
}
const nights = (...days) => days.map((day) => [`2027-01-${day}T19:00:00Z`, `2027-01-${String(Number(day) + 1).padStart(2, '0')}T05:00:00Z`]);
const ask = (items, subject, now, mode = 'auto') => {
  const { headline, timePhrase, specifics } = answerFor(items, mode, { kind: 'moment', at: now }, subject, now);
  return { headline, timePhrase, specifics };
};
const OTHER = (over) => melding({ title: 'Kerckelant, Werkendam', woonplaats: 'Werkendam', start: '2026-12-01T06:00:00Z', end: '2027-01-04T15:00:00Z', ...over });

describe('a road that is shut both ways, on the page of a place', () => {
  const NOW = Date.parse('2026-12-24T11:00:00Z');
  const ALTENA = { kind: 'gemeente', name: 'Altena' };
  const lorry = (from, to, dir) => melding({ title: `A27 · ${from} → ${to}`, road: 'A27', veh: ['lorry'], start: '2026-10-01T06:00:00Z', from, to, dir });

  // /gemeente/altena/ for lorries on 24 December 2026: "A27 Werkendam → Industriegebied Avelingen".
  it('names both ends, not the arrow of one direction', () => {
    const pair = [lorry('Werkendam', 'Avelingen', 'positive'), lorry('Avelingen', 'Werkendam', 'negative')];
    assert.ok(ask([...pair, OTHER()], ALTENA, NOW, 'vracht').specifics.includes('A27 Avelingen–Werkendam: beide richtingen, einde niet opgegeven'));
    const one = melding({ title: 'N263 · Rucphen → Zundert', road: 'N263', start: '2026-12-01T06:00:00Z', end: '2027-01-08T15:00:00Z', from: 'Rucphen', to: 'Zundert', gevolg: 'Weg dicht in beide richtingen' });
    assert.ok(ask([one, OTHER()], ALTENA, NOW).specifics.includes('N263 Rucphen–Zundert: beide richtingen, tot vr 8 jan 16:00'));
  });

  it('the agenda needs no more than the two ends', () => {
    const pair = [lorry('Werkendam', 'Avelingen', 'positive'), lorry('Avelingen', 'Werkendam', 'negative')];
    assert.equal(agenda.agendaRows(pair, 'vracht', ALTENA, NOW)[0].text, 'A27 Avelingen–Werkendam');
  });

  // /weg/n206/ for cyclists, 19 October 2026: one melding without a direction switched the comparison off.
  it('a melding without a direction does not hide that both sides are shut', () => {
    const at = (over) => melding({ title: 'N206 · Leiden', road: 'N206', woonplaats: 'Leiden', imp: 'rijbaan', start: '2026-12-01T06:00:00Z', end: '2027-01-08T15:00:00Z', ...over });
    const a = ask([at({ dir: 'negative' }), at({ dir: 'positive' }), at({})], { kind: 'road', name: 'N206' }, NOW);
    assert.equal(a.headline, 'Dicht ter hoogte van Leiden, in beide richtingen');
  });

  // /weg/n7/ on 6 and 7 October 2026: "De N7 is volledig afgesloten", each night for one direction.
  it('"volledig afgesloten" in a melding of one direction shuts that direction', () => {
    const night = (q) => melding({ title: 'N7 · Sneek-Oost → RING-West', road: 'N7', start: '2026-12-23T19:00:00Z', end: '2026-12-25T05:00:00Z', from: 'Sneek-Oost', to: 'RING-West', dir: 'negative', chk: [{ c: 'tekst-dicht', q }] });
    const headline = (q, over) => ask([{ ...night(q), d: { ...night(q).d, ...over } }], { kind: 'road', name: 'N7' }, NOW).headline;
    assert.equal(headline('De N7 is volledig afgesloten.'), 'Dicht tussen Sneek-Oost en RING-West, richting RING-West');
    assert.equal(headline('De N7 is in beide richtingen afgesloten.'), 'Dicht tussen Sneek-Oost en RING-West, in beide richtingen');
    assert.equal(headline('De N7 is volledig afgesloten.', { dir: undefined }), 'Dicht tussen Sneek-Oost en RING-West, in beide richtingen');
  });
});

describe('one direction is shut now, the other one later', () => {
  const NOW = Date.parse('2027-01-12T20:00:00Z');
  const N370 = { kind: 'road', name: 'N370' };
  const at = (over) => melding({ title: 'N370 · Groningen', road: 'N370', gemeente: 'Groningen', woonplaats: 'Groningen', imp: 'rijbaan', ...over });
  const now = at({ dir: 'positive', start: '2027-01-12T19:00:00Z', end: '2027-01-12T22:00:00Z' });
  const later = { start: '2027-01-18T08:00:00Z', end: '2027-01-18T14:00:00Z' };

  // /weg/n370/ on 12 January 2027: "tot di 12 jan 23:00, daarna weer dicht ma 18 jan 09:00–15:00".
  it('what follows is about the same direction', () => {
    assert.equal(ask([now, at({ dir: 'negative', ...later })], N370, NOW).timePhrase, 'tot di 12 jan 23:00');
    assert.equal(ask([now, at({ dir: 'positive', ...later })], N370, NOW).timePhrase, 'tot di 12 jan 23:00, daarna weer dicht ma 18 jan 09:00–15:00');
    const groningen = { kind: 'gemeente', name: 'Groningen' };
    assert.equal(ask([now, at({ dir: 'negative', ...later })], groningen, NOW).timePhrase, 'tot di 12 jan 23:00');
  });

  it('or about both: a melding without a direction, or the whole road', () => {
    assert.equal(ask([now, at(later)], N370, NOW).timePhrase, 'tot di 12 jan 23:00, daarna weer dicht ma 18 jan 09:00–15:00');
    const whole = 'tot di 12 jan 23:00, daarna weg dicht ma 18 jan 09:00–15:00';
    assert.equal(ask([now, at({ dir: 'negative', imp: 'dicht', ...later })], N370, NOW).timePhrase, whole);
    assert.equal(ask([now, at({ dir: 'negative', imp: 'dicht', gevolg: 'Weg dicht in beide richtingen', ...later })], N370, NOW).timePhrase, whole);
  });

  // /weg/n205/, January 2027: "tot di 31 okt 2028 16:00, daarna dicht in één richting" for two
  // meldingen that shut the road and name no direction; only their place on the map has one.
  it('"weg dicht" of which nobody named the direction stays shut for everyone', () => {
    const shut = (dir, end) => at({ dir, imp: 'dicht', start: '2027-01-12T19:00:00Z', end });
    const first = shut('positive', '2027-01-15T15:00:00Z');
    assert.equal(ask([first, shut('negative', '2027-01-22T15:00:00Z')], N370, NOW).timePhrase, 'een deel tot vr 22 jan 16:00');
  });

  // The A10 on 15 January 2027: the other side of the ring lies in the same town and has the same direction.
  it('two directions with different names stay apart, also when the record calls them the same', () => {
    const named = (to, over) => at({ dir: 'positive', from: 'Amstel', to, ...over });
    const a = ask([named('Rivierenbuurt', { start: '2027-01-12T19:00:00Z', end: '2027-01-12T22:00:00Z' }), named('Durgerdam', later)], N370, NOW);
    assert.equal(a.timePhrase, 'tot di 12 jan 23:00');
  });
});

describe('the name behind the number of a road', () => {
  const NOW = Date.parse('2026-12-24T11:00:00Z');
  const labelOf = (items, subject) => ask([...items, OTHER({ title: 'Eind, Losser', gemeente: 'Losser', woonplaats: 'Losser' })], subject, NOW).specifics.find((s) => /^[AN]\d/.test(s))?.split(':')[0];
  const N749 = (over) => melding({ title: 'N749 · Ommen', road: 'N749', gemeente: 'Wierden', woonplaats: 'Wierden', start: '2026-12-01T06:00:00Z', end: '2027-01-08T15:00:00Z', from: 'Ommen', ...over });

  // The junction of the location code: Ommen lies 19.6 km from the works in Wierden.
  it('is not the junction where the location code starts, but the town of the works', () => {
    assert.equal(labelOf([N749()], { kind: 'woonplaats', name: 'Wierden' }), 'N749');
    assert.equal(labelOf([N749()], { kind: 'gemeente', name: 'Wierden' }), 'N749');
    assert.equal(labelOf([N749({ woonplaats: 'Enter' })], { kind: 'gemeente', name: 'Wierden' }), 'N749 bij Enter');
  });

  it('a bridge, tunnel or street is where the works are', () => {
    const at = (name, from) => labelOf([N749({ title: `N749 · ${name}`, from })], { kind: 'gemeente', name: 'Wierden' });
    assert.equal(at('Regge-aquaduct', 'Regge-aquaduct'), 'N749 Regge-aquaduct');
    assert.equal(at('Leonard Springerlaan', 'Ommen'), 'N749 Leonard Springerlaan');
    assert.equal(at('Brug over de Schipbeek', 'Brug over de Schipbeek'), 'N749 Brug over de Schipbeek');
  });

  // Without the junctions two meldingen on the N210 in Bergambacht have one name.
  it('one line for each road beside the closures, that of its first melding', () => {
    const slow = (spd, over) => N749({ imp: 'hinder', ...over, chk: undefined, spd });
    const withSpeed = (m) => ({ ...m, f: { ...m.f, properties: { ...m.f.properties, spd: m.d.spd } } });
    const items = [slow(30), slow(50, { title: 'N749 · Rijssen', from: 'Rijssen' }), slow(50, { title: 'N350 · Rijssen', road: 'N350', from: 'Rijssen' })].map(withSpeed);
    const a = answerFor(items, 'auto', { kind: 'moment', at: NOW }, { kind: 'woonplaats', name: 'Wierden' }, NOW);
    assert.deepEqual([a.specifics, a.moreCount], [['N749: max 30 km/u', 'N350: max 50 km/u'], 0]);
  });
});

describe('two stretches of one road in a town', () => {
  const NOW = Date.parse('2027-01-04T19:01:00Z');
  const BEILEN = { kind: 'woonplaats', name: 'Beilen' };
  const at = (from, to, y, over) => melding({ title: `A28 · ${from} → ${to}`, road: 'A28', gemeente: 'Midden-Drenthe', woonplaats: 'Beilen', imp: 'rijbaan', from, to, dir: 'positive', y, ...over });
  const now = at('Assen', 'Oranjekanaal', 0, { start: '2027-01-04T19:00:00Z', end: '2027-01-05T05:00:00Z' });
  const night = { start: '2027-01-06T19:00:00Z', end: '2027-01-07T05:00:00Z' };

  // /plaats/beilen/: "A28 Assen → Oranjekanaal: tot di 5 jan 06:00, daarna weer dicht wo 6 jan", 8 km further on.
  it('the line of the one does not give the return of the other', () => {
    const line = (other) => ask([now, other, OTHER({ title: 'Eind, Beilen', gemeente: 'Midden-Drenthe', woonplaats: 'Beilen', end: '2027-01-08T15:00:00Z' })], BEILEN, NOW).specifics.find((s) => s.startsWith('A28'));
    assert.equal(line(at('De Mussels', 'Dwingeloo', 8, night)), 'A28 Assen → Oranjekanaal: tot di 5 jan 06:00');
    // The A76 at Geleen: one place under two names.
    assert.equal(line(at('Assen-Zuid', 'Oranjekanaal', 0.3, night)), 'A28 Assen → Oranjekanaal: tot di 5 jan 06:00, daarna weer dicht wo 6 jan 20:00–06:00');
  });

  // /gemeente/helmond/, 24 December 2026: "N270 Weert → Stipdonk: een deel tot zo 25 apr 23:59", the end of a stretch 1.6 km on.
  it('nor its end', () => {
    const long = at('Assen', 'Oranjekanaal', 0, { start: '2027-01-01T19:00:00Z', end: '2027-04-20T21:59:00Z' });
    const further = at('Centrum', 'Oost', 2, { start: '2027-01-10T19:00:00Z', end: '2027-04-25T21:59:00Z' });
    assert.deepEqual(ask([long, further], BEILEN, NOW), { headline: 'A28 dicht in één richting tussen Assen en Oranjekanaal, richting Oranjekanaal', timePhrase: 'tot di 20 apr 23:59', specifics: [] });
  });

  it('on the page of the road, where a town holds both', () => {
    const road = { kind: 'road', name: 'A28' };
    const point = (from, to, y, over) => { const m = at(from, to, y, over); return { ...m, f: { ...m.f, properties: { ...m.f.properties, title: 'A28 · Beilen' } } }; };
    const here = point('Assen', 'Zwolle', 0, { start: '2027-01-04T19:00:00Z', end: '2027-01-05T05:00:00Z' });
    assert.equal(ask([here, point('Hoogeveen', 'Zwolle', 8, night)], road, NOW).timePhrase, 'tot di 5 jan 06:00');
  });
});

describe('only the gemeente is known', () => {
  const NOW = Date.parse('2026-12-24T11:00:00Z');
  const ROAD = { kind: 'road', name: 'N310' };
  const at = (over) => melding({ title: 'N310 · Verminderd aantal rijstroken', road: 'N310', gemeente: 'Apeldoorn', start: '2026-12-01T06:00:00Z', end: '2027-01-08T15:00:00Z', gevolg: 'Weg dicht in beide richtingen', ...over });

  // /weg/n310/, 5 October 2026: "ter hoogte van Apeldoorn" for works near Uddel, 14 km from the town.
  it('says so, and does not name the town of that name', () => {
    assert.equal(ask([at()], ROAD, NOW).headline, 'Dicht in de gemeente Apeldoorn, in beide richtingen');
    assert.equal(ask([at({ woonplaats: 'Uddel' })], ROAD, NOW).headline, 'Dicht ter hoogte van Uddel, in beide richtingen');
    const two = ask([at(), at({ title: 'N310 · Elspeet', gemeente: 'Nunspeet', woonplaats: 'Elspeet', end: '2027-01-09T15:00:00Z' })], ROAD, NOW);
    assert.deepEqual([...two.specifics].sort(), ['Bij Elspeet: beide richtingen, tot za 9 jan 16:00', 'In de gemeente Apeldoorn: beide richtingen, tot vr 8 jan 16:00']);
    assert.match(agenda.agendaRows([at()], 'auto', ROAD, NOW)[0].text, /^in de gemeente Apeldoorn$/);
  });

  // The N61 at Terneuzen, 29 September 2026: of one melding the town is known, of the other the gemeente.
  it('a town and the gemeente of that name are one place, with one name', () => {
    const here = at({ gemeente: 'Terneuzen', woonplaats: 'Terneuzen', end: undefined });
    const near = at({ gemeente: 'Terneuzen', imp: 'rijbaan', gevolg: undefined, dir: 'positive', start: '2026-12-02T06:00:00Z' });
    assert.deepEqual(ask([here, near], ROAD, NOW), { headline: 'Dicht ter hoogte van Terneuzen, in beide richtingen', timePhrase: 'einde niet opgegeven', specifics: [] });
    const whole = { ...here, d: { id: here.d.id } };
    assert.deepEqual(ask([whole, near], ROAD, NOW), { headline: 'Dicht ter hoogte van Terneuzen', timePhrase: 'einde niet opgegeven', specifics: [] });
    const slow = (over) => at({ gemeente: 'Oudewater', imp: 'hinder', gevolg: undefined, delaySec: 300, ...over });
    assert.deepEqual(ask([slow({ woonplaats: 'Oudewater' }), slow({ start: '2026-12-02T06:00:00Z' })], ROAD, NOW).specifics, ['Bij Oudewater: 5 min vertraging']);
  });

  it('in an area, and for a road that nobody named', () => {
    const area = { kind: 'gebied' };
    const street = at({ title: 'Overige', road: undefined, end: '2027-01-09T15:00:00Z' });
    assert.deepEqual([...ask([at(), street], area, NOW).specifics].sort(), ['Een weg in de gemeente Apeldoorn: tot za 9 jan 16:00', 'N310 in de gemeente Apeldoorn: beide richtingen, tot vr 8 jan 16:00']);
  });
});
