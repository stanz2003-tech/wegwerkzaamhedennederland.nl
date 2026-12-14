// The logo (barrier board on two trestles; Dutch sister site Nov 2026, England Dec 2026) lives in
// one generator, scripts/lib/brand-mark.mjs. These tests keep every copy in the repo identical to
// it, so a change to the drawing cannot leave an old favicon or header mark behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BRAND_COLORS,
  faviconSvg,
  headerMarkSvg,
  iconSvg,
  markSvg,
} from '../scripts/lib/brand-mark.mjs';

const web = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const read = (p) => readFileSync(web(p), 'utf8');

test('public/favicon.svg is the generated favicon', () => {
  assert.equal(read('public/favicon.svg'), faviconSvg());
});

test('logo files in public/brand match the generator', () => {
  assert.equal(read('public/brand/logo.svg'), markSvg('light'));
  assert.equal(read('public/brand/logo-on-dark.svg'), markSvg('dark'));
  assert.equal(read('public/brand/icon.svg'), iconSvg({ rounded: 0 }));
});

test('map page and text-page header carry the same inline mark', () => {
  const mark = headerMarkSvg();
  assert.ok(read('index.html').includes(mark), 'index.html header mark is out of date');
  assert.ok(read('templates/partials/header.html').includes(mark), 'header partial mark is out of date');
});

test('header shows the full name, the same words as the domain', () => {
  const html = read('templates/partials/header.html');
  assert.match(html, /<span class="brand__word">Roadworks<\/span>/);
  assert.match(html, /<span class="brand__sub">England<\/span>/);
});

/** index.html is the app port's file; until it is ported its header is checked as todo. */
const INDEX_DUTCH = read('index.html').includes('brand__word">Wegwerkzaamheden') && 'index.html is not ported to England yet (app port)';

test('the map page header shows the same name', { todo: INDEX_DUTCH }, () => {
  const html = read('index.html');
  assert.match(html, /<span class="brand__word">Roadworks<\/span>/);
  assert.match(html, /<span class="brand__sub">England<\/span>/);
});

// Ported 9 Dec 2026: the Dutch brand files had Dutch names (logo-op-donker, icoon, profielfoto,
// facebook-omslag). The England files are named in English and the old names must not come back.
test('brand files carry English names', () => {
  for (const f of ['brand/logo-on-dark.png', 'brand/profile-picture.png', 'brand/facebook-cover.png', 'brand/linkedin-banner.png', 'og-image.png']) {
    assert.ok(existsSync(web(`public/${f}`)), `public/${f} is missing`);
  }
  for (const f of ['logo-op-donker.svg', 'logo-op-donker.png', 'icoon.svg', 'profielfoto.png', 'facebook-omslag.png']) {
    assert.ok(!existsSync(web(`public/brand/${f}`)), `public/brand/${f} is an old Dutch name`);
  }
});

test('the old striped-square mark is gone', () => {
  for (const file of ['index.html', 'templates/partials/header.html', 'scripts/og-image.html']) {
    assert.ok(!read(file).includes('brand-clip') && !read(file).includes('L6 -6 L12 -6'), file);
  }
});

test('clipPath ids differ per variant so two marks can share one page', () => {
  const ids = [markSvg('light'), iconSvg(), faviconSvg(), headerMarkSvg()].map(
    (svg) => /clipPath id="([^"]+)"/.exec(svg)[1],
  );
  assert.equal(new Set(ids.slice(1)).size, 3);
  assert.notEqual(ids[0], ids[3]);
});

test('only the two brand colours are used', () => {
  const all = [markSvg('light'), markSvg('dark'), iconSvg(), faviconSvg()].join('');
  const colours = new Set(all.match(/#[0-9a-f]{6}/gi).map((c) => c.toLowerCase()));
  assert.deepEqual([...colours].sort(), [BRAND_COLORS.yellow, BRAND_COLORS.ink].sort());
});
