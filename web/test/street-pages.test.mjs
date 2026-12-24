/**
 * A page per closed street (/straat/<straat>-<plaats>/), since 2026-12-04.
 *
 * Search Console, 28 days to 3 December 2026: the searches that name a street ("nedereindseweg
 * nieuwegein afgesloten" 201 impressions, "rijksweg voorthuizen afgesloten" 246) landed on a
 * gemeente page with dozens of meldingen, at position 5.3 on average. These tests pin which
 * melding belongs to which street, which streets get a page, and what that page says.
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
const quiet = () => {};
/** Friday 4 December 2026, 13:00 in the Netherlands. */
const NOW = Date.parse('2026-12-04T12:00:00Z');

const visibleText = (html) => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

/** A closure of the Nedereindseweg in Utrecht, 10 November to 18 December. */
const item = (props = {}, detail = {}) => {
  const id = props.id ?? 'T1';
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[5.05, 52.06], [5.06, 52.064]] },
      properties: {
        id, cat: 'afsluiting', sub: 'roadClosed', sev: 2, title: 'Nedereindseweg, Utrecht', roadType: 'lokaal',
        gemeente: 'Utrecht', woonplaats: 'Utrecht', prov: 'Utrecht', start: '2026-11-10T06:00:00Z', end: '2026-12-18T16:00:00Z',
        closed: true, src: 'Gemeente Utrecht', imp: 'dicht', ...props,
      },
    },
    d: { id, src: 'Gemeente Utrecht', street: 'Nedereindseweg', ...detail },
  };
};

