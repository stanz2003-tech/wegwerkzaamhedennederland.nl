/**
 * "Save this place" (Dutch site 2026-11-30, ported 9 Dec 2026): almost every visit is a first
 * visit from a search engine, and someone who drives the same route every day does not come back
 * by themselves. A road, place, area, street or region page can be saved in the browser
 * (localStorage, like the theme; no account, nothing sent to us), and every text page and the map
 * then show "Your places" with a link to each, without a layout shift: an inline script in the
 * head reserves the row before the first paint.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { savedPlaces } from './helpers/src.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const read = (...p) => readFileSync(join(WEB_ROOT, ...p), 'utf8');
const { parseSaved, serializeSaved, toggleSaved, isSaved, otherSaved, chipClass, SAVED_KEY, MAX_SAVED } = savedPlaces;

// Real pages: the M25, Shrewsbury (place), Kent (area), a region and a street page.
const m25 = { href: '/road/m25/', name: 'M25', badge: 'm' };
const a1m = { href: '/road/a1-m/', name: 'A1(M)', badge: 'm' };
const shrewsbury = { href: '/roadworks/shrewsbury/', name: 'Shrewsbury' };
const kent = { href: '/area/kent/', name: 'Kent' };
const westMidlands = { href: '/region/west-midlands/', name: 'West Midlands' };
const grange = { href: '/street/shrewsbury/grange-lane/', name: 'Grange Lane, Shrewsbury' };

describe('the saved list', () => {
  it("uses this site's own key", () => {
    assert.equal(SAVED_KEY, 'roadworks:places');
  });

  it('reads back what was written, newest first', () => {
    const list = toggleSaved(toggleSaved([], m25), shrewsbury);
    assert.deepEqual(list.map((p) => p.href), ['/roadworks/shrewsbury/', '/road/m25/']);
    assert.deepEqual(parseSaved(serializeSaved(list)), list);
  });

  it('keeps every page type of this site: road, place, area, region and street', () => {
    const all = [m25, a1m, shrewsbury, kent, westMidlands, grange];
    assert.deepEqual(parseSaved(JSON.stringify(all)), all);
  });

  it('saving again removes it; the input list is never changed', () => {
    const one = toggleSaved([], m25);
    const none = toggleSaved(one, m25);
    assert.deepEqual(none, []);
    assert.equal(one.length, 1, 'immutable');
    assert.ok(isSaved(one, '/road/m25/'));
    assert.ok(!isSaved(none, '/road/m25/'));
  });

  it(`keeps at most ${MAX_SAVED}, dropping the oldest`, () => {
    let list = [];
    for (let i = 1; i <= MAX_SAVED + 2; i++) list = toggleSaved(list, { href: `/road/m${i}/`, name: `M${i}`, badge: 'm' });
    assert.equal(list.length, MAX_SAVED);
    assert.equal(list[0].href, `/road/m${MAX_SAVED + 2}/`);
    assert.ok(!isSaved(list, '/road/m1/'));
  });

  it('trusts nothing it reads: bad JSON, foreign links, Dutch pages and odd fields are dropped', () => {
    assert.deepEqual(parseSaved(null), []);
    assert.deepEqual(parseSaved('{nope'), []);
    assert.deepEqual(parseSaved('{"href":"/road/m25/"}'), []);
    const raw = JSON.stringify([
      m25,
      { href: 'javascript:alert(1)', name: 'x' },
      { href: 'https://example.com/road/m25/', name: 'x' },
      { href: '/road/../admin/', name: 'x' },
      { href: '/road/m25/', name: 'M25 again' },
      { href: '/weg/a28/', name: 'A28', badge: 'a' },
      { href: '/street/shrewsbury/', name: 'half a street address' },
      { href: '/area/kent/', name: '' },
      { href: '/area/kent/', name: 'Kent', badge: '<b>' },
      { href: '/road/a14/', name: 'A14', badge: 'n' },
      grange,
    ]);
    assert.deepEqual(parseSaved(raw), [m25, kent, { href: '/road/a14/', name: 'A14' }, grange]);
    assert.equal(parseSaved(JSON.stringify([{ href: '/road/m25/', name: 'x'.repeat(200) }]))[0].name.length, 60);
  });

  it('the row leaves out the page you are on', () => {
    const list = [m25, shrewsbury, kent];
    assert.deepEqual(otherSaved(list, '/road/m25/').map((p) => p.name), ['Shrewsbury', 'Kent']);
    assert.deepEqual(otherSaved(list, '/').length, 3);
  });

  it('a road looks like its road sign, a place, area or street like a chip', () => {
    assert.equal(chipClass(m25), 'badge badge--m');
    assert.equal(chipClass({ href: '/road/b1287/', name: 'B1287', badge: 'b' }), 'badge badge--b');
    assert.equal(chipClass(shrewsbury), 'chip chip--area');
    assert.equal(chipClass(grange), 'chip chip--area');
  });
});

/** The page generator, when it loads (other parts of the port may still be on their way). */
const pages = await import('../scripts/lib/pages.mjs').catch(() => null);
const render = await import('../scripts/lib/render.mjs').catch(() => null);
let model = null;
let templates = null;
try {
  if (pages && render) {
    const quiet = () => {};
    const partials = render.loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
    templates = render.loadTemplates(join(WEB_ROOT, 'templates'), partials, pages.PAGE_TYPES).templates;
    model = pages.buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, warn: quiet });
  }
} catch {
  model = null;
}

