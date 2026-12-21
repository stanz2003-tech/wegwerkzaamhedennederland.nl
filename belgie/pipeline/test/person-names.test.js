/**
 * 21 Dec 2026: about 25 of the 7,684 published descriptions named a person: a civil servant or
 * police officer the applicant had spoken to, or the applicant in the sign-off. One also showed a
 * mobile number, typed as "0477//…". The sentences below follow those patterns; every name is made up.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_NAMES, withoutPersonNames } from '../src/person-names.js';
import { loadRegistries } from '../src/registries.js';
import { cleanText, stripContacts } from '../src/text.js';

test('the clause that names a person goes, the rest of the description stays', () => {
  const cases = [
    ['Wegeniswerken, Voor de werken van Bouwbedrijf - Els Peeters is ervan op de hoogte', 'Wegeniswerken, Voor de werken van Bouwbedrijf'],
    ['Wegeniswerken, werken van Bouwbedrijf - Jan Van den Bossche is hiervan op de hoogte - werf staat er nog', 'Wegeniswerken, werken van Bouwbedrijf - werf staat er nog'],
    ['Bouwmaterialen, Kraan, Tav Els Peeters. Inname voor kraan aan de voorgevel.', 'Bouwmaterialen, Kraan. Inname voor kraan aan de voorgevel.'],
    ['Wegeniswerken, Dit zijn de werken van Bouwbedrijf .Dit is bevestigd door de heer Xander Fictief', 'Wegeniswerken, Dit zijn de werken van Bouwbedrijf .'],
    ['De doorgang blijft altijd open. Ter plaatse besproken met Peeters Jan (PZ Voorbeeld) en Els Maes (groendienst) op 16/07/2026', 'De doorgang blijft altijd open.'],
    ['Zoals al eerder besproken met Jan Peeters (PZ Voorbeeld)', undefined],
    ['Vooraf besproken met Siebrand Fictief van de stad.', undefined],
    ['Paaltjes aan de parking wegnemen ( besproken met Jelle )', 'Paaltjes aan de parking wegnemen'],
    ['Dit in opdracht van THUISZORG (Heidi Van Voorbeeld)', 'Dit in opdracht van THUISZORG'],
    ['Kraan, Er zou een overeenkomst zijn met Heidi Maes dat deze zone gebruikt mag worden.', 'Kraan.'],
    ['Inname voetpad na afspraak. Bij vragen gsm Joachim:.', 'Inname voetpad na afspraak.'],
    ['Inname na overleg met mevr. Peeters', undefined],
  ];
  for (const [text, expected] of cases) assert.equal(withoutPersonNames(text) || undefined, expected, text);
});

test('a sign-off goes together with the signature under it', () => {
  assert.equal(withoutPersonNames('Plaatsen van een container.\nMvg,\nIzaak'), 'Plaatsen van een container.');
  assert.equal(withoutPersonNames('Terras op het plein.\nMet vriendelijke groet,\nJan Peeters\nBestuurder VOORBEELD BV'), 'Terras op het plein.');
  assert.equal(withoutPersonNames('We staan met de lift op de rijbaan. Hartelijk dank. Mvg, Julie'), 'We staan met de lift op de rijbaan. Hartelijk dank.');
  assert.equal(withoutPersonNames('Levering keuken. Met vriendelijke groetjes, Julie - Verhuizingen Voorbeeld'), 'Levering keuken.');
  assert.equal(withoutPersonNames('groetjes julie'), '');
  assert.equal(withoutPersonNames('Container\nMvg\n9000 Gent, Dorpsstraat 12: Container'), 'Container\n9000 Gent, Dorpsstraat 12: Container', 'an address is not a signature');
});

test('a line that is only a name goes, in either order', () => {
  assert.equal(withoutPersonNames('Jan Peeters\nHeraanleg oprit'), 'Heraanleg oprit');
  assert.equal(withoutPersonNames('Heraanleg oprit\nPeeters Yasmine'), 'Heraanleg oprit');
  assert.equal(withoutPersonNames('Koen Peeters - Lichtervelde'), 'Lichtervelde');
});

test('streets, buildings, firms and authorities named like people stay', () => {
  const kept = [
    'Jan Frans Voorbeeldstraat 42B, Aalst',
    '1750 Lennik - Jan Baptist Van der Lindenstraat - Aanleg waterleiding - DN80, DN50 - Aanpassing - 600 m',
    '2860 SINT-KATELIJNE-WAVER - Beekvelden,De Billemontstraat,Jan Pieter de Nayerlaan - K-19-007 - 550 m',
    '9300 Aalst, Passage Pieter van Aelst: Korte levering',
    'Werken aan AZ Jan Palfijn en campus Thomas More',
    "8310 Brugge, 's-Heer Boudewijnsburg 115A: Inname openbaar domein",
    '2440 GEEL, DR.-VAN DE PERRESTRAAT 183',
    'Zoals besproken met Stad Oostende en de politie',
    'Tijdelijke lozing op riolering in overleg met Pidpa i.o. van de gemeente',
    'In overleg met De Lijn en Agentschap Wegen en Verkeer',
    'De bewoners zullen hiervan op de hoogte gebracht worden via een bewonersbrief',
    'Kleine Dries\nWekelijkse Markt\nOude Marktweg',
    'Werken door Jan Peeters BV in de Kerkstraat',
    'Alvast bedankt om hiermee rekening te houden!',
    'Rioleringswerken\n\nFase 2 - zone B',
  ];
  for (const text of kept) assert.equal(withoutPersonNames(text), text, text);
});

test('cleanText publishes neither the name nor the number typed with a double slash', () => {
  assert.equal(cleanText('zie plan in bijlage-contactpersoon Jan Peeters 0477//12 34 56'), undefined);
  assert.equal(cleanText('Heraanleg voetpad, fase 2.\nJan Peeters 0477 / 12 34 56'), 'Heraanleg voetpad, fase 2.');
  assert.equal(cleanText('Plaatsen van een container.\nMvg,\nIzaak'), 'Plaatsen van een container.');
  assert.equal(stripContacts('Werken gepland van 05/01 - 08/01 op POP 017 - 25163675'), 'Werken gepland van 05/01 - 08/01 op POP 017 - 25163675');
});

test('no first name in the list is also a municipality or village', () => {
  const { gemeenten, woonplaatsen } = loadRegistries();
  const places = [...gemeenten, ...woonplaatsen].map((place) => place.naam).filter((name) => FIRST_NAMES.has(name));

  assert.ok(gemeenten.length > 250);
  assert.deepEqual(places, []);
  assert.equal(withoutPersonNames('2960 Brecht, Koningin Fabiolalaan : Brecht Borrelt'), '2960 Brecht, Koningin Fabiolalaan : Brecht Borrelt');
});

test('only the sentence with the name goes, also after a word that ends like an abbreviation', () => {
  assert.equal(withoutPersonNames('Vernieuwen van de riolering. Besproken met Jan Peeters. Fietsers kunnen door.'), 'Vernieuwen van de riolering. Fietsers kunnen door.');
  assert.equal(withoutPersonNames('Inname van 2 plaatsen aub. Besproken met dhr. Peeters.'), 'Inname van 2 plaatsen aub.');
});

test('cleaning is stable and fast, whatever is typed', () => {
  const text = 'Kraan, Tav Els Peeters. Inname voor kraan.\nMvg,\nEls';
  const once = cleanText(text);
  assert.equal(once, 'Kraan. Inname voor kraan.');
  assert.equal(cleanText(once), once);
  for (const long of [' '.repeat(50_000), 'Aa '.repeat(20_000), 'Aa, '.repeat(20_000), '('.repeat(50_000), 'besproken '.repeat(8_000), 'Jan van de '.repeat(8_000)]) {
    const start = performance.now();
    cleanText(`x${long}x`);
    assert.ok(performance.now() - start < 1500, `${JSON.stringify(long.slice(0, 12))} took ${Math.round(performance.now() - start)} ms`);
  }
});

test('surnames with De or Den count as a name, De Lijn and Jan De Nul do not', () => {
  assert.equal(withoutPersonNames('Heraanleg voetpad. Besproken met Jan De Smet.'), 'Heraanleg voetpad.');
  assert.equal(withoutPersonNames('Els Den Haan'), '');
  assert.equal(withoutPersonNames('Overleg gehad met Siebrand De Fictieve.'), '');
  for (const text of ['In overleg met De Lijn.', 'Werken door Jan De Nul aan de sluis', 'Hoek met Jan De Smetstraat']) assert.equal(withoutPersonNames(text), text);
});

test('a first name right behind "met", and a surname before the first name', () => {
  assert.equal(withoutPersonNames('Werken aan de gevel. Graag nog eens kortsluiten met Filip (AWV) en Tom hoe we dit best aanpakken.'), 'Werken aan de gevel.');
  assert.equal(withoutPersonNames('Container op de rijbaan. Ik heb dit ook met Peeters Lieven opgenomen.'), 'Container op de rijbaan.');
  assert.equal(withoutPersonNames('Fase 2. Toegelicht ter plaatse met Siebrand Fictief.'), 'Fase 2.');
  for (const text of ['Kruispunten met Hofkwartier en Ter Voort', 'Werfzone afgezet met Heras hekwerk', 'Hoek met Tom Voorbeeldstraat', 'In samenwerking met Farys, Proximus en Wyre']) assert.equal(withoutPersonNames(text), text);
});

// Code review 21 Dec 2026: the first version deleted traffic information around a name or sign-off.
test('a sign-off never takes traffic information with it', () => {
  const cases = [
    ['Opgelet: de groeten- en fruitmarkt verhuist naar het plein', 'Opgelet: de groeten- en fruitmarkt verhuist naar het plein'],
    ['Kraam met groenten en groeten uit Oostende, straat afgesloten', 'Kraam met groenten en groeten uit Oostende, straat afgesloten'],
    ['Met vriendelijke groeten. De straat is volledig afgesloten van maandag tot vrijdag.', 'De straat is volledig afgesloten van maandag tot vrijdag.'],
    ['Mvg, Jan. PS: de doorgang voor fietsers blijft vrij.', 'PS: de doorgang voor fietsers blijft vrij.'],
    ['Plaatsen container.\nMvg\nParking is verboden\nFietsers moeten afstappen\nDoorgang blijft vrij', 'Plaatsen container.\nParking is verboden\nFietsers moeten afstappen\nDoorgang blijft vrij'],
    ['Container. Mvg\nStraat volledig afgesloten\nOmleiding via Kerkstraat', 'Container.\nStraat volledig afgesloten\nOmleiding via Kerkstraat'],
    ['Mvg\nAannemingen 2000\nXander Fictief', 'Aannemingen 2000'],
    ['Terras.\nGroeten,\nEls Peeters\nzaakvoerder', 'Terras.'],
  ];
  for (const [text, expected] of cases) assert.equal(withoutPersonNames(text), expected, text);
});

test('only the part between commas that names a person goes', () => {
  assert.equal(withoutPersonNames('Verhuislift, straat afgesloten, contact Jan Peeters'), 'Verhuislift, straat afgesloten');
  assert.equal(withoutPersonNames('Werken aan nutsleidingen. Info bij Jan Peeters, omleiding via Molenweg.'), 'Werken aan nutsleidingen. Omleiding via Molenweg.');
  assert.equal(withoutPersonNames('Inname voetpad, besproken met Jan Peeters, fietsers rijden om via de Kerkstraat.'), 'Inname voetpad, fietsers rijden om via de Kerkstraat.');
  assert.equal(withoutPersonNames('Inname voetpad, besproken met Jan Peeters, Siebrand Fictief en Els Maes.'), 'Inname voetpad.', 'an uncommon name in a list goes too');
  assert.equal(withoutPersonNames('Vrije zone zoals voorgesteld door Senne Peeters (Stad Voorbeeld, mobiliteit). Grensstrook nabij de werf'), 'Grensstrook nabij de werf', 'a comma between brackets does not split');
  assert.equal(withoutPersonNames('Besproken met de stad, dienst werken, Siebrand Fictief is hiervan op de hoogte.'), 'Besproken met de stad, dienst werken.');
});

test('roles, initials and words between the trigger and the name', () => {
  for (const text of ['Contactpersoon is Siebrand Fictief.', 'Contactpersoon voor de werken is Siebrand Fictief.', 'Werfleider ter plaatse is Siebrand Fictief', 'Overleg gehad met de wijkagent Siebrand Fictief.', 'Besproken met wijkinspecteur Peeters.', 'Afgesproken met agent Peeters.', 'Besproken met J. Peeters.', 'Besproken met collega J. Peeters.', 'Besproken met de diensten van Siebrand Fictief.']) {
    assert.equal(withoutPersonNames(text), '', text);
  }
  for (const text of ['Overleg met Sint Niklaas', 'In overleg met Interza Zaventem', 'Akkoord van Eandis Antwerpen', 'Omleiding via Ann Coppens laan', 'Werken aan de Emma Coppens Stichting', 'Contact opnemen kan via de website van Stad Gent', 'A. Voorbeeldstraat 12']) {
    assert.equal(withoutPersonNames(text), text, text);
  }
});

// Live check 21 Dec 2026: the last four names stood in front of a file number, or had a small letter.
test('a name in front of a file number, or typed with a small letter', () => {
  const cases = [
    ['Fictief Lander - AB001234/26\nWerken aan de waterleiding', 'AB001234/26\nWerken aan de waterleiding'],
    ['Fictief Lander- AB001234/26\nwateraansluiting', 'AB001234/26\nwateraansluiting'],
    ['Lander - AB001234/26', 'AB001234/26'],
    ['Fictief lander\nRioolaansluiting met halve baanafzetting.', 'Rioolaansluiting met halve baanafzetting.'],
  ];
  for (const [text, expected] of cases) {
    assert.equal(withoutPersonNames(text), expected, text);
    assert.equal(cleanText(cleanText(text)), expected, text);
  }
  for (const text of ['Vanaf jan', 'Eind Jan - fase 2', 'Voor elke', 'Café Lander - terras', 'Frituur Lander', 'Sint Jan - zone B', 'Lander - fase 2', 'Riolering - AB001234/26', 'Aanleg Fluvius - AB001234/26']) {
    assert.equal(withoutPersonNames(text), text, text);
  }
});
