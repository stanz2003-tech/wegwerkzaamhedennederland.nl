import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { replayArchive } from '../bin/replay-archive.js';
import { parseCli } from '../bin/run.js';
import { makeZip } from './helpers/make-zip.js';

const dir = mkdtempSync(join(tmpdir(), 'roadworks-bin-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A Street Manager message as the archive holds it. @param {string} ref @param {number} er @param {string} status */
function message(ref, er, status) {
  return JSON.stringify({
    event_reference: er,
    event_type: status === 'in_progress' ? 'WORK_START' : 'PERMIT_GRANTED',
    event_time: '2026-11-20T08:00:00.000Z',
    object_type: 'PERMIT',
    object_reference: ref,
    version: 1,
    object_data: { permit_reference_number: ref, work_status_ref: status, permit_status: 'granted', traffic_management_type_ref: 'road_closure', street_name: 'BANK STREET', town: 'ASHFORD', works_location_coordinates: 'POINT(601200 142700)', proposed_start_date: '2026-11-20T00:00:00.000Z', proposed_end_date: '2026-12-20T00:00:00.000Z' },
  });
}

test('replayArchive: the newest message of each permit wins, whatever the order in the archive', () => {
  const archive = join(dir, 'month.zip');
  writeFileSync(
    archive,
    makeZip([
      { name: '2026/11/20/b.json', data: message('KC001', 9, 'in_progress') },
      { name: '2026/11/19/a.json', data: message('KC001', 4, 'planned') },
      { name: '2026/11/19/c.json', data: message('KC002', 5, 'planned') },
      { name: '2026/11/19/d.json', data: '{ not json' },
      { name: '2026/11/19/e.json', data: JSON.stringify({ event_reference: 6, object_data: {} }) },
      { name: '2026/11/19/readme.txt', data: 'not a message' },
    ]),
  );
  /** @type {Map<string, any>} */
  const state = new Map();

  const result = replayArchive(state, archive);

  assert.deepEqual(result, { messages: 5, applied: 2, bad: 2 });
  assert.deepEqual([state.get('KC001').er, state.get('KC001').ws, state.get('KC002').er], [9, 'in_progress', 5]);

  // Replaying it again changes nothing.
  assert.deepEqual(replayArchive(state, archive), { messages: 5, applied: 0, bad: 2 });
});

test('parseCli: folders, time, floor and the receiver from the environment', () => {
  const parsed = parseCli(['--out', 'out', '--state', 'st', '--now', '2026-12-08T12:00:00Z', '--floor', '0'], { RECEIVER_URL: ' https://r.example ', RECEIVER_TOKEN: 'abc' });
  assert.deepEqual(parsed.options, { outDir: 'out', stateDir: 'st', nowMs: Date.parse('2026-12-08T12:00:00Z'), floors: { streetManager: 0 }, acceptDrop: false, receiver: { url: 'https://r.example', token: 'abc' }, verbose: false });
  assert.equal(parseCli(['--out', 'o', '--state', 's', '--accept-drop'], {}).options?.acceptDrop, true);

  // Half a receiver is no receiver.
  assert.equal(parseCli(['--out', 'o', '--state', 's'], { RECEIVER_URL: 'https://r.example' }).options?.receiver, undefined);
  assert.equal(parseCli(['--help'], {}).help, true);
  assert.throws(() => parseCli(['--out', 'o'], {}), /--state <dir> are required/);
  assert.throws(() => parseCli(['--out', 'o', '--state', 's', '--now', 'yesterday'], {}), /--now expects an ISO time/);
  assert.throws(() => parseCli(['--out', 'o', '--state', 's', '--floor=-3'], {}), /--floor expects a whole number/);
  assert.throws(() => parseCli(['--out', 'o', '--state', 's', '--floor', 'many'], {}), /--floor expects a whole number/);
  assert.throws(() => parseCli(['--out', 'o', '--state', 's', '--bogus'], {}), /Unknown option/);
});
