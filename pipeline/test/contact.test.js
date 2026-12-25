/**
 * Tests for src/contact.js — the people behind the works stay out of what we publish. The shapes are those of
 * the feeds of September and December 2026; every name, number and address below is made up.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutContactDetails } from '../src/contact.js';

test('text without contact details comes back exactly as it was', () => {
  for (const text of [
    'Woningen zijn bereikbaar via loopschotten.',
    '12-01-2027 / 07:00 - 17:00',
    'Planning: 01-02-2027 07:00: plaatsen en activeren verkeersmaatregelen conform plan 12.34.5678.9',
    'De weg is dicht van 09.00-12.00 13.00-17.00 uur',
    'Van 01-02-2027 07.00 t/m 05-02-2027 16.00 uur',
    'Conform CROW 96b; figuren 1221-2009 1222-2010',
    'A15 Havens 5700-6200, hm 12.3 - 14.5',
    'MIOG: 123456-1234\nZaaknummer 0363202612345',
    'Kerkstraat nrs. 10-12 op zaterdagen bereikbaar vanaf Markt',
    'De uitvoerder plaatst borden. De aannemer regelt de omleiding.',
    'Bus 36 rijdt om via de Changiweg, Kabelweg en Contactweg',
    "Telefoonstraat en 's-Heer Arendskerkseweg dicht",
    'Aanleg telefoonkabels',
    'De Mevrouw v Voorbeeldstraat is dicht tot vrijdag',
    'Werk in de Dhr. van der Voorbeeldlaan en de Kerkstraat',
    'Informatie: https://www.voorbeeld.nl/werk?id=0612345678a',
    'Fase 1\nFase 2:  dubbele  spaties blijven staan',
    // Two dates or two times in a row have ten digits as well.
    'Weg dicht 06-01-27 07.00 - 16.00 uur.',
    'Kerkstraat dicht 05-01-27 - 09-01-27.',
    'Weg dicht 03-01 08.30 - 05-01 16.00',
    '12-01-27 - 14-01-27',
    // So have two dates side by side, five nights and two places along a road; no number opens with "05" or "01.".
    'Dicht 05-01-27 09-01-27',
    '05-01-27 09-01-27',
    '06-01-27 07-01-27',
    '12-01-27 14-01-27',
    'Dicht 01-02 07.00 05-02 16.00',
    'Dicht 02-03 (20.00) 03-03 (05.00)',
    'Nachten 01-02-03-04-05 dicht',
    '01-02-03-04-05',
    'N201 hm 01.200 - 03.400 dicht',
    // A list of days, also when one of them is the sixth.
    'Weg dicht 05-01 06-01 07-01 08-01',
    'Weg dicht 06-01 07-01 08-01 09-01 10-01',
    'Nachten 06.02 07.02 08.02 dicht',
    // A word about calling is not a person.
    'Vervangen GSM-mast, rijbaan dicht.',
    'Bij de slagboom bellen, dan gaat hij open.',
    'Omleiding via Belt-Schutsloot en Wanneperveen.',
    'Zoals telefonisch besproken komen er geen wegafsluitingen in deze fases.',
    'Deze fase wordt afgestemd met de Albert Heijn en de afzetting wordt buiten werktijden verwijderd.',
    'CP De Voorbeeldhof is dicht, artikel 14 012 bis',
  ])
    assert.equal(withoutContactDetails(text), text);
  assert.equal(withoutContactDetails(undefined), undefined);
});

test('a line of contact details goes, the lines about the work stay', () => {
  assert.equal(withoutContactDetails('Contactinformatie: Jan Jansen, Voorbeeld Infra, 06-12345678, j.jansen@example.nl'), undefined);
  assert.equal(
    withoutContactDetails('De werkzaamheden vinden plaats op het Kerkplein.\nContactinformatie: Jan Jansen, Voorbeeld Infra, jan@example.nl\nFase 1: 3,5 meter doorgang'),
    'De werkzaamheden vinden plaats op het Kerkplein.\nFase 1: 3,5 meter doorgang',
  );
  for (const line of [
    'Contactpersoon gemeente Voorbeeld: dhr. J. van der Jansen. Algemeen telefoonnummer 14 040',
    'contactpersoon: Jan',
    'Contactgegevens gemeente Voorbeeld Jan Jansen of Piet Pietersen 12 34 56.',
    'Bij calamiteiten 24/7 te bereiken op: 010-1234567',
    'Dhr. Jan Jansen (+31) 06-12345678',
    'Mevr. P. de Vries',
    'Projectleider: Jan van Dijk',
    'Projectleider gemeente Jan van Dijk',
    'Gemeente Voorbeeld, jan@examplenl',
    'Tel. 06 - 12345678',
    '(tel. 12345678)',
    'Mvr. De Vries',
    'Mevrouw v Voorbeeld moet hier de gasaansluiting laten verwijderen',
    'Omgevingsmanager = Jan Jansen',
    'Projectleider asfalt: Jan Jansen',
    'Projectcoördinator Jan Jansen',
    'Jan Jansen (toezichthouder)',
    'Het werk wordt door Jan Jansen uitgevoerd als projectleider',
    'Jan Jansen is de omgevingsmanager van dit project.',
    'Bij calamiteiten 24/7 te bereiken op: 0800-1234567',
    '010 12345678',
    'Conctactpersoon bij de gemeente is Jan Jansen.',
    'Kontaktpersoon Jan Jansen',
    'cp gemeente is Jan Jansen',
    'CP: Jan Jansen',
    'Jan Jansen 14020',
    'Gemeente Voorbeeld (14 0123)',
    'Bel Jan Jansen',
    'U kunt ook met de gemeente bellen: Jan Jansen',
    'Bel ons gerust',
  ])
    assert.equal(withoutContactDetails(line), undefined, line);
});

test('phone numbers in every spelling of the feeds', () => {
  for (const nr of ['0612345678', '06-12345678', '06 12 34 56 78', '06 - 12 34 56 78', '06-1234 5678', '010-1234567', '010 - 123 45 67', '(0299) 12 34 56', '0299-123456', '0299 - 123 456', '+31 6 12345678', '+31612345678', '+31 (0)6 12 34 56 78', '0031 6 12345678', '(06-12345678)', '06-12345678 / 06-87654321', '06-12345678 (24 uur per dag)'])
    assert.equal(withoutContactDetails(`Werk aan het riool\nStoring melden: ${nr}`), 'Werk aan het riool', nr);
  for (const line of ['Nood:06-12345678', 'Jan Jansen/06-12345678', 'Jan Jansen 06-12345678,06-87654321', 'Jan Jansen 06-12 07.45 12 34'])
    assert.equal(withoutContactDetails(line), undefined, line);
  // A digit too many or too few, but nothing else on its line.
  for (const nr of ['085 12345678', '(06) 1234 567', '06-12 10.11.12', '06-12 10-11 12', '06.12 10.11.12'])
    assert.equal(withoutContactDetails(`Werk aan het riool\n${nr}`), 'Werk aan het riool', nr);
});

test('inside a paragraph only the sentence goes', () => {
  assert.equal(
    withoutContactDetails('Heeft u vragen over het project, dan kunt u contact opnemen met de omgevingsmanager Jan Jansen (0612345678). De weg is dicht tot vrijdag.'),
    'De weg is dicht tot vrijdag.',
  );
  assert.equal(
    withoutContactDetails('De Kerkstraat is dicht. Het verkeer wordt omgeleid via de Dorpsstraat. Vragen? Bel met dhr. J. Jansen op 010 123 45 67.'),
    'De Kerkstraat is dicht. Het verkeer wordt omgeleid via de Dorpsstraat.',
    'nor does the question stay without its answer',
  );
  assert.equal(withoutContactDetails('Kabelwerk. Heeft u vragen over het werk of wilt u meer informatie? Bel dan met Voorbeeld Infra op 010-1234567.'), 'Kabelwerk.');
  assert.equal(withoutContactDetails('De weg is dicht van 7.00 tot 16.00 u. Bel voor vragen 06-12345678.'), 'De weg is dicht van 7.00 tot 16.00 u.');
  assert.equal(withoutContactDetails('Contact: Jan Jansen 06-12345678. De Kerkstraat is dicht van 8 tot 17 uur.'), 'De Kerkstraat is dicht van 8 tot 17 uur.');
  assert.equal(withoutContactDetails('Contactgegevens: Voorbeeld Infra. Jan Jansen. Bereikbaar van 8 tot 17 uur.'), undefined);
});

test('a road that is shut stays shut in words: only the rest of that sentence goes', () => {
  for (const [text, rest] of [
    ['De weg is dicht, bel Jan Jansen op 06-12345678.', 'De weg is dicht.'],
    ['De weg is dicht, Jan Jansen, 06-12345678.', 'De weg is dicht.'],
    ['De N57 is in beide richtingen dicht, vragen? bel 06-12345678.', 'De N57 is in beide richtingen dicht.'],
    ['De Voorbeeldbrug is gestremd voor alle verkeer (Jan Jansen, 06-12345678)', 'De Voorbeeldbrug is gestremd voor alle verkeer.'],
    ['N57 wordt afgesloten; contactpersoon Jan Jansen', 'N57 wordt afgesloten.'],
    // No statement, or no telling where it ends.
    ['Is de weg dicht, bel dan 06-12345678.', undefined],
    ['Als de weg dicht is, bel dan 06-12345678.', undefined],
    ['Bij vragen over de afsluiting, bel 06-12345678.', undefined],
    ['De weg is dicht bel Jan Jansen 06-12345678.', undefined],
    ['De straat van dhr. Jansen is dicht, bel 06-12345678.', undefined],
    // The first half alone would be milder than the whole.
    ['De weg is niet dicht, maar vanaf 5 mei wel, bel 06-12345678.', undefined],
    ['De Kerkstraat is niet afgesloten, maar de Dorpsstraat wel, bel 06-12345678.', undefined],
    ['De weg is half dicht, van 7.00 tot 9.00 uur helemaal, bel 06-12345678.', undefined],
    ['De Kerkstraat is gedeeltelijk afgesloten, vrijdag helemaal, bel 06-12345678.', undefined],
    ['De weg is op 5 mei dicht, op 6 mei ook, bel 06-12345678.', undefined],
    ['De weg is alleen voor fietsers dicht, op zondag voor iedereen, bel 06-12345678.', undefined],
    ['De rechterrijstrook is dicht, de linker ook, bel 06-12345678.', undefined],
    ['De weg is dicht, maar bel 06-12345678 voor een ontheffing.', undefined],
  ])
    assert.equal(withoutContactDetails(text), rest, text);
});

test('a signature block goes as a whole: the bare name and the function above the number too', () => {
  const work = 'Het fietspad langs de Kerkstraat is dicht.';
  assert.equal(withoutContactDetails(`${work}\nContactpersoon:\nJan Jansen\nUitvoerder\nVoorbeeld Infra B.V.\nM 0612345678\nE jan@example.nl`), work);
  assert.equal(withoutContactDetails(`${work}\nJan van der Jansen\n06-12345678`), work);
  assert.equal(withoutContactDetails(`Functie: Projectleider/omgevingsmanager\nT: 06-12345678\n${work}`), work);
  // A street, a measure or a kind of work next to a number is about the work, whatever its capitals.
  assert.equal(withoutContactDetails('Kerkstraat Dorpsweg\n06-12345678\nBoomonderhoud'), 'Kerkstraat Dorpsweg\nBoomonderhoud');
  assert.equal(withoutContactDetails('Omleiding Noord\nContactpersoon Jan Jansen\nBouwroutes Zuid'), 'Omleiding Noord\nBouwroutes Zuid');
  for (const event of ['Kermis Voorbeeld', 'Herinrichting Woonwijk', 'Zomermarkten Den Voorbeeld', 'Evenement, Voorbeeldse Dagen', 'Straatfeest Voorbeeld', 'Vervanging Damwand', 'Halve Marathon Voorbeeld', 'Intocht Sinterklaas', 'Weg Gestremd', 'Weg Versmald', 'Halte Vervalt'])
    assert.equal(withoutContactDetails(`${event}\n06-12345678`), event);
  // The function alone, without a number anywhere.
  assert.equal(withoutContactDetails(`${work}\nJan Jansen\nProjectleider`), work);
  assert.equal(withoutContactDetails(`${work}\nJan Jansen\nWerkvoorbereider/uitvoerder\n06-12345678`), work);
  // A surname that ends like a street, and a line in between.
  assert.equal(withoutContactDetails(`${work}\nJ. Steeg\nTel. 06-12345678`), work);
  assert.equal(withoutContactDetails(`${work}\nJan Westerhof\n06-12345678`), work);
  assert.equal(withoutContactDetails(`${work}\nJan Jansen\nVoorbeeldbedrijf\n06-12345678`), `${work}\nVoorbeeldbedrijf`);
  for (const passage of ['Geen Doorgang', 'Alleen Hulpdiensten', 'Bezoekers Voorbeeldhuis', 'Voorbeeld uit', 'in de Voorbeeld'])
    assert.equal(withoutContactDetails(`${passage}\nBel 06-12345678`), passage);
  // A name without anything around it that says "contact" cannot be told from a place: it stays.
  assert.equal(withoutContactDetails('Werk aan de brug\nDen Oever'), 'Werk aan de brug\nDen Oever');
});

test('somebody named in an arrangement goes too: residents who move house, people who agreed to something', () => {
  for (const line of [
    'Verhuizing Jan de Vries',
    'Besproken met Peter Jansen, Voorbeeld Infra',
    'Afgestemd met Karin van den Berg',
    'Iom Mark Pietersen vergunning goedgekeurd.',
    'Kees de Boer (de buurman) heeft gevraagd om de straat vrij te houden',
    'I.o.v. gemeente Voorbeeld (Rob Jansen)',
    'Op aanvraag van Sandra Jansen',
    'E.e.a. zoals besproken met Theo Voorbeeld.',
    'Besproken met Jan-Willem Voorbeeld',
    'Afgestemd met F. van den Berg',
    'Akkoord van Fenna de Vries',
    'Telefonisch overeengekomen met J. Jansen dat er borden bij de omleidingsroute komen.',
    'Jan de Vries van de gemeente heeft aangegeven dat het werk snel moet gebeuren.',
    'Besporken met Jan- Jan Jansen',
    'Borden geplaatst op last van Jan Voorbeeld',
    "Akkoord van Fenna van 't Voorbeeld",
    'Hiervoor verwijs ik door naar Jan Jansen (Voorbeeld Infra)',
    'De opmerkingen van Jan Jansen zijn verwerkt',
    'Voor de sleutel wordt u verwezen naar Jan Jansen',
    'In overleg met de Gemeente Jan Jansen',
    'Besproken met de Heer Jan Jansen',
    // Surnames that end like a street.
    'Besproken met Jan Westerhof.',
    'Afgestemd met Fenna Hogeweg.',
    'Akkoord van Jan van der Kerkhof',
    'dhr. Westerhof',
    'Voor de sleutel mevr. van der Westerhof',
    'De heer Hoogstraat is aanwezig',
  ])
    assert.equal(withoutContactDetails(line), undefined, line);
  // Places, streets and events carry names as well, and an arrangement without a name is about the work.
  for (const line of [
    'Concerten André Rieu op het Vrijthof',
    'Afsluiting in overleg met de politie, zie de Johan de Wittlaan',
    'Aangevraagd: evenement in de Johan Cruijff ArenA',
    'In overleg met Qbuzz rijden de bussen via de Willem Barentszstraat',
    'Op verzoek van bewoners is de Jan van Galenkade weer open',
    'Vergunning voor de Piet Heintunnel',
    'Afgestemd met Gemeente Voorbeeld en Politie Eenheid Oost',
    'In overleg met Voorbeeld Vermeer is de weg dicht.',
    'Besproken met Rijkswaterstaat',
    'De omleiding is aangegeven via de Johan Willem Frisostraat.',
    // Somebody has no "de" in front of the name, a street does.
    'Op verzoek van de gemeente is de Johan Willem Frisostraat dicht.',
    'De gemeente heeft aangegeven dat de Martin Luther Kingweg dicht is.',
    'In overleg met de politie is de Koningin Astrid Boulevard dicht',
    'Vergunning Piet Heintunnel',
    'De G.J. van Heuven Goedhartlaan is in overleg afgesloten.',
    'Werk in de Dhr. van der Voorbeeldlaan',
  ])
    assert.equal(withoutContactDetails(line), line);
});

/** A line about the road, with this text around it. */
const WORK = 'De Kerkstraat is afgesloten voor al het verkeer.';
const above = (/** @type {string} */ text) => withoutContactDetails(`${text}\n${WORK}`);
const below = (/** @type {string} */ text) => withoutContactDetails(`${WORK}\n${text}`);

