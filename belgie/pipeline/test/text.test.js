import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanText, isPersonalNote, joinParagraphs, stripContacts, TITLE_MAX, titleCase, truncateTitle } from '../src/text.js';

test('stripContacts removes an e-mail address from a long line and keeps the sentence around it', () => {
  const text = 'De werfzone ligt ter hoogte van de Dorpsstraat 12 tot 48 en de omleiding loopt via de N70, vragen via openbarewerken@voorbeeld.be of aan het loket.';

  assert.equal(stripContacts(text), 'De werfzone ligt ter hoogte van de Dorpsstraat 12 tot 48 en de omleiding loopt via de N70, vragen via of aan het loket.');
});

test('stripContacts removes Belgian phone numbers in their usual notations', () => {
  const numbers = ['03 123 45 67', '0475 12 34 56', '0475/12.34.56', '+32 475 12 34 56', '0032 3 123 45 67', '09/123.45.67', '0475123456', '0800 12 345'];

  for (const number of numbers) {
    assert.equal(stripContacts(`De werfzone ligt ter hoogte van de Dorpsstraat 12 tot 48 en de omleiding loopt via de N70, bel ${number} voor info`), 'De werfzone ligt ter hoogte van de Dorpsstraat 12 tot 48 en de omleiding loopt via de N70, bel voor info', number);
  }
});

test('stripContacts drops a short contact line as a whole, so no name is left behind', () => {
  const text = 'Huisaansluitingen iov Synductis.\nzie bijlage-contactpersoon Jan Janssens 0485/63 25 26\njan.janssens@voorbeeld.be';

  assert.equal(stripContacts(text), 'Huisaansluitingen iov Synductis.');
});

test('stripContacts removes a mobile number written without its leading zero', () => {
  assert.equal(stripContacts('Signalisatie door de aannemer, zie plan 12\n470123456'), 'Signalisatie door de aannemer, zie plan 12');
});

test('stripContacts drops the label and the name above a contact line (real pattern, Kalmthout 2026-12-07)', () => {
  const text = 'Aanleg nutsleidingen in de berm, fase 2 van 3.\nwerfleider:\nPiet Pieters\n470123456\njan.janssens@voorbeeld.be\n';

  assert.equal(stripContacts(text), 'Aanleg nutsleidingen in de berm, fase 2 van 3.');
});

test('stripContacts drops only the one name line above a contact line when no label announces it', () => {
  const text = 'Rioleringswerken\nAannemer Voorbeeld nv\nPiet Pieters\n0470 12 34 56';

  assert.equal(stripContacts(text), 'Rioleringswerken\nAannemer Voorbeeld nv');
});

test('stripContacts leaves postcodes, house numbers, dates, times and references alone', () => {
  const samples = [
    '8300 Knokke-Heist, Antoine Bréartstraat 12: Bouwwerken - korte inname (max. 14 dagen)',
    '1560 HOEILAART, OVK GLADIOLENLAAN 1 2 4 5 6 7',
    'Afgesloten van 01/02/2026 08:00 tot 05/02/2026 17:00',
    'Werken van 07u00 tot 17u00 op 12.05.2026',
    'WEG Staakskenstraat 50 ,9000 Gent - 82730',
    'Fase 2+3 plan 60250110-SIGN-002-1',
    'N70 kmpt 12.3 - 14.8, max 3,5 ton',
  ];

  for (const sample of samples) assert.equal(stripContacts(sample), sample, sample);
});

test('stripContacts drops a label that only announced the removed contact detail', () => {
  const text = 'De werfzone ligt ter hoogte van de Dorpsstraat 12 tot 48 en de omleiding loopt via de N70. Werfleider bereikbaar (tel: 0475 12 34 56). Info via e-mail: info@voorbeeld.be';

  assert.equal(stripContacts(text), 'De werfzone ligt ter hoogte van de Dorpsstraat 12 tot 48 en de omleiding loopt via de N70. Werfleider bereikbaar. Info via');
});

