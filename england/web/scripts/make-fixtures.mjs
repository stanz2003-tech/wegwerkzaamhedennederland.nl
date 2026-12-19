#!/usr/bin/env node
/**
 * Deterministic fixture generator for the frontend data contract (web/src/data/types.ts).
 *
 * Writes a complete, contract-valid England data set to web/fixtures/data/ so `npm run dev`,
 * `npm run build` and the test suite never need the real feeds (Street Manager, National
 * Highways, TfL). Everything is derived from one fixed base timestamp — no randomness, no
 * network, no reading of the system clock — so re-running the script produces byte-identical
 * files. The shapes follow england/pipeline/src/output.js.
 *
 * Usage:
 *   node scripts/make-fixtures.mjs [--now <ISO>] [--out <dir>]
 *
 *   --now   base timestamp; every item time is derived from it.
 *           Default 2026-09-09T12:00:00Z = Wednesday 13:00 Europe/London (BST), chosen so
 *           "today" and "tonight" still lie ahead and the weekend window is three days away.
 *   --out   output directory (default web/fixtures/data).
 *
 * Produced files (contract v4, England; paths from DATA_FILES in web/src/data/types.ts):
 * meta.json, werk-actueel.geojson, werk-gepland.geojson, live.geojson, index/all.json,
 * index/prov/<E120000xx>.json (nine regions plus `_`), detail/<00..07>.json (all eight shards),
 * roads/<slug>.json for every registry road with items, gemeenten/<slug>.json and
 * minor/<slug>.json for every area with items, and manifest.json (sha1 per file, written last).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AREAS, DAY, DETAIL_SHARDS, MIN, REGIONS, REGION_CODES, REGISTRY_ROADS, compact, iso, midpointOf, round5, sha1, shardOf, slugify,
} from '../fixtures/source/helpers.mjs';
import { activeItems, liveItems, minorRows, plannedItems } from '../fixtures/source/items.mjs';
import { importSrc } from './lib/ts-loader.mjs';

/** File layout of the data contract: the paths the frontend reads (web/src/data/types.ts). */
const { DATA_FILES } = await importSrc('data/types.ts');

const DEFAULT_NOW = '2026-09-09T12:00:00Z';
const DATA_VERSION = '4';
/** Same boundary as england/pipeline/src/street-manager.js PLANNED_DAYS. */
const HORIZON_DAYS = 30;

/** Key order of a detail entry, as the pipeline writes them. */
const DETAIL_KEYS = [
  'desc', 'detour', 'gevolg', 'street', 'periods', 'dir', 'src', 'status', 'works', 'dateOnly', 'overrun', 'due',
  'wc', 'ha', 'fw', 'loc', 'ttro', 'ts', 'ref', 'usrn', 'upd',
];

/* -------------------------------- assembling -------------------------------- */

function propertiesOf(spec) {
  const area = spec.area ? AREAS[spec.area] : undefined;
  return compact({
    id: spec.id,
    cat: spec.cat,
    sub: spec.sub,
    sev: spec.sev,
    title: spec.title,
    road: spec.road,
    roadType: spec.roadType,
    gemeente: area?.name,
    woonplaats: spec.place,
    prov: area ? REGIONS[area.region] : undefined,
    start: iso(spec.start),
    end: spec.end === undefined ? undefined : iso(spec.end),
    closed: spec.closed ? true : undefined,
    prob: spec.prob,
    src: spec.src,
    imp: spec.imp,
    veh: spec.veh,
    per: spec.d.periods ? true : undefined,
  });
}

function detailOf(spec) {
  const values = {
    ...spec.d,
    src: spec.src,
    periods: spec.d.periods?.map(([start, end]) => [iso(start), iso(end)]),
    due: spec.d.due === undefined ? undefined : iso(spec.d.due),
    upd: iso(spec.upd),
  };
  const out = { id: spec.id };
  for (const key of DETAIL_KEYS) if (values[key] !== undefined && values[key] !== null) out[key] = values[key];
  return out;
}

