import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadOfMelding, roadOfOpening } from '../src/melding-road.js';
import { createRoadCourses } from '../src/road-course.js';

// The real course of the roads. The lines are those of the meldingen named, with fewer points.
const courses = createRoadCourses();
/** @param {...[number, number][]} lines @returns {any} */
const lines = (...lines) => ({ type: 'MultiLineString', coordinates: lines });
/** @param {number} lon @param {number} lat @returns {any} */
const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
const SHUT = 'Weg dicht in beide richtingen';
/** @param {object} melding */
const roadOf = (melding) => {
  const { road, roadType, isInTable } = roadOfMelding(/** @type {any} */ ({ courses, texts: [SHUT], ...melding }));
  return [road, roadType, isInTable];
};

const VROUWENWEG = lines([[4.48782, 52.1406], [4.4884, 52.14], [4.48856, 52.13965], [4.48862, 52.1392], [4.48859, 52.13877], [4.48872, 52.1386]]);

test('a number of the table that lies elsewhere goes, with the names of the table (NDW03_658302, 2 January 2027)', () => {
  // The Oude Spoorbaan in Leiderdorp told as the N445, "Hoogmade".
  const spoorbaan = lines([[4.53879, 52.17543], [4.53594, 52.17479], [4.53374, 52.17433], [4.53224, 52.17403], [4.53147, 52.17389]]);
  assert.deepEqual(roadOf({ vildRoad: 'N445', geometry: spoorbaan, street: 'Oude Spoorbaan', publisher: 'Gemeente Leiderdorp' }), [undefined, 'lokaal', false]);
  const europastraat = lines([[6.49706, 51.86564], [6.49795, 51.86429], [6.4982, 51.86391], [6.49863, 51.86324]]);
  assert.deepEqual(roadOf({ roadNr: 'Aaltenseweg en Europastraat', vildRoad: 'N819', geometry: europastraat, street: 'Europastraat', publisher: 'Gemeente Aalten' }), [undefined, 'lokaal', false], 'NDW03_504419');
});

test('a number of the table stays when a part of the line lies on that road', () => {
  // The Koningshoeven junction in Tilburg: two fifths of the lines lie within 30 metres of the N269.
  const kempenbaan = lines([[5.11091, 51.54841], [5.11075, 51.55042], [5.11067, 51.54858], [5.11074, 51.54682], [5.11137, 51.54494]], [[5.11172, 51.54505], [5.11098, 51.54723], [5.11086, 51.54856], [5.1109, 51.55027], [5.11032, 51.55137]]);
  assert.deepEqual(roadOf({ vildRoad: 'N269', geometry: kempenbaan, street: 'Kempenbaan', publisher: 'Gemeente Tilburg' }), ['N269', 'N', true], 'AND01_20F968BDBF6D');
  assert.deepEqual(roadOf({ vildRoad: 's100', geometry: VROUWENWEG, street: 'Vrouwenweg', publisher: 'Gemeente Amsterdam' }), ['s100', 'S', true], 'a road whose course is not known');
});

test('the road under the line goes before a number of the table beside it (NDW03_655598)', () => {
  // Hoisting over the N248 at Schagerbrug; the nearest point of the table is that of the N503.
  const n248 = lines([[4.73824, 52.81302], [4.74336, 52.81152]], [[4.74335, 52.81152], [4.73835, 52.81299]]);
  assert.deepEqual(roadOf({ vildRoad: 'N503', geometry: n248, street: 'N248', publisher: 'Provincie Noord-Holland' }), ['N248', 'N', false]);
});

test('a street that only carries a number in its name is not that road (NDW03_608342)', () => {
  // "N206 Vrouwenweg" in the field: on 2 January 2027 the page of the N206 said it was shut both ways at Leiden.
  assert.deepEqual(roadOf({ roadNr: 'N206 Vrouwenweg', geometry: VROUWENWEG, street: 'Vrouwenweg', publisher: 'Provincie Zuid-Holland' }), [undefined, 'lokaal', true]);
  // Elsewhere, or with another street than the nearest one, the field counts: the authority knows its own road.
  assert.deepEqual(roadOf({ roadNr: 'N206 Vrouwenweg', geometry: VROUWENWEG, street: 'Europaweg', publisher: 'Provincie Zuid-Holland' }), ['N206', 'N', true]);
  assert.deepEqual(roadOf({ roadNr: 'N206', geometry: VROUWENWEG, street: 'Vrouwenweg', publisher: 'Provincie Zuid-Holland' }), ['N206', 'N', true]);
  const europaweg = lines([[4.48689, 52.14069], [4.48811, 52.1395], [4.48772, 52.13792]]);
  assert.deepEqual(roadOf({ roadNr: 'N206 Europaweg', geometry: europaweg, street: 'Europaweg', publisher: 'Provincie Zuid-Holland' }), ['N206', 'N', true], 'a street that is that road');
});

