/**
 * Two directions that are shut at different hours of a picked day (data/closed-places.ts). At one
 * moment two meldingen that apply shut the road together; in a window they need not. For Sunday 18
 * October 2026 the page of the Ketelbrug said "Ketelbrug dicht, in beide richtingen, hele dag": one
 * direction was shut all day, the other from 19:30.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { agenda, answer, bridgeSelect } from './helpers/src.mjs';

const { answerFor } = answer;
const { bridgeProfile, bridgeSubject, selectBridgeItems } = bridgeSelect;

const NOW = Date.parse('2026-10-12T05:30:00Z');
/** Sunday 18 October 2026, and its evening. */
const SUNDAY = { kind: 'window', from: Date.parse('2026-10-17T22:00:00Z'), to: Date.parse('2026-10-18T22:00:00Z') - 1 };
const EVENING = { ...SUNDAY, from: Date.parse('2026-10-18T16:00:00Z') };
const WEEKEND = ['2026-10-16T17:30:00Z', '2026-10-19T04:00:00Z'];
const FROM_1930 = ['2026-10-18T17:30:00Z', '2026-10-19T04:00:00Z'];
const MORNING = ['2026-10-18T03:00:00Z', '2026-10-18T08:00:00Z'];
const AFTERNOON = ['2026-10-18T10:00:00Z', '2026-10-18T14:00:00Z'];

const BRIDGE = { slug: 'ketelbrug', name: 'Ketelbrug', road: 'A6', lon: 5.65, lat: 52.6 };
const geometry = { type: 'LineString', coordinates: [[5.65, 52.62], [5.65, 52.58]] };

let seq = 0;
function melding(title, [start, end], { d = {}, ...props } = {}) {
  seq += 1;
  const id = `s${seq}`;
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, road: 'A6', roadType: 'A', start, end, imp: 'rijbaan', src: 'Rijkswaterstaat', ...props } },
    d: d === null ? null : { id, src: 'Rijkswaterstaat', ...d },
  };
}
const there = (span, over = {}) => melding('A6 · Lelystad-Noord → Emmeloord', span, { ...over, d: { dir: 'positive', from: 'Lelystad-Noord', to: 'Emmeloord', ...over.d } });
const back = (span, over = {}) => melding('A6 · Emmeloord → Lelystad-Noord', span, { ...over, d: { dir: 'negative', from: 'Emmeloord', to: 'Lelystad-Noord', ...over.d } });
/** Near a town, without the names of a stretch: one line for both directions. */
const near = (dir, span, over = {}) => melding('A6 · Swifterbant', span, { woonplaats: 'Swifterbant', gemeente: 'Dronten', ...over, d: { dir, ...over.d } });

/** The same melding, somewhere else. */
const movedTo = (x, coordinates) => ({ ...x, f: { ...x.f, geometry: { type: 'LineString', coordinates } } });

const said = ({ headline, timePhrase, specifics }) => [headline, timePhrase, ...specifics].filter(Boolean).join(' | ');
const road = { kind: 'road', name: 'A6' };
const town = { kind: 'woonplaats', name: 'Swifterbant' };
const ask = (items, subject, when = SUNDAY) => said(answerFor(items, 'auto', when, subject, NOW));

