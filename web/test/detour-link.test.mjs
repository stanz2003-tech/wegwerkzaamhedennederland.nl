/**
 * The published detour route (data/detour.ts): whom it is for and how Google Maps should open it.
 * On 2026-12-24 109 of the 1,839 closures for cars with a route only had one for cyclists, lorries
 * or buses, and the site opened it as a route for the car (pipeline/src/detour.js `detourVeh`).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detour, uiDetail } from './helpers/src.mjs';

const { detourRoute, detourMapsUrl } = detour;
const LINE = [[5.0, 52.0], [5.1, 52.1], [5.2, 52.2]];

describe('the detour route of a melding', () => {
  it('is a car route when the publisher names nobody', () => {
    const r = detourRoute({ detourGeom: LINE });
    assert.equal(r.label, 'Omleiding in Google Maps');
    assert.equal(r.audience, null);
    assert.match(r.href, /&travelmode=driving$/);
  });

  it('for cyclists opens the cycling route and says so', () => {
    const r = detourRoute({ detourGeom: LINE, detourVeh: ['bicycle'] });
    assert.equal(r.audience, 'fietsers');
    assert.equal(r.label, 'Omleiding voor fietsers in Google Maps');
    assert.match(r.href, /&travelmode=bicycling$/);
    assert.equal(detourRoute({ detourGeom: LINE, detourVeh: ['bicycle', 'moped'] }).audience, 'fietsers');
  });

  it('for lorries or a mix of others names them and never the car', () => {
    const lorry = detourRoute({ detourGeom: LINE, detourVeh: ['lorry'] });
    assert.equal(lorry.label, 'Omleiding voor vrachtverkeer in Google Maps');
    assert.match(lorry.href, /&travelmode=driving$/);
    assert.equal(detourRoute({ detourGeom: LINE, detourVeh: ['lorry', 'bicycle'] }).audience, 'ander verkeer');
  });

  it('is null without a usable line', () => {
    assert.equal(detourRoute({}), null);
    assert.equal(detourRoute(null), null);
    assert.equal(detourRoute({ detourGeom: [[5, 52]] }), null);
    assert.equal(detourRoute({ detourGeom: [null, [6.1, 52.4]] }), null);
    assert.equal(detourRoute({ detourGeom: [[5, 52], ['x', 52.4]] }), null);
  });

  it('keeps the link of the map card', () => {
    assert.equal(uiDetail.detourMapsUrl, detourMapsUrl);
    assert.equal(detourRoute({ detourGeom: LINE }).href, detourMapsUrl(LINE));
  });
});
