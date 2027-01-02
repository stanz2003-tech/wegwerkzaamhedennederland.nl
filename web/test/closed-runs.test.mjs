/**
 * When a road is shut for everyone, and which way it is shut over all the closures that one sentence
 * names (data/closed-runs.ts). Until 25 December 2026 the agenda and the description read the
 * direction from all meldingen of a place at once, whatever their dates: "Coenbrug: in beide
 * richtingen (vr 15 jan 22:00 – ma 18 jan 05:00, en nog 1 keer)" for two weekends that each shut one
 * direction.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closedRuns } from './helpers/src.mjs';

const { fullClosures, partedRuns, shutWay } = closedRuns;
const KM_LAT = 1 / 110.574;
const NOW = Date.parse('2026-12-24T11:00:00Z');
const YEAR = NOW + 365 * 86_400_000;

let seq = 0;
/** `y`: kilometres north of a fixed point, to lay one stretch away from another. */
function melding({ start, end, imp = 'rijbaan', y = 0, periods, road = 'A8', ...d }) {
  seq += 1;
  const id = `r${seq}`;
  const geometry = { type: 'LineString', coordinates: [[4.8, 52.4 + y * KM_LAT], [4.8, 52.4 + (y + 0.5) * KM_LAT]] };
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'werk', sub: 'roadworks', sev: 4, title: `${road} · Zaandam`, road, gemeente: 'Zaanstad', start, ...(end ? { end } : {}), imp, src: 'Rijkswaterstaat', ...(periods ? { per: true } : {}) } },
    d: { id, ...(periods ? { periods } : {}), ...d },
  };
}
const there = (start, end, over) => melding({ start, end, dir: 'positive', from: 'Zaandam', to: 'Assendelft', ...over });
const back = (start, end, over) => melding({ start, end, dir: 'negative', from: 'Assendelft', to: 'Zaandam', ...over });
const both = (start, end, over) => melding({ start, end, imp: 'dicht', gevolg: 'Weg dicht in beide richtingen', ...over });
const iso = (runs) => runs.map((r) => `${new Date(r.start).toISOString().slice(0, 16)} ${Number.isFinite(r.end) ? new Date(r.end).toISOString().slice(0, 16) : 'open'}`);
const full = (items) => iso(fullClosures(items, 'auto', NOW, YEAR));

