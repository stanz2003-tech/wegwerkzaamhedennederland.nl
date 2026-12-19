/**
 * A page per English region (/region/south-east/): today's roadworks in the region, then its
 * council areas and its roads with a page. It is the way from a region-wide search ("roadworks
 * South West") to the right area, and the parent of every area page in the breadcrumbs.
 */
import { escapeHtml } from './render.mjs';
import { compareRoads } from './lists.mjs';
import { normalizeName, roadKey } from './activity.mjs';
import { countWords, regionDescription, regionTitle, regionWithArticle } from './text.mjs';

const REGION_ZOOM = 8;

// Positions in an IndexRow (src/data/types.ts).
const ROW_ROAD = 5;
const ROW_AREA = 7;
const ROW_REGION = 9;

export function regionPath(region) {
  return `/region/${region.slug}/`;
}

/** Page records for buildModel. */
export function regionRoutes(regions) {
  return regions.map((r) => ({ type: 'region', path: regionPath(r), slug: r.slug, entity: r, sitemap: true, priority: 0.6, changefreq: 'daily' }));
}

/** Index rows per area name and the roads per region, from today's data; empty without data. */
export function regionTallies(rows) {
  const perArea = new Map();
  const roadsPerRegion = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(row)) continue;
    const area = typeof row[ROW_AREA] === 'string' ? normalizeName(row[ROW_AREA]) : null;
    if (area) perArea.set(area, (perArea.get(area) ?? 0) + 1);
    const road = roadKey(row[ROW_ROAD]);
    const region = row[ROW_REGION];
    if (!road || typeof region !== 'string') continue;
    if (!roadsPerRegion.has(region)) roadsPerRegion.set(region, new Set());
    roadsPerRegion.get(region).add(road);
  }
  return { perArea, roadsPerRegion };
}

/** Template variables of a region page; `base` and `snapshotVarsOf` come from pages.mjs. */
export function regionContext(model, page, { base, snapshotVarsOf }) {
  const r = page.entity;
  const areas = model.registries.areas
    .filter((a) => a.regionCode === r.code)
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
    .map((a) => {
      const n = model.tallies?.perArea.get(normalizeName(a.name)) ?? null;
      return { name: a.name, href: `/area/${a.slug}/`, count: n === null ? '' : countWords(n, 'notice', 'notices') };
    });
  const roadKeys = model.tallies?.roadsPerRegion.get(r.name) ?? new Set();
  const roads = model.registries.roads
    .filter((x) => roadKeys.has(x.road))
    .sort(compareRoads)
    .map((x) => ({ road: x.road, href: `/road/${x.slug}/`, badgeClass: x.type.toLowerCase() }));
  const bounds = areas.length > 0 ? regionCentre(model.registries.areas.filter((a) => a.regionCode === r.code)) : null;
  const mapHref = bounds ? `/#c=${bounds[0].toFixed(3)},${bounds[1].toFixed(3)}&z=${REGION_ZOOM}` : '/';
  const snapVars = snapshotVarsOf(model.snapshotFor ? model.snapshotFor(page, { mapHref }) : null);
  const where = regionWithArticle(r.name);
  const count = snapVars.snapshotCount;
  return {
    ...snapVars,
    ...base(model, page, {
      title: regionTitle(r.name),
      description: regionDescription(r.name, areas.length, Number.isFinite(count) ? count : null),
      crumbs: [{ name: 'Map', href: '/' }, { name: 'Areas', href: '/areas/' }],
      current: r.name,
    }),
    // The region page is today's list of one region (pages/list.ts filters it on data-region).
    list: 'today',
    region: r.name,
    regionCode: r.code,
    heading: `Roadworks in ${where}`,
    kicker: 'Region',
    lead: `Today's closures and roadworks in ${where}, then its ${countWords(areas.length, 'council area', 'council areas')}, each with its own page, map and list.`,
    summaryFallback: `${countWords(areas.length, 'council area', 'council areas')} in ${where}`,
    emptyHtml: `<p><strong>Nothing listed for today.</strong> No closure or roadworks is listed for ${escapeHtml(where)} today, or the data could not be loaded. <a href="${escapeHtml(mapHref)}">See the map</a>.</p>`,
    areas,
    areaCount: areas.length,
    areasTitle: `Council areas in ${where}`,
    roads,
    hasRoads: roads.length > 0,
    roadCount: roads.length,
    roadsTitle: `Roads with works in ${where}`,
    mapHref,
  };
}

/** The middle of the areas' boxes, [lon, lat]; null when none has a box. */
function regionCentre(areas) {
  const boxes = areas.map((a) => a.bbox).filter((b) => Array.isArray(b) && b.length === 4);
  if (boxes.length === 0) return null;
  const w = Math.min(...boxes.map((b) => b[0]));
  const s = Math.min(...boxes.map((b) => b[1]));
  const e = Math.max(...boxes.map((b) => b[2]));
  const n = Math.max(...boxes.map((b) => b[3]));
  return [(w + e) / 2, (s + n) / 2];
}
