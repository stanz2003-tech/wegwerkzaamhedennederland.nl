import test from 'node:test';
import assert from 'node:assert/strict';
import { ownWords } from '../src/own-words.js';

/** Works of four weeks by day, on the Dutch clock. */
const WEEKS = { start: '2027-01-04T06:00:00Z', end: '2027-01-29T15:00:00Z' };
const OPEN = { imp: 'hinder', ...WEEKS };
const SHUT = { imp: 'dicht', ...WEEKS };
const kindOf = (text, about) => ownWords(text, about)?.kind;
const quoteOf = (text, about) => ownWords(text, about)?.q;

test('the words of the publisher shut the street, while no record does', () => {
  // The sentences in this file have the form of real ones (September 2026 to January 2027), with names, house numbers
  // and dates that are made up. All of these read "Doorrijden mogelijk".
  for (const s of [
    'Weg gestremd ter hoogte van nummer 90',
    'I.v.m. locatie wordt de weg tijdelijk afgesloten',
    'Afsluiting Dorpsstraat tussen Lindelaan en Molenweg, op werkdagen tussen 9.00 en 18.00 uur',
    'Verkeersbelemmering: Algemeen - straat afgesloten',
    'Tijdens de werkzaamheden zal de Molenweg gestremd worden',
    'Dorpsstraat dicht volg B',
    'Afsluiting voor verkeer. Doorgang voor (brom)fietsers en voetgangers',
    'Over het aangegeven wegvak is de weg over een lengte van 40m dicht op werkdagen',
    'In deze periode zal de Molenweg 6x een dag worden afgesloten',
    'deze straat is 1 dag afgesloten tbv mantelbuis ingraven',
    'Afwisselend 1 rijrichting afgesloten of beide rijrichtingen afgesloten',
    'wegafsluiting t.h.v. Dorpsstraat 90 B',
    'half en volledige afsluitingen variabel',
    'Op dinsdag 26-01 willen we graag de rijbaan afsluiten op de Molenweg',
    'Autolaadkraan voor de woning, hierdoor is straat gestremd voor 1,5 a 3,5 uur',
    'Afsluiting Lindelaan in beide richtingen deel thv Dorpsstraat',
    'Kabels / Leidingen, , Afsluiting Molenweg',
    'De Calandbrug richting Rotterdam is gestremd voor wegverkeer',
    'Oude Molenweg gestremd',
    'Hiervoor zullen de straten worden afgesloten',
    'Hiervoor worden de straten afgesloten',
    'Hiervoor wordt de desbetreffende weg afgesloten',
    // Two streets on 2 January 2027: "Geen hinder" stood over it.
    'Door het plaatsen van de autolaadkraan is er een tijdelijke stremming voor 1,5/3,5 uur in de straat,',
  ]) assert.equal(kindOf(s, OPEN), 'sluit', s);
  assert.equal(kindOf('Weg gestremd', { ...WEEKS, imp: 'geen' }), 'sluit');
  assert.equal(kindOf('Weg gestremd', { ...WEEKS, imp: 'onbekend' }), 'sluit');
});

test('a path, a lane, a ramp, a car park or half of the road is not the street', () => {
  for (const s of [
    'Voetpad afgesloten',
    'Afsluiting fietspad en trottoir Dorpsstraat tussen Lindelaan en Molenweg',
    'Afsluiting voetgangersbrug',
    'Parkeervakken afgesloten',
    'Halve rijbaan afgesloten, verkeersregelaars',
    'De helft van de rijbaan is afgesloten',
    'een rijbaan gesloten, tijdelijke vri aanwezig',
    'Hierdoor is er ook 1 rijstrook op de weg afgesloten, voor de kruising',
    'Ventweg Lindelaan tussen Dorpsstraat en Molenweg in beide richtingen voor alle verkeer afgesloten',
    'Toerit Dorpsstraat is dicht',
    'De afrit van de A9 is door derden al afgesloten',
    'De busbaan wordt afgesloten en de rechtsaffer',
    'In verband met werk wordt een van de twee in- en uitritten van het parkeerterrein aan de Lindelaan tijdelijk afgesloten',
    'Deel van kruising afgesloten',
    'Hierdoor zal er steeds een gedeelte in de wijk afgesloten zijn',
    'Steegje dicht, opslagdepot rondom',
    'Lindelaan, betreft een stremming trottoir',
    'Gedeeltelijke afsluiting van de weg',
    'Afsluiting van een deel van de rijbaan',
    'Stremming van het fietspad in de straat',
  ]) assert.equal(ownWords(s, OPEN), undefined, s);
});

