/**
 * Regression tests for the generated entity pages (/weg/…, /gemeente/…, /plaats/…, /brug/…):
 *
 *  1. they now rank with the shared `compareByImpact` from data/filter.ts, so a closure that
 *     starts tonight beats a width restriction that has been standing since 2019 — the entity
 *     pages used to sort on raw severity and put the multi-year measures on top;
 *  2. their small map draws the real LineString geometry of its items instead of the
 *     representative point of every index row (data/entity-geometry.ts);
 *  3. the answer stands directly under the title, without counters (mobiel-7, overzicht-5);
 *  4. mode and moment travel between the map and these pages in both directions (zoek-10, zoek-6).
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
    road: 'A2',
    roadType: 'A',
    gemeente: 'Utrecht',
    woonplaats: 'Utrecht',
    prov: 'Utrecht',
    start: iso(NOW - MS.hour),
    end: iso(NOW + MS.hour),
    lon: 5.1,
    lat: 52.09,
    closed: false,
    hind: null,
    active: true,
    ...over,
  };
}

describe('entity pages rank like the map list', () => {
  const tonight = row('vannacht-dicht', {
    cat: 'afsluiting',
    sev: 2,
    closed: true,
    start: iso(NOW + 8 * MS.hour),
    end: iso(NOW + 16 * MS.hour),
    active: true,
  });
  const semiPermanent = row('breedtebeperking', {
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
      'vannacht-dicht',
      'breedtebeperking',
    ]);
  });

  it('still keeps what the pipeline marked active above what is only planned', () => {
    const planned = row('gepland', { sev: 4, active: false, start: iso(NOW + 3 * MS.day), end: iso(NOW + 4 * MS.day) });
    assert.ok(compareImpact(tonight, planned, NOW) < 0);
  });

  it('sorts the two sections of splitForEntity by impact and by start', () => {
    const items = [semiPermanent, tonight, row('over-drie-dagen', { active: false, start: iso(NOW + 3 * MS.day), end: iso(NOW + 4 * MS.day) }), row('morgen', { active: false, start: iso(NOW + MS.day), end: iso(NOW + 2 * MS.day) }), row('afgelopen', { active: false, start: iso(NOW - 3 * MS.day), end: iso(NOW - MS.day) })];
    const { active, upcoming } = splitForEntity(items, NOW);
    assert.deepEqual(active.map((i) => i.id), ['vannacht-dicht', 'breedtebeperking']);
    assert.deepEqual(upcoming.map((i) => i.id), ['morgen', 'over-drie-dagen'], 'ended items are dropped');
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
    assert.deepEqual(neededCollections([row('c', { cat: 'file' })]), { actueel: false, live: true, gepland: false });
  });

  it('never downloads the planned collection for a page map unless asked', () => {
    // werk-gepland is ≈ 1.15 MB gzipped: too much for the small map of a page a visitor may reach
    // straight from a search engine. Planned items keep their index point instead.
    const planned = row('b', { active: false });
    assert.deepEqual(neededCollections([planned]), { actueel: false, live: false, gepland: false });
    assert.deepEqual(neededCollections([planned], { includePlanned: true }), {
      actueel: false,
      live: false,
      gepland: true,
    });
    assert.deepEqual(neededCollections([row('d', { cat: 'brug' }), planned]), {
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

describe('the answer stands directly under the title (mobiel-7, vooruit-7, overzicht-5, taal-11)', () => {
  const tpl = (name) => readFileSync(new URL(`../templates/${name}`, import.meta.url), 'utf8');

  for (const name of ['road.html', 'place.html']) {
    it(`${name}: header, then the forecast, then the list; the intro below the list`, () => {
      const html = tpl(name);
      const header = html.indexOf('</header>');
      const forecastAt = html.indexOf('<section class="entity-forecast" id="entity-forecast"');
      const live = html.indexOf('class="entity-live"');
      const intro = html.indexOf('{{{intro}}}');
      assert.ok(header > 0 && forecastAt > header && live > forecastAt && intro > live, name);
      // Nothing but whitespace between them, save a notice on the few pages that have one (page-notices.test.mjs).
      const notice = '{{#if notice}}<p class="entity-notice">{{{notice}}}</p>{{/if}}';
      assert.equal(html.slice(header, forecastAt).replace(name === 'road.html' ? notice : '', '').trim(), '</header>');
      assert.match(html, /<section class="entity-about" aria-labelledby="over-title">/);
    });

    it(`${name}: no counters or count sentence in the head`, () => {
      const html = tpl(name);
      assert.doesNotMatch(html, /entity-counts|entity-count-active|entity-summary|Nu actief/);
      assert.match(html, /Pagina bijgewerkt <time id="entity-updated"/);
    });

    it(`${name}: the no-JS map link and the "Op de grote kaart" button are both present`, () => {
      const html = tpl(name);
      assert.match(html, /class="entity-map__fallback">[^<]*<a href="\{\{mapHref\}\}">/);
      assert.match(html, /id="entity-map-link" href="\{\{mapHref\}\}">Op de grote kaart<\/a>/);
    });
  }

  it('keeps the h1 texts and drops the PLAATS placeholder badge', () => {
    assert.match(tpl('road.html'), /<h1>Wegwerkzaamheden \{\{road\}\}<\/h1>/);
    assert.match(tpl('place.html'), /<h1>\{\{heading\}\}<\/h1>/);
    assert.doesNotMatch(tpl('place.html'), /badge--place|\}\}Gem\./);
  });

  it('the count sentence helpers are gone', () => {
    assert.equal(entityList.summaryText, undefined);
    assert.equal(entityList.countsSentence, undefined);
  });
});

describe('mode and moment travel between map and entity pages (zoek-10, zoek-6)', () => {
  const { mapContextQuery, roadPageHref, entityMapHref, cameraParams, dayFromUrl, withQuery } = mapLink;
  // Saturday 3 October 2026, 10:00 in Amsterdam.
  const SAT = Date.parse('2026-10-03T08:00:00Z');
  const cells = forecast.dayStrip([], 'auto', SAT);
  const at = urlState.parseLocalDateTime('2026-10-03T08:00');

  it('an entity-page selection becomes the ?v= / ?t= / ?dag= the map parses', () => {
    assert.equal(mapContextQuery('auto', { kind: 'all' }), '');
    const q = mapContextQuery('vracht', { kind: 'moment', at });
    assert.equal(q, 'v=vracht&t=2026-10-03T08:00');
    const parsed = urlState.parseUrlState(`?${q}`);
    assert.equal(parsed.mode, 'vracht');
    assert.equal(parsed.moment, at);
    // Every strip day travels as its date, so the map asks about that same whole day.
    assert.equal(mapContextQuery('fiets', { kind: 'day', cell: cells[0], index: 0 }), 'v=fiets&dag=2026-10-03');
    assert.equal(mapContextQuery('auto', { kind: 'day', cell: cells[1], index: 1 }), 'dag=2026-10-04');
    assert.equal(mapContextQuery('vracht', { kind: 'day', cell: cells[3], index: 3 }), 'v=vracht&dag=2026-10-06');
    const day = urlState.parseUrlState(`?${mapContextQuery('vracht', { kind: 'day', cell: cells[3], index: 3 })}`);
    assert.equal(day.day, '2026-10-06');
    assert.equal(day.mode, 'vracht');
    // A day part narrows the window and travels too.
    assert.equal(mapContextQuery('auto', { kind: 'window', date: '2026-10-20', part: 'ochtend', from: 0, to: 1 }), 'dag=2026-10-20&deel=ochtend');
  });

  it('every list row links to the map with the page question', () => {
    assert.equal(
      entityList.itemHref('a/b', { mapQuery: 'v=vracht&t=2026-10-03T08:00', linkQuery: 'cat=file' }),
      '/#id=a%2Fb&v=vracht&t=2026-10-03T08:00&cat=file',
    );
    assert.equal(entityList.itemHref('x', { mapQuery: '' }), '/#id=x');
  });

  it('"Op de grote kaart" opens road or place mode with the same question', () => {
    assert.equal(entityMapHref({ kind: 'road', slug: 'a27' }, 'v=vracht&t=2026-10-03T08:00'), '/#weg=a27&v=vracht&t=2026-10-03T08:00');
    assert.equal(entityMapHref({ kind: 'road', slug: 'a27' }, ''), '/#weg=a27');
    const camera = cameraParams('/#c=4.9500,51.7700&z=12');
    assert.equal(camera, 'c=4.9500,51.7700&z=12');
    assert.equal(entityMapHref({ kind: 'woonplaats', slug: 'almkerk' }, 'v=fiets', camera), '/#plaats=almkerk&c=4.9500,51.7700&z=12&v=fiets');
    assert.equal(entityMapHref({ kind: 'gemeente', slug: 'altena' }, ''), '/#gemeente=altena');
    // The older query form (pages built before 2026-11-09) still yields its camera.
    assert.equal(cameraParams('/?c=4.9500,51.7700&z=12'), 'c=4.9500,51.7700&z=12');
    assert.equal(cameraParams('/#weg=a2'), '');
    assert.equal(cameraParams('/?b=1,2,3,4'), '');
    assert.equal(withQuery('/x', '', undefined), '/x');
  });

  it('the map links to the road page with mode and moment, and the page opens on them', () => {
    const q = { mode: 'auto', time: 'nu', moment: null, day: null, part: null };
    assert.equal(roadPageHref('A27', { ...q, mode: 'vracht', moment: at }), '/weg/a27/?v=vracht&t=2026-10-03T08:00');
    assert.equal(roadPageHref('A27', q), '/weg/a27/');
    assert.equal(roadPageHref('N322', { ...q, time: 'morgen' }), '/weg/n322/?t=morgen');
    assert.equal(roadPageHref('A27', { ...q, day: '2026-10-06', part: 'avond' }), '/weg/a27/?dag=2026-10-06&deel=avond');
    // "Dit weekend" is not one strip day: left out rather than approximated.
    assert.equal(roadPageHref('A2', { ...q, mode: 'fiets', time: 'weekend' }), '/weg/a2/?v=fiets');

    // The page opens on the strip day of the map's ?t=vandaag / ?t=morgen, and on ?dag= itself.
    for (const [t, i] of [['vandaag', 0], ['morgen', 1]]) {
      const day = dayFromUrl(urlState.parseUrlState(`?t=${t}`), SAT);
      assert.deepEqual(day, { date: time.localDateKey(cells[i].from), part: null }, t);
    }
    assert.deepEqual(dayFromUrl(urlState.parseUrlState('?dag=2026-10-06&deel=nacht'), SAT), { date: '2026-10-06', part: 'nacht' });
    assert.equal(dayFromUrl(urlState.parseUrlState('?t=2026-10-03T08:00'), SAT), null);
    assert.equal(dayFromUrl(urlState.parseUrlState('?t=weekend'), SAT), null);
  });

  // 25 Dec 2026: /weg/n11/?dag=2026-12-01 said "Geen hinder gemeld" about 1 December. What has ended
  // is no longer in the data, so nothing is known about that day. The site led there itself: until the
  // next build the links of /vandaag/ and /dit-weekend/ hold the day they were made.
  it('a link to a day or moment before today opens on now', () => {
    const from = (qs) => urlState.withoutPast(urlState.parseUrlState(qs), SAT);
    const when = ({ moment, day, part }) => ({ moment, day, part });
    const none = { moment: null, day: null, part: null };
    assert.deepEqual(when(from('?dag=2026-10-02&deel=nacht&v=fiets')), none);
    assert.equal(from('?dag=2026-10-02&v=fiets').mode, 'fiets');
    assert.deepEqual(when(from('?t=2026-10-02T23:59')), none);
    for (const qs of ['?dag=2026-10-03', '?dag=2026-10-03&deel=ochtend', '?dag=2026-10-20', '?t=2026-10-03T00:00', '?t=morgen', '']) {
      const url = urlState.parseUrlState(qs);
      assert.equal(urlState.withoutPast(url, SAT), url, qs);
    }
  });

  it('the road answer on the map links to the road page only when that page exists', () => {
    const els = () => ({
      panel: { classList: { add() {}, remove() {} } },
      answer: { hidden: true, innerHTML: '', querySelector: () => null },
      summary: {},
      hiddenBtn: {},
    });
    const q = { mode: 'vracht', time: 'nu', moment: null, road: 'A27', query: '' };
    const hasRoadPage = (s) => s === 'a27';
    const withPage = els();
    panelAnswer.renderRoadAnswer(withPage, q, [], SAT, { hasRoadPage, onExit() {} });
    assert.match(withPage.answer.innerHTML, /<a class="btn btn--secondary answer__page" href="\/weg\/a27\/\?v=vracht">Per dag vooruitkijken op de A27 →<\/a>/);
    const without = els();
    panelAnswer.renderRoadAnswer(without, { ...q, road: 'A99' }, [], SAT, { hasRoadPage, onExit() {} });
    assert.doesNotMatch(without.answer.innerHTML, /answer__page/);
    const noManifest = els();
    panelAnswer.renderRoadAnswer(noManifest, q, [], SAT, { onExit() {} });
    assert.doesNotMatch(noManifest.answer.innerHTML, /answer__page/);
  });

  it('the page link leaves the headline of the card untouched', () => {
    const answer = { level: 'rijbaan', headline: 'Dicht in één richting bij Gorinchem', specifics: [], hidden: [], beyondHorizon: false, horizonMs: null };
    const base = { road: 'A27', whenLabel: 'nu', mode: 'auto', answer, total: 3 };
    const linked = answerCard.renderAnswerCard({ ...base, pageHref: '/weg/a27/', pageLabel: 'Per dag vooruitkijken op de A27 →' });
    assert.ok(linked.includes(`>${answerCard.cardHeadline(base)}</h2>`));
    assert.ok(linked.includes('answer--rijbaan'));
  });
});

describe('the forecast block keeps its place while the data loads (CLS)', () => {
  // The block is 400–950 px tall and used to appear from nothing ~1 s after the first paint,
  // pushing the map and the list a whole screen down (Cloudflare: CLS "poor" for 22 % of visits).
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

  // The coming days stand under the answer in the HTML too: a reader without a script, and Google,
  // see the same as the page script writes.
  it('the coming days follow the answer, in the build and in the script; not on a street page', () => {
    const slot = /<div class="forecast__answer forecast-snapshot">\{\{\{snapshotAnswer\}\}\}<\/div><div class="agenda">\{\{\{snapshotAgenda\}\}\}<\/div>/;
    for (const name of ['road.html', 'place.html', 'bridge.html']) assert.match(read(`../templates/${name}`), slot, name);
    assert.doesNotMatch(read('../templates/street.html'), /snapshotAgenda/);
    const src = read('../src/ui/forecast-block.ts');
    assert.match(src, /data-fc-answer><\/div>\s*<div class="agenda" data-fc-agenda><\/div>\s*<div class="forecast__when">/);
    assert.match(read('../src/styles/entity-list.css'), /\.agenda:empty\s*\{\s*display:\s*none/);
  });

  for (const name of ['road.html', 'place.html']) {
    it(`${name}: the forecast slot is reserved in the static HTML`, () => {
      const html = read(`../templates/${name}`);
      const slot = html.slice(html.indexOf('<section class="entity-forecast"'), html.indexOf('</section>', html.indexOf('<section class="entity-forecast"')));
      // With the build's snapshot the slot holds the morning's answer (data-reserve), else the skeleton.
      assert.match(slot, /id="entity-forecast" \{\{#if hasSnapshot\}\}data-reserve\{\{else\}\}data-pending\{\{\/if\}\} aria-label=/);
      assert.match(slot, /\{\{#if hasSnapshot\}\}<div class="forecast__answer forecast-snapshot">\{\{\{snapshotAnswer\}\}\}<\/div><div class="agenda">\{\{\{snapshotAgenda\}\}\}<\/div>\{\{else\}\}/);
      assert.match(slot, /<div class="forecast-pending" aria-hidden="true">/);
      // Screen readers hear that the answer is coming instead of an empty region.
      assert.match(slot, /<p class="sr-only">Het antwoord wordt geladen\.<\/p>/);
    });
  }

  // Until the web font is in, "Wegwerkzaamheden" beside the A27 sign was wider than a phone, and
  // the whole page 27 px too wide with it (measured with the fonts blocked, 24 Dec 2026).
  it('a title wider than the screen breaks instead of widening the page', () => {
    assert.match(read('../src/styles/pages.css'), /\.page-head h1,\s*\.entity-hero h1\s*\{[^}]*overflow-wrap:\s*break-word/);
    // Beside the road sign the title had 260 px on a phone and read "Wegwerkzaamhede / n N862",
    // beside the word TUNNEL "Heinenoordtunne / l" (2026-12-24). The answer card right under it
    // opens with the road sign, and the title says "tunnel" itself. Both classes of the header in the
    // selector: `.entity-hero .badge` further down sets a display too.
    assert.match(read('../src/styles/pages.css'), /@media \(max-width: 480px\) \{\s*\.entity-hero\.entity-hero--compact > \.badge \{ display: none; \}/);
  });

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
    // The stylesheets come after this line and have the same weight: 156 px of nothing under the answer.
    assert.match(read('../templates/_head.html'), /\.entity-forecast\[data-reserve\]\s*\{\s*min-height:\s*0 !important;?\s*\}/);
  });

  // /files/ has no list in its HTML. The text under the list stood on top of the page and jumped off the screen when
  // the rows came: 0.138 of layout shift on a phone, above the 0.1 Google asks for (measured 2 Jan 2027).
  it('a list that still has to load holds its room', () => {
    assert.match(read('../src/styles/pages.css'), /\.list-items\[aria-busy='true'\]\s*\{\s*min-height:\s*560px;\s*\}/);
    assert.match(read('../templates/_head.html'), /<noscript><style>[^<]*\.list-items\[aria-busy\]\s*\{\s*min-height:\s*0 !important;?\s*\}[^<]*<\/style><\/noscript>/);
    assert.match(read('../templates/list.html'), /id="list-items"[^>]*\{\{#if isLive\}\}\{\{#unless hasSnapshot\}\} aria-busy="true"\{\{\/unless\}\}\{\{\/if\}\}/);
    assert.match(read('../templates/province.html'), /id="list-items"[^>]*\{\{#unless hasSnapshot\}\} aria-busy="true"\{\{\/unless\}\}/);
  });

  // /bruggen/, /wegen/ and /plaatsen/ have another list under it, and a quiet province none: 560 px of nothing.
  it('a list without rows holds no room', () => {
    const css = read('../src/styles/pages.css') + read('../templates/_head.html');
    assert.doesNotMatch(css, /\.list-items:empty/);
    assert.doesNotMatch(css, /\.list-items\s*\{[^}]*min-height/, '48 px above the filter field of /wegen/');
  });

  // The script writes both in one box with room between them; the heading of the build stood against the card.
  it('the days of the build stand apart from the card', () => {
    assert.match(read('../src/styles/pages.css'), /\.forecast-snapshot \+ \.agenda\s*\{\s*margin-top:\s*var\(--s-3\)/);
  });

  it('the block releases its slot as soon as it has written its markup', () => {
    const src = read('../src/ui/forecast-block.ts');
    const markup = src.indexOf("root.innerHTML = `<div class=\"forecast__mode\"");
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