function featureOf(spec) {
  return { type: 'Feature', id: spec.id, geometry: spec.g, properties: propertiesOf(spec) };
}

function rowOf(spec, active) {
  const p = propertiesOf(spec);
  const [lon, lat] = midpointOf(spec.g);
  return [
    p.id, p.cat, p.sub ?? null, p.sev, p.title, p.road ?? null, p.roadType ?? null, p.gemeente ?? null,
    p.woonplaats ?? null, p.prov ?? null, p.start, p.end ?? null, round5(lon), round5(lat),
    p.closed ? 1 : 0, null, active,
    p.imp, p.veh ?? null, p.per ? 1 : 0, null, null,
  ];
}

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * EntityFiles: every item of one registry road (`roads/<slug>.json`) or area
 * (`gemeenten/<slug>.json`) with geometry and full detail, active first, then by start, then by
 * id. `generated` is the latest `upd` of the items (england/pipeline/src/output.js latestUpdate).
 */
function entityFiles(entries) {
  const groups = new Map();
  const add = (kind, key, slug, entry) => {
    const path = kind === 'road' ? DATA_FILES.road(slug) : DATA_FILES.gemeente(slug);
    if (!groups.has(path)) groups.set(path, { kind, key, slug, entries: [] });
    groups.get(path).entries.push(entry);
  };
  for (const entry of entries) {
    if (entry.spec.road && REGISTRY_ROADS.has(slugify(entry.spec.road))) add('road', entry.spec.road, slugify(entry.spec.road), entry);
    if (entry.spec.area) add('gemeente', AREAS[entry.spec.area].name, AREAS[entry.spec.area].slug, entry);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, g]) => {
      const sorted = [...g.entries].sort((a, b) => b.active - a.active || a.spec.start - b.spec.start || byId(a.spec, b.spec));
      const generated = sorted.map(({ spec }) => iso(spec.upd)).sort().at(-1);
      const items = sorted.map(({ spec }) => ({ f: featureOf(spec), d: detailOf(spec) }));
      return [path, { generated, kind: g.kind, key: g.key, slug: g.slug, items }];
    });
}

/** MinorFiles: one per area that has items; rows only where the fixture defines them. */
function minorFiles(entries, nowMs) {
  const rows = minorRows(nowMs);
  const slugs = new Set(entries.filter((e) => e.spec.area).map((e) => AREAS[e.spec.area].slug));
  for (const key of Object.keys(rows)) slugs.add(AREAS[key].slug);
  const areaKey = (slug) => Object.keys(AREAS).find((k) => AREAS[k].slug === slug);
  return [...slugs].sort().map((slug) => {
    const list = rows[areaKey(slug)] ?? [];
    const out = list.map(([street, place, type, promoter, start, end, active]) => [street, place, type, promoter, iso(start), end === null ? null : iso(end), active]);
    return [DATA_FILES.minor(slug), { area: slug, rows: out }];
  });
}

function collection(specs) {
  return { type: 'FeatureCollection', features: [...specs].sort(byId).map(featureOf) };
}

function countsOf(specs) {
  const counts = { werk: 0, afsluiting: 0, file: 0, incident: 0, brug: 0, evenement: 0, overig: 0 };
  for (const s of specs) counts[s.cat] += 1;
  return counts;
}

