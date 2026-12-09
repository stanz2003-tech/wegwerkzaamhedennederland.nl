import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorMessage, fetchJson, mapLimit, USER_AGENT } from '../src/http.js';

const noSleep = async () => {};

/** @param {unknown} body @param {number} [status] */
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('fetchJson returns the parsed body and identifies itself without personal details', async () => {
  /** @type {any[]} */
  const calls = [];
  const fetchImpl = async (/** @type {any} */ url, /** @type {any} */ init) => {
    calls.push({ url, init });
    return jsonResponse({ ok: 1 });
  };

  const body = await fetchJson('https://example.test/a?x=1', { fetchImpl });

  assert.deepEqual(body, { ok: 1 });
  assert.equal(calls[0].init.headers['user-agent'], USER_AGENT);
  assert.equal(USER_AGENT, 'wegwerk-be-pipeline');
});

test('fetchJson retries a server error and then succeeds', async () => {
  let n = 0;
  const fetchImpl = async () => (++n < 3 ? jsonResponse({}, 503) : jsonResponse({ n }));
  /** @type {string[]} */
  const warnings = [];

  const body = await fetchJson('https://example.test/a', { fetchImpl, sleep: noSleep, log: { warn: (m) => warnings.push(m) } });

  assert.deepEqual(body, { n: 3 });
  assert.equal(warnings.length, 2);
});

test('fetchJson gives up at once on a client error and names the status without the query string', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    return jsonResponse({}, 404);
  };

  await assert.rejects(fetchJson('https://example.test/a?secret=1', { fetchImpl, sleep: noSleep }), /HTTP 404 for https:\/\/example\.test\/a$/);
  assert.equal(n, 1);
});

test('fetchJson throws the last network error after the retries are used up', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    throw new TypeError('fetch failed', { cause: new Error('ECONNRESET') });
  };

  await assert.rejects(fetchJson('https://example.test/a', { fetchImpl, sleep: noSleep, retries: 1 }), /fetch failed: ECONNRESET/);
  assert.equal(n, 2);
});

test('errorMessage reads errors and anything else', () => {
  assert.equal(errorMessage(new Error('boom')), 'boom');
  assert.equal(errorMessage('plain'), 'plain');
});

test('mapLimit keeps the order of the items and never runs more than the limit at once', async () => {
  let running = 0;
  let peak = 0;
  const worker = async (/** @type {number} */ n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 5 - n));
    running--;
    return n * 2;
  };

  const results = await mapLimit([1, 2, 3, 4, 5], 2, worker);

  assert.deepEqual(results, [2, 4, 6, 8, 10]);
  assert.equal(peak, 2);
  assert.deepEqual(await mapLimit([], 3, worker), []);
});
