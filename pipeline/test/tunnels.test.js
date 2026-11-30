import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeVildRoad } from '../src/roads.js';
import { vildTunnels } from '../src/tunnels.js';
import { loadVild } from '../src/vild.js';

// ---------------------------------------------------------------------------
// Tunnel pages (2026-11-30, groei-onderzoek 2026-11 §2.4): every named tunnel of the VILD table.
// ---------------------------------------------------------------------------

const table = vildTunnels(loadVild(), normalizeVildRoad);
const byName = (name) => table.filter((t) => t.name === name);

test('the VILD table yields the named road tunnels, each once', () => {
  assert.ok(table.length >= 35, `only ${table.length} tunnels`);
  for (const t of table) {
    assert.match(t.name, /tunnel/i);
    assert.match(t.id, /^VILD-\d+$/, 'a VILD id: never openings, like a VILD bridge');
    assert.match(t.road, /^[ANs]\d/, `bad road ${t.road}`);
    assert.equal(t.roads[0], t.road);
    assert.ok(t.lon > 3 && t.lon < 7.3 && t.lat > 50.7 && t.lat < 53.6, `${t.name} lies in the Netherlands`);
  }
  assert.equal(new Set(table.map((t) => t.id)).size, table.length, 'ids are unique');
  assert.equal(new Set(table.map((t) => t.name.toLowerCase())).size, table.length, 'one entry per name');
  for (const name of ['Coentunnel', 'Beneluxtunnel', 'Heinenoordtunnel', 'Velsertunnel', 'Westerscheldetunnel', 'Drechttunnel', 'Kiltunnel', 'Wijkertunnel']) {
    assert.equal(byName(name).length, 1, `${name} is in the list`);
  }
});

test('a tunnel with a row per carriageway or road is one tunnel, at the middle of its rows', () => {
  const [lrt] = byName('Leidsche Rijntunnel');
  assert.deepEqual(lrt.roads, ['A2'], '"A2" and "A2 hrb" are the same road');
  assert.equal(lrt.nrs.length, 2);
  assert.ok(lrt.lat > 52.077 && lrt.lat < 52.098, 'between the two rows');
  const [kwa] = byName('Koning Willem-Alexandertunnel');
  assert.equal(kwa.road, 'A2', 'the motorway before the N-road');
  assert.deepEqual(kwa.roads, ['A2', 'N2']);
});

test('keeps what it passes under, and leaves out tunnels we cannot tie to a road page', () => {
  assert.equal(byName('Coentunnel')[0].water, 'IJ');
  assert.equal(byName('Heinenoordtunnel')[0].road, 'A29');
  assert.equal(byName('Westerscheldetunnel')[0].road, 'N62');
  assert.equal(byName('Maastunnel').length, 0, 'R112 is Rotterdam\'s own number, no melding carries it');
  assert.equal(byName('Spoortunnel').length, 0, 'a description, not a name');
});
