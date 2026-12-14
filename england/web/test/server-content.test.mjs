/**
 * What a crawler that runs no script reads on the generated pages: the snapshot of the data, no
 * hidden "nothing here", no paragraph repeated on every page, and one page per place name.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildRedirects, generate } from '../scripts/gen-pages.mjs';
import { buildEntityManifest } from '../scripts/lib/pages.mjs';
import { model, registries, render, snapshotModel, staticDir, textOf } from './helpers/gen.mjs';

describe('the snapshot in the HTML (fixture data, 9 Sep 2026)', async () => {
  const m = await snapshotModel();

  it('an area page carries the answer, the stamp and its notices as text', () => {
    const html = render(m, '/area/kent/');
    const text = textOf(html);
    // 12:00 UTC is 13:00 in London (British Summer Time).
    assert.match(text, /As of Wed 9 Sep 13:00: 9 notices in Kent, now and in the next 30 days\./);
    assert.match(text, /Tonbridge Road/);
    assert.match(html, /<div id="entity-list" class="entity-list" data-snapshot>/);
    assert.match(html, /<div class="forecast__answer forecast-snapshot">/);
  });

  it('a road page carries the question block, visible', () => {
    const html = render(m, '/road/m25/');
    assert.match(html, /<section class="road-questions" id="road-questions" aria-labelledby="rq-title">/);
    assert.match(textOf(html), /Is the M25 closed\? Is the M25 closed today\?/);
  });

  it('a place page carries its own notices and questions (Maidstone)', () => {
    const text = textOf(render(m, '/roadworks/maidstone/'));
    assert.match(text, /Tonbridge Road/);
    assert.doesNotMatch(text, /Folkestone Road/, 'Dover is another place in Kent');
    assert.match(text, /Is anything closed in Maidstone\?/);
  });

  it('the smaller works of an area are listed under their own heading', () => {
    const text = textOf(render(m, '/area/kent/'));
    assert.match(text, /Smaller works in Kent/);
    assert.match(text, /Bower Mount Road, Maidstone/);
  });

  it('without a snapshot the page renders as before: skeleton slot, question block hidden', () => {
    const html = render(model(), '/road/m25/');
    assert.match(html, /class="forecast-pending"/);
    assert.match(html, /<section class="road-questions" id="road-questions" aria-labelledby="rq-title" hidden>/);
    // No rows and no ad unit ids: the list is empty, without an ad box.
    assert.match(html, /<div id="entity-list" class="entity-list"><\/div>/);
  });
});

describe('no template text repeated on every page (AdSense: "low value content")', () => {
  const m = model();
  for (const path of ['/road/m25/', '/area/kent/', '/roadworks/maidstone/']) {
    it(`${path}: the reading guide is one link to the help page, not the same paragraphs again`, () => {
      const html = render(m, path);
      assert.match(html, /href="\/help\/reading-a-roadworks-notice\/"/);
      const refreshes = textOf(html).match(/every \d+ minutes/g) ?? [];
      assert.ok(refreshes.length <= 1, `${path}: the refresh rate is said ${refreshes.length} times`);
    });
  }
});

describe('no hidden "nothing here" text', async () => {
  const plain = model();
  const withData = await snapshotModel();
  const cases = [
    ['road', '/road/m6/'],
    ['area', '/area/cornwall/'],
    ['place', '/roadworks/kings-lynn/'],
    ['region', '/region/north-west/'],
    ['list', '/road-closures/'],
  ];
  for (const [label, path] of cases) {
    for (const [name, m] of [['without data', plain], ['with data', withData]]) {
      it(`${label} ${name}: the empty-state text is only in data-empty, for the script`, () => {
        const html = render(m, path);
        assert.doesNotMatch(textOf(html), /Nothing listed for|No closure listed any more/);
        const attr = /id="(?:entity|list)-empty" class="entity-empty" hidden data-empty="([^"]+)"><\/div>/.exec(html);
        assert.ok(attr, 'the empty state waits in data-empty');
        assert.match(attr[1], /^&lt;p&gt;&lt;strong&gt;/);
      });
    }
  }
});

describe('one page per place name', () => {
  const m = model();

  it('a place that gives its area its name has no page but a 301 to the area (Leeds)', () => {
    assert.equal(m.byPath.has('/roadworks/leeds/'), false);
    assert.ok(m.byPath.has('/area/leeds/'));
    assert.deepEqual(m.redirects.find((r) => r.from === '/roadworks/leeds/'), { from: '/roadworks/leeds/', to: '/area/leeds/' });
    const same = registries.places.filter((p) => p.same).length;
    assert.equal(m.redirects.length, same);
  });

  it('a town in an area of another name keeps its page (Norwich in Norfolk)', () => {
    assert.ok(m.byPath.has('/roadworks/norwich/'));
    assert.equal(m.redirects.some((r) => r.from === '/roadworks/norwich/'), false);
  });

  it('no page links to a redirected place; the map manifest still knows it', () => {
    assert.doesNotMatch(render(m, '/area/leeds/'), /href="\/roadworks\/leeds\/"/);
    assert.doesNotMatch(render(m, '/places/'), /href="\/roadworks\/leeds\/"/);
    assert.ok(buildEntityManifest(m).places.some((p) => p.slug === 'leeds' && p.area === 'Leeds'));
  });

  it('_redirects has both spellings with 301', () => {
    assert.equal(
      buildRedirects([{ from: '/roadworks/x/', to: '/area/x/' }]),
      '# Generated by england/web/scripts/gen-pages.mjs: do not edit.\n/roadworks/x/ /area/x/ 301\n/roadworks/x /area/x/ 301\n',
    );
  });

  it('generate() writes _redirects, index-state.json, entity-pages.json and robots.txt', () => {
    const out = mkdtempSync(join(tmpdir(), 'roadworks-gen-'));
    try {
      const result = generate({ out, sample: true, quiet: true, staticDir });
      assert.equal(result.failures, 0);
      assert.match(readFileSync(join(out, '_redirects'), 'utf8'), /^\/roadworks\/leeds\/ \/area\/leeds\/ 301$/m);
      assert.equal(JSON.parse(readFileSync(join(out, 'index-state.json'), 'utf8')).v, 1);
      const manifest = JSON.parse(readFileSync(join(out, 'entity-pages.json'), 'utf8'));
      assert.equal(manifest.v, 1);
      assert.equal(manifest.areas.length, registries.areas.length);
      assert.ok(existsSync(join(out, 'robots.txt')));
      assert.ok(existsSync(join(out, 'road', 'm25', 'index.html')));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