describe('which melding belongs to which street (data/street.ts)', () => {
  it('the street is the geocoded one, and only of a melding without a road number', () => {
    assert.equal(street.streetOf(item()), 'Nedereindseweg');
    assert.equal(street.streetOf(item({ road: 'N408' })), null, 'a numbered road has its own page');
    assert.equal(street.streetOf(item({}, { street: undefined })), null);
    assert.equal(street.streetOf({ f: item().f, d: null }), null, 'no detail (index fallback): no street');
    // 2026-12-24: a local report next to the motorway has "A12" as its geocoded street.
    for (const name of ['A12', 'Rijksweg A12', 'Rijksweg-A58', 'Autosnelweg A2', 'Provincialeweg N215', 'Rijksweg A73 Roermond']) {
      assert.equal(street.streetOf(item({}, { street: name })), null, `${name}: a road number is no street name`);
    }
    for (const name of ['Parallelweg A9', 'Rijksweg', 'Rijksweg Noord', 'Plein 1944']) assert.equal(street.streetOf(item({}, { street: name })), name);
    assert.equal(street.streetOf(item({}, { street: 'Plein 1944' })), 'Plein 1944');
  });

  it('the geocoder may have picked the cross street: the melding must name the street itself', () => {
    assert.equal(street.namesStreet(item(), 'Nedereindseweg'), true);
    assert.equal(street.namesStreet(item({ title: 'Afsluiting, Utrecht' }, { desc: 'Rioolwerk aan de nedereindseweg.' }), 'Nedereindseweg'), true, 'in the description, any case');
    assert.equal(street.namesStreet(item({ title: 'Afsluiting, Utrecht' }), 'Nedereindseweg'), false);
    assert.equal(street.namesStreet(item({ title: 'Rijkswegstraat, Utrecht' }), 'Rijksweg'), false, 'whole words only');
    assert.equal(street.namesStreet(item({ title: 'Burg van Holthelaan, Utrecht' }), 'Burg. Van Holthelaan'), true, 'punctuation does not matter');
  });

  it('a street page shows the lasting meldingen of that street in that woonplaats', () => {
    const on = street.onStreet('Nedereindseweg', 'Utrecht');
    assert.equal(on(item()), true);
    assert.equal(on(item({ cat: 'werk', imp: 'hinder' })), true, 'works without a closure show too');
    assert.equal(on(item({ cat: 'file' })), false, 'a queue is gone within the hour');
    assert.equal(on(item({ woonplaats: 'De Meern' })), false, 'the same street name in another woonplaats');
    assert.equal(on(item({}, { street: 'Rijnenburgerlaan' })), false);
    assert.equal(on(item({ road: 'N408' })), false);
  });

  it('a street gets a page for works or a closure that shuts it for cars for 30 days or longer', () => {
    const p = (props) => item(props).f.properties;
    assert.equal(street.earnsStreetPage(p(), NOW), true);
    assert.equal(street.earnsStreetPage(p({ imp: 'rijbaan' }), NOW), true, 'one direction closed counts');
    assert.equal(street.earnsStreetPage(p({ cat: 'werk' }), NOW), true);
    assert.equal(street.earnsStreetPage(p({ end: undefined }), NOW), true, 'no end given');
    assert.equal(street.earnsStreetPage(p({ start: '2026-12-03T06:00:00Z', end: '2026-12-05T16:00:00Z' }), NOW), false, 'three days stays on the page of its place');
    assert.equal(street.earnsStreetPage(p({ start: '2026-12-01T06:00:00Z', end: '2026-12-11T16:00:00Z' }), NOW), false, 'ten days: gone before Google has the page');
    // 2026-12-19: 14 → 30 days, after Search Console's 404 mail of 17 Dec about ended street pages.
    assert.equal(street.STREET_MIN_CLOSURE_DAYS, 30);
    assert.equal(street.earnsStreetPage(p({ start: '2026-11-20T06:00:00Z', end: '2026-12-18T16:00:00Z' }), NOW), false, 'four weeks: too short since 2026-12-19');
    assert.equal(street.earnsStreetPage(p({ start: '2026-11-18T06:00:00Z', end: '2026-12-18T16:00:00Z' }), NOW), true, 'thirty days');
    assert.equal(street.earnsStreetPage(p({ end: '2026-12-04T11:00:00Z' }), NOW), false, 'already over');
    assert.equal(street.earnsStreetPage(p({ imp: 'hinder' }), NOW), false);
    assert.equal(street.earnsStreetPage(p({ veh: ['bicycle'] }), NOW), false, 'closed for cyclists only');
    assert.equal(street.earnsStreetPage(p({ veh: ['car', 'lorry'] }), NOW), true);
  });

  it('a weekly market does not earn a page (Markt Florijnburg, Nieuwegein, 2026-12-04)', () => {
    // One melding of two years that closes the street on Tuesdays, 10:00–17:00.
    const market = item({ cat: 'evenement', sub: 'market', title: 'Markt Florijnburg Iedere dinsdag, Nieuwegein', start: '2026-12-08T10:00:00Z', end: '2028-11-28T17:00:00Z', per: true });
    assert.equal(street.earnsStreetPage(market.f.properties, NOW), false);
  });

  it('works that close the street only in blocks do not earn a page (103 of 1,569 streets, 2026-12-04)', () => {
    // Three weeks of works with the street closed at night only: `imp` is the heaviest verdict of
    // the whole timeline, so the melding reads "dicht" while by day everyone drives through.
    assert.equal(street.earnsStreetPage(item({ cat: 'werk', per: true }).f.properties, NOW), false);
    assert.equal(street.earnsStreetPage(item({ cat: 'werk' }).f.properties, NOW), true);
  });

  it('the name in a sentence and in the URL', () => {
    assert.equal(street.streetWithArticle('Nedereindseweg'), 'de Nedereindseweg');
    assert.equal(street.streetWithArticle('Henri Dunantlaan'), 'de Henri Dunantlaan');
    assert.equal(street.streetWithArticle('Koningsplein'), 'het Koningsplein');
    assert.equal(street.streetWithArticle('Peperbos'), 'Peperbos', 'no guessed article');
    assert.equal(street.streetSlug('Henri Dunantlaan', 'deventer'), 'henri-dunantlaan-deventer');
    assert.equal(street.streetKey('Burg. Van Holthelaan'), street.streetKey('burg van holthelaan'));
  });
});

