/**
 * End-to-end tests for the uploader's orchestration: which files are uploaded, in which
 * order, with which headers, what happens on failures, and the retry/concurrency
 * behaviour — all against a fake `fetch`, so no network and no credentials are involved.
 * The general part is the Dutch site's infra/test/upload-r2.test.mjs; the deferral tests
 * at the end are England's own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { run } from '../upload-r2.mjs';

const ENV = {
  R2_ACCOUNT_ID: 'acct123',
  R2_ACCESS_KEY_ID: 'AKIDEXAMPLE',
  R2_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  R2_BUCKET: 'wegwerk-data',
};

/** The file classes the pipeline produces, one small file each. */
const OUTPUT = {
  'meta.json': '{"generated":"2026-09-08T17:34:20Z"}',
  'live.geojson': '{"type":"FeatureCollection","features":[]}',
  'werk-actueel.geojson': '{"type":"FeatureCollection","features":[1]}',
  'werk-gepland.geojson': '{"type":"FeatureCollection","features":[2]}',
  'index/all.json': '[[1]]',
  'detail/00.json': '{"a":1}',
};

const sha1 = (s) => createHash('sha1').update(s).digest('hex');

/** Writes an output directory plus its manifest.json and returns the paths. */
async function makeOut(files = OUTPUT) {
  const outDir = await mkdtemp(join(tmpdir(), 'wegwerk-out-'));
  const cacheDir = await mkdtemp(join(tmpdir(), 'wegwerk-cache-'));
  const manifest = {};
  for (const [path, body] of Object.entries(files)) {
    const full = join(outDir, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, body);
    manifest[path] = sha1(body);
  }
  await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest));
  return { outDir, cacheDir, manifest };
}

/**
 * Fake fetch. `getBody` decides what GET <prefix>/manifest.json answers; `putStatus(key, n)`
 * decides the status of the n-th PUT of that key (default 200). Records every call and
 * tracks how many requests are in flight at the same time.
 */
function fakeFetch({ getBody = null, putStatus = () => 200, delayMs = 0 } = {}) {
  const calls = [];
  const putCounts = new Map();
  let inFlight = 0;
  let maxInFlight = 0;
  const impl = async (url, init) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      const key = String(url).split('/wegwerk-data/')[1];
      calls.push({ method: init.method, key, headers: init.headers, body: init.body });
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      if (init.method === 'GET') {
        return getBody === null ? new Response(null, { status: 404 }) : new Response(getBody, { status: 200 });
      }
      const n = (putCounts.get(key) ?? 0) + 1;
      putCounts.set(key, n);
      const status = putStatus(key, n);
      return new Response(status === 200 ? null : 'error body', { status });
    } finally {
      inFlight--;
    }
  };
  return { impl, calls, puts: () => calls.filter((c) => c.method === 'PUT').map((c) => c.key), maxInFlight: () => maxInFlight };
}

const silent = { out: () => {}, err: () => {} };

/** Collects the stdout summary line(s). */
function capture() {
  const lines = [];
  return { log: { out: (m) => lines.push(m), err: () => {} }, lines };
}

test('first publish uploads every file and manifest.json last, then caches the manifest', async () => {
  // Arrange
  const { outDir, cacheDir, manifest } = await makeOut();
  const f = fakeFetch();
  const { log, lines } = capture();

  // Act
  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log });

  // Assert
  assert.equal(code, 0);
  const puts = f.puts();
  assert.equal(puts.length, Object.keys(OUTPUT).length + 1, 'every file plus the manifest');
  assert.equal(puts.at(-1), 'v1/manifest.json', 'manifest.json must be uploaded last');
  assert.equal(puts.filter((k) => k === 'v1/manifest.json').length, 1);
  assert.deepEqual([...puts.slice(0, -1)].sort(), Object.keys(manifest).map((p) => `v1/${p}`).sort());
  assert.match(lines.at(-1), /^upload ok uploaded=7 skipped=0 deferred=0 removed=0 bytes=\d+ prev=none ms=\d+$/);
  const cached = JSON.parse(await readFile(join(cacheDir, 'last', 'manifest.json'), 'utf8'));
  assert.deepEqual(cached, manifest);
});

