/**
 * Links between road pages and area/place pages (scripts/lib/road-places.mjs). On the Dutch sister
 * site (Nov 2026) road pages linked only to roads and place pages only to places, so the pages
 * Google had not indexed were reachable only through two long lists. England has no road lines:
 * a road is "along" an area or place when its notices lie there (index rows carry all three).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildActivity } from '../scripts/lib/activity.mjs';
import { MAX_ALONG_AREAS, buildRoadLinks, placesAlongRoad, roadsThroughPlace } from '../scripts/lib/road-places.mjs';
import { believableRows, fixtureSnapshot, indexRow, model, quiet, render, snapshotModel } from './helpers/gen.mjs';

const hrefs = (html) => new Set([...html.matchAll(/href="(\/(?:road|area|roadworks)\/[^"]+)"/g)].map((x) => x[1]));

describe('buildRoadLinks', () => {
  const rows = [
    indexRow({ id: '1', road: 'M25', roadType: 'M', area: 'Kent', place: 'Swanley' }),
    indexRow({ id: '2', road: 'm 25', roadType: 'M', area: 'KENT', place: 'swanley' }),
    indexRow({ id: '3', road: 'M25', roadType: 'M', area: 'Surrey' }),
    indexRow({ id: '4', road: 'Ring Road', area: 'Kent', place: 'Ashford' }),
    indexRow({ id: '5', road: 'A2', roadType: 'A' }),
    'not a row',
  ];
  const links = buildRoadLinks(rows);

  it('counts the notices of a road per area and per place, whatever the case or spacing', () => {
    assert.deepEqual([...links.areasByRoad.get('M25')], [['kent', 2], ['surrey', 1]]);
    assert.deepEqual([...links.placesByRoad.get('M25')], [['kent|swanley', 2]]);
    assert.deepEqual([...links.roadsByPlace.get('kent|swanley')], [['M25', 2]]);
  });

  it('skips a road without a road number, and a row without an area', () => {
    assert.equal(links.roadsByPlace.has('kent|ashford'), false, 'Ring Road');
    assert.equal(links.areasByRoad.has('A2'), false);
    assert.deepEqual(buildRoadLinks(null).areasByRoad, new Map());
  });

  it('ranks areas by notices and links only areas and places that have a page', () => {
    const m = model({ indexRows: rows });
    const along = placesAlongRoad(m, 'M25');
    assert.deepEqual(along.areas.map((a) => a.href), ['/area/kent/', '/area/surrey/']);
    assert.ok(MAX_ALONG_AREAS >= 10);
    assert.deepEqual(placesAlongRoad(m, 'not a road'), { areas: [], places: [] });
  });
});

describe('the pages (fixture data, plus works on the M20 in Ashford, Kent)', async () => {
  const { live } = await fixtureSnapshot();
  const indexRows = [...live.index.rows, indexRow({ id: 'x1', road: 'M20', roadType: 'M', area: 'Kent', place: 'Ashford' })];
  const m = await snapshotModel({ indexRows });

  it('an area page links to the roads with works in it', () => {
    const page = render(m, '/area/kent/');
    assert.match(page, /Roads with works in Kent/);
    for (const road of ['/road/m20/', '/road/m25/', '/road/a2/']) assert.ok(hrefs(page).has(road), road);
    assert.ok(!hrefs(page).has('/road/a28/'), 'the A28 has no page of its own');
  });

  it('a place page links to the roads by it; the Ashford in Surrey is another place', () => {
    const page = render(m, '/roadworks/ashford-kent/');
    assert.match(page, /Roads with works in Ashford/);
    assert.ok(hrefs(page).has('/road/m20/'));
    assert.ok(!hrefs(render(m, '/roadworks/ashford/')).has('/road/m20/'));
  });

  it('a road page links to the areas and towns along it', () => {
    const page = render(m, '/road/m20/');
    assert.match(page, /<h2 id="along-title">Along the M20<\/h2>/);
    assert.ok(hrefs(page).has('/area/kent/'));
    assert.ok(hrefs(page).has('/roadworks/ashford-kent/'));
  });

  it('never links to a place that redirects to its area', () => {
    const redirected = new Set(m.redirects.map((r) => r.from));
    for (const path of ['/road/a2/', '/road/m25/', '/road/a5/', '/area/kent/', '/area/westminster/']) {
      for (const href of hrefs(render(m, path))) assert.ok(!redirected.has(href), `${path} → ${href}`);
    }
  });

  it('never links to a page that is out of Google (noindex)', () => {
    // Every area has notices, of the places only Ashford in Kent: the other places are thin.
    const rows = [...believableRows(), indexRow({ id: 'a', road: 'M20', roadType: 'M', area: 'Kent', place: 'Ashford' })];
    const activity = buildActivity({ index: { generated: 'x', rows }, meta: { sources: { streetManager: { ok: true } } } }, { warn: quiet });
    const thin = model({ activity, indexRows: [...indexRows, indexRow({ id: 'x2', road: 'M20', roadType: 'M', area: 'Kent', place: 'Maidstone' })] });
    assert.equal(thin.byPath.get('/roadworks/maidstone/').thin, true);
    const links = hrefs(render(thin, '/road/m20/'));
    assert.ok(links.has('/roadworks/ashford-kent/'));
    assert.ok(!links.has('/roadworks/maidstone/'), 'Maidstone is out of Google');
    for (const href of links) assert.notEqual(thin.byPath.get(href)?.thin, true, `/road/m20/ → ${href}`);
    // The full list of towns on an area page is a directory and keeps them all (as in NL);
    // the row under the answer and the road links leave the thin ones out.
    const kent = render(thin, '/area/kent/');
    const row = /<nav class="quick-links"[\s\S]*?<\/nav>/.exec(kent)?.[0] ?? '';
    for (const href of hrefs(row)) assert.notEqual(thin.byPath.get(href)?.thin, true, `/area/kent/ row → ${href}`);
  });

  it('without data there are no such links, and no empty headings', () => {
    const m0 = model();
    assert.deepEqual(roadsThroughPlace(m0, m0.byPath.get('/area/kent/')), []);
    assert.doesNotMatch(render(m0, '/road/m25/'), /id="along-title"/);
    assert.doesNotMatch(render(m0, '/area/kent/'), /Roads with works in Kent/);
  });
});
