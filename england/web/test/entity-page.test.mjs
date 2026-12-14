/**
 * Regression tests for the generated entity pages (/road/…, /area/…, /roadworks/…):
 *
 *  1. they now rank with the shared `compareByImpact` from data/filter.ts, so a closure that
 *     starts tonight beats a width restriction that has been standing since 2019 — the entity
 *     pages used to sort on raw severity and put the multi-year measures on top;
 *  2. their small map draws the real LineString geometry of its items instead of the
 *     representative point of every index row (data/entity-geometry.ts);
 *  3. the answer stands directly under the title, without counters;
 *  4. the moment travels between the map and these pages in both directions (drivers only: the
 *     vehicle stays 'car' and never appears in a link).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { answerCard, entity, entityGeometry, entityList, filter, forecast, forecastSlot, mapLink, panelAnswer, time, urlState } from './helpers/src.mjs';

const { compareImpact, compareStart, splitForEntity, mapFeatures } = entity;
const { hasLineGeometry, neededCollections, pickByIds } = entityGeometry;
const { compareByImpact } = filter;
const { MS } = time;

const NOW = Date.parse('2026-09-09T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

/** An index row as `rowsToItems` produces it. */
function row(id, over = {}) {
  return {
    id,
    cat: 'werk',
    sub: null,
    sev: 2,
    title: id,
    road: 'A14',
    roadType: 'A',
    gemeente: 'Cambridge',
    woonplaats: 'Cambridge',
    prov: 'East of England',
    start: iso(NOW - MS.hour),
    end: iso(NOW + MS.hour),
    lon: 0.12,
    lat: 52.2,
    closed: false,
    hind: null,
    active: true,
    ...over,
  };
}

describe('entity pages rank like the map list', () => {
  const tonight = row('closed-tonight', {
    cat: 'afsluiting',
    sev: 2,
    closed: true,
    start: iso(NOW + 8 * MS.hour),
    end: iso(NOW + 16 * MS.hour),
    active: true,
  });
  const semiPermanent = row('width-restriction', {
    cat: 'afsluiting',
    sev: 4,
    start: iso(Date.parse('2019-06-01T00:00:00Z')),
    end: iso(Date.parse('2031-05-31T22:00:00Z')),
    active: true,
  });

  it('delegates to the shared comparator once both items are active', () => {
    assert.equal(
      Math.sign(compareImpact(tonight, semiPermanent, NOW)),
      Math.sign(compareByImpact(tonight, semiPermanent, NOW)),
    );
  });

  it('puts the measure that changes tonight above the years-old one, despite lower severity', () => {
    assert.ok(compareImpact(tonight, semiPermanent, NOW) < 0);
    assert.deepEqual([semiPermanent, tonight].sort((a, b) => compareImpact(a, b, NOW)).map((i) => i.id), [
      'closed-tonight',
      'width-restriction',
    ]);
  });

  it('still keeps what the pipeline marked active above what is only planned', () => {
    const planned = row('planned', { sev: 4, active: false, start: iso(NOW + 3 * MS.day), end: iso(NOW + 4 * MS.day) });
    assert.ok(compareImpact(tonight, planned, NOW) < 0);
  });

  it('sorts the two sections of splitForEntity by impact and by start', () => {
    const items = [semiPermanent, tonight, row('in-three-days', { active: false, start: iso(NOW + 3 * MS.day), end: iso(NOW + 4 * MS.day) }), row('tomorrow', { active: false, start: iso(NOW + MS.day), end: iso(NOW + 2 * MS.day) }), row('ended', { active: false, start: iso(NOW - 3 * MS.day), end: iso(NOW - MS.day) })];
    const { active, upcoming } = splitForEntity(items, NOW);
    assert.deepEqual(active.map((i) => i.id), ['closed-tonight', 'width-restriction']);
    assert.deepEqual(upcoming.map((i) => i.id), ['tomorrow', 'in-three-days'], 'ended items are dropped');
  });

  it('leaves compareStart as the order of the planned section', () => {
    const a = row('a', { active: false, start: iso(NOW + MS.day) });
    const b = row('b', { active: false, start: iso(NOW + 2 * MS.day) });
    assert.ok(compareStart(a, b) < 0);
  });

  it('defaults `now` so existing callers keep working', () => {
    assert.equal(typeof compareImpact(tonight, semiPermanent), 'number');
  });
});

