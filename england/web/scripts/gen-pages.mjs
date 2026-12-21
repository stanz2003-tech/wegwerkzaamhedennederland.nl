#!/usr/bin/env node
/**
 * Page generator for Roadworks England. See docs/web-port.md.
 *
 *   node scripts/gen-pages.mjs --dist              after `vite build`: stamp all pages into web/dist
 *   node scripts/gen-pages.mjs --out <dir>         render from the source templates into <dir>
 *   node scripts/gen-pages.mjs --out <dir> --sample   ≈ 30 representative pages for inspection
 *   node scripts/gen-pages.mjs --static <dir>      use the registries (roads/areas/places.json) from <dir>
 *   node scripts/gen-pages.mjs --now <iso>         build as if it were that moment (replaying old data)
 *   node scripts/gen-pages.mjs                     dry run: count the routes and report
 *
 * The registries come from england/pipeline/static. With `DATA_BASE` set (the Deploy workflow
 * does; a local folder works too):
 *   - road, area, place, region and list pages get the data's answer, count and first notices in
 *     their HTML (lib/snapshot.mjs), which the page script replaces with the live data;
 *   - every street closed to traffic for two weeks or longer gets a page of its own,
 *     /street/<place>/<street>/ (lib/street-pages.mjs); without DATA_BASE there are none;
 *   - area, place and road pages without anything to show for 60 days get noindex and leave the
 *     sitemap (lib/activity.mjs, lib/index-state.mjs; the memory is /index-state.json on the site);
 *   - each sitemap URL's <lastmod> is the day its content last changed (lib/lastmod.mjs, same memory).
 *
 * Never throws on missing data: it warns and keeps going. A page that fails to render (an unknown
 * {{variable}} in content, say) fails the build.
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { MIN_INDEX_ROWS, buildActivity, loadLiveFiles } from './lib/activity.mjs';
import { INDEX_STATE_FILE, loadIndexState, serializeIndexState } from './lib/index-state.mjs';
import { decideLastmod, pageFingerprint } from './lib/lastmod.mjs';
import { loadRegistries } from './lib/lists.mjs';
import { acceptDataFile, createFingerprinter, createSnapshotter, loadDataFiles, loadSnapshotModules } from './lib/snapshot.mjs';
import { loadPartials, loadTemplates } from './lib/render.mjs';
import { collectStreets } from './lib/street-pages.mjs';
import { ENTITY_MANIFEST_FILE, PAGE_TYPES, buildEntityManifest, buildModel, loadSite, outFileFor, renderPage, samplePages } from './lib/pages.mjs';
import { MAP_STATE_DISALLOW, buildAdsTxt, buildRobots, buildSitemaps } from './lib/sitemap.mjs';

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const DEFAULT_STATIC_DIR = join(dirname(webRoot), 'pipeline', 'static');
const MAX_REPORTED_FAILURES = 10;

const FLAGS = { '--dist': 'dist', '--sample': 'sample', '--quiet': 'quiet', '-q': 'quiet', '--help': 'help', '-h': 'help' };
const VALUES = { '--out': 'out', '--static': 'staticDir', '--now': 'now' };

function parseArgs(argv) {
  const opts = { dist: false, out: null, sample: false, staticDir: null, now: null, quiet: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].split(/=(.*)/s);
    if (FLAGS[name]) opts[FLAGS[name]] = true;
    else if (VALUES[name]) opts[VALUES[name]] = inline ?? argv[++i];
    else console.warn(`[gen-pages] unknown option ${argv[i]} ignored`);
  }
  if (opts.now) opts.now = new Date(opts.now);
  if (opts.now && !Number.isFinite(opts.now.getTime())) {
    console.warn('[gen-pages] --now is not a valid date: the build uses the current time');
    opts.now = null;
  }
  return opts;
}

function usage() {
  console.log('Usage: node scripts/gen-pages.mjs [--dist] [--out <dir>] [--sample] [--static <dir>] [--now <iso>] [--quiet]');
}

function writeFile(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function makeWarn(opts, warnings) {
  return (msg) => {
    warnings.push(msg);
    if (!opts.quiet) console.warn(msg);
  };
}

/** The template shells: the built ones in dist/templates after `vite build`, else the sources. */
function shellDirFor(opts, warn) {
  const sourceTemplates = join(webRoot, 'templates');
  if (!opts.dist) return sourceTemplates;
  const built = join(webRoot, 'dist', 'templates');
  if (existsSync(built)) return built;
  warn(`[gen-pages] ${built} is missing (did 'vite build' run?): using the source templates, without bundled assets`);
  return sourceTemplates;
}

