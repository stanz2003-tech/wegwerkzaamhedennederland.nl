/**
 * What AdSense sees on the generated pages: the account claim, the publisher, no ads on a page
 * without content of its own, and no empty ad box where no ad unit is configured.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { adPolicy } from './helpers/src.mjs';
import { renderPage, stripEmptyAdSlots } from '../scripts/lib/pages.mjs';
import { protectEmails } from '../scripts/lib/render.mjs';
import { publisherVars } from '../scripts/lib/text.mjs';
import { model, render, templates, webRoot } from './helpers/gen.mjs';

const config = JSON.parse(readFileSync(join(webRoot, 'site.config.json'), 'utf8'));
const m = model();
const accountOf = (doc) => /<meta name="google-adsense-account" content="([^"]+)"/.exec(doc)?.[1];
const slotsOf = (doc) => [...doc.matchAll(/data-ad-slot="(\w+)"/g)].map((x) => x[1]);
const adsOff = (doc) => /<meta name="roadworks-ads" content="off">/.test(doc);

/** The same model with an ad unit id for every slot, as once the owner creates the units. */
const withUnits = { ...m, site: { ...m.site, ads: { ...m.site.ads, slots: Object.fromEntries(Object.keys(m.site.ads.slots).map((k) => [k, '1234567890'])) } } };
const renderWith = (mm, path) => renderPage(mm.byPath.get(path), mm, templates);

describe('AdSense account claim', () => {
  it('every generated page and the map page name the configured publisher id', () => {
    assert.equal(config.ads.enabled, true, 'this test assumes ads are on');
    for (const path of ['/road/m25/', '/about/', '/places/', '/404.html']) assert.equal(accountOf(render(m, path)), config.ads.adsenseClient, path);
    assert.equal(accountOf(readFileSync(join(webRoot, 'index.html'), 'utf8')), config.ads.adsenseClient, 'index.html');
  });

  it('is left out when ads are switched off', () => {
    const off = { ...m, site: { ...m.site, ads: { ...m.site.ads, enabled: false } } };
    assert.equal(accountOf(renderWith(off, '/about/')), undefined);
  });
});

