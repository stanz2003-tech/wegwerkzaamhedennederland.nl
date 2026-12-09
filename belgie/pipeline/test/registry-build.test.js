import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGemeenten, buildPlaces, disambiguateSlugs, labelPoint, pickPlaceCoordinate, placeName, PROVINCE_CODES, provinceOfNis, roundedPolygons } from '../src/registry-build.js';

/** @param {number} lon @param {number} lat @param {number} size */
function square(lon, lat, size) {
  return [
    [lon, lat],
    [lon + size, lat],
    [lon + size, lat + size],
    [lon, lat + size],
    [lon, lat],
  ];
}

/** @param {string} nis @param {string} naam @param {number[][][][]} coordinates */
function feature(nis, naam, coordinates) {
  return { properties: { NISCODE: nis, NAAM: naam }, geometry: { type: 'MultiPolygon', coordinates } };
}

test('provinceOfNis reads the province from the first digit of the NIS code', () => {
  assert.deepEqual(provinceOfNis('13008'), { prov: 'Antwerpen', provCode: 'BE-VAN' });
  assert.deepEqual(provinceOfNis('24062'), { prov: 'Vlaams-Brabant', provCode: 'BE-VBR' });
  assert.deepEqual(provinceOfNis('31005'), { prov: 'West-Vlaanderen', provCode: 'BE-VWV' });
  assert.deepEqual(provinceOfNis('44021'), { prov: 'Oost-Vlaanderen', provCode: 'BE-VOV' });
  assert.deepEqual(provinceOfNis('71016'), { prov: 'Limburg', provCode: 'BE-VLI' });
  assert.equal(provinceOfNis('62063'), undefined);
  assert.equal(PROVINCE_CODES.length, 5);
});

test('roundedPolygons rounds to five decimals, accepts Polygon and MultiPolygon and drops collapsed rings', () => {
  const precise = [[[4.123456789, 51.0], [4.2, 51.0], [4.2, 51.1], [4.123456789, 51.0]]];
  const collapsed = [[[4.0000001, 51.0], [4.0000002, 51.0], [4.0000003, 51.0], [4.0000001, 51.0]]];

  assert.deepEqual(roundedPolygons({ type: 'Polygon', coordinates: precise }), [[[[4.12346, 51], [4.2, 51], [4.2, 51.1], [4.12346, 51]]]]);
  assert.equal(roundedPolygons({ type: 'MultiPolygon', coordinates: [precise, collapsed] }).length, 1);
  assert.deepEqual(roundedPolygons(null), []);
  assert.deepEqual(roundedPolygons({ type: 'Point', coordinates: [4, 51] }), []);
});

test('labelPoint is the centroid of the largest part when that lies inside', () => {
  const polygons = [[square(4, 51, 0.001)], [square(4.1, 51.1, 0.02)]];

  assert.deepEqual(labelPoint(polygons), [4.11, 51.11]);
});

test('labelPoint moves to the outline when the centroid falls outside a crescent', () => {
  const crescent = [
    [4.0, 51.0],
    [4.1, 51.0],
    [4.1, 51.1],
    [4.09, 51.1],
    [4.09, 51.01],
    [4.0, 51.01],
    [4.0, 51.0],
  ];

  const point = labelPoint([[crescent]]);

  assert.ok(crescent.some((p) => p[0] === point[0] && p[1] === point[1]));
  assert.throws(() => labelPoint([]), /no polygon/);
});

test('buildGemeenten makes registry entries and polygons, sorted by name', () => {
  const features = [feature('44021', 'Gent', [[square(3.7, 51.0, 0.1)]]), feature('13008', 'Geel', [[square(4.9, 51.1, 0.1)]])];

  const { gemeenten, geo } = buildGemeenten(features);

  assert.deepEqual(gemeenten, [
    { code: '13008', naam: 'Geel', slug: 'geel', prov: 'Antwerpen', provCode: 'BE-VAN', lon: 4.95, lat: 51.15 },
    { code: '44021', naam: 'Gent', slug: 'gent', prov: 'Oost-Vlaanderen', provCode: 'BE-VOV', lon: 3.75, lat: 51.05 },
  ]);
  assert.deepEqual(geo.map((g) => [g.code, g.naam, g.polygons.length]), [['13008', 'Geel', 1], ['44021', 'Gent', 1]]);
});

test('buildGemeenten refuses a feature without a Flemish NIS code or without geometry', () => {
  assert.throws(() => buildGemeenten([feature('62063', 'Luik', [[square(5.5, 50.6, 0.1)]])]), /unusable feature 62063 Luik/);
  assert.throws(() => buildGemeenten([feature('44021', 'Gent', [])]), /unusable feature/);
});

