/**
 * Writers for every file of the data contract (docs/spec.md §5, web/src/data/types.ts): the three
 * GeoJSON collections, `index/all.json` and one index per region, the detail shards, one entity
 * file per road and area of the registries, the minor works per area, `meta.json` and, last,
 * `manifest.json`. Keys in a fixed order, no pretty printing: the uploader compares bytes.
 *
 * Adapted from the Dutch `pipeline/src/output.js`. Differences: regions instead of provinces,
 * no bridges, entity files for areas (the contract keeps the name `gemeenten/`), `minor/`.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { slugify } from './slug.js';

/** @typedef {import('./item.js').Item} Item */
/** @typedef {{ road: string, slug: string }} RoadEntry */
/** @typedef {{ name: string, slug: string }} AreaEntry */
/** @typedef {{ kind: 'road' | 'gemeente', key: string, slug: string, items: Item[] }} EntityGroup */

/**
 * Eight, not the Dutch 32: nearly every shard changes on every run, and R2 writes are budgeted
 * (spec §6). Measured on 9 December 2026: 32 shards were 45 KB gzipped each, so one of eight is
 * about 180 KB, still less than a Dutch shard (250 KB). The site reads the same number
 * (web/src/data/types.ts DETAIL_SHARDS).
 */
export const DETAIL_SHARDS = 8;
/** ONS region codes (North East … South West); "_" holds items outside every area. */
export const REGION_CODES = ['E12000001', 'E12000002', 'E12000003', 'E12000004', 'E12000005', 'E12000006', 'E12000007', 'E12000008', 'E12000009', '_'];
/** Contract version, the same as the Dutch site: the English changes only add fields. */
export const DATA_VERSION = '4';
/**
 * `generated` of an entity file without items: a fixed moment, so the file is byte-identical in
 * every run and the uploader sends it once.
 */
export const EMPTY_GENERATED = '1970-01-01T00:00Z';

/** @param {string} id */
export function shardOf(id) {
  const hex = createHash('sha1').update(id).digest('hex');
  return Number.parseInt(hex.slice(0, 8), 16) % DETAIL_SHARDS;
}

/** @param {number} shard */
function shardName(shard) {
  return `detail/${String(shard).padStart(2, '0')}.json`;
}

/** @param {string | Buffer} data */
function sha1Hex(data) {
  return createHash('sha1').update(data).digest('hex');
}

/** @param {Item} item */
function featureOf(item) {
  return { type: 'Feature', id: item.props.id, geometry: item.geometry, properties: item.props };
}

/**
 * The 22 positions of `IndexRow`.
 * @param {Item} item @param {0 | 1} active
 * @returns {unknown[]}
 */
export function indexRowOf(item, active) {
  const p = item.props;
  return [
    p.id,
    p.cat,
    p.sub ?? null,
    p.sev,
    p.title,
    p.road ?? null,
    p.roadType ?? null,
    p.gemeente ?? null,
    p.woonplaats ?? null,
    p.prov ?? null,
    p.start,
    p.end ?? null,
    item.mid[0],
    item.mid[1],
    p.closed ? 1 : 0,
    p.hind ?? null,
    active,
    p.imp ?? 'onbekend',
    p.veh ?? null,
    p.per ? 1 : 0,
    p.spd ?? null,
    p.lc ?? null,
  ];
}

/**
 * @param {object} input
 * @param {string} input.outDir
 * @param {string} input.generated   run time, ISO
 * @param {Item[]} input.actueel     planned works in force now
 * @param {Item[]} input.gepland     planned works that start within the horizon
 * @param {Item[]} input.live        incidents
 * @param {RoadEntry[]} input.roads  static/roads.json
 * @param {AreaEntry[]} input.areas  static/areas.json
 * @param {Map<string, unknown[][]>=} input.minor  rows of minor works per area slug; absent: not this run
 * @param {object} input.meta        Meta without `generated` and `version`
 * @returns {Record<string, string>} manifest
 */
