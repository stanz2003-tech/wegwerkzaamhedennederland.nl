import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildTitle,
  isGenericComment,
  mentionsPlace,
  oneLine,
  prefixRoad,
  sanitizeAddress,
  sentenceCase,
  stripHouseNumbers,
  tidySeparators,
  TITLE_MAX,
  truncate,
  TYPE_LABELS,
} from '../src/title.js';

test('fallback chain: a specific warning comment wins over everything', () => {
  const title = buildTitle({
    comment: 'Vervangen van de duiker',
    causeDesc: 'Asfalteringswerkzaamheden',
    roadName: 'Afsluitdijk',
    from: 'Den Oever',
    to: 'Zurich',
    street: 'Dorpsstraat',
    place: 'Breda',
    cat: 'werk',
    sub: 'resurfacingWork',
  });
  // the comment is the base text; it names no location, so the geocoded street
  // goes in front and the place after it (the item has no road number)
  assert.equal(title, 'Dorpsstraat · Vervangen van de duiker, Breda');
  assert.equal(buildTitle({ comment: 'Vervangen van de duiker', roadName: 'Afsluitdijk', place: 'Breda', cat: 'werk' }), 'Vervangen van de duiker, Breda');
  // boilerplate is the exception — see the dedicated test below
  assert.equal(buildTitle({ comment: 'Weg dicht in een richting', roadName: 'Afsluitdijk', cat: 'werk' }), 'Afsluitdijk');
});

test('fallback chain: VILD road name, then from → to, then from alone', () => {
  assert.equal(buildTitle({ road: 'A7', roadName: 'Afsluitdijk', from: 'Den Oever', to: 'Zurich', cat: 'werk' }), 'A7 · Afsluitdijk');
  assert.equal(buildTitle({ road: 'A7', from: 'Den Oever', to: 'Zurich', cat: 'werk' }), 'A7 · Den Oever → Zurich');
  assert.equal(buildTitle({ road: 'A7', from: 'Den Oever', cat: 'werk' }), 'A7 · Den Oever');
  // VILD text already names a location: never append the place to it
  assert.equal(buildTitle({ roadName: 'Afsluitdijk', place: 'Den Oever', cat: 'werk' }), 'Afsluitdijk');
});

test('fallback chain: "straat, woonplaats" when no VILD name is known', () => {
  assert.equal(buildTitle({ street: 'Asterdkraag', place: 'Breda', cat: 'werk', sub: 'resurfacingWork' }), 'Asterdkraag, Breda');
  // a street without a place still beats the cause description
  assert.equal(buildTitle({ street: 'Asterdkraag', causeDesc: 'Asfaltwerk', cat: 'werk' }), 'Asterdkraag');
  // a bare place is no title: fall through to the cause description, which then
  // gets the place appended
  assert.equal(buildTitle({ place: 'Breda', causeDesc: 'Asfaltwerk', cat: 'werk' }), 'Asfaltwerk, Breda');
});

