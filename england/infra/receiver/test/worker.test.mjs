import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle } from '../src/worker.mjs';
import { fakeD1, permitMessage, signer } from './helpers.mjs';

const BASE = 'https://receiver.example.workers.dev';
const SNS_KEY = 'k3y-for-the-test-only';
const TOKEN = 'export-token-for-the-test-only';
const NOW = Date.parse('2026-12-09T09:00:00Z');

function setup() {
  const db = fakeD1();
  const sns = signer();
  const env = { DB: db, SNS_KEY, EXPORT_TOKEN: TOKEN };
  const deps = { fetchImpl: sns.fetchImpl, keys: new Map(), nowMs: NOW };
  /** @param {object} body @param {string} [path] */
  const post = (body, path = `/sns/${SNS_KEY}`) => handle(new Request(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) }), env, deps);
  /** @param {string} query @param {string} [token] */
  const get = (query, token = TOKEN) => handle(new Request(`${BASE}/export${query}`, { headers: { authorization: `Bearer ${token}` } }), env, { ...deps, nowMs: NOW + 3600_000 });
  return { db, sns, env, deps, post, get };
}

test('subscription: confirmed by visiting the SNS address in the signed message', async () => {
  const { sns, post } = setup();
  const subscribeUrl = 'https://sns.eu-west-2.amazonaws.com/?Action=ConfirmSubscription&TopicArn=arn%3Aaws%3Asns%3Aeu-west-2%3A287813576808%3Aprod-permit-topic&Token=abc';

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'You have chosen to subscribe', Token: 'abc', SubscribeURL: subscribeUrl }));

  assert.equal(response.status, 200);
  assert.ok(sns.asked.includes(subscribeUrl));
});

test('subscription: a confirmation address that is not SNS is not visited', async () => {
  const { sns, post } = setup();

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'x', Token: 'abc', SubscribeURL: 'https://evil.example/?Action=ConfirmSubscription&x=1' }));

  assert.equal(response.status, 400);
  assert.equal(sns.asked.some((url) => url.includes('evil')), false);
});

test('a permit message is stored compact and exported to the pipeline', async () => {
  const { sns, post, get, db } = setup();

  assert.equal((await post(sns.sign({ Type: 'Notification', Message: permitMessage('KC001', 7) }))).status, 200);
  assert.equal((await post(sns.sign({ Type: 'Notification', Message: permitMessage('KC002', 8, 'PERMIT_SUBMITTED'), MessageId: 'm2' }))).status, 200);
  // Not a permit: acknowledged, so SNS does not retry, and not stored.
  assert.equal((await post(sns.sign({ Type: 'Notification', Message: JSON.stringify({ object_type: 'ACTIVITY' }), MessageId: 'm3' }))).status, 200);
  assert.equal((await post(sns.sign({ Type: 'Notification', Message: 'not json', MessageId: 'm4' }))).status, 200);
  assert.equal(db.writes, 2);

  const response = await get('?limit=10');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual([body.records.map((/** @type {{ ref: string }} */ r) => r.ref), body.next, body.more, body.gap], [['KC001', 'KC002'], '20261209:2', false, false]);
  assert.deepEqual(Object.keys(body.records[0]).slice(0, 4), ['ref', 'er', 'et', 'ev']);
  assert.equal(body.records[0].sn, 'BANK STREET');

  const again = await (await get('?after=20261209:2')).json();
  assert.deepEqual([again.records, again.next], [[], '20261209:2']);
});

test('refusals: wrong key, unsigned, wrong token, bad cursor, too large, wrong method', async () => {
  const { sns, post, get, env, deps } = setup();
  const message = sns.sign({ Type: 'Notification', Message: permitMessage('KC001', 7) });

  assert.equal((await post(message, '/sns/wrong-key')).status, 404);
  assert.equal((await post(message, '/sns')).status, 404);
  assert.equal((await post({ ...message, Message: permitMessage('KC001', 8) })).status, 403);
  assert.equal((await post({ hello: 'world' })).status, 400);
  assert.equal((await get('', 'wrong-token')).status, 401);
  assert.equal((await handle(new Request(`${BASE}/export`), env, deps)).status, 401);
  assert.equal((await get('?after=yesterday')).status, 400);
  assert.equal((await get('?limit=0')).status, 400);
  assert.equal((await get('?limit=5001')).status, 400);
  const huge = new Request(`${BASE}/sns/${SNS_KEY}`, { method: 'POST', body: 'x'.repeat(300_001) });
  assert.equal((await handle(huge, env, deps)).status, 413);
  // The same without a length header: streamed, and cut off.
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 40; i++) controller.enqueue(new TextEncoder().encode('y'.repeat(10_000)));
      controller.close();
    },
  });
  const chunked = new Request(`${BASE}/sns/${SNS_KEY}`, { method: 'POST', body: stream, duplex: 'half' });
  assert.equal((await handle(chunked, env, deps)).status, 413);
  assert.equal((await handle(new Request(`${BASE}/sns/${SNS_KEY}`, { method: 'POST' }), env, deps)).status, 400);
  assert.equal((await handle(new Request(`${BASE}/sns/${SNS_KEY}`), env, deps)).status, 405);
  assert.equal((await handle(new Request(`${BASE}/`), env, deps)).status, 200);
  assert.equal((await handle(new Request(`${BASE}/other`), env, deps)).status, 404);
});

test('without its secrets the receiver refuses everything rather than run open', async () => {
  const { sns, deps, db } = setup();
  const message = sns.sign({ Type: 'Notification', Message: permitMessage('KC001', 7) });
  const bare = { DB: db };

  assert.equal((await handle(new Request(`${BASE}/sns/`, { method: 'POST', body: JSON.stringify(message) }), bare, deps)).status, 404);
  assert.equal((await handle(new Request(`${BASE}/export`, { headers: { authorization: 'Bearer ' } }), bare, deps)).status, 401);
});

test('an unsubscribe confirmation is acknowledged; a failed cleanup does not fail the export', async () => {
  const { sns, post, env, deps } = setup();
  const unsubscribe = sns.sign({ Type: 'UnsubscribeConfirmation', Message: 'You have chosen to deactivate', Token: 't', SubscribeURL: 'https://sns.eu-west-2.amazonaws.com/?Action=ConfirmSubscription&x=1' });
  assert.equal((await post(unsubscribe)).status, 200);

  const failingDrop = { ...env, DB: { ...env.DB, exec: async () => Promise.reject(new Error('busy')) } };
  await post(sns.sign({ Type: 'Notification', Message: permitMessage('KC001', 7) }));
  const request = new Request(`${BASE}/export`, { headers: { authorization: `Bearer ${TOKEN}` } });
  const response = await handle(request, failingDrop, { ...deps, nowMs: NOW + 30 * 86_400_000 });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).records.length, 1);
});

test('the Worker entry point answers', async () => {
  const worker = (await import('../src/worker.mjs')).default;
  const response = await worker.fetch(new Request(`${BASE}/`), { DB: fakeD1() });
  assert.equal(response.status, 200);
});

test('a storage failure answers 500, so SNS delivers the message again', async () => {
  const { sns, env, deps } = setup();
  const broken = { ...env, DB: { ...env.DB, batch: async () => Promise.reject(new Error('D1 is down')) } };
  const message = sns.sign({ Type: 'Notification', Message: permitMessage('KC001', 7) });

  const response = await handle(new Request(`${BASE}/sns/${SNS_KEY}`, { method: 'POST', body: JSON.stringify(message) }), broken, deps);

  assert.equal(response.status, 500);
});