describe('entity maps load the real geometry of their own items', () => {
  const point = (id) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [5.1, 52.09] }, properties: { id, cat: 'werk', sev: 2, title: id, start: iso(NOW), src: 'x' } });
  const lineFeature = (id) => ({
    type: 'Feature',
    id,
    geometry: { type: 'LineString', coordinates: [[4.94063, 52.20115], [5.02891, 52.09984]] },
    properties: { id, cat: 'werk', sev: 2, title: id, start: iso(NOW), src: 'x' },
  });

  it('asks only for the collections the page actually needs', () => {
    assert.deepEqual(neededCollections([]), { actueel: false, live: false, gepland: false });
    assert.deepEqual(neededCollections([row('a')]), { actueel: true, live: false, gepland: false });
    // TfL incidents are in live.geojson; England has no queues or bridge openings.
    assert.deepEqual(neededCollections([row('c', { cat: 'incident' })]), { actueel: false, live: true, gepland: false });
  });

  it('never downloads the planned collection for a page map unless asked', () => {
    // werk-gepland is ≈ 0.97 MB gzipped: too much for the small map of a page a visitor may reach
    // straight from a search engine. Planned items keep their index point instead.
    const planned = row('b', { active: false });
    assert.deepEqual(neededCollections([planned]), { actueel: false, live: false, gepland: false });
    assert.deepEqual(neededCollections([planned], { includePlanned: true }), {
      actueel: false,
      live: false,
      gepland: true,
    });
    assert.deepEqual(neededCollections([row('d', { cat: 'incident' }), planned]), {
      actueel: false,
      live: true,
      gepland: false,
    });
  });

  it('keeps only the features of this page, once each', () => {
    const ids = new Set(['a', 'b']);
    const picked = pickByIds([lineFeature('a'), point('z'), lineFeature('b'), point('a')], ids);
    assert.deepEqual(picked.map((f) => f.properties.id), ['a', 'b']);
    assert.equal(picked[0].geometry.type, 'LineString');
  });

  it('recognises the geometry an index row could never express', () => {
    assert.equal(hasLineGeometry(lineFeature('a')), true);
    assert.equal(hasLineGeometry(point('a')), false);
    assert.equal(
      hasLineGeometry({ ...lineFeature('a'), geometry: { type: 'MultiLineString', coordinates: [[[5, 52], [5.1, 52.1]]] } }),
      true,
    );
  });

  it('replaces the index point with the real line for the same id', () => {
    const items = [row('a'), row('b')];
    const before = mapFeatures(items);
    assert.deepEqual(before.map((f) => f.geometry.type), ['Point', 'Point']);
    const after = mapFeatures(items, [lineFeature('a')]);
    assert.deepEqual(after.map((f) => f.geometry.type), ['LineString', 'Point']);
    assert.equal(after.filter((f) => hasLineGeometry(f)).length, 1);
  });

  it('never adds a feature the page does not show', () => {
    const items = [row('a')];
    const after = mapFeatures(items, [lineFeature('a'), lineFeature('elders')]);
    assert.deepEqual(after.map((f) => f.properties.id), ['a']);
  });
});

