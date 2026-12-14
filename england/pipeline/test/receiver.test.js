import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchPermitRecords, isPermitRecord } from '../src/receiver.js';

const URL_BASE = 'https://receiver.example.workers.dev';
const TOKEN = 'test-token-not-a-secret';

/** @param {string} ref @param {number} er */
function record(ref, er) {
  return { ref, er, et: '2026-12-09T10:00:00.000Z', ev: 'WORK_START', ws: 'in_progress', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'Kent County Council', hac: '2275', po: 'Southern Water', sn: 'HIGH STREET', an: null, tn: 'ASHFORD', usrn: '123', geo: 'POINT(600000 140000)', wc: 'standard', at: 'Utility repair and maintenance works', s: '2026-12-08T00:00:00.000Z', e: '2026-12-12T00:00:00.000Z', st: null, en: null, as: '2026-12-09T09:58:00.000Z', ae: null, ttro: 'No', ts: 'No', wlt: 'Carriageway', cf: null, rc: '3' };
}

/**
 * A receiver that answers from a list of pages and remembers what it was asked.
 * @param {unknown[]} pages
 */
function receiver(pages) {
  /** @type {{ url: string, auth: string | null }[]} */
  const asked = [];
  /** @param {string | URL} url @param {RequestInit} [init] */
  const fetchImpl = async (url, init) => {
    asked.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') });
    const page = pages[asked.length - 1];
    return page instanceof Response ? page : new Response(JSON.stringify(page), { status: 200 });
  };
  return { fetchImpl, asked };
}

test('pages are fetched from the cursor until the receiver has no more', async () => {
  const { fetchImpl, asked } = receiver([
    { records: [record('TSR1', 1), record('TSR2', 2)], next: '20261209:2', more: true },
    { records: [record('TSR3', 3)], next: '20261209:3', more: false },
  ]);

  const result = await fetchPermitRecords({ url: URL_BASE, token: TOKEN, after: '20261208:40', fetchImpl, pageSize: 2 });

  assert.deepEqual(result.records.map((r) => r.ref), ['TSR1', 'TSR2', 'TSR3']);
  assert.deepEqual([result.cursor, result.pages, result.bad, result.complete, result.gap], ['20261209:3', 2, 0, true, false]);
  assert.deepEqual(asked, [
    { url: `${URL_BASE}/export?after=20261208%3A40&limit=2`, auth: `Bearer ${TOKEN}` },
    { url: `${URL_BASE}/export?after=20261209%3A2&limit=2`, auth: `Bearer ${TOKEN}` },
  ]);
});

test('a gap reported by the receiver (messages dropped before they were read) is passed on', async () => {
  const { fetchImpl } = receiver([{ records: [record('TSR9', 9)], next: '20261209:1', more: false, gap: true }]);

  const result = await fetchPermitRecords({ url: URL_BASE, token: TOKEN, after: '20261130:5', fetchImpl });

  assert.equal(result.gap, true);
  const fine = await fetchPermitRecords({ url: URL_BASE, token: TOKEN, fetchImpl: receiver([{ records: [], next: null, more: false }]).fetchImpl });
  assert.equal(fine.gap, false);
});

test('the first run asks from the start; nothing new keeps the cursor', async () => {
  const first = receiver([{ records: [], next: null, more: false }]);
  const none = await fetchPermitRecords({ url: `${URL_BASE}/`, token: TOKEN, fetchImpl: first.fetchImpl });
  assert.deepEqual([none.records.length, none.cursor], [0, undefined]);
  assert.equal(first.asked[0].url, `${URL_BASE}/export?limit=5000`);

  const again = receiver([{ records: [], next: null, more: false }]);
  const kept = await fetchPermitRecords({ url: URL_BASE, token: TOKEN, after: '20261209:3', fetchImpl: again.fetchImpl });
  assert.equal(kept.cursor, '20261209:3');
});

test('records that are not permit records are counted and left out', async () => {
  const { fetchImpl } = receiver([{ records: [record('TSR1', 1), { ref: 'TSR2' }, null, { ...record('TSR3', 3), sn: 42 }, { ...record('<x>', 4) }, { ...record('TSR5', 5), extra: 'field' }], next: '1:6', more: false }]);

  const result = await fetchPermitRecords({ url: URL_BASE, token: TOKEN, fetchImpl });

  assert.deepEqual(result.records.map((r) => r.ref), ['TSR1', 'TSR5']);
  assert.equal(result.bad, 4);
  // Fields the pipeline does not know are not carried into the state.
  assert.equal('extra' in result.records[1], false);
});

test('a backlog larger than one run is read in the next run, from where this one stopped', async () => {
  const { fetchImpl, asked } = receiver([
    { records: [record('TSR1', 1)], next: '1:1', more: true },
    { records: [record('TSR2', 2)], next: '1:2', more: true },
  ]);

  const result = await fetchPermitRecords({ url: URL_BASE, token: TOKEN, fetchImpl, maxPages: 2 });

  assert.deepEqual([result.records.length, result.cursor, result.complete, asked.length], [2, '1:2', false, 2]);
});

test('failures are loud: no partial cursor is ever returned', async () => {
  const broken = (/** @type {unknown[]} */ pages) => fetchPermitRecords({ url: URL_BASE, token: TOKEN, fetchImpl: receiver(pages).fetchImpl });

  await assert.rejects(broken([new Response('no', { status: 401 })]), /receiver answered 401/);
  await assert.rejects(broken([{ records: [record('TSR1', 1)], next: '1:1', more: true }, new Response('down', { status: 503 })]), /receiver answered 503/);
  await assert.rejects(broken([new Response('<html>', { status: 200 })]), /receiver: the answer is not JSON/);
  await assert.rejects(broken([{ next: '1:1', more: false }]), /receiver: no records/);
  await assert.rejects(broken([{ records: [], next: 7, more: false }]), /receiver: bad cursor/);
  await assert.rejects(broken([{ records: [], next: 'a b', more: false }]), /receiver: bad cursor/);
  await assert.rejects(fetchPermitRecords({ url: 'http://receiver.example', token: TOKEN }), /https/);
  await assert.rejects(fetchPermitRecords({ url: URL_BASE, token: '' }), /token/);
});

test('isPermitRecord: the shape the state accepts', () => {
  assert.equal(isPermitRecord(record('TSR1', 1)), true);
  assert.equal(isPermitRecord({ ...record('TSR1', 1), er: Number.NaN }), false);
  assert.equal(isPermitRecord({ ...record('TSR1', 1), geo: { type: 'Point' } }), false);
  assert.equal(isPermitRecord({ ref: 'TSR1', er: 1, et: null, x: 1 }), false);
  assert.equal(isPermitRecord([]), false);
});
