/**
 * Links between roads and the places they run through (scripts/lib/road-places.mjs). A road page
 * names the gemeenten and deelgemeenten along it, and a place page the roads through it: without
 * them most pages are reachable only through two long lists (the Dutch sister site learned that
 * in 2026-11, with ~1,900 pages Google had not indexed).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MIN_INDEX_ROWS, buildActivity } from '../scripts/lib/activity.mjs';
import { PAGE_TYPES, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { MAX_CELL_DISTANCE_M, MIN_STRETCH_M, placesAlongRoad, roadPlaceLinks } from '../scripts/lib/road-places.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};

/* Synthetic places on a line of latitude: ~0.0143° longitude ≈ 1 km at 51° N. */
const KM = 0.0143;
const LAT = 51;
const place = (naam, kmEast, kmNorth = 0) => ({ naam, slug: naam.toLowerCase(), gemeenteCode: 'G1', lon: 5 + kmEast * KM, lat: LAT + kmNorth / 111 });

describe('roadPlaceLinks', () => {
  const west = place('West', 0);
  const oost = place('Oost', 10);
  const ver = place('Ver', 5, 30);
  const road = { slug: 'n1', road: 'N1', type: 'N', lon: 5 + 5 * KM, lat: LAT };
  const lines = new Map([['n1', [[[5, LAT], [5 + 10 * KM, LAT]]]]]);

  it('assigns each stretch of a road to the nearest place, both ways (by slug)', () => {
    const { placesByRoad, roadsByPlace } = roadPlaceLinks({ roads: [road], woonplaatsen: [west, oost, ver], lines });
    assert.deepEqual(placesByRoad.get('n1').map((x) => x.slug).sort(), ['oost', 'west']);
    assert.ok(placesByRoad.get('n1').every((x) => x.metres > 4000 && x.metres < 6000), 'each place gets about half of the 10 km');
    assert.deepEqual(roadsByPlace.get('west').map((x) => x.slug), ['n1']);
    assert.equal(roadsByPlace.has('ver'), false, 'a place 30 km away is not along the road');
  });

  it(`does not count a road that only clips a place for less than ${MIN_STRETCH_M} m`, () => {
    const tip = new Map([['n1', [[[5 + 9.9 * KM, LAT], [5 + 10.1 * KM, LAT]], [[5 - 20 * KM, LAT], [5 - 10 * KM, LAT]]]]]);
    const { roadsByPlace } = roadPlaceLinks({ roads: [road], woonplaatsen: [oost, place('Verweg', -15)], lines: tip });
    assert.equal(roadsByPlace.has('oost'), false);
  });

  it(`leaves stretches more than ${MAX_CELL_DISTANCE_M / 1000} km from every place unassigned (a dam, a lake)`, () => {
    const dam = new Map([['n1', [[[5, LAT + 0.5], [5 + 10 * KM, LAT + 0.5]]]]]);
    const { placesByRoad } = roadPlaceLinks({ roads: [road], woonplaatsen: [west, oost], lines: dam });
    assert.deepEqual(placesByRoad.get('n1') ?? [], []);
  });

  it('a road without a line goes with the place nearest to its centre', () => {
    const ring = { slug: 'r99', road: 'R99', type: 'R', lon: 5 + 9.5 * KM, lat: LAT };
    const { placesByRoad, roadsByPlace } = roadPlaceLinks({ roads: [ring], woonplaatsen: [west, oost], lines: new Map() });
    assert.deepEqual(placesByRoad.get('r99').map((x) => x.slug), ['oost']);
    assert.deepEqual(roadsByPlace.get('oost').map((x) => x.slug), ['r99']);
  });
});

