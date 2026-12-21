/**
 * The embeddable map page (/kaartje/, 21 Dec 2026) sits inside a gemeente's own site: it must
 * never carry ads or a consent dialog, never be indexed, and be built as its own entry.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('kaartje page', () => {
  it('is kept out of search results by meta tag and header', () => {
    assert.match(read('kaartje/index.html'), /<meta name="robots" content="noindex, nofollow">/);
    assert.match(read('public/_headers'), /\n\/kaartje\/\*\n\s+X-Robots-Tag: noindex/);
  });

  it('loads no ads, no consent dialog and no site chrome', () => {
    const imports = [...read('src/kaartje/main.ts').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    for (const banned of ['../ui/ads', '../ui/consent', '../ui/cmp', '../ui/page-boot', '../ui/topbar']) {
      assert.ok(!imports.includes(banned), banned);
    }
    assert.doesNotMatch(read('kaartje/index.html'), /adsbygoogle|googlesyndication|fundingchoices/);
  });

  it('opens every link in a new tab, away from the host page', () => {
    const html = read('kaartje/index.html');
    for (const a of html.match(/<a [^>]*>/g) ?? []) assert.match(a, /target="_blank" rel="noopener"/);
    assert.match(read('src/kaartje/main.ts'), /a\.target = '_blank';\s+a\.rel = 'noopener';/);
  });

  it('is a build entry of its own', () => {
    assert.match(read('vite.config.ts'), /kaartje: resolve\(root, 'kaartje\/index\.html'\)/);
  });
});

describe('kaartje in the dev server', () => {
  it('is left to Vite instead of rendered as a missing page', async () => {
    const { matchRoute } = await import('../scripts/dev-pages-plugin.mjs');
    assert.equal(matchRoute('/kaartje/'), null);
  });
});
