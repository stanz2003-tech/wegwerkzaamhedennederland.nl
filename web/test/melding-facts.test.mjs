/**
 * "Wat er speelt" (scripts/lib/melding-facts.mjs): the facts of the closures that matter most, as
 * text in the HTML of a place or road page. Since the December 2026 core update Google answers
 * "wegwerkzaamheden <plaats>" from an AI overview, the gemeente's own site and Melvin; on 21 Dec
 * 2026 our Zwolle page told it only "Palestrinalaan · weg dicht tot do 24 dec", while our data also
 * held what (herstraten), since when, the expected delay and the detour route.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { factsTitle, meldingFactsHtml, meldingSummary, safeSummary, selectFactItems, summaryHtml, FACTS_MAX } from '../scripts/lib/melding-facts.mjs';
import { loadSnapshotModules } from '../scripts/lib/snapshot.mjs';

const mods = await loadSnapshotModules();
const NOW = Date.parse('2026-12-21T12:00:00Z'); // maandag 21 december 2026, 13:00 in Amsterdam
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

let seq = 0;
function item(props = {}, detail = {}) {
  seq += 1;
  // The place of a melding is the place its title ends in, as the pipeline writes it.
  const place = (props.title ?? '').includes(', ') ? props.title.split(', ').at(-1) : 'Zwolle';
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [6.088, 52.53] },
      properties: {
        id: `T${seq}`,
        cat: 'afsluiting',
        sub: 'carriagewayClosures',
        title: 'Palestrinalaan, Zwolle',
        gemeente: place,
        woonplaats: place,
        start: '2026-12-10T06:00:00Z',
        end: '2026-12-24T15:00:00Z',
        closed: true,
        imp: 'dicht',
        src: 'Gemeente Zwolle',
        ...props,
      },
    },
    d: { id: `T${seq}`, src: 'Gemeente Zwolle', ...detail },
  };
}

// The Palestrinalaan melding as it was in gemeenten/zwolle.json on 21 Dec 2026.
const palestrinalaan = () =>
  item({}, {
    desc: 'Herstratingswerkzaamheden.\nDe werkzaamheden worden gefaseerd uitgevoerd.\nEr is een inschatting gedaan van benodigde werktijd.',
    detour: 'Omleiding 1',
    gevolg: 'Weg dicht in beide richtingen',
    street: 'Palestrinalaan',
    delay: 'betweenTenMinutesAndThirtyMinutes',
    works: 'maintenanceWork',
    detourGeom: [[6.08421, 52.53007], [6.08452, 52.5275], [6.0863, 52.52706], [6.08924, 52.53033]],
  });

describe('safeSummary: one short sentence of the publisher\'s own words, never a name or a number', () => {
  it('keeps the first sentence when it says what the work is', () => {
    assert.equal(safeSummary('Herstratingswerkzaamheden.\nDe werkzaamheden worden gefaseerd uitgevoerd.'), 'Herstratingswerkzaamheden');
    assert.equal(safeSummary('Renovatie 147 woningen | Start project ca. week 20 2026'), 'Renovatie 147 woningen');
    assert.equal(safeSummary('vervangen van de riolering'), 'Vervangen van de riolering');
    // 2026-12-25: a route label says nothing about the work, although "omleiding" ends in "leiding".
    for (const label of ['Omleiding A & B', 'Fietsomleiding', 'Omleiding route 4']) assert.equal(safeSummary(label), null, label);
    assert.equal(safeSummary('Aansluiting op de waterleiding'), 'Aansluiting op de waterleiding');
  });

  // 2026-12-25: with the contact line above it gone, these became the first line, so "Wat: Beperking
  // fietspad" stood under "Weg dicht" as if only the cycle path were shut.
  it('drops the name of a measure, a firm that introduces itself and what only an attachment says', () => {
    for (const label of ['Beperking fietspad', 'Bypass bouwroute', 'Route over de brug', 'Omleiding fietspad']) assert.equal(safeSummary(label), null, label);
    for (const firm of ['Aannemer in grond, weg en waterbouw', 'Specialist in grond, weg en waterbouw']) assert.equal(safeSummary(firm), null, firm);
    assert.equal(safeSummary('Werkzaamheden volgens de tekening in de bijlage'), null);
    assert.equal(safeSummary('Onderhoud aan de weg'), 'Onderhoud aan de weg');
  });

  it('drops contact lines, names, phone numbers, e-mail and links (privacy, 2026-12-04 street pages)', () => {
    assert.equal(safeSummary('Onderhoud door jansen, 010-1234567'), null);
    assert.equal(safeSummary('Bel 06-12345678 bij vragen over de werkzaamheden'), null);
    assert.equal(safeSummary('Vragen over de werkzaamheden? Neem contact op met de uitvoerder.'), null);
    assert.equal(safeSummary('Onderhoud, info via www.example.nl'), null);
    assert.equal(safeSummary('Onderhoud aan de weg, mail info@example.nl'), null);
    // Review 2026-12-21: what a word list of contact words missed.
    assert.equal(safeSummary('Herstraten, uitgevoerd door Jan de Vries'), null, 'a name');
    assert.equal(safeSummary('Werkzaamheden worden uitgevoerd door Circet. TVM door Zwambag.'), null, 'a name we cannot tell from a person');
    assert.equal(safeSummary('Wegwerkzaamheden, contactpersoon j. jansen'), null);
    assert.equal(safeSummary('Onderhoud, telefoonnummer staat op de brief'), null);
    assert.equal(safeSummary('Werkzaamheden 06.12.34.56.78'), null);
    assert.equal(safeSummary('Werkzaamheden (010) 123 45 67'), null);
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

describe('selectFactItems: the closures that matter for a car, worst first', () => {
  it('closures before one-way closures before hinder; no events without hinder, no other traffic', () => {
    const hinder = item({ title: 'Wegversmalling, Zwolle', imp: 'hinder', closed: false, sub: 'narrowLanes' });
    const oneWay = item({ title: 'Gouverneurlaan, Zwolle', imp: 'rijbaan' });
    const dicht = palestrinalaan();
    const geen = item({ title: 'Melkmarkt, Zwolle', cat: 'evenement', imp: 'geen', closed: false });
    const fiets = item({ title: 'Fietspad, Zwolle', veh: ['bicycle'] });
    const picked = selectFactItems([hinder, geen, oneWay, fiets, dicht], { mods, now: NOW });
    assert.deepEqual(picked.map((x) => x.f.properties.title), ['Palestrinalaan, Zwolle', 'Gouverneurlaan, Zwolle', 'Wegversmalling, Zwolle']);
  });

  it('nothing that starts more than a week ahead or has ended, at most FACTS_MAX', () => {
    const later = item({ title: 'Later, Zwolle', start: '2026-12-24T07:00:00Z', end: '2027-01-08T16:00:00Z' });
    const farAhead = item({ title: 'Ver weg, Zwolle', start: '2027-01-11T07:00:00Z', end: '2027-01-20T16:00:00Z' });
    const ended = item({ title: 'Voorbij, Zwolle', start: '2026-12-01T07:00:00Z', end: '2026-12-18T16:00:00Z' });
    const now = Array.from({ length: 6 }, (_, i) => item({ title: `Straat ${i}, Zwolle` }));
    const picked = selectFactItems([later, farAhead, ended, ...now], { mods, now: NOW });
    assert.equal(picked.length, FACTS_MAX);
    assert.ok(picked.every((x) => !/Ver weg|Voorbij/.test(x.f.properties.title)));
    const few = selectFactItems([later, farAhead, ended, now[0]], { mods, now: NOW });
    assert.deepEqual(few.map((x) => x.f.properties.title).sort(), ['Later, Zwolle', 'Straat 0, Zwolle']);
  });

  // 2026-12-21 Utrecht: five closures running since 2021-2025 filled the block; what changed this
  // week did not show. Within a verdict the freshest start comes first.
  it('within a verdict: the closure that started or starts nearest to now first', () => {
    const old = item({ title: 'Oud, Utrecht', start: '2021-02-09T07:00:00Z', end: '2030-05-01T00:00:00Z' });
    const fresh = item({ title: 'Vers, Utrecht', start: '2026-12-18T07:00:00Z' });
    const soon = item({ title: 'Morgen, Utrecht', start: '2026-12-22T07:00:00Z' });
    assert.deepEqual(selectFactItems([old, fresh, soon], { mods, now: NOW }).map((x) => x.f.properties.title), ['Morgen, Utrecht', 'Vers, Utrecht', 'Oud, Utrecht']);
  });

  it('a melding without a start comes after the ones with one', () => {
    const noStart = item({ title: 'Zonder start, Zwolle', start: undefined });
    const fresh = item({ title: 'Vers, Zwolle', start: '2026-12-18T07:00:00Z' });
    assert.deepEqual(selectFactItems([noStart, fresh], { mods, now: NOW }).map((x) => x.f.properties.title), ['Vers, Zwolle', 'Zonder start, Zwolle']);
  });

  it('no files or incidents: they are gone within the hour', () => {
    const file = item({ title: 'A28 Zwolle', cat: 'file', imp: 'hinder', closed: false, sub: 'queueingTraffic' });
    assert.deepEqual(selectFactItems([file], { mods, now: NOW }), []);
  });
});

describe('meldingFactsHtml: what, when, delay, detour and who, as text', () => {
  it('the Palestrinalaan: herstraten, since 10 Dec, 10 to 30 minutes, detour in Google Maps, Gemeente Zwolle', () => {
    const html = meldingFactsHtml([palestrinalaan()], { mods, now: NOW, title: 'Wat er speelt in de gemeente Zwolle', asOf: 'ma 21 dec 13:12' });
    const t = text(html);
    assert.match(t, /^Wat er speelt in de gemeente Zwolle/);
    assert.match(t, /stand van ma 21 dec 13:12/);
    assert.match(t, /Palestrinalaan, Zwolle Weg dicht · beide richtingen/);
    assert.match(t, /Wat Herstratingswerkzaamheden/);
    assert.match(t, /Wanneer sinds do 10 dec 07:00, tot do 24 dec 16:00/);
    assert.match(t, /Vertraging 10 tot 30 minuten verwacht/);
    assert.match(t, /Omleiding De wegbeheerder heeft een omleidingsroute uitgezet\. Omleiding in Google Maps/);
    assert.match(t, /Gemeld door Gemeente Zwolle/);
    assert.match(html, /<h2[^>]*>Wat er speelt in de gemeente Zwolle<\/h2>/);
    assert.match(html, /<h3 class="melding-facts__name">Palestrinalaan, Zwolle<\/h3>/);
    assert.match(html, /href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;origin=52\.53007,6\.08421&amp;destination=52\.53033,6\.08924/);
    assert.match(html, /rel="nofollow noopener noreferrer" target="_blank"/);
    assert.doesNotMatch(t, /Omleiding 1/, 'a bare "Omleiding 1" label says nothing');
  });

  it('without a description the kind of work; without delay, detour or source those lines are left out', () => {
    const html = meldingFactsHtml([item({ title: 'Kerkstraat, Hattem', src: undefined }, { src: undefined, works: 'resurfacingWork' })], { mods, now: NOW, title: 'Wat er speelt in Hattem', asOf: 'x' });
    const t = text(html);
    assert.match(t, /Wat Werk aan het wegdek/);
    assert.doesNotMatch(t, /Vertraging|Omleiding|Gemeld door/);
  });

  it('a closure still to come says "vanaf", and one without an end says so', () => {
    const upcoming = item({ title: 'Stationsweg, Zwolle', start: '2026-12-23T07:00:00Z', end: undefined });
    const t = text(meldingFactsHtml([upcoming], { mods, now: NOW, title: 'x', asOf: 'x' }));
    assert.match(t, /Wanneer vanaf wo 23 dec 08:00, einde niet opgegeven/);
  });

  // 2026-12-21 Zwolle, Utrecht: "Omleiding 1\nOmleiding 2\nOmleiding 3" are the labels of the routes on the map.
  it('route labels are no detour text: then the sentence about the route on the map', () => {
    const labels = item({ title: 'Loobrug, Vleuten' }, { detour: 'Omleiding 1\nOmleiding 2\nOmleiding 3', detourGeom: [[5.0, 52.1], [5.01, 52.11]] });
    const t = text(meldingFactsHtml([labels], { mods, now: NOW, title: 'x', asOf: 'x' }));
    assert.match(t, /Omleiding De wegbeheerder heeft een omleidingsroute uitgezet. Omleiding in Google Maps/);
    assert.doesNotMatch(t, /Omleiding \d/);
    // 2026-12-21 Eindhoven: "Alternatieve route", "Omleiding route fietssymbool 3" say no more than the map.
    for (const detour of ['Alternatieve route', 'Omleiding 4\nOmleiding route fietssymbool 3']) {
      const t2 = text(meldingFactsHtml([item({ title: 'Ring, Eindhoven' }, { detour })], { mods, now: NOW, title: 'x', asOf: 'x' }));
      assert.doesNotMatch(t2, /Omleiding/, detour);
    }
    const contact = item({ title: 'Dorpsstraat, Heino' }, { detour: 'Via de Molenweg, contactpersoon Jansen' });
    assert.doesNotMatch(text(meldingFactsHtml([contact], { mods, now: NOW, title: 'x', asOf: 'x' })), /Jansen|Omleiding/);
    const mixed = item({ title: 'Dorpsstraat, Heino' }, { detour: 'Omleiding 1\nVerkeer wordt omgeleid via de Molenweg.' });
    assert.match(text(meldingFactsHtml([mixed], { mods, now: NOW, title: 'x', asOf: 'x' })), /Omleiding Verkeer wordt omgeleid via de Molenweg. Gemeld/);
  });

  it('a delay the verdict already names is not said twice; a negligible one reads "nauwelijks"', () => {
    const slow = item({ title: 'Almelosestraat, Raalte', imp: 'hinder', closed: false, sub: 'roadworks' }, { delay: 'upToTenMinutes', works: 'other' });
    const v = mods.forecast.itemVerdict(slow, 'auto', NOW);
    const t = text(meldingFactsHtml([slow], { mods, now: NOW, title: 'x', asOf: 'x' }));
    if (/vertraging/.test(v.detail ?? '')) assert.doesNotMatch(t, /Vertraging tot 10 minuten/);
    else assert.match(t, /Vertraging tot 10 minuten verwacht/);
    const none = item({ title: 'Oostzeelaan, Zwolle' }, { delay: 'negligible' });
    assert.match(text(meldingFactsHtml([none], { mods, now: NOW, title: 'x', asOf: 'x' })), /Vertraging nauwelijks/);
  });

  // 2026-12-21 Raalte: one project "In/uitrit bouwverkeer" on five streets filled the block five times.
  it('one project on several streets is one entry that names the streets', () => {
    const same = (title) => item({ title, start: '2026-09-16T05:00:00Z', end: '2027-04-30T14:00:00Z', src: 'Gemeente Raalte' }, { desc: 'In/uitrit bouwverkeer', src: 'Gemeente Raalte' });
    const items = ['Almelosestraat, Raalte', 'Voltstraat, Raalte', 'Hertzstraat, Raalte', 'Heesweg, Mariënheem', 'Boetelerveldweg, Mariënheem'].map(same);
    const other = item({ title: 'Kerkstraat, Raalte' });
    const html = meldingFactsHtml([...items, other], { mods, now: NOW, title: 'x', asOf: 'x' });
    assert.equal((html.match(/melding-facts__item /g) ?? []).length, 2);
    assert.match(text(html), /Almelosestraat, Voltstraat, Hertzstraat, Heesweg en nog 1 straat/);
    assert.match(text(html), /Kerkstraat, Raalte/);
  });

  it('a detour told in words is shown when it holds no contact details', () => {
    const viaText = item({ title: 'Dorpsstraat, Heino' }, { detour: 'Verkeer wordt omgeleid via de Schoolstraat en de Molenweg.' });
    assert.match(text(meldingFactsHtml([viaText], { mods, now: NOW, title: 'x', asOf: 'x' })), /Omleiding Verkeer wordt omgeleid via de Schoolstraat en de Molenweg\./);
    const phone = item({ title: 'Dorpsstraat, Heino' }, { detour: 'Omleiding via Schoolstraat, bij vragen 06-12345678' });
    assert.doesNotMatch(text(meldingFactsHtml([phone], { mods, now: NOW, title: 'x', asOf: 'x' })), /06-12345678|Omleiding/);
  });

  it('never the publisher\'s contact lines in the HTML, and the title is escaped', () => {
    for (const desc of ['Onderhoud, Jan Jansen', 'Onderhoud, 010-1234567', 'Onderhoud, jan@example.nl']) {
      const html = meldingFactsHtml([item({ title: '<b>Markt</b>, Zwolle' }, { desc })], { mods, now: NOW, title: 'x', asOf: 'x' });
      assert.doesNotMatch(html, /Jansen|1234567|example/, desc);
      assert.match(html, /&lt;b&gt;Markt&lt;\/b&gt;, Zwolle/);
    }
  });

  // 2026-12-25: the page of the A7 said "Doorrijden mogelijk" where Rijkswaterstaat files a closure, and not why.
  it('says why a road that was filed as closed is not shown as closed', () => {
    const block = (chk) => text(meldingFactsHtml([item({ title: 'A7 Den Oever, Den Oever', imp: 'hinder', closed: false }, { chk })], { mods, now: NOW, title: 'x', asOf: 'x' }));
    assert.match(block([{ c: 'langs-werk' }]), /Waarom niet dicht\? Rijkswaterstaat zet deze rijbaan in de gegevens op afgesloten, maar meldt geen omleiding/);
    assert.match(block([{ c: 'correctie', q: 'De brug is niet dicht.' }]), /Door Wegwerk gecorrigeerd De brug is niet dicht\./);
    assert.doesNotMatch(block([{ c: 'gevolg-geen', q: 'Geen gevolgen voor verkeer' }]), /spreekt zichzelf tegen/, 'the stricter verdict needs no excuse here');
  });

  // 2026-12-21, on the Belgian sister site: a melding's title can be the applicant's free text
  // (in this form: "Wegeniswerken, werken van <aannemer> - <naam> is hiervan op de hoogte",
  // "Tav <naam>. Volgend op ons plaatsbezoek …"; the names below are made up). The block names a melding by its street, else by
  // the head of its title when that holds no name or number, else by its road or place.
  it('names a melding by its street, never by the free text of its title', () => {
    const named = (it) => text(meldingFactsHtml([it], { mods, now: NOW, title: 'x', asOf: 'x' }).match(/<h3 class="melding-facts__name">(.*?)<\/h3>/)?.[1] ?? '');
    const freeText = item({ title: 'Wegeniswerken, werken van Bouwbedrijf - Jan Peeters is hiervan op de hoogte' , woonplaats: 'Zwolle', gemeente: 'Zwolle' });
    assert.doesNotMatch(named(freeText), /Peeters|Bouwbedrijf/);
    assert.match(named(freeText), /^Wegeniswerken, Zwolle$/);
    const person = item({ title: 'Tav Els Claes. Volgend op ons plaatsbezoek, hierbij de aanvraag', woonplaats: 'Zwolle', gemeente: 'Zwolle' });
    assert.doesNotMatch(named(person), /Els|Claes|plaatsbezoek/);
    assert.match(named(person), /^Zwolle$/);
    const onRoad = item({ title: 'PPS Kunstwerken - Brug A10 - Kleistraat Aalst', road: 'E40', woonplaats: 'Aalst', gemeente: 'Aalst' });
    assert.match(named(onRoad), /^E40, Aalst$/);
    const street = item({ title: 'Bouwmaterialen, Kraan, Tav Els Claes', woonplaats: 'Zwolle', gemeente: 'Zwolle' }, { street: 'Naamsestraat' });
    assert.match(named(street), /^Naamsestraat, Zwolle$/);
    assert.doesNotMatch(named(street), /Els|Claes/);
  });

  it('two closures without a description are not taken for one project', () => {
    const a = item({ title: 'Kerkstraat, Raalte' }, { src: 'Gemeente Raalte' });
    const b = item({ title: 'Molenweg, Raalte' }, { src: 'Gemeente Raalte' });
    assert.equal((meldingFactsHtml([a, b], { mods, now: NOW, title: 'x', asOf: 'x' }).match(/melding-facts__item /g) ?? []).length, 2);
  });

  it('a broken detour line on the map does not stop the build', () => {
    const broken = item({ title: 'Kerkstraat, Raalte' }, { detourGeom: [null, [6.1, 52.4]] });
    assert.doesNotMatch(text(meldingFactsHtml([broken], { mods, now: NOW, title: 'x', asOf: 'x' })), /Google Maps/);
  });

  it('nothing to tell: no block at all', () => {
    assert.equal(meldingFactsHtml([], { mods, now: NOW, title: 'x', asOf: 'x' }), '');
    const geen = item({ cat: 'evenement', imp: 'geen', closed: false });
    assert.equal(meldingFactsHtml([geen], { mods, now: NOW, title: 'x', asOf: 'x' }), '');
  });
});

describe('factsTitle', () => {
  it('names the place or road the way the page does', () => {
    assert.equal(factsTitle({ kind: 'gemeente', name: 'Zwolle' }), 'Wat er speelt in de gemeente Zwolle');
    assert.equal(factsTitle({ kind: 'woonplaats', name: 'Hattem' }), 'Wat er speelt in Hattem');
    assert.equal(factsTitle({ kind: 'road', name: 'A28' }), 'Wat er speelt op de A28');
  });
});

// 2026-12-21: "Op deze pagina zie je alle wegwerkzaamheden, afsluitingen, omleidingen en evenementen
// …" stood on 340 gemeente, 1,601 plaats and 438 road pages with only the name changed. The intro
// now says what the data of this page says.
describe('meldingSummary and summaryHtml: the numbers of this page instead of the same sentence everywhere', () => {
  const zwolle = () => [
    palestrinalaan(),
    item({ title: 'Wiecherlinckstraat, Zwolle', start: '2023-01-09T06:00:00Z', end: '2027-12-15T16:00:00Z' }),
    item({ title: 'Gouverneurlaan, Zwolle', imp: 'rijbaan', start: '2026-12-18T07:00:00Z', end: '2027-01-15T16:00:00Z' }),
    item({ title: 'Wegversmalling, Zwolle', imp: 'hinder', closed: false, sub: 'narrowLanes', start: '2026-12-23T07:00:00Z', end: '2026-12-23T15:00:00Z' }),
    item({ title: 'Melkmarkt, Zwolle', cat: 'evenement', imp: 'geen', closed: false, start: '2026-12-24T05:00:00Z', end: '2026-12-24T13:00:00Z' }),
  ];

  it('counts closures by verdict, what started and starts within a week, what ends, and the longest', () => {
    const s = meldingSummary(zwolle(), { mods, now: NOW });
    assert.deepEqual({ dicht: s.dicht, rijbaan: s.rijbaan, hinder: s.hinder }, { dicht: 2, rijbaan: 1, hinder: 1 });
    assert.equal(s.started, 1, 'Gouverneurlaan, since Friday');
    assert.equal(s.starting, 1, 'the narrowing on Wednesday; the market changes nothing for a car');
    assert.equal(s.ending, 2, 'Palestrinalaan on the 24th and the narrowing on the 23rd');
    assert.equal(s.longest.name, 'Wiecherlinckstraat');
  });

  it('says it in two or three sentences with the moment of the data', () => {
    const html = summaryHtml(meldingSummary(zwolle(), { mods, now: NOW }), { mods, now: NOW, here: 'in de gemeente Zwolle', asOf: 'ma 21 dec 13:12', count: 5 });
    const t = text(html);
    assert.equal(
      t,
      'Stand van ma 21 dec 13:12: in de gemeente Zwolle staan 5 meldingen, waarvan 2 met een weg dicht, 1 dicht in één richting en 1 met hinder. ' +
        'De afgelopen 7 dagen is er 1 begonnen; de komende 7 dagen begint er 1 en lopen er 2 af. ' +
        'De langste afsluiting is Wiecherlinckstraat, tot 15 december 2027.',
    );
  });

  it('a placeholder end date far in the future is not "the longest closure"', () => {
    const placeholder = item({ title: 'Markt, Zwolle', start: '2026-01-01T07:00:00Z', end: '2099-12-31T23:00:00Z' });
    const real = item({ title: 'Wiecherlinckstraat, Zwolle', start: '2023-01-09T06:00:00Z', end: '2027-12-15T16:00:00Z' });
    assert.equal(meldingSummary([placeholder, real], { mods, now: NOW }).longest.name, 'Wiecherlinckstraat');
    assert.equal(meldingSummary([placeholder], { mods, now: NOW }).longest, null);
  });

  it('names the longest closure by its street, and writes big numbers the Dutch way', () => {
    const long = item({ title: 'Bouwmaterialen, Kraan', start: '2026-01-01T07:00:00Z', end: '2029-11-30T16:00:00Z', woonplaats: 'Zwolle', gemeente: 'Zwolle' }, { street: 'Brusselsestraat' });
    const s = meldingSummary([long], { mods, now: NOW });
    assert.equal(s.longest.name, 'Brusselsestraat');
    const t = text(summaryHtml({ ...s, dicht: 1203 }, { mods, now: NOW, here: 'in de gemeente Zwolle', asOf: 'x', count: 1487 }));
    assert.match(t, /staan 1\.487 meldingen, waarvan 1\.203 met een weg dicht/);
  });

  it('leaves out what is zero, and is empty without meldingen', () => {
    const one = [item({ title: 'Kerkstraat, Hattem', start: '2026-11-02T07:00:00Z', end: undefined })];
    const t = text(summaryHtml(meldingSummary(one, { mods, now: NOW }), { mods, now: NOW, here: 'in Hattem', asOf: 'x', count: 1 }));
    assert.equal(t, 'Stand van x: in Hattem staat 1 melding, waarvan 1 met een weg dicht.');
    assert.equal(summaryHtml(meldingSummary([], { mods, now: NOW }), { mods, now: NOW, here: 'in Hattem', asOf: 'x', count: 0 }), '');
  });
});
