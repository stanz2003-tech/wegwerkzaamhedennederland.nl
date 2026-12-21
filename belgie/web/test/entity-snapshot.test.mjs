/**
 * The server-visible content of road and place pages (ui/entity-snapshot.ts, ui/road-questions.ts,
 * scripts/lib/snapshot.mjs): what crawlers that run no script read. Pinned with the fixture roads
 * and gemeenten, at the fixture's "now" (wednesday 9 September 2026, 14:00).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CASES, CASE_NOW } from './helpers/answer-cases.mjs';
import { loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { entityFile, entityList, entitySections, entitySnapshot, roadQuestions, time } from './helpers/src.mjs';
import { createFingerprinter, createSnapshotter, loadEntityFiles, loadSnapshotModules } from '../scripts/lib/snapshot.mjs';

const NOW = loadFixtureData().now;
/** The wording is pinned on the hand-kept cases (helpers/answer-cases.mjs), the build side on the fixtures. */
const road = (slug) => CASES[slug];
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const { entitySnapshot: snapshotOf, SNAPSHOT_ROWS } = entitySnapshot;
const { roadQuestions: questionsOf, placeQuestions, renderRoadQuestions, nightWindow } = roadQuestions;

describe('entitySnapshot', () => {
  it('a road: the answer card for nu, the stamp with the count and the roadworks as text', () => {
    const snap = snapshotOf({ items: road('e40'), subject: { kind: 'road', name: 'E40' }, roadType: 'E', now: CASE_NOW, asOf: 'wo 9 sep 14:00', mapHref: '/?b=1' });
    assert.equal(snap.count, 2);
    assert.match(snap.headline, /^Dicht in één richting/);
    assert.match(text(snap.answerHtml), /Kan ik nu over de E40\?/);
    assert.match(text(snap.answerHtml), /gegevens van wo 9 sep 14:00/);
    const list = text(snap.listHtml);
    assert.match(list, /^Stand van wo 9 sep 14:00: 2 meldingen op de E40, nu en de komende 30 dagen\./);
    assert.match(list, /Affligem → Ternat/);
    assert.match(list, /Nu actief/);
  });

  it('a gemeente: at most SNAPSHOT_ROWS rows, then "en nog N" with a link to the map', () => {
    const items = CASES.gent;
    const snap = snapshotOf({ items, subject: { kind: 'gemeente', name: 'Gent' }, now: CASE_NOW, asOf: 'x', mapHref: '/?c=3.72,51.05&z=11', limit: 3 });
    const rows = (snap.listHtml.match(/<a class="item[" ]/g) ?? []).length;
    assert.equal(rows, 3, 'the first rows are there');
    assert.equal(snap.count, 4);
    assert.match(snap.listHtml, /En nog 1 melding: <a href="\/\?c=3\.72,51\.05&amp;z=11">bekijk ze op de kaart<\/a>/);
    assert.ok(SNAPSHOT_ROWS >= 10 && SNAPSHOT_ROWS <= 20);
  });

  it('nothing reported: says so for that moment, never as a timeless fact', () => {
    const snap = snapshotOf({ items: [], subject: { kind: 'woonplaats', name: 'Drongen' }, now: CASE_NOW, asOf: 'wo 9 sep 14:00', mapHref: '/' });
    assert.equal(snap.count, 0);
    assert.equal(text(snap.listHtml), 'Stand van wo 9 sep 14:00: in GIPOD en bij het Vlaams Verkeerscentrum waren geen werken of afsluitingen in Drongen gemeld voor nu en de komende 30 dagen.');
    assert.match(text(snap.answerHtml), /Niets gemeld/);
  });

  it('lists the same sections, in the same order, as the page script', () => {
    const items = road('e40');
    const rows = items.map((it) => entityFile.indexItemFromFeature(it.f, CASE_NOW));
    const sections = entitySections.entitySections({ subjectKind: 'road', mode: 'auto', active: rows, upcoming: [], now: CASE_NOW, listOpts: {} });
    assert.deepEqual(sections.map((s) => s.title), ['Nu actief', 'Gepland (komende 30 dagen)']);
    const { html, more } = entityList.renderSectionsHtml(sections, CASE_NOW, {}, 1);
    assert.equal((html.match(/<a class="item[" ]/g) ?? []).length, 1);
    assert.equal(more, 1);
  });
});

