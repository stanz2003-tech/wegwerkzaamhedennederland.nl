/**
 * Titles and descriptions of the generated pages. The rules come from the Dutch sister site, where
 * Search Console showed that long titles were cut off or rewritten and that a date in a motorway
 * title cost clicks: the search term first, at most 60 characters, no site name on entity and list
 * pages, and never a day in a road title. For Belgium the word is "wegenwerken": the Dutch
 * "wegwerkzaamheden" is only the brand name (header, og:site_name) and never stands in a title or H1.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildModel, pageContext, renderPage, PAGE_TYPES } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { MAP_STATE_DISALLOW, buildRobots, buildSitemaps } from '../scripts/lib/sitemap.mjs';
import {
  TITLE_MAX, fitTitle, hasSameNameKern, placeDescription, placeHeading, placeIntro, placeTitle,
  roadDescription, roadHeading, roadTitle, todayLabel, weekendLabel,
} from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const LISTS = join(WEB_ROOT, 'fixtures', 'lists');
const SITE_URL = 'https://www.wegwerkzaamhedenbelgie.be';
const SITE_SUFFIX = ' | Wegwerk België';
const quiet = () => {};
const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
const BUILD = new Date('2026-10-20T04:41:00Z'); // the daily deploy, a Tuesday
const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, listsDir: LISTS, now: BUILD, warn: quiet });
const ctx = (path) => pageContext(model.byPath.get(path), model);

const gent = { naam: 'Gent', prov: 'Oost-Vlaanderen' };
const antwerpen = { naam: 'Antwerpen', prov: 'Antwerpen' };
const tieltWinge = { naam: 'Tielt-Winge', prov: 'Vlaams-Brabant' };
const ledeberg = { naam: 'Ledeberg', gemeente: 'Gent', prov: 'Oost-Vlaanderen' };

describe('road titles and descriptions', () => {
  it('put the road number first, fit 60 characters and carry no site name', () => {
    const title = roadTitle({ road: 'N70', type: 'N', names: [] });
    assert.equal(title, 'N70: wegenwerken, afsluitingen en omleidingen vandaag');
    assert.ok(title.length <= TITLE_MAX);
    assert.doesNotMatch(title, /\|/);
  });

  it('describe the road with its route, its other number and how fresh the data is', () => {
    const d = roadDescription({ road: 'E17', type: 'E', names: ['Antwerpen → Gent → Kortrijk'], aliases: ['A14'] });
    assert.match(d, /^Werken op de E17 \(Antwerpen – Kortrijk\), ook A14: /, 'the route and the alias stay in when they fit');
    assert.match(d, /Elk kwartier bijgewerkt\.$/);
    assert.ok(d.length <= 158);
    const page = ctx('/weg/e17/').description;
    assert.match(page, /^Werken op de E17, ook A14: wat is vandaag afgesloten/);
    assert.ok(page.length <= 158);
    assert.match(roadDescription({ road: 'N70', type: 'N', names: [] }), /^Wegenwerken op de N70: /);
  });

  it('name the gemeenten along an N-road, which is what tells one N-road page from the next', () => {
    const d = roadDescription({ road: 'N70', type: 'N', names: [] }, null, { gemeenten: ['Lochristi', 'Lokeren'] });
    assert.match(d, /^Wegenwerken op de N70 langs Lochristi en Lokeren: /);
    assert.match(ctx('/weg/n9/').description, /^Wegenwerken op de N9 langs /);
  });
});

describe('motorway and ring titles', () => {
  const e40 = { road: 'E40', type: 'E', names: [] };
  const answer = 'Ja. Rijbaan dicht bij Aalst, richting Brussel (vannacht 21:00 tot 06:00).';

  it('name the road, then what people look for', () => {
    const title = roadTitle(e40);
    assert.equal(title, 'E40: werken, afsluitingen en files vandaag');
    assert.ok(title.length <= TITLE_MAX);
    assert.equal(roadTitle({ road: 'A12', type: 'A', names: ['Antwerpen → Brussel'] }), 'A12: werken, afsluitingen en files vandaag');
  });

  it('carry the name of a ring, which is what people type, and drop words before the name when it is long', () => {
    assert.equal(roadTitle({ road: 'R0', type: 'R', names: ['Ring rond Brussel'] }), 'R0 Ring Brussel: werken, afsluitingen en files vandaag');
    assert.equal(roadTitle({ road: 'R2', type: 'R', names: ['Grote ring rond Antwerpen'] }), 'R2 Grote ring Antwerpen: werken en afsluitingen vandaag');
    assert.equal(roadTitle({ road: 'R23', type: 'R', names: [] }), 'R23: werken, afsluitingen en files vandaag');
    assert.equal(roadHeading({ road: 'R0', type: 'R', names: ['Ring rond Brussel'] }), 'Wegenwerken R0 (ring rond Brussel)');
    assert.equal(roadHeading(e40), 'Wegenwerken E40');
  });

  // Sister site, 2026-11-30: with "(ma 23 nov)" in the title the motorway CTR fell from 2.0% to
  // 1.4% in a week, and on Monday Google still showed "(zo 29 nov)". Google's copy of a title is
  // often a day or more old, so a date in it reads as stale.
  it('never carry a day or date that Google would go on showing after it has passed', () => {
    const dated = /\b(ma|di|wo|do|vr|za|zo) \d|\d+ (jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec)\b/;
    for (const [road, type] of [['E40', 'E'], ['A12', 'A'], ['R1', 'R'], ['N70', 'N']]) assert.doesNotMatch(roadTitle({ road, type, names: [] }), dated);
    for (const page of model.pages.filter((p) => p.type === 'road')) assert.doesNotMatch(pageContext(page, model).title, dated, page.path);
  });

  it('keep the fixed title with "omleidingen" for N-roads, which have no traffic-jam data', () => {
    assert.equal(roadTitle({ road: 'N9', type: 'N', names: [] }), 'N9: wegenwerken, afsluitingen en omleidingen vandaag');
    assert.equal(roadTitle({ road: 'N203a', type: 'N', names: [] }), 'N203a: wegenwerken, afsluitingen en omleidingen vandaag');
  });

  it('use these titles on the generated road pages', () => {
    assert.equal(ctx('/weg/e40/').title, 'E40: werken, afsluitingen en files vandaag');
    assert.equal(ctx('/weg/r0/').title, 'R0 Ring Brussel: werken, afsluitingen en files vandaag');
    assert.match(ctx('/weg/n70/').title, /^N70: wegenwerken, afsluitingen/);
  });

  it('give today\'s answer, the count and the moment of the data in the description', () => {
    const short = 'Nee, voor vandaag is op de E40 geen afsluiting gemeld.';
    assert.equal(
      roadDescription(e40, { todayAnswer: short, count: 27, asOf: 'ma 23 nov 05:41' }),
      `Is de E40 vandaag afgesloten? ${short} 27 meldingen nu en de komende 30 dagen. Stand ma 23 nov 05:41.`,
    );
    const d = roadDescription(e40, { todayAnswer: answer, count: 27, asOf: 'ma 23 nov 05:41' });
    assert.equal(d, `Is de E40 vandaag afgesloten? ${answer} 27 meldingen in 30 dagen. Stand ma 23 nov 05:41.`);
    assert.ok(d.length <= 158);
  });

  it('drop the count before the stamp, and fall back to the fixed text when even that is too long', () => {
    const long = `Ja. ${'Rijbaan dicht bij een heel lange plaatsnaam, '.repeat(2)}richting Brussel (tot vr 27 nov 20:00).`;
    const d = roadDescription(e40, { todayAnswer: long, count: 27, asOf: 'ma 23 nov 05:41' });
    assert.ok(d.endsWith('Stand ma 23 nov 05:41.') || d.endsWith('Elk kwartier bijgewerkt.'), d);
    assert.ok(d.length <= 158);
    const tooLong = roadDescription(e40, { todayAnswer: long.repeat(3), count: 27, asOf: 'ma 23 nov 05:41' });
    assert.match(tooLong, /Elk kwartier bijgewerkt\.$/);
  });

  it('write large counts the Belgian way', () => {
    assert.match(roadDescription(e40, { todayAnswer: 'Nee, voor vandaag is op de E40 geen afsluiting gemeld.', count: 1234, asOf: 'ma 23 nov 05:41' }), / 1\.234 meldingen /);
  });

  it('never write data into the description of N-roads or without a stamp', () => {
    assert.match(roadDescription({ road: 'N70', type: 'N', names: [] }, { todayAnswer: answer, count: 3, asOf: 'ma 23 nov 05:41' }), /Elk kwartier bijgewerkt\.$/);
    assert.match(roadDescription(e40, { todayAnswer: answer, count: 3, asOf: '' }), /Elk kwartier bijgewerkt\.$/);
  });
});

describe('place titles', () => {
  it('start with "Wegenwerken" and the name, without the word "gemeente"', () => {
    assert.equal(placeTitle(gent, 'gemeente'), 'Wegenwerken Gent: afsluitingen en omleidingen vandaag');
    assert.equal(placeTitle(tieltWinge, 'gemeente'), 'Wegenwerken Tielt-Winge: afsluitingen en omleidingen vandaag');
    assert.equal(placeTitle({ naam: 'Sint-Niklaas' }, 'gemeente'), 'Wegenwerken Sint-Niklaas: afsluitingen en omleidingen', 'a long name drops "vandaag"');
    assert.equal(hasSameNameKern(gent, [{ naam: 'Gent' }]), true);
    assert.equal(hasSameNameKern(tieltWinge, [{ naam: 'Tielt' }, { naam: 'Sint-Joris-Winge' }]), false);
    assert.match(placeDescription(gent, 'gemeente'), /^Wegenwerken in Gent \(Oost-Vlaanderen\): /);
  });

  it('describe a gemeente with its province and its first deelgemeenten', () => {
    const d = ctx('/gemeente/gent/').description;
    assert.match(d, /^Wegenwerken in Gent \(Oost-Vlaanderen\): afgesloten straten, omleidingen en hinder/);
    assert.match(d, /Ook voor Drongen, Gentbrugge en Ledeberg\./);
    assert.ok(d.length <= 158);
    // Antwerpen is a city and a province: next to the same word the province says what it is.
    assert.match(placeDescription(antwerpen, 'gemeente'), /^Wegenwerken in Antwerpen \(provincie Antwerpen\): /);
    assert.match(placeIntro(gent, 'gemeente', [{ naam: 'Gent' }, { naam: 'Ledeberg' }]), /Gent ligt in de provincie Oost-Vlaanderen\. Bij Gent hoort ook de deelgemeente Ledeberg/);
    assert.equal(placeHeading(gent, 'gemeente'), 'Wegenwerken Gent');
  });

  it('show the heading in the rendered H1', () => {
    const html = renderPage(model.byPath.get('/gemeente/gent/'), model, templates);
    assert.match(html, /<h1[^>]*>Wegenwerken Gent<\/h1>/);
    assert.match(renderPage(model.byPath.get('/weg/r0/'), model, templates), /<h1[^>]*>Wegenwerken R0 \(ring rond Brussel\)<\/h1>/);
  });

  it('keep the gemeente on a deelgemeente, and give a place named like its gemeente no page of its own', () => {
    assert.equal(placeTitle(ledeberg, 'woonplaats'), 'Wegenwerken Ledeberg (Gent): afsluitingen en omleidingen');
    assert.equal(placeHeading(ledeberg, 'woonplaats'), 'Wegenwerken Ledeberg (Gent)');
    assert.equal(ctx('/plaats/tielt-tielt-winge/').title, 'Wegenwerken Tielt (Tielt-Winge): afsluitingen en omleidingen');
    assert.match(placeDescription(ledeberg, 'woonplaats'), /^Wegenwerken in Ledeberg, deelgemeente van Gent \(Oost-Vlaanderen\): /);
    // Gent has thirteen other deelgemeenten and still no /plaats/gent/: the gemeente page owns the
    // name and the place URL redirects to it (pages.mjs mergedWoonplaatsen).
    assert.ok(!model.byPath.has('/plaats/gent/'));
    assert.ok(model.redirects.some((r) => r.from === '/plaats/gent/' && r.to === '/gemeente/gent/'));
    assert.ok(model.byPath.has('/plaats/ledeberg/'));
  });
});

describe('fitTitle', () => {
  it('takes the first variant that fits and never cuts a title off', () => {
    assert.equal(fitTitle(['x'.repeat(61), 'kort']), 'kort');
    const long = 'Wegenwerken Sint-Katherina-Lombeek (Ternat)';
    assert.equal(fitTitle([`${long}: afsluitingen en omleidingen`, long]), long);
  });
});

describe('date labels for /vandaag/ and /dit-weekend/', () => {
  it('name the build day', () => {
    assert.equal(todayLabel('2026-10-20T04:41:00Z'), 'di 20 okt');
    assert.equal(todayLabel('not a date'), '');
  });

  it('name the weekend that holds for the whole day after the build', () => {
    assert.equal(weekendLabel('2026-10-20T04:41:00Z'), '23–26 okt', 'Tuesday: the coming weekend');
    assert.equal(weekendLabel('2026-10-23T04:41:00Z'), '23–26 okt', 'Friday: this weekend');
    assert.equal(weekendLabel('2026-10-24T04:41:00Z'), '23–26 okt', 'Saturday: the weekend in progress');
    assert.equal(weekendLabel('2026-10-25T04:41:00Z'), '23–26 okt', 'Sunday, the day the clocks go back');
    assert.equal(weekendLabel('2026-10-26T04:41:00Z'), '30 okt – 2 nov', 'Monday morning (05:41 CET): already the next one');
    assert.equal(weekendLabel('nope'), '');
  });

  it('go into the list titles without a site name, and leave no empty brackets without a date', () => {
    assert.equal(ctx('/vandaag/').title, 'Wegenwerken vandaag (di 20 okt): wat is afgesloten?');
    assert.equal(ctx('/dit-weekend/').title, 'Wegenwerken dit weekend (23–26 okt) in Vlaanderen');
    assert.match(ctx('/dit-weekend/').description, /^Wegenwerken dit weekend \(23–26 okt\) in Vlaanderen: /);
    assert.equal(ctx('/afsluitingen/').title, 'Afgesloten wegen in Vlaanderen: wat is nu dicht?');
    const undated = { ...model, buildIso: 'invalid' };
    const page = model.byPath.get('/dit-weekend/');
    assert.equal(pageContext(page, undated).title, 'Wegenwerken dit weekend in Vlaanderen');
    assert.match(pageContext(model.byPath.get('/vandaag/'), undated).description, /^Wegenwerken vandaag in Vlaanderen: /);
  });
});

describe('every generated page', () => {
  const contexts = model.pages.map((p) => [p, pageContext(p, model)]);
  const rendered = model.pages.map((p) => [p, renderPage(p, model, templates)]);

  it('has a unique title', () => {
    const seen = new Map();
    for (const [p, c] of contexts) {
      assert.ok(!seen.has(c.title), `${p.path} and ${seen.get(c.title)} share "${c.title}"`);
      seen.set(c.title, p.path);
    }
  });

  it('fits 60 characters, whatever the page type', () => {
    for (const [p, c] of contexts) assert.ok(c.title.length <= TITLE_MAX, `${p.path}: ${c.title} (${c.title.length})`);
  });

  it('puts the search term first: the road number, or "Wegenwerken" and the name', () => {
    for (const [p, c] of contexts) {
      if (p.type === 'road') assert.ok(c.title.startsWith(`${p.entity.road}: `) || c.title.startsWith(`${p.entity.road} `), `${p.path}: ${c.title}`);
      if (p.type === 'place') assert.ok(c.title.startsWith(`Wegenwerken ${p.entity.naam}`), `${p.path}: ${c.title}`);
      if (p.type === 'province') assert.match(c.title, /^Wegenwerken (provincie )?[A-Z]/, p.path);
    }
  });

  it('never says "wegwerkzaamheden" in a title, an H1 or a description: that word is only the brand', () => {
    for (const [p, c] of contexts) {
      assert.doesNotMatch(c.title, /wegwerkzaamheden/i, `${p.path} title`);
      assert.doesNotMatch(c.description, /wegwerkzaamheden/i, `${p.path} description`);
    }
    for (const [p, html] of rendered) {
      const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '';
      assert.ok(h1.trim().length > 0, `${p.path} has an H1`);
      assert.doesNotMatch(h1, /wegwerkzaamheden/i, `${p.path} H1`);
      assert.doesNotMatch(/<title>([^<]*)<\/title>/.exec(html)[1], /wegwerkzaamheden/i, `${p.path} <title>`);
    }
  });

  it('drops the site name on entity and list pages; a text page carries it only when it fits', () => {
    for (const [p, c] of contexts) {
      assert.ok(!c.description.endsWith('…'), `${p.path}: description cut off`);
      assert.ok(c.description.length <= 160, `${p.path}: description of ${c.description.length} characters`);
      if (p.type !== 'static') {
        assert.doesNotMatch(c.title, /\| Wegwerk/, p.path);
        continue;
      }
      if (c.title.endsWith(SITE_SUFFIX)) continue;
      assert.doesNotMatch(c.title, /\|/, `${p.path}: another site name`);
      assert.ok(c.title.length + SITE_SUFFIX.length > TITLE_MAX, `${p.path}: "${c.title}" has room for the site name`);
    }
  });

  it('links to no bridge or tunnel page: Belgium has none', () => {
    for (const [p, html] of rendered) assert.doesNotMatch(html, /href="\/(brug|tunnel|bruggen)\//, p.path);
    assert.ok(!model.pages.some((p) => /^\/(brug|tunnel|bruggen)\//.test(p.path)));
  });

  it('has a page for exactly the five Flemish provinces', () => {
    assert.deepEqual(
      model.pages.filter((p) => p.type === 'province').map((p) => p.path).sort(),
      ['/provincie/antwerpen/', '/provincie/limburg/', '/provincie/oost-vlaanderen/', '/provincie/vlaams-brabant/', '/provincie/west-vlaanderen/'],
    );
  });

  it('is in a sitemap without bridge or tunnel URLs', () => {
    const entries = model.pages.filter((p) => p.sitemap).map((p) => ({ path: p.path, priority: p.priority, changefreq: p.changefreq }));
    const xml = buildSitemaps(entries, { siteUrl: SITE_URL, lastmod: '2026-10-20' }).map((f) => f.xml).join('\n');
    assert.match(xml, new RegExp(`<loc>${SITE_URL}/weg/e40/</loc>`));
    assert.match(xml, new RegExp(`<loc>${SITE_URL}/provincie/limburg/</loc>`));
    assert.doesNotMatch(xml, /\/(brug|tunnel|bruggen)\//);
    assert.doesNotMatch(xml, /\/plaats\/gent\//, 'a redirected place is no sitemap URL');
  });
});

describe('share image', () => {
  const png = readFileSync(join(WEB_ROOT, 'public', 'og-image.png'));
  const size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };

  it('is a 1200×630 PNG configured in site.config.json', () => {
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.deepEqual(size, { width: 1200, height: 630 });
    assert.equal(model.site.ogImage, '/og-image.png');
  });

  it('is in every page head with its size and alt text, and on the homepage', () => {
    const html = renderPage(model.byPath.get('/weg/e40/'), model, templates);
    assert.match(html, /<meta property="og:image" content="https:\/\/www\.wegwerkzaamhedenbelgie\.be\/og-image\.png">/);
    assert.match(html, /<meta property="og:image:width" content="1200">/);
    assert.match(html, /<meta property="og:image:height" content="630">/);
    assert.match(html, /<meta property="og:image:alt" content="[^"]+">/);
    assert.match(html, /<meta property="og:locale" content="nl_BE">/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    const home = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');
    assert.match(home, /<meta property="og:image" content="https:\/\/www\.wegwerkzaamhedenbelgie\.be\/og-image\.png" \/>/);
    assert.match(home, /<meta property="og:image:width" content="1200" \/>/);
    assert.match(home, /<meta name="twitter:card" content="summary_large_image" \/>/);
  });
});

describe('robots.txt', () => {
  it('keeps crawlers off the map deep links (?id=, ?c=, ?b=)', () => {
    const robots = buildRobots({ siteUrl: SITE_URL, disallow: MAP_STATE_DISALLOW });
    for (const rule of ['Disallow: /*?id=', 'Disallow: /*?c=', 'Disallow: /*?b=']) assert.ok(robots.split('\n').includes(rule), rule);
    assert.match(robots, new RegExp(`Sitemap: ${SITE_URL}/sitemap\\.xml`));
  });

  // Sister site, Search Console 2026-11-09: "Geïndexeerd, maar geblokkeerd door robots.txt". Every
  // blocked link on a page is a URL Google may list without reading it; the map takes its state
  // after `#`.
  it('no generated page links to a map URL that robots.txt blocks', () => {
    const blocked = /href="\/\?(?:id|c|b)=/;
    for (const page of model.pages) assert.doesNotMatch(renderPage(page, model, templates), blocked, page.path);
    const road = renderPage(model.byPath.get('/weg/e40/'), model, templates);
    assert.match(road, /id="entity-map-link" href="\/#weg=e40"/, 'road mode on the big map, after #');
    assert.match(renderPage(model.byPath.get('/plaats/ledeberg/'), model, templates), /href="\/#c=[\d.]+,[\d.]+&amp;z=12"|href="\/#c=[\d.]+,[\d.]+&z=12"/);
  });
});

describe('homepage', () => {
  const home = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');

  it('has a short title with the search term first and a description Google shows whole', () => {
    const title = /<title>([^<]+)<\/title>/.exec(home)[1];
    assert.match(title, /^Wegenwerken Vlaanderen/);
    assert.ok(title.length <= TITLE_MAX, `${title.length} characters`);
    const description = /name="description"\s+content="([^"]+)"/.exec(home)[1];
    assert.ok(description.length <= 155, `${description.length} characters`);
  });

  it('links the main roads and gemeenten, all to pages that exist', () => {
    const block = home.slice(home.indexOf('class="home__popular"'), home.indexOf('</section>', home.indexOf('class="home__popular"')));
    const hrefs = [...block.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(hrefs.length >= 12, `${hrefs.length} links`);
    for (const href of hrefs) assert.ok(model.byPath.has(href), `${href} is not a generated page`);
    assert.match(block, />E40</);
    assert.match(block, />Gent</);
  });
});
