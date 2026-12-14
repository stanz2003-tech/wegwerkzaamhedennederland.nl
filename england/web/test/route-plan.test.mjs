/**
 * Unit tests for web/src/data/route-plan.ts with a fake router: a closure on the fastest route
 * makes the planner ask for a route round it and recommend that one; a closure that is not for
 * the chosen vehicle does not; when there is no way round, the plan says so.
 *
 * Ported 9 Dec 2026. The closure carries the properties of a real National Highways closure of
 * the pipeline run of 1 Dec 2026 (NH-00380018-027-A38, A38 Streethay to Fradley, both directions)
 * on a straight test road at that latitude: east along 52.69 from lon -1.80 to -1.75. Traffic
 * keeps left, so the other carriageway lies to the right (south) of the route.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routePlan, routing, verdict } from './helpers/src.mjs';

const { assessRoute, planRoutes, rankRoutes, sameRoute, tripWhen } = routePlan;
const { RoutingError } = routing;
/** The default (car) mode; verdict.ts renames the modes to car | lorry | bicycle (decision 9 Dec 2026). */
const CAR = verdict?.DEFAULT_VEHICLE_MODE;
const WAIT_FOR_MODES = verdict?.isVehicleMode?.('lorry') !== true && 'waits for the car | lorry | bicycle rename in verdict.ts';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const LAT = 52.69;
/** Longitude `d` thousandths of a degree east of the start. */
const x = (d) => -1.8 + d * 0.001;
const FROM = { name: 'Streethay', lon: x(0), lat: LAT };
const TO = { name: 'Fradley', lon: x(50), lat: LAT };

const straight = (lat) => Array.from({ length: 51 }, (_, i) => [x(i), lat]);
/** Fast: straight east. Detour: up 1 km, east, down again. */
const FAST = { coords: straight(LAT), distanceM: 3400, durationS: 1000 };
const DETOUR = { coords: [[x(0), LAT], ...straight(LAT + 0.01), [x(50), LAT]], distanceM: 5600, durationS: 1300 };

const closure = (over = {}) => ({
  type: 'Feature',
  id: over.id ?? 'NH-00380018-027-A38',
  properties: {
    id: 'NH-00380018-027-A38',
    cat: 'afsluiting',
    sub: 'roadClosed',
    sev: 4,
    title: 'A38 both directions Streethay (Cappers Lane Jct) to Fradley',
    road: 'A38',
    roadType: 'A',
    gemeente: 'Staffordshire',
    prov: 'West Midlands',
    start: '2026-09-01T07:00:00Z',
    end: '2027-04-29T23:00:00Z',
    closed: true,
    src: 'National Highways',
    imp: 'dicht',
    ...over,
  },
  geometry: { type: 'LineString', coordinates: [[x(20), LAT], [x(30), LAT]] },
});

function fakeRouter(answers) {
  const calls = [];
  return {
    calls,
    route: async (req) => {
      calls.push(req);
      const next = answers[calls.length - 1];
      if (next instanceof Error) throw next;
      return next ?? [];
    },
  };
}

const question = (over = {}) => ({ from: FROM, to: TO, mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW, ...over });
const deps = (router, items) => ({ route: router.route, items: () => items, details: async () => new Map() });

