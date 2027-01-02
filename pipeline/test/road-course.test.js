import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { roadOfMelding } from '../src/melding-road.js';
import { createRoadCourses } from '../src/road-course.js';

// The real course of the roads; the lines are those of the meldingen named.
const courses = createRoadCourses();
/** @param {[number, number][]} coordinates @returns {any} */
const line = (coordinates) => ({ type: 'LineString', coordinates });
const VROUWENWEG = line([[4.48782, 52.1406], [4.48829, 52.14011], [4.4884, 52.14], [4.48862, 52.13935], [4.48858, 52.13901], [4.48872, 52.1386]]);
const DIJKSTOEL = line([[6.10714, 52.35357], [6.10703, 52.35344], [6.10697, 52.35324], [6.10698, 52.35307], [6.10712, 52.3528], [6.10731, 52.35265]]);
const PROVINCIALEWEG_WEST = { type: 'MultiLineString', coordinates: [[[4.72421, 52.00581], [4.72762, 52.007], [4.72824, 52.0072]], [[4.72824, 52.00721], [4.72564, 52.00631], [4.72456, 52.00593], [4.72427, 52.00587]]] };

test('a line lies on a road when more than half of it is within 15 metres of its course', () => {
  assert.equal(courses.isOn(VROUWENWEG, 'N206'), false, 'NDW03_608342: a side street, 33 to 56 metres beside it');
  assert.equal(courses.isOn(DIJKSTOEL, 'N337'), false, 'NDW03_643172: an exit for lorries, 6 to 23 metres beside it');
  assert.equal(courses.isOn(line([[4.94095, 52.15242], [4.94108, 52.15241], [4.94117, 52.1524]]), 'N401'), false, 'NDW03_657208');
  assert.equal(courses.isOn(/** @type {any} */ (PROVINCIALEWEG_WEST), 'N228'), true, 'NDW03_596295');
});

test('nothing is known about a road without a course', () => {
  assert.equal(courses.isOn(VROUWENWEG, 'N1'), undefined);
  assert.equal(courses.isOn(VROUWENWEG, 's100'), undefined);
  const none = createRoadCourses('/no/such/folder');
  assert.equal(none.isOn(VROUWENWEG, 'N206'), undefined);
  assert.equal(none.under(/** @type {any} */ (PROVINCIALEWEG_WEST)), undefined);
  assert.equal(none.roadAt([4.40271, 51.71878], 15), undefined);
});

test('a road passes what it comes close to; nobody can tell without any course', () => {
  const BOTLEKBRUG = /** @type {[number, number]} */ ([4.33115, 51.87128]);
  assert.equal(courses.passes(BOTLEKBRUG, 'A15', 100), true, 'through the tunnel, 59 metres beside the bridge');
  assert.equal(courses.passes(BOTLEKBRUG, 'A15', 50), false);
  assert.equal(courses.passes(BOTLEKBRUG, 'A1', 100), false, 'a road somewhere else');
  assert.equal(courses.passes(BOTLEKBRUG, 's100', 100), false, 'a road without a course');
  assert.equal(createRoadCourses('/no/such/folder').passes(BOTLEKBRUG, 'A15', 100), undefined);
});

test('the numbered road under a closed line (23 September 2026)', () => {
  assert.equal(courses.under(/** @type {any} */ (PROVINCIALEWEG_WEST)), 'N228', 'Haastrecht, NDW03_596295');
  assert.equal(courses.under(line([[5.11665, 52.12216], [5.11675, 52.12219], [5.1169, 52.12228], [5.117, 52.12241], [5.11702, 52.1225], [5.11695, 52.12265], [5.1168, 52.12276]])), 'N230', 'Henri Dunantplein, Utrecht');
  assert.equal(courses.under(line([[3.79853, 51.34241], [3.7989, 51.37775], [3.79893, 51.38934], [3.79887, 51.39152], [3.79871, 51.39277], [3.79849, 51.39369], [3.79824, 51.3945]])), 'N62', 'the Westerscheldetunnel');
});

