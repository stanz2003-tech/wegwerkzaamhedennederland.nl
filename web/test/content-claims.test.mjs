/**
 * The explanation in web/content/ describes the site as it is. On 2 January 2027 two pages still said
 * that works you can drive past are orange on the map, while orange means shut in one direction, and
 * /vandaag/ sent its readers to a filter that the map does not have.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const folder = new URL('../content/', import.meta.url);
const sentences = readdirSync(folder)
  .filter((name) => name.endsWith('.md') && name !== 'wijzigingen.md')
  .flatMap((name) => readFileSync(new URL(name, folder), 'utf8').split(/(?<=[.!?])\s+/).map((text) => ({ name, text })));

test('orange is shut in one direction, as in the legend of the map', () => {
  const orange = sentences.filter(({ text }) => /\boranje\b/.test(text));
  assert.ok(orange.length > 0);
  for (const { name, text } of orange) assert.match(text, /dicht in één richting/, `${name}: ${text}`);
});

test('no page names a filter of 7 or 30 days: the map asks "Wanneer?"', () => {
  assert.deepEqual(sentences.filter(({ text }) => /tijdfilter/.test(text)).map(({ name, text }) => `${name}: ${text}`), []);
});