describe('roadQuestions', () => {
  it('answers today, tonight, the weekend and how long, from the same answers as the card', () => {
    const qs = questionsOf(road('e40'), 'E40', CASE_NOW);
    assert.deepEqual(qs.map((q) => q.q), ['Is de E40 vandaag dicht?', 'Is de E40 vannacht dicht?', 'Is de E40 dit weekend dicht?', 'Hoe lang is de E40 nog dicht?']);
    const by = Object.fromEntries(qs.map((q) => [q.id, q.a]));
    assert.match(by.vandaag, /^Ja\. Dicht in één richting /);
    assert.match(by.vannacht, /^Ja, dezelfde afsluiting als vandaag( \(.+\))?\.$/, 'closed until 04:00, so tonight too');
    assert.equal(by.weekend, 'Nee, voor dit weekend is op de E40 geen afsluiting gemeld.');
    assert.match(by.hoelang, /^Dicht in één richting .*: tot /);
  });

  it('a road without anything says no, and how long names the next closure or none', () => {
    const qs = questionsOf([], 'N999', CASE_NOW);
    assert.equal(qs[0].a, 'Nee, voor vandaag is op de N999 geen afsluiting gemeld.');
    assert.equal(qs[3].a, 'Nu is de N999 niet dicht, en voor de komende 30 dagen is geen afsluiting gemeld.');
  });

  it('"vannacht" is 21:00–06:00 local time, from now on', () => {
    const w = nightWindow(CASE_NOW); // 14:00 CEST
    assert.equal(time.wallClockKey(w.from), '21:00');
    assert.equal(time.wallClockKey(w.to + 1), '06:00');
    const early = Date.parse('2026-09-10T02:00:00Z'); // 04:00 CEST
    assert.equal(nightWindow(early).from, early);
    assert.equal(time.wallClockKey(nightWindow(early).to + 1), '06:00');
  });

  it('a place: today, tomorrow, the weekend and the next closure, from the same answers as the card', () => {
    const qs = placeQuestions(road('e40'), { kind: 'woonplaats', name: 'Affligem' }, CASE_NOW);
    assert.deepEqual(qs.map((q) => q.id), ['vandaag', 'morgen', 'weekend', 'volgende']);
    assert.deepEqual(qs.map((q) => q.q), [
      'Is er vandaag een weg dicht in Affligem?',
      'Is er morgen een weg dicht in Affligem?',
      'Is er dit weekend een weg dicht in Affligem?',
      'Wanneer is de eerstvolgende afsluiting in Affligem?',
    ]);
    const by = Object.fromEntries(qs.map((q) => [q.id, q.a]));
    // A place page names the road of a closure: "E40 dicht in één richting tussen Wetteren en Aalst".
    assert.match(by.vandaag, /^Ja\. E40 dicht in één richting /);
    // 2026-12-21, as on the Dutch site: the same closure sentence stood several times on a page.
    // Said once, then referred to.
    assert.match(by.morgen, /^Ja, dezelfde afsluiting als vandaag \(tot .+\)\.$/, 'closed until 04:00 tomorrow: only the time is new');
    assert.equal(by.weekend, 'Nee, voor dit weekend is in Affligem geen afsluiting gemeld.');
    assert.doesNotMatch(by.volgende, /E40 dicht in één richting/, 'the next closure is a new one, not the one of today again');
    assert.match(by.volgende, /^Er is nu al een afsluiting \(zie vandaag\)/);
  });

  it('the next closure is the first one that starts later, with its time', () => {
    const items = road('e40');
    const later = items.filter((x) => Date.parse(x.f.properties.start) > CASE_NOW);
    const qs = placeQuestions(items, { kind: 'woonplaats', name: 'Affligem' }, CASE_NOW);
    const volgende = qs.find((q) => q.id === 'volgende').a;
    if (later.length > 0) assert.match(volgende, /^Er is nu al een afsluiting \(zie vandaag\)\. Daarna: .+\./);
    else assert.match(volgende, /geen nieuwe gemeld/);
  });

  it('a road says a repeated closure once as well', () => {
    const by = Object.fromEntries(questionsOf(road('e40'), 'E40', CASE_NOW).map((q) => [q.id, q.a]));
    assert.match(by.vannacht, /^Ja, dezelfde afsluiting als vandaag/);
    assert.doesNotMatch(by.vannacht, /Wetteren/);
  });

  it('a gemeente says "in de gemeente"; nothing reported is a no for every question', () => {
    const qs = placeQuestions([], { kind: 'gemeente', name: 'Lochristi' }, CASE_NOW);
    assert.equal(qs[0].q, 'Is er vandaag een weg dicht in de gemeente Lochristi?');
    assert.equal(qs[0].a, 'Nee, voor vandaag is in de gemeente Lochristi geen afsluiting gemeld.');
    assert.equal(qs[1].a, 'Nee, voor morgen is in de gemeente Lochristi geen afsluiting gemeld.');
    assert.equal(qs[3].a, 'Voor de komende 30 dagen is in de gemeente Lochristi geen afsluiting gemeld.');
  });

  it('renders a definition list with the moment of the data', () => {
    const html = renderRoadQuestions([{ id: 'vandaag', q: 'Is de E40 vandaag dicht?', a: 'Nee & niets.' }], 'stand van wo 9 sep 14:00');
    assert.equal(
      html,
      "<dl class=\"road-questions__list\"><div class=\"road-questions__item\" data-q=\"vandaag\"><dt>Is de E40 vandaag dicht?</dt><dd>Nee &amp; niets.</dd></div></dl><p class=\"road-questions__meta\">Voor auto's · stand van wo 9 sep 14:00</p>",
    );
  });
});

