/**
 * Entity pages without any roadworks are kept out of Google (noindex, follow + not in the
 * sitemap) and load no ads; see scripts/lib/activity.mjs for why. These tests pin down which
 * pages count as empty — the same items the page itself would show — and that a data outage never
 * makes a page empty.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dataIndex } from './helpers/src.mjs';
import { generate } from '../scripts/gen-pages.mjs';

import { MIN_INDEX_ROWS, buildActivity, isThinPage, loadActivity, woonplaatsKey } from '../scripts/lib/activity.mjs';
import { buildModel, renderPage, PAGE_TYPES } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};

/** An IndexRow (web/src/data/types.ts) with only the fields activity.mjs reads filled in. */
function row({ id = 'x', cat = 'werk', gemeente = null, woonplaats = null, road = null } = {}) {
  return [id, cat, null, 1, 'titel', road, null, gemeente, woonplaats, null, '2026-10-16T08:00:00Z', null, 4.5, 51, 0, null, 1, 'hinder', null, 0, null, null];
}

/** Enough filler rows to pass the broken-data guard, none of them in a place the tests ask about. */
function filler(n = MIN_INDEX_ROWS) {
  return Array.from({ length: n }, (_, i) => row({ id: `f${i}`, gemeente: 'Vulgemeente', woonplaats: 'Vulplaats' }));
}

function index(rows) {
  return { generated: '2026-10-16T17:25:01Z', rows: [...filler(), ...rows] };
}

const woonplaats = (naam, gemeente) => ({ type: 'place', kind: 'woonplaats', entity: { naam, gemeente } });
const gemeente = (naam) => ({ type: 'place', kind: 'gemeente', entity: { naam } });

describe('buildActivity', () => {
  it('reads the IndexRow positions the web reads (types.ts contract)', () => {
    const item = dataIndex.indexItemFromRow(row({ cat: 'afsluiting', gemeente: 'Gent', woonplaats: 'Ledeberg' }));
    assert.equal(item.cat, 'afsluiting');
    assert.equal(item.gemeente, 'Gent');
    assert.equal(item.woonplaats, 'Ledeberg');
  });

  it('matches a woonplaats within its own gemeente, ignoring case and accents', () => {
    const activity = buildActivity({ index: index([row({ gemeente: "'s-Gravenbrakel", woonplaats: 'SINT-KRUIS' })]), meta: null }, { warn: quiet });
    assert.equal(isThinPage(woonplaats('Sint-Kruis', "'s-Gravenbrakel"), activity), false);
    assert.equal(isThinPage(gemeente("'s-Gravenbrakel"), activity), false);
    // Same name, other gemeente: that page shows nothing (it reads its own gemeente's file).
    assert.equal(isThinPage(woonplaats('Sint-Kruis', 'Brugge'), activity), true);
    assert.equal(woonplaatsKey('Tielt-Wìnge', 'Tielt'), woonplaatsKey('tielt winge', 'tielt'));
  });

  it('counts roadworks, closures and events, not traffic jams or incidents', () => {
    const rows = [
      row({ cat: 'file', gemeente: 'Gent', woonplaats: 'Ledeberg' }),
      row({ cat: 'incident', gemeente: 'Gent', woonplaats: 'Ledeberg' }),
      row({ cat: 'evenement', gemeente: 'Leuven', woonplaats: 'Heverlee' }),
      row({ cat: 'afsluiting', gemeente: 'Bonheiden', woonplaats: null }),
    ];
    const activity = buildActivity({ index: index(rows), meta: null }, { warn: quiet });
    assert.equal(isThinPage(woonplaats('Ledeberg', 'Gent'), activity), true);
    assert.equal(isThinPage(gemeente('Gent'), activity), true);
    assert.equal(isThinPage(woonplaats('Heverlee', 'Leuven'), activity), false);
    // An item with only a gemeente fills the gemeente page, not a deelgemeente page.
    assert.equal(isThinPage(gemeente('Bonheiden'), activity), false);
    assert.equal(isThinPage(woonplaats('Rijmenam', 'Bonheiden'), activity), true);
  });

  it('a road page is thin without works or closures on that road; a queue or a breakdown does not count', () => {
    const rows = [
      row({ id: 'w', cat: 'werk', road: 'N70' }),
      row({ id: 'v', cat: 'afsluiting', road: 'N9 richting Gent' }),
      row({ id: 'i', cat: 'incident', road: 'N71' }),
      row({ id: 'f', cat: 'file', road: 'N60' }),
    ];
    const activity = buildActivity({ index: index(rows), meta: null }, { warn: quiet });
    const road = (r) => ({ type: 'road', entity: { road: r, slug: r.toLowerCase() } });
    assert.equal(isThinPage(road('N70'), activity), false);
    assert.equal(isThinPage(road('N9'), activity), false, 'a road number with a direction counts for its road, as on the page');
    assert.equal(isThinPage(road('N71'), activity), true, 'only a broken-down vehicle');
    assert.equal(isThinPage(road('N60'), activity), true, 'only a queue');
    assert.equal(isThinPage(road('N999'), activity), true);
    assert.equal(isThinPage({ type: 'road', entity: { road: 'Ring', slug: 'ring' } }, activity), false, 'not a road number: left alone');
  });

  it('never marks list or static pages as thin', () => {
    const activity = buildActivity({ index: index([]), meta: null }, { warn: quiet });
    assert.equal(isThinPage({ type: 'list', slug: 'files' }, activity), false);
    assert.equal(isThinPage({ type: 'static', slug: 'over' }, activity), false);
  });

  it('gives up on an index that looks broken, so nothing is thin', () => {
    const warnings = [];
    const tooSmall = buildActivity({ index: { generated: 'x', rows: [row({ gemeente: 'Leuven', woonplaats: 'Heverlee' })] }, meta: null }, { warn: (m) => warnings.push(m) });
    assert.equal(tooSmall, null);
    assert.equal(buildActivity({ index: { rows: 'kapot' }, meta: null }, { warn: (m) => warnings.push(m) }), null);
    assert.equal(buildActivity({ index: null, meta: null }, { warn: (m) => warnings.push(m) }), null);
    assert.equal(warnings.length, 3);
    assert.equal(isThinPage(woonplaats('Ledeberg', 'Gent'), null), false);
  });

  it('believes nothing when the planning source (GIPOD) failed in the last run', () => {
    const warnings = [];
    const meta = { sources: { gipod: { ok: false }, verkeerscentrum: { ok: true } } };
    assert.equal(buildActivity({ index: index([]), meta }, { warn: (m) => warnings.push(m) }), null);
    assert.match(warnings[0], /GIPOD/);
  });
});

