import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropOldTables, exportRecords, storeRecord } from '../src/store.mjs';
import { fakeD1 } from './helpers.mjs';

const DAY = 86_400_000;
const MON = Date.parse('2026-12-07T09:00:00Z');

/** @param {string} ref @param {number} er */
const rec = (ref, er) => ({ ref, er });

test('records go into a table per day, one row write each, and come out in order across days', async () => {
  const db = fakeD1();
  await storeRecord(db, rec('A', 1), MON);
  await storeRecord(db, rec('B', 2), MON + 1000);
  await storeRecord(db, rec('C', 3), MON + DAY);

  assert.deepEqual(db.tables(), ['events_20261207', 'events_20261208']);
  assert.equal(db.writes, 3);

  const all = await exportRecords(db, { limit: 100, nowMs: MON + DAY + 3600_000 });
  assert.deepEqual(all, { records: [rec('A', 1), rec('B', 2), rec('C', 3)], next: '20261208:1', more: false, gap: false });

  const page = await exportRecords(db, { limit: 2, nowMs: MON + DAY + 3600_000 });
  assert.deepEqual(page, { records: [rec('A', 1), rec('B', 2)], next: '20261207:2', more: true, gap: false });
  const rest = await exportRecords(db, { after: page.next, limit: 2, nowMs: MON + DAY + 3600_000 });
  assert.deepEqual(rest, { records: [rec('C', 3)], next: '20261208:1', more: false, gap: false });

  // Nothing new: the cursor stays where it was.
  assert.deepEqual(await exportRecords(db, { after: rest.next, limit: 2, nowMs: MON + DAY + 3600_000 }), { records: [], next: '20261208:1', more: false, gap: false });
  await storeRecord(db, rec('D', 4), MON + DAY + 7200_000);
  assert.deepEqual((await exportRecords(db, { after: rest.next, limit: 2, nowMs: MON + DAY + 7200_000 })).records, [rec('D', 4)]);
});

// Review 14 Dec 2026: a damaged row filled a page without counting as a record, and the export
// went on to the next day, skipping the rest of this one.
test('a damaged row on a full page does not skip the rest of its day', async () => {
  const db = fakeD1();
  await storeRecord(db, rec('A', 1), MON);
  await storeRecord(db, rec('B', 2), MON + 1000);
  await storeRecord(db, rec('C', 3), MON + 2000);
  await storeRecord(db, rec('D', 4), MON + DAY);
  await db.exec(`UPDATE events_20261207 SET record = 'not json' WHERE id = 2`);
  const nowMs = MON + DAY + 3600_000;

  /** @type {object[]} */
  const seen = [];
  /** @type {string | undefined} */
  let after;
  for (let page = 0; page < 5; page++) {
    const result = await exportRecords(db, { after, limit: 2, nowMs });
    seen.push(...result.records);
    after = result.next ?? undefined;
    if (!result.more) break;
  }
  assert.deepEqual(seen, [rec('A', 1), rec('C', 3), rec('D', 4)]);
});

test('a new day is not read in its first minute, so a message of the old day that is still being written is not skipped', async () => {
  const db = fakeD1();
  const midnight = Date.parse('2026-12-08T00:00:00Z');
  await storeRecord(db, rec('A', 1), midnight - 5000);
  await storeRecord(db, rec('B', 2), midnight + 10_000);

  const early = await exportRecords(db, { limit: 100, nowMs: midnight + 20_000 });
  assert.deepEqual([early.records, early.next], [[rec('A', 1)], '20261207:1']);
  // The request that started at 23:59:59 writes its message after midnight, in the old table.
  await storeRecord(db, rec('late', 3), midnight - 1000);

  const later = await exportRecords(db, { after: early.next, limit: 100, nowMs: midnight + 90_000 });
  assert.deepEqual(later.records, [rec('late', 3), rec('B', 2)]);
});

test('tables older than seven days are dropped; a cursor older than the oldest table reports a gap', async () => {
  const db = fakeD1();
  for (let day = 0; day < 10; day++) await storeRecord(db, rec(`R${day}`, day), MON + day * DAY);

  await dropOldTables(db, MON + 9 * DAY);

  assert.deepEqual(db.tables(), ['events_20261209', 'events_20261210', 'events_20261211', 'events_20261212', 'events_20261213', 'events_20261214', 'events_20261215', 'events_20261216']);
  const behind = await exportRecords(db, { after: '20261207:1', limit: 100, nowMs: MON + 9 * DAY });
  assert.equal(behind.gap, true);
  assert.equal(behind.records[0].ref, 'R2');
});

test('a damaged row is skipped, not fatal', async () => {
  const db = fakeD1();
  await storeRecord(db, rec('A', 1), MON);
  await db.prepare('INSERT INTO events_20261207 (record) VALUES (?)').bind('{ broken').run();
  await storeRecord(db, rec('B', 2), MON);

  const out = await exportRecords(db, { limit: 100, nowMs: MON + 3600_000 });

  assert.deepEqual([out.records, out.next], [[rec('A', 1), rec('B', 2)], '20261207:3']);
});