describe('one direction all day and the other from the evening on', () => {
  const PARTLY = 'zo 18 okt 19:30–06:00, verder in één richting dicht';

  it('on the page of the bridge', () => {
    const profile = bridgeProfile(BRIDGE);
    // Without the name of its end the reader cannot tell the directions apart: one line.
    const items = selectBridgeItems([there(WEEKEND), near('negative', FROM_1930)], profile);
    const onBridge = (when) => ask(items, bridgeSubject(profile), when);
    assert.equal(onBridge(SUNDAY), `Ketelbrug dicht, in beide richtingen | ${PARTLY}`);
    assert.equal(onBridge(EVENING), `Ketelbrug dicht, in beide richtingen | ${PARTLY}`);
    assert.equal(onBridge({ kind: 'moment', at: Date.parse('2026-10-18T18:00:00Z') }), 'Ketelbrug dicht, in beide richtingen | tot ma 19 okt 06:00');
  });

  it('on the page of a town, where a road has one line', () => {
    assert.equal(ask([there(WEEKEND), back(FROM_1930)], town), `A6 dicht tussen Lelystad-Noord en Emmeloord, in beide richtingen | ${PARTLY}`);
  });

  it('on the page of the road: each direction with its own hours, or both in one line', () => {
    assert.equal(ask([there(WEEKEND), back(FROM_1930)], road), 'Dicht tussen Lelystad-Noord en Emmeloord, in beide richtingen | Lelystad-Noord → Emmeloord: hele dag | Emmeloord → Lelystad-Noord: zo 18 okt 19:30–06:00');
    assert.equal(ask([near('positive', WEEKEND), near('negative', FROM_1930)], road), `Dicht ter hoogte van Swifterbant, in beide richtingen | ${PARTLY}`);
  });

  it('filed as "weg dicht" for each direction', () => {
    const dicht = { imp: 'dicht' };
    assert.equal(ask([near('positive', WEEKEND, dicht), near('negative', FROM_1930, dicht)], road), `Dicht ter hoogte van Swifterbant, in beide richtingen | ${PARTLY}`);
  });

  it('beside another place: in its own line', () => {
    const other = melding('A6 · Almere', WEEKEND, { woonplaats: 'Almere', gemeente: 'Almere', d: { dir: 'positive' } });
    assert.equal(ask([near('positive', WEEKEND), near('negative', FROM_1930), other], road), `Dicht op 2 plekken | Bij Almere: in één richting, hele dag | Bij Swifterbant: beide richtingen, ${PARTLY}`);
  });
});

describe('each direction at its own hours, never together', () => {
  // /weg/n281/, Friday 25 September 2026: until 07:00 one way, from 19:00 the other.
  it('"telkens in één richting", with all the hours', () => {
    const hours = 'zo 18 okt 05:00–10:00, zo 18 okt 12:00–16:00';
    const items = [near('positive', MORNING), near('negative', AFTERNOON)];
    assert.equal(ask(items, road), `Dicht ter hoogte van Swifterbant, telkens in één richting | ${hours}`);
    assert.equal(ask(items, town), `A6 dicht, telkens in één richting | ${hours}`);
    assert.equal(answerFor(items, 'auto', SUNDAY, road, NOW).subline, '', 'no advice for one direction only');
    const stretch = [there(MORNING), back(AFTERNOON)];
    assert.equal(ask(stretch, town), `A6 dicht tussen Lelystad-Noord en Emmeloord, telkens in één richting | ${hours}`);
    assert.equal(ask(stretch, road), 'Dicht tussen Lelystad-Noord en Emmeloord, telkens in één richting | Lelystad-Noord → Emmeloord: zo 18 okt 05:00–10:00 | Emmeloord → Lelystad-Noord: zo 18 okt 12:00–16:00');
  });

  it('beside another place: in its own line', () => {
    const other = movedTo(melding('A6 · Almere', WEEKEND, { woonplaats: 'Almere', gemeente: 'Almere', d: { dir: 'positive' } }), [[5.22, 52.39], [5.2, 52.36]]);
    const a = ask([near('positive', MORNING), near('negative', AFTERNOON), other], road);
    assert.equal(a, 'Dicht in één richting op 2 plekken | Bij Almere: hele dag | Bij Swifterbant: telkens in één richting, zo 18 okt 05:00–10:00, zo 18 okt 12:00–16:00');
  });

  it('what costs time there is still news: one side is open', () => {
    const slow = near('negative', WEEKEND, { cat: 'werk', sub: 'roadworks', imp: 'hinder', spd: 70 });
    assert.match(ask([near('positive', MORNING), near('negative', AFTERNOON), slow], road), /\| Bij Swifterbant: max 70 km\/u$/);
    assert.doesNotMatch(ask([near('positive', MORNING), near('negative', MORNING), slow], road), /km\/u/, 'nobody gets through: no speed limit');
  });
});

