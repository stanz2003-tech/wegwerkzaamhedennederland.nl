/**
 * Which places a road runs through, and which roads run through a place: the links between road
 * pages and place pages. A link from a gemeente page to the roads around it, and from each road to
 * the places along it, is what a reader of "wegenwerken Gent" looks for next, and it is how a
 * crawler gets from one half of the site to the other.
 *
 * How: every stretch of a road's course (`wegen-lijnen.json`, lists.mjs loadRoadCourses) belongs
 * to the place whose centre is nearest, a Voronoi split of the region without needing borders. A
 * road runs through a place when at least MIN_STRETCH_M of it lies in that place's area. Roads
 * without a course go with the place nearest their centre. Areas follow centres, not borders, so
 * the outskirts of a city with one centre can fall to a neighbour: the page headings say "in en
 * rond" and "langs", not "in de gemeente".
 */

import { compareRoads } from './lists.mjs';
import { roadKind } from './text.mjs';

/** Spacing of the points sampled along a road. */
export const STEP_M = 250;
/** A stretch further than this from every place centre belongs to none (a stretch outside Flanders). */
export const MAX_CELL_DISTANCE_M = 6000;
/** A road that only clips a place's area for less than this does not run through it. */
export const MIN_STRETCH_M = 300;

/* The most a block on a page holds. */
const MAX_PLACE_ROADS = 20;
const MAX_ALONG_GEMEENTEN = 40;
const MAX_ALONG_PLACES = 40;

const M_PER_DEG_LAT = 110_540;
/** Metres per degree of longitude at the latitude of Flanders. */
const M_PER_DEG_LON = 111_320 * Math.cos((51 * Math.PI) / 180);
const CELL_DEG = 0.05;

const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** Nearest woonplaats centre within MAX_CELL_DISTANCE_M, via a grid of CELL_DEG squares. */
function nearestFinder(woonplaatsen) {
  const grid = new Map();
  const keyOf = (cx, cy) => `${cx}:${cy}`;
  for (const w of woonplaatsen) {
    if (!Number.isFinite(w.lon) || !Number.isFinite(w.lat)) continue;
    const k = keyOf(Math.floor(w.lon / CELL_DEG), Math.floor(w.lat / CELL_DEG));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(w);
  }
  const reach = Math.ceil(MAX_CELL_DISTANCE_M / (CELL_DEG * M_PER_DEG_LON));
  return (lon, lat) => {
    const cx = Math.floor(lon / CELL_DEG);
    const cy = Math.floor(lat / CELL_DEG);
    let best = null;
    let bestD = MAX_CELL_DISTANCE_M;
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (const w of grid.get(keyOf(cx + dx, cy + dy)) ?? []) {
          const d = Math.hypot((w.lon - lon) * M_PER_DEG_LON, (w.lat - lat) * M_PER_DEG_LAT);
          if (d <= bestD) {
            bestD = d;
            best = w;
          }
        }
      }
    }
    return best;
  };
}

/** Metres of `lines` in each woonplaats area, by woonplaats slug. */
function stretchesPerPlace(lines, nearest) {
  const metres = new Map();
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      if (!isPoint(a) || !isPoint(b)) continue;
      const len = Math.hypot((b[0] - a[0]) * M_PER_DEG_LON, (b[1] - a[1]) * M_PER_DEG_LAT);
      const n = Math.max(1, Math.ceil(len / STEP_M));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const w = nearest(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]));
        if (w) metres.set(w.slug, (metres.get(w.slug) ?? 0) + len / n);
      }
    }
  }
  return metres;
}

/**
 * @param {object} p
 * @param {{ slug: string, lon: number, lat: number }[]} p.roads
 * @param {{ slug: string, lon: number, lat: number }[]} p.woonplaatsen
 * @param {Map<string, [number, number][][]>} p.lines   road slug → course
 * @returns {{ placesByRoad: Map<string, { slug: string, metres: number }[]>, roadsByPlace: Map<string, { slug: string, metres: number }[]> }}
 *   road slug → woonplaats slugs and woonplaats slug → road slugs, longest stretch first
 */
export function roadPlaceLinks({ roads, woonplaatsen, lines }) {
  const nearest = nearestFinder(woonplaatsen);
  const placesByRoad = new Map();
  const roadsByPlace = new Map();
  for (const road of roads) {
    let along = [];
    const course = lines.get(road.slug);
    if (course?.length) {
      along = [...stretchesPerPlace(course, nearest)].filter(([, m]) => m >= MIN_STRETCH_M).map(([slug, metres]) => ({ slug, metres }));
    } else if (Number.isFinite(road.lon) && Number.isFinite(road.lat)) {
      const place = nearest(road.lon, road.lat);
      if (place) along = [{ slug: place.slug, metres: MIN_STRETCH_M }];
    }
    along.sort((x, y) => y.metres - x.metres);
    placesByRoad.set(road.slug, along);
    for (const { slug, metres } of along) {
      if (!roadsByPlace.has(slug)) roadsByPlace.set(slug, []);
      roadsByPlace.get(slug).push({ slug: road.slug, metres });
    }
  }
  for (const list of roadsByPlace.values()) list.sort((x, y) => y.metres - x.metres);
  return { placesByRoad, roadsByPlace };
}

