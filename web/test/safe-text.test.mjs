/**
 * The pieces of a publisher's free text that may stand on a page (data/safe-text.ts). That text can
 * hold names, phone numbers and e-mail addresses: the street pages keep it out of the HTML since
 * 2026-12-04. The names in these tests are made up.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { safeText } from './helpers/src.mjs';

const { safeDetour, safeName, safeQuote, safeSummary, withoutContact } = safeText;

describe('safeSummary: one short sentence of the publisher\'s own words, never a name or a number', () => {
  it('keeps the first sentence when it says what the work is', () => {
    assert.equal(safeSummary('Herstratingswerkzaamheden.\nDe werkzaamheden worden gefaseerd uitgevoerd.'), 'Herstratingswerkzaamheden');
    assert.equal(safeSummary('Renovatie 147 woningen | Start project ca. week 20 2026'), 'Renovatie 147 woningen');
    assert.equal(safeSummary('vervangen van de riolering'), 'Vervangen van de riolering');
  });

  it('drops contact lines, names, phone numbers, e-mail and links (privacy, 2026-12-04 street pages)', () => {
    assert.equal(safeSummary('Karel Voorbeeld | 030-1234567 | k.voorbeeld@example.nl | www.example.nl'), null);
    assert.equal(safeSummary('Bel 06-12345678 bij vragen over de werkzaamheden'), null);
    assert.equal(safeSummary('Vragen over de werkzaamheden? Neem contact op met de uitvoerder.'), null);
    assert.equal(safeSummary('Onderhoud, info via www.example.nl'), null);
    assert.equal(safeSummary('Onderhoud aan de weg, mail info@example.nl'), null);
    // Review 2026-12-21: what a word list of contact words missed.
    assert.equal(safeSummary('Herstraten, uitgevoerd door Jan de Vries'), null, 'a name');
    assert.equal(safeSummary('Werkzaamheden worden uitgevoerd door Circet. TVM door Zwambag.'), null, 'a name we cannot tell from a person');
    assert.equal(safeSummary('Wegwerkzaamheden, contactpersoon j. jansen'), null);
    assert.equal(safeSummary('Onderhoud, telefoonnummer staat op de brief'), null);
    assert.equal(safeSummary('Wegwerk 06.12.34.56.78'), null);
    assert.equal(safeSummary('Wegwerk (030) 123 45 67'), null);
    assert.equal(safeSummary('Onderhoud, zie gemeente.org'), null);
    assert.equal(safeSummary('Onderhoud, whatsapp ons'), null);
    // Abbreviations are no names.
    assert.equal(safeSummary('K&L-werkzaamheden voor de TVM'), 'K&L-werkzaamheden voor de TVM');
  });

  it('drops text that does not say what the work is, and long text', () => {
    assert.equal(safeSummary('Beperking 1: Via andere zijde Kouwerplantsoen'), null);
    assert.equal(safeSummary(`Onderhoud ${'aan de weg en de stoep '.repeat(8)}`), null);
    assert.equal(safeSummary(''), null);
    assert.equal(safeSummary(undefined), null);
  });
});

describe('safeSummary: what the review of 24 December 2026 found in the real texts', () => {
  // 78 meldingen said "Wat: Omleiding D" or "Wat: Geen omleiding", only because "omleiding" has
  // "leiding" (a pipe) in it.
  it('a detour is no pipe', () => {
    for (const s of ['Omleiding D', 'Geen omleiding', 'Spinner omleiding', 'Fietsomleiding 2', 'Onder begeleiding', 'Naar aanleiding van de vergunning']) assert.equal(safeSummary(s), null, s);
    assert.equal(safeSummary('Vervangen van de gasleiding'), 'Vervangen van de gasleiding');
    assert.equal(safeSummary('Afsluiting en omleiding voor asfalteren'), 'Afsluiting en omleiding voor asfalteren');
  });

  it('does not stop in the middle of an abbreviation', () => {
    assert.equal(safeSummary('Rioolaansluiting maken t.b.v. nieuwbouw. Duurt twee dagen.'), 'Rioolaansluiting maken t.b.v. nieuwbouw');
    assert.equal(safeSummary('Aanbrengen riolering incl. putten'), 'Aanbrengen riolering incl. putten');
    // The rest of the line then counts: an initial with a name is a name.
    assert.equal(safeSummary('Vervangen van de gasleiding i.o.v. J. Voorbeeld'), null);
    // What stops there has nothing to say after it.
    assert.equal(safeSummary('Rioolaansluiting maken t.b.v.\nde nieuwbouw'), null);
  });

  it('is about the work, not about a measure, a firm or an attachment', () => {
    for (const s of ['Beperking fietspad', 'Route bouwverkeer', 'Aannemer legt kabels', 'Bypass riool', 'Werkzaamheden volgens de bijlage']) assert.equal(safeSummary(s), null, s);
  });

  // Behind an abbreviation stood clients in lower case and the address of a house.
  it('names no client and no address, and starts with a word', () => {
    for (const s of ['In opdracht van gebr. voorbeeld melden wij deze werkzaamheden aan', 'Snoeiwerkzaamheden i.o.v. voorbeeld', 'Onderhoud uitgevoerd door voorbeeld bouw en infra', 'Glasvezel aansluiting t.b.v. 1234AB 9', 'Glasvezel aansluiting 1234 ab 9'])
      assert.equal(safeSummary(s), null, s);
    assert.equal(safeSummary('Onderhoud in 2027 op het fietspad'), 'Onderhoud in 2027 op het fietspad', 'a year is no postcode');
    assert.equal(safeSummary('- afzetting t.b.v. asfaltboringen'), 'Afzetting t.b.v. asfaltboringen');
  });

  // None of these came through in the real texts; the check is there for the day one does.
  it('drops a person in lower case or in capitals, and a number with slashes or dots between', () => {
    for (const s of ['WERKZAAMHEDEN DOOR JAN DE VRIES', 'hijswerkzaamheden voor familie de boer', 'Werkzaamheden bij dhr jansen', 'Werkzaamheden, vraag de toezichthouder', 'Werkzaamheden 030/1234567', 'Werkzaamheden 06•12•34•56•78'])
      assert.equal(safeSummary(s), null, s);
    assert.equal(safeSummary('K&L-werkzaamheden voor de TVM'), 'K&L-werkzaamheden voor de TVM');
    assert.equal(safeSummary('Werkzaamheden in Heerlen'), null, 'a capital, as before');
    assert.equal(safeSummary('Onderhoud aan het riool met verkeersregelaars'), 'Onderhoud aan het riool met verkeersregelaars');
  });
});

describe('withoutContact: a title up to where it says whom to call', () => {
  // 24 Dec 2026, Zeist: "Contactpersoon: <name> (<mobile number>)" stood in a row of the page.
  it('cuts from the contact word, the number or the address on', () => {
    assert.equal(withoutContact('Dorpsstraat 12, Zeist Contactpersoon: Karel Voorbeeld (06-12345678)'), 'Dorpsstraat 12, Zeist');
    assert.equal(withoutContact('Hijswerk Dorpsstraat - contact Karel Voorbeeld'), 'Hijswerk Dorpsstraat');
    assert.equal(withoutContact('Dorpsstraat tel. 030 123 45 67'), 'Dorpsstraat');
    assert.equal(withoutContact('Dorpsstraat (06 12 34 56 78)'), 'Dorpsstraat');
    assert.equal(withoutContact('Dorpsstraat, +31 6 12345678'), 'Dorpsstraat');
    assert.equal(withoutContact('Dorpsstraat, k.voorbeeld@example.nl'), 'Dorpsstraat');
    assert.equal(withoutContact('Dorpsstraat, zie www.example.nl'), 'Dorpsstraat, zie');
    assert.equal(withoutContact('Contactpersoon Karel Voorbeeld'), '');
  });

  // 31 of the 33 titles in which the strict check for free text sees a contact detail are fine.
  it('leaves names and numbers that are no contact alone', () => {
    for (const t of ['Contactweg, Amsterdam', 'La Fontaineplein, Eindhoven', 'N15 · Havens 2400-2600', 'A27 · Gorinchem → Hank', 'Tellegenstraat 02, Groningen', 'Werk 01-02-2027 t/m 05-02-2027, Zwolle']) assert.equal(withoutContact(t), t);
  });
});

describe('safeDetour: the lines that name a way, without contact details', () => {
  it('keeps "via …" and drops the labels of the sign routes', () => {
    assert.equal(safeDetour('Verkeer wordt omgeleid via de Schoolstraat en de Molenweg.'), 'Verkeer wordt omgeleid via de Schoolstraat en de Molenweg.');
    assert.equal(safeDetour('Omleiding 1\nVerkeer wordt omgeleid via de Molenweg.'), 'Verkeer wordt omgeleid via de Molenweg.');
    // 2026-12-21 Utrecht and Eindhoven: labels of the routes on the map say nothing without the map.
    for (const label of ['Omleiding 1\nOmleiding 2', 'Alternatieve route', 'Omleiding 4\nOmleiding route fietssymbool 3']) {
      assert.equal(safeDetour(label), null, label);
    }
  });

  it('says a line once and leaves out "nn", the name of a road without one', () => {
    assert.equal(safeDetour('Omleiding via nn, Oosterhoutseweg\nOmleiding via nn, Oosterhoutseweg'), 'Omleiding via Oosterhoutseweg');
    assert.equal(safeDetour('Omleiding via Dorpsstraat, nn en nn'), 'Omleiding via Dorpsstraat');
    // /gemeente/breda/ and /plaats/maarn/, 25 December 2026.
    assert.equal(safeDetour('Omleiding via nn en Oosterhoutseweg'), 'Omleiding via Oosterhoutseweg');
    assert.equal(safeDetour('Omleiding via Maarnse Grindweg/nn, Amersfoortseweg'), 'Omleiding via Maarnse Grindweg, Amersfoortseweg');
    assert.equal(safeDetour('Omleiding via nn/Dorpsstraat'), 'Omleiding via Dorpsstraat');
    assert.equal(safeDetour('Omleiding via Midden-Brabantweg, nn en Bergweg'), 'Omleiding via Midden-Brabantweg en Bergweg');
    assert.equal(safeDetour('Omleiding via Kerkweg/nn/Molenweg en Dorpsstraat'), 'Omleiding via Kerkweg/Molenweg en Dorpsstraat');
    assert.equal(safeDetour('Omleiding via nn.'), null, 'no road at all');
    // The nameless piece stood between two parts of one road.
    assert.equal(safeDetour('Omleiding via A27/E311, Waterliniedok, nn, Waterliniedok, nn, Waterliniedok en A27/E311.'), 'Omleiding via A27/E311, Waterliniedok en A27/E311.');
    assert.equal(safeDetour('Omleiding via Beemd, Kloosterstraat en Kloosterstraat/nn'), 'Omleiding via Beemd, Kloosterstraat');
    assert.equal(safeDetour('Omleiding via Kerkweg, Kerkwegje en Dorpsstraat'), 'Omleiding via Kerkweg, Kerkwegje en Dorpsstraat');
  });

  // 24 Dec 2026: "Achterom bereikbaar via inrit tussen huisnummer 91 en 101" stood as the detour of
  // a street in Den Burg; four such lines, eight in September.
  it('drops a line about how to get in, which is no way round', () => {
    for (const l of ['Achterom bereikbaar via inrit tussen nummer 1 en 3', 'Toegang P0 en P1 via Noorderweg', 'bouw in en uitrit via busbaan', 'Via rijplaten', 'Hulpdiensten via de busbaan', 'In geval van nood via het fietspad']) assert.equal(safeDetour(l), null, l);
    assert.equal(safeDetour('Keren via eerstvolgende afrit'), 'Keren via eerstvolgende afrit');
    assert.equal(safeDetour('Verkeersregelaars leiden u om via de Kerkweg'), 'Verkeersregelaars leiden u om via de Kerkweg');
  });

  it('drops a line with a person in it', () => {
    for (const l of ['Verkeersregelaar Karel Voorbeeld leidt u om via de Kerkweg', 'Verkeer rijdt om via Kerkweg. Toezichthouder: K. Voorbeeld', 'Verkeer rijdt om via het erf van dhr. Voorbeeld', 'Via mevrouw de Voorbeeld, nr 14']) assert.equal(safeDetour(l), null, l);
  });

  it('drops lines with contact details, and a text too long to read at a glance', () => {
    assert.equal(safeDetour('Via de Molenweg, contactpersoon Jansen'), null);
    assert.equal(safeDetour('Omleiding via Schoolstraat, bij vragen 06-12345678'), null);
    assert.equal(safeDetour(`Omleiding via ${Array.from({ length: 12 }, (_, i) => `de ${i + 1}e Schoolstraat, `).join('')}de Molenweg`), null);
    assert.equal(safeDetour(undefined), null);
  });

  it('a sign or route without a letter or number says nothing', () => {
    // /weg/a10/ and /straat/arubapad-haarlem/, 25 December 2026.
    for (const empty of ['Volg borden: -', 'Volg borden: <', 'Volg borden: ntb', 'Volg borden:', '[Volg route -]', '[Volg route ""]', '[Volg route Tekst]', '[Volg route nvt]', '[Volg route ]'])
      assert.equal(safeDetour(`Omleiding via de Kerkweg. ${empty}`), 'Omleiding via de Kerkweg.', empty);
    assert.equal(safeDetour('Omleiding via de Kerkweg. Volg borden: -\nOmleiding via Eind. Volg borden: 2'), 'Omleiding via de Kerkweg. Omleiding via Eind. Volg borden: 2');
    for (const sign of ['Volg borden: K', 'Volg borden: fiets', '[Volg route U12]', '[Volg route A ]'])
      assert.equal(safeDetour(`Omleiding via de Kerkweg. ${sign}`), `Omleiding via de Kerkweg. ${sign}`);
  });
});

describe('safeName: what a melding is called, never the free text of its title', () => {
  const name = (title, extra = {}, d = {}) => safeName({ f: { properties: { title, ...extra } }, d });

  it('the geocoded street first, else the head of the title, else the road', () => {
    assert.equal(name('Bouwmaterialen, Kraan, Tav Els Voorbeeld', {}, { street: 'Naamsestraat', desc: 'Kraan in de Naamsestraat' }), 'Naamsestraat');
    assert.equal(name('Palestrinalaan, Zwolle'), 'Palestrinalaan');
    assert.equal(name('Dirk Bouts · Bouwactiviteiten, Eindhoven', { road: 'N2' }), 'N2', 'a second capital can be a person');
    assert.equal(name('Dirk Boutslaan · Bouwactiviteiten, Eindhoven', { road: 'N2' }), 'Dirk Boutslaan', 'a street with a first name in it is a street');
    assert.equal(name('A2 · Vinkeveen, Abcoude', { road: 'A2' }), 'A2');
  });

  // 24 Dec 2026, Groningen: "Palmslag: weg dicht" for works on the Sontweg. The geocoder gives the
  // road nearest the middle; without the text naming it that can be the street next door.
  it('not the geocoded street when the text does not name it', () => {
    assert.equal(name('Sontweg, Groningen', {}, { street: 'Palmslag' }), 'Sontweg');
    assert.equal(name('Weg dicht, Groningen', {}, { street: 'Palmslag', desc: 'Werk op de Palmslag en de Sontweg' }), 'Palmslag');
    // A first name before it does not make a street a person.
    assert.equal(name('Karel Voorbeeldlaan, Zwolle', {}, { street: 'Brink' }), 'Karel Voorbeeldlaan');
    assert.equal(name('Karel Voorbeeld, Zwolle', {}, { street: 'Brink' }), '');
    assert.equal(name('verhuizing familie voorbeeld, Zwolle', {}, { street: 'Brink' }), '');
    assert.equal(name('VOORBEELD VERHUIST', {}, { street: 'Brink' }), '');
  });

  // 2026-12-21, on the Belgian sister site: a title can be the applicant's free text.
  it('drops a title that can hold a person, a number or a sentence', () => {
    assert.equal(name('Tav Els Voorbeeld. Volgend op ons plaatsbezoek, hierbij de aanvraag'), '');
    assert.equal(name('Bel 06-12345678, Zwolle'), '');
    assert.equal(name(undefined), '');
  });
});

describe('safeQuote: the sentence of the wegbeheerder that says more than the data', () => {
  it('keeps hours, dates and the street or bridge the sentence is about', () => {
    for (const q of [
      'De straatafsluiting is van ma-vr 07.00 - 16.00 uur, daarna weer toegankelijk voor verkeer',
      'Gehele rijbaanafsluiting op werkdagen (ma t/m vr) tussen 07:00-16:00 uur',
      'Van 04-01-2027 tot 08-01-2027 is de Molenbrug dicht',
      'Gesloten verklaring Molenweg van ma t/m vr vanaf 16.00 uur tot 18.30 uur',
    ]) {
      assert.equal(safeQuote(q), q);
    }
    assert.equal(safeQuote(' Afsluiting parallelweg. '), 'Afsluiting parallelweg');
  });

  it('leaves out what names a person or says whom to call, as the pipeline did before it', () => {
    for (const q of [
      'Weg dicht, bel 06-12345678',
      'Weg dicht, dhr. Voorbeeld regelt de doorgang',
      'Afsluiting uitgevoerd door Voorbeeld',
      'Weg dicht, zie www.example.nl',
      'Weg dicht bij 1234 AB',
    ]) {
      assert.equal(safeQuote(q), null, q);
    }
    assert.equal(safeQuote(undefined), null);
    assert.equal(safeQuote('  '), null);
  });
});
