import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  bridgeFallbackName,
  canonicalBridgeName,
  createBridgeBook,
  DEFAULT_REGISTRY_PATH,
  disambiguateNames,
  GENERIC_STREET_FUNCTION,
  linkCodes,
  loadRegistry,
  loadSeen,
  matchOfTable,
  matchVildBridge,
  MAX_OPENINGS,
  metersBetween,
  OPENINGS_DAYS,
  RIS_MATCH_M,
  vildBridges,
} from '../src/bridges.js';
import { assignSlugs, registryEntry, serialize } from '../bin/build-bruggen.js';
import { createRoadCourses } from '../src/road-course.js';
import { normalizeVildRoad } from '../src/roads.js';
import { loadVild } from '../src/vild.js';
import { slugify } from '../src/slug.js';
import { createVild } from '../src/vild.js';
import { VILD_SAMPLE } from './helpers.js';

const NOW = Date.parse('2026-09-10T12:00:00Z');
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const iso = (/** @type {number} */ ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const vild = createVild(VILD_SAMPLE);
const tmp = () => mkdtempSync(join(tmpdir(), 'wegwerk-brug-'));

const REGISTRY = {
  version: '2026-09-08',
  bridges: [
    { id: 'NLALK002340557700383', slug: 'leeghwaterbrug', name: 'Leeghwaterbrug', road: 'N242', water: 'Noordhollandsch Kanaal', gemeente: 'Alkmaar', prov: 'Noord-Holland', provCode: 'PV27', lon: 4.76806, lat: 52.61654 },
    { id: 'NLSTILLE00000000001', slug: 'stille-brug', name: 'Stille Brug', gemeente: 'Nergens', lon: 5, lat: 52 },
  ],
};

test('the committed registry loads and a missing file is not fatal', () => {
  const real = loadRegistry(DEFAULT_REGISTRY_PATH);
  assert.ok(Array.isArray(real.bridges));
  assert.ok(real.bridges.length > 100, `only ${real.bridges.length} bridges in the registry`);
  for (const b of real.bridges.slice(0, 50)) {
    assert.equal(typeof b.id, 'string');
    assert.equal(typeof b.slug, 'string');
    assert.equal(typeof b.name, 'string');
    assert.equal(typeof b.lon, 'number');
    assert.equal(typeof b.lat, 'number');
  }
  assert.deepEqual(loadRegistry(join(tmp(), 'nope.json')), { version: '0', bridges: [] });
  const bad = join(tmp(), 'bad.json');
  writeFileSync(bad, '{"bridges": 3}');
  assert.throws(() => loadRegistry(bad), /Invalid bridge registry/);
});

test('RIS-code lookup: registry entry wins over the fallback name', () => {
  const book = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  book.note({ ris: 'NLALK002340557700383', point: [4.76806, 52.61654], start: iso(NOW + 2 * HOUR), end: iso(NOW + 2 * HOUR + 600000), openNow: false });
  const [entry] = book.build();
  assert.equal(entry.name, 'Leeghwaterbrug');
  assert.equal(entry.slug, 'leeghwaterbrug');
  assert.equal(entry.road, 'N242');
  assert.equal(entry.water, 'Noordhollandsch Kanaal');
  assert.equal(entry.gemeente, 'Alkmaar');
  assert.equal(entry.openNow, false);
  assert.deepEqual(entry.openings, [['2026-09-10T14:00:00Z', '2026-09-10T14:10:00Z']]);
  // key order follows the BridgeEntry contract
  assert.deepEqual(Object.keys(entry), ['id', 'slug', 'name', 'road', 'water', 'gemeente', 'prov', 'lon', 'lat', 'openNow', 'openings']);
});

test('an opening says what goes over the bridge when that is not cars', () => {
  const entryOf = (/** @type {object} */ more) => {
    const registry = /** @type {any} */ ({ bridges: [{ id: 'NLXXX000000000000001', slug: 'x', name: 'Fietsbrug', hand: true, lon: 5, lat: 52, ...more }] });
    const book = createBridgeBook({ registry, nowMs: NOW, vild });
    book.note({ ris: 'NLXXX000000000000001', point: [5, 52], start: iso(NOW), openNow: true });
    return book.build()[0];
  };
  assert.equal(entryOf({ over: 'fiets' }).over, 'fiets');
  // For all traffic nothing is said, and how the name came into the register is nobody's business.
  assert.deepEqual(Object.keys(entryOf({})).filter((key) => ['over', 'hand'].includes(key)), []);
});

test('openings: one swing reported by several sensors becomes one row, not three', () => {
  // Real shape from the Alkmaar cycle bridge on 2026-09-19: the same swing arrives three times,
  // two minutes apart, each with its own situation id. Before merging, the page listed three
  // separate openings within ten minutes.
  const book = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  const id = 'NLALK002340557700383';
  const swing = (/** @type {number} */ startOffset, /** @type {number} */ lengthMin) =>
    book.note({ ris: id, point: [4.768, 52.616], start: iso(NOW + startOffset), end: iso(NOW + startOffset + lengthMin * 60000), openNow: false });
  swing(2 * HOUR, 6);
  swing(2 * HOUR + 2 * 60000, 6);
  swing(2 * HOUR + 4 * 60000, 6);
  // A genuinely separate opening an hour later must survive as its own row.
  swing(3 * HOUR, 6);

  const [entry] = book.build();

  assert.equal(entry.openings.length, 2);
  assert.deepEqual(entry.openings[0], ['2026-09-10T14:00:00Z', '2026-09-10T14:10:00Z']);
  assert.deepEqual(entry.openings[1], ['2026-09-10T15:00:00Z', '2026-09-10T15:06:00Z']);
});

test('openings: aggregated per bridge, only now + 7 days, sorted, de-duplicated, capped', () => {
  const book = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  const id = 'NLALK002340557700383';
  const add = (/** @type {number} */ offset) => book.note({ ris: id, point: [4.768, 52.616], start: iso(NOW + offset), end: iso(NOW + offset + 600000), openNow: false });
  add(3 * HOUR);
  add(HOUR);
  add(HOUR); // duplicate
  add(-5 * DAY); // over
  add((OPENINGS_DAYS + 3) * DAY); // beyond the horizon
  // Half-hour spacing keeps these apart: openings that overlap are merged, not counted twice
  // (see the test below), so a one-minute cadence here would collapse into a single row.
  for (let i = 0; i < MAX_OPENINGS + 10; i++) add(2 * DAY + i * 30 * 60000);
  const [entry] = book.build();
  assert.equal(entry.openings.length, MAX_OPENINGS);
  assert.deepEqual(entry.openings[0], ['2026-09-10T13:00:00Z', '2026-09-10T13:10:00Z']);
  assert.deepEqual(entry.openings[1], ['2026-09-10T15:00:00Z', '2026-09-10T15:10:00Z']);
  for (let i = 1; i < entry.openings.length; i++) assert.ok(entry.openings[i - 1][0] <= entry.openings[i][0], 'not sorted');
});

test('a bridge without openings in the window is dropped unless it is open now', () => {
  const book = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  book.note({ ris: 'NLALK002340557700383', point: [4.768, 52.616], start: iso(NOW - 5 * DAY), end: iso(NOW - 5 * DAY + 600000), openNow: false });
  assert.deepEqual(book.build(), []);

  const open = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  open.note({ ris: 'NLSTILLE00000000001', point: [5, 52], start: iso(NOW), openNow: true });
  const built = open.build();
  assert.equal(built.length, 1);
  assert.equal(built[0].openNow, true);
});

test('unknown bridges get a VILD P3.2 name, else the fallback naming rules', () => {
  const book = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  // 7031 is a P3.2 row: name1 "Eembrug", road "A1", water "Eem"
  book.note({ ris: 'NLNEW0000000000000A', point: [5.3081, 52.2187], alertC: '7031', start: iso(NOW + HOUR), openNow: false });
  // no AlertC: fall back to the geocoded street and place
  book.note({ ris: 'NLNEW0000000000000B', point: [4.9, 52.3], start: iso(NOW + HOUR), openNow: false });
  // nothing at all
  book.note({ ris: 'NLNEW0000000000000C', point: [4.7, 52.1], start: iso(NOW + HOUR), openNow: false });
  const places = {
    '4.9,52.3': { straat: 'Amstelveenseweg', woonplaats: 'Amsterdam', gemeente: 'Amsterdam', prov: 'Noord-Holland' },
  };
  const built = book.build((lon, lat) => places[`${lon},${lat}`]);
  const byId = Object.fromEntries(built.map((b) => [b.id, b]));
  assert.equal(byId['NLNEW0000000000000A'].name, 'Eembrug');
  assert.equal(byId['NLNEW0000000000000A'].road, 'A1');
  assert.equal(byId['NLNEW0000000000000A'].water, 'Eem');
  assert.equal(byId['NLNEW0000000000000A'].slug, 'eembrug-000a');
  assert.equal(byId['NLNEW0000000000000B'].name, 'Brug Amstelveenseweg, Amsterdam');
  assert.equal(byId['NLNEW0000000000000B'].woonplaats, 'Amsterdam');
  assert.equal(byId['NLNEW0000000000000B'].slug, 'brug-amstelveenseweg-amsterdam-000b');
  assert.equal(byId['NLNEW0000000000000C'].name, 'Brug NLNEW0000000000000C');
  // coordinates are rounded to 5 decimals
  assert.equal(byId['NLNEW0000000000000A'].lon, 5.3081);
});

test('the seen cache grows with unseen ids and keeps firstSeen for known ones', () => {
  const dir = tmp();
  const seenPath = join(dir, 'bruggen-seen.json');
  writeFileSync(
    seenPath,
    JSON.stringify([{ id: 'NLALK002340557700383', lon: 4.768, lat: 52.616, firstSeen: '2026-01-01T00:00:00Z', lastSeen: '2026-01-02T00:00:00Z' }]),
  );
  const book = createBridgeBook({ registry: REGISTRY, seenPath, nowMs: NOW, vild });
  book.note({ ris: 'NLALK002340557700383', point: [4.768, 52.616], alertC: '3460', start: iso(NOW + HOUR), openNow: false });
  book.note({ ris: 'NLNEW0000000000000A', point: [5.30814321, 52.21871234], alertC: '7031', start: iso(NOW + HOUR), openNow: false });
  book.note({ ris: 'NLNEW0000000000000A', point: [5.3081, 52.2187], start: iso(NOW + 2 * HOUR), openNow: false }); // same bridge again
  assert.equal(book.saveSeen(), 1, 'exactly one new id');

  const seen = loadSeen(seenPath);
  assert.deepEqual(seen.map((s) => s.id), ['NLALK002340557700383', 'NLNEW0000000000000A']);
  const known = seen[0];
  assert.equal(known.firstSeen, '2026-01-01T00:00:00Z', 'firstSeen is never overwritten');
  assert.equal(known.lastSeen, new Date(NOW).toISOString());
  assert.equal(known.alertC, '3460', 'a newly observed AlertC code is filled in');
  const fresh = seen[1];
  assert.equal(fresh.firstSeen, new Date(NOW).toISOString());
  assert.equal(fresh.lon, 5.30814, 'coordinates rounded to 5 decimals');
  assert.equal(fresh.alertC, '7031');
  assert.equal(book.newSeen(), 1);

  // an unreadable or missing cache is not fatal
  writeFileSync(seenPath, 'not json');
  assert.deepEqual(loadSeen(seenPath), []);
  assert.deepEqual(loadSeen(join(dir, 'missing.json')), []);
  // without a path nothing is written
  const noPath = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  assert.equal(noPath.saveSeen(), 0);
  assert.equal(existsSync(join(dir, 'nothing.json')), false);
});

test('entries are sorted by id and the observed map is exposed for geocoding', () => {
  const book = createBridgeBook({ registry: REGISTRY, nowMs: NOW, vild });
  for (const id of ['NLZZZ0000000000000Z', 'NLAAA0000000000000A', 'NLMMM0000000000000M']) {
    book.note({ ris: id, point: [5, 52], start: iso(NOW + HOUR), openNow: false });
  }
  assert.deepEqual(book.build().map((b) => b.id), ['NLAAA0000000000000A', 'NLMMM0000000000000M', 'NLZZZ0000000000000Z']);
  assert.equal(book.observed.size, 3);
  assert.equal(book.registrySize, 2);
  assert.deepEqual([...book.observed.values()][0], { lon: 5, lat: 52, alertC: undefined, openNow: false, openings: [{ start: iso(NOW + HOUR), end: undefined }] });
});

test('the seen-cache file is one JSON object per line (small diffs when committed)', () => {
  const seenPath = join(tmp(), 'bruggen-seen.json');
  const book = createBridgeBook({ registry: REGISTRY, seenPath, nowMs: NOW, vild });
  book.note({ ris: 'NLAAA0000000000000A', point: [5, 52], start: iso(NOW), openNow: true });
  book.note({ ris: 'NLBBB0000000000000B', point: [5, 52], start: iso(NOW), openNow: true });
  book.saveSeen();
  const text = readFileSync(seenPath, 'utf8');
  assert.equal(text.trim().split('\n').length, 2);
  assert.equal(JSON.parse(text).length, 2);
});

// ---------------------------------------------------------------------------
// Naming rules (bug: 104 of 108 names were reverse-geocoded fallbacks, several
// of them nonsense). Every input below is a real string from the old registry.
// ---------------------------------------------------------------------------

test('a street that already ends in brug/burg/sluis becomes the name itself', () => {
  // was "Brug in de Ringersbrug bij Alkmaar"
  assert.equal(bridgeFallbackName({ id: 'NLALK002340558400407', street: 'Ringersbrug', place: 'Alkmaar' }), 'Ringersbrug, Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Vlielandbrug', place: 'Alkmaar' }), 'Vlielandbrug, Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Koedijkervlotbrug', place: 'Alkmaar' }), 'Koedijkervlotbrug, Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Julianasluis', place: 'Gouda' }), 'Julianasluis, Gouda');
  // an inventory number after the street name is not part of the name
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Kinkerbrug 0266', place: 'Amsterdam' }), 'Kinkerbrug, Amsterdam');
  // without a place the bare street name is still a fine name
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Ringersbrug' }), 'Ringersbrug');
  // never "Brug in de <X>brug"
  for (const street of ['Ringersbrug', 'Vlielandbrug', 'Koedijkervlotbrug']) {
    assert.ok(!/^Brug in de/.test(bridgeFallbackName({ id: 'X', street, place: 'Alkmaar' })));
  }
});

