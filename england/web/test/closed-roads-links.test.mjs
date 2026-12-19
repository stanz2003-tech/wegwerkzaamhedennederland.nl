/**
 * "Motorways closed now: [M1] [M25] …": each badge leads straight to the road page (one tap to
 * the answer per day, every notice, the questions), carrying the map's moment. When the page
 * manifest is not there (yet), a badge stays the button that opens road mode on the map.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closedRoads } from './helpers/src.mjs';

const fakeEl = () => ({ hidden: true, innerHTML: '' });
const ROADS = [
  { road: 'M25', level: 'dicht' },
  { road: 'A1(M)', level: 'rijbaan' },
];

describe('closed motorway badges', () => {
  it('link each badge to its road page when the page exists', () => {
    const el = fakeEl();
    closedRoads.renderClosedRoads(el, ROADS, 'now', false, (road) => `/road/${road.toLowerCase().replace('(m)', '-m')}/?day=2026-12-01`);
    assert.equal(el.hidden, false);
    assert.match(el.innerHTML, /<a class="closed-roads__btn" href="\/road\/m25\/\?day=2026-12-01"/);
    assert.match(el.innerHTML, /<a class="closed-roads__btn" href="\/road\/a1-m\/\?day=2026-12-01"/);
    assert.match(el.innerHTML, /aria-label="M25: road closed\. Go to the M25 page"/);
    assert.match(el.innerHTML, /aria-label="A1\(M\): closed in one direction\. Go to the A1\(M\) page"/);
    assert.match(el.innerHTML, /<p class="closed-roads__lead" id="closed-roads-lead">Motorways closed now:<\/p>/);
    assert.doesNotMatch(el.innerHTML, /<button/);
  });

  it('gives every badge the motorway colours, A1(M) included', () => {
    const el = fakeEl();
    closedRoads.renderClosedRoads(el, ROADS, 'now', false);
    assert.equal((el.innerHTML.match(/badge badge--m /g) ?? []).length, 2);
  });

  it('keeps the road-mode button for a road without a known page', () => {
    const el = fakeEl();
    closedRoads.renderClosedRoads(el, ROADS, 'now', false, (road) => (road === 'M25' ? '/road/m25/' : null));
    assert.match(el.innerHTML, /<a class="closed-roads__btn" href="\/road\/m25\/"/);
    assert.match(el.innerHTML, /<button type="button" class="closed-roads__btn" data-road="A1\(M\)"/);
  });

  it('keeps buttons when no page lookup is given (manifest not loaded)', () => {
    const el = fakeEl();
    const spoken = closedRoads.renderClosedRoads(el, ROADS, 'now', true);
    assert.equal((el.innerHTML.match(/<button type="button" class="closed-roads__btn"/g) ?? []).length, 2);
    assert.doesNotMatch(el.innerHTML, /<a class="closed-roads__btn"/);
    assert.match(el.innerHTML, /and more/);
    assert.equal(spoken, 'Motorways closed now: M25, A1(M) and more.');
  });

  it('escapes the href', () => {
    const el = fakeEl();
    closedRoads.renderClosedRoads(el, [{ road: 'M25', level: 'dicht' }], 'now', false, () => '/road/m25/?day=2026-11-20&part=night');
    assert.match(el.innerHTML, /href="\/road\/m25\/\?day=2026-11-20&amp;part=night"/);
  });

  it('hides itself without a closed motorway: silence is no claim that the roads are open', () => {
    const el = { hidden: false, innerHTML: 'old' };
    assert.equal(closedRoads.renderClosedRoads(el, [], 'now', false), null);
    assert.equal(el.hidden, true);
    assert.equal(el.innerHTML, '');
  });
});
