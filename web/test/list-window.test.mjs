/**
 * Regression tests for the window semantics of the four data-driven list pages
 * (/afsluitingen/, /files/, /vandaag/, /dit-weekend/).
 *
 * Before this, every page counted "overlaps the window" as "nu actief", so /dit-weekend/
 * reported 4.544 meldingen as active for a weekend — nearly all of them years-long measures
 * that merely cross Friday 20:00. These tests pin down the split (`groupByWindow` against the
 * *calendar* bounds of the window from `LIST_WINDOW`) and the Dutch sentence that names it.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entityFile, filter, format, listSections, listSummary as summaryModule, time } from './helpers/src.mjs';

const { groupByWindow } = filter;
const { backgroundPhrase } = format;
const { MS } = time;
const { BACKGROUND_TITLE, LIST_TITLES, LIST_WINDOW, listSummary } = summaryModule;

/** Wednesday 2026-09-09, 14:00 in Europe/Amsterdam. */
const WED = Date.parse('2026-09-09T12:00:00Z');
/** Saturday 2026-09-12, 14:00 local — inside the Friday 20:00 → Monday 06:00 weekend. */
const SAT = Date.parse('2026-09-12T12:00:00Z');

const iso = (ms) => new Date(ms).toISOString();
const item = (id, startMs, endMs) => ({ id, start: iso(startMs), end: endMs === null ? null : iso(endMs) });

/** A measure that has been standing for years and runs for years more. */
const semiPermanent = (id, now) => item(id, now - 900 * MS.day, now + 900 * MS.day);

const ids = (list) => list.map((i) => i.id);

describe('list pages use the window the page is about', () => {
  it('maps every page to its time window', () => {
    assert.deepEqual(LIST_WINDOW, { afsluitingen: '7d', files: 'nu', vandaag: 'vandaag', weekend: 'weekend' });
  });

  it('names the collapsed background group once for the whole site', () => {
    assert.equal(BACKGROUND_TITLE, 'Loopt al langer');
    for (const id of Object.keys(LIST_WINDOW)) {
      assert.ok(LIST_TITLES[id].backgroundNote.length > 20, `${id} explains the group`);
      assert.ok(LIST_TITLES[id].active.length > 0, `${id} has an active heading`);
    }
    assert.equal(LIST_TITLES.files.upcoming, '', 'a traffic jam is never planned');
  });
});

describe('/dit-weekend/ counts what changes in the weekend', () => {
  const items = [
    item('weekendafsluiting', Date.parse('2026-09-11T20:00:00Z'), Date.parse('2026-09-13T04:00:00Z')),
    item('start-zaterdagnacht', Date.parse('2026-09-12T20:00:00Z'), Date.parse('2026-09-13T04:00:00Z')),
    semiPermanent('breedtebeperking', SAT),
    semiPermanent('meerjarige-afsluiting', SAT),
    item('volgende-week', Date.parse('2026-09-15T06:00:00Z'), Date.parse('2026-09-15T16:00:00Z')),
    item('vorige-week', Date.parse('2026-09-01T06:00:00Z'), Date.parse('2026-09-02T16:00:00Z')),
  ];

  const groups = groupByWindow(items, LIST_WINDOW.weekend, SAT);

  it('keeps only the measures that start or end inside the weekend as changes', () => {
    assert.deepEqual(ids(groups.changes), ['weekendafsluiting', 'start-zaterdagnacht']);
  });

  it('moves the semi-permanent measures to the background group', () => {
    assert.deepEqual(ids(groups.background), ['breedtebeperking', 'meerjarige-afsluiting']);
  });

  it('drops what does not touch the weekend at all', () => {
    const kept = new Set([...ids(groups.changes), ...ids(groups.background)]);
    assert.equal(kept.has('volgende-week'), false);
    assert.equal(kept.has('vorige-week'), false);
  });

  it('never puts one item in both groups', () => {
    const overlap = ids(groups.changes).filter((id) => ids(groups.background).includes(id));
    assert.deepEqual(overlap, []);
  });

  it('says what the list is instead of counting it (taal-11)', () => {
    assert.equal(
      listSummary('weekend', { changes: 2, active: 1, upcoming: 1, background: 2 }),
      'Hieronder wat dit weekend dicht of beperkt is, ernstigste eerst; lang lopend werk staat onderaan.',
    );
    assert.equal(
      listSummary('weekend', { changes: 0, active: 0, upcoming: 0, background: 0 }),
      'Er is nog niets aangemeld voor dit weekend',
    );
  });
});

