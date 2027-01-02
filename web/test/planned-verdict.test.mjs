/**
 * A closure that has yet to start is a closure (2026-12-24). Rows under "Gepland" were judged at
 * the moment of reading, so a weekend closure with working hours said "Geen hinder · buiten
 * werktijden" in green: 158 planned rows on 113 of 321 gemeente pages, New Year events that began
 * within the week among them. Live that day on the Van Brienenoordbrug page: "Geen hinder · A16,
 * Rotterdam · Afsluiting · begint 15 januari 2027".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { entityFile, entityList, forecast, listItem, uiDetail } from './helpers/src.mjs';

const NOW = Date.parse('2026-12-24T11:00:00Z');
const HOUR = 3_600_000;

function item(props = {}, d = {}) {
  const p = {
    id: 'P1', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 4, title: 'Weg bij de A16, Rotterdam', gemeente: 'Rotterdam',
    start: '2027-01-15T20:00:00Z', end: '2027-01-25T04:00:00Z', closed: true, imp: 'dicht', per: true, src: 'Gemeente Rotterdam', ...props,
  };
  return { f: { type: 'Feature', geometry: { type: 'Point', coordinates: [4.54, 51.9] }, properties: p }, d: { id: p.id, src: p.src, upd: '2026-12-01T00:00:00Z', ...d } };
}
const weekends = item({}, { periods: [['2027-01-15T20:00:00Z', '2027-01-18T04:00:00Z'], ['2027-01-22T20:00:00Z', '2027-01-25T04:00:00Z']] });
/** Two weeks of preparation with the lane closed, then a weekend with the road shut. */
const phases = item({ imp: 'dicht' }, {
  tl: [['2027-01-04T06:00Z', '2027-01-15T20:00Z', 'hinder'], ['2027-01-15T20:00Z', '2027-01-18T04:00Z', 'dicht']],
});
phases.f.properties.start = '2027-01-04T06:00:00Z';
phases.f.properties.end = '2027-01-18T04:00:00Z';

const opts = (it, extra = {}) => ({ at: NOW, details: new Map([[it.f.properties.id, it.d]]), ...extra });
const row = (it) => entityFile.indexItemFromFeature(it.f, NOW);