/** Renders and writes every page; the sitemap entries and fingerprints come back. */
function writePages({ pages, model, templates, outDir, fingerprintFor, warn }) {
  const written = Object.fromEntries(PAGE_TYPES.map((t) => [t, 0]));
  const placeKinds = { woonplaats: 0, gemeente: 0 };
  const sitemapEntries = [{ path: '/', priority: 1.0, changefreq: 'hourly' }];
  const fingerprints = new Map();
  const failures = [];
  for (const page of pages) {
    if (!templates[page.type]) continue;
    try {
      writeFile(join(outDir, outFileFor(page)), renderPage(page, model, templates));
    } catch (err) {
      failures.push(`${page.path}: ${err.message}`);
      continue;
    }
    written[page.type]++;
    if (page.kind) placeKinds[page.kind]++;
    if (page.sitemap) {
      sitemapEntries.push({ path: page.path, priority: page.priority, changefreq: page.changefreq });
      fingerprints.set(page.path, pageFingerprint(page, model, fingerprintFor));
    }
  }
  for (const f of failures.slice(0, MAX_REPORTED_FAILURES)) warn(`[gen-pages] ${f}`);
  if (failures.length > MAX_REPORTED_FAILURES) warn(`[gen-pages] … and ${failures.length - MAX_REPORTED_FAILURES} more pages failed`);
  return { written, placeKinds, sitemapEntries, fingerprints, failures: failures.length };
}

/** Sitemap, robots.txt, the entity manifest, the index memory, _redirects and ads.txt. */
function writeSiteFiles({ model, outDir, sitemapEntries, fingerprints, lastmodState, warn }) {
  const today = model.buildIso.slice(0, 10);
  const { lastmod: lastmodOf, memory: lastmodMemory } = decideLastmod({ fingerprints, previous: lastmodState ?? null, today });
  const datedEntries = sitemapEntries.map((e) => (lastmodOf.has(e.path) ? { ...e, lastmod: lastmodOf.get(e.path) } : e));
  const sitemaps = buildSitemaps(datedEntries, { siteUrl: model.site.url, lastmod: today });
  for (const f of sitemaps) writeFile(join(outDir, f.name), f.xml);
  // The map's own state in a query string (`?id=`, `?c=`, `?b=`) is a variant of the homepage, not
  // a page; the site links to the map with the state after `#`. See the Dutch site's 2026-11 notes.
  const disallow = [...(existsSync(join(outDir, 'data')) ? ['/data/'] : []), ...MAP_STATE_DISALLOW];
  writeFile(join(outDir, 'robots.txt'), buildRobots({ siteUrl: model.site.url, disallow }));
  // Which entity pages exist, for the map's place mode and its links (src/data/entity-pages.ts).
  writeFile(join(outDir, ENTITY_MANIFEST_FILE), JSON.stringify(buildEntityManifest(model)));
  // The memory of the noindex decision and of <lastmod>, read back by the next build (lib/index-state.mjs).
  writeFile(join(outDir, INDEX_STATE_FILE), serializeIndexState(model.lastActive, model.buildIso, lastmodMemory));
  // Cloudflare Pages redirects: places whose page is their area's page (pages.mjs).
  writeFile(join(outDir, '_redirects'), buildRedirects(model.redirects));
  let adsTxt = false;
  if (model.site.ads?.enabled) {
    const txt = buildAdsTxt(model.site.ads.adsenseClient);
    if (txt) {
      writeFile(join(outDir, 'ads.txt'), txt);
      adsTxt = true;
    } else warn('[gen-pages] ads.enabled is on but adsenseClient is not a valid pub id: ads.txt not written');
  }
  return { sitemaps: sitemaps.length, adsTxt };
}

