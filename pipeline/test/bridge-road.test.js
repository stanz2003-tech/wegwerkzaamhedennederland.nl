import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBridgeRoads } from '../src/bridge-road.js';
import { loadBridgeCodes, loadRegistry } from '../src/bridges.js';
import { createRoadCourses } from '../src/road-course.js';

// The real register and the real course of the roads; the points are those of the feed.
const registry = loadRegistry();
const courses = createRoadCourses();
const codes = loadBridgeCodes();
const bridges = createBridgeRoads({ registry, courses, codes });

test('an opening in a motorway has its number, and the name of the bridge (23 September and 24 December 2026)', () => {
  // The part that opens lies 623 metres from the middle of the Haringvlietbrug.
  assert.deepEqual(bridges.at([4.40271, 51.71878]), { road: 'A29', name: 'Haringvlietbrug' });
  // Two swing bridges, one in each carriageway; the register has one page for them.
  for (const swing of [[5.3351, 53.07374], [5.33493, 53.07417]]) assert.deepEqual(bridges.at(swing), { road: 'A7', name: 'Brug bij Kornwerderzand' });
});

test('a bridge in a local road next to a motorway does not shut the motorway', () => {
  assert.equal(bridges.at([4.81528, 52.3117]), undefined, 'the Schipholweg, 94 metres from the bridge in the A9');
  assert.equal(bridges.at([6.78926, 53.16803]), undefined, 'Sappemeer, 46 metres from the A7');
  assert.deepEqual(bridges.at([4.66644, 52.02586]), { road: 'N451', name: 'Amaliabrug' }, 'not the A12, 44 metres away');
});

test('of two bridges in one road the nearest, and no name when the nearest is another bridge', () => {
  assert.deepEqual(bridges.at([5.67713, 52.85266]), { road: 'N359', name: 'Brug Prinses Margrietsluis bij Lemmer' }, 'not the one 531 metres on');
  assert.deepEqual(bridges.at([4.71671, 52.17753]), { road: 'N461' }, 'the Aardammerbrug is 1.4 km away');
});

test('an opening with the code of a register bridge has the name of that bridge (2 January 2027)', () => {
  // "Doorrijden mogelijk" on the page of the N210 with the Algerabrug open: the course had a gap of 962 metres there.
  assert.deepEqual(bridges.at([4.57852, 51.91707], 'NLCPI0211D0518200003'), { road: 'N210', name: 'Algerabrug' });
  assert.deepEqual(bridges.at([3.9105, 51.62639], 'NLZIE001380570700266'), { road: 'N256', name: 'Zeelandbrug' }, 'the part that opens lies 2 km from its middle');
});

test('the Volkerakbrug has its own name, not that of the locks under it (2 January 2027)', () => {
  assert.deepEqual(bridges.at([4.40767, 51.68871], 'NLWIS001430522800025'), { road: 'A29', name: 'Volkerakbrug' });
  assert.equal(codes.NLWIS001430522800025, undefined, 'a bridge with a page needs no name without one');
});

test('the second code of a bridge is that bridge too', () => {
  const entry = { id: 'NLXXX000000000000001', also: ['NLXXX000000000000002'], slug: 'x', name: 'Zeebrug', road: 'N1', lon: 4, lat: 52.5 };
  const book = createBridgeRoads({ registry: { bridges: [entry] }, courses });
  for (const code of [entry.id, ...entry.also]) assert.deepEqual(book.at([4, 52.5], code), { road: 'N1', name: 'Zeebrug' });
  // The N207 lies over the one head of this lock, and runs 80 metres past the other.
  assert.deepEqual(bridges.at([4.69379, 52.00229], 'NLGOU002700536400142'), { road: 'N207', name: 'Julianasluis' });
  assert.deepEqual(bridges.at([4.69341, 52.00096], 'NLGOU002700536600143'), { name: 'Julianasluis' });
});