describe('loadActivity', () => {
  const okFetch = (bodies) => async (url) => {
    const body = bodies[new URL(url).pathname.replace(/^\/v1\//, '')];
    if (body === undefined) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => body };
  };

  it('does nothing without a data address', async () => {
    let called = false;
    const result = await loadActivity({ dataBase: '', fetchImpl: async () => { called = true; }, warn: quiet });
    assert.equal(result, null);
    assert.equal(called, false);
  });

  it('reads index/all.json and meta.json under the data address', async () => {
    const meta = { sources: { gipod: { ok: true }, verkeerscentrum: { ok: true } } };
    const fetchImpl = okFetch({ 'index/all.json': index([row({ gemeente: 'Leuven', woonplaats: 'Heverlee' })]), 'meta.json': meta });
    const activity = await loadActivity({ dataBase: 'https://data.example.be/v1', fetchImpl, warn: quiet });
    assert.equal(isThinPage(woonplaats('Heverlee', 'Leuven'), activity), false);
    assert.equal(isThinPage(woonplaats('Kessel-Lo', 'Leuven'), activity), true);
  });

  it('returns null with a warning when the index cannot be fetched', async () => {
    const warnings = [];
    const activity = await loadActivity({ dataBase: 'https://data.example.be/v1/', fetchImpl: okFetch({ 'meta.json': {} }), warn: (m) => warnings.push(m) });
    assert.equal(activity, null);
    assert.match(warnings.join('\n'), /404/);
  });

  it('still judges places when only meta.json fails', async () => {
    const warnings = [];
    const fetchImpl = okFetch({ 'index/all.json': index([row({ gemeente: 'Leuven', woonplaats: 'Heverlee' })]) });
    const activity = await loadActivity({ dataBase: 'https://data.example.be/v1/', fetchImpl, warn: (m) => warnings.push(m) });
    assert.equal(isThinPage(woonplaats('Heverlee', 'Leuven'), activity), false);
    assert.equal(warnings.length, 1); // meta.json
  });
});

describe('generated pages', () => {
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const model0 = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
  // Two deelgemeenten with a page of their own (a place named like its gemeente has none).
  const [busy, empty] = model0.pages.filter((p) => p.kind === 'woonplaats').map((p) => p.entity);
  // Every gemeente has something (a quiet day leaves only a few gemeenten empty, see the guard below).
  const everyGemeente = model0.lists.gemeenten.map((g) => row({ id: `g-${g.slug}`, gemeente: g.naam }));
  const activity = buildActivity({ index: index([...everyGemeente, row({ gemeente: busy.gemeente, woonplaats: busy.naam })]), meta: null }, { warn: quiet });
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, activity, warn: quiet });
  const pageOf = (path) => model.byPath.get(path);
  const robotsOf = (html) => /<meta name="robots" content="([^"]+)">/.exec(html)?.[1];

  it('an empty woonplaats page gets noindex, follow and leaves the sitemap', () => {
    const page = pageOf(`/plaats/${empty.slug}/`);
    assert.equal(page.thin, true);
    assert.equal(page.sitemap, false);
    assert.equal(robotsOf(renderPage(page, model, templates)), 'noindex, follow');
  });

  it('a woonplaats with roadworks stays indexed', () => {
    const page = pageOf(`/plaats/${busy.slug}/`);
    assert.equal(page.thin, undefined);
    assert.equal(page.sitemap, true);
    assert.match(robotsOf(renderPage(page, model, templates)), /^index, follow/);
  });

  it('every motorway and ring page stays indexed; an N-road page without works leaves Google like a quiet place', () => {
    const roads = model.pages.filter((p) => p.type === 'road');
    const motorways = roads.filter((p) => ['E', 'A', 'R'].includes(p.entity.type));
    assert.equal(motorways.length, 12);
    for (const road of motorways) {
      assert.equal(road.sitemap, true, road.path);
      assert.equal(road.thin, undefined, road.path);
    }
    // The activity of this model has no row with a road number: every N-road is quiet, and without
    // a day in the memory it counts as long quiet.
    const nRoads = roads.filter((p) => p.entity.type === 'N');
    assert.equal(nRoads.length, 8);
    assert.ok(nRoads.every((p) => p.thin === true && p.sitemap === false));
    const html = renderPage(nRoads[0], model, templates);
    // noindex is enough for the ads: the ad policy loads none on a noindex page (ui/ad-policy.ts).
    assert.equal(robotsOf(html), 'noindex, follow');
  });

  it('an empty deelgemeente page that had roadworks within 14 days stays indexed, but without ads', () => {
    const path = `/plaats/${empty.slug}/`;
    const recent = buildModel({
      webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, activity, indexState: new Map([[path, '2026-10-15']]), now: new Date('2026-10-25T12:00:00Z'), warn: quiet,
    });
    const page = recent.byPath.get(path);
    assert.equal(page.thin, undefined);
    assert.equal(page.quiet, true);
    const html = renderPage(page, recent, templates);
    assert.match(robotsOf(html), /^index, follow/);
    assert.match(html, /<meta name="wegwerk-ads" content="off">/);
    // No question heading without answers under it: crawlers and reader views read hidden HTML too.
    assert.doesNotMatch(html, /id="road-questions"/);
    assert.doesNotMatch(renderPage(recent.byPath.get(`/plaats/${busy.slug}/`), recent, templates), /wegwerk-ads/);
    assert.doesNotMatch(renderPage(recent.byPath.get('/over/'), recent, templates), /wegwerk-ads/);
  });

  it('without data no page is quiet: an outage never switches ads off', () => {
    assert.equal(model0.counts.quiet, 0);
  });

  it('without data every page is indexable, as before', () => {
    assert.equal(model0.pages.filter((p) => p.thin).length, 0);
    assert.equal(model0.counts.thin, 0);
    assert.ok(model.counts.thin > 0);
  });

  it('does not believe data in which most gemeenten have nothing: then no page is thin', () => {
    const warnings = [];
    const broken = buildActivity({ index: index([row({ gemeente: busy.gemeente, woonplaats: busy.naam })]), meta: null }, { warn: quiet });
    const m = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, activity: broken, warn: (w) => warnings.push(w) });
    assert.equal(m.counts.thin, 0);
    assert.match(warnings.join('\n'), /gemeenten zouden zonder meldingen zijn/);
  });

  it('generate() leaves thin pages out of the sitemap and writes noindex into them', () => {
    const out = mkdtempSync(join(tmpdir(), 'wegwerk-gen-'));
    try {
      generate({ out, lists: LISTS, quiet: true, activity });
      const sitemap = readFileSync(join(out, 'sitemap.xml'), 'utf8');
      assert.ok(sitemap.includes(`/plaats/${busy.slug}/`));
      assert.ok(!sitemap.includes(`/plaats/${empty.slug}/`));
      assert.ok(existsSync(join(out, 'plaats', empty.slug, 'index.html')), 'the thin page itself is still written');
      assert.match(readFileSync(join(out, 'plaats', empty.slug, 'index.html'), 'utf8'), /<meta name="robots" content="noindex, follow">/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('entity pages carry no templated FAQPage markup; the FAQ page itself still does', () => {
    for (const type of ['road', 'place']) {
      const page = model.pages.find((p) => p.type === type);
      assert.ok(!renderPage(page, model, templates).includes('"FAQPage"'), `${type} page still has FAQPage JSON-LD`);
    }
    const faq = pageOf('/veelgestelde-vragen/');
    assert.ok(renderPage(faq, model, templates).includes('"FAQPage"'));
  });
});
