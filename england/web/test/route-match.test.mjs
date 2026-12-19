/**
 * Unit tests for web/src/data/route-match.ts: which items lie ON a route, which only beside it
 * (the other carriageway), and which merely cross or touch it.
 *
 * Geometry: a straight route eastwards along latitude 52.33 from lon -0.20 to lon -0.15 (~3.4 km,
 * the latitude of the A14 near Huntingdon). Driving east, LEFT is north and RIGHT is south.
 * Traffic in Britain keeps left, so the opposite carriageway lies to the RIGHT (south) of the
 * route: ported from the Dutch test (right-hand traffic, other carriageway left) on 9 Dec 2026.
 * 1 m north ≈ 0.000009° of latitude.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routeMatch } from './helpers/src.mjs';

const { AVOID_SPACING_M, MAX_AVOID_POINTS, avoidPoints, createRouteMatcher, deviatingPoints, matchRoute, pointAlong, sideOf } = routeMatch;

const LAT = 52.33;
const M_LAT = 1 / 110_574;
/** Longitude `d` thousandths of a degree east of the route's start. */
const x = (d) => -0.2 + d * 0.001;
const ROUTE = Array.from({ length: 51 }, (_, i) => [x(i), LAT]);
const north = (m) => LAT + m * M_LAT;
const line = (id, coords) => ({ properties: { id }, geometry: { type: 'LineString', coordinates: coords } });
const point = (id, c) => ({ properties: { id }, geometry: { type: 'Point', coordinates: c } });

describe('matchRoute', () => {
  it('finds a closure that lies on the route, with its position along it', () => {
    const [m] = matchRoute(ROUTE, [line('on', [[x(10), LAT], [x(20), LAT]])]);
    assert.equal(m?.id, 'on');
    assert.equal(m?.side, 'on');
    // 0.01° of longitude at 52.33°N is ~680 m.
    assert.ok(Math.abs(m.fromM - 680) < 20, `fromM ${m.fromM}`);
    assert.ok(Math.abs(m.toM - 1360) < 20, `toM ${m.toM}`);
  });

  it('reports the other carriageway (15 m to the right, keep-left traffic) as `beside`, not as on the route', () => {
    const [m] = matchRoute(ROUTE, [line('other', [[x(10), north(-15)], [x(20), north(-15)]])]);
    assert.equal(m?.side, 'beside');
  });

  it('keeps a line 15 m to the LEFT on the route: in Britain the other direction never lies left', () => {
    const [m] = matchRoute(ROUTE, [line('left', [[x(10), north(15)], [x(20), north(15)]])]);
    assert.equal(m?.side, 'on');
  });

  it('finds a long line whose vertices all lie outside a short route', () => {
    const short = [[x(20), LAT], [x(21), LAT]];
    assert.equal(matchRoute(short, [line('long', [[x(0), LAT], [x(50), LAT]])])[0]?.id, 'long');
  });

  it('keeps a line that wanders across the route as `on`: unclear counts as on it', () => {
    const zigzag = Array.from({ length: 11 }, (_, i) => [x(10 + i), north(i % 2 === 0 ? 10 : -10)]);
    assert.equal(matchRoute(ROUTE, [line('zig', zigzag)])[0]?.side, 'on');
  });

  it('ignores a parallel road further away than the corridor', () => {
    assert.deepEqual(matchRoute(ROUTE, [line('far', [[x(10), north(-40)], [x(20), north(-40)]])]), []);
  });

  it('ignores a road the route crosses (a closed street under a motorway bridge)', () => {
    assert.deepEqual(matchRoute(ROUTE, [line('cross', [[x(20), north(-300)], [x(20), north(300)]])]), []);
  });

  it('ignores a long road that only touches the route for a few metres', () => {
    const touching = [[x(-10), LAT], [x(0.5), LAT], [x(0.5), north(400)]];
    assert.deepEqual(matchRoute(ROUTE, [line('touch', touching)]), []);
  });

  it('matches a short closure that lies wholly on the route', () => {
    assert.equal(matchRoute(ROUTE, [line('short', [[x(30), LAT], [x(30.6), LAT]])])[0]?.id, 'short');
  });

  it('matches a point within 30 m and not one further away', () => {
    const hits = matchRoute(ROUTE, [point('near', [x(25), north(20)]), point('away', [x(25), north(60)])]);
    assert.deepEqual(hits.map((h) => h.id), ['near']);
  });

  it('reads MultiLineStrings and returns the matches in driving order', () => {
    const multi = { properties: { id: 'multi' }, geometry: { type: 'MultiLineString', coordinates: [[[x(40), LAT], [x(45), LAT]]] } };
    const hits = matchRoute(ROUTE, [multi, line('first', [[x(5), LAT], [x(10), LAT]])]);
    assert.deepEqual(hits.map((h) => h.id), ['first', 'multi']);
  });

  it('returns nothing for a route without length', () => {
    assert.deepEqual(matchRoute([[x(0), LAT]], [line('x', [[x(0), LAT], [x(10), LAT]])]), []);
  });
});

