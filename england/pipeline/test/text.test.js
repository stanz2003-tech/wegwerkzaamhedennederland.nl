import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean, orgLabel, placeLabel, roadOf, streetLabel } from '../src/text.js';

test('place names from the street gazetteer get their usual capitals', () => {
  const cases = {
    ALDHAM: 'Aldham',
    'WITHAM ST HUGHS': 'Witham St Hughs',
    'STOKE-ON-TRENT': 'Stoke-on-Trent',
    'NEWCASTLE UPON TYNE': 'Newcastle upon Tyne',
    'BARROW-IN-FURNESS': 'Barrow-in-Furness',
    'ASHBY-DE-LA-ZOUCH': 'Ashby-de-la-Zouch',
    'CHAPEL-EN-LE-FRITH': 'Chapel-en-le-Frith',
    'WESTON-SUPER-MARE': 'Weston-super-Mare',
    "KING'S LYNN": "King's Lynn",
    "BISHOP'S STORTFORD": "Bishop's Stortford",
    'ISLE OF WIGHT': 'Isle of Wight',
    'COPDOCK AND WASHBROOK': 'Copdock and Washbrook',
    'THE ROOKERY': 'The Rookery',
    'ST. HELENS': 'St. Helens',
    '  west   ealing ': 'West Ealing',
    'Milton Keynes': 'Milton Keynes',
  };
  for (const [raw, expected] of Object.entries(cases)) assert.equal(placeLabel(raw), expected, raw);
});

test('street names keep road numbers and junction letters in capitals', () => {
  const cases = {
    'ELMSETT ROAD': 'Elmsett Road',
    'A21 FROM J A28/A2100 TO J B2244': 'A21 from J A28/A2100 to J B2244',
    'M65 J5 LEAVE W': 'M65 J5 Leave W',
    'A12 J A130/A1114 JOIN NE': 'A12 J A130/A1114 Join NE',
    'A1(M) NORTHBOUND': 'A1(M) Northbound',
    'WOODWALTON BRIDLEWAY 11': 'Woodwalton Bridleway 11',
    'FOOTPATH FRONTING 11 TO 25 AND 30 TO 42 WESTMINSTER CLOSE': 'Footpath fronting 11 to 25 and 30 to 42 Westminster Close',
    "ST JOHN'S ROAD": "St John's Road",
    'HIGH STREET (B1234)': 'High Street (B1234)',
    'THE STREET': 'The Street',
    'ROAD FROM A1 TO THE GREEN': 'Road from A1 to the Green',
  };
  for (const [raw, expected] of Object.entries(cases)) assert.equal(streetLabel(raw), expected, raw);
});

test('organisation names are only recased when they shout', () => {
  const cases = {
    'CADENT GAS LIMITED': 'Cadent Gas Limited',
    BT: 'BT',
    'UK POWER NETWORKS EASTERN & LONDON': 'UK Power Networks Eastern & London',
    'SOUTHERN GAS NETWORKS PLC': 'Southern Gas Networks plc',
    'United Utilities Water Ltd': 'United Utilities Water Ltd',
    'WALES AND WEST UTILITIES LTD': 'Wales and West Utilities Ltd',
    'SCOTTISH AND SOUTHERN POWER DISTRIBUTION (SSEPD)': 'Scottish and Southern Power Distribution (SSEPD)',
    'TRANSPORT FOR LONDON (TFL)': 'Transport for London (TfL)',
    'LONDON BOROUGH OF SOUTHWARK': 'London Borough of Southwark',
    'AFFINITY WATER - C': 'Affinity Water',
    'mua Electricity Limited': 'mua Electricity Limited',
    'NORTHERN POWERGRID (YORKSHIRE) PLC': 'Northern Powergrid (Yorkshire) plc',
    'BRIGHTON & HOVE CITY COUNCIL': 'Brighton & Hove City Council',
    'ST. HELENS COUNCIL': 'St. Helens Council',
  };
  for (const [raw, expected] of Object.entries(cases)) assert.equal(orgLabel(raw), expected, raw);
});

test('the road number is only read from the start of the street name', () => {
  assert.deepEqual(roadOf('A21 FROM J A28/A2100 TO J B2244'), { road: 'A21', roadType: 'A' });
  assert.deepEqual(roadOf('M65 J5 LEAVE W'), { road: 'M65', roadType: 'M' });
  assert.deepEqual(roadOf('A1(M) NORTHBOUND'), { road: 'A1(M)', roadType: 'M' });
  assert.deepEqual(roadOf('a38(m) aston expressway'), { road: 'A38(M)', roadType: 'M' });
  assert.deepEqual(roadOf('B1234 HIGH STREET'), { road: 'B1234', roadType: 'B' });
  assert.deepEqual(roadOf('A49'), { road: 'A49', roadType: 'A' });
  // A number further on is the road the street meets, not the street itself.
  assert.equal(roadOf('HIGH STREET (B1234)'), undefined);
  assert.equal(roadOf('ROAD FROM A1 TO THE GREEN'), undefined);
  assert.equal(roadOf('A1 PARADE'), undefined);
  assert.equal(roadOf('ABBEY ROAD'), undefined);
  assert.equal(roadOf('A12345 ROAD'), undefined);
  assert.equal(roadOf(undefined), undefined);
});

test('clean trims, collapses spaces, drops control characters and caps the length', () => {
  assert.equal(clean('  HIGH \t STREET\n'), 'HIGH STREET');
  assert.equal(clean('a\u0000b\u0007c'), 'abc');
  assert.equal(clean('x'.repeat(500), 20), 'x'.repeat(20));
  assert.equal(clean(''), undefined);
  assert.equal(clean('   '), undefined);
  assert.equal(clean(null), undefined);
  assert.equal(clean(42), undefined);
});
