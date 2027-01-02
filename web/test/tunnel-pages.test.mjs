/**
 * Tunnel pages (2026-11-30, docs/groei-onderzoek-2026-11.md §2.4): people search tunnels by name,
 * "heinenoordtunnel dicht", "tunnel dicht westerschelde", and the site had no page for any of
 * them. The 40 named road tunnels of the VILD table (pipeline/static/tunnels.json) get the page of
 * a bridge in a road, at /tunnel/<slug>/, with tunnel words: "Kan ik door de Coentunnel?".
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PAGE_TYPES, buildEntityManifest, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { TITLE_MAX, bridgeWithArticle } from '../scripts/lib/text.mjs';
import { crossingHref } from '../scripts/lib/bridge-pages.mjs';
import { bridgeSelect, crossing, whenWords } from './helpers/src.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const quiet = () => {};
const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, warn: quiet });
const html = (path) => renderPage(model.byPath.get(path), model, templates);
const titleOf = (h) => /<title>([^<]*)<\/title>/.exec(h)?.[1];
const descriptionOf = (h) => /<meta name="description" content="([^"]*)"/.exec(h)?.[1];
const heroOf = (h) => /<header class="entity-hero[\s\S]*?<\/header>/.exec(h)?.[0] ?? '';
const COEN = '/tunnel/coentunnel/';

describe('tunnel pages', () => {
  const tunnels = model.lists.bridges.filter((b) => b.kind === 'tunnel');

  it('every named road tunnel gets a page at /tunnel/<slug>/, in Google also on a quiet day', () => {
    assert.ok(tunnels.length >= 35, `${tunnels.length} tunnels`);
    for (const t of tunnels) {
      const page = model.byPath.get(`/tunnel/${t.slug}/`);
      assert.ok(page, `/tunnel/${t.slug}/ exists`);
      assert.equal(page.type, 'bridge', 'the page of a bridge in a road');
      assert.notEqual(page.thin, true, `${t.slug} is not kept out of Google`);
      assert.equal(model.byPath.get(`/brug/${t.slug}/`), undefined, 'never also under /brug/');
    }
    assert.equal(model.counts.tunnels, tunnels.length);
    assert.equal(model.counts.bridges, model.lists.bridges.length - tunnels.length, 'the bridge count stays the bridges');
  });

  it('asks "Kan ik door de Coentunnel?" and says tunnel, not bridge', () => {
    const page = html(COEN);
    assert.equal(titleOf(page), 'Coentunnel (A10): afsluitingen en werk');
    assert.match(page, /<h1>Coentunnel<\/h1>/);
    assert.match(page, /aria-label="Kan ik door de Coentunnel\?"/);
    assert.match(descriptionOf(page), /^Is de Coentunnel \(A10\) dicht\?/);
    assert.match(page, /data-crossing="tunnel"/);
    assert.match(page, /data-road="A10" data-road-type="A" data-road-slug="a10"/);
    const hero = heroOf(page);
    assert.match(hero, /Tunnel in de A10 · onder het IJ · Noord-Holland/);
    assert.match(hero, /badge--tunnel/);
    assert.doesNotMatch(hero, /brug|Vaarweg/i, 'no bridge words in the head of a tunnel page');
    assert.match(page, /Werk vlak voor en na de tunnel telt mee: alle meldingen op de A10 binnen [\d,]+ km van de tunnel/);
    assert.match(page, /De Coentunnel ligt in de <a href="\/weg\/a10\/">A10<\/a> onder het IJ, in de gemeente <a href="\/gemeente\/amsterdam\/">Amsterdam<\/a> \(Noord-Holland\)\./);
    assert.doesNotMatch(page, /class="faq/, 'no question that the card already answers');
    assert.doesNotMatch(page, /id="bridge-openings-block"/, 'a tunnel never opens for ships');
  });

  it('every tunnel title fits 60 characters', () => {
    for (const t of tunnels) assert.ok(titleOf(html(crossingHref(t))).length <= TITLE_MAX, t.slug);
  });

  it('the road page lists its tunnels with its bridges', () => {
    const page = html('/weg/a10/');
    assert.match(page, /<h2 id="bridges-title">Bruggen en tunnels op de A10<\/h2>/);
    assert.ok(page.includes(`href="${COEN}"`));
    assert.ok(page.includes('href="/tunnel/zeeburgertunnel/"'));
    assert.match(html('/weg/a29/'), /<h2 id="bridges-title">(Bruggen en tunnels|Tunnels) op de A29<\/h2>/);
  });

  it('a long tunnel counts meldingen further from its point; every curated tunnel exists', () => {
    const extras = model.index.bridgeExtras.bridges;
    for (const [slug, extra] of Object.entries(extras).filter(([s]) => s.endsWith('tunnel'))) {
      assert.ok(model.byPath.get(`/tunnel/${slug}/`), `${slug} in bridge-aliases.json has a tunnel page`);
      if (extra.radiusKm) assert.ok(extra.radiusKm > 1.2 && extra.radiusKm <= 4, slug);
    }
    assert.match(html('/tunnel/westerscheldetunnel/'), /binnen 4 km van de tunnel/);
    // "tunnel terneuzen dicht" is searched more often than the tunnel's own name (Search Console, December 2026).
    assert.match(html('/tunnel/westerscheldetunnel/'), /Ook bekend als tunnel Terneuzen</);
    assert.match(html('/tunnel/koning-willem-alexandertunnel/'), /Ook bekend als KWA-tunnel/);
  });

  it('/bruggen/ keeps to the bridges', () => {
    assert.doesNotMatch(html('/bruggen/'), /href="\/tunnel\//);
  });

  it('the map manifest marks a tunnel, so the map and the search link to /tunnel/', () => {
    const coen = buildEntityManifest(model).bridges.find((b) => b.slug === 'coentunnel');
    assert.equal(coen.kind, 'tunnel');
    assert.equal(coen.road, 'A10');
    assert.equal(crossing.crossingHref(coen), COEN);
    assert.equal(crossing.crossingHref({ slug: 'merwedebrug-bij-gorinchem' }), '/brug/merwedebrug-bij-gorinchem/');
  });
});

describe('tunnel words in the shared code', () => {
  it('give a tunnel its article like a bridge, build side and browser side alike', () => {
    assert.equal(bridgeWithArticle('Tunnel Swalmen'), 'de tunnel Swalmen');
    assert.equal(bridgeWithArticle('Coentunnel'), 'de Coentunnel');
    assert.equal(bridgeSelect.bridgeWithArticle('Tunnel Swalmen'), 'de tunnel Swalmen');
  });

  // 2026-11-30, first build of the tunnel pages: "Kan ik door de Velsertunnel? Dicht bij IJmuiden,
  // tot 2031". The melding was the lock road in IJmuiden (Middensluisweg, no road number, 3.4 km
  // away) whose text ends "Via pont Velsen / Via Velsertunnel": the tunnel as the way round.
  it('do not count a melding that names the tunnel or bridge only as the way round', () => {
    const terms = ['velsertunnel'];
    assert.equal(bridgeSelect.textNamesBridge('Stremming sluisroute. Via pont Velsen. Via Velsertunnel', terms), false);
    assert.equal(bridgeSelect.textNamesBridge('Verkeer wordt omgeleid via de Velsertunnel', terms), false);
    assert.equal(bridgeSelect.textNamesBridge('Velsertunnel afgesloten, verkeer via de Wijkertunnel', terms), true);
    assert.equal(bridgeSelect.textNamesBridge('Via pont Velsen. Velsertunnel richting Beverwijk dicht', terms), true, 'a second, real mention still counts');
    // September 2026, 7 km from the Coentunnel on the same A10: the Zeeburgertunnel was shut.
    const coen = ['coentunnel'];
    assert.equal(bridgeSelect.textNamesBridge('A10 Zeeburgertunnel Oostbuis dicht, verkeer wordt omgeleid via de ring A10/Coentunnel', coen), false);
    assert.equal(bridgeSelect.textNamesBridge('Verkeer via de A8 en de Coentunnel richting Zaandam', coen), false);
    assert.equal(bridgeSelect.textNamesBridge('Omleiding via de A8, Coentunnel afgesloten', coen), true, 'the next clause is about the tunnel itself');
    assert.equal(bridgeSelect.textNamesBridge('Via de A8 Coentunnel dicht', coen), true, 'shut, whatever comes before it');
    const velsertunnel = bridgeSelect.bridgeProfile({ slug: 'velsertunnel', name: 'Velsertunnel', road: 'A22', lon: 4.65397, lat: 52.46355 });
    const lockRoad = {
      f: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[4.60546, 52.4692], [4.60401, 52.46627]] }, properties: { id: 'NDW03_605995_c2119', title: 'Middensluisweg, IJmuiden', roadType: 'lokaal' } },
      d: { desc: 'Gesloten voor autoverkeer tussen noordzijde binnenhoofd Middensluis en Noordersluis.\nVia pont Velsen\nVia Velsertunnel' },
    };
    assert.equal(bridgeSelect.bridgeMatch(lockRoad, velsertunnel), null);
  });

  // Same build: "Kan ik door de Botlektunnel? Dicht": the Botlekbrug, 80 m away on the same A15,
  // was open for ships. A bridge opening never closes a tunnel.
  it('never count a bridge opening for a tunnel, and still for a bridge', () => {
    const opening = {
      f: { type: 'Feature', geometry: { type: 'Point', coordinates: [4.3317, 51.8712] }, properties: { id: 'MOS01_NLRTM001110888700281', cat: 'brug', sub: 'bridgeSwingInOperation', title: 'A15 · Rijksweg A15, Botlek Rotterdam', road: 'A15', roadType: 'A' } },
    };
    const tunnel = bridgeSelect.bridgeProfile({ slug: 'botlektunnel', name: 'Botlektunnel', road: 'A15', lon: 4.33089, lat: 51.87055 });
    const bridge = bridgeSelect.bridgeProfile({ slug: 'brug-in-de-rijksweg-a15-bij-botlek-rotterdam', name: 'Botlekbrug', road: 'A15', lon: 4.3317, lat: 51.8712 });
    assert.equal(bridgeSelect.bridgeMatch(opening, tunnel), null);
    assert.equal(bridgeSelect.bridgeMatch(opening, bridge), 'afstand');
  });

  it('match a melding that names the tunnel', () => {
    const p = bridgeSelect.bridgeProfile({ slug: 'coentunnel', name: 'Coentunnel', road: 'A10', lon: 4.86534, lat: 52.415 });
    assert.ok(p.terms.some((t) => t.includes('coentunnel')), p.terms.join(','));
  });

  it('ask the question with "door", and say "in en rond" the tunnel', () => {
    assert.equal(crossing.crossingPrep('tunnel'), 'door');
    assert.equal(crossing.crossingPrep('bridge'), 'over');
    assert.equal(crossing.crossingKind({ name: 'Coentunnel' }), 'tunnel', 'a tunnel name says tunnel; no bridge name does');
    assert.equal(crossing.crossingKind({ name: 'Merwedebrug bij Gorinchem' }), 'bridge');
    assert.equal(whenWords.questionText({ bridge: 'de Coentunnel' }, 'auto', 'nu'), 'Kan ik nu door de Coentunnel?');
    assert.equal(whenWords.questionText({ bridge: 'de Merwedebrug bij Gorinchem' }, 'auto', 'nu'), 'Kan ik nu over de Merwedebrug bij Gorinchem?');
    assert.equal(crossing.crossingAround('de Coentunnel'), 'in en rond de Coentunnel');
    assert.equal(crossing.crossingAround('de Merwedebrug'), 'op en rond de Merwedebrug');
  });
});