test('a signature goes whatever the first name is, with a second surname, a bar or a star in it', () => {
  // Second review, 2026-12-25: "Fenna" is on no list of first names.
  for (const signature of [
    'Fenna van Dijk | Voorbeeld\n06-12345678 | fenna@example.nl',
    'Fenna Jansen\nVoorbeeld Nederland B.V. | Den Voorbeeld\nT 06-12345678',
    'Fenna Jansen-de Boer*\n010-1234567',
    'Fenna Jansen - van Dijk\nOmgevingsmanager',
    'J. vd Kerkhof\ntel. 010 - 1234567',
    'J. v/d Berg\n010 - 1234567',
    '06-12345678\nFenna Jansen',
    "Fenna van 't Voorbeeld\n06-12345678",
    'Jan en Fenna van ’t Voorbeeld\n06-12345678',
    'Fenna el Voorbeeld\n06-12345678',
    'Fenna von Voorbeeld\n06-12345678',
    'Fenna op den Voorbeeld\n06-12345678',
    "Fenna in 't Voorbeeld\n06-12345678",
    'Fenna van Halteren\n06-12345678',
    'de Vries\n06-12345678',
  ]) {
    assert.equal(below(signature), WORK, signature);
    assert.equal(above(signature), WORK, signature);
  }
  // The company, the address and a line about the work say nothing about a person; blank lines do not count.
  assert.equal(below('Fenna Jansen\nVoorbeeldbedrijf\n06-12345678'), `${WORK}\nVoorbeeldbedrijf`);
  assert.equal(below('Fenna Jansen\n\nOrganisatie van het feest\n\n\ntel: 06-12345678'), `${WORK}\n\nOrganisatie van het feest`);
  assert.equal(below('Fenna Jansen\n\nVoorbeeld kabel-, leiding- en grondwerk B.V.\nVoorbeeldweg 12\n1234 AB Voorbeeld\ntel.: 010 123 45 67'), `${WORK}\n\nVoorbeeld kabel-, leiding- en grondwerk B.V.\nVoorbeeldweg 12\n1234 AB Voorbeeld`);
  // Far from the number, or next to the line every melding ends with, two capitals may as well be a place.
  const lines = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => `fase ${i + 1}`).join('\n');
  assert.equal(below(`Fenna Jansen\n${lines(4)}\n06-12345678`), `${WORK}\n${lines(4)}`);
  assert.equal(below(`Fenna Jansen\n${lines(5)}\n06-12345678`), `${WORK}\nFenna Jansen\n${lines(5)}`);
  // A line of seven words with capitals is no name either.
  assert.equal(below('Een Twee Drie Vier Vijf Zes Zeven\n06-12345678'), `${WORK}\nEen Twee Drie Vier Vijf Zes Zeven`);
  assert.equal(withoutContactDetails(`Voorbeeldse Kade\n${WORK}\nContactinformatie: Jan Jansen, Voorbeeld Infra, 06-12345678`), `Voorbeeldse Kade\n${WORK}`);
});