describe('/vandaag/ separates today from the standing situation', () => {
  it('counts a measure that starts later today as a change and a years-long one as background', () => {
    const items = [
      item('vanavond', Date.parse('2026-09-09T18:00:00Z'), Date.parse('2026-09-09T21:00:00Z')),
      item('sinds-gisteren-kort', WED - 2 * MS.day, WED + 2 * MS.day),
      semiPermanent('sinds-2024', WED),
    ];
    const groups = groupByWindow(items, LIST_WINDOW.vandaag, WED);
    assert.deepEqual(ids(groups.changes), ['vanavond', 'sinds-gisteren-kort']);
    assert.deepEqual(ids(groups.background), ['sinds-2024']);
  });

  it('says what the list is, without numbers', () => {
    assert.equal(
      listSummary('vandaag', { changes: 34, active: 12, upcoming: 22, background: 4729 }),
      'Hieronder wat vandaag dicht of beperkt is, ernstigste eerst; lang lopend werk staat onderaan.',
    );
    assert.equal(
      listSummary('vandaag', { changes: 0, active: 0, upcoming: 0, background: 0 }),
      'Er is nog niets aangemeld voor vandaag',
    );
  });
});

describe('/afsluitingen/ uses the seven-day horizon', () => {
  const items = [
    item('eindigt-overmorgen', WED - 3 * MS.day, WED + 2 * MS.day),
    item('start-vrijdag', WED + 2 * MS.day, WED + 3 * MS.day),
    item('start-over-tien-dagen', WED + 10 * MS.day, WED + 11 * MS.day),
    semiPermanent('meerjarige-stremming', WED),
  ];
  const groups = groupByWindow(items, LIST_WINDOW.afsluitingen, WED);

  it('treats a closure that ends or starts within a week as news', () => {
    assert.deepEqual(ids(groups.changes), ['eindigt-overmorgen', 'start-vrijdag']);
  });

  it('parks the multi-year closures in the background group', () => {
    assert.deepEqual(ids(groups.background), ['meerjarige-stremming']);
  });

  it('spells out both halves of the count', () => {
    assert.equal(
      listSummary('afsluitingen', { changes: 40, active: 12, upcoming: 28, background: 3024 }),
      '12 afsluitingen nu dicht · 28 start binnen 7 dagen · 3.024 langdurige maatregelen lopen al langer',
    );
    assert.equal(
      listSummary('afsluitingen', { changes: 0, active: 0, upcoming: 0, background: 0 }),
      'Op dit moment zijn er geen afsluitingen gemeld',
    );
    assert.equal(
      listSummary('afsluitingen', { changes: 0, active: 0, upcoming: 0, background: 7 }),
      'Nu niets afgesloten · 7 langdurige maatregelen lopen al langer',
    );
  });
});

describe('/files/ shows what is running now and nothing stale', () => {
  const items = [
    item('file-nu', WED - 20 * MS.minute, null),
    item('file-met-eind', WED - 10 * MS.minute, WED + 30 * MS.minute),
    semiPermanent('blijft-hangen', WED),
    item('afgelopen', WED - 3 * MS.hour, WED - 1 * MS.hour),
    item('nog-niet-begonnen', WED + MS.hour, WED + 2 * MS.hour),
  ];
  const groups = groupByWindow(items, LIST_WINDOW.files, WED);

  it('keeps the running jams and drops what is over or not started', () => {
    assert.deepEqual(ids(groups.changes), ['file-nu', 'file-met-eind']);
  });

  it('does not call a record that has been open for years a traffic jam', () => {
    assert.deepEqual(ids(groups.background), ['blijft-hangen']);
  });

  it('has its own wording, with the stale records named separately', () => {
    assert.equal(listSummary('files', { changes: 3, active: 3, upcoming: 0, background: 0 }), '3 files op dit moment');
    assert.equal(
      listSummary('files', { changes: 1, active: 1, upcoming: 0, background: 2 }),
      '1 file op dit moment · 2 langdurige maatregelen lopen al langer',
    );
    assert.equal(listSummary('files', { changes: 0, active: 0, upcoming: 0, background: 0 }), 'Op dit moment zijn er geen files of incidenten gemeld');
  });
});

