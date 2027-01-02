/**
 * The server-visible content of road and place pages (ui/entity-snapshot.ts,
 * scripts/lib/snapshot.mjs): what crawlers that run no script read. Pinned with the fixture roads
 * and gemeenten, at the fixture's "now" (wednesday 9 September 2026, 14:00).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadFixtureData, readJson } from './helpers/fixtures.mjs';
import { agendaBlock, entityCard, entityFile, entityList, entityRow, entitySections, entitySnapshot } from './helpers/src.mjs';
import { BRIDGE_SNAPSHOT_SLOTS, createFingerprinter, createSnapshotter, loadEntityFiles, loadSnapshotModules } from '../scripts/lib/snapshot.mjs';

const NOW = loadFixtureData().now;
const road = (slug) => readJson(`roads/${slug}.json`).items;
const gemeente = (slug) => readJson(`gemeenten/${slug}.json`).items;
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const { entitySnapshot: snapshotOf, SNAPSHOT_ROWS } = entitySnapshot;

describe('entitySnapshot', () => {
  it('a road: the answer card for nu, the stamp with the count and the roadworks as text', () => {
    const snap = snapshotOf({ items: road('a2'), subject: { kind: 'road', name: 'A2' }, roadType: 'A', now: NOW, asOf: 'wo 9 sep 14:00', mapHref: '/?b=1' });
    assert.equal(snap.count, 2);
    assert.match(snap.answerHtml, /<h2 class="answer__headline"[^>]*>Dicht in één richting/);
    assert.match(text(snap.answerHtml), /Kan ik nu over de A2\?/);
    assert.match(text(snap.answerHtml), /gegevens van wo 9 sep 14:00/);
    const list = text(snap.listHtml);
    assert.match(list, /^Stand van wo 9 sep 14:00: 2 meldingen op de A2, nu en de komende 30 dagen\./);
    assert.match(list, /Vinkeveen → Holendrecht/);
    assert.match(list, /Nu dicht/);
    assert.match(snap.listHtml, /<details class="item-row"><summary class="item"/, 'a row opens in place, also without a script');
  });

  // 2026-12-24: the HTML stopped after twenty rows; six closed streets of Deventer were in none.
  it('a gemeente: every melding is in the HTML, as a row that opens or as a line', () => {
    const items = gemeente('amsterdam');
    const snap = snapshotOf({ items, subject: { kind: 'gemeente', name: 'Amsterdam' }, now: NOW, asOf: 'x', mapHref: '/?c=4.9,52.37&z=11' });
    const rows = (snap.listHtml.match(/<(?:a|summary) class="item[" ]/g) ?? []).length;
    const lines = (snap.listHtml.match(/<ul class="entity-lines">.*?<\/ul>/g) ?? []).join('').match(/<li>/g)?.length ?? 0;
    assert.ok(rows > 0, 'the first rows are there');
    assert.ok(rows + lines >= snap.count, `${rows} rows and ${lines} lines for ${snap.count} meldingen`);
    assert.doesNotMatch(snap.listHtml, /bekijk ze op de kaart/);
    assert.ok(SNAPSHOT_ROWS >= 10 && SNAPSHOT_ROWS <= 20, 'the limit of the list pages');
  });

  it('says how many are left when a place has more than fit, with a link to the map', () => {
    const one = gemeente('amsterdam')[0];
    const items = Array.from({ length: 200 }, (_, i) => ({ f: { ...one.f, geometry: { type: 'Point', coordinates: [4 + i / 50, 52] }, properties: { ...one.f.properties, id: `X${i}`, title: `Straat ${i}, Amsterdam`, road: undefined, imp: 'dicht', cat: 'afsluiting', veh: undefined, start: '2026-09-01T00:00:00Z', end: `2026-10-01T0${i % 10}:${String(i % 60).padStart(2, '0')}:00Z` } }, d: { id: `X${i}`, src: 'x' } }));
    const snap = snapshotOf({ items, subject: { kind: 'gemeente', name: 'Amsterdam' }, now: NOW, asOf: 'x', mapHref: '/?c=4.9,52.37&z=11' });
    assert.match(snap.listHtml, /En nog 35 meldingen: <a href="\/\?c=4\.9,52\.37&amp;z=11">bekijk ze op de kaart<\/a>/);
  });

  it('links a row to the page of its street when the build has one', () => {
    const items = gemeente('amsterdam').map((it) => ({ f: { ...it.f, properties: { ...it.f.properties, road: undefined, woonplaats: 'Amsterdam' } }, d: { ...it.d, street: 'Teststraat', desc: 'Werk in de Teststraat' } }));
    const snap = snapshotOf({ items, subject: { kind: 'gemeente', name: 'Amsterdam' }, now: NOW, asOf: 'x', mapHref: '/', streetHrefs: new Set(['/straat/teststraat-amsterdam/']) });
    assert.match(snap.listHtml, /href="\/straat\/teststraat-amsterdam\/"/);
  });

  // The heading and the card name the road or the place; sixteen rows need not say it again.
  it('its rows leave out what the page is about, on a road, a place and a street, not at a bridge', () => {
    const { saidByPage } = entityRow;
    assert.deepEqual(saidByPage({ kind: 'road', name: 'A2' }), { onRoad: 'A2' });
    assert.deepEqual(saidByPage({ kind: 'gemeente', name: 'Zwolle' }), { here: 'Zwolle' });
    assert.deepEqual(saidByPage({ kind: 'straat', name: 'Dorpsstraat' }, { place: 'Zwolle' }), { here: 'Zwolle' });
    // Around a crossing lie the meldingen of two roads and a street: there the sign tells them apart.
    assert.deepEqual(saidByPage({ kind: 'road', name: 'A16' }, { bridge: 'de Van Brienenoordbrug' }), {});
    const own = { items: road('a2'), subject: { kind: 'road', name: 'A2' }, roadType: 'A', now: NOW, asOf: 'x', mapHref: '/' };
    assert.doesNotMatch(snapshotOf(own).listHtml, /class="badge/);
    assert.match(snapshotOf({ ...own, bridge: 'de Papendorpse brug' }).listHtml, /class="badge badge--a/);
  });

  // The page is built twice a day: a queue of 06:41 is no news at noon, and AI answers quoted it.
  it('leaves out what is gone within the hour, and says so', () => {
    const items = road('a2');
    const passing = ['file', 'incident', 'brug'].map((cat, i) => ({ f: { ...items[0].f, properties: { ...items[0].f.properties, id: `P${i}`, cat, sub: undefined, imp: 'dicht', title: `A2 · Verdwenen ${i}` } }, d: null }));
    const base = { subject: { kind: 'road', name: 'A2' }, roadType: 'A', now: NOW, asOf: 'wo 9 sep 14:00', mapHref: '/' };
    const without = snapshotOf({ ...base, items });
    const snap = snapshotOf({ ...base, items: [...passing, ...items] });
    assert.equal(snap.count, without.count);
    assert.equal(snap.answerHtml, without.answerHtml);
    assert.doesNotMatch(snap.listHtml, /Verdwenen/);
    assert.match(text(snap.listHtml), /^Stand van wo 9 sep 14:00: 2 meldingen op de A2, nu en de komende 30 dagen \(zonder files, ongevallen en brugopeningen\)\./);
    assert.equal(snapshotOf({ ...base, items: passing }).count, 0);
  });

  // "Wanneer is de A2 dicht?" is asked in an AI answer as often as "is de A2 dicht?" (24 Dec 2026).
  it('the coming days, from the same meldingen and moment as the card', () => {
    const items = road('a2');
    const base = { subject: { kind: 'road', name: 'A2' }, roadType: 'A', now: NOW, asOf: 'x', mapHref: '/' };
    const snap = snapshotOf({ ...base, items });
    assert.equal(snap.agendaHtml, agendaBlock.agendaHtml({ items, mode: 'auto', subject: base.subject, now: NOW }));
    assert.match(text(snap.agendaHtml), /^Wanneer is de A2 dicht\? Vandaag wo 9 sep /);
    const queue = { f: { ...items[0].f, properties: { ...items[0].f.properties, id: 'P1', cat: 'file', sub: undefined, imp: 'dicht', title: 'A2 · Verdwenen' } }, d: null };
    assert.equal(snapshotOf({ ...base, items: [queue, ...items] }).agendaHtml, snap.agendaHtml, 'a queue is gone before it is read');
    const crossing = snapshotOf({ ...base, items, bridge: 'de Papendorpse brug' });
    assert.match(text(crossing.agendaHtml), /^Afsluitingen op en rond de Papendorpse brug /);
    assert.equal(snapshotOf({ ...base, items, subject: { kind: 'straat', name: 'Brink' }, bridge: 'de Brink in Deventer' }).agendaHtml, '');
  });

  // "Geldt niet voor auto's (12)" is a fold of its own in the list right under the card: counted
  // twice they read as twice as many (taal-8). A picked day has no such fold.
  it('what does not concern cars is counted in the list, not in the card for nu as well', () => {
    const [first] = road('a2');
    const cyclists = { f: { ...first.f, properties: { ...first.f.properties, id: 'F1', veh: ['bicycle'] } }, d: { ...first.d, id: 'F1' } };
    const snap = snapshotOf({ items: [...road('a2'), cyclists], subject: { kind: 'road', name: 'A2' }, roadType: 'A', now: NOW, asOf: 'x', mapHref: '/' });
    assert.doesNotMatch(snap.answerHtml, /answer__hidden/);
    assert.match(text(snap.listHtml), /Geldt niet voor auto(?:'|&#39;)s/);
    const model = { subject: { kind: 'gemeente', name: 'Zwolle' }, mode: 'auto', answer: { hidden: [1, 2] }, total: 2, whenLabel: 'x', questionWhen: 'x' };
    assert.equal(entityCard.entityCard({ ...model, isNow: true }).hiddenNote, false);
    assert.equal(entityCard.entityCard({ ...model, isNow: false }).hiddenNote, true);
    assert.equal(entityCard.entityCard({ ...model, isNow: false }).backToNow, true);
    assert.equal(entityCard.entityCard({ ...model, isNow: true }).subject, 'de gemeente Zwolle');
  });

  it('nothing reported: says so for that moment, never as a timeless fact', () => {
    const snap = snapshotOf({ items: [], subject: { kind: 'woonplaats', name: 'Lexmond' }, now: NOW, asOf: 'wo 9 sep 14:00', mapHref: '/' });
    assert.equal(snap.count, 0);
    assert.equal(text(snap.listHtml), 'Stand van wo 9 sep 14:00: bij NDW waren geen werkzaamheden of afsluitingen in Lexmond gemeld voor nu en de komende 30 dagen.');
    assert.match(text(snap.answerHtml), /Niets gemeld/);
  });

  it('lists the same sections, in the same order, as the page script', () => {
    const items = road('a2');
    const rows = items.map((it) => entityFile.indexItemFromFeature(it.f, NOW));
    const details = new Map(items.map((it) => [it.f.properties.id, it.d]));
    const listOpts = { mode: 'auto', at: NOW, details, coming: true, disclosure: true };
    const sections = entitySections.entitySections({ subjectKind: 'road', mode: 'auto', active: rows, upcoming: [], now: NOW, listOpts });
    const live = sections.filter((s) => s.items.length > 0).map((s) => s.title);
    const snap = snapshotOf({ items, subject: { kind: 'road', name: 'A2' }, roadType: 'A', now: NOW, asOf: 'x', mapHref: '/' });
    const built = [...snap.listHtml.matchAll(/class="entity-list__group-title">(?:<span>)?([^<]+?)(?:<\/span>)? </g)].map((m) => m[1]);
    assert.deepEqual(built, live);
    assert.equal(live[0], 'Nu dicht');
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
      dataBase: 'https://data.example.nl/v1',
      roads: ['a2', 'a999', 'a12'],
      gemeenten: ['utrecht'],
      fetchImpl: fixtureFetch(new Set(), new Set(['roads/a12.json'])),
      isEntityFile: mods.load.isEntityFile,
      warn: (m) => warnings.push(m),
    });
    assert.equal(files.roads.get('a2').length, 2);
    assert.equal(files.roads.get('a999'), null);
    assert.equal(files.roads.get('a12'), undefined);
    assert.ok(Array.isArray(files.gemeenten.get('utrecht')));
    assert.equal(files.failed, 1);
    assert.match(warnings[0], /roads\/a12\.json niet geladen \(HTTP 500\)/);
  });

  it('builds snapshots for road, gemeente and woonplaats pages; a failed file falls back to the index', async () => {
    const mods = await loadSnapshotModules();
    const files = await loadEntityFiles({
      dataBase: 'https://data.example.nl/v1/',
      roads: ['a2', 'a12'],
      gemeenten: ['utrecht'],
      fetchImpl: fixtureFetch(new Set(), new Set(['roads/a12.json'])),
      isEntityFile: mods.load.isEntityFile,
      warn: () => {},
    });
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files, now: NOW });

    const a2 = snapshotFor({ type: 'road', entity: { road: 'A2', slug: 'a2', type: 'A' } }, { mapHref: '/' });
    assert.equal(a2.count, 2);
    assert.match(a2.agendaHtml, /Wanneer is de A2 dicht\?/);
    assert.match(a2.asOf, /9 sep/);

    const a12 = snapshotFor({ type: 'road', entity: { road: 'A12', slug: 'a12', type: 'A' } }, { mapHref: '/' });
    const a12Index = live.index.rows.filter((r) => mods.entity.matchesRoad(r[5], 'A12')).length;
    assert.ok(a12Index > 0, 'the fixture index has A12 rows');
    assert.ok(a12.count > 0, 'the index fallback found the A12 items');

    const utrecht = snapshotFor({ type: 'place', kind: 'gemeente', entity: { naam: 'Utrecht', slug: 'utrecht' } }, { mapHref: '/' });
    assert.ok(utrecht.count > 0);
    assert.match(utrecht.agendaHtml, /Wegafsluitingen in Utrecht/);

    const all = files.gemeenten.get('utrecht');
    const villages = new Set(all.map((it) => it.f.properties.woonplaats).filter(Boolean));
    const village = [...villages][0];
    const wp = snapshotFor({ type: 'place', kind: 'woonplaats', entity: { naam: village, gemeente: 'Utrecht', slug: 'x' } }, { mapHref: '/' });
    assert.ok(wp.count > 0 && wp.count <= utrecht.count);

    assert.equal(snapshotFor({ type: 'bridge', entity: { id: 'x' } }, { mapHref: '/' }), null);

    // A place with nothing reported: the answer card already says "Niets gemeld"; "Nee, … in X" per
    // day would only be the same sentences again on ~2,000 pages.
    const empty = snapshotFor({ type: 'place', kind: 'woonplaats', entity: { naam: 'Nergensdorp', gemeente: 'Utrecht', slug: 'x' } }, { mapHref: '/' });
    assert.equal(empty.count, 0);
    assert.equal(empty.agendaHtml, '');
    assert.deepEqual([empty.closures.named, empty.closures.others], [[], 0]);
  });

  // The street pages were reachable only through the chips at the foot of a place page.
  it('links the rows of a place to the street pages of this build', async () => {
    const mods = await loadSnapshotModules();
    const closed = {
      f: { type: 'Feature', geometry: { type: 'Point', coordinates: [5.12, 52.09] }, properties: { id: 'S1', cat: 'afsluiting', sub: 'carriagewayClosures', sev: 4, title: 'Dorpsstraat, Utrecht', gemeente: 'Utrecht', woonplaats: 'Utrecht', start: '2026-09-01T00:00:00Z', end: '2026-12-01T00:00:00Z', closed: true, imp: 'dicht', src: 'Gemeente Utrecht' } },
      d: { id: 'S1', src: 'Gemeente Utrecht', upd: '2026-09-01T00:00:00Z', street: 'Dorpsstraat' },
    };
    const files = { roads: new Map(), gemeenten: new Map([['utrecht', [closed]]]), failed: 0 };
    const snapshotFor = createSnapshotter({ mods, live: { index: readJson('index/all.json'), meta: readJson('meta.json') }, files, now: NOW });
    const page = { type: 'place', kind: 'gemeente', entity: { naam: 'Utrecht', slug: 'utrecht' } };
    assert.match(snapshotFor(page, { mapHref: '/', streetHrefs: new Set(['/straat/dorpsstraat-utrecht/']) }).listHtml, /href="\/straat\/dorpsstraat-utrecht\/"/);
    assert.doesNotMatch(snapshotFor(page, { mapHref: '/' }).listHtml, /\/straat\//);
    // Its own page says the place in its heading and never links to itself.
    const own = snapshotFor({ type: 'street', entity: { street: 'Dorpsstraat', named: 'de Dorpsstraat', woonplaats: 'Utrecht', gemeente: 'Utrecht', gemeenteSlug: 'utrecht' } }, { mapHref: '/', streetHrefs: new Set(['/straat/dorpsstraat-utrecht/']) });
    assert.doesNotMatch(own.listHtml, /href="\/straat\//);
    assert.match(own.listHtml, /class="item__title" title="Dorpsstraat">/);
  });

  it('writes at most BRIDGE_SNAPSHOT_SLOTS openings of a busy bridge into the HTML', async () => {
    const mods = await loadSnapshotModules();
    const openings = Array.from({ length: 60 }, (_, i) => [new Date(NOW + (i + 1) * 3_600_000).toISOString(), new Date(NOW + (i + 1) * 3_600_000 + 600_000).toISOString()]);
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json'), bridges: { bridges: [{ id: 'B', openNow: false, openings }] } };
    const html = createSnapshotter({ mods, live, files: null, now: NOW })({ type: 'bridge', entity: { id: 'B' } }, { mapHref: '/' }).openingsHtml;
    assert.equal((html.match(/class="bridge-openings__slot"/g) ?? []).length, BRIDGE_SNAPSHOT_SLOTS);
    assert.match(html, /60 geplande openingen/);
    assert.match(html, new RegExp(`En nog ${60 - BRIDGE_SNAPSHOT_SLOTS} openingen`));
    assert.doesNotMatch(html, />\s{2,}</, 'no indentation whitespace between the tags');
  });

  it('gives /afsluitingen/ and /dit-weekend/ their summary and first rows, /files/ nothing', async () => {
    const mods = await loadSnapshotModules();
    const live = { index: readJson('index/all.json'), bridges: readJson('bruggen.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files: null, now: NOW });
    const closures = snapshotFor({ type: 'list', list: 'afsluitingen' }, { mapHref: '/' });
    assert.ok(closures.summary.length > 0);
    assert.match(text(closures.listHtml), new RegExp(`^Stand van ${closures.asOf}: `));
    assert.ok((closures.listHtml.match(/<a class="item[" ]/g) ?? []).length > 0);
    assert.ok(snapshotFor({ type: 'list', list: 'weekend' }, { mapHref: '/' }));
    assert.equal(snapshotFor({ type: 'list', list: 'files' }, { mapHref: '/' }), null);
  });

  // 2 January 2027: "stilstaand voertuig · sinds 05:23" and an open bridge stood in the HTML of seven provinces.
  it('leaves out what is gone within the hour, like a road page', async () => {
    const mods = await loadSnapshotModules();
    const index = readJson('index/all.json');
    const row = (id, cat, sub) => index.rows[0].map((v, i) => ({ 0: id, 1: cat, 2: sub, 4: `A2 · ${id}`, 5: 'A2', 6: 'A', 9: 'Utrecht', 10: '2026-09-09T05:00Z', 11: cat === 'afsluiting' ? '2026-09-10T05:00Z' : null, 14: 1, 16: 1, 17: 'dicht' })[i] ?? v);
    const rows = [row('Brug', 'brug', 'bridgeSwingInOperation'), row('Ongeval', 'incident', 'accident'), row('File', 'file', 'stationaryTraffic'), row('Werk', 'afsluiting', 'roadClosed')];
    const snapshotFor = createSnapshotter({ mods, live: { index: { ...index, rows }, meta: readJson('meta.json') }, files: null, now: NOW });
    for (const page of [{ type: 'province', entity: { name: 'Utrecht' } }, { type: 'list', list: 'vandaag' }, { type: 'list', list: 'afsluitingen' }]) {
      const { listHtml } = snapshotFor(page, { mapHref: '/' });
      assert.match(listHtml, /Werk/);
      assert.doesNotMatch(text(listHtml), /Brug|Ongeval|File/, JSON.stringify(page));
      assert.match(text(listHtml), /^Stand van [^(]*\(zonder files, ongevallen en brugopeningen\)/, 'and says so, or the number beside it is a riddle');
    }
    const works = createSnapshotter({ mods, live: { index: { ...index, rows: rows.slice(-1) }, meta: readJson('meta.json') }, files: null, now: NOW });
    assert.doesNotMatch(text(works({ type: 'list', list: 'vandaag' }, { mapHref: '/' }).listHtml), /zonder files/, 'nothing left out, nothing to say');
  });

  // The page that is built on Monday at 05:45 stays until the afternoon: it listed the weekend that was over at 06:00.
  it('/dit-weekend/ built on Monday before 06:00 is about the weekend that comes', async () => {
    const mods = await loadSnapshotModules();
    const index = readJson('index/all.json');
    const row = (id, start, end) => index.rows[0].map((v, i) => ({ 0: id, 1: 'afsluiting', 2: 'roadClosed', 4: `A2 · ${id}`, 5: 'A2', 6: 'A', 10: start, 11: end, 16: 0, 17: 'dicht' })[i] ?? v);
    const rows = [row('Voorbij', '2026-09-11T20:00Z', '2026-09-14T05:00Z'), row('Komend', '2026-09-18T20:00Z', '2026-09-21T03:00Z')];
    const listAt = (now) => text(createSnapshotter({ mods, live: { index: { ...index, rows }, meta: readJson('meta.json') }, files: null, now: Date.parse(now) })({ type: 'list', list: 'weekend' }, { mapHref: '/' }).listHtml);
    const early = listAt('2026-09-14T03:45:00Z');
    assert.match(early, /Komend/);
    assert.doesNotMatch(early, /Voorbij/);
    assert.match(listAt('2026-09-13T12:45:00Z'), /Voorbij/, 'on Sunday it is the weekend that is there');
  });

  it('gives a province page today\'s rows of its own province only, with its map link', async () => {
    const mods = await loadSnapshotModules();
    const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files: null, now: NOW });
    const brabant = snapshotFor({ type: 'province', entity: { name: 'Noord-Brabant' } }, { mapHref: '/#c=5.2,51.6&z=9' });
    assert.ok(brabant, 'the fixture index has Brabant rows');
    assert.match(text(brabant.listHtml), new RegExp(`^Stand van ${brabant.asOf}: `));
    assert.match(brabant.listHtml, /Den Bosch/, 'a Brabant melding is listed');
    for (const other of ['Utrecht', 'Groningen', 'Vinkeveen']) assert.doesNotMatch(text(brabant.listHtml), new RegExp(`bij ${other}`), `${other} is not in Brabant`);
    assert.equal(snapshotFor({ type: 'province', entity: { name: 'Nergenshuizen' } }, { mapHref: '/' }), null, 'no rows: no snapshot');
  });

  it('hands every page the closures its meta description may name', async () => {
    const mods = await loadSnapshotModules();
    const long = (id, props, d) => ({
      f: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[5.1, 52.1], [5.11, 52.1]] }, properties: { id, cat: 'afsluiting', sub: 'roadClosed', sev: 4, src: 'NDW', start: '2026-09-01T05:00:00Z', end: '2026-10-30T15:00:00Z', imp: 'dicht', ...props } },
      d: { id, src: 'NDW', ...d },
    });
    const files = {
      roads: new Map([['a2', [long('A', { title: 'A2 · Urmond → Born', road: 'A2', roadType: 'A' }, { from: 'Urmond', to: 'Born' })]]]),
      gemeenten: new Map([['utrecht', [long('B', { title: 'Biltstraat, Utrecht', gemeente: 'Utrecht', woonplaats: 'Utrecht' }, { street: 'Biltstraat' })]]]),
      failed: 0,
    };
    const snapshotFor = createSnapshotter({ mods, live: { index: { rows: [] }, meta: readJson('meta.json') }, files, now: NOW });
    const closuresOf = (page) => snapshotFor(page, { mapHref: '/' }).closures.named;
    assert.deepEqual(closuresOf({ type: 'road', entity: { road: 'A2', slug: 'a2', type: 'A' } }), [{ name: 'Urmond → Born', when: 'tot vr 30 okt' }]);
    assert.deepEqual(closuresOf({ type: 'place', kind: 'gemeente', entity: { naam: 'Utrecht', slug: 'utrecht' } }), [{ name: 'Biltstraat', when: 'tot vr 30 okt' }]);
  });

  it('gives a bridge its next opening, or nothing when none is planned', async () => {
    const mods = await loadSnapshotModules();
    const bridges = readJson('bruggen.json');
    const live = { index: readJson('index/all.json'), bridges, meta: readJson('meta.json') };
    const snapshotFor = createSnapshotter({ mods, live, files: null, now: NOW });
    const open = bridges.bridges.find((b) => b.openNow);
    assert.match(snapshotFor({ type: 'bridge', entity: { id: open.id } }, { mapHref: '/' }).openingsHtml, /de brug stond open voor de scheepvaart/);
    const planned = bridges.bridges.find((b) => !b.openNow && b.openings.length > 0);
    if (planned) {
      const html = snapshotFor({ type: 'bridge', entity: { id: planned.id } }, { mapHref: '/' }).openingsHtml;
      assert.match(html, /geplande opening/);
      // The openings themselves, per day with their times: what a reader of the HTML came for.
      assert.match(html, /<li class="bridge-openings__day">/);
      assert.match(html, /<time datetime="[^"]+">\d\d:\d\d<\/time>–<time/);
      assert.doesNotMatch(html, /Vandaag|Morgen/, 'the HTML outlives the day it was built: no relative day names');
    }
    assert.equal(snapshotFor({ type: 'bridge', entity: { id: 'ONBEKEND' } }, { mapHref: '/' }), null);
  });

  it("a bridge's fingerprint follows its published schedule, not the clock", async () => {
    const mods = await loadSnapshotModules();
    const openings = [[new Date(NOW + 3_600_000).toISOString(), new Date(NOW + 4_200_000).toISOString()]];
    const live = (list, openNow = false) => ({ index: readJson('index/all.json'), meta: readJson('meta.json'), bridges: { bridges: [{ id: 'B', openNow, openings: list }] } });
    const page = { type: 'bridge', entity: { id: 'B' } };
    const at = (l, now) => createFingerprinter({ mods, live: l, files: null, now })(page);
    assert.equal(at(live(openings), NOW), at(live(openings), NOW + 10 * 3_600_000), 'ten hours later, same feed');
    assert.equal(at(live(openings), NOW), at(live(openings, true), NOW), '"open now" flips by the minute');
    assert.notEqual(at(live(openings), NOW), at(live([]), NOW));
    assert.equal(createFingerprinter({ mods, live: { index: readJson('index/all.json') }, files: null, now: NOW })(page), null, 'no bridge feed: unknown');
  });

  it('stops fetching when its time budget is used up: the rest falls back to the index', async () => {
    const mods = await loadSnapshotModules();
    const hanging = (url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('afgebroken')), { once: true }));
    const t0 = Date.now();
    const files = await loadEntityFiles({ dataBase: 'https://data.example.nl/v1/', roads: ['a1', 'a2', 'a4'], gemeenten: [], fetchImpl: hanging, isEntityFile: mods.load.isEntityFile, warn: () => {}, budgetMs: 50 });
    assert.ok(Date.now() - t0 < 5_000, 'did not wait for the per-file timeouts');
    assert.equal(files.failed, 3);
    assert.equal(files.roads.get('a2'), undefined);
  });

  it('makes no snapshots without live data', () => {
    assert.equal(createSnapshotter({ mods: {}, live: null, files: null, now: NOW }), null);
  });
});
