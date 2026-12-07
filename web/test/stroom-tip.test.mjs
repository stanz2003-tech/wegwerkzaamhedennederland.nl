/**
 * ui/stroom-tip.ts: the small card under the map on place and road pages that names the cheapest
 * hour for electricity and links to Stan's other site, stroomprijzenperuur.nl (added 2026-12-07).
 * The numbers come from that site's open feed (/api/v1/prices-hourly.json); when the feed is
 * missing or malformed the card keeps its static text, which holds no numbers.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { stroomTip } from './helpers/src.mjs';

const H = 3_600_000;

/** One price per hour from `startIso`, allIn in EUR/kWh (the feed's shape, cut down). */
function day(date, startIso, allIns) {
  const t0 = Date.parse(startIso);
  return {
    date,
    resolution: 'PT1H',
    prices: allIns.map((allIn, i) => ({
      start: new Date(t0 + i * H).toISOString(),
      end: new Date(t0 + (i + 1) * H).toISOString(),
      market: allIn - 0.11,
      allIn,
    })),
  };
}

/** 24 hours at 0.40 with one cheaper hour at `cheapIndex`. */
function flatDay(date, startIso, cheapIndex, cheap = 0.2) {
  return day(date, startIso, Array.from({ length: 24 }, (_, i) => (i === cheapIndex ? cheap : 0.4)));
}

const SUPPLIERS = [
  { id: 'a', name: 'A', markupInclVat: 0.01 },
  { id: 'b', name: 'B', markupInclVat: 0.03 },
];

/** 7 Dec 2026 starts at 23:00 UTC on 6 Dec (Amsterdam is UTC+1 in winter). */
const TODAY = '2026-12-07';
const TODAY_START = '2026-12-06T23:00:00Z';
const TOMORROW = '2026-12-08';
const TOMORROW_START = '2026-12-07T23:00:00Z';