test('a number out of the words or the nearest street counts only on that road', () => {
  // Works on the N206, for which the Vrouwenweg beside it is shut (NDW03_656123).
  const words = ['Weg dicht in beide richtingen', 'Toepassen TVM tbv werkzaamheden N206 Europaweg'];
  const vrouwenweg = lines([[4.48892, 52.13838], [4.48859, 52.13852], [4.4881, 52.13853], [4.48793, 52.13855]]);
  assert.deepEqual(roadOf({ texts: words, geometry: vrouwenweg, street: 'Vrouwenweg', publisher: 'Provincie Zuid-Holland' }), [undefined, 'lokaal', true]);
  // An exit for lorries beside the N337 at Olst; the nearest street is called "N337" (NDW03_643172).
  const exit = lines([[6.10714, 52.35357], [6.10703, 52.35344], [6.10697, 52.35324], [6.10698, 52.35307], [6.10712, 52.3528], [6.10731, 52.35265]]);
  assert.deepEqual(roadOf({ geometry: exit, street: 'N337', publisher: 'Provincie Overijssel' }), [undefined, 'lokaal', true]);
});

test('a closed line on a numbered road has its number, whatever the words say (NDW03_596295, NDW03_663352)', () => {
  const haastrecht = lines([[4.72421, 52.00581], [4.72762, 52.007], [4.72824, 52.0072]], [[4.72824, 52.00721], [4.72564, 52.00631], [4.72456, 52.00593], [4.72427, 52.00587]]);
  assert.deepEqual(roadOf({ roadNr: 'Zuider IJsseldijk', geometry: haastrecht, street: 'Provincialeweg West', publisher: 'Provincie Zuid-Holland' }), ['N228', 'N', true]);
  const heerbaan = lines([[6.05836, 51.86021], [6.05922, 51.86021]], [[6.05922, 51.86021], [6.05836, 51.86021]]);
  assert.deepEqual(roadOf({ geometry: heerbaan, street: 'Heerbaan', publisher: 'Gemeente Berg en Dal' }), ['N840', 'N', true]);
});

test('a number that nobody gave does not change how a closure is judged (ten of September 2026)', () => {
  /** @param {object} melding */
  const judgedAs = (melding) => roadOfMelding(/** @type {any} */ ({ courses, texts: [], ...melding })).judgeAs;
  const heerbaan = lines([[6.05836, 51.86021], [6.05922, 51.86021]], [[6.05922, 51.86021], [6.05836, 51.86021]]);
  const street = { geometry: heerbaan, street: 'Heerbaan', publisher: 'Gemeente Berg en Dal' };
  assert.equal(judgedAs(street), 'lokaal', 'the course alone says that this is the N840');
  assert.equal(judgedAs({ ...street, street: 'N840' }), 'N', 'so does the name of the street');
  assert.equal(judgedAs({ ...street, texts: ['Werk aan de N840 Heerbaan'], publisher: 'Provincie Gelderland' }), 'N', 'or the province');
  // Filed on the N503, lying on the N248: a numbered road either way.
  const n248 = lines([[4.73824, 52.81302], [4.74336, 52.81152]], [[4.74335, 52.81152], [4.73835, 52.81299]]);
  assert.equal(judgedAs({ vildRoad: 'N503', geometry: n248, street: 'Schagerweg', publisher: 'Provincie Noord-Holland' }), 'N');
  // Filed on the N206, lying in the street beside it: a street.
  assert.equal(judgedAs({ vildRoad: 'N206', geometry: VROUWENWEG, street: 'Vrouwenweg', publisher: 'Gemeente Leiden' }), 'lokaal');
  assert.equal(judgedAs({ vildRoad: 'A2', geometry: VROUWENWEG, publisher: 'Rijkswaterstaat' }), 'A');
});

test('only Rijkswaterstaat and the provinces shut a motorway (NDW03_600178)', () => {
  const a29 = lines([[4.43401, 51.79179], [4.41949, 51.78138], [4.41888, 51.77801], [4.42183, 51.77164], [4.41071, 51.73444]]);
  assert.deepEqual(roadOf({ vildRoad: 'R110', geometry: a29, street: 'Rijksweg A29', publisher: 'Waterschap Hollandse Delta' }), [undefined, 'lokaal', true]);
});