describe('without hours', () => {
  it('the map has none: the directions are taken together, and the time stays open', () => {
    const items = [there(WEEKEND, { per: true, d: null }), back(FROM_1930, { per: true, d: null })].map((x) => ({ ...x, d: null }));
    assert.equal(ask(items, { kind: 'road', name: 'A6' }), 'Dicht tussen Lelystad-Noord en Emmeloord, in beide richtingen | niet de hele tijd; tijden in het detail');
  });
});

describe('what comes back after both directions were shut', () => {
  const NIGHT = ['2026-10-13T17:00:00Z', '2026-10-14T05:00:00Z'];
  const NEXT = ['2026-10-14T17:00:00Z', '2026-10-15T05:00:00Z'];
  const evening = { kind: 'moment', at: Date.parse('2026-10-13T19:00:00Z') };
  const nights = (dir) => near(dir, [NIGHT[0], NEXT[1]], { per: true, d: { periods: [NIGHT, NEXT] } });

  // The N281 in Heerlen, 24 September 2026: "daarna weer dicht vr 25 sep 19:00–07:00" under "in beide
  // richtingen", for a night in which one of them is shut.
  it('one of them: that, in any order of the meldingen', () => {
    const ONE_BACK = 'Dicht ter hoogte van Swifterbant, in beide richtingen | tot wo 14 okt 07:00, daarna dicht in één richting wo 14 okt 19:00–07:00';
    assert.equal(ask([nights('negative'), near('positive', NIGHT)], road, evening), ONE_BACK);
    assert.equal(ask([near('positive', NIGHT), nights('negative')], road, evening), ONE_BACK);
    const filed = { imp: 'dicht' };
    const closed = [near('positive', NIGHT, filed), near('negative', [NIGHT[0], NEXT[1]], { ...filed, per: true, d: { periods: [NIGHT, NEXT] } })];
    assert.equal(ask(closed, road, evening), ONE_BACK, 'filed as "weg dicht" for each carriageway');
  });

  // One direction is shut two nights, the other until Wednesday noon: on Thursday nobody is stopped both ways.
  it('open one way in between: shut completely again only when both are', () => {
    const noon = ['2026-10-13T17:00:00Z', '2026-10-14T10:00:00Z'];
    assert.equal(ask([nights('negative'), near('positive', noon)], road, evening), 'Dicht ter hoogte van Swifterbant, in beide richtingen | tot wo 14 okt 07:00, daarna dicht in één richting');
  });

  it('both: as before', () => {
    assert.equal(ask([nights('negative'), nights('positive')], road, evening), 'Dicht ter hoogte van Swifterbant, in beide richtingen | tot wo 14 okt 07:00, daarna weer dicht wo 14 okt 19:00–07:00');
  });
});