// 2026-12-24: twelve local reports next to a motorway read "A12, Zevenaar" or "A16, Rotterdam",
// because the geocoder calls the nearest street "A12". Only Rijkswaterstaat closes a motorway
// (roads.js drops the number for that reason), so in a list of closures that title said the
// motorway itself was shut: "Is er morgen een weg dicht in Arnhem? Ja. A325 dicht".
test('a local report next to a motorway is named "bij de A12", not as the motorway', () => {
  const local = { place: 'Zevenaar', cat: 'afsluiting', sub: 'carriagewayClosures' };
  assert.equal(buildTitle({ ...local, street: 'A12' }), 'Weg bij de A12, Zevenaar');
  assert.equal(buildTitle({ ...local, street: 'A325', place: undefined }), 'Weg bij de A325');
  // The geocoder's longer names for the same road: Emmen's "Rijksweg A37 dicht" (2026-12-24).
  assert.equal(buildTitle({ ...local, street: 'Rijksweg A37', place: 'Erica' }), 'Weg bij de A37, Erica');
  for (const street of ['Rijksweg-A58', 'Autosnelweg A2', 'Rijksweg A73 Roermond', 'Provinciale weg N310', 'Provincialeweg N215']) {
    assert.match(buildTitle({ ...local, street }), /^Weg bij de [AN]\d+, Zevenaar$/, street);
  }
  for (const street of ['Parallelweg A9', 'Rijksweg', 'Rijksweg Noord']) assert.equal(buildTitle({ ...local, street }), `${street}, Zevenaar`);
  // "Rijksweg 58" in Tilburg, a local road shut for the whole of January 2027, 25 metres beside the A58.
  // The number alone does not say which road it is: Rijksweg 34 is the N34.
  assert.equal(buildTitle({ ...local, street: 'Rijksweg 58', place: 'Tilburg' }), 'Weg bij Rijksweg 58, Tilburg');
  assert.equal(buildTitle({ ...local, street: 'Rijksweg nr. 16' }), 'Weg bij Rijksweg 16, Zevenaar');
  for (const street of ['A 50', 'Rijksweg A 12', 'A 73 Rijksweg', 'Autosnelweg RW A-2']) assert.match(buildTitle({ ...local, street }), /^Weg bij de A(?:50|12|73|2), Zevenaar$/, street);
  // With a road number the measure IS on that road, and a street with a number keeps its name.
  assert.equal(buildTitle({ ...local, road: 'N325', street: 'N325', from: 'Arnhem' }), 'N325 · Arnhem');
  assert.equal(buildTitle({ ...local, street: 'Plein 1944', place: 'Nijmegen' }), 'Plein 1944, Nijmegen');
});

// Found by the review of 2026-12-24: the operator of the Haringvlietbrug is not Rijkswaterstaat, so
// its opening has no road number. It does lie on the A29, like an incident and a queue do.
test('an opening, an incident or a queue is on the road itself, not beside it', () => {
  assert.equal(buildTitle({ cat: 'brug', sub: 'bridgeSwingInOperation', street: 'A29', place: 'Hoeksche Waard' }), 'A29, Hoeksche Waard');
  assert.equal(buildTitle({ cat: 'incident', sub: 'accident', street: 'A4', place: 'Woensdrecht' }), 'A4, Woensdrecht');
  assert.equal(buildTitle({ cat: 'file', street: 'Rijksweg A15', place: 'Botlek Rotterdam' }), 'Rijksweg A15, Botlek Rotterdam');
});

test('fallback chain: causeDescription, then the type label (with place when known)', () => {
  assert.equal(buildTitle({ causeDesc: 'Asfalteringswerkzaamheden, , PCMN-Z', cat: 'werk' }), 'Asfalteringswerkzaamheden, PCMN-Z');
  assert.equal(buildTitle({ cat: 'werk', sub: 'resurfacingWork', place: 'Breda' }), 'Werkzaamheden aan het wegdek in Breda');
  assert.equal(buildTitle({ cat: 'werk', sub: 'resurfacingWork' }), 'Werkzaamheden aan het wegdek');
  // The code stands for cranes and building sites; next to nothing with it is above the road.
  assert.equal(buildTitle({ cat: 'werk', sub: 'overheadWorks', place: 'Breda' }), 'Bouw- of hijswerkzaamheden in Breda');
  // sub type label wins over the category label
  assert.equal(buildTitle({ cat: 'afsluiting', sub: 'roadClosed' }), 'Weg afgesloten');
  assert.equal(buildTitle({ cat: 'afsluiting' }), 'Afsluiting');
  // an unknown sub type falls back to the category label
  assert.equal(buildTitle({ cat: 'file', sub: 'somethingNdwInvented' }), 'File');
  // no category at all still yields a usable label
  assert.equal(buildTitle({ cat: 'nonsense' }), 'Verkeersmaatregel');
});

// --- Melvin free text: postcodes, house numbers, missing place -------------

