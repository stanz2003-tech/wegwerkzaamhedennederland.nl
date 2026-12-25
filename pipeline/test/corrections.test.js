import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCorrections, loadCorrections } from '../src/corrections.js';

const ID = 'AND01_C1020D9C0FA84C228DBBA388E93364CB';
const VER = '2026-05-14T19:00:22Z';
const MERWEDE = {
  id: ID,
  ver: VER,
  van: ['car'],
  naar: ['bicycle'],
  reden: 'De wegbeheerder schrijft zelf "afsluiting fietspad Merwedebrug westzijde".',
};

/** The Merwedebrug situation as Waterschap Rivierenland publishes it (records reduced). */
const situation = (ver = VER, vehicles = ['car']) => ({
  id: ID,
  ver,
  recs: [
    { id: `${ID}_BASE`, type: 'MaintenanceWorks', locs: [] },
    { id: `${ID}_BC5E`, type: 'RoadOrCarriagewayOrLaneManagement', lane: 'roadClosed', vehicles, locs: [] },
    { id: `${ID}_AB`, type: 'ReroutingManagement', vehicles: ['bicycle'], locs: [] },
  ],
});

test('a correction rewrites the vehicle list of the closure it names, on a copy', () => {
  const corrections = createCorrections([MERWEDE]);
  const original = situation();
  const { situation: fixed, reden } = corrections.apply(original);
  assert.deepEqual(fixed.recs[1].vehicles, ['bicycle']);
  assert.deepEqual(fixed.recs[2].vehicles, ['bicycle'], 'the detour is left alone');
  assert.equal(reden, MERWEDE.reden);
  assert.deepEqual(original.recs[1].vehicles, ['car'], 'the parsed situation is not mutated');
  assert.deepEqual(corrections.stats(), { applied: [ID], expired: [] });
});

test('a correction expires as soon as the publisher changes the melding', () => {
  // A new version: whatever the publisher changed, the correction no longer knows it.
  const newer = createCorrections([MERWEDE]);
  const v2 = newer.apply(situation('2026-11-01T08:00:00Z'));
  assert.deepEqual(v2.situation.recs[1].vehicles, ['car']);
  assert.equal(v2.reden, undefined);
  assert.deepEqual(newer.stats(), { applied: [], expired: [ID] });

  // Same version but the closure no longer reads ['car'] (fixed at the source): nothing to do.
  const fixedAtSource = createCorrections([MERWEDE]);
  const same = fixedAtSource.apply(situation(VER, ['bicycle']));
  assert.equal(same.reden, undefined);
  assert.deepEqual(fixedAtSource.stats(), { applied: [], expired: [ID] });
});

test('other situations pass untouched and a correction never seen is not reported as expired', () => {
  const corrections = createCorrections([MERWEDE]);
  const other = { id: 'X', ver: VER, recs: [] };
  assert.equal(corrections.apply(other).situation, other);
  assert.deepEqual(corrections.stats(), { applied: [], expired: [] });
});

/** About nine lines beside its label in an opened row on a phone. */
const REASON_MAX = 330;

test('the committed correction file is valid', () => {
  const list = loadCorrections();
  assert.ok(list.length >= 1);
  for (const c of list) {
    assert.match(c.id, /^\S+$/);
    assert.ok(!Number.isNaN(Date.parse(c.ver)), `${c.id}: ver`);
    if (c.open) assert.ok(c.bron?.startsWith('https://'), `${c.id}: an open road needs a source anyone can check`);
    else assert.ok(Array.isArray(c.van) && c.van.length > 0 && Array.isArray(c.naar) && c.naar.length > 0, `${c.id}: van/naar`);
    assert.ok(c.reden.length > 20, `${c.id}: reden`);
    assert.ok(c.reden.length <= REASON_MAX, `${c.id}: reden is ${c.reden.length} characters; a visitor reads it in a narrow column on a phone`);
  }
  assert.throws(() => createCorrections([{ ...MERWEDE, naar: [] }]), /naar/);
});

/**
 * The Steekterbrug (N207, Alphen aan den Rijn) as the province publishes it since December 2026: "Weg dicht
 * in beide richtingen" for a year, and a second melding with closures both ways for its advised route,
 * while the traffic of both directions uses the new half of the bridge.
 */
const STEEKT = { id: 'NDW03_644281_7d959', ver: '2026-11-30T14:12:43.801437Z', open: true, bron: 'https://example.nl/steekterbrug', reden: 'Verkeer in beide richtingen rijdt sinds 7 december over de nieuwe helft van de brug.' };
const bridge = (ver = STEEKT.ver, comment = 'Weg dicht in beide richtingen') => ({
  id: STEEKT.id,
  ver,
  recs: [
    { id: 'MAN', type: 'MaintenanceWorks', causeDesc: '2-0 Systeem Steekterbrug', comments: [{ type: 'warning', text: comment }], locs: [] },
    { id: 'RSS', type: 'SpeedManagement', speed: 30, locs: [] },
    { id: 'DET', type: 'ReroutingManagement', comments: [{ type: 'other', text: 'Omleiding 1' }], locs: [] },
  ],
});