test('every uploaded file carries the Content-Type and Cache-Control for its class', async () => {
  const { outDir, cacheDir } = await makeOut();
  const f = fakeFetch();
  await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log: silent });

  const headersOf = (key) => f.calls.find((c) => c.method === 'PUT' && c.key === `v1/${key}`).headers;
  const seen = (key) => [headersOf(key)['Content-Type'], headersOf(key)['Cache-Control']];
  assert.deepEqual(seen('meta.json'), ['application/json', 'public, max-age=60']);
  assert.deepEqual(seen('live.geojson'), ['application/geo+json', 'public, max-age=60']);
  assert.deepEqual(seen('werk-actueel.geojson'), ['application/geo+json', 'public, max-age=300']);
  assert.deepEqual(seen('werk-gepland.geojson'), ['application/geo+json', 'public, max-age=300']);
  assert.deepEqual(seen('index/all.json'), ['application/json', 'public, max-age=300']);
  assert.deepEqual(seen('detail/00.json'), ['application/json', 'public, max-age=300']);
  assert.deepEqual(seen('manifest.json'), ['application/json', 'public, max-age=60']);
  // Every PUT is signed, and the payload hash is real (never UNSIGNED-PAYLOAD).
  for (const call of f.calls.filter((c) => c.method === 'PUT')) {
    assert.match(call.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\//);
    assert.equal(call.headers['x-amz-content-sha256'].length, 64);
  }
});

test('unchanged files are skipped: only the changed one and the manifest are uploaded', async () => {
  // Arrange: R2 already holds the previous manifest, with one differing hash.
  const { outDir, cacheDir, manifest } = await makeOut();
  const previous = { ...manifest, 'meta.json': sha1('something older'), 'gone.json': sha1('x') };
  const f = fakeFetch({ getBody: JSON.stringify(previous) });
  const { log, lines } = capture();

  // Act
  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log });

  // Assert
  assert.equal(code, 0);
  assert.deepEqual(f.puts(), ['v1/meta.json', 'v1/manifest.json']);
  assert.match(lines.at(-1), /^upload ok uploaded=2 skipped=5 deferred=0 removed=1 bytes=\d+ prev=r2 /);
  assert.equal(f.calls[0].method, 'GET', 'the previous manifest is read from R2 first');
  assert.equal(f.calls[0].key, 'v1/manifest.json');
});

test('an identical previous manifest uploads nothing at all', async () => {
  const { outDir, cacheDir, manifest } = await makeOut();
  const f = fakeFetch({ getBody: JSON.stringify(manifest) });
  const { log, lines } = capture();

  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log });

  assert.equal(code, 0);
  assert.deepEqual(f.puts(), []);
  assert.match(lines.at(-1), /^upload ok uploaded=0 skipped=6 deferred=0 removed=0 bytes=0 prev=r2 /);
});

test('a failed upload exits 1 and never updates manifest.json', async () => {
  const { outDir, cacheDir } = await makeOut();
  // 403 is not retryable, so this fails on the first attempt.
  const f = fakeFetch({ putStatus: (key) => (key === 'v1/detail/00.json' ? 403 : 200) });
  const { log, lines } = capture();

  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log });

  assert.equal(code, 1);
  assert.ok(!f.puts().includes('v1/manifest.json'), 'manifest.json must not be uploaded after a failure');
  assert.match(lines.at(-1), /^upload failed uploaded=5 failed=1 skipped=0 deferred=0 removed=0 bytes=\d+ /);
  await assert.rejects(readFile(join(cacheDir, 'last', 'manifest.json')), { code: 'ENOENT' });
});

test('a 503 is retried and the upload still succeeds', async () => {
  const { outDir, cacheDir } = await makeOut({ 'meta.json': OUTPUT['meta.json'] });
  const f = fakeFetch({ putStatus: (key, n) => (key === 'v1/meta.json' && n === 1 ? 503 : 200) });
  const { log, lines } = capture();

  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log });

  assert.equal(code, 0);
  assert.deepEqual(f.puts(), ['v1/meta.json', 'v1/meta.json', 'v1/manifest.json']);
  assert.match(lines.at(-1), /^upload ok uploaded=2 /);
});

test('--concurrency bounds the number of parallel uploads', async () => {
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`detail/${String(i).padStart(2, '0')}.json`, `{"i":${i}}`]));
  const { outDir, cacheDir } = await makeOut(many);
  const f = fakeFetch({ delayMs: 5 });

  const code = await run(['--out', outDir, '--cache', cacheDir, '--concurrency', '3'], ENV, { fetchImpl: f.impl, log: silent });

  assert.equal(code, 0);
  assert.equal(f.puts().length, 13);
  assert.ok(f.maxInFlight() <= 3, `max in flight was ${f.maxInFlight()}, expected <= 3`);
  assert.ok(f.maxInFlight() > 1, 'uploads should actually run in parallel');
});