test('generic street types are named by function, never "Brug in de Fietspad"', () => {
  // was "Brug in de Fietspad bij Alkmaar"
  assert.equal(bridgeFallbackName({ id: 'NLALK002340559000415', street: 'Fietspad', place: 'Alkmaar' }), 'Fietsbrug bij Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Voetpad', place: 'Alkmaar' }), 'Voetgangersbrug bij Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Parallelweg', place: 'Alkmaar' }), 'Brug bij Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'busbaan', place: 'Utrecht' }), 'Busbrug bij Utrecht');
  for (const street of Object.keys(GENERIC_STREET_FUNCTION)) {
    const name = bridgeFallbackName({ id: 'X', street, place: 'Alkmaar' });
    assert.ok(!new RegExp(street, 'i').test(name), `${street} leaked into "${name}"`);
    assert.ok(!/^Brug in de/.test(name), name);
  }
});

test('any other street reads as "Brug <straat>, <plaats>" (no de/het guessing)', () => {
  // was "Brug in de Noordveenweg bij Weteringbrug"
  assert.equal(bridgeFallbackName({ id: 'NLABE002010537100018', street: 'Noordveenweg', place: 'Weteringbrug' }), 'Brug Noordveenweg, Weteringbrug');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Houtmankade', place: 'Amsterdam' }), 'Brug Houtmankade, Amsterdam');
  assert.equal(bridgeFallbackName({ id: 'X', street: 'Van Hallstraat' }), 'Brug Van Hallstraat');
  // a road number is more identifying than a street and keeps the documented form
  assert.equal(bridgeFallbackName({ id: 'X', road: 'N231', place: 'Aalsmeer', street: 'Parallelweg' }), 'Brug in de N231 bij Aalsmeer');
  assert.equal(bridgeFallbackName({ id: 'X', road: 'N231' }), 'Brug in de N231');
  // last resorts
  assert.equal(bridgeFallbackName({ id: 'X', place: 'Alkmaar' }), 'Brug bij Alkmaar');
  assert.equal(bridgeFallbackName({ id: 'NLXYZ' }), 'Brug NLXYZ');
});