describe('when nobody gets through', () => {
  it('while a melding says both ways, or shuts the road without a direction', () => {
    assert.deepEqual(full([both('2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')]), ['2027-01-04T06:00 2027-01-08T15:00']);
    assert.deepEqual(full([melding({ start: '2027-01-04T06:00:00Z', end: '2027-01-08T15:00:00Z', imp: 'dicht' })]), ['2027-01-04T06:00 2027-01-08T15:00']);
    assert.deepEqual(full([there('2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')]), []);
  });

  it('as long as both directions are shut, each by its own melding', () => {
    assert.deepEqual(full([there('2026-12-01T06:00:00Z', '2027-02-26T15:00:00Z'), back('2027-01-04T06:00:00Z', '2027-06-30T15:00:00Z')]), ['2027-01-04T06:00 2027-02-26T15:00']);
    assert.deepEqual(full([there('2026-12-01T06:00:00Z', null, { imp: 'dicht' }), back('2027-01-04T06:00:00Z', null, { imp: 'dicht' })]), ['2027-01-04T06:00 open']);
  });

  // The Coenbrug: 15–18 January towards Assendelft, 22–25 January towards Zaandam.
  it('not when each direction has its own weekend', () => {
    assert.deepEqual(full([there('2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z'), back('2027-01-22T21:00:00Z', '2027-01-25T04:00:00Z')]), []);
    assert.deepEqual(full([there('2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z', { imp: 'dicht' }), back('2027-01-22T21:00:00Z', '2027-01-25T04:00:00Z', { imp: 'dicht' })]), [], 'also when each of them says "dicht"');
  });

  // The ring A10: two directions on either side of Amsterdam are no closure of both.
  it('not when the two directions are shut on different stretches', () => {
    assert.deepEqual(full([there('2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z'), back('2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z', { y: 6 })]), []);
  });

  // The Buitenrustbrug again: Gemeente Haarlem files "weg dicht", and only its place on the map has a direction.
  it('a melding that shuts the road counts as it stands when it does not say which way', () => {
    const silent = { imp: 'dicht', road: 'N205', to: undefined };
    assert.deepEqual(full([there('2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z', silent)]), ['2027-01-04T06:00 2027-01-08T15:00']);
    // There are two, with another direction on the map: nobody says that one side opens when the first one ends.
    assert.deepEqual(full([there('2026-12-01T06:00:00Z', '2027-02-26T15:00:00Z', silent), back('2026-12-01T06:00:00Z', '2027-06-30T15:00:00Z', silent)]), ['2026-12-01T06:00 2027-06-30T15:00']);
  });

  // Rijkswaterstaat has a melding per direction, also when it files "weg dicht": the A67, 23 September 2026.
  it('not while the road is shut in one direction that the melding names', () => {
    const night = ['2027-01-11T20:00:00Z', '2027-01-12T04:00:00Z'];
    assert.deepEqual(full([there(...night, { imp: 'dicht' })]), []);
    assert.deepEqual(full([there(...night, { imp: 'dicht', road: 'N57' })]), []);
    assert.deepEqual(full([there(...night, { imp: 'dicht' }), back(...night, { imp: 'dicht' })]), ['2027-01-11T20:00 2027-01-12T04:00']);
    assert.deepEqual(full([there(...night, { imp: 'dicht', gevolg: 'Weg dicht in beide richtingen' })]), ['2027-01-11T20:00 2027-01-12T04:00'], 'its own words say both');
  });

  // The A28 at Zuidwolde, 5 January 2027: no direction in words, but a motorway has a carriageway for each.
  it('not while one carriageway of a motorway is shut', () => {
    assert.deepEqual(full([there('2027-01-05T19:00:00Z', '2027-01-06T05:00:00Z', { imp: 'dicht', road: 'A28', to: undefined })]), []);
  });
});

