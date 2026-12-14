/**
 * Unit tests for web/src/data/routing-geoapify.ts (the router for when the site carries ads) and
 * the provider choice in web/src/data/routing.ts. No network: the answers follow the GeoJSON
 * documented at apidocs.geoapify.com/docs/routing. Ported 9 Dec 2026 with Shrewsbury and Ashford
 * (Kent) as postcodes.io places them, and the M25 closures of the pipeline run of 1 Dec 2026.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routing, routingGeoapify } from './helpers/src.mjs';

const { buildGeoapifyUrl, geoapifyError, isGeoapify, parseGeoapifyResponse } = routingGeoapify;
const { RoutingError, routingProvider } = routing;

const ENDPOINT = 'https://api.geoapify.com/v1/routing?apiKey=test-key';
const FROM = { name: 'Shrewsbury', lon: -2.75433, lat: 52.70817 };
const TO = { name: 'Ashford, Kent', lon: 0.87109, lat: 51.14844 };

describe('provider', () => {
  it('recognises Geoapify by its host, FOSSGIS by its address, anything else as Valhalla', () => {
    assert.equal(isGeoapify(ENDPOINT), true);
    assert.equal(isGeoapify('not a url'), false);
    assert.equal(routingProvider(ENDPOINT), 'geoapify');
    assert.equal(routingProvider('https://valhalla1.openstreetmap.de/route'), 'fossgis');
    assert.equal(routingProvider('https://api.stadiamaps.com/route/v1?api_key=x'), 'valhalla');
  });
});

describe('buildGeoapifyUrl', () => {
  it('keeps the key and asks lat,lon waypoints for a car, in English', () => {
    const url = new URL(buildGeoapifyUrl(ENDPOINT, { from: FROM, to: TO, mode: 'car' }));
    assert.equal(url.searchParams.get('apiKey'), 'test-key');
    assert.equal(url.searchParams.get('waypoints'), '52.70817,-2.75433|51.14844,0.87109');
    assert.equal(url.searchParams.get('mode'), 'drive');
    // Metres internally; the site writes miles (data/words.ts distanceWords).
    assert.equal(url.searchParams.get('units'), 'metric');
    assert.equal(url.searchParams.get('lang'), 'en');
    assert.equal(url.searchParams.has('avoid'), false);
  });

  it('maps lorry and bicycle and lists the points to avoid', () => {
    const lorry = new URL(buildGeoapifyUrl(ENDPOINT, { from: FROM, to: TO, mode: 'lorry', avoid: [[-0.26844, 51.28489], [0.21568, 51.63792]] }));
    assert.equal(lorry.searchParams.get('mode'), 'truck');
    assert.equal(lorry.searchParams.get('avoid'), 'location:51.28489,-0.26844|location:51.63792,0.21568');
    assert.equal(new URL(buildGeoapifyUrl(ENDPOINT, { from: FROM, to: TO, mode: 'bicycle' })).searchParams.get('mode'), 'bicycle');
  });
});

describe('parseGeoapifyResponse', () => {
  const feature = (coordinates, props = {}) => ({
    type: 'Feature',
    properties: { distance: 53076, distance_units: 'meters', time: 2543.2, ...props },
    geometry: { type: 'MultiLineString', coordinates },
  });

  it('joins the legs, keeps lon,lat and reads metres and seconds', () => {
    const json = { type: 'FeatureCollection', features: [feature([[[-2.75, 52.71], [-1.9, 52.48]], [[-1.9, 52.48], [0.87, 51.15]]])] };
    assert.deepEqual(parseGeoapifyResponse(json), [{ coords: [[-2.75, 52.71], [-1.9, 52.48], [0.87, 51.15]], distanceM: 53076, durationS: 2543 }]);
  });

  it('converts miles when the answer says so', () => {
    const json = { features: [feature([[[-2.75, 52.71], [0.87, 51.15]]], { distance: 10, distance_units: 'miles' })] };
    assert.equal(parseGeoapifyResponse(json)[0].distanceM, 16093);
  });

  it('drops a route with points far outside Great Britain or broken numbers', () => {
    assert.throws(() => parseGeoapifyResponse({ features: [feature([[[-2.75, 52.71], [4.97, 51.77]]])] }), (e) => e instanceof RoutingError, 'a point in the Netherlands');
    assert.throws(() => parseGeoapifyResponse({ features: [feature([[[-2.75, 52.71], [0.87, 51.15]]], { time: 'x' })] }), (e) => e instanceof RoutingError);
    assert.throws(() => parseGeoapifyResponse({ error: 'x' }), (e) => e.kind === 'failed');
  });
});

describe('geoapifyError', () => {
  it('tells "no route" apart from a broken service', () => {
    assert.equal(geoapifyError(400, { statusCode: 400, error: 'Bad Request', message: 'No path could be found for input' }).kind, 'none');
    assert.equal(geoapifyError(400, { message: 'Invalid waypoints' }).kind, 'failed');
    assert.equal(geoapifyError(401, null).message, "The route planner refuses this site's key.");
    assert.equal(geoapifyError(429, null).message, 'The route planner is busy. Please try again in a moment.');
    assert.equal(geoapifyError(400, { message: 'No path could be found for input' }).message, 'No route found between these places.');
    assert.equal(geoapifyError(500, null).kind, 'failed');
  });
});