test('a name with a function goes, behind it or on the line next to it', () => {
  for (const line of [
    'Fenna van Dijk | Werkvoorbereider | Voorbeeld Infra Wegen',
    'Fenna van Dijk - werkvoorbereider',
    'Fenna van Dijk werkvoorbereider',
    'Fenna Jansen\nMedewerker Evenementen',
    'Fenna Jansen\nAdviseur verkeer',
    'Adviseur verkeer\nFenna Jansen',
    'Fenna Jansen\nEngineer',
    'Fenna Jansen*\nTechnical Support / Planning a.i.',
  ])
    assert.equal(below(line), WORK, line);
  // Without a name it is about the work.
  for (const text of ['De uitvoerder plaatst borden', 'Medewerker plaatst de borden', 'Verkeersregelaars\nMedewerker plaatst de borden', 'Voorbeeld Infra uitvoerder van dit werk is nog niet bekend'])
    assert.equal(below(text), `${WORK}\n${text}`, text);
});

test('a cue word with initials behind it is about a person as well', () => {
  for (const line of [
    'Zij gaan hier in opdracht van J. Jansen bestratingswerkzaamheden uitvoeren.',
    'Namens J. Jansen',
    'Op verzoek van J. van den Berg',
    'Opdrachtgever is J. Jansen',
    'Aangevraagd door J. Jansen',
    'I.o.v de gemeente Voorbeeld J. Jansen werkzaamheden aan de kade',
    'Opdrachtgever is Hendrikus de Vries',
    'Er wordt een overleg gepland met Fenna de Vries van de brandweer',
  ])
    assert.equal(withoutContactDetails(line), undefined, line);
  for (const line of [
    'In opdracht van J. Jansen B.V. wordt de kade hersteld',
    'In overleg met de politie is de J.P. Coenstraat dicht',
    'I.O.V. Gemeente Voorbeeld',
    'Vergunning voor de kermis in Anna Paulowna',
  ])
    assert.equal(withoutContactDetails(line), line);
});