describe('a planned measure is judged over its own run', () => {
  it('a closure with working hours reads "Weg dicht", also weeks before it starts', () => {
    const v = entityList.rowVerdict(row(weekends), NOW, opts(weekends));
    assert.equal(v.level, 'dicht');
    assert.doesNotMatch(v.detail ?? '', /buiten werktijden/);
    const html = entityList.renderSectionsHtml([{ title: 'Gepland (komende 30 dagen)', items: [row(weekends)] }], NOW, opts(weekends)).html;
    assert.match(html, /data-verdict="dicht"/);
    assert.doesNotMatch(html, /Geen hinder/);
    // The row still says when it starts, counted from now.
    assert.match(html, /begint/);
  });

  it('the heaviest phase to come decides, not the first one', () => {
    assert.equal(entityList.rowVerdict(row(phases), NOW, opts(phases)).level, 'dicht');
  });

  it('a run that starts lighter names the start of the closure too', () => {
    // Wilgenlaan, Oud-Alblas (24 Dec 2026): "Weg dicht · begint ma 4 jan", while it shut on the 18th.
    const rowText = (it, extra = {}) => entityList.renderSectionsHtml([{ title: 'Gepland', items: [row(it)] }], NOW, opts(it, extra)).html.replace(/<[^>]+>/g, ' ');
    assert.match(rowText(phases), /begint 4 januari 2027, weg dicht vanaf vr 15 jan 21:00/);
    const market = item({ start: '2027-01-08T08:00:00Z', end: '2027-01-30T16:00:00Z' }, { periods: [['2027-01-09T04:00:00Z', '2027-01-09T16:00:00Z'], ['2027-01-16T04:00:00Z', '2027-01-16T16:00:00Z']] });
    assert.match(rowText(market), /begint 8 januari 2027, weg dicht vanaf za 9 jan 05:00/);
    assert.doesNotMatch(rowText(weekends), /vanaf/, 'shut from its first hour: one start');
    assert.doesNotMatch(rowText(item({ imp: 'hinder', closed: false }, phases.d)), /mogelijk vanaf/, 'only a closure needs it');
  });

  it('one that runs already but shuts the road later says from when', () => {
    // Oude Galgenstraat, Sint Jansteen (24 Dec 2026): runs since October, shut from 18 January to 19 March.
    const started = item({ start: '2026-10-12T05:00:00Z', end: '2027-03-19T15:00:00Z' }, { periods: [['2027-01-18T06:00:00Z', '2027-03-19T15:00:00Z']] });
    const text = (it, extra = {}) => entityList.renderSectionsHtml([{ title: 'Nu actief', items: [row(it)] }], NOW, opts(it, extra)).html.replace(/<[^>]+>/g, ' ');
    assert.match(text(started), /weg dicht vanaf ma 18 jan 07:00/);
    const shutNow = item({ start: '2026-10-12T05:00:00Z', end: '2027-03-19T15:00:00Z' });
    assert.doesNotMatch(text(shutNow), /dicht vanaf/, 'shut already');
    // Every night: "Geen hinder · buiten werktijden (21:00–05:00)" never said what happens in those hours.
    const nights = Array.from({ length: 60 }, (_, i) => [new Date(Date.parse('2026-12-01T20:00:00Z') + i * 24 * HOUR).toISOString(), new Date(Date.parse('2026-12-02T04:00:00Z') + i * 24 * HOUR).toISOString()]);
    const nightly = item({ start: '2026-12-01T20:00:00Z', end: nights.at(-1)[1] }, { periods: nights });
    assert.match(text(nightly), /weg dicht elke nacht 21:00–05:00 +· +tot en met/);
    assert.doesNotMatch(text(nightly), /buiten werktijden/, 'its hours are said once');
    // Emerparklaan, Breda: hours of lighter work in the pill, and a day on which the road is shut.
    const lighter = item({ start: '2026-12-21T08:00:00Z', end: '2027-01-08T15:00:00Z' }, { tl: [['2026-12-21T08:00Z', '2026-12-21T15:00Z', 'hinder'], ['2026-12-28T08:00Z', '2026-12-28T15:00Z', 'hinder'], ['2027-01-08T08:00Z', '2027-01-08T15:00Z', 'dicht']] });
    assert.match(text(lighter), /weg dicht vanaf vr 8 jan 09:00/);
    // The panel of the map gives no run of its own: a planned row must not name its start twice.
    const model = listItem.modelFromFeature(weekends.f);
    assert.doesNotMatch(listItem.renderListItem(model, NOW, { periods: weekends.d.periods }).replace(/<[^>]+>/g, ' '), /dicht vanaf/);
  });

  it('the line that names a closure to come is never cut off', () => {
    // On a phone it ended in "begint 11 januari 2027, weg dicht vana…" (24 Dec 2026).
    const html = (it) => entityList.renderSectionsHtml([{ title: 'Nu actief', items: [row(it)] }], NOW, opts(it)).html;
    const later = item({ start: '2026-10-12T05:00:00Z', end: '2027-03-19T15:00:00Z' }, { periods: [['2027-01-18T06:00:00Z', '2027-03-19T15:00:00Z']] });
    assert.match(html(later), /class="item__facts item__facts--wrap"/);
    const shutNow = item({ start: '2026-10-12T05:00:00Z', end: '2027-03-19T15:00:00Z' });
    assert.match(html(shutNow), /class="item__facts"/, 'every other row keeps to one line');
    const css = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');
    assert.match(css, /\.item__facts--wrap \{[^}]*white-space: normal/);
  });

  it('a closure with fixed hours is named with them, first on the line', () => {
    // The second line of a row is cut off on a phone after some forty signs: "tot en met ma 26 okt,
    // weg dicht vanaf …" lost the closure in 29 of 41 rows, and its hours in all of them (24 Dec 2026).
    const text = (it) => entityList.renderSectionsHtml([{ title: 'Nu actief', items: [row(it)] }], NOW, opts(it)).html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const every = (first, hours, days) => days.map((n) => [new Date(Date.parse(first) + n * 24 * HOUR).toISOString(), new Date(Date.parse(first) + n * 24 * HOUR + hours * HOUR).toISOString()]);
    // Visserijkade, Vlissingen: on Thursdays from 8 to 10, for years.
    const thursdays = every('2026-12-31T07:00:00Z', 2, Array.from({ length: 12 }, (_, i) => i * 7));
    const weekly = item({ start: '2025-01-02T07:00:00Z', end: '2034-12-28T09:00:00Z' }, { periods: thursdays });
    assert.match(text(weekly), /weg dicht do 08:00–10:00 · langdurig · tot 28 december 2034/);
    // Vestdijk, Eindhoven: the first working day is still to come, later than the rhythm of the days.
    const workdays = every('2027-01-04T08:00:00Z', 7, [0, 1, 2, 3, 4, 7, 8]);
    const later = item({ start: '2026-12-14T08:00:00Z', end: '2027-01-12T15:00:00Z' }, { periods: workdays });
    assert.match(text(later), /weg dicht vanaf ma 4 jan, ma–vr 09:00–16:00 · tot en met/);
    // Hours that also cover lighter work say nothing about the closure alone.
    const mixed = item({ start: '2026-12-14T08:00:00Z', end: '2027-01-12T15:00:00Z' }, { periods: workdays, tl: workdays.map(([s, e], i) => [s, e, i < 3 ? 'hinder' : 'dicht']) });
    assert.match(text(mixed), /weg dicht vanaf do 7 jan 09:00/);
  });

  it('one that is about cyclists now and shuts the road for everyone later says from when', () => {
    // Lunetstraat, Breda: "Geldt niet voor auto's · tot 25 mei 2029", while the road shuts on 23 January.
    const path = item({ start: '2026-12-01T06:00:00Z', end: '2029-05-25T15:00:00Z', imp: 'dicht', per: undefined }, { tl: [['2026-12-01T06:00Z', '2027-01-23T06:00Z', 'dicht', ['bicycle']], ['2027-01-23T06:00Z', '2027-02-01T06:00Z', 'dicht'], ['2027-02-01T06:00Z', '2029-05-25T15:00Z', 'dicht', ['bicycle']]] });
    const text = (it) => entityList.renderSectionsHtml([{ title: 'Nu actief', items: [row(it)] }], NOW, opts(it)).html.replace(/<[^>]+>/g, ' ');
    assert.match(text(path), /Geldt niet voor auto/);
    // "weg dicht vanaf za 23 jan 07:00 · alleen voor fietsers" read as a closure for cyclists only.
    assert.match(text(path).replace(/\s+/g, ' '), /weg dicht vanaf za 23 jan 07:00 · nu alleen voor /);
    const never = item({ start: '2026-12-01T06:00:00Z', end: '2029-05-25T15:00:00Z', veh: ['bicycle'], per: undefined }, { tl: [['2026-12-01T06:00Z', '2029-05-25T15:00Z', 'dicht', ['bicycle']]] });
    assert.doesNotMatch(text(never), /dicht vanaf/);
  });

  it('a light measure stays light, and one that never bites stays "Geen hinder"', () => {
    const light = item({ imp: 'hinder', closed: false }, weekends.d);
    assert.equal(entityList.rowVerdict(row(light), NOW, opts(light)).level, 'hinder');
    const none = item({ imp: 'geen', closed: false }, weekends.d);
    assert.equal(entityList.rowVerdict(row(none), NOW, opts(none)).level, 'geen');
  });

  it('working times that are not known past a date do not turn a light measure into "onbekend"', () => {
    const known = item({ imp: 'hinder', closed: false, end: '2027-06-01T00:00:00Z' }, { tl: [['2027-01-15T20:00Z', '2027-01-18T04:00Z', 'hinder']], tlTo: '2027-02-18T00:00:00Z' });
    assert.equal(entityList.rowVerdict(row(known), NOW, opts(known)).level, 'hinder');
  });

  it('a measure that runs now, and a picked day, are judged as before', () => {
    const running = item({ start: '2026-12-20T20:00:00Z' }, { periods: [['2026-12-23T20:00:00Z', '2026-12-24T04:00:00Z'], ['2026-12-28T20:00:00Z', '2026-12-29T04:00:00Z']] });
    assert.equal(entityList.rowVerdict(row(running), NOW, opts(running)).level, 'geen');
    const day = { from: Date.parse('2027-01-19T23:00:00Z'), to: Date.parse('2027-01-20T22:59:59Z') };
    assert.equal(entityList.rowVerdict(row(weekends), NOW, { ...opts(weekends), window: day }).level, 'geen');
  });

  it('data/forecast.ts aheadWindow: null once it runs, else start to end, no further than what is known', () => {
    assert.equal(forecast.aheadWindow({ start: '2026-12-20T20:00:00Z', end: null }, NOW), null);
    assert.deepEqual(forecast.aheadWindow(weekends.f.properties, NOW), { from: Date.parse('2027-01-15T20:00:00Z'), to: Date.parse('2027-01-25T04:00:00Z') });
    const open = forecast.aheadWindow({ start: '2027-01-15T20:00:00Z', end: null }, NOW);
    assert.ok(open.to > open.from + 24 * HOUR && Number.isFinite(open.to));
    assert.equal(forecast.aheadWindow({ start: '2027-01-15T20:00:00Z', end: '2027-06-01T00:00:00Z' }, NOW, '2027-02-18T00:00:00Z').to, Date.parse('2027-02-18T00:00:00Z') - 1);
  });

  it('the small map on the page paints the same verdict as the row', () => {
    // The same function decides the stretch for both (ui/entity-row.ts), so neither can drift.
    const text = readFileSync(new URL('../src/pages/entity-page.ts', import.meta.url), 'utf8');
    assert.match(text, /judgedStretch\(it, now, questionOf\(state\)\)/);
  });
});