test('a street close beside a numbered road is not that road (2 January 2027)', () => {
  // By the national register of roads these three are the Burgemeester van Doornlaan, the Maasdijk and the
  // Missouriweg with half of the N15 behind it; drawn to 15 metres, the N223, the N220 and the N15 lay under them.
  assert.equal(courses.under(line([[4.23246, 51.9728], [4.23397, 51.97282]])), undefined, 'De Lier, NDW03_614756');
  const maasdijk = { type: 'MultiLineString', coordinates: [[[4.20975, 51.96747], [4.2099, 51.9674]], [[4.20679, 51.96871], [4.20712, 51.96858]]] };
  assert.equal(courses.under(/** @type {any} */ (maasdijk)), undefined, 'NDW03_621016');
  assert.equal(courses.under(line([[4.02902, 51.94069], [4.02522, 51.94709], [4.02477, 51.94803], [4.0249, 51.94826], [4.02512, 51.94841], [4.02591, 51.94874]])), undefined, 'NDW03_601032');
});

test('no numbered road under a street beside one, across one, or too short to tell', () => {
  assert.equal(courses.under(VROUWENWEG), undefined);
  assert.equal(courses.under(DIJKSTOEL), undefined);
  // 200 metres square across the N206 at the Vrouwenweg.
  assert.equal(courses.under(line([[4.489, 52.1372], [4.4889, 52.1395]])), undefined);
  // A point says nothing about the direction of a street: this one stands at a junction with the N736.
  assert.equal(courses.under({ type: 'Point', coordinates: [6.90074, 52.39901] }), undefined, 'NDW03_662354, Kleinesweg in Agelo');
  assert.equal(courses.under(line([[4.72421, 52.00581], [4.7244, 52.00588]])), undefined, '15 metres');
});

/** A road of its own that runs a kilometre straight north, and lines beside it: how far, and from where to where (metres). */
const LAT_M = 1 / 111_320;
const LON_M = LAT_M / Math.cos((52 * Math.PI) / 180);
/** @param {number} asideM @param {number} fromM @param {number} toM @returns {[number, number][]} */
const beside = (asideM, fromM, toM) => [[5 + asideM * LON_M, 52 + fromM * LAT_M], [5 + asideM * LON_M, 52 + toM * LAT_M]];
/** @param {...[number, number][]} lines @returns {any} */
const all = (...lines) => ({ type: 'MultiLineString', coordinates: lines });
function straightRoad() {
  const dir = mkdtempSync(join(tmpdir(), 'wegwerk-lijn-'));
  writeFileSync(join(dir, 'N999.json'), JSON.stringify({ road: 'N999', source: 'test', lines: [beside(0, 0, 1000)] }));
  return createRoadCourses(dir);
}

test('on the road: within 15 metres, for more than half of the line', () => {
  const road = straightRoad();
  assert.equal(road.isOn(all(beside(12, 100, 300)), 'N999'), true);
  assert.equal(road.isOn(all(beside(18, 100, 300)), 'N999'), false);
  assert.equal(road.isOn(all(beside(0, 100, 220), beside(100, 220, 300)), 'N999'), true, 'three fifths');
  assert.equal(road.isOn(all(beside(0, 100, 180), beside(100, 180, 300)), 'N999'), false, 'two fifths');
});

test('a number that nobody mentioned: within 8 metres, for nearly the whole line, and no shorter than 40 metres', () => {
  const road = straightRoad();
  assert.equal(road.under(all(beside(6, 100, 300))), 'N999');
  assert.equal(road.under(all(beside(11, 100, 300))), undefined);
  assert.equal(road.under(all(beside(0, 100, 280), beside(100, 280, 300))), 'N999', 'nine tenths');
  assert.equal(road.under(all(beside(0, 100, 250), beside(100, 250, 300))), undefined, 'three quarters');
  assert.equal(road.under(all(beside(0, 100, 150))), 'N999');
  assert.equal(road.under(all(beside(0, 100, 130))), undefined);
});

test('a number of the table goes when less than a fifth of the line comes within 30 metres of that road', () => {
  const courses = straightRoad();
  /** @param {...[number, number][]} lines */
  const roadOf = (...lines) => roadOfMelding(/** @type {any} */ ({ courses, vildRoad: 'N999', texts: [], publisher: 'Gemeente Zwolle', geometry: all(...lines) })).road;
  assert.equal(roadOf(beside(25, 100, 300)), 'N999');
  assert.equal(roadOf(beside(36, 100, 300)), undefined);
  assert.equal(roadOf(beside(0, 100, 160), beside(200, 160, 300)), 'N999', 'three tenths');
  assert.equal(roadOf(beside(0, 100, 120), beside(200, 120, 300)), undefined, 'a tenth');
});
