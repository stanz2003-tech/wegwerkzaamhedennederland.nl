/**
 * data/version.ts: the site reloads once when the data is newer than the code, and the version it
 * knows is the one the pipeline writes.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { DATA_VERSION } from '../../pipeline/src/output.js';
import { dataLoad, version } from './helpers/src.mjs';

const { RELOAD_KEY, SUPPORTED_DATA_VERSION, isNewerThanSupported, reloadIfDataNewer } = version;
const { DataLoadError, isMeta, isMinorFile, isMinorRow, loadMinorFile, sanitizeMinorRows } = dataLoad;

/** A minimal window with sessionStorage and a counting reload. */
function fakeWindow({ storageThrows = false } = {}) {
  const store = new Map();
  const win = {
    reloads: 0,
    location: { reload: () => (win.reloads += 1) },
    sessionStorage: {
      getItem: (k) => {
        if (storageThrows) throw new Error('blocked');
        return store.has(k) ? store.get(k) : null;
      },
      setItem: (k, v) => {
        if (storageThrows) throw new Error('blocked');
        store.set(k, String(v));
      },
    },
  };
  return win;
}

describe('data version', () => {
  afterEach(() => {
    delete globalThis.window;
  });

  it('the site knows the version the pipeline writes', () => {
    assert.equal(String(SUPPORTED_DATA_VERSION), DATA_VERSION);
  });

  it('only a higher, parsable version counts as newer', () => {
    assert.equal(isNewerThanSupported(String(SUPPORTED_DATA_VERSION + 1)), true);
    assert.equal(isNewerThanSupported(String(SUPPORTED_DATA_VERSION)), false);
    assert.equal(isNewerThanSupported('3'), false);
    assert.equal(isNewerThanSupported('abc'), false);
    assert.equal(isNewerThanSupported(undefined), false);
  });

  it('reloads once per newer version, never in a loop', () => {
    const win = fakeWindow();
    globalThis.window = win;
    const newer = { version: String(SUPPORTED_DATA_VERSION + 1) };
    assert.equal(reloadIfDataNewer(newer), true);
    assert.equal(reloadIfDataNewer(newer), false, 'the stale HTML came back: no second reload');
    assert.equal(win.reloads, 1);
    assert.equal(reloadIfDataNewer({ version: String(SUPPORTED_DATA_VERSION) }), false);
  });

  it("guards with the site's own storage prefix, not the Dutch site's", () => {
    assert.equal(RELOAD_KEY, "roadworks:reloaded-for-data");
    const win = fakeWindow();
    globalThis.window = win;
    reloadIfDataNewer({ version: String(SUPPORTED_DATA_VERSION + 1) });
    assert.equal(win.sessionStorage.getItem(RELOAD_KEY), String(SUPPORTED_DATA_VERSION + 1));
  });

  it('does nothing without a browser, and nothing when storage is blocked', () => {
    assert.equal(reloadIfDataNewer({ version: String(SUPPORTED_DATA_VERSION + 1) }), false);
    const win = fakeWindow({ storageThrows: true });
    globalThis.window = win;
    assert.equal(reloadIfDataNewer({ version: String(SUPPORTED_DATA_VERSION + 1) }), false);
    assert.equal(win.reloads, 0);
  });
});

/**
 * data/load.ts: the meta.json and minor-works shapes the site accepts. The real cases are from the
 * England pipeline run of 1 Dec 2026 00:05 UTC: Street Manager had no receiver yet (`ok: false`
 * with an error), and `minor` carried a send stamp but `entities` did not.
 */
describe('meta.json the site accepts', () => {
  const REAL_META = {
    generated: '2026-12-01T00:05:00Z',
    version: '4',
    sources: {
      streetManager: { url: 'Street Manager (DfT) via receiver', ok: false, situations: 77320, items: 28105, messages: 0, error: 'no receiver configured' },
      nationalHighways: { url: 'https://example.test/nh', ok: true, reused: false, fetched: '2026-12-01T00:05:00Z', situations: 2223, days: 14 },
      tfl: { url: 'https://example.test/tfl', ok: true, reused: false, fetched: '2026-12-01T00:05:00Z', situations: 92 },
    },
    counts: { werk: 9216, afsluiting: 3746, file: 0, incident: 3, brug: 0, evenement: 2, overig: 0 },
    upcoming: { werk: 12137, afsluiting: 3710, file: 0, incident: 0, brug: 0, evenement: 0, overig: 0 },
    dropped: 0,
    unknownTypes: {},
    horizon: { days: 30, until: '2026-12-31T00:05:00Z' },
    minor: { at: '2026-12-01T00:05:00Z', due: true },
  };

  it('accepts the real meta of 1 Dec 2026, with a failed source and without an entities stamp', () => {
    assert.equal(isMeta(REAL_META), true);
    assert.equal(isMeta({ ...REAL_META, entities: { at: '2026-12-01T00:05:00Z', due: false } }), true);
  });

  it('needs only `generated` and `counts`', () => {
    assert.equal(isMeta({ generated: '2026-12-01T00:05:00Z', counts: {} }), true);
    assert.equal(isMeta({ counts: {} }), false);
    assert.equal(isMeta({ generated: '2026-12-01T00:05:00Z' }), false);
    assert.equal(isMeta(null), false);
  });

  it('rejects a broken send stamp, horizon or source block instead of showing "as of undefined"', () => {
    assert.equal(isMeta({ ...REAL_META, minor: { at: '2026-12-01T00:05:00Z' } }), false, 'stamp without due');
    assert.equal(isMeta({ ...REAL_META, minor: { at: 1764547500000, due: true } }), false, 'stamp with a number');
    assert.equal(isMeta({ ...REAL_META, entities: 'yes' }), false);
    assert.equal(isMeta({ ...REAL_META, horizon: { days: 30 } }), false, 'horizon without until');
    assert.equal(isMeta({ ...REAL_META, sources: { ...REAL_META.sources, tfl: 'ok' } }), false);
    assert.equal(isMeta({ ...REAL_META, sources: 'all fine' }), false);
  });
});

