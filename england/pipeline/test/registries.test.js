import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { areaName, bboxOf, flatPolys, mapAuthorities, mergePlaces, mergeRoads } from '../src/registries.js';
import { placeKey } from '../src/geography.js';
import { slugify } from '../src/slug.js';

// 9 December 2026: people type "kings lynn", so an apostrophe joins the letters around it.
// The registries in static/ must carry the same slugs as slugify gives today.
test('slugify joins at an apostrophe, and the registries agree with it', () => {
  assert.equal(slugify("King's Lynn"), 'kings-lynn');
  assert.equal(slugify('Bishop’s Stortford'), 'bishops-stortford');
  assert.equal(slugify("Tolleshunt D'Arcy"), 'tolleshunt-darcy');
  const areas = JSON.parse(readFileSync(new URL('../static/areas.json', import.meta.url), 'utf8')).areas;
  const places = JSON.parse(readFileSync(new URL('../static/places.json', import.meta.url), 'utf8')).places;
  const stale = [...areas, ...places].filter((r) => /['’]/.test(r.name) && !r.slug.startsWith(slugify(r.name)));
  assert.deepEqual(stale.map((r) => `${r.name} → ${r.slug}`), []);
});

test('every place key in the registry is folded, and no town is in it twice', () => {
  const places = JSON.parse(readFileSync(new URL('../static/places.json', import.meta.url), 'utf8')).places;
  assert.deepEqual(places.filter((p) => p.key !== placeKey(p.key)).map((p) => p.key), []);
  const seen = new Map();
  const twice = [];
  for (const p of places) {
    const id = `${p.area}|${p.key}`;
    if (seen.has(id)) twice.push(id);
    seen.set(id, p.slug);
  }
  assert.deepEqual(twice, []);
});

test('mergeRoads: new roads join, known roads keep their slug, the list is in road order', () => {
  const existing = [{ road: 'M25', slug: 'm25', type: 'M' }];

  const { roads, added } = mergeRoads(existing, ['A1(M)', 'M25', 'A14', 'M6', 'A1', 'M60', 'A406', 'B1234', 'not a road', 'A1(M)']);

  assert.equal(added, 7);
  assert.deepEqual(roads.map((r) => r.road), ['M6', 'M25', 'M60', 'A1', 'A1(M)', 'A14', 'A406', 'B1234']);
  assert.deepEqual(roads.find((r) => r.road === 'A1(M)'), { road: 'A1(M)', slug: 'a1-m', type: 'M' });
  assert.deepEqual(roads.find((r) => r.road === 'B1234'), { road: 'B1234', slug: 'b1234', type: 'B' });
  // A road that disappears from the sources keeps its page.
  assert.deepEqual(mergeRoads(roads, []).roads, roads);
});

test('ONS area names are turned into the names people use', () => {
  const cases = {
    Kent: 'Kent',
    'Bristol, City of': 'Bristol',
    'Herefordshire, County of': 'Herefordshire',
    'Kingston upon Hull, City of': 'Hull',
    'County Durham': 'County Durham',
    'City of London': 'City of London',
    'Bournemouth, Christchurch and Poole': 'Bournemouth, Christchurch and Poole',
    'St. Helens': 'St Helens',
    'Newcastle upon Tyne': 'Newcastle upon Tyne',
  };
  for (const [ons, expected] of Object.entries(cases)) assert.equal(areaName(ons), expected, ons);
});

test('flatPolys rounds to four decimals and handles polygons and multipolygons', () => {
  const polygon = { type: 'Polygon', coordinates: [[[0.123456, 51.000049], [1, 51], [1, 52], [0.123456, 51.000049]]] };
  const multi = { type: 'MultiPolygon', coordinates: [polygon.coordinates, [[[3, 51], [3.2, 51], [3.2, 51.2], [3, 51]]]] };

  assert.deepEqual(flatPolys(polygon), [[[0.1235, 51, 1, 51, 1, 52, 0.1235, 51]]]);
  assert.equal(flatPolys(multi).length, 2);
  assert.deepEqual(flatPolys({ type: 'Point', coordinates: [1, 2] }), []);
  assert.deepEqual(flatPolys(null), []);
  assert.deepEqual(bboxOf(flatPolys(multi)), [0.1235, 51, 3.2, 52]);
});

test('an authority is mapped to the area most of its works lie in', () => {
  const votes = new Map([
    ['1585', { name: 'ESSEX COUNTY COUNCIL', total: 1000, byArea: new Map([['essex', 990], ['suffolk', 10]]) }],
    // National Highways works lie all over England: no area gets a clear majority.
    ['11', { name: 'NATIONAL HIGHWAYS', total: 1000, byArea: new Map([['kent', 120], ['essex', 90], ['surrey', 80]]) }],
    ['9999', { name: 'TINY', total: 4, byArea: new Map([['kent', 4]]) }],
  ]);

  const { mapped, unmapped } = mapAuthorities(votes);

  assert.deepEqual(mapped, [{ swa: '1585', area: 'essex', name: 'ESSEX COUNTY COUNCIL', share: 0.99, total: 1000 }]);
  assert.deepEqual(
    unmapped.map((u) => [u.swa, u.reason]),
    [
      ['11', 'spread'],
      ['9999', 'few'],
    ],
  );
});

const AREAS = [
  { slug: 'kent', name: 'Kent' },
  { slug: 'surrey', name: 'Surrey' },
  { slug: 'leeds', name: 'Leeds' },
];

test('new places get a slug; the larger of two namesakes gets the plain one', () => {
  const counted = [
    { key: 'ASHFORD', raw: 'ASHFORD', area: 'surrey', n: 80, lon: -0.46, lat: 51.43 },
    { key: 'ASHFORD', raw: 'ASHFORD', area: 'kent', n: 300, lon: 0.87, lat: 51.15 },
    { key: 'WEST MALLING', raw: 'WEST MALLING', area: 'kent', n: 12, lon: 0.41, lat: 51.29 },
    { key: 'TINY HAMLET', raw: 'TINY HAMLET', area: 'kent', n: 1, lon: 0.5, lat: 51.2 },
  ];

  const { places, added } = mergePlaces([], counted, AREAS, { minCount: 3 });

  assert.equal(added, 3);
  assert.deepEqual(
    places.map((p) => [p.slug, p.name, p.area, p.n]),
    [
      ['ashford', 'Ashford', 'kent', 300],
      ['ashford-surrey', 'Ashford', 'surrey', 80],
      ['west-malling', 'West Malling', 'kent', 12],
    ],
  );
  assert.deepEqual(places[0], { key: 'ASHFORD', name: 'Ashford', slug: 'ashford', area: 'kent', lon: 0.87, lat: 51.15, n: 300 });
});

test('a place that is already registered keeps its slug for ever, whatever grows next to it', () => {
  const existing = [{ key: 'ASHFORD', name: 'Ashford', slug: 'ashford', area: 'surrey', lon: -0.46, lat: 51.43, n: 80 }];
  const counted = [
    { key: 'ASHFORD', raw: 'ASHFORD', area: 'kent', n: 300, lon: 0.87, lat: 51.15 },
    { key: 'ASHFORD', raw: 'ASHFORD', area: 'surrey', n: 95, lon: -0.461, lat: 51.431 },
  ];

  const { places, added } = mergePlaces(existing, counted, AREAS, { minCount: 3 });

  assert.equal(added, 1);
  assert.deepEqual(
    places.map((p) => [p.slug, p.area, p.n]),
    [
      ['ashford', 'surrey', 95],
      ['ashford-kent', 'kent', 300],
    ],
  );
});

test('a registered place that had no works this time stays in the registry', () => {
  const existing = [{ key: 'WEST MALLING', name: 'West Malling', slug: 'west-malling', area: 'kent', lon: 0.41, lat: 51.29, n: 12 }];

  const { places } = mergePlaces(existing, [], AREAS, { minCount: 3 });

  assert.deepEqual(places, existing);
});

test('a place with the name of its area is marked: the area page owns that name', () => {
  const { places } = mergePlaces([], [{ key: 'LEEDS', raw: 'LEEDS', area: 'leeds', n: 900, lon: -1.55, lat: 53.8 }], AREAS, { minCount: 3 });

  assert.equal(places[0].same, true);
  assert.equal(places[0].slug, 'leeds');
});

test('names that cannot be a slug, or lie in an unknown area, are left out', () => {
  const counted = [
    { key: '???', raw: '???', area: 'kent', n: 50, lon: 0.5, lat: 51.2 },
    { key: 'SOMEWHERE', raw: 'SOMEWHERE', area: 'atlantis', n: 50, lon: 0.5, lat: 51.2 },
  ];

  assert.deepEqual(mergePlaces([], counted, AREAS, { minCount: 3 }).places, []);
});