test('the road that the register has by hand goes before the nearest one', () => {
  // The N248 begins at the end of this bridge, and the location table files its openings there; the road file has the N503 on it.
  assert.deepEqual(bridges.at([4.7387, 52.81293], 'NLSBU002340560700637'), { road: 'N248', name: 'Stolperbasculebrug' });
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

test('a bridge that the register has in a street by hand is in no road, however near one runs', () => {
  // The course of the N7 lies 14 metres from the Lage Euvelgunnerbrug in the Osloweg.
  assert.deepEqual(bridges.at([6.5996, 53.21421], 'NLGRQ000130331500009'), { name: 'Lage Euvelgunnerbrug' });
  assert.deepEqual(bridges.at([6.59968, 53.21403], 'NLGRQ000130331300009'), { road: 'N7', name: 'Hoge Euvelgunnerbrug' });
  // Without that the road counts, with the name that the page of the road and its bridge knows.
  assert.deepEqual(bridges.at([5.33493, 53.07417], 'NLKWZ003010404100552'), { road: 'A7', name: 'Brug bij Kornwerderzand' });
});

test('the railway bridge over the Spaarne in Haarlem is not the Prinsenbrug in the N200 beside it', () => {
  assert.deepEqual(bridges.at([4.64639, 52.38556], 'NLHAA002020469800079'), { name: 'Spaarnespoorbrug' });
});

test('a railway bridge shuts no road at all', () => {
  assert.equal(bridges.carriesRoad('NLHAA002020469800079'), false, 'the Spaarnespoorbrug in Haarlem');
  assert.equal(bridges.carriesRoad('NLALK002340558400407'), true, 'the Ringersbrug in Alkmaar, for cyclists');
  assert.equal(bridges.carriesRoad('NLRTM001110888700281'), true);
  assert.equal(bridges.carriesRoad('NLNIEUW0000000000001'), true, 'a code that we do not know yet');
  assert.equal(bridges.carriesRoad(undefined), true);
});

test('a bridge for cyclists or buses says so: no car stands still for it (2 January 2027)', () => {
  // The Ringersbrug opened 18 times on 2 January 2027, and the page of Alkmaar said "Kanaalkade dicht".
  assert.deepEqual(bridges.at([4.75003, 52.63361], 'NLALK002340558400407'), { name: 'Ringersbrug', veh: ['bicycle', 'moped'] });
  assert.deepEqual(bridges.at([6.55936, 53.21031], 'NLGRQ000200814100280'), { name: 'Zaanbrug', veh: ['bicycle', 'moped', 'bus'] });
  // One that lies close beside a numbered road is not in that road.
  const beside = createBridgeRoads({ registry: { bridges: [] }, courses, codes: { X: { name: 'Fietsbrug', over: 'fiets' } } });
  assert.deepEqual(beside.at([4.40271, 51.71878], 'X'), { name: 'Fietsbrug', veh: ['bicycle', 'moped'] });
});

test('a bridge in a street has its name, with or without a page of its own', () => {
  assert.deepEqual(bridges.at([6.59984, 53.21385], 'NLGRQ000135923600009'), { name: 'Langmanbrug' }, '18 metres from the N7');
  assert.deepEqual(bridges.at([4.7387, 52.63], 'NLALK002340559600427')?.name, 'Vlielandbrug', 'as in the register, without the town');
});

test('the Schipholbrug in the Schipholweg is not the one in the A9 beside it', () => {
  assert.deepEqual(bridges.at([4.81528, 52.3117], 'NLSPL002120533100119'), { name: 'Schipholdraaibrug' });
  assert.deepEqual(bridges.at([4.81586, 52.31247], 'NLSPL002120532600117'), { road: 'A9', name: 'Schipholbrug (Rijksweg A9)' });
});

test('the file with the bridges that have no page: only codes, each once, with a name that says no more than that', () => {
  const entries = Object.entries(codes);
  assert.ok(entries.length > 150, `${entries.length}`);
  const known = new Set(registry.bridges.flatMap((b) => [b.id, ...(b.also ?? [])]));
  for (const [code, { name }] of entries) {
    assert.match(code, /^NL[A-Z]{3}[0-9A-Z]{15}$/, code);
    assert.ok(!known.has(code), `${code}: the register has it`);
    assert.doesNotMatch(name ?? '(', /[()]|hoofd /, code);
  }
  const kinds = [...Object.values(codes), ...registry.bridges].map((b) => b.over).filter((over) => over !== undefined);
  assert.deepEqual([...new Set(kinds)].sort(), ['bus', 'fiets', 'spoor']);
  assert.equal(registry.bridges.find((b) => b.over && b.road), undefined, 'a bridge without cars is in no numbered road');
});

test('the course of the road goes before the register', () => {
  const entry = { id: 'NLXXX000000000000001', slug: 'x', name: 'Oude naam', road: 'N1', lon: 4.40271, lat: 51.71878 };
  const book = createBridgeRoads({ registry: { bridges: [entry] }, courses });
  assert.deepEqual(book.at([4.40271, 51.71878], entry.id), { road: 'A29', name: entry.name }, 'the code is that bridge, the course is the road');
});

test('without the course of the roads an opening has no number, only its name', () => {
  const without = createBridgeRoads({ registry, courses: createRoadCourses('/no/such/folder') });
  assert.equal(without.at([4.40271, 51.71878]), undefined);
  assert.deepEqual(without.at([4.57852, 51.91707], 'NLCPI0211D0518200003'), { name: 'Algerabrug' });
});

test('the names of the bridges in a road near a melding, for words that say which one is shut', () => {
  // "Molenbrug dicht", RWS01_SP470475_D2 on the N764 at Kampen: two nights in September 2026.
  assert.deepEqual(bridges.namesIn('N764', [5.93298, 52.54253]), ['Molenbrug']);
  assert.deepEqual(bridges.namesIn('N764', [4.9, 52.37]), [], 'far away');
  // The town behind a name is ours, and the A15 does not run over the Botlekbrug.
  assert.deepEqual(bridges.namesIn('N15', [4.22752, 51.9013]), ['Calandbrug']);
  assert.deepEqual(bridges.namesIn('A15', [4.33115, 51.87128]), []);
});