export function generate(opts) {
  const t0 = performance.now();
  const warnings = [];
  const warn = makeWarn(opts, warnings);
  const outDir = opts.out ? resolve(opts.out) : opts.dist ? join(webRoot, 'dist') : null;
  const model = buildModel({
    webRoot,
    staticDir: opts.staticDir ?? DEFAULT_STATIC_DIR,
    registries: opts.registries ?? null,
    activity: opts.activity ?? null,
    indexState: opts.indexState ?? null,
    indexStateFailed: opts.indexStateFailed === true,
    snapshotFor: opts.snapshotFor ?? null,
    streets: opts.streets ?? [],
    indexRows: opts.indexRows ?? null,
    warn,
    ...(opts.now ? { now: opts.now } : {}),
  });

  if (!outDir) {
    const c = model.counts;
    console.log(`[gen-pages] dry run: ${model.pages.length} routes (roads ${c.roads}, areas ${c.areas}, places ${c.places}, regions ${c.regions}, streets ${c.streets}, redirects ${c.redirects}); registries: ${model.registries.sample ? 'sample' : 'pipeline/static'}`);
    return { pages: 0, model, warnings };
  }

  const shellDir = shellDirFor(opts, warn);
  let templates;
  try {
    const loaded = loadTemplates(shellDir, loadPartials(join(webRoot, 'templates'), { warn }), PAGE_TYPES);
    templates = loaded.templates;
    for (const type of loaded.missing) warn(`[gen-pages] shell ${shellDir}/${type}.html is missing: pages of type '${type}' skipped`);
  } catch (err) {
    warn(`[gen-pages] ${err.message}`);
    return { pages: 0, model, warnings, error: err };
  }

  const pages = opts.sample ? samplePages(model) : model.pages;
  const result = writePages({ pages, model, templates, outDir, fingerprintFor: opts.fingerprintFor ?? null, warn });
  const site = writeSiteFiles({ model, outDir, sitemapEntries: result.sitemapEntries, fingerprints: result.fingerprints, lastmodState: opts.lastmodState, warn });
  if (opts.dist) rmSync(join(webRoot, 'dist', 'templates'), { recursive: true, force: true });

  const { written, placeKinds } = result;
  const total = Object.values(written).reduce((a, b) => a + b, 0);
  const ms = Math.round(performance.now() - t0);
  console.log(`${total} pages generated (roads ${written.road}, areas ${placeKinds.gemeente}, places ${placeKinds.woonplaats}, regions ${written.region}, streets ${written.street})`);
  console.log(activitySummary(model, opts.activity));
  if (!opts.quiet) {
    console.log(
      `[gen-pages] + lists ${written.list}, text pages ${written.static}; sitemap ${site.sitemaps > 1 ? `${site.sitemaps - 1} parts + index` : '1 file'} (${result.sitemapEntries.length} URLs); ` +
        `robots.txt, ${ENTITY_MANIFEST_FILE}, _redirects (${model.redirects.length})${site.adsTxt ? ', ads.txt' : ''}; ` +
        `shells: ${shellDir.endsWith(join('dist', 'templates')) ? 'dist' : 'source'}; ${result.failures} failures; ${ms} ms → ${outDir}`,
    );
  }
  const error = result.failures > 0 ? new Error(`${result.failures} pages failed to render`) : undefined;
  return { pages: total, written, placeKinds, failures: result.failures, ms, outDir, model, warnings, sitemaps: site.sitemaps, error };
}

/**
 * `_redirects` for Cloudflare Pages: both spellings of each path, 301. Pages allows 2,000 static
 * redirects; there are about 130 lines.
 */
export function buildRedirects(redirects) {
  const lines = ['# Generated by england/web/scripts/gen-pages.mjs: do not edit.'];
  for (const { from, to } of redirects) {
    lines.push(`${from} ${to} 301`);
    lines.push(`${from.replace(/\/$/, '')} ${to} 301`);
  }
  return `${lines.join('\n')}\n`;
}