// 2 January 2027, 01:25: "Geen files of incidenten gemeld", while the feed that the page had just loaded held 20 of them.
describe('/files/ has the incidents too, as its title says', () => {
  const row = (id, cat, sub) =>
    entityFile.indexItemFromFeature(
      { type: 'Feature', geometry: { type: 'Point', coordinates: [5.1, 52.1] }, properties: { id, cat, sub, sev: 2, title: `A2 · ${id}`, road: 'A2', roadType: 'A', imp: 'hinder', src: 'Rijkswaterstaat', start: iso(WED - 20 * MS.minute) } },
      WED,
    );
  const jam = row('file', 'file', 'stationaryTraffic');
  const breakdown = row('pech', 'incident', 'brokenDownVehicle');
  const crash = row('ongeval', 'incident', 'accident');
  const arrowBoard = row('pijlwagen', 'incident', 'roadCrewVehicle');
  const works = row('werk', 'werk', 'roadworks');
  const filled = (rows) => listSections.listView('files', rows, WED).sections.filter((s) => s.items.length > 0).map((s) => [s.title, ids(s.items).sort()]);

  it('each under a heading of its own: a car that broke down is not a traffic jam', () => {
    assert.deepEqual(filled([works, breakdown, jam, crash]), [['Files op dit moment', ['file']], ['Incidenten op dit moment', ['ongeval', 'pech']]]);
    assert.deepEqual(filled([breakdown]), [['Incidenten op dit moment', ['pech']]]);
  });

  it('with both numbers above the list', () => {
    const line = (...rows) => listSections.listView('files', rows, WED).summary;
    assert.equal(line(jam, breakdown, crash), '1 file en 2 incidenten op dit moment');
    assert.equal(line(breakdown), 'Op dit moment geen files, wel 1 incident');
    // 2 January 2027: 11 of the 16 "incidenten" were arrow boards of road crews, some parked since early December.
    assert.equal(line(breakdown, arrowBoard), 'Op dit moment geen files, wel 1 incident');
    assert.equal(line(jam), '1 file op dit moment');
    assert.equal(line(works), 'Op dit moment zijn er geen files of incidenten gemeld');
  });

  it('and the map that a row opens shows both kinds', () => {
    assert.equal(listSections.listView('files', [breakdown], WED).linkQuery, 'cat=file,incident');
  });
});

describe('backgroundPhrase', () => {
  it('is grammatical in the singular', () => {
    assert.equal(backgroundPhrase(1), '1 langdurige maatregel loopt al langer');
    assert.equal(backgroundPhrase(2), '2 langdurige maatregelen lopen al langer');
    assert.equal(backgroundPhrase(4729), '4.729 langdurige maatregelen lopen al langer');
  });

  it('is the same sentence the closures summary ends with', () => {
    assert.ok(listSummary('afsluitingen', { changes: 1, active: 1, upcoming: 0, background: 12 }).endsWith(backgroundPhrase(12)));
  });
});

