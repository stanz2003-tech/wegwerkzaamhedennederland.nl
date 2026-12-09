#!/usr/bin/env node
/**
 * Page generator for Wegwerk België.
 *
 *   node scripts/gen-pages.mjs --dist              after `vite build`: stamp all pages into web/dist
 *   node scripts/gen-pages.mjs --out <dir>         render from the source templates into <dir>
 *   node scripts/gen-pages.mjs --out <dir> --sample   ≈ 35 representative pages for inspection
 *   node scripts/gen-pages.mjs --lists <dir>       use the registries from <dir> (tests: fixtures/lists)
 *   node scripts/gen-pages.mjs                     dry run: copy the registries to public/lists and report
 *
 * The registries (wegen.json, plaatsen.json) come from belgie/pipeline/static/. Without them the
 * build stops with an error (lib/lists.mjs RegistryError): a site built from a test list would
 * call twenty roads "Flanders".
 *
 * With `DATA_BASE` set (the Deploy workflow does):
 *   - road and place pages get the morning's answer, count and first roadworks in their HTML
 *     (lib/snapshot.mjs), which the page script replaces with the live data;
 *   - every street closed for cars for two weeks or longer gets a page of its own, /straat/<slug>/
 *     (lib/street-pages.mjs); without DATA_BASE there are no street pages;
 *   - place and N-road pages without anything to show for 60 days get noindex and leave the
 *     sitemap (lib/activity.mjs, lib/index-state.mjs; the memory is /index-state.json on the site);
 *   - each sitemap URL's <lastmod> is the day its content last changed (lib/lastmod.mjs, same memory).
 *
 * Never throws on missing live data: it warns and keeps going.
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { buildActivity, loadLiveFiles } from './lib/activity.mjs';
import { INDEX_STATE_FILE, loadIndexState, serializeIndexState } from './lib/index-state.mjs';
import { decideLastmod, pageFingerprint } from './lib/lastmod.mjs';
import { RegistryError, copyLists, loadLists, roadCoursesWithSource } from './lib/lists.mjs';
import { createFingerprinter, createSnapshotter, loadEntityFiles, loadSnapshotModules } from './lib/snapshot.mjs';
import { loadPartials, loadTemplates } from './lib/render.mjs';
import { collectStreets } from './lib/street-pages.mjs';
import { ENTITY_MANIFEST_FILE, PAGE_TYPES, buildEntityManifest, buildModel, loadSite, outFileFor, renderPage, samplePages } from './lib/pages.mjs';
import { MAP_STATE_DISALLOW, buildAdsTxt, buildRobots, buildSitemaps } from './lib/sitemap.mjs';

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(webRoot);

function parseArgs(argv) {
  const opts = { dist: false, out: null, sample: false, lists: null, quiet: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dist') opts.dist = true;
    else if (a === '--sample') opts.sample = true;
    else if (a === '--quiet' || a === '-q') opts.quiet = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--out') opts.out = argv[++i];
    else if (a.startsWith('--out=')) opts.out = a.slice(6);
    else if (a === '--lists') opts.lists = argv[++i];
    else if (a.startsWith('--lists=')) opts.lists = a.slice(8);
    else console.warn(`[gen-pages] onbekende optie ${a} genegeerd`);
  }
  return opts;
}

function usage() {
  console.log(`Gebruik: node scripts/gen-pages.mjs [--dist] [--out <map>] [--sample] [--lists <map>] [--quiet]`);
}

function writeFile(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export function generate(opts) {
  const t0 = performance.now();
  const warnings = [];
  const warn = (msg) => {
    warnings.push(msg);
    if (!opts.quiet) console.warn(msg);
  };

  const outDir = opts.out ? resolve(opts.out) : opts.dist ? join(webRoot, 'dist') : null;
  const sourceTemplates = join(webRoot, 'templates');
  let shellDir = sourceTemplates;
  if (opts.dist) {
    const built = join(webRoot, 'dist', 'templates');
    if (existsSync(built)) shellDir = built;
    else warn(`[gen-pages] ${built} ontbreekt (is 'vite build' gedraaid?) – brontemplates gebruikt, zonder gebundelde assets`);
  }

  const model = buildModel({
    webRoot, repoRoot, listsDir: opts.lists, fallbackDir: opts.fallbackDir, warn,
    activity: opts.activity ?? null,
    indexState: opts.indexState ?? null,
    indexStateFailed: opts.indexStateFailed === true,
    snapshotFor: opts.snapshotFor ?? null,
    streets: opts.streets ?? [],
    ...(opts.now ? { now: opts.now } : {}),
  });
  const publicLists = join(webRoot, 'public', 'lists');

  if (!outDir) {
    const copied = copyLists({ repoRoot, webRoot, listsDir: opts.lists, fallbackDir: opts.fallbackDir, destDir: publicLists, warn });
    console.log(
      `[gen-pages] dry run: ${model.pages.length} routes (wegen ${model.counts.roads}, plaatsen ${model.counts.woonplaatsen}, gemeenten ${model.counts.gemeenten}); ` +
        `registers: ${Object.values(model.lists.sources).join(', ')}; ` +
        `gekopieerd naar public/lists: ${copied.length ? copied.join(', ') : 'niets'}`,
    );
    return { pages: 0, model, warnings };
  }

  const partials = loadPartials(sourceTemplates, { warn });
  let templates = {};
  let missing = [];
  try {
    ({ templates, missing } = loadTemplates(shellDir, partials, PAGE_TYPES));
  } catch (err) {
    warn(`[gen-pages] ${err.message}`);
    return { pages: 0, model, warnings, error: err };
  }
  for (const type of missing) warn(`[gen-pages] shell ${shellDir}/${type}.html ontbreekt – pagina's van type '${type}' overgeslagen`);

  const pages = opts.sample ? samplePages(model) : model.pages;
  const written = { road: 0, place: 0, province: 0, street: 0, list: 0, static: 0 };
  const placeKinds = { woonplaats: 0, gemeente: 0 };
  let failures = 0;
  const sitemapEntries = [{ path: '/', priority: 1.0, changefreq: 'hourly' }];
  const fingerprints = new Map();

  for (const page of pages) {
    if (!templates[page.type]) continue;
    try {
      const html = renderPage(page, model, templates);
      writeFile(join(outDir, outFileFor(page)), html);
      written[page.type]++;
      if (page.kind) placeKinds[page.kind]++;
      if (page.sitemap) {
        sitemapEntries.push({ path: page.path, priority: page.priority, changefreq: page.changefreq });
        fingerprints.set(page.path, pageFingerprint(page, model, opts.fingerprintFor ?? null));
      }
    } catch (err) {
      failures++;
      if (failures <= 10) warn(`[gen-pages] ${page.path}: ${err.message}`);
    }
  }
  if (failures > 10) warn(`[gen-pages] … en nog ${failures - 10} mislukte pagina's`);

  // sitemap, robots, entity manifest, ads.txt
  const today = model.buildIso.slice(0, 10);
  const { lastmod: lastmodOf, memory: lastmodMemory } = decideLastmod({ fingerprints, previous: opts.lastmodState ?? null, today });
  const datedEntries = sitemapEntries.map((e) => (lastmodOf.has(e.path) ? { ...e, lastmod: lastmodOf.get(e.path) } : e));
  const sitemaps = buildSitemaps(datedEntries, { siteUrl: model.site.url, lastmod: today });
  for (const f of sitemaps) writeFile(join(outDir, f.name), f.xml);
  // `/?id=…`, `?c=` and `?b=` only reopen the map in a certain state and canonicalise to `/`:
  // thousands of variants of the home page a crawler would spend its budget on. The pages link to
  // the map with the state after `#` (ui/map-link.ts `mapHashHref`); the rules are for shared links.
  const disallow = [...(existsSync(join(outDir, 'data')) ? ['/data/'] : []), ...MAP_STATE_DISALLOW];
  writeFile(join(outDir, 'robots.txt'), buildRobots({ siteUrl: model.site.url, disallow }));
  // Which entity pages exist, for the map's place mode and its links (web/src/data/entity-pages.ts).
  writeFile(join(outDir, ENTITY_MANIFEST_FILE), JSON.stringify(buildEntityManifest(model)));
  // The memory of the noindex decision and of <lastmod>, read back by the next build (lib/index-state.mjs).
  writeFile(join(outDir, INDEX_STATE_FILE), serializeIndexState(model.lastActive, model.buildIso, lastmodMemory));
  // Cloudflare Pages redirects: places whose page is the gemeente page (pages.mjs).
  writeFile(join(outDir, '_redirects'), buildRedirects(model.redirects));
  let adsTxt = false;
  if (model.site.ads?.enabled) {
    const txt = buildAdsTxt(model.site.ads.adsenseClient);
    if (txt) {
      writeFile(join(outDir, 'ads.txt'), txt);
      adsTxt = true;
    } else warn('[gen-pages] ads.enabled staat aan maar adsenseClient is geen geldig pub-id – ads.txt niet geschreven');
  }

  // registries → dist/lists (and public/lists for dev when building for real)
  const listOpts = { repoRoot, webRoot, listsDir: opts.lists, fallbackDir: opts.fallbackDir, warn };
  const copiedDist = copyLists({ ...listOpts, destDir: join(outDir, 'lists') });
  if (opts.dist) copyLists({ ...listOpts, destDir: publicLists });
  // The course of every road, one small file each, for the map's road mode (src/data/road-line.ts).
  const roadLines = opts.sample ? 0 : writeRoadLines(outDir, model, warn);

  if (opts.dist) {
    try {
      rmSync(join(webRoot, 'dist', 'templates'), { recursive: true, force: true });
    } catch (err) {
      warn(`[gen-pages] dist/templates kon niet worden verwijderd: ${err.message}`);
    }
  }

  const total = Object.values(written).reduce((a, b) => a + b, 0);
  const ms = Math.round(performance.now() - t0);
  console.log(`${total} pagina's gegenereerd (wegen ${written.road}, plaatsen ${placeKinds.woonplaats}, gemeenten ${placeKinds.gemeente}, provincies ${written.province}, straten ${written.street})`);
  console.log(activitySummary(model, opts.activity));
  if (!opts.quiet) {
    console.log(
      `[gen-pages] + lijsten ${written.list}, statisch ${written.static}; sitemap ${sitemaps.length > 1 ? `${sitemaps.length - 1} delen + index` : '1 bestand'} (${sitemapEntries.length} URL's); ` +
        `robots.txt, ${ENTITY_MANIFEST_FILE}${adsTxt ? ', ads.txt' : ''}; registers gekopieerd: ${copiedDist.length ? copiedDist.join(', ') : 'geen'}; ${roadLines} weglijnen; ` +
        `shells: ${shellDir === sourceTemplates ? 'bron' : 'dist'}; ${failures} fouten; ${ms} ms → ${outDir}`,
    );
  }
  return { pages: total, written, placeKinds, failures, ms, outDir, model, warnings, sitemaps: sitemaps.length };
}

/** Folder under the site root the map's road mode reads (src/data/road-line.ts). */
const ROAD_LINES_DIR = 'road-lines';

