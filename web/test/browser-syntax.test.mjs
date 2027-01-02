/**
 * Code for the browser that an older phone cannot even read. Safari before 16.4 (iPhones that stay on
 * iOS 15) does not know a lookbehind in a regular expression: one of them, anywhere in a script, and
 * nothing of that script runs. On 24 December 2026 there was one in the code of the bridge pages; it
 * was found before it went live.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const files = readdirSync(SRC, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));

test('no lookbehind in web/src', () => {
  assert.ok(files.length > 100, 'the sources are found');
  const found = files.filter((f) => /\(\?<[=!]/.test(readFileSync(`${SRC}${f}`, 'utf8')));
  assert.deepEqual(found, []);
});
