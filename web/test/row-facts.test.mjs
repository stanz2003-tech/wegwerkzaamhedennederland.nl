/**
 * What a row says when it opens in place (ui/row-facts.ts): the questions people ask after "is die
 * weg dicht?" (24 Dec 2026, Google's own follow-up questions): tot wanneer, hoe laat, welke
 * omleiding, geldt het ook voor de fiets, wat gaan ze doen. Only facts the data holds, no filler.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entityFile, forecast, rowFacts as mod } from './helpers/src.mjs';

const { rowFacts, rowFactsHtml } = mod;
const NOW = Date.parse('2026-12-21T12:00:00Z'); // maandag 21 december 2026, 13:00 in Amsterdam
const text = (html) => html.replace(/<br>/g, ' / ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

function item(props = {}, detail = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [6.088, 52.53] },
      properties: {
        id: 'T1', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 4, title: 'Palestrinalaan, Zwolle',
        gemeente: 'Zwolle', woonplaats: 'Zwolle', start: '2026-12-10T06:00:00Z', end: '2026-12-24T15:00:00Z',
        closed: true, imp: 'dicht', src: 'Gemeente Zwolle', ...props,
      },
    },
    d: { id: 'T1', src: 'Gemeente Zwolle', upd: '2026-12-10T06:00:00Z', ...detail },
  };
}

function facts(it, opts = {}) {
  const row = entityFile.indexItemFromFeature(it.f, NOW);
  const mode = opts.mode ?? 'auto';
  return rowFacts({ row, detail: it.d, verdict: forecast.itemVerdict(it, mode, NOW), mode, now: NOW, ...opts });
}
const asText = (it, opts) => facts(it, opts).map((f) => `${f.label}: ${text(f.html)}`);

describe('rowFacts', () => {
  // The Palestrinalaan melding as it was in gemeenten/zwolle.json on 21 Dec 2026.
  it('says since when and until when, what the work is, the delay and who reported it', () => {
    const it1 = item({}, {
      desc: 'Herstratingswerkzaamheden.\nDe werkzaamheden worden gefaseerd uitgevoerd.',
      detour: 'Omleiding 1', gevolg: 'Weg dicht in beide richtingen', delay: 'betweenTenMinutesAndThirtyMinutes', works: 'maintenanceWork',
    });
    assert.deepEqual(asText(it1), [
      'Wanneer: sinds do 10 dec 07:00, tot do 24 dec 16:00',
      'Richting: beide richtingen',
      'Wat: Herstratingswerkzaamheden',
      'Vertraging: 10 tot 30 minuten verwacht',
      'Gemeld door: Gemeente Zwolle',
    ]);
  });

  // 804 of the 9,600 rows of the trial build of 24 Dec 2026 had a name like this one.
  it('names the wegbeheerder the way people know him', () => {
    const sourceOf = (src) => asText(item({ road: 'A27', roadType: 'A' }, { src })).at(-1);
    assert.equal(sourceOf('WNZ-Z [RWS West-Nederland Zuid District Zuid]'), 'Gemeld door: Rijkswaterstaat West-Nederland Zuid District Zuid');
    assert.equal(sourceOf('RWS10'), 'Gemeld door: Rijkswaterstaat');
    assert.equal(sourceOf('NLRWS'), 'Gemeld door: Rijkswaterstaat');
    assert.doesNotMatch(sourceOf('BMS01') ?? '', /Gemeld door/, 'a bare code names nobody');
    assert.doesNotMatch(sourceOf('  ') ?? '', /Gemeld door/);
  });

  it('a closure still to come says "vanaf"; no end and a far-off placeholder both say no end was given', () => {
    assert.equal(asText(item({ start: '2026-12-23T07:00:00Z', end: undefined }))[0], 'Wanneer: vanaf wo 23 dec 08:00, einde niet opgegeven');
    // "31 december 2099" is a placeholder in a form, not an answer to "tot wanneer?".
    assert.equal(asText(item({ end: '2099-12-31T00:00:00Z' }))[0], 'Wanneer: sinds do 10 dec 07:00, einde niet opgegeven');
  });

  it('names the hours of a closure that is not closed all day (hoe laat is de weg dicht?)', () => {
    const nightly = item({ start: '2026-12-21T21:00:00Z', end: '2026-12-24T04:00:00Z', per: true }, {
      periods: [['2026-12-21T21:00:00Z', '2026-12-22T04:00:00Z'], ['2026-12-22T21:00:00Z', '2026-12-23T04:00:00Z'], ['2026-12-23T21:00:00Z', '2026-12-24T04:00:00Z']],
    });
    assert.deepEqual(asText(nightly).slice(0, 2), [
      'Wanneer: ma 21 dec 22:00 – do 24 dec 05:00',
      'Dicht: ma–wo 22:00–05:00',
    ]);
  });

  it('a closure every night of the week reads "elke nacht", by day "elke dag"', () => {
    const run = (from, to) => ['21', '22', '23', '24', '25', '26', '27'].map((d) => [`2026-12-${d}T${from}:00Z`, `2026-12-${from > to ? Number(d) + 1 : d}T${to}:00Z`]);
    const span = { start: '2026-12-21T06:00:00Z', end: '2026-12-28T06:00:00Z', per: true };
    assert.equal(asText(item(span, { periods: run('21:00', '04:00') }))[1], 'Dicht: elke nacht 22:00–05:00');
    assert.equal(asText(item(span, { periods: run('08:00', '15:00') }))[1], 'Dicht: elke dag 09:00–16:00');
  });

  // 2 January 2027: "Wanneer: ma 4 jan 07:00 – zo 21 feb 17:00 / Dicht: ma–vr 07:00–17:00" for a street in
  // Rotterdam that is shut in the first week only, and "gevolgen onduidelijk" after it.
  it('a pattern that fills a part of the works has its dates, and says it when the rest is unclear', () => {
    const days = ['11', '12', '13', '14', '15'].map((d) => [`2027-01-${d}T08:00:00Z`, `2027-01-${d}T15:00:00Z`]);
    const works = { start: '2027-01-04T06:00:00Z', end: '2027-02-21T16:00:00Z', per: true };
    assert.equal(asText(item(works, { periods: days }))[1], 'Dicht: ma 11 – vr 15 jan, ma–vr 09:00–16:00');
    const tl = [...days.map(([from, to]) => [from, to, 'dicht']), ['2027-01-15T15:00:00Z', works.end, 'onbekend']];
    assert.equal(asText(item(works, { tl }))[1], 'Dicht: ma 11 – vr 15 jan, ma–vr 09:00–16:00 / daarna gevolgen onduidelijk');
    // A closure of that one week is the whole of it, also when the works end on Friday evening.
    assert.equal(asText(item({ start: '2027-01-11T06:00:00Z', end: '2027-01-15T18:00:00Z', per: true }, { periods: days }))[1], 'Dicht: ma–vr 09:00–16:00');
  });

  it('lists irregular blocks by date, at most three, and counts the rest', () => {
    const block = (from, to) => [`2027-01-${from}:00Z`, `2027-01-${to}:00Z`];
    const weekends = item({ start: '2027-01-08T20:00:00Z', end: '2027-02-01T04:00:00Z', per: true }, {
      periods: [block('08T20:00', '11T04:00'), block('15T20:00', '18T04:00'), block('22T20:00', '25T04:00'), block('29T20:00', '31T10:00')],
    });
    assert.equal(asText(weekends)[1], 'Dicht: vr 8 jan 21:00 – ma 11 jan 05:00 / vr 15 jan 21:00 – ma 18 jan 05:00 / vr 22 jan 21:00 – ma 25 jan 05:00 / en nog 1 keer');
  });

  // A timeline says more than its blocks: closed on Sunday, open the rest of the time.
  it('with a timeline only the closed stretches stand under "Dicht"', () => {
    const phases = item({ start: '2026-12-21T06:00:00Z', end: '2026-12-28T06:00:00Z', per: true }, {
      tl: [['2026-12-21T06:00Z', '2026-12-26T06:00Z', 'hinder'], ['2026-12-26T06:00Z', '2026-12-26T18:00Z', 'dicht'], ['2026-12-26T18:00Z', '2026-12-28T06:00Z', 'hinder']],
    });
    assert.equal(asText(phases)[1], 'Dicht: za 26 dec 07:00–19:00');
  });

  // The timeline is complete for 31 days only; after that nobody knows the hours yet.
  it('says until when the hours are known when the timeline stops before the end', () => {
    const later = item({ start: '2026-12-21T06:00:00Z', end: '2027-03-26T06:00:00Z', per: true }, {
      tl: [['2026-12-21T06:00Z', '2026-12-26T06:00Z', 'hinder'], ['2026-12-26T06:00Z', '2026-12-26T18:00Z', 'dicht'], ['2026-12-26T18:00Z', '2027-01-21T23:00Z', 'hinder']],
      tlTo: '2027-01-21T23:00:00Z',
    });
    assert.equal(asText(later)[1], 'Dicht: za 26 dec 07:00–19:00 / vanaf vr 22 jan nog niet bekend');
  });

  // 1,231 of 6,651 opened rows named one day twice: "vanaf do 14 jan 09:00, tot do 14 jan 16:00".
  it('work of one day says its day once, whole days say no hours', () => {
    assert.equal(asText(item({ start: '2027-01-14T08:00:00Z', end: '2027-01-14T15:00:00Z' }))[0], 'Wanneer: do 14 jan 09:00–16:00');
    assert.equal(asText(item({ start: '2027-01-03T23:00:00Z', end: '2027-01-08T23:00:00Z' }))[0], 'Wanneer: ma 4 – vr 8 jan');
  });

  it('shut on the last evening the hours are known of: no "from vr 22, at least until vr 22"', () => {
    const shut = { tlTo: '2027-01-22T23:00:00Z', tl: [['2027-01-22T19:00:00Z', '2027-01-22T23:00:00Z', 'dicht']] };
    assert.equal(asText(item({ start: '2026-12-01T06:00:00Z', end: '2027-03-26T06:00:00Z', per: true, imp: 'hinder' }, shut))[1], 'Dicht: vanaf vr 22 jan 20:00, einde nog niet bekend');
  });

  // The row says "vanaf ma 4 jan 07:00, minstens t/m do 21 jan"; opened it gave the end of our own
  // list of hours as the end of the closure: "ma 4 jan 07:00 – vr 22 jan 00:00" (24 Dec 2026).
  it('a closure that runs up to where the hours stop has no end of its own', () => {
    const tl = [['2027-01-04T06:00Z', '2027-01-21T23:00Z', 'dicht']];
    const known = { tl, tlTo: '2027-01-21T23:00:00Z' };
    assert.deepEqual(asText(item({ start: '2027-01-04T06:00:00Z', end: '2027-03-26T06:00:00Z', per: true }, known)).slice(0, 2), [
      'Wanneer: ma 4 jan 07:00 – vr 26 mrt 07:00',
      'Dicht: vanaf ma 4 jan 07:00, minstens t/m do 21 jan',
    ]);
    const running = item({ start: '2026-12-10T06:00:00Z', end: '2027-03-26T06:00:00Z', per: true }, { ...known, tl: [['2026-12-10T06:00Z', '2027-01-21T23:00Z', 'dicht']] });
    assert.equal(asText(running)[1], 'Dicht: minstens t/m do 21 jan');
  });

  it('words the dates like the row: whole days without a clock, a year only when it is far off', () => {
    const days = item({ start: '2027-01-02T23:00:00Z', end: '2032-12-19T16:00:00Z', per: true }, { periods: [['2027-01-08T23:00:00Z', '2027-01-10T23:00:00Z'], ['2027-01-15T23:00:00Z', '2027-01-16T23:00:00Z']] });
    assert.deepEqual(asText(days).slice(0, 2), ['Werk: zo 3 jan 00:00 – zo 19 dec 2032 17:00', 'Dicht: za 9 – zo 10 jan / za 16 jan, hele dag']);
    assert.equal(asText(item({ start: '2025-08-18T06:00:00Z', end: '2027-01-08T23:00:00Z' }))[0], 'Wanneer: sinds 18 augustus 2025 08:00, t/m vr 8 jan');
  });

  // A measure that is not a closure for this traffic still has hours.
  it('names the working hours of a measure you can pass as "Tijden"', () => {
    const block = (day) => [`2026-12-${day}T08:00:00Z`, `2026-12-${day}T15:00:00Z`];
    const byDay = item({ imp: 'hinder', closed: false, sub: 'roadworks', start: '2026-12-21T08:00:00Z', end: '2026-12-23T15:00:00Z', per: true }, { periods: [block(21), block(22), block(23)] });
    assert.equal(asText(byDay)[1], 'Tijden: ma–wo 09:00–16:00');
  });

  // 24 Dec 2026, N924: "Wanneer: sinds ma 23 nov" right above "Dicht: ma 4 jan – vr 29 jan" read as
  // a road shut since November. 236 rows.
  it('works that run before the road shuts are named as the works', () => {
    const works = { start: '2026-11-23T06:00:00Z', end: '2027-01-29T15:00:00Z', per: true };
    const shut = { periods: [['2027-01-04T06:00:00Z', '2027-01-29T15:00:00Z']] };
    assert.deepEqual(asText(item(works, shut)).slice(0, 2), ['Werk: sinds ma 23 nov 07:00, tot vr 29 jan 16:00', 'Dicht: ma 4 jan 07:00 – vr 29 jan 16:00']);
    assert.match(asText(item({ ...works, start: '2026-12-28T06:00:00Z' }, shut))[0], /^Werk: ma 28 dec 07:00 – /);
    assert.match(asText(item({ ...works, cat: 'evenement', sub: 'market' }, shut))[0], /^Evenement: sinds/);
    // Shut right now, and again later: since when is the answer.
    const now = { periods: [['2026-12-21T06:00:00Z', '2026-12-21T16:00:00Z'], ['2027-01-04T06:00:00Z', '2027-01-29T15:00:00Z']] };
    assert.match(asText(item({ ...works, start: '2026-12-21T06:00:00Z' }, now))[0], /^Wanneer: sinds/);
  });

  // 24 Dec 2026, Gouda: the row said "ma 4 jan 07:00–16:00, en nog minstens 14 keer" and, opened,
  // "Tijden: ma 4 jan 07:00 – ma 25 jan 00:00", one block over the nights between.
  it('the hours of a measure you can pass are those of its hindrance, as the row says them', () => {
    const day = (d) => [`2027-01-${d}T06:00Z`, `2027-01-${d}T15:00Z`, 'hinder'];
    const night = (d, next) => [`2027-01-${d}T15:00Z`, `2027-01-${next}T06:00Z`, 'geen'];
    const byDay = item({ imp: 'hinder', closed: false, sub: 'roadworks', start: '2027-01-04T06:00:00Z', end: '2027-01-06T15:00:00Z', per: true }, {
      tl: [day('04'), night('04', '05'), day('05'), night('05', '06'), day('06')],
    });
    assert.equal(asText(byDay)[1], 'Tijden: ma–wo 07:00–16:00');
  });

  it('a block that is the whole melding is not said twice', () => {
    const one = item({ per: true }, { periods: [['2026-12-10T06:00:00Z', '2026-12-24T15:00:00Z']] });
    assert.ok(!asText(one).some((l) => l.startsWith('Dicht')));
  });

  it('a detour in words is a fact; a route alone is only the button', () => {
    const words = item({}, { detour: 'Verkeer wordt omgeleid via de Schoolstraat en de Molenweg.' });
    assert.ok(asText(words).includes('Omleiding: Verkeer wordt omgeleid via de Schoolstraat en de Molenweg.'));
    assert.ok(!asText(item({}, { detourGeom: [[5, 52], [5.1, 52.1]] })).some((l) => l.startsWith('Omleiding')));
    const phone = item({}, { detour: 'Omleiding via Schoolstraat, bij vragen 06-12345678' });
    assert.ok(!asText(phone).some((l) => /Omleiding|12345678/.test(l)));
  });

  // "Wat is de omleiding?" is the most asked follow-up; 4 in 10 closures come without one.
  it('says it when a closure comes without a detour, and only then', () => {
    assert.ok(asText(item()).includes('Omleiding: niet opgegeven'));
    assert.ok(!asText(item({}, { detour: 'Omleiding 1' })).some((l) => l.startsWith('Omleiding')), 'signs are named, the way is not');
    assert.ok(!asText(item({ imp: 'hinder', closed: false, sub: 'roadworks' })).some((l) => l.startsWith('Omleiding')), 'you can pass');
    assert.ok(!asText(item({ veh: ['bicycle'] })).some((l) => l.startsWith('Omleiding')), 'not for cars');
    assert.ok(asText(item({ veh: ['bicycle'] }), { mode: 'fiets' }).includes('Omleiding: niet opgegeven'));
  });

  // 24 Dec 2026, Visserbrug in Groningen: "niet opgegeven" stood over a text that says which way
  // round to take. 25 closures; the text itself may hold a name, so it is not quoted.
  it('keeps silent about the detour when the text of the wegbeheerder speaks of one', () => {
    for (const desc of ['Verkeer wordt omgeleid.', 'Men kan omrijden langs de ringweg.', 'De omleidingsroute staat op gele borden.', 'U wordt met borden omgeleid'])
      assert.ok(!asText(item({}, { desc })).some((l) => l.startsWith('Omleiding')), desc);
    assert.ok(!asText(item({ title: 'Er is een omleiding ingesteld, Zwolle' })).some((l) => l.startsWith('Omleiding')));
    assert.ok(!asText(item({}, { gevolg: 'Weg dicht, verkeer omgeleid' })).some((l) => l.startsWith('Omleiding')));
  });

  // Cyclists who are not named are not told they can pass, only that they are not named.
  it('says for whom it is when the wegbeheerder filled that in, and that cyclists are not named', () => {
    assert.ok(asText(item({ veh: ['car', 'lorry'] })).includes("Geldt voor: auto's, vrachtverkeer (fietsers niet genoemd)"));
    assert.ok(asText(item({ veh: ['car', 'lorry', 'bicycle'] })).includes("Geldt voor: auto's, vrachtverkeer, fietsers"));
    assert.ok(asText(item({ veh: ['bicycle'] })).includes('Geldt voor: fietsers'));
    assert.ok(!asText(item()).some((l) => l.startsWith('Geldt voor')), 'no list: nobody said it is open for cyclists');
    // 24 Dec 2026: 6 meldingen, and 270 in September, named cars and said nothing about lorries.
    assert.ok(asText(item({ veh: ['car', 'bicycle'] })).includes("Geldt voor: auto's, fietsers (vrachtverkeer niet genoemd)"));
    assert.ok(asText(item({ veh: ['car'] })).includes("Geldt voor: auto's (vrachtverkeer en fietsers niet genoemd)"));
  });

  // 24 Dec 2026, Julianasluis (N207): a carriageway shut for everyone and a cycle path shut beside
  // it. The detail lists the vehicles of the path; `veh` on the melding is absent, so it is for all.
  // Its row read "Weg dicht" and, opened, "Geldt voor: brommers, fietsers". 277 meldingen.
  it('a vehicle list of the detail alone is not said: the closure is for everyone', () => {
    assert.ok(!asText(item({}, { vehicles: ['bicycle', 'moped'] })).some((l) => l.startsWith('Geldt voor')));
  });

  // 25 Dec 2026, the A7 over the Afsluitdijk: filed as closed for ten weeks, shown as "Doorrijden mogelijk".
  it('says why a road that was filed as closed is not shown as closed, above the detour', () => {
    const lines = asText(item({ imp: 'hinder', closed: false }, { chk: [{ c: 'langs-werk' }], detour: 'Verkeer wordt omgeleid via de N9' }));
    const at = lines.findIndex((l) => l.startsWith('Let op: Rijkswaterstaat meldt een rijbaan als afgesloten, maar leidt het verkeer erlangs.'));
    assert.ok(at > 0, lines.join(' | '));
    assert.ok(at < lines.findIndex((l) => l.startsWith('Omleiding')));
    assert.ok(!asText(item({}, { chk: [{ c: 'gevolg-dicht', q: 'Weg dicht' }] })).some((l) => l.startsWith('Let op')));
  });

  // Noordbuurtseweg, Zoeterwoude: the same sentence under "Let op" and under "Wat".
  it('says a sentence once', () => {
    const desc = 'asfaltwerkzaamheden, afsluiting voor vrachtverkeer.';
    const lines = asText(item({ imp: 'hinder' }, { desc, chk: [{ c: 'tekst-groep', q: 'Asfaltwerkzaamheden, afsluiting voor vrachtverkeer' }] }));
    assert.deepEqual(lines.filter((l) => l.toLowerCase().includes('asfalt')), ['Let op: De wegbeheerder schrijft: ‘Asfaltwerkzaamheden, afsluiting voor vrachtverkeer’']);
    const other = asText(item({ imp: 'hinder' }, { desc: 'Herstraten van de rijbaan.', chk: [{ c: 'tekst-groep', q: 'Weg dicht voor fietsers' }] }));
    assert.ok(other.some((l) => l.startsWith('Wat: Herstraten')), other.join(' | '));
  });

  // 2 January 2027: a street was filed as shut until 2030, and is only shut on working days from 16.00 to 18.30.
  it('quotes the wegbeheerder where his words say more than the data, above the detour', () => {
    const chk = [{ c: 'tekst-soms', q: 'Afsluiting alleen op werkdagen van 07.00 - 16.00 uur' }];
    const lines = asText(item({ per: true }, { chk, detour: 'Verkeer wordt omgeleid via de Molenweg' }));
    const at = lines.indexOf('Let op: De wegbeheerder schrijft: ‘Afsluiting alleen op werkdagen van 07.00 - 16.00 uur’');
    assert.ok(at > 0, lines.join(' | '));
    assert.ok(at < lines.findIndex((l) => l.startsWith('Omleiding')));
    // One line of this kind: why we say less than was filed comes first.
    const both = asText(item({}, { chk: [{ c: 'tekst-fietspad', q: 'Afsluiting fietspad' }, { c: 'correctie', q: 'De brug is niet dicht.' }] }));
    assert.deepEqual(both.filter((l) => l.startsWith('Let op')), ['Let op: De brug is niet dicht.']);
  });

  // 2026-12-24: 276 streets read "Weg dicht" while the label said one direction.
  it('says it when the wegbeheerder reports one direction, without guessing which', () => {
    const one = item({}, { gevolg: 'Weg dicht in een richting' });
    assert.ok(asText(one).includes('Richting: gemeld als dicht in één richting; welke kant is niet opgegeven'));
    const known = item({ road: 'A28', roadType: 'A', imp: 'rijbaan', title: 'A28 · Hattemerbroek' }, { gevolg: 'Weg dicht in een richting', from: 'Zwolle-Zuid', to: 'Hattemerbroek' });
    assert.ok(asText(known).includes('Richting: Hattemerbroek'));
  });

  // The closed row says what, where and until when; what it no longer says stands here.
  it('says the direction, the lanes and the speed the row leaves out', () => {
    assert.ok(asText(item({}, { gevolg: 'Weg dicht in beide richtingen' })).includes('Richting: beide richtingen'));
    const lane = item({ imp: 'hinder', closed: false, sub: 'roadworks', road: 'A28', roadType: 'A', lc: 1, spd: 70 }, { to: 'Hattemerbroek', delay: 'upToTenMinutes' });
    assert.deepEqual(asText(lane).filter((l) => /^(Hinder|Richting|Vertraging)/.test(l)), ['Hinder: 1 rijstrook dicht, max 70 km/u', 'Richting: Hattemerbroek', 'Vertraging: tot 10 minuten verwacht']);
    const idle = item({ imp: 'hinder', closed: false, sub: 'roadworks', per: true, start: '2026-12-20T08:00:00Z', end: '2026-12-23T15:00:00Z' }, { periods: [['2026-12-20T08:00:00Z', '2026-12-20T10:00:00Z'], ['2026-12-23T08:00:00Z', '2026-12-23T15:00:00Z']] });
    assert.ok(asText(idle).includes('Hinder: geen, want buiten werktijden'), asText(idle).join(' | '));
  });

  it('does not repeat what a queue already says in its row, nor for whom it is', () => {
    const queue = item({ cat: 'file', imp: 'hinder', closed: false, sub: 'stationaryTraffic' }, { queueM: 3000, delaySec: 720 });
    assert.ok(!asText(queue).some((l) => /^(Hinder|Vertraging)/.test(l)), asText(queue).join(' | '));
    assert.ok(!asText(item({ veh: ['bicycle'] })).some((l) => l.startsWith('Hinder')));
  });

  it('the kind of work when the description says nothing, and the delay once', () => {
    assert.ok(asText(item({}, { works: 'resurfacingWork' })).includes('Wat: Werk aan het wegdek'));
    assert.ok(asText(item({}, { works: 'overheadWorks' })).includes('Wat: Bouw- of hijswerk'));
    // An event carries its kind in the sub type; a sub type that only repeats the effect says nothing.
    assert.ok(asText(item({ cat: 'evenement', sub: 'market' })).includes('Wat: Markt'));
    assert.ok(!asText(item()).some((l) => l.startsWith('Wat')));
    assert.ok(!asText(item({}, { works: 'other' })).some((l) => l.startsWith('Wat')));
    const slow = item({ imp: 'hinder', closed: false, sub: 'roadworks' }, { delay: 'upToTenMinutes' });
    assert.equal(asText(slow).filter((l) => /vertraging|minuten/i.test(l)).length, 1, 'the delay once');
    assert.ok(asText(item({ imp: 'hinder', closed: false, sub: 'roadworks' }, { delay: 'negligible' })).includes('Vertraging: nauwelijks'));
  });

  // 24 Dec 2026: "Weg dicht … Vertraging: nauwelijks" on 176 pages contradicted itself. A real
  // estimate for the way round stays.
  it('a closed road is not called "nauwelijks" delay', () => {
    assert.ok(!asText(item({}, { delay: 'negligible' })).some((l) => l.startsWith('Vertraging')));
    assert.ok(asText(item({}, { delay: 'upToTenMinutes' })).includes('Vertraging: tot 10 minuten verwacht'));
  });

  // 25 Dec 2026, Sluiskilbrug: "Weg dicht" for a passing ship, and nowhere that the bridge was open.
  it('an incident and a bridge opening say what is going on', () => {
    const wat = (props) => asText(item({ end: undefined, ...props })).filter((l) => l.startsWith('Wat'));
    assert.deepEqual(wat({ cat: 'brug', sub: 'bridgeSwingInOperation' }), ['Wat: Brug open']);
    assert.deepEqual(wat({ cat: 'incident', sub: 'brokenDownVehicle', imp: 'hinder' }), ['Wat: Voertuig met pech']);
    assert.deepEqual(wat({ cat: 'file', sub: 'stationaryTraffic', imp: 'hinder' }), [], 'a queue already says its length in the row');
  });

  // 25 Dec 2026, Spijkenisserbrug: "Overig, einde niet opgegeven", and nowhere that it was an extra lane that is open.
  it('a melding of another kind says what it is', () => {
    const wat = (sub) => asText(item({ end: undefined, cat: 'overig', sub, imp: 'geen', closed: false })).filter((l) => l.startsWith('Wat'));
    assert.deepEqual(wat('spitsstrook'), ['Wat: Spitsstrook open']);
    assert.deepEqual(wat('somethingNew'), [], 'no code of the feed on the page');
  });

  it('never the contact lines of the publisher', () => {
    const it2 = item({}, { desc: 'Karel Voorbeeld | 030-1234567 | k.voorbeeld@example.nl' });
    assert.doesNotMatch(asText(it2).join(' '), /Voorbeeld|1234567|example/);
  });

  it('a series row keeps the dates it already words', () => {
    assert.equal(asText(item(), { whenText: 'ma 28 sep – do 1 okt, 4 nachten · 20:00–05:00' })[0], 'Wanneer: ma 28 sep – do 1 okt, 4 nachten · 20:00–05:00');
  });
});

describe('rowFactsHtml', () => {
  const html = (it, extra = {}) => {
    const row = entityFile.indexItemFromFeature(it.f, NOW);
    return rowFactsHtml({ row, detail: it.d, verdict: forecast.itemVerdict(it, 'auto', NOW), mode: 'auto', now: NOW }, { mapHref: '/#id=T1', ...extra });
  };

  it('is a definition list with the links under it: detour, map, street page', () => {
    const it1 = item({}, { detourGeom: [[6.08421, 52.53007], [6.08924, 52.53033]] });
    const h = html(it1, { street: { name: 'Palestrinalaan', href: '/straat/palestrinalaan-zwolle/' } });
    assert.match(h, /^<div class="item-row__more"><dl class="item-facts">/);
    assert.match(h, /<div><dt>Wanneer<\/dt><dd>sinds do 10 dec 07:00, tot do 24 dec 16:00<\/dd><\/div>/);
    assert.match(h, /href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;origin=52\.53007,6\.08421&amp;destination=52\.53033,6\.08924&amp;travelmode=driving" rel="nofollow noopener noreferrer" target="_blank"/);
    assert.match(text(h), /Omleiding in Google Maps Op de kaart Palestrinalaan$/);
    assert.match(h, /<a [^>]*href="\/#id=T1"/);
    assert.match(h, /<a [^>]*href="\/straat\/palestrinalaan-zwolle\/"/);
  });

  it('a route that cars may not follow says for whom it is', () => {
    const h = html(item({}, { detourGeom: [[6, 52], [6.1, 52.1]], detourVeh: ['bicycle'] }));
    assert.match(text(h), /Omleiding voor fietsers in Google Maps/);
    assert.match(h, /travelmode=bicycling/);
  });

  it('escapes what the publisher typed', () => {
    const h = html(item({}, { src: '<b>Gemeente</b>', detour: 'via <i>Dorpsstraat</i>' }));
    assert.doesNotMatch(h, /<b>|<i>/);
    assert.match(h, /&lt;b&gt;Gemeente/);
  });
});
