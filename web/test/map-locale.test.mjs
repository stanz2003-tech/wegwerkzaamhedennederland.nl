/**
 * What the map library says itself. Until January 2027 the small map of every road and place page
 * answered the wheel of a mouse with "Use Ctrl + scroll to zoom the map".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { mapLocale } from './helpers/src.mjs';

const library = dirname(createRequire(import.meta.url).resolve('maplibre-gl/package.json'));
const english = Object.fromEntries(
  [...readFileSync(join(library, 'src/ui/default_locale.ts'), 'utf8').matchAll(/'([\w.]+)': '([^']*)'/g)].map((m) => [m[1], m[2]]),
);

test('every text has a name that the library knows, and is not the English one', () => {
  assert.ok(Object.keys(english).length > 10);
  for (const [name, dutch] of Object.entries(mapLocale.MAP_LOCALE)) {
    assert.ok(name in english, name);
    assert.notEqual(dutch, english[name], name);
  }
});

test('the hints on the small map and the buttons are all there', () => {
  for (const name of Object.keys(english).filter((n) => /^(CooperativeGesturesHandler|NavigationControl\.Zoom|AttributionControl\.Toggle|Marker|Map)/.test(n))) {
    assert.ok(mapLocale.MAP_LOCALE[name], name);
  }
});

test('both maps use them', () => {
  for (const file of ['map.ts', 'entity-map.ts']) {
    assert.match(readFileSync(new URL(`../src/map/${file}`, import.meta.url), 'utf8'), /locale: MAP_LOCALE/, file);
  }
});
