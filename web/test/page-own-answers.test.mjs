/**
 * No text that reads the same on every road, place and bridge page (AdSense "content van weinig
 * waarde", 2026-11-09): "when does the bridge open" comes from its own openings, the general text
 * stands once, in /veelgestelde-vragen/, and "Over de N201" says only what is true of the N201.
 * Road and place pages lost their FAQ on 2026-12-24: who reported a closure stands in its own row.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildModel, renderPage, PAGE_TYPES } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { BRIDGE_OPENING_FAQ_HREF, bridgeFaq, placeIntro, roadIntro } from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = dirname(WEB_ROOT);
const quiet = () => {};

describe('"Over de N201", "Over de gemeente Zwolle"', () => {
  it('an N-road with a route sentence no longer repeats "De weg is een N-weg"', () => {
    const names = ['Zandvoort → Hoofddorp', 'Hoofddorp → Uithoorn', 'Uithoorn → Hilversum'];
    const withRoute = roadIntro({ road: 'N201', type: 'N', names });
    assert.match(withRoute, /^<p>De N201 loopt van Zandvoort via Hoofddorp en Uithoorn naar Hilversum\.<\/p>/);
    assert.doesNotMatch(withRoute, /N-weg: meestal/);
    assert.doesNotMatch(withRoute, /\s{2}/, 'no double space where the sentence was');
    assert.match(roadIntro({ road: 'N999', type: 'N', names: [] }), /De N999 is een N-weg/, 'without a route the sentence still says what the road is');
  });

  // Until 2026-12-21 "Op deze pagina zie je alle wegwerkzaamheden …" stood on ~2,400 pages with
  // only the name changed, and "volgens de Basisregistratie Adressen en Gebouwen" on every gemeente.
  it('says where it lies and what belongs to it, not what every page shows', () => {
    const zwolle = { naam: 'Zwolle', gemeente: 'Zwolle', prov: 'Overijssel' };
    const lexmond = { naam: 'Lexmond', gemeente: 'Vijfheerenlanden', prov: 'Utrecht' };
    const intros = [
      roadIntro({ road: 'N201', type: 'N', names: [] }),
      placeIntro(zwolle, 'gemeente', [{ naam: 'Zwolle' }, { naam: 'Windesheim' }]),
      placeIntro(zwolle, 'gemeente', [{ naam: 'Zwolle' }]),
      placeIntro(lexmond, 'woonplaats', []),
    ];
    for (const intro of intros) assert.doesNotMatch(intro, /Op deze pagina|Basisregistratie|\s{2}/, intro);
    assert.equal(intros[1], '<p>De gemeente Zwolle ligt in de provincie Overijssel. Naast Zwolle zelf hoort Windesheim bij de gemeente; elke plaats heeft hieronder een eigen pagina.</p>');
    assert.equal(intros[2], '<p>De gemeente Zwolle ligt in de provincie Overijssel. De gemeente telt één woonplaats: Zwolle zelf.</p>');
    assert.match(intros[3], /Lexmond/);
  });
});

describe('the questions of a bridge', () => {
  it('a bridge answers from its own openings and links the general text once', () => {
    const b = { name: 'Beltbrug' };
    const [planned] = bridgeFaq(b, { opening: { count: 20, first: 'di 10 nov 06:30', openNow: false }, asOf: 'ma 9 nov 14:12' });
    assert.match(planned.a, /^Op ma 9 nov 14:12 stonden er 20 openingen van de Beltbrug gepland voor de komende zeven dagen, de eerste di 10 nov 06:30\./);
    assert.ok(planned.a.includes(BRIDGE_OPENING_FAQ_HREF));
    assert.match(bridgeFaq(b, { opening: { count: 0, first: '', openNow: true }, asOf: 'x' })[0].a, /stond de Beltbrug open voor de scheepvaart\./);
    assert.match(bridgeFaq(b)[0].a, /staan hierboven zodra ze bekend zijn/);
    // One opening: singular verb; no start still to come: no "de eerste …".
    const [one] = bridgeFaq(b, { opening: { count: 1, first: 'di 10 nov 06:30', openNow: false }, asOf: 'ma 9 nov 14:12' });
    assert.match(one.a, /^Op ma 9 nov 14:12 stond er één opening van de Beltbrug gepland voor de komende zeven dagen, de eerste di 10 nov 06:30\. Die staat hierboven\./);
    const [openOne] = bridgeFaq(b, { opening: { count: 1, first: '', openNow: true }, asOf: 'x' });
    assert.match(openOne.a, /Voor de komende zeven dagen stond er één opening gepland; die staat hierboven\./);
    assert.doesNotMatch(openOne.a, /de eerste/);
    assert.equal(bridgeFaq(b).length, 1, 'what an opening means for traffic stands once, in the FAQ');
  });

  it('the FAQ page has the bridge question the bridge pages link to', () => {
    const faq = readFileSync(join(WEB_ROOT, 'content/veelgestelde-vragen.md'), 'utf8');
    assert.match(faq, /^## Wat gebeurt er met het verkeer als een brug opengaat\?$/m);
    assert.ok(BRIDGE_OPENING_FAQ_HREF.endsWith('#wat-gebeurt-er-met-het-verkeer-als-een-brug-opengaat'));
  });
});

describe('rendered pages', () => {
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: REPO_ROOT, warn: quiet });

  it("'s-Hertogenbosch is escaped once", () => {
    const html = renderPage(model.byPath.get('/gemeente/s-hertogenbosch/'), model, templates);
    assert.match(html, /<h2 id="over-title">Over de gemeente &#39;s-Hertogenbosch<\/h2>/);
    // `data-empty` holds HTML in an attribute: there the second escape belongs.
    assert.doesNotMatch(html.replace(/ data-empty="[^"]*"/g, ''), /&amp;#39;/);
  });

  it('a road and a place end with one line of help instead of a paragraph and an FAQ', () => {
    for (const path of ['/weg/n201/', '/gemeente/zwolle/', '/plaats/lexmond/']) {
      const html = renderPage(model.byPath.get(path), model, templates);
      const about = html.slice(html.indexOf('class="entity-about"'), html.indexOf('</article>'));
      for (const href of ['/uitleg/meldingen-lezen/', '/uitleg/omrijden/', '/veelgestelde-vragen/']) assert.ok(about.includes(`href="${href}"`), `${path} → ${href}`);
      assert.doesNotMatch(html, /Veelgestelde vragen over|Wat <strong>weg dicht/, path);
    }
  });
});
