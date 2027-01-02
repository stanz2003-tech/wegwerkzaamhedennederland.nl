#!/usr/bin/env node
/**
 * Build `web/public/road-lines/<slug>.json`: the course of every A- and N-road of
 * `static/wegen.json` as light lines for the map's road mode (src/road-lines.js), from the NWB
 * wegvakken of PDOK (WFS, CC0). One request per road, a few at a time; roads the NWB does not know
 * under that number (renumbered roads) get no file and the map simply draws no line for them; an
 * existing file is kept then. Roads rarely change course: run it by hand now and then, not in the
 * pipeline.
 *
 *   node bin/build-road-lines.js [--wegen static/wegen.json] [--out ../web/public/road-lines] [--only A2,N210]
 */

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MAIN_BST_CODES, roadLineFile } from '../src/road-lines.js';

const WFS = 'https://service.pdok.nl/rws/nwbwegen/wfs/v1_0';
const PAGE = 1000;
/** Three requests at a time, each worker pausing between roads: ~2 requests a second. */
const PARALLEL = 3;
const PAUSE_MS = 100;
/** "a2.json", "n210.json", "n915a.json": what this script writes, and all it may remove. */
const ROAD_FILE = /^[an]\d+[a-z]?\.json$/;
const RETRIES = 2;
const TIMEOUT_MS = 60_000;

/** @param {string} property @param {string} value */
const is = (property, value) => `<PropertyIsEqualTo><ValueReference>${property}</ValueReference><Literal>${value}</Literal></PropertyIsEqualTo>`;

/**
 * FES filter: the road number as the hectometre signs show it ("A2", "N9", "N210") and the main
 * carriageway only. `wegnummer` would mix the A9 and the N9 (both rijksweg 009).
 *
 * Through a town an N-road often belongs to the council and has no such signs, one in six of all its
 * sections: the N206 stopped on one side of Leiden and went on at the other. There the NWB has the
 * number of the signposted route, the second one where two roads share a street.
 * @param {string} road
 */
export function nwbFilter(road) {
  const route = /^N(\d+)$/.exec(road)?.[1];
  const signs = is('wegnrHmp', road);
  const number = route ? `<Or>${signs}<And>${is('routeltr', 'N')}${is('routenr', route)}</And><And>${is('routeltr2', 'N')}${is('routenr2', route)}</And></Or>` : signs;
  return `<Filter xmlns="http://www.opengis.net/fes/2.0"><And>${number}<Or>${MAIN_BST_CODES.map((c) => is('bstCode', c)).join('')}</Or></And></Filter>`;
}

/** @param {string} road @param {number} start */
export function nwbUrl(road, start) {
  const q = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'nwbwegen:wegvakken',
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    propertyName: 'geom,bstCode',
    count: String(PAGE),
    startIndex: String(start),
    filter: nwbFilter(road),
  });
  return `${WFS}?${q}`;
}

/** @param {string} url */
async function getJson(url) {
  let last;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}

/** Every main-carriageway wegvak of one road, page by page. @param {string} road */
async function fetchRoad(road) {
  const features = [];
  for (let start = 0; ; start += PAGE) {
    const page = await getJson(nwbUrl(road, start));
    const got = Array.isArray(page.features) ? page.features : [];
    features.push(...got);
    if (got.length < PAGE) return features;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      wegen: { type: 'string', default: fileURLToPath(new URL('../static/wegen.json', import.meta.url)) },
      out: { type: 'string', default: fileURLToPath(new URL('../../web/public/road-lines', import.meta.url)) },
      only: { type: 'string' },
    },
  });
  const only = values.only ? new Set(values.only.split(',').map((s) => s.trim().toUpperCase())) : null;
  /** @type {{ road: string, slug: string, type: string }[]} */
  const all = JSON.parse(readFileSync(values.wegen, 'utf8')).roads;
  const roads = all.filter((r) => (r.type === 'A' || r.type === 'N') && (!only || only.has(r.road)));
  mkdirSync(values.out, { recursive: true });
  const version = new Date().toISOString().slice(0, 10);
  const written = new Set();
  const missing = [];
  const failed = [];
  let bytes = 0;
  let next = 0;

  const worker = async () => {
    for (;;) {
      const i = next++;
      const r = roads[i];
      if (!r) return;
      try {
        const file = roadLineFile(r.road, await fetchRoad(r.road), version);
        if (!file) {
          missing.push(r.road);
          continue;
        }
        const json = JSON.stringify(file);
        writeFileSync(join(values.out, `${r.slug}.json`), `${json}\n`);
        written.add(`${r.slug}.json`);
        bytes += json.length + 1;
      } catch (err) {
        failed.push(`${r.road} (${err instanceof Error ? err.message : String(err)})`);
      }
      if ((i + 1) % 50 === 0) process.stdout.write(`${i + 1}/${roads.length}\n`);
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));

  // A full run removes the files of roads that left wegen.json. A road the NWB answered empty
  // for keeps its file: an empty answer may be a passing PDOK hiccup, and a stale line is
  // harmless where a missing one is a loss.
  // Only names shaped like a road file, so a mistyped --out never loses other JSON.
  if (!only) {
    const listed = new Set(roads.map((r) => `${r.slug}.json`));
    for (const name of readdirSync(values.out)) if (ROAD_FILE.test(name) && !listed.has(name)) rmSync(join(values.out, name));
  }
  process.stdout.write(`road-lines: ${written.size} of ${roads.length} roads, ${(bytes / 1024).toFixed(0)} KB → ${values.out}\n`);
  if (missing.length > 0) process.stdout.write(`no NWB main carriageway for ${missing.length}: ${missing.slice(0, 40).join(', ')}${missing.length > 40 ? ' …' : ''}\n`);
  if (failed.length > 0) {
    process.stderr.write(`failed ${failed.length}: ${failed.join('; ')}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    process.stderr.write(`build-road-lines failed: ${err instanceof Error ? err.stack : String(err)}\n`);
    process.exitCode = 1;
  });
}
