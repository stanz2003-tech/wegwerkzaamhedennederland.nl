import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { loadState, readState, saveState } from '../src/state.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');

/** @param {Partial<Record<string, unknown>>} over */
function permit(over) {
  return { ref: 'AA-01', er: 1, et: '2026-11-30T10:00:00.000Z', ev: 'PERMIT_GRANTED', ws: 'planned', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'KENT COUNTY COUNCIL', hac: '2275', po: 'BT', sn: 'HIGH STREET', an: null, tn: 'ASHFORD', usrn: '1', geo: 'POINT(600000 150000)', wc: 'standard', at: null, s: '2026-12-10T00:00:00.000Z', e: '2026-12-12T00:00:00.000Z', st: null, en: null, as: null, ae: null, ttro: null, ts: null, wlt: 'Carriageway', cf: 'no', rc: '4', ...over };
}

/** @param {(dir: string) => Promise<void>} run */
async function inTempDir(run) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-state-'));
  try {
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a state that does not exist yet is empty', async () => {
  await inTempDir(async (dir) => {
    const state = await loadState(join(dir, 'permits.ndjson.gz'));

    assert.equal(state.size, 0);
  });
});

test('saveState keeps open permits, turns closed ones into tombstones and forgets old ones', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'permits.ndjson.gz');
    const state = new Map([
      ['CC-01', permit({ ref: 'CC-01', er: 30 })],
      ['AA-01', permit({ ref: 'AA-01', er: 10, ws: 'completed', ps: 'closed' })],
      ['BB-01', permit({ ref: 'BB-01', er: 20, ws: 'cancelled', ps: 'cancelled', et: '2026-10-01T10:00:00.000Z' })],
    ]);

    const result = await saveState(path, state, NOW);

    assert.deepEqual(result, { kept: 1, tombstones: 1, dropped: 1 });
    const lines = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
    // Sorted by reference, so the file only changes where permits change.
    assert.deepEqual(lines[0], { ref: 'AA-01', er: 10, et: '2026-11-30T10:00:00.000Z', x: 1 });
    assert.equal(lines[1].ref, 'CC-01');
    assert.equal(lines[1].sn, 'HIGH STREET');

    const loaded = await loadState(path);
    assert.equal(loaded.size, 2);
    assert.deepEqual(loaded.get('AA-01'), { ref: 'AA-01', er: 10, et: '2026-11-30T10:00:00.000Z', x: 1 });
    assert.equal(loaded.get('CC-01')?.er, 30);
  });
});

test('saving the same state twice gives the same bytes', async () => {
  await inTempDir(async (dir) => {
    const a = join(dir, 'a.ndjson.gz');
    const b = join(dir, 'b.ndjson.gz');
    const one = new Map([
      ['CC-01', permit({ ref: 'CC-01' })],
      ['AA-01', permit({ ref: 'AA-01' })],
    ]);
    const two = new Map([...one].reverse());

    await saveState(a, one, NOW);
    await saveState(b, two, NOW);

    assert.deepEqual(readFileSync(a), readFileSync(b));
  });
});

test('readState reads plain and gzipped files and skips lines that are not records', async () => {
  await inTempDir(async (dir) => {
    const text = [JSON.stringify(permit({ ref: 'AA-01' })), '', 'not json', '{"no":"ref"}', '[1,2]', JSON.stringify(permit({ ref: 'BB-01', er: 'x' })), JSON.stringify(permit({ ref: 'CC-01' }))].join('\n');
    const plain = join(dir, 'state.ndjson');
    const zipped = join(dir, 'state.ndjson.gz');
    writeFileSync(plain, text);
    writeFileSync(zipped, gzipSync(text));

    for (const path of [plain, zipped]) {
      /** @type {string[]} */
      const refs = [];
      const result = await readState(path, (rec) => void refs.push(rec.ref));

      assert.deepEqual(refs, ['AA-01', 'CC-01'], path);
      assert.deepEqual(result, { records: 2, bad: 4 }, path);
    }
  });
});

test('when the file holds a permit twice, the newest message wins', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'state.ndjson');
    writeFileSync(path, [permit({ er: 5, sn: 'NEW' }), permit({ er: 3, sn: 'OLD' })].map((r) => JSON.stringify(r)).join('\n'));

    const state = await loadState(path);

    assert.equal(/** @type {any} */ (state.get('AA-01')).sn, 'NEW');
  });
});

test('a truncated gzip file is an error, not an empty state', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'state.ndjson.gz');
    const whole = gzipSync(Array.from({ length: 2000 }, (_, i) => JSON.stringify(permit({ ref: `AA-${i}` }))).join('\n'));
    writeFileSync(path, whole.subarray(0, Math.floor(whole.length / 2)));

    await assert.rejects(() => loadState(path));
  });
});