/** Writes `road-lines/<slug>.json` ({ road, source, lines }) for every road with a course. */
function writeRoadLines(outDir, model, warn) {
  const { courses, source } = roadCoursesWithSource({ dirs: model.lists.dirs, roads: model.lists.roads, warn });
  let n = 0;
  for (const r of model.lists.roads) {
    const lines = courses.get(r.slug);
    if (!lines?.length) continue;
    writeFile(join(outDir, ROAD_LINES_DIR, `${r.slug}.json`), JSON.stringify({ road: r.road, source, lines }));
    n++;
  }
  return n;
}

/**
 * `_redirects` for Cloudflare Pages: both spellings of each path, 301. Pages allows 2.000 static
 * redirects; a place named like its gemeente takes two lines.
 */
export function buildRedirects(redirects) {
  const lines = ['# Generated by web/scripts/gen-pages.mjs – do not edit.'];
  for (const { from, to } of redirects) {
    lines.push(`${from} ${to} 301`);
    lines.push(`${from.replace(/\/$/, '')} ${to} 301`);
  }
  return `${lines.join('\n')}\n`;
}

/** One line for the build log: how many pages left Google because they have nothing to show. */
function activitySummary(model, activity) {
  if (!activity) return "[gen-pages] geen live data (DATA_BASE niet gezet of niet bereikbaar): alle pagina's indexeerbaar";
  const thin = model.pages.filter((p) => p.thin);
  const of = (pred) => thin.filter(pred).length;
  return (
    `[gen-pages] live data ${activity.generated ?? '?'} (${activity.rows} meldingen): ${thin.length} pagina's al lang zonder meldingen krijgen noindex ` +
    `(wegen ${of((p) => p.type === 'road')}, plaatsen ${of((p) => p.kind === 'woonplaats')}, gemeenten ${of((p) => p.kind === 'gemeente')})`
  );
}

