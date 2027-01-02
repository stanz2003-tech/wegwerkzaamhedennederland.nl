import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBridgeRoads } from '../src/bridge-road.js';
import { loadRegistry } from '../src/bridges.js';

// The real register and the real course of the roads; the points are those of the feed.
const registry = loadRegistry();
const bridges = createBridgeRoads({ registry });

test('an opening in a motorway has its number, and the name of the bridge (23 September and 24 December 2026)', () => {
  // The part that opens lies 623 metres from the middle of the Haringvlietbrug.
  assert.deepEqual(bridges.at([4.40271, 51.71878]), { road: 'A29', name: 'Haringvlietbrug' });
  // Two swing bridges, one in each carriageway; the register has one page for them.
  for (const swing of [[5.3351, 53.07374], [5.33493, 53.07417]]) assert.deepEqual(bridges.at(swing), { road: 'A7', name: 'Brug over de Lorentzsluis' });
});

test('a bridge in a local road next to a motorway does not shut the motorway', () => {
  assert.equal(bridges.at([4.81528, 52.3117]), undefined, 'the Schipholweg, 94 metres from the bridge in the A9');
  assert.equal(bridges.at([6.78926, 53.16803]), undefined, 'Sappemeer, 46 metres from the A7');
  assert.deepEqual(bridges.at([4.66644, 52.02586]), { road: 'N451', name: 'Amaliabrug' }, 'not the A12, 44 metres away');
});

test('of two bridges in one road the nearest, and no name when the nearest is another bridge', () => {
  assert.deepEqual(bridges.at([5.67713, 52.85266]), { road: 'N359', name: 'Brug over het Prinses Margrietkanaal bij De Fryske Marren' }, 'not the one 531 metres on');
  assert.deepEqual(bridges.at([4.71671, 52.17753]), { road: 'N461' }, 'the Aardammerbrug is 1.4 km away');
});

test('an opening with the code of a register bridge has the name of that bridge (2 January 2027)', () => {
  // "Doorrijden mogelijk" on the page of the N210 with the Algerabrug open: the course had a gap of 962 metres there.
  assert.deepEqual(bridges.at([4.57852, 51.91707], 'NLCPI0211D0518200003'), { road: 'N210', name: 'Algerabrug' });
  assert.deepEqual(bridges.at([3.9105, 51.62639], 'NLZIE001380570700266'), { road: 'N256', name: 'Zeelandbrug' }, 'the part that opens lies 2 km from its middle');
});

test('a bridge beside the course of its road does not shut that road, and keeps its name (2 January 2027)', () => {
  // The Botlekbrug opens every day. The A15 goes on through the Botlektunnel, 59 metres away.
  assert.deepEqual(bridges.at([4.33115, 51.87128], 'NLRTM001110888700281'), { name: 'Botlekbrug' });
});

test('where the course of a road has a gap the number of the register counts', () => {
  // The road file leaves out the stretches that a town keeps, and every s-road. Most openings come with a
  // number from the location table; this is for one that does not.
  const at = (/** @type {string} */ id) => registry.bridges.filter((b) => b.id === id).map((b) => bridges.at([b.lon, b.lat], id))[0];
  assert.deepEqual(at('NLSPI001110572700266'), { road: 'N492', name: 'Spijkenisserbrug' });
  assert.deepEqual(at('NLHAA002020471100102'), { road: 'N205', name: 'Buitenrustbrug' });
  assert.deepEqual(at('NLAMS002120530000008'), { road: 's100', name: 'Westerkeersluisbrug' });
  // Every bridge that is known by a road shuts a road, except the one that its road runs past.
  const inNone = registry.bridges.filter((b) => b.road && !b.id.startsWith('VILD-') && !at(b.id)?.road);
  assert.deepEqual(inNone.map((b) => b.name), ['Botlekbrug']);
});

test('a road that the register has by hand counts where the road file has no number', () => {
  // The signs lead the N15 over the Calandbrug; the A15 goes through the Thomassentunnel beside it.
  assert.deepEqual(bridges.at([4.22752, 51.9013], 'NLRTM001164917000018'), { road: 'N15', name: 'Calandbrug bij Botlek Rotterdam' });
});

test('the railway bridge over the Spaarne in Haarlem is not the Prinsenbrug in the N200 beside it', () => {
  assert.equal(bridges.at([4.64639, 52.38556], 'NLHAA002020469800079'), undefined);
});

test('the Schipholbrug in the Schipholweg is not the one in the A9 beside it', () => {
  assert.equal(bridges.at([4.81528, 52.3117], 'NLSPL002120533100119'), undefined);
  assert.deepEqual(bridges.at([4.81586, 52.31247], 'NLSPL002120532600117'), { road: 'A9', name: 'Schipholbrug (Rijksweg A9)' });
});

test('the course of the road goes before the register', () => {
  const entry = { id: 'NLXXX000000000000001', slug: 'x', name: 'Oude naam', road: 'N1', lon: 4.40271, lat: 51.71878 };
  assert.deepEqual(createBridgeRoads({ registry: { bridges: [entry] } }).at([4.40271, 51.71878], entry.id), { road: 'A29' });
});

test('without the course of the roads an opening has no number, only its name', () => {
  const without = createBridgeRoads({ registry, linesDir: '/no/such/folder' });
  assert.equal(without.at([4.40271, 51.71878]), undefined);
  assert.deepEqual(without.at([4.57852, 51.91707], 'NLCPI0211D0518200003'), { name: 'Algerabrug' });
});
