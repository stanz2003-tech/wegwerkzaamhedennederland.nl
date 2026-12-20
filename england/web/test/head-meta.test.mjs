/**
 * The generated pages get their canonical URL from site.config.json through gen-pages.mjs, but
 * index.html is a hand-written Vite entry. On the Dutch sister site it was shipped with the
 * template placeholder `https://www.wegwerk.example/` in its canonical, og:url and WebSite JSON-LD
 * (2026-09): live, that told Google the homepage, the root of the whole internal link graph,
 * canonicalises to a domain that does not exist. Nothing in the build caught it, so it is asserted
 * here, together with the parts of the shared page head (templates/_head.html) every page needs.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
const head = readFileSync(resolve(WEB_ROOT, 'templates/_head.html'), 'utf8');
const config = JSON.parse(readFileSync(resolve(WEB_ROOT, 'site.config.json'), 'utf8'));
const origin = config.url.replace(/\/$/, '');

/** index.html is the app port's file; until it is ported (still the Dutch domain), its checks are todo. */
const INDEX_DUTCH = /wegwerkzaamhedennederland/.test(html) && 'index.html is not ported to England yet (app port)';

test('index.html carries no template placeholder domain', () => {
  assert.ok(!/\.example\b/.test(html), 'index.html still contains an .example placeholder URL');
});

test('canonical and og:url of the homepage point at the configured site URL', { todo: INDEX_DUTCH }, () => {
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  const ogUrl = html.match(/<meta property="og:url" content="([^"]+)"/)?.[1];
  assert.equal(canonical, `${origin}/`);
  assert.equal(ogUrl, `${origin}/`);
});

test('every absolute URL in index.html uses the configured origin', { todo: INDEX_DUTCH }, () => {
  // The footer line that links the sister sites for the other countries names their hosts on
  // purpose (web/test/sister-sites.test.mjs); every other link must use our own.
  const page = html.replace(/<p class="footer__sisters">[\s\S]*?<\/p>/, '');
  const urls = [...page.matchAll(/https?:\/\/[^"'\s<>]+/g)].map((m) => m[0]);
  const ownHost = new URL(origin).host;
  // Third-party origins (tiles, TfL) are fine; anything on our own names must match exactly. The
  // Dutch sister site's host is wrong here too: a copied link would send England's visitors there.
  const wrong = urls.filter((u) => {
    const host = new URL(u).host;
    return /roadworks|wegwerk/i.test(host) && host !== ownHost;
  });
  assert.deepEqual(wrong, [], `index.html links to a wrong host of our own: ${wrong.join(', ')}`);
});

// Google shows a grey globe next to search results until it can fetch a square raster favicon;
// /favicon.ico is also what its favicon crawler tries first. The Organization logo must exist too.
test('favicons, manifest and logo are linked and shipped', { todo: INDEX_DUTCH }, () => {
  for (const doc of [html, head]) {
    for (const href of ['/favicon.ico', '/favicon.svg', '/apple-touch-icon.png', '/site.webmanifest']) {
      assert.ok(doc.includes(`href="${href}"`), `missing <link> to ${href}`);
    }
  }
  const logo = html.match(/"logo":\s*"([^"]+)"/)?.[1];
  assert.equal(logo, `${origin}/logo.png`);
  const manifest = JSON.parse(readFileSync(resolve(WEB_ROOT, 'public/site.webmanifest'), 'utf8'));
  const files = ['favicon.ico', 'apple-touch-icon.png', 'logo.png', ...manifest.icons.map((i) => i.src.slice(1))];
  for (const f of files) assert.ok(readFileSync(resolve(WEB_ROOT, 'public', f)).length > 0, `public/${f} is empty`);
});

// Loading fonts from fonts.googleapis.com sends every visitor's IP address to Google, which a
// German court held to breach the GDPR (UK GDPR has the same rule). The fonts are self-hosted.
test('fonts are self-hosted: no Google Fonts requests from any page head', () => {
  for (const doc of [html, head]) assert.doesNotMatch(doc, /fonts\.(googleapis|gstatic)\.com/);
  const fontsCss = readFileSync(resolve(WEB_ROOT, 'src/styles/fonts.css'), 'utf8');
  const files = [...fontsCss.matchAll(/url\(\/fonts\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(files.length >= 6, 'fonts.css declares too few font files');
  for (const f of files) assert.ok(readFileSync(resolve(WEB_ROOT, 'public/fonts', f)).length > 1000, `public/fonts/${f} missing`);
  for (const doc of [html, head]) {
    const preload = doc.match(/<link rel="preload" href="\/fonts\/([^"]+)"/)?.[1];
    assert.ok(preload && files.includes(preload), 'the preloaded font must be one fonts.css uses');
  }
});

// Ported 9 Dec 2026: the Dutch head said nl_NL and named its ads switch after the Dutch site.
test('the page head is British English and names the ads switch after this site', () => {
  assert.match(head, /<meta property="og:locale" content="en_GB">/);
  assert.match(head, /\{\{#if adsOff\}\}<meta name="roadworks-ads" content="off">/);
  assert.doesNotMatch(head, /wegwerk|nl_NL/i);
  assert.match(head, /<meta property="og:image:alt" content="[^"]*Roadworks England[^"]*">/);
});
