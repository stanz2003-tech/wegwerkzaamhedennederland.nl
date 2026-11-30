/**
 * "Bewaar deze plek" (2026-11-30, docs/groei-onderzoek-2026-11.md §2.5): almost every visit is a
 * first visit from Google, and someone who drives the same route every day does not come back by
 * himself. A road, place, bridge or tunnel page can be saved in the browser (localStorage, like
 * the theme; no account, nothing sent to us), and every text page and the map then show "Jouw
 * plekken" with a link to each, without a layout shift: an inline script in the head reserves the
 * row before the first paint.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { PAGE_TYPES, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { savedPlaces } from './helpers/src.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const read = (...p) => readFileSync(join(WEB_ROOT, ...p), 'utf8');
const { parseSaved, serializeSaved, toggleSaved, isSaved, otherSaved, chipClass, SAVED_KEY, MAX_SAVED } = savedPlaces;

const a28 = { href: '/weg/a28/', name: 'A28', badge: 'a' };
const almkerk = { href: '/plaats/almkerk/', name: 'Almkerk' };
const coen = { href: '/tunnel/coentunnel/', name: 'Coentunnel' };

describe('the saved list', () => {
  it('reads back what was written, newest first', () => {
    const list = toggleSaved(toggleSaved([], a28), almkerk);
    assert.deepEqual(list.map((p) => p.href), ['/plaats/almkerk/', '/weg/a28/']);
    assert.deepEqual(parseSaved(serializeSaved(list)), list);
  });

  it('saving again removes it; the input list is never changed', () => {
    const one = toggleSaved([], a28);
    const none = toggleSaved(one, a28);
    assert.deepEqual(none, []);
    assert.equal(one.length, 1, 'immutable');
    assert.ok(isSaved(one, '/weg/a28/'));
    assert.ok(!isSaved(none, '/weg/a28/'));
  });

  it(`keeps at most ${MAX_SAVED}, dropping the oldest`, () => {
    let list = [];
    for (let i = 1; i <= MAX_SAVED + 2; i++) list = toggleSaved(list, { href: `/weg/a${i}/`, name: `A${i}`, badge: 'a' });
    assert.equal(list.length, MAX_SAVED);
    assert.equal(list[0].href, `/weg/a${MAX_SAVED + 2}/`);
    assert.ok(!isSaved(list, '/weg/a1/'));
  });

  it('trusts nothing it reads: bad JSON, foreign links and odd fields are dropped', () => {
    assert.deepEqual(parseSaved(null), []);
    assert.deepEqual(parseSaved('{nope'), []);
    assert.deepEqual(parseSaved('{"href":"/weg/a2/"}'), []);
    const raw = JSON.stringify([
      a28,
      { href: 'javascript:alert(1)', name: 'x' },
      { href: 'https://example.com/weg/a2/', name: 'x' },
      { href: '/weg/../admin/', name: 'x' },
      { href: '/weg/a28/', name: 'A28 again' },
      { href: '/gemeente/utrecht/', name: '' },
      { href: '/gemeente/utrecht/', name: 'Utrecht', badge: '<b>' },
      coen,
    ]);
    assert.deepEqual(parseSaved(raw), [a28, { href: '/gemeente/utrecht/', name: 'Utrecht' }, coen]);
    assert.equal(parseSaved(JSON.stringify([{ href: '/weg/a2/', name: 'x'.repeat(200) }]))[0].name.length, 60);
  });

  it('the row leaves out the page you are on', () => {
    const list = [a28, almkerk, coen];
    assert.deepEqual(otherSaved(list, '/weg/a28/').map((p) => p.name), ['Almkerk', 'Coentunnel']);
    assert.deepEqual(otherSaved(list, '/').length, 3);
  });

  it('a road looks like its road sign, a place or a bridge like a chip', () => {
    assert.equal(chipClass(a28), 'badge badge--a');
    assert.equal(chipClass(almkerk), 'chip chip--gemeente');
    assert.equal(chipClass(coen), 'chip chip--gemeente');
  });
});

describe('the pages', () => {
  const quiet = () => {};
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, warn: quiet });
  const html = (path) => renderPage(model.byPath.get(path), model, templates);
  const button = (doc) => /<button[^>]*data-save-place[^>]*>/.exec(doc)?.[0] ?? '';

  it('road, place and bridge pages have the button in their head, with what to save', () => {
    assert.match(button(html('/weg/a2/')), /data-name="A2" data-badge="a"/);
    assert.match(button(html('/gemeente/utrecht/')), /data-name="Utrecht"/);
    const bridge = [...model.byPath.keys()].find((p) => p.startsWith('/brug/'));
    assert.match(button(html(bridge)), /data-name="[^"]+"/);
    for (const path of ['/weg/a2/', '/gemeente/utrecht/', bridge]) {
      const doc = html(path);
      assert.match(button(doc), /aria-pressed="false"/);
      assert.match(button(doc), /class="btn btn--secondary save-place"/, 'a --touch target');
      const at = doc.indexOf('data-save-place');
      assert.ok(at > doc.indexOf('<h1') && at < doc.indexOf('</header>', doc.indexOf('<h1')), `${path}: in the head of the page`);
    }
  });

  it('text pages carry the "Jouw plekken" row under the crumbs; the map in its panel', () => {
    const row = /<nav class="saved-places[^"]*" id="saved-places" aria-labelledby="saved-places-title">/;
    for (const path of ['/weg/a2/', '/gemeente/utrecht/', '/dit-weekend/', '/provincie/utrecht/']) {
      const doc = html(path);
      assert.match(doc, row, path);
      assert.ok(doc.indexOf('id="saved-places"') > doc.indexOf('class="crumbs"'), `${path}: under the crumbs`);
    }
    assert.match(read('index.html'), row);
  });

  // Review 2026-11-30: a head script that counted any object reserved an empty row for a stored
  // value the page script then threw away, and the page shifted when the row went again.
  it('the head script counts only what the page script would show', () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(read('templates', 'partials', 'head-theme.html'))[1];
    const run = (stored, pathname) => {
      const html = { dataset: {} };
      const localStorage = { getItem: (k) => (k === SAVED_KEY ? stored : null) };
      new Function('localStorage', 'document', 'location', script)(localStorage, { documentElement: html }, { pathname });
      return html.dataset.saved;
    };
    assert.equal(run(JSON.stringify([{ href: 'x' }, { href: '/weg/a2/' }, { href: 'javascript:1', name: 'x' }]), '/'), undefined);
    assert.equal(run(JSON.stringify([a28, almkerk]), '/weg/a28'), '1', 'this page, also without its trailing slash, does not count');
    assert.equal(run('{nope', '/'), undefined);
    const many = Array.from({ length: 9 }, (_, i) => ({ href: `/weg/a${i + 1}/`, name: `A${i + 1}` }));
    assert.equal(run(JSON.stringify(many), '/'), String(MAX_SAVED));
    const savedPart = script.slice(script.indexOf('try{var s='), script.lastIndexOf('})();'));
    assert.ok(savedPart.length > 100 && read('index.html').includes(savedPart), 'the map counts the same way');
  });

  it('the head reserves the row before the first paint, with the same key the script writes', () => {
    for (const source of [read('templates', 'partials', 'head-theme.html'), read('index.html')]) {
      assert.ok(source.includes(`localStorage.getItem('${SAVED_KEY}')`), 'reads the saved list');
      assert.match(source, /dataset\.saved/);
    }
    const css = read('src', 'styles', 'pages.css') + read('src', 'styles', 'panel.css');
    assert.match(css, /\.saved-places\s*\{[^}]*display:\s*none/);
    assert.match(css, /:root\[data-saved\]\s+\.saved-places\s*\{[^}]*display:\s*flex/);
  });

  it('the cookie and privacy pages name what is stored', () => {
    assert.ok(read('content', 'cookies.md').includes(`\`${SAVED_KEY}\``));
    assert.match(read('content', 'privacy.md'), /bewaarde plekken/i);
  });
});