test('canonicalBridgeName keeps the source spelling out of the title only', () => {
  // the VILD water name "Zuid-Willlemsvaart" is a source typo: the title uses a
  // clean canonical spelling, the `water` field keeps the source spelling
  assert.equal(canonicalBridgeName('brug over de Zuid-Willlemsvaart'), 'Brug over de Zuid-Willemsvaart');
  assert.equal(canonicalBridgeName('brug over het Noordhollands Kanaal'), 'Brug over het Noordhollands Kanaal');
  assert.equal(canonicalBridgeName('  Eembrug  '), 'Eembrug');
  assert.equal(canonicalBridgeName('IJsselbrug'), 'IJsselbrug');
  assert.equal(canonicalBridgeName(''), undefined);
  assert.equal(canonicalBridgeName(undefined), undefined);
  const vild = loadVild();
  const water = [...vild.rows()].find((r) => r.nr === '29137');
  assert.equal(water.name2, 'Zuid-Willlemsvaart', 'the source spelling must not be edited in vild.json');
});

test('colliding names are disambiguated deterministically, never with a hash', () => {
  // tier 1, the place — reads as "bij X" because the page title template
  // already appends "({road or woonplaats})"
  const places = [
    { id: 'VILD-7031', name: 'Eembrug', road: 'A1', woonplaats: 'Baarn' },
    { id: 'VILD-10692', name: 'Eembrug', road: 'N199', woonplaats: 'Amersfoort' },
  ];
  disambiguateNames(places);
  assert.deepEqual(Object.fromEntries(places.map((b) => [b.id, b.name])), {
    'VILD-7031': 'Eembrug bij Baarn',
    'VILD-10692': 'Eembrug bij Amersfoort',
  });
  for (const b of places) assert.ok(!/\)\s*$/.test(b.name), `${b.name} would give the page title two brackets`);

  // tier 2, the road — five "Maasbrug" bridges in five different places would
  // still be ambiguous if two shared a gemeente
  const roads = [
    { id: 'M', name: 'Maasbrug', road: 'A2', gemeente: 'Den Bosch' },
    { id: 'N', name: 'Maasbrug', road: 'A50', gemeente: 'Den Bosch' },
  ];
  disambiguateNames(roads);
  assert.deepEqual(roads.map((b) => b.name), ['Maasbrug (A2)', 'Maasbrug (A50)']);

  // tier 3, the street
  const streets = [
    { id: 'A', name: 'Prinsenbrug', woonplaats: 'Haarlem', street: 'Oudeweg' },
    { id: 'B', name: 'Prinsenbrug', woonplaats: 'Haarlem', street: 'Friese Varkenmarkt' },
  ];
  disambiguateNames(streets);
  assert.deepEqual(streets.map((b) => b.name), ['Prinsenbrug (Oudeweg)', 'Prinsenbrug (Friese Varkenmarkt)']);

  // a hint that only repeats the name explains nothing, so that tier is skipped
  const repeats = [
    { id: 'A', name: 'Sontbrug', woonplaats: 'Groningen', street: 'Sontbrug' },
    { id: 'B', name: 'Sontbrug', woonplaats: 'Groningen', street: 'Eltjo Ruggeweg' },
  ];
  disambiguateNames(repeats);
  assert.deepEqual(repeats.map((b) => b.name), ['Sontbrug', 'Sontbrug (2)']);

  // nothing separates them: the first in id order keeps the plain name and the
  // rest get a stable ordinal — never a hash
  const same = [
    { id: 'B', name: 'Fietsbrug bij Alkmaar', woonplaats: 'Alkmaar', street: 'Fietspad' },
    { id: 'A', name: 'Fietsbrug bij Alkmaar', woonplaats: 'Alkmaar', street: 'Fietspad' },
  ];
  disambiguateNames(same);
  assert.deepEqual(same.map((b) => `${b.id}=${b.name}`).sort(), ['A=Fietsbrug bij Alkmaar', 'B=Fietsbrug bij Alkmaar (2)']);
  // a unique name is untouched
  const unique = [{ id: 'S', name: 'Leeghwaterbrug', road: 'N242' }];
  disambiguateNames(unique);
  assert.equal(unique[0].name, 'Leeghwaterbrug');
  for (const b of [...places, ...roads, ...streets, ...repeats, ...same]) assert.ok(!/[0-9a-f]{6}/.test(b.name), `looks like a hash: ${b.name}`);
});