describe('the answer stands directly under the title', () => {
  const tpl = (name) => readFileSync(new URL(`../templates/${name}`, import.meta.url), 'utf8');

  for (const name of ['road.html', 'place.html']) {
    it(`${name}: header, then the forecast, then the list; the intro below the list`, () => {
      const html = tpl(name);
      const header = html.indexOf('</header>');
      const forecastAt = html.indexOf('<section class="entity-forecast" id="entity-forecast"');
      const live = html.indexOf('class="entity-live"');
      const intro = html.indexOf('{{{intro}}}');
      assert.ok(header > 0 && forecastAt > header && live > forecastAt && intro > live, name);
      // Nothing but whitespace between the header and the forecast block.
      assert.match(html.slice(header, forecastAt), /^<\/header>\s*$/);
      assert.match(html, /<section class="entity-about" aria-labelledby="about-title">/);
    });

    it(`${name}: no counters or count sentence in the head`, () => {
      const html = tpl(name);
      assert.doesNotMatch(html, /entity-counts|entity-count-active|entity-summary|Active now/);
      assert.match(html, /Page updated <time id="entity-updated"/);
    });

    it(`${name}: the no-JS map link and the "On the full map" button are both present`, () => {
      const html = tpl(name);
      assert.match(html, /class="entity-map__fallback">[^<]*<a href="\{\{mapHref\}\}">/);
      assert.match(html, /id="entity-map-link" href="\{\{mapHref\}\}">On the full map<\/a>/);
    });
  }

  it('keeps the h1 texts and has no place placeholder badge', () => {
    assert.match(tpl('road.html'), /<h1>\{\{heading\}\}<\/h1>/);
    assert.match(tpl('place.html'), /<h1>\{\{heading\}\}<\/h1>/);
    assert.doesNotMatch(tpl('place.html'), /badge--place|\}\}Gem\./);
  });

  it('the count sentence helpers are gone', () => {
    assert.equal(entityList.summaryText, undefined);
    assert.equal(entityList.countsSentence, undefined);
  });
});

