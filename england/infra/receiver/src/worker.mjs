/**
 * Street Manager receiver: a Cloudflare Worker that takes the permit messages Street Manager
 * publishes through Amazon SNS and keeps them for the pipeline (england/docs/spec.md §2).
 *
 *   POST /sns/<SNS_KEY>   Amazon SNS: subscription confirmation and notifications
 *   GET  /export?after=<cursor>&limit=<n>   the pipeline, with "Authorization: Bearer <EXPORT_TOKEN>"
 *   GET  /                health: answers 200
 *
 * Secrets (wrangler secret put): SNS_KEY, a random path segment so only Street Manager knows where
 * to post; EXPORT_TOKEN, shared with the pipeline. Without them the endpoints refuse everything.
 * Binding: DB (D1). Setup: england/docs/handleiding.md.
 */

import { compactPermit } from '../../../pipeline/src/street-manager.js';
import { note } from './journal.mjs';
import { CURSOR, dropOldTables, exportRecords, storeRecord } from './store.mjs';
import { parseEnvelope, SUBSCRIBE_URL, verifyEnvelope } from './sns.mjs';

/** SNS messages are at most 256 KB. */
const MAX_BODY = 300_000;
const MAX_LIMIT = 5000;
/** Public keys of SNS certificates, for as long as this Worker instance lives. */
const KEYS = new Map();
/** Refusal reasons of permit messages already in the journal, for as long as this instance lives. */
const NOTED = new Set();

/**
 * @typedef {object} Env
 * @property {import('./d1.js').D1} DB
 * @property {string=} SNS_KEY
 * @property {string=} EXPORT_TOKEN
 */
/**
 * @typedef {{ fetchImpl: typeof fetch, keys: Map<string, Promise<Uint8Array>>, nowMs: number, noted?: Set<string> }} Deps
 *   `noted`: refusal reasons of permit messages already in the journal (a fresh set if absent)
 */

export default {
  /** @param {Request} request @param {Env} env */
  fetch(request, env) {
    return handle(request, env, { fetchImpl: fetch, keys: KEYS, nowMs: Date.now(), noted: NOTED });
  },
};

/**
 * @param {Request} request @param {Env} env @param {Deps} deps
 * @returns {Promise<Response>}
 */
export async function handle(request, env, deps) {
  const { pathname } = new URL(request.url);
  if (pathname === '/') return text(200, 'Roadworks England: Street Manager receiver');
  if (pathname.startsWith('/sns/')) {
    if (!sameSecret(pathname.slice('/sns/'.length), env.SNS_KEY)) return text(404, 'Not found');
    if (request.method !== 'POST') return text(405, 'POST only');
    return receive(request, env, deps);
  }
  if (pathname === '/export') {
    if (request.method !== 'GET') return text(405, 'GET only');
    return exportFor(request, env, deps);
  }
  return text(404, 'Not found');
}

/** @param {Request} request @param {Env} env @param {Deps} deps */
async function receive(request, env, deps) {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return text(413, 'Too large');
  const body = await readCapped(request, MAX_BODY);
  if (body === null) return text(413, 'Too large');
  const envelope = parseEnvelope(body);
  if (!envelope) return text(400, 'Not an SNS message');
  const verified = await verifyEnvelope(envelope, deps);
  if (!verified.ok) {
    log('refused', { reason: verified.reason, topic: envelope.TopicArn.slice(0, 120) });
    const noted = deps.noted ?? new Set();
    // A wrong topic would refuse every message: the first one per reason is enough to see why.
    if (envelope.Type !== 'Notification' || !noted.has(verified.reason)) {
      noted.add(verified.reason);
      await journal(env, deps, envelope, `refused: ${verified.reason}`);
    }
    return text(403, 'Refused');
  }
  if (envelope.Type === 'SubscriptionConfirmation') {
    const { response, outcome } = await confirm(envelope.SubscribeURL ?? '', deps);
    await journal(env, deps, envelope, outcome);
    return response;
  }
  if (envelope.Type === 'UnsubscribeConfirmation') {
    log('unsubscribed', {});
    await journal(env, deps, envelope, 'unsubscribed');
    return text(200, 'OK');
  }
  const record = compactPermit(parseJson(envelope.Message));
  // Not a permit message: acknowledged, or SNS would send it again and again.
  if (!record) return text(200, 'Ignored');
  try {
    await storeRecord(env.DB, record, deps.nowMs);
  } catch (err) {
    log('store failed', { error: err instanceof Error ? err.message : String(err) });
    return text(500, 'Not stored');
  }
  return text(200, 'Stored');
}