test('cleanText collapses whitespace, keeps one paragraph per line and returns undefined when nothing is left', () => {
  assert.equal(cleanText('  Rikke \r\n\r\n  wateraansluiting   iov Pidpa \t'), 'Rikke\nwateraansluiting iov Pidpa');
  assert.equal(cleanText('   '), undefined);
  assert.equal(cleanText(null), undefined);
  assert.equal(cleanText('info@voorbeeld.be'), undefined);
});

test('joinParagraphs joins the parts that exist and skips repeats', () => {
  assert.equal(joinParagraphs(['Fase 1', undefined, 'Heraanleg Dorpsstraat']), 'Fase 1\nHeraanleg Dorpsstraat');
  assert.equal(joinParagraphs(['Heraanleg', 'heraanleg']), 'Heraanleg');
  assert.equal(joinParagraphs([undefined, undefined]), undefined);
});

test('truncateTitle keeps a short title and cuts a long one at a word boundary within the limit', () => {
  const long = 'Heraanleg van de Predikherenlei en alle omliggende stegen waaronder de Boeksteeg, de Okkernootsteeg en de Nodenaysteeg, in fasen tot 2028';

  const result = truncateTitle(long);

  assert.equal(truncateTitle('Dorpsstraat, Geel'), 'Dorpsstraat, Geel');
  assert.ok(result.length <= TITLE_MAX, String(result.length));
  assert.ok(result.endsWith('…'));
  assert.ok(long.startsWith(result.slice(0, -1).trimEnd()));
});

test('cleanText drops a line that names the person in charge, also without a phone number', () => {
  assert.equal(cleanText('Werken aan de brug\nContactpersoon: Jan Janssens\nFase 2'), 'Werken aan de brug\nFase 2');
  assert.equal(cleanText('Werfleider AWV: P. Peeters'), undefined);
  assert.equal(cleanText('Leidend ambtenaar : An Pieters'), undefined);
  assert.equal(cleanText('Contact met de aannemer verloopt via de gemeente: zie de website van de gemeente voor alle verdere informatie over deze werken.'), 'Contact met de aannemer verloopt via de gemeente: zie de website van de gemeente voor alle verdere informatie over deze werken.');
  assert.equal(cleanText('Toezicht op de werf: dagelijks'), 'Toezicht op de werf: dagelijks');
});

test('truncateTitle uses the first line only', () => {
  assert.equal(truncateTitle('Rikke\nwateraansluiting iov Pidpa'), 'Rikke');
});

test('titleCase turns postal names in capitals into written names', () => {
  assert.equal(titleCase('GENT'), 'Gent');
  assert.equal(titleCase('SINT-PIETERS-LEEUW'), 'Sint-Pieters-Leeuw');
  assert.equal(titleCase('HEIST-OP-DEN-BERG'), 'Heist-op-den-Berg');
  assert.equal(titleCase('SINT-JOB-IN-\'T-GOOR'), 'Sint-Job-in-\'t-Goor');
  assert.equal(titleCase('DE PANNE'), 'De Panne');
  assert.equal(titleCase('Sint-Denijs-Westrem'), 'Sint-Denijs-Westrem');
  assert.equal(titleCase('BERCHEM (ANTWERPEN)'), 'Berchem (Antwerpen)');
});

// Security review 2026-12-09: contractors from abroad and obfuscated addresses slipped through.
test('stripContacts removes foreign phone numbers (Dutch and German contractors)', () => {
  const text = 'De rijweg wordt volledig vernieuwd tussen de Kerkstraat en de Molenstraat, met nieuwe riolering. Aannemer bereikbaar op +31 6 12345678 of 0049 170 1234567 tijdens de werkuren.';
  const out = stripContacts(text);
  assert.doesNotMatch(out, /12345678|1234567/);
  assert.match(out, /^De rijweg wordt volledig vernieuwd/);
});

