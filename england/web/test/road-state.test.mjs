/**
 * The state hint next to the links on the road and place lists (web/src/ui/road-state.ts) and the
 * stale-data status (ui/topbar.ts, ui/stale-banner.ts): the heaviest verdict wins, a hint is only
 * ever a closure, and old data is flagged. The wording of those modules is theirs; this file pins
 * what the data layer decides (levels, which levels get a hint, when data counts as stale).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadFixtureData } from './helpers/fixtures.mjs';
import { dataIndex, entity, roadState, staleBanner, topbar, verdict } from './helpers/src.mjs';

const { VERDICT_SEVERITY, verdictFor } = verdict;
const data = loadFixtureData();
const NOW = data.now;
const MODE = 'car';
const rows = dataIndex.rowsToItems(data.indexAll.rows);
const roadKeys = (it) => {
  const k = entity.roadKey(it.road);
  return k ? [k] : [];
};

describe('worstActiveByKey', () => {
  const worst = roadState.worstActiveByKey(rows, roadKeys, NOW, MODE);

  it('no road gets a lighter level than any of its active items', () => {
    assert.ok(worst.size > 0);
    for (const it of rows) {
      if (!it.active) continue;
      const key = entity.roadKey(it.road);
      if (!key) continue;
      const level = verdictFor(it, MODE, { now: NOW }).level;
      assert.ok(VERDICT_SEVERITY.indexOf(worst.get(key)) <= VERDICT_SEVERITY.indexOf(level), `${key}: ${worst.get(key)} lighter than ${it.id} ${level}`);
    }
  });

  it('the level is one an active item of that road actually has', () => {
    for (const [key, level] of worst) {
      const own = rows.filter((it) => it.active && entity.roadKey(it.road) === key).map((it) => verdictFor(it, MODE, { now: NOW }).level);
      assert.ok(own.includes(level), key);
    }
  });

  it('items that are not active do not count', () => {
    const base = { cat: 'werk', sub: null, sev: 2, title: 'x', road: 'A99', roadType: 'A', gemeente: null, woonplaats: null, prov: null, start: '2026-09-01T00:00Z', end: null, lon: -1.5, lat: 52.5, closed: true, hind: null, veh: null, per: false, spd: null, lc: null };
    const m = roadState.worstActiveByKey([{ ...base, id: 'a', imp: 'dicht', active: false }, { ...base, id: 'b', imp: 'hinder', active: true }], roadKeys, NOW, MODE);
    assert.equal(m.get('A99'), 'hinder');
  });

  it('a closed footpath never marks its place as closed for drivers (Street Manager, veh pedestrian)', () => {
    const base = { cat: 'werk', sub: null, sev: 2, title: 'Otley Footpath 47, Otley', road: null, roadType: 'lokaal', gemeente: 'Leeds', woonplaats: 'Otley', prov: null, start: '2026-09-01T00:00Z', end: null, lon: -1.69, lat: 53.9, closed: true, hind: null, per: false, spd: null, lc: null };
    const placeKeys = (it) => (it.woonplaats ? [it.woonplaats] : []);
    const m = roadState.worstActiveByKey([{ ...base, id: 'f', imp: 'dicht', veh: ['pedestrian'], active: true }], placeKeys, NOW, MODE);
    assert.notEqual(m.get('Otley'), 'dicht');
    assert.equal(roadState.roadStateHtml(m.get('Otley')), '');
  });
});

describe('roadStateHtml', () => {
  it('only closures get a hint, with the level as its class', () => {
    assert.match(roadState.roadStateHtml('dicht'), /^<span class="road-state road-state--dicht">[^<]+<\/span>$/);
    assert.match(roadState.roadStateHtml('rijbaan'), /^<span class="road-state road-state--rijbaan">[^<]+<\/span>$/);
    for (const level of ['hinder', 'geen', 'nvt', 'onbekend', null, undefined]) assert.equal(roadState.roadStateHtml(level), '', String(level));
  });
});

describe('stale data status', () => {
  const today = Date.parse('2026-09-28T18:17:00Z'); // 19:17 BST
  const later = Date.parse('2026-09-28T19:30:00Z');

  it('staleDataLabel only for stale data', () => {
    assert.equal(typeof topbar.staleDataLabel({ kind: 'stale', generated: '2026-09-28T18:17Z' }, later), 'string');
    assert.equal(topbar.staleDataLabel({ kind: 'ok', generated: '2026-09-28T18:17Z' }, later), undefined);
    assert.equal(topbar.staleDataLabel({ kind: 'error' }, later), undefined);
  });

  it('the status turns stale after STALE_AFTER_MINUTES, not before', () => {
    const meta = { ...data.meta, generated: '2026-09-28T18:17Z' };
    const just = today + topbar.STALE_AFTER_MINUTES * 60_000;
    assert.equal(topbar.liveStatusFromMeta(meta, just).kind, 'ok');
    assert.equal(topbar.liveStatusFromMeta(meta, just + 60_000).kind, 'stale');
  });

  it('the banner only shows for stale or failed data', () => {
    assert.equal(typeof staleBanner.staleBannerText({ kind: 'stale', generated: '2026-09-28T18:17Z' }, later), 'string');
    assert.equal(typeof staleBanner.staleBannerText({ kind: 'error' }, later), 'string');
    assert.equal(staleBanner.staleBannerText({ kind: 'ok', generated: '2026-09-28T18:17Z' }, later), null);
    assert.equal(staleBanner.staleBannerText({ kind: 'loading' }, later), null);
  });
});
