/**
 * A page per closed street (/straat/<straat>-<plaats>/).
 *
 * On the Dutch sister site the searches that name a street ("<straat> <plaats> afgesloten") landed
 * on a gemeente page with dozens of meldingen, at position 5.3 on average (Search Console, 28 days
 * to 3 December 2026). These tests pin which melding belongs to which street, which streets get a
 * page, and what that page says.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { answer, entitySnapshot, roadQuestions, street } from './helpers/src.mjs';
import { generate } from '../scripts/gen-pages.mjs';
import { PAGE_TYPES, buildModel, pageContext, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { createFingerprinter, createSnapshotter, loadSnapshotModules } from '../scripts/lib/snapshot.mjs';
import { MAX_STREET_LINKS, collectStreets, detourHtml, streetTitle } from '../scripts/lib/street-pages.mjs';
import { TITLE_MAX } from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const quiet = () => {};
/** Friday 4 December 2026, 13:00 in Belgium. */
const NOW = Date.parse('2026-12-04T12:00:00Z');

const visibleText = (html) => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

/** A closure of the Stationsstraat in Ledeberg (Gent), 20 November to 18 December. */
const item = (props = {}, detail = {}) => {
  const id = props.id ?? 'T1';
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[3.74, 51.035], [3.75, 51.039]] },
      properties: {
        id, cat: 'afsluiting', sub: 'roadClosed', sev: 2, title: 'Stationsstraat, Ledeberg', roadType: 'lokaal',
        gemeente: 'Gent', woonplaats: 'Ledeberg', prov: 'Oost-Vlaanderen', start: '2026-11-20T06:00:00Z', end: '2026-12-18T16:00:00Z',
        closed: true, src: 'Stad Gent', imp: 'dicht', ...props,
      },
    },
    d: { id, src: 'Stad Gent', street: 'Stationsstraat', ...detail },
  };
};