test('"open": the road is not closed — the label and the closure records go, the rest stays', () => {
  const corrections = createCorrections([STEEKT]);
  const original = bridge();
  const { situation: fixed, reden, opened } = corrections.apply(original);
  assert.deepEqual(fixed.recs.map((r) => r.id), ['MAN', 'RSS', 'DET']);
  assert.deepEqual(fixed.recs[0].comments, [], 'the label "Weg dicht in beide richtingen" is gone');
  assert.deepEqual(fixed.recs[2].comments, [{ type: 'other', text: 'Omleiding 1' }]);
  assert.equal(reden, STEEKT.reden);
  assert.equal(opened, true);
  assert.equal(original.recs[0].comments.length, 1, 'the parsed situation is not mutated');

  const closure = { id: 'RSC', type: 'RoadOrCarriagewayOrLaneManagement', lane: 'carriagewayClosures', locs: [] };
  const advised = { ...bridge(STEEKT.ver, 'Toevoeging adviesroute i.v.m. 2-0 systeem'), recs: [...bridge(STEEKT.ver, 'Toevoeging adviesroute i.v.m. 2-0 systeem').recs, closure] };
  const lighter = createCorrections([STEEKT]).apply(advised).situation;
  assert.deepEqual(lighter.recs.map((r) => r.id), ['MAN', 'RSS', 'DET']);
  assert.equal(lighter.recs[0].comments.length, 1, 'any other text stays');
});

test('"open" can say for whom: the cycle path over the bridge is shut, so nothing here speaks for cyclists', () => {
  const corrections = createCorrections([{ ...STEEKT, voor: ['car', 'lorry', 'bus'] }]);
  const original = bridge();
  const lorries = { id: 'LOR', type: 'SpeedManagement', speed: 30, vehicles: ['lorry'], locs: [] };
  const { situation: fixed } = corrections.apply({ ...original, recs: [...original.recs, lorries] });
  assert.deepEqual(fixed.recs.map((r) => r.vehicles), [['car', 'lorry', 'bus'], ['car', 'lorry', 'bus'], ['car', 'lorry', 'bus'], ['lorry']], 'a record with a list of its own keeps it');
  assert.equal(original.recs[0].vehicles, undefined, 'the parsed situation is not mutated');
  assert.throws(() => createCorrections([{ ...STEEKT, voor: [] }]), /voor/);
  assert.throws(() => createCorrections([{ ...MERWEDE, voor: ['car'] }]), /voor/);
});

test('the Steekterbrug is open for motor traffic only: its cycle path and footpath are shut (zuid-holland.nl)', () => {
  const steekt = loadCorrections().filter((c) => c.bron?.endsWith('/steekterbrug'));
  assert.equal(steekt.length, 2);
  for (const c of steekt) {
    assert.deepEqual(c.voor, ['car', 'lorry', 'bus'], c.id);
    assert.match(c.reden, /fietspad en het voetpad zijn wel dicht/, c.id);
  }
});

test('"open" expires like every correction: a new version, or no closure left to correct', () => {
  const newer = createCorrections([STEEKT]);
  const v2 = newer.apply(bridge('2027-01-11T08:00:00Z'));
  assert.equal(v2.reden, undefined);
  assert.equal(v2.situation.recs[0].comments.length, 1);
  assert.deepEqual(newer.stats(), { applied: [], expired: [STEEKT.id] });

  const already = createCorrections([STEEKT]);
  assert.equal(already.apply(bridge(STEEKT.ver, 'Versmalde rijbaan')).reden, undefined);
  assert.deepEqual(already.stats(), { applied: [], expired: [STEEKT.id] });

  // Without its closure nothing would be left of this one: it stays, closed, and the report names it.
  const only = createCorrections([STEEKT]);
  const closure = { id: STEEKT.id, ver: STEEKT.ver, recs: [{ id: 'RSC', type: 'RoadOrCarriagewayOrLaneManagement', lane: 'roadClosed', locs: [] }] };
  assert.equal(only.apply(closure).situation, closure);
  assert.deepEqual(only.stats(), { applied: [], expired: [STEEKT.id] });
});

test('a correction says one thing: vehicle lists, or "open"', () => {
  assert.throws(() => createCorrections([{ ...STEEKT, van: ['car'], naar: ['bicycle'] }]), /open/);
  assert.throws(() => createCorrections([{ id: 'X', ver: VER, reden: MERWEDE.reden }]), /naar/);
});

test('an open road needs a source anyone can check, and "open" is true or not there', () => {
  assert.throws(() => createCorrections([{ ...STEEKT, bron: undefined }]), /bron/);
  assert.throws(() => createCorrections([{ ...STEEKT, bron: 'gezien door Stan' }]), /bron/);
  for (const open of ['nee', false, 1]) assert.throws(() => createCorrections([{ ...STEEKT, open }]), /open/, String(open));
});
