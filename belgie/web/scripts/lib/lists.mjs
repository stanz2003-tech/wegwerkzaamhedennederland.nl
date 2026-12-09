/**
 * Static registries (roads, municipalities and places) for the page generator.
 *
 * Lookup order per file: `--lists <dir>` → `belgie/pipeline/static/` → `web/public/lists/` →
 * `fallbackDir` (the dev server passes `web/fixtures/lists/`, a small part of Flanders).
 * The `slug` fields in the files are final (the pipeline made them with `slugify()`); never re-slug.
 *
 * A missing or malformed registry is an error, not a quiet fallback: a build without the real
 * lists would publish a site with twenty roads and call it Flanders.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The registries the generator cannot do without. */
export const LIST_FILES = ['wegen.json', 'plaatsen.json'];
/** Centre lines per road (`{ roads: { E40: { lines } } }`); optional, see road-places.mjs. */
export const ROAD_LINES_FILE = 'wegen-lijnen.json';

/** Road types whose pages are always indexed: motorways (with or without E-number) and rings. */
export const MAIN_ROAD_TYPES = new Set(['E', 'A', 'R']);

export class RegistryError extends Error {}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new RegistryError(`[gen-pages] register ${path} kon niet worden gelezen: ${err.message}`);
  }
}

/** Candidate directories, most authoritative first. */
export function listDirCandidates({ repoRoot, webRoot, listsDir, fallbackDir }) {
  const dirs = [];
  if (listsDir) dirs.push(listsDir);
  dirs.push(join(repoRoot, 'pipeline', 'static'));
  dirs.push(join(webRoot, 'public', 'lists'));
  if (fallbackDir) dirs.push(fallbackDir);
  return dirs;
}

const SHAPES = {
  'wegen.json': (j) => Array.isArray(j?.roads),
  'plaatsen.json': (j) => Array.isArray(j?.gemeenten) && Array.isArray(j?.woonplaatsen),
};

/**
 * Load the registries. Every file is looked up independently, so `--lists` may hold only one.
 * Throws a RegistryError that names the file and the directories searched when one is missing or
 * does not have the expected shape.
 * @returns {{ roads: any[], gemeenten: any[], woonplaatsen: any[], sources: Record<string, string>, dirs: string[], usedFallback: boolean }}
 */
export function loadLists({ repoRoot, webRoot, listsDir, fallbackDir, warn = console.warn }) {
  const dirs = listDirCandidates({ repoRoot, webRoot, listsDir, fallbackDir });
  const sources = {};
  const found = {};
  for (const file of LIST_FILES) {
    const dir = dirs.find((d) => existsSync(join(d, file)));
    if (!dir) {
      throw new RegistryError(
        `[gen-pages] register ${file} ontbreekt. Gezocht in: ${dirs.join(', ')}. ` +
          'Maak de registers eerst met de pipeline (belgie/README.md, Registries) of geef --lists <map> mee.',
      );
    }
    const json = readJson(join(dir, file));
    if (!SHAPES[file](json)) throw new RegistryError(`[gen-pages] register ${join(dir, file)} heeft niet de verwachte vorm (zie belgie/README.md, Registries)`);
    found[file] = json;
    sources[file] = join(dir, file);
  }
  const usedFallback = Boolean(fallbackDir) && Object.values(sources).some((p) => p.startsWith(fallbackDir));
  if (usedFallback) warn(`[gen-pages] registers uit ${fallbackDir} gebruikt: een klein deel van Vlaanderen, alleen voor ontwikkelen en testen`);

  const roads = found['wegen.json'].roads.filter(validRoad);
  const gemeenten = found['plaatsen.json'].gemeenten.filter(validPlace);
  const woonplaatsen = found['plaatsen.json'].woonplaatsen.filter(validPlace);
  if (roads.length === 0 || gemeenten.length === 0) {
    throw new RegistryError(`[gen-pages] de registers zijn leeg (${roads.length} wegen, ${gemeenten.length} gemeenten): ${Object.values(sources).join(', ')}`);
  }
  return { roads, gemeenten, woonplaatsen, sources, dirs, usedFallback };
}

/**
 * The courses of the roads from `wegen-lijnen.json`, by road slug; an empty map when the file is
 * not there (the links between roads and places then go by the road's centre).
 * @returns {Map<string, [number, number][][]>}
 */
export function loadRoadCourses({ dirs, roads, warn = console.warn }) {
  return roadCoursesWithSource({ dirs, roads, warn }).courses;
}

