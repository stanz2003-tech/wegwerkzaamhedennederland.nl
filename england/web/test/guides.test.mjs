/**
 * The guides under /help/ (content/help-*.md): real articles with an author and a date, reachable
 * from the menu and the footer of every page. An AdSense reviewer looks for exactly this.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';

import { matchRoute } from '../scripts/dev-pages-plugin.mjs';
import { stripMarkdown } from '../scripts/lib/markdown.mjs';
import { GUIDE_ROUTES, renderPage } from '../scripts/lib/pages.mjs';
import { model as buildTestModel, render, templates } from './helpers/gen.mjs';

const warnings = [];
const model = buildTestModel({ warn: (w) => warnings.push(w) });
const html = (path) => render(model, path);
const ldGraph = (doc) => JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(doc)[1])['@graph'];

/** Words a reader sees, without markup: a guide is a guide, not a stub. */
const wordCount = (slug) => stripMarkdown(model.content.get(slug).body).split(/\s+/).filter(Boolean).length;

describe('guides', () => {
  it('every guide, the guide index and the change log are built and in the sitemap', () => {
    assert.ok(GUIDE_ROUTES.length >= 4);
    for (const path of ['/help/', '/whats-new/', ...GUIDE_ROUTES.map((g) => g.path)]) {
      const page = model.byPath.get(path);
      assert.ok(page, `${path} is not generated`);
      assert.equal(page.sitemap, true, path);
      assert.match(html(path), /<meta name="robots" content="index, follow/, path);
    }
    assert.equal(warnings.filter((w) => /help|whats-new/.test(w)).length, 0, warnings.join('\n'));
  });

  it('each guide is a real article of at least 800 words, with a date', () => {
    for (const g of GUIDE_ROUTES) {
      assert.ok(wordCount(g.slug) >= 800, `${g.slug}: ${wordCount(g.slug)} words`);
      assert.match(String(model.content.get(g.slug).data.updated), /^\d{4}-\d{2}-\d{2}$/, g.slug);
    }
  });

  it('a guide sits under Help in the breadcrumbs and names its author', () => {
    const doc = html(GUIDE_ROUTES[0].path);
    assert.match(doc, /<a href="\/help\/">Help<\/a>/);
    const article = ldGraph(doc).find((n) => n['@type'] === 'Article');
    assert.ok(article, 'Article JSON-LD');
    assert.equal(article.inLanguage, 'en-GB');
    if (model.site.owner?.name) {
      assert.deepEqual(article.author, { '@type': 'Person', name: model.site.owner.name });
      assert.ok(doc.includes(`<p class="page-head__meta">By ${model.site.owner.name} · Last updated:`), 'a visible byline with the same name');
    }
    assert.doesNotMatch(html('/about/'), /page-head__meta">By /, 'only guides carry a byline');
    assert.equal(article.mainEntityOfPage, `${model.site.url}${GUIDE_ROUTES[0].path}`);
    const crumbs = ldGraph(doc).find((n) => n['@type'] === 'BreadcrumbList').itemListElement.map((i) => i.name);
    assert.deepEqual(crumbs.slice(0, 2), ['Map', 'Help']);
  });

  it('without an owner name the guide is attributed to the site', () => {
    const anon = { ...model, site: { ...model.site, owner: { name: '' } } };
    const doc = renderPage(model.byPath.get(GUIDE_ROUTES[0].path), anon, templates);
    const article = ldGraph(doc).find((n) => n['@type'] === 'Article');
    assert.equal(article.author['@type'], 'Organization');
    assert.doesNotMatch(doc, /page-head__meta">By /, 'no byline without a name');
  });

  it('the help page links every guide, and every page links Help and What\'s new in its footer', () => {
    const index = html('/help/');
    for (const g of GUIDE_ROUTES) assert.ok(index.includes(`href="${g.path}"`), g.path);
    for (const path of ['/about/', '/road/m25/', '/road-closures/', '/area/kent/']) {
      const footer = /<footer[\s\S]*<\/footer>/.exec(html(path))?.[0] ?? '';
      assert.match(footer, /<a href="\/help\/">Help<\/a>/, path);
      assert.match(footer, /<a href="\/whats-new\/">What's new<\/a>/, path);
    }
  });

  it('no guide leaves a template variable or an internal link to a page that does not exist', () => {
    for (const path of ['/help/', '/whats-new/', ...GUIDE_ROUTES.map((g) => g.path)]) {
      const doc = html(path);
      assert.doesNotMatch(doc, /\{\{|undefined/, path);
      const article = doc.slice(doc.indexOf('<article'), doc.indexOf('</article>'));
      for (const [, href] of article.matchAll(/href="(\/[^"#?]*)"/g)) {
        if (href === '/' || /^\/(road|area|roadworks|region|street)\//.test(href)) continue;
        assert.ok(model.byPath.has(href), `${path} links to ${href}`);
      }
    }
  });

  it('the dev server serves the guides and redirects a missing slash', () => {
    const path = GUIDE_ROUTES[0].path;
    assert.deepEqual(matchRoute(path), { path });
    assert.deepEqual(matchRoute(path.slice(0, -1)), { redirect: path });
    assert.deepEqual(matchRoute('/help/'), { path: '/help/' });
    assert.deepEqual(matchRoute('/help/does-not-exist/'), { notFound: true });
  });
});

describe('the menu leads to Help', () => {
  it('"Help" in the main menu of the generated pages opens /help/', () => {
    const header = readFileSync(new URL('../templates/partials/header.html', import.meta.url), 'utf8');
    const nav = /<nav class="topbar__nav"[\s\S]*?<\/nav>/.exec(header)?.[0] ?? '';
    assert.match(nav, /<a href="\/help\/">Help<\/a>/);
    assert.doesNotMatch(nav, /#help/);
  });
});
