/**
 * JSON over HTTP for the Flemish open-data services: a timeout, a few retries with backoff, and a
 * User-Agent that says which program is calling without saying who runs it.
 */

export const USER_AGENT = 'wegwerk-be-pipeline';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_RETRIES = 2;
const BACKOFF_MS = [1000, 3000];
const HTTP_TOO_MANY = 429;

/**
 * @typedef {object} FetchJsonOptions
 * @property {typeof fetch=} fetchImpl
 * @property {number=} timeoutMs
 * @property {number=} retries
 * @property {(ms: number) => Promise<void>=} sleep
 * @property {{ warn(m: string, f?: object): void }=} log
 */

/** @param {number} ms */
function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** @param {unknown} err */
export function errorMessage(err) {
  if (!(err instanceof Error)) return String(err);
  return err.cause instanceof Error ? `${err.message}: ${err.cause.message}` : err.message;
}

/**
 * GET a URL and parse the body as JSON. A 4xx answer (other than 429) is final; anything else is
 * retried. Throws an Error that names the last failure.
 * @param {string} url
 * @param {FetchJsonOptions} [options]
 * @returns {Promise<unknown>}
 */
export async function fetchJson(url, options = {}) {
  const { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES, sleep = defaultSleep, log } = options;
  let lastError = 'unknown error';
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`timeout after ${timeoutMs} ms`)), timeoutMs);
    try {
      const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: controller.signal });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        if (res.status >= 400 && res.status < 500 && res.status !== HTTP_TOO_MANY) break;
      } else {
        return await res.json();
      }
    } catch (err) {
      lastError = errorMessage(err);
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) log?.warn('request failed, retrying', { url: url.split('?')[0], attempt, error: lastError });
  }
  throw new Error(`${lastError} for ${url.split('?')[0]}`);
}

/**
 * Run `worker` over `items` with at most `concurrency` running at once; results keep the order
 * of the items.
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<R>} worker
 * @returns {Promise<R[]>}
 */
export async function mapLimit(items, concurrency, worker) {
  /** @type {R[]} */
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, run));
  return results;
}