describe('the moment travels between map and entity pages', () => {
  const { mapContextQuery, roadPageHref, entityMapHref, cameraParams, dayFromUrl, withQuery } = mapLink;
  // Saturday 3 October 2026, 10:00 in London (BST).
  const SAT = Date.parse('2026-10-03T09:00:00Z');
  const cells = forecast.dayStrip([], 'car', SAT);
  const at = urlState.parseLocalDateTime('2026-10-03T08:00');

  it('an entity-page selection becomes the ?t= / ?day= the map parses', () => {
    assert.equal(mapContextQuery('car', { kind: 'all' }), '');
    const q = mapContextQuery('car', { kind: 'moment', at });
    assert.equal(q, 't=2026-10-03T08:00');
    const parsed = urlState.parseUrlState(`?${q}`);
    assert.equal(parsed.mode, 'car');
    assert.equal(parsed.moment, at);
    // Every strip day travels as its date, so the map asks about that same whole day.
    assert.equal(mapContextQuery('car', { kind: 'day', cell: cells[0], index: 0 }), 'day=2026-10-03');
    assert.equal(mapContextQuery('car', { kind: 'day', cell: cells[1], index: 1 }), 'day=2026-10-04');
    assert.equal(mapContextQuery('car', { kind: 'day', cell: cells[3], index: 3 }), 'day=2026-10-06');
    const day = urlState.parseUrlState(`?${mapContextQuery('car', { kind: 'day', cell: cells[3], index: 3 })}`);
    assert.equal(day.day, '2026-10-06');
    // A day part narrows the window and travels too.
    assert.equal(mapContextQuery('car', { kind: 'window', date: '2026-10-20', part: 'morning', from: 0, to: 1 }), 'day=2026-10-20&part=morning');
  });

  it('every list row links to the map with the page question', () => {
    assert.equal(
      entityList.itemHref('a/b', { mapQuery: 't=2026-10-03T08:00', linkQuery: 'cat=incident' }),
      '/#id=a%2Fb&t=2026-10-03T08:00&cat=incident',
    );
    assert.equal(entityList.itemHref('x', { mapQuery: '' }), '/#id=x');
  });

  it('"On the full map" opens road or place mode with the same question', () => {
    assert.equal(entityMapHref({ kind: 'road', slug: 'm25' }, 't=2026-10-03T08:00'), '/#road=m25&t=2026-10-03T08:00');
    assert.equal(entityMapHref({ kind: 'road', slug: 'm25' }, ''), '/#road=m25');
    const camera = cameraParams('/#c=-1.6900,53.9000&z=12');
    assert.equal(camera, 'c=-1.6900,53.9000&z=12');
    assert.equal(entityMapHref({ kind: 'woonplaats', slug: 'otley' }, 'day=2026-10-06', camera), '/#place=otley&c=-1.6900,53.9000&z=12&day=2026-10-06');
    assert.equal(entityMapHref({ kind: 'gemeente', slug: 'leeds' }, ''), '/#area=leeds');
    // The query form still yields its camera.
    assert.equal(cameraParams('/?c=-1.6900,53.9000&z=12'), 'c=-1.6900,53.9000&z=12');
    assert.equal(cameraParams('/#road=m25'), '');
    assert.equal(cameraParams('/?b=1,2,3,4'), '');
    assert.equal(withQuery('/x', '', undefined), '/x');
  });

  it('the map links to the road page with the moment, and the page opens on it', () => {
    const q = { mode: 'car', time: 'now', moment: null, day: null, part: null };
    assert.equal(roadPageHref('M25', { ...q, moment: at }), '/road/m25/?t=2026-10-03T08:00');
    assert.equal(roadPageHref('M25', q), '/road/m25/');
    assert.equal(roadPageHref('A14', { ...q, time: 'tomorrow' }), '/road/a14/?t=tomorrow');
    assert.equal(roadPageHref('M25', { ...q, day: '2026-10-06', part: 'evening' }), '/road/m25/?day=2026-10-06&part=evening');
    // "This weekend" is not one strip day: left out rather than approximated.
    assert.equal(roadPageHref('A2', { ...q, time: 'weekend' }), '/road/a2/');

    // The page opens on the strip day of the map's ?t=today / ?t=tomorrow, and on ?day= itself.
    for (const [t, i] of [['today', 0], ['tomorrow', 1]]) {
      const day = dayFromUrl(urlState.parseUrlState(`?t=${t}`), SAT);
      assert.deepEqual(day, { date: time.localDateKey(cells[i].from), part: null }, t);
    }
    assert.deepEqual(dayFromUrl(urlState.parseUrlState('?day=2026-10-06&part=night'), SAT), { date: '2026-10-06', part: 'night' });
    assert.equal(dayFromUrl(urlState.parseUrlState('?t=2026-10-03T08:00'), SAT), null);
    assert.equal(dayFromUrl(urlState.parseUrlState('?t=weekend'), SAT), null);
  });

  it('the road answer on the map links to the road page only when that page exists', () => {
    const els = () => ({
      panel: { classList: { add() {}, remove() {} } },
      answer: { hidden: true, innerHTML: '', querySelector: () => null },
      summary: {},
      hiddenBtn: {},
    });
    const q = { mode: 'car', time: 'now', moment: null, day: null, part: null, road: 'M25', query: '' };
    const hasRoadPage = (s) => s === 'm25';
    const withPage = els();
    panelAnswer.renderRoadAnswer(withPage, q, [], SAT, { hasRoadPage, onExit() {} });
    assert.match(withPage.answer.innerHTML, /<a class="btn btn--secondary answer__page" href="\/road\/m25\/">Look ahead day by day on the M25 →<\/a>/);
    const without = els();
    panelAnswer.renderRoadAnswer(without, { ...q, road: 'A999' }, [], SAT, { hasRoadPage, onExit() {} });
    assert.doesNotMatch(without.answer.innerHTML, /answer__page/);
    const noManifest = els();
    panelAnswer.renderRoadAnswer(noManifest, q, [], SAT, { onExit() {} });
    assert.doesNotMatch(noManifest.answer.innerHTML, /answer__page/);
  });

  it('the page link leaves the headline of the card untouched', () => {
    const answer = { level: 'rijbaan', headline: 'Closed in one direction near Godstone', specifics: [], hidden: [], beyondHorizon: false, horizonMs: null };
    const base = { road: 'M25', whenLabel: 'now', mode: 'car', answer, total: 3 };
    const linked = answerCard.renderAnswerCard({ ...base, pageHref: '/road/m25/', pageLabel: 'Look ahead day by day on the M25 →' });
    assert.ok(linked.includes(`>${answerCard.cardHeadline(base)}</h2>`));
    assert.ok(linked.includes('answer--rijbaan'));
  });
});

