import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { addRawRows, compare, expectedVerdict, missing, readConsequence } from '../bin/check-waarheid.js';
import { runPipeline } from '../src/pipeline.js';
import { GIPOD_FIXTURE, NOW, NOW_MS, gipodBundle } from './helpers.js';

const HORIZON_DAYS = 30;

/** @param {Record<string, unknown>} properties */
const row = (properties) => ({
  properties: { HindranceGipodId: 1, HindranceStart: '2026-12-01T06:00:00Z', HindranceEnd: '2026-12-20T16:00:00Z', HindranceConsequenceOf: 'https://example.test/api/v1/groundworks/9;', ...properties },
});

/** @param {Record<string, unknown>} properties */
const published = (properties) => ({ properties: { id: 'GIPOD_1', cat: 'werk', start: '2026-12-01T06:00:00Z', end: '2026-12-20T16:00:00Z', imp: 'hinder', ...properties } });

test('readConsequence reads who is affected from the wording alone', () => {
  assert.deepEqual(readConsequence('Geen doorgang voor gemotoriseerd verkeer uitgezonderd hulpdiensten'), { who: 'all', imp: 'dicht' });
  assert.deepEqual(readConsequence('Afgesloten in 1 rijrichting'), { who: 'all', imp: 'rijbaan' });
  assert.deepEqual(readConsequence('Geen doorgang voor fietsers'), { who: 'cyclist', imp: 'dicht' });
  assert.deepEqual(readConsequence('Hoogtebeperking: max 4,2 m'), { who: 'lorry', imp: 'hinder' });
  assert.deepEqual(readConsequence('Parkeerverbod'), { who: 'nobody' });
  assert.equal(readConsequence('Iets heel nieuws'), undefined);
});

test('expectedVerdict lets a consequence for all traffic win and names the groups otherwise', () => {
  assert.deepEqual(expectedVerdict(['Geen doorgang voor fietsers', 'Versmalde rijstroken']), { relevant: true, imp: 'hinder', veh: [], unread: [] });
  assert.deepEqual(expectedVerdict(['Geen doorgang voor fietsers', 'Verboden voor + 3,5 ton']), { relevant: true, imp: 'dicht', veh: ['bicycle', 'moped'], unread: [] });
  assert.deepEqual(expectedVerdict(['Parkeerverbod']), { relevant: false, imp: undefined, veh: [], unread: [] });
  assert.deepEqual(expectedVerdict(['Iets heel nieuws']), { relevant: true, imp: 'onbekend', veh: [], unread: ['Iets heel nieuws'] });
});

test('compare reports a lighter verdict, a wrong window and a missed recurrence', () => {
  const raw = new Map();
  addRawRows([row({ Consequences: 'Geen doorgang voor gemotoriseerd verkeer' }), row({ Consequences: 'Parkeerverbod', HindranceStart: '2026-12-22T06:00:00Z', HindranceEnd: '2026-12-23T16:00:00Z' }), { properties: {} }], raw);

  const good = compare([published({ imp: 'dicht', closed: true, end: '2026-12-23T16:00:00Z', per: true }), published({ id: 'VC_1' })], raw, { fetchedAtMs: NOW_MS });
  const bad = compare([published({}), published({ id: 'GIPOD_2' })], raw, { fetchedAtMs: NOW_MS });

  assert.deepEqual(good.classes, {});
  assert.equal(good.checked, 1);
  assert.deepEqual(Object.keys(bad.classes).sort(), ['closed flag differs', 'end differs', 'published but not in GIPOD any more', 'recurring flag differs', 'verdict: published hinder, raw says dicht']);
});

test('compare skips what changed after the run and knows the Gent placeholder and events', () => {
  const raw = new Map();
  addRawRows([row({ Consequences: 'Vermindering van rijstroken', HindranceDescription: 'WerfZone' }), row({ HindranceGipodId: 2, Consequences: 'Versmalde rijstroken', HindranceLastModifiedOn: '2026-12-08T00:00:00Z' }), row({ HindranceGipodId: 3, Consequences: 'Versmalde rijstroken', HindranceConsequenceOf: 'https://example.test/api/v1/events/4;' })], raw);

  const result = compare([published({ imp: 'onbekend' }), published({ id: 'GIPOD_2', imp: 'dicht' }), published({ id: 'GIPOD_3' })], raw, { fetchedAtMs: NOW_MS });

  assert.equal(result.changedSince, 1);
  assert.deepEqual(Object.keys(result.classes), ['event category differs']);
});

test('missing explains every hindrance for traffic that was not published', () => {
  const raw = new Map();
  addRawRows(
    [
      row({ Consequences: 'Versmalde rijstroken' }),
      row({ HindranceGipodId: 2, Consequences: 'Parkeerverbod' }),
      row({ HindranceGipodId: 3, Consequences: 'Versmalde rijstroken', HindranceStart: '2027-06-01T00:00:00Z', HindranceEnd: '2027-06-02T00:00:00Z' }),
      row({ HindranceGipodId: 4, Consequences: 'Vermindering van rijstroken', HindranceDescription: 'HinderZone', HindranceConsequenceOf: 'https://example.test/api/v1/works/4;' }),
      row({ HindranceGipodId: 5, Consequences: 'Versmalde rijstroken', HindranceLastModifiedOn: '2026-12-08T00:00:00Z' }),
    ],
    raw,
  );

  const reasons = missing(raw, new Set(), { nowMs: NOW_MS, fetchedAtMs: NOW_MS, horizonDays: HORIZON_DAYS });

  assert.deepEqual(reasons, { placeholderNotGroundwork: 1, changedSinceRun: 1, unexplained: ['GIPOD_1'] });
});

test('the saved GIPOD answer and what the pipeline makes of it agree', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'be-waarheid-'));
  await runPipeline({ outDir, cacheDir: mkdtempSync(join(tmpdir(), 'be-waarheid-cache-')), now: NOW, fromFile: { gipod: GIPOD_FIXTURE }, geocode: false, sources: [] });
  const read = (/** @type {string} */ name) => JSON.parse(readFileSync(join(outDir, name), 'utf8')).features;
  const raw = new Map();
  addRawRows(gipodBundle().hinder, raw);

  const result = compare([...read('werk-actueel.geojson'), ...read('werk-gepland.geojson')], raw, { fetchedAtMs: NOW_MS });
  const reasons = missing(raw, result.published, { nowMs: NOW_MS, fetchedAtMs: NOW_MS, horizonDays: HORIZON_DAYS });

  assert.deepEqual(result.classes, {});
  assert.equal(result.checked, result.published.size);
  assert.deepEqual(reasons.unexplained, []);
});