/** One line for the build log: how many pages left Google because they have nothing to show. */
function activitySummary(model, activity) {
  if (!activity) return '[gen-pages] no usable activity (DATA_BASE not set, unreachable, or Street Manager failed): every page stays indexable';
  const thin = model.pages.filter((p) => p.thin);
  const of = (pred) => thin.filter(pred).length;
  return (
    `[gen-pages] live data ${activity.generated ?? '?'} (${activity.rows} notices): ${thin.length} pages long without notices get noindex (60 days, 14 for a town page) ` +
    `(roads ${of((p) => p.type === 'road')}, areas ${of((p) => p.kind === 'gemeente')}, places ${of((p) => p.kind === 'woonplaats')}); ${model.counts.quiet} quiet pages without ads`
  );
}

/** Index rows the snapshots can trust: a feed that published fewer than MIN_INDEX_ROWS is broken. */
function usableRows(files) {
  const rows = files?.index?.rows;
  return Array.isArray(rows) && rows.length >= MIN_INDEX_ROWS ? rows : null;
}

/**
 * The snapshots, fingerprints and street pages from the data files. A Street Manager outage keeps
 * the open permits of the previous run in the data (the pipeline's state), so the snapshots stay
 * true; only the thin decision waits for a healthy run.
 */
async function loadSnapshots({ files, registries, now }) {
  const t0 = performance.now();
  const mods = await loadSnapshotModules();
  const jobs = [
    ...registries.roads.map((r) => ({ kind: 'road', slug: r.slug })),
    ...registries.areas.map((a) => ({ kind: 'gemeente', slug: a.slug })),
    ...registries.areas.map((a) => ({ kind: 'minor', slug: a.slug })),
  ];
  const dataFiles = await loadDataFiles({ source: files.source, jobs, accept: acceptDataFile(mods), warn: console.warn });
  const ms = now.getTime();
  const snapshotFor = createSnapshotter({ mods, live: files, files: dataFiles, now: ms });
  const fingerprintFor = createFingerprinter({ mods, live: files, files: dataFiles, now: ms });
  const streets = collectStreets({ mods, files: dataFiles, registries, now: ms });
  console.log(`[gen-pages] snapshot: ${jobs.length} data files in ${Math.round(performance.now() - t0)} ms (${dataFiles.failed} not loaded), ${streets.length} streets`);
  return { snapshotFor, fingerprintFor, streets };
}

/**
 * Everything the build reads from outside the repository: the live data (activity + snapshots)
 * and the noindex memory of the previous deploy. Without DATA_BASE: nothing.
 */
async function loadLive(opts) {
  const dataBase = process.env.DATA_BASE ?? '';
  if (!dataBase) return { activity: null };
  const now = opts.now ?? new Date();
  const site = loadSite(webRoot);
  // The memory is read even when the data is down, so that this build carries it over intact.
  const [files, memory] = await Promise.all([
    loadLiveFiles({ dataBase, warn: console.warn }),
    loadIndexState({ siteUrl: site.url, warn: console.warn }),
  ]);
  const state = { indexState: memory.state, indexStateFailed: memory.status === 'failed', lastmodState: memory.lastmod, now };
  const rows = usableRows(files);
  // Data the build does not believe gives no snapshot either: "Nothing listed" from a broken index
  // would be the very false fact the snapshot exists to avoid. Nor a fingerprint: <lastmod> stays.
  if (!rows) return { activity: null, ...state };
  const activity = buildActivity(files, { warn: console.warn });
  const registries = loadRegistries({ staticDir: opts.staticDir ?? DEFAULT_STATIC_DIR, warn: console.warn });
  try {
    return { activity, registries, indexRows: rows, ...(await loadSnapshots({ files, registries, now })), ...state };
  } catch (err) {
    console.warn(`[gen-pages] snapshot not made (${err?.message ?? err}): pages without notices in their HTML`);
    return { activity, registries, indexRows: rows, ...state };
  }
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
      if (result.error) {
        console.error(`[gen-pages] ${result.error.message}`);
        process.exitCode = 1;
      }
    } catch (err) {
      console.error(`[gen-pages] unexpected error: ${err.stack ?? err.message}`);
      process.exitCode = 1;
    }
  }
}
