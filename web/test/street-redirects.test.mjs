/**
 * Ended street pages redirect to their place (scripts/lib/street-redirects.mjs), since 2026-12-19.
 *
 * On 17 December 2026 Search Console mailed about "Niet gevonden (404)": a street page disappeared
 * with its closure, and the sitemap went from 1,475 street pages (4 Dec) to 1,161 (19 Dec). Google
 * had those URLs and found nothing. Now the page of an ended closure sends its visitor (and Google)
 * to the page of the woonplaats with a 301, for 90 days.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildRedirects } from '../scripts/gen-pages.mjs';
import { parseIndexState, parseStreetMemory, serializeIndexState } from '../scripts/lib/index-state.mjs';
import { buildModel } from '../scripts/lib/pages.mjs';
import {
  MAX_REDIRECT_LINES, STREET_REDIRECT_DAYS, capStreetRedirects, decideStreetRedirects, previousStreetMemory, streetRedirectTarget,
} from '../scripts/lib/street-redirects.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const quiet = () => {};
const TODAY = '2026-12-19';

/** Woonplaatsen as lists.mjs gives them; Utrecht is merged into its gemeente. */
const utrecht = { naam: 'Utrecht', slug: 'utrecht' };
const deMeern = { naam: 'De Meern', slug: 'de-meern' };
const ham = { naam: 'Ham', slug: 'ham' };
const denHam = { naam: 'Den Ham', slug: 'den-ham' };
const places = {
  woonplaatsBySlug: new Map([utrecht, deMeern, ham, denHam].map((w) => [w.slug, w])),
  merged: new Map([[utrecht, { naam: 'Utrecht', slug: 'utrecht' }]]),
};
const targetOf = (path) => streetRedirectTarget(path, places);

function decide({ live = [], previous = null, memoryFailed = false, hasData = true } = {}) {
  return decideStreetRedirects({
    livePaths: live,
    previous: previous ? new Map(Object.entries(previous)) : null,
    today: TODAY,
    memoryFailed,
    hasData,
    targetOf,
  });
}

describe('the street memory in /index-state.json', () => {
  it('round-trips, sorted, and drops malformed entries', () => {
    const streets = new Map([['/straat/b-de-meern/', '2026-12-18'], ['/straat/a-de-meern/', '2026-12-19']]);
    const json = JSON.parse(serializeIndexState(new Map(), '2026-12-19T04:41:00Z', null, streets));
    assert.equal(json.v, 1);
    assert.deepEqual(Object.keys(json.streets), ['/straat/a-de-meern/', '/straat/b-de-meern/']);
    assert.deepEqual(parseStreetMemory(json), new Map([['/straat/a-de-meern/', '2026-12-19'], ['/straat/b-de-meern/', '2026-12-18']]));
    assert.deepEqual(
      parseStreetMemory({ v: 1, streets: { '/straat/x/': 'gisteren', 'straat/y/': '2026-12-01', '/straat/z/': '2026-12-01', '/weg/a2/': '2026-12-01' } }),
      new Map([['/straat/z/', '2026-12-01']]),
    );
    assert.deepEqual(parseStreetMemory({ v: 1, streets: [] }), new Map(), 'a malformed key is an empty memory');
  });

  it('a file from before 2026-12-19 has no street memory, and is still read', () => {
    const old = { v: 1, generated: '2026-12-18T14:41:00Z', lastActive: { '/plaats/a/': '2026-12-18' } };
    assert.equal(parseStreetMemory(old), null);
    assert.deepEqual(parseIndexState(old), new Map([['/plaats/a/', '2026-12-18']]));
    assert.equal('streets' in JSON.parse(serializeIndexState(new Map(), '2026-12-19T04:41:00Z')), false);
  });

  it('the first build seeds it from the street pages of the lastmod memory, as of yesterday', () => {
    // The live file of 19 Dec had no `streets`, but its lastmod listed all 1,161 street pages.
    const lastmod = new Map([
      ['/straat/kerkstraat-de-meern/', { h: 'abc', d: '2026-12-10' }],
      ['/weg/a2/', { h: 'def', d: '2026-12-18' }],
    ]);
    assert.deepEqual(previousStreetMemory({ streets: null, lastmod, today: TODAY }), new Map([['/straat/kerkstraat-de-meern/', '2026-12-18']]));
    // Once the file has the key, it wins, also when it is empty.
    assert.deepEqual(previousStreetMemory({ streets: new Map(), lastmod, today: TODAY }), new Map());
    assert.equal(previousStreetMemory({ streets: null, lastmod: null, today: TODAY }), null);
  });
});