describe('planRoutes', () => {
  it('asks for a route round a closure on the fastest route and recommends it', async () => {
    const router = fakeRouter([[FAST], [DETOUR]]);
    const plan = await planRoutes(question(), deps(router, [closure()]));
    assert.equal(router.calls.length, 2);
    assert.equal(router.calls[0].alternates, 2);
    const avoid = router.calls[1].avoid;
    assert.ok(avoid.length >= 1);
    for (const [lon, lat] of avoid) {
      assert.ok(lon >= x(20) && lon <= x(30), `avoid point ${lon} lies on the closure`);
      assert.ok(Math.abs(lat - LAT) < 1e-5);
    }
    assert.deepEqual(plan.routes.map((r) => r.option.durationS), [1000, 1300]);
    assert.equal(plan.routes[0].answer.level, 'dicht');
    assert.equal(plan.routes[0].blockers.length, 1);
    assert.equal(plan.routes[1].avoiding, true);
    assert.equal(plan.recommended, 1);
    assert.equal(plan.noClearRoute, false);
  });

  it('does not detour for a closure that is not for the chosen vehicle', async () => {
    const router = fakeRouter([[FAST]]);
    const plan = await planRoutes(question(), deps(router, [closure({ veh: ['lorry'] })]));
    assert.equal(router.calls.length, 1);
    assert.equal(plan.recommended, 0);
    assert.equal(plan.routes[0].blockers.length, 0);
  });

  it('a lorry driver does get the detour for that closure', { skip: WAIT_FOR_MODES }, async () => {
    const router = fakeRouter([[FAST], [DETOUR]]);
    const plan = await planRoutes(question({ mode: 'lorry' }), deps(router, [closure({ veh: ['lorry'] })]));
    assert.equal(router.calls.length, 2);
    assert.equal(plan.recommended, 1);
  });

  it('says so when there is no way round', async () => {
    const router = fakeRouter([[FAST], new RoutingError('No route found between these places.', 'none')]);
    const plan = await planRoutes(question(), deps(router, [closure()]));
    assert.equal(plan.routes.length, 1);
    assert.equal(plan.noClearRoute, true);
    assert.equal(plan.recommended, 0);
  });

  it('passes a technical router failure on', async () => {
    const router = fakeRouter([new RoutingError('The route planner returned an error.', 'failed')]);
    await assert.rejects(planRoutes(question(), deps(router, [])), (err) => err.kind === 'failed');
  });

  it('asks the details of the items on the routes only', async () => {
    const router = fakeRouter([[FAST], [DETOUR]]);
    const asked = [];
    const far = { ...closure({ id: 'far' }), geometry: { type: 'LineString', coordinates: [[-1.0, 53.0], [-0.99, 53.0]] } };
    await planRoutes(question(), { route: router.route, items: () => [closure(), far], details: async (ids) => (asked.push(...ids), new Map()) });
    assert.deepEqual([...new Set(asked)], ['NH-00380018-027-A38']);
  });
});

describe('the trip window', () => {
  it('runs from departure to arrival for a moment question', () => {
    assert.deepEqual(tripWhen({ kind: 'moment', at: NOW }, 1200), { kind: 'window', from: NOW, to: NOW + 1_200_000 });
  });

  it('keeps a window question as it is', () => {
    const w = { kind: 'window', from: NOW, to: NOW + 86_400_000 };
    assert.equal(tripWhen(w, 1200), w);
  });

  it('counts a closure that starts while you are on the road', () => {
    const later = closure({ start: new Date(NOW + 10 * 60_000).toISOString().slice(0, 16) + 'Z' });
    const assessed = assessRoute(FAST, [later], new Map(), { mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW });
    assert.equal(assessed.answer.level, 'dicht');
    // …but not one that starts after you arrived.
    const after = closure({ start: new Date(NOW + 30 * 60_000).toISOString().slice(0, 16) + 'Z' });
    assert.equal(assessRoute(FAST, [after], new Map(), { mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW }).answer.level, null);
  });

  it('does not count the other carriageway: 15 m to the right in keep-left traffic', () => {
    const south = LAT - 15 / 110_574;
    const other = { ...closure(), geometry: { type: 'LineString', coordinates: [[x(20), south], [x(30), south]] } };
    const assessed = assessRoute(FAST, [other], new Map(), { mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW });
    assert.equal(assessed.answer.level, null);
    assert.equal(assessed.beside.length, 1);
    // The same line 15 m to the left is this carriageway drawn a little off: it counts.
    const north = LAT + 15 / 110_574;
    const own = { ...closure(), geometry: { type: 'LineString', coordinates: [[x(20), north], [x(30), north]] } };
    assert.equal(assessRoute(FAST, [own], new Map(), { mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW }).answer.level, 'dicht');
  });

  it('a carriageway closure (rijbaan) on the route blocks it too', () => {
    const m62 = closure({ id: 'NH-00386807-003-M62', sub: 'carriagewayClosures', sev: 3, title: 'M62 eastbound Jct 34 to Jct 35, M18 southbound Jct 7', road: 'M62', roadType: 'M', imp: 'rijbaan' });
    const assessed = assessRoute(FAST, [{ ...m62, id: 'NH-00386807-003-M62' }], new Map(), { mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW });
    assert.equal(assessed.blockers.length, 1);
  });
});

describe('rankRoutes', () => {
  const q = { mode: CAR, when: { kind: 'moment', at: NOW }, now: NOW };

  it('merges two copies of one route and keeps the one without a closure', () => {
    const blocked = assessRoute(FAST, [closure()], new Map(), q);
    const clear = { ...assessRoute(FAST, [], new Map(), q), avoiding: true };
    const plan = rankRoutes([blocked, clear]);
    assert.equal(plan.routes.length, 1);
    assert.equal(plan.routes[0].blockers.length, 0);
  });

  it('recognises the same route within rounding', () => {
    assert.equal(sameRoute(FAST, { ...FAST, distanceM: 3410, durationS: 1005 }), true);
    assert.equal(sameRoute(FAST, DETOUR), false);
  });
});
