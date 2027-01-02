/**
 * The row "Binnenkort" (data/agenda-coming.ts): what shuts after the days above it. Until 25 December
 * 2026 a melding that stood in a row above never came back, so "geen andere afsluiting gemeld" stood
 * under a street that shuts every Friday (Castricum), and under the s113 in Amsterdam, shut one way
 * then and completely from 4 January.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agenda } from './helpers/src.mjs';

const { agendaRows } = agenda;
const KM_LAT = 1 / 110.574;
const LONG = '2026-12-01T06:00:00Z';
/** Friday 25 December 2026, 14:00. */
const FRI = Date.parse('2026-12-25T13:00:00Z');
const gemeente = { kind: 'gemeente', name: 'Gorinchem' };

let seq = 0;
function melding(title, start, end, { y = 0, periods, d = {}, ...props } = {}) {
  seq += 1;
  const id = `c${seq}`;
  const geometry = { type: 'LineString', coordinates: [[5, 51.8 + y * KM_LAT], [5, 51.8 + (y + 0.3) * KM_LAT]] };
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start, ...(end ? { end } : {}), imp: 'dicht', src: 'Gorinchem', ...(periods ? { per: true } : {}), ...props } },
    d: { id, src: 'Gorinchem', ...(periods ? { periods } : {}), ...d },
  };
}
const street = (name, start, end, over) => melding(`${name}, Gorinchem`, start, end, over);
const near = (road, town, start, end, over = {}) => melding(`${road} · ${town}`, start, end, { road, roadType: road[0], woonplaats: town, gemeente: town, ...over });
const onRoad = (road, from, to, start, end, over = {}) => melding(`${road} · ${from} → ${to}`, start, end, { road, roadType: road[0], imp: 'rijbaan', woonplaats: undefined, ...over, d: { from, to, ...over.d } });
const last = (items, subject = gemeente, now = FRI) => agendaRows(items, 'auto', subject, now).at(-1);
const soon = (items, subject, now) => last(items, subject, now).text;
const days = (month, list, from, to) => list.map((day) => [`${month}-${String(day).padStart(2, '0')}T${from}Z`, `${month}-${String(day).padStart(2, '0')}T${to}Z`]);

