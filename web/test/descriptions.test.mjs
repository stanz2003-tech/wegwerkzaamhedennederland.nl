/**
 * The meta descriptions of the road, place, bridge and street pages: the question people type, then
 * the closures that still hold a week from now, with their dates. Google shows a description for
 * days, so it never says "vandaag dicht" and names no moment of its data: with "Stand ma 23 nov
 * 05:41" in it the CTR of the motorway pages fell from 2.0% to 1.4% in a week (2026-11-30).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { roadBridgeDescription } from '../scripts/lib/bridge-pages.mjs';
import { PAGE_TYPES, buildModel, renderPage } from '../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../scripts/lib/render.mjs';
import { createSnapshotter, loadSnapshotModules } from '../scripts/lib/snapshot.mjs';
import { streetDescription } from '../scripts/lib/street-pages.mjs';
import { DESCRIPTION_MAX, placeDescription, roadDescription } from '../scripts/lib/text.mjs';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const quiet = () => {};

const WEEKEND = 'vr 15 – ma 18 jan';
/** What data/lasting.ts gives: the ones to name, how many more, and up to which day it looked. */
const lasting = (named, others = 0) => ({ named, others, through: '22 jan' });
const A27 = lasting([{ name: 'Merwedebrug–Nieuwendijk', when: WEEKEND }, { name: 'Industriegebied Avelingen–Werkendam', when: WEEKEND }, { name: 'Plaats', when: WEEKEND }], 6);
const DEVENTER = lasting([{ name: 'Jacob Catslaan', when: 'tot do 22 apr' }, { name: 'Grevelingenstraat', when: 'tot zo 31 jan' }, { name: 'Straat', when: 'tot do 1 apr' }], 22);
const deventer = { naam: 'Deventer', prov: 'Overijssel' };
const lexmond = { naam: 'Lexmond', gemeente: 'Vijfheerenlanden', prov: 'Utrecht' };

describe('a road', () => {
  it('is answered with its next closures: where, when and how many more', () => {
    const d = roadDescription({ road: 'A27', type: 'A', names: [] }, A27);
    assert.equal(d, 'Is de A27 dicht? Afgesloten: Merwedebrug–Nieuwendijk (vr 15 – ma 18 jan) en t/m 22 jan nog 8 plekken. Elk kwartier bijgewerkt.');
  });

  it('says of the ones it counts until when it looked: most have yet to start', () => {
    // Doetinchem, 24 December 2026: "Afgesloten: Industriestraat (ma 4 – di 12 jan) en nog 15 wegen", while no road was shut.
    assert.match(roadDescription({ road: 'A2', type: 'A', names: [] }, lasting([{ name: 'Urmond', when: 'za 9 jan' }], 3)), /Afgesloten: Urmond \(za 9 jan\) en t\/m 22 jan nog 3 plekken\. /);
  });

  it('N-roads as well: they had the same fixed sentence on ~200 pages', () => {
    const d = roadDescription({ road: 'N214', type: 'N', names: [] }, lasting([{ name: 'bij Wijngaarden in één richting', when: 'ma 4 – vr 22 jan' }]));
    assert.equal(d, 'Is de N214 dicht? Afgesloten: bij Wijngaarden in één richting (ma 4 – vr 22 jan). Elk kwartier bijgewerkt.');
  });

  it('names up to three when they fit, and counts one more as one', () => {
    const short = ['Urmond', 'Born', 'Echt'].map((name) => ({ name, when: 'za 9 jan' }));
    assert.match(roadDescription({ road: 'A2', type: 'A', names: [] }, lasting(short, 1)), /Afgesloten: Urmond \(za 9 jan\), Born \(za 9 jan\), Echt \(za 9 jan\) en t\/m 22 jan nog 1 plek\. /);
  });

  // 2 January 2027: /weg/a8/ named one weekend and kept silent about two others, each shut one way.
  it('says that it is shut one way outside those days, also when the last sentence has to go for it', () => {
    const tail = 'verder in één richting';
    assert.equal(
      roadDescription({ road: 'A8', type: 'A', names: [] }, lasting([{ name: 'Zaandam–Zaanstad-Assendelft', when: 'vr 29 jan – ma 1 feb', tail }])),
      'Is de A8 dicht? Afgesloten: Zaandam–Zaanstad-Assendelft (vr 29 jan – ma 1 feb, verder in één richting). Elk kwartier bijgewerkt.',
    );
    const n240 = lasting([{ name: 'bij Westerland', when: 'ma 18 jan – vr 12 feb' }, { name: 'bij Slootdorp', when: 'ma 25 jan 00:00–07:00', tail }]);
    assert.equal(roadDescription({ road: 'N240', type: 'N', names: [] }, n240), 'Is de N240 dicht? Afgesloten: bij Westerland (ma 18 jan – vr 12 feb) en bij Slootdorp (ma 25 jan 00:00–07:00, verder in één richting).');
  });

  it('a second closure goes before that word: two roads shut say more than one', () => {
    const tail = 'verder in één richting';
    const two = A27.named.slice(0, 2).map((c) => ({ ...c, tail }));
    const d = roadDescription({ road: 'A27', type: 'A', names: [] }, lasting(two));
    assert.equal(d, 'Is de A27 dicht? Afgesloten: Merwedebrug–Nieuwendijk (vr 15 – ma 18 jan) en Industriegebied Avelingen–Werkendam (vr 15 – ma 18 jan). Elk kwartier bijgewerkt.');
  });

  it('gives up its last sentence before its only closure', () => {
    // 55 pages lost theirs for "Elk kwartier bijgewerkt." (24 December 2026).
    const tight = [{ name: 'Knooppunt Gorinchem–Industriegebied Avelingen in één richting', when: 'vr 15 jan 21:00 – ma 18 jan 05:00, en nog 2 keer' }];
    const d = roadDescription({ road: 'A27', type: 'A', names: [] }, lasting(tight));
    assert.equal(d, `Is de A27 dicht? Afgesloten: ${tight[0].name} (${tight[0].when}).`);
    assert.ok(d.length <= DESCRIPTION_MAX && `${d} Elk kwartier bijgewerkt.`.length > DESCRIPTION_MAX);
  });

  it('without a lasting closure, or one too long to fit, keeps the text that is always true', () => {
    assert.match(roadDescription({ road: 'A12', type: 'A', names: [] }, lasting([])), /^Is de A12 dicht\? Afsluitingen en werkzaamheden op de A12: vandaag, dit weekend/);
    assert.match(roadDescription({ road: 'A12', type: 'A', names: [] }, lasting([], 2)), /^Is de A12 dicht\? Afsluitingen en werkzaamheden/, 'a number alone names no road');
    const long = lasting([{ name: 'Een heel lange naam van een stuk weg '.repeat(5).trim(), when: WEEKEND }]);
    const d = roadDescription({ road: 'A12', type: 'A', names: [] }, long);
    assert.doesNotMatch(d, /heel lange naam|…/, 'never cut off halfway a closure');
    assert.ok(d.length <= DESCRIPTION_MAX);
  });
});