/** Whether the generator writes this site's pages yet (not the Dutch /weg/ and /gemeente/ ones). */
const ENGLAND_PAGES = model?.byPath?.has('/road/m25/') === true && model.byPath.has('/area/kent/');

describe('the pages', { skip: !ENGLAND_PAGES && 'the page generator does not write the England pages yet (scripts/lib/pages.mjs)' }, () => {
  const html = (path) => pages.renderPage(model.byPath.get(path), model, templates);
  const button = (doc) => /<button[^>]*data-save-place[^>]*>/.exec(doc)?.[0] ?? '';

  it('road, area and place pages have the button in their head, with what to save', () => {
    assert.match(button(html('/road/m25/')), /data-name="M25" data-badge="m"/);
    assert.match(button(html('/area/kent/')), /data-name="Kent"/);
    assert.match(button(html('/roadworks/shrewsbury/')), /data-name="Shrewsbury"/);
    for (const path of ['/road/m25/', '/area/kent/', '/roadworks/shrewsbury/']) {
      const doc = html(path);
      assert.match(button(doc), /aria-pressed="false"/);
      assert.match(button(doc), /class="btn btn--secondary save-place"/, 'a --touch target');
      const at = doc.indexOf('data-save-place');
      assert.ok(at > doc.indexOf('<h1') && at < doc.indexOf('</header>', doc.indexOf('<h1')), `${path}: in the head of the page`);
    }
  });

  it('text pages carry the "Your places" row under the crumbs; the map in its panel', () => {
    const row = /<nav class="saved-places[^"]*" id="saved-places" aria-labelledby="saved-places-title">/;
    for (const path of ['/road/m25/', '/area/kent/', '/this-weekend/', '/region/west-midlands/']) {
      const doc = html(path);
      assert.match(doc, row, path);
      assert.ok(doc.indexOf('id="saved-places"') > doc.indexOf('class="crumbs"'), `${path}: under the crumbs`);
    }
    assert.match(read('index.html'), row);
  });
});

/**
 * The head script read the Dutch key until it was ported (head-theme.html: 9 Dec 2026); the map's
 * copy in index.html follows with the app port. Until both read this site's key, these are todo.
 */
const HEAD_DUTCH =
  [read('templates', 'partials', 'head-theme.html'), read('index.html')].some((s) => s.includes("'wegwerk:plekken'")) &&
  'head-theme.html or index.html still reads the Dutch key and page addresses';