test('what only led up to the contact details goes with them, over a line break as well', () => {
  assert.equal(withoutContactDetails('Werken worden uitgevoerd door:\nVoorbeeld Infra Wegen\nContactpersoon: J. Jansen\nTel.: 06-12345678'), undefined);
  assert.equal(below('Vragen, meldingen of klachten kunnen worden gemeld via:\ninfo@example.nl'), WORK);
  assert.equal(below('Heeft u vragen?\nVia het formulier in de app kunt u contact opnemen met Fenna\nJansen. Zij is de omgevingsmanager van dit project.'), WORK);
  assert.equal(withoutContactDetails(`${WORK} Dit is\nafgestemd met Fenna Jansen\n(afdeling kunstwerken). Er\nkomt een pont voor fietsers.`), `${WORK}\nEr\nkomt een pont voor fietsers.`);
  // "ri." is no full stop, and no sentence runs on from an address or from the line every melding ends with.
  for (const text of ['Bus ri. Kerkstraat', 'Voorbeeld ri. Voorbeelddam', 'Afsluiting? Zie de borden']) {
    assert.equal(withoutContactDetails(`Contactinformatie: Jan Jansen, Voorbeeld Infra en meer\n${text}`), text);
    assert.equal(withoutContactDetails(`Jan Jansen, Voorbeeld Infra en nog veel meer, jan@example.nl\n${text}`), text);
  }
  // The device, not a way to reach somebody.
  const app = 'Daarvoor gebruiken we\nde VoorbeeldApp, die u gratis op uw telefoon kunt installeren.';
  assert.equal(withoutContactDetails(app), app);
  // What says something about the road stays, and so does a line above the one every melding ends with.
  for (const text of ['De volgende straat is dicht:', 'Omleiding via:', 'Het verkeer gaat over'])
    assert.equal(withoutContactDetails(`${text}\nJan Jansen 06-12345678\nKerkstraat`), `${text}\nKerkstraat`);
  assert.equal(withoutContactDetails('Uitgevoerd door:\nContactinformatie: Jan Jansen, Voorbeeld Infra, 06-12345678'), 'Uitgevoerd door:');
});