test('nothing is shut, or something else is', () => {
  for (const s of [
    'Er zijn geen wegafsluitingen',
    'Geen afsluiting',
    'Het verkeer wordt niet gestremd of omgeleid voor deze werkzaamheden',
    'Er worden GEEN wegen volledig afgesloten',
    'De afsluiting klopt niet',
    'Later wordt nog een afsluiting van de Molenweg toegevoegd aan deze melding',
    'Plaatsen omleidingsborden tbv afsluiting Molenweg',
    'Grootschalige omleidingsroute afsluiting Molenweg',
    'Toepassen bebording in verband met omleidingsroute (afsluiting Molenweg)',
    'Snelheidsbeperking tbv afsluiting Molenweg',
    'Extra info: Wegafsluitingen op deze bouwroute moeten vooraf worden afgestemd met de gemeente',
    'Afsluitingen op deze route alleen in overleg met de brandweer',
    'A8 Rechts gaat dicht van 15 jan 22h tot 18 jan 05h',
    'Scheepvaartverkeer ondervindt overlast of stremming tijdens de werkzaamheden',
    'Werkzaamheden dicht op de rijbaan',
    'Voor het feest is alles weer dicht en begaanbaar',
    'De straat ligt dicht bij het station',
    'De wegen rondom de route kunnen tijdelijk afgesloten zijn tijdens het passeren van de lopers',
    'Kabels / Leidingen, reparatie afsluiter waterleiding',
    // The kind of work in Melvin's drop-down, and its label: no sentence of theirs.
    'Overig, afsluiting',
    'Weg dicht in beide richtingen',
    // The end of a road that this melding sends nobody into.
    'Niet aanrijden via de Molenweg want deze route is na huisnr. Molenweg 90 gestremd',
  ]) assert.equal(ownWords(s, OPEN), undefined, s);
});

test('a few minutes, or now and then, is no closure of the street', () => {
  for (const s of [
    'Incidentele afsluitingen voor al het doorgaand wegverkeer gedurende vijf jaar',
    'Kortdurende stremmingen',
    'kortstondige afsluitingen met verkeersregelaars',
    'korte stremming van de weg tijdens het passeren van de stoet',
    'Met een verkeersregelaar wordt materiaal gehesen waarbij de weg 1-2 minuten per keer dicht gaat',
  ]) assert.equal(ownWords(s, OPEN), undefined, s);
});

test('on a numbered road only the name of a bridge in that road counts: the rest has rules of its own', () => {
  // RWS01_SP469607_D2: works on the N35, and a street in Wierden that is shut for them.
  assert.equal(ownWords('Afsluiting Dorpsstraat Wierden', { ...OPEN, road: 'N35' }), undefined);
  assert.equal(kindOf('Afsluiting Dorpsstraat', { ...OPEN, road: 's102' }), 'sluit', 'a city ring is the street itself');
  // RWS01_SP470475_D2, 28 September 2026: two nights without the bridge of Kampen, and no record of a closure.
  const n764 = { ...OPEN, road: 'N764', bridges: ['Molenbrug'] };
  assert.deepEqual(ownWords('Molenbrug dicht', n764), { kind: 'sluit', q: 'Molenbrug dicht' });
  assert.equal(kindOf('De Molenbrug (N764) is in beide richtingen dicht', n764), 'sluit');
  assert.equal(ownWords('Werkzaamheden aan de Molenbrug, rijstrook dicht', n764), undefined);
  // The A15 goes through the tunnel beside it.
  assert.equal(ownWords('De Botlekbrug richting Rotterdam is gestremd voor alle verkeer', { ...OPEN, road: 'A15', bridges: [] }), undefined);
});