describe('the row component', () => {
  it('takes the stretch to judge apart from the moment the "when" counts from', () => {
    const m = listItem.modelFromIndexItem(row(weekends));
    const judge = forecast.aheadWindow(weekends.f.properties, NOW);
    const html = listItem.renderListItem(m, NOW, { periods: weekends.d.periods, at: NOW, judge });
    assert.match(html, /data-verdict="dicht"/);
    assert.match(html, /begint/);
  });
});

describe('the map card of a planned measure', () => {
  const cb = { onBack() {}, onShare() {}, onRetry() {} };
  function banner(it, extra = {}) {
    const root = { innerHTML: '', querySelector: () => null };
    uiDetail.renderDetail(root, { props: it.f.properties, center: [4.54, 51.9], detail: it.d, loading: false, error: false, mode: 'auto', ...extra }, NOW, cb);
    return /<div class="vbanner[\s\S]*?<\/div>/.exec(root.innerHTML)?.[0] ?? '';
  }

  it('says what it will be, that it has not started and when it does; never "Geen hinder"', () => {
    const b = banner(weekends);
    assert.match(b, /vbanner--dicht/);
    assert.match(b, /class="vbanner__kicker">Nog niet begonnen</);
    assert.match(b, /begint vr 15 jan/);
    assert.doesNotMatch(b, /Geen hinder|buiten werktijden/);
  });

  it('a run that starts lighter names the start of the closure too', () => {
    assert.match(banner(phases), /begint ma 4 jan 07:00, weg dicht vanaf vr 15 jan 21:00/);
    assert.doesNotMatch(banner(weekends), /vanaf/);
  });

  it('for a chosen moment before the start it names that moment too', () => {
    assert.match(banner(weekends, { at: Date.parse('2027-01-10T11:00:00Z') }), /zo 10 jan 12:00 · Nog niet begonnen</);
  });

  it('once it runs the asked moment decides, as before', () => {
    const running = item({ start: '2026-12-20T20:00:00Z' }, { periods: [['2026-12-23T20:00:00Z', '2026-12-24T04:00:00Z'], ['2026-12-28T20:00:00Z', '2026-12-29T04:00:00Z']] });
    const b = banner(running);
    assert.match(b, /vbanner--geen/);
    assert.doesNotMatch(b, /Nog niet begonnen/);
  });
});