describe('a place', () => {
  it('names the streets that stay shut, as many as fit', () => {
    const d = placeDescription(deventer, 'gemeente', { sameNameKern: true, closures: DEVENTER });
    assert.equal(d, 'Welke wegen zijn dicht in Deventer? Afgesloten: Jacob Catslaan (tot do 22 apr) en t/m 22 jan nog 24 wegen. Elk kwartier bijgewerkt.');
    assert.ok(d.length <= DESCRIPTION_MAX);
  });

  it('keeps the gemeente of a woonplaats: 70 names occur twice', () => {
    assert.match(placeDescription(lexmond, 'woonplaats', { closures: DEVENTER }), /^Welke wegen zijn dicht in Lexmond \(gemeente Vijfheerenlanden\)\? Afgesloten: Jacob Catslaan/);
    assert.match(placeDescription(lexmond, 'woonplaats'), /^Welke wegen zijn nu dicht in Lexmond \(gemeente Vijfheerenlanden\)\? Werkzaamheden en afsluitingen, /);
  });
});

describe('a bridge or tunnel', () => {
  const merwede = { id: 'x', name: 'Merwedebrug bij Gorinchem', road: 'A27', water: 'Boven-Merwede' };

  it('answers with the closures on and around it', () => {
    assert.equal(roadBridgeDescription(merwede, { closures: lasting(A27.named.slice(0, 1)) }), 'Is de Merwedebrug bij Gorinchem (A27) dicht? Afgesloten: Merwedebrug–Nieuwendijk (vr 15 – ma 18 jan). Elk kwartier bijgewerkt.');
  });

  it('without one says what the page holds', () => {
    assert.match(roadBridgeDescription(merwede), /^Is de Merwedebrug bij Gorinchem \(A27\) dicht\? Afsluitingen, werk en brugopeningen op en rond de brug, /);
  });
});

