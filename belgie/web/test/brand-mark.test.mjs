// The logo (barrier board on two trestles, Dec 2026) lives in one generator,
// scripts/lib/brand-mark.mjs. These tests keep every copy in the repo identical to it, so a
// change to the drawing cannot leave an old favicon or header mark behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  assert.equal(read('public/brand/logo.svg'), markSvg('licht'));
  assert.equal(read('public/brand/logo-op-donker.svg'), markSvg('donker'));
  assert.equal(read('public/brand/icoon.svg'), iconSvg({ rounded: 0 }));
});

test('map page and text-page header carry the same inline mark', () => {
  const mark = headerMarkSvg();
  assert.ok(read('index.html').includes(mark), 'index.html header mark is out of date');
  assert.ok(read('templates/partials/header.html').includes(mark), 'header partial mark is out of date');
});

test('header shows the full name, the same words as the domain', () => {
  for (const file of ['index.html', 'templates/partials/header.html']) {
    const html = read(file);
    assert.match(html, /<span class="brand__word">Wegwerkzaamheden<\/span>/, file);
    assert.match(html, /<span class="brand__sub">België<\/span>/, file);
  }
});

test('the old striped-square mark is gone', () => {
  for (const file of ['index.html', 'templates/partials/header.html', 'scripts/og-image.html']) {
    assert.ok(!read(file).includes('brand-clip') && !read(file).includes('L6 -6 L12 -6'), file);
  }
});

test('clipPath ids differ per variant so two marks can share one page', () => {
  const ids = [markSvg('licht'), iconSvg(), faviconSvg(), headerMarkSvg()].map(
    (svg) => /clipPath id="([^"]+)"/.exec(svg)[1],
  );
  assert.equal(new Set(ids.slice(1)).size, 3);
  assert.notEqual(ids[0], ids[3]);
});

test('only the three brand colours are used: black, yellow and one red stripe', () => {
  const all = [markSvg('licht'), markSvg('donker'), iconSvg(), faviconSvg()].join('');
  const colours = new Set(all.match(/#[0-9a-f]{6}/gi).map((c) => c.toLowerCase()));
  assert.deepEqual([...colours].sort(), [BRAND_COLORS.geel, BRAND_COLORS.ink, BRAND_COLORS.rood].sort());
});
