/**
 * Client of the Street Manager receiver (`england/infra/receiver`): the Worker that takes the
 * messages Street Manager pushes and keeps them for 7 days in compact form (`compactPermit`).
 *
 *   GET <receiver>/export?after=<cursor>&limit=<n>     Authorization: Bearer <token>
 *   → { records: PermitRecord[], next: string | null, more: boolean }
 *
 * The cursor only ever moves forward. Applying a record twice changes nothing (the state keeps
 * the highest `event_reference` per permit), so a cursor that lags behind the state is harmless;
 * one that runs ahead of it would lose messages. That is why a failed page fails the whole call.
 */

/** @typedef {import('./street-manager.js').PermitRecord} PermitRecord */

const DEFAULT_PAGE_SIZE = 5000;
/** 100 pages of 5,000: twice the busiest week, so a receiver that was down a few days catches up. */
const DEFAULT_MAX_PAGES = 100;
const CURSOR = /^[A-Za-z0-9:_.-]{1,64}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,49}$/;
/** The fields of a PermitRecord besides `ref` and `er`: each a string or null. */
const TEXT_FIELDS = ['et', 'ev', 'ws', 'ps', 'tm', 'ctm', 'ha', 'hac', 'po', 'sn', 'an', 'tn', 'usrn', 'geo', 'wc', 'at', 's', 'e', 'st', 'en', 'as', 'ae', 'ttro', 'ts', 'wlt', 'cf', 'rc'];
/** The receiver caps every field; a longer one did not come from it. */
const MAX_FIELD = 100_000;

/**
 * @param {unknown} value
 * @returns {value is PermitRecord}
 */
export function isPermitRecord(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = /** @type {Record<string, unknown>} */ (value);
  if (typeof record.ref !== 'string' || !REF.test(record.ref)) return false;
  if (typeof record.er !== 'number' || !Number.isFinite(record.er)) return false;
  return TEXT_FIELDS.every((field) => record[field] === null || (typeof record[field] === 'string' && record[field].length <= MAX_FIELD));
}

/**
 * Every record after `after`, page by page.
 * @param {{ url: string, token: string, after?: string, fetchImpl?: typeof fetch, pageSize?: number, maxPages?: number }} options
 * @returns {Promise<{ records: PermitRecord[], cursor: string | undefined, pages: number, bad: number, complete: boolean, gap: boolean }>}
 *   `complete` is false when more is waiting than one run reads; the next run goes on from `cursor`.
 *   `gap`: the receiver had already dropped the day of the cursor (no run for over a week), so
 *   messages were missed until the monthly archive is replayed.
 */
export async function fetchPermitRecords({ url, token, after, fetchImpl = fetch, pageSize = DEFAULT_PAGE_SIZE, maxPages = DEFAULT_MAX_PAGES }) {
  if (!/^https:\/\//.test(url)) throw new Error('receiver: the address must start with https://');
  if (!token) throw new Error('receiver: no token');
  const base = url.replace(/\/+$/, '');
  /** @type {PermitRecord[]} */
  const records = [];
  let cursor = after;
  let bad = 0;
  let gap = false;
  for (let page = 1; page <= maxPages; page++) {
    const query = new URLSearchParams({ ...(cursor ? { after: cursor } : {}), limit: String(pageSize) });
    const response = await fetchImpl(`${base}/export?${query}`, { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`receiver answered ${response.status}`);
    const body = await readJson(response);
    if (!Array.isArray(body.records)) throw new Error('receiver: no records in the answer');
    if (body.next !== null && body.next !== undefined && (typeof body.next !== 'string' || !CURSOR.test(body.next))) throw new Error('receiver: bad cursor in the answer');
    for (const record of body.records) {
      if (isPermitRecord(record)) records.push(pick(record));
      else bad++;
    }
    if (typeof body.next === 'string') cursor = body.next;
    if (body.gap === true) gap = true;
    if (body.more !== true) return { records, cursor, pages: page, bad, complete: true, gap };
  }
  return { records, cursor, pages: maxPages, bad, complete: false, gap };
}

/** @param {Response} response @returns {Promise<Record<string, unknown>>} */
async function readJson(response) {
  /** @type {unknown} */
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error('receiver: the answer is not JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('receiver: the answer is not an object');
  return /** @type {Record<string, unknown>} */ (body);
}

/** Only the known fields, in a fixed order. @param {PermitRecord} record @returns {PermitRecord} */
function pick(record) {
  const source = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (record));
  return /** @type {PermitRecord} */ (/** @type {unknown} */ (Object.fromEntries([['ref', record.ref], ['er', record.er], ...TEXT_FIELDS.map((field) => [field, source[field] ?? null])])));
}
