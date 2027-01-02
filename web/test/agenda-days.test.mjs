/**
 * The rows for today, tomorrow and the weekend (data/agenda-days.ts): which days a row counts, which
 * way a road is shut in it, and its hours. Every case is a page of the reviewed version, 25 December
 * 2026 or the September data, whose row did not match its own list.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agenda } from './helpers/src.mjs';

const { agendaRows } = agenda;
const KM_LAT = 1 / 110.574;
const LONG = '2026-12-01T06:00:00Z';
/** Friday 25 December 2026, 14:00; Monday 28 December, 12:00; Thursday 24 December, 12:00. */
const [FRI, MON, THU] = ['2026-12-25T13:00:00Z', '2026-12-28T11:00:00Z', '2026-12-24T11:00:00Z'].map(Date.parse);
const gemeente = { kind: 'gemeente', name: 'Gorinchem' };
const N324 = { kind: 'road', name: 'N324' };

let seq = 0;
function melding(title, start, end, { y = 0, periods, tl, d = {}, ...props } = {}) {
  seq += 1;
  const id = `d${seq}`;
  const geometry = { type: 'LineString', coordinates: [[5, 51.8 + y * KM_LAT], [5, 51.8 + (y + 0.3) * KM_LAT]] };
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start, ...(end ? { end } : {}), imp: 'dicht', src: 'Gorinchem', ...(periods || tl ? { per: true } : {}), ...props } },
    d: { id, src: 'Gorinchem', ...(periods ? { periods } : {}), ...(tl ? { tl } : {}), ...d },
  };
}
const street = (name, start, end, over) => melding(`${name}, Gorinchem`, start, end, over);
const onRoad = (road, from, to, start, end, over = {}) => melding(`${road} · ${from} → ${to}`, start, end, { road, roadType: road[0], imp: 'rijbaan', woonplaats: undefined, ...over, d: { from, to, ...over.d } });
const near = (road, town, start, end, over = {}) => melding(`${road} · ${town}`, start, end, { road, roadType: road[0], woonplaats: town, gemeente: town, ...over });
const rows = (items, subject, now, mode = 'auto', horizon) => agendaRows(items, mode, subject, now, horizon).map((r) => [r.label, r.date, r.text].filter(Boolean).join(' | '));
const five = () => ['Banneweg', 'Eind', 'Haarstraat', 'Dalemwal', 'Arkelstraat'].map((name) => street(name, LONG, '2027-06-30T15:00:00Z'));

describe('the weekend is Saturday and Sunday', () => {
  // /gemeente/noordoostpolder/: "6 wegen dicht" for the weekend, "4 wegen dicht" when asked for either day.
  it('a road that is shut on Friday evening or from Monday morning is not in it', () => {
    const items = [...five(), street('Kleiweg', '2026-12-25T18:00:00Z', '2026-12-25T21:00:00Z'), street('Bomenweg', '2026-12-28T05:00:00Z', '2026-12-31T15:00:00Z')];
    assert.deepEqual(rows(items, gemeente, FRI), [
      'Vandaag | vr 25 dec | 6 wegen dicht',
      'Dit weekend | za 26 – zo 27 dec | 5 wegen dicht',
      'Binnenkort | ma 28 dec 06:00 – do 31 dec 16:00: Bomenweg',
    ]);
  });

  it('one that starts on Friday evening keeps its own hours', () => {
    const items = [street('Banneweg', '2026-12-25T20:00:00Z', '2026-12-28T04:00:00Z')];
    assert.deepEqual(rows(items, gemeente, THU).slice(1, 3), ['Morgen | vr 25 dec | Banneweg (vanaf 21:00 tot ma 28 dec 05:00)', 'Dit weekend | za 26 – zo 27 dec | Banneweg (vr 25 dec 21:00 – ma 28 dec 05:00)']);
  });
});

describe('the hours of a day with many closures', () => {
  // /gemeente/sudwest-fryslan/, 24 September 2026: "o.a. 11:00–11:10 en 13:00–13:10" for a road that shut from 20:00 to 06:00.
  it('names the longest ones, by the clock', () => {
    const times = [['10:00', '10:10'], ['12:00', '12:10'], ['19:00', '05:00']];
    const items = times.map(([a, b]) => onRoad('A7', 'Kornwerderzand', 'Zurich', `2026-12-29T${a}:00Z`, `2026-12-${b < a ? 30 : 29}T${b}:00Z`, { d: { dir: 'positive' } }));
    assert.equal(rows(items, { kind: 'road', name: 'A7' }, MON)[1], 'Morgen | di 29 dec | Kornwerderzand → Zurich (o.a. 11:00–11:10 en 20:00–06:00)');
  });
});