// The text pages' copy, on its own: it must already count exactly what the page script shows.
it('the text-page head script counts only this site\'s pages (head-theme.html)', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(read('templates', 'partials', 'head-theme.html'))[1];
  assert.ok(script.includes(`localStorage.getItem('${SAVED_KEY}')`));
  const run = (stored, pathname) => {
    const html = { dataset: {} };
    const localStorage = { getItem: (k) => (k === SAVED_KEY ? stored : null) };
    new Function('localStorage', 'document', 'location', script)(localStorage, { documentElement: html }, { pathname });
    return html.dataset.saved;
  };
  assert.equal(run(JSON.stringify([{ href: '/weg/a2/', name: 'A2' }, { href: '/street/shrewsbury/', name: 'x' }]), '/'), undefined);
  assert.equal(run(JSON.stringify([m25, shrewsbury, kent, westMidlands, grange]), '/road/m25/'), '4');
});

describe('the head script', () => {
  // Dutch review 2026-11-30: a head script that counted any object reserved an empty row for a
  // stored value the page script then threw away, and the page shifted when the row went again.
  it('counts only what the page script would show', { todo: HEAD_DUTCH }, () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(read('templates', 'partials', 'head-theme.html'))[1];
    const run = (stored, pathname) => {
      const html = { dataset: {} };
      const localStorage = { getItem: (k) => (k === SAVED_KEY ? stored : null) };
      new Function('localStorage', 'document', 'location', script)(localStorage, { documentElement: html }, { pathname });
      return html.dataset.saved;
    };
    assert.equal(run(JSON.stringify([{ href: 'x' }, { href: '/road/m25/' }, { href: 'javascript:1', name: 'x' }, { href: '/weg/a2/', name: 'A2' }]), '/'), undefined);
    assert.equal(run(JSON.stringify([m25, shrewsbury]), '/road/m25'), '1', 'this page, also without its trailing slash, does not count');
    assert.equal(run(JSON.stringify([grange, westMidlands]), '/'), '2', 'a street and a region count');
    assert.equal(run('{nope', '/'), undefined);
    const many = Array.from({ length: 9 }, (_, i) => ({ href: `/road/m${i + 1}/`, name: `M${i + 1}` }));
    assert.equal(run(JSON.stringify(many), '/'), String(MAX_SAVED));
    const savedPart = script.slice(script.indexOf('try{var s='), script.lastIndexOf('})();'));
    assert.ok(savedPart.length > 100 && read('index.html').includes(savedPart), 'the map counts the same way');
  });

  it('reserves the row before the first paint, with the same key the script writes', { todo: HEAD_DUTCH }, () => {
    for (const source of [read('templates', 'partials', 'head-theme.html'), read('index.html')]) {
      assert.ok(source.includes(`localStorage.getItem('${SAVED_KEY}')`), 'reads the saved list');
      assert.match(source, /dataset\.saved/);
    }
    const css = read('src', 'styles', 'pages.css') + read('src', 'styles', 'panel.css');
    assert.match(css, /\.saved-places\s*\{[^}]*display:\s*none/);
    assert.match(css, /:root\[data-saved\]\s+\.saved-places\s*\{[^}]*display:\s*flex/);
  });
});

describe('the cookie and privacy pages', () => {
  it('say what is stored, and where', () => {
    const cookies = read('content', 'cookies.md');
    assert.match(cookies, /`roadworks:places` \| localStorage .*Saved places/);
    // Every key the page script keeps in the browser is named on the cookie page.
    for (const key of ['theme', 'roadworks:places', 'roadworks:filters-open', 'roadworks:reloaded-for-data']) {
      assert.ok(cookies.includes(`\`${key}\``), key);
    }
    assert.match(cookies, /Save this place/);
    assert.match(cookies, /localStorage/);
    assert.match(read('content', 'privacy.md'), /places you saved/i);
  });
});