// ---------------------------------------------------------------------------
// The VILD merge: every P3.2 bridge deserves a page, RIS ids supply openings.
// ---------------------------------------------------------------------------

test('the VILD table yields every named P3.2 bridge, folded per physical bridge', () => {
  const table = vildBridges(loadVild(), normalizeVildRoad);
  assert.ok(table.length > 340, `only ${table.length} VILD bridges`);
  assert.ok(table.length <= 364, `more bridges than P3.2 rows: ${table.length}`);
  for (const b of table) {
    assert.ok(b.name.length > 0);
    assert.match(b.id, /^VILD-\d+$/);
    assert.equal(typeof b.lon, 'number');
    assert.equal(typeof b.lat, 'number');
    assert.ok(b.road === undefined || /^[ANEs]\d/.test(b.road), `bad road ${b.road}`);
  }
  // the two carriageway rows of the Galecopperbrug (A12 / "A12 hrb") are one bridge
  const galecopper = table.filter((b) => b.name === 'Galecopperbrug');
  assert.equal(galecopper.length, 1, 'A12 hrb should fold into A12');
  assert.equal(galecopper[0].nrs.length, 2);
  assert.equal(galecopper[0].water, 'Amsterdam-Rijnkanaal');
  // ids are unique
  assert.equal(new Set(table.map((b) => b.id)).size, table.length);
});

test('a VILD bridge matches a RIS bridge on proximity plus road agreement', () => {
  const table = [
    { id: 'VILD-1', nr: '1', nrs: ['1'], name: 'Galecopperbrug', road: 'A12', water: 'Amsterdam-Rijnkanaal', lon: 5.09733, lat: 52.06072 },
    { id: 'VILD-2', nr: '2', nrs: ['2'], name: 'Andere brug', road: 'N231', lon: 4.81012, lat: 52.30553 },
  ];
  // same spot, same road → match
  const hit = matchVildBridge(table, { lon: 5.0974, lat: 52.0607, road: 'A12' });
  assert.equal(hit.bridge.id, 'VILD-1');
  assert.ok(hit.m < 20, `${hit.m} m`);
  // same spot, contradicting road → no match
  assert.equal(matchVildBridge(table, { lon: 5.0974, lat: 52.0607, road: 'A2' }), undefined);
  // same road, too far away → no match
  assert.equal(matchVildBridge(table, { lon: 5.104, lat: 52.06072, road: 'A12' }), undefined);
  // an unknown road on either side is no contradiction
  assert.equal(matchVildBridge(table, { lon: 5.09733, lat: 52.06072 }).bridge.id, 'VILD-1');
  // the threshold is metres and the distance helper agrees with it
  assert.ok(metersBetween({ lon: 5, lat: 52 }, { lon: 5.00218, lat: 52 }) < RIS_MATCH_M);
  assert.ok(metersBetween({ lon: 5, lat: 52 }, { lon: 5.0025, lat: 52 }) > RIS_MATCH_M);
});