test('placeName writes postal names in capitals as names and follows the spelling of the municipality', () => {
  assert.equal(placeName('GENT', 'Gent'), 'Gent');
  assert.equal(placeName('SINT-PIETERS-LEEUW', 'Sint-Pieters-Leeuw'), 'Sint-Pieters-Leeuw');
  assert.equal(placeName(' Drongen ', 'Gent'), 'Drongen');
  assert.equal(placeName('KNOKKE-HEIST', 'Knokke-Heist'), 'Knokke-Heist');
});

test('pickPlaceCoordinate takes the first street in the postcode that is named after the place and lies inside', () => {
  const results = [
    { Zipcode: null, Thoroughfarename: null, Location: { Lon_WGS84: 3.7255, Lat_WGS84: 51.0744 } },
    { Zipcode: '9180', Thoroughfarename: 'Drongendreef', Location: { Lon_WGS84: 3.9436, Lat_WGS84: 51.185 } },
    { Zipcode: '9031', Thoroughfarename: 'Kerkstraat', Location: { Lon_WGS84: 3.66, Lat_WGS84: 51.05 } },
    { Zipcode: '9031', Thoroughfarename: 'Drongenplein', Location: { Lon_WGS84: 3.662764878, Lat_WGS84: 51.050273515 } },
  ];
  const place = { code: '9031', naam: 'Drongen' };

  assert.deepEqual(pickPlaceCoordinate(results, place, () => true), [3.66276, 51.05027]);
  assert.equal(pickPlaceCoordinate(results, place, () => false), undefined);
  assert.equal(pickPlaceCoordinate(undefined, place, () => true), undefined);
  assert.equal(pickPlaceCoordinate([{ Zipcode: '9031', Thoroughfarename: 'Drongenplein', Location: {} }], place, () => true), undefined);
});

test('buildPlaces merges the postcodes of one place, marks a missing coordinate and skips other regions', () => {
  const gemeenten = [
    { code: '11002', naam: 'Antwerpen', slug: 'antwerpen', prov: 'Antwerpen', provCode: 'BE-VAN', lon: 4.4, lat: 51.22 },
    { code: '44021', naam: 'Gent', slug: 'gent', prov: 'Oost-Vlaanderen', provCode: 'BE-VOV', lon: 3.72, lat: 51.05 },
  ];
  const postinfo = [
    { code: '2018', gemeenteCode: '11002', names: ['ANTWERPEN'] },
    { code: '2000', gemeenteCode: '11002', names: ['ANTWERPEN'] },
    { code: '9031', gemeenteCode: '44021', names: ['Drongen'] },
    { code: '1000', gemeenteCode: '21004', names: ['BRUSSEL'] },
  ];
  /** @type {Record<string, [number, number]>} */
  const coords = { '9031|Drongen': [3.66276, 51.05027] };

  const places = buildPlaces(postinfo, gemeenten, (key) => coords[key]);

  assert.deepEqual(places, [
    { code: '2000', naam: 'Antwerpen', slug: 'antwerpen', gemeente: 'Antwerpen', gemeenteCode: '11002', prov: 'Antwerpen', provCode: 'BE-VAN', lon: 4.4, lat: 51.22, codes: ['2000', '2018'], approx: true },
    { code: '9031', naam: 'Drongen', slug: 'drongen', gemeente: 'Gent', gemeenteCode: '44021', prov: 'Oost-Vlaanderen', provCode: 'BE-VOV', lon: 3.66276, lat: 51.05027 },
  ]);
});

test('disambiguateSlugs appends the municipality to every place that shares a slug, then the postcode', () => {
  const base = { prov: 'x', provCode: 'BE-VAN', lon: 4, lat: 51 };
  const places = [
    { ...base, code: '8301', naam: 'Ramskapelle', slug: 'ramskapelle', gemeente: 'Knokke-Heist', gemeenteCode: '31043' },
    { ...base, code: '8620', naam: 'Ramskapelle', slug: 'ramskapelle', gemeente: 'Nieuwpoort', gemeenteCode: '38016' },
    { ...base, code: '9000', naam: 'Gent', slug: 'gent', gemeente: 'Gent', gemeenteCode: '44021' },
    { ...base, code: '1000', naam: 'Dorp', slug: 'dorp', gemeente: 'A', gemeenteCode: '1' },
    { ...base, code: '1001', naam: 'Dorp', slug: 'dorp', gemeente: 'A', gemeenteCode: '1' },
  ];

  const slugs = disambiguateSlugs(places).map((p) => p.slug);

  assert.deepEqual(slugs, ['ramskapelle-knokke-heist', 'ramskapelle-nieuwpoort', 'gent', 'dorp-a-1000', 'dorp-a-1001']);
  assert.equal(places[0].slug, 'ramskapelle');
});
