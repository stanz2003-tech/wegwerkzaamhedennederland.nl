import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGeography, placeKey } from '../src/geography.js';

/** Two square "areas" side by side, the second with a hole and an island further east. */
const AREAS_FILE = {
  regions: [
    { code: 'E12000006', name: 'East of England', slug: 'east-of-england' },
    { code: 'E12000008', name: 'South East', slug: 'south-east' },
  ],
  areas: [
    { code: 'E10000012', name: 'Essex', slug: 'essex', region: 'East of England', regionCode: 'E12000006', swa: ['1585'], bbox: [0, 51, 1, 52], polys: [[[0, 51, 1, 51, 1, 52, 0, 52, 0, 51]]] },
    {
      code: 'E10000016',
      name: 'Kent',
      slug: 'kent',
      region: 'South East',
      regionCode: 'E12000008',
      swa: ['2275', '2276'],
      bbox: [1, 51, 3.2, 52],
      polys: [
        [
          [1, 51, 2, 51, 2, 52, 1, 52, 1, 51],
          [1.4, 51.4, 1.6, 51.4, 1.6, 51.6, 1.4, 51.6, 1.4, 51.4],
        ],
        [[3, 51, 3.2, 51, 3.2, 51.2, 3, 51.2, 3, 51]],
      ],
    },
  ],
};
const PLACES_FILE = {
  places: [
    { key: 'STANWAY', name: 'Stanway', slug: 'stanway', area: 'essex', lon: 0.5, lat: 51.5, n: 40 },
    { key: 'ASHFORD', name: 'Ashford', slug: 'ashford', area: 'kent', lon: 1.2, lat: 51.2, n: 300 },
    { key: 'ST HELENS', name: 'St Helens', slug: 'st-helens-kent', area: 'kent', lon: 1.3, lat: 51.3, n: 3 },
  ],
};

const geo = createGeography(AREAS_FILE, PLACES_FILE);

test('an authority code leads to its area, an unknown code to nothing', () => {
  assert.equal(geo.areaOfSwa('1585')?.name, 'Essex');
  assert.equal(geo.areaOfSwa('2276')?.slug, 'kent');
  assert.equal(geo.areaOfSwa('11'), undefined);
  assert.deepEqual(geo.areaOfSwa('1585'), { code: 'E10000012', name: 'Essex', slug: 'essex', region: 'East of England', regionCode: 'E12000006' });
});

test('a point is in the area whose outline contains it', () => {
  assert.equal(geo.areaAt([0.5, 51.5])?.slug, 'essex');
  assert.equal(geo.areaAt([1.2, 51.8])?.slug, 'kent');
  assert.equal(geo.areaAt([3.1, 51.1])?.slug, 'kent');
});

test('a hole in an area is not part of it', () => {
  // The middle of the hole is 0.1 degree from its edge: too far for the "just outside" rule.
  assert.equal(geo.areaAt([1.5, 51.5]), undefined);
});

test('a point just outside every outline takes the nearest area, a point far away none', () => {
  // The generalised outlines cut corners off the coast: a works site on a pier is still Essex.
  assert.equal(geo.areaAt([0.5, 50.99])?.slug, 'essex');
  assert.equal(geo.areaAt([2.01, 51.5])?.slug, 'kent');
  assert.equal(geo.areaAt([0.5, 50.5]), undefined);
  assert.equal(geo.areaAt([-3, 54]), undefined);
});

test('broken coordinates give no area', () => {
  for (const bad of [[Number.NaN, 51], [0.5], [], undefined, null, ['a', 'b']]) assert.equal(geo.areaAt(/** @type {any} */ (bad)), undefined);
});

test('a town of the registry gets its registered name and slug', () => {
  const kent = geo.areaOfSwa('2275');
  assert.deepEqual(geo.placeOf('ASHFORD', kent), { name: 'Ashford', slug: 'ashford' });
  assert.deepEqual(geo.placeOf('  ashford ', kent), { name: 'Ashford', slug: 'ashford' });
  assert.deepEqual(geo.placeOf('ST. HELENS', kent), { name: 'St Helens', slug: 'st-helens-kent' });
});

test('a town the registry does not know is still named, without a page', () => {
  const essex = geo.areaOfSwa('1585');
  // Ashford is registered in Kent, not in Essex.
  assert.deepEqual(geo.placeOf('ASHFORD', essex), { name: 'Ashford' });
  assert.deepEqual(geo.placeOf('WITHAM ST HUGHS', undefined), { name: 'Witham St Hughs' });
});

test('"LONDON" and empty names are not places', () => {
  const essex = geo.areaOfSwa('1585');
  assert.equal(geo.placeOf('LONDON', essex), undefined);
  assert.equal(geo.placeOf('London', undefined), undefined);
  assert.equal(geo.placeOf(undefined, essex), undefined);
  assert.equal(geo.placeOf('   ', essex), undefined);
});

test('placeKey folds case, spaces, full stops and apostrophes', () => {
  assert.equal(placeKey('  St.  Helens '), 'ST HELENS');
  // 9 December 2026: the gazetteer has both "KING'S LYNN" (156 permits) and "KINGS LYNN" (5); they
  // are one town and must get one page, not two pages with the same works.
  assert.equal(placeKey("King's Lynn"), 'KINGS LYNN');
  assert.equal(placeKey('KING’S LYNN'), 'KINGS LYNN');
  assert.equal(placeKey(''), '');
});

test('both spellings of a town with an apostrophe lead to its one page', () => {
  const norfolk = { code: 'E10000020', name: 'Norfolk', slug: 'norfolk', region: 'East of England', regionCode: 'E12000006' };
  const withLynn = createGeography(
    { regions: AREAS_FILE.regions, areas: [{ ...norfolk, swa: ['2620'], bbox: [0, 52, 1, 53], polys: [[[0, 52, 1, 52, 1, 53, 0, 53, 0, 52]]] }] },
    { places: [{ key: 'KINGS LYNN', name: "King's Lynn", slug: 'kings-lynn', area: 'norfolk', lon: 0.4, lat: 52.75, n: 161 }] },
  );
  const area = withLynn.areaOfSwa('2620');
  for (const town of ["KING'S LYNN", 'KINGS LYNN', 'King’s Lynn']) assert.deepEqual(withLynn.placeOf(town, area), { name: "King's Lynn", slug: 'kings-lynn' });
});

test('the registries are exposed for the writer', () => {
  assert.deepEqual(
    geo.areas.map((a) => a.slug),
    ['essex', 'kent'],
  );
  assert.deepEqual(
    geo.regions.map((r) => r.code),
    ['E12000006', 'E12000008'],
  );
});
