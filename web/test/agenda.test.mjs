/**
 * The agenda under the answer card (data/agenda.ts, ui/agenda-block.ts): "Wanneer is de A27 dicht?"
 * in at most four short rows — today, tomorrow, the weekend and the first closures after that. It
 * replaces the block of four questions, which said the same closure up to four times per page
 * (2026-12-24: on 210 of 248 gemeente pages tomorrow was "dezelfde afsluiting als vandaag").
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { agenda, agendaBlock, answer, time } from './helpers/src.mjs';

const { agendaRows } = agenda;
/** Thursday 24 December 2026, 12:00 in the Netherlands. */
const THU = Date.parse('2026-12-24T11:00:00Z');
const DAY = 86_400_000;
const gemeente = { kind: 'gemeente', name: 'Gorinchem' };
const road = { kind: 'road', name: 'A27' };

function melding(id, title, start, end, props = {}, d = {}) {
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [4.97, 51.83] },
      properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, title, gemeente: 'Gorinchem', woonplaats: 'Gorinchem', start, ...(end ? { end } : {}), imp: 'dicht', src: 'Gemeente Gorinchem', ...props },
    },
    d: { id, src: 'Gemeente Gorinchem', ...d },
  };
}
const street = (name, start, end, props, d) => melding(name, `${name}, Gorinchem`, start, end, props, d);
const LONG = '2026-12-01T06:00:00Z';
const always = (name) => street(name, LONG, '2027-06-30T15:00:00Z');
const stretch = (from, to, start, end, props = {}) => melding(`${from}-${to}`, `A27 · ${from} → ${to}`, start, end, { road: 'A27', roadType: 'A', imp: 'rijbaan', woonplaats: undefined, ...props }, { from, to });
/** "Vandaag | do 24 dec | Banneweg (tot 16:00)" */
const lines = (items, subject = gemeente, now = THU, mode = 'auto', horizon) => agendaRows(items, mode, subject, now, horizon).map((r) => [r.label, r.date, r.text].filter(Boolean).join(' | '));