describe('snapshot.mjs (build side)', () => {
  const fixtureFetch = (missing = new Set(), failing = new Set()) => async (url) => {
    const rel = new URL(url).pathname.replace(/^\/v1\//, '');
    if (failing.has(rel)) return { ok: false, status: 500, json: async () => ({}) };
    if (missing.has(rel)) return { ok: false, status: 404, json: async () => ({}) };
    try {
      const body = readJson(rel);
      return { ok: true, status: 200, json: async () => body };
    } catch {
      return { ok: false, status: 404, json: async () => ({}) };
    }
  };

  it('loads entity files: items, null for 404, undefined (with a warning) for a failure', async () => {
    const warnings = [];
    const mods = await loadSnapshotModules();
    const files = await loadEntityFiles({
      dataBase: 'https://data.example.be/v1',
      roads: ['e40', 'n999', 'a12'],
      gemeenten: ['gent'],
      fetchImpl: fixtureFetch(new Set(), new Set(['roads/a12.json'])),
      isEntityFile: mods.load.isEntityFile,
      warn: (m) => warnings.push(m),
    });
    assert.equal(files.roads.get('e40').length, 2);
    assert.equal(files.roads.get('n999'), null);
    assert.equal(files.roads.get('a12'), undefined);
    assert.ok(Array.isArray(files.gemeenten.get('gent')));
    assert.equal(files.failed, 1);
    assert.match(warnings[0], /roads\/a12\.json niet geladen \(HTTP 500\)/);
  });

  it('builds snapshots for road, gemeente and deelgemeente pages; a failed file falls back to the index', async () => {
    const mods = await loadSnapshotModules();
    const files = await loadEntityFiles({
      dataBase: 'https://data.example.be/v1/',
      roads: ['e40', 'a12'],
      gemeenten: ['gent'],
      fetchImpl: fixtureFetch(new Set(), new Set(['roads/a12.json'])),
      isEntityFile: mods.load.isEntityFile,
      warn: () => {},
    });
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files, now: NOW });

    const e40 = snapshotFor({ type: 'road', entity: { road: 'E40', slug: 'e40', type: 'E' } }, { mapHref: '/' });
    assert.equal(e40.count, 2);
    assert.match(e40.questionsHtml, /Is de E40 vannacht dicht\?/);
    assert.match(e40.asOf, /9 sep/);

    const a12 = snapshotFor({ type: 'road', entity: { road: 'A12', slug: 'a12', type: 'A' } }, { mapHref: '/' });
    const a12Index = live.index.rows.filter((r) => mods.entity.matchesRoad(r[5], 'A12')).length;
    assert.ok(a12Index > 0, 'the fixture index has A12 rows');
    assert.ok(a12.count > 0, 'the index fallback found the A12 items');

    const gent = snapshotFor({ type: 'place', kind: 'gemeente', entity: { naam: 'Gent', slug: 'gent' } }, { mapHref: '/' });
    assert.ok(gent.count > 0);
    assert.match(gent.questionsHtml, /Is er vandaag een weg dicht in de gemeente Gent\?/);
    assert.match(gent.questionsHtml, /stand van /);

    const wp = snapshotFor({ type: 'place', kind: 'woonplaats', entity: { naam: 'Ledeberg', gemeente: 'Gent', slug: 'ledeberg' } }, { mapHref: '/' });
    assert.ok(wp.count > 0 && wp.count < gent.count, 'a deelgemeente shows its own part of the gemeente file');

    // A page type without a snapshot of its own.
    assert.equal(snapshotFor({ type: 'static', slug: 'over' }, { mapHref: '/' }), null);

    // A place with nothing reported: the answer card already says "Niets gemeld"; four times
    // "Nee, … in X" would only be the same sentences again on every quiet page.
    const empty = snapshotFor({ type: 'place', kind: 'woonplaats', entity: { naam: 'Nergensdorp', gemeente: 'Gent', slug: 'x' } }, { mapHref: '/' });
    assert.equal(empty.count, 0);
    assert.equal(empty.questionsHtml, '');
  });

  it('gives /afsluitingen/ and /dit-weekend/ their summary and first rows, /files/ nothing', async () => {
    const mods = await loadSnapshotModules();
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files: null, now: NOW });
    const closures = snapshotFor({ type: 'list', list: 'afsluitingen' }, { mapHref: '/' });
    assert.ok(closures.summary.length > 0);
    assert.match(text(closures.listHtml), new RegExp(`^Stand van ${closures.asOf}: `));
    assert.ok((closures.listHtml.match(/<a class="item[" ]/g) ?? []).length > 0);
    assert.ok(snapshotFor({ type: 'list', list: 'weekend' }, { mapHref: '/' }));
    assert.equal(snapshotFor({ type: 'list', list: 'files' }, { mapHref: '/' }), null);
  });

  it('gives a province page today\'s rows of its own province only, with its map link', async () => {
    const mods = await loadSnapshotModules();
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files: null, now: NOW });
    const ovl = snapshotFor({ type: 'province', entity: { name: 'Oost-Vlaanderen' } }, { mapHref: '/#c=3.8,51.0&z=9' });
    assert.ok(ovl, 'the fixture index has rows in Oost-Vlaanderen');
    assert.match(text(ovl.listHtml), new RegExp(`^Stand van ${ovl.asOf}: `));
    const elsewhere = new Set(live.index.rows.filter((r) => r[9] !== 'Oost-Vlaanderen').map((r) => r[0]));
    const listed = [...ovl.listHtml.matchAll(/id=([A-Za-z0-9_.-]+)/g)].map((m) => m[1]);
    assert.ok(listed.length > 0, 'the rows link to their melding');
    for (const id of listed) assert.ok(!elsewhere.has(id), `${id} is not in Oost-Vlaanderen`);
    assert.equal(snapshotFor({ type: 'province', entity: { name: 'Nergenshuizen' } }, { mapHref: '/' }), null, 'no rows: no snapshot');
  });

  it('hands a road page today\'s answer for its meta description', async () => {
    const mods = await loadSnapshotModules();
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files: null, now: NOW });
    const e40 = snapshotFor({ type: 'road', entity: { road: 'E40', slug: 'e40', type: 'E' } }, { mapHref: '/' });
    assert.match(e40.todayAnswer, /^(Ja\. |Nee, )/);
    assert.match(e40.questionsHtml, new RegExp(e40.todayAnswer.slice(0, 20).replace(/[.()]/g, '\\$&')), 'the same sentence as the question block');
    const place = snapshotFor({ type: 'place', kind: 'gemeente', entity: { naam: 'Gent', slug: 'gent' } }, { mapHref: '/' });
    assert.equal(place.todayAnswer, '');
  });

  it("a road's fingerprint follows its meldingen, not the clock of the build", async () => {
    const mods = await loadSnapshotModules();
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const page = { type: 'road', entity: { road: 'E40', slug: 'e40', type: 'E' } };
    const at = (now, l = live) => createFingerprinter({ mods, live: l, files: null, now })(page);
    assert.equal(typeof at(NOW), 'string');
    assert.equal(at(NOW), at(NOW + 60_000), 'a minute later, same data');
    const without = { ...live, index: { ...live.index, rows: live.index.rows.filter((r) => r[5] !== 'E40') } };
    assert.notEqual(at(NOW), at(NOW, without), 'a melding less is another page');
  });

  it('stops fetching when its time budget is used up: the rest falls back to the index', async () => {
    const mods = await loadSnapshotModules();
    const hanging = (url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('afgebroken')), { once: true }));
    const t0 = Date.now();
    const files = await loadEntityFiles({ dataBase: 'https://data.example.be/v1/', roads: ['e17', 'e40', 'e19'], gemeenten: [], fetchImpl: hanging, isEntityFile: mods.load.isEntityFile, warn: () => {}, budgetMs: 50 });
    assert.ok(Date.now() - t0 < 5_000, 'did not wait for the per-file timeouts');
    assert.equal(files.failed, 3);
    assert.equal(files.roads.get('e40'), undefined);
  });

  it('makes no snapshots without live data', () => {
    assert.equal(createSnapshotter({ mods: {}, live: null, files: null, now: NOW }), null);
  });
});
