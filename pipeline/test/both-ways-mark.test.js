/**
 * Which measures leave nobody through in either direction (src/both-ways-mark.js). On the page of Gorinchem the
 * weekend of 15 January 2027 read "A27 op 3 plekken in één richting": the melding that shuts the other way is
 * filed under Altena, so the page never saw it. And the map, which has no detail, took the arrow in the title of
 * the N207 for its direction, while that one melding shuts the road both ways until June.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markBothWays } from '../src/both-ways-mark.js';

const NOW = Date.parse('2027-01-12T08:00:00Z');
const WEEKEND = { start: '2027-01-15T20:00Z', end: '2027-01-18T04:00Z' };

/** A closed carriageway of the A27, over `km` (kilometres north of Hank, in the direction of travel). */
function item(id, [from, to], { props = {}, ...detail } = {}) {
  const at = (km) => [4.9, 51.7 + km / 111.32];
  return {
    id,
    cat: props.cat ?? 'werk',
    geometry: { type: 'LineString', coordinates: [at(from), at(to)] },
    props: { id, cat: 'werk', sub: 'carriagewayClosures', road: 'A27', imp: 'rijbaan', ...WEEKEND, ...props },
    detail: { id, dir: to > from ? 'positive' : 'negative', ...detail },
  };
}
const marks = (...items) => {
  markBothWays(items, NOW);
  return items.map((i) => i.props.both);
};
const SOUTH = () => item('RWS01_SP468539_D2', [16, 10], { from: 'Gorinchem', to: 'Werkendam' });
const north = (over = {}) => item('RWS01_SP468541_D2', [-4, 16], { from: 'Hooipolder', to: 'Gorinchem', ...over });

test('another melding shuts the other direction of the stretch in the same hours: both of them say so, and no verdict changes', () => {
  const [south, other] = [SOUTH(), north()];
  assert.deepEqual(marks(south, other), ['samen', 'samen']);
  assert.deepEqual([south.props.imp, other.props.imp], ['rijbaan', 'rijbaan']);
});

test('also when the other one shuts the road without saying which way, or both ways', () => {
  const quiet = item('NDW03_1', [10, 12], { dir: undefined, props: { road: 'N214', imp: 'dicht' } });
  const own = item('NDW03_2', [9, 14], { props: { road: 'N214' } });
  assert.deepEqual(marks(own, quiet), ['samen', undefined], 'the second has no direction to leave open');
  const both = item('NDW03_3', [10, 12], { gevolg: 'Weg dicht in beide richtingen', props: { road: 'N214', imp: 'dicht' } });
  assert.deepEqual(marks(item('NDW03_2', [9, 14], { props: { road: 'N214' } }), both), ['samen', 'melding']);
});

test('not by another road, the same direction, other hours, some vehicles, a slip road, or a side nobody named', () => {
  const cases = {
    'another road': north({ props: { road: 'A15' } }),
    'the same direction': item('B', [16, -4]),
    'the weekend after': north({ props: { start: '2027-01-22T20:00Z', end: '2027-01-25T04:00Z' } }),
    'two hours of the weekend': north({ props: { end: '2027-01-15T22:00Z' } }),
    'for lorries only': north({ props: { veh: ['lorry'] } }),
    'a slip road that a related melding raised': north({ props: { sub: 'entrySlipRoadClosed' } }),
    'one direction, not which': north({ dir: undefined }),
    'an accident': north({ props: { cat: 'incident' } }),
    'not closed': north({ props: { imp: 'hinder' } }),
  };
  for (const [name, other] of Object.entries(cases)) assert.equal(marks(SOUTH(), other)[0], undefined, name);
});

test('not where the two only meet at a junction', () => {
  assert.deepEqual(marks(SOUTH(), item('B', [-4, 10.3])), [undefined, undefined], '300 m of 6 and of 14 km');
  assert.deepEqual(marks(SOUTH(), item('B', [-4, 10.7])), ['samen', 'samen'], '700 m');
  assert.deepEqual(marks(item('TUNNEL', [12.3, 12]), item('B', [12, 12.3])), ['samen', 'samen'], 'a tunnel of 300 m');
});