describe('the answer on a street page', () => {
  const subject = { kind: 'straat', name: 'Nedereindseweg' };

  it('the headline names the street, not "bij <plaats>"', () => {
    const a = answer.answerFor([item()], 'auto', { kind: 'moment', at: NOW }, subject, NOW);
    assert.equal(a.headline, 'Nedereindseweg dicht');
    const oneWay = answer.answerFor([item({ imp: 'rijbaan' })], 'auto', { kind: 'moment', at: NOW }, subject, NOW);
    assert.match(oneWay.headline, /^Nedereindseweg dicht in één richting/);
  });

  it('the four questions people type, about this street', () => {
    const qs = roadQuestions.streetQuestions([item()], 'Nedereindseweg', 'de Nedereindseweg', NOW);
    assert.deepEqual(qs.map((q) => q.q), [
      'Is de Nedereindseweg vandaag dicht?',
      'Is de Nedereindseweg vannacht dicht?',
      'Is de Nedereindseweg dit weekend dicht?',
      'Hoe lang is de Nedereindseweg nog dicht?',
    ]);
    assert.equal(qs[0].a, 'Ja. Nedereindseweg dicht (hele dag).');
    assert.match(qs[3].a, /^Nedereindseweg dicht: tot .*18 dec/);
  });

  it('a street whose closure is over says so, with the same words as a road', () => {
    const qs = roadQuestions.streetQuestions([], 'Koningsplein', 'het Koningsplein', NOW);
    assert.equal(qs[0].a, 'Nee, voor vandaag is op het Koningsplein geen afsluiting gemeld.');
    assert.equal(qs[3].a, 'Nu is het Koningsplein niet dicht, en voor de komende 30 dagen is geen afsluiting gemeld.');
  });

  it('the card asks about the street and the stamp counts the meldingen on it', () => {
    const snap = entitySnapshot.entitySnapshot({ items: [item()], subject, now: NOW, asOf: 'vr 4 dec 13:00', mapHref: '/#c=5.05,52.06&z=15', bridge: 'de Nedereindseweg in Utrecht' });
    assert.match(visibleText(snap.answerHtml), /Kan ik nu over de Nedereindseweg in Utrecht\?/);
    assert.match(visibleText(snap.listHtml), /Stand van vr 4 dec 13:00: 1 melding op de Nedereindseweg in Utrecht, nu en de komende 30 dagen\./);
    assert.equal(snap.headline, 'Nedereindseweg dicht');
  });
});

const mods = await loadSnapshotModules();
const lists = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, warn: quiet }).lists;

/** Entity files as loadEntityFiles returns them: gemeente slug → items. */
const files = (bySlug) => ({ roads: new Map(), gemeenten: new Map(Object.entries(bySlug)), failed: 0 });

const UTRECHT = [
  item(),
  item({ id: 'T2', cat: 'werk', imp: 'hinder', title: 'Nedereindseweg, Utrecht', start: '2026-12-10T06:00:00Z', end: '2026-12-12T16:00:00Z' }),
  // Geocoded on the Europalaan, but the text only names the Beneluxlaan: no page for the Europalaan.
  item({ id: 'T3', title: 'Beneluxlaan, Utrecht' }, { street: 'Europalaan' }),
  item({ id: 'T4', title: 'Rijksstraatweg, De Meern', woonplaats: 'De Meern', start: '2026-12-01T06:00:00Z', end: '2026-12-03T16:00:00Z' }, { street: 'Rijksstraatweg' }),
  item({ id: 'T5', title: 'Meerndijk, De Meern', woonplaats: 'De Meern', end: undefined }, { street: 'Meerndijk' }),
  item({ id: 'T6', road: 'A2', title: 'A2 · Oudenrijn' }, { street: undefined }),
];
const NIEUWEGEIN = [
  item({ id: 'N1', title: 'Nedereindseweg, Nieuwegein', gemeente: 'Nieuwegein', woonplaats: 'Nieuwegein', src: 'Gemeente Nieuwegein' }, { detour: 'Het verkeer wordt omgeleid via Structuurbaan en Galecopperlaan.' }),
];
const FILES = files({ utrecht: UTRECHT, nieuwegein: NIEUWEGEIN });
const STREETS = collectStreets({ mods, files: FILES, lists, now: NOW });

