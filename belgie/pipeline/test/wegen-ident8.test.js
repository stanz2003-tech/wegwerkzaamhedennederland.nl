import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseIdent8, roadOfIdent8 } from '../src/wegen/ident8.js';
import { MOTORWAYS, RING_NAMES, signedRoadOf } from '../src/wegen/signed-roads.js';

test('parseIdent8 splits road, index and direction', () => {
  assert.deepEqual(parseIdent8('N3680001'), { admin: 'N368', letter: 'N', index: '000', dir: 1, main: true });
  assert.deepEqual(parseIdent8('A0100002'), { admin: 'A10', letter: 'A', index: '000', dir: 2, main: true });
  assert.deepEqual(parseIdent8('R0000652'), { admin: 'R0', letter: 'R', index: '065', dir: 2, main: false });
  assert.deepEqual(parseIdent8(' n0600001 '), { admin: 'N60', letter: 'N', index: '000', dir: 1, main: true });
});

test('parseIdent8 returns undefined for values that are not an Ident8', () => {
  for (const bad of ['R4a2', 'R4t1', '', 'N368', 'N36800013', 'X0010001', 'N0010003', null, undefined, 42]) {
    assert.equal(parseIdent8(bad), undefined, String(bad));
  }
});

test('roadOfIdent8 shows the E-number of every Flemish motorway that has one', () => {
  // The mapping from belgie/README.md and the brief, verified against nl.wikipedia
  // "Lijst van Belgische autosnelwegen" (2026-12-08).
  const expected = {
    A0010001: 'E19',
    A0020001: 'E314',
    A0030001: 'E40',
    A0040001: 'E411',
    A0070001: 'E19',
    A0080001: 'E429',
    A0100001: 'E40',
    A0110001: 'E34',
    A0130001: 'E313',
    A0140001: 'E17',
    A0170001: 'E403',
    A0180001: 'E40',
    A0210001: 'E34',
    A0250001: 'E25',
  };
  for (const [ident8, road] of Object.entries(expected)) {
    const got = roadOfIdent8(ident8);
    assert.equal(got?.road, road, ident8);
    assert.equal(got?.type, 'E', ident8);
  }
});

test('roadOfIdent8 keeps the A-number of motorways without an E-number', () => {
  for (const [ident8, road] of [['A0120001', 'A12'], ['A0190002', 'A19'], ['A1120001', 'A112'], ['A2010001', 'A201']]) {
    assert.deepEqual(roadOfIdent8(ident8), { road, type: 'A', admin: road, dir: Number(ident8[7]), main: true });
  }
});

test('roadOfIdent8 maps rings and N-roads to the number on the signs', () => {
  assert.deepEqual(roadOfIdent8('R0000001'), { road: 'R0', type: 'R', admin: 'R0', dir: 1, main: true });
  assert.deepEqual(roadOfIdent8('R0040002'), { road: 'R4', type: 'R', admin: 'R4', dir: 2, main: true });
  assert.deepEqual(roadOfIdent8('N0600001'), { road: 'N60', type: 'N', admin: 'N60', dir: 1, main: true });
  assert.deepEqual(roadOfIdent8('N0089031'), { road: 'N8', type: 'N', admin: 'N8', dir: 1, main: false });
});

test('roadOfIdent8 knows a ramp of the A10 is still the E40', () => {
  assert.deepEqual(roadOfIdent8('A0100412'), { road: 'E40', type: 'E', admin: 'A10', dir: 2, main: false });
});

test('roadOfIdent8 returns undefined for B- and T-roads and for garbage', () => {
  assert.equal(roadOfIdent8('B4010001'), undefined);
  assert.equal(roadOfIdent8('T0020001'), undefined);
  assert.equal(roadOfIdent8(null), undefined);
  assert.equal(roadOfIdent8('R4a2'), undefined);
});

test('signedRoadOf leaves an unknown A-number as it is', () => {
  assert.deepEqual(signedRoadOf('A99'), { road: 'A99', type: 'A' });
  assert.deepEqual(signedRoadOf('N60'), { road: 'N60', type: 'N' });
  assert.equal(signedRoadOf('B401'), undefined);
});

test('every motorway in the table has a name and at least two direction nodes inside or near Belgium', () => {
  for (const [admin, m] of Object.entries(MOTORWAYS)) {
    assert.match(admin, /^A\d{1,3}$/);
    assert.match(m.road, /^[EA]\d{1,3}$/);
    assert.ok(m.name.length > 5, admin);
    assert.ok(m.nodes.length >= 2, admin);
    for (const [label, lon, lat] of m.nodes) {
      assert.ok(label.length > 2 && lon > 2 && lon < 6.5 && lat > 50.2 && lat < 51.7, `${admin} ${label}`);
    }
  }
});

test('the big rings carry the name people use', () => {
  assert.equal(RING_NAMES.R0, 'Ring rond Brussel');
  assert.equal(RING_NAMES.R1, 'Ring rond Antwerpen');
  assert.equal(RING_NAMES.R4, 'Ring rond Gent');
});