test('whoever stands on a contact line goes from the rest of the text as well', () => {
  const contact = (/** @type {string} */ name) => `Contactinformatie: ${name}, Voorbeeld Infra, 06-12345678, post@example.nl`;
  // Third review: four meldingen of September 2026 lost the name on their last line only.
  assert.equal(withoutContactDetails(`Kabel vernieuwen. Fenna de Vries wil dat het snel gebeurt.\n${contact('Fenna de Vries')}`), 'Kabel vernieuwen.');
  assert.equal(withoutContactDetails(`${contact('mevr. Fenna Voorbeeld')}\nWij plaatsen de afzetting\nHet werk is voor Fenna Voorbeeld`), 'Wij plaatsen de afzetting');
  assert.equal(withoutContactDetails('Hijswerk\nBorden voor Fenna Voorbeeld\nProjectleider: Fenna Voorbeeld, Voorbeeld Infra'), 'Hijswerk');
  assert.equal(withoutContactDetails(`De weg is dicht, zegt Jan Jansen.\n${contact('Jan Jansen')}`), 'De weg is dicht.');
  // It may be a company or an authority as well: what they do on the road stays.
  assert.equal(withoutContactDetails(`Voorbeeld Vermeer maakt de omleiding.\n${contact('Voorbeeld Vermeer')}`), 'Voorbeeld Vermeer maakt de omleiding.');
  assert.equal(withoutContactDetails(`Gemeente Voorbeeld plaatst borden.\n${contact('Gemeente Voorbeeld')}`), 'Gemeente Voorbeeld plaatst borden.');
  for (const work of ['Voorbeeld Vermeer sluit de N57 af van 20.00 tot 05.00 uur.', 'Voorbeeld Vermeer werkt op 5 mei aan de Kerkstraat.', 'Vanaf maandag vernieuwt Voorbeeld Vermeer het riool.'])
    assert.equal(withoutContactDetails(`${work}\n${contact('Voorbeeld Vermeer')}`), work);
  assert.equal(withoutContactDetails(`Werk in de Kerkstraat.\n${contact('afdeling Wegen')}`), 'Werk in de Kerkstraat.');
  // Nor is a street that is called after somebody of that name.
  assert.equal(withoutContactDetails(`De Jan Jansenstraat is dicht.\n${contact('Jan Jansen')}`), 'De Jan Jansenstraat is dicht.');
});