test('who is shut out is said when it is one kind of traffic', () => {
  for (const s of [
    'Weg dicht voor fietsers en voetgangers',
    'Weg afgesloten voor motoren en tweewielers\nOverig, afsluiting',
    'Halve rijbaan met verkeerslichten, afsluiting voor vrachtverkeer en landbouwvoertuigen',
    'Verkeersbelemmering: Fietsers - Tijdens de opbouw is de brug afgesloten voor fietsers',
  ]) assert.equal(kindOf(s, OPEN), 'groep', s);
  // For them it may not read "Doorrijden mogelijk" (2 January 2027: cyclists in Utrecht, lorries in Zoeterwoude).
  for (const [s, veh] of /** @type {[string, string[]][]} */ ([
    ['Weg dicht voor fietsers en voetgangers', ['bicycle']],
    ['Weg dicht voor voetgangers en fietsers', ['bicycle']],
    ['Weg afgesloten voor motoren en tweewielers', ['bicycle', 'moped']],
    ['afsluiting voor vrachtverkeer en landbouwvoertuigen', ['lorry', 'agricultural']],
    ['Brug afgesloten voor (brom)fietsers', ['bicycle', 'moped']],
    ['Brug afgesloten voor bromfietsers', ['moped']],
    ['Brug gestremd voor alle bussen, zwaar verkeer', ['lorry', 'bus']],
  ])) assert.deepEqual(ownWords(s, OPEN)?.veh, veh, s);
  // Everyone with an engine, so cars as well.
  assert.equal(kindOf('Weg afgesloten voor motorvoertuigen', OPEN), 'sluit');
  for (const s of [
    // Nobody asks this site about walking.
    'Afsluiting voor voetgangers',
    'Voor het fietsverkeer wordt een bypass aangelegd om het werk heen, zodat deze geheel is afgesloten van het werkterrein',
  ]) assert.equal(ownWords(s, OPEN), undefined, s);
});

test('a closure that holds only now and then says so', () => {
  for (const s of [
    'Locatie niet altijd afgesloten maar incidenteel bij werkzaamheden rondom de rijbaan',
    'Werken zullen in deze periode worden ingepland, de weg zal niet de gehele periode zijn afgesloten',
    'De Lindelaan is op schooldagen afgesloten van 08:00 tot 08:45 uur en van 14:45 - 15:15 uur',
    'Gesloten verklaring Molenweg van ma t/m vr vanaf 16.00 uur tot 18.30 uur muv ontheffingshouders en hulpdiensten',
    'incidenteel afsluiten Molenweg tbv bouwterrein',
    'Er worden verkeersregelaars ingezet zodat het verkeer maximaal 5 minuten stilstaat',
    'Vanwege het verbouwen zijn er verkeersstops op de Molenweg',
    'Kortdurende stremming',
    'Afsluiting Molenweg, 10 min wachttijd + inzet VR',
    'In de avonduren geen afsluiting',
    'Gefaseerd wordt er in de nacht gewerkt waarbij de straat is afgesloten voor voertuigen',
    'De weg is op werkdagen tussen 9.00 en 15.00 uur dicht',
    'Afsluiting van 7:00-17:00 in verband met herstel van de dijk',
    'Van 17 september tot en met 30 oktober is dagelijks vanaf 07:00 uur tot 17:00 uur de Molenweg afgesloten',
    'Weg is open na werktijd',
    'maandag tot en met vrijdag, in het weekend is de weg helemaal vrij',
    'buiten deze tijden, en in het weekend, is de weg vrij',
    'Buiten werktijden is de rijbaan open voor verkeer',
    'De straatafsluiting is van ma-vr 07.00 - 16.00 uur, daarna weer toegankelijk voor verkeer',
    'voor 08:00 uur en na 16:00 worden er rijplaten op de sleuf gelegd waardoor de weg wel toegankelijk is voor alle verkeer',
  ]) assert.equal(kindOf(s, SHUT), 'soms', s);
});