test('postcodes are stripped from address-like Melvin titles (real feed strings)', () => {
  assert.equal(
    buildTitle({ comment: 'J.W. de Visserwei 1, 9001 ZE Grou', place: 'Grou', cat: 'werk', sub: 'installationWork' }),
    'J.W. de Visserwei, Grou',
  );
  assert.equal(buildTitle({ comment: 'Wissesdwinger 1, 8911 ER Leeuwarden', place: 'Leeuwarden', cat: 'werk' }), 'Wissesdwinger, Leeuwarden');
  assert.equal(buildTitle({ comment: 'Griene dyk 7, 9088 CD Wirdum', place: 'Wirdum', cat: 'werk' }), 'Griene dyk, Wirdum');
  // lowercase postcode letters are not postcodes, and a year plus a word is safe
  assert.equal(sanitizeAddress('Werk tot 2026 om de brug'), 'Werk tot 2026 om de brug');
  assert.equal(buildTitle({ comment: 'GlasvezelaansluIting: Utrechtsestraatweg 32, 3481LA HARMELEN', road: 'N198', cat: 'werk' }), 'N198 · GlasvezelaansluIting: Utrechtsestraatweg, HARMELEN');
});

test('house numbers only disappear where the text really is an address', () => {
  // address-shaped: the word before the number ends like a street name
  assert.equal(stripHouseNumbers('Lakenblekerstraat 56'), 'Lakenblekerstraat');
  assert.equal(stripHouseNumbers('Dorpsweg 3-5'), 'Dorpsweg');
  assert.equal(stripHouseNumbers('Kerkstraat 12a, Breda'), 'Kerkstraat, Breda');
  assert.equal(stripHouseNumbers('1 Dorpsstraat', true), 'Dorpsstraat');
  // not address-shaped: the number carries meaning and stays
  assert.equal(stripHouseNumbers('Snelheidsbeperking 50'), 'Snelheidsbeperking 50');
  assert.equal(stripHouseNumbers('Fase 2'), 'Fase 2');
  assert.equal(stripHouseNumbers('Breedtebeperking 2,80m'), 'Breedtebeperking 2,80m');
  assert.equal(buildTitle({ comment: 'Snelheidsbeperking 50', place: 'Breda', cat: 'overig' }), 'Snelheidsbeperking 50, Breda');
});

test('the place is appended to Melvin text that does not name a location', () => {
  assert.equal(buildTitle({ comment: 'Opslag bouwmateriaal', place: 'Grou', cat: 'werk' }), 'Opslag bouwmateriaal, Grou');
  assert.equal(buildTitle({ comment: 'Weg dicht in beide richtingen', place: 'Harlingen', cat: 'afsluiting' }), 'Weg dicht in beide richtingen, Harlingen');
  // Melvin lowercases its own labels; a title starts with a capital
  assert.equal(buildTitle({ comment: 'gestuurde boring', place: 'Vianen', cat: 'werk' }), 'Gestuurde boring, Vianen');
  // already names the place → not repeated
  assert.equal(buildTitle({ comment: 'Werk aan de rotonde in Harlingen', place: 'Harlingen', cat: 'werk' }), 'Werk aan de rotonde in Harlingen');
  // nothing is invented: without a place the text is left exactly as it is
  assert.equal(buildTitle({ comment: 'Opslag bouwmateriaal', cat: 'werk' }), 'Opslag bouwmateriaal');
  // 2026-12-25: a sentence read "De brug is dicht., Grou".
  assert.equal(buildTitle({ comment: 'De brug is dicht.', place: 'Grou', cat: 'werk' }), 'De brug is dicht, Grou');
  assert.equal(buildTitle({ comment: 'De brug is dicht.', cat: 'werk' }), 'De brug is dicht.');
  // a numbered road localises the item itself, so no place is appended
  assert.equal(buildTitle({ comment: 'Breedtebeperking < 2m', road: 'A4', place: 'Hoofddorp', cat: 'overig' }), 'A4 · Breedtebeperking < 2m');
});

