/**
 * Road numbers and road types of Flanders (src/data/road-type.ts) and the area the site covers
 * (src/data/region.ts). The Dutch site knew A, N and S roads and the Netherlands' bounding box;
 * here it is E, A, R and N, and Flanders with Brussels.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { region, roadType } from './helpers/src.mjs';

const { ROAD_TYPES, compareRoads, isMotorway, isMotorwayType, parseRoadNumber, resolveRoadType, roadTypeFromNumber, roadTypeOf, roadTypeRank } = roadType;
const { PAGE_LAT_RANGE, PAGE_LON_RANGE, REGION_BOUNDS, REGION_CENTER, REGION_LAND_BOUNDS, REGION_MAX_BOUNDS, inRegion, inRouteBounds, inStopBounds } = region;

describe('road numbers', () => {
  it('reads a number however it is typed', () => {
    assert.equal(parseRoadNumber('e40'), 'E40');
    assert.equal(parseRoadNumber(' E 40 '), 'E40');
    assert.equal(parseRoadNumber('E040'), 'E40');
    assert.equal(parseRoadNumber('r0'), 'R0');
    assert.equal(parseRoadNumber('a12'), 'A12');
    assert.equal(parseRoadNumber('N60'), 'N60');
  });

  it('is null for anything else: a street, a Dutch city route, a number that is too long', () => {
    for (const text of ['', null, undefined, 'Gent', 'S100', 'N1234', 'E', '40', 'E40a']) assert.equal(parseRoadNumber(text), null, String(text));
  });

  it('knows the five road types of the data contract, and nothing else', () => {
    assert.deepEqual([...ROAD_TYPES], ['E', 'A', 'R', 'N', 'lokaal']);
    assert.equal(roadTypeOf('R'), 'R');
    assert.equal(roadTypeOf('lokaal'), 'lokaal');
    for (const v of ['S', 'e', '', null, 3]) assert.equal(roadTypeOf(v), null, String(v));
  });

  it('reads the type from the number when the data gives none', () => {
    assert.equal(roadTypeFromNumber('E313'), 'E');
    assert.equal(roadTypeFromNumber('r1'), 'R');
    assert.equal(roadTypeFromNumber('N 60'), 'N');
    assert.equal(roadTypeFromNumber('Antwerpsesteenweg'), null);
    assert.equal(roadTypeFromNumber(null), null);
    assert.equal(resolveRoadType('N60', 'lokaal'), 'lokaal', 'what the data says wins');
    assert.equal(resolveRoadType('N60'), 'N');
  });
});

describe('motorways', () => {
  it('E, A and R are motorways; a gewestweg and a street are not', () => {
    for (const t of ['E', 'A', 'R']) assert.equal(isMotorwayType(t), true, t);
    for (const t of ['N', 'lokaal', null, undefined]) assert.equal(isMotorwayType(t), false, String(t));
    assert.equal(isMotorway('E40'), true);
    assert.equal(isMotorway('R0'), true);
    assert.equal(isMotorway('A12', null), true);
    assert.equal(isMotorway('N60'), false);
    assert.equal(isMotorway(null), false);
    assert.equal(isMotorway('N49', 'A'), true, 'the type of the data wins over the letter');
  });

  it('orders roads by type, then by number: E17, E40, A12, R0, R1, N9, N60', () => {
    const roads = ['N60', 'R1', 'E40', 'A12', 'N9', 'R0', 'E17'];
    assert.deepEqual([...roads].sort(compareRoads), ['E17', 'E40', 'A12', 'R0', 'R1', 'N9', 'N60']);
    assert.ok(roadTypeRank('E') < roadTypeRank('N'));
    assert.ok(roadTypeRank('lokaal') < roadTypeRank(null), 'an unknown type comes last');
  });
});

describe('the region', () => {
  const CITIES = { Gent: [3.7219, 51.0546], Antwerpen: [4.4025, 51.2194], Brugge: [3.2247, 51.2093], Hasselt: [5.3378, 50.9307], Brussel: [4.3517, 50.8503], 'De Panne': [2.5925, 51.0983], Voeren: [5.81, 50.75] };

  it('holds every corner of Flanders, and Brussels', () => {
    for (const [name, [lon, lat]] of Object.entries(CITIES)) assert.equal(inRegion(lon, lat), true, name);
  });

  it('does not hold the Netherlands above Zeeuws-Vlaanderen, Wallonia or France', () => {
    assert.equal(inRegion(5.1214, 52.0907), false, 'Utrecht');
    assert.equal(inRegion(4.4777, 51.9244), false, 'Rotterdam');
    assert.equal(inRegion(5.5797, 50.6326), false, 'Luik');
    assert.equal(inRegion(2.3522, 48.8566), false, 'Parijs');
  });

  it('the first frame lies inside the data area, the data area inside what the camera may show', () => {
    const [w, s, e, n] = REGION_BOUNDS;
    const [lw, ls, le, ln] = REGION_LAND_BOUNDS;
    assert.ok(lw >= w && ls >= s && le <= e && ln <= n);
    const [[mw, ms], [me, mn]] = REGION_MAX_BOUNDS;
    assert.ok(mw < w && ms < s && me > e && mn > n);
    assert.equal(inRegion(...REGION_CENTER), true);
    assert.deepEqual([...PAGE_LON_RANGE], [w, e]);
    assert.deepEqual([...PAGE_LAT_RANGE], [s, n]);
  });

  it('a route stop may lie anywhere in Belgium, a route point a little further', () => {
    assert.equal(inStopBounds(5.5797, 50.6326), true, 'Luik');
    assert.equal(inStopBounds(4.8672, 50.4669), true, 'Namen');
    assert.equal(inStopBounds(4.9041, 52.3676), false, 'Amsterdam');
    assert.equal(inStopBounds(0, 0), false);
    assert.equal(inRouteBounds([4.9041, 52.3676]), true, 'a route may pass a neighbour');
    assert.equal(inRouteBounds([13.405, 52.52]), false, 'Berlijn');
  });
});