function metaOf(nowMs, active, planned, live) {
  const smCount = [...active, ...planned].filter((s) => s.id.startsWith('SM-')).length;
  return {
    generated: iso(nowMs),
    version: DATA_VERSION,
    sources: {
      streetManager: { url: 'Street Manager (DfT) via receiver', ok: true, situations: 77320, items: smCount, messages: 412 },
      nationalHighways: {
        url: 'https://services-eu1.arcgis.com/mZXeBXkkZpekxjXT/arcgis/rest/services/PublicScheduledRoadClosures/FeatureServer/0/query',
        ok: true, reused: false, fetched: iso(nowMs), situations: 2223, days: 14,
      },
      tfl: { url: 'https://api.tfl.gov.uk/Road/all/Disruption', ok: true, reused: false, fetched: iso(nowMs), situations: 92 },
    },
    counts: countsOf([...active, ...live]),
    upcoming: countsOf(planned),
    horizon: { days: HORIZON_DAYS, until: iso(nowMs + HORIZON_DAYS * DAY) },
    dropped: 2,
    unknownTypes: {},
    // The road and area files were sent 25 minutes ago, the minor works three hours ago.
    entities: { at: iso(nowMs - 25 * MIN), due: false },
    minor: { at: iso(nowMs - 180 * MIN), due: false },
    runMs: 8421,
    peakRssMb: 312,
  };
}

/* ---------------------------------- writing --------------------------------- */

function parseArgs(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  let now = DEFAULT_NOW;
  let out = resolve(here, '..', 'fixtures', 'data');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--now' && argv[i + 1]) now = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) out = resolve(argv[++i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  const nowMs = Date.parse(now);
  if (Number.isNaN(nowMs)) throw new Error(`--now is not a valid ISO time: ${now}`);
  if (nowMs % MIN !== 0) throw new Error('--now must be on a whole minute');
  return { nowMs, out };
}

/** Every fixture file as `[relative path, JSON value]`, without manifest.json. */
export function buildFixtures(nowMs) {
  const active = activeItems(nowMs);
  const planned = plannedItems(nowMs);
  const live = liveItems(nowMs);

  /** @type {Array<[string, unknown]>} */
  const files = [];
  files.push([DATA_FILES.werkActueel, collection(active)]);
  files.push([DATA_FILES.werkGepland, collection(planned)]);
  files.push([DATA_FILES.live, collection(live)]);

  const entries = [
    ...[...active].sort(byId).map((spec) => ({ spec, active: 1 })),
    ...[...live].sort(byId).map((spec) => ({ spec, active: 1 })),
    ...[...planned].sort(byId).map((spec) => ({ spec, active: 0 })),
  ];
  const generated = iso(nowMs);
  files.push([DATA_FILES.indexAll, { generated, rows: entries.map(({ spec, active: a }) => rowOf(spec, a)) }]);
  for (const code of REGION_CODES) {
    const inRegion = entries.filter(({ spec }) => (spec.area ? AREAS[spec.area].region : '_') === code);
    files.push([DATA_FILES.indexProv(code), { generated, rows: inRegion.map(({ spec, active: a }) => rowOf(spec, a)) }]);
  }

  const shards = Array.from({ length: DETAIL_SHARDS }, () => ({}));
  for (const { spec } of entries) shards[shardOf(spec.id)][spec.id] = detailOf(spec);
  shards.forEach((shard, i) => {
    const sorted = Object.fromEntries(Object.entries(shard).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    files.push([DATA_FILES.detail(i), sorted]);
  });

  files.push(...entityFiles(entries));
  files.push(...minorFiles(entries, nowMs));
  files.push([DATA_FILES.meta, metaOf(nowMs, active, planned, live)]);
  return files;
}

function main() {
  const { nowMs, out } = parseArgs(process.argv.slice(2));
  rmSync(out, { recursive: true, force: true });
  const files = buildFixtures(nowMs);
  const manifest = {};
  for (const [rel, obj] of files) {
    const json = JSON.stringify(obj);
    const target = join(out, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, json);
    manifest[rel] = sha1(json);
  }
  const manifestJson = JSON.stringify(Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : 1))));
  writeFileSync(join(out, DATA_FILES.manifest), manifestJson);
  const total = files.reduce((n, [, obj]) => n + JSON.stringify(obj).length, 0) + manifestJson.length;
  console.log(`[make-fixtures] ${files.length + 1} files, ${(total / 1024).toFixed(1)} KB, now = ${iso(nowMs)}`);
  console.log(`[make-fixtures] written to ${out}`);
}

const invokedDirectly = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    main();
  } catch (err) {
    console.error(`[make-fixtures] failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