describe('the other direction, the night after', () => {
  const TONIGHT = ['2026-10-13T18:00:00Z', '2026-10-14T04:00:00Z'];
  const TOMORROW = ['2026-10-14T19:00:00Z', '2026-10-15T03:00:00Z'];
  const evening = { kind: 'moment', at: Date.parse('2026-10-13T20:30:00Z') };

  // /plaats/horst/, 5 October 2026: "A73 Venray → Horst: tot di 6 okt 06:00, daarna weg dicht di 6 okt 21:00–05:00",
  // for a night in which only the way back was shut. Rijkswaterstaat files that as "weg dicht" too.
  it('is not what comes back for this one', () => {
    for (const imp of ['rijbaan', 'dicht']) {
      const items = [there(TONIGHT, { imp }), back(TOMORROW, { imp })];
      for (const subject of [town, road]) assert.equal(answerFor(items, 'auto', evening, subject, NOW).timePhrase, 'tot wo 14 okt 06:00', `${imp}, ${subject.kind}`);
      const other = melding('Dorpsstraat, Swifterbant', ['2026-10-13T18:00:00Z', '2026-10-16T04:00:00Z'], { road: undefined, roadType: 'lokaal', imp: 'dicht', woonplaats: 'Swifterbant' });
      const { specifics } = answerFor([...items, other], 'auto', evening, town, NOW);
      assert.ok(specifics.includes('A6 Lelystad-Noord → Emmeloord: tot wo 14 okt 06:00'), specifics.join(' | '));
    }
  });

  // Gemeente Beesel, 29 September 2026: "A73: op 2 plekken, in één richting, tot wo 30 sep 05:00", silent about the
  // night in October in which the way back is shut. Nobody can tell which of the two that line is about.
  it('stays a warning on a line that does not say which direction it is about', () => {
    const swifterbant = there(TONIGHT, { imp: 'dicht', title: 'A6 · Lelystad-Noord → Swifterbant', d: { to: 'Swifterbant' } });
    const further = movedTo(there(TONIGHT, { imp: 'dicht', title: 'A6 · Swifterbant → Emmeloord', d: { from: 'Swifterbant' } }), [[5.7, 52.72], [5.7, 52.68]]);
    const street = melding('Dorpsstraat, Swifterbant', ['2026-10-13T18:00:00Z', '2026-10-16T04:00:00Z'], { road: undefined, roadType: 'lokaal', imp: 'dicht', woonplaats: 'Swifterbant' });
    const { specifics } = answerFor([swifterbant, further, back(TOMORROW, { imp: 'dicht' }), street], 'auto', evening, town, NOW);
    assert.ok(specifics.includes('A6: op 2 plekken, in één richting, tot wo 14 okt 06:00, daarna weer dicht wo 14 okt 21:00–05:00'), specifics.join(' | '));
    assert.match(ask([near('positive', TONIGHT), near('negative', TOMORROW, { imp: 'dicht' })], road, evening), /tot wo 14 okt 06:00, daarna weer dicht wo 14 okt 21:00–05:00/);
  });

  it('a melding that names no direction does come back: nobody says the other side is open', () => {
    const whole = melding('A6 · Lelystad-Noord', TOMORROW, { imp: 'dicht', d: { from: 'Lelystad-Noord', to: 'Emmeloord', gevolg: 'Weg dicht in beide richtingen' } });
    for (const imp of ['rijbaan', 'dicht']) assert.match(ask([there(TONIGHT, { imp }), whole], town, evening), /, daarna weg dicht wo 14 okt 21:00–05:00/, imp);
  });

  // "Labbegat → Empel: tot ma 28 sep 05:00, daarna dicht in één richting vr 2 okt 21:00 – ma 5 okt 05:00" (the A59, 2026):
  // one carriageway both times, filed as "weg dicht" and then as "rijbaan dicht".
  it('the same direction comes back as "weer dicht", however the two are filed', () => {
    for (const [now, next] of [['dicht', 'rijbaan'], ['rijbaan', 'dicht'], ['dicht', 'dicht'], ['rijbaan', 'rijbaan']]) {
      const items = [there(TONIGHT, { imp: now }), there(TOMORROW, { imp: next })];
      for (const subject of [town, road]) {
        assert.equal(answerFor(items, 'auto', evening, subject, NOW).timePhrase, 'tot wo 14 okt 06:00, daarna weer dicht wo 14 okt 21:00–05:00', `${now}, then ${next}, ${subject.kind}`);
      }
    }
    const longer = there([TONIGHT[0], TOMORROW[1]], { imp: 'rijbaan' });
    assert.equal(answerFor([there(TONIGHT, { imp: 'dicht' }), longer], 'auto', evening, road, NOW).timePhrase, 'een deel tot do 15 okt 05:00', 'nor does it open in between');
  });
});