// NDW03_617978 (Leiden) and NDW03_608912 (Utrecht), September 2026: the street lines next to that line were gone.
test('the line every melding ends with says nothing about its neighbours, unless they are somebody', () => {
  const contact = 'Contactinformatie: Jan Jansen, Voorbeeld Infra, 06-12345678';
  for (const line of ['Opname Nieuwe Rijn', 'Lange Voorbeeld Zuid', 'Vak Noord'])
    assert.equal(withoutContactDetails(`${line}\n${contact}\n${line} 2`), `${line}\n${line} 2`);
  for (const line of ['Jan Jansen', 'Kees de Vries', 'J. van den Berg', 'Kees de Vries, Voorbeeld Infra', 'J. van den Berg, Voorbeeld Infra'])
    assert.equal(withoutContactDetails(`${WORK}\n${line}\n${contact}\n${line}`), WORK, line);
  // Next to somebody's own number this would be a surname, here it may as well be a street.
  assert.equal(withoutContactDetails(`Willem Voorbeeldhof\n${contact}`), 'Willem Voorbeeldhof');
});

test('the end of a sentence that ran on over the line break is no name', () => {
  // NDW03_548342 (September 2026): the text no longer said what the event was.
  const event = 'Wij houden een muziekevenement op het plein waarvan de opbrengst gaat naar\nde Stichting Voorbeeld.';
  assert.equal(withoutContactDetails(`${event}\nContactinformatie: afdeling evenementen, Gemeente Voorbeeld, 14 030, info@example.nl`), event);
  // A short line did not run on: what follows it is somebody.
  assert.equal(withoutContactDetails('Werk aan het riool\nde Vries.\n06-12345678'), 'Werk aan het riool');
});