test('stripContacts removes e-mail addresses written with (at) and (dot)', () => {
  for (const address of ['info (at) firma.be', 'info(at)firma(dot)be', 'info [at] firma [dot] be', 'info at firma.be']) {
    const text = `De voetpaden worden heraangelegd tussen huisnummer 12 en 48, vragen kunnen gesteld worden via ${address} tijdens de werken.`;
    const out = stripContacts(text);
    assert.doesNotMatch(out, /firma/, address);
    assert.match(out, /^De voetpaden worden heraangelegd/, address);
  }
  assert.equal(stripContacts('Werken aan het kruispunt, de omleiding loopt via de Stationsstraat.'), 'Werken aan het kruispunt, de omleiding loopt via de Stationsstraat.');
});

test('cleanText drops a line that names the person in a role without a colon', () => {
  assert.equal(cleanText('Herstelling voetpad\nWerfleider Piet Pieters\nFase 2'), 'Herstelling voetpad\nFase 2');
  assert.equal(cleanText('Projectleider AWV P. Van der Peeters'), undefined);
  // A sentence that merely starts with a role word stays.
  assert.equal(cleanText('Werfleider ter plaatse regelt de toegang tot de garages.'), 'Werfleider ter plaatse regelt de toegang tot de garages.');
});

// 21 Dec 2026: list and municipality titles read "…<firm> - <name> is ervan op de hoogte" and
// "…Tav <name>. Volgend op ons plaatsbezoek…": the first line of an applicant's note to the city,
// used as title when no street was found. The names below are made up.
test('isPersonalNote recognises a note from an applicant, which names people', () => {
  const notes = [
    'Wegeniswerken, Voor de werken van Bouwbedrijf - Jan Peeters is ervan op de hoogte',
    'werken van Bouwbedrijf - Els Janssens is hiervan op de hoogte - werf staat er nog',
    'Bouwmaterialen, Kraan, Tav Els Janssens. Volgend op het plaatsbezoek, hierbij de aanvraag.',
    'T.a.v. Jan Peeters: inname voor kraan',
    'Wegeniswerken, Dit zijn de werken van Bouwbedrijf. Dit is bevestigd door de heer Piet Peeters',
    'Inname na overleg met mevrouw Peeters',
    'Beste, ik doe een nieuwe aanvraag want op de goedgekeurde vergunning was het jaartal fout. Mvg',
    'Hoogtewerker, Beste,',
    'Verhuislift, Goedemorgen, op 1 april organiseren we een verhuis naar de Dorpsstraat 4.',
    'Wij nemen enkel het fietspad gedeeltelijk in voor het plaatsen van sleuven.',
    'We zullen 1 rijvak afsluiten en het verkeer beurtelings laten passeren met lichten.',
    'Graag vragen wij toegang tot de brandweg tussen de Vaartstraat en de Kaai',
    'Op ons appartement op de 2de verdieping komt een nieuwe keuken',
    'Met vriendelijke groeten, de aannemer',
  ];
  for (const note of notes) assert.equal(isPersonalNote(note), true, note);
});

test('isPersonalNote leaves descriptions of the work alone, also streets named after people', () => {
  const titles = [
    'R4 - R4WO - Gent',
    'Fase 1 - Boudewijnbrug',
    'Onze-Lieve-Vrouwstraat - rioleringswerken',
    'Hugo Van der Goesstraat - Afgebroken RAS-paal',
    '9000 Gent - (Gent) - Sint-Denijslaan - 459 A - werken aan nutsleiding - 22m.',
    'In opdracht van De Lijn worden de reisinformatieborden vernieuwd.',
    'Ter Goten volledig afgesloten, omleiding via Koekelberg - Leenstraat en Diepenweg.',
    'Fietsers via een corridor.',
    'Wegeniswerken, Herstelling aan fietspaden.',
    'Afsluiten Brug Bivelenweg te Bilzen-Hoeselt van 09/10/2026 tot 31/12/2029.',
    'Inname zoals het plan in bijlage en de voorbespreking',
    'WE-dienst: werken in het weekend',
  ];
  for (const title of titles) assert.equal(isPersonalNote(title), false, title);
});
