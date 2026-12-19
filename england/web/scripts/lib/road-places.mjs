/**
 * Links between road pages and area/place pages: "Along the M25" on a road page, "Roads with works
 * here" on an area or place page.
 *
 * The Dutch sister site drew these from road geometry. England's registry has no road lines, so
 * the links come from the data itself: an area or place is "along" a road when notices on that road
 * lie in it (index/all.json rows carry road, area and place). That also keeps every link honest:
 * it points where works on that road actually are. Without data there are no such links.
 */
import { normalizeName, roadKey } from './activity.mjs';
import { compareRoads } from './lists.mjs';

export const MAX_ALONG_AREAS = 40;
export const MAX_ALONG_PLACES = 40;
export const MAX_PLACE_ROADS = 20;

// Positions in an IndexRow (src/data/types.ts).
const ROW_ROAD = 5;
const ROW_AREA = 7;
const ROW_PLACE = 8;

function bump(map, key, sub) {
  let inner = map.get(key);
  if (!inner) map.set(key, (inner = new Map()));
  inner.set(sub, (inner.get(sub) ?? 0) + 1);
}

/**
 * Counts per road of its notices by area and by place, and per area and place of their notices by
 * road. Keys: `roadKey()`, normalised area names, and `<area>|<place>` (both normalised).
 * @param {unknown[]} rows   index/all.json rows
 */
export function buildRoadLinks(rows) {
  const areasByRoad = new Map();
  const placesByRoad = new Map();
  const roadsByArea = new Map();
  const roadsByPlace = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(row)) continue;
    const road = roadKey(row[ROW_ROAD]);
    const area = typeof row[ROW_AREA] === 'string' && row[ROW_AREA] !== '' ? normalizeName(row[ROW_AREA]) : null;
    if (!road || !area) continue;
    bump(areasByRoad, road, area);
    bump(roadsByArea, area, road);
    const place = typeof row[ROW_PLACE] === 'string' && row[ROW_PLACE] !== '' ? `${area}|${normalizeName(row[ROW_PLACE])}` : null;
    if (!place) continue;
    bump(placesByRoad, road, place);
    bump(roadsByPlace, place, road);
  }
  return { areasByRoad, placesByRoad, roadsByArea, roadsByPlace };
}

/** Keys of a count map, most first. */
const ranked = (counts) => [...(counts ?? new Map())].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);

/**
 * The areas and places with a page where the road has notices, most notices first.
 * @param {object} model   buildModel() result (`roadLinks`, `areaByKey`, `placeByKey`)
 */
export function placesAlongRoad(model, road) {
  const links = model.roadLinks;
  const key = roadKey(road);
  if (!links || !key) return { areas: [], places: [] };
  const areas = ranked(links.areasByRoad.get(key)).map((k) => model.areaByKey.get(k)).filter(Boolean).slice(0, MAX_ALONG_AREAS);
  const places = ranked(links.placesByRoad.get(key)).map((k) => model.placeByKey.get(k)).filter(Boolean).slice(0, MAX_ALONG_PLACES);
  return {
    areas: areas.map((a) => ({ name: a.name, href: `/area/${a.slug}/` })),
    places: places.map((p) => ({ name: p.name, href: `/roadworks/${p.slug}/` })),
  };
}

/** The roads with a page that have notices in this area or place, motorways first. */
export function roadsThroughPlace(model, page) {
  const links = model.roadLinks;
  if (!links) return [];
  const area = normalizeName(page.kind === 'gemeente' ? page.entity.name : page.areaName);
  const counts = page.kind === 'gemeente' ? links.roadsByArea.get(area) : links.roadsByPlace.get(`${area}|${normalizeName(page.entity.name)}`);
  return ranked(counts)
    .map((k) => model.roadByKey.get(k))
    .filter(Boolean)
    .slice(0, MAX_PLACE_ROADS)
    .sort(compareRoads)
    .map((r) => ({ road: r.road, href: `/road/${r.slug}/`, badgeClass: r.type.toLowerCase() }));
}
