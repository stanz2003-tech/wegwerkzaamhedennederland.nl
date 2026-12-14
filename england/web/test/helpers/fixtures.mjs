/** Reads the generated fixture data set (web/fixtures/data) for the contract tests. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURE_DIR = fileURLToPath(new URL('../../fixtures/data/', import.meta.url));

/** England bounding box [west, south, east, north]: every fixture coordinate lies inside it. */
export const ENGLAND_BBOX = [-6.4, 49.9, 1.8, 55.8];
/**
 * ISO 8601 UTC with minute precision, as the pipeline writes it: `2026-09-09T12:00:00Z`
 * (england/pipeline/src/time.js toMinuteIso; the seconds are always 00). The short form
 * `2026-09-09T12:00Z` is accepted too: the pipeline writes it for an empty entity file.
 */
export const ISO_MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::00)?Z$/;

export function sha1(data) {
  return createHash('sha1').update(data).digest('hex');
}

/** Every coordinate pair of a contract geometry, flattened. */
export function coordsOf(geometry) {
  if (geometry.type === 'Point') return [geometry.coordinates];
  if (geometry.type === 'LineString') return geometry.coordinates;
  return geometry.coordinates.flat();
}

/** Whether a `[lon, lat]` pair lies inside `ENGLAND_BBOX`. */
export function inEngland([lon, lat]) {
  return lon >= ENGLAND_BBOX[0] && lon <= ENGLAND_BBOX[2] && lat >= ENGLAND_BBOX[1] && lat <= ENGLAND_BBOX[3];
}

/** Every file in the fixture directory as a directory-relative posix path, sorted. */
export function fixtureFiles() {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(FIXTURE_DIR, full).split(sep).join(posix.sep));
    }
  };
  walk(FIXTURE_DIR);
  return out;
}

export function readFixture(rel) {
  return readFileSync(join(FIXTURE_DIR, rel), 'utf8');
}

export function readJson(rel) {
  return JSON.parse(readFixture(rel));
}

/** The whole data set in one object, as the frontend would consume it. */
export function loadFixtureData() {
  const files = fixtureFiles();
  const meta = readJson('meta.json');
  const actueel = readJson('werk-actueel.geojson');
  const gepland = readJson('werk-gepland.geojson');
  const live = readJson('live.geojson');
  const minorFiles = files.filter((f) => f.startsWith('minor/'));
  return {
    files,
    meta,
    /** Base timestamp the whole fixture set is built around. */
    now: Date.parse(meta.generated),
    actueel,
    gepland,
    live,
    allFeatures: [...actueel.features, ...gepland.features, ...live.features],
    /** Everything that must be active at `now`: werk-actueel + live. */
    activeFeatures: [...actueel.features, ...live.features],
    indexAll: readJson('index/all.json'),
    provFiles: files.filter((f) => f.startsWith('index/prov/')),
    detailFiles: files.filter((f) => f.startsWith('detail/')),
    /** Area slug → MinorFile (`minor/<slug>.json`). */
    minor: new Map(minorFiles.map((f) => [f.slice('minor/'.length, -'.json'.length), readJson(f)])),
    manifest: readJson('manifest.json'),
  };
}

/** id → ItemDetail plus the shard number the entry was found in. */
export function loadDetails(detailFiles) {
  const details = new Map();
  for (const file of detailFiles) {
    const shard = Number(file.slice('detail/'.length, -'.json'.length));
    for (const [id, detail] of Object.entries(readJson(file))) details.set(id, { shard, detail });
  }
  return details;
}
