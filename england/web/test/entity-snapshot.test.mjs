/**
 * The build side of the server-visible content (scripts/lib/snapshot.mjs): which data files the
 * build reads, and the snapshot each road, area, place, street, region and list page gets from
 * them, so crawlers that run no script read the answer and the list. Pinned with the fixture
 * data at its "now" (Wednesday 9 September 2026, 13:30 in London).
 * The snapshot texts themselves are src/ui/entity-snapshot.ts and src/ui/road-questions.ts.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DATA_FILE_OF, acceptDataFile, createFingerprinter, createSnapshotter, loadDataFiles, loadSnapshotModules } from '../scripts/lib/snapshot.mjs';
import { readJson } from './helpers/fixtures.mjs';
import { FIXTURE_NOW, textOf } from './helpers/gen.mjs';

const NOW = FIXTURE_NOW.getTime();
const BASE = 'https://data.example.co.uk/v1/';
const mods = await loadSnapshotModules();
const live = { index: readJson('index/all.json'), meta: readJson('meta.json') };

/** A fetch that serves the fixture files, with 404 and 500 where asked. */
const fixtureFetch = ({ missing = [], failing = [], bad = [] } = {}) => async (url) => {
  const rel = new URL(url).pathname.replace(/^\/v1\//, '');
  if (failing.includes(rel)) return { ok: false, status: 500, json: async () => ({}) };
  if (bad.includes(rel)) return { ok: true, status: 200, json: async () => ({ v: 1, items: 'not a list' }) };
  if (missing.includes(rel)) return { ok: false, status: 404, json: async () => null };
  try {
    const body = readJson(rel);
    return { ok: true, status: 200, json: async () => body };
  } catch {
    return { ok: false, status: 404, json: async () => null };
  }
};

const load = (jobs, fetchOpts, warn = () => {}) =>
  loadDataFiles({ source: { base: BASE, fetchImpl: fixtureFetch(fetchOpts) }, jobs, accept: acceptDataFile(mods), warn });

describe('loadDataFiles', () => {
  it('names the files by contract code: roads/, gemeenten/ and minor/', () => {
    assert.equal(DATA_FILE_OF.road('a1-m'), 'roads/a1-m.json');
    assert.equal(DATA_FILE_OF.gemeente('kent'), 'gemeenten/kent.json');
    assert.equal(DATA_FILE_OF.minor('kent'), 'minor/kent.json');
  });

  it('keeps the items, null for a 404, undefined (with a warning) for a failure or a broken file', async () => {
    const warnings = [];
    const files = await load(
      [
        { kind: 'road', slug: 'm25' },
        { kind: 'road', slug: 'm999' },
        { kind: 'road', slug: 'a2' },
        { kind: 'gemeente', slug: 'kent' },
        { kind: 'gemeente', slug: 'leeds' },
        { kind: 'minor', slug: 'kent' },
      ],
      { failing: ['roads/a2.json'], bad: ['gemeenten/leeds.json'] },
      (m) => warnings.push(m),
    );
    assert.ok(Array.isArray(files.road.get('m25')) && files.road.get('m25').length > 0);
    assert.equal(files.road.get('m999'), null);
    assert.equal(files.road.get('a2'), undefined);
    assert.ok(Array.isArray(files.gemeente.get('kent')));
    assert.equal(files.gemeente.get('leeds'), undefined);
    assert.ok(Array.isArray(files.minor.get('kent')));
    assert.equal(files.failed, 2);
    assert.match(warnings.join('\n'), /roads\/a2\.json not loaded \(HTTP 500\)/);
    assert.match(warnings.join('\n'), /gemeenten\/leeds\.json not loaded \(not a valid entity file\)/);
  });

  it('stops fetching when its time budget is used up: the rest falls back to the index', async () => {
    const hanging = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    const t0 = Date.now();
    const jobs = ['m1', 'm25', 'a2'].map((slug) => ({ kind: 'road', slug }));
    const files = await loadDataFiles({ source: { base: BASE, fetchImpl: hanging }, jobs, accept: acceptDataFile(mods), warn: () => {}, budgetMs: 50 });
    assert.ok(Date.now() - t0 < 5_000, 'did not wait for the per-file timeouts');
    assert.equal(files.failed, 3);
    assert.equal(files.road.get('m25'), undefined);
  });
});

describe('createSnapshotter', async () => {
  const files = await load(
    [
      { kind: 'road', slug: 'm25' },
      { kind: 'road', slug: 'a2' },
      { kind: 'gemeente', slug: 'kent' },
      { kind: 'minor', slug: 'kent' },
    ],
    { failing: ['roads/a2.json'] },
  );
  const snapshotFor = createSnapshotter({ mods, live, files, now: NOW });
  const area = { type: 'place', kind: 'gemeente', entity: { name: 'Kent', slug: 'kent' } };
  const place = (name) => ({ type: 'place', kind: 'woonplaats', entity: { name, slug: 'x' }, areaName: 'Kent', areaSlug: 'kent' });

  it('a road: its file, the moment of the data, the questions and today\'s answer for the description', () => {
    const m25 = snapshotFor({ type: 'road', entity: { road: 'M25', slug: 'm25', type: 'M' } }, { mapHref: '/#road=m25' });
    assert.equal(m25.count, files.road.get('m25').length);
    assert.equal(m25.asOf, 'Wed 9 Sep 13:00');
    assert.match(m25.questionsHtml, /Is the M25 closed tonight\?/);
    assert.match(m25.todayAnswer, /^(Yes|No)\b/);
    assert.ok(m25.questionsHtml.includes(m25.todayAnswer.slice(0, 20).replace(/&/g, '&amp;')), 'the same sentence as the question block');
    assert.ok(m25.authorities.length > 0);
    assert.ok(Array.isArray(m25.bbox) && m25.bbox.length === 4);
  });

  it('a road whose file failed falls back to the index points', () => {
    const a2Rows = live.index.rows.filter((r) => mods.entity.matchesRoad(r[5], 'A2')).length;
    assert.ok(a2Rows > 0, 'the fixture index has A2 rows');
    const a2 = snapshotFor({ type: 'road', entity: { road: 'A2', slug: 'a2', type: 'A' } }, { mapHref: '/' });
    assert.ok(a2.count > 0, 'the index fallback found the A2 items');
  });

  it('an area: all of its file, its smaller works and the roads in it', () => {
    const kent = snapshotFor(area, { mapHref: '/' });
    assert.ok(kent.count > 0);
    assert.match(kent.questionsHtml, /in Kent/);
    assert.equal(kent.minor.count, files.minor.get('kent').length);
    assert.ok(kent.minor.html.startsWith('<ul class="minor-works__list">'));
    assert.ok(kent.roads.some((r) => r.road === 'M25'));
  });

  it('a place: only the notices of that place, matched as the page script matches them', () => {
    const kent = snapshotFor(area, { mapHref: '/' });
    const maidstone = snapshotFor(place('Maidstone'), { mapHref: '/' });
    assert.ok(maidstone.count > 0 && maidstone.count < kent.count);
    assert.equal(snapshotFor(place('MAIDSTONE'), { mapHref: '/' }).count, maidstone.count, 'any case');
    assert.match(textOf(maidstone.listHtml), /Maidstone/);
  });

  it('a place with nothing listed: count 0 and no question block (the card already says so)', () => {
    const empty = snapshotFor(place('Nowhere Green'), { mapHref: '/' });
    assert.equal(empty.count, 0);
    assert.equal(empty.questionsHtml, '');
    assert.match(textOf(empty.listHtml), /^\s*As of Wed 9 Sep 13:00: /);
  });

  it('gives /road-closures/ and /this-weekend/ their summary and first rows; other lists nothing', () => {
    const closures = snapshotFor({ type: 'list', list: 'closures' }, { mapHref: '/' });
    assert.ok(closures.summary.length > 0);
    assert.match(textOf(closures.listHtml), /^\s*As of Wed 9 Sep 13:00: /);
    assert.ok((closures.listHtml.match(/<a class="item[" ]/g) ?? []).length > 0);
    assert.ok(snapshotFor({ type: 'list', list: 'weekend' }, { mapHref: '/' }));
    assert.equal(snapshotFor({ type: 'list', list: 'roads' }, { mapHref: '/' }), null);
    assert.equal(snapshotFor({ type: 'static' }, { mapHref: '/' }), null);
  });

  // 14 Dec 2026: the build wrote "And 4 more: see them on the map" and the page script, a moment
  // later, "And 4 more notices: view them on the map". One sentence, from one place.
  it('a list cut at the row limit ends with the same line the page script writes', () => {
    const closed = live.index.rows.filter((row) => row[17] === 'dicht');
    assert.ok(closed.length > 0, 'the fixture has closures');
    // Thirty closures on thirty different roads, so none are grouped together.
    const road = (i) => `A${600 + i}`;
    const fields = { 0: (v, i) => `${v}-copy-${i}`, 4: (_, i) => `${road(i)} High Street`, 5: (_, i) => road(i) };
    const many = Array.from({ length: 30 }, (_, i) => closed[i % closed.length].map((v, k) => (fields[k] ? fields[k](v, i) : v)));
    const busy = createSnapshotter({ mods, live: { ...live, index: { ...live.index, rows: many } }, files, now: NOW });
    const snap = busy({ type: 'list', list: 'closures' }, { mapHref: '/' });
    assert.match(textOf(snap.listHtml), /And \d+ more notices: view them on the map\s*\./);
  });

  it("gives a region page today's rows of its own region only", () => {
    const se = snapshotFor({ type: 'region', entity: { name: 'South East' } }, { mapHref: '/' });
    assert.ok(se, 'the fixture index has South East rows');
    assert.match(textOf(se.listHtml), /^\s*As of Wed 9 Sep 13:00: /);
    assert.doesNotMatch(textOf(se.listHtml), /Leeds|Westminster|Norwich/);
    assert.equal(snapshotFor({ type: 'region', entity: { name: 'Nowhere' } }, { mapHref: '/' }), null, 'no rows: no snapshot');
  });

  it('makes no snapshots without live data', () => {
    assert.equal(createSnapshotter({ mods, live: null, files: null, now: NOW }), null);
  });
});

describe('createFingerprinter', async () => {
  const jobs = [{ kind: 'road', slug: 'm25' }, { kind: 'gemeente', slug: 'kent' }, { kind: 'minor', slug: 'kent' }];
  const files = await load(jobs);
  const area = { type: 'place', kind: 'gemeente', entity: { name: 'Kent', slug: 'kent' } };
  const m25 = { type: 'road', entity: { road: 'M25', slug: 'm25', type: 'M' } };
  const at = (f, now = NOW) => createFingerprinter({ mods, live, files: f, now });

  it('follows what the page shows: its notices and its smaller works', () => {
    const fp = at(files);
    assert.match(fp(m25), /^[0-9a-f]+$/);
    const fewer = { ...files, road: new Map([['m25', files.road.get('m25').slice(1)]]) };
    assert.notEqual(at(fewer)(m25), fp(m25));
    const minor = { ...files, minor: new Map([['kent', files.minor.get('kent').slice(1)]]) };
    assert.notEqual(at(minor)(area), fp(area));
  });

  it('is null where there is nothing to judge: a list page, or no live data', () => {
    assert.equal(at(files)({ type: 'list', list: 'closures' }), null);
    assert.equal(createFingerprinter({ mods, live: null, files, now: NOW }), null);
  });
});