describe('the rows of /dit-weekend/ seen from a day before it', () => {
  const row = (id, now, props) =>
    entityFile.indexItemFromFeature(
      { type: 'Feature', geometry: { type: 'Point', coordinates: [5.1, 52.1] }, properties: { id, sev: 3, title: `A2 · ${id}`, road: 'A2', roadType: 'A', gemeente: 'Utrecht', src: 'Rijkswaterstaat', ...props } },
      now,
    );
  const shut = { cat: 'afsluiting', sub: 'roadClosed', imp: 'dicht', closed: true };
  const queue = (now) => row('file', now, { cat: 'file', sub: 'stationaryTraffic', imp: 'hinder', start: iso(now - MS.hour) });
  const bridge = (now) => row('brug', now, { cat: 'brug', sub: 'bridgeSwingInOperation', imp: 'dicht', start: iso(now - 600_000) });
  const weekend = (now) => row('weekend', now, { ...shut, start: '2026-09-11T20:00:00Z', end: '2026-09-13T04:00:00Z' });
  const sectionsOf = (rows, now) => Object.fromEntries(listSections.listView('weekend', rows, now).sections.map((s) => [s.title, ids(s.items)]));

  // 23 September 2026: the queues of that Wednesday evening stood in the list of the weekend, and put
  // their motorways in "Snelwegen dit weekend" and in the title.
  it('leaves out the queue and the open bridge of this hour until the weekend is there', () => {
    const before = listSections.listView('weekend', [queue(WED), bridge(WED), weekend(WED)], WED);
    assert.deepEqual(before.sections.flatMap((s) => ids(s.items)), ['weekend']);
    const during = listSections.listView('weekend', [queue(SAT), bridge(SAT), weekend(SAT)], SAT);
    assert.deepEqual(during.sections.flatMap((s) => ids(s.items)).sort(), ['brug', 'file', 'weekend']);
    // Saturday 2 January 2027: nine open bridges stood under "Loopt al en duurt dit weekend door".
    assert.deepEqual([before, during].map((v) => v.sections[0].title), ['Loopt al en duurt dit weekend door', 'Nu actief']);
  });

  // 2 January 2027: with the Haringvlietbrug open for some minutes, the A29 was shut "het hele weekend".
  it('an open bridge does not shut its motorway for a weekend or a day', () => {
    const open = (now) => row('brug', now, { cat: 'brug', sub: 'bridgeSwingInOperation', imp: 'dicht', road: 'A29', start: iso(now - 600_000) });
    const viewAt = (list, now) => listSections.listView(list, [open(now), weekend(now)], now);
    const FRIDAY = Date.parse('2026-09-11T17:05:00Z'); // 19:05, the weekend starts at 20:00
    assert.deepEqual(viewAt('weekend', FRIDAY).sections.flatMap((s) => ids(s.items)), ['weekend']);
    for (const now of [FRIDAY, FRIDAY + MS.hour, SAT]) assert.equal(viewAt('weekend', now).motorwayAnswer, 'Dit weekend is op de A2 een stuk dicht, in één of beide richtingen.', iso(now));
    const today = viewAt('vandaag', SAT);
    assert.equal(today.motorwayAnswer, 'Vandaag is op de A2 een stuk dicht, in één of beide richtingen.');
    assert.ok(today.sections.some((s) => ids(s.items).includes('brug')), 'the list does show it');
  });

  it('an accident that shuts a motorway counts for today, as "nu", and not for the weekend', () => {
    const accident = row('ongeval', SAT, { cat: 'incident', sub: 'accident', imp: 'dicht', road: 'A29', start: iso(SAT - MS.hour) });
    const whens = (list) => listSections.listView(list, [accident], SAT).motorways.map((l) => `${l.road} ${l.when}`);
    assert.deepEqual(whens('vandaag'), ['A29 nu']);
    assert.deepEqual(whens('weekend'), []);
  });

  // That evening 21 closures that had yet to begin stood in the fold "Loopt al langer".
  it('what has yet to begin stands above the fold, under a heading that is true of it', () => {
    const thursday = row('donderdag', WED, { ...shut, start: '2026-09-10T05:00:00Z', end: '2026-12-10T15:00:00Z' });
    const years = row('jaren', WED, { ...shut, start: iso(WED - 900 * MS.day), end: iso(WED + 900 * MS.day) });
    assert.deepEqual(sectionsOf([thursday, years, weekend(WED)], WED), {
      [LIST_TITLES.weekend.active]: [],
      [LIST_TITLES.weekend.upcoming]: ['donderdag', 'weekend'],
      [BACKGROUND_TITLE]: ['jaren'],
    });
    const { counts, summary } = listSections.listView('weekend', [thursday], WED);
    assert.deepEqual(counts, { changes: 1, active: 0, upcoming: 1, background: 0 });
    assert.match(summary, /^Hieronder wat dit weekend/);
  });

  // For the weekend of 9 October 2026 the page named the A7, shut from Monday 06:00, and gave that hour for the A6 a week earlier.
  it('leaves out what starts the moment the weekend is over', () => {
    const monday = row('maandag', WED, { ...shut, road: 'A7', start: '2026-09-14T04:00:00Z', end: '2026-09-14T16:00:00Z' });
    for (const now of [WED, SAT]) {
      const view = listSections.listView('weekend', [monday, weekend(now)], now);
      assert.deepEqual(view.sections.flatMap((s) => ids(s.items)), ['weekend'], iso(now));
      assert.deepEqual(view.motorways.map((l) => l.road), ['A2'], iso(now));
    }
  });

  // 2 January 2027, 07:00: 221 works of weeks ago stood under "Begint voor of in dit weekend", because
  // works by day are not active at that hour; 190 of them were off all weekend.
  it('works that began long ago and pause at this hour stay in the fold', () => {
    const byDay = row('overdag', WED, { ...shut, start: iso(WED - 50 * MS.day), end: iso(WED + 90 * MS.day) });
    assert.deepEqual(sectionsOf([{ ...byDay, active: false }, weekend(WED)], WED), {
      [LIST_TITLES.weekend.active]: [],
      [LIST_TITLES.weekend.upcoming]: ['weekend'],
      [BACKGROUND_TITLE]: ['overdag'],
    });
  });
});