test('hours that are not about the closure say nothing about it', () => {
  for (const s of [
    'Ook kunt u voor vragen op werkdagen van 09:00 uur tot 16:00 uur bellen met het gemeenteloket',
    'De weg is afgesloten van maandag 4 januari tot en met vrijdag 29 januari',
    'Korte omleiding voor fietsers door aan- en afvoerrit bouwverkeer',
    'verhuizing vanaf Korte Molenstraat 90 op 26 januari',
    'De bushalte wordt tijdelijk over een korte afstand verplaatst',
    'Tijdens de hijsmomenten worden verkeersstops uitgevoerd op het fiets- en voetpad',
    'Werkzaamheden op werkdagen tussen 07:00 uur en 16:00 uur',
    'Buiten deze tijden hulpdiensten en vrijwillige brandweerlieden doorgang via rijplaten',
    'Bouwterrein is buiten werktijd afgesloten',
    'Fietspad afgesloten van 07:00 - 17:00, buiten deze werktijden wordt fietspad opengesteld',
    'Zodra de werkzaamheden gereed zijn wordt de overweg weer vrijgegeven',
    'Afsluiting: Een verkeersregelaar biedt hulpdiensten tussen 05:15 en 00:30 uur doorgang door het werkvak',
    // Dates, and how long it takes.
    'Kruispunt Lindelaan is dicht van 31.08 t/m 04.09',
    'De weg is op 7 januari 2 tot 3 uur dicht',
    // One day out of four weeks: the tunnel of Sluiskil for half an hour, a street without exceptions.
    'De Noordbuis is op vrijdag 8 januari tussen 20.00 en 20.30 uur afgesloten voor het instellen van de omleidingsroute',
    'Let op: Op vrijdag 9 januari om 7:00 t/m 21:00 geldt een volledige afsluiting zonder uitzonderingen',
  ]) assert.equal(ownWords(s, SHUT), undefined, s);
});

test('the hours of the melding itself are no news, other ones are', () => {
  const s = 'De Molenweg wordt afgesloten op 19 januari vanaf 07:00 tot 16:00 uur';
  assert.equal(ownWords(s, { imp: 'dicht', start: '2027-01-19T06:00:00Z', end: '2027-01-19T15:00:00Z' }), undefined);
  assert.equal(kindOf(s, { imp: 'dicht', start: '2027-01-18T23:00:00Z', end: '2027-01-19T22:59:00Z' }), 'soms');
  // A whole night is one stretch too.
  const night = 'In de nacht is de weg afgesloten voor verkeer';
  assert.equal(ownWords(night, { imp: 'dicht', start: '2027-01-04T19:00:00Z', end: '2027-01-05T05:00:00Z' }), undefined);
  assert.equal(kindOf(night, SHUT), 'soms');
});

test('with the hours in the data, hours in the words are no news; short stops are', () => {
  const known = { ...SHUT, hasHours: true };
  assert.equal(ownWords('De weg is op werkdagen tussen 9.00 en 15.00 uur dicht', known), undefined);
  assert.equal(ownWords('Buiten werktijden is de rijbaan open voor verkeer', known), undefined);
  assert.equal(kindOf('Kleine verkeersstops van max 5 minuten, dan kan het verkeer weer passeren', known), 'soms');
});

test('a ramp is not all that is shut when the road is shut as well', () => {
  // N300 at Heerlen, September 2026: "Afsluiting" twice for the road and "Afsluiting afrit" for its ramps.
  const ramps = 'Afsluiting afrit\nAfsluiting toerit';
  assert.equal(kindOf(ramps, SHUT), 'deel');
  assert.equal(ownWords(ramps, { ...SHUT, isRoadAsWell: true }), undefined);
  // Goirleseweg, Tilburg, January 2027: what the signs of the detour for cyclists say.
  const sign = 'Parallelweg Molenweg dicht Goirle volg 1';
  assert.equal(ownWords(sign, { ...SHUT, signs: [sign] }), undefined);
  assert.equal(kindOf(`${sign}\nAfsluiting parallelweg`, { ...SHUT, signs: [sign] }), 'deel');
});