describe('which melding belongs to which street (data/street.ts)', () => {
  it('the street is the geocoded one, and only of a melding without a road number', () => {
    assert.equal(street.streetOf(item()), 'Stationsstraat');
    assert.equal(street.streetOf(item({ road: 'N9' })), null, 'a numbered road has its own page');
    assert.equal(street.streetOf(item({}, { street: undefined })), null);
    assert.equal(street.streetOf({ f: item().f, d: null }), null, 'no detail (index fallback): no street');
  });

  it('the geocoder may have picked the cross street: the melding must name the street itself', () => {
    assert.equal(street.namesStreet(item(), 'Stationsstraat'), true);
    assert.equal(street.namesStreet(item({ title: 'Afsluiting, Ledeberg' }, { desc: 'Rioolwerk aan de stationsstraat.' }), 'Stationsstraat'), true, 'in the description, any case');
    assert.equal(street.namesStreet(item({ title: 'Afsluiting, Ledeberg' }), 'Stationsstraat'), false);
    assert.equal(street.namesStreet(item({ title: 'Kerkstraatje, Ledeberg' }), 'Kerkstraat'), false, 'whole words only');
    assert.equal(street.namesStreet(item({ title: 'Burg van Holthelaan, Ledeberg' }), 'Burg. Van Holthelaan'), true, 'punctuation does not matter');
  });

  it('a street page shows the lasting meldingen of that street in that woonplaats', () => {
    const on = street.onStreet('Stationsstraat', 'Ledeberg');
    assert.equal(on(item()), true);
    assert.equal(on(item({ cat: 'werk', imp: 'hinder' })), true, 'works without a closure show too');
    assert.equal(on(item({ cat: 'file' })), false, 'a queue is gone within the hour');
    assert.equal(on(item({ woonplaats: 'Drongen' })), false, 'the same street name in another deelgemeente');
    assert.equal(on(item({}, { street: 'Brusselsesteenweg' })), false);
    assert.equal(on(item({ road: 'N9' })), false);
  });

  it('a street gets a page for works or a closure that shuts it for cars for two weeks or longer', () => {
    const p = (props) => item(props).f.properties;
    assert.equal(street.earnsStreetPage(p(), NOW), true);
    assert.equal(street.earnsStreetPage(p({ imp: 'rijbaan' }), NOW), true, 'one direction closed counts');
    assert.equal(street.earnsStreetPage(p({ cat: 'werk' }), NOW), true);
    assert.equal(street.earnsStreetPage(p({ end: undefined }), NOW), true, 'no end given');
    assert.equal(street.earnsStreetPage(p({ start: '2026-12-03T06:00:00Z', end: '2026-12-05T16:00:00Z' }), NOW), false, 'three days stays on the page of its place');
    assert.equal(street.earnsStreetPage(p({ start: '2026-12-01T06:00:00Z', end: '2026-12-11T16:00:00Z' }), NOW), false, 'ten days: gone before Google has the page');
    assert.equal(street.STREET_MIN_CLOSURE_DAYS, 14);
    assert.equal(street.earnsStreetPage(p({ end: '2026-12-04T11:00:00Z' }), NOW), false, 'already over');
    assert.equal(street.earnsStreetPage(p({ imp: 'hinder' }), NOW), false);
    assert.equal(street.earnsStreetPage(p({ veh: ['bicycle'] }), NOW), false, 'closed for cyclists only');
    assert.equal(street.earnsStreetPage(p({ veh: ['car', 'lorry'] }), NOW), true);
  });

  it('a weekly market does not earn a page (seen on the Dutch sister site, 2026-12-04)', () => {
    // One melding of two years that closes the street on Tuesdays, 10:00–17:00.
    const market = item({ cat: 'evenement', sub: 'market', title: 'Wekelijkse markt, Ledeberg', start: '2026-12-08T10:00:00Z', end: '2028-11-28T17:00:00Z', per: true });
    assert.equal(street.earnsStreetPage(market.f.properties, NOW), false);
  });

  it('works that close the street only in blocks do not earn a page', () => {
    // Three weeks of works with the street closed at night only: `imp` is the heaviest verdict of
    // the whole timeline, so the melding reads "dicht" while by day everyone drives through.
    assert.equal(street.earnsStreetPage(item({ cat: 'werk', per: true }).f.properties, NOW), false);
    assert.equal(street.earnsStreetPage(item({ cat: 'werk' }).f.properties, NOW), true);
  });

  it('the name in a sentence and in the URL', () => {
    assert.equal(street.streetWithArticle('Stationsstraat'), 'de Stationsstraat');
    assert.equal(street.streetWithArticle('Henri Dunantlaan'), 'de Henri Dunantlaan');
    assert.equal(street.streetWithArticle('Koningsplein'), 'het Koningsplein');
    assert.equal(street.streetWithArticle('Peperbos'), 'Peperbos', 'no guessed article');
    assert.equal(street.streetSlug('Henri Dunantlaan', 'ledeberg'), 'henri-dunantlaan-ledeberg');
    assert.equal(street.streetKey('Burg. Van Holthelaan'), street.streetKey('burg van holthelaan'));
  });
});

