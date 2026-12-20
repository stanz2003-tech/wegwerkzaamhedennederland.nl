/**
 * This site was copied from its Dutch sister, wegwerkzaamhedennederland.nl. A leftover of that site
 * ("NDW", "Rijkswaterstaat", a link to /bruggen/) on a Flemish page is wrong information, and an
 * AdSense reviewer reads it as a site that was not made for its readers. These tests scan what
 * the generator writes (every page of a build on the fixture registries), the templates and the
 * content files.
 *
 * Also pinned: the word "wegwerkzaamheden" is Dutch-Dutch. In Flanders people say "wegenwerken",
 * so it only appears as the name of the site, never in running text, a title or a heading.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PAGE_TYPES, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};

/** Sources, products and words that only exist in the Netherlands. */
const DUTCH_ONLY = [
  /\bNDW\b/, /Nationaal Dataportaal/i, /Rijkswaterstaat/i, /\bRWS\b/, /\bPDOK\b/, /Kadaster/i, /\bANWB\b/, /Melvin/i,
  /rijksweg/i, /provinciale weg/i, /\bBRT\b/, /0800-8002/,
  /Noord-Brabant|Gelderland|Zuid-Holland|Noord-Holland|Overijssel|Friesland|Drenthe|Flevoland|Zeeland\b/,
];
/** Page types the Belgian site does not have. */
const REMOVED_LINKS = /href="\/(?:brug|tunnel|bruggen)(?:\/|")/;
const SISTER_SITE = 'wegwerkzaamhedennederland.nl';
const SITE_NAME = /Wegwerkzaamheden België|wegwerkzaamhedenbelgie\.be/g;

const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
/**
 * The footer line that links the sister sites for the other countries (web/test/sister-sites.test.mjs,
 * 20 Dec 2026) names the Dutch site on purpose; every check below reads the page without it.
 */
const SISTERS_LINE = /<p class="footer__sisters">[\s\S]*?<\/p>/;
const withoutSisters = (html) => html.replace(SISTERS_LINE, '');
const rendered = model.pages.map((page) => ({ path: page.path, type: page.type, html: withoutSisters(renderPage(page, model, templates)) }));

/** The text a reader sees: no scripts, no markup, no attribute values. */
const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** Around a match, for the failure message. */
const around = (text, index) => text.slice(Math.max(0, index - 60), index + 80);

function sourceFiles() {
  const out = [];
  for (const dir of ['templates', join('templates', 'partials'), 'content']) {
    const abs = join(WEB_ROOT, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      if (/\.(html|md)$/.test(name)) out.push({ path: join(dir, name), text: withoutSisters(readFileSync(join(abs, name), 'utf8')) });
    }
  }
  return out;
}

