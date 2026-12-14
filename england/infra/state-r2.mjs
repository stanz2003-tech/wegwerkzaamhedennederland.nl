#!/usr/bin/env node
/**
 * Keeps the pipeline's state between two runs in a private R2 bucket (spec §2 "State").
 * Street Manager cannot be queried, so the state (every open permit, the receiver cursor, the
 * last National Highways and TfL downloads) is the pipeline's memory: pulled before a run,
 * pushed after it.
 *
 *   node infra/state-r2.mjs pull --dir <state dir>
 *   node infra/state-r2.mjs push --dir <state dir>
 *
 * Environment (GitHub secrets, see england/docs/handleiding.md):
 *   R2_ACCOUNT_ID  R2_ACCESS_KEY_ID  R2_SECRET_ACCESS_KEY  R2_STATE_BUCKET  [R2_JURISDICTION]
 *
 * The state bucket is not the public data bucket: the data bucket is served as a whole on the
 * data domain, and the state has no business there.
 *
 * `pull` writes every state file the bucket has (a missing one is fine: the first run) and
 * records their hashes in `<dir>/.pulled.json`. A bucket that answers with an error stops the
 * pull with exit 1, so no run starts on half a state. `push` sends only the files that differ
 * from what was pulled (every R2 write counts against the free tier), in the order of
 * STATE_FILES: the permits first, the cursor last. A run that dies between the two then reads the
 * same receiver messages again, which changes nothing; the other way round it would lose them.
 *
 * Exit codes: 0 ok · 1 failed (usage, configuration or R2).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { R2Client, withRetry } from './lib/r2-client.mjs';

export const STATE_PREFIX = '_state/';
/** In upload order. The permits before the cursor (see above). */
export const STATE_FILES = Object.freeze(['permits.ndjson.gz', 'nh.json', 'tfl.json', 'meta.json', 'archives.json', 'cursor.json']);
export const PULLED_FILE = '.pulled.json';

const ENV_REQUIRED = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_STATE_BUCKET'];
const PUT_META = Object.freeze({ cacheControl: 'no-store' });

/** @param {Uint8Array} bytes */
const sha1 = (bytes) => createHash('sha1').update(bytes).digest('hex');
/** @param {string} file */
const contentTypeOf = (file) => (file.endsWith('.json') ? 'application/json' : 'application/gzip');

/**
 * @typedef {{ getObject(key: string): Promise<{ status: number, body: Buffer | null }>,
 *             putObject(key: string, body: Uint8Array, meta: { contentType: string, cacheControl: string }): Promise<unknown> }} Bucket
 */

/**
 * @param {{ client: Bucket, dir: string, log: (line: string) => void }} input
 * @returns {Promise<{ pulled: string[], missing: string[] }>}
 */
export async function pull({ client, dir, log }) {
  mkdirSync(dir, { recursive: true });
  /** @type {Record<string, string>} */
  const hashes = {};
  const pulled = [];
  const missing = [];
  for (const file of STATE_FILES) {
    const { status, body } = await withRetry(() => client.getObject(STATE_PREFIX + file));
    if (status === 404 || !body) {
      missing.push(file);
      continue;
    }
    writeFileSync(join(dir, file), body);
    hashes[file] = sha1(body);
    pulled.push(file);
    log(`pulled ${file} (${body.length} bytes)`);
  }
  writeFileSync(join(dir, PULLED_FILE), JSON.stringify(hashes));
  return { pulled, missing };
}

/**
 * @param {{ client: Bucket, dir: string, log: (line: string) => void }} input
 * @returns {Promise<{ pushed: string[], unchanged: string[] }>}
 */
export async function push({ client, dir, log }) {
  const before = readPulled(dir);
  const pushed = [];
  const unchanged = [];
  for (const file of STATE_FILES) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    const body = readFileSync(path);
    if (before[file] === sha1(body)) {
      unchanged.push(file);
      continue;
    }
    await withRetry(() => client.putObject(STATE_PREFIX + file, body, { contentType: contentTypeOf(file), ...PUT_META }));
    pushed.push(file);
    log(`pushed ${file} (${body.length} bytes)`);
  }
  return { pushed, unchanged };
}

/** @param {string} dir @returns {Record<string, string>} */
function readPulled(dir) {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, PULLED_FILE), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {{ client?: Bucket, fetchImpl?: typeof fetch, log?: (line: string) => void, error?: (line: string) => void }} [deps]
 * @returns {Promise<0 | 1>}
 */
export async function run(argv, env = process.env, deps = {}) {
  const log = deps.log ?? ((line) => console.log(line));
  const error = deps.error ?? ((line) => console.error(line));
  let command;
  let dir;
  try {
    const { values, positionals } = parseArgs({ args: argv, options: { dir: { type: 'string' } }, allowPositionals: true });
    command = positionals[0];
    dir = values.dir;
  } catch (err) {
    error(`state-r2: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  if ((command !== 'pull' && command !== 'push') || !dir) {
    error('Usage: node infra/state-r2.mjs pull|push --dir <state dir>');
    return 1;
  }
  const value = (/** @type {string} */ name) => (env[name] ?? '').trim();
  const missingVars = ENV_REQUIRED.filter((name) => !value(name));
  if (missingVars.length > 0) {
    error(`state-r2: missing environment variable(s): ${missingVars.join(', ')} (GitHub secrets, see england/docs/handleiding.md)`);
    return 1;
  }
  const client =
    deps.client ??
    new R2Client({
      accountId: value('R2_ACCOUNT_ID'),
      bucket: value('R2_STATE_BUCKET'),
      accessKeyId: value('R2_ACCESS_KEY_ID'),
      secretAccessKey: value('R2_SECRET_ACCESS_KEY'),
      jurisdiction: value('R2_JURISDICTION') || undefined,
      fetchImpl: deps.fetchImpl,
    });
  try {
    if (command === 'pull') {
      const { pulled, missing } = await pull({ client, dir: resolve(dir), log });
      log(`state pull ok pulled ${pulled.length} missing ${missing.length}${missing.length ? ` (${missing.join(', ')})` : ''}`);
    } else {
      const { pushed, unchanged } = await push({ client, dir: resolve(dir), log });
      log(`state push ok pushed ${pushed.length} unchanged ${unchanged.length}`);
    }
    return 0;
  } catch (err) {
    error(`state-r2 ${command} failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (import.meta.main) {
  run(process.argv.slice(2)).then((code) => process.exit(code));
}