describe('which streets get a page (scripts/lib/street-pages.mjs collectStreets)', () => {
  it('one page per street and woonplaats with a closure that earns it', () => {
    assert.deepEqual(STREETS.map((s) => s.slug).sort(), ['meerndijk-de-meern', 'nedereindseweg-nieuwegein', 'nedereindseweg-utrecht']);
  });

  it('carries what the page needs: names, the files to read and a point for the map', () => {
    const s = STREETS.find((x) => x.slug === 'nedereindseweg-utrecht');
    assert.deepEqual(
      { street: s.street, named: s.named, woonplaats: s.woonplaats, placeSlug: s.placeSlug, gemeente: s.gemeente, gemeenteSlug: s.gemeenteSlug, prov: s.prov },
      { street: 'Nedereindseweg', named: 'de Nedereindseweg', woonplaats: 'Utrecht', placeSlug: 'utrecht', gemeente: 'Utrecht', gemeenteSlug: 'utrecht', prov: 'Utrecht' },
    );
    assert.ok(Math.abs(s.lon - 5.055) < 0.01 && Math.abs(s.lat - 52.062) < 0.01, 'the middle of the closure');
  });

  it('without entity files, or with a file that failed to load, there are no street pages', () => {
    assert.deepEqual(collectStreets({ mods, files: null, lists, now: NOW }), []);
    assert.deepEqual(collectStreets({ mods, files: files({ utrecht: undefined, nieuwegein: null }), lists, now: NOW }), []);
  });

  it('a street name that leaves no slug, or a woonplaats the lists do not know, gives no page', () => {
    const odd = files({ utrecht: [item({ title: '!!!, Utrecht' }, { street: '!!!' }), item({ id: 'X2', woonplaats: 'Nergenshuizen' })] });
    assert.deepEqual(collectStreets({ mods, files: odd, lists, now: NOW }), []);
  });

  it('a street name too long for a folder name gives no page instead of a failed build', () => {
    const name = `${'Lange'.repeat(40)}weg`;
    const long = files({ utrecht: [item({ title: `${name}, Utrecht` }, { street: name })] });
    assert.deepEqual(collectStreets({ mods, files: long, lists, now: NOW }), []);
  });
});

