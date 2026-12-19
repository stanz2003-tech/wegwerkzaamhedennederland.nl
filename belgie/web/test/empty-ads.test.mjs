/**
 * The site starts without ad units and without an analytics token (site.config.json): AdSense
 * hands out units only once the domain is approved. Until then no ad box may open or reserve
 * space, and nothing of the analytics may load. What does load is the publisher's script and the
 * `google-adsense-account` meta tag: Google needs both to review the site.
 *
 * ads.ts and analytics.ts import site.config.json, which Node cannot load in a test, so their
 * source is read (as in ad-slots.test.mjs).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const site = JSON.parse(read('../site.config.json'));
const ads = read('../src/ui/ads.ts');
const analytics = read('../src/ui/analytics.ts');
const html = read('../index.html');
const css = read('../src/styles/components.css') + read('../src/styles/pages.css') + read('../src/styles/panel.css');
/** The body of a function of a source file, from its name to the next top-level declaration. */
const body = (source, name) => {
  const from = source.indexOf(`function ${name}(`);
  assert.ok(from >= 0, `${name} not found`);
  const next = source.slice(from + 1).search(/\n(?:export )?(?:async )?function |\n\/\*\*/);
  return source.slice(from, next < 0 ? source.length : from + 1 + next);
};

describe('site.config.json', () => {
  it('an ad unit is a number from AdSense, or empty while there is none', () => {
    assert.deepEqual(Object.keys(site.ads.slots).sort(), ['article', 'feed', 'list', 'panel', 'side', 'top']);
    for (const [name, id] of Object.entries(site.ads.slots)) assert.match(id, /^(\d{8,})?$/, name);
    assert.match(site.ads.adsenseClient, /^ca-pub-\d{16}$/);
  });

  it('analytics has a token, or none at all', () => {
    assert.equal(site.analytics.provider, 'cloudflare');
    assert.match(site.analytics.token, /^([0-9a-f]{32})?$/);
  });
});

describe('a slot without an ad unit', () => {
  it('is never wired: no <ins>, no observer, no box', () => {
    const fn = body(ads, 'pageSlots');
    assert.match(fn, /const slotId = slotIdFor\(name\);\s*return slotId \? \[\{ el, name, slotId \}\] : \[\];/);
  });

  it('borrows no unit when every unit is empty: top, side and feed fall back to "" too', () => {
    const fn = body(ads, 'slotIdFor');
    const slots = { panel: '', list: '', article: '', top: '', side: '', feed: '' };
    // The same lines as in ads.ts, run for a narrow and a wide screen.
    for (const wide of [true, false]) {
      const slotIdFor = new Function('site', 'window', 'TWO_COLUMNS', `${fn.replace(/name: SlotName\): string/, 'name)')}; return slotIdFor;`)(
        { ads: { slots } },
        { matchMedia: () => ({ matches: wide }) },
        '(min-width: 1px)',
      );
      for (const name of Object.keys(slots)) assert.equal(slotIdFor(name), '', `${name}, ${wide ? 'wide' : 'narrow'}`);
    }
  });

  it('the map slot under an opened melding hides itself and asks for nothing', () => {
    const fn = body(ads, 'renewableSlot');
    assert.match(fn, /const slotId = pageShowsAds\(\) \? slotIdFor\(name\) : '';\s*if \(!slotId\) \{\s*el\.hidden = true;\s*return null;\s*\}/);
    assert.ok(fn.indexOf('return null;') < fn.indexOf('site.ads.adsenseClient'), 'before anything of AdSense is touched');
  });

  it('reserves no space: a slot has no height, an article slot and the ad row are not displayed, until one is enabled', () => {
    assert.match(css, /\.ad-slot \{ height: 0; overflow: hidden; margin: 0; \}/);
    assert.match(css, /\.ad-slot--article \{\s*display: none;/);
    assert.match(css, /\.ad-row \{\s*display: none;\s*\}/);
    assert.match(css, /\.ad-row:has\(> \.ad-slot\.is-enabled:not\(\[hidden\]\) > ins\.adsbygoogle:not\(\[data-ad-status='unfilled'\]\)\) \{\s*display: grid;/);
  });
});

describe('what still loads for the publisher', () => {
  it('the map page names the AdSense account of site.config in its head', () => {
    const meta = /<meta name="google-adsense-account" content="([^"]+)"/.exec(html)?.[1];
    assert.equal(meta, site.ads.adsenseClient);
  });

  it('the AdSense script is added by the loader after the page, never as a tag in the HTML', () => {
    assert.doesNotMatch(html, /pagead2\.googlesyndication\.com|adsbygoogle\.js/);
    assert.match(body(ads, 'loadAdsForMap'), /if \(!pageShowsAds\(\)\) return;/);
    assert.match(body(ads, 'loadAdsForMap'), /loadAdsenseScript\(site\.ads\.adsenseClient\)/);
  });
});

describe('analytics without a token', () => {
  it('adds no script and contacts no host', () => {
    const fn = body(analytics, 'mountAnalytics');
    const created = [];
    const document = { querySelector: () => null, createElement: (tag) => (created.push(tag), { dataset: {} }), head: { appendChild: (el) => created.push(el) } };
    const run = (cfg) => new Function('site', 'document', 'BEACON_SRC', `${fn.replace(/\): boolean/, ')')}; return mountAnalytics();`)({ analytics: cfg }, document, 'https://static.cloudflareinsights.com/beacon.min.js');
    assert.equal(run(site.analytics), site.analytics.token !== '');
    assert.equal(run({ provider: 'cloudflare', token: '' }), false);
    assert.equal(run({ provider: 'cloudflare', token: '   ' }), false);
    assert.equal(run({ provider: 'other', token: 'abc' }), false);
    assert.equal(run(undefined), false);
    if (site.analytics.token === '') assert.deepEqual(created, []);
    // With a token the beacon is the only thing added. Count from zero: the configured token
    // (live since 19 Dec 2026) already added one beacon in the first run above.
    created.length = 0;
    assert.equal(run({ provider: 'cloudflare', token: 'abc' }), true);
    assert.equal(created.filter((c) => c === 'script').length, 1);
  });

  it('the HTML carries no analytics tag of its own', () => {
    assert.doesNotMatch(html, /cloudflareinsights|googletagmanager|google-analytics|gtag\(/);
  });
});
