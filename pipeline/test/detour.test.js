import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DETOUR_MAX_POINTS, detourGeomOf, detourOf, douglasPeucker, leadsAround, simplifyDetour, thinUniform } from '../src/detour.js';
import { NL_BBOX } from '../src/geometry.js';
import { mergeSituation } from '../src/merge.js';
import { parseFixture, parseSnippet } from './helpers.js';

const rounded5 = (n) => n === Math.round(n * 1e5) / 1e5;

test('parse: alternativeRoute lands on the rerouting record as detourLine ([lon, lat]), never in locs', async () => {
  const s = await parseFixture('rijbaan_omleiding.xml');
  const rerouting = s.recs.filter((r) => r.type === 'ReroutingManagement');
  assert.equal(rerouting.length, 1);
  const line = rerouting[0].detourLine;
  assert.ok(Array.isArray(line) && line.length > DETOUR_MAX_POINTS, 'the raw route has more than 12 points');
  for (const [lon, lat] of line) assert.ok(lon > 3 && lon < 8 && lat > 50 && lat < 54, `lat-first posList not swapped: ${lon},${lat}`);
  // the location of the rerouting record itself stays a point (where the detour starts), not the route
  assert.ok(rerouting[0].locs.every((l) => l.kind !== 'line'));
  for (const r of s.recs) if (r.type !== 'ReroutingManagement') assert.equal(r.detourLine, undefined);
});

test('parse: an itinerary of several parts is concatenated in index order; single points count too', async () => {
  const snippet = `<sit:situation id="T1"><sit:situationRecord xsi:type="sit:ReroutingManagement" id="T1_R"><sit:alternativeRoute xsi:type="loc:ItineraryByIndexedLocations">
    <loc:locationContainedInItinerary index="1"><loc:location xsi:type="loc:LinearLocation"><loc:gmlLineString><loc:posList>52.2 5.2 52.3 5.3</loc:posList></loc:gmlLineString></loc:location></loc:locationContainedInItinerary>
    <loc:locationContainedInItinerary index="0"><loc:location xsi:type="loc:PointLocation"><loc:pointByCoordinates><loc:pointCoordinates><loc:latitude>52.1</loc:latitude><loc:longitude>5.1</loc:longitude></loc:pointCoordinates></loc:pointByCoordinates></loc:location></loc:locationContainedInItinerary>
    </sit:alternativeRoute></sit:situationRecord>
    <sit:situationRecord xsi:type="sit:ReroutingManagement" id="T1_S"><sit:alternativeRoute xsi:type="loc:PointLocation"><loc:pointByCoordinates><loc:pointCoordinates><loc:latitude>52.1</loc:latitude><loc:longitude>5.1</loc:longitude></loc:pointCoordinates></loc:pointByCoordinates></sit:alternativeRoute></sit:situationRecord>
    </sit:situation>`;
  const [s] = await parseSnippet(snippet);
  assert.deepEqual(s.recs[0].detourLine, [
    [5.1, 52.1],
    [5.2, 52.2],
    [5.3, 52.3],
  ]);
  assert.equal(s.recs[1].detourLine, undefined, 'a single point is not a route');
});

test('detourGeomOf: first rerouting record with a usable route, at most 12 points, 5 decimals, first/last kept', async () => {
  const s = await parseFixture('rws_initial.xml');
  const rerouting = s.recs.filter((r) => r.type === 'ReroutingManagement');
  const first = rerouting.find((r) => r.detourLine);
  assert.ok(first && first.detourLine.length > 12);
  const geom = detourGeomOf(s.recs);
  assert.ok(geom && geom.length >= 2 && geom.length <= DETOUR_MAX_POINTS, `got ${geom?.length} points`);
  for (const [lon, lat] of geom) {
    assert.ok(rounded5(lon) && rounded5(lat), `not 5 decimals: ${lon},${lat}`);
    assert.ok(lon >= NL_BBOX[0] && lon <= NL_BBOX[2] && lat >= NL_BBOX[1] && lat <= NL_BBOX[3]);
  }
  const raw = first.detourLine;
  assert.deepEqual(geom[0], [Math.round(raw[0][0] * 1e5) / 1e5, Math.round(raw[0][1] * 1e5) / 1e5]);
  assert.deepEqual(geom.at(-1), [Math.round(raw.at(-1)[0] * 1e5) / 1e5, Math.round(raw.at(-1)[1] * 1e5) / 1e5]);
  // merge carries it on; records without a route give nothing
  assert.deepEqual(mergeSituation(s).detourRoutes[0].line, geom);
  assert.equal(detourGeomOf([{ type: 'ReroutingManagement' }, { type: 'MaintenanceWorks', detourLine: [[5, 52], [5.1, 52.1]] }]), undefined);
  assert.equal(detourGeomOf([]), undefined);
});