test('when R2 cannot be reached the local cached manifest is used instead', async () => {
  const { outDir, cacheDir, manifest } = await makeOut();
  await mkdir(join(cacheDir, 'last'), { recursive: true });
  await writeFile(join(cacheDir, 'last', 'manifest.json'), JSON.stringify({ ...manifest, 'meta.json': sha1('older') }));
  let getCalls = 0;
  const inner = fakeFetch();
  const impl = async (url, init) => {
    if (init.method === 'GET') {
      getCalls++;
      throw new TypeError('fetch failed');
    }
    return inner.impl(url, init);
  };
  const { log, lines } = capture();

  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: impl, log });

  assert.equal(code, 0);
  assert.equal(getCalls, 3, 'the manifest read is retried three times before falling back');
  assert.deepEqual(inner.puts(), ['v1/meta.json', 'v1/manifest.json']);
  assert.match(lines.at(-1), /prev=local /);
});

test('--dry-run prints the plan, uploads nothing and touches no network', async () => {
  const { outDir, cacheDir } = await makeOut();
  const f = fakeFetch();
  const lines = [];
  const errs = [];

  const code = await run(['--out', outDir, '--cache', cacheDir, '--dry-run'], {}, {
    fetchImpl: f.impl,
    log: { out: (m) => lines.push(m), err: (m) => errs.push(m) },
  });

  assert.equal(code, 0);
  assert.equal(f.calls.length, 0, 'a dry run must not make any request');
  assert.equal(lines.at(-1), 'upload dry-run to-upload=6 unchanged=0 deferred=0 removed=0 prev=none');
  assert.ok(errs.some((l) => /PUT\s+v1\/manifest\.json\s+\(uploaded last\)/.test(l)));
  assert.ok(errs.some((l) => /public, max-age=60/.test(l)));
});

test('missing environment variables fail with a clear message and exit code 2', async () => {
  const { outDir, cacheDir } = await makeOut();
  await assert.rejects(
    run(['--out', outDir, '--cache', cacheDir], { R2_BUCKET: 'wegwerk-data' }, { log: silent }),
    (err) => {
      assert.equal(err.exitCode, 2);
      assert.match(err.message, /Missing environment variable\(s\): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY\./);
      assert.match(err.message, /GitHub Actions secrets/);
      return true;
    },
  );
});

test('usage and manifest problems exit 2 with an explanatory message', async () => {
  const { outDir, cacheDir } = await makeOut();
  const cases = [
    [['--cache', cacheDir], /--out <dir> is required/],
    [['--out', outDir, '--prev', 'sometimes'], /--prev must be one of auto, r2, local, none/],
    [['--out', outDir, '--concurrency', '0'], /--concurrency must be an integer between 1 and 32/],
    [['--out', outDir, '--nope'], /Unknown option/],
    [[`--out`, join(outDir, 'nowhere'), '--cache', cacheDir], /manifest\.json not found/],
  ];
  for (const [argv, expected] of cases) {
    await assert.rejects(run(argv, ENV, { log: silent }), (err) => {
      assert.equal(err.exitCode, 2, `${argv.join(' ')} should exit 2`);
      assert.match(err.message, expected);
      return true;
    });
  }
});

test('a manifest entry without its file exits 2 instead of publishing a partial set', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'wegwerk-out-'));
  await writeFile(join(outDir, 'meta.json'), '{}');
  await writeFile(join(outDir, 'manifest.json'), JSON.stringify({ 'meta.json': sha1('{}'), 'live.geojson': sha1('x') }));

  await assert.rejects(run(['--out', outDir], ENV, { log: silent }), (err) => {
    assert.equal(err.exitCode, 2);
    assert.match(err.message, /manifest lists 1 file\(s\) that do not exist/);
    return true;
  });
});

