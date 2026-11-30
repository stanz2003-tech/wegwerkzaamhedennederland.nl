#!/usr/bin/env node
/**
 * Build `static/tunnels.json` — the named road tunnels for the tunnel pages (/tunnel/<slug>/):
 * `{version, tunnels: TunnelEntry[]}` with
 * `{id, slug, name, road, roads, water?, gemeente?, woonplaats?, prov?, provCode?, lon, lat}`.
 *
 * Source: the `P3.1` rows of the VILD AlertC table (src/tunnels.js), plus the reverse-geocoded
 * gemeente, woonplaats and province of each tunnel's middle. A tunnel that is already in the
 * committed file keeps its slug: those URLs end up in search engines.
 *
 *   node bin/build-tunnels.js [--no-geocode] [--out static/tunnels.json] [--cache pipeline/cache]
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createGeocoder } from '../src/geocode.js';
import { DEFAULT_CACHE_DIR } from '../src/pipeline.js';
import { normalizeVildRoad } from '../src/roads.js';
import { slugify } from '../src/slug.js';
import { normalizeProvince } from '../src/sources-friendly.js';
import { vildTunnels } from '../src/tunnels.js';
import { loadVild } from '../src/vild.js';

export const DEFAULT_TUNNELS_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'static', 'tunnels.json');

const KEYS = ['id', 'slug', 'name', 'road', 'roads', 'water', 'gemeente', 'woonplaats', 'prov', 'provCode', 'lon', 'lat'];

/**
 * One file entry from a VILD tunnel and its reverse-geocoded place.
 * @param {import('../src/tunnels.js').VildTunnel} t
 * @param {import('../src/geocode.js').GeoEntry | undefined} geo
 * @param {string | undefined} slug   the committed slug, when the tunnel had one
 */
export function tunnelEntry(t, geo, slug) {
  const prov = normalizeProvince(geo?.prov);
  /** @type {Record<string, unknown>} */
  const entry = {
    id: t.id,
    slug: slug || slugify(t.name),
    name: t.name,
    road: t.road,
    roads: t.roads,
    water: t.water,
    gemeente: geo?.gemeente,
    woonplaats: geo?.woonplaats,
    prov: prov?.name,
    provCode: prov?.code,
    lon: t.lon,
    lat: t.lat,
  };
  const out = {};
  for (const k of KEYS) if (entry[k] !== undefined && entry[k] !== '') out[k] = entry[k];
  return out;
}

/** id → slug of the committed file, so a published URL never changes. */
function frozenSlugs(path) {
  if (!existsSync(path)) return new Map();
  try {
    const json = JSON.parse(readFileSync(path, 'utf8'));
    return new Map((json.tunnels ?? []).map((t) => [t.id, t.slug]));
  } catch {
    return new Map();
  }
}

async function main() {
  const { values } = parseArgs({
    allowNegative: true,
    options: {
      geocode: { type: 'boolean', default: true },
      out: { type: 'string', default: DEFAULT_TUNNELS_PATH },
      cache: { type: 'string', default: DEFAULT_CACHE_DIR },
    },
  });
  const frozen = frozenSlugs(values.out);
  const geocoder = createGeocoder({
    cachePath: join(values.cache, 'geocode.json'),
    enabled: values.geocode,
    log: { warn: (m, f) => process.stderr.write(`${m} ${JSON.stringify(f ?? {})}\n`), debug: () => {} },
  });
  const tunnels = [];
  for (const t of vildTunnels(loadVild(), normalizeVildRoad)) {
    const geo = (await geocoder.lookup(t.lon, t.lat)) ?? undefined;
    tunnels.push(tunnelEntry(t, geo, frozen.get(t.id)));
  }
  await geocoder.flush();
  geocoder.save();
  const slugs = new Set(tunnels.map((t) => t.slug));
  if (slugs.size !== tunnels.length) throw new Error('two tunnels share a slug');
  const out = { version: new Date().toISOString().slice(0, 10), tunnels };
  writeFileSync(values.out, JSON.stringify(out, null, 0).replace(/\},\{"id"/g, '},\n{"id"') + '\n');
  const placed = tunnels.filter((t) => t.gemeente).length;
  process.stdout.write(`tunnels.json: ${tunnels.length} tunnels (${placed} with a gemeente) → ${values.out}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    process.stderr.write(`build-tunnels failed: ${err instanceof Error ? err.stack : String(err)}\n`);
    process.exitCode = 1;
  });
}
