#!/usr/bin/env node
/**
 * Builds `static/roads.json`: the roads that get a page (/road/<slug>/).
 *
 *   node bin/build-roads.js [--state <permits.ndjson[.gz]>] [--min <n>] [--out static/roads.json]
 *
 * - Every motorway and A road in today's National Highways closures list (the strategic road
 *   network: these are the roads people search for by number, "M25 closures").
 * - The numbered corridors of Transport for London (A406 North Circular, A205 South Circular, …).
 * - With --state: every A road or motorway that council permits name at least --min times
 *   (default 25: roughly a works a day in the month of the archive).
 *
 * Append-only: a road keeps its page when it is quiet for a while (the page then says so and is
 * not indexed after 60 days, as in the Netherlands). Run it again after a new monthly archive.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fetchNhFeatures } from '../src/nh.js';
import { mergeRoads } from '../src/registries.js';
import { readState } from '../src/state.js';
import { roadOf } from '../src/text.js';

const NH_ROAD = /^([AM])(\d{1,4})(M|\(M\))?$/i;
const DEFAULT_MIN = 25;

const { values } = parseArgs({ options: { state: { type: 'string' }, min: { type: 'string' }, out: { type: 'string' } } });
const minCount = values.min === undefined ? DEFAULT_MIN : Number(values.min);
if (!Number.isInteger(minCount) || minCount < 1) {
  process.stderr.write('Usage: node bin/build-roads.js [--state <permits.ndjson[.gz]>] [--min <n>] [--out static/roads.json]\n');
  process.exit(1);
}
const outPath = values.out ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'static', 'roads.json');
const existing = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')).roads : [];

const features = await fetchNhFeatures({});
/** @type {Set<string>} */
const fromNh = new Set();
for (const feature of features) {
  const value = /** @type {{ properties?: { road_number?: unknown } }} */ (feature).properties?.road_number;
  const match = typeof value === 'string' ? NH_ROAD.exec(value.trim()) : null;
  if (match) fromNh.add(`${match[1].toUpperCase()}${match[2]}${match[3] ? '(M)' : ''}`);
}

// The corridors TfL reports on (North Circular, South Circular, the red routes): keyless.
const tflResponse = await fetch('https://api.tfl.gov.uk/Road');
if (!tflResponse.ok) throw new Error(`TfL roads answered ${tflResponse.status}`);
const tflRoads = /** @type {unknown} */ (await tflResponse.json());
/** @type {Set<string>} */
const fromTfl = new Set();
for (const corridor of Array.isArray(tflRoads) ? tflRoads : []) {
  const id = typeof corridor?.id === 'string' ? corridor.id.trim() : '';
  if (/^a\d{1,4}$/i.test(id)) fromTfl.add(id.toUpperCase());
}

/** @type {Map<string, number>} */
const fromCouncils = new Map();
if (values.state) {
  await readState(values.state, (record) => {
    if ('x' in record) return;
    const road = roadOf(record.sn ?? undefined);
    if (road && road.roadType !== 'B') fromCouncils.set(road.road, (fromCouncils.get(road.road) ?? 0) + 1);
  });
}
const busy = [...fromCouncils].filter(([, count]) => count >= minCount).map(([road]) => road);

const { roads, added } = mergeRoads(existing, [...fromNh, ...fromTfl, ...busy]);
const note = 'Slugs are permanent: Google and other sites link to them. Built by bin/build-roads.js.';
// One road per line, so a new road is one line in the diff.
writeFileSync(outPath, `{"note":${JSON.stringify(note)},"roads":[\n${roads.map((road) => JSON.stringify(road)).join(',\n')}\n]}\n`);
process.stdout.write(`ok roads=${roads.length} added=${added} nh=${fromNh.size} tfl=${fromTfl.size} councils=${busy.length}/${fromCouncils.size} (>= ${minCount} permits) motorways=${roads.filter((r) => r.type === 'M').length}\n`);