test('registryEntry: VILD name wins, road/water come along, place from the geocoder', () => {
  const vildBridge = { id: 'VILD-7290', nr: '7290', nrs: ['7290'], name: 'Galecopperbrug', road: 'A12', water: 'Amsterdam-Rijnkanaal', lon: 5.09733, lat: 52.06072 };
  const entry = registryEntry({
    obs: { id: 'NLUTR000000000000001', lon: 5.0973, lat: 52.0607 },
    vild: vildBridge,
    geo: { straat: 'Rijksweg A12', woonplaats: 'Utrecht', gemeente: 'Utrecht', prov: 'Utrecht', at: '2026-09-09T00:00:00Z' },
  });
  assert.equal(entry.name, 'Galecopperbrug');
  assert.equal(entry.road, 'A12');
  assert.equal(entry.water, 'Amsterdam-Rijnkanaal');
  assert.equal(entry.woonplaats, 'Utrecht');
  assert.equal(entry.provCode, 'PV26');

  // no VILD match → the fallback rules, and a bad old name is repaired
  const repaired = registryEntry({
    obs: { id: 'NLALK002340558400407', lon: 4.75003, lat: 52.63361 },
    geo: { straat: 'Ringersbrug', woonplaats: 'Alkmaar', gemeente: 'Alkmaar', prov: 'Noord-Holland', at: '2026-09-09T00:00:00Z' },
    existing: { id: 'NLALK002340558400407', slug: 'brug-in-de-ringersbrug-bij-alkmaar', name: 'Brug in de Ringersbrug bij Alkmaar', lon: 4.75003, lat: 52.63361 },
  });
  assert.equal(repaired.name, 'Ringersbrug, Alkmaar');
  assert.equal(repaired.slug, 'brug-in-de-ringersbrug-bij-alkmaar', 'the indexed slug survives the rename');
});

test('registryEntry: a name, a road and a kind that were set by hand stay', () => {
  // VILD 10575 is the bridge in the A9, 94 metres away: in the weekends that only the A9 was shut (September 2026) both were called shut.
  const inTheA9 = { id: 'VILD-10575', nr: '10575', nrs: ['10575'], name: 'Schipholbrug', road: 'A9', water: 'Ringvaart Haarlemmermeer', lon: 4.81586, lat: 52.31247 };
  const geo = { straat: 'Schipholweg', woonplaats: 'Schiphol', gemeente: 'Haarlemmermeer', prov: 'Noord-Holland', at: '2026-09-09T00:00:00Z' };
  const existing = { id: 'NLSPL002120533100119', slug: 'brug-in-de-schipholweg-bij-schiphol', name: 'Schipholdraaibrug, Schiphol', hand: true, over: 'fiets', lon: 4.81528, lat: 52.3117 };
  const entry = registryEntry({ obs: { id: existing.id, lon: existing.lon, lat: existing.lat }, vild: inTheA9, geo, existing });
  assert.deepEqual([entry.name, entry.water, 'road' in entry, entry.hand, entry.over], ['Schipholdraaibrug, Schiphol', 'Ringvaart Haarlemmermeer', false, true, 'fiets']);
  assert.equal(registryEntry({ obs: { id: 'NLSPL002120532600117', lon: 4.81586, lat: 52.31247 }, vild: inTheA9, geo }).road, 'A9');
  const caland = { id: 'NLX', slug: 'calandbrug', name: 'Calandbrug', road: 'N15', hand: true, lon: 4.2264, lat: 51.90114 };
  const kept = registryEntry({ obs: { id: 'NLX', lon: 4.2275, lat: 51.9013 }, vild: { id: 'VILD-1', name: 'Calandkanaal', road: 'A15', lon: 4.2275, lat: 51.9013 }, existing: caland });
  assert.deepEqual([kept.name, kept.road, kept.hand], ['Calandbrug', 'N15', true]);
});

test('registryEntry: a name of water reads like one', () => {
  const entry = (/** @type {string} */ water) => registryEntry({ obs: { id: 'VILD-1', lon: 5.6, lat: 51.5 }, vild: { id: 'VILD-1', nr: '1', nrs: ['1'], name: 'Sontbrug', water, lon: 5.6, lat: 51.5 } }).water;
  // "over Brug over het Winschoterdiep" on the page of the Sontbrug; the table has it like that.
  assert.equal(entry('Brug over het Winschoterdiep'), 'Winschoterdiep');
  assert.equal(entry('brug over de Zuid-Willlemsvaart'), 'Zuid-Willemsvaart');
  assert.equal(entry('IJssel'), 'IJssel');
});

test('registryEntry: the number in the table and the pages that a bridge took over stay', () => {
  const existing = { id: 'NLX', nr: '10132', was: ['brug-over-de-lorentzsluis'], slug: 'x', name: 'Brug bij Kornwerderzand', road: 'A7', water: 'Lorentzsluizen', hand: true, lon: 5.3, lat: 53.1 };
  const entry = registryEntry({ obs: { id: 'NLX', lon: 5.3, lat: 53.1 }, vild: { id: 'VILD-10132', nr: '10132', nrs: ['10132'], name: 'Brug over de Lorentzsluis', road: 'A7', water: 'IJsselmeer', lon: 5.33, lat: 53.07 }, existing });
  assert.deepEqual([entry.nr, entry.was, entry.water, entry.name], ['10132', ['brug-over-de-lorentzsluis'], 'Lorentzsluizen', 'Brug bij Kornwerderzand']);
});

