/**
 * Unit tests for the pure parts of web/src/data/routing.ts: the Valhalla request body, the
 * polyline decoder and the response parser (no network). Ported 9 Dec 2026: Shrewsbury and
 * Ashford (Kent) as postcodes.io places them; the point to avoid is the M25 closure between
 * Jct 9 and Jct 8 (National Highways, pipeline run 1 Dec 2026).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routing } from './helpers/src.mjs';

const { MAX_ALTERNATES, RoutingError, buildRouteBody, decodePolyline6, parseRouteResponse } = routing;

/** Google's polyline algorithm at precision 6 — the encoder Valhalla uses. */
function encode6(coords) {
  let out = '';
  let pLat = 0;
  let pLon = 0;
  const enc = (v) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    return s + String.fromCharCode(n + 63);
  };
  for (const [lon, lat] of coords) {
    const la = Math.round(lat * 1e6);
    const lo = Math.round(lon * 1e6);
    out += enc(la - pLat) + enc(lo - pLon);
    pLat = la;
    pLon = lo;
  }
  return out;
}

const FROM = { name: 'Shrewsbury', lon: -2.75433, lat: 52.70817 };
const TO = { name: 'Ashford, Kent', lon: 0.87109, lat: 51.14844 };
const M25_J9_J8 = [-0.26844, 51.28489];

describe('buildRouteBody', () => {
  it('asks for a car route without turn-by-turn text, in British English', () => {
    const body = buildRouteBody({ from: FROM, to: TO, mode: 'car' });
    assert.equal(body.costing, 'auto');
    assert.equal(body.directions_type, 'none');
    assert.equal(body.language, 'en-GB');
    // Kilometres only set the unit of summary.length; the parser turns it into metres.
    assert.equal(body.units, 'kilometers');
    assert.deepEqual(body.locations[0], { lat: 52.70817, lon: -2.75433, type: 'break' });
    assert.equal('alternates' in body, false);
    assert.equal('exclude_locations' in body, false);
  });

  it('maps the vehicle modes to Valhalla costings', () => {
    assert.equal(buildRouteBody({ from: FROM, to: TO, mode: 'lorry' }).costing, 'truck');
    assert.equal(buildRouteBody({ from: FROM, to: TO, mode: 'bicycle' }).costing, 'bicycle');
  });

  it('caps the alternates and passes the points to avoid as lat/lon', () => {
    const body = buildRouteBody({ from: FROM, to: TO, mode: 'car', alternates: 9, avoid: [M25_J9_J8] });
    assert.equal(body.alternates, MAX_ALTERNATES);
    assert.deepEqual(body.exclude_locations, [{ lat: 51.28489, lon: -0.26844 }]);
  });
});

describe('decodePolyline6', () => {
  it('round-trips coordinates at six decimals', () => {
    const coords = [[-2.75433, 52.70817], [-1.890123, 52.48], [0.87109, 51.14844]];
    assert.deepEqual(decodePolyline6(encode6(coords)), coords);
  });

  it('stops at a truncated string instead of inventing a point', () => {
    const s = encode6([[-2.7, 52.7], [-2.6, 52.6]]);
    assert.equal(decodePolyline6(s.slice(0, -2)).length, 1);
  });
});

describe('parseRouteResponse', () => {
  const trip = (coords, km, s) => ({ legs: [{ shape: encode6(coords) }], summary: { length: km, time: s } });

  it('returns the main trip first, then the alternates', () => {
    const json = { trip: trip([[-2.75, 52.7], [-2.6, 52.6]], 12.3, 900), alternates: [{ trip: trip([[-2.75, 52.7], [-2.5, 52.6]], 15, 1000) }] };
    const routes = parseRouteResponse(json);
    assert.equal(routes.length, 2);
    assert.deepEqual(routes[0], { coords: [[-2.75, 52.7], [-2.6, 52.6]], distanceM: 12300, durationS: 900 });
    assert.equal(routes[1].distanceM, 15000);
  });

  it('joins the legs of a trip without repeating the shared point', () => {
    const json = { trip: { legs: [{ shape: encode6([[-2.7, 52.7], [-2.6, 52.7]]) }, { shape: encode6([[-2.6, 52.7], [-2.5, 52.7]]) }], summary: { length: 2, time: 60 } } };
    assert.equal(parseRouteResponse(json)[0].coords.length, 3);
  });

  it('turns "no path" into a RoutingError of kind none', () => {
    assert.throws(
      () => parseRouteResponse({ error_code: 442, error: 'No path could be found for input' }),
      (err) => err instanceof RoutingError && err.kind === 'none' && err.message === 'No route found between these places.',
    );
  });

  it('turns other errors and garbage into kind failed', () => {
    assert.throws(() => parseRouteResponse({ error_code: 500, error: 'boom' }), (err) => err.kind === 'failed' && err.message === 'The route planner returned an error.');
    assert.throws(() => parseRouteResponse(null), (err) => err.kind === 'failed');
    assert.throws(() => parseRouteResponse({ trip: { legs: [{ shape: 42 }], summary: { length: 1, time: 1 } } }), (err) => err.kind === 'failed');
  });
});

describe('route bounds (Great Britain)', () => {
  it('drops a Valhalla route with a point far abroad, keeps one that crosses into Scotland', () => {
    const abroad = { trip: { legs: [{ shape: encode6([[-2.7, 52.7], [4.97, 51.77]]) }], summary: { length: 2, time: 60 } } };
    assert.throws(() => parseRouteResponse(abroad), (err) => err.kind === 'failed');
    const scotland = { trip: { legs: [{ shape: encode6([[-2.0, 55.77], [-3.19, 55.95]]) }], summary: { length: 60, time: 3600 } } };
    assert.equal(parseRouteResponse(scotland).length, 1);
  });
});