test('detourGeomOf: skips a rerouting record whose route falls outside NL and takes the next one', () => {
  const abroad = [[10.5, 48.2], [10.6, 48.3]];
  const home = [[5.1, 52.1], [5.2, 52.2]];
  assert.deepEqual(detourGeomOf([{ type: 'ReroutingManagement', detourLine: abroad }, { type: 'ReroutingManagement', detourLine: home }]), home);
  assert.equal(detourGeomOf([{ type: 'ReroutingManagement', detourLine: abroad }]), undefined);
});

// 2026-12-24: the first route won, whoever it was for. Of the 1,839 closures for cars with a route on
// that day, 109 only had one for cyclists, lorries or buses, and the site opened it as a car route.
test('detourOf: a route a car may follow wins from an earlier one for cyclists', () => {
  const bike = [[5.1, 52.1], [5.2, 52.2]];
  const car = [[5.3, 52.3], [5.4, 52.4]];
  const rerouting = (detourLine, vehicles) => ({ type: 'ReroutingManagement', detourLine, ...(vehicles ? { vehicles } : {}) });
  assert.deepEqual(detourOf([rerouting(bike, ['bicycle']), rerouting(car)]), { line: car }, 'no vehicle list: for all traffic');
  assert.deepEqual(detourOf([rerouting(bike, ['bicycle', 'moped']), rerouting(car, ['bus', 'car', 'lorry'])]), { line: car });
  assert.deepEqual(detourGeomOf([rerouting(bike, ['bicycle']), rerouting(car)]), car);
});

test('detourOf: a route that is not for cars says whom it is for', () => {
  const line = [[5.1, 52.1], [5.2, 52.2]];
  const rerouting = (vehicles) => ({ type: 'ReroutingManagement', detourLine: line, vehicles });
  assert.deepEqual(detourOf([rerouting(['bicycle', 'moped'])]), { line, veh: ['bicycle', 'moped'] });
  // The same groups as the item's own `veh`, once each.
  assert.deepEqual(detourOf([rerouting(['heavyGoodsVehicle', 'lorry', 'constructionOrMaintenanceVehicle'])]), { line, veh: ['lorry', 'other'] });
  assert.equal(detourOf([{ type: 'ReroutingManagement', vehicles: ['bicycle'] }]), undefined, 'no line, no detour');
  assert.equal(detourOf([]), undefined);
});

// Found by the review of 2026-12-24: the cycle path at Almkerk (N322) is shut for cyclists only and
// has a cycle route of 1.6 km; "cars first" gave it the general one of 6.2 km, as a car route.
test('detourOf: a measure that leaves cars alone keeps the route for its own traffic', () => {
  const bike = [[5.1, 52.1], [5.2, 52.2]];
  const lorry = [[5.5, 52.5], [5.6, 52.6]];
  const all = [[5.3, 52.3], [5.4, 52.4]];
  const rerouting = (detourLine, vehicles) => ({ type: 'ReroutingManagement', detourLine, ...(vehicles ? { vehicles } : {}) });
  const recs = [rerouting(lorry, ['lorry']), rerouting(bike, ['bicycle', 'moped']), rerouting(all)];
  assert.deepEqual(detourOf(recs, ['bicycle']), { line: bike, veh: ['bicycle', 'moped'] });
  assert.deepEqual(detourOf(recs, ['lorry']), { line: lorry, veh: ['lorry'] });
  assert.deepEqual(detourOf(recs, ['bus']), { line: all }, 'none of its own: the one for all traffic');
  assert.deepEqual(detourOf(recs, ['bicycle', 'car']), { line: all }, 'cars too: a route cars may follow');
  assert.deepEqual(detourOf(recs), { line: all });
  assert.deepEqual(detourOf([rerouting(lorry, ['lorry'])], ['bicycle']), { line: lorry, veh: ['lorry'] }, 'the only one there is, and it says for whom');
});

// Found by the review of 2026-12-25: "Omleiding in Google Maps" at the Fatimastraat in Tilburg opened a
// route of 42 metres. Of the 2,478 routes of that day 82 were shorter than 100 metres, and 36 lay on the closed road itself.
test('leadsAround: a route of a few metres, or one over the closed road, is no way round it', () => {
  const road = { type: 'LineString', coordinates: [[5.0, 52.0], [5.02, 52.0]] };
  assert.equal(leadsAround([[5.0, 52.0], [5.0, 52.01], [5.02, 52.01], [5.02, 52.0]], road), true, 'around the block, from one end to the other');
  assert.equal(leadsAround([[5.0, 52.001], [5.0006, 52.001]], road), false, '41 metres');
  assert.equal(leadsAround([[5.001, 52.0001], [5.01, 52.0], [5.019, 51.9999]], road), false, 'a kilometre long, over the closed road');
  assert.equal(leadsAround([[5.001, 52.0001], [5.01, 52.0003], [5.019, 51.9999]], road), true, 'one point 33 metres beside it: the street next to it');
  const twoStreets = { type: 'MultiLineString', coordinates: [[[5.0, 52.0], [5.02, 52.0]], [[5.02, 52.0], [5.02, 52.01]]] };
  assert.equal(leadsAround([[5.001, 52.0], [5.02, 52.0], [5.02, 52.009]], twoStreets), false, 'over both closed streets');
  assert.equal(leadsAround([[5.0, 52.001], [5.01, 52.001]], { type: 'Point', coordinates: [5.0, 52.0] }), true, 'a closure on one point of the map');
  assert.equal(leadsAround([[5.001, 52.0], [5.019, 52.0]], undefined), true, 'the road itself is open: the way past a closed exit runs over it');
  assert.equal(leadsAround([[5.0, 52.001], [5.0006, 52.001]], undefined), false);
});