describe('no leftovers of the Dutch site', () => {
  it('every page has the sister-site line in its footer, and nothing else in it', () => {
    for (const { path, html } of model.pages.map((page) => ({ path: page.path, html: renderPage(page, model, templates) }))) {
      const line = SISTERS_LINE.exec(html)?.[0] ?? '';
      assert.match(line, /href="https:\/\/www\.wegwerkzaamhedennederland\.nl\/"/, path);
      assert.equal(visible(line).trim(), 'Ook beschikbaar: Wegwerkzaamheden Nederland · Roadworks England', path);
    }
  });

  it('the build has the page types of the Belgian site, and only those', () => {
    assert.deepEqual([...PAGE_TYPES].sort(), ['list', 'place', 'province', 'road', 'static', 'street']);
    assert.ok(rendered.length >= 90, `${rendered.length} pages`);
    for (const dead of ['bridge.html', join('partials', 'stroom-tip.html')]) {
      assert.equal(existsSync(join(WEB_ROOT, 'templates', dead)), false, `templates/${dead} is gone`);
    }
  });

  it('no generated page names a Dutch-only source, product or province', () => {
    for (const { path, html } of rendered) {
      for (const re of DUTCH_ONLY) {
        const m = re.exec(html);
        assert.equal(m, null, m ? `${path}: "${around(html, m.index)}"` : '');
      }
    }
  });

  it('no template or content file names one either', () => {
    for (const { path, text } of sourceFiles()) {
      for (const re of DUTCH_ONLY) {
        const m = re.exec(text);
        assert.equal(m, null, m ? `${path}: "${around(text, m.index)}"` : '');
      }
    }
  });

  it('nothing links to a bridge, tunnel or bridge-list page, and the sitemap paths have none', () => {
    for (const { path, html } of rendered) assert.doesNotMatch(html, REMOVED_LINKS, path);
    for (const { path, text } of sourceFiles()) assert.doesNotMatch(text, REMOVED_LINKS, path);
    for (const page of model.pages) assert.doesNotMatch(page.path, /^\/(?:brug|tunnel|bruggen)\//, page.path);
    for (const r of model.redirects) assert.doesNotMatch(r.to, /^\/(?:brug|tunnel|bruggen)\//);
  });

  it('the Dutch sister site is linked from /over/ only, as the maker\'s other site', () => {
    const linking = rendered.filter(({ html }) => html.includes(SISTER_SITE)).map(({ path }) => path);
    assert.deepEqual(linking, ['/over/']);
    for (const { path, text } of sourceFiles()) {
      if (text.includes(SISTER_SITE)) assert.equal(path, join('content', 'over.md'), path);
    }
  });

  it('"Nederland" only says where the publisher lives', () => {
    const allowed = new Set(['/over/', '/colofon/', '/contact/', '/privacy/']);
    for (const { path, html } of rendered) {
      const text = visible(html);
      if (!/Nederland/.test(text)) continue;
      assert.ok(allowed.has(path), `${path}: "${around(text, text.indexOf('Nederland'))}"`);
      for (const m of text.matchAll(/[^.]*Nederland[^.]*\./g)) {
        assert.match(m[0], /Almkerk, Nederland|woont in Nederland/, `${path}: "${m[0].trim()}"`);
      }
    }
  });
});

describe('"wegwerkzaamheden" is the name of the site, not a word on it', () => {
  it('never in a title, a description or a heading', () => {
    for (const { path, html } of rendered) {
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
      const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? '';
      assert.doesNotMatch(title, /wegwerkzaamheden/i, `${path}: ${title}`);
      assert.doesNotMatch(description, /wegwerkzaamheden/i, `${path}: ${description}`);
      for (const m of html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/g)) assert.doesNotMatch(m[2], /wegwerkzaamheden/i, `${path}: ${m[2]}`);
    }
  });

  it('in the text of a page only as "Wegwerkzaamheden België", the long name', () => {
    for (const { path, html } of rendered) {
      // The header shows the name as two words in two elements: "Wegwerkzaamheden" "België".
      const text = visible(html).replace(/Wegwerkzaamheden\s+België/g, 'Wegwerkzaamheden België').replace(SITE_NAME, '').replace(SISTER_SITE, '');
      const m = /wegwerkzaamheden/i.exec(text);
      assert.equal(m, null, m ? `${path}: "${around(text, m.index)}"` : '');
    }
  });

  it('the long name stands in the header, the short name ends a title', () => {
    const over = rendered.find((p) => p.path === '/over/').html;
    assert.match(over, /<span class="brand__word">Wegwerkzaamheden<\/span>\s*<span class="brand__sub">België<\/span>/);
    assert.equal(model.site.name, 'Wegwerk België');
    for (const { path, html } of rendered) {
      const title = /<title>([^<]*)<\/title>/.exec(html)[1];
      if (title.includes('|')) assert.match(title, / \| Wegwerk België$/, `${path}: ${title}`);
    }
  });
});

describe('written for Flanders', () => {
  it('every page says nl-BE, and the Open Graph locale is nl_BE', () => {
    for (const { path, html } of rendered) {
      assert.match(html, /<html lang="nl-BE">/, path);
      assert.match(html, /<meta property="og:locale" content="nl_BE">/, path);
    }
  });

  it('never claims to be official, and says so in the footer of every page', () => {
    for (const { path, html } of rendered) {
      const text = visible(html);
      assert.match(text, /privé-initiatief en geen officiële bron/, path);
      assert.doesNotMatch(text, /officiële (?:site|website|kaart|app) van/i, path);
    }
  });

  it('"nothing reported" never reads as a promise', () => {
    for (const { path, type, html } of rendered) {
      if (type !== 'road' && type !== 'place') continue;
      const empty = /data-empty="([^"]*)"/.exec(html)?.[1] ?? '';
      assert.match(empty, /Dat is geen garantie/, path);
    }
  });

  it('no page prints a phone number or an e-mail address of someone else', () => {
    for (const { path, html } of rendered) {
      const text = visible(html);
      const mails = [...text.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)].map((m) => m[0]).filter((m) => !m.endsWith('@wegwerkzaamhedenbelgie.be'));
      assert.deepEqual(mails, [], path);
      assert.doesNotMatch(text, /(?:\+32|\b0[1-9])[ ./]?\d{1,3}(?:[ ./]?\d{2}){2,3}\b/, path);
    }
  });
});
