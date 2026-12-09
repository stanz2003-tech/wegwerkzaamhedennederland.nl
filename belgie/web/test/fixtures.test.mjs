/**
 * Contract regression net, part 1: file set, manifest hashes, meta.json and the three
 * GeoJSON collections of belgie/web/fixtures/data/** (written by scripts/make-fixtures.mjs).
 * Part 2 (index rows, detail shards, bruggen.json, generator) lives in fixtures-index.test.mjs.
 *
 * The data is Flemish: GIPOD, Vlaams Verkeerscentrum and AWV items, the five provinces, E/A/R/N
 * roads. If the pipeline output or the contract in src/data/types.ts changes, these tests are
 * the first thing that breaks.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BE_PROVINCES, FLANDERS_BBOX, ISO_MINUTE, coordsOf, loadFixtureData, readFixture, sha1 } from './helpers/fixtures.mjs';
import { dataLoad, filter, time, types } from './helpers/src.mjs';

const { DETAIL_SHARDS } = types;
const { isItemCollection, isMeta, sanitizeFeatures } = dataLoad;
const { bboxOf } = filter;
const { isActiveAt } = time;

const CATEGORY_SET = new Set(types.CATEGORIES);
const PROVINCE_NAMES = new Set(Object.values(BE_PROVINCES));
/** The three sources of belgie/README.md, as the id prefix of their items. */
const ID_SHAPE = /^(GIPOD_\d+|VC_\d+|AWV_\d+_\d+)$/;

const data = loadFixtureData();
const NOW = data.now;
const allFeatures = data.allFeatures;
const activeFeatures = data.activeFeatures;

