/**
 * Contract regression net, part 1: file set, manifest hashes, meta.json, the three GeoJSON
 * collections and the named cases of web/fixtures/data/** (written by scripts/make-fixtures.mjs).
 * Part 2 (index rows, detail shards, entity and minor files, generator) lives in
 * fixtures-index.test.mjs.
 *
 * The fixture copies the shapes of a real England pipeline run (1 Dec 2026, 28,814 items) and
 * uses real names from england/pipeline/static/*.json. If the pipeline output or the contract
 * in web/src/data/types.ts changes, these tests are the first thing that breaks.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ISO_MINUTE, coordsOf, inEngland, loadDetails, loadFixtureData, readFixture, sha1 } from './helpers/fixtures.mjs';
import { dataLoad, filter, time, types } from './helpers/src.mjs';

const { DETAIL_SHARDS, REGIONS, ROAD_TYPES } = types;
const { isItemCollection, isMeta, sanitizeFeatures } = dataLoad;
const { bboxOf } = filter;
const { isActiveAt } = time;

const registry = (name) => JSON.parse(readFileSync(new URL(`../../pipeline/static/${name}.json`, import.meta.url), 'utf8'));
const AREAS = registry('areas').areas;
const PLACES = registry('places').places;

const CATEGORY_SET = new Set(types.CATEGORIES);
const REGION_NAMES = new Set(Object.values(REGIONS));
const IMPACTS = ['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'];
const VEHICLES = ['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'pedestrian', 'other'];
const FIVE_AREAS = ['kent', 'leeds', 'shropshire', 'westminster', 'norfolk'];

const data = loadFixtureData();
const NOW = data.now;
const allFeatures = data.allFeatures;
const activeFeatures = data.activeFeatures;
const details = loadDetails(data.detailFiles);
const byId = new Map(allFeatures.map((f) => [f.properties.id, f.properties]));
const detailOf = (id) => details.get(id)?.detail;

describe('file set and manifest', () => {
  it('contains every file of the contract and the road and area files the tests use', () => {
    const required = [
      'meta.json', 'werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson', 'index/all.json', 'manifest.json',
      'roads/m25.json', 'roads/a14.json', 'roads/a38.json', 'roads/a2.json', 'roads/a1-m.json',
      ...FIVE_AREAS.flatMap((slug) => [`gemeenten/${slug}.json`, `minor/${slug}.json`]),
    ];
    for (const rel of required) assert.ok(data.files.includes(rel), `missing ${rel}`);
  });

  it('has no Dutch-only files: no bridge openings, no province codes', () => {
    assert.equal(data.files.includes('bruggen.json'), false);
    assert.equal(data.files.some((f) => /PV\d{2}/.test(f)), false);
  });

  it('has one index file per ONS region plus the no-region bucket', () => {
    const expected = [...Object.keys(REGIONS), '_'].map((c) => `index/prov/${c}.json`).sort();
    assert.deepEqual([...data.provFiles].sort(), expected);
    assert.equal(Object.keys(REGIONS).length, 9);
  });

  it('writes all eight detail shards with two-digit names, as the pipeline does', () => {
    assert.equal(DETAIL_SHARDS, 8);
    assert.deepEqual(data.detailFiles, ['00', '01', '02', '03', '04', '05', '06', '07'].map((n) => `detail/${n}.json`));
  });

  it('manifest lists exactly the other files with their sha1', () => {
    const listed = Object.keys(data.manifest).sort();
    const onDisk = data.files.filter((f) => f !== 'manifest.json').sort();
    assert.deepEqual(listed, onDisk);
    for (const [rel, hash] of Object.entries(data.manifest)) {
      assert.match(hash, /^[0-9a-f]{40}$/, `${rel} hash format`);
      assert.equal(sha1(readFixture(rel)), hash, `${rel} content matches its manifest hash`);
    }
  });

  it('every file is minified JSON (no pretty printing)', () => {
    for (const rel of data.files) assert.equal(readFixture(rel).includes('\n'), false, `${rel} is one line`);
  });
});

describe('meta.json', () => {
  it('passes the frontend validator and has the agreed shape', () => {
    assert.equal(isMeta(data.meta), true);
    assert.match(data.meta.generated, ISO_MINUTE);
    assert.equal(data.meta.version, '4');
    assert.equal(typeof data.meta.dropped, 'number');
    assert.equal(typeof data.meta.runMs, 'number');
    assert.equal(typeof data.meta.peakRssMb, 'number');
    assert.deepEqual(data.meta.unknownTypes, {});
    assert.equal(data.meta.merged, undefined, 'the England pipeline folds nothing together');
  });

  it('describes the three England sources', () => {
    const { streetManager, nationalHighways, tfl } = data.meta.sources;
    assert.deepEqual(Object.keys(data.meta.sources).sort(), ['nationalHighways', 'streetManager', 'tfl']);
    for (const [name, source] of Object.entries(data.meta.sources)) {
      assert.equal(source.ok, true, `${name} ok`);
      assert.ok(source.situations > 0, `${name} situations`);
      if (source.fetched !== undefined) {
        assert.match(source.fetched, ISO_MINUTE, `${name} fetched`);
        assert.ok(Date.parse(source.fetched) <= NOW, `${name} fetched before generated`);
      }
    }
    assert.equal(streetManager.url, 'Street Manager (DfT) via receiver');
    assert.equal(streetManager.items, allFeatures.filter((f) => f.properties.id.startsWith('SM-')).length);
    assert.ok(nationalHighways.url.startsWith('https://'));
    assert.equal(nationalHighways.days, 14);
    assert.equal(tfl.url, 'https://api.tfl.gov.uk/Road/all/Disruption');
  });

  it('stamps when the road and area files and the minor works were last sent', () => {
    for (const key of ['entities', 'minor']) {
      const stamp = data.meta[key];
      assert.match(stamp.at, ISO_MINUTE, `${key}.at`);
      assert.ok(Date.parse(stamp.at) <= NOW, `${key} sent before generated`);
      assert.equal(typeof stamp.due, 'boolean', `${key}.due`);
    }
    const { entities, minor, ...withoutStamps } = data.meta;
    assert.equal(isMeta(withoutStamps), true, 'a meta without the stamps still loads');
  });

  it('counts match the actual features (active = werk-actueel + live); no queues, no bridges', () => {
    const counted = (features) => {
      const counts = { werk: 0, afsluiting: 0, file: 0, incident: 0, brug: 0, evenement: 0, overig: 0 };
      for (const f of features) counts[f.properties.cat] += 1;
      return counts;
    };
    assert.deepEqual(data.meta.counts, counted(activeFeatures));
    assert.deepEqual(data.meta.upcoming, counted(data.gepland.features));
    assert.equal(data.meta.counts.file + data.meta.counts.brug, 0);
  });

  it('has the item volumes the fixture promises', () => {
    assert.equal(data.actueel.features.length, 23);
    assert.equal(data.gepland.features.length, 13);
    assert.equal(data.live.features.length, 2);
  });

  it('the horizon reaches 30 days ahead', () => {
    assert.equal(data.meta.horizon.days, 30);
    assert.equal(Date.parse(data.meta.horizon.until), NOW + 30 * 86_400_000);
  });
});

describe('GeoJSON collections', () => {
  const collections = [
    ['werk-actueel', data.actueel],
    ['werk-gepland', data.gepland],
    ['live', data.live],
  ];

  it('pass the frontend validator and survive sanitizeFeatures untouched', () => {
    for (const [name, fc] of collections) {
      assert.equal(isItemCollection(fc), true, `${name} is a FeatureCollection`);
      assert.equal(sanitizeFeatures(fc).length, fc.features.length, `${name} keeps every feature`);
    }
  });

  it('features are sorted by id, have a top-level id equal to properties.id, unique across files', () => {
    for (const [name, fc] of collections) {
      const ids = fc.features.map((f) => f.id);
      assert.deepEqual(ids, [...ids].sort(), `${name} sorted by id`);
    }
    for (const f of allFeatures) {
      assert.equal(f.type, 'Feature');
      assert.equal(f.id, f.properties.id);
    }
    const ids = allFeatures.map((f) => f.properties.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('ids tell the source: SM-, NH-<event>-<road>, TIMS-', () => {
    for (const f of allFeatures) {
      const p = f.properties;
      if (p.id.startsWith('SM-')) assert.notEqual(p.src, 'National Highways', p.id);
      else if (p.id.startsWith('NH-')) {
        assert.equal(p.src, 'National Highways', p.id);
        assert.equal(p.id.split('-').at(-1), p.road.replace(/[^A-Z0-9]/g, ''), `${p.id} ends in its road`);
      } else {
        assert.match(p.id, /^TIMS-\d+$/);
        assert.equal(p.src, 'Transport for London', p.id);
      }
    }
  });

  it('properties follow the compact contract', () => {
    for (const f of allFeatures) {
      const p = f.properties;
      assert.ok(CATEGORY_SET.has(p.cat), `${p.id} category ${p.cat}`);
      assert.ok(Number.isInteger(p.sev) && p.sev >= 0 && p.sev <= 4, `${p.id} severity`);
      assert.ok(p.title.length > 0 && p.title.length <= 120, `${p.id} title length`);
      assert.ok(p.src.length > 0, `${p.id} src`);
      assert.match(p.start, ISO_MINUTE, `${p.id} start`);
      if (p.end !== undefined) assert.match(p.end, ISO_MINUTE, `${p.id} end`);
      if (p.roadType !== undefined) assert.ok(ROAD_TYPES.includes(p.roadType), `${p.id} roadType`);
      if (p.road !== undefined) assert.match(p.road, /^[MAB]\d{1,4}(\(M\))?$/, `${p.id} road number`);
      if (p.prov !== undefined) assert.ok(REGION_NAMES.has(p.prov), `${p.id} region ${p.prov}`);
      assert.equal('hind' in p, false, `${p.id} has no hindrance class`);
      if (p.prob !== undefined) assert.ok(['certain', 'probable', 'riskOf'].includes(p.prob), `${p.id} probability`);
      if (p.closed !== undefined) assert.equal(p.closed, true, `${p.id} closed is only ever true`);
      assert.ok(IMPACTS.includes(p.imp), `${p.id} imp ${p.imp}`);
      if (p.veh !== undefined) {
        assert.ok(Array.isArray(p.veh) && p.veh.length > 0, `${p.id} veh is a non-empty array`);
        for (const v of p.veh) assert.ok(VEHICLES.includes(v), `${p.id} vehicle ${v}`);
      }
      if (p.per !== undefined) assert.equal(p.per, true, `${p.id} per is only ever true`);
      assert.equal(Object.values(p).some((v) => v === null), false, `${p.id} has no null values`);
    }
  });

  it('a motorway stretch of an A road is a motorway: A1(M) has roadType M', () => {
    const a1m = byId.get('NH-00544120-003-A1M');
    assert.equal(a1m.road, 'A1(M)');
    assert.equal(a1m.roadType, 'M');
  });

  it('areas, regions, places and roads are real names of the England registries', () => {
    const areaByName = new Map(AREAS.map((a) => [a.name, a]));
    const roads = new Set(registry('roads').roads.map((r) => r.road));
    for (const f of allFeatures) {
      const p = f.properties;
      if (p.gemeente === undefined) {
        assert.equal(p.prov, undefined, `${p.id} has no region without an area`);
        continue;
      }
      const area = areaByName.get(p.gemeente);
      assert.ok(area, `${p.id} area ${p.gemeente} is in areas.json`);
      assert.equal(p.prov, area.region, `${p.id} region of ${p.gemeente}`);
      if (p.woonplaats !== undefined) {
        // Street Manager writes "Kings Lynn" where the registry has "King's Lynn": the pages match
        // place names after normalizeText, so the fixture does too.
        const name = filter.normalizeText(p.woonplaats);
        assert.ok(PLACES.some((pl) => filter.normalizeText(pl.name) === name && pl.area === area.slug), `${p.id} place ${p.woonplaats} lies in ${area.slug}`);
      }
      if (p.id.startsWith('NH-')) assert.ok(roads.has(p.road), `${p.id} road ${p.road} is in roads.json`);
    }
  });

  it('ends never lie before starts', () => {
    for (const f of allFeatures) {
      if (f.properties.end) assert.ok(Date.parse(f.properties.end) >= Date.parse(f.properties.start), f.properties.id);
    }
  });

  it('geometry is Point, LineString or MultiLineString with coordinates inside England', () => {
    for (const f of allFeatures) {
      assert.ok(['Point', 'LineString', 'MultiLineString'].includes(f.geometry.type), `${f.id} geometry type`);
      const coords = coordsOf(f.geometry);
      assert.ok(coords.length > 0, `${f.id} has coordinates`);
      for (const [lon, lat] of coords) {
        assert.ok(inEngland([lon, lat]), `${f.id} [${lon}, ${lat}] inside England`);
        assert.equal(Number(lon.toFixed(5)), lon, `${f.id} lon has at most 5 decimals`);
        assert.equal(Number(lat.toFixed(5)), lat, `${f.id} lat has at most 5 decimals`);
      }
      assert.notEqual(bboxOf(f.geometry), null, `${f.id} has a bbox`);
    }
  });

  it('has all three geometry types, the England categories and every impact', () => {
    assert.deepEqual([...new Set(allFeatures.map((f) => f.geometry.type))].sort(), ['LineString', 'MultiLineString', 'Point']);
    assert.deepEqual([...new Set(allFeatures.map((f) => f.properties.cat))].sort(), ['afsluiting', 'evenement', 'incident', 'werk']);
    const imps = new Set(allFeatures.map((f) => f.properties.imp));
    for (const imp of IMPACTS) assert.ok(imps.has(imp), `fixture has an item with imp=${imp}`);
  });

  it('werk-actueel and live are active at meta.generated, werk-gepland is not', () => {
    for (const f of activeFeatures) assert.equal(isActiveAt(f.properties, NOW), true, `${f.id} should be active`);
    for (const f of data.gepland.features) {
      assert.equal(isActiveAt(f.properties, NOW), false, `${f.id} should not be active yet`);
      const days = (Date.parse(f.properties.start) - NOW) / 86_400_000;
      assert.ok(days > 0 && days <= 30, `${f.id} starts within 30 days (${days.toFixed(1)})`);
    }
  });

  it('the closed flag goes with a closed carriageway, never with an unclear or pedestrian closure', () => {
    for (const f of allFeatures) {
      const p = f.properties;
      if (p.closed) assert.ok(['dicht', 'rijbaan'].includes(p.imp), `${p.id} closed means dicht or rijbaan`);
      if (['dicht', 'rijbaan'].includes(p.imp) && p.veh === undefined) assert.equal(p.closed, true, `${p.id} closed flag`);
    }
  });

  it('live.geojson holds TfL incidents only: points without an end', () => {
    for (const f of data.live.features) {
      assert.equal(f.properties.cat, 'incident', `${f.id} is an incident`);
      assert.match(f.id, /^TIMS-/);
      assert.equal(f.geometry.type, 'Point', `${f.id} is a point`);
      assert.equal(f.properties.end, undefined, `${f.id} is open ended`);
    }
  });
});

describe('the named cases (real Street Manager, National Highways and TfL patterns)', () => {
  const londonClock = (iso) => {
    const p = time.zonedParts(Date.parse(iso));
    return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  };

  it('SM road closure with a date-only end: the end is the next London midnight', () => {
    const p = byId.get('SM-ST045-3320417-02');
    const d = detailOf(p.id);
    assert.deepEqual([p.cat, p.sub, p.imp, p.closed, p.title, p.gemeente, p.woonplaats, p.prov], ['afsluiting', 'road_closure', 'dicht', true, 'Wyle Cop, Shrewsbury', 'Shropshire', 'Shrewsbury', 'West Midlands']);
    assert.equal(d.dateOnly, 'e');
    assert.equal(londonClock(p.end), '00:00');
    assert.equal(p.end, '2026-09-11T23:00:00Z', 'until the end of Fri 11 Sep (BST)');
    assert.deepEqual([d.street, d.status, d.ha, d.ttro], ['Wyle Cop', 'in_progress', 'Shropshire Council', true]);
  });

  it('SM signals and give and take: passable with delays', () => {
    const signals = byId.get('SM-KS010-0047281-01');
    assert.deepEqual([signals.sub, signals.imp, signals.gemeente, signals.woonplaats], ['two_way_signals', 'hinder', 'Kent', 'Maidstone']);
    const giveAndTake = byId.get('SM-CG012-5510987-01');
    assert.deepEqual([giveAndTake.sub, giveAndTake.imp, giveAndTake.sev, giveAndTake.woonplaats, giveAndTake.gemeente], ['give_and_take', 'hinder', 1, 'Kings Lynn', 'Norfolk']);
  });

  it('a footpath closure is dicht for pedestrians only, without the closed flag', () => {
    const p = byId.get('SM-YW001-7731204-01');
    assert.deepEqual([p.cat, p.sub, p.imp, p.veh, p.closed, p.sev], ['werk', 'road_closure', 'dicht', ['pedestrian'], undefined, 1]);
    assert.deepEqual(detailOf(p.id).loc, ['footpath']);
    assert.equal(p.gemeente, 'Leeds');
  });

  it('overrunning permits: past the stated window the impact is unclear, within it still closed but probable', () => {
    const stale = byId.get('SM-AW050-8823401-02');
    const staleDetail = detailOf(stale.id);
    assert.deepEqual([stale.cat, stale.imp, stale.sev, stale.end, stale.closed, stale.prob], ['afsluiting', 'onbekend', 1, undefined, undefined, undefined]);
    assert.equal(staleDetail.overrun, true);
    assert.match(staleDetail.due, ISO_MINUTE);
    assert.ok(Date.parse(staleDetail.due) < NOW, 'the due date has passed');
    assert.equal(londonClock(staleDetail.due), '00:00', 'a date-only end');
    const recent = byId.get('SM-NG030-4410293-03');
    const recentDetail = detailOf(recent.id);
    assert.deepEqual([recent.imp, recent.closed, recent.prob, recent.end], ['dicht', true, 'probable', undefined]);
    assert.equal(recentDetail.overrun, true);
    assert.ok(NOW - Date.parse(recentDetail.due) <= 2 * 86_400_000, 'within the two days the pipeline still states');
  });

  it('a planned permit without a start notice is active and probable', () => {
    const p = byId.get('SM-LC100-9921034-01');
    const d = detailOf(p.id);
    assert.equal(p.prob, 'probable');
    assert.equal(d.status, 'planned');
    assert.equal(d.dateOnly, 'se');
    assert.ok(data.actueel.features.some((f) => f.id === p.id));
  });

  it('NH overnight closure: five nights 20:00 to 06:00 London, per and periods', () => {
    const p = byId.get('NH-00512001-004-M25');
    const d = detailOf(p.id);
    assert.deepEqual([p.road, p.roadType, p.sub, p.imp, p.cat, p.closed, p.per, p.gemeente, p.woonplaats], ['M25', 'M', 'carriagewayClosures', 'rijbaan', 'afsluiting', true, true, 'Kent', undefined]);
    assert.equal(d.periods.length, 5);
    for (const [start, end] of d.periods) assert.deepEqual([londonClock(start), londonClock(end)], ['20:00', '06:00']);
    assert.deepEqual([p.start, p.end], [d.periods[0][0], d.periods[4][1]]);
    const a14 = byId.get('NH-00533410-002-A14');
    assert.deepEqual([a14.imp, a14.per, detailOf(a14.id).dir, detailOf(a14.id).periods.length], ['dicht', true, 'both', 3]);
  });

  it('NH slip road closures are hinder with a side-closure sub', () => {
    const exit = byId.get('NH-00498765-002-M20');
    assert.deepEqual([exit.sub, exit.imp, exit.closed, exit.per], ['exitSlipRoadClosed', 'hinder', undefined, undefined]);
    assert.ok(exit.sub in types.SIDE_CLOSURE_SUBS);
    const entry = byId.get('NH-00533411-001-A14');
    assert.deepEqual([entry.sub, entry.imp], ['entrySlipRoadClosed', 'hinder']);
    assert.equal(detailOf(exit.id).detour, 'Jct 10 and return');
  });

  it('TfL closure in Westminster and a TfL incident in live.geojson', () => {
    const closure = byId.get('TIMS-241002');
    const d = detailOf(closure.id);
    assert.deepEqual([closure.cat, closure.sub, closure.imp, closure.closed, closure.gemeente, closure.prov, closure.woonplaats], ['afsluiting', 'carriagewayClosures', 'rijbaan', true, 'Westminster', 'London', undefined]);
    assert.deepEqual([d.street, typeof d.gevolg, d.ref], ['Victoria Embankment', 'string', 'TIMS-241002']);
    const incident = data.live.features.find((f) => f.id === 'TIMS-241388');
    assert.deepEqual([incident.properties.sub, incident.properties.imp, incident.properties.gemeente], ['laneClosures', 'hinder', 'Westminster']);
  });

  it('items lie in Kent, Leeds, Shropshire, Westminster and Norfolk', () => {
    const areas = new Set(allFeatures.map((f) => f.properties.gemeente));
    for (const name of ['Kent', 'Leeds', 'Shropshire', 'Westminster', 'Norfolk']) assert.ok(areas.has(name), name);
  });
});
