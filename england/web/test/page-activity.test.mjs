/**
 * Pages with nothing to show: which ones leave Google (noindex, out of the sitemap), which ones
 * only lose their ads, and when the build believes none of it (scripts/lib/activity.mjs).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { generate } from '../scripts/gen-pages.mjs';
import { MIN_INDEX_ROWS, buildActivity, isThinPage, normalizeName, placeKey } from '../scripts/lib/activity.mjs';
import { renderPage } from '../scripts/lib/pages.mjs';
import { believableRows, indexRow, model, quiet, registries, render, staticDir, templates } from './helpers/gen.mjs';
import { filter } from './helpers/src.mjs';

const META_OK = { sources: { streetManager: { ok: true } } };
const robotsOf = (html) => /<meta name="robots" content="([^"]+)">/.exec(html)?.[1];
const area = (name) => ({ type: 'place', kind: 'gemeente', entity: { name } });
const place = (name, areaName) => ({ type: 'place', kind: 'woonplaats', entity: { name }, areaName });
const road = (r) => ({ type: 'road', entity: { road: r } });

/** Activity of `rows` on top of a believable feed. */
const activityOf = (rows) => buildActivity({ index: { generated: '2026-12-01T12:00:00Z', rows: believableRows(rows) }, meta: META_OK }, { warn: quiet });

describe('buildActivity', () => {
  it("matches a place within its own area as the place page does: Kings Lynn is King's Lynn", () => {
    // Street Manager writes "Kings Lynn", the registry "King's Lynn"; the place page keeps the
    // items whose name matches after src/data/filter.ts normalizeText.
    const activity = activityOf([indexRow({ id: 'a', area: 'NORFOLK', place: 'Kings Lynn' })]);
    assert.equal(isThinPage(place("King's Lynn", 'Norfolk'), activity), false);
    assert.equal(isThinPage(place("King's Lynn", 'Suffolk'), activity), true, 'another area');
    assert.equal(placeKey('Norfolk', "King's Lynn"), placeKey('NORFOLK', 'Kings Lynn'));
  });

  it('normalises names exactly as src/data/filter.ts normalizeText does', () => {
    for (const name of ["King's Lynn", 'Kings  Lynn', 'St. Albans', 'Stoke-on-Trent', 'Southend-on-Sea', 'BRISTOL', 'Clacton‐on‐Sea', ' Ware ', 'Brontë Way', 'King’s Cross']) {
      assert.equal(normalizeName(name), filter.normalizeText(name), name);
    }
  });

  it('counts roadworks, closures and events, not incidents', () => {
    const activity = activityOf([
      indexRow({ id: 'i', cat: 'incident', area: 'Norfolk', place: 'Norwich', road: 'A47', roadType: 'A' }),
      indexRow({ id: 'e', cat: 'evenement', area: 'Suffolk', place: 'Ipswich' }),
    ]);
    assert.equal(isThinPage(place('Norwich', 'Norfolk'), activity), true, 'only an incident');
    assert.equal(isThinPage(road('A47'), activity), true, 'only an incident on the road');
    assert.equal(isThinPage(place('Ipswich', 'Suffolk'), activity), false, 'an event closes roads');
  });

  it('a road page is thin without works on that road; A1(M) counts as A1(M), not as A1', () => {
    const activity = activityOf([indexRow({ id: 'r', road: 'A1(M)', roadType: 'M', area: 'County Durham' })]);
    assert.equal(isThinPage(road('A1(M)'), activity), false);
    assert.equal(isThinPage(road('A1'), activity), true);
    assert.equal(isThinPage({ type: 'road', entity: { road: 'Ring road' } }, activity), false, 'not a road number: left alone');
  });

  it('never marks list, region or text pages as thin', () => {
    const activity = activityOf([]);
    for (const page of [{ type: 'list' }, { type: 'static' }, { type: 'region', entity: { name: 'London' } }]) assert.equal(isThinPage(page, activity), false);
  });

  it('gives up on an index that looks broken, and on a run where Street Manager failed', () => {
    const warnings = [];
    const warn = (msg) => warnings.push(msg);
    assert.equal(buildActivity({ index: { rows: believableRows().slice(0, MIN_INDEX_ROWS - 1) }, meta: META_OK }, { warn }), null);
    assert.equal(buildActivity({ index: { rows: 'broken' }, meta: META_OK }, { warn }), null);
    assert.equal(buildActivity({ index: null, meta: META_OK }, { warn }), null);
    // 1 Dec 2026, the replay run: "no receiver configured". The open permits of the previous run
    // are still in the data, but a quiet page may only be quiet because new permits are missing.
    assert.equal(buildActivity({ index: { rows: believableRows() }, meta: { sources: { streetManager: { ok: false, error: 'no receiver configured' } } } }, { warn }), null);
    assert.equal(warnings.length, 4);
    assert.equal(isThinPage(place('Norwich', 'Norfolk'), null), false);
  });
});