describe('minor-works files (minor/<area>.json)', () => {
  // A real row of the 1 Dec 2026 run (barking-and-dagenham) and a London row without a place.
  const REAL_ROW = ['Ager Avenue', 'Dagenham', 'some_carriageway_incursion', 'BT', '2026-11-27T08:32:00Z', '2026-12-02T00:00:00Z', 1];
  const LONDON_ROW = ['Whitehall', null, 'no_carriageway_incursion', 'Thames Water', '2026-12-03T08:00:00Z', null, 0];

  it('accepts the real row shape, with or without a place and an end', () => {
    assert.equal(isMinorRow(REAL_ROW), true);
    assert.equal(isMinorRow(LONDON_ROW), true);
    assert.equal(isMinorFile({ area: 'barking-and-dagenham', rows: [REAL_ROW] }), true);
    assert.equal(isMinorFile({ area: 'devon', rows: [] }), true, 'an area without minor works');
  });

  it('rejects a file without its area or rows, and rows of the wrong shape', () => {
    assert.equal(isMinorFile({ rows: [] }), false);
    assert.equal(isMinorFile({ area: '', rows: [] }), false);
    assert.equal(isMinorFile({ area: 'kent', rows: {} }), false);
    assert.equal(isMinorRow(REAL_ROW.slice(0, 6)), false, 'six columns');
    assert.equal(isMinorRow([...REAL_ROW.slice(0, 6), true]), false, 'active must be 0 or 1');
    assert.equal(isMinorRow(['', ...REAL_ROW.slice(1)]), false, 'empty street');
    assert.equal(isMinorRow([...REAL_ROW.slice(0, 4), null, ...REAL_ROW.slice(5)]), false, 'no start');
  });

  it('drops malformed rows and keeps the rest in order', () => {
    const rows = sanitizeMinorRows({ area: 'kent', rows: [REAL_ROW, ['broken'], LONDON_ROW, null] });
    assert.deepEqual(rows, [REAL_ROW, LONDON_ROW]);
  });
});

describe('loadMinorFile', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  /** A fetch that answers from `routes` (path → [status, body]) and records what was asked. */
  function stubFetch(routes) {
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(String(url));
      const hit = Object.entries(routes).find(([path]) => String(url).endsWith(path));
      const [status, body] = hit ? hit[1] : [404, null];
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    };
    return asked;
  }

  it('fetches minor/<area>.json once, drops bad rows and caches the result', async () => {
    const asked = stubFetch({
      'minor/test-kent.json': [200, { area: 'test-kent', rows: [['Bower Mount Road', 'Maidstone', 'some_carriageway_incursion', 'UK Power Networks', '2026-09-07T07:00:00Z', '2026-09-10T23:00:00Z', 1], ['bad']] }],
    });
    const file = await loadMinorFile('test-kent');
    assert.equal(file.area, 'test-kent');
    assert.equal(file.rows.length, 1);
    assert.equal(file.rows[0][0], 'Bower Mount Road');
    assert.equal(await loadMinorFile('test-kent'), file, 'second call from the cache');
    assert.equal(asked.filter((u) => u.endsWith('minor/test-kent.json')).length, 1);
  });

  it('resolves null for an area without a file (404)', async () => {
    stubFetch({});
    assert.equal(await loadMinorFile('test-nowhere'), null);
  });

  it('rejects on other failures and does not cache them', async () => {
    stubFetch({ 'minor/test-broken.json': [500, null] });
    await assert.rejects(loadMinorFile('test-broken'), (err) => err instanceof DataLoadError && err.status === 500);
    stubFetch({ 'minor/test-broken.json': [200, { area: 'test-broken', rows: [] }] });
    assert.deepEqual(await loadMinorFile('test-broken'), { area: 'test-broken', rows: [] }, 'a retry goes to the network again');
  });

  it('rejects a file of the wrong shape with an English message', async () => {
    stubFetch({ 'minor/test-shape.json': [200, { rows: [] }] });
    await assert.rejects(loadMinorFile('test-shape'), /minor\/test-shape\.json: unexpected structure/);
  });
});