describe('two places that are each shut one way', () => {
  const north = there(WEEKEND, { title: 'A6 · Lelystad-Noord → Swifterbant', d: { to: 'Swifterbant' } });
  const south = back(WEEKEND, { title: 'A6 · Swifterbant → Lelystad', d: { from: 'Swifterbant', to: 'Lelystad' } });

  // The A73, 23 September 2026: "Dicht in één richting op 2 plekken" over "Het Vonderen → Roermond-Oost"
  // and "Roermond-Oost → Linne", which lie beside each other: nobody gets past Roermond.
  it('not "in één richting" when they are the two directions of one spot', () => {
    assert.equal(ask([north, south], road), 'Dicht op 2 plekken | hele dag | Lelystad-Noord → Swifterbant | Swifterbant → Lelystad');
    assert.equal(ask([north, near('negative', WEEKEND)], road), 'Dicht op 2 plekken | hele dag | Lelystad-Noord → Swifterbant | Bij Swifterbant: in één richting');
  });

  it('kilometres apart, or the same way: as before', () => {
    assert.match(ask([north, movedTo(south, [[5.65, 52.9], [5.65, 52.86]])], road), /^Dicht in één richting op 2 plekken/);
    assert.match(ask([north, near('positive', WEEKEND)], road), /^Dicht in één richting op 2 plekken/);
  });
});

/**
 * The mark of the pipeline (pipeline/src/both-ways-mark.js). On /gemeente/gorinchem/ the weekend of 15 January
 * 2027 read "A27 op 3 plekken in één richting": the melding for the other direction is filed under Altena.
 */
describe('the other direction is shut by a melding that this page does not have', () => {
  const TUESDAY = Date.parse('2027-01-12T08:00:00Z');
  const SATURDAY = { kind: 'moment', at: Date.parse('2027-01-16T11:00:00Z') };
  const CLOSED = ['2027-01-15T20:00:00Z', '2027-01-18T04:00:00Z'];
  const gorinchem = { kind: 'gemeente', name: 'Gorinchem' };
  const a27 = (from, to, over = {}) => melding(`A27 · ${from} → ${to}`, CLOSED, { road: 'A27', gemeente: 'Gorinchem', both: 'samen', ...over, d: { dir: 'negative', from, to, ...over.d } });
  const three = (over) => [a27('Gorinchem', 'Werkendam', over), a27('Noordeloos', 'Gorinchem', over), a27('Avelingen', 'Nieuwendijk', over)];
  const rows = (items, subject = gorinchem) => agenda.agendaRows(items, 'auto', subject, TUESDAY, TUESDAY + 30 * 86_400_000).map((r) => r.text).join(' | ');
  const card = (items, subject = gorinchem) => said(answerFor(items, 'auto', SATURDAY, subject, TUESDAY));

  it('the agenda and the card leave "in één richting" out', () => {
    assert.match(rows(three({ both: undefined })), /A27 op 3 plekken in één richting/, 'without the mark: as it was');
    assert.match(rows(three()), /A27 op 3 plekken \(vr 15 jan 21:00 – ma 18 jan 05:00\)/);
    assert.doesNotMatch(rows(three()), /één richting/);
    assert.match(card(three({ both: undefined })), /^A27 dicht in één richting op 3 plekken/);
    assert.match(card(three()), /^A27 dicht op 3 plekken/);
    assert.doesNotMatch(card(three()), /één richting/);
  });

  it('one of them is enough', () => {
    const [first, ...others] = three({ both: undefined });
    const marked = { ...first, f: { ...first.f, properties: { ...first.f.properties, both: 'samen' } } };
    assert.doesNotMatch(rows([marked, ...others]), /één richting/);
    assert.doesNotMatch(card([marked, ...others]), /één richting/);
  });

  it('nor "telkens in één richting" for two that are shut in turn', () => {
    const night = (day) => [`2027-01-${day}T20:00:00Z`, `2027-01-${day + 1}T04:00:00Z`];
    const n18 = (from, to, dir, day, over = {}) => melding(`N18 · ${from} → ${to}`, night(day), { road: 'N18', roadType: 'N', gemeente: 'Oost Gelre', ...over, d: { dir, from, to } });
    const pair = (over) => [n18('Groenlo', 'Lichtenvoorde', 'negative', 16, over), n18('Lichtenvoorde', 'Groenlo', 'positive', 17)];
    const oostGelre = { kind: 'gemeente', name: 'Oost Gelre' };
    const LATER = { ...SUNDAY, from: Date.parse('2027-01-15T23:00:00Z'), to: Date.parse('2027-01-18T23:00:00Z') - 1 };
    assert.match(rows(pair(), oostGelre), /N18 Groenlo–Lichtenvoorde telkens in één richting/);
    assert.match(rows(pair({ both: 'samen' }), oostGelre), /N18 Groenlo–Lichtenvoorde/);
    assert.doesNotMatch(rows(pair({ both: 'samen' }), oostGelre), /richting/);
    const inWindow = (items) => said(answerFor(items, 'auto', LATER, oostGelre, TUESDAY));
    assert.match(inWindow(pair()), /telkens in één richting/);
    assert.doesNotMatch(inWindow(pair({ both: 'samen' })), /richtingen|telkens/);
  });

  it('but it stays where the same line says when nobody gets through', () => {
    // The A6 at Emmeloord from 25 September 2026: one way from half past seven, the other from ten.
    const a6 = (dir, day, hour, over) => {
      const [from, to] = dir === 'positive' ? ['Emmeloord-West', 'Lemmer'] : ['Lemmer', 'Emmeloord-West'];
      return melding(`A6 · ${from} → ${to}`, [`2027-01-${day}T${hour}:30:00Z`, `2027-01-${day + 1}T04:00:00Z`], { road: 'A6', gemeente: 'Noordoostpolder', ...over, d: { dir, from, to } });
    };
    const nights = (over) => [a6('positive', 20, 18, over), a6('negative', 20, 21, over), a6('negative', 21, 18, over), a6('positive', 21, 21, over)];
    const noordoostpolder = { kind: 'gemeente', name: 'Noordoostpolder' };
    assert.match(rows(nights(), noordoostpolder), /A6 Emmeloord-West–Lemmer telkens in één richting, helemaal dicht wo 20 jan 22:30–05:00, en nog 1 keer/);
    assert.equal(rows(nights({ both: 'samen' }), noordoostpolder), rows(nights(), noordoostpolder));
  });

  it('on the page of a bridge it stays: every closure there is at hand', () => {
    const profile = bridgeProfile(BRIDGE);
    const items = selectBridgeItems([near('negative', CLOSED, { both: 'samen' })], profile);
    assert.match(said(answerFor(items, 'auto', SATURDAY, bridgeSubject(profile), TUESDAY)), /^Ketelbrug dicht in één richting/);
  });
});