describe('generated pages', () => {
  const busy = { name: 'Norwich', slug: 'norwich', area: 'Norfolk' };
  const empty = { name: 'Great Yarmouth', slug: 'great-yarmouth', area: 'Norfolk' };
  const rows = [
    indexRow({ id: 'p1', area: busy.area, place: busy.name }),
    indexRow({ id: 'r1', road: 'M25', roadType: 'M', area: 'Kent' }),
    indexRow({ id: 'r2', road: 'A14', roadType: 'A', area: 'Suffolk' }),
  ];
  const activity = activityOf(rows);
  const m = model({ activity });
  const m0 = model();

  it('an empty place page gets noindex, follow and leaves the sitemap; a busy one stays', () => {
    const quietPage = m.byPath.get(`/roadworks/${empty.slug}/`);
    assert.equal(quietPage.thin, true);
    assert.equal(quietPage.sitemap, false);
    assert.equal(robotsOf(render(m, quietPage.path)), 'noindex, follow');
    const busyPage = m.byPath.get(`/roadworks/${busy.slug}/`);
    assert.equal(busyPage.thin, undefined);
    assert.match(robotsOf(render(m, busyPage.path)), /^index, follow/);
  });

  it('every motorway page stays indexed (it answers "is the M6 closed?" also with no); an empty A-road page does not', () => {
    for (const r of registries.roads.filter((x) => x.type === 'M')) assert.equal(m.byPath.get(`/road/${r.slug}/`).sitemap, true, r.road);
    assert.equal(m.byPath.get('/road/a14/').thin, undefined);
    const quietA = m.byPath.get('/road/a30/');
    assert.equal(quietA.thin, true);
    assert.equal(robotsOf(render(m, '/road/a30/')), 'noindex, follow');
  });

  it('an empty town page that had roadworks within 14 days stays indexed, but without ads', () => {
    const recent = model({ activity, indexState: new Map([[`/roadworks/${empty.slug}/`, '2026-11-20']]), now: new Date('2026-12-01T12:00:00Z') });
    const page = recent.byPath.get(`/roadworks/${empty.slug}/`);
    assert.equal(page.thin, undefined);
    assert.equal(page.quiet, true);
    const html = render(recent, page.path);
    assert.match(robotsOf(html), /^index, follow/);
    assert.match(html, /<meta name="roadworks-ads" content="off">/);
    assert.doesNotMatch(html, /id="road-questions"/, 'no question heading without answers under it');
    assert.doesNotMatch(render(recent, `/roadworks/${busy.slug}/`), /roadworks-ads/);
    assert.doesNotMatch(render(recent, '/about/'), /roadworks-ads/);
  });

  it('without data every page is indexable and none is quiet: an outage never switches ads off', () => {
    assert.equal(m0.counts.thin, 0);
    assert.equal(m0.counts.quiet, 0);
    assert.ok(m.counts.thin > 0);
  });

  it('does not believe data in which most areas have nothing: then no page is thin', () => {
    const warnings = [];
    const few = buildActivity({ index: { rows: Array.from({ length: MIN_INDEX_ROWS }, (_, i) => indexRow({ id: `k${i}`, area: 'Kent' })) }, meta: META_OK }, { warn: quiet });
    const broken = model({ activity: few, warn: (msg) => warnings.push(msg) });
    assert.equal(broken.counts.thin, 0);
    assert.equal(broken.counts.quiet, 0);
    assert.match(warnings.join('\n'), /areas would have no roadworks/);
  });

  it('generate() leaves thin pages out of the sitemap and writes noindex into them', () => {
    const out = mkdtempSync(join(tmpdir(), 'roadworks-thin-'));
    try {
      generate({ out, quiet: true, staticDir, activity });
      const sitemap = readFileSync(join(out, 'sitemap.xml'), 'utf8');
      assert.ok(sitemap.includes(`/roadworks/${busy.slug}/`));
      assert.ok(!sitemap.includes(`/roadworks/${empty.slug}/`));
      const file = join(out, 'roadworks', empty.slug, 'index.html');
      assert.ok(existsSync(file), 'the thin page itself is still written');
      assert.match(readFileSync(file, 'utf8'), /<meta name="robots" content="noindex, follow">/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('entity pages carry no templated FAQPage markup; the FAQ page itself does', () => {
    for (const path of ['/road/m25/', '/area/kent/', '/roadworks/norwich/']) assert.ok(!render(m0, path).includes('"FAQPage"'), path);
    assert.ok(renderPage(m0.byPath.get('/faq/'), m0, templates).includes('"FAQPage"'));
  });
});