test('Melvin boilerplate drops below the street: it says what, not where', () => {
  // "Weg dicht in beide richtingen" is the warning comment of 5,830 planning
  // situations in one feed — useless as a title when a street is known
  const generic = { comment: 'Weg dicht in beide richtingen', place: 'Harlingen', cat: 'afsluiting', sub: 'roadClosed' };
  assert.equal(buildTitle({ ...generic, street: 'Havenplein' }), 'Havenplein, Harlingen');
  // a VILD road name beats it too
  assert.equal(buildTitle({ ...generic, road: 'A7', roadName: 'Afsluitdijk' }), 'A7 · Afsluitdijk');
  // without anything better it is still the best text we have
  assert.equal(buildTitle(generic), 'Weg dicht in beide richtingen, Harlingen');
  // specific comments keep their words, with the street in front
  assert.equal(buildTitle({ comment: 'Opslag bouwmateriaal', street: 'Havenplein', place: 'Grou', cat: 'werk' }), 'Havenplein · Opslag bouwmateriaal, Grou');

  for (const text of [
    'Weg dicht in beide richtingen',
    'Weg dicht in een richting',
    'Snelheidsbeperking',
    'Geen gevolgen voor verkeer',
    'Beperking voor langzaam verkeer',
    'Verminderd aantal rijstroken beschikbaar',
    'SNELHEIDSBEPERKING.',
    '  weg   dicht in een richting ',
  ]) {
    assert.equal(isGenericComment(text), true, text);
  }
  for (const text of ['Opslag bouwmateriaal', 'Weg dicht in beide richtingen tussen A en B', 'Parkeerverboden']) {
    assert.equal(isGenericComment(text), false, text);
  }
});

// 2026-12-21: 147 of 964 meldingen in seven big gemeenten had a known street but a title that only
// said what: "Bouwactiviteiten, Eindhoven", "Wegversmalling, Eindhoven", "Zie tekening, Groningen".
// A list of five "Bouwactiviteiten, Eindhoven" rows answers nobody's "where?".
test('a comment that does not say where gets the geocoded street in front', () => {
  const at = (comment, street, place = 'Eindhoven') => buildTitle({ comment, street, place, cat: 'werk' });
  assert.equal(at('Bouwactiviteiten', 'Dirk Boutslaan'), 'Dirk Boutslaan · Bouwactiviteiten, Eindhoven');
  assert.equal(at('Wegversmalling', 'Dommelstraat'), 'Dommelstraat · Wegversmalling, Eindhoven');
  assert.equal(at('gestuurde boring', 'Lijnbaan', 'Vianen'), 'Lijnbaan · Gestuurde boring, Vianen');
  // a comment that already names a street keeps it: the comment is often more precise than the geocoded point
  assert.equal(at('Voetpadafsluiting Bisschop Bekkerslaan', 'Bisschop Bekkerslaan'), 'Voetpadafsluiting Bisschop Bekkerslaan, Eindhoven');
  assert.equal(at('Daalwijkdreef', 'Burgemeester Stramanweg', 'Amsterdam'), 'Daalwijkdreef, Amsterdam');
  assert.equal(at('Deel hofje De Vest afgezet', 'De Vest'), 'Deel hofje De Vest afgezet, Eindhoven');
  assert.equal(at('Parkeerterrein "Stationsweg" definitief opgeheven.', 'Stationsweg'), 'Parkeerterrein "Stationsweg" definitief opgeheven, Eindhoven');
  // a geocoded "street" that is no street name is not put in front
  assert.equal(at('Onderhoud fietspaden', 'Fietspad'), 'Onderhoud fietspaden, Eindhoven');
  assert.equal(at('Wegversmalling', 'Waalre 33'), 'Wegversmalling, Eindhoven');
  // a comment that says nothing at all gives way to the street, like the drop-down boilerplate
  assert.equal(at('Zie tekening', 'Beijumerweg', 'Groningen'), 'Beijumerweg, Groningen');
  assert.equal(at('Hinder', 'Palestrinalaan', 'Zwolle'), 'Palestrinalaan, Zwolle');
  assert.equal(at('Overige', 'Vleutenseweg', 'Utrecht'), 'Vleutenseweg, Utrecht');
  // a road number in the comment names the place as well
  assert.equal(at('A4 · Breedtebeperking < 2m', 'Binckhorstlaan', "'s-Gravenhage"), "A4 · Breedtebeperking < 2m, 's-Gravenhage");
  // review 2026-12-21: a lowercase kind of road is no street name, "A3-formaat" is no road number
  assert.equal(at('Onderhoud fietsbrug', 'Kerkstraat', 'Raalte'), 'Kerkstraat · Onderhoud fietsbrug, Raalte');
  assert.equal(at('Tekening op A3-formaat', 'Kerkstraat', 'Raalte'), 'Kerkstraat · Tekening op A3-formaat, Raalte');
  // a numbered road keeps its own prefix
  assert.equal(buildTitle({ comment: 'Bouwactiviteiten', road: 'N348', street: 'Dorpsstraat', place: 'Raalte', cat: 'werk' }), 'N348 · Bouwactiviteiten');
  // the place is dropped before the text is cut
  const long = at('Werkzaamheden aan de kabels en leidingen in de berm en het trottoir aan beide zijden van de rijbaan', 'Hugo van der Goeslaan');
  assert.ok(long.startsWith('Hugo van der Goeslaan · Werkzaamheden'), long);
  assert.ok(long.length <= TITLE_MAX, long);
});

