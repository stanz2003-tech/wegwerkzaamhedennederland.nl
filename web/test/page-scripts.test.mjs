/**
 * The scripts of the pages need a browser, so what they hand on is read from their text. Until 2 January 2027 each of
 * these could go without a red test, while the page then said something else: "Dicht op de Haringvlietbrug" long after
 * the bridge had closed, an open cycle bridge that shut out cars, or the whole gemeente on the page of one street.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const page = (name) => readFileSync(new URL(`../src/pages/${name}.ts`, import.meta.url), 'utf8');

describe('what a page shows', () => {
  it('a road and a place have what goes on now from the live file', () => {
    assert.match(page('entity-page'), /const items = withLive\(file\.items, live && \(await within\(live, LIVE_WAIT_MS\)\), belongsTo\(file\)\);/);
    assert.match(page('entity-page'), /items: keep \? items\.filter\(keep\) : items/);
  });

  it('a list has those rows as well, with their details, and a province only its own', () => {
    assert.match(page('list'), /rows: rowsWithLive\(rows, live, isInProvince\), details: liveDetails\(live\)/);
    assert.match(page('list'), /rowsToItems\(index\.rows\)\.filter\(isInProvince\)/);
  });

  it('a bridge, a village and a street have their own part of the gemeente', () => {
    assert.match(page('bridge-road'), /loadEntitySource\('gemeente', gemeenteSlug, \{ keep: \(it\) => !it\.f\.properties\.road \}\)/);
    assert.match(page('place'), /kind === 'woonplaats' \? \{ keep: inPlace \} : \{\}/);
    assert.match(page('street'), /\{ keep: onStreet\(street, place\), lastingOnly: true \}/);
  });

  it('an open bridge shuts the road for who uses it', () => {
    assert.match(page('bridge'), /const veh = vehiclesOver\(entry\.over\);[\s\S]*\.\.\.\(veh \? \{ veh \} : \{\}\),/);
  });
});
