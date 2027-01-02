/**
 * The state hint next to the links on /wegen/ and /plaatsen/ (web/src/ui/road-state.ts) and the
 * stale-data wording (ui/topbar.ts, ui/stale-banner.ts): the heaviest verdict wins, a hint is
 * only ever a closure, and old data is named with its day.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { loadFixtureData } from './helpers/fixtures.mjs';
import { dataIndex, entity, roadState, staleBanner, topbar, verdict } from './helpers/src.mjs';

const { VERDICT_SEVERITY, verdictFor } = verdict;
const data = loadFixtureData();
const NOW = data.now;
const rows = dataIndex.rowsToItems(data.indexAll.rows);
const roadKeys = (it) => {
  const k = entity.roadKey(it.road);
  return k ? [k] : [];
};

describe('worstActiveByKey', () => {
  const worst = roadState.worstActiveByKey(rows, roadKeys, NOW);

  it('no road gets a lighter level than any of its active items', () => {
    assert.ok(worst.size > 0);
    for (const it of rows) {
      if (!it.active) continue;
      const key = entity.roadKey(it.road);
      if (!key) continue;
      const level = verdictFor(it, 'auto', { now: NOW }).level;
      assert.ok(VERDICT_SEVERITY.indexOf(worst.get(key)) <= VERDICT_SEVERITY.indexOf(level), `${key}: ${worst.get(key)} lighter than ${it.id} ${level}`);
    }
  });

  it('the level is one an active item of that road actually has', () => {
    for (const [key, level] of worst) {
      const own = rows.filter((it) => it.active && entity.roadKey(it.road) === key).map((it) => verdictFor(it, 'auto', { now: NOW }).level);
      assert.ok(own.includes(level), key);
    }
  });

  it('items that are not active do not count', () => {
    const base = { cat: 'werk', sub: null, sev: 2, title: 'x', road: 'A99', roadType: 'A', gemeente: null, woonplaats: null, prov: null, start: '2026-09-01T00:00Z', end: null, lon: 5, lat: 52, closed: true, hind: null, veh: null, per: false, spd: null, lc: null };
    const m = roadState.worstActiveByKey([{ ...base, id: 'a', imp: 'dicht', active: false }, { ...base, id: 'b', imp: 'hinder', active: true }], roadKeys, NOW);
    assert.equal(m.get('A99'), 'hinder');
  });
});

describe('roadStateHtml', () => {
  it('only closures get a hint, worded as reported', () => {
    assert.match(roadState.roadStateHtml('dicht'), /class="road-state road-state--dicht">ergens dicht gemeld</);
    assert.match(roadState.roadStateHtml('rijbaan'), />dicht in één richting gemeld</);
    for (const level of ['hinder', 'geen', 'nvt', 'onbekend', null, undefined]) assert.equal(roadState.roadStateHtml(level), '', String(level));
  });
});

describe('stale data wording', () => {
  const today = Date.parse('2026-09-28T18:17:00Z'); // 20:17 CEST
  const later = Date.parse('2026-09-28T19:30:00Z');

  it('liveTimeLabel: a clock time today, the day and time otherwise', () => {
    assert.equal(topbar.liveTimeLabel(today, later), '20:17');
    assert.equal(topbar.liveTimeLabel(Date.parse('2026-09-23T19:31:00Z'), later), 'wo 23 sep 21:31');
  });

  it('staleDataLabel only for stale data', () => {
    assert.equal(topbar.staleDataLabel({ kind: 'stale', generated: '2026-09-28T18:17Z' }, later), '20:17');
    assert.equal(topbar.staleDataLabel({ kind: 'ok', generated: '2026-09-28T18:17Z' }, later), undefined);
    assert.equal(topbar.staleDataLabel({ kind: 'error' }, later), undefined);
  });

  it('a run that keeps reusing an old live feed is stale too, dated by that feed (2026-10-16)', () => {
    // When the actueel feed cannot be fetched the pipeline reuses its last parse and sets ok: false;
    // `generated` still moves every ten minutes, and the pill said "Bijgewerkt" over frozen files.
    const withFeed = (publicationTime, ok = true) => ({
      ...data.meta,
      generated: '2026-09-28T19:25Z',
      sources: { ...data.meta.sources, actueel: { ...data.meta.sources.actueel, ok, publicationTime } },
    });
    const frozen = topbar.liveStatusFromMeta(withFeed('2026-09-28T18:17:00.000750273Z', false), later);
    assert.equal(frozen.kind, 'stale');
    assert.equal(topbar.staleDataLabel(frozen, later), '20:17');
    assert.equal(topbar.liveStatusFromMeta(withFeed('2026-09-28T19:24:00.000123Z'), later).kind, 'ok');
    // Older meta files without the live source are judged on `generated`, as before.
    const { actueel, ...rest } = data.meta.sources;
    assert.equal(topbar.liveStatusFromMeta({ ...data.meta, generated: '2026-09-28T19:25Z', sources: rest }, later).kind, 'ok');
    assert.ok(actueel);
  });

  it('the status turns stale after STALE_AFTER_MINUTES, not before', () => {
    const { actueel: _ignored, ...sources } = data.meta.sources;
    const meta = { ...data.meta, generated: '2026-09-28T18:17Z', sources };
    const just = today + topbar.STALE_AFTER_MINUTES * 60_000;
    assert.equal(topbar.liveStatusFromMeta(meta, just).kind, 'ok');
    assert.equal(topbar.liveStatusFromMeta(meta, just + 60_000).kind, 'stale');
  });

  it('the banner says since when and what that means; nothing when the data is current', () => {
    assert.equal(
      staleBanner.staleBannerText({ kind: 'stale', generated: '2026-09-28T18:17Z' }, later),
      'We krijgen sinds 20:17 geen nieuwe gegevens. Files en ongelukken van nu zie je misschien niet. Let op de borden langs de weg.',
    );
    assert.match(staleBanner.staleBannerText({ kind: 'error' }, later), /Let op de borden langs de weg\.$/);
    assert.equal(staleBanner.staleBannerText({ kind: 'ok', generated: '2026-09-28T18:17Z' }, later), null);
    assert.equal(staleBanner.staleBannerText({ kind: 'loading' }, later), null);
  });

  // /plaats/ijzendijke/, opened at 02:46 and looked at again at 09:50: still "nu" and green, while the
  // Markt was shut. The data is not old, the page is, so "geen nieuwe gegevens" would be untrue.
  it('a page that was left open says from when it is', () => {
    const MIN = 60_000;
    const opened = Date.parse('2027-01-02T01:50:00Z');
    const textAt = (now, generated = '2027-01-02T01:46Z') => staleBanner.oldPageText(generated, opened, now);
    assert.equal(textAt(opened + 29 * MIN), null);
    assert.equal(textAt(opened + 31 * MIN), 'Deze pagina is van 02:46. Wat er daarna is veranderd, zie je nog niet.');
    assert.match(textAt(opened + 30 * 60 * MIN), /^Deze pagina is van za 2 jan 02:46\./);
    assert.match(textAt(opened + 31 * MIN, null), /^Deze pagina is van 02:50\./, 'no data: when it was opened');
  });

  // 144 bridge pages and the lists had no place for it: "Nu open voor scheepvaart" stood there for hours.
  it('every page with data of this moment has a place for both', () => {
    const count = (name, selector) => {
      const html = readFileSync(new URL(`../templates/${name}.html`, import.meta.url), 'utf8');
      return html.split(selector.startsWith('#') ? `id="${selector.slice(1)}"` : `class="${selector.slice(1)}"`).length - 1;
    };
    const blocks = staleBanner.BLOCKS_OF_NOW.split(', ');
    for (const name of ['road', 'place', 'street', 'list', 'province']) assert.ok(blocks.some((b) => count(name, b) === 1), name);
    assert.ok(blocks.some((b) => count('bridge', b) === 2), 'a bridge in a numbered road and one in a street');
  });

  // Without any data a list says so itself, in the place of its rows: the same twice was one too many.
  it('without data only the answer gets the warning, old data is said on a list as well', () => {
    assert.equal(staleBanner.blocksToWarn('error'), '#entity-forecast');
    assert.equal(staleBanner.blocksToWarn('stale'), staleBanner.BLOCKS_OF_NOW);
  });

  // On /files/ it stood 16 px in from the text above it: the lists do not load answer-card.css.
  it('stands in line with the text, in the styles that every page loads', () => {
    const css = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');
    const at = css.indexOf('.stale-banner {');
    assert.ok(at > css.indexOf('.banner {'), 'after the banner it corrects');
    assert.match(css.slice(at, css.indexOf('}', at)), /margin:\s*0;/);
  });
});
