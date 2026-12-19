/**
 * A page per street closed to traffic for two weeks or longer (scripts/lib/street-pages.mjs):
 * which streets get one, and what it says. Which notice belongs to which street is src/data/street.ts.
 * Fixture: Kirkstall Road, Leeds, closed from 3 September 2026 with no end date.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PAGE_TYPES, pageContext } from '../scripts/lib/pages.mjs';
import { MAX_STREET_LINKS, collectStreets, detourHtml } from '../scripts/lib/street-pages.mjs';
import { DESCRIPTION_MAX, TITLE_MAX, streetDescription, streetTitle } from '../scripts/lib/text.mjs';
import { FIXTURE_NOW, fixtureSnapshot, registries, render, snapshotModel, textOf } from './helpers/gen.mjs';

const PATH = '/street/leeds/kirkstall-road/';

describe('which streets get a page (collectStreets)', async () => {
  const { mods, files, streets } = await fixtureSnapshot();
  const now = FIXTURE_NOW.getTime();

  it('one page per street and place with a closure that earns it', () => {
    assert.deepEqual(streets.map((s) => s.path), [PATH]);
  });

  it('carries what the page needs: names, area, region and a point for the map', () => {
    const s = streets[0];
    assert.equal(s.street, 'Kirkstall Road');
    assert.equal(s.place, 'Leeds');
    assert.equal(s.placeSlug, 'leeds');
    assert.equal(s.areaName, 'Leeds');
    assert.equal(s.areaSlug, 'leeds');
    assert.equal(s.region, 'Yorkshire and The Humber');
    assert.ok(Number.isFinite(s.lon) && Number.isFinite(s.lat));
  });

  it('without area files, or with a file that failed to load, there are no street pages', () => {
    assert.deepEqual(collectStreets({ mods, files: null, registries, now }), []);
    const failed = { ...files, gemeente: new Map([['leeds', undefined]]) };
    assert.deepEqual(collectStreets({ mods, files: failed, registries, now }), []);
  });

  it('a place the registry does not know gives no page', () => {
    const raw = files.gemeente.get('leeds');
    const moved = raw.map((it) => ({ ...it, f: { ...it.f, properties: { ...it.f.properties, woonplaats: 'Nowhere Green' } } }));
    assert.deepEqual(collectStreets({ mods, files: { ...files, gemeente: new Map([['leeds', moved]]) }, registries, now }), []);
  });

  it('the links on an area page stop at MAX_STREET_LINKS', () => {
    assert.ok(MAX_STREET_LINKS >= 50);
  });
});

describe('the street page', async () => {
  const m = await snapshotModel();
  const page = m.byPath.get(PATH);
  const html = render(m, PATH);
  const text = textOf(html);

  it('is a page type of its own, in the sitemap and indexed', () => {
    assert.ok(PAGE_TYPES.includes('street'));
    assert.equal(page.type, 'street');
    assert.equal(page.sitemap, true);
    assert.equal(m.counts.streets, 1);
    assert.match(html, /<meta name="robots" content="index, follow/);
  });

  it('the title says what people type, within 60 characters', () => {
    const ctx = pageContext(page, m);
    assert.match(ctx.title, /^Kirkstall Road, Leeds: (closed|road closed)/);
    assert.ok(ctx.title.length <= TITLE_MAX, ctx.title);
    const long = streetTitle({ street: 'Upper Richmond Road West Service Road', place: 'Richmond upon Thames', until: 'Fri 18 Dec' });
    assert.ok(long.length <= TITLE_MAX, long);
    assert.match(long, /^Upper Richmond Road West Service Road/);
  });

  it('the description is whole, also for a long street name (160 cut off in the run of 1 Dec 2026)', () => {
    const street = 'Road from Theescombe Hill to Beaudesert Park School';
    const d = streetDescription({ street, place: 'Amberley', snap: { todayAnswer: `Yes. ${street} closed (all day).` } });
    assert.ok(d.length <= DESCRIPTION_MAX && !d.endsWith('…'), d);
    assert.match(d, /^Yes\. Road from Theescombe Hill to Beaudesert Park School closed \(all day\)\. /);
    assert.ok(!pageContext(page, m).description.endsWith('…'));
  });

  it('heading, answer, list and question block are in the HTML as served', () => {
    assert.match(html, /<h1>Is Kirkstall Road in Leeds closed\?<\/h1>/);
    assert.match(html, /<div class="forecast__answer forecast-snapshot">/);
    assert.match(text, /As of Wed 9 Sep 13:00/);
    assert.match(html, /<section class="road-questions" id="road-questions" aria-labelledby="rq-title">/);
    assert.match(html, /<body data-page="street" data-street="Kirkstall Road" data-street-named="Kirkstall Road" data-place-name="Leeds" data-area-slug="leeds"/);
  });

  it('the facts of the closure come from its notice', () => {
    assert.match(text, /When .*from .*Sep/);
    assert.match(text, /Reported by /);
  });

  it('links back to its area; a place that redirects to its area gets no link of its own', () => {
    assert.match(html, /<a href="\/area\/leeds\/">/);
    assert.doesNotMatch(html, /href="\/roadworks\/leeds\/"/, '/roadworks/leeds/ redirects to the area page');
    assert.match(html, /href="\/region\/yorkshire-and-the-humber\/"/, 'the breadcrumbs start at the region');
  });

  it('the area page lists the street', () => {
    assert.match(render(m, '/area/leeds/'), new RegExp(`<a class="chip" href="${PATH}">Kirkstall Road</a>`));
  });
});

describe('the diversion line', () => {
  it('keeps only lines that say where traffic goes, without phone numbers or email addresses', () => {
    assert.equal(detourHtml(undefined), '');
    assert.equal(detourHtml('Follow the signs'), '');
    assert.equal(detourHtml('Traffic diverted via Burley Road and Cardigan Road.'), 'Traffic diverted via Burley Road and Cardigan Road.');
    assert.equal(detourHtml('Diversion via Burley Road. Questions? Call 0113 222 4444'), '');
    assert.equal(detourHtml('Diversion via Burley Road, info: works@contractor.example'), '');
    assert.equal(detourHtml('Diversion via <b>Burley</b> Road'), 'Diversion via &lt;b&gt;Burley&lt;/b&gt; Road');
  });
});