describe('the answer on a street page', () => {
  const subject = { kind: 'straat', name: 'Stationsstraat' };

  it('the headline names the street, not "bij <plaats>"', () => {
    const a = answer.answerFor([item()], 'auto', { kind: 'moment', at: NOW }, subject, NOW);
    assert.equal(a.headline, 'Stationsstraat dicht');
    const oneWay = answer.answerFor([item({ imp: 'rijbaan' })], 'auto', { kind: 'moment', at: NOW }, subject, NOW);
    assert.match(oneWay.headline, /^Stationsstraat dicht in één richting/);
  });

  it('the four questions people type, about this street', () => {
    const qs = roadQuestions.streetQuestions([item()], 'Stationsstraat', 'de Stationsstraat', NOW);
    assert.deepEqual(qs.map((q) => q.q), [
      'Is de Stationsstraat vandaag dicht?',
      'Is de Stationsstraat vannacht dicht?',
      'Is de Stationsstraat dit weekend dicht?',
      'Hoe lang is de Stationsstraat nog dicht?',
    ]);
    assert.equal(qs[0].a, 'Ja. Stationsstraat dicht (hele dag).');
    assert.match(qs[3].a, /^Stationsstraat dicht: tot .*18 dec/);
  });

  it('a street whose closure is over says so, with the same words as a road', () => {
    const qs = roadQuestions.streetQuestions([], 'Koningsplein', 'het Koningsplein', NOW);
    assert.equal(qs[0].a, 'Nee, voor vandaag is op het Koningsplein geen afsluiting gemeld.');
    assert.equal(qs[3].a, 'Nu is het Koningsplein niet dicht, en voor de komende 30 dagen is geen afsluiting gemeld.');
  });

  it('the card asks about the street and the stamp counts the meldingen on it', () => {
    const snap = entitySnapshot.entitySnapshot({ items: [item()], subject, now: NOW, asOf: 'vr 4 dec 13:00', mapHref: '/#c=3.745,51.037&z=15', bridge: 'de Stationsstraat in Ledeberg' });
    assert.match(visibleText(snap.answerHtml), /Kan ik nu over de Stationsstraat in Ledeberg\?/);
    assert.match(visibleText(snap.listHtml), /Stand van vr 4 dec 13:00: 1 melding op de Stationsstraat in Ledeberg, nu en de komende 30 dagen\./);
    assert.equal(snap.headline, 'Stationsstraat dicht');
  });
});

const mods = await loadSnapshotModules();
const lists = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, listsDir: LISTS, warn: quiet }).lists;

/** Entity files as loadEntityFiles returns them: gemeente slug → items. */
const files = (bySlug) => ({ roads: new Map(), gemeenten: new Map(Object.entries(bySlug)), failed: 0 });

const GENT = [
  item(),
  item({ id: 'T2', cat: 'werk', imp: 'hinder', title: 'Stationsstraat, Ledeberg', start: '2026-12-10T06:00:00Z', end: '2026-12-12T16:00:00Z' }),
  // Geocoded on the Europalaan, but the text only names the Beneluxlaan: no page for the Europalaan.
  item({ id: 'T3', title: 'Beneluxlaan, Ledeberg' }, { street: 'Europalaan' }),
  item({ id: 'T4', title: 'Baarledorpstraat, Drongen', woonplaats: 'Drongen', start: '2026-12-01T06:00:00Z', end: '2026-12-03T16:00:00Z' }, { street: 'Baarledorpstraat' }),
  item({ id: 'T5', title: 'Deinsesteenweg, Drongen', woonplaats: 'Drongen', end: undefined }, { street: 'Deinsesteenweg' }),
  item({ id: 'T6', road: 'E17', title: 'E17 · Gentbrugge' }, { street: undefined }),
];
// Lommel is the only place of the gemeente Lommel: /plaats/lommel/ redirects to the gemeente page.
const LOMMEL = [
  item({ id: 'N1', title: 'Stationsstraat, Lommel', gemeente: 'Lommel', woonplaats: 'Lommel', prov: 'Limburg', src: 'Stad Lommel' }, { detour: 'Omleiding via de Koning Albertlaan en de Norbert Neeckxlaan.' }),
];
const FILES = files({ gent: GENT, lommel: LOMMEL });
const STREETS = collectStreets({ mods, files: FILES, lists, now: NOW });

