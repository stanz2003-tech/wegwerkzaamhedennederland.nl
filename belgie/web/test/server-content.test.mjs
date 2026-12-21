/**
 * What the generated HTML holds for readers that run no script (search engines, AI crawlers):
 * the snapshot of road and place pages, no hidden "Geen meldingen" text, and one page per
 * gemeente name (the deelgemeente that carries the same name redirects).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildRedirects, generate } from '../scripts/gen-pages.mjs';
import { PAGE_TYPES, buildEntityManifest, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};

const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);

/** Visible text: tags (and their attributes) out, as a crawler that runs no script reads it. */
const visibleText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

const fakeSnapshot = (page) => ({
  answerHtml: '<section class="answer"><h2 class="answer__headline">Dicht in één richting bij Teststraat</h2></section>',
  listHtml: `<p class="entity-snapshot__stamp">Stand van di 20 okt 06:41: 3 meldingen.</p><a class="item">Teststraat · ${page.entity.naam ?? page.entity.road}</a>`,
  count: 3,
  headline: 'Dicht in één richting bij Teststraat',
  questionsHtml:
    page.type === 'road'
      ? '<dl class="road-questions__list"><div><dt>Is de E40 vandaag afgesloten?</dt><dd>Ja.</dd></div></dl>'
      : `<dl class="road-questions__list"><div><dt>Is er morgen een weg dicht in ${page.entity.naam}?</dt><dd>Nee.</dd></div></dl>`,
  asOf: 'di 20 okt 06:41',
});

describe('the snapshot in the HTML', () => {
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, snapshotFor: fakeSnapshot, warn: quiet });
  const html = (path) => renderPage(model.byPath.get(path), model, templates);

  it('a gemeente page carries the answer, the stamp and the streets as text', () => {
    const text = visibleText(html('/gemeente/leuven/'));
    assert.match(text, /Dicht in één richting bij Teststraat/);
    assert.match(text, /Stand van di 20 okt 06:41: 3 meldingen\./);
    assert.match(text, /Teststraat · Leuven/);
    assert.match(html('/gemeente/leuven/'), /<div id="entity-list" class="entity-list" data-snapshot>/);
  });

  it('a road page carries the question block, visible', () => {
    const page = html('/weg/e40/');
    assert.match(page, /<section class="road-questions" id="road-questions" aria-labelledby="rq-title">/);
    assert.match(visibleText(page), /Is de E40 afgesloten\? Is de E40 vandaag afgesloten\? Ja\./);
  });

  it('a place page carries its own question block: today, tomorrow, the weekend', () => {
    const page = html('/gemeente/leuven/');
    assert.match(page, /<section class="road-questions" id="road-questions" aria-labelledby="rq-title">/);
    assert.match(visibleText(page), /Is er iets afgesloten in Leuven\? Is er morgen een weg dicht in Leuven\? Nee\./);
    assert.match(visibleText(html('/plaats/heverlee/')), /Is er iets afgesloten in Heverlee\?/);
  });

  // 2026-12-21, as on the Dutch site: an empty page carried the question heading with nothing under it.
  it('without a snapshot the page renders as before: skeleton slot, and no question heading without answers', () => {
    const plain = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
    const page = renderPage(plain.byPath.get('/weg/e40/'), plain, templates);
    assert.match(page, /class="forecast-pending"/);
    assert.doesNotMatch(page, /id="road-questions"|rq-title/);
    // No rows from the build: only the ad slot that lives in the list (ui/entity-list.ts keeps it there).
    assert.match(page, /<div id="entity-list" class="entity-list"><div class="ad-slot ad-slot--article ad-slot--feed" data-ad-slot="feed" data-list-break aria-hidden="true"><\/div><\/div>/);
  });
});

describe('no template text repeated on every page (AdSense: "low value content")', () => {
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
  const pick = (pred) => model.pages.find(pred);

  for (const [label, page] of [
    ['road', model.byPath.get('/weg/e40/')],
    ['gemeente', pick((p) => p.kind === 'gemeente')],
    ['woonplaats', pick((p) => p.kind === 'woonplaats')],
  ]) {
    it(`${label}: the reading guide is one link to the uitleg, not the same paragraphs again`, () => {
      const text = visibleText(renderPage(page, model, templates));
      assert.doesNotMatch(text, /Zo lees je dit overzicht|De rode badge geeft aan/);
      assert.doesNotMatch(text, /Hoe actueel is/, 'the stamp on the page says how fresh it is');
      assert.match(renderPage(page, model, templates), /href="\/uitleg\/meldingen-lezen\/"/);
      const refreshes = text.match(/elke \d+ minuten/g) ?? [];
      assert.ok(refreshes.length <= 1, `${label}: the refresh rate is said ${refreshes.length} times`);
    });
  }
});

