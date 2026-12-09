#!/usr/bin/env node
/**
 * Build `static/wegen.json` (road registry) and `static/wegen-lijnen.json` (road lines) from the
 * AWV open data layer `awv:Beheersegmenten` (WFS, modellicentie gratis hergebruik Vlaanderen v1.0).
 * Roads rarely change course: run it by hand now and then, not in the pipeline.
 *
 *   node bin/build-wegen.js [--out static] [--from page1.json,page2.json] [--version 2026-12-08]
 *
 * `--from` reads saved WFS responses (GeoJSON, EPSG:31370) instead of downloading.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildRoadData } from '../src/wegen/build.js';

const WFS = 'https://opendata.apps.mow.vlaanderen.be/opendata-geoserver/awv/wfs';
const LAYER = 'awv:Beheersegmenten';
const PAGE = 2000;
const MAX_PAGES = 20;
const TIMEOUT_MS = 120_000;
const USER_AGENT = 'wegwerk-be-pipeline';

/** @param {number} startIndex */
export function pageUrl(startIndex) {
  const q = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: LAYER,
    outputFormat: 'application/json',
    propertyName: 'Ident8,geometry',
    sortBy: 'Ident8',
    count: String(PAGE),
    startIndex: String(startIndex),
  });
  return `${WFS}?${q}`;
}

/** @param {string} url @param {typeof fetch} fetchImpl */
async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

/**
 * Every feature of the layer, each once (a page boundary may repeat a feature).
 * @param {typeof fetch} [fetchImpl]
 */
export async function downloadSegments(fetchImpl = fetch) {
  /** @type {Map<string, object>} */
  const byId = new Map();
  for (let page = 0; page < MAX_PAGES; page++) {
    const json = await getJson(pageUrl(page * PAGE), fetchImpl);
    const features = Array.isArray(json?.features) ? json.features : [];
    for (const f of features) byId.set(String(f.id), f);
    if (features.length < PAGE) return [...byId.values()];
  }
  throw new Error(`${LAYER}: more than ${MAX_PAGES * PAGE} features, raise MAX_PAGES`);
}

/** @param {string[]} paths */
export function readSegments(paths) {
  /** @type {Map<string, object>} */
  const byId = new Map();
  for (const path of paths) {
    const json = JSON.parse(readFileSync(path, 'utf8'));
    for (const f of json.features ?? []) byId.set(String(f.id), f);
  }
  return [...byId.values()];
}

/** One road per line: small diffs, and the file stays readable. */
/** @param {{ version: string, source: string, roads: object[] }} wegen */
export function formatWegen(wegen) {
  const rows = wegen.roads.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
  return `{\n  "version": ${JSON.stringify(wegen.version)},\n  "source": ${JSON.stringify(wegen.source)},\n  "roads": [\n${rows}\n  ]\n}\n`;
}

/** @param {{ version: string, source: string, toleranceM: number, roads: Record<string, object> }} lijnen */
export function formatLijnen(lijnen) {
  const rows = Object.entries(lijnen.roads)
    .map(([road, value]) => `    ${JSON.stringify(road)}: ${JSON.stringify(value)}`)
    .join(',\n');
  return `{\n  "version": ${JSON.stringify(lijnen.version)},\n  "source": ${JSON.stringify(lijnen.source)},\n  "toleranceM": ${lijnen.toleranceM},\n  "roads": {\n${rows}\n  }\n}\n`;
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string' }, from: { type: 'string' }, version: { type: 'string' } } });
  const outDir = values.out ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'static');
  const version = values.version ?? new Date().toISOString().slice(0, 10);
  const features = values.from ? readSegments(values.from.split(',')) : await downloadSegments();
  if (features.length < 1000) throw new Error(`only ${features.length} segments: refusing to overwrite the registry`);
  const { wegen, lijnen } = buildRoadData(features, { version });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'wegen.json'), formatWegen(wegen));
  writeFileSync(join(outDir, 'wegen-lijnen.json'), formatLijnen(lijnen));
  process.stdout.write(`${features.length} segments → ${wegen.roads.length} roads\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    process.stderr.write(`build-wegen failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
