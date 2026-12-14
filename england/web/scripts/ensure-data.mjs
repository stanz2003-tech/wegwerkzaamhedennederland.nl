#!/usr/bin/env node
/**
 * Copies the fixture data set (web/fixtures/data/**) to web/public/data/ when no real
 * pipeline output is present (public/data/meta.json missing). Used by `npm run dev` and
 * `npm run build` so the app always has data to render.
 *
 * The fixture is a stand-in for a live feed, so the copy is stamped with the current time: the
 * `generated` of meta.json, the index files and the road and area files, the `fetched` time of
 * every source, and the `at` of the road/area and minor-works stamps (`meta.entities`,
 * `meta.minor`). The data pill and the "as of" lines would otherwise report stale data in
 * development. Minor-works files (minor/) carry no time of their own.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, '..');
const fixtures = join(webRoot, 'fixtures', 'data');
const target = join(webRoot, 'public', 'data');

/** Files whose `generated` is stamped: meta.json, index/**, roads/**, gemeenten/**. */
const STAMPED = /meta\.json$|index[\\/].*\.json$|(roads|gemeenten)[\\/].*\.json$/;

function stampGenerated(file, iso) {
  if (!existsSync(file)) return;
  try {
    const json = JSON.parse(readFileSync(file, 'utf8'));
    if (!json || typeof json !== 'object' || typeof json.generated !== 'string') return;
    json.generated = iso;
    for (const source of Object.values(json.sources ?? {})) {
      if (source && typeof source.fetched === 'string') source.fetched = iso;
    }
    for (const stamp of [json.entities, json.minor]) {
      if (stamp && typeof stamp.at === 'string') stamp.at = iso;
    }
    writeFileSync(file, JSON.stringify(json));
  } catch (err) {
    console.warn(`[ensure-data] could not update ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function main() {
  // The deploy sets VITE_DATA_BASE and the app reads the published data; a copy would only ship
  // the fixture as /data/*.json on the live site (test/ensure-data.test.mjs).
  if (String(process.env.VITE_DATA_BASE ?? '').trim() !== '') {
    console.log('[ensure-data] VITE_DATA_BASE is set: the app reads the published data, fixtures not copied');
    return;
  }
  if (existsSync(join(target, 'meta.json'))) {
    console.log('[ensure-data] public/data/meta.json present, fixtures not copied');
    return;
  }
  if (!existsSync(join(fixtures, 'meta.json'))) {
    console.error('[ensure-data] no fixtures found in web/fixtures/data: run `node scripts/make-fixtures.mjs`');
    process.exitCode = 1;
    return;
  }
  mkdirSync(target, { recursive: true });
  cpSync(fixtures, target, { recursive: true });
  const now = new Date();
  now.setUTCSeconds(0, 0);
  const iso = now.toISOString().replace(/\.000Z$/, 'Z');
  for (const file of walk(target)) {
    if (STAMPED.test(file)) stampGenerated(file, iso);
  }
  console.log(`[ensure-data] fixtures copied to public/data (generated = ${iso})`);
}

main();
