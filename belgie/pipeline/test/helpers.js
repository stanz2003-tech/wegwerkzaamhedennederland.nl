import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEST_DIR = dirname(fileURLToPath(import.meta.url));
export const FIXTURES = join(TEST_DIR, 'fixtures');
export const GIPOD_FIXTURE = join(FIXTURES, 'gipod.json');
/** The moment the fixture rows were fetched, ten minutes on. */
export const NOW = '2026-12-07T20:30:00Z';
export const NOW_MS = Date.parse(NOW);

/** @param {string} name */
export function readFixture(name) {
  return JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
}

/** The real GIPOD rows: `{ hinder, omleiding, inname }`. */
export function gipodBundle() {
  return readFixture('gipod.json');
}

/** A logger that keeps what it was told. */
export function memoryLog() {
  /** @type {{ level: string, message: string, fields?: object }[]} */
  const lines = [];
  const at = (/** @type {string} */ level) => (/** @type {string} */ message, /** @type {object=} */ fields) => {
    lines.push({ level, message, fields });
  };
  return { lines, debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}

/**
 * A fetch that answers from a table of `[urlPart, body]`; the first part found in the URL wins.
 * Bodies are JSON values, or functions of the URL returning one. Unknown URLs answer 404.
 * @param {[string, unknown][]} routes
 */
export function routedFetch(routes) {
  /** @type {string[]} */
  const calls = [];
  /** @type {typeof fetch} */
  const fetchImpl = async (input) => {
    const url = String(input);
    calls.push(url);
    const route = routes.find(([part]) => url.includes(part));
    if (!route) return new Response('not found', { status: 404 });
    const body = typeof route[1] === 'function' ? route[1](url) : route[1];
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetchImpl, calls };
}