describe('days that are taken together', () => {
  // De Koog, 28 September 2026: "Vandaag t/m zo 4 okt: Pontweg", open on the Thursday.
  it('not over a day on which the road is not shut', () => {
    const periods = [['2026-12-28T05:00:00Z', '2026-12-30T15:00:00Z'], ['2027-01-01T05:00:00Z', '2027-01-04T15:00:00Z']];
    const found = rows([street('Pontweg', '2026-12-28T05:00:00Z', '2027-01-04T15:00:00Z', { periods })], gemeente, MON);
    assert.deepEqual(found, ['Vandaag en morgen | ma 28 – di 29 dec | Pontweg', 'Dit weekend | za 2 – zo 3 jan | Pontweg', 'Binnenkort | vr 1 jan 06:00 – ma 4 jan 16:00: Pontweg']);
  });

  it('not over a day on which it is shut more completely', () => {
    const items = [street('Pontweg', LONG, '2027-06-30T15:00:00Z', { imp: 'rijbaan' }), street('Pontweg', '2026-12-30T06:00:00Z', '2026-12-31T15:00:00Z')];
    const found = rows(items, gemeente, MON);
    assert.deepEqual(found.slice(0, 2), ['Vandaag en morgen | ma 28 – di 29 dec | Pontweg in één richting', 'Dit weekend | za 2 – zo 3 jan | Pontweg in één richting']);
    assert.equal(found[2], 'Binnenkort | wo 30 dec 07:00 – do 31 dec 16:00: Pontweg helemaal dicht');
  });

  it('from today to Sunday: with the date of today, for whoever reads it later', () => {
    assert.equal(rows(five(), gemeente, FRI)[0], 'Vandaag t/m zondag | vr 25 – zo 27 dec | 5 wegen dicht');
  });
});

