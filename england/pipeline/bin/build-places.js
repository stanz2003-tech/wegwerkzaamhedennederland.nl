#!/usr/bin/env node
/**
 * Builds or extends `static/places.json`: the towns and villages the site knows by name.
 *
 *   node bin/build-places.js --state <permits.ndjson[.gz]> [--now <iso>] [--min 5] [--out static/places.json]
 *
 * A place is a town name of the street gazetteer within one area. For every place the script
 * counts the permits in the state (`n`), the works with traffic management that are running or
 * planned at `--now` (`t`), and takes the middle of where those permits lie as its position.
 * Places that are already in the file keep their slug; new ones need at least `--min` permits.
 * Run it again every few months: new estates get names, and the counts steer which places get
 * a page.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createGeography, placeKey } from '../src/geography.js';
import { mergePlaces } from '../src/registries.js';
import { readState } from '../src/state.js';
import { permitToItem } from '../src/street-manager.js';
import { wktToGeometry } from '../src/wkt.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: { state: { type: 'string' }, now: { type: 'string' }, min: { type: 'string' }, out: { type: 'string' } } });
if (!values.state) {
  process.stderr.write('Usage: node bin/build-places.js --state <permits.ndjson[.gz]> [--now <iso>] [--min 5] [--out static/places.json]\n');
  process.exit(1);
}
const outPath = values.out ?? join(HERE, '..', 'static', 'places.json');
const nowMs = values.now ? Date.parse(values.now) : Date.now();
const minCount = values.min ? Number(values.min) : 5;
if (!Number.isFinite(nowMs) || !Number.isInteger(minCount) || minCount < 1) throw new Error('--now must be an ISO time and --min a whole number of 1 or more');

const areasFile = JSON.parse(readFileSync(join(HERE, '..', 'static', 'areas.json'), 'utf8'));
const existing = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')).places : [];
const geo = createGeography(areasFile, { places: [] });
const MAX_POSITIONS = 400;

/** @type {Map<string, { key: string, area: string, n: number, t: number, spellings: Map<string, number>, lons: number[], lats: number[] }>} */
const tally = new Map();
await readState(values.state, (rec) => {
  if (!('geo' in rec) || !rec.tn || !rec.hac) return;
  const area = geo.areaOfSwa(rec.hac);
  if (!area || !geo.placeOf(rec.tn, area)) return;
  const key = placeKey(rec.tn);
  const id = `${area.slug}|${key}`;
  const entry = tally.get(id) ?? { key, area: area.slug, n: 0, t: 0, spellings: new Map(), lons: [], lats: [] };
  entry.n++;
  entry.spellings.set(rec.tn, (entry.spellings.get(rec.tn) ?? 0) + 1);
  if (entry.lons.length < MAX_POSITIONS) {
    const located = wktToGeometry(rec.geo);
    if (located) {
      entry.lons.push(located.mid[0]);
      entry.lats.push(located.mid[1]);
    }
  }
  if (permitToItem(rec, { nowMs, geo }).item) entry.t++;
  tally.set(id, entry);
});

/** @param {number[]} values */
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const counted = [...tally.values()]
  .filter((e) => e.lons.length > 0)
  .map((e) => ({ key: e.key, raw: [...e.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0], area: e.area, n: e.n, t: e.t, lon: median(e.lons), lat: median(e.lats) }));

const { places, added } = mergePlaces(existing, counted, areasFile.areas, { minCount });
const tierOne = new Map(counted.map((c) => [`${c.area}|${c.key}`, c.t]));
const withActivity = places.map((p) => ({ ...p, t: tierOne.get(`${p.area}|${p.key}`) ?? 0 }));

writeFileSync(outPath, JSON.stringify({ note: 'Slugs are permanent. n = permits counted in the last build, t = works with traffic management running or planned then.', places: withActivity }) + '\n');
const histogram = [1, 2, 5, 10, 20, 50].map((min) => `t>=${min}: ${withActivity.filter((p) => p.t >= min).length}`).join(', ');
process.stdout.write(`places ${withActivity.length} (new ${added}, counted ${counted.length}) ${histogram} → ${outPath}\n`);