// The A2 at Maastricht, the weekend of 15 January 2027: the feed has one of its two tubes as two points, 3.9 km straight across.
// The map said "Dicht in één richting" for it, and the page of the A2 "in beide richtingen".
test('also when the feed draws one of them straight across the bends of the road', () => {
  const east = (metres) => metres / (111_320 * Math.cos((51.8 * Math.PI) / 180));
  /** The other carriageway with the bends of its road: [kilometre, metres beside the straight line]. */
  const bent = (...points) => {
    const way = item('RWS01_SP471191_D2', [points[0][0], points.at(-1)[0]]);
    const [[lon]] = way.geometry.coordinates;
    return { ...way, geometry: { type: 'LineString', coordinates: points.map(([km, metres]) => [lon + east(metres), 51.7 + km / 111.32]) } };
  };
  const straight = (ends = [14, 10]) => item('RWS01_SP471190_D2', ends);
  assert.deepEqual(marks(straight(), bent([10, 80], [11, 300], [11.5, 900], [14, 900])), ['samen', 'samen'], 'a quarter of it within 400 m');
  assert.deepEqual(marks(straight(), bent([10, 900], [13, 900])), [undefined, undefined], 'too far off to be the same road');
  assert.deepEqual(marks(straight(), bent([7, 80], [10.3, 80])), [undefined, undefined], 'they only meet at a junction');
  assert.deepEqual(marks(straight([10.9, 10]), bent([10, 350], [10.9, 350])), [undefined, undefined], 'a short line is where it says');
});

test('by the hours in which each of them works', () => {
  const nights = (...days) => ({ tl: days.map((d) => [`2027-01-${d}T20:00Z`, `2027-01-${d + 1}T04:00Z`, 'rijbaan']), props: { start: '2027-01-12T20:00Z', end: '2027-01-29T04:00Z', per: true } });
  const south = (...days) => item('S', [16, 10], nights(...days));
  const back = (...days) => item('N', [10, 16], nights(...days));
  assert.deepEqual(marks(south(13, 14), back(18, 19)), [undefined, undefined], 'in turn');
  assert.deepEqual(marks(south(13, 14, 18), back(18, 19)), [undefined, 'samen'], 'one night together: a third of the nights of the first, half of those of the second');
  const perNight = [18, 19, 20].map((day) => ({ ...back(day), id: `N${day}` }));
  assert.deepEqual(marks(south(18, 19, 20), ...perNight), ['samen', 'samen', 'samen', 'samen'], 'the other way has a melding for each night');
  assert.deepEqual(marks(south(18, 19, 20), perNight[0], { ...perNight[0], id: 'AGAIN' }), [undefined, 'samen', 'samen'], 'two for the same night are one night');
  const withTl = item('T', [10, 16], { tl: [['2027-01-15T20:00Z', '2027-01-18T04:00Z', 'hinder']], props: { per: true } });
  assert.deepEqual(marks(SOUTH(), withTl), [undefined, undefined], 'its timeline says hindrance in those hours');
});

test('not a closure of months for one weekend in which the other direction is shut too: the rest of the time it is open', () => {
  const since = item('NLRWS_0005607749', [14, 10], { from: 'Industriegebied Avelingen', to: 'Werkendam', props: { imp: 'dicht', start: '2026-12-18T13:16Z', end: undefined } });
  assert.deepEqual(marks(since, north()), [undefined, 'samen']);
});

test('a melding that shuts the road both ways says so itself: the map has no detail to read it from', () => {
  const own = (detail, props = {}) => marks(item('NDW03_631413', [0, 4], { from: 'Alphen a/d Rijn-Oost (N11)', to: 'Boskoop', ...detail, props: { road: 'N207', imp: 'dicht', ...props } }))[0];
  assert.equal(own({ gevolg: 'Weg dicht in beide richtingen' }), 'melding');
  assert.equal(own({ chk: [{ c: 'paar-beide', q: 'RWS01_A' }] }), 'melding');
  assert.equal(own({ chk: [{ c: 'tekst-beide', q: 'Weg in beide richtingen afgesloten' }] }), 'melding');
  assert.equal(own({ chk: [{ c: 'tekst-dicht', q: 'De N44 is in beide richtingen afgesloten.' }] }), 'melding');
  assert.equal(own({ chk: [{ c: 'tekst-dicht', q: 'De N7 is volledig afgesloten.' }] }), undefined, 'each direction had a melding with these words, for another night');
  assert.equal(own({ dir: undefined, chk: [{ c: 'tekst-dicht', q: 'De N7 is volledig afgesloten.' }] }), 'melding');
  assert.equal(own({}), undefined);
  assert.equal(own({ gevolg: 'Weg dicht in beide richtingen' }, { imp: 'hinder' }), undefined, 'not closed after all');
  assert.equal(own({ gevolg: 'Weg dicht in beide richtingen' }, { road: undefined }), undefined, 'a street: no direction is said of it, and there are thousands');
});
