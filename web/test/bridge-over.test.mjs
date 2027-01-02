/**
 * A bridge that carries no cars: one in eleven in the feeds. Until January 2027 the page of the
 * Ringersbrug in Alkmaar said that "het wegverkeer erover" stands still, and its map called it "Weg
 * dicht", eighteen times a day, for a bridge with a cycle path.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBridgeRoads } from '../../pipeline/src/bridge-road.js';
import { bridgeIntro, waterWithArticle } from '../scripts/lib/text.mjs';
import { bridgeOver, verdict } from './helpers/src.mjs';

const { vehiclesOver } = bridgeOver;
const { verdictFor } = verdict;

const RINGERSBRUG = { name: 'Ringersbrug, Alkmaar', gemeente: 'Alkmaar', woonplaats: 'Alkmaar', prov: 'Noord-Holland' };

test('its page says who waits for an open bridge', () => {
  assert.match(bridgeIntro(RINGERSBRUG), /^<p>De Ringersbrug in Alkmaar \(Noord-Holland\) is een beweegbare brug\. Gaat de brug open voor de scheepvaart, dan staat het wegverkeer erover stil; op deze pagina zie je /);
  assert.match(bridgeIntro({ ...RINGERSBRUG, over: 'fiets' }), / is een beweegbare brug voor fietsers en voetgangers\. Auto&#39;s rijden er niet over\. Op deze pagina zie je /);
  assert.match(bridgeIntro({ ...RINGERSBRUG, over: 'bus' }), / is een beweegbare brug voor bussen, fietsers en voetgangers\. Auto&#39;s rijden er niet over\. /);
  assert.match(bridgeIntro({ ...RINGERSBRUG, over: 'spoor' }), / is een beweegbare spoorbrug\. Auto&#39;s rijden er niet over\. /);
  assert.match(bridgeIntro({ name: 'Zaanbrug, Wormer', water: 'Zaan', woonplaats: 'Wormer', gemeente: 'Wormerland', prov: 'Noord-Holland' }), /^<p>De Zaanbrug in Wormer \(gemeente Wormerland, Noord-Holland\) is een beweegbare brug over de Zaan\. /);
});

test('on its map it is shut for those who use it', () => {
  const levelOf = (over, mode) => verdictFor({ cat: 'brug', imp: 'dicht', veh: vehiclesOver(over) }, mode).level;
  assert.deepEqual(['auto', 'vracht', 'fiets'].map((mode) => levelOf('fiets', mode)), ['nvt', 'nvt', 'dicht']);
  assert.deepEqual(['auto', 'vracht', 'fiets'].map((mode) => levelOf('bus', mode)), ['nvt', 'nvt', 'dicht']);
  assert.deepEqual(['auto', 'vracht', 'fiets'].map((mode) => levelOf('spoor', mode)), ['nvt', 'nvt', 'nvt']);
  for (const over of [undefined, 'iets nieuws']) assert.equal(levelOf(over, 'auto'), 'dicht', String(over));
});

test('to everybody else it says whose bridge it is', () => {
  const words = (over) => verdictFor({ cat: 'brug', imp: 'dicht', veh: vehiclesOver(over) }, 'auto');
  assert.deepEqual(words('fiets'), { level: 'nvt', label: "Geldt niet voor auto's", detail: 'brug voor fietsers en brommers' });
  assert.equal(words('bus').detail, 'brug voor fietsers, brommers en bussen');
  assert.equal(words('spoor').detail, 'spoorbrug');
});

test('the meldingen of such an opening name the same traffic', () => {
  for (const over of ['fiets', 'bus']) {
    const code = 'NLXXX000000000000001';
    const registry = { bridges: [{ id: code, slug: 'x', name: 'Fietsbrug', over, lon: 5, lat: 52 }] };
    const { veh } = createBridgeRoads({ registry, courses: { roadAt: () => undefined } }).at([5, 52], code);
    assert.deepEqual(vehiclesOver(over), veh);
  }
});

test('the place of a bridge is said once, also of one whose woonplaats is not known', () => {
  const intro = bridgeIntro({ name: 'Lage Euvelgunnerbrug', water: 'Winschoterdiep', gemeente: 'Groningen', prov: 'Groningen' });
  assert.match(intro, /^<p>De Lage Euvelgunnerbrug in Groningen is een beweegbare brug over het Winschoterdiep\. /);
});

// 25 pages said "de Prinses Margrietkanaal", "de Zwarte Water" or "het Schie" (2 January 2027).
test('a water has its own article, whatever stands before the noun', () => {
  const het = ['Prinses Margrietkanaal', 'Apeldoorns Kanaal', 'Pannerdens kanaal', 'Zwarte Water', 'Brielse Meer', 'Dokkumer Grootdiep', 'Haringvliet', 'Volkerak', 'Nijkerkernauw', 'Kanaal door Voorne', 'Kanaal Gent-Terneuzen', 'Buiten IJ', 'Noorder Buiten Spaarne', 'Nieuwe Meer', 'Hollands Diep', 'Boerengat', 'Wantij', 'Zijkanaal C', 'Van Starkenborghkanaal', 'Westerdok'];
  const de = ['Schie', 'Delfshavense Schie', 'Ringvaart Haarlemmermeer', 'Ringvaart van de Haarlemmermeer', 'Hollandse IJssel', 'IJssel', 'Noord', 'Oude Rijn', 'Trekvliet', 'Steenbergse Vliet', 'Lange Watering', 'Gouwe', 'Nieuwe Maas', 'Pekel-Aa', 'Dokkumer Ee', 'Zuid-Willemsvaart', 'Oude Haven'];
  for (const water of het) assert.equal(waterWithArticle(water), `het ${water}`);
  for (const water of de) assert.equal(waterWithArticle(water), `de ${water}`);
});
