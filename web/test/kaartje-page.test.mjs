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

describe('kaartje footer time', () => {
  it('is when the data was last checked, not when this gemeente last changed', () => {
    // 22 Dec 2026, 11:30: 's-Hertogenbosch read "bijgewerkt 00:27", of 20 Dec. Its data was right:
    // a gemeente file is only uploaded again when something in it changes (infra/upload-r2.mjs).
    const main = read('src/kaartje/main.ts');
    assert.match(main, /updatedLabel\(meta\?\.generated/);
    assert.doesNotMatch(main, /file\.generated/);
  });

  it('never makes the map wait for it (review, 22 Dec 2026: a stalled meta.json blocked 20 s)', () => {
    const main = read('src/kaartje/main.ts');
    const first = main.slice(main.indexOf('async function main()'), main.indexOf('setInterval('));
    assert.match(first, /await loadFile\(slug\)/);
    assert.doesNotMatch(first, /await (Promise\.all|loadCheckedAt)/);
  });
});

describe('kaartje footer in a narrow frame', () => {
  it('wraps to a next line instead of cutting the text off', () => {
    // 22 Dec 2026: at phone width the bar read "2 meldingen nu · b…", so the update time was gone.
    const css = read('src/styles/kaartje.css');
    const foot = css.slice(css.indexOf('.kj__foot {'));
    assert.match(foot.slice(0, foot.indexOf('}')), /flex-wrap: wrap/);
    assert.doesNotMatch(foot, /nowrap|ellipsis|overflow: hidden/);
  });
});
