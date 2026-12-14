/**
 * The order and first batch of the road / area page lists (web/src/ui/entity-list.ts): the
 * heaviest pill first, and no closure behind "Show more". Only the order may change — the tests
 * also pin that the order is computed from exactly the pill each row shows. The fixture roads are
 * the England ones (M25, M20, M4, A1(M), A14, A2, A38, A5).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureFiles, readJson } from './helpers/fixtures.mjs';
import { dataIndex, entity, entityFile, entityList, listItem, verdict } from './helpers/src.mjs';

const { VERDICT_SEVERITY } = verdict;
const NOW = Date.parse(readJson('meta.json').generated);
const ROADS = fixtureFiles().filter((f) => f.startsWith('roads/'));
const BASE = { cat: 'werk', sub: null, sev: 2, road: 'M25', roadType: 'M', gemeente: null, woonplaats: null, prov: null, start: '2026-09-01T00:00:00Z', end: '2026-12-01T00:00:00Z', lon: 0.2, lat: 51.37, closed: false, active: true, veh: null, per: false, spd: null, lc: null };

function rowsOf(file) {
  const items = readJson(file).items;
  const details = new Map(items.map((it) => [it.f.properties.id, it.d]));
  return { rows: items.map((it) => entityFile.indexItemFromFeature(it.f)), details };
}

const rank = (level) => VERDICT_SEVERITY.indexOf(level);
const CASES = [
  { label: 'now', opts: { at: NOW } },
  { label: 'a day window', opts: { window: { from: NOW + 86_400_000, to: NOW + 2 * 86_400_000 } } },
];

describe('rowVerdict is the pill the row shows', () => {
  it('matches data-verdict of the rendered row for every fixture road item', () => {
    assert.ok(ROADS.includes('roads/m25.json') && ROADS.includes('roads/a1-m.json'), ROADS.join(' '));
    for (const file of ROADS) {
      const { rows, details } = rowsOf(file);
      for (const { opts } of CASES) {
        for (const mode of ['car', 'bicycle']) {
          const o = { ...opts, mode, details };
          for (const it of rows) {
            const d = details.get(it.id);
            const html = listItem.renderListItem(listItem.modelFromIndexItem(it), NOW, {
              mode,
              ...opts,
              ...(d?.periods ? { periods: d.periods } : {}),
              ...(d?.tl ? { tl: d.tl } : {}),
              ...(d?.tlTo ? { tlTo: d.tlTo } : {}),
              ...(d?.to ? { to: d.to } : {}),
              ...(d?.from ? { from: d.from } : {}),
            });
            const shown = /data-verdict="([a-z]+)"/.exec(html)?.[1];
            assert.equal(entityList.rowVerdict(it, NOW, o).level, shown, `${file} ${it.id}`);
          }
        }
      }
    }
  });
});

describe('sortByVerdict', () => {
  for (const { label, opts } of CASES) {
    it(`${label}: worst first, same set, input order kept within a level`, () => {
      for (const file of ROADS) {
        const { rows, details } = rowsOf(file);
        const o = { ...opts, mode: 'car', details };
        const sorted = entityList.sortByVerdict(rows, NOW, o);
        assert.deepEqual([...sorted.map((r) => r.id)].sort(), [...rows.map((r) => r.id)].sort(), file);
        const levels = sorted.map((r) => rank(entityList.rowVerdict(r, NOW, o).level));
        for (let i = 1; i < levels.length; i++) assert.ok(levels[i - 1] <= levels[i], `${file}: row ${i} heavier than row ${i - 1}`);
        // Stable: within one level the input (impact) order survives.
        const inputIndex = new Map(rows.map((r, i) => [r.id, i]));
        for (let i = 1; i < sorted.length; i++) {
          if (levels[i] === levels[i - 1]) assert.ok(inputIndex.get(sorted[i - 1].id) < inputIndex.get(sorted[i].id), `${file}: unstable at ${i}`);
        }
      }
    });
  }

  it('a synthetic list: the closure moves above the lighter rows', () => {
    const base = BASE;
    const rows = [
      { ...base, id: 'h1', title: 'h1', imp: 'hinder' },
      { ...base, id: 'g1', title: 'g1', imp: 'geen' },
      { ...base, id: 'd1', title: 'd1', imp: 'dicht' },
      { ...base, id: 'h2', title: 'h2', imp: 'hinder' },
      { ...base, id: 'r1', title: 'r1', imp: 'rijbaan' },
    ];
    assert.deepEqual(entityList.sortByVerdict(rows, NOW, { at: NOW }).map((r) => r.id), ['d1', 'r1', 'h1', 'h2', 'g1']);
  });
});

describe('firstBatchSize: no closure behind "Show more"', () => {
  const many = (n, imp) => Array.from({ length: n }, (_, i) => ({ ...BASE, id: `${imp}${i}`, title: `${imp}${i}`, imp }));

  it('grows the first batch to the last closure, only when asked', () => {
    const rows = [...many(30, 'hinder'), ...many(2, 'rijbaan'), ...many(10, 'geen')];
    assert.equal(entityList.firstBatchSize(rows, 25, NOW, { at: NOW }), 25, 'plain batches without revealClosures');
    assert.equal(entityList.firstBatchSize(rows, 25, NOW, { at: NOW, revealClosures: true }), 32);
  });

  it('a list sorted worst first: the batch is the number of closures (or the default)', () => {
    const sorted = entityList.sortByVerdict([...many(5, 'hinder'), ...many(40, 'dicht')], NOW, { at: NOW });
    assert.equal(entityList.firstBatchSize(sorted, 25, NOW, { at: NOW, revealClosures: true }), 40);
    assert.equal(entityList.firstBatchSize(many(3, 'hinder'), 25, NOW, { at: NOW, revealClosures: true }), 25);
  });
});

describe('entity rows from the index and the entity files (data/entity.ts, entity-file.ts, index.ts)', () => {
  const indexItems = () => dataIndex.rowsToItems(readJson('index/all.json').rows);

  it('reads index rows without a hindrance column (position 15 is always null in England)', () => {
    const items = indexItems();
    assert.ok(items.length > 20);
    for (const it of items) assert.equal('hind' in it, false, it.id);
  });

  it('an entity-file feature becomes the same index row, without hind', () => {
    const m25 = readJson('roads/m25.json').items;
    const nightly = m25.find((it) => it.f.properties.id === 'NH-00512001-004-M25');
    const row = entityFile.indexItemFromFeature(nightly.f, NOW);
    assert.equal(row.road, 'M25');
    assert.equal(row.roadType, 'M');
    assert.equal('hind' in row, false);
    const fromIndex = indexItems().find((it) => it.id === 'NH-00512001-004-M25');
    assert.equal(row.imp, fromIndex.imp);
    assert.equal(row.start, fromIndex.start);
  });

  it('a map feature from an index row names the publisher it can know from the id, never "NDW"', () => {
    const byId = new Map(indexItems().map((it) => [it.id, it]));
    assert.equal(entity.featureFromIndexItem(byId.get('NH-00512001-004-M25')).properties.src, 'National Highways');
    assert.equal(entity.featureFromIndexItem(byId.get('TIMS-241002')).properties.src, 'Transport for London');
    // A Street Manager permit names its promoter (e.g. Severn Trent Water) only in the detail.
    assert.equal(entity.featureFromIndexItem(byId.get('SM-ST045-3320417-02')).properties.src, '');
    for (const it of byId.values()) {
      const p = entity.featureFromIndexItem(it).properties;
      assert.notEqual(p.src, 'NDW', it.id);
      assert.equal('hind' in p, false, it.id);
    }
  });

  it('matches road numbers the England way: A1 is not A1(M), and "a 14" is the A14', () => {
    assert.equal(entity.roadKey('a 014'), 'A14');
    assert.equal(entity.roadKey('a1 (m)'), 'A1(M)');
    assert.equal(entity.roadKey('N57'), null, 'a Dutch road number is not a road here');
    assert.equal(entity.matchesRoad('A1(M)', 'A1'), false);
    assert.equal(entity.matchesRoad('A1(M)', 'a1(m)'), true);
    assert.equal(entity.matchesRoad('M25', 'm 25'), true);
    const onA1M = entity.itemsOnRoadLoose(indexItems(), 'A1(M)').map((it) => it.id);
    assert.ok(onA1M.includes('NH-00544120-003-A1M'), onA1M.join(' '));
    assert.equal(entity.itemsOnRoadLoose(indexItems(), 'A1').some((it) => it.road === 'A1(M)'), false);
  });

  it('loads a region shard only for an ONS region code or "_"', () => {
    for (const code of ['E12000001', 'E12000009', '_']) assert.equal(dataIndex.isRegionShard(code), true, code);
    for (const code of ['', 'E12', 'E1200000A', 'utrecht', 'E06000045', null, undefined]) assert.equal(dataIndex.isRegionShard(code), false, String(code));
  });

  it('reads the entity slug from the England page URLs', () => {
    assert.equal(entityFile.slugFromPath('/road/a1-m/', '/road/'), 'a1-m');
    assert.equal(entityFile.slugFromPath('/road/m25/index.html', '/road/'), 'm25');
    assert.equal(entityFile.slugFromPath('/area/kent/', '/area/'), 'kent');
    assert.equal(entityFile.slugFromPath('/roadworks/kings-lynn/', '/roadworks/'), 'kings-lynn');
    assert.equal(entityFile.slugFromPath('/weg/a2/', '/road/'), null, 'the Dutch prefix is not a road page');
    assert.equal(entityFile.slugFromPath('/street/leeds/briggate/', '/roadworks/'), null);
    assert.equal(entityFile.slugFromPath('/road/', '/road/'), null);
  });
});