export function writeOutputs({ outDir, generated, actueel, gepland, live, roads, areas, minor, meta }) {
  /** @type {Record<string, string>} */
  const manifest = {};
  const put = (/** @type {string} */ rel, /** @type {unknown} */ value) => {
    const json = JSON.stringify(value);
    writeFileAtomic(join(outDir, rel), json);
    manifest[rel] = sha1Hex(json);
  };

  put('werk-actueel.geojson', collection(actueel));
  put('werk-gepland.geojson', collection(gepland));
  put('live.geojson', collection(live));

  const rows = [...actueel.map((item) => ({ item, active: /** @type {const} */ (1) })), ...live.map((item) => ({ item, active: /** @type {const} */ (1) })), ...gepland.map((item) => ({ item, active: /** @type {const} */ (0) }))];
  put('index/all.json', { generated, rows: rows.map(({ item, active }) => indexRowOf(item, active)) });
  for (const code of REGION_CODES) {
    const inRegion = rows.filter(({ item }) => (REGION_CODES.includes(item.provCode ?? '') ? item.provCode : '_') === code);
    put(`index/prov/${code}.json`, { generated, rows: inRegion.map(({ item, active }) => indexRowOf(item, active)) });
  }

  /** @type {Record<string, unknown>[]} */
  const shards = Array.from({ length: DETAIL_SHARDS }, () => ({}));
  for (const item of [...actueel, ...live, ...gepland]) shards[shardOf(item.props.id)][item.props.id] = item.detail;
  shards.forEach((shard, i) => put(shardName(i), sortKeys(shard)));

  // One file per road and area of the registries, also without items: the uploader never deletes,
  // so only an empty file takes the last items of a road that fell quiet off the site.
  const written = new Set();
  for (const group of groupEntities([...actueel, ...live, ...gepland], roads, areas)) {
    const rel = entityPath(group);
    written.add(rel);
    const latest = latestUpdate(group.items);
    put(rel, { generated: latest ?? EMPTY_GENERATED, kind: group.kind, key: group.key, slug: group.slug, items: group.items.map((item) => ({ f: featureOf(item), d: item.detail })) });
  }
  removeStale(outDir, ['roads', 'gemeenten'], written);

  if (minor) {
    const minorWritten = new Set();
    for (const area of areas) {
      const rel = `minor/${area.slug}.json`;
      if (minorWritten.has(rel)) continue;
      minorWritten.add(rel);
      put(rel, { area: area.slug, rows: minor.get(area.slug) ?? [] });
    }
    removeStale(outDir, ['minor'], minorWritten);
  }

  put('meta.json', { generated, version: DATA_VERSION, ...meta });
  writeFileAtomic(join(outDir, 'manifest.json'), JSON.stringify(sortKeys(manifest)));
  return manifest;
}

/**
 * Every road and area of the registries with its items (possibly none), roads first.
 * @param {Item[]} items @param {RoadEntry[]} roads @param {AreaEntry[]} areas
 * @returns {EntityGroup[]}
 */
function groupEntities(items, roads, areas) {
  /** @type {Map<string, Item[]>} */
  const byRoad = new Map();
  /** @type {Map<string, Item[]>} */
  const byArea = new Map();
  for (const item of items) {
    if (typeof item.props.road === 'string') push(byRoad, slugify(item.props.road), item);
    if (typeof item.props.gemeente === 'string') push(byArea, item.props.gemeente, item);
  }
  /** @type {Map<string, EntityGroup>} */
  const groups = new Map();
  for (const road of roads) {
    const group = { kind: /** @type {const} */ ('road'), key: road.road, slug: road.slug, items: sortItems(byRoad.get(slugify(road.road)) ?? []) };
    if (!groups.has(entityPath(group))) groups.set(entityPath(group), group);
  }
  for (const area of areas) {
    const group = { kind: /** @type {const} */ ('gemeente'), key: area.name, slug: area.slug, items: sortItems(byArea.get(area.name) ?? []) };
    if (!groups.has(entityPath(group))) groups.set(entityPath(group), group);
  }
  return [...groups.values()];
}

/** Active first, then by start, then by id. @param {Item[]} items */
function sortItems(items) {
  return [...items].sort((a, b) => {
    if (a.state !== b.state) return a.state === 'active' ? -1 : 1;
    const startA = String(a.props.start);
    const startB = String(b.props.start);
    if (startA !== startB) return startA < startB ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  });
}

/** @param {{ kind: 'road' | 'gemeente', slug: string }} group */
function entityPath(group) {
  return group.kind === 'road' ? `roads/${group.slug}.json` : `gemeenten/${group.slug}.json`;
}

/**
 * The latest `upd` of the items: an entity file without a run time in it changes only when one
 * of its items does, so quiet roads and areas cost no uploads.
 * @param {Item[]} items
 */
function latestUpdate(items) {
  /** @type {string | undefined} */
  let latest;
  for (const item of items) {
    const upd = item.detail.upd;
    if (typeof upd === 'string' && (latest === undefined || upd > latest)) latest = upd;
  }
  return latest;
}

/** @param {Item[]} items */
function collection(items) {
  return { type: 'FeatureCollection', features: items.map(featureOf) };
}

/**
 * Delete the `.json` files in these folders that were not written this run.
 * @param {string} outDir @param {string[]} folders @param {Set<string>} keep
 */
function removeStale(outDir, folders, keep) {
  for (const folder of folders) {
    const abs = join(outDir, folder);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      if (name.endsWith('.json') && !keep.has(`${folder}/${name}`)) rmSync(join(abs, name), { force: true });
    }
  }
}

/**
 * @template T
 * @param {Record<string, T>} obj
 */
function sortKeys(obj) {
  /** @type {Record<string, T>} */
  const out = {};
  for (const key of Object.keys(obj).sort()) out[key] = obj[key];
  return out;
}

/**
 * @template T
 * @param {Map<string, T[]>} map @param {string} key @param {T} value
 */
function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * Write through a temporary file and a rename, so a reader never sees half a file.
 * @param {string} path @param {string} data
 */
export function writeFileAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