describe('which way it is shut over the closures of one sentence', () => {
  const way = (items, ...runs) => {
    const view = shutWay(items, 'auto', runs.map(([start, end]) => ({ start: Date.parse(start), end: end ? Date.parse(end) : Number.POSITIVE_INFINITY })));
    return { to: [...new Set(view.items.map((x) => x.item.d.to ?? 'beide'))], mixed: view.mixed };
  };
  const [W1, W2] = [['2027-01-15T21:00:00Z', '2027-01-18T04:00:00Z'], ['2027-01-22T21:00:00Z', '2027-01-25T04:00:00Z']];

  it('the same direction every time: that one', () => {
    assert.deepEqual(way([there(...W1), there(...W2)], W1, W2), { to: ['Assendelft'], mixed: '' });
    assert.deepEqual(way([there(...W1), back(...W2)], W1), { to: ['Assendelft'], mixed: '' }, 'only the closures that are named count');
  });

  it('another direction another time, never both', () => {
    assert.deepEqual(way([there(...W1), back(...W2)], W1, W2), { to: ['Assendelft', 'Zaandam'], mixed: 'telkens in één richting' });
  });

  // /weg/a67/, /weg/a73/, /tunnel/roertunnel/ (September 2026): "in beide richtingen" for a night each way.
  it('also when each of them is filed as "weg dicht"', () => {
    const shut = { imp: 'dicht' };
    assert.deepEqual(way([there(...W1, shut), back(...W2, shut)], W1, W2), { to: ['Assendelft', 'Zaandam'], mixed: 'telkens in één richting' });
    assert.deepEqual(way([there(...W1, shut), there(...W2, shut)], W1, W2), { to: ['Assendelft'], mixed: '' });
    assert.deepEqual(way([there(...W1, shut), both(...W2)], W1, W2).mixed, 'deels in beide richtingen');
    assert.deepEqual(way([there(...W1, shut), back(...W1, shut)], W1), { to: ['Assendelft', 'Zaandam'], mixed: '' });
  });

  it('both every time, with an hour between them when they start or end', () => {
    assert.deepEqual(way([there(...W1), back('2027-01-15T22:00:00Z', '2027-01-18T03:30:00Z')], W1), { to: ['Assendelft', 'Zaandam'], mixed: '' });
  });

  // The Westerscheldetunnel: two nights towards Terneuzen, then both ways from 11 January to 14 May.
  // "Deels in één richting" said of those four months that one direction stays open.
  it('one direction first and both ways later', () => {
    const night = ['2027-01-05T19:30:00Z', '2027-01-06T03:00:00Z'];
    const long = ['2027-01-10T23:00:00Z', '2027-05-14T04:00:00Z'];
    assert.equal(way([there(...night), both(...long)], night, long).mixed, 'deels in beide richtingen');
    assert.deepEqual(way([there(...night), both(...long)], long), { to: ['beide'], mixed: '' });
    // Both ways for half an hour that night: still a night in one direction.
    const short = both('2027-01-05T19:30:00Z', '2027-01-05T20:00:00Z');
    assert.deepEqual(way([there(...night), short], night), { to: ['Assendelft'], mixed: '' });
  });

  it('a short closure is not both ways because the other direction is shut an hour later', () => {
    const [am, pm] = [['2027-01-11T08:00:00Z', '2027-01-11T09:00:00Z'], ['2027-01-11T09:00:00Z', '2027-01-11T10:00:00Z']];
    assert.equal(way([there(...am), back(...pm)], [am[0], pm[1]]).mixed, 'telkens in één richting');
  });

  it('the closures of everyone apart from the ones that leave a direction', () => {
    const parted = (items, ...runs) => {
      const { whole, oneWay } = partedRuns(items, 'auto', runs.map(([start, end]) => ({ start: Date.parse(start), end: Date.parse(end) })));
      return { whole: iso(whole), oneWay: iso(oneWay) };
    };
    assert.deepEqual(parted([there(...W1), both(...W2)], W1, W2), { whole: ['2027-01-22T21:00 2027-01-25T04:00'], oneWay: ['2027-01-15T21:00 2027-01-18T04:00'] });
    // The Ketelbrug, 2–5 October 2026: one direction for the weekend, the other one from Sunday evening on.
    const sunday = ['2027-01-17T18:30:00Z', '2027-01-18T04:00:00Z'];
    assert.deepEqual(parted([there(...W1), back(...sunday)], W1), { whole: ['2027-01-17T18:30 2027-01-18T04:00'], oneWay: ['2027-01-15T21:00 2027-01-18T04:00'] });
    assert.deepEqual(parted([both(...W1)], W1), { whole: ['2027-01-15T21:00 2027-01-18T04:00'], oneWay: [] });
    // Half an hour of a night does not count, as in the words above.
    const night = ['2027-01-05T19:30:00Z', '2027-01-06T03:00:00Z'];
    assert.deepEqual(parted([there(...night), both('2027-01-05T19:30:00Z', '2027-01-05T20:00:00Z')], night), { whole: [], oneWay: ['2027-01-05T19:30 2027-01-06T03:00'] });
  });

  it('without an end, and with a direction that nobody gave', () => {
    assert.deepEqual(way([there('2027-01-04T06:00:00Z', null)], ['2027-01-04T06:00:00Z', null]), { to: ['Assendelft'], mixed: '' });
    const unknown = melding({ start: W1[0], end: W1[1] });
    assert.deepEqual(way([unknown], W1), { to: ['beide'], mixed: '' }, 'one melding: the words for "in één richting" come from its verdict');
  });
});