/**
 * Everything the build reads from outside the repository: the live data (activity + snapshots)
 * and the noindex memory of the previous deploy. Without DATA_BASE: nothing, as before.
 */
async function loadLive(opts) {
  const dataBase = process.env.DATA_BASE ?? '';
  if (!dataBase) return { activity: null };
  const now = new Date();
  // The memory is read even when the data is down, so that this build carries it over intact.
  const site = loadSite(webRoot);
  const [files, memory] = await Promise.all([
    loadLiveFiles({ dataBase, warn: console.warn }),
    loadIndexState({ siteUrl: site.url, warn: console.warn }),
  ]);
  const state = { indexState: memory.state, indexStateFailed: memory.status === 'failed', lastmodState: memory.lastmod, now };
  const activity = files ? buildActivity(files, { warn: console.warn }) : null;
  // Data the build does not believe gives no snapshot either: "Niets gemeld" from a broken index
  // would be the very false fact the snapshot exists to avoid. Nor a fingerprint: <lastmod> stays.
  if (!activity) return { activity: null, ...state };
  let snapshotFor = null;
  let fingerprintFor = null;
  let streets = [];
  try {
    const t0 = performance.now();
    const mods = await loadSnapshotModules();
    const lists = loadLists({ repoRoot, webRoot, listsDir: opts.lists, fallbackDir: opts.fallbackDir, warn: () => {} });
    const entityFiles = await loadEntityFiles({
      dataBase,
      roads: lists.roads.map((r) => r.slug),
      gemeenten: lists.gemeenten.map((g) => g.slug),
      isEntityFile: mods.load.isEntityFile,
      warn: console.warn,
    });
    snapshotFor = createSnapshotter({ mods, live: files, files: entityFiles, now: now.getTime() });
    fingerprintFor = createFingerprinter({ mods, live: files, files: entityFiles, now: now.getTime() });
    // Streets closed for two weeks or longer get a page of their own (lib/street-pages.mjs).
    streets = collectStreets({ mods, files: entityFiles, lists, now: now.getTime() });
    console.log(`[gen-pages] momentopname: ${lists.roads.length + lists.gemeenten.length} entiteitsbestanden in ${Math.round(performance.now() - t0)} ms (${entityFiles.failed} niet geladen)`);
  } catch (err) {
    // Without registries there is nothing to build: the main block says so once, clearly.
    if (err instanceof RegistryError) throw err;
    console.warn(`[gen-pages] momentopname niet gemaakt (${err?.message ?? err}) – pagina's zonder meldingen in de HTML`);
  }
  return { activity, snapshotFor, fingerprintFor, streets, ...state };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
  } else {
    try {
      const writes = Boolean(opts.out || opts.dist) && !opts.sample;
      const live = writes ? await loadLive(opts) : {};
      const result = generate({ ...opts, ...live });
      if (result.error) process.exitCode = 1;
    } catch (err) {
      if (err instanceof RegistryError) console.error(`${err.message}\n[gen-pages] gestopt: zonder registers worden er geen pagina's gebouwd.`);
      else console.error(`[gen-pages] onverwachte fout: ${err.stack ?? err.message}`);
      process.exitCode = 1;
    }
  }
}