test('Rijkswaterstaat keeps the number it gives, and so does everyone when no course is known', () => {
  const beside = { vildRoad: 'N445', geometry: VROUWENWEG, street: 'Vrouwenweg' };
  assert.deepEqual(roadOf({ ...beside, publisher: 'Rijkswaterstaat' }), ['N445', 'N', true]);
  assert.deepEqual(roadOf({ ...beside, publisher: 'Gemeente Leiden', courses: undefined }), ['N445', 'N', true]);
  assert.deepEqual(roadOf({ ...beside, publisher: 'Gemeente Leiden', courses: createRoadCourses('/no/such/folder') }), ['N445', 'N', true]);
});

test('an opening is in the road that runs over the bridge', () => {
  /** @param {object} opening */
  const openingOf = (opening) => roadOfOpening(/** @type {any} */ ({ courses, ...opening }));
  const stolper = point(4.7387, 52.81293);
  assert.deepEqual(openingOf({ geometry: stolper, alertC: { road: 'N248', from: 'Stolperbasculebrug' }, bridge: { road: 'N503', name: 'Stolperbasculebrug' } }), { road: 'N503', roadType: 'N', isInTable: false, name: 'Stolperbasculebrug' });
  // The Langmanbrug in Groningen has the number of the bridge in the N7, 18 metres beside it: the whole N7 read "dicht".
  assert.deepEqual(openingOf({ geometry: point(6.59984, 53.21385), alertC: { road: 'N7', from: 'brug over het Winschoterdiep' }, bridge: { name: 'Langmanbrug' } }), { road: undefined, roadType: 'lokaal', isInTable: false, name: 'Langmanbrug' });
  // The table says that the Lage Euvelgunnerbrug lies in a street. The course of the N7 is 14 metres away.
  assert.deepEqual(openingOf({ geometry: point(6.6, 53.2136), alertC: { road: 'x021', from: 'Lage Euvelgunnerbrug' }, bridge: { road: 'N7', name: 'Hoge Euvelgunnerbrug' } }), { road: undefined, roadType: 'lokaal', isInTable: true, name: 'Lage Euvelgunnerbrug' });
  // The table knows a bridge in a street by its water; the register has its name.
  assert.equal(openingOf({ geometry: point(5.10842, 51.56331), alertC: { road: 'x021', from: 'brug over het Wilhelminakanaal' }, bridge: { name: 'Brug Bosscheweg' } }).name, 'Brug Bosscheweg');
  // A cycle bridge beside the N9 is not the N9, whatever point of the table is nearest.
  assert.deepEqual(openingOf({ geometry: point(4.7, 52.7), alertC: { road: 'N999', from: 'Rekervlotbrug' }, bridge: { name: 'Rekervlotbrug', veh: ['bicycle', 'moped'] } }), { road: undefined, roadType: 'lokaal', isInTable: false, name: 'Rekervlotbrug' });
});

test('an opening keeps the number of the table on its road, and where no course is known', () => {
  const haringvliet = { geometry: point(4.40271, 51.71878), alertC: { road: 'A29', from: 'Haringvlietbrug' } };
  const a29 = { road: 'A29', roadType: 'A', isInTable: true, name: 'Haringvlietbrug' };
  assert.deepEqual(roadOfOpening(/** @type {any} */ ({ courses, ...haringvliet, bridge: undefined })), a29);
  assert.deepEqual(roadOfOpening(/** @type {any} */ ({ courses: undefined, ...haringvliet, bridge: undefined })), a29);
  const beltbrug = { geometry: point(4.87, 52.37), alertC: { road: 's105', from: 'Beltbrug' }, bridge: { name: 'Beltbrug' } };
  assert.deepEqual(roadOfOpening(/** @type {any} */ ({ courses, ...beltbrug })), { road: 's105', roadType: 'S', isInTable: true, name: 'Beltbrug' });
  assert.deepEqual(roadOfOpening({ courses, geometry: point(4.57852, 51.91707), alertC: undefined, bridge: { road: 'N210', name: 'Algerabrug' } }), { road: 'N210', roadType: 'N', isInTable: true, name: 'Algerabrug' });
  assert.deepEqual(roadOfOpening({ courses, geometry: point(4.7, 52.2), alertC: undefined, bridge: undefined }), { road: undefined, roadType: 'lokaal', isInTable: true, name: undefined });
});