test('a bridge that opens far from its point in the table has one page (2 January 2027)', () => {
  // The part of the Haringvlietbrug that opens lies 620 metres from its point, past the 150 of RIS_MATCH_M: its page
  // could not say "nu open". The Erasmusbrug and the bridge at Kornwerderzand had two pages, one of them without openings.
  const { bridges } = loadRegistry(DEFAULT_REGISTRY_PATH);
  const bySlug = new Map(bridges.map((b) => [b.slug, b]));
  const of = (/** @type {string} */ slug) => { const b = bySlug.get(slug); return b && [b.id, b.name, b.road, b.nr, b.also, b.was]; };
  assert.deepEqual(of('haringvlietbrug'), ['NLNUD001170495100031', 'Haringvlietbrug', 'A29', '8672', undefined, undefined]);
  assert.deepEqual(of('volkerakbrug'), ['NLWIS001430522800025', 'Volkerakbrug', 'A29', '8668', undefined, undefined]);
  assert.deepEqual(of('brug-in-de-afsluitdijk-bij-kornwerderzand'), ['NLKWZ003010404100552', 'Brug bij Kornwerderzand', 'A7', '10132', ['NLKWZ003010403800552'], ['brug-over-de-lorentzsluis']]);
  assert.deepEqual(of('brug-in-de-erasmusbrug-bij-rotterdam'), ['NLRTM0102C0357800016', 'Erasmusbrug', undefined, '26307', undefined, ['erasmusbrug']]);
  const gone = bridges.flatMap((b) => b.was ?? []);
  assert.ok(gone.length > 0 && gone.every((slug) => !bySlug.has(slug)), 'an address that redirects is no page');
  const numbers = new Set(bridges.map((b) => b.nr).filter(Boolean));
  assert.ok(bridges.every((b) => !numbers.has(b.id.replace('VILD-', ''))), 'nor does the bridge have a second page under its number');
});

test('a rebuild finds a bridge by the number that the register holds, and makes no second page', () => {
  const table = vildBridges(loadVild(), normalizeVildRoad);
  const haringvliet = loadRegistry(DEFAULT_REGISTRY_PATH).bridges.find((b) => b.slug === 'haringvlietbrug');
  const observed = { id: haringvliet.id, lon: 4.40271, lat: 51.71878 };
  assert.equal(matchOfTable(table, observed, haringvliet)?.bridge.name, 'Haringvlietbrug');
  assert.equal(matchOfTable(table, observed, { ...haringvliet, nr: undefined }), undefined, '620 metres is too far for the place');
  assert.equal(matchOfTable(table, { ...observed, alertC: '8672' }, undefined)?.bridge.name, 'Haringvlietbrug', 'the number of the feed');
});

test('registryEntry: the railway bridge over the Spaarne stays out of the N200 beside it', () => {
  const existing = loadRegistry().bridges.find((b) => b.id === 'NLHAA002020469800079');
  const geo = { straat: 'Friese Varkenmarkt', woonplaats: 'Haarlem', gemeente: 'Haarlem', prov: 'Noord-Holland' };
  const entry = registryEntry({ obs: { id: existing.id, lon: existing.lon, lat: existing.lat }, risRoad: 'N200', geo, existing });
  assert.deepEqual([entry.name, entry.road, entry.slug], ['Spaarnespoorbrug, Haarlem', undefined, existing.slug]);
});

test('a rebuild writes back everything that the registry holds', () => {
  const { bridges } = loadRegistry(DEFAULT_REGISTRY_PATH);
  assert.ok(bridges.some((b) => b.hand && b.over) && bridges.some((b) => b.also), 'the fields that are seldom there');
  assert.deepEqual(serialize(bridges).map((b) => JSON.stringify(b)), bridges.map((b) => JSON.stringify(b)));
});

test('the committed registry has the names that people search for', () => {
  // "koudekerksebrug", "meerkerksebrug" and "alblasserdamse brug" (Search Console, December 2026) found a page
  // that said "Brug Bruggestraat", "Brug Weverwijk" and "Brug over de Noord".
  const bySlug = new Map(loadRegistry(DEFAULT_REGISTRY_PATH).bridges.map((b) => [b.slug, b]));
  const of = (slug) => [bySlug.get(slug)?.name, bySlug.get(slug)?.road];
  assert.deepEqual(of('brug-in-de-bruggestraat-bij-koudekerk-aan-den-rijn'), ['Koudekerksebrug, Koudekerk aan den Rijn', undefined]);
  assert.deepEqual(of('brug-in-de-weverwijk-bij-meerkerk'), ['Meerkerksebrug, Meerkerk', undefined]);
  assert.deepEqual(of('brug-over-de-noord'), ['Alblasserdamsebrug', 'N915']);
  // "Nijkerkerbrug N301", "brug A9 Spaarndam": as Rijkswaterstaat has them in its news; our pages said what lies under them.
  assert.deepEqual(of('brug-over-het-nijkerkernauw'), ['Nijkerkerbrug', 'N301']);
  assert.deepEqual(of('brug-over-het-zijkanaal-c'), ['Brug bij Spaarndam', 'A9']);
  assert.deepEqual(of('brug-over-stevinsluizen'), ['Brug Stevinsluizen bij Den Oever', 'A7']);
  assert.deepEqual(of('brug-over-de-beukersgracht'), ['Brug Beukerssluis', 'N375']);
  assert.deepEqual(of('brug-over-de-afgedamde-maas'), ['Brug Wilhelminasluis bij Andel', 'N322']);
  assert.deepEqual(of('brug-in-de-miedweg-bij-stroobos'), ['Brug Stroobos', undefined]);
  assert.deepEqual(of('stolperbasculebrug'), ['Stolperbasculebrug', 'N248']);
  // The course of the road says which one it is in, not the nearest point of the table.
  assert.deepEqual(of('brug-in-de-sloeweg-bij-vlissingen'), ['Sloebrug bij Vlissingen', 'N288']);
  assert.deepEqual(of('brug-in-de-schipholweg-bij-schiphol'), ['Schipholdraaibrug, Schiphol', undefined]);
  // Two bridges over one lock were "Brug Buitenhaven, Terneuzen" and the same with "(2)"; the register of waterways has both.
  assert.deepEqual(of('brug-in-de-buitenhaven-bij-terneuzen-terneuzen-0005'), ['Brug over de Oostsluis (binnenhoofd), Terneuzen', undefined]);
  assert.deepEqual(of('brug-in-de-buitenhaven-bij-terneuzen-terneuzen-0009'), ['Brug over de Oostsluis (buitenhoofd), Terneuzen', undefined]);
});

