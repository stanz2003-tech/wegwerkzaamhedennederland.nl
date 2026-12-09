/**
 * Writes the files of the data contract (`web/src/data/types.ts`, version 4) for Flanders.
 *
 * Every file except `meta.json` is a pure function of the items in it: no run time anywhere.
 * The uploader sends every file whose hash changed, and R2 counts each upload, so a run in which
 * nothing changed on a road, in a municipality or in a detail shard must produce the very same
 * bytes. `generated` of the index files therefore reads "latest publisher update among these
 * rows", as it already does in the entity files of the Dutch pipeline.
 */

import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { entityPath } from '../../../pipeline/src/entities.js';
import { DATA_VERSION, DETAIL_SHARDS, EMPTY_ENTITY_GENERATED, entityFileOf, entityGenerated, featureOf, indexRowOf, sha1Hex, shardName, shardOf, writeFileAtomic } from '../../../pipeline/src/output.js';
import { groupEntities } from './entities.js';
import { PROVINCE_CODES } from './registry-build.js';

/** The contract version of the Belgian data: the Dutch one (v4), the web app checks it against its own. */
export { DATA_VERSION };

/** Items outside every Flemish province (should not happen) are filed under "_". */
export const NO_PROVINCE = '_';
export const INDEX_PROVINCE_CODES = Object.freeze([...PROVINCE_CODES, NO_PROVINCE]);
const ENTITY_DIRS = ['roads', 'gemeenten'];

/** @typedef {import('./entities.js').Item & { role: string, cat: string, geometry: object, mid: [number, number], provCode?: string }} Item */

/**
 * @template T
 * @param {Record<string, T>} obj
 * @returns {Record<string, T>}
 */
function sortKeys(obj) {
  /** @type {Record<string, T>} */
  const out = {};
  for (const key of Object.keys(obj).sort()) out[key] = obj[key];
  return out;
}

/** @param {Item[]} items */
function collection(items) {
  return { type: 'FeatureCollection', features: items.map((item) => featureOf(/** @type {any} */ (item))) };
}

/**
 * `{ generated, rows }` with `generated` taken from the rows' items, not from the clock.
 * @param {{ item: Item, active: 0 | 1 }[]} entries
 */
function indexFileOf(entries) {
  return {
    generated: entityGenerated(/** @type {any} */ (entries.map((entry) => entry.item))) ?? EMPTY_ENTITY_GENERATED,
    rows: entries.map((entry) => indexRowOf(/** @type {any} */ (entry.item), entry.active)),
  };
}

/**
 * Delete `roads/*.json` and `gemeenten/*.json` that were not written this run.
 * @param {string} outDir @param {Set<string>} keep   relative paths written this run
 */
function removeStaleEntityFiles(outDir, keep) {
  for (const dir of ENTITY_DIRS) {
    const abs = join(outDir, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      if (name.endsWith('.json') && !keep.has(`${dir}/${name}`)) rmSync(join(abs, name), { force: true });
    }
  }
}

/**
 * Entity files: one per road and municipality of the registries, also when it has no items (an
 * empty file overwrites the last one in R2, which is never deleted).
 * @param {Item[]} items
 * @param {import('./registries.js').RoadEntry[]} roads
 * @param {{ naam: string, slug: string }[]} gemeenten
 * @returns {Record<string, object>} relative path → file content
 */
export function entityFiles(items, roads, gemeenten) {
  /** @type {Record<string, object>} */
  const files = {};
  for (const group of groupEntities(items, roads, gemeenten)) {
    files[entityPath(group.kind, group.slug)] = entityFileOf(EMPTY_ENTITY_GENERATED, /** @type {any} */ (group));
  }
  const empty = [
    ...roads.map((road) => ({ kind: 'road', key: road.road, slug: road.slug })),
    ...gemeenten.map((gemeente) => ({ kind: 'gemeente', key: gemeente.naam, slug: gemeente.slug })),
  ];
  for (const group of empty) {
    const rel = entityPath(group.kind, group.slug);
    if (!files[rel]) files[rel] = { generated: EMPTY_ENTITY_GENERATED, kind: group.kind, key: group.key, slug: group.slug, items: [] };
  }
  return files;
}

/**
 * @param {object} input
 * @param {string} input.outDir
 * @param {string} input.generated        run time, only written to meta.json
 * @param {Item[]} input.actueel          planning items in force now
 * @param {Item[]} input.gepland          planning items that start within the horizon
 * @param {Item[]} input.live             jams and incidents
 * @param {import('./registries.js').RoadEntry[]=} input.roads
 * @param {{ naam: string, slug: string }[]=} input.gemeenten
 * @param {object} input.meta             Meta without `generated` and `version`
 * @returns {Record<string, string>} manifest: relative path → sha1
 */
export function writeOutputs({ outDir, generated, actueel, gepland, live, roads = [], gemeenten = [], meta }) {
  /** @type {Record<string, string>} */
  const manifest = {};
  const put = (/** @type {string} */ rel, /** @type {unknown} */ content) => {
    const json = JSON.stringify(content);
    writeFileAtomic(join(outDir, rel), json);
    manifest[rel] = sha1Hex(json);
  };

  put('werk-actueel.geojson', collection(actueel));
  put('werk-gepland.geojson', collection(gepland));
  put('live.geojson', collection(live));

  const entries = [
    ...actueel.map((item) => ({ item, active: /** @type {const} */ (1) })),
    ...live.map((item) => ({ item, active: /** @type {const} */ (1) })),
    ...gepland.map((item) => ({ item, active: /** @type {const} */ (0) })),
  ];
  put('index/all.json', indexFileOf(entries));
  for (const code of INDEX_PROVINCE_CODES) {
    const own = entries.filter(({ item }) => (item.provCode && PROVINCE_CODES.includes(item.provCode) ? item.provCode : NO_PROVINCE) === code);
    put(`index/prov/${code}.json`, indexFileOf(own));
  }

  /** @type {Record<string, object>[]} */
  const shards = Array.from({ length: DETAIL_SHARDS }, () => ({}));
  for (const { item } of entries) shards[shardOf(item.props.id)][item.props.id] = item.detail;
  shards.forEach((shard, index) => put(shardName(index), sortKeys(shard)));

  // No movable bridges with published openings in Flanders: the file exists for the contract.
  put('bruggen.json', { generated: EMPTY_ENTITY_GENERATED, bridges: [] });

  const entities = entityFiles(entries.map((entry) => entry.item), roads, gemeenten);
  for (const rel of Object.keys(entities).sort()) put(rel, entities[rel]);
  removeStaleEntityFiles(outDir, new Set(Object.keys(entities)));

  put('meta.json', { generated, version: DATA_VERSION, ...meta });
  writeFileAtomic(join(outDir, 'manifest.json'), JSON.stringify(sortKeys(manifest)));
  return manifest;
}