test('a sha1 that disagrees with the file content warns but still uploads', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'wegwerk-out-'));
  const cacheDir = await mkdtemp(join(tmpdir(), 'wegwerk-cache-'));
  await writeFile(join(outDir, 'meta.json'), '{"generated":"now"}');
  await writeFile(join(outDir, 'manifest.json'), JSON.stringify({ 'meta.json': sha1('stale') }));
  const f = fakeFetch();
  const errs = [];

  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, {
    fetchImpl: f.impl,
    log: { out: () => {}, err: (m) => errs.push(m) },
  });

  assert.equal(code, 0);
  assert.ok(errs.some((l) => l.includes('meta.json content sha1 differs from manifest.json entry')));
  assert.deepEqual(f.puts(), ['v1/meta.json', 'v1/manifest.json']);
});

test('--prefix and R2_PREFIX change the key prefix; --prev none skips the R2 read', async () => {
  const { outDir, cacheDir } = await makeOut({ 'meta.json': '{}' });
  const f = fakeFetch();
  await run(['--out', outDir, '--cache', cacheDir, '--prefix', '/v2/', '--prev', 'none'], ENV, { fetchImpl: f.impl, log: silent });
  assert.deepEqual(f.puts(), ['v2/meta.json', 'v2/manifest.json']);
  assert.ok(!f.calls.some((c) => c.method === 'GET'), '--prev none must not read the previous manifest');

  const g = fakeFetch();
  await run(['--out', outDir, '--cache', cacheDir, '--prev', 'none'], { ...ENV, R2_PREFIX: 'data' }, { fetchImpl: g.impl, log: silent });
  assert.deepEqual(g.puts(), ['data/meta.json', 'data/manifest.json']);
});

test('an empty R2_PREFIX falls back to v1 and whitespace around secrets is trimmed', async () => {
  // `${{ secrets.R2_PREFIX }}` yields "" for an unset secret, and pasted keys often end in a newline;
  // run #2 in production uploaded to "<bucket>//" with an invalid Authorization header because of this.
  const { outDir, cacheDir } = await makeOut({ 'meta.json': '{}' });
  const f = fakeFetch();
  const messy = {
    ...ENV,
    R2_PREFIX: '',
    R2_ACCESS_KEY_ID: `${ENV.R2_ACCESS_KEY_ID}\n`,
    R2_SECRET_ACCESS_KEY: ` ${ENV.R2_SECRET_ACCESS_KEY} `,
    R2_BUCKET: `${ENV.R2_BUCKET}\r\n`,
  };
  const code = await run(['--out', outDir, '--cache', cacheDir, '--prev', 'none'], messy, { fetchImpl: f.impl, log: silent });
  assert.equal(code, 0);
  assert.deepEqual(f.puts(), ['v1/meta.json', 'v1/manifest.json']);
  for (const c of f.calls) {
    const auth = c.headers instanceof Headers ? c.headers.get('authorization') : (c.headers.authorization ?? c.headers.Authorization);
    assert.ok(auth && !/[\r\n]/.test(auth) && auth.includes(`Credential=${ENV.R2_ACCESS_KEY_ID}/`), 'access key must be trimmed');
  }
});

/** Output with road, area and minor-works files next to the core files. */
const GROUP_OUTPUT = {
  ...OUTPUT,
  'roads/m25.json': '{"kind":"road","key":"M25","items":[1]}',
  'gemeenten/kent.json': '{"kind":"gemeente","key":"Kent","items":[2]}',
  'minor/kent.json': '{"rows":[["High Street"]]}',
};
const ROADS_AND_AREAS = ['gemeenten/kent.json', 'roads/m25.json'];

/** A meta.json that says which groups are due this run. @param {{ entities?: boolean, minor?: boolean }} due */
const metaWithDue = (due) =>
  JSON.stringify({
    generated: '2026-12-09T12:00:00Z',
    ...(due.entities === undefined ? {} : { entities: { at: '2026-12-09T12:00:00Z', due: due.entities } }),
    ...(due.minor === undefined ? {} : { minor: { at: '2026-12-09T06:00:00Z', due: due.minor } }),
  });

/** A previous manifest in which every file differs: on a normal England run nearly every file changed. */
const allOlder = (manifest) => Object.fromEntries(Object.keys(manifest).map((p) => [p, sha1(`older ${p}`)]));

/** @param {Record<string, string>} out @param {string[]} [argv] */
async function uploadOver(out, argv = []) {
  const { outDir, cacheDir, manifest } = await makeOut(out);
  const previous = allOlder(manifest);
  const f = fakeFetch({ getBody: JSON.stringify(previous) });
  const { log, lines } = capture();
  const code = await run(['--out', outDir, '--cache', cacheDir, ...argv], ENV, { fetchImpl: f.impl, log });
  const uploadedManifest = () => JSON.parse(f.calls.find((c) => c.method === 'PUT' && c.key === 'v1/manifest.json').body.toString());
  return { code, puts: f.puts().map((k) => k.slice('v1/'.length)).sort(), line: lines.at(-1), manifest, previous, uploadedManifest };
}