test('slugs of bridges already in the registry are frozen, new ones stay unique', () => {
  const bridges = [
    { id: 'NLALK002340558400407', name: 'Ringersbrug, Alkmaar', woonplaats: 'Alkmaar' },
    { id: 'VILD-7290', name: 'Galecopperbrug', woonplaats: 'Utrecht' },
    { id: 'VILD-7291', name: 'Galecopperbrug', woonplaats: 'Nieuwegein' },
    { id: 'VILD-7292', name: 'Galecopperbrug', woonplaats: 'Nieuwegein' },
  ];
  const frozen = new Map([['NLALK002340558400407', 'brug-in-de-ringersbrug-bij-alkmaar']]);
  assignSlugs(bridges, frozen);
  assert.equal(bridges[0].slug, 'brug-in-de-ringersbrug-bij-alkmaar', 'indexed URL kept');
  assert.equal(bridges[1].slug, 'galecopperbrug-utrecht');
  assert.equal(bridges[2].slug, 'galecopperbrug-nieuwegein');
  assert.equal(bridges[3].slug, 'galecopperbrug-nieuwegein-7292');
  assert.equal(new Set(bridges.map((b) => b.slug)).size, bridges.length, 'slugs must be unique');
  for (const b of bridges) assert.equal(b.slug, slugify(b.slug), 'slug must be slugify()-stable');
});

test('the committed registry: every slug unique and stable, no nonsense names', () => {
  const { bridges } = loadRegistry(DEFAULT_REGISTRY_PATH);
  assert.equal(new Set(bridges.map((b) => b.slug)).size, bridges.length, 'duplicate slugs');
  assert.equal(new Set(bridges.map((b) => b.id)).size, bridges.length, 'duplicate ids');
  for (const b of bridges) {
    assert.equal(b.slug, slugify(b.slug), `${b.slug} is not slugify()-stable`);
    assert.ok(!/^Brug in de \S*(brug|burg|sluis)\b/i.test(b.name), `double bridge in "${b.name}"`);
    assert.ok(!/^Brug in de (Fiets|Voet|Wandel|Loop|Ruiter)pad/i.test(b.name), `broken grammar in "${b.name}"`);
    assert.ok(!/lll|nnn|ttt/i.test(`${b.name} ${b.water}`), `uncorrected typo in "${b.name}", "${b.water}"`);
    assert.ok(!/^brug\b/i.test(b.water ?? ''), `no water: "${b.water}"`);
  }
});

/** Bridges of the table as the register had them on 1 January 2027, with a page that could not say "nu open". */
const WITHOUT_CODE = [
  { id: 'VILD-7627', slug: 'van-brienenoordbrug', name: 'Van Brienenoordbrug', road: 'A16', woonplaats: 'Rotterdam', lon: 4.54339, lat: 51.90357 },
  { id: 'VILD-10198', slug: 'brug-over-het-winschoterdiep-bij-groningen', name: 'Brug over het Winschoterdiep bij Groningen', road: 'N7', lon: 6.59931, lat: 53.21392 },
  { id: 'VILD-10130', slug: 'brug-over-stevinsluizen', name: 'Brug over Stevinsluizen', road: 'A7', lon: 5.04342, lat: 52.93511 },
];
const linked = (/** @type {any[]} */ bridges, /** @type {any[]} */ seen) => linkCodes({ bridges, seen, vild: loadVild(), courses: createRoadCourses() });

test('a bridge of the table gets the code under which the feed has seen it open, and keeps its page', () => {
  const [brienenoord] = linked(WITHOUT_CODE, [{ id: 'NLRTM001020374200058', lon: 4.5432, lat: 51.9035, alertC: '7627', firstSeen: '2026-09-13T14:55:42.356Z', lastSeen: '2026-12-23T10:00:00.000Z' }]);
  assert.deepEqual(brienenoord, { ...WITHOUT_CODE[0], id: 'NLRTM001020374200058' });
});

test('a bridge with two codes has the one seen last as its own, and the other one beside it', () => {
  // The two swing bridges at Den Oever, one in each carriageway of the A7.
  const seen = [
    { id: 'NLWRG003020404400327', lon: 5.04211, lat: 52.93417, alertC: '10130', firstSeen: '2026-09-17T09:56:26.331Z', lastSeen: '2026-12-30T10:00:00.000Z' },
    { id: 'NLWRG003020404700328', lon: 5.04167, lat: 52.93448, alertC: '10130', firstSeen: '2026-09-24T09:54:35.135Z', lastSeen: '2026-12-31T10:00:00.000Z' },
  ];
  const found = linked(WITHOUT_CODE, seen)[2];
  assert.deepEqual([found.id, found.also], ['NLWRG003020404700328', ['NLWRG003020404400327']]);
  // The next run finds both of them in the register, and a third one joins them.
  const again = linked([found], [...seen, { ...seen[0], id: 'NLWRG003020404700329', firstSeen: '2027-01-04T00:00:00.000Z', lastSeen: '2027-01-04T10:00:00.000Z' }]);
  assert.deepEqual(again, [{ ...found, also: ['NLWRG003020404400327', 'NLWRG003020404700329'] }]);
});