describe('createRouteMatcher', () => {
  it('matches an item once, and again when its geometry changes (a growing queue)', () => {
    const match = createRouteMatcher(ROUTE);
    assert.equal(match([line('q', [[x(10), north(500)], [x(20), north(500)]])]).length, 0);
    assert.equal(match([line('q', [[x(10), north(500)], [x(20), north(500)]])]).length, 0);
    assert.equal(match([line('q', [[x(10), LAT], [x(20), LAT]])]).length, 1);
  });
});

describe('sideOf', () => {
  it('is `beside` only when nearly everything keeps to the right (the other carriageway)', () => {
    assert.equal(sideOf(100, 100), 'beside');
    assert.equal(sideOf(100, 80), 'beside');
    assert.equal(sideOf(100, 70), 'on');
    assert.equal(sideOf(0, 0), 'on');
  });
});

describe('avoidPoints', () => {
  it('puts one point on the route in the middle of a short stretch', () => {
    const [p] = avoidPoints(ROUTE, [{ id: 'a', side: 'on', fromM: 680, toM: 1360, alongM: 680 }]);
    assert.ok(Math.abs(p[1] - LAT) < 1e-5);
    assert.ok(Math.abs(p[0] - x(15)) < 1e-4, `lon ${p[0]}`);
  });

  it('spreads points over a long stretch so the router cannot join it halfway', () => {
    const pts = avoidPoints(ROUTE, [{ id: 'a', side: 'on', fromM: 0, toM: 3400, alongM: 3400 }]);
    assert.equal(pts.length, Math.floor(3400 / AVOID_SPACING_M) + 1);
  });

  it('caps the number of points', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: String(i), side: 'on', fromM: i * 10, toM: i * 10, alongM: 0 }));
    assert.equal(avoidPoints(ROUTE, many).length, MAX_AVOID_POINTS);
  });
});

describe('pointAlong', () => {
  it('walks the route in metres and stops at its end', () => {
    assert.deepEqual(pointAlong(ROUTE, 0), [x(0), LAT]);
    const end = pointAlong(ROUTE, 1e9);
    assert.ok(Math.abs(end[0] - x(50)) < 1e-9);
  });
});

describe('deviatingPoints', () => {
  it('picks via points on the stretch where a detour leaves the fastest route', () => {
    const detour = [[x(0), LAT], [x(10), LAT], [x(15), north(1000)], [x(30), north(1000)], [x(35), LAT], [x(50), LAT]];
    const pts = deviatingPoints(detour, ROUTE);
    assert.ok(pts.length >= 1 && pts.length <= 3);
    for (const [, lat] of pts) assert.ok(lat > north(500), 'every via point lies on the detour itself');
  });

  it('gives none for the same route', () => {
    assert.deepEqual(deviatingPoints(ROUTE, ROUTE), []);
  });
});
