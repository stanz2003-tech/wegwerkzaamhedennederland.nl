/**
 * "What's happening" (scripts/lib/notice-facts.mjs): the facts of the closures that matter most, as
 * text in the HTML of an area, town or road page. Ported on 21 Dec 2026 from the Dutch sister site,
 * where after the December 2026 core update a place page told Google only "<street> · road closed
 * until Thu 24 Dec" while the data also held what, since when, the expected delay and the diversion.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FACTS_MAX, factsTitle, noticeFactsHtml, safeSummary, selectFactItems } from '../scripts/lib/notice-facts.mjs';
import { loadSnapshotModules } from '../scripts/lib/snapshot.mjs';

const mods = await loadSnapshotModules();
const NOW = Date.parse('2026-12-21T12:00:00Z'); // Monday 21 December 2026, 12:00 in London
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const names = (html) => [...html.matchAll(/<h3 class="notice-facts__name">(.*?)<\/h3>/g)].map((m) => m[1]);
const block = (items) => noticeFactsHtml(items, { mods, now: NOW, title: 'x', asOf: 'x' });

let seq = 0;
function item(props = {}, detail = {}) {
  seq += 1;
  // The place of a notice is the place its title ends in, as the pipeline writes it.
  const place = (props.title ?? '').includes(', ') ? props.title.split(', ').at(-1) : 'Leeds';
  return {
    f: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-1.58, 53.8] },
      properties: {
        id: `T${seq}`,
        cat: 'afsluiting',
        sub: 'roadClosed',
        title: 'Kirkstall Road, Leeds',
        gemeente: place,
        woonplaats: place,
        start: '2026-12-10T08:00:00Z',
        end: '2026-12-24T16:00:00Z',
        closed: true,
        imp: 'dicht',
        src: 'Leeds City Council',
        ...props,
      },
    },
    d: { id: `T${seq}`, src: 'Leeds City Council', ...detail },
  };
}

describe('safeSummary: one short sentence of the promoter\'s own words, never a name or a number', () => {
  it('keeps the first sentence when it says what the work is', () => {
    assert.equal(safeSummary('Carriageway resurfacing.\nWorks will be carried out in phases.'), 'Carriageway resurfacing');
    assert.equal(safeSummary('replace gas main in the footway'), 'Replace gas main in the footway');
  });

  it('drops contact lines, names, phone numbers, e-mail and links', () => {
    assert.equal(safeSummary('For enquiries call 0800 123 4567'), null);
    assert.equal(safeSummary('Repair works, contact the site manager'), null);
    assert.equal(safeSummary('Gas repair, see example.org'), null);
    assert.equal(safeSummary('Water main repair for Mr Smith'), null, 'a name we cannot tell from a person');
    assert.equal(safeSummary('Repair works, ref 0113 222 4444'), null);
  });

  it('drops text that does not say what the work is, and long text', () => {
    assert.equal(safeSummary('See attached plan'), null);
    assert.equal(safeSummary(`Resurfacing ${'and more '.repeat(20)}`), null);
  });
});

describe('selectFactItems: the closures that matter for a car, worst first', () => {
  it('closures before one-way closures before delays; nothing that starts more than a week ahead', () => {
    const hinder = item({ title: 'Headingley Lane, Leeds', imp: 'hinder', closed: false, sub: 'laneClosures' });
    const closed = item({ title: 'Kirkstall Road, Leeds' });
    const later = item({ title: 'Roundhay Road, Leeds', start: '2027-01-20T08:00:00Z', end: '2027-01-30T16:00:00Z' });
    const picked = selectFactItems([hinder, closed, later], { mods, now: NOW }).map((x) => x.f.properties.title);
    assert.deepEqual(picked, ['Kirkstall Road, Leeds', 'Headingley Lane, Leeds']);
    assert.ok(FACTS_MAX >= 3 && FACTS_MAX <= 6);
  });
});

describe('noticeFactsHtml: what, when, delay, diversion and who, as text', () => {
  it('a closure with its facts in English', () => {
    const it0 = item({}, { desc: 'Carriageway resurfacing.', delay: 'betweenTenMinutesAndThirtyMinutes', detour: 'Diversion via Abbey Road and Bridge Road.', street: 'Kirkstall Road' });
    const t = text(block([it0]));
    assert.match(t, /^x The main closures for drivers, as of x\. Every notice is in the list above\./);
    assert.match(t, /Kirkstall Road, Leeds/);
    assert.match(t, /What Carriageway resurfacing/);
    assert.match(t, /When since Thu 10 Dec 08:00, until Thu 24 Dec 16:00/);
    assert.match(t, /Delay 10 to 30 minutes expected/);
    assert.match(t, /Diversion Diversion via Abbey Road and Bridge Road\./);
    assert.match(t, /Reported by Leeds City Council/);
  });

  it('a closure still to come says "from", one without an end says so', () => {
    const t = text(block([item({ start: '2026-12-23T08:00:00Z', end: undefined })]));
    assert.match(t, /When from Wed 23 Dec 08:00, no end date given/);
  });

  // 21 Dec 2026, test build: Kent's date-only permits read "since Mon 21 Dec 00:00, until Wed 23 Dec
  // 00:00" for works that run to the end of Tue 22 Dec. A London midnight is never printed as 00:00
  // (data/words.ts isLondonMidnight).
  it('a date-only permit names days, and its last day, never "00:00"', () => {
    const t = text(block([item({ start: '2026-12-21T00:00:00Z', end: '2026-12-23T00:00:00Z' })]));
    assert.match(t, /When since Mon 21 Dec, until the end of Tue 22 Dec/);
    assert.doesNotMatch(t, /00:00/);
  });

  it('a diversion line on the map gets the link, without a told route the general sentence', () => {
    const html = block([item({}, { detourGeom: [[-1.58, 53.8], [-1.6, 53.81]] })]);
    assert.match(text(html), /Diversion A diversion route has been set up\. Diversion in Google Maps/);
    assert.match(html, /rel="nofollow noopener noreferrer" target="_blank">Diversion in Google Maps<\/a>/);
  });

  it('names a notice by its street, never by the free text of its title (names below are made up)', () => {
    assert.deepEqual(names(block([item({ title: 'Excavation for John Smith, call 07700 900123', woonplaats: 'Leeds', gemeente: 'Leeds' })])), ['Leeds']);
    assert.deepEqual(names(block([item({ title: 'Excavation for John Smith', woonplaats: 'Leeds', gemeente: 'Leeds' }, { street: 'Kirkstall Road' })])), ['Kirkstall Road, Leeds']);
    assert.deepEqual(names(block([item({ title: 'Lane closure works', road: 'M25', woonplaats: 'Sevenoaks', gemeente: 'Sevenoaks' })])), ['Lane closure works, Sevenoaks']);
  });

  it('one project on several streets is one entry that names the streets', () => {
    const same = (street) => item({ title: `${street}, Leeds` }, { desc: 'Fibre installation', src: 'Openreach', street });
    const html = block(['Abbey Road', 'Bridge Road', 'Canal Road', 'Dale Road', 'Elm Road'].map(same));
    assert.deepEqual(names(html), ['Abbey Road, Bridge Road, Canal Road, Dale Road and 1 more street']);
  });

  it('never the promoter\'s contact lines, and the title is escaped', () => {
    const html = block([item({ title: '<b>Market</b>, Leeds' }, { desc: 'Jane Doe | 0113 263 1101 | jane@example.co.uk' })]);
    assert.doesNotMatch(html, /Jane|263 1101|example/);
    assert.match(html, /&lt;b&gt;Market&lt;\/b&gt;, Leeds/);
  });

  it('nothing to tell: no block at all', () => {
    assert.equal(block([]), '');
    assert.equal(block([item({ cat: 'evenement', imp: 'geen', closed: false })]), '');
  });
});

describe('factsTitle', () => {
  it('names the place or road the way the page does', () => {
    assert.equal(factsTitle({ kind: 'road', name: 'M25' }), "What's happening on the M25");
    assert.equal(factsTitle({ kind: 'gemeente', name: 'Leeds' }), "What's happening in Leeds");
    assert.equal(factsTitle({ kind: 'woonplaats', name: 'Otley' }), "What's happening in Otley");
  });
});