describe('a street', () => {
  const street = { street: 'Nedereindseweg', named: 'de Nedereindseweg', woonplaats: 'Utrecht' };

  const closures = lasting([{ name: 'x', when: 'tot vr 18 dec' }]);

  it('says until when, and promises a detour only when the page has one', () => {
    assert.equal(streetDescription(street, { closures, hasDetour: true }), 'Is de Nedereindseweg in Utrecht afgesloten? Dicht tot vr 18 dec. Bekijk welk deel dicht is en hoe je omrijdt. Elk kwartier bijgewerkt.');
    // 448 of 1,044 pages promised "hoe je omrijdt" over "Omleiding niet opgegeven" (24 December 2026).
    assert.equal(streetDescription(street, { closures }), 'Is de Nedereindseweg in Utrecht afgesloten? Dicht tot vr 18 dec. Bekijk welk deel dicht is. Elk kwartier bijgewerkt.');
  });

  // /straat/europalaan-utrecht/ (2 January 2027): "Dicht ma 25 jan 20:00–05:00", and one way until 15 March.
  it('says that it is shut one way at other times', () => {
    const europalaan = { street: 'Europalaan', named: 'de Europalaan', woonplaats: 'Utrecht' };
    const half = lasting([{ name: 'x', when: 'ma 25 jan 20:00–05:00', tail: 'verder in één richting' }]);
    assert.equal(streetDescription(europalaan, { closures: half }), 'Is de Europalaan in Utrecht afgesloten? Dicht ma 25 jan 20:00–05:00, verder in één richting. Bekijk welk deel dicht is. Elk kwartier bijgewerkt.');
  });

  it('without data, or in its last week, says what the page offers', () => {
    assert.match(streetDescription(street, { hasDetour: true }), /^Is de Nedereindseweg in Utrecht afgesloten\? Bekijk tot wanneer de straat dicht is en hoe je omrijdt\. /);
    assert.match(streetDescription(street), /^Is de Nedereindseweg in Utrecht afgesloten\? Bekijk tot wanneer de straat dicht is\. /);
  });
});

describe('in the pages of a build', async () => {
  const now = Date.parse('2026-12-24T11:00:00Z');
  const closure = (id, title, props, d) => ({
    f: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[4.9424, 51.84], [4.9424, 51.81]] }, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, src: 'NDW', imp: 'dicht', ...props } },
    d: { id, src: 'NDW', ...d },
  });
  const a27 = closure('w', 'A27 · Gorinchem → Werkendam', { road: 'A27', roadType: 'A', start: '2027-01-15T20:00:00Z', end: '2027-01-18T04:00:00Z' }, { from: 'Gorinchem', to: 'Werkendam' });
  const banneweg = closure('b', 'Banneweg, Gorinchem', { gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start: '2026-12-01T06:00:00Z', end: '2027-04-09T15:00:00Z' }, { street: 'Banneweg' });
  const tonight = closure('n', 'Eind, Gorinchem', { gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start: '2026-12-24T06:00:00Z', end: '2026-12-25T15:00:00Z' }, { street: 'Eind' });
  const mods = await loadSnapshotModules();
  const files = { roads: new Map([['a27', [a27]]]), gemeenten: new Map([['gorinchem', [tonight, banneweg]]]), failed: 0 };
  const snapshotFor = createSnapshotter({ mods, live: { index: { rows: [] }, meta: { generated: '2026-12-24T10:50:00Z' }, bridges: { bridges: [] } }, files, now });
  const model = buildModel({ webRoot: WEB_ROOT, repoRoot: dirname(WEB_ROOT), snapshotFor, now: new Date(now), warn: quiet });
  const partials = loadPartials(join(WEB_ROOT, 'templates'), { warn: quiet });
  const { templates } = loadTemplates(join(WEB_ROOT, 'templates'), partials, PAGE_TYPES);
  const descriptionOf = (path) => /<meta name="description" content="([^"]*)"/.exec(renderPage(model.byPath.get(path), model, templates))?.[1];

  it('come from the same data as the page', () => {
    assert.equal(descriptionOf('/weg/a27/'), 'Is de A27 dicht? Afgesloten: Gorinchem → Werkendam (vr 15 – ma 18 jan). Elk kwartier bijgewerkt.');
    assert.equal(descriptionOf('/gemeente/gorinchem/'), 'Welke wegen zijn dicht in Gorinchem? Afgesloten: Banneweg (tot vr 9 apr). Elk kwartier bijgewerkt.', 'not the Eind: open again before Google shows it');
    assert.match(descriptionOf('/brug/merwedebrug-bij-gorinchem/'), /^Is de Merwedebrug bij Gorinchem \(A27\) dicht\? Afgesloten: op de brug richting Werkendam \(vr 15 – ma 18 jan\)\./);
  });
});
