/**
 * The registries (belgie/pipeline/static/: wegen.json, plaatsen.json) decide which pages exist.
 * A build without them must stop with a message that names the file: a site built from a test
 * list, or with no place pages at all, would go live looking fine and be wrong.
 * Also pinned: what the build hands the map about those registries (/entity-pages.json).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RegistryError, loadLists } from '../scripts/lib/lists.mjs';
import { buildEntityManifest, buildModel } from '../scripts/lib/pages.mjs';
import { entityPages } from './helpers/src.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};
/**
 * Roots without registries of their own. Every file is looked up in --lists first and then in
 * <repo>/pipeline/static and <web>/public/lists, so with the real roots a file missing from
 * --lists is simply found there.
 */
const NOWHERE = { repoRoot: join(tmpdir(), 'wegwerk-be-no-repo'), webRoot: join(tmpdir(), 'wegwerk-be-no-web') };

/** A temporary directory with the fixture registries, minus the ones left out. */
function listsWithout(...missing) {
  const dir = mkdtempSync(join(tmpdir(), 'wegwerk-be-lists-'));
  for (const file of readdirSync(LISTS)) if (!missing.includes(file)) copyFileSync(join(LISTS, file), join(dir, file));
  return dir;
}

function withDir(dir, fn) {
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('a build without its registries stops', () => {
  it('a missing registry is an error that names the file', () => {
    for (const file of ['wegen.json', 'plaatsen.json']) {
      withDir(listsWithout(file), (dir) => {
        assert.throws(
          () => loadLists({ ...NOWHERE, listsDir: dir, warn: quiet }),
          (err) => err instanceof RegistryError && err.message.includes(`register ${file} ontbreekt`) && err.message.includes(dir),
          file,
        );
      });
    }
  });

  it('a registry that is not JSON, has another shape or is empty is an error too', () => {
    withDir(listsWithout(), (dir) => {
      writeFileSync(join(dir, 'wegen.json'), '<html>404</html>');
      assert.throws(() => loadLists({ repoRoot: REPO_ROOT, webRoot: WEB_ROOT, listsDir: dir, warn: quiet }), RegistryError);
      writeFileSync(join(dir, 'wegen.json'), JSON.stringify({ wegen: 'geen' }));
      assert.throws(() => loadLists({ repoRoot: REPO_ROOT, webRoot: WEB_ROOT, listsDir: dir, warn: quiet }), RegistryError);
      writeFileSync(join(dir, 'wegen.json'), JSON.stringify({ roads: [] }));
      assert.throws(() => loadLists({ repoRoot: REPO_ROOT, webRoot: WEB_ROOT, listsDir: dir, warn: quiet }), RegistryError);
    });
  });

  it('the generator exits with code 1, says which file and writes no page', () => {
    withDir(listsWithout(), (dir) => {
      // The file in --lists goes first; one that is not a registry stops the build.
      writeFileSync(join(dir, 'plaatsen.json'), JSON.stringify({ plaatsen: [] }));
      const out = mkdtempSync(join(tmpdir(), 'wegwerk-be-out-'));
      try {
        const run = spawnSync(process.execPath, [join(WEB_ROOT, 'scripts', 'gen-pages.mjs'), '--out', out, '--lists', dir], { encoding: 'utf8', cwd: WEB_ROOT });
        assert.equal(run.status, 1);
        assert.match(run.stderr, /plaatsen\.json/);
        assert.match(run.stderr, /gestopt: zonder registers worden er geen pagina's gebouwd/);
        assert.equal(existsSync(join(out, 'weg')), false, 'no road pages either');
        assert.equal(existsSync(join(out, 'sitemap.xml')), false);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    });
  });

  it('the build never falls back to the test lists; only the dev server may (fallbackDir)', () => {
    withDir(mkdtempSync(join(tmpdir(), 'wegwerk-be-empty-')), (empty) => {
      assert.throws(() => loadLists({ ...NOWHERE, listsDir: empty, warn: quiet }), RegistryError);
      const warnings = [];
      const lists = loadLists({ ...NOWHERE, listsDir: empty, fallbackDir: LISTS, warn: (m) => warnings.push(m) });
      assert.ok(lists.roads.length > 0);
      assert.equal(lists.usedFallback, true);
      assert.match(warnings.join('\n'), /alleen voor ontwikkelen en testen/, 'and it says so');
      assert.doesNotMatch(readFileSync(join(WEB_ROOT, 'package.json'), 'utf8'), /fixtures\/lists/, 'the build script passes no test lists');
    });
  });
});

describe('/entity-pages.json', () => {
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
  const manifest = buildEntityManifest(model);

  it('lists every road, gemeente and deelgemeente of the registries, and nothing else', () => {
    assert.deepEqual(Object.keys(manifest).sort(), ['gemeenten', 'roads', 'v', 'woonplaatsen']);
    assert.equal(manifest.roads.length, model.lists.roads.length);
    assert.equal(manifest.gemeenten.length, model.lists.gemeenten.length);
    assert.equal(manifest.woonplaatsen.length, model.lists.woonplaatsen.length);
  });

  it('gives gemeenten and deelgemeenten their centre, four decimals; none when the registry has none', () => {
    const gent = manifest.gemeenten.find((g) => g.slug === 'gent');
    assert.ok(Math.abs(gent.lon - 3.72) < 0.1 && Math.abs(gent.lat - 51.05) < 0.1, JSON.stringify(gent));
    for (const e of [...manifest.gemeenten, ...manifest.woonplaatsen]) {
      if (e.lon === undefined) continue;
      assert.equal(e.lon, Number(e.lon.toFixed(4)));
      assert.equal(e.lat, Number(e.lat.toFixed(4)));
      assert.ok(e.lon > 2.5 && e.lon < 6 && e.lat > 50.6 && e.lat < 51.6, `${e.slug} lies in Flanders`);
    }
    assert.ok(manifest.woonplaatsen.some((w) => w.lon !== undefined));
    const bare = buildEntityManifest({ lists: { roads: [], gemeenten: [{ slug: 'x', naam: 'X' }], woonplaatsen: [{ slug: 'y', naam: 'Y', gemeente: 'X', lon: 'oost', lat: null }] } });
    assert.deepEqual(bare.gemeenten, [{ slug: 'x', name: 'X' }]);
    assert.deepEqual(bare.woonplaatsen, [{ slug: 'y', name: 'Y', gemeente: 'X' }]);
  });

  it('is what the map reads (data/entity-pages.ts), centre included', () => {
    const pages = entityPages.entityPagesFrom(JSON.parse(JSON.stringify(manifest)));
    assert.ok(pages);
    assert.equal(pages.hasRoadPage('e40'), true);
    const gent = pages.findGemeente('Gent');
    assert.equal(gent.slug, 'gent');
    assert.equal(typeof gent.lon, 'number');
    assert.equal(typeof gent.lat, 'number');
  });
});
