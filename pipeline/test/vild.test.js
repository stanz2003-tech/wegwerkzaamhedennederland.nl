import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { createVild, DEFAULT_VILD_PATH, loadVild } from '../src/vild.js';
import { VILD_SAMPLE } from './helpers.js';

const vild = createVild(VILD_SAMPLE);

test('lookup returns typed rows and caches them', () => {
  const row = vild.lookup(21728);
  assert.equal(row?.type, 'P3.4');
  assert.equal(row?.road, 'A7');
  assert.equal(row?.roadName, 'Afsluitdijk');
  assert.equal(row?.name1, 'Monument-Rechts');
  assert.deepEqual(row?.lonlat, [5.10789, 52.96873]);
  assert.equal(row?.linRef, 3411);
  assert.equal(row?.hectoPos, 770);
  assert.equal(vild.lookup('21728'), row);
  assert.equal(vild.lookup('nope'), undefined);
  assert.equal(vild.lookup(undefined), undefined);
  assert.equal(vild.size, Object.keys(VILD_SAMPLE).length);
});

test('route names follow linRef to the first named L row', () => {
  assert.equal(vild.routeName(21728), 'Den Oever → Knooppunt Zurich');
  assert.equal(vild.routeName(10139), 'Knooppunt Zurich → Ring-Sneek-West'); // via unnamed L3.0 3402
  assert.equal(vild.routeName(22370), 'Europaplein → Kruisdonk');
  assert.equal(vild.routeName(8888), undefined);
  assert.equal(vild.routeRow(3411)?.nr, '3411');
});

test('describe: a point named after another road reads as a place — "Maastricht-Centrum Zuid (A2)"', () => {
  // "N2 · A2: Maastricht-Centrum Zuid", "tussen Boskoop en N11: Alphen a/d Rijn-Oost" (N207, December 2026).
  assert.equal(vild.describe({ p: '22370' })?.from, 'Maastricht-Centrum Zuid (A2)');
  assert.equal(vild.lookup(22370)?.name1, 'A2: Maastricht-Centrum Zuid', 'the table itself keeps the published name');
  const other = createVild({ 1: ['P1.3', 'N664', '', 'N665: Heinkenszand/Westerschelde tunnel', 'N665', [3.8, 51.4], 0, 0, -1], 2: ['P1.3', 'N664', '', 'Goes: noord', '', [3.9, 51.5], 0, 0, -1] });
  const both = other.describe({ p: '1', s: '2' });
  assert.equal(both?.to, 'Heinkenszand/Westerschelde tunnel (N665)');
  assert.equal(both?.from, 'Goes: noord', 'only a road number in front');
  // Both ends of a stretch, and never the road that is in front of the title already: "N18 · Varsseveld → …".
  const row = (road, name) => ['P1.3', road, '', name, '', [6.4, 51.9], 0, 0, -1];
  const stretch = createVild({ 1: row('N18', 'Lichtenvoorde'), 2: row('N18', 'A18: Varsseveld'), 3: row('N18', 'N18: Groenlo') });
  assert.equal(stretch.describe({ p: '1', s: '2' })?.from, 'Varsseveld (A18)');
  assert.equal(stretch.describe({ p: '3', s: '2' })?.to, 'Groenlo');
});

test('describe: road, roadName, from/to, direction, point', () => {
  // AlertC: primary = head (downstream), secondary = tail, so traffic drives secondary → primary.
  // Positive on the A9 runs Diemen → Amstelveen (the L row), i.e. Holendrecht → Amstelveen.
  const linear = vild.describe({ p: '10572', s: '10568', dir: 'positive' });
  assert.deepEqual(linear, {
    road: 'A9',
    from: 'Holendrecht',
    to: 'Amstelveen',
    dir: 'positive',
    route: 'Diemen → Amstelveen',
    point: [4.8793, 52.29664],
  });
  const point = vild.describe({ p: '21728', dir: 'weird' });
  assert.equal(point?.roadName, 'Afsluitdijk');
  assert.equal(point?.from, 'Monument-Rechts');
  assert.equal(point?.to, undefined);
  assert.equal(point?.dir, undefined);
  const same = vild.describe({ p: '10139', s: '10139' });
  assert.equal(same?.from, 'Wildinghe');
  assert.equal(same?.to, undefined);
  assert.equal(vild.describe(undefined), undefined);
  assert.equal(vild.describe({ p: '1', s: '2' }), undefined);
  // only the tail resolves: it is where the stretch starts, the direction stays unknown
  const onlySecondary = vild.describe({ p: '1', s: '10568' });
  assert.equal(onlySecondary?.road, 'A9');
  assert.equal(onlySecondary?.from, 'Holendrecht');
  assert.equal(onlySecondary?.to, undefined);
});

test('describe: from → to follows the direction of travel on both carriageways (A27 Werkendam–Avelingen)', () => {
  // Codes of NLRWS_0005459577 (northbound) and its twin NLRWS_0005454210 (southbound).
  const north = vild.describe({ p: '8318', s: '8316', dir: 'positive' });
  const south = vild.describe({ p: '8316', s: '8318', dir: 'negative' });

  assert.equal(north?.from, 'Werkendam');
  assert.equal(north?.to, 'Industriegebied Avelingen');
  assert.equal(south?.from, 'Industriegebied Avelingen');
  assert.equal(south?.to, 'Werkendam');
  // the event point is the primary location, the head of the stretch
  assert.deepEqual(north?.point, [4.94488, 51.83396]);
});

test('rows() iterates every row', () => {
  const rows = [...vild.rows()];
  assert.equal(rows.length, Object.keys(VILD_SAMPLE).length);
  assert.ok(rows.some((r) => r.nr === '7031' && r.type === 'P3.2' && r.name2 === 'Eem'));
});

test('the committed static table loads and contains the documented example', { skip: !existsSync(DEFAULT_VILD_PATH) }, () => {
  const real = loadVild();
  assert.ok(real.size > 11000);
  const row = real.lookup(21728);
  assert.equal(row?.roadName, 'Afsluitdijk');
  assert.equal(real.routeName(21728), 'Den Oever → Knooppunt Zurich');
  assert.throws(() => createVild(/** @type {any} */ (null)) && loadVild('/nonexistent/vild.json'));
});