/** The N207 is shut both ways until June 2027, by one melding. The map has no detail, and took the arrow in its title for the direction. */
describe('without the detail (the map) the feature says that a melding shuts both ways', () => {
  const SPAN = ['2026-10-21T14:00:00Z', '2027-06-04T14:00:00Z'];
  const NU = { kind: 'moment', at: Date.parse('2027-01-02T08:00:00Z') };
  const n207 = (over) => melding('N207 · Alphen a/d Rijn-Oost (N11) → Boskoop', SPAN, { road: 'N207', roadType: 'N', gemeente: 'Alphen aan den Rijn', woonplaats: 'Boskoop', imp: 'dicht', d: null, ...over });
  const on = (subject, over) => said(answerFor([n207(over)], 'auto', NU, subject, NU.at));

  it('on the card of the road and of the town', () => {
    assert.equal(on({ kind: 'road', name: 'N207' }, { both: 'melding' }), 'Dicht tussen Alphen a/d Rijn-Oost (N11) en Boskoop, in beide richtingen | tot vr 4 jun 16:00');
    assert.equal(on({ kind: 'woonplaats', name: 'Boskoop' }, { both: 'melding' }), 'N207 dicht tussen Alphen a/d Rijn-Oost (N11) en Boskoop, in beide richtingen | tot vr 4 jun 16:00');
  });

  it('without the mark the direction of the title stays', () => {
    assert.equal(on({ kind: 'road', name: 'N207' }, {}), 'Dicht tussen Alphen a/d Rijn-Oost (N11) en Boskoop, richting Boskoop | tot vr 4 jun 16:00');
  });
});
