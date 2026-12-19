/**
 * Contract regression net, part 2: index rows, detail shards, road and area files, minor-works
 * files and the determinism of scripts/make-fixtures.mjs. Part 1 (files, manifest, meta,
 * GeoJSON, the named cases) lives in fixtures.test.mjs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { buildFixtures } from '../scripts/make-fixtures.mjs';
import { ISO_MINUTE, loadDetails, loadFixtureData, readFixture, readJson, sha1 } from './helpers/fixtures.mjs';
import { dataLoad, filter, periods as periodsMod, time, types } from './helpers/src.mjs';

const { DETAIL_SHARDS, REGIONS, shardFromHashPrefix, slugify } = types;
const { isEntityFile, isIndexFile, isIndexRow } = dataLoad;
const { midpointOf } = filter;
const { isActiveAt, zonedParts } = time;

const CATEGORY_SET = new Set(types.CATEGORIES);
const VEHICLES = ['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'pedestrian', 'other'];
const MINOR_TYPES = ['some_carriageway_incursion', 'no_carriageway_incursion'];
const REGISTRY_ROADS = new Map(
  JSON.parse(readFileSync(new URL('../../pipeline/static/roads.json', import.meta.url), 'utf8')).roads.map((r) => [r.slug, r.road]),
);

const data = loadFixtureData();
const NOW = data.now;
const allFeatures = data.allFeatures;
const activeFeatures = data.activeFeatures;
const londonClock = (ms) => {
  const p = zonedParts(ms);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

describe('index files', () => {
  it('index/all.json passes the validator and holds one row per feature', () => {
    assert.equal(isIndexFile(data.indexAll), true);
    assert.equal(data.indexAll.generated, data.meta.generated);
    assert.equal(data.indexAll.rows.length, allFeatures.length);
    const rowIds = data.indexAll.rows.map((r) => r[0]).sort();
    assert.deepEqual(rowIds, allFeatures.map((f) => f.properties.id).sort());
  });

  it('every row has the 22 positions of IndexRow; hind, spd and lc are always null in England', () => {
    for (const row of data.indexAll.rows) {
      assert.equal(isIndexRow(row), true, `${row[0]} row shape`);
      assert.equal(row.length, 22, `${row[0]} row length`);
      assert.ok(CATEGORY_SET.has(row[1]));
      assert.ok(row[2] === null || typeof row[2] === 'string');
      assert.ok(Number.isInteger(row[3]));
      assert.match(row[10], ISO_MINUTE);
      assert.ok(row[11] === null || ISO_MINUTE.test(row[11]));
      assert.equal(typeof row[12], 'number');
      assert.equal(typeof row[13], 'number');
      assert.ok(row[14] === 0 || row[14] === 1, `${row[0]} closed flag`);
      assert.equal(row[15], null, `${row[0]} hind`);
      assert.ok(row[16] === 0 || row[16] === 1, `${row[0]} active flag`);
      assert.ok(['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'].includes(row[17]), `${row[0]} imp`);
      assert.ok(row[18] === null || (Array.isArray(row[18]) && row[18].every((v) => VEHICLES.includes(v))), `${row[0]} veh`);
      assert.ok(row[19] === 0 || row[19] === 1, `${row[0]} per flag`);
      assert.equal(row[20], null, `${row[0]} spd`);
      assert.equal(row[21], null, `${row[0]} lc`);
    }
  });

  it('row fields agree with the feature properties and geometry midpoint', () => {
    const features = new Map(allFeatures.map((f) => [f.properties.id, f]));
    for (const row of data.indexAll.rows) {
      const f = features.get(row[0]);
      const p = f.properties;
      assert.deepEqual(
        [row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[10], row[11], row[14], row[17], row[18], row[19]],
        [p.cat, p.sub ?? null, p.sev, p.title, p.road ?? null, p.roadType ?? null, p.gemeente ?? null, p.woonplaats ?? null, p.prov ?? null, p.start, p.end ?? null, p.closed ? 1 : 0, p.imp, p.veh ?? null, p.per ? 1 : 0],
        `row of ${row[0]}`,
      );
      const mid = midpointOf(f.geometry);
      assert.equal(row[12], Number(mid[0].toFixed(5)), `${row[0]} lon is the geometry midpoint`);
      assert.equal(row[13], Number(mid[1].toFixed(5)), `${row[0]} lat is the geometry midpoint`);
    }
  });

  it('the active flag matches the file the feature came from', () => {
    const activeIds = new Set(activeFeatures.map((f) => f.properties.id));
    for (const row of data.indexAll.rows) assert.equal(row[16], activeIds.has(row[0]) ? 1 : 0, `${row[0]} active flag`);
  });

  it('region files partition index/all.json', () => {
    const seen = [];
    for (const file of data.provFiles) {
      const code = file.slice('index/prov/'.length, -'.json'.length);
      const regionFile = readJson(file);
      assert.equal(isIndexFile(regionFile), true, `${file} validator`);
      assert.equal(regionFile.generated, data.meta.generated, `${file} generated`);
      for (const row of regionFile.rows) {
        assert.equal(row[9], code === '_' ? null : REGIONS[code], `${row[0]} belongs in ${code}`);
        seen.push(row[0]);
      }
    }
    assert.deepEqual(seen.sort(), data.indexAll.rows.map((r) => r[0]).sort());
  });

  it('the regions of Kent, Leeds, Shropshire, Westminster and Norfolk carry rows', () => {
    for (const code of ['E12000008', 'E12000003', 'E12000005', 'E12000007', 'E12000006']) {
      assert.ok(readJson(`index/prov/${code}.json`).rows.length > 0, `${code} has rows`);
    }
  });

  it('the no-region bucket holds exactly the rows without a region (the M4 Severn crossing)', () => {
    const unknown = readJson('index/prov/_.json').rows;
    assert.equal(unknown.length, data.indexAll.rows.filter((r) => r[9] === null).length);
    assert.deepEqual(unknown.map((r) => r[0]), ['NH-00501234-008-M4']);
  });
});

describe('detail shards', () => {
  const details = loadDetails(data.detailFiles);
  const byId = new Map(allFeatures.map((f) => [f.properties.id, f.properties]));

  it('every item has a detail entry and every entry belongs to an item', () => {
    const ids = new Set(allFeatures.map((f) => f.properties.id));
    for (const id of ids) assert.ok(details.has(id), `detail missing for ${id}`);
    for (const id of details.keys()) assert.ok(ids.has(id), `detail for unknown id ${id}`);
    assert.equal(details.size, ids.size);
  });

  it('every entry sits in the shard sha1(id) % 8 prescribes, keys sorted', () => {
    for (const [id, { shard }] of details) {
      assert.equal(shard, shardFromHashPrefix(sha1(id)), `shard of ${id}`);
      assert.ok(shard < DETAIL_SHARDS);
    }
    for (const file of data.detailFiles) {
      const keys = Object.keys(readJson(file));
      assert.deepEqual(keys, [...keys].sort(), `${file} keys sorted`);
    }
  });

  it('every entry has the required ItemDetail fields', () => {
    for (const [id, { detail }] of details) {
      assert.equal(detail.id, id);
      assert.ok(typeof detail.src === 'string' && detail.src.length > 0, `${id} src`);
      assert.equal(detail.src, byId.get(id).src, `${id} detail source equals the feature source`);
      assert.match(detail.upd, ISO_MINUTE, `${id} upd`);
      assert.ok(Date.parse(detail.upd) <= NOW, `${id} was updated in the past`);
      assert.ok(typeof detail.ref === 'string' && detail.ref.length > 0, `${id} ref`);
      if (detail.dir !== undefined) assert.equal(detail.dir, 'both', `${id} direction`);
      assert.equal(detail.related, undefined, `${id} nothing was folded into it`);
      assert.equal(Object.values(detail).some((v) => v === null), false, `${id} has no null values`);
    }
  });

  it('Street Manager entries carry the permit fields', () => {
    for (const [id, { detail }] of details) {
      if (!id.startsWith('SM-')) continue;
      assert.equal(detail.ref, id.slice(3), `${id} ref`);
      assert.ok(['planned', 'in_progress'].includes(detail.status), `${id} status`);
      assert.ok(typeof detail.street === 'string' && byId.get(id).title.startsWith(`${detail.street}, `), `${id} street opens the title`);
      assert.ok(typeof detail.wc === 'string' && typeof detail.ha === 'string', `${id} work category and highway authority`);
      assert.ok(Array.isArray(detail.loc) && detail.loc.length > 0, `${id} loc`);
      assert.match(detail.usrn, /^\d+$/, `${id} usrn`);
      if (detail.fw !== undefined) assert.ok(['route', 'walkway'].includes(detail.fw), `${id} fw`);
    }
  });

  it('a date-only end is a London midnight, a date-only start too; an overrun has a passed due date and no end', () => {
    let dateOnly = 0;
    for (const [id, { detail }] of details) {
      const p = byId.get(id);
      if (detail.dateOnly !== undefined) {
        dateOnly += 1;
        assert.ok(['s', 'e', 'se'].includes(detail.dateOnly), `${id} dateOnly`);
        if (detail.dateOnly.includes('s')) assert.equal(londonClock(Date.parse(p.start)), '00:00', `${id} start`);
        if (detail.dateOnly.includes('e') && p.end) assert.equal(londonClock(Date.parse(p.end)), '00:00', `${id} end`);
      }
      assert.equal(detail.overrun === true, detail.due !== undefined, `${id} overrun and due go together`);
      if (detail.overrun) {
        assert.equal(p.end, undefined, `${id} overrun has no end`);
        assert.ok(Date.parse(detail.due) < NOW, `${id} due has passed`);
      }
    }
    assert.ok(dateOnly >= 5, 'the fixture has several date-only permits');
  });

  it('recurring periods are ISO pairs inside the item window, sorted, with per on the feature', () => {
    let withPeriods = 0;
    for (const [id, { detail }] of details) {
      const p = byId.get(id);
      assert.equal(p.per === true, detail.periods !== undefined, `${id} per goes with periods`);
      if (!detail.periods) continue;
      withPeriods += 1;
      assert.ok(detail.periods.length > 1 && detail.periods.length <= 60, `${id} 2 to 60 periods`);
      let previous = 0;
      for (const [start, end] of detail.periods) {
        assert.match(start, ISO_MINUTE, `${id} period start`);
        assert.match(end, ISO_MINUTE, `${id} period end`);
        const s = Date.parse(start);
        assert.ok(s >= previous, `${id} periods are sorted`);
        assert.ok(Date.parse(end) > s, `${id} period ends after it starts`);
        assert.ok(s >= Date.parse(p.start) && Date.parse(end) <= Date.parse(p.end), `${id} period inside the item window`);
        previous = Date.parse(end);
      }
    }
    assert.ok(withPeriods >= 3, 'M25, A14, A38 and A1(M) nights');
  });

  it('the M25 overnight closure is recognised as a recurring pattern', () => {
    const nightly = details.get('NH-00512001-004-M25');
    assert.equal(nightly.detail.periods.length, 5);
    const summary = periodsMod.summarizePeriods(nightly.detail.periods, NOW);
    assert.equal(summary.kind, 'pattern');
    assert.equal(summary.from, '20:00');
    assert.equal(summary.to, '06:00');
  });
});

describe('EntityFiles (roads/<slug>.json, gemeenten/<slug>.json)', () => {
  const entityFiles = data.files.filter((f) => f.startsWith('roads/') || f.startsWith('gemeenten/'));
  const ids = new Set(allFeatures.map((f) => f.properties.id));
  const activeIds = new Set(activeFeatures.map((f) => f.properties.id));
  const details = loadDetails(data.detailFiles);

  it('pass the validator; generated is the latest upd of the items, not the run time', () => {
    for (const file of entityFiles) {
      const ef = readJson(file);
      assert.equal(isEntityFile(ef), true, `${file} validator`);
      assert.equal(ef.kind, file.startsWith('roads/') ? 'road' : 'gemeente', `${file} kind`);
      assert.equal(file, `${ef.kind === 'road' ? 'roads' : 'gemeenten'}/${ef.slug}.json`, `${file} slug matches the path`);
      assert.ok(ef.items.length > 0, `${file} has items`);
      const latest = ef.items.map((it) => it.d.upd).sort().at(-1);
      assert.equal(ef.generated, latest, `${file} generated`);
    }
  });

  it('every item references an existing id and carries geometry plus the same detail as the shard', () => {
    for (const file of entityFiles) {
      for (const { f, d } of readJson(file).items) {
        assert.ok(ids.has(f.properties.id), `${file}: unknown item ${f.properties.id}`);
        assert.ok(['Point', 'LineString', 'MultiLineString'].includes(f.geometry.type), `${file}: ${f.id} geometry`);
        assert.deepEqual(d, details.get(f.properties.id).detail, `${file}: detail equals the shard entry of ${f.properties.id}`);
      }
    }
  });

  it('lists active items first, then by start, and belongs entirely to its entity', () => {
    for (const file of entityFiles) {
      const ef = readJson(file);
      let seenPlanned = false;
      let previousStart = '';
      for (const { f } of ef.items) {
        const active = activeIds.has(f.properties.id);
        if (!active) seenPlanned = true;
        else assert.equal(seenPlanned, false, `${file}: active item ${f.id} after a planned one`);
        if (!active) {
          assert.ok(f.properties.start >= previousStart, `${file}: planned items sorted by start`);
          previousStart = f.properties.start;
        }
        if (ef.kind === 'road') assert.equal(f.properties.road, ef.key, `${file}: ${f.id} is on ${ef.key}`);
        else assert.equal(f.properties.gemeente, ef.key, `${file}: ${f.id} lies in ${ef.key}`);
      }
    }
  });

  it('a road file exists for every road of the registry that has items, and only for those', () => {
    const roadsWithItems = new Set(allFeatures.map((f) => f.properties.road).filter(Boolean).map(slugify));
    for (const slug of roadsWithItems) {
      assert.equal(entityFiles.includes(`roads/${slug}.json`), REGISTRY_ROADS.has(slug), `roads/${slug}.json`);
    }
    assert.equal(readJson('roads/a1-m.json').key, 'A1(M)');
    assert.equal(entityFiles.includes('roads/a28.json'), false, 'the A28 (a council road) has no road page');
  });

  it('an area file exists for every area that has items', () => {
    const areas = new Set(allFeatures.map((f) => f.properties.gemeente).filter(Boolean).map(slugify));
    for (const slug of areas) assert.ok(entityFiles.includes(`gemeenten/${slug}.json`), `gemeenten/${slug}.json`);
  });

  it('the M25 file holds the overnight closure with its nights and the planned weekend closure', () => {
    const m25 = readJson('roads/m25.json').items;
    const nightly = m25.find((it) => it.f.properties.id === 'NH-00512001-004-M25');
    assert.equal(nightly.f.properties.per, true);
    assert.equal(nightly.d.periods.length, 5);
    assert.ok(m25.some((it) => it.f.properties.id === 'NH-00512077-001-M25'));
  });
});

describe('MinorFiles (minor/<area>.json)', () => {
  const { isMinorFile } = dataLoad;

  it('one file per area that has items, with the area slug and well-formed rows', () => {
    const areas = new Set(allFeatures.map((f) => f.properties.gemeente).filter(Boolean).map(slugify));
    assert.deepEqual([...data.minor.keys()].sort(), [...areas].sort());
    for (const [slug, file] of data.minor) {
      if (typeof isMinorFile === 'function') assert.equal(isMinorFile(file), true, `${slug} validator`);
      assert.deepEqual(Object.keys(file), ['area', 'rows']);
      assert.equal(file.area, slug);
      for (const row of file.rows) {
        assert.equal(row.length, 7, `${slug} row length`);
        const [street, place, type, promoter, start, end, active] = row;
        assert.ok(typeof street === 'string' && street.length > 0, `${slug} street`);
        assert.ok(place === null || typeof place === 'string', `${slug} place`);
        assert.ok(MINOR_TYPES.includes(type), `${slug} type ${type}`);
        assert.ok(typeof promoter === 'string' && promoter.length > 0, `${slug} promoter`);
        assert.match(start, ISO_MINUTE, `${slug} start`);
        assert.ok(end === null || ISO_MINUTE.test(end), `${slug} end`);
        assert.ok(active === 0 || active === 1, `${slug} active`);
        if (end !== null) assert.ok(end > start, `${slug} end after start`);
        assert.equal(active === 1, Date.parse(start) <= NOW, `${slug} ${street} active flag`);
      }
    }
  });

  it('the five areas have rows; London rows have no place; an area without rows has an empty list', () => {
    for (const slug of ['kent', 'leeds', 'shropshire', 'westminster', 'norfolk']) assert.ok(data.minor.get(slug).rows.length > 0, slug);
    assert.ok(data.minor.get('westminster').rows.every((r) => r[1] === null));
    assert.deepEqual(data.minor.get('devon').rows, []);
    assert.ok([...data.minor.values()].some((f) => f.rows.some((r) => r[5] === null)), 'a row without an end');
  });
});

describe('the generator and the committed fixtures', () => {
  it('is deterministic: two builds with the same base timestamp are identical', () => {
    const first = buildFixtures(NOW);
    const second = buildFixtures(NOW);
    assert.deepEqual(second.map(([rel]) => rel), first.map(([rel]) => rel));
    for (const [i, [rel, obj]] of first.entries()) {
      assert.equal(JSON.stringify(second[i][1]), JSON.stringify(obj), `${rel} identical between runs`);
    }
  });

  it('the files on disk are what the generator produces now (run `node scripts/make-fixtures.mjs`)', () => {
    const built = buildFixtures(NOW);
    assert.deepEqual(built.map(([rel]) => rel).sort(), data.files.filter((f) => f !== 'manifest.json').sort());
    for (const [rel, obj] of built) {
      assert.equal(readFixture(rel), JSON.stringify(obj), `${rel} is up to date`);
    }
  });

  it('produces a usable set for a winter base timestamp, nights keep 20:00 to 06:00 London (GMT)', () => {
    const winter = Date.parse('2026-12-24T08:30:00Z');
    const built = new Map(buildFixtures(winter));
    const actueel = built.get('werk-actueel.geojson');
    assert.equal(actueel.features.length, 23);
    for (const f of actueel.features) assert.equal(isActiveAt(f.properties, winter), true, `${f.id} active in December`);
    for (const f of built.get('werk-gepland.geojson').features) assert.equal(isActiveAt(f.properties, winter), false, `${f.id} planned in December`);
    const shard = `detail/${String(shardFromHashPrefix(sha1('NH-00512001-004-M25'))).padStart(2, '0')}.json`;
    const nightly = built.get(shard)['NH-00512001-004-M25'];
    assert.equal(nightly.periods[0][0].slice(11, 16), '20:00', 'GMT: London = UTC');
    const summary = periodsMod.summarizePeriods(nightly.periods, winter);
    assert.equal(summary.kind, 'pattern');
    assert.equal(summary.from, '20:00');
    assert.equal(summary.to, '06:00');
  });

  it('nights across the October clock change keep their London wall clock (25 Oct 2026)', () => {
    const before = Date.parse('2026-10-23T12:00:00Z');
    const built = new Map(buildFixtures(before));
    const shard = `detail/${String(shardFromHashPrefix(sha1('NH-00512001-004-M25'))).padStart(2, '0')}.json`;
    const nights = built.get(shard)['NH-00512001-004-M25'].periods;
    for (const [start, end] of nights) assert.deepEqual([londonClock(Date.parse(start)), londonClock(Date.parse(end))], ['20:00', '06:00']);
    // Thu 22 Oct (BST) starts 19:00 UTC; Sun 25 Oct (GMT) starts 20:00 UTC; the night of 24-25 Oct lasts 11 hours.
    assert.equal(nights[0][0], '2026-10-22T19:00:00Z');
    assert.equal(nights[3][0], '2026-10-25T20:00:00Z');
    assert.equal(Date.parse(nights[2][1]) - Date.parse(nights[2][0]), 11 * 3_600_000);
  });
});