describe('contact address', () => {
  it("wraps every mailto link in Cloudflare's email_off markers", () => {
    const contact = render(m, '/contact/');
    const links = contact.match(/<a [^>]*href="mailto:/g) ?? [];
    assert.ok(links.length >= 1, 'the contact page has a mailto link');
    const wrapped = contact.match(/<!--email_off--><a [^>]*href="mailto:[^"]*"[^>]*>[^<]*<\/a><!--\/email_off-->/g) ?? [];
    assert.equal(wrapped.length, links.length);
  });

  it('leaves other links alone', () => {
    const src = '<p><a href="/about/">about</a> <a class="x" href="mailto:a@b.uk">a@b.uk</a></p>';
    assert.equal(protectEmails(src), '<p><a href="/about/">about</a> <!--email_off--><a class="x" href="mailto:a@b.uk">a@b.uk</a><!--/email_off--></p>');
  });
});

describe('publisher', () => {
  it('stays a private project until the owner fills in a name', () => {
    const v = publisherVars({ name: '', city: 'Almkerk' }, 'Roadworks England');
    assert.equal(v.sentence, 'Roadworks England is a private, independent project.');
    assert.equal(v.registration, '', 'no "once registered" promise: it reads as a site that is not finished');
  });

  it('names publisher, place and registration once they are filled in', () => {
    const v = publisherVars({ name: ' Stan Zegwaard ', city: 'Almkerk', country: 'the Netherlands', kvk: '12345678', btw: 'NL001234567B01' }, 'Roadworks England');
    assert.equal(v.sentence, 'Roadworks England is published by Stan Zegwaard (Almkerk, the Netherlands).');
    assert.equal(v.registration, 'Dutch Chamber of Commerce (KvK) number 12345678, VAT number NL001234567B01.');
    assert.equal(v.byline, 'Roadworks England is made and maintained by Stan Zegwaard (Almkerk), independently of the highway authorities.');
  });

  it('about, contact and data sources show the configured publisher', () => {
    for (const path of ['/contact/', '/about/', '/data-sources/']) assert.match(render(m, path), /Stan Zegwaard \(Almkerk/, path);
    assert.match(render(m, '/privacy/'), /Stan Zegwaard \(Almkerk\), the publisher of Roadworks England, an individual based in the Netherlands/);
  });
});

describe('ads only where Google may index', () => {
  it('a noindex page loads no ads; an indexed page that says roadworks-ads off loads none either', () => {
    assert.equal(adPolicy.robotsAllowAds('noindex, follow'), false);
    assert.equal(adPolicy.robotsAllowAds('index, follow, max-image-preview:large'), true);
    assert.equal(adPolicy.pageAllowsAds('index, follow', 'off'), false);
    assert.equal(adPolicy.pageAllowsAds('index, follow', undefined), true);
  });

  it('a page with nothing lasting says roadworks-ads off; one with works or without data does not', () => {
    // [count, lasting]: the A30 only has an incident, which is gone within the hour (the Dutch
    // site, 2026-11-12: one stale incident switched ads on for three empty pages).
    const counts = new Map([['/road/m6/', [0, 0]], ['/road/m25/', [4, 3]], ['/road/a30/', [1, 0]], ['/area/cornwall/', [0, 0]]]);
    const snapshotFor = (page) => {
      const c = counts.get(page.path);
      return c ? { count: c[0], lasting: c[1], answerHtml: '<p>x</p>', listHtml: '', questionsHtml: '', questions: [], authorities: [], roads: [], headline: '', asOf: 'Tue 1 Dec 12:00' } : null;
    };
    const withData = model({ snapshotFor });
    assert.equal(adsOff(render(withData, '/road/m6/')), true, 'nothing listed: no ads');
    assert.equal(adsOff(render(withData, '/road/m25/')), false, 'works listed: ads allowed');
    assert.equal(adsOff(render(withData, '/road/a30/')), true, 'only an incident: no content of its own, no ads');
    assert.equal(adsOff(render(withData, '/area/cornwall/')), true, 'an area without works: no ads');
    assert.equal(adsOff(render(withData, '/road/m1/')), false, 'no snapshot (no data): nothing decided');
    assert.equal(adsOff(render(m, '/road/m6/')), false, 'a build without data changes nothing');
    assert.match(render(withData, '/road/m6/'), /<meta name="robots" content="index, follow/, 'still indexed');
  });

  it("the app's ad code reads the same meta the generator writes", () => {
    const src = readFileSync(join(webRoot, 'src/ui/ads.ts'), 'utf8');
    assert.match(src, /querySelector<HTMLMetaElement>\('meta\[name="roadworks-ads"\]'\)\?\.content/);
    assert.match(readFileSync(join(webRoot, 'templates/_head.html'), 'utf8'), /<meta name="roadworks-ads" content="off">/);
  });
});

describe('ad slots', () => {
  it('no ad box at all while site.config.json has no ad unit ids (all empty today)', () => {
    assert.ok(Object.values(config.ads.slots).every((v) => v === ''), 'this test assumes no unit ids yet');
    for (const path of ['/road/m25/', '/area/kent/', '/help/diversions/', '/faq/', '/today/']) {
      const doc = render(m, path);
      assert.deepEqual(slotsOf(doc), [], path);
      assert.doesNotMatch(doc, /class="ad-row"/, `${path}: no empty row either`);
    }
  });

  it('stripEmptyAdSlots keeps a slot with a unit id and drops one without', () => {
    const html = '<div class="ad-row"><div class="ad-slot ad-slot--top" data-ad-slot="top" aria-hidden="true"></div></div><div class="ad-slot" data-ad-slot="article" aria-hidden="true"></div>';
    assert.equal(stripEmptyAdSlots(html, { top: '', article: '42' }), '<div class="ad-slot" data-ad-slot="article" aria-hidden="true"></div>');
  });

  it('with unit ids: a guide and the FAQ carry one slot between two sections and one under the text', () => {
    for (const path of ['/help/diversions/', '/help/reading-a-roadworks-notice/', '/faq/']) {
      const doc = renderWith(withUnits, path);
      assert.deepEqual(slotsOf(doc), ['top', 'article'], path);
      assert.ok(doc.indexOf('<h2') < doc.indexOf('data-ad-slot="top"'), `${path}: never above the first section`);
    }
  });

  it('with unit ids: legal pages keep their text whole and the 404 page has none', () => {
    for (const path of ['/privacy/', '/cookies/', '/disclaimer/', '/contact/']) assert.deepEqual(slotsOf(renderWith(withUnits, path)), ['article'], path);
    assert.deepEqual(slotsOf(renderWith(withUnits, '/404.html')), []);
  });

  it('with unit ids: road and place pages carry the row under the map, the list slot and the one under it, after the answer', () => {
    for (const path of ['/road/m25/', '/area/kent/', '/roadworks/maidstone/']) {
      const doc = renderWith(withUnits, path);
      assert.deepEqual(slotsOf(doc), ['top', 'side', 'feed', 'article'], path);
      assert.ok(doc.indexOf('id="entity-forecast"') < doc.indexOf('data-ad-slot='), `${path}: the answer comes before any ad`);
    }
  });
});