test('of two bridges with one number in the table only the one in the road gets its page', () => {
  // The Langmanbrug in Groningen lies beside the N7; the feed gives it the number of the bridge in the N7.
  const euvelgunne = { id: 'NLGRQ000130331300009', lon: 6.59968, lat: 53.21403, alertC: '10198', firstSeen: '2026-09-30T10:13:01.821Z', lastSeen: '2026-12-21T10:56:09.845Z' };
  const langman = { id: 'NLGRQ000135923600009', lon: 6.59984, lat: 53.21385, alertC: '10198', firstSeen: '2026-09-13T14:41:56.964Z', lastSeen: '2026-12-31T13:22:04.824Z' };
  const found = linked(WITHOUT_CODE, [langman, euvelgunne])[1];
  assert.deepEqual(found, { ...WITHOUT_CODE[1], id: euvelgunne.id });
  assert.deepEqual(linked([found], [langman, euvelgunne]), [found], 'nor does it join later');
});

test('a bridge whose road has been renumbered still gets its code', () => {
  // The N445 has gone round Leiden since; the Zijlbrug is the same bridge.
  const zijlbrug = { id: 'VILD-22095', slug: 'zijlbrug', name: 'Zijlbrug', road: 'N445', lon: 4.51551, lat: 52.16945 };
  const seen = [{ id: 'NLLID002010537400132', lon: 4.51548, lat: 52.1695, alertC: '22095', firstSeen: '2026-09-24T09:54:35.135Z', lastSeen: '2026-12-28T09:55:53.012Z' }];
  assert.deepEqual(linked([zijlbrug], seen), [{ ...zijlbrug, id: 'NLLID002010537400132' }]);
});

test('without the number of the table the place decides: close by, and in the same road', () => {
  const at = (/** @type {number} */ lon, /** @type {number} */ lat) => [{ id: 'NLWRG003020404400327', lon, lat, firstSeen: '2026-09-13T00:00:00.000Z', lastSeen: '2027-01-01T10:00:00.000Z' }];
  const idOf = (/** @type {any[]} */ seen) => linked(WITHOUT_CODE, seen)[2].id;
  const a7 = createRoadCourses();
  const [lon, lat] = [WITHOUT_CODE[2].lon, WITHOUT_CODE[2].lat];
  const inTheRoad = [0.0004, 0.0008, 0.0012].flatMap((d) => [[lon + d, lat + d * 0.6], [lon - d, lat - d * 0.6], [lon + d, lat], [lon, lat + d]]).find((p) => a7.roadAt(/** @type {any} */ (p), 15) === 'A7');
  assert.ok(inTheRoad, 'a point in the A7 near the bridge');
  assert.equal(idOf(at(inTheRoad[0], inTheRoad[1])), 'NLWRG003020404400327');
  // A bridge in a street 60 metres beside the motorway is another bridge: its openings would shut the A7.
  const beside = [0.0007, 0.0009, 0.0011].flatMap((d) => [[lon + d, lat - d], [lon - d, lat + d]]).find((p) => a7.roadAt(/** @type {any} */ (p), 40) === undefined && metersBetween({ lon: p[0], lat: p[1] }, { lon, lat }) < RIS_MATCH_M);
  assert.ok(beside, 'a point beside the A7 near the bridge');
  assert.equal(idOf(at(beside[0], beside[1])), 'VILD-10130');
  assert.equal(idOf(at(lon + 0.01, lat)), 'VILD-10130', 'too far');
});

test('the openings under two codes are those of one bridge', () => {
  const bridge = { id: 'NLGRQ000135923600009', also: ['NLGRQ000130331300009'], slug: 'brug', name: 'Brug', road: 'N7', lon: 6.6136, lat: 53.1989 };
  const book = createBridgeBook({ registry: { bridges: [bridge] }, nowMs: NOW, vild });
  book.note({ ris: 'NLGRQ000130331300009', point: [6.6135, 53.1989], start: iso(NOW + HOUR), end: iso(NOW + 2 * HOUR), openNow: false });
  book.note({ ris: 'NLGRQ000135923600009', point: [6.6131, 53.1988], start: iso(NOW + 3 * HOUR), end: iso(NOW + 4 * HOUR), openNow: true });
  const entries = book.build();
  assert.equal(entries.length, 1);
  assert.deepEqual([entries[0].id, entries[0].openNow, entries[0].openings.length], ['NLGRQ000135923600009', true, 2]);
  assert.ok(!('also' in entries[0]), 'the published entry is the contract\'s');
});

test('the committed registry: no code belongs to two bridges, and the Van Brienenoordbrug has one', () => {
  const { bridges } = loadRegistry(DEFAULT_REGISTRY_PATH);
  const codes = bridges.flatMap((b) => [b.id, ...(b.also ?? [])]);
  assert.equal(new Set(codes).size, codes.length);
  const bySlug = new Map(bridges.map((b) => [b.slug, b]));
  for (const slug of ['van-brienenoordbrug', 'herebrug', 'hoornbrug', 'binckhorstbrug']) assert.ok(!bySlug.get(slug)?.id.startsWith('VILD-'), slug);
  assert.equal(bySlug.get('brug-over-het-winschoterdiep-bij-groningen')?.id, 'NLGRQ000130331300009', 'the bridge in the N7, not the Langmanbrug beside it');
  assert.ok(!codes.includes('NLGRQ000135923600009'));
});