describe('what is only about this hour', () => {
  const open = { ...melding('N515 · Julianabrug', '2026-12-25T18:50:00Z', undefined, { road: 'N515', roadType: 'N', cat: 'brug', sub: 'bridgeOpening', woonplaats: 'Zaandam', gemeente: 'Zaanstad' }) };
  // Zuidbroek, Friday 25 December 20:01: an open bridge without an end was in "Vandaag t/m zo 27 dec".
  it('an open bridge or accident without an end is in the row of today only', () => {
    const now = Date.parse('2026-12-25T19:01:00Z');
    const lane = near('N515', 'Zaandam', LONG, '2027-02-05T15:00:00Z', { imp: 'hinder', cat: 'werk', sub: 'roadworks', lc: 1 });
    const later = near('N515', 'Zaandam', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z');
    const found = rows([open, lane, later], { kind: 'road', name: 'N515' }, now);
    assert.match(found[0], /^Vandaag \| vr 25 dec \| op de Julianabrug/);
    assert.equal(found[1], 'Dit weekend | za 26 – zo 27 dec | geen afsluiting gemeld, wel hinder');
    assert.equal(found[2], 'Binnenkort | ma 4 jan 07:00 – vr 8 jan 16:00: bij Zaandam', 'and it does not hide what comes');
  });

  // The same bridge beside works elsewhere: "bij Zaandam (de rest van de dag)", for an opening of ten minutes.
  it('it is shut now, not for the rest of the day', () => {
    const now = Date.parse('2026-12-25T19:01:00Z');
    const today = (...items) => rows([open, ...items], { kind: 'road', name: 'N515' }, now)[0];
    assert.equal(today(), 'Vandaag | vr 25 dec | op de Julianabrug (nu)');
    const elsewhere = near('N515', 'Assendelft', LONG, '2026-12-25T21:00:00Z', { y: 9 });
    assert.ok(['op de Julianabrug (nu) en bij Assendelft (tot 22:00)', 'bij Assendelft (tot 22:00) en op de Julianabrug (nu)'].includes(today(elsewhere).split(' | ')[2]), today(elsewhere));
  });

  it('what is planned there later today is told with it, and what runs already says enough', () => {
    const now = Date.parse('2026-12-25T19:01:00Z');
    const today = (...items) => rows([open, ...items], { kind: 'road', name: 'N515' }, now)[0];
    assert.equal(today(near('N515', 'Zaandam', '2026-12-25T21:00:00Z', '2026-12-26T04:00:00Z')), 'Vandaag | vr 25 dec | bij Zaandam (nu en 22:00–05:00)');
    assert.equal(today(near('N515', 'Zaandam', LONG, '2026-12-25T21:00:00Z')), 'Vandaag | vr 25 dec | bij Zaandam (tot 22:00)');
    assert.equal(today(near('N515', 'Zaandam', LONG, '2027-02-05T15:00:00Z')), 'Vandaag t/m zondag | vr 25 – zo 27 dec | bij Zaandam');
  });
});

describe('the hours in a row', () => {
  // /weg/n324/, Wednesday 23 September 2026: fully shut 20:00–05:00, in one direction all day.
  it('of the full closure, when the road is shut one way for the rest of the day', () => {
    const items = [
      near('N324', 'Nederasselt', LONG, '2027-02-26T15:00:00Z', { imp: 'rijbaan', d: { dir: 'positive' } }),
      near('N324', 'Nederasselt', '2026-12-24T19:00:00Z', '2026-12-30T04:00:00Z', { periods: [24, 25, 26, 27, 28, 29].map((day) => [`2026-12-${day}T19:00:00Z`, `2026-12-${day + 1}T04:00:00Z`]), d: { gevolg: 'Weg dicht in beide richtingen' } }),
    ];
    assert.equal(rows(items, N324, MON)[1], 'Morgen | di 29 dec | bij Nederasselt (tot 05:00 en 20:00–05:00, verder in één richting)');
  });

  it('of both, when the road opens in between', () => {
    const items = [
      near('N324', 'Nederasselt', '2026-12-29T06:00:00Z', '2026-12-29T18:00:00Z', { imp: 'rijbaan', d: { dir: 'positive' } }),
      near('N324', 'Nederasselt', '2026-12-29T20:00:00Z', '2026-12-30T04:00:00Z', { d: { gevolg: 'Weg dicht in beide richtingen' } }),
    ];
    assert.equal(rows(items, N324, MON)[1], 'Morgen | di 29 dec | bij Nederasselt (21:00–05:00, in één richting 07:00–19:00)');
  });

  // /weg/n209/ on 12 and 13 January 2027: "Morgen: bij Bleiswijk (23:59–06:00)", for one night that starts today.
  it('a night from 23:59 ends the next morning, and does not start again that evening', () => {
    const night = near('N324', 'Nederasselt', '2026-12-28T22:59:00Z', '2026-12-29T05:00:00Z');
    assert.deepEqual(rows([night], N324, MON).slice(0, 2), ['Vandaag | ma 28 dec | bij Nederasselt (23:59–06:00)', 'Morgen | di 29 dec | bij Nederasselt (tot 06:00)']);
  });

  it('two directions that shut one after the other are never "beide richtingen"', () => {
    const items = [
      near('N324', 'Nederasselt', '2026-12-29T08:00:00Z', '2026-12-29T11:00:00Z', { imp: 'rijbaan', d: { dir: 'positive', to: 'Grave' } }),
      near('N324', 'Nederasselt', '2026-12-29T12:00:00Z', '2026-12-29T15:00:00Z', { imp: 'rijbaan', d: { dir: 'negative', to: 'Wijchen' } }),
    ];
    assert.equal(rows(items, N324, MON)[1], 'Morgen | di 29 dec | bij Nederasselt telkens in één richting (09:00–12:00 en 13:00–16:00)');
  });

  // "vanaf 06:00" at noon is about what has been; "hele dag" is not what it is either.
  it('a closure since this morning that goes on: the rest of the day', () => {
    const since = street('Banneweg', '2026-12-28T05:00:00Z', '2027-01-29T15:00:00Z');
    assert.equal(rows([since], gemeente, MON)[0], 'Vandaag t/m zondag | ma 28 dec – zo 3 jan | Banneweg');
    const found = rows([since, street('Eind', LONG, '2026-12-28T15:00:00Z')], gemeente, MON)[0];
    assert.ok(['Banneweg (de rest van de dag) en Eind (tot 16:00)', 'Eind (tot 16:00) en Banneweg (de rest van de dag)'].includes(found.split(' | ')[2]), found);
  });

  // /weg/n468/, Sunday 3 January: "Morgen: bij Midden-Delfland (vanaf 07:00)" for a closure until 2 April.
  it('a closure that starts in a row and goes on after all of them has its end', () => {
    const SUN = Date.parse('2027-01-03T11:00:00Z');
    const n468 = { kind: 'road', name: 'N468' };
    const until = (end, over) => rows([near('N468', 'Schipluiden', '2027-01-04T06:00:00Z', end, over)], n468, SUN)[1];
    assert.equal(until('2027-04-02T15:00:00Z'), 'Morgen | ma 4 jan | bij Schipluiden (vanaf 07:00 tot vr 2 apr 17:00)');
    assert.equal(until('2027-01-04T15:00:00Z'), 'Morgen | ma 4 jan | bij Schipluiden (07:00–16:00)');
    assert.equal(until(null), 'Morgen | ma 4 jan | bij Schipluiden (vanaf 07:00)', 'no end was given');
    const known = { tl: [['2027-01-04T06:00:00Z', '2027-02-02T23:00:00Z', 'dicht']], d: { tlTo: '2027-02-02T23:00:00Z' } };
    assert.equal(until('2027-04-02T15:00:00Z', known), 'Morgen | ma 4 jan | bij Schipluiden (vanaf 07:00, minstens t/m di 2 feb)');
    const saturday = rows([street('Eind', '2027-01-09T07:00:00Z', '2027-02-26T15:00:00Z')], gemeente, Date.parse('2027-01-07T11:00:00Z'))[1];
    assert.equal(saturday, 'Dit weekend | za 9 – zo 10 jan | Eind (vanaf za 9 jan 08:00 tot vr 26 feb 16:00)');
  });

  // /weg/a2/, 23 September 2026: "Morgen: Batadorp–Ekkersweijer en 6 andere plekken", all of it at night.
  it('many stretches that are shut at night only: said', () => {
    const night = (from, to, start, end, y) => onRoad('A2', from, to, start, end, { y });
    const items = [
      night('Batadorp', 'Ekkersweijer', '2026-12-29T20:00:00Z', '2026-12-30T04:00:00Z', 0),
      night('Culemborg', 'Everdingen', '2026-12-29T21:00:00Z', '2026-12-30T04:00:00Z', 9),
      night('Echt', 'Roosteren', '2026-12-29T18:00:00Z', '2026-12-30T06:00:00Z', 30),
    ];
    const a2 = { kind: 'road', name: 'A2' };
    assert.match(rows(items, a2, MON)[1], /^Morgen \| di 29 dec \| \S+ → \S+ en 2 andere plekken \('s nachts\)$/);
    const alsoByDay = [...items, night('Weert', 'Nederweert', '2026-12-29T08:00:00Z', '2026-12-29T15:00:00Z', 50)];
    assert.match(rows(alsoByDay, a2, MON)[1], /en 3 andere plekken$/);
    // /weg/a27/, 23 September 2026: one of them goes on for the weekend, and that day it shuts at 21:00 as well.
    const weekend = [...items, night('Weert', 'Nederweert', '2026-12-29T20:00:00Z', '2027-01-01T04:00:00Z', 50)];
    assert.match(rows(weekend, a2, MON)[1], /en 3 andere plekken \('s nachts\)$/);
    // From five in the morning until midnight: a whole day, that starts and ends at night.
    const nearlyAllDay = [...items, night('Weert', 'Nederweert', '2026-12-29T04:00:00Z', '2026-12-29T23:00:00Z', 50)];
    assert.match(rows(nearlyAllDay, a2, MON)[1], /en 3 andere plekken$/);
  });
});

describe('nothing is shut', () => {
  const N206 = { kind: 'road', name: 'N206' };
  const lane = (start, end, over) => near('N206', 'Leiden', start, end, { imp: 'hinder', cat: 'werk', sub: 'roadworks', lc: 1, ...over });

  // /tunnel/coentunnel/: "Vandaag t/m zo 24 jan: geen afsluiting gemeld, wel hinder" for one night on 14 January.
  it('one row for all the days, that says from when there is hindrance', () => {
    assert.deepEqual(rows([lane('2027-01-14T06:00:00Z', '2027-01-20T15:00:00Z')], N206, FRI), ['Komende 30 dagen | vr 25 dec – za 23 jan | geen afsluiting gemeld, wel hinder vanaf do 14 jan']);
    assert.deepEqual(rows([lane('2027-01-14T22:00:00Z', '2027-01-15T04:00:00Z')], N206, FRI), ['Komende 30 dagen | vr 25 dec – za 23 jan | geen afsluiting gemeld, wel hinder op do 14 jan']);
    assert.deepEqual(rows([lane(LONG, '2027-01-20T15:00:00Z')], N206, FRI), ['Komende 30 dagen | vr 25 dec – za 23 jan | geen afsluiting gemeld, wel hinder']);
    const ramp = lane('2027-01-18T22:00:00Z', '2027-01-19T01:00:00Z', { sub: 'exitSlipRoadClosed', lc: undefined });
    assert.match(rows([ramp], N206, FRI)[0], /wel een op- of afrit dicht op ma 18 jan$/);
  });

  // The data end halfway a day (zo 24 jan 14:52): what starts that evening is not in them.
  it('up to the last day that is known completely', () => {
    const horizon = Date.parse('2027-01-10T13:52:00Z');
    assert.deepEqual(rows([lane(LONG, '2027-01-20T15:00:00Z')], N206, FRI, 'auto', horizon), ['Komende 16 dagen | vr 25 dec – za 9 jan | geen afsluiting gemeld, wel hinder']);
    assert.equal(rows(five(), gemeente, FRI, 'auto', horizon).at(-1), 'Binnenkort | geen andere afsluiting gemeld t/m za 9 jan');
  });
});
