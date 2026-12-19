/**
 * The module hooks that let Node load web/src/ (scripts/lib/ts-loader.mjs) must leave every other
 * module alone. 14 Dec 2026: vite.config.ts loads the dev-pages plugin, which loads text.mjs and so
 * the hooks; they turned postcss's `require('./at-rule')` into './at-rule.ts' and `vite build`
 * failed with "Cannot find module './at-rule.ts'".
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

import { importSrc } from '../scripts/lib/ts-loader.mjs';

describe('ts-loader', () => {
  it('loads a TypeScript module of web/src with its extensionless imports', async () => {
    const words = await importSrc('data/words.ts');
    assert.equal(typeof words.dayLabel, 'function');
  });

  it('leaves a CommonJS package that requires its own files without an extension alone (postcss)', () => {
    const require = createRequire(import.meta.url);
    const postcss = require('postcss');
    assert.equal(typeof postcss.parse, 'function');
    assert.equal(postcss.parse('a{color:red}').first.selector, 'a');
  });
});