test('only a part of the road is shut in the words', () => {
  for (const s of [
    'Afsluiting parallelweg',
    'Toerit richting Zuidhorn is dicht',
    'Afsluiting afrit',
    'Toerit afsluiting',
    'De parallelbaan langs de Molenweg is afgesloten tussen de Lindelaan en de Dorpsstraat',
    'Lindelaan ventweg in beide richtingen voor alle verkeer afgesloten',
    'Parallelweg Molenweg dicht volg 1',
    'De oprit in de richting van de Zeeburgertunnel gaat dicht',
    'Toerit afgesloten met een omleiding\nWeg dicht in een richting',
  ]) assert.equal(kindOf(s, { ...SHUT, imp: 'rijbaan' }), 'deel', s);
  for (const s of [
    'De toerit is dicht\nDe Molenweg is afgesloten',
    'De hoofdrijbaan van de N33 is dicht',
    'Molenweg afgesloten inclusief de parallelweg',
    'De N33, inclusief de parallelweg, is in beide richtingen afgesloten',
    // From one ramp to another.
    'Afsluiting Molenweg tussen toerit 2b en afrit 2c',
    'Op maandag 28 september is de Molenweg (tussen afrit 5 en de Lindelaan) afgesloten voor alle verkeer',
    'Afsluiting Molenweg-West en Oost dicht. afrit 2c, brug over de vaart en toerit 2d dicht',
    // The road as well.
    'Stremmingen toerit 35, bustoerit en N7 Re t.h.v. Groningen',
    'Afrit Barnveld en de A30 is dicht',
    // A street that is called so.
    'Lindelaan / Parallelweg dicht van noord naar zuid tussen kruising Parallelweg en Molenweg',
    'Afsluiting - Urmonder Parallelweg',
  ]) assert.equal(ownWords(s, SHUT), undefined, s);
  assert.equal(ownWords('Parallelweg dicht', { ...SHUT, street: 'Parallelweg' }), undefined);
});

test('traffic can get past by their own words', () => {
  for (const s of ['Al het verkeer kan parallel passeren', 'Op de hoofdrijbaan geldt een voorrangsregeling, doorgang is dus altijd mogelijk', 'Doorgang blijft mogelijk']) {
    assert.equal(kindOf(s, SHUT), 'langs', s);
  }
  for (const s of ['Doorgang voor hulpdiensten is altijd mogelijk', 'Fietsers kunnen passeren', 'Doorgang is mogelijk voor fietsers']) assert.equal(ownWords(s, SHUT), undefined, s);
});

test('the quote is the sentence itself, without what Melvin puts before it', () => {
  assert.equal(quoteOf('Vervangen riool. Weg gestremd ter hoogte van nummer 90. Snelheidsbeperking', OPEN), 'Weg gestremd ter hoogte van nummer 90');
  assert.equal(quoteOf('Verkeersbelemmering: Algemeen - straat afgesloten', OPEN), 'Straat afgesloten');
  assert.equal(quoteOf('Kabels / Leidingen, , Afsluiting Molenweg', OPEN), 'Afsluiting Molenweg');
  assert.equal(quoteOf('- incidenteel afsluiten Molenweg tbv bouwterrein', SHUT), 'Incidenteel afsluiten Molenweg tbv bouwterrein');
  assert.equal(quoteOf('Beperking 1: De weg is op werkdagen tussen 9.00 en 15.00 uur dicht', SHUT), 'De weg is op werkdagen tussen 9.00 en 15.00 uur dicht');
  assert.equal(quoteOf('Herinrichting / onderhoud van, Weg, Fase 1 - afsluiting zuidelijke parallelweg', SHUT), 'Fase 1 - afsluiting zuidelijke parallelweg');
});

