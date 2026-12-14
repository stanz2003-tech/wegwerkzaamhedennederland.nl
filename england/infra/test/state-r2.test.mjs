import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PULLED_FILE, STATE_FILES, STATE_PREFIX, pull, push, run } from '../state-r2.mjs';

/** An in-memory bucket with the two calls the tool uses. */
function fakeBucket(objects = {}) {
  const store = new Map(Object.entries(objects).map(([k, v]) => [k, Buffer.from(v)]));
  const puts = [];
  return {
    store,
    puts,
    async getObject(key) {
      return store.has(key) ? { status: 200, body: store.get(key) } : { status: 404, body: null };
    },
    async putObject(key, body, meta) {
      puts.push({ key, meta });
      store.set(key, Buffer.from(body));
      return { status: 200, etag: null };
    },
  };
}

const dir = () => mkdtempSync(join(tmpdir(), 'state-r2-'));
const quiet = { log() {} };

test('pull writes every state file the bucket has and remembers what it got', async () => {
  const bucket = fakeBucket({ [`${STATE_PREFIX}permits.ndjson.gz`]: 'P', [`${STATE_PREFIX}cursor.json`]: '{"after":"20261209:5"}' });
  const d = dir();

  const result = await pull({ client: bucket, dir: d, ...quiet });

  assert.deepEqual(result, { pulled: ['permits.ndjson.gz', 'cursor.json'], missing: ['nh.json', 'tfl.json', 'meta.json', 'archives.json'] });
  assert.equal(readFileSync(join(d, 'permits.ndjson.gz'), 'utf8'), 'P');
  assert.equal(readFileSync(join(d, 'cursor.json'), 'utf8'), '{"after":"20261209:5"}');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(d, PULLED_FILE), 'utf8'))).sort(), ['cursor.json', 'permits.ndjson.gz']);
});

test('push sends only what changed, the permits before the cursor, never publicly cached', async () => {
  const bucket = fakeBucket({ [`${STATE_PREFIX}permits.ndjson.gz`]: 'P', [`${STATE_PREFIX}nh.json`]: 'N', [`${STATE_PREFIX}cursor.json`]: 'C' });
  const d = dir();
  await pull({ client: bucket, dir: d, ...quiet });
  writeFileSync(join(d, 'permits.ndjson.gz'), 'P2');
  writeFileSync(join(d, 'cursor.json'), 'C2');
  writeFileSync(join(d, 'tfl.json'), 'T');

  const result = await push({ client: bucket, dir: d, ...quiet });

  // The state is saved before the cursor (spec §2): a run that dies in between reads the same
  // messages again, which changes nothing. The other way round it would lose them.
  assert.deepEqual(bucket.puts.map((p) => p.key), [`${STATE_PREFIX}permits.ndjson.gz`, `${STATE_PREFIX}tfl.json`, `${STATE_PREFIX}cursor.json`]);
  assert.deepEqual(result, { pushed: ['permits.ndjson.gz', 'tfl.json', 'cursor.json'], unchanged: ['nh.json'] });
  for (const { meta } of bucket.puts) assert.equal(meta.cacheControl, 'no-store');
  assert.equal(bucket.store.get(`${STATE_PREFIX}permits.ndjson.gz`).toString(), 'P2');
});

test('the permits are sent first and the cursor last', () => {
  assert.equal(STATE_FILES[0], 'permits.ndjson.gz');
  assert.equal(STATE_FILES.at(-1), 'cursor.json');
});

// Review 14 Dec 2026: Archive England replayed the same month on the 2nd, 9th and 23rd, holding
// up Data England each time. The log of replayed months lives with the state.
test('the log of replayed archive months is part of the state, written after the permits', () => {
  assert.ok(STATE_FILES.indexOf('archives.json') > STATE_FILES.indexOf('permits.ndjson.gz'));
});

test('push without a pull (first run, or the pull record is gone) sends every file there is', async () => {
  const bucket = fakeBucket();
  const d = dir();
  writeFileSync(join(d, 'permits.ndjson.gz'), 'P');
  writeFileSync(join(d, 'meta.json'), 'M');

  const result = await push({ client: bucket, dir: d, ...quiet });

  assert.deepEqual(result.pushed, ['permits.ndjson.gz', 'meta.json']);
});

test('a bucket that answers with an error stops the pull: no run on half a state', async () => {
  const bucket = fakeBucket();
  bucket.getObject = async () => {
    throw new Error('R2 GET _state/permits.ndjson.gz failed: 500');
  };
  const d = dir();

  await assert.rejects(pull({ client: bucket, dir: d, ...quiet }), /500/);
  assert.equal(existsSync(join(d, PULLED_FILE)), false);
});

test('the command line names the missing settings and never prints a secret', async () => {
  const lines = [];
  const code = await run(['pull', '--dir', dir()], { R2_ACCOUNT_ID: 'a', R2_SECRET_ACCESS_KEY: 'very-secret' }, { log: (l) => lines.push(l), error: (l) => lines.push(l) });

  assert.equal(code, 1);
  const text = lines.join('\n');
  assert.match(text, /R2_ACCESS_KEY_ID/);
  assert.match(text, /R2_STATE_BUCKET/);
  assert.doesNotMatch(text, /very-secret/);
});

test('the command line refuses an unknown command and a missing --dir', async () => {
  const sink = { log() {}, error() {} };
  const env = { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_STATE_BUCKET: 'd' };
  assert.equal(await run(['fetch', '--dir', dir()], env, sink), 1);
  assert.equal(await run(['pull'], env, sink), 1);
});

test('the command line pulls and pushes through the client it is given', async () => {
  const bucket = fakeBucket({ [`${STATE_PREFIX}meta.json`]: 'M' });
  const d = dir();
  const env = { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_STATE_BUCKET: 'd' };
  const lines = [];
  const deps = { client: bucket, log: (l) => lines.push(l), error: (l) => lines.push(l) };

  assert.equal(await run(['pull', '--dir', d], env, deps), 0);
  writeFileSync(join(d, 'meta.json'), 'M2');
  assert.equal(await run(['push', '--dir', d], env, deps), 0);

  assert.equal(bucket.store.get(`${STATE_PREFIX}meta.json`).toString(), 'M2');
  assert.match(lines.join('\n'), /pushed 1/);
});
