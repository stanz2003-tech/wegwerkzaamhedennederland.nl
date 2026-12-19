/**
 * The filter field on /places/, /areas/ and /roads/ matches on the names the build writes into
 * the links and groups. 14 Dec 2026: the build wrote `data-place` / `data-area`, the filter read
 * the Dutch site's `data-woonplaats` / `data-gemeente`, so typing "Shropshire" on /places/ never
 * found the Shropshire group. These tests feed the filter the markup the build really writes.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderAreasList, renderPlacesList } from '../scripts/lib/fragments.mjs';
import { listFilter } from './helpers/src.mjs';

const { groupKey, linkKey, linkMatches } = listFilter;

const camel = (attr) => attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** An element-like object (`textContent`, `dataset`) for the first tag that matches `re` in `html`. */
function elementOf(html, re) {
  const m = html.match(re);
  assert.ok(m, `markup has ${re}`);
  const dataset = Object.fromEntries([...m[1].matchAll(/\bdata-([a-z-]+)="([^"]*)"/g)].map(([, k, v]) => [camel(k), v.replace(/&#39;/g, "'").replace(/&amp;/g, '&')]));
  return { textContent: m[2] ?? '', dataset };
}

const regions = [{ code: 'E12000005', slug: 'west-midlands', name: 'West Midlands' }];
const areas = [{ slug: 'shropshire', name: 'Shropshire', regionCode: 'E12000005' }];
const placesByArea = new Map([['shropshire', [{ slug: 'ludlow', name: 'Ludlow' }]]]);
const places = renderPlacesList({ regions, areas, placesByArea });

describe('list filter on the markup the build writes', () => {
  it('an area group is found by its name', () => {
    const group = elementOf(places, /<details class="place-group"([^>]*)>()/);
    assert.equal(groupKey(group), 'shropshire');
  });

  it('the "All roadworks in Shropshire" link is keyed on the area, not on its text', () => {
    const link = elementOf(places, /<a class="place-group__area"([^>]*)>([^<]*)</);
    assert.equal(linkKey(link), 'shropshire');
  });

  it('a town chip matches part of its name', () => {
    const chip = elementOf(places, /<a class="chip"([^>]*)>([^<]*)</);
    assert.ok(linkMatches(linkKey(chip), 'ludl', false));
  });

  it('an area chip on /areas/ is keyed on its name', () => {
    const chip = elementOf(renderAreasList({ regions, areas }), /<a class="chip chip--area"([^>]*)>([^<]*)</);
    assert.equal(linkKey(chip), 'shropshire');
  });
});

describe('every data attribute a page script reads is written somewhere', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const filesIn = (dir, ext) =>
    readdirSync(join(ROOT, dir), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(ext))
      .map((f) => readFileSync(join(ROOT, dir, f), 'utf8'));
  const writers = [...filesIn('scripts', '.mjs'), ...filesIn('templates', '.html'), ...filesIn('src', '.ts')].join('\n');
  const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

  it('src/pages reads no data attribute that nothing writes', () => {
    const reads = new Set(filesIn('src/pages', '.ts').flatMap((s) => [...s.matchAll(/\bdataset\.([a-zA-Z]+)\b(?!\s*=[^=])/g)].map((m) => m[1])));
    const unwritten = [...reads].filter((name) => !writers.includes(`data-${kebab(name)}=`) && !new RegExp(`dataset\\.${name}\\s*=[^=]`).test(writers));
    assert.deepEqual(unwritten, []);
  });
});