test('mentionsPlace matches whole words, diacritics folded', () => {
  assert.equal(mentionsPlace('J.W. de Visserwei, Grou', 'Grou'), true);
  assert.equal(mentionsPlace('Werk in Sint-Michielsgestel', 'sint-michielsgestel'), true);
  assert.equal(mentionsPlace('Werk in Curacao', 'Curaçao'), true);
  assert.equal(mentionsPlace('Groundwork aan de weg', 'Grou'), false);
  assert.equal(mentionsPlace('Bredase weg', 'Breda'), false);
});

test('the separator is always exactly " · ", whatever noise the text starts with', () => {
  assert.equal(prefixRoad('Werk aan het viaduct', 'A2'), 'A2 · Werk aan het viaduct');
  // a leading non-breaking space, middot or dash never collapses the separator
  assert.equal(prefixRoad(' Breedtebeperking < 2m', 'A4'), 'A4 · Breedtebeperking < 2m');
  assert.equal(prefixRoad('·Breedtebeperking', 'A4'), 'A4 · Breedtebeperking');
  assert.equal(prefixRoad('- Rijstrook dicht', 'A4'), 'A4 · Rijstrook dicht');
  assert.equal(buildTitle({ comment: ' Breedtebeperking < 2m', road: 'A4', cat: 'overig' }), 'A4 · Breedtebeperking < 2m');
  for (const title of ['A4 · Breedtebeperking', prefixRoad('x', 'A4')]) assert.ok(!/·(?! )/.test(title), title);
});

test('road prefix is added once and never duplicated', () => {
  assert.equal(buildTitle({ comment: 'A2 werk aan het viaduct', road: 'A2', cat: 'werk' }), 'A2 werk aan het viaduct');
  assert.equal(prefixRoad('a2: werk', 'A2'), 'a2: werk');
  assert.equal(prefixRoad('A2-Vught', 'A2'), 'A2-Vught');
  assert.equal(prefixRoad('A20 werk', 'A2'), 'A2 · A20 werk'); // A20 is a different road
  assert.equal(prefixRoad('werk', undefined), 'werk');
  assert.equal(prefixRoad('s100 werk', 's100'), 's100 werk');
});