describe('the street page', () => {
  const live = { index: { rows: [], generated: '2026-12-04T11:50:00Z' }, meta: { generated: '2026-12-04T11:50:00Z' } };
  const snapshotFor = createSnapshotter({ mods, live, files: FILES, now: NOW });
  const fingerprintFor = createFingerprinter({ mods, live, files: FILES, now: NOW });
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, snapshotFor, streets: STREETS, now: new Date(NOW), warn: quiet });
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const page = model.byPath.get('/straat/nedereindseweg-utrecht/');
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
    assert.equal(snap.count, 2, 'the closure and the works that follow, not the rest of Utrecht');
    assert.match(visibleText(snap.listHtml), /2 meldingen op de Nedereindseweg in Utrecht/);
    assert.match(snap.questionsHtml, /Is de Nedereindseweg vandaag dicht\?/);
    assert.equal(snap.closure.src, 'Gemeente Utrecht');
    assert.match(snap.closure.period, /10 nov .* 18 dec/);
    assert.match(snap.howLong, /^Nedereindseweg dicht: tot /);
  });

  it('the title asks what people type, within 60 characters', () => {
    const ctx = pageContext(page, model);
    assert.equal(ctx.title, 'Nedereindseweg Utrecht afgesloten? Tot wanneer dicht');
    assert.ok(ctx.title.length <= TITLE_MAX);
    const detour = pageContext(model.byPath.get('/straat/nedereindseweg-nieuwegein/'), model);
    assert.equal(detour.title, 'Nedereindseweg Nieuwegein afgesloten? Tot wanneer, omleiding', 'the title promises a detour only when the melding has one');
    assert.ok(detour.title.length <= TITLE_MAX);
    const long = streetTitle({ street: 'Burgemeester Van Lanschotlaan', woonplaats: 'Rosmalen' }, { hasDetour: true });
    assert.ok(long.length <= TITLE_MAX, long);
    assert.match(long, /^Burgemeester Van Lanschotlaan Rosmalen afgesloten\?/);
  });

  it('the description is the answer of this street, with the moment of the data', () => {
    const ctx = pageContext(page, model);
    assert.match(ctx.description, /^Is de Nedereindseweg in Utrecht afgesloten\? Nedereindseweg dicht: tot .*18 dec.*\. Stand vr 4 dec 12:50\./);
    assert.ok(ctx.description.length <= 158, ctx.description);
  });

  it('heading, answer, list and question block are in the HTML as served', () => {
    assert.match(html, /<h1>Nedereindseweg in Utrecht afgesloten\?<\/h1>/);
    assert.match(text, /Kan ik nu over de Nedereindseweg in Utrecht\?/);
    assert.match(text, /Is de Nedereindseweg vandaag dicht\? Ja\. Nedereindseweg dicht/);
    assert.match(text, /Stand van vr 4 dec 12:50: 2 meldingen op de Nedereindseweg in Utrecht/);
    assert.match(html, /<body data-page="street" data-street="Nedereindseweg" data-street-named="de Nedereindseweg" data-place-name="Utrecht" data-gemeente-slug="utrecht"/);
  });

  it('the facts of the closure come from its melding: period, publisher and detour', () => {
    assert.match(text, /Gemeld door Gemeente Utrecht/);
    assert.doesNotMatch(text, /Omleiding Het verkeer/, 'no detour given: no detour row');
    const nieuwegein = visibleText(renderPage(model.byPath.get('/straat/nedereindseweg-nieuwegein/'), model, templates));
    assert.match(nieuwegein, /Omleiding Het verkeer wordt omgeleid via Structuurbaan en Galecopperlaan\./);
  });

  it('a detour that is only the name of a sign route is not shown (2,708 of 5,423 lines, 2026-12-04)', () => {
    assert.equal(detourHtml('Omleiding 1\nOmleiding 2'), '');
    assert.equal(detourHtml('Volg route A'), '');
    assert.equal(detourHtml(undefined), '');
    assert.equal(detourHtml('Het verkeer wordt omgeleid via nn, Bergwal, nn en Lange Laan.'), 'Het verkeer wordt omgeleid via Bergwal en Lange Laan.', 'a road without a name is left out');
    // The publisher's free text is not ours to publish: a line with a phone number or address is dropped.
    assert.equal(detourHtml('Het verkeer wordt omgeleid via Bergwal. Vragen? Bel Jan op 06-12345678.'), '');
    assert.equal(detourHtml('Het verkeer wordt omgeleid via Bergwal, info: jan@aannemer.example'), '');
    assert.equal(detourHtml('Het verkeer wordt omgeleid via N201 en A2. Volg borden: 3'), 'Het verkeer wordt omgeleid via N201 en A2. Volg borden: 3');
    assert.equal(
      detourHtml('Het verkeer wordt omgeleid via Lange Laan & Bergwal.\nOmleiding 1\nHet verkeer wordt omgeleid via Bergwal en Lange Laan.'),
      'Het verkeer wordt omgeleid via Lange Laan &amp; Bergwal.<br>Het verkeer wordt omgeleid via Bergwal en Lange Laan.',
    );
  });

  it('links back to its place and gemeente; a woonplaats merged into its gemeente has one link', () => {
    const meern = renderPage(model.byPath.get('/straat/meerndijk-de-meern/'), model, templates);
    assert.match(meern, /<a href="\/plaats\/de-meern\/">/);
    assert.match(meern, /<a href="\/gemeente\/utrecht\/">/);
    // Since 2026-12-19 the woonplaats Utrecht redirects to the gemeente too (pages.mjs mergedWoonplaatsen).
    assert.match(html, /<a href="\/gemeente\/utrecht\/">/);
    assert.doesNotMatch(html, /href="\/plaats\/utrecht\/"/, '/plaats/utrecht/ redirects to the gemeente page');
    const nieuwegein = renderPage(model.byPath.get('/straat/nedereindseweg-nieuwegein/'), model, templates);
    assert.match(nieuwegein, /<a href="\/gemeente\/nieuwegein\/">/);
    assert.doesNotMatch(nieuwegein, /href="\/plaats\/nieuwegein\/"/, '/plaats/nieuwegein/ redirects to the gemeente page');
  });

  it('a street name cannot break out of the HTML', () => {
    const evil = collectStreets({
      mods, lists, now: NOW,
      files: files({ utrecht: [item({ title: '"><script>alert(1)</script>laan, Utrecht' }, { street: '"><script>alert(1)</script>laan' })] }),
    });
    assert.equal(evil.length, 1);
    const m = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, streets: evil, warn: quiet });
    const out = renderPage(m.pages.find((p) => p.type === 'street'), m, templates);
    assert.doesNotMatch(out, /<script>alert/);
    assert.match(m.pages.find((p) => p.type === 'street').path, /^\/straat\/[a-z0-9-]+\/$/);
  });

  it('the sitemap day follows the meldingen of the street', () => {
    const h = fingerprintFor(page);
    assert.match(h, /^[0-9a-f]{12}$/);
    assert.notEqual(h, fingerprintFor(model.byPath.get('/straat/meerndijk-de-meern/')));
  });

  it('gemeente and woonplaats pages link to their closed streets', () => {
    const gemeente = renderPage(model.byPath.get('/gemeente/utrecht/'), model, templates);
    assert.match(gemeente, /<h2[^>]*>Langer afgesloten straten in de gemeente Utrecht<\/h2>/);
    assert.match(gemeente, /<a class="chip" href="\/straat\/nedereindseweg-utrecht\/">Nedereindseweg<\/a>/);
    assert.match(gemeente, /<a class="chip" href="\/straat\/meerndijk-de-meern\/">Meerndijk, De Meern<\/a>/, 'another woonplaats of the gemeente is named');
    const meern = renderPage(model.byPath.get('/plaats/de-meern/'), model, templates);
    assert.match(meern, /<a class="chip" href="\/straat\/meerndijk-de-meern\/">Meerndijk<\/a>/);
    assert.doesNotMatch(meern, /nedereindseweg-utrecht/);
    assert.doesNotMatch(renderPage(model.byPath.get('/plaats/lexmond/'), model, templates), /afgesloten straten/, 'no streets: no block');
  });

  it('a gemeente with very many closed streets links to the first ones by name', () => {
    // Rotterdam had 78 on 2026-12-04; a street left out would have no link to it at all.
    assert.ok(MAX_STREET_LINKS >= 100);
  });

  it('without live data there are no street pages, and the build still works', () => {
    const plain = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, warn: quiet });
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
        result = generate({ out, quiet: true, snapshotFor, fingerprintFor, streets: STREETS, now: new Date(NOW) });
      } finally {
        console.log = log;
      }
      assert.equal(result.written.street, 3);
      assert.ok(existsSync(join(out, 'straat', 'nedereindseweg-utrecht', 'index.html')));
      const sitemaps = ['sitemap.xml', 'sitemap-1.xml', 'sitemap-pages.xml'].filter((f) => existsSync(join(out, f))).map((f) => readFileSync(join(out, f), 'utf8')).join('\n');
      assert.match(sitemaps, /\/straat\/nedereindseweg-utrecht\//);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
