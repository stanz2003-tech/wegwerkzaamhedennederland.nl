/**
 * The map on a gemeente / plaats page frames the gemeente (web/src/data/place-view.ts).
 *
 * Why this file exists: on 21 Dec 2026 the Altena page map sat on a fixed centre at zoom 11, and
 * the view was dominated by an A27 job that runs 20 km on to Gorinchem, while the street closures
 * in the gemeente were hard to find. The map now fits the middle of every melding instead.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './helpers/src.mjs';

const { placeBbox } = await import(new URL('../src/data/place-view.ts', import.meta.url).href);

const line = (id, coords) => ({ type: 'Feature', properties: { id }, geometry: { type: 'LineString', coordinates: coords } });
const pt = (id, lon, lat) => ({ type: 'Feature', properties: { id }, geometry: { type: 'Point', coordinates: [lon, lat] } });

describe('placeBbox', () => {
  it('fits the middle of each melding, so a long road job does not drag the view away', () => {
    const items = [
      // A27 Hooipolder → Gorinchem: its far end (51.86) lies well outside Altena.
      line('a27', [[4.93, 51.69], [4.95, 51.75], [4.96, 51.78], [4.97, 51.86]]),
      pt('werkendam', 4.887, 51.81),
      pt('andel', 5.06, 51.78),
      pt('hank', 4.9, 51.73),
    ];
    const [w, s, e, n] = placeBbox(items);
    assert.ok(n < 51.84, `north edge ${n} reaches the far end of the A27`);
    assert.ok(w <= 4.887 && e >= 5.06 && s <= 51.73);
  });

  it('pads a single melding to a usable box', () => {
    const [w, s, e, n] = placeBbox([pt('x', 5.0, 52.0)]);
    assert.ok(e - w >= 0.02 - 1e-9 && n - s >= 0.02 - 1e-9);
  });

  it('gives null without meldingen', () => {
    assert.equal(placeBbox([]), null);
  });
});
