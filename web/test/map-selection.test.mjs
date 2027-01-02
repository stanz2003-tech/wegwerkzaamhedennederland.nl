/**
 * The map page's filtering and list order, moved out of main.ts (ui/map-selection.ts). The list
 * order may change; no item may be dropped, and within "Ernstigste eerst" no row may stand above
 * a heavier one.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { forecast, mapSelection, panelAnswer, time, urlState, verdict } from './helpers/src.mjs';

const { judge, orderForList, selectForQuestion, needsGepland, inTime, withVerdict } = mapSelection;
const layers = await import(new URL('../src/map/layers.ts', import.meta.url).href);
const { DEFAULT_URL_STATE } = urlState;
const rank = (level) => verdict.VERDICT_SEVERITY.indexOf(level);
const actueel = JSON.parse(readFileSync(new URL('../fixtures/data/werk-actueel.geojson', import.meta.url), 'utf8')).features;
const live = JSON.parse(readFileSync(new URL('../fixtures/data/live.geojson', import.meta.url), 'utf8')).features;
const items = [...live, ...actueel];
const NOW = Date.parse('2026-09-23T10:00:00Z');

describe('map selection (ui/map-selection.ts)', () => {
  it('"Ernstigste eerst" keeps every item and never puts a lighter row above a heavier one', () => {
    for (const mode of ['auto', 'vracht', 'fiets']) {
      for (const road of [null, 'A27', 'A2']) {
        const q = { ...DEFAULT_URL_STATE, road };
        const { base } = selectForQuestion(items, q, null, NOW);
        const judged = judge(base, mode, NOW, null);
        const ordered = orderForList(judged, 'impact', null, NOW, road);
        assert.deepEqual(new Set(ordered.map((f) => f.properties.id)), new Set(base.map((f) => f.properties.id)), `${mode} ${road}`);
        const level = new Map(judged.map((j) => [j.f.properties.id, j.level]));
        for (let i = 1; i < ordered.length; i++) {
          assert.ok(rank(level.get(ordered[i - 1].properties.id)) <= rank(level.get(ordered[i].properties.id)), `${mode} ${road} row ${i}`);
        }
      }
    }
  });

  it('a picked day judges the pills over the whole window, never lighter than at its start', () => {
    const window = { from: NOW, to: NOW + 24 * 3600_000 };
    const atStart = new Map(judge(items, 'auto', NOW, null).map((j) => [j.f.properties.id, j.level]));
    for (const j of judge(items, 'auto', NOW, window)) {
      if (atStart.get(j.f.properties.id) === 'nvt') continue;
      assert.ok(rank(j.level) <= rank(atStart.get(j.f.properties.id)) || j.level === 'onbekend', j.f.properties.id);
    }
  });

  it('road mode keeps every item of the road for the answer, whatever the moment', () => {
    const q = { ...DEFAULT_URL_STATE, road: 'A27', moment: NOW + 400 * 24 * 3600_000 };
    const { base, roadAll } = selectForQuestion(items, q, null, NOW);
    assert.ok(roadAll.length >= base.length);
    assert.ok(roadAll.every((f) => /^A\s*0*27$/i.test(f.properties.road ?? '')));
  });

  it('needs werk-gepland only for a question past now', () => {
    assert.equal(needsGepland({ ...DEFAULT_URL_STATE }, NOW), false);
    assert.equal(needsGepland({ ...DEFAULT_URL_STATE, time: 'morgen' }, NOW), true);
    assert.equal(needsGepland({ ...DEFAULT_URL_STATE, moment: NOW + 3600_000 }, NOW), true);
    assert.equal(needsGepland({ ...DEFAULT_URL_STATE, day: '2026-09-30' }, NOW), true);
    const item = items[0].properties;
    assert.equal(typeof inTime(item, { ...DEFAULT_URL_STATE }, NOW), 'boolean');
  });

  it('the time filter worked out once per question selects exactly what the per-item check does', () => {
    // The original per-item form of inTime: the window recomputed for every item (slow, ~300 ms
    // over the full data set on every tap of a time chip). The hoisted form must agree item by item.
    const reference = (p, q, now) => {
      if (q.moment !== null) return time.isActiveAt(p, q.moment) && forecast.liveAppliesAt(p, q.moment, now);
      const day = panelAnswer.dayWindowOf(q, now);
      if (day) return time.overlapsWindow(p, day.from, day.to) && forecast.liveAppliesAt(p, day.from, now);
      if (q.time === 'nu') return time.isActiveAt(p, now);
      const { from, to } = time.timeWindowRange(q.time, now);
      return time.overlapsWindow(p, from, to) && forecast.liveAppliesAt(p, from, now);
    };
    const gepland = JSON.parse(readFileSync(new URL('../fixtures/data/werk-gepland.geojson', import.meta.url), 'utf8')).features;
    const all = [...items, ...gepland];
    const questions = [
      ...['nu', 'vandaag', 'morgen', 'weekend'].map((t) => ({ ...DEFAULT_URL_STATE, time: t })),
      { ...DEFAULT_URL_STATE, moment: NOW + 30 * 3600_000 },
      { ...DEFAULT_URL_STATE, day: '2026-09-25', part: null },
      { ...DEFAULT_URL_STATE, day: '2026-09-25', part: 'nacht' },
    ];
    for (const q of questions) {
      const want = all.filter((f) => reference(f.properties, q, NOW)).map((f) => f.properties.id);
      const got = selectForQuestion(all, q, null, NOW).base.map((f) => f.properties.id);
      assert.deepEqual(got, want, JSON.stringify({ time: q.time, moment: q.moment, day: q.day, part: q.part }));
      assert.ok(all.every((f) => inTime(f.properties, q, NOW) === reference(f.properties, q, NOW)));
    }
  });

  // The list for "Morgen" had the bridges that were open at that moment, the answer above it did not.
  it('"Morgen" and a picked day leave out what is only about this hour', () => {
    const open = { id: 'b', cat: 'brug', sub: 'bridgeOpening', sev: 3, title: 'Brug', src: 'NDW', imp: 'dicht', start: '2026-09-23T09:55:00Z' };
    const isIn = (q, now) => inTime(open, { ...DEFAULT_URL_STATE, ...q }, now);
    assert.deepEqual(['nu', 'vandaag', 'morgen', 'weekend'].map((chip) => isIn({ time: chip }, NOW)), [true, true, false, false]);
    const late = Date.parse('2026-09-23T21:30:00Z');
    assert.equal(isIn({ day: '2026-09-24', part: null }, late), false, 'half an hour before that day');
    assert.equal(isIn({ time: 'morgen' }, late), false);
    assert.equal(isIn({ day: '2026-09-23', part: null }, late), true);
  });

  it('hands the map only what its layers paint with, and every property they read', () => {
    // MapLibre copies every property to its worker on each chip tap; a slim feature keeps that
    // copy small. A layer that starts reading another property must fail here, not paint grey.
    const read = new Set();
    const walk = (x) => {
      if (!Array.isArray(x)) return x && typeof x === 'object' ? Object.values(x).forEach(walk) : undefined;
      if (x[0] === 'get' && typeof x[1] === 'string') read.add(x[1]);
      x.forEach(walk);
    };
    for (const theme of ['light', 'dark']) walk(layers.overlayLayers({ theme, labelFont: ['x'], cluster: true }));
    walk(layers.CLUSTER_PROPERTIES);
    // `len` is set by splitFeatures on the stand-in dot of a short line (map/stand-in.ts, 2026-12-21).
    const clusterOnly = new Set(['point_count', 'point_count_abbreviated', 'worst', 'len']);
    const judged = judge(items, 'auto', NOW, null);
    for (const j of judged) {
      const f = withVerdict(j);
      const keys = Object.keys(f.properties);
      for (const key of read) if (!clusterOnly.has(key) && key !== 'sub') assert.ok(keys.includes(key), `${key} missing on ${j.f.properties.id}`);
      assert.ok(keys.every((k) => ['id', 'cat', 'sev', 'v', 'sub'].includes(k)), keys.join());
      assert.equal(f.id, j.f.properties.id);
      assert.equal(f.properties.v, j.level);
      assert.equal(f.properties.sub, j.f.properties.sub);
      assert.equal(f.geometry, j.f.geometry);
    }
    assert.deepEqual([...read].filter((k) => !clusterOnly.has(k)).sort(), ['cat', 'sev', 'sub', 'v']);
  });
});