test('neither group due: roads, areas and minor works are deferred and keep their R2 hash in the manifest', async () => {
  const result = await uploadOver({ ...GROUP_OUTPUT, 'meta.json': metaWithDue({ entities: false, minor: false }) });

  assert.equal(result.code, 0);
  assert.deepEqual(result.puts, [...Object.keys(OUTPUT), 'manifest.json'].sort());
  assert.match(result.line, /^upload ok uploaded=7 skipped=0 deferred=3 removed=0 /);
  const uploaded = result.uploadedManifest();
  for (const path of [...ROADS_AND_AREAS, 'minor/kent.json']) assert.equal(uploaded[path], result.previous[path], `${path} keeps the R2 hash`);
});

test('entities due, minor not: the road and area files go, the minor works wait', async () => {
  const result = await uploadOver({ ...GROUP_OUTPUT, 'meta.json': metaWithDue({ entities: true, minor: false }) });

  assert.equal(result.code, 0);
  assert.deepEqual(result.puts, [...Object.keys(OUTPUT), ...ROADS_AND_AREAS, 'manifest.json'].sort());
  assert.match(result.line, /deferred=1 /);
});

test('minor due, entities not: the minor works go, the road and area files wait', async () => {
  const result = await uploadOver({ ...GROUP_OUTPUT, 'meta.json': metaWithDue({ entities: false, minor: true }) });

  assert.deepEqual(result.puts, [...Object.keys(OUTPUT), 'minor/kent.json', 'manifest.json'].sort());
  assert.match(result.line, /deferred=2 /);
});

test('no deferral when meta.json lacks the flags or cannot be read, or with --no-defer', async () => {
  const everything = [...Object.keys(GROUP_OUTPUT), 'manifest.json'].sort();
  for (const meta of [metaWithDue({}), '{ broken']) {
    const result = await uploadOver({ ...GROUP_OUTPUT, 'meta.json': meta });
    assert.deepEqual(result.puts, everything, meta);
  }
  const forced = await uploadOver({ ...GROUP_OUTPUT, 'meta.json': metaWithDue({ entities: false, minor: false }) }, ['--no-defer']);
  assert.deepEqual(forced.puts, everything);
  assert.match(forced.line, /deferred=0 /);
});

test('a group file R2 does not have yet is uploaded even when its group is not due', async () => {
  const { outDir, cacheDir, manifest } = await makeOut({ ...GROUP_OUTPUT, 'meta.json': metaWithDue({ entities: false, minor: false }) });
  const previous = allOlder(manifest);
  delete previous['roads/m25.json'];
  const f = fakeFetch({ getBody: JSON.stringify(previous) });

  const code = await run(['--out', outDir, '--cache', cacheDir], ENV, { fetchImpl: f.impl, log: silent });

  assert.equal(code, 0);
  assert.ok(f.puts().includes('v1/roads/m25.json'));
  assert.ok(!f.puts().includes('v1/gemeenten/kent.json'));
});

test('--dry-run says which groups wait and why', async () => {
  const { outDir, cacheDir, manifest } = await makeOut({ ...GROUP_OUTPUT, 'meta.json': metaWithDue({ entities: false, minor: true }) });
  await mkdir(join(cacheDir, 'last'), { recursive: true });
  await writeFile(join(cacheDir, 'last', 'manifest.json'), JSON.stringify(allOlder(manifest)));
  const lines = [];
  const errs = [];

  const code = await run(['--out', outDir, '--cache', cacheDir, '--dry-run'], {}, { log: { out: (m) => lines.push(m), err: (m) => errs.push(m) } });

  assert.equal(code, 0);
  assert.equal(lines.at(-1), 'upload dry-run to-upload=7 unchanged=0 deferred=2 removed=0 prev=local');
  assert.ok(errs.some((l) => /entities not due this run \(meta\.json entities\.due=false\): roads\/, gemeenten\/ wait/.test(l)), errs.join('\n'));
  assert.equal(errs.filter((l) => /^\s+defer v1\/(roads|gemeenten)\//.test(l)).length, 2);
});

