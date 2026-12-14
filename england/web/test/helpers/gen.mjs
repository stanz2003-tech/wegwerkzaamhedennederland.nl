/**
 * Shared set-up for the page-generator tests: the real registries (england/pipeline/static), the
 * source templates, and a snapshot of the fixture data set (web/fixtures/data) read from disk the
 * way the build reads DATA_BASE.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIXTURE_DIR, readJson } from './fixtures.mjs';
import { dataSource } from '../../scripts/lib/activity.mjs';
import { PAGE_TYPES, buildModel, renderPage } from '../../scripts/lib/pages.mjs';
import { loadPartials, loadTemplates } from '../../scripts/lib/render.mjs';
import { loadRegistries } from '../../scripts/lib/lists.mjs';
import { acceptDataFile, createFingerprinter, createSnapshotter, loadDataFiles, loadSnapshotModules } from '../../scripts/lib/snapshot.mjs';
import { collectStreets } from '../../scripts/lib/street-pages.mjs';

export const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const staticDir = join(dirname(webRoot), 'pipeline', 'static');
export const quiet = () => {};

/** The real registries, read once. */
export const registries = loadRegistries({ staticDir, warn: quiet });

const templatesDir = join(webRoot, 'templates');
export const templates = loadTemplates(templatesDir, loadPartials(templatesDir, { warn: quiet }), PAGE_TYPES).templates;

/** The moment the fixture set is built around (meta.generated), plus half an hour. */
export const FIXTURE_NOW = new Date(Date.parse(readJson('meta.json').generated) + 30 * 60_000);

/** A model on the real registries; `opts` go to buildModel. */
export function model(opts = {}) {
  return buildModel({ webRoot, registries, warn: quiet, now: FIXTURE_NOW, ...opts });
}

/** The HTML of the page at `path`. */
export function render(m, path) {
  const page = m.byPath.get(path);
  if (!page) throw new Error(`no page at ${path}`);
  return renderPage(page, m, templates);
}

/** The live files of the fixture set as gen-pages' loadLive reads them. */
export function fixtureLive() {
  return { index: readJson('index/all.json'), meta: readJson('meta.json'), source: dataSource(FIXTURE_DIR) };
}

let cached = null;

/** Snapshot, fingerprints and streets of the fixture set, at FIXTURE_NOW (computed once). */
export async function fixtureSnapshot() {
  if (cached) return cached;
  const live = fixtureLive();
  const mods = await loadSnapshotModules();
  const jobs = [
    ...registries.roads.map((r) => ({ kind: 'road', slug: r.slug })),
    ...registries.areas.map((a) => ({ kind: 'gemeente', slug: a.slug })),
    ...registries.areas.map((a) => ({ kind: 'minor', slug: a.slug })),
  ];
  const files = await loadDataFiles({ source: live.source, jobs, accept: acceptDataFile(mods), warn: quiet });
  const now = FIXTURE_NOW.getTime();
  cached = {
    live,
    mods,
    files,
    snapshotFor: createSnapshotter({ mods, live, files, now }),
    fingerprintFor: createFingerprinter({ mods, live, files, now }),
    streets: collectStreets({ mods, files, registries, now }),
  };
  return cached;
}

/** A model with the fixture snapshot and street pages. */
export async function snapshotModel(opts = {}) {
  const snap = await fixtureSnapshot();
  return model({ snapshotFor: snap.snapshotFor, streets: snap.streets, indexRows: snap.live.index.rows, ...opts });
}

/**
 * An IndexRow (src/data/types.ts): `[id, cat, sub, sev, title, road, roadType, area, place,
 * region, start, end, …]`, padded to the full length.
 */
export function indexRow({ id, cat = 'werk', road = null, roadType = null, area = null, place = null, region = null }) {
  return [id, cat, null, 2, `${road ?? place ?? area}`, road, roadType, area, place, region, '2026-12-01T08:00:00Z', '2026-12-20T17:00:00Z', -1, 52, 0, null, 1, 'hinder', null, 0, null, null];
}

/** Rows that make a believable feed: one notice in every area (so none is thin), plus `extra`. */
export function believableRows(extra = []) {
  const base = registries.areas.flatMap((a, i) => Array.from({ length: 8 }, (_, k) => indexRow({ id: `SM-${i}-${k}`, area: a.name, region: a.region })));
  return [...base, ...extra];
}

/** Text of an HTML page without tags, scripts and styles. */
export function textOf(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}
