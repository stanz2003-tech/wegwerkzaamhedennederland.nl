/**
 * FAQ answers that read the same on every road and place page are what an AdSense reviewer calls
 * "content van weinig waarde" (the Dutch sister site was rejected for it, 2026-11-09). So "who
 * reported the work" comes from the page's own meldingen, and the general text stands once, in
 * /veelgestelde-vragen/ and the guides.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { entitySnapshot } from './helpers/src.mjs';
import { buildModel, renderPage, PAGE_TYPES } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { authoritySentence, placeFaq, placeIntro, roadFaq, roadIntro } from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};
const NOW = loadFixtureData().now;

describe('authorities in the snapshot', () => {
  it('counts the publishers of the meldingen the stamp counts, most first', () => {
    const snap = entitySnapshot.entitySnapshot({
      items: readJson('roads/e40.json').items,
      subject: { kind: 'road', name: 'E40' },
      roadType: 'E',
      now: NOW,
      asOf: 'wo 9 sep 14:00',
      mapHref: '/#weg=e40',
    });
    assert.ok(snap.authorities.length > 0, 'the fixture E40 has publishers');
    assert.ok(snap.authorities.reduce((s, a) => s + a.count, 0) <= snap.count, 'no melding is counted for two publishers');
    for (let i = 1; i < snap.authorities.length; i++) assert.ok(snap.authorities[i - 1].count >= snap.authorities[i].count);
  });

  it('leaves out items outside the count and publishers without a name', () => {
    const f = (id, src) => ({ f: { properties: { id, src } }, d: null });
    const items = [f('a', 'Agentschap Wegen en Verkeer'), f('b', 'Agentschap Wegen en Verkeer'), f('c', 'Stad Gent'), f('d', ''), f('e', 'Fluvius')];
    const list = entitySnapshot.authoritiesOf(items, new Set(['a', 'b', 'c', 'd']));
    assert.deepEqual(list, [{ name: 'Agentschap Wegen en Verkeer', count: 2 }, { name: 'Stad Gent', count: 1 }]);
  });
});

describe('authoritySentence', () => {
  const two = [{ name: 'Agentschap Wegen en Verkeer', count: 7 }, { name: 'Stad Gent', count: 1 }];

  it('names the publishers with their numbers and the moment of the data', () => {
    assert.equal(
      authoritySentence(two, 'op de N70', 'ma 9 nov 14:12'),
      'Op ma 9 nov 14:12 kwamen de 8 meldingen op de N70 van Agentschap Wegen en Verkeer (7) en Stad Gent (1).',
    );
    assert.equal(
      authoritySentence([{ name: 'Gemeente Lommel', count: 1 }], 'in Lommel', 'ma 9 nov 14:12'),
      'Op ma 9 nov 14:12 was er één melding in Lommel, ingegeven door Gemeente Lommel.',
    );
    assert.equal(authoritySentence([{ name: 'Stad Gent', count: 3 }], 'op de N9', ''), 'De 3 meldingen op de N9 kwamen van Stad Gent.');
  });

  it('shows at most five publishers and is null without any', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ name: `Gemeente ${i}`, count: 10 - i }));
    assert.match(authoritySentence(many, 'op de N1', 'x'), /Gemeente 4 \(6\) en nog 2 andere\.$/);
    assert.equal(authoritySentence([], 'op de N1', 'x'), null);
    assert.equal(authoritySentence(null, 'op de N1', 'x'), null);
  });

  it('adds meldingen without a publisher so the total matches the stamp above the list', () => {
    assert.equal(
      authoritySentence([{ name: 'Stad Gent', count: 3 }], 'op de N9', 'x', 4),
      'Op x kwamen de 4 meldingen op de N9 van Stad Gent (3) en 1 zonder opgegeven bron.',
    );
    assert.equal(authoritySentence([{ name: 'Stad Gent', count: 3 }], 'op de N9', '', 3), 'De 3 meldingen op de N9 kwamen van Stad Gent.');
  });

  it('escapes names in the HTML answer', () => {
    assert.match(authoritySentence([{ name: 'A&B <x>', count: 2 }], 'op de N1', 'x'), /A&amp;B &lt;x&gt;/);
  });
});

describe('FAQ answers from the page data', () => {
  const data = { authorities: [{ name: 'Agentschap Wegen en Verkeer', count: 7 }, { name: 'Stad Gent', count: 1 }], asOf: 'ma 9 nov 14:12' };

  it('a road with data asks who reported the work and answers from it; without data the general text stays', () => {
    const withData = roadFaq({ road: 'N70', type: 'N' }, data);
    assert.equal(withData[1].q, 'Wie heeft de werken op de N70 gemeld?');
    assert.match(withData[1].a, /^Op ma 9 nov 14:12 kwamen de 8 meldingen op de N70 van Agentschap Wegen en Verkeer \(7\)/);
    assert.doesNotMatch(withData[1].a, /meestal gewestwegen/);
    assert.match(roadFaq({ road: 'N70', type: 'N' })[1].a, /N-wegen zijn in Vlaanderen meestal gewestwegen/);
    assert.match(roadFaq({ road: 'N70', type: 'N' }, { authorities: [], asOf: 'x' })[1].q, /^Wie beheert de N70\?$/);
    assert.match(roadFaq({ road: 'E40', type: 'E' })[1].a, /Agentschap Wegen en Verkeer \(AWV\)/, 'motorways name their manager');
  });

  it('never promises how early a work is published, and quotes no phone number', () => {
    for (const entry of [{ road: 'N70', type: 'N' }, { road: 'E40', type: 'E' }, { road: 'R0', type: 'R' }]) {
      for (const { a } of [...roadFaq(entry), ...roadFaq(entry, data)]) {
        assert.doesNotMatch(a, /\d{3,4}[ -]?\d{2,}[ -]?\d{2,}/, 'no phone number');
        assert.doesNotMatch(a, /weken vooruit|altijd|gegarandeerd/i);
      }
    }
  });

  it('a road with a route says where it runs; without one it says what the road is, and its own facts', () => {
    const withRoute = roadIntro({ road: 'E17', type: 'E', names: ['Antwerpen → Gent → Kortrijk'], aliases: ['A14'] });
    assert.match(withRoute, /^<p>De E17 loopt van Antwerpen via Gent naar Kortrijk\. De weg is een autosnelweg en draagt ook het nummer A14\.<\/p>/);
    assert.doesNotMatch(withRoute, /\s{2}/, 'no double space between the sentences');
    assert.match(roadIntro({ road: 'N999', type: 'N', names: [] }), /^<p>De N999 is een gewestweg\.<\/p>/);
    const withFacts = roadIntro({ road: 'N9', type: 'N', names: [] }, { gemeenten: ['Gent', 'Aalst'], provinces: ['Oost-Vlaanderen'] });
    assert.match(withFacts, /De N9 ligt in de provincie Oost-Vlaanderen\. De weg loopt door of langs Gent en Aalst\./);
  });

  // 2026-12-21, as on the Dutch site: "Hieronder staan de wegenwerken, afgesloten straten en
  // omleidingen in …" stood on every place page with only the name changed. With data the intro
  // gives this page's own numbers instead.
  it('with data the intro gives the numbers of the page instead of the sentence every page had', () => {
    const summary = '<p>Stand van ma 21 dec 13:12: in de gemeente Gent staan 46 meldingen.</p>';
    const gent = { naam: 'Gent', gemeente: 'Gent', prov: 'Oost-Vlaanderen' };
    const place = placeIntro(gent, 'gemeente', [{ naam: 'Gent' }, { naam: 'Ledeberg' }], { roads: ['E40'] }, summary);
    assert.match(place, /Gent ligt in de provincie Oost-Vlaanderen\./);
    assert.match(place, /staan 46 meldingen/);
    assert.doesNotMatch(place, /Hieronder staan/);
    assert.match(placeIntro(gent, 'gemeente', []), /Hieronder staan/, 'without data the general sentence stays');
    const road = roadIntro({ road: 'N9', type: 'N', names: [] }, {}, '<p>Stand van x: op de N9 staan 8 meldingen.</p>');
    assert.match(road, /op de N9 staan 8 meldingen/);
    assert.doesNotMatch(road, /Hieronder staan/);
    assert.match(roadIntro({ road: 'N9', type: 'N', names: [] }), /Hieronder staan/);
  });

  it('a place with data answers who reported the work; names stay plain text in the question', () => {
    const wezel = { naam: "'s-Gravenwezel", gemeente: 'Schilde', prov: 'Antwerpen' };
    const [withData] = placeFaq(wezel, 'woonplaats', data);
    assert.equal(withData.q, "Wie heeft de werken in 's-Gravenwezel gemeld?");
    assert.match(withData.a, /in &#39;s-Gravenwezel van Agentschap Wegen en Verkeer/, 'the HTML answer is escaped');
    assert.match(withData.a, /bij de gemeente Schilde terecht\.$/);
    const [fallback] = placeFaq(wezel, 'woonplaats');
    assert.equal(fallback.q, "Bij wie kan je terecht met een vraag over een werf in 's-Gravenwezel?");
  });
});

describe('rendered pages', () => {
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);

  it('no question on a road or place page is escaped twice', () => {
    const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
    for (const page of model.pages.filter((p) => p.type === 'road' || p.type === 'place')) {
      const questions = renderPage(page, model, templates).match(/<summary>[^<]*<\/summary>/g) ?? [];
      assert.ok(questions.length > 0, page.path);
      for (const q of questions) assert.doesNotMatch(q, /&amp;(?:#39|amp|quot);/, `${page.path}: ${q}`);
    }
  });

  it('a page with a snapshot gets the data answer in its HTML', () => {
    const snapshotFor = (page) =>
      page.path === '/weg/n70/'
        ? { count: 2, answerHtml: '', listHtml: '', questionsHtml: '', authorities: [{ name: 'Agentschap Wegen en Verkeer', count: 2 }], asOf: 'ma 9 nov 14:12' }
        : null;
    const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, snapshotFor, warn: quiet });
    const html = renderPage(model.byPath.get('/weg/n70/'), model, templates);
    assert.match(html, /Wie heeft de werken op de N70 gemeld\?/);
    assert.match(html, /kwamen de 2 meldingen op de N70 van Agentschap Wegen en Verkeer\./);
    assert.doesNotMatch(renderPage(model.byPath.get('/weg/n9/'), model, templates), /Wie heeft de werken op de N9 gemeld\?/, 'a page without a snapshot keeps the general question');
  });
});