describe('the pages', () => {
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
  const html = (m, path) => renderPage(m.byPath.get(path), m, templates);
  const hrefs = (page) => new Set([...page.matchAll(/href="(\/(?:weg|gemeente|plaats)\/[^"]+)"/g)].map((m) => m[1]));

  it('a gemeente page links to the roads in and around it', () => {
    const page = html(model, '/gemeente/gent/');
    assert.match(page, /Wegen in en rond Gent/);
    for (const road of ['/weg/e17/', '/weg/e40/', '/weg/r4/']) assert.ok(hrefs(page).has(road), road);
  });

  it('a deelgemeente page links to the roads by it', () => {
    const page = html(model, '/plaats/ledeberg/');
    assert.match(page, /Wegen bij Ledeberg/);
    assert.ok(hrefs(page).has('/weg/e17/'));
  });

  it('a road page links to the gemeenten and deelgemeenten along it', () => {
    const page = html(model, '/weg/n2/');
    assert.match(page, /<h2 id="along-title">Langs de N2<\/h2>/);
    assert.ok(hrefs(page).has('/gemeente/tielt-winge/'));
    assert.ok(hrefs(page).has('/plaats/kessel-lo/'));
  });

  it('never links to a place that redirects to its gemeente', () => {
    const redirected = new Set(model.redirects.map((r) => r.from));
    assert.ok(redirected.has('/plaats/gent/'), 'Gent in Gent has no page of its own');
    for (const path of ['/weg/e40/', '/weg/e17/', '/weg/n9/', '/gemeente/gent/', '/plaats/ledeberg/']) {
      for (const href of hrefs(html(model, path))) assert.ok(!redirected.has(href), `${path} → ${href}`);
    }
  });

  it('never links to a page that is out of Google (noindex)', () => {
    // Every gemeente has roadworks, of the deelgemeenten only Kessel-Lo: the rest is thin.
    const row = (gemeente, woonplaats = null) => ['x', 'werk', null, 1, 't', null, null, gemeente, woonplaats, null, '2026-12-01T08:00:00Z', null, 4.7, 50.9, 0, null, 1, 'hinder', null, 0, null, null];
    const rows = [
      ...Array.from({ length: MIN_INDEX_ROWS }, () => row('Vulgemeente', 'Vulplaats')),
      ...model.lists.gemeenten.map((g) => row(g.naam)),
      row('Leuven', 'Kessel-Lo'),
    ];
    const activity = buildActivity({ index: { generated: 'x', rows }, meta: null }, { warn: quiet });
    assert.ok(activity, 'the index is believed');
    const thinModel = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, activity, warn: quiet });
    assert.equal(thinModel.byPath.get('/plaats/kermt/').thin, true, 'Kermt has nothing and no memory');
    const links = hrefs(html(thinModel, '/weg/n2/'));
    assert.ok(links.has('/plaats/kessel-lo/'));
    assert.ok(!links.has('/plaats/kermt/'));
    for (const href of links) assert.notEqual(thinModel.byPath.get(href)?.thin, true, href);
  });

  it('every gemeente and every road with a known course gets such links', () => {
    const { placesByRoad } = model.index.roadPlaces();
    const gemeentenWithout = model.pages.filter((p) => p.kind === 'gemeente' && !/class="related__sub">Wegen in en rond/.test(html(model, p.path)));
    assert.deepEqual(gemeentenWithout.map((p) => p.entity.naam), []);
    const roadsWithout = model.lists.roads.filter((r) => (placesByRoad.get(r.slug) ?? []).length === 0);
    assert.deepEqual(roadsWithout.map((r) => r.road), []);
  });

  it('tells two places with the same name apart by their gemeente', () => {
    // 26 names occur twice in the register (Tielt in Tielt-Winge and the city of Tielt, two Sint-Kruis).
    const places = [
      { naam: 'Sint-Kruis', slug: 'sint-kruis', gemeente: 'Brugge', gemeenteCode: 'G1' },
      { naam: 'Sint-Kruis', slug: 'sint-kruis-twee', gemeente: 'Elders', gemeenteCode: 'G2' },
      { naam: 'Assebroek', slug: 'assebroek', gemeente: 'Brugge', gemeenteCode: 'G1' },
    ];
    const stub = {
      byPath: new Map(places.map((w) => [`/plaats/${w.slug}/`, {}])),
      index: {
        roadPlaces: () => ({ placesByRoad: new Map([['n9', places.map((w) => ({ slug: w.slug }))]]) }),
        woonplaatsBySlug: new Map(places.map((w) => [w.slug, w])),
        gemeenteByCode: new Map(),
        merged: new Map(),
      },
    };
    const names = placesAlongRoad(stub, { slug: 'n9' }).alongPlaces.map((p) => p.name);
    assert.deepEqual(names, ['Assebroek', 'Sint-Kruis (Brugge)', 'Sint-Kruis (Elders)']);
    // And on the real pages no road shows the same chip text twice.
    for (const r of model.lists.roads) {
      const chips = [...html(model, `/weg/${r.slug}/`).matchAll(/<a class="chip" href="\/plaats\/[^"]+">([^<]+)<\/a>/g)].map((m) => m[1]);
      assert.equal(new Set(chips).size, chips.length, `duplicate chip text on /weg/${r.slug}/: ${chips.join(', ')}`);
    }
  });

  it('works out the links once per process, also for the dev server that builds a model per request', () => {
    const again = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
    assert.equal(again.index.roadPlaces(), model.index.roadPlaces());
  });

  it('keeps the blocks short enough to read', () => {
    const e40 = html(model, '/weg/e40/');
    const along = /<section class="related" aria-labelledby="along-title">([\s\S]*?)<\/section>/.exec(e40)[1];
    assert.ok((along.match(/<li>/g) ?? []).length <= 80);
  });
});