describe('no hidden "nothing here" text', () => {
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
  const pick = (pred) => model.pages.find(pred);

  for (const [label, page] of [
    ['road', pick((p) => p.type === 'road')],
    ['gemeente', pick((p) => p.kind === 'gemeente')],
    ['woonplaats', pick((p) => p.kind === 'woonplaats')],
    ['list', model.byPath.get('/afsluitingen/')],
  ]) {
    it(`${label}: the empty-state text is only in data-empty, for the script`, () => {
      const html = renderPage(page, model, templates);
      const text = visibleText(html);
      assert.doesNotMatch(text, /Geen meldingen|Niets gemeld/);
      const attr = /id="(?:entity|list)-empty" class="entity-empty" hidden data-empty="([^"]+)"><\/div>/.exec(html);
      assert.ok(attr, 'the empty state waits in data-empty');
      assert.match(attr[1], /^&lt;p&gt;&lt;strong&gt;/);
    });
  }
});

describe('one page per gemeente name', () => {
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });

  it('the only woonplaats of a gemeente with the same name has no page but a 301', () => {
    assert.equal(model.byPath.has('/plaats/lommel/'), false);
    assert.ok(model.byPath.has('/gemeente/lommel/'));
    assert.deepEqual(model.redirects.find((r) => r.from === '/plaats/lommel/'), { from: '/plaats/lommel/', to: '/gemeente/lommel/' });
    // One redirect per place that carries the name of its gemeente, and no other.
    const gemeenteName = new Map(model.lists.gemeenten.map((g) => [g.code, g.naam]));
    const sameName = model.lists.woonplaatsen.filter((w) => gemeenteName.get(w.gemeenteCode) === w.naam);
    assert.ok(sameName.length >= 4, `${sameName.length} places named like their gemeente in the fixtures`);
    assert.deepEqual(model.redirects.map((r) => r.from).sort(), sameName.map((w) => `/plaats/${w.slug}/`).sort());
  });

  // The Dutch site kept such a place (Aalten in Aalten) next to its gemeente page. Here it
  // redirects too: "wegenwerken Gent" means the city, and "Gent (deelgemeente)" next to "Gent"
  // would be two pages competing for one search. The other deelgemeenten keep their page.
  it('a gemeente with several deelgemeenten redirects the one with its name too (Gent)', () => {
    assert.equal(model.byPath.has('/plaats/gent/'), false);
    assert.deepEqual(model.redirects.find((r) => r.from === '/plaats/gent/'), { from: '/plaats/gent/', to: '/gemeente/gent/' });
    for (const slug of ['ledeberg', 'drongen', 'gentbrugge']) {
      assert.ok(model.byPath.has(`/plaats/${slug}/`), slug);
      assert.equal(model.redirects.some((r) => r.from === `/plaats/${slug}/`), false, slug);
    }
    // A fusion gemeente has no place of its own name: nothing to redirect.
    assert.ok(model.byPath.has('/gemeente/tielt-winge/'));
    assert.equal(model.redirects.some((r) => r.to === '/gemeente/tielt-winge/'), false);
  });

  it('no page links to a redirected woonplaats; the map manifest still knows it', () => {
    const redirected = new Set(model.redirects.map((r) => r.from));
    for (const path of ['/gemeente/lommel/', '/gemeente/gent/', '/plaats/ledeberg/', '/plaatsen/', '/weg/e40/', '/provincie/oost-vlaanderen/']) {
      const doc = renderPage(model.byPath.get(path), model, templates);
      for (const [, href] of doc.matchAll(/href="(\/plaats\/[^"#?]+)"/g)) assert.equal(redirected.has(href), false, `${path} links to ${href}`);
    }
    const manifest = buildEntityManifest(model).woonplaatsen;
    assert.ok(manifest.some((w) => w.slug === 'lommel'));
    assert.ok(manifest.some((w) => w.slug === 'gent'));
  });

  it('_redirects has both spellings with 301', () => {
    assert.equal(
      buildRedirects([{ from: '/plaats/x/', to: '/gemeente/x/' }]),
      '# Generated by web/scripts/gen-pages.mjs – do not edit.\n/plaats/x/ /gemeente/x/ 301\n/plaats/x /gemeente/x/ 301\n',
    );
  });

  it('generate() writes _redirects and index-state.json', () => {
    const out = mkdtempSync(join(tmpdir(), 'wegwerk-gen-'));
    try {
      generate({ out, lists: LISTS, sample: true, quiet: true });
      assert.match(readFileSync(join(out, '_redirects'), 'utf8'), /^\/plaats\/lommel\/ \/gemeente\/lommel\/ 301$/m);
      assert.match(readFileSync(join(out, '_redirects'), 'utf8'), /^\/plaats\/gent \/gemeente\/gent\/ 301$/m);
      assert.ok(existsSync(join(out, 'index-state.json')));
      assert.equal(JSON.parse(readFileSync(join(out, 'index-state.json'), 'utf8')).v, 1);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