describe('a street from the rows above that shuts again', () => {
  const fridays = street('Dorpsstraat', '2026-12-25T05:00:00Z', '2027-01-22T17:00:00Z', { periods: [...days('2026-12', [25], '05:00:00', '17:00:00'), ...days('2027-01', [1, 8, 15, 22], '05:00:00', '17:00:00')] });

  it('is named, with when', () => {
    assert.deepEqual(agendaRows([fridays], 'auto', gemeente, FRI).map((r) => r.text), ['Dorpsstraat (06:00–18:00)', 'geen afsluiting gemeld', 'vr 1 – vr 22 jan, vr 06:00–18:00: Dorpsstraat']);
  });

  it('does not push a new closure out of the row', () => {
    const items = [fridays, street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')];
    assert.equal(soon(items), 'ma 4 jan 07:00 – vr 8 jan 16:00: Zwolseweg');
  });

  // Zundert, 25 December 2026: the N263 was shut that day and again from 4 and 11 January, for weeks.
  // "Ma 4 jan 07:00 – vr 8 jan 16:00: Zwolseweg" did not name it, and did not count it either.
  it('is as new as another street when it shuts for days', () => {
    const weeks = [['2026-12-21T06:00:00Z', '2026-12-25T15:00:00Z'], ['2027-01-11T06:00:00Z', '2027-03-19T16:00:00Z']];
    const n263 = street('Wernhoutseweg', weeks[0][0], weeks[1][1], { periods: weeks });
    assert.equal(soon([n263, street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')]), 'ma 4 jan 07:00 – vr 8 jan 16:00: Zwolseweg, daarna nog 1 weg');
    assert.equal(soon([n263, street('Zwolseweg', '2027-01-18T06:00:00Z', '2027-01-22T15:00:00Z')]), 'ma 11 jan 07:00 – vr 19 mrt 17:00: Wernhoutseweg, daarna nog 1 weg');
  });

  // Landgraaf, 28 December 2026: "Vandaag t/m zondag: Heistraat" and under it "Binnenkort: vr 1 jan 07:00 – …: Heistraat".
  it('on a day between those of one row: that row already says it', () => {
    const monday = Date.parse('2026-12-28T08:00:00Z');
    const items = [street('Heistraat', LONG, '2026-12-31T15:00:00Z'), street('Heistraat', '2027-01-01T06:00:00Z', '2027-01-29T15:00:00Z')];
    assert.deepEqual(agendaRows(items, 'auto', gemeente, monday).map((r) => `${r.label}: ${r.text}`), ['Vandaag t/m zondag: Heistraat', 'Binnenkort: geen andere afsluiting gemeld t/m di 26 jan']);
  });

  // Barneveld, 25 September 2026: one melding handed the Plantagelaan over to the next. By its days that
  // is nothing new, and "geen andere afsluiting gemeld" is not true either: on the N289 that stood over
  // one that shuts it 10.7 km further on, for weeks (2 January 2027). So the row is left out.
  it('a melding that takes over after them: nothing new, and no word that there is none', () => {
    const items = [street('Plantagelaan', LONG, '2027-01-04T05:59:00Z'), street('Plantagelaan', '2027-01-04T06:00:00Z', '2027-01-29T15:00:00Z')];
    assert.deepEqual(agendaRows(items, 'auto', gemeente, FRI).map((r) => `${r.label}: ${r.text}`), ['Vandaag t/m zondag: Plantagelaan']);
  });

  // Found on 2 January 2027: only the first time that it came back was looked at.
  // The N62 on 4 January 2027: "wo 6 jan 20:30–04:00: Tolplein Westerscheldetunnel → Terneuzen, helemaal
  // dicht wo 27 jan 00:30–04:30, daarna nog 2 plekken" stood over the four months from 11 January.
  it('and then stands in the row by that day, not by the hours of the works that are known already', () => {
    const nights = street('Dorpsstraat', '2026-12-25T05:00:00Z', '2027-01-01T17:00:00Z', { periods: [...days('2026-12', [25], '05:00:00', '17:00:00'), ...days('2027-01', [1], '05:00:00', '17:00:00')] });
    const other = street('Dorpsstraat', '2027-01-20T06:00:00Z', '2027-01-20T15:00:00Z');
    const weeks = street('Zwolseweg', '2027-01-11T06:00:00Z', '2027-03-11T15:00:00Z');
    assert.equal(soon([nights, other, weeks]), 'ma 11 jan 07:00 – do 11 mrt 16:00: Zwolseweg, daarna nog 1 weg');
    assert.equal(soon([nights, other]), 'vr 1 jan 06:00–18:00, en nog 1 keer: Dorpsstraat', 'alone: all that it does');
  });

  it('is new when another melding shuts it some hours later on', () => {
    const twice = street('Dorpsstraat', '2026-12-25T05:00:00Z', '2027-01-01T17:00:00Z', { periods: [...days('2026-12', [25], '05:00:00', '17:00:00'), ...days('2027-01', [1], '05:00:00', '17:00:00')] });
    const zwols = street('Zwolseweg', '2027-01-11T06:00:00Z', '2027-01-11T15:00:00Z');
    assert.equal(soon([twice, zwols]), 'ma 11 jan 07:00–16:00: Zwolseweg', 'the same work comes back: no news');
    assert.equal(soon([twice, street('Dorpsstraat', '2027-01-04T06:00:00Z', '2027-01-04T15:00:00Z'), zwols]), 'vr 1 jan 06:00–18:00, en nog 1 keer: Dorpsstraat, daarna nog 1 weg');
  });
});

describe('a road that is shut one way now and completely later', () => {
  const s113 = { kind: 'road', name: 's113' };
  const oneWay = near('s113', 'Amsterdam', LONG, '2027-12-31T15:00:00Z', { imp: 'rijbaan', d: { dir: 'positive' } });

  it('says from when nobody gets through, with those dates', () => {
    const row = last([oneWay, near('s113', 'Amsterdam', '2027-01-04T06:00:00Z', '2027-04-30T20:59:00Z', { d: { gevolg: 'Weg dicht in beide richtingen' } })], s113);
    assert.equal(row.text, 'ma 4 jan 07:00 – vr 30 apr 22:59: bij Amsterdam helemaal dicht');
    assert.equal(row.level, 'dicht');
  });

  it('nothing changes: no other closure, in the colour of the one that goes on', () => {
    const row = last([oneWay], s113);
    assert.match(row.text, /^geen andere afsluiting gemeld t\/m za 23 jan$/);
    assert.equal(row.level, 'rijbaan', 'green under a road that stays shut');
    assert.equal(last([street('Eind', LONG, '2026-12-25T15:00:00Z')]).level, 'geen', 'over today');
  });
});

describe('which way, on the dates that are named', () => {
  const A8 = { kind: 'road', name: 'A8' };
  const [W1, W2] = [['2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z'], ['2027-01-22T21:00:00Z', '2027-01-25T04:00:00Z']];
  const there = (span, over) => onRoad('A8', 'Zaandam', 'Assendelft', ...span, { ...over, d: { dir: 'positive' } });
  const back = (span, over) => onRoad('A8', 'Assendelft', 'Zaandam', ...span, { ...over, d: { dir: 'negative' } });

  // /weg/a8/: "Assendelft–Zaandam (vr 15 jan 22:00 – ma 18 jan 05:00, en nog 1 keer)".
  it('one direction each weekend', () => {
    assert.equal(soon([there(W1), back(W2)], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00, en nog 1 keer: Assendelft–Zaandam telkens in één richting');
    assert.equal(soon([there(W1), there(W2)], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00, en nog 1 keer: Zaandam → Assendelft');
    assert.equal(soon([there(W1), back(W1)], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00: Assendelft–Zaandam');
  });

  // /weg/a67/ (23 September 2026): "in beide richtingen" for a night in each direction, both filed as "weg dicht".
  it('one direction each night, filed as "weg dicht"', () => {
    const [N1, N2] = [['2027-01-11T20:00:00Z', '2027-01-12T04:00:00Z'], ['2027-01-12T20:00:00Z', '2027-01-13T04:00:00Z']];
    const row = last([there(N1, { imp: 'dicht' }), back(N2, { imp: 'dicht' })], A8);
    assert.equal(row.text, 'ma 11 jan 21:00–05:00, en nog 1 keer: Assendelft–Zaandam telkens in één richting');
    assert.equal(row.level, 'dicht', 'in the colour of the melding');
  });

  // The A28, 5 January 2027: "di 5 jan 20:00–06:00: bij Zuidwolde", as if nobody gets past there.
  it('one carriageway of a motorway of which the direction has no name', () => {
    const night = near('A28', 'Zuidwolde', '2027-01-05T19:00:00Z', '2027-01-06T05:00:00Z', { d: { dir: 'negative', from: 'Zuidwolde' } });
    assert.equal(soon([night], { kind: 'road', name: 'A28' }), 'di 5 jan 20:00–06:00: bij Zuidwolde in één richting');
    assert.equal(soon([night], { kind: 'woonplaats', name: 'Zuidwolde' }), 'di 5 jan 20:00–06:00: A28 in één richting');
  });

  // /brug/merwedebrug-bij-gorinchem/ (25 December 2026): "op de brug deels in één richting" for the
  // weekend in which nobody crosses it; one direction is what a later weekend is about.
  it('the direction of the first closure when only that one has its dates in the row', () => {
    const other = onRoad('A8', 'Koog', 'Oostzaan', ...W1);
    assert.equal(soon([there(W1), back(W1), there(W2), other], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00: Assendelft–Zaandam (en nog 1 keer) en Koog → Oostzaan');
    const longer = onRoad('A8', 'Koog', 'Oostzaan', W1[0], '2027-01-29T04:00:00Z');
    assert.equal(soon([there(W1), back(W1), there(W2), longer], A8), 'vanaf vr 15 jan: Assendelft–Zaandam (en nog 1 keer) en Koog → Oostzaan');
  });

  it('and when it is shut for everyone later: that, for one direction is less', () => {
    const other = onRoad('A8', 'Koog', 'Oostzaan', ...W1);
    assert.equal(soon([there(W1), there(W2), back(W2), other], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00: Zaandam → Assendelft (later helemaal dicht) en Koog → Oostzaan');
  });

  const NIGHTS = [['2027-01-05T19:30:00Z', '2027-01-06T03:00:00Z'], ['2027-01-07T19:30:00Z', '2027-01-08T03:00:00Z']];
  const everyone = (start, end) => onRoad('A8', 'Zaandam', 'Assendelft', start, end, { imp: 'dicht', d: { gevolg: 'Weg dicht in beide richtingen' } });

  // /tunnel/westerscheldetunnel/ (25 December 2026): "di 5 jan 20:30–04:00, en nog 2 keer, o.a. ma 11 jan –
  // vr 14 mei: in de tunnel deels in één richting", over four months in which nobody gets through.
  it('one direction first and both later: each with its own dates', () => {
    const long = everyone('2027-01-10T23:00:00Z', '2027-05-14T04:00:00Z');
    const row = last([there(NIGHTS[0]), long], A8);
    assert.equal(row.text, 'di 5 jan 20:30–04:00: Zaandam → Assendelft, helemaal dicht ma 11 jan 00:00 – vr 14 mei 06:00');
    assert.equal(row.level, 'dicht');
    assert.equal(soon([...NIGHTS.map((night) => there(night)), long], A8), 'di 5 jan 20:30–04:00, en nog 1 keer: Zaandam → Assendelft, helemaal dicht ma 11 jan 00:00 – vr 14 mei 06:00');
    assert.equal(soon([there(NIGHTS[0]), back(NIGHTS[1]), long], A8), 'di 5 jan 20:30–04:00, en nog 1 keer: Assendelft–Zaandam telkens in één richting, helemaal dicht ma 11 jan 00:00 – vr 14 mei 06:00');
  });

  // The Ketelbrug, 2 October 2026: a weekend one way, and from Sunday evening on both.
  it('both during a part of a closure', () => {
    const row = last([there(W1), back(['2027-01-17T18:30:00Z', W1[1]])], A8);
    assert.equal(row.text, 'vr 15 jan 22:00 – ma 18 jan 05:00: Zaandam → Assendelft, helemaal dicht zo 17 jan 19:30–05:00');
    assert.equal(row.level, 'dicht', 'nobody gets through that night, also when each melding shuts one side');
  });

  it('both first: whether the other direction stays shut then or comes back later', () => {
    assert.equal(soon([there(W1), back(W1), there(W2)], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00: Assendelft–Zaandam helemaal dicht, later ook in één richting');
    // /straat/willemsweg-hoorn/: shut for everyone until 22 February and one way until 7 May.
    const long = there([W1[0], '2027-05-07T14:00:00Z']);
    assert.equal(soon([everyone(...W1), long], A8), 'vr 15 jan 22:00 – ma 18 jan 05:00: Assendelft–Zaandam helemaal dicht, verder in één richting');
  });

  it('beside another place that starts that day there is no room for dates: both at some time', () => {
    const items = [everyone(...W1), there([W1[0], '2027-05-07T14:00:00Z']), onRoad('A8', 'Koog', 'Oostzaan', W1[0], '2027-01-29T04:00:00Z')];
    assert.equal(soon(items, A8), 'vanaf vr 15 jan: Assendelft–Zaandam deels in beide richtingen en Koog → Oostzaan');
  });

  // /weg/a10/: one name for six meldingen on five stretches of the ring.
  it('several stretches near one town are not the first of them', () => {
    const ring = (from, to, span, y) => near('A10', 'Amsterdam', ...span, { y, imp: 'rijbaan', d: { from, to, dir: 'positive' } });
    const items = [ring('Amstel', 'Rivierenbuurt', W1, 0), ring('Watergraafsmeer', 'Zeeburg', ['2027-01-20T22:00:00Z', '2027-01-21T04:00:00Z'], 5)];
    assert.equal(soon(items, { kind: 'road', name: 'A10' }), 'vr 15 jan 22:00 – ma 18 jan 05:00, en nog 1 keer: bij Amsterdam op meerdere plekken in één richting');
  });

  // /weg/a2/: "Born–Urmond" twice, once by the arrow in the title and once by the detail.
  it('one stretch under two keys is one place', () => {
    const arrow = onRoad('A2', 'Born', 'Urmond', '2027-01-08T20:00:00Z', '2027-01-09T07:00:00Z', { d: { dir: 'positive' } });
    const town = near('A2', 'Sittard', '2027-01-09T07:00:00Z', '2027-01-10T15:00:00Z', { imp: 'rijbaan', d: { from: 'Born', to: 'Urmond', dir: 'positive' } });
    assert.equal(soon([arrow, town], { kind: 'road', name: 'A2' }), 'vr 8 jan 21:00 – zo 10 jan 16:00: Born → Urmond');
  });
});

describe('several that start on one day', () => {
  const always = street('Banneweg', LONG, '2027-06-30T15:00:00Z');
  const from = (name, day, end, over) => street(name, `2027-01-${day}T07:00:00Z`, end, over);

  // /weg/a27/: "Vr 15 jan: Merwedebrug–Nieuwendijk en 8 andere plekken" for a whole weekend.
  it('the same days: those days', () => {
    const items = [always, from('Zwolseweg', '04', '2027-01-08T15:00:00Z'), from('Molenweg', '04', '2027-01-08T11:00:00Z')];
    assert.equal(soon(items), 'ma 4 – vr 8 jan: Zwolseweg en Molenweg');
  });

  it('the first closure is the same, one of them comes back', () => {
    const weekend = ['2027-01-15T20:00:00Z', '2027-01-18T04:00:00Z'];
    const twice = street('Molenweg', weekend[0], '2027-01-25T04:00:00Z', { periods: [weekend, ['2027-01-22T20:00:00Z', '2027-01-25T04:00:00Z']] });
    assert.equal(soon([always, street('Zwolseweg', ...weekend), twice]), 'vr 15 jan 21:00 – ma 18 jan 05:00: Molenweg (en nog 1 keer) en Zwolseweg');
    const longer = street('Zwolseweg', weekend[0], '2027-01-18T11:00:00Z');
    assert.equal(soon([always, longer, twice]), 'vr 15 – ma 18 jan: Molenweg (en nog 1 keer) en Zwolseweg', 'also when they have only their days in common');
  });

  // Haren, 25 December 2026: the Bollandweg "t/m wo 6 jan", and nothing of the seven weeks from 11 January.
  it('with its own period each: all closures of it, the long one by name', () => {
    const bolland = ['2027-01-04T06:00:00Z', '2027-02-26T16:00:00Z'];
    const long = street('Bollandweg', ...bolland, { periods: [[bolland[0], '2027-01-06T15:00:00Z'], ['2027-01-11T06:00:00Z', bolland[1]]] });
    assert.equal(soon([always, long, from('Voltastraat', '04', '2027-01-04T11:00:00Z')]), 'ma 4 jan: Bollandweg (t/m wo 6 jan, en ma 11 jan – vr 26 feb) en Voltastraat (08:00–12:00)');
    const often = street('Bollandweg', ...bolland, { periods: [[bolland[0], '2027-01-06T15:00:00Z'], ['2027-01-08T06:00:00Z', '2027-01-08T15:00:00Z'], ['2027-01-11T06:00:00Z', bolland[1]]] });
    assert.equal(soon([always, often, from('Voltastraat', '04', '2027-01-04T11:00:00Z')]), 'ma 4 jan: Bollandweg (t/m wo 6 jan, en nog 2 keer, o.a. ma 11 jan – vr 26 feb) en Voltastraat (08:00–12:00)');
  });

  // Putten, 25 December 2026: the Diermenseweg every working day from 4 to 15 January was "(07:00–18:00)", of Monday 4 January.
  it('with its own period each: by which pattern it comes back, and until when', () => {
    const workdays = days('2027-01', [4, 5, 6, 7, 8, 11, 12, 13, 14, 15], '06:00:00', '17:00:00');
    const diermen = street('Diermenseweg', workdays[0][0], workdays.at(-1)[1], { periods: workdays });
    assert.equal(soon([always, diermen, from('Voltastraat', '04', '2027-01-04T11:00:00Z')]), 'ma 4 jan: Diermenseweg (t/m vr 15 jan, ma–vr 07:00–18:00) en Voltastraat (08:00–12:00)');
  });

  it('all of them go on for days: from that day', () => {
    const items = [always, from('Zwolseweg', '04', '2027-05-04T15:00:00Z'), from('Molenweg', '04', '2027-01-08T15:00:00Z'), from('Eind', '20', '2027-01-20T15:00:00Z')];
    assert.equal(soon(items), 'vanaf ma 4 jan: Zwolseweg en Molenweg, daarna nog 1 weg');
  });

  // Zandvoort: "Ma 4 jan: Max Euwestraat en Voltastraat", of which one is shut for four months.
  it('one of them that day only: each has its own period', () => {
    const items = [always, from('Max Euwestraat', '04', '2027-05-04T15:00:00Z'), from('Voltastraat', '04', '2027-01-04T11:00:00Z')];
    assert.equal(soon(items), 'ma 4 jan: Max Euwestraat (t/m di 4 mei) en Voltastraat (08:00–12:00)');
    const more = [...items, from('Eind', '04', '2027-01-04T15:00:00Z'), from('Haarstraat', '04', '2027-01-04T15:00:00Z')];
    assert.match(soon(more), /^ma 4 jan: .+ \(.+\) en 3 andere wegen$/);
  });

  // "Do 21 jan: Molenweg en Zwolseweg" for works from 08:00 to 16:00 read as shut that whole day.
  it('one day: the hours of each, and of the first when there are more', () => {
    const night = (name, end, start = '2027-01-21T20:00:00Z') => street(name, start, end);
    const byDay = (name, end = '2027-01-21T15:00:00Z') => night(name, end, '2027-01-21T07:00:00Z');
    const zwols = night('Zwolseweg', '2027-01-22T04:00:00Z');
    assert.equal(soon([always, zwols, night('Molenweg', '2027-01-22T05:00:00Z')]), 'do 21 jan: Zwolseweg (21:00–05:00) en Molenweg (21:00–06:00)');
    assert.equal(soon([always, zwols, byDay('Molenweg')]), 'do 21 jan: Molenweg (08:00–16:00) en Zwolseweg (21:00–05:00)');
    assert.equal(soon([always, byDay('Molenweg'), byDay('Zwolseweg', '2027-01-21T14:00:00Z'), byDay('Eind', '2027-01-21T12:00:00Z')]), 'do 21 jan: Molenweg (08:00–16:00) en 2 andere wegen');
  });

  // /weg/n35/ (25 December 2026): "do 21 jan: NS Nijverdal-West/Holterberg–Rijssen en 3 andere plekken", all of them only that night.
  it('many on one night: that it is the night', () => {
    const night = (name, hour) => street(name, '2027-01-21T20:00:00Z', `2027-01-22T0${hour}:00:00Z`);
    assert.equal(soon([always, night('Zwolseweg', 4), night('Molenweg', 5), night('Eind', 3)]), "do 21 jan: Zwolseweg en 2 andere wegen ('s nachts)");
  });
});