test('merge: every usable route travels on with whom it is for', async () => {
  const s = await parseFixture('rws_initial.xml');
  assert.equal(mergeSituation(s).detourRoutes[0].veh, undefined);
  const forBikes = { ...s, recs: s.recs.map((r) => (r.type === 'ReroutingManagement' ? { ...r, vehicles: ['bicycle'] } : r)) };
  assert.deepEqual(mergeSituation(forBikes).detourRoutes[0].veh, ['bicycle']);
});

test('simplifyDetour: clips to NL, rounds, drops consecutive duplicates, leaves short lines alone', () => {
  const line = [
    [4.123456789, 52.123456789],
    [4.123456789, 52.123456789], // duplicate after rounding
    [10.5, 48.2], // Germany → dropped
    [4.2, 52.2],
  ];
  assert.deepEqual(simplifyDetour(line), [
    [4.12346, 52.12346],
    [4.2, 52.2],
  ]);
  assert.deepEqual(simplifyDetour([]), []);
  assert.deepEqual(simplifyDetour([[10.5, 48.2]]), []);
});

test('simplifyDetour: a long, gently curving route is reduced by Douglas–Peucker to ≤ 12 points', () => {
  const line = Array.from({ length: 200 }, (_, i) => [5 + i * 0.001, 52 + Math.sin(i / 20) * 0.01]);
  const out = simplifyDetour(line);
  assert.ok(out.length >= 2 && out.length <= 12, `got ${out.length}`);
  assert.deepEqual(out[0], [5, 52]);
  assert.deepEqual(out.at(-1), [5.199, Math.round((52 + Math.sin(199 / 20) * 0.01) * 1e5) / 1e5]);
  // every kept vertex is an original (rounded) vertex, in order
  const rounded = line.map(([x, y]) => `${Math.round(x * 1e5) / 1e5},${Math.round(y * 1e5) / 1e5}`);
  let last = -1;
  for (const [x, y] of out) {
    const idx = rounded.indexOf(`${x},${y}`);
    assert.ok(idx > last, 'vertices out of order or not original');
    last = idx;
  }
  assert.equal(simplifyDetour(line, 5).length, 5);
});

test('simplifyDetour: a zigzag that Douglas–Peucker cannot reduce falls back to uniform thinning', () => {
  // 40 vertices alternating 0.3° (~33 km) north/south: no tolerance below 0.1° removes any of them
  const zigzag = Array.from({ length: 40 }, (_, i) => [4.5 + i * 0.05, i % 2 ? 52.6 : 52.3]);
  const out = simplifyDetour(zigzag);
  assert.equal(out.length, 12);
  assert.deepEqual(out[0], zigzag[0]);
  assert.deepEqual(out.at(-1), zigzag.at(-1));
});

test('douglasPeucker: collinear points collapse, corners survive, tolerance 0 keeps everything', () => {
  const straight = [[5, 52], [5.1, 52], [5.2, 52], [5.3, 52]];
  assert.deepEqual(douglasPeucker(straight, 1e-6), [[5, 52], [5.3, 52]]);
  const corner = [[5, 52], [5.1, 52], [5.1, 52.1]];
  assert.deepEqual(douglasPeucker(corner, 1e-3), corner);
  // tolerance 0 keeps every vertex that is off the chord by any amount (exactly collinear ones still go)
  const bent = [[5, 52], [5.1, 52.00001], [5.2, 52]];
  assert.deepEqual(douglasPeucker(bent, 0), bent);
  assert.deepEqual(douglasPeucker(straight, 0), [[5, 52], [5.3, 52]]);
  assert.deepEqual(douglasPeucker([[5, 52], [5, 52]], 1e-6), [[5, 52], [5, 52]]);
  // degenerate segment (first == last): the farthest point is measured from that point
  assert.deepEqual(douglasPeucker([[5, 52], [5.1, 52.1], [5, 52]], 1e-3), [[5, 52], [5.1, 52.1], [5, 52]]);
});

test('thinUniform: evenly spaced, first and last always kept', () => {
  const line = Array.from({ length: 25 }, (_, i) => [i, i]);
  const out = thinUniform(line, 12);
  assert.equal(out.length, 12);
  assert.deepEqual(out[0], [0, 0]);
  assert.deepEqual(out.at(-1), [24, 24]);
  assert.deepEqual(thinUniform(line, 30), line);
  assert.deepEqual(thinUniform(line, 1), [[0, 0], [24, 24]]);
});