const linkCache = new Map();

/**
 * roadPlaceLinks for the lists and courses of this site, worked out once per process: the dev
 * server builds a model for every request. The result holds only slugs, so any model built from
 * the same lists can use it. `courses` is called only when the links are not known yet.
 * @param {{ key: string, courses: () => Map<string, [number, number][][]>, roads: any[], woonplaatsen: any[] }} p
 */
export function roadPlacesFor({ key: source, courses, roads, woonplaatsen }) {
  const key = [source, roads.length, woonplaatsen.length, roads[0]?.slug, woonplaatsen[0]?.slug].join('|');
  if (!linkCache.has(key)) linkCache.set(key, roadPlaceLinks({ roads, woonplaatsen, lines: courses() }));
  return linkCache.get(key);
}

/** A page that exists and is in Google: links go only there (no noindex page, no redirect). */
function linkable(model, path) {
  const page = model.byPath.get(path);
  return Boolean(page) && page.thin !== true;
}

const byName = (a, b) => a.naam.localeCompare(b.naam, 'nl');

/** Roads through a place, or through any place of a gemeente: motorways and rings first, then by number. */
export function roadsThroughPlace(model, page) {
  const { roadsByPlace } = model.index.roadPlaces();
  const places = page.kind === 'gemeente' ? model.index.woonplaatsenByGemeente.get(page.entity.code) ?? [] : [page.entity];
  const roads = new Set();
  for (const w of places) {
    for (const { slug } of roadsByPlace.get(w.slug) ?? []) {
      const road = model.index.roadBySlug.get(slug);
      if (road) roads.add(road);
    }
  }
  return [...roads]
    .filter((r) => linkable(model, `/weg/${r.slug}/`))
    .sort(compareRoads)
    .slice(0, MAX_PLACE_ROADS)
    .map((r) => ({ road: r.road, href: `/weg/${r.slug}/`, badgeClass: roadKind(r.type).badge }));
}

/**
 * Gemeenten and places a road runs through, the longest stretches first, shown by name; two
 * places with the same name get their gemeente. A place that redirects to its gemeente is left
 * out: the gemeente is already listed. `facts` are the names for the intro text (text.mjs
 * roadIntro): every gemeente along the road, in Google or not, and their provinces.
 */
export function placesAlongRoad(model, road) {
  const along = model.index.roadPlaces().placesByRoad.get(road.slug) ?? [];
  const woonplaatsen = along.map(({ slug }) => model.index.woonplaatsBySlug.get(slug)).filter(Boolean);
  const allGemeenten = [];
  for (const w of woonplaatsen) {
    const g = model.index.gemeenteByCode.get(w.gemeenteCode);
    if (g && !allGemeenten.includes(g)) allGemeenten.push(g);
  }
  const gemeenten = allGemeenten.filter((g) => linkable(model, `/gemeente/${g.slug}/`));
  const provinces = [...new Set(allGemeenten.map((g) => g.prov).filter(Boolean))];
  const places = woonplaatsen.filter((w) => !model.index.merged.has(w) && linkable(model, `/plaats/${w.slug}/`)).slice(0, MAX_ALONG_PLACES);
  const nameCount = new Map();
  for (const w of places) nameCount.set(w.naam, (nameCount.get(w.naam) ?? 0) + 1);
  return {
    facts: { gemeenten: allGemeenten.map((g) => g.naam), provinces },
    // For the row under the answer (quick-links.mjs): the gemeenten in the order of `gemeenten`,
    // which is by their one place with the longest stretch of the road. That puts the towns on
    // the road first; adding up all places of a gemeente puts large rural gemeenten first.
    mainGemeenten: gemeenten.slice(0, MAX_ALONG_GEMEENTEN).map((g) => ({ name: g.naam, href: `/gemeente/${g.slug}/` })),
    alongGemeenten: gemeenten.slice(0, MAX_ALONG_GEMEENTEN).sort(byName).map((g) => ({ name: g.naam, href: `/gemeente/${g.slug}/` })),
    alongPlaces: places.sort(byName).map((w) => ({
      name: nameCount.get(w.naam) > 1 && w.gemeente ? `${w.naam} (${w.gemeente})` : w.naam,
      href: `/plaats/${w.slug}/`,
    })),
  };
}