describe('the forecast block keeps its place while the data loads (CLS)', () => {
  // The block is 400–950 px tall and used to appear from nothing ~1 s after the first paint,
  // pushing the map and the list a whole screen down (Cloudflare: CLS "poor" for 22 % of visits).
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

  for (const name of ['road.html', 'place.html']) {
    it(`${name}: the forecast slot is reserved in the static HTML`, () => {
      const html = read(`../templates/${name}`);
      const slot = html.slice(html.indexOf('<section class="entity-forecast"'), html.indexOf('</section>', html.indexOf('<section class="entity-forecast"')));
      // With the build's snapshot the slot holds the morning's answer (data-reserve), else the skeleton.
      assert.match(slot, /id="entity-forecast" \{\{#if hasSnapshot\}\}data-reserve\{\{else\}\}data-pending\{\{\/if\}\} aria-label=/);
      assert.match(slot, /\{\{#if hasSnapshot\}\}<div class="forecast__answer forecast-snapshot">\{\{\{snapshotAnswer\}\}\}<\/div>\{\{else\}\}/);
      assert.match(slot, /<div class="forecast-pending" aria-hidden="true">/);
      // Screen readers hear that the answer is coming instead of an empty region.
      assert.match(slot, /<p class="sr-only">Loading the answer\.<\/p>/);
    });
  }

  it('reserves a height per layout and hides the slot without JavaScript', () => {
    const css = read('../src/styles/pages.css');
    assert.match(css, /\.entity-forecast\[data-pending\]\s*\{[^}]*min-height:\s*var\(--forecast-reserve\)/);
    assert.match(css, /--forecast-reserve:\s*\d+px/);
    // If the page script never runs, the skeleton collapses on its own.
    assert.match(css, /\.entity-forecast\[data-pending\]\s*\{[^}]*animation-name:\s*forecast-give-up/);
    assert.match(read('../templates/_head.html'), /<noscript><style>\.entity-forecast\[data-pending\]\s*\{\s*display:\s*none;?\s*\}[^<]*<\/style><\/noscript>/);
    // A snapshot is content: the same reserve, but it never collapses, and without JavaScript no gap.
    assert.match(css, /\.entity-forecast\[data-reserve\]\s*\{[^}]*min-height:\s*var\(--forecast-reserve\)/);
    assert.doesNotMatch(css, /\.entity-forecast\[data-reserve\]\s*\{[^}]*animation/);
    assert.match(read('../templates/_head.html'), /\.entity-forecast\[data-reserve\]\s*\{\s*min-height:\s*0;?\s*\}/);
  });

  it('the block releases its slot as soon as it has written its markup', () => {
    const src = read('../src/ui/forecast-block.ts');
    const markup = src.indexOf("root.innerHTML = `<div class=\"forecast__answer\" data-fc-answer>");
    const release = src.indexOf('releaseForecastSlot(root);');
    assert.ok(markup > 0 && release > markup, 'releaseForecastSlot(root) must follow the block markup');
    assert.ok(release - markup < 800, 'and come right after it, before the controls are mounted');
  });

  /** Just enough of an element for the helper. */
  function fakeSlot(hasPlaceholder, attr = 'data-pending') {
    const attrs = new Set([attr]);
    let children = hasPlaceholder ? ['placeholder'] : ['block'];
    return {
      attrs,
      get children() { return children; },
      removeAttribute: (a) => attrs.delete(a),
      querySelector: (sel) => (sel === '.forecast-pending' && children.includes('placeholder') ? {} : null),
      replaceChildren: () => { children = []; },
    };
  }

  it('releasing a mounted slot drops the reservation and keeps the block', () => {
    const el = fakeSlot(false);
    forecastSlot.releaseForecastSlot(el);
    assert.deepEqual([...el.attrs], []);
    assert.deepEqual(el.children, ['block']);
  });

  it('releasing a slot with the build snapshot drops the reserve and keeps the snapshot', () => {
    const el = fakeSlot(false, 'data-reserve');
    forecastSlot.releaseForecastSlot(el);
    assert.deepEqual([...el.attrs], []);
    assert.deepEqual(el.children, ['block']);
  });

  it('releasing a slot that never got its block empties it, so :empty hides it', () => {
    const el = fakeSlot(true);
    forecastSlot.releaseForecastSlot(el);
    assert.deepEqual([...el.attrs], []);
    assert.deepEqual(el.children, []);
    assert.doesNotThrow(() => forecastSlot.releaseForecastSlot(null));
  });
});