/** An Amsterdam wall-clock time on 7 Dec 2026 as epoch ms. */
const at = (hh, mm = 0) => Date.parse(`2026-12-07T${String(hh - 1).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);

describe('cheapest hour for electricity (ui/stroom-tip.ts)', () => {
  it('names the cheapest hour still to come today, with the average supplier markup added', () => {
    const feed = { suppliers: SUPPLIERS, today: flatDay(TODAY, TODAY_START, 14), tomorrow: null };
    const tip = stroomTip.tipFor(feed, at(9));
    assert.equal(tip.headline, 'Stroom is vandaag het goedkoopst van 14:00 tot 15:00: € 0,22 per kWh');
    assert.equal(tip.href, 'https://www.stroomprijzenperuur.nl/');
  });

  it('skips hours that are over: a cheap hour this morning does not count in the afternoon', () => {
    const today = day(TODAY, TODAY_START, Array.from({ length: 24 }, (_, i) => (i === 4 ? 0.1 : i === 20 ? 0.3 : 0.4)));
    const tip = stroomTip.tipFor({ suppliers: SUPPLIERS, today, tomorrow: null }, at(15));
    assert.match(tip.headline, /^Stroom is vandaag het goedkoopst van 20:00 tot 21:00/);
  });

  it('says "nu" while the cheapest hour is running', () => {
    const tip = stroomTip.tipFor({ suppliers: SUPPLIERS, today: flatDay(TODAY, TODAY_START, 14), tomorrow: null }, at(14, 30));
    assert.match(tip.headline, /^Stroom is nu het goedkoopst van 14:00 tot 15:00/);
  });

  it('looks into tomorrow once those prices are known, and says "vannacht" for a night hour', () => {
    const feed = { suppliers: SUPPLIERS, today: flatDay(TODAY, TODAY_START, 2), tomorrow: flatDay(TOMORROW, TOMORROW_START, 3, 0.15) };
    const tip = stroomTip.tipFor(feed, at(20));
    assert.equal(tip.headline, 'Stroom is vannacht het goedkoopst van 03:00 tot 04:00: € 0,17 per kWh');
    assert.equal(tip.href, 'https://www.stroomprijzenperuur.nl/morgen/', 'an hour of tomorrow links to the page with tomorrow');
  });

  it('says "morgennacht", not "vannacht", for tomorrow night seen from the small hours of today', () => {
    // Review 2026-12-07: at 01:00 a night hour of the next date is a day away, not tonight.
    const feed = { suppliers: SUPPLIERS, today: flatDay(TODAY, TODAY_START, 22), tomorrow: flatDay(TOMORROW, TOMORROW_START, 3, 0.1) };
    assert.match(stroomTip.tipFor(feed, at(1)).headline, /^Stroom is morgennacht het goedkoopst van 03:00 tot 04:00/);
  });

  it('says "morgen" for a daytime hour of tomorrow', () => {
    const feed = { suppliers: SUPPLIERS, today: flatDay(TODAY, TODAY_START, 2), tomorrow: flatDay(TOMORROW, TOMORROW_START, 13, 0.1) };
    assert.match(stroomTip.tipFor(feed, at(16)).headline, /^Stroom is morgen het goedkoopst van 13:00 tot 14:00/);
  });

  it('takes the earliest hour when two hours cost the same', () => {
    const today = day(TODAY, TODAY_START, Array.from({ length: 24 }, (_, i) => (i === 12 || i === 15 ? 0.2 : 0.4)));
    assert.match(stroomTip.tipFor({ suppliers: SUPPLIERS, today, tomorrow: null }, at(8)).headline, /van 12:00 tot 13:00/);
  });

  it('writes a price below zero with a minus sign', () => {
    const today = flatDay(TODAY, TODAY_START, 13, -0.06);
    assert.match(stroomTip.tipFor({ suppliers: SUPPLIERS, today, tomorrow: null }, at(8)).headline, /: € -0,04 per kWh$/);
  });

  it('leaves the markup out when the feed lists no suppliers', () => {
    const tip = stroomTip.tipFor({ today: flatDay(TODAY, TODAY_START, 14), tomorrow: null }, at(9));
    assert.match(tip.headline, /: € 0,20 per kWh$/);
  });

  it('gives no tip for a feed it cannot trust, so the card keeps its static text', () => {
    const now = at(9);
    assert.equal(stroomTip.tipFor(null, now), null);
    assert.equal(stroomTip.tipFor('<html>', now), null);
    assert.equal(stroomTip.tipFor({}, now), null);
    assert.equal(stroomTip.tipFor({ today: { prices: 'x' } }, now), null);
    assert.equal(stroomTip.tipFor({ today: { prices: [{ start: 'nope', end: 'nope', allIn: 0.2 }] } }, now), null);
    assert.equal(stroomTip.tipFor({ today: { prices: [{ start: TODAY_START, end: TOMORROW_START, allIn: '0.2' }] } }, now), null);
    assert.equal(stroomTip.tipFor({ today: { prices: [{ start: TODAY_START, end: TOMORROW_START, allIn: 99 }] } }, now), null, 'an absurd price is not shown');
  });

  it('gives no tip when every hour in the feed is over (a feed that stopped updating)', () => {
    const yesterday = flatDay('2026-12-06', '2026-12-05T23:00:00Z', 3);
    assert.equal(stroomTip.tipFor({ suppliers: SUPPLIERS, today: yesterday, tomorrow: null }, at(9)), null);
  });
});

describe('the card in the pages', () => {
  const partial = readFileSync(new URL('../templates/partials/stroom-tip.html', import.meta.url), 'utf8');

  it('works without the feed: a link with text that holds no numbers', () => {
    assert.match(partial, /href="https:\/\/www\.stroomprijzenperuur\.nl\/"/);
    assert.match(partial, /data-stroom-tip-headline>Wanneer is stroom vandaag het goedkoopst\?</);
    assert.doesNotMatch(partial, /\d{2}:\d{2}|€/, 'no time or price in the HTML: the script fills those in');
  });

  it('opens the other site in a new tab, keeps the referrer and passes no ranking', () => {
    assert.match(partial, /target="_blank"/);
    assert.match(partial, /rel="noopener nofollow"/);
    assert.doesNotMatch(partial, /noreferrer/, 'the other site must see that the visitor came from here');
    assert.match(partial, /<span class="sr-only">\(opent in een nieuw tabblad\)<\/span>/, 'a screen reader hears that a new tab opens');
  });

  it('fetches the feed without cookies and without telling which page the visitor reads (privacy text)', () => {
    const src = readFileSync(new URL('../src/ui/stroom-tip.ts', import.meta.url), 'utf8');
    assert.match(src, /credentials: 'omit'/);
    assert.match(src, /referrerPolicy: 'no-referrer'/);
  });

  // First tried under the list (2026-12-07): on /plaats/utrecht/ that put it 11,000 px down.
  // In the map column it stays in view next to the list on a wide screen (the column is sticky)
  // and sits between map and list on a phone.
  it('sits in the map column under the map on place and road pages, never above the answer', () => {
    for (const name of ['place', 'road']) {
      const html = readFileSync(new URL(`../templates/${name}.html`, import.meta.url), 'utf8');
      const tip = html.indexOf('<!-- @stroom-tip -->');
      assert.equal(html.split('<!-- @stroom-tip -->').length, 2, `${name}.html has the card once`);
      assert.ok(tip > html.indexOf('id="entity-forecast"'), `${name}.html: under the answer`);
      assert.ok(tip > html.indexOf('id="entity-map-link"'), `${name}.html: under the map and its button`);
      assert.ok(tip < html.indexOf('class="ad-row"'), `${name}.html: inside the map column, before the list and its ads`);
    }
  });
});