test('the hours of a contact person are not those of the street', () => {
  for (const hours of ['Bereikbaar op maandag t/m vrijdag', 'Bereikbaar van 8.00 tot 17.00 uur', 'Aanwezig: ma, di en do', 'Werkdagen ma t/m do'])
    assert.equal(below(`Jan Jansen\nM 06-12345678\n${hours}`), WORK, hours);
  for (const road of ['Bereikbaar via de Dorpsstraat', 'Bereikbaar voor hulpdiensten', 'Werkdagen tussen 7.00 en 16.00 uur afgesloten'])
    assert.equal(below(`Jan Jansen\nM 06-12345678\n${road}`), `${WORK}\n${road}`, road);
});

test('an absurd text costs no more than a long one', () => {
  for (const unit of ['A', 'projectleider/', '0 ', 'Jan ', '+31 (0)', 'dhr. van ', 'De weg is ', 'J. ', 'Aa. ', 'A-', '.', 'é', 'con', 'vragen ', 'van ', 'Adviseur ', 'a.i ', 'Jan Jansen - ', 'J. vd ', 'Fenna Jansen\n', 'Fenna Jansen\n06-12345678\n', 'Contact: Fenna Jansen\n']) {
    const text = unit.repeat(Math.ceil(120_000 / unit.length));
    // Its own computing time: by the clock this failed on a computer that was busy with something else.
    const start = process.cpuUsage();
    for (const before of ['besproken met ', 'Is ', '06-12345678 ', 'Adviseur ']) withoutContactDetails(`${before}${text}1`);
    const { user, system } = process.cpuUsage(start);
    assert.ok(user + system < 3_000_000, `${JSON.stringify(unit)}: ${Math.round((user + system) / 1000)} ms`);
  }
});
