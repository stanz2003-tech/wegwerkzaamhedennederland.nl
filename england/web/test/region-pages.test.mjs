/**
 * A page per English region (scripts/lib/region-pages.mjs): today's notices of the region, its
 * council areas and the roads with works there, and the way in from the breadcrumbs.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pageContext } from '../scripts/lib/pages.mjs';
import { regionTallies } from '../scripts/lib/region-pages.mjs';
import { TITLE_MAX } from '../scripts/lib/text.mjs';
import { indexRow, model, registries, render, snapshotModel, textOf } from './helpers/gen.mjs';
import { listSummary } from './helpers/src.mjs';

describe('the region pages', () => {
  const m = model();

  it('one page per region, nine in all, in the sitemap', () => {
    const regions = m.pages.filter((p) => p.type === 'region');
    assert.equal(regions.length, 9);
    assert.deepEqual(regions.map((p) => p.path).sort(), registries.regions.map((r) => `/region/${r.slug}/`).sort());
    assert.ok(regions.every((p) => p.sitemap));
  });

  it('lists every council area of the region, each linking to its page', () => {
    const html = render(m, '/region/south-east/');
    const kent = registries.areas.filter((a) => a.regionCode === registries.regions.find((r) => r.slug === 'south-east').code);
    for (const a of kent) assert.match(html, new RegExp(`<a class="chip chip--area" href="/area/${a.slug}/" data-area="[^"]+">`));
    assert.doesNotMatch(html, /href="\/area\/leeds\/"/, 'Leeds is in Yorkshire');
  });

  it('title and heading name the region with its article: "the South East", but "London"', () => {
    const se = pageContext(m.byPath.get('/region/south-east/'), m);
    assert.match(se.heading, /^Roadworks in the South East$/);
    assert.ok(se.title.length <= TITLE_MAX, se.title);
    assert.match(pageContext(m.byPath.get('/region/london/'), m).heading, /^Roadworks in London$/);
  });

  it('an area page has its region in the breadcrumbs', () => {
    assert.match(render(m, '/area/kent/'), /<li><a href="\/region\/south-east\/">South East<\/a><\/li>/);
    assert.match(render(m, '/roadworks/maidstone/'), /<li><a href="\/region\/south-east\/">South East<\/a><\/li>\s*<li><a href="\/area\/kent\/">Kent<\/a><\/li>/);
  });

  it('the body tells the list script which region it shows', () => {
    assert.match(render(m, '/region/london/'), /<body data-page="list" data-list="today" data-region="London" data-region-code="[A-Z0-9]+">/);
  });

  // 14 Dec 2026: the body said data-list="region", which pages/list.ts does not know, so every
  // region page replaced its notices with "This list isn't available." once the script ran.
  it("the list is one the script renders: today's list of the region", () => {
    const list = render(m, '/region/london/').match(/<body[^>]* data-list="([^"]*)"/)?.[1];
    assert.ok(listSummary.isDataList(list), `data-list="${list}"`);
    assert.equal(list, 'today');
  });
});

describe('with data', async () => {
  const m = await snapshotModel();

  it("today's notices of the region are in the HTML (fixture: Kent's notices on 9 Sep)", () => {
    const html = render(m, '/region/south-east/');
    assert.match(html, /<div id="list-items" class="list-items entity-list" data-snapshot>/);
    assert.match(textOf(html), /Tonbridge Road/);
    assert.doesNotMatch(textOf(html), /Roundhay Road/, 'Leeds is another region');
  });

  it('the roads with works in the region link to their pages', () => {
    assert.match(render(m, '/region/south-east/'), /<a class="badge badge--m" href="\/road\/m25\/">M25<\/a>/);
  });

  it('regionTallies counts index rows per area and the roads per region', () => {
    const { perArea, roadsPerRegion } = regionTallies([
      indexRow({ id: '1', area: 'Kent', region: 'South East', road: 'M25', roadType: 'M' }),
      indexRow({ id: '2', area: 'Kent', region: 'South East', road: 'a 20', roadType: 'A' }),
      'not a row',
    ]);
    assert.equal(perArea.get('kent'), 2);
    assert.deepEqual([...roadsPerRegion.get('South East')].sort(), ['A20', 'M25']);
  });
});