describe('file set and manifest', () => {
  it('contains every file of the contract', () => {
    for (const required of ['meta.json', 'werk-actueel.geojson', 'werk-gepland.geojson', 'live.geojson', 'index/all.json', 'bruggen.json', 'manifest.json', 'roads/e40.json', 'roads/r1.json', 'gemeenten/leuven.json']) {
      assert.ok(data.files.includes(required), `missing ${required}`);
    }
  });

  it('has one index file per province code plus the unknown bucket', () => {
    const expected = [...Object.keys(BE_PROVINCES), '_'].map((c) => `index/prov/${c}.json`).sort();
    assert.deepEqual(data.provFiles.sort(), expected);
  });

  it('the frontend knows the same five provinces as the data', () => {
    assert.deepEqual(types.PROVINCES, BE_PROVINCES);
  });

  it('only writes detail shards that actually hold items, with two-digit names', () => {
    assert.ok(data.detailFiles.length > 0);
    assert.ok(data.detailFiles.length <= DETAIL_SHARDS);
    for (const file of data.detailFiles) assert.match(file, /^detail\/\d{2}\.json$/);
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
  });

  it('reports how many double publications were folded into one item', () => {
    // Contract addition (Meta.merged): a running roadwork can be published twice (the AWV
    // planning record plus the Verkeerscentrum measure) and the pipeline merges them. Optional
    // in the type, so a file without it must stay valid.
    assert.equal(typeof data.meta.merged, 'number');
    assert.ok(data.meta.merged >= 0);
    const { merged, ...withoutMerged } = data.meta;
    assert.equal(isMeta(withoutMerged), true, 'older files without `merged` still load');
  });

  it('describes the three Flemish sources (GIPOD, Verkeerscentrum, AWV)', () => {
    const hosts = { gipod: 'geo.api.vlaanderen.be', verkeerscentrum: 'www.verkeerscentrum.be', awv: 'opendata.apps.mow.vlaanderen.be' };
    assert.deepEqual(Object.keys(data.meta.sources).sort(), Object.keys(hosts).sort());
    for (const [name, source] of Object.entries(data.meta.sources)) {
      assert.equal(source.ok, true, `${name} ok`);
      assert.ok(source.url.startsWith(`https://${hosts[name]}/`), `${name} url`);
      assert.match(source.publicationTime, ISO_MINUTE, `${name} publicationTime`);
      assert.ok(source.situations > 0, `${name} situations`);
      assert.ok(Date.parse(source.publicationTime) <= NOW, `${name} published before generated`);
    }
  });

  it('counts match the actual features (active = werk-actueel + live)', () => {
    const counted = (features) => {
      const counts = { werk: 0, afsluiting: 0, file: 0, incident: 0, brug: 0, evenement: 0, overig: 0 };
      for (const f of features) counts[f.properties.cat] += 1;
      return counts;
    };
    assert.deepEqual(data.meta.counts, counted(activeFeatures));
    assert.deepEqual(data.meta.upcoming, counted(data.gepland.features));
  });

  it('has the item volumes the fixture promises', () => {
    assert.equal(data.actueel.features.length, 41);
    assert.equal(data.gepland.features.length, 20);
    assert.equal(data.live.features.length, 7);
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

  it('every feature has a top-level id equal to properties.id', () => {
    for (const f of allFeatures) {
      assert.equal(typeof f.id, 'string');
      assert.equal(f.id, f.properties.id);
      assert.equal(f.type, 'Feature');
    }
  });

  it('item ids are unique across all three files', () => {
    const ids = allFeatures.map((f) => f.properties.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('item ids carry the prefix of their source; everything live comes from the Verkeerscentrum', () => {
    for (const f of allFeatures) assert.match(f.properties.id, ID_SHAPE, f.properties.id);
    for (const f of data.live.features) assert.match(f.properties.id, /^VC_/, `${f.id} is a Verkeerscentrum record`);
    for (const prefix of ['GIPOD_', 'VC_', 'AWV_']) assert.ok(allFeatures.some((f) => f.properties.id.startsWith(prefix)), `an item with ${prefix}`);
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
      if (p.roadType !== undefined) assert.ok(['E', 'A', 'R', 'N', 'lokaal'].includes(p.roadType), `${p.id} roadType`);
      if (p.road !== undefined) assert.equal(p.roadType, p.road[0], `${p.id} road type is the letter of ${p.road}`);
      if (p.prov !== undefined) assert.ok(PROVINCE_NAMES.has(p.prov), `${p.id} province ${p.prov}`);
      assert.equal(p.hind, undefined, `${p.id}: the Flemish sources have no hindrance class`);
      if (p.prob !== undefined) assert.ok(['certain', 'probable', 'riskOf'].includes(p.prob), `${p.id} probability`);
      if (p.closed !== undefined) assert.equal(p.closed, true, `${p.id} closed is only ever true`);
      // Every item carries a verdict; the optional fields have the agreed shapes.
      assert.ok(['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'].includes(p.imp), `${p.id} imp ${p.imp}`);
      if (p.veh !== undefined) {
        assert.ok(Array.isArray(p.veh) && p.veh.length > 0, `${p.id} veh is a non-empty array`);
        for (const v of p.veh) assert.ok(['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'other'].includes(v), `${p.id} vehicle ${v}`);
      }
      if (p.per !== undefined) assert.equal(p.per, true, `${p.id} per is only ever true`);
      if (p.spd !== undefined) assert.ok(Number.isInteger(p.spd) && p.spd > 0, `${p.id} spd`);
      if (p.lc !== undefined) assert.ok(Number.isInteger(p.lc) && p.lc > 0, `${p.id} lc`);
      assert.equal(Object.values(p).some((v) => v === null), false, `${p.id} has no null values`);
    }
  });

  it('ends never lie before starts', () => {
    for (const f of allFeatures) {
      if (f.properties.end) assert.ok(Date.parse(f.properties.end) >= Date.parse(f.properties.start), f.properties.id);
    }
  });

  it('geometry is Point, LineString or MultiLineString with coordinates inside the Flanders bbox', () => {
    for (const f of allFeatures) {
      assert.ok(['Point', 'LineString', 'MultiLineString'].includes(f.geometry.type), `${f.id} geometry type`);
      const coords = coordsOf(f.geometry);
      assert.ok(coords.length > 0, `${f.id} has coordinates`);
      for (const [lon, lat] of coords) {
        assert.ok(lon >= FLANDERS_BBOX[0] && lon <= FLANDERS_BBOX[2], `${f.id} lon ${lon} inside Flanders`);
        assert.ok(lat >= FLANDERS_BBOX[1] && lat <= FLANDERS_BBOX[3], `${f.id} lat ${lat} inside Flanders`);
        assert.equal(Number(lon.toFixed(5)), lon, `${f.id} lon has at most 5 decimals`);
        assert.equal(Number(lat.toFixed(5)), lat, `${f.id} lat has at most 5 decimals`);
      }
      assert.notEqual(bboxOf(f.geometry), null, `${f.id} has a bbox`);
    }
  });

  it('exercises every verdict path: a closed cycle path, a lorry-only measure, a motorway rijbaan with a detour, nightly work', () => {
    const byId = new Map(allFeatures.map((f) => [f.properties.id, f.properties]));
    const cycle = byId.get('GIPOD_2100016');
    assert.equal(cycle.imp, 'dicht');
    assert.deepEqual(cycle.veh, ['bicycle', 'moped']);
    const lorry = byId.get('VC_2100004');
    assert.equal(lorry.imp, 'hinder');
    assert.deepEqual(lorry.veh, ['lorry']);
    assert.equal(lorry.spd, 90);
    const rijbaan = byId.get('VC_2100002');
    assert.equal(rijbaan.imp, 'rijbaan');
    assert.equal(rijbaan.lc, 3);
    const nightly = byId.get('AWV_2200001_1');
    assert.equal(nightly.per, true);
    assert.equal(nightly.imp, 'dicht');
    const imps = new Set(allFeatures.map((f) => f.properties.imp));
    for (const imp of ['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend']) assert.ok(imps.has(imp), `fixture has an item with imp=${imp}`);
  });

  it('GIPOD verdicts follow the consequence table: one direction, a height limit, cyclists only', () => {
    const byId = new Map(allFeatures.map((f) => [f.properties.id, f.properties]));
    // "Afgesloten in 1 rijrichting": a closure for cars, but the street is not closed.
    const oneWay = byId.get('GIPOD_2100105');
    assert.deepEqual([oneWay.cat, oneWay.imp, oneWay.sev, oneWay.closed, oneWay.veh], ['afsluiting', 'rijbaan', 2, undefined, undefined]);
    // "Geen doorgang voor gemotoriseerd verkeer, uitgezonderd plaatselijk verkeer".
    const closedStreet = byId.get('GIPOD_2100118');
    assert.deepEqual([closedStreet.cat, closedStreet.imp, closedStreet.sev, closedStreet.closed, closedStreet.veh], ['afsluiting', 'dicht', 3, true, undefined]);
    // "Hoogtebeperking": hindrance for lorries only.
    const height = byId.get('GIPOD_2100117');
    assert.deepEqual([height.cat, height.imp, height.veh], ['werk', 'hinder', ['lorry']]);
    // "Geen doorgang voor fietsers": dicht, yet no closure for motorised traffic.
    const cycle = byId.get('GIPOD_2100016');
    assert.deepEqual([cycle.cat, cycle.sev, cycle.closed], ['werk', 3, true]);
    // "Beperkte doorgang voor fietsers".
    const cycleHinder = byId.get('GIPOD_2100013');
    assert.deepEqual([cycleHinder.imp, cycleHinder.veh], ['hinder', ['bicycle', 'moped']]);
  });

  it('has all three geometry types and a mix of categories', () => {
    const geomTypes = new Set(allFeatures.map((f) => f.geometry.type));
    assert.deepEqual([...geomTypes].sort(), ['LineString', 'MultiLineString', 'Point']);
    const cats = new Set(allFeatures.map((f) => f.properties.cat));
    // No `brug`: Flanders has no open feed for bridge openings.
    assert.deepEqual([...cats].sort(), ['afsluiting', 'evenement', 'file', 'incident', 'overig', 'werk']);
  });

  it('werk-actueel and live are active at meta.generated, werk-gepland is not', () => {
    for (const f of activeFeatures) assert.equal(isActiveAt(f.properties, NOW), true, `${f.id} should be active`);
    for (const f of data.gepland.features) {
      assert.equal(isActiveAt(f.properties, NOW), false, `${f.id} should not be active yet`);
      const days = (Date.parse(f.properties.start) - NOW) / 86_400_000;
      assert.ok(days > 0 && days <= 30, `${f.id} starts within 30 days (${days.toFixed(1)})`);
    }
  });

  it('closures are closed for cars, the closed flag means dicht for GIPOD, and live files carry queue details', () => {
    for (const f of allFeatures) {
      const p = f.properties;
      if (p.cat === 'afsluiting') {
        assert.ok(p.imp === 'dicht' || p.imp === 'rijbaan', `${f.id} is a closure with imp ${p.imp}`);
        assert.ok(p.veh === undefined || p.veh.includes('car'), `${f.id} is a closure for motorised traffic`);
      }
      if (p.closed) assert.ok(p.imp === 'dicht' || p.imp === 'rijbaan', `${f.id} closed flag with imp ${p.imp}`);
      // belgie/README.md, GIPOD: `closed: true` when (and only when) the verdict is dicht.
      if (p.id.startsWith('GIPOD_')) assert.equal(p.closed === true, p.imp === 'dicht', `${f.id} closed flag follows the verdict`);
    }
    const files = data.live.features.filter((f) => f.properties.cat === 'file');
    assert.equal(files.length, 3);
    for (const f of files) {
      assert.ok(['slowTraffic', 'stationaryTraffic'].includes(f.properties.sub), `${f.id} sub`);
      assert.equal(f.geometry.type, 'LineString', `${f.id} is a line`);
      assert.equal(f.properties.end, undefined, `${f.id} is open ended`);
    }
    assert.equal(data.live.features.filter((f) => f.properties.cat === 'incident').length, 4);
    assert.equal(allFeatures.filter((f) => f.properties.cat === 'brug').length, 0, 'no bridge openings in Flanders');
  });
});