describe('which streets get a page (scripts/lib/street-pages.mjs collectStreets)', () => {
  it('one page per street and woonplaats with a closure that earns it', () => {
    assert.deepEqual(STREETS.map((s) => s.slug).sort(), ['deinsesteenweg-drongen', 'stationsstraat-ledeberg', 'stationsstraat-lommel']);
  });

  it('carries what the page needs: names, the files to read and a point for the map', () => {
    const s = STREETS.find((x) => x.slug === 'stationsstraat-ledeberg');
    assert.deepEqual(
      { street: s.street, named: s.named, woonplaats: s.woonplaats, placeSlug: s.placeSlug, gemeente: s.gemeente, gemeenteSlug: s.gemeenteSlug, prov: s.prov },
      { street: 'Stationsstraat', named: 'de Stationsstraat', woonplaats: 'Ledeberg', placeSlug: 'ledeberg', gemeente: 'Gent', gemeenteSlug: 'gent', prov: 'Oost-Vlaanderen' },
    );
    assert.ok(Math.abs(s.lon - 3.745) < 0.01 && Math.abs(s.lat - 51.037) < 0.01, 'the middle of the closure');
  });

  it('without entity files, or with a file that failed to load, there are no street pages', () => {
    assert.deepEqual(collectStreets({ mods, files: null, lists, now: NOW }), []);
    assert.deepEqual(collectStreets({ mods, files: files({ gent: undefined, lommel: null }), lists, now: NOW }), []);
  });

  it('a street name that leaves no slug, or a woonplaats the lists do not know, gives no page', () => {
    const odd = files({ gent: [item({ title: '!!!, Ledeberg' }, { street: '!!!' }), item({ id: 'X2', woonplaats: 'Nergenshuizen' })] });
    assert.deepEqual(collectStreets({ mods, files: odd, lists, now: NOW }), []);
  });

  it('a street name too long for a folder name gives no page instead of a failed build', () => {
    const name = `${'Lange'.repeat(40)}weg`;
    const long = files({ gent: [item({ title: `${name}, Ledeberg` }, { street: name })] });
    assert.deepEqual(collectStreets({ mods, files: long, lists, now: NOW }), []);
  });
});