test('HTML is stripped and newlines collapse into one line', () => {
  assert.equal(buildTitle({ comment: '<p>Rijstrook dicht</p><br/>tot maandag', cat: 'werk' }), 'Rijstrook dicht tot maandag');
  assert.equal(oneLine('  a\n\nb\tc  '), 'a b c');
  assert.equal(tidySeparators('Asfalt, , PCMN-Z ,'), 'Asfalt, PCMN-Z');
  // "vrachtverkeer >7, 5 ton" in Baarn, "1, 5 a 3, 5 uur" in Aalsmeer.
  assert.equal(tidySeparators('Gesloten voor >7,5 ton,brug dicht,2 dagen'), 'Gesloten voor >7,5 ton, brug dicht, 2 dagen');
});

test('sentenceCase capitalises Melvin text but leaves road codes alone', () => {
  assert.equal(sentenceCase('gestuurde boring'), 'Gestuurde boring');
  assert.equal(sentenceCase('Gestuurde boring'), 'Gestuurde boring');
  assert.equal(sentenceCase('s100 dicht'), 's100 dicht');
  assert.equal(sentenceCase('a2 dicht'), 'a2 dicht');
});

test('titles are capped at 120 characters on a word boundary', () => {
  const long = 'Werkzaamheden aan de rijbaan tussen knooppunt Hoevelaken en knooppunt Rijnsweerd inclusief het vervangen van de geluidsschermen langs de weg';
  const title = buildTitle({ comment: long, road: 'A28', cat: 'werk' });
  assert.equal(title.length <= TITLE_MAX, true, `length ${title.length}`);
  assert.ok(title.startsWith('A28 · Werkzaamheden aan de rijbaan'));
  assert.ok(title.endsWith('…'));
  assert.ok(!title.includes(' …'));

  // the appended place is a bonus: it is dropped rather than cut in half
  const almost = 'Werkzaamheden aan de rijbaan tussen de eerste rotonde en de tweede rotonde inclusief het vervangen van het riool eronder';
  const withPlace = buildTitle({ comment: almost, place: 'Sint-Michielsgestel', cat: 'werk' });
  assert.equal(withPlace.length <= TITLE_MAX, true, `length ${withPlace.length}`);
  assert.ok(!withPlace.includes('Sint-Michielsgestel'));
});

test('a sentence loses its full stop before the place, an abbreviation keeps it', () => {
  const titleOf = (/** @type {string} */ comment) => buildTitle({ comment, place: 'Voorbeeldstad', cat: 'werk' });
  assert.equal(titleOf('Nieuwe riolering in de wijk.'), 'Nieuwe riolering in de wijk, Voorbeeldstad');
  assert.equal(titleOf('Werk in fase 2.1.'), 'Werk in fase 2.1, Voorbeeldstad');
  // 2026-12-25: "e.o." read "e.o, Voorbeeldstad".
  assert.equal(titleOf('Nieuwe riolering Dorpskern e.o.'), 'Nieuwe riolering Dorpskern e.o., Voorbeeldstad');
  assert.equal(titleOf('Bouwplaats Voorbeeld B.V.'), 'Bouwplaats Voorbeeld B.V., Voorbeeldstad');
  assert.equal(titleOf('Plaatsen van containers, keten enz.'), 'Plaatsen van containers, keten enz., Voorbeeldstad');
});

test('truncate keeps short text, cuts long text at a space and trims separators', () => {
  assert.equal(truncate('kort', 10), 'kort');
  assert.equal(truncate('1234567890', 10), '1234567890');
  assert.equal(truncate('aaa bbb ccc ddd', 10), 'aaa bbb…');
  // no usable space in the last 40%: hard cut
  assert.equal(truncate('aaaaaaaaaaaaaaaaaaaa', 10), 'aaaaaaaaa…');
  assert.equal(truncate('aaa bbb, ccc', 9), 'aaa bbb…');
});

test('every documented category has a Dutch label', () => {
  for (const cat of ['werk', 'afsluiting', 'file', 'incident', 'brug', 'evenement', 'overig']) {
    assert.equal(typeof TYPE_LABELS[cat], 'string', `missing label for ${cat}`);
  }
});
