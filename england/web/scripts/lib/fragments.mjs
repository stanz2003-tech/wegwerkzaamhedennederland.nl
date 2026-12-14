/**
 * Prerendered HTML of the static list pages: /roads/, /places/ and /areas/. Every link in them
 * points at a page that exists in this build.
 */
import { escapeHtml as esc } from './render.mjs';
import { compareRoads } from './lists.mjs';

const ROAD_GROUPS = [
  { type: 'M', id: 'roads-m', title: 'Motorways' },
  { type: 'A', id: 'roads-a', title: 'Major A roads' },
  { type: 'B', id: 'roads-b', title: 'B roads' },
];

const byName = (a, b) => a.name.localeCompare(b.name, 'en-GB');

function roadLink(r) {
  const cls = r.type.toLowerCase();
  return `<li><a class="badge badge--${cls}" href="/road/${esc(r.slug)}/" data-road="${esc(r.road)}" title="${esc(r.road)} closures and roadworks">${esc(r.road)}</a></li>`;
}

/** Roads grouped by type, as badge chips. */
export function renderRoadsList(roads) {
  const out = [];
  for (const g of ROAD_GROUPS) {
    const list = roads.filter((r) => r.type === g.type).sort(compareRoads);
    if (list.length === 0) continue;
    out.push(`<section class="list-group list-group--${g.type.toLowerCase()}" aria-labelledby="${g.id}">`);
    out.push(`<h2 id="${g.id}">${esc(g.title)} <span class="list-group__count">${list.length}</span></h2>`);
    out.push(`<ul class="chips chips--badges">${list.map(roadLink).join('')}</ul>`);
    out.push('</section>');
  }
  return out.join('\n');
}

/** The id of a region's heading on /places/ and /areas/: "region-south-east". */
export function regionAnchor(region) {
  return `region-${region.slug}`;
}

/**
 * Areas by region, each with its towns that have a page, folded (`<details>`).
 * @param {{ regions: object[], areas: object[], placesByArea: Map<string, object[]> }} p
 */
export function renderPlacesList({ regions, areas, placesByArea }) {
  const out = [];
  for (const region of regions) {
    const inRegion = areas.filter((a) => a.regionCode === region.code).sort(byName);
    if (inRegion.length === 0) continue;
    const id = regionAnchor(region);
    out.push(`<section class="list-group" aria-labelledby="${id}"><h2 id="${id}">${esc(region.name)}</h2>`);
    for (const a of inRegion) {
      const places = [...(placesByArea.get(a.slug) ?? [])].sort(byName);
      const count = places.length > 0 ? ` <span class="list-group__count">${places.length} ${places.length === 1 ? 'town' : 'towns'}</span>` : '';
      out.push(`<details class="place-group" data-area="${esc(a.name)}">`);
      out.push(`<summary><span class="place-group__name">${esc(a.name)}</span>${count}</summary>`);
      out.push('<div class="place-group__body">');
      out.push(`<p><a class="place-group__area" href="/area/${esc(a.slug)}/" data-area="${esc(a.name)}">All roadworks in ${esc(a.name)}</a></p>`);
      if (places.length > 0) {
        out.push(`<ul class="chips">${places.map((p) => `<li><a class="chip" href="/roadworks/${esc(p.slug)}/" data-place="${esc(p.name)}">${esc(p.name)}</a></li>`).join('')}</ul>`);
      }
      out.push('</div></details>');
    }
    out.push('</section>');
  }
  return out.join('\n');
}

/** Council areas by region, as chips, with a link to each region page. */
export function renderAreasList({ regions, areas }) {
  const out = [];
  for (const region of regions) {
    const inRegion = areas.filter((a) => a.regionCode === region.code).sort(byName);
    if (inRegion.length === 0) continue;
    const id = regionAnchor(region);
    out.push(`<section class="list-group" aria-labelledby="${id}">`);
    out.push(`<h2 id="${id}"><a href="/region/${esc(region.slug)}/">${esc(region.name)}</a> <span class="list-group__count">${inRegion.length}</span></h2>`);
    out.push(`<ul class="chips">${inRegion.map((a) => `<li><a class="chip chip--area" href="/area/${esc(a.slug)}/" data-area="${esc(a.name)}">${esc(a.name)}</a></li>`).join('')}</ul>`);
    out.push('</section>');
  }
  return out.join('\n');
}