test('a few words take the sentence along that explains them, a long one is cut at a word', () => {
  assert.equal(quoteOf('Afsluiting voor verkeer. Doorgang voor (brom)fietsers en voetgangers', OPEN), 'Afsluiting voor verkeer. Doorgang voor (brom)fietsers en voetgangers');
  assert.equal(quoteOf('De toerit is afgesloten. Verkeer kan de toerit bij Zuidwending gebruiken', SHUT), 'De toerit is afgesloten. Verkeer kan de toerit bij Zuidwending gebruiken');
  // "Deze tijden" stand in the sentence before.
  assert.equal(
    quoteOf('Woningen worden gerenoveerd. De werkzaamheden vinden plaats van 07:00 tot 16:00. Buiten deze tijden is de weg vrij en blijven de parkeervakken wel bezet.', SHUT),
    'De werkzaamheden vinden plaats van 07:00 tot 16:00. Buiten deze tijden is de weg vrij en blijven de parkeervakken wel bezet',
  );
  // A line that the sender broke off by hand: Loenen, October 2026.
  assert.equal(
    quoteOf('Tijdens deze uren is de weg niet toegankelijk. Buiten werktijden, vóór 07:00 uur en na\n16:00 uur, kunt u gebruikmaken van de weg.', SHUT),
    'Buiten werktijden, vóór 07:00 uur en na 16:00 uur, kunt u gebruikmaken van de weg',
  );
  // Both do not fit: the hours tell more than "these hours".
  assert.equal(
    quoteOf('Van maandag t/m vrijdag dagelijks tussen 7 en 16 uur staat er een halve rijbaanafzetting met verkeersregelaars op de Molenweg. Buiten deze tijden is de rijbaan vrij van verkeersmaatregelen.', SHUT),
    'Van maandag t/m vrijdag dagelijks tussen 7 en 16 uur staat er een halve rijbaanafzetting met verkeersregelaars op de Molenweg',
  );
});

test('a long sentence is cut at a word, and keeps what it is quoted for', () => {
  const cutAtEnd = quoteOf('Vanwege werk aan kabels en leidingen is de parallelbaan langs de Molenweg afgesloten tussen de Lindelaan tot en met de kruising met de Dorpsstraat vanaf 1 februari tot en met 22 februari', SHUT);
  assert.ok(cutAtEnd.length <= 141, String(cutAtEnd.length));
  assert.match(cutAtEnd, /^Vanwege werk aan kabels en leidingen is de parallelbaan langs de Molenweg afgesloten .*\p{L}…$/u);
  // The street is shut at the very end of the sentence.
  const cutAtStart = quoteOf('Zodra wij aan de zijde van de sluis, ter hoogte van 20 woningen/school werkzaamheden uitvoeren aan de dekzerken van de sluis, wordt de Molenstraat (langs de sluis) in zijn geheel afgesloten', OPEN);
  assert.ok(cutAtStart.length <= 141, String(cutAtStart.length));
  assert.match(cutAtStart, /^…\S.* wordt de Molenstraat \(langs de sluis\) in zijn geheel afgesloten$/u);
  // The hours are what it is about.
  const hours = quoteOf('Vanwege een buurtactiviteit is de Molenstraat te Lindedorp tussen de huisnummers 90 en 94 afgesloten voor al het verkeer op elke zondag in de maand januari van 13.00 uur tot 20.00 uur', SHUT);
  assert.ok(hours.length <= 141, String(hours.length));
  assert.match(hours, /^….* van 13\.00 uur tot 20\.00 uur$/u);
});

test('without words there is nothing to say', () => {
  for (const s of ['', 'Vervangen riool', 'Snelheidsbeperking']) {
    assert.equal(ownWords(s, OPEN), undefined);
    assert.equal(ownWords(s, SHUT), undefined);
  }
});

test('a street named after somebody with a small word in the name is a street as well', () => {
  const OPEN = { imp: 'hinder', bridges: [], start: undefined, end: undefined, hasHours: false };
  for (const s of ['Tijdens de werkzaamheden zal de Jan de Vriesstraat gestremd worden', 'Van der Lindenstraat afgesloten', 'De Burg. van der Lindenstraat is gestremd']) {
    assert.equal(ownWords(s, OPEN)?.kind, 'sluit', s);
  }
  // Only small words in front are no name, and what is shut here is a path.
  assert.equal(ownWords('Afsluiting fietspad en trottoir Dorpsstraat tussen Lindelaan en Molenweg', OPEN), undefined);
});
