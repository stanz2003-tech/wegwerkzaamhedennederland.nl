/**
 * What a street is called in the answer card and the agenda (data/way-name.ts). The big headline
 * took the first words of the publisher's text: "Gesloten verklaring Zijdvang - Maatsteeg muv
 * ontheffinghouders en hulpdiensten dicht" (84 characters, /gemeente/rhenen/, 2026-12-24). A name is
 * a name; a sentence is not, and then the geocoded street or nothing speaks.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { wayName as mod } from './helpers/src.mjs';

const { itemPlaceName, sectionName } = mod;
const item = (title, d = null, props = {}) => ({ f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5, 52] }, properties: { id: 'x', cat: 'afsluiting', sev: 3, start: '2026-12-01T00:00:00Z', src: 's', imp: 'dicht', title, ...props } }, d });

describe('the name of a street', () => {
  it('is the head of the title, as published', () => {
    for (const name of ['Croeselaan', 'Laan van de Heilige Lambertus', 'Dr Ir H A Stheemanstraat', 'Gijsbert Karel van Hogendorpstraat', 'Bouwlustlaan', 'Oude Kabelweg', '18 Septemberplein', 'N226 Onderdoorgang', 'Fietspad Vechtdijk', 'Weerdsingel W.Z.', 'Burgem. Bruins Slotsingel']) {
      assert.equal(itemPlaceName(item(`${name}, Utrecht`)), name);
    }
  });

  it('a street that the geocoder gives in the same words is a name, whatever it looks like', () => {
    assert.equal(itemPlaceName(item('H.J.Ph. Fesevurstraat, Rijswijk', { street: 'H.J.Ph. Fesevurstraat' })), 'H.J.Ph. Fesevurstraat');
    assert.equal(itemPlaceName(item('Parkeerterrein Energiehuis, Dordrecht', { street: 'Parkeerterrein Energiehuis' })), 'Parkeerterrein Energiehuis');
  });

  // /plaats/nuenen/ on 24 December 2026: "Laan: tot wo 10 nov 2027", for the Laan door de Panakkers.
  it('a street with such a word in its own name keeps all of it', () => {
    assert.equal(itemPlaceName(item('Laan door de Panakkers, Nuenen', { street: 'Laan door de Panakkers' })), 'Laan door de Panakkers');
    assert.equal(itemPlaceName(item('Coolsingel door een verzakking dicht, Rotterdam', { street: 'Coolsingel' })), 'Coolsingel');
    assert.equal(itemPlaceName(item('Weg der Verenigde Naties, Groningen')), 'Weg der Verenigde Naties');
    assert.equal(itemPlaceName(item('Weg dicht in beide richtingen, Lelystad')), null, 'a road without a name');
    assert.equal(itemPlaceName(item('Hinder, Stellendam', { street: 'Hinder' })), null, 'nobody reads a street in that word');
  });

  it('such a street is not taken together with the ones that nobody named', () => {
    const key = (title) => mod.streetKey(item(title));
    assert.notEqual(key('Weg door de Rijpel, Helmond'), key('Werkzaamheden, Helmond'));
    assert.equal(key('Werkzaamheden, Helmond'), '');
  });

  // September 2026: "Kermis Prinsenbeek 2026.: tot wo 23 sep 23:00", and "Omleidingsroute dicht".
  it('an event or a job is no street', () => {
    const titles = ['Kermis Prinsenbeek 2026.', 'Straatfeest', 'Buurtborrel Sulkerpad', 'Burendag Hofwijkstraat', 'Barbecue', 'Saneren gasleiding', 'Herstel bestrating', 'Zagen bomen', 'Verhuizen', 'Aanpassing van bestrating.', 'Omleidingsroute', 'Marathonloop'];
    for (const title of titles) assert.equal(itemPlaceName(item(`${title}, Breda`, { street: 'Markt' })), null, title);
    assert.equal(itemPlaceName(item('Burendag Hofwijkstraat, Den Haag', { street: 'Hofwijkstraat' })), 'Hofwijkstraat');
    for (const name of ['Feestdijk', 'Zagerij', 'Kermisland']) assert.equal(itemPlaceName(item(`${name}, Breda`)), name);
  });

  it('a description of the work gives way to the street it names', () => {
    const cases = [
      ['Afsluiting Jagerlaan, Zeist', 'Jagerlaan'],
      ['Kabelwerkzaamheden Tolgaarderlaan, IJsselstein', 'Tolgaarderlaan'],
      ['Fysieke afsluiting van het Burgerijpad, Tilburg', 'Burgerijpad'],
      ['Door werkzaamheden aan Hofstraat 7 is het westelijk deel van de Peperstraat dicht, Montfoort', 'Peperstraat'],
      ['Gesloten verklaring Zijdvang - Maatsteeg muv ontheffinghouders en hulpdiensten, Rhenen', 'Zijdvang'],
      ['Lossen koningstraat, Haarlem', 'Koningstraat'],
    ];
    for (const [title, street] of cases) assert.equal(itemPlaceName(item(title, { street })), street, title);
  });

  it('without a street it names, a description or a sentence is no name', () => {
    const titles = ['Afsluiting Jagerlaan, Zeist', 'Werkzaamheden bouw parkeergarage Piet Blomplein, Helmond', 'Fietsbrug is afgesloten., Spanbroek', 'Herinrichting Langenhof e.o. Fase 5, Veenendaal', 'Weekmarkt elke woensdag, Ede', 'Overige, Utrecht', 'Vragen? Bel Jan de Vries 06 12345678, Zeist'];
    for (const title of titles) assert.equal(itemPlaceName(item(title)), null, title);
    // The geocoder's street is another one than the text means: neither is said.
    assert.equal(itemPlaceName(item('Woonrijpmaken Steinhagenseweg tussen Grimmkade en La Fontaineplein, Woerden', { street: 'Nieheimerstraat' })), null);
  });
});

describe('the name of a stretch of a numbered road', () => {
  const road = (section, props = {}) => item(`N271 · ${section}`, null, { road: 'N271', ...props });
  it('is what follows the road number, when that is a name', () => {
    assert.equal(sectionName(road('Arcen')), 'Arcen');
    assert.equal(sectionName(road('Brug over de Schipbeek')), 'Brug over de Schipbeek');
    assert.equal(sectionName(road('Aldenhofweg, Born')), 'Aldenhofweg, Born');
  });
  it('sign words, a sentence and the road itself are no name', () => {
    for (const s of ['Verminderd aantal rijstroken Afsluiting rijbaan een richting Afsluiting rijwielpad', 'Snelheidsbeperking Afsluiting parallelweg Afsluiting rijwielpad', 'De N35 is dicht. Er is een omleiding ingesteld.', 'Rijksweg, Milsbeek', 'Rijksweg A1, Muiden', 'Vinkeveen → Holendrecht']) {
      assert.equal(sectionName(road(s)), null, s);
    }
    assert.equal(sectionName(item('Croeselaan, Utrecht')), null, 'not on a numbered road');
  });
});