describe('the street page', () => {
  const live = { index: { rows: [], generated: '2026-12-04T11:50:00Z' }, meta: { generated: '2026-12-04T11:50:00Z' } };
  const snapshotFor = createSnapshotter({ mods, live, files: FILES, now: NOW });
  const fingerprintFor = createFingerprinter({ mods, live, files: FILES, now: NOW });
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, snapshotFor, streets: STREETS, now: new Date(NOW), warn: quiet });
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const page = model.byPath.get('/straat/stationsstraat-ledeberg/');
  const html = renderPage(page, model, templates);
  const text = visibleText(html);

  it('is a page type of its own, in the sitemap, and never thin or quiet', () => {
    assert.ok(PAGE_TYPES.includes('street'));
    assert.equal(page.type, 'street');
    assert.equal(page.sitemap, true);
    assert.equal(model.counts.streets, 3);
    assert.match(html, /<meta name="robots" content="index, follow/);
  });

  it('the snapshot holds only the meldingen of this street', () => {
    const snap = snapshotFor(page, { mapHref: '/' });
    assert.equal(snap.count, 2, 'the closure and the works that follow, not the rest of Gent');
    assert.match(visibleText(snap.listHtml), /2 meldingen op de Stationsstraat in Ledeberg/);
    assert.match(snap.questionsHtml, /Is de Stationsstraat vandaag dicht\?/);
    assert.equal(snap.closure.src, 'Stad Gent');
    assert.match(snap.closure.period, /20 nov .* 18 dec/);
    assert.match(snap.howLong, /^Stationsstraat dicht: tot /);
  });

  it('the title asks what people type, within 60 characters', () => {
    const ctx = pageContext(page, model);
    assert.equal(ctx.title, 'Stationsstraat Ledeberg (Gent) afgesloten: tot wanneer?');
    assert.match(ctx.title, /^Stationsstraat Ledeberg/, 'the search term first');
    assert.ok(ctx.title.length <= TITLE_MAX);
    const detour = pageContext(model.byPath.get('/straat/stationsstraat-lommel/'), model);
    assert.equal(detour.title, 'Stationsstraat Lommel afgesloten: tot wanneer en omleiding', 'the title promises a detour only when the melding has one');
    assert.ok(detour.title.length <= TITLE_MAX);
    const long = streetTitle({ street: 'Burgemeester Vandenbogaerdelaan', woonplaats: 'Sint-Amandsberg', gemeente: 'Gent' }, { hasDetour: true });
    assert.ok(long.length <= TITLE_MAX, long);
    assert.match(long, /^Burgemeester Vandenbogaerdelaan Sint-Amandsberg afgesloten/);
  });

  it('the description is the answer of this street, with the moment of the data', () => {
    const ctx = pageContext(page, model);
    assert.match(ctx.description, /^Is de Stationsstraat in Ledeberg afgesloten\? Stationsstraat dicht: tot .*18 dec.*\. Stand vr 4 dec 12:50\./);
    assert.ok(ctx.description.length <= 158, ctx.description);
  });

  it('heading, answer, list and question block are in the HTML as served', () => {
    assert.match(html, /<h1>Stationsstraat in Ledeberg afgesloten\?<\/h1>/);
    assert.match(text, /Kan ik nu over de Stationsstraat in Ledeberg\?/);
    assert.match(text, /Is de Stationsstraat vandaag dicht\? Ja\. Stationsstraat dicht/);
    assert.match(text, /Stand van vr 4 dec 12:50: 2 meldingen op de Stationsstraat in Ledeberg/);
    assert.match(html, /<body data-page="street" data-street="Stationsstraat" data-street-named="de Stationsstraat" data-place-name="Ledeberg" data-gemeente-slug="gent"/);
  });

  it('the facts of the closure come from its melding: period, publisher and detour', () => {
    assert.match(text, /Gemeld door Stad Gent/);
    assert.doesNotMatch(text, /Omleiding Het verkeer/, 'no detour given: no detour row');
    const lommel = visibleText(renderPage(model.byPath.get('/straat/stationsstraat-lommel/'), model, templates));
    assert.match(lommel, /Omleiding Omleiding via de Koning Albertlaan en de Norbert Neeckxlaan\./);
  });

  it('a detour that names no route is not shown; nor a line with a phone number or an e-mail address', () => {
    assert.equal(detourHtml('Omleiding 1\nOmleiding 2'), '');
    assert.equal(detourHtml('Volg de borden'), '');
    assert.equal(detourHtml(undefined), '');
    assert.equal(detourHtml('Omleiding via de N9 en de R0.'), 'Omleiding via de N9 en de R0.');
    // The publisher's free text is not ours to publish (belgie/README.md: no phone numbers or
    // e-mail addresses): a line with one is dropped.
    assert.equal(detourHtml('Omleiding via de Brusselsesteenweg. Vragen? Bel 0470 12 34 56.'), '');
    assert.equal(detourHtml('Omleiding via de Brusselsesteenweg, info: jan@aannemer.example'), '');
    assert.equal(detourHtml('Omleiding via N9 en R0. Volg borden: 3'), 'Omleiding via N9 en R0. Volg borden: 3');
    assert.equal(
      detourHtml('Omleiding via Lange Laan & Bergwal.\nOmleiding 1\nOmleiding via Bergwal en Lange Laan.'),
      'Omleiding via Lange Laan &amp; Bergwal.<br>Omleiding via Bergwal en Lange Laan.',
    );
  });

  it('links back to its place and gemeente; a place merged into its gemeente has one link', () => {
    assert.match(html, /<a href="\/plaats\/ledeberg\/">/);
    assert.match(html, /<a href="\/gemeente\/gent\/">/);
    const lommel = renderPage(model.byPath.get('/straat/stationsstraat-lommel/'), model, templates);
    assert.match(lommel, /<a href="\/gemeente\/lommel\/">/);
    assert.doesNotMatch(lommel, /href="\/plaats\/lommel\/"/, '/plaats/lommel/ redirects to the gemeente page');
  });

  it('a street name cannot break out of the HTML', () => {
    const evil = collectStreets({
      mods, lists, now: NOW,
      files: files({ gent: [item({ title: '"><script>alert(1)</script>laan, Ledeberg' }, { street: '"><script>alert(1)</script>laan' })] }),
    });
    assert.equal(evil.length, 1);
    const m = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, streets: evil, warn: quiet });
    const out = renderPage(m.pages.find((p) => p.type === 'street'), m, templates);
    assert.doesNotMatch(out, /<script>alert/);
    assert.match(m.pages.find((p) => p.type === 'street').path, /^\/straat\/[a-z0-9-]+\/$/);
  });

  it('the sitemap day follows the meldingen of the street', () => {
    const h = fingerprintFor(page);
    assert.match(h, /^[0-9a-f]{12}$/);
    assert.notEqual(h, fingerprintFor(model.byPath.get('/straat/deinsesteenweg-drongen/')));
  });

  it('gemeente and woonplaats pages link to their closed streets', () => {
    const gemeente = renderPage(model.byPath.get('/gemeente/gent/'), model, templates);
    assert.match(gemeente, /<h2[^>]*>Langer afgesloten straten in Gent<\/h2>/);
    assert.match(gemeente, /<a class="chip" href="\/straat\/stationsstraat-ledeberg\/">Stationsstraat, Ledeberg<\/a>/, 'a deelgemeente of the gemeente is named');
    assert.match(gemeente, /<a class="chip" href="\/straat\/deinsesteenweg-drongen\/">Deinsesteenweg, Drongen<\/a>/);
    const drongen = renderPage(model.byPath.get('/plaats/drongen/'), model, templates);
    assert.match(drongen, /<a class="chip" href="\/straat\/deinsesteenweg-drongen\/">Deinsesteenweg<\/a>/);
    assert.doesNotMatch(drongen, /stationsstraat-ledeberg/);
    assert.match(renderPage(model.byPath.get('/gemeente/lommel/'), model, templates), /<a class="chip" href="\/straat\/stationsstraat-lommel\/">Stationsstraat<\/a>/, 'in the place of the same name: the street alone');
    assert.doesNotMatch(renderPage(model.byPath.get('/plaats/heverlee/'), model, templates), /class="closed-streets"/, 'no streets: no block');
  });

  it('a gemeente with very many closed streets links to the first ones by name', () => {
    // A big city can have dozens at once; a street left out would have no link to it at all.
    assert.ok(MAX_STREET_LINKS >= 100);
  });

  it('without live data there are no street pages, and the build still works', () => {
    const plain = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, warn: quiet });
    assert.equal(plain.pages.filter((p) => p.type === 'street').length, 0);
    assert.equal(plain.counts.streets, 0);
  });

  it('the generator writes the pages and lists them in the sitemap', () => {
    const out = mkdtempSync(join(tmpdir(), 'wegwerk-straat-'));
    try {
      const log = console.log;
      console.log = quiet;
      let result;
      try {
        result = generate({ out, lists: LISTS, quiet: true, snapshotFor, fingerprintFor, streets: STREETS, now: new Date(NOW) });
      } finally {
        console.log = log;
      }
      assert.equal(result.written.street, 3);
      assert.ok(existsSync(join(out, 'straat', 'stationsstraat-ledeberg', 'index.html')));
      const sitemaps = ['sitemap.xml', 'sitemap-1.xml', 'sitemap-pages.xml'].filter((f) => existsSync(join(out, f))).map((f) => readFileSync(join(out, f), 'utf8')).join('\n');
      assert.match(sitemaps, /\/straat\/stationsstraat-ledeberg\//);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
