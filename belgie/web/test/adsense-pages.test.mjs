/**
 * What an AdSense reviewer checks on the generated pages: the account claim in every head, a
 * contact address that survives Cloudflare's e-mail obfuscation, an identifiable publisher once
 * the owner fills it in, and no ads on pages we keep out of Google.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { adPolicy } from './helpers/src.mjs';
import { buildModel, renderPage, PAGE_TYPES } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates, protectEmails } from '../scripts/lib/render.mjs';
import { publisherVars } from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const quiet = () => {};
const config = JSON.parse(readFileSync(join(WEB_ROOT, 'site.config.json'), 'utf8'));

const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
const html = (path) => renderPage(model.byPath.get(path), model, templates);
const accountOf = (doc) => /<meta name="google-adsense-account" content="([^"]+)"/.exec(doc)?.[1];

describe('AdSense account claim', () => {
  it('every generated page and the map page name the configured publisher id', () => {
    assert.equal(config.ads.enabled, true, 'this test assumes ads are on');
    for (const path of ['/weg/e40/', '/over/', '/plaatsen/', '/404.html']) assert.equal(accountOf(html(path)), config.ads.adsenseClient, path);
    assert.equal(accountOf(readFileSync(join(WEB_ROOT, 'index.html'), 'utf8')), config.ads.adsenseClient, 'index.html');
  });

  it('is left out when ads are switched off', () => {
    const off = { ...model, site: { ...model.site, ads: { ...model.site.ads, enabled: false } } };
    assert.equal(accountOf(renderPage(model.byPath.get('/over/'), off, templates)), undefined);
  });
});

describe('contact address', () => {
  it('wraps every mailto link in Cloudflare\'s email_off markers', () => {
    const contact = html('/contact/');
    const links = contact.match(/<a [^>]*href="mailto:/g) ?? [];
    assert.ok(links.length >= 1, 'the contact page has a mailto link');
    const wrapped = contact.match(/<!--email_off--><a [^>]*href="mailto:[^"]*"[^>]*>[^<]*<\/a><!--\/email_off-->/g) ?? [];
    assert.equal(wrapped.length, links.length);
  });

  it('leaves other links alone', () => {
    const src = '<p><a href="/over/">over</a> <a class="x" href="mailto:a@b.nl">a@b.nl</a></p>';
    assert.equal(protectEmails(src), '<p><a href="/over/">over</a> <!--email_off--><a class="x" href="mailto:a@b.nl">a@b.nl</a><!--/email_off--></p>');
  });
});

describe('publisher', () => {
  it('stays a private initiative until the owner fills in a name', () => {
    const v = publisherVars({ name: '', city: 'Almkerk', kvk: '', btw: '' });
    assert.equal(v.sentence, 'Wegwerk België is een privé-initiatief.');
    assert.equal(v.registration, '', 'no "zodra ingeschreven" promise: it reads as a site that is not finished');
    assert.equal(publisherVars(undefined).sentence, v.sentence);
  });

  it('names publisher, place and registration once they are filled in', () => {
    // The publisher lives in the Netherlands: a reader in Flanders gets the country with the place.
    const v = publisherVars({ name: ' Jan Jansen ', city: 'Almkerk', kvk: '12345678', btw: 'NL001234567B01' });
    assert.equal(v.sentence, 'Wegwerk België wordt uitgegeven door Jan Jansen (Almkerk, Nederland).');
    assert.equal(v.registration, 'Ingeschreven in Nederland onder KvK-nummer 12345678, btw-nummer NL001234567B01.');
    assert.match(v.byline, /Jan Jansen \(Almkerk, Nederland\)/);
    assert.equal(publisherVars({ name: 'Jan Jansen', city: 'Gent', country: 'België' }).sentence, 'Wegwerk België wordt uitgegeven door Jan Jansen (Gent, België).');
  });

  it('puts the address (art. 3:15d BW) in colofon and contact, and only name and city in the byline', () => {
    const v = publisherVars({ name: 'Jan Jansen', address: 'Dorpsstraat 1, 4286 AB Almkerk', city: 'Almkerk' });
    assert.equal(v.sentence, 'Wegwerk België wordt uitgegeven door Jan Jansen, Dorpsstraat 1, 4286 AB Almkerk, Nederland.');
    assert.equal(v.byline, 'Wegwerk België wordt gemaakt en onderhouden door Jan Jansen (Almkerk, Nederland), los van de wegbeheerders.');
  });

  it('colofon, contact and over show the configured publisher', () => {
    const named = { ...model, site: { ...model.site, owner: { name: 'Jan Jansen', city: 'Almkerk', kvk: '', btw: '' } } };
    for (const path of ['/colofon/', '/contact/', '/over/']) {
      assert.match(renderPage(model.byPath.get(path), named, templates), /Jan Jansen \(Almkerk, Nederland\)/, path);
    }
    assert.doesNotMatch(html('/colofon/'), /\{\{|undefined/);
  });
});

describe('ads only where Google may index', () => {
  it('a noindex page loads no ads', () => {
    assert.equal(adPolicy.robotsAllowAds('noindex, follow'), false);
    assert.equal(adPolicy.robotsAllowAds('noindex, nofollow'), false);
    assert.equal(adPolicy.robotsAllowAds('index, follow, max-image-preview:large'), true);
    assert.equal(adPolicy.robotsAllowAds(undefined), true);
  });

  it('an indexed page that says wegwerk-ads off loads no ads either', () => {
    assert.equal(adPolicy.pageAllowsAds('index, follow', 'off'), false);
    assert.equal(adPolicy.pageAllowsAds('index, follow', ' OFF '), false);
    assert.equal(adPolicy.pageAllowsAds('index, follow', undefined), true);
    assert.equal(adPolicy.pageAllowsAds('noindex, follow', undefined), false);
  });

  it('a road with nothing reported says wegwerk-ads off; a road with meldingen or without data does not', () => {
    // On the Dutch site (2026-11-09), 33 of 550 N-road pages showed "nothing reported" with ads allowed.
    // [count, lasting]: the N71 only has a broken-down vehicle, which is gone within the hour.
    const counts = new Map([['/weg/n70/', [0, 0]], ['/weg/e40/', [4, 3]], ['/weg/n71/', [1, 0]]]);
    const snapshotFor = (page) => {
      const c = counts.get(page.path);
      return c ? { count: c[0], lasting: c[1], answerHtml: '<p>x</p>', listHtml: '', questionsHtml: '' } : null;
    };
    const withData = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, snapshotFor, warn: quiet });
    const adsOff = (m, path) => /<meta name="wegwerk-ads" content="off">/.test(renderPage(m.byPath.get(path), m, templates));
    assert.equal(adsOff(withData, '/weg/n70/'), true, 'nothing reported: no ads');
    assert.equal(adsOff(withData, '/weg/e40/'), false, 'meldingen: ads allowed');
    assert.equal(adsOff(withData, '/weg/n71/'), true, 'only an incident: no content of its own, no ads');
    assert.equal(adsOff(withData, '/weg/n60/'), false, 'no snapshot (no data): nothing decided, as before');
    assert.equal(adsOff(model, '/weg/n70/'), false, 'a build without live data changes nothing');
    assert.match(renderPage(withData.byPath.get('/weg/n70/'), withData, templates), /<meta name="robots" content="index, follow/, 'still indexed');
  });

  it('mountAds asks the policy with the page\'s own robots and ads meta before loading anything', () => {
    // ads.ts imports site.config.json, which Node cannot load in a test; read its source instead.
    const src = readFileSync(join(WEB_ROOT, 'src/ui/ads.ts'), 'utf8');
    const policy = src.slice(src.indexOf('function pageShowsAds'), src.indexOf('export function mountAds'));
    assert.match(policy, /querySelector<HTMLMetaElement>\('meta\[name="robots"\]'\)\?\.content/);
    assert.match(policy, /querySelector<HTMLMetaElement>\('meta\[name="wegwerk-ads"\]'\)\?\.content/);
    assert.match(policy, /return adsEnabled\(\) && pageAllowsAds\(robots, adsMeta\);/);
    const mount = src.slice(src.indexOf('export function mountAds'), src.indexOf('export interface RenewableSlot'));
    assert.match(mount, /const enabled = pageShowsAds\(\);/);
    assert.ok(mount.indexOf('pageShowsAds') < mount.indexOf('loadAdsenseScript'), 'the policy decides before the script loads');
  });

  it('the map slot, the map anchor and the cookie link ask the same policy before they fetch the script', () => {
    const src = readFileSync(join(WEB_ROOT, 'src/ui/ads.ts'), 'utf8');
    const rest = src.slice(src.indexOf('export function renewableSlot'));
    assert.equal(rest.split('loadAdsenseScript(').length - 1, 3, 'the map slot, loadAdsForMap and openCmp');
    assert.ok(rest.indexOf("pageShowsAds() ? slotIdFor(name) : ''") < rest.indexOf('loadAdsenseScript('));
    assert.match(rest, /export function loadAdsForMap\(work: Promise<unknown>\): void \{\s*if \(!pageShowsAds\(\)\) return;\s*loadAdsenseScript\(/);
    assert.match(rest, /if \(!adScript && pageShowsAds\(\)\) loadAdsenseScript\(/);
  });
});

describe('ad slots on the text pages', () => {
  const slotsOf = (doc) => [...doc.matchAll(/data-ad-slot="(\w+)"/g)].map((m) => m[1]);

  it('a guide and the FAQ carry one slot between two sections and one under the text', () => {
    for (const path of ['/uitleg/omleidingen/', '/uitleg/meldingen-lezen/', '/veelgestelde-vragen/']) {
      const doc = html(path);
      assert.deepEqual(slotsOf(doc), ['top', 'article'], path);
      assert.match(doc, /data-ad-slot="top" aria-hidden="true"><\/div>\n<h2/, `${path}: right before a heading`);
      assert.ok(doc.indexOf('<h2') < doc.indexOf('data-ad-slot="top"'), `${path}: never above the first section`);
    }
  });

  it('the legal and contact pages keep their text whole', () => {
    for (const path of ['/privacy/', '/cookies/', '/disclaimer/', '/colofon/', '/contact/']) assert.deepEqual(slotsOf(html(path)), ['article'], path);
  });

  it('the 404 page has no slot at all', () => {
    assert.deepEqual(slotsOf(html('/404.html')), []);
  });

  it('road and place pages carry the row under the map, the slot in the list and the one under it, in that order', () => {
    for (const path of ['/weg/e40/', '/gemeente/gent/', '/plaats/ledeberg/']) assert.deepEqual(slotsOf(html(path)), ['top', 'side', 'feed', 'article'], path);
  });
});