/**
 * @param {string} subscribeUrl @param {Deps} deps
 * @returns {Promise<{ response: Response, outcome: string }>}
 */
async function confirm(subscribeUrl, deps) {
  if (!SUBSCRIBE_URL.test(subscribeUrl)) return { response: text(400, 'Not an SNS confirmation address'), outcome: 'not an SNS confirmation address' };
  let status;
  try {
    status = (await deps.fetchImpl(subscribeUrl)).status;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    log('subscription not confirmed', { error: reason });
    return { response: text(502, 'Confirmation failed'), outcome: `confirmation failed: ${reason}` };
  }
  log('subscription confirmed', { status });
  return status >= 200 && status < 300
    ? { response: text(200, 'Confirmed'), outcome: 'confirmed' }
    : { response: text(502, 'Confirmation failed'), outcome: `confirmation failed: ${status}` };
}

/**
 * Writes the message down in the journal; a failing journal only logs, the answer to SNS stands.
 * @param {Env} env @param {Deps} deps @param {import('./sns.mjs').Envelope} envelope @param {string} outcome
 */
async function journal(env, deps, envelope, outcome) {
  try {
    await note(env.DB, { type: envelope.Type, topic: envelope.TopicArn, outcome, subscribeUrl: envelope.SubscribeURL }, deps.nowMs);
  } catch (err) {
    log('journal failed', { error: err instanceof Error ? err.message : String(err) });
  }
}

/** @param {Request} request @param {Env} env @param {Deps} deps */
async function exportFor(request, env, deps) {
  const header = request.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ') || !sameSecret(header.slice('Bearer '.length), env.EXPORT_TOKEN)) return text(401, 'Unauthorised');
  const params = new URL(request.url).searchParams;
  const after = params.get('after') ?? undefined;
  if (after !== undefined && !CURSOR.test(after)) return text(400, 'Bad cursor');
  const limit = params.has('limit') ? Number(params.get('limit')) : MAX_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return text(400, `limit is 1 to ${MAX_LIMIT}`);

  const page = await exportRecords(env.DB, { after, limit, nowMs: deps.nowMs });
  try {
    await dropOldTables(env.DB, deps.nowMs);
  } catch (err) {
    // Old days stay a while longer; the export itself went well.
    log('cleanup failed', { error: err instanceof Error ? err.message : String(err) });
  }
  return new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

/**
 * Compares in constant time, so the answer time says nothing about how much of a guess was right.
 * An empty or missing secret never matches.
 * @param {string} given @param {string | undefined} expected
 */
function sameSecret(given, expected) {
  if (!expected) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

/**
 * The body as text, or null as soon as it passes `max` bytes: a body without a length header is
 * not read into memory whole.
 * @param {Request} request @param {number} max
 * @returns {Promise<string | null>}
 */
async function readCapped(request, max) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** @param {string} value @returns {unknown} */
function parseJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    // compactPermit turns this into "not a permit message".
    return undefined;
  }
}

/** @param {number} status @param {string} body */
function text(status, body) {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

/** One JSON line in Workers Logs. @param {string} event @param {Record<string, unknown>} fields */
function log(event, fields) {
  console.error(JSON.stringify({ receiver: 'roadworks-england', event, ...fields }));
}
