/**
 * The embeddable map per gemeente (/kaartje/?gemeente=<slug>): what it shows and links to
 * (web/src/kaartje/model.ts). Design: docs/superpowers/specs/2026-12-21-gemeente-kaartje-design.md.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './helpers/src.mjs';

const m = await import(new URL('../src/kaartje/model.ts', import.meta.url).href);
const { slugFromQuery, widgetItems, labelFor, meldingHref, footerText, updatedLabel, countNow, SOON_DAYS } = m;

const NOW = Date.parse('2026-12-21T19:00:00Z');
const { verdictFor } = await import(new URL('../src/data/verdict.ts', import.meta.url).href);
const verdictNow = (it) => verdictFor(it.f.properties, 'auto', { periods: it.d.periods, now: NOW }).level;
// (verdictNow is 'geen' for the night closure below: outside its hours it hinders nobody.)
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

function item(id, startMs, endMs, extra = {}) {
  return {
    f: {
      type: 'Feature',
      // Shaped like the real Kerckelant melding of 21 Dec 2026 (NDW03_661879_62515).
      properties: { id, cat: 'afsluiting', sub: 'carriagewayClosures', sev: 1, title: `${id}, Werkendam`, roadType: 'lokaal', start: iso(startMs), end: endMs === null ? null : iso(endMs), closed: true, hind: 'D', prob: 'probable', imp: 'dicht', gemeente: 'Altena', ...extra },
      geometry: { type: 'Point', coordinates: [4.88, 51.81] },
    },
    d: null,
  };
}

describe('slugFromQuery', () => {
  it('reads a clean gemeente slug', () => {
    assert.equal(slugFromQuery('?gemeente=altena'), 'altena');
    assert.equal(slugFromQuery('?gemeente=sudwest-fryslan&x=1'), 'sudwest-fryslan');
  });

  it('refuses anything that is not a slug', () => {
    for (const q of ['', '?gemeente=', '?gemeente=../x', '?gemeente=Altena', '?gemeente=a%2Fb', `?gemeente=${'a'.repeat(81)}`]) {
      assert.equal(slugFromQuery(q), null, q);
    }
  });
});

describe('widgetItems', () => {
  const items = [
    item('nu', NOW - DAY, NOW + 10 * DAY),
    item('zonder-eind', NOW - DAY, null),
    item('binnenkort', NOW + 3 * DAY, NOW + 5 * DAY),
    item('later', NOW + (SOON_DAYS + 1) * DAY, NOW + 20 * DAY),
    item('voorbij', NOW - 5 * DAY, NOW - DAY),
  ];

  it('shows what applies now and what starts within 7 days, nothing else', () => {
    assert.equal(SOON_DAYS, 7);
    assert.deepEqual(widgetItems(items, NOW).map((f) => f.properties.id).sort(), ['binnenkort', 'nu', 'zonder-eind']);
  });

  it('leaves out what only concerns other traffic, as the gemeente page folds it away', () => {
    // 21 Dec 2026: the widget said "5 meldingen nu" for Altena while the page said 1; four were
    // for other traffic (a cycle path, lorries) and only showed as invisible dots.
    const fiets = item('fietspad', NOW - DAY, NOW + DAY, { veh: ['fiets'] });
    assert.deepEqual(widgetItems([fiets, items[0]], NOW).map((f) => f.properties.id), ['nu']);
  });

  it('draws what is coming lighter, with a verdict on what is on now', () => {
    const byId = new Map(widgetItems(items, NOW).map((f) => [f.properties.id, f]));
    assert.equal(byId.get('binnenkort').properties.v, 'nvt');
    assert.equal(byId.get('binnenkort').properties.soon, true);
    assert.notEqual(byId.get('nu').properties.v, 'nvt');
    assert.equal(byId.get('nu').properties.soon, undefined);
  });
});

describe('labelFor', () => {
  it('names what is closed and where, and until when', () => {
    const [f] = widgetItems([item('Kerckelant', NOW - DAY, Date.parse('2027-01-04T15:00:00Z'))], NOW);
    const label = labelFor(f);
    assert.equal(label.head, 'Weg dicht · Kerckelant, Werkendam');
    assert.match(label.when, /^tot ma 4 jan/);
  });

  it('names the year of an end that is far away', () => {
    // 24 Dec 2026: "tot vr 31 dec" for a closure until 31 December 2027; 209 of 1,024 closures read a year or more too early.
    const until = (end) => labelFor(widgetItems([item('Olympiaplein', NOW - DAY, Date.parse(end))], NOW)[0]).when;
    assert.equal(until('2027-12-31T22:59:00Z'), 'tot vr 31 dec 2027 23:59');
    assert.equal(until('2030-12-27T14:15:00Z'), 'tot vr 27 dec 2030 15:15');
    assert.equal(until('2027-06-12T15:00:00Z'), 'tot za 12 jun 17:00');
  });

  it('says until when what is on now lasts, not when the whole melding ends', () => {
    // Markt, Boxtel (24 Dec 2026): "Geen hinder" + "tot vr 1 jan" for a square that shut that same night;
    // 128 of the 2,567 labels that day, and 27 "Weg dicht" with an end that came too late.
    const hour = 3_600_000;
    const days = (first) => [0, 1, 2].map((i) => [iso(NOW + first * hour + i * DAY), iso(NOW + (first + 9) * hour + i * DAY)]);
    const labelOf = (first) => labelFor(widgetItems([{ ...item('Markt', NOW - DAY, NOW + 20 * DAY, { per: true }), d: { periods: days(first) } }], NOW)[0]);
    assert.deepEqual(labelOf(6), { head: 'Geen hinder · Markt, Werkendam', when: 'weg dicht vanaf di 22 dec 02:00' });
    assert.deepEqual(labelOf(-3), { head: 'Weg dicht · Markt, Werkendam', when: 'tot di 22 dec 02:00' });
    const lighterFirst = { ...item('Brailleweg', NOW - DAY, NOW + 20 * DAY, { per: true }), d: { tl: [[iso(NOW - DAY), iso(NOW + DAY), 'hinder'], [iso(NOW + DAY), iso(NOW + 20 * DAY), 'dicht']] } };
    assert.deepEqual(labelFor(widgetItems([lighterFirst], NOW)[0]), { head: 'Doorrijden mogelijk · Brailleweg, Werkendam', when: 'weg dicht vanaf di 22 dec 20:00' });
    // Lighter work that never shuts the road keeps the time of what is on now.
    const light = { ...item('Dorpsstraat', NOW - DAY, NOW + 20 * DAY, { per: true, imp: 'hinder' }), d: { periods: days(-3) } };
    assert.deepEqual(labelFor(widgetItems([light], NOW)[0]), { head: 'Doorrijden mogelijk · Dorpsstraat, Werkendam', when: 'tot di 22 dec 02:00' });
  });

  it('says from when for what is coming', () => {
    const [f] = widgetItems([item('Hoefstraat', Date.parse('2026-12-24T07:00:00Z'), Date.parse('2026-12-30T16:00:00Z'))], NOW);
    assert.match(labelFor(f).when, /^vanaf do 24 dec/);
  });
});

describe('night closures outside their hours (review, 21 Dec 2026)', () => {
  // A closure only at night: by day the map draws it faded, so label and count must agree.
  const night = {
    ...item('Nachtwerk', NOW - DAY, NOW + 5 * DAY, { per: true }),
    d: { periods: [[iso(NOW + 3 * 3_600_000), iso(NOW + 9 * 3_600_000)]] },
  };

  it('labels it with what it is right now, as the map colours it', () => {
    const [f] = widgetItems([night], NOW);
    assert.equal(f.properties.v, verdictNow(night));
    assert.doesNotMatch(labelFor(f).head, /^Weg dicht/);
  });

  it('does not count it as on now', () => {
    const shown = widgetItems([night, item('nu', NOW - DAY, NOW + DAY)], NOW);
    assert.equal(countNow(shown), 1);
  });
});

describe('links and footer', () => {
  it('links a melding to its place on the gemeente page', () => {
    assert.equal(meldingHref('altena', 'NDW01_abc'), 'https://www.wegwerkzaamhedennederland.nl/gemeente/altena/#melding=NDW01_abc');
  });

  it('says how many roads are closed now', () => {
    assert.equal(footerText(0, '19:47'), 'Geen afsluitingen nu · bijgewerkt 19:47');
    assert.equal(footerText(1, '19:47'), '1 melding nu · bijgewerkt 19:47');
    assert.equal(footerText(3, '19:47'), '3 meldingen nu · bijgewerkt 19:47');
  });

  it('leaves the time out when it is not known', () => {
    assert.equal(footerText(3, null), '3 meldingen nu');
  });

  it('names the day once the data is not from today, in Dutch time', () => {
    assert.equal(updatedLabel('2026-12-21T18:47:00Z', NOW), '19:47');
    assert.match(updatedLabel('2026-12-19T23:27:00Z', NOW), /^zo 20 dec,? 00:27$/);
    assert.equal(updatedLabel(undefined, NOW), null);
    assert.equal(updatedLabel('onzin', NOW), null);
  });
});
