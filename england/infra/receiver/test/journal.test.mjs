// The receiver keeps every subscription message it gets in D1 (table sns_journal), so a
// confirmation that went wrong can be read back with `wrangler d1 execute` and confirmed by hand.
// Why (21 Dec 2026): DfT onboarded the endpoint at 08:49 UTC and asked to "call the SubscribeURL",
// but no permit message ever arrived, and the Workers logs could not be read without the
// dashboard. The SNS confirmation link works for three days only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle } from '../src/worker.mjs';
import { fakeD1, permitMessage, signer } from './helpers.mjs';

const BASE = 'https://receiver.example.workers.dev';
const SNS_KEY = 'k3y-for-the-test-only';
const NOW = Date.parse('2026-12-21T08:49:00Z');
const CONFIRM_URL = 'https://sns.eu-west-2.amazonaws.com/?Action=ConfirmSubscription&TopicArn=arn%3Aaws%3Asns%3Aeu-west-2%3A287813576808%3Aprod-permit-topic&Token=abc';

function setup({ fetchOverride, db = fakeD1() } = {}) {
  const sns = signer();
  const fetchImpl = fetchOverride ? (/** @type {string} */ url) => fetchOverride(String(url), sns.fetchImpl) : sns.fetchImpl;
  const env = { DB: db, SNS_KEY, EXPORT_TOKEN: 'x' };
  const deps = { fetchImpl, keys: new Map(), nowMs: NOW, noted: new Set() };
  const post = (/** @type {object} */ body) => handle(new Request(`${BASE}/sns/${SNS_KEY}`, { method: 'POST', body: JSON.stringify(body) }), env, deps);
  const journal = () => db.prepare('SELECT at, type, topic, outcome, subscribe_url FROM sns_journal ORDER BY id').all().then((r) => r.results.map((row) => ({ ...row })));
  return { db, sns, post, journal };
}

test('journal: a confirmed subscription is written down with its topic and link', async () => {
  const { sns, post, journal } = setup();

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'subscribe', Token: 'abc', SubscribeURL: CONFIRM_URL }));

  assert.equal(response.status, 200);
  assert.deepEqual(await journal(), [{ at: '2026-12-21T08:49:00.000Z', type: 'SubscriptionConfirmation', topic: 'arn:aws:sns:eu-west-2:287813576808:prod-permit-topic', outcome: 'confirmed', subscribe_url: CONFIRM_URL }]);
});

test('journal: a confirmation SNS did not accept keeps the link, so it can be called by hand', async () => {
  const { sns, post, journal } = setup({
    fetchOverride: (url, real) => (url.includes('ConfirmSubscription') ? Promise.resolve(new Response('busy', { status: 503 })) : real(url)),
  });

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'subscribe', Token: 'abc', SubscribeURL: CONFIRM_URL }));

  assert.equal(response.status, 502);
  const [row] = await journal();
  assert.equal(row.outcome, 'confirmation failed: 503');
  assert.equal(row.subscribe_url, CONFIRM_URL);
});

test('journal: a confirmation that could not reach SNS at all is written down too', async () => {
  const { sns, post, journal } = setup({
    fetchOverride: (url, real) => (url.includes('ConfirmSubscription') ? Promise.reject(new Error('network down')) : real(url)),
  });

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'subscribe', Token: 'abc', SubscribeURL: CONFIRM_URL }));

  assert.equal(response.status, 502);
  assert.equal((await journal())[0].outcome, 'confirmation failed: network down');
});

test('journal: a refused subscription message is written down with the reason, and not visited', async () => {
  const { sns, post, journal } = setup();
  const otherTopic = 'arn:aws:sns:eu-west-2:287813576808:prod-activity-topic';

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', TopicArn: otherTopic, Message: 'subscribe', Token: 'abc', SubscribeURL: CONFIRM_URL }));

  assert.equal(response.status, 403);
  assert.equal(sns.asked.includes(CONFIRM_URL), false);
  assert.deepEqual(await journal(), [{ at: '2026-12-21T08:49:00.000Z', type: 'SubscriptionConfirmation', topic: otherTopic, outcome: 'refused: topic', subscribe_url: CONFIRM_URL }]);
});

test('journal: permit messages are not written down (one D1 row write per message stays one)', async () => {
  const { db, sns, post } = setup();

  await post(sns.sign({ Type: 'Notification', Message: permitMessage('AB01-1', 1) }));

  assert.equal(db.writes, 1);
  assert.equal(db.tables().includes('sns_journal'), false);
});

test('journal: refused permit messages are written down once per reason, not once per message', async () => {
  const { sns, post, journal } = setup();
  const otherTopic = 'arn:aws:sns:eu-west-2:287813576808:prod-section-58-topic';

  for (let i = 0; i < 3; i++) await post(sns.sign({ Type: 'Notification', TopicArn: otherTopic, Message: permitMessage(`AB01-${i}`, i) }));

  const rows = await journal();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].outcome, 'refused: topic');
});

test('journal: a failing journal does not stop the confirmation', async () => {
  const db = fakeD1();
  const broken = { ...db, batch: async () => Promise.reject(new Error('D1 busy')) };
  const { sns, post } = setup({ db: /** @type {any} */ (broken) });

  const response = await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'subscribe', Token: 'abc', SubscribeURL: CONFIRM_URL }));

  assert.equal(response.status, 200);
  assert.ok(sns.asked.includes(CONFIRM_URL));
});

test('journal: keeps the last 500 entries', async () => {
  const { sns, post, journal, db } = setup();
  for (let i = 0; i < 503; i++) {
    await db.prepare('CREATE TABLE IF NOT EXISTS sns_journal (id INTEGER PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, topic TEXT NOT NULL, outcome TEXT NOT NULL, subscribe_url TEXT)').run();
    await db.prepare("INSERT INTO sns_journal (at, type, topic, outcome) VALUES ('t', 'UnsubscribeConfirmation', 'x', 'old')").run();
  }

  await post(sns.sign({ Type: 'SubscriptionConfirmation', Message: 'subscribe', Token: 'abc', SubscribeURL: CONFIRM_URL }));

  const rows = await journal();
  assert.equal(rows.length, 500);
  assert.equal(rows.at(-1).outcome, 'confirmed');
});
