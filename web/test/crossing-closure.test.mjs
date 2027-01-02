/**
 * "Is de Merwedebrug dicht?" (data/crossing-closure.ts): whether a closure on the page of a bridge
 * or tunnel is on it or beside it, and what a melding says in its own words about that crossing.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { bridgeSelect, crossingClosure, forecast } from './helpers/src.mjs';

const { bridgeProfile, selectBridgeItems } = bridgeSelect;
const { closedPathName, crossingSpot, hasOtherWayThrough, saysCrossingShut } = crossingClosure;

// The A27 at Gorinchem, as in bridge-select.test.mjs.
const MERWEDE = { slug: 'merwedebrug-bij-gorinchem', name: 'Merwedebrug bij Gorinchem', road: 'A27', lon: 4.94241, lat: 51.8273 };
const profile = bridgeProfile(MERWEDE);
const KM_LAT = 1 / 110.574;
const KM_LON = 1 / (111.32 * Math.cos((51.8273 * Math.PI) / 180));
const at = (dxKm, dyKm) => [MERWEDE.lon + dxKm * KM_LON, MERWEDE.lat + dyKm * KM_LAT];
const line = (...points) => ({ type: 'LineString', coordinates: points.map(([x, y]) => at(x, y)) });

let seq = 0;
function melding({ road = 'A27', title = 'A27 · Gorinchem', imp = 'rijbaan', geometry = line([0, 3], [0, -3]), start = '2027-01-15T21:00:00Z', end = '2027-01-18T04:00:00Z', ...d } = {}) {
  seq += 1;
  const id = `c${seq}`;
  return {
    f: { type: 'Feature', geometry, properties: { id, cat: 'afsluiting', sev: 3, title, start, end, src: 'Rijkswaterstaat', imp, ...(road ? { road } : {}) } },
    d: { id, ...d },
  };
}

describe('on the bridge, beside it, or further on', () => {
  it('a closure that lies on both sides of the bridge is on it', () => {
    assert.equal(crossingSpot(melding(), profile), 'op');
    // The parallel carriageway of a wide road runs some 90 m from the point of the bridge.
    assert.equal(crossingSpot(melding({ geometry: line([0.09, 2], [0.09, -2]) }), profile), 'op');
    // Published in pieces, in any order.
    assert.equal(crossingSpot(melding({ geometry: { type: 'MultiLineString', coordinates: [[at(0, -0.05), at(0, -2)], [at(0, 2), at(0, 0.05)]] } }), profile), 'op');
  });

  it('a closure that begins or ends at the bridge is on it when it touches the middle, or says so', () => {
    // Shut from the middle of the bridge on: nobody gets across.
    assert.equal(crossingSpot(melding({ geometry: line([0, 0], [0, -4]), title: 'A27 · Werkendam' }), profile), 'op');
    const fromTheBank = line([0, -0.06], [0, -4]);
    assert.equal(crossingSpot(melding({ geometry: fromTheBank, title: 'A27 · Werkendam' }), profile), 'bij');
    // The Kooybrug on 5 October 2026: "N99 in beide richtingen dicht op de brug."
    assert.equal(crossingSpot(melding({ geometry: fromTheBank, title: 'A27 in beide richtingen dicht op de brug. Omleiding via de A2.' }), profile), 'op');
  });

  // The Buitenrustbrug (N205, Haarlem), 24 December 2026: "Buitenrustbrug dicht, in beide richtingen"
  // with "Op de brug: max 30 km/u" under it. One of the two began 89 m from the middle, on the bank.
  it('a closure named after the bridge is on it only when it also reaches it', () => {
    const from = (km) => line([0, -km], [0, -4]);
    const named = [{ title: 'A27 · Merwedebrug → Nieuwendijk' }, { title: 'A27 · Merwedebrug' }, { from: 'Merwedebrug', to: 'Nieuwendijk' }];
    for (const name of named) {
      assert.equal(crossingSpot(melding({ geometry: from(0.03), ...name }), profile), 'op');
      assert.equal(crossingSpot(melding({ geometry: from(0.06), ...name }), profile), 'bij');
      assert.equal(crossingSpot(melding({ geometry: from(0.089), ...name }), profile), 'bij');
    }
  });

  // Haringvlietbrug, 23 September 2026: the part that opens lies 600 metres from the middle, and the page
  // said "A29 dicht vlak bij de brug" while it was the bridge itself.
  it('an opening that has the name of the bridge is on it, one of the next bridge is beside it', () => {
    const opening = (title, km) => {
      const m = melding({ title, imp: 'dicht', geometry: { type: 'Point', coordinates: at(0, km) } });
      return { ...m, f: { ...m.f, properties: { ...m.f.properties, cat: 'brug', sub: 'bridgeSwingInOperation' } } };
    };
    assert.equal(crossingSpot(opening('A27 · Merwedebrug bij Gorinchem', 0.6), profile), 'op');
    assert.equal(crossingSpot(opening('A27 · Brug over de Linge', 0.6), profile), 'bij');
    assert.equal(crossingSpot(opening('A27 · Merwedebrug bij Gorinchem', 9), profile), null, 'another bridge with that name');
  });

  it('nobody can turn off halfway a tunnel: on it is as far as the tunnel reaches', () => {
    const tunnel = (slug, name) => bridgeProfile({ ...MERWEDE, slug, name });
    const short = tunnel('ketheltunnel', 'Ketheltunnel');
    const stretch = (km) => melding({ geometry: line([0, km], [0, km + 3]), title: 'A27 · Delft → Kethelplein' });
    assert.equal(crossingSpot(stretch(0.3), short), 'op');
    assert.equal(crossingSpot(stretch(0.6), short), 'bij');
    // 1.8 km counts for the page of the Koning Willem-Alexandertunnel (data/bridge-aliases.json).
    const long = tunnel('koning-willem-alexandertunnel', 'Koning Willem-Alexandertunnel');
    assert.equal(crossingSpot(stretch(0.55), long), 'op');
    assert.equal(crossingSpot(stretch(0.9), long), 'bij');
    // Its tube is the tunnel: "De A2 tunnelbuis vanuit Eindhoven is dicht."
    assert.equal(crossingSpot({ ...stretch(0.9), d: { id: 'x', desc: 'De A2 tunnelbuis vanuit Eindhoven is dicht. Verkeer wordt omgeleid.' } }, long), 'op');
  });

  it('everything else within the radius is beside it, and what lies further on is neither', () => {
    assert.equal(crossingSpot(melding({ geometry: line([0, 0.6], [0, 3]), title: 'A27 · Noordeloos → Gorinchem' }), profile), 'bij');
    assert.equal(crossingSpot(melding({ geometry: line([0, 7], [0, 9]), desc: 'Extra verkeer op de Merwedebrug.' }), profile), null);
    // Without a location nothing can be said about the spot.
    assert.equal(crossingSpot(melding({ geometry: { type: 'Point', coordinates: [0, 0] } }), profile), null);
  });

  it('a street under or beside the bridge is not the bridge, unless its title is the name of the bridge', () => {
    assert.equal(crossingSpot(melding({ road: null, title: 'Sluisdijk, Gorinchem', desc: 'Bij de Merwedebrug.' }), profile), 'bij');
    assert.equal(crossingSpot(melding({ road: null, title: 'Merwedebrug, Gorinchem' }), profile), 'op');
  });
});

describe('what a melding says about the crossing itself', () => {
  const says = (text, name = 'Botlekbrug') => saysCrossingShut(text, bridgeProfile({ slug: 'x', name, road: 'A15', lon: 4.3, lat: 51.8 }).terms);

  // Rijkswaterstaat, three nights in October 2026. The A15 itself went on through the tunnel, so
  // the melding is "doorrijden mogelijk" on the A15, and nobody could cross the bridge.
  it('reads the closure and its direction', () => {
    assert.equal(says('De Botlekbrug richting Rotterdam is gestremd voor alle verkeer.'), 'rijbaan');
    assert.equal(says('Er is een omleiding. De Botlekbrug is in beide richtingen dicht.'), 'dicht');
    assert.equal(says('Molenbrug dicht', 'Molenbrug'), 'dicht');
    assert.equal(says('A58 · Vlaketunnel (A58) dicht.\nVlaketunnel HRL dicht', 'Vlaketunnel'), 'rijbaan');
    assert.equal(says('A10 · Zeeburgertunnel Westbuis dicht, verkeer wordt omgeleid via de ring A10/Coentunnel.', 'Zeeburgertunnel'), 'rijbaan');
    assert.equal(says('Na 23:00 uur is de Botlektunnel dicht in de richting van Europoort.', 'Botlektunnel'), 'rijbaan');
    assert.equal(says('Stremming N33 Eelwerderbrug', 'Eelwerderbrug'), 'dicht');
    assert.equal(says('De Roertunnel en tunnel Swalmen zijn voor alle verkeer dicht.', 'Tunnel Swalmen'), 'dicht');
  });

  it('is silent when something else is closed: a path, one tube, a street that ends there', () => {
    assert.equal(says('Langdurige afsluiting fietspad Merwedebrug westzijde', 'Merwedebrug'), null);
    assert.equal(says('Fietspad Merwedebrug is afgesloten', 'Merwedebrug'), null);
    assert.equal(says('De buitenbuis van de Drechttunnel richting Rotterdam is afgesloten.', 'Drechttunnel'), null);
    assert.equal(says('Het pad langs de N230 is afgesloten tussen de Zuilensebrug en de Sweserengseweg.', 'Zuilensebrug'), null);
    assert.equal(says('De oprit richting de Botlekbrug is dicht.'), null);
    assert.equal(says('A10 · Zeeburgertunnel Westbuis dicht, verkeer wordt omgeleid via de ring A10/Coentunnel.', 'Coentunnel'), null);
  });

  // The bridge itself is not closed: only its cycle path is.
  it('is silent about a path that is named between the bridge and the verb', () => {
    assert.equal(says('Merwedebrug fietspad afgesloten', 'Merwedebrug'), null);
    assert.equal(says('De Merwedebrug is voor fietsers en voetgangers afgesloten.', 'Merwedebrug'), null);
  });

  it('is silent when the crossing is closed for others, for a moment, or not at all', () => {
    assert.equal(says('De Botlekbrug is dicht voor fietsers en voetgangers.'), null);
    assert.equal(says('De Botlekbrug is gestremd voor de scheepvaart.'), null);
    assert.equal(says('Tussen 20.30 en 21.00 uur is de Westerscheldetunnel in beide richtingen afgesloten.', 'Westerscheldetunnel'), null);
    assert.equal(says('De Botlekbrug is niet afgesloten.'), null);
    assert.equal(says('Werk aan de Botlekbrug, de A15 is dicht.'), null);
  });
});

// The Drechttunnel in October 2026 and the A2 tunnel in Maastricht in January 2027: one tube is shut
// and the road authority leads everybody through the other. "Drechttunnel dicht" is not true then.
describe('one tube, side or lock is shut and the traffic goes through the other', () => {
  const says = (title, desc, detour) => hasOtherWayThrough(melding({ title, desc, detour }));

  it('reads it in the words of the road authority', () => {
    assert.equal(says('A16 · De buitenbuis van de Drechttunnel richting Breda is afgesloten. Verkeer kan via de naastgelegen tunnelbuis rijden.'), true);
    assert.equal(says('A2 · De A2 tunnelbuis vanuit Eindhoven is dicht. Verkeer wordt door N2 tunnelbuis omgeleid.'), true);
    assert.equal(says('A2 · De hoofdrijbaan van de A2 is dicht. Verkeer wordt omgeleid door de tunnelbuis N2.'), true);
    assert.equal(says('N207 · Julianasluis', 'Hierdoor zal de Noord sluis afgesloten zijn voor het verkeer. Al het verkeer zal via de Zuid-sluis moeten rijden.'), true);
    assert.equal(says('N62 · Tolplein Westerscheldetunnel → Terneuzen', 'De werkzaamheden worden uitgevoerd in de Westbuis, het verkeer wordt dan in beide richtingen door de Oostbuis geleid.'), true);
    assert.equal(says('A6 · Muiderberg → Almere-Poort', undefined, 'A6 hoofdrijbaan rechts dicht, verkeer via de parallelbaan-m [Volg route ntb]'), true);
    assert.equal(says('A1 · Hoevelaken', 'Het verkeer wordt over de andere rijbaan geleid.'), true);
    assert.equal(says('A2 · De A2 parallelbaan is dicht. Verkeer wordt omgeleid'), true, 'the main carriageway is not shut');
  });

  it('is silent about a way round, about others than the traffic, and about the tube that is shut', () => {
    // The Sluiskiltunnel, October 2026: really shut.
    assert.equal(says('N62, Terneuzen', 'Vanwege onderhoudswerkzaamheden is de Sluiskiltunnel in beide richtingen afgesloten. Het verkeer wordt omgeleid via de brug bij Sluiskil.'), false);
    assert.equal(says('N33 · De hoofdrijbaan van de N33 is dicht, Er is een omleiding ingesteld.'), false);
    assert.equal(says('N62 · Westerscheldetunnel dicht', 'WST Oostbuis dicht'), false);
    assert.equal(says('A27 · Merwedebrug', 'Fietsverkeer wordt over de andere zijde geleid.'), false);
    assert.equal(says('A27 · Merwedebrug', 'Langzaam verkeer kan via de westelijke zijde.'), false);
    assert.equal(says('A22 · Velsertunnel', 'Het verkeer rijdt om via de sluizen van IJmuiden of via de Noordersluis.'), false);
    assert.equal(says('A67 · Venlo', undefined, 'Om 1:00u gaat de hele parallelbaan dicht, verkeer volgt Nijmegen via de aansluiting Venlo West.'), false);
  });
});

// /brug/merwedebrug-bij-gorinchem/ for cyclists, 24 December 2026: "Merwedebrug dicht, tot zo 19 dec
// 2032", for the path on the west side; the signed way round goes over the same bridge.
describe('the cycle path of the bridge', () => {
  const PATH = 'Langdurige afsluiting fietspad Merwedebrug westzijde i.v.m. met de bouw van de nieuwe brug., Gorinchem';
  const path = (title, d = {}) => melding({ road: null, title, imp: 'dicht', ...d });

  it('is beside the bridge, not the bridge', () => {
    assert.equal(crossingSpot(path(PATH, { from: 'Merwedebrug' }), profile), 'bij');
    assert.equal(crossingSpot(path('Merwedebrug fietspad afgesloten'), profile), 'bij');
    assert.equal(crossingSpot(path('Merwedebrug'), profile), 'op', 'the bridge itself');
  });

  it('has a name with its side', () => {
    assert.equal(closedPathName(path(PATH)), 'Fietspad aan de westzijde');
    assert.equal(closedPathName(path('Merwedebrug: fiets- en voetpad afgesloten')), 'Fiets- en voetpad');
    assert.equal(closedPathName(path('Afsluiting voetpad oostkant Merwedebrug')), 'Voetpad aan de oostkant');
    assert.equal(closedPathName(path('Merwedebrug dicht. Fietsers via het fietspad aan de oostzijde.')), null);
    assert.equal(closedPathName(melding()), null);
  });
});

describe('the page of a crossing that is closed in words', () => {
  const NIGHT = { start: '2026-10-05T20:00:00Z', end: '2026-10-06T03:00:00Z', imp: 'hinder' };

  it('counts the melding as a closure there, with its working times', () => {
    const words = melding({ ...NIGHT, desc: 'De Merwedebrug richting Breda is gestremd voor alle verkeer.', tl: [['2026-10-05T20:00:00Z', '2026-10-06T03:00:00Z', 'hinder']] });
    const [raised] = selectBridgeItems([words], profile);
    assert.equal(raised.f.properties.imp, 'rijbaan');
    assert.equal(raised.d.tl[0][2], 'rijbaan');
    assert.equal(words.f.properties.imp, 'hinder', 'the published melding itself is not changed');
    assert.equal(words.d.tl[0][2], 'hinder');
  });

  it('a closed cycle path does not close the bridge for a car', () => {
    // September 2026: reported for cars, until 2032, on the page of the A27.
    const path = (title, desc) => {
      const [x] = selectBridgeItems([melding({ road: null, title, imp: 'dicht', desc })], profile);
      return ['auto', 'fiets'].map((mode) => forecast.itemVerdict(x, mode, Date.parse('2027-01-16T12:00:00Z')).level);
    };
    assert.deepEqual(path('Langdurige afsluiting fietspad Merwedebrug westzijde i.v.m. de bouw van de nieuwe brug., Gorinchem'), ['nvt', 'dicht']);
    assert.deepEqual(path('Merwedebrug: fietspad afgesloten', 'Ook de rijbaan is dicht.'), ['dicht', 'dicht'], 'more than the path is closed');
    assert.deepEqual(path('Merwedebrug dicht. Fietsers via het fietspad aan de oostzijde.'), ['dicht', 'dicht'], 'the path is the way round');
    assert.deepEqual(path('Merwedebrug dicht'), ['dicht', 'dicht']);
  });

  it('never makes a melding lighter, and leaves one without such words alone', () => {
    const shut = melding({ imp: 'dicht', desc: 'De Merwedebrug richting Breda is dicht.' });
    const work = melding({ imp: 'hinder', desc: 'Onderhoud aan de Merwedebrug.' });
    assert.deepEqual(selectBridgeItems([shut, work], profile), [shut, work]);
  });

  it('does not stretch one day over a melding of weeks', () => {
    const weeks = melding({ imp: 'hinder', start: '2026-10-01T04:00:00Z', end: '2026-11-15T04:00:00Z', desc: 'De Merwedebrug is maandag 5 oktober dicht.' });
    assert.equal(selectBridgeItems([weeks], profile)[0].f.properties.imp, 'hinder');
  });
});
