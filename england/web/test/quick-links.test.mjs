/**
 * The row of links right under the answer (scripts/lib/quick-links.mjs). On the Dutch sister site
 * (23 Nov 2026) the first link to another page stood 5 to 9 phone screens down; this row puts the
 * likely next pages where the reader is.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_QUICK_LINKS, MAX_QUICK_ROADS, placeQuickLinks, roadQuickLinks } from '../scripts/lib/quick-links.mjs';
import { render, snapshotModel } from './helpers/gen.mjs';

const road = (name) => ({ road: name, href: `/road/${name.toLowerCase()}/`, badgeClass: name[0].toLowerCase() });
const area = (name) => ({ name, href: `/area/${name.toLowerCase()}/` });

describe('placeQuickLinks: the roads around a place first, then where it lies', () => {
  it('a place: its roads and its own area', () => {
    const links = placeQuickLinks({ roads: [road('M20'), road('A20')], places: [area('Kent')], moreHref: '#related-title' });
    assert.deepEqual(links.map((l) => l.name), ['M20', 'A20', 'Kent', 'More nearby']);
    assert.deepEqual(links[0], { name: 'M20', href: '/road/m20/', cls: 'badge badge--m' });
    assert.deepEqual(links[2], { name: 'Kent', href: '/area/kent/', cls: 'chip chip--area' });
  });

  it('never more roads than fit one line on a phone, never more links than two lines', () => {
    const roads = ['M2', 'M20', 'M25', 'A2', 'A20', 'A28'].map(road);
    const places = ['Medway', 'Bexley', 'Bromley', 'Thurrock'].map(area);
    const links = placeQuickLinks({ roads, places, moreHref: '#related-title' });
    assert.equal(links.filter((l) => l.cls.startsWith('badge')).length, MAX_QUICK_ROADS);
    assert.equal(links.length, MAX_QUICK_LINKS);
    assert.equal(links.at(-1).name, 'More nearby', 'the way to everything else is always the last one');
    assert.equal(links.at(-1).href, '#related-title');
  });

  it('nothing to link to: no row at all (not a lone "More nearby")', () => {
    assert.deepEqual(placeQuickLinks({ roads: [], places: [], moreHref: '#related-title' }), []);
  });

  it('everything fits: no "More" link that would only repeat the row', () => {
    assert.deepEqual(placeQuickLinks({ roads: [road('A30')], places: [], moreHref: '' }).map((l) => l.name), ['A30']);
  });
});

describe('roadQuickLinks: the areas along the road', () => {
  it('four areas in the order given, then the jump to all of them', () => {
    const links = roadQuickLinks({ areas: ['Surrey', 'Kent', 'Hertfordshire', 'Essex', 'Thurrock'].map(area), moreHref: '#along-title' });
    assert.deepEqual(links.map((l) => l.name), ['Surrey', 'Kent', 'Hertfordshire', 'Essex', 'All areas along the road']);
    assert.equal(links[0].cls, 'chip chip--area');
    assert.equal(links.at(-1).href, '#along-title');
  });

  it('a road with works in no area we know gets no row', () => {
    assert.deepEqual(roadQuickLinks({ areas: [], moreHref: '#along-title' }), []);
  });
});

describe('the row in the generated pages (fixture data)', async () => {
  const m = await snapshotModel();
  const rowOf = (doc) => /<nav class="quick-links"[\s\S]*?<\/nav>/.exec(doc)?.[0] ?? '';

  for (const [kind, path] of [['place', '/roadworks/maidstone/'], ['area', '/area/kent/'], ['road', '/road/m25/']]) {
    it(`${kind}: the row stands between the answer and the map with the list`, () => {
      const doc = render(m, path);
      const at = doc.indexOf('<nav class="quick-links"');
      assert.ok(at > 0, 'the page has a row');
      assert.ok(doc.indexOf('id="entity-forecast"') < at, 'under the answer');
      assert.ok(at < doc.indexOf('class="entity-live"'), 'above the map and the list');
    });

    it(`${kind}: a labelled navigation of at most ${MAX_QUICK_LINKS} links, each to a page that exists`, () => {
      const doc = render(m, path);
      const row = rowOf(doc);
      assert.match(row, /^<nav class="quick-links" aria-labelledby="quick-links-title">\s*<p class="quick-links__label" id="quick-links-title">[^<]+<\/p>/);
      const hrefs = [...row.matchAll(/href="([^"]+)"/g)].map((x) => x[1]);
      assert.ok(hrefs.length >= 1 && hrefs.length <= MAX_QUICK_LINKS);
      for (const href of hrefs.filter((h) => !h.startsWith('#'))) assert.ok(m.byPath.get(href), `${href} exists`);
      for (const href of hrefs.filter((h) => h.startsWith('#'))) assert.ok(doc.includes(`id="${href.slice(1)}"`), `${href} is on the page`);
    });
  }

  it('on every road, area and place page: no link to itself or to a missing page, no tooltip', () => {
    let rows = 0;
    for (const path of m.byPath.keys()) {
      if (!/^\/(road|area|roadworks)\//.test(path)) continue;
      const row = rowOf(render(m, path));
      if (row === '') continue;
      rows += 1;
      const hrefs = [...row.matchAll(/href="([^"]+)"/g)].map((x) => x[1]);
      assert.ok(hrefs.length <= MAX_QUICK_LINKS, path);
      assert.ok(!hrefs.includes(path), `${path} links to itself`);
      for (const href of hrefs.filter((h) => !h.startsWith('#'))) assert.ok(m.byPath.get(href), `${path} → ${href} does not exist`);
      assert.doesNotMatch(row, / title=/, `${path}: the link text is the name`);
    }
    assert.ok(rows > 100, 'most pages have a row');
  });
});
