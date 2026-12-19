/**
 * Noindex with a memory (scripts/lib/index-state.mjs): a page leaves Google only after 60 days
 * without anything to show, comes back at once, and protected pages never leave.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildActivity } from '../scripts/lib/activity.mjs';
import { NOINDEX_AFTER_DAYS, daysBetween, decideThin, loadIndexState, parseIndexState, serializeIndexState } from '../scripts/lib/index-state.mjs';

import { believableRows, model, quiet } from './helpers/gen.mjs';

const page = (path) => ({ path });
const TODAY = '2026-10-20';

function decide({ inactive = [], previous = null, alwaysIndex = [] }, paths) {
  return decideThin({
    candidates: paths.map(page),
    inactiveToday: (p) => inactive.includes(p.path),
    previous: previous ? new Map(Object.entries(previous)) : null,
    today: TODAY,
    alwaysIndex: new Set(alwaysIndex),
  });
}

describe('decideThin', () => {
  it('a page with activity today is indexable and remembered as active today', () => {
    const { thin, lastActive } = decide({}, ['/plaats/a/']);
    assert.equal(thin.size, 0);
    assert.equal(lastActive.get('/plaats/a/'), TODAY);
  });

  it(`stays indexable for ${NOINDEX_AFTER_DAYS} days without activity, then leaves`, () => {
    const previous = { '/plaats/recent/': '2026-08-21', '/plaats/oud/': '2026-08-20' };
    assert.equal(daysBetween('2026-08-21', TODAY), NOINDEX_AFTER_DAYS);
    const { thin, lastActive } = decide({ inactive: ['/plaats/recent/', '/plaats/oud/'], previous }, ['/plaats/recent/', '/plaats/oud/']);
    assert.deepEqual([...thin], ['/plaats/oud/']);
    assert.equal(lastActive.get('/plaats/recent/'), '2026-08-21', 'the last active day is kept, not moved to today');
  });

  it('comes back the first day it has something again', () => {
    const { thin } = decide({ previous: { '/plaats/a/': '2025-01-01' } }, ['/plaats/a/']);
    assert.equal(thin.size, 0);
  });

  it('without a memory (first run, failed fetch) an inactive page is thin, as before', () => {
    const { thin, lastActive } = decide({ inactive: ['/plaats/a/'] }, ['/plaats/a/']);
    assert.deepEqual([...thin], ['/plaats/a/']);
    assert.equal(lastActive.has('/plaats/a/'), false);
  });

  it('never makes a protected page thin', () => {
    const { thin } = decide({ inactive: ['/plaats/lexmond/'], alwaysIndex: ['/plaats/lexmond/'] }, ['/plaats/lexmond/']);
    assert.equal(thin.size, 0);
  });
});

describe('the state file', () => {
  it('round-trips and drops malformed entries', () => {
    const json = JSON.parse(serializeIndexState(new Map([['/b/', '2026-10-01'], ['/a/', '2026-10-02']]), '2026-10-20T04:41:00Z'));
    assert.deepEqual(Object.keys(json.lastActive), ['/a/', '/b/']);
    assert.deepEqual(parseIndexState(json), new Map([['/a/', '2026-10-02'], ['/b/', '2026-10-01']]));
    assert.deepEqual(parseIndexState({ v: 1, lastActive: { '/a/': 'gisteren', x: '2026-10-01', '/b/': '2026-10-01' } }), new Map([['/b/', '2026-10-01']]));
    assert.equal(parseIndexState({ v: 2, lastActive: {} }), null);
    assert.equal(parseIndexState(null), null);
  });

  it('is read from the live site, past the edge cache', async () => {
    const urls = [];
    const ok = await loadIndexState({
      siteUrl: 'https://www.example.nl/',
      fetchImpl: async (url) => {
        urls.push(url);
        return { ok: true, status: 200, json: async () => ({ v: 1, lastActive: { '/a/': '2026-10-01' } }) };
      },
      warn: quiet,
    });
    assert.ok(urls[0].startsWith('https://www.example.nl/index-state.json?t='), urls[0]);
    assert.equal(ok.status, 'ok');
    assert.equal(ok.state.get('/a/'), '2026-10-01');
  });

  it('a 404 is the first run ("missing"); anything else, after three tries, is "failed"', async () => {
    const missing = await loadIndexState({ siteUrl: 'https://www.example.nl', fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), warn: quiet });
    assert.deepEqual(missing, { status: 'missing', state: null, lastmod: null });

    for (const fetchImpl of [
      async () => ({ ok: false, status: 503, json: async () => ({}) }),
      async () => ({ ok: true, status: 200, json: async () => ({ v: 9 }) }),
      async () => {
        throw new Error('netwerk');
      },
    ]) {
      let calls = 0;
      const warnings = [];
      const counted = async (...a) => {
        calls++;
        return fetchImpl(...a);
      };
      const result = await loadIndexState({ siteUrl: 'https://www.example.nl', fetchImpl: counted, warn: (m) => warnings.push(m), retryDelayMs: 0 });
      assert.deepEqual(result, { status: 'failed', state: null, lastmod: null });
      assert.equal(calls, 3);
      assert.equal(warnings.length, 1);
    }
  });

  it('a hiccup on the second try still reads the memory', async () => {
    let calls = 0;
    const result = await loadIndexState({
      siteUrl: 'https://www.example.nl',
      fetchImpl: async () => (++calls === 1 ? { ok: false, status: 502, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ v: 1, lastActive: {} }) }),
      warn: quiet,
      retryDelayMs: 0,
    });
    assert.equal(result.status, 'ok');
  });
});

describe('buildModel with a memory', () => {
  const m0 = model();
  // Every area has a notice, no place has one: the places are the pages that can go quiet.
  const activity = buildActivity({ index: { generated: 'x', rows: believableRows() }, meta: { sources: { streetManager: { ok: true } } } }, { warn: quiet });
  const other = m0.pages.find((p) => p.kind === 'woonplaats');

  it('keeps a recently active place indexed and remembers its day', () => {
    const indexState = new Map([[other.path, '2026-10-01']]);
    const m = model({ activity, indexState, now: new Date('2026-10-20T04:41:00Z') });
    assert.equal(m.byPath.get(other.path).thin, undefined);
    assert.equal(m.byPath.get(other.path).quiet, true, 'indexed, but without ads');
    assert.equal(m.lastActive.get(other.path), '2026-10-01');
    assert.ok(m.counts.thin > 0, 'places without memory or activity still leave');
  });

  it('a page in seo.alwaysIndex of site.config.json never leaves', () => {
    const m = model({ activity });
    assert.equal(m.byPath.get(other.path).thin, true);
    const protectedModel = model({ activity, site: { ...m0.site, seo: { alwaysIndex: [other.path] } } });
    assert.equal(protectedModel.byPath.get(other.path).thin, undefined);
    assert.equal(protectedModel.counts.thin, m.counts.thin - 1);
  });

  it('makes nothing thin when the memory exists but could not be read', () => {
    const m = model({ activity, indexState: null, indexStateFailed: true });
    assert.equal(m.counts.thin, 0);
    assert.ok(m.lastActive.size > 0, "today's active pages are still remembered");
  });

  it('carries the memory over unchanged when there is no data', () => {
    const indexState = new Map([[other.path, '2026-10-01']]);
    const m = model({ activity: null, indexState });
    assert.equal(m.counts.thin, 0);
    assert.equal(m.lastActive, indexState);
  });
});