/** loadRoadCourses plus the `source` line of the file (for the files the map's road mode reads). */
export function roadCoursesWithSource({ dirs, roads, warn = console.warn }) {
  const courses = new Map();
  const dir = dirs.find((d) => existsSync(join(d, ROAD_LINES_FILE)));
  if (!dir) return { courses, source: '' };
  let json;
  try {
    json = JSON.parse(readFileSync(join(dir, ROAD_LINES_FILE), 'utf8'));
  } catch (err) {
    warn(`[gen-pages] ${join(dir, ROAD_LINES_FILE)} kon niet worden gelezen (${err.message}): wegen en plaatsen via het middelpunt gekoppeld`);
    return { courses, source: '' };
  }
  const byRoad = json?.roads && typeof json.roads === 'object' ? json.roads : {};
  for (const r of roads) {
    const lines = byRoad[r.road]?.lines ?? byRoad[r.slug]?.lines;
    if (Array.isArray(lines)) courses.set(r.slug, lines.filter((l) => Array.isArray(l) && l.length > 1));
  }
  return { courses, source: typeof json?.source === 'string' ? json.source : '' };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';

function validRoad(r) {
  return r && nonEmpty(r.road) && nonEmpty(r.slug) && isNum(r.lon) && isNum(r.lat);
}
function validPlace(p) {
  return p && nonEmpty(p.naam) && nonEmpty(p.slug) && isNum(p.lon) && isNum(p.lat);
}

/**
 * Copy the registry files that exist to `destDir` (the browser reads them for search). Returns the
 * copied file names. Files are only copied when the source is newer or the destination is missing.
 */
export function copyLists({ repoRoot, webRoot, listsDir, fallbackDir, destDir, warn = console.warn }) {
  const dirs = listDirCandidates({ repoRoot, webRoot, listsDir, fallbackDir }).filter((d) => d !== destDir);
  const copied = [];
  for (const file of LIST_FILES) {
    const src = dirs.map((d) => join(d, file)).find((p) => existsSync(p));
    if (!src) continue;
    try {
      mkdirSync(destDir, { recursive: true });
      const dest = join(destDir, file);
      if (!existsSync(dest) || statSync(dest).mtimeMs < statSync(src).mtimeMs || statSync(dest).size !== statSync(src).size) {
        copyFileSync(src, dest);
      }
      copied.push(file);
    } catch (err) {
      warn(`[gen-pages] kopiëren van ${file} naar ${destDir} mislukt: ${err.message}`);
    }
  }
  return copied;
}

/* ------------------------------------------------------------------------------------------ */
/* Geo helpers                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** Approximate planar distance in km between two WGS84 points (fine for Belgium). */
export function distanceKm(lon1, lat1, lon2, lat2) {
  const kx = 111.32 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  const dx = (lon2 - lon1) * kx;
  const dy = (lat2 - lat1) * 110.57;
  return Math.hypot(dx, dy);
}

/** Numeric part of a road number ("E40" → 40, "R0" → 0, "N203a" → 203). */
export function roadNumber(road) {
  const m = /(\d+)/.exec(road);
  return m ? Number.parseInt(m[1], 10) : Number.NaN;
}

/** E-roads, then motorways without an E-number, rings, N-roads; within a type by number. */
export const ROAD_TYPE_ORDER = { E: 0, A: 1, R: 2, N: 3 };

export function compareRoads(a, b) {
  return (ROAD_TYPE_ORDER[a.type] ?? 9) - (ROAD_TYPE_ORDER[b.type] ?? 9) || roadNumber(a.road) - roadNumber(b.road) || a.road.localeCompare(b.road, 'nl');
}

/**
 * The `n` roads nearest to `road` by their centre, within its class: a motorway or ring links to
 * the other motorways and rings, an N-road to the N-roads around it. By place, not by number: the
 * N70 and the N71 lie eighty kilometres apart.
 */
export function nearestRoads(road, roads, n = 12) {
  const main = MAIN_ROAD_TYPES.has(road.type);
  return nearestByCentroid(road, roads.filter((r) => r.slug !== road.slug && MAIN_ROAD_TYPES.has(r.type) === main), n);
}

export function nearestByCentroid(item, candidates, n) {
  return candidates
    .filter((c) => c !== item)
    .map((c) => ({ c, d: distanceKm(item.lon, item.lat, c.lon, c.lat) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, n)
    .map((x) => x.c);
}