describe('which ended street page redirects where', () => {
  it('an ended street page redirects to the page of its woonplaats', () => {
    const { redirects, memory } = decide({ previous: { '/straat/kerkstraat-de-meern/': '2026-12-18' } });
    assert.deepEqual(redirects.map(({ from, to }) => ({ from, to })), [{ from: '/straat/kerkstraat-de-meern/', to: '/plaats/de-meern/' }]);
    assert.equal(memory.get('/straat/kerkstraat-de-meern/'), '2026-12-18', 'the last day the page existed is kept');
  });

  it('a woonplaats merged into its gemeente: to the gemeente page', () => {
    assert.equal(targetOf('/straat/nedereindseweg-utrecht/'), '/gemeente/utrecht/');
  });

  it('the longest woonplaats that ends the slug wins (kerkstraat-den-ham is in Den Ham, not Ham)', () => {
    assert.equal(targetOf('/straat/kerkstraat-den-ham/'), '/plaats/den-ham/');
    assert.equal(targetOf('/straat/kerkstraat-ham/'), '/plaats/ham/');
  });

  it('no woonplaats matches: no redirect, and it leaves the memory', () => {
    assert.equal(targetOf('/straat/kerkstraat-nergens/'), null);
    assert.equal(targetOf('/straat/de-meern/'), null, 'a slug that is only a place has no street');
    const { redirects, memory } = decide({ previous: { '/straat/kerkstraat-nergens/': '2026-12-18' } });
    assert.equal(redirects.length, 0);
    assert.equal(memory.size, 0);
  });

  it('a street page built today never redirects, and is remembered as of today', () => {
    const { redirects, memory } = decide({ live: ['/straat/kerkstraat-de-meern/'], previous: { '/straat/kerkstraat-de-meern/': '2026-12-01' } });
    assert.equal(redirects.length, 0);
    assert.equal(memory.get('/straat/kerkstraat-de-meern/'), TODAY);
  });

  it(`redirects for ${STREET_REDIRECT_DAYS} days, then the path leaves the memory`, () => {
    const { redirects, memory } = decide({ previous: { '/straat/a-de-meern/': '2026-09-20', '/straat/b-de-meern/': '2026-09-19' } });
    assert.deepEqual(redirects.map((r) => r.from), ['/straat/a-de-meern/']);
    assert.deepEqual([...memory.keys()], ['/straat/a-de-meern/']);
  });

  it('newest ended first', () => {
    const { redirects } = decide({ previous: { '/straat/a-de-meern/': '2026-12-01', '/straat/b-de-meern/': '2026-12-18', '/straat/c-de-meern/': '2026-12-10' } });
    assert.deepEqual(redirects.map((r) => r.from), ['/straat/b-de-meern/', '/straat/c-de-meern/', '/straat/a-de-meern/']);
  });

  it("a memory that could not be read: no street redirects, and only today's pages are remembered", () => {
    const { redirects, memory } = decide({ live: ['/straat/a-de-meern/'], previous: null, memoryFailed: true });
    assert.equal(redirects.length, 0);
    assert.deepEqual(memory, new Map([['/straat/a-de-meern/', TODAY]]));
  });

  it('no live data: the memory stays as it was, and the remembered pages still redirect', () => {
    const previous = { '/straat/a-de-meern/': '2026-12-18', '/straat/b-de-meern/': '2026-08-01' };
    const { redirects, memory } = decide({ previous, hasData: false });
    assert.deepEqual(redirects.map((r) => r.from), ['/straat/a-de-meern/']);
    assert.deepEqual(memory, new Map(Object.entries(previous)));
  });
});

describe('the redirect budget of Cloudflare Pages (2,000 lines)', () => {
  it(`caps street redirects so the file stays under ${MAX_REDIRECT_LINES} rules, keeping the newest`, () => {
    const streets = [
      { from: '/straat/c-de-meern/', to: '/plaats/de-meern/', last: '2026-12-18' },
      { from: '/straat/b-de-meern/', to: '/plaats/de-meern/', last: '2026-12-10' },
      { from: '/straat/a-de-meern/', to: '/plaats/de-meern/', last: '2026-12-01' },
    ];
    const { kept, dropped } = capStreetRedirects(streets, 2);
    assert.deepEqual(kept.map((r) => r.from), ['/straat/c-de-meern/', '/straat/b-de-meern/']);
    assert.equal(dropped, 1);
    assert.deepEqual(capStreetRedirects(streets, -4), { kept: [], dropped: 3 });
  });

  it('_redirects: one line for a street page, both spellings for a place', () => {
    assert.equal(
      buildRedirects([{ from: '/plaats/x/', to: '/gemeente/x/' }, { from: '/straat/a-de-meern/', to: '/plaats/de-meern/', oneLine: true }]),
      '# Generated by web/scripts/gen-pages.mjs – do not edit.\n/plaats/x/ /gemeente/x/ 301\n/plaats/x /gemeente/x/ 301\n/straat/a-de-meern/ /plaats/de-meern/ 301\n',
    );
  });

  it('buildModel adds the street redirects after the place redirects, within the budget', () => {
    const streetMemory = new Map([['/straat/kerkstraat-de-meern/', '2026-12-18'], ['/straat/nedereindseweg-utrecht/', '2026-12-17']]);
    const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, streetMemory, activity: null, now: new Date('2026-12-19T04:41:00Z'), warn: quiet });
    const streets = model.redirects.filter((r) => r.from.startsWith('/straat/'));
    assert.deepEqual(streets.map(({ from, to, oneLine }) => ({ from, to, oneLine })), [
      { from: '/straat/kerkstraat-de-meern/', to: '/plaats/de-meern/', oneLine: true },
      { from: '/straat/nedereindseweg-utrecht/', to: '/gemeente/utrecht/', oneLine: true },
    ]);
    assert.ok(model.redirects.findIndex((r) => r.from.startsWith('/straat/')) > model.redirects.findIndex((r) => r.from.startsWith('/plaats/')));
    assert.equal(model.streetMemory.get('/straat/kerkstraat-de-meern/'), '2026-12-18');
    const lines = buildRedirects(model.redirects).split('\n').filter((l) => l && !l.startsWith('#')).length;
    assert.ok(lines <= MAX_REDIRECT_LINES, `${lines} lines`);
  });
});