describe('a place with a few closures', () => {
  it('today, tomorrow, the weekend and the first closures after that', () => {
    const items = [
      street('Banneweg', LONG, '2026-12-24T15:00:00Z'),
      street('Eind', '2026-12-25T06:00:00Z', '2026-12-25T15:00:00Z'),
      street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z'),
      street('Haarstraat', '2027-01-04T08:00:00Z', '2027-01-06T15:00:00Z'),
      street('Dalemwal', '2027-01-10T08:00:00Z', '2027-01-12T15:00:00Z'),
    ];
    assert.deepEqual(lines(items), [
      'Vandaag | do 24 dec | Banneweg (tot 16:00)',
      'Morgen | vr 25 dec | Eind (07:00–16:00)',
      'Dit weekend | za 26 – zo 27 dec | geen afsluiting gemeld',
      'Binnenkort | vanaf ma 4 jan: Zwolseweg en Haarstraat, daarna nog 1 weg',
    ]);
    assert.deepEqual(agendaRows(items, 'auto', gemeente, THU).map((r) => r.level), ['dicht', 'dicht', 'geen', 'dicht']);
  });

  it('one closure ahead: from when to when', () => {
    const items = [always('Banneweg'), street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z')];
    assert.equal(lines(items).at(-1), 'Binnenkort | ma 4 jan 07:00 – vr 8 jan 16:00: Zwolseweg');
    const day = [always('Banneweg'), street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-04T15:00:00Z')];
    assert.equal(lines(day).at(-1), 'Binnenkort | ma 4 jan 07:00–16:00: Zwolseweg');
    const open = [always('Banneweg'), street('Zwolseweg', '2027-01-04T06:00:00Z', null)];
    assert.equal(lines(open).at(-1), 'Binnenkort | vanaf ma 4 jan 07:00: Zwolseweg');
  });

  it('one closure ahead that comes back every night or a few times', () => {
    const work = (periods, end) => street('Zwolseweg', periods[0][0], end, { per: true }, { periods });
    const night = (day) => [`2027-01-${day}T20:00:00Z`, `2027-01-${String(Number(day) + 1).padStart(2, '0')}T04:00:00Z`];
    const week = work(['04', '05', '06', '07', '08'].map(night), '2027-01-09T04:00:00Z');
    assert.equal(lines([always('Banneweg'), week]).at(-1), 'Binnenkort | ma 4 – vr 8 jan, elke nacht 21:00–05:00: Zwolseweg');
    const twice = work([night('04'), night('07')], '2027-01-08T04:00:00Z');
    assert.equal(lines([always('Banneweg'), twice]).at(-1), 'Binnenkort | ma 4 jan 21:00–05:00, en nog 1 keer: Zwolseweg');
  });

  it('a second melding that takes over counts for the end', () => {
    const next = street('Zwolseweg', '2027-01-08T15:00:00Z', '2027-02-12T15:00:00Z');
    next.f.properties.id = 'vervolg';
    const items = [always('Banneweg'), street('Zwolseweg', '2027-01-04T06:00:00Z', '2027-01-08T15:00:00Z'), next];
    assert.equal(lines(items).at(-1), 'Binnenkort | ma 4 jan 07:00 – vr 12 feb 16:00: Zwolseweg');
  });

  it('also for the weekend, when that one starts right after it', () => {
    const next = street('Banneweg', '2026-12-28T05:01:00Z', '2027-01-08T15:00:00Z');
    next.f.properties.id = 'vervolg';
    const weekend = (...items) => lines(items).find((line) => line.startsWith('Dit weekend'));
    const first = street('Banneweg', '2026-12-26T07:00:00Z', '2026-12-28T05:00:00Z');
    assert.equal(weekend(first), 'Dit weekend | za 26 – zo 27 dec | Banneweg (za 26 dec 08:00 – ma 28 dec 06:00)');
    assert.equal(weekend(first, next), 'Dit weekend | za 26 – zo 27 dec | Banneweg (vanaf za 26 dec 08:00 tot vr 8 jan 16:00)');
  });

  it('two streets with the same hours share them, else each has its own; a street in another town is named with it', () => {
    const items = [street('Banneweg', LONG, '2026-12-24T15:00:00Z'), melding('s', 'Spijksedijk, Dalem', LONG, '2026-12-24T15:00:00Z', { woonplaats: 'Dalem' })];
    assert.match(lines(items)[0], /\| Spijksedijk in Dalem en Banneweg \(tot 16:00\)$/);
    const apart = [street('Banneweg', LONG, '2026-12-24T15:00:00Z'), street('Eind', LONG, '2026-12-24T19:00:00Z')];
    assert.match(lines(apart)[0], /Banneweg \(tot 16:00\)/);
    assert.match(lines(apart)[0], /Eind \(tot 20:00\)/);
    // "Banneweg en Eind (07:00–16:00)" would say that the Banneweg, shut all day, opens at 16:00.
    const wholeDay = [always('Banneweg'), street('Eind', '2026-12-25T06:00:00Z', '2026-12-25T15:00:00Z')];
    assert.equal(lines(wholeDay)[1], 'Morgen | vr 25 dec | Banneweg (hele dag) en Eind (07:00–16:00)');
  });

  it('a street that is shut in one direction says so', () => {
    assert.equal(lines([street('Lange Dijk', LONG, '2026-12-24T15:00:00Z', { imp: 'rijbaan' })])[0], 'Vandaag | do 24 dec | Lange Dijk in één richting (tot 16:00)');
  });

  it('what holds for one of two streets does not read as if it holds for both', () => {
    // Dalfsen, 2026-12-24: "Welsummerweg en Tempelhof in één richting", with the Welsummerweg shut both ways.
    const items = [always('Welsummerweg'), street('Tempelhof', LONG, '2027-06-30T15:00:00Z', { imp: 'rijbaan' })];
    assert.match(lines(items)[0], /\| Tempelhof in één richting en Welsummerweg$/);
    const bothOneWay = items.map((x) => ({ ...x, f: { ...x.f, properties: { ...x.f.properties, imp: 'rijbaan' } } }));
    assert.match(lines(bothOneWay)[0], /\| (?:Welsummerweg en Tempelhof|Tempelhof en Welsummerweg) in één richting$/);
    const inOneTown = ['Noordschans', 'Dotterbloem'].map((name) => melding(name, `${name}, Dalem`, LONG, '2027-06-30T15:00:00Z', { woonplaats: 'Dalem' }));
    assert.match(lines(inOneTown)[0], /\| (?:Noordschans en Dotterbloem|Dotterbloem en Noordschans) in Dalem$/);
  });
});

describe('a place with many closures', () => {
  const five = ['Banneweg', 'Eind', 'Haarstraat', 'Dalemwal', 'Arkelstraat'].map(always);

  it('counts them, and names only what is new', () => {
    const items = [...five, street('Zwolseweg', '2026-12-25T06:00:00Z', '2026-12-25T15:00:00Z')];
    assert.deepEqual(lines(items), [
      'Vandaag | do 24 dec | 5 wegen dicht',
      'Morgen | vr 25 dec | 6 wegen dicht, nieuw: Zwolseweg (07:00–16:00)',
      'Dit weekend | za 26 – zo 27 dec | 5 wegen dicht',
      'Binnenkort | geen andere afsluiting gemeld t/m vr 22 jan',
    ]);
  });

  it('more than two new ones are counted too', () => {
    const fresh = ['Zwolseweg', 'Molenweg', 'Kerkstraat'].map((n) => street(n, '2026-12-25T06:00:00Z', '2026-12-25T15:00:00Z'));
    assert.equal(lines([...five, ...fresh])[1], 'Morgen | vr 25 dec | 8 wegen dicht, waarvan 3 nieuw');
  });

  it('days that say the same are one row', () => {
    assert.deepEqual(lines(five), ['Vandaag t/m zondag | do 24 – zo 27 dec | 5 wegen dicht', 'Binnenkort | geen andere afsluiting gemeld t/m vr 22 jan']);
    const thisEvening = [...five, street('Zwolseweg', LONG, '2026-12-24T19:00:00Z')];
    assert.deepEqual(lines(thisEvening).slice(0, 2), ['Vandaag | do 24 dec | 6 wegen dicht', 'Morgen en dit weekend | vr 25 – zo 27 dec | 5 wegen dicht']);
  });
});

describe('no closure', () => {
  const lane = street('Banneweg', LONG, '2027-02-05T15:00:00Z', { imp: 'hinder', cat: 'werk', sub: 'roadworks', lc: 1 });

  it('in thirty days: one row, that never says the road is open', () => {
    assert.deepEqual(lines([lane]), ['Komende 30 dagen | do 24 dec – vr 22 jan | geen afsluiting gemeld, wel hinder']);
    assert.deepEqual(lines([{ ...lane, f: { ...lane.f, properties: { ...lane.f.properties, imp: 'geen', lc: undefined } } }]), ['Komende 30 dagen | do 24 dec – vr 22 jan | geen afsluiting gemeld']);
    const ramp = melding('r', 'A27 · Avelingen', LONG, '2027-02-05T15:00:00Z', { road: 'A27', roadType: 'A', imp: 'hinder', sub: 'exitSlipRoadClosed' });
    assert.deepEqual(lines([ramp], road), ['Komende 30 dagen | do 24 dec – vr 22 jan | geen afsluiting gemeld, wel een op- of afrit dicht']);
    assert.doesNotMatch(lines([lane, ramp]).join(' '), /\bopen\b|vrij|doorrijden/i);
  });

  it('not further than what is published', () => {
    assert.deepEqual(lines([lane], gemeente, THU, 'auto', Date.parse('2027-01-10T18:00:00Z')), ['Komende 17 dagen | do 24 dec – za 9 jan | geen afsluiting gemeld, wel hinder']);
  });

  it('nothing reported at all: no rows, the card says it', () => {
    assert.deepEqual(agendaRows([], 'auto', gemeente, THU), []);
    const past = street('Banneweg', '2026-11-01T06:00:00Z', '2026-11-05T15:00:00Z');
    assert.deepEqual(agendaRows([past], 'auto', gemeente, THU), []);
  });

  it('for this mode: a cycle path is a closure for cyclists only', () => {
    const path = street('Fietspad Merwededijk', LONG, '2027-02-05T15:00:00Z', { veh: ['bicycle'] });
    assert.deepEqual(agendaRows([path], 'auto', gemeente, THU), []);
    assert.match(lines([path], gemeente, THU, 'fiets')[0], /Fietspad Merwededijk/);
  });
});

describe('the days between', () => {
  /** Monday 28 December 2026, 12:00. */
  const MON = Date.parse('2026-12-28T11:00:00Z');

  it('a closure on Wednesday is not hidden in "t/m zondag"', () => {
    const items = [always('Banneweg'), street('Zwolseweg', '2026-12-30T06:00:00Z', '2026-12-30T15:00:00Z')];
    assert.deepEqual(lines(items, gemeente, MON), ['Vandaag en morgen | ma 28 – di 29 dec | Banneweg', 'Dit weekend | za 2 – zo 3 jan | Banneweg', 'Binnenkort | wo 30 dec 07:00–16:00: Zwolseweg']);
    assert.deepEqual(lines([always('Banneweg')], gemeente, MON)[0], 'Vandaag t/m zondag | ma 28 dec – zo 3 jan | Banneweg');
  });

  it('Friday has no "morgen" beside the weekend, Saturday and Sunday no weekend', () => {
    const items = [street('Banneweg', LONG, '2027-01-02T10:00:00Z'), street('Eind', '2027-01-03T06:00:00Z', '2027-01-03T15:00:00Z')];
    assert.deepEqual(lines(items, gemeente, Date.parse('2027-01-01T11:00:00Z')).slice(0, 2), ['Vandaag | vr 1 jan | Banneweg', 'Dit weekend | za 2 – zo 3 jan | Banneweg (tot za 2 jan 11:00) en Eind (zo 3 jan 07:00–16:00)']);
    // All rows: a third one, "Dit weekend" about the next weekend, stood behind the two looked at.
    assert.deepEqual(lines(items, gemeente, Date.parse('2027-01-02T08:00:00Z')), ['Vandaag | za 2 jan | Banneweg (tot 11:00)', 'Morgen | zo 3 jan | Eind (07:00–16:00)', 'Binnenkort | geen andere afsluiting gemeld t/m zo 31 jan']);
    const sunday = lines(items, gemeente, Date.parse('2027-01-03T08:00:00Z'));
    assert.deepEqual(sunday.slice(0, 2), ['Vandaag | zo 3 jan | Eind (07:00–16:00)', 'Morgen | ma 4 jan | geen afsluiting gemeld']);
    assert.doesNotMatch(sunday.join(' '), /weekend/);
  });

  it('early on Monday "dit weekend" is the coming one', () => {
    const rows = agendaRows([street('Eind', '2027-01-09T06:00:00Z', '2027-01-09T15:00:00Z')], 'auto', gemeente, Date.parse('2027-01-04T02:00:00Z'));
    assert.deepEqual(rows.map((r) => [r.label, r.date].filter(Boolean).join(' | ')), ['Vandaag en morgen | ma 4 – di 5 jan', 'Dit weekend | za 9 – zo 10 jan', 'Binnenkort']);
  });
});

describe('what is not new', () => {
  it('another part of a street that is still shut then', () => {
    const items = [street('Edisonweg', LONG, '2027-01-15T15:00:00Z'), { ...street('Edisonweg', '2027-01-11T06:00:00Z', '2027-02-07T14:00:00Z') }];
    items[1].f.properties.id = 'tweede';
    assert.deepEqual(lines(items), ['Vandaag t/m zondag | do 24 – zo 27 dec | Edisonweg'], 'nor a word that there is no other one');
    const again = street('Edisonweg', '2027-01-18T06:00:00Z', '2027-02-07T14:00:00Z');
    again.f.properties.id = 'derde';
    assert.equal(lines([items[0], again]).at(-1), 'Binnenkort | ma 18 jan 07:00 – zo 7 feb 15:00: Edisonweg', 'open for three days in between');
  });
});

describe('a road', () => {
  const [FROM, TO] = ['2027-01-15T20:00:00Z', '2027-01-18T04:00:00Z'];

  it('the stretches of one weekend together, with its hours first', () => {
    const items = [stretch('Noordeloos', 'Gorinchem', FROM, TO), stretch('Hooipolder', 'Geertruidenberg', FROM, TO), stretch('Oosterhout', 'Hank', FROM, TO), stretch('Houten', 'Lunetten', '2027-01-20T20:00:00Z', '2027-01-21T04:00:00Z')];
    const rows = lines(items, road);
    assert.equal(rows[0], 'Vandaag t/m zondag | do 24 – zo 27 dec | geen afsluiting gemeld');
    assert.match(rows[1], /^Binnenkort \| vr 15 jan 21:00 – ma 18 jan 05:00: \S+ → \S+ en 2 andere plekken, daarna nog 1 plek$/);
    // In that weekend itself.
    const then = lines(items, road, Date.parse('2027-01-14T11:00:00Z'));
    assert.match(then.find((r) => r.startsWith('Dit weekend')), /^Dit weekend \| za 16 – zo 17 jan \| \S+ → \S+ en 2 andere plekken \(vr 15 jan 21:00 – ma 18 jan 05:00\)$/);
  });

  it('both directions of one stretch are one place', () => {
    const items = [stretch('Noordeloos', 'Gorinchem', FROM, TO), stretch('Gorinchem', 'Noordeloos', FROM, TO)];
    assert.equal(lines(items, road)[1], 'Binnenkort | vr 15 jan 21:00 – ma 18 jan 05:00: Gorinchem–Noordeloos');
  });

  it('without an arrow: near which town, and which way when that is known', () => {
    const near = (id, props, d) => melding(id, 'N271 · Arcen', LONG, '2026-12-24T15:00:00Z', { road: 'N271', roadType: 'N', imp: 'rijbaan', woonplaats: 'Arcen', ...props }, d);
    const n271 = { kind: 'road', name: 'N271' };
    assert.equal(lines([near('a', {}, { to: 'Venlo' })], n271)[0], 'Vandaag | do 24 dec | bij Arcen richting Venlo (tot 16:00)');
    assert.equal(lines([near('b', {}, {})], n271)[0], 'Vandaag | do 24 dec | bij Arcen in één richting (tot 16:00)');
  });
});

describe('the agenda and the card count the same', () => {
  const data = loadFixtureData();
  const cardOf = (items, subject, now) => answer.answerFor(items, 'auto', { kind: 'window', ...time.timeWindowRange('vandaag', now) }, subject, now);

  it('many streets: the number of the card', () => {
    const twice = { ...street('Banneweg', LONG, '2027-02-05T15:00:00Z') };
    twice.f.properties.id = 'tweede melding';
    const items = [...['Banneweg', 'Eind', 'Haarstraat'].map(always), twice, melding('s', 'Banneweg, Dalem', LONG, '2027-02-05T15:00:00Z', { woonplaats: 'Dalem' })];
    const card = cardOf(items, gemeente, THU);
    assert.equal(card.closedCount, 4);
    assert.equal(lines(items)[0], `Vandaag t/m zondag | do 24 – zo 27 dec | ${card.closedCount} wegen dicht`);
  });

  it('shut or not today, on every road and gemeente of the fixture', () => {
    for (const file of fixtureFiles().filter((f) => /^(roads|gemeenten)\//.test(f))) {
      const { items } = readJson(file);
      const subject = file.startsWith('roads/') ? { kind: 'road', name: items[0]?.f.properties.road ?? '' } : { kind: 'gemeente', name: items[0]?.f.properties.gemeente ?? '' };
      const card = cardOf(items, subject, data.now);
      const [today] = agendaRows(items, 'auto', subject, data.now);
      const isShut = card.level === 'dicht' || card.level === 'rijbaan';
      assert.equal(today?.level === 'dicht' || today?.level === 'rijbaan', isShut, file);
    }
  });

  it('never more than four rows, never "vandaag" without a date', () => {
    for (const file of fixtureFiles().filter((f) => /^(roads|gemeenten)\//.test(f))) {
      const { items } = readJson(file);
      for (let day = 0; day < 8; day += 1) {
        const rows = agendaRows(items, 'auto', file.startsWith('roads/') ? road : gemeente, data.now + day * DAY);
        assert.ok(rows.length <= 4, file);
        for (const r of rows) if (r.id !== 'binnenkort') assert.match(`${r.label} ${r.date}`, /\d/, `${file}: ${r.label}`);
      }
    }
  });
});

describe('the block', () => {
  const rows = [
    { id: 'vandaag', label: 'Vandaag', date: 'do 24 dec', level: 'dicht', text: 'Banneweg <b> (tot 16:00)' },
    { id: 'binnenkort', label: 'Binnenkort', date: '', level: 'geen', text: 'geen andere afsluiting gemeld t/m za 23 jan' },
  ];

  it('a heading and a list of terms, escaped, with the level as a colour and not as the only sign', () => {
    const html = agendaBlock.renderAgenda(rows, 'Wanneer is de A27 dicht?');
    assert.match(html, /<h2 class="agenda__title" id="agenda-title">Wanneer is de A27 dicht\?<\/h2>/);
    assert.match(html, /<dt[^>]*>Vandaag <span class="agenda__date">do 24 dec<\/span><\/dt>/);
    assert.match(html, /Banneweg &lt;b&gt; \(tot 16:00\)/);
    assert.equal((html.match(/<dt/g) ?? []).length, 2);
    assert.doesNotMatch(html, /agenda__date"><\/span>/, 'no empty date');
    assert.equal(agendaBlock.renderAgenda([], 'x'), '');
  });

  it('the heading is the question people type', () => {
    assert.equal(agendaBlock.agendaTitle(road), 'Wanneer is de A27 dicht?');
    assert.equal(agendaBlock.agendaTitle(gemeente), 'Wegafsluitingen in Gorinchem');
    // The rows at a crossing are about the road before and after it too.
    assert.equal(agendaBlock.agendaTitle(road, 'auto', 'de Merwedebrug bij Gorinchem'), 'Afsluitingen op en rond de Merwedebrug bij Gorinchem');
    assert.equal(agendaBlock.agendaTitle(road, 'auto', 'de Coentunnel'), 'Afsluitingen in en rond de Coentunnel');
  });

  it('for lorries and bikes the heading says for whom', () => {
    assert.equal(agendaBlock.agendaTitle(road, 'vracht'), 'Wanneer is de A27 dicht voor vrachtverkeer?');
    assert.equal(agendaBlock.agendaTitle(gemeente, 'fiets'), 'Wegafsluitingen in Gorinchem voor fietsers');
  });

  it('a road and a place get one, a street page does not: its closure is the card', () => {
    const items = [street('Banneweg', LONG, '2027-02-05T15:00:00Z')];
    const html = agendaBlock.agendaHtml({ items, mode: 'auto', subject: gemeente, now: THU });
    assert.match(html, /^<h2 class="agenda__title"/);
    assert.match(html, /Banneweg/);
    assert.equal(agendaBlock.agendaHtml({ items, mode: 'auto', subject: { kind: 'straat', name: 'Banneweg' }, now: THU }), '');
    assert.equal(agendaBlock.agendaHtml({ items: [], mode: 'auto', subject: gemeente, now: THU }), '', 'nothing reported: the card says that');
  });
});
