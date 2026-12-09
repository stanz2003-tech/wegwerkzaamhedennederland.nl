/**
 * The five province pages (/provincie/<slug>/): a middle layer between the map and the gemeenten
 * and deelgemeenten, which otherwise are reachable only through the one long list /plaatsen/.
 *
 * A province page is a list page of its own: what happens today in the province, motorways and
 * rings first (the same view as /vandaag/, ui/list-sections.ts, on the province's own index file),
 * then the gemeenten and the roads of the province. Every place page names its province in the
 * breadcrumb ("Kaart › Oost-Vlaanderen › …"), so a reader of a gemeente page is one click away
 * from the rest of the region.
 *
 * Roads have no province in the lists; a road belongs to a province when it runs through one of
 * its places (road-places.mjs, the same split the road and place pages link with).
 */

import { MAIN_ROAD_TYPES, compareRoads } from './lists.mjs';
import { escapeHtml } from './render.mjs';
import { FRESHNESS, fitText, fitTitle, joinDutch, mapHref, roadKind } from './text.mjs';

const PROVINCE_ZOOM = 9;
/** Main roads named in the lead and the description of a province page. */
const MAX_NAMED_ROADS = 6;

/** "oost-vlaanderen": the province name as a URL part. */
export function provinceSlug(name) {
  return String(name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** "/provincie/oost-vlaanderen/", or '' for a place without a province. */
export function provinceHref(name) {
  const slug = name ? provinceSlug(name) : '';
  return slug ? `/provincie/${slug}/` : '';
}

/**
 * The provinces named in the gemeenten list, by name: `{ name, code, slug, gemeenten, lon, lat }`
 * with the centre of their gemeenten for the map link. A gemeente without a province belongs to none.
 */
export function provincesFrom(gemeenten) {
  const byName = new Map();
  for (const g of gemeenten) {
    const name = typeof g.prov === 'string' ? g.prov.trim() : '';
    if (!name || !provinceSlug(name)) continue;
    if (!byName.has(name)) byName.set(name, { name, code: typeof g.provCode === 'string' ? g.provCode : '', gemeenten: [] });
    byName.get(name).gemeenten.push(g);
  }
  return [...byName.values()]
    .map((p) => {
      const located = p.gemeenten.filter((g) => Number.isFinite(g.lon) && Number.isFinite(g.lat));
      const mean = (key) => (located.length ? located.reduce((s, g) => s + g[key], 0) / located.length : null);
      return { ...p, slug: provinceSlug(p.name), lon: mean('lon'), lat: mean('lat') };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'nl'));
}

/** The routes of the province pages; in the sitemap, never thin (they always list their gemeenten). */
export function provinceRoutes(provinces) {
  return provinces.map((p) => ({ type: 'province', path: `/provincie/${p.slug}/`, entity: p, sitemap: true, priority: 0.7, changefreq: 'daily' }));
}

/** "Oost-Vlaanderen", or "provincie Antwerpen" where a gemeente has the same name. */
export function provinceLabel(province, gemeenten) {
  const clash = gemeenten.some((g) => g.naam.toLowerCase() === province.name.toLowerCase());
  return clash ? `provincie ${province.name}` : province.name;
}

/** "Wegenwerken Oost-Vlaanderen: afsluitingen en hinder vandaag" */
export function provinceTitle(province, gemeenten) {
  const label = provinceLabel(province, gemeenten);
  return fitTitle([`Wegenwerken ${label}: afsluitingen en hinder vandaag`, `Wegenwerken ${label}: afsluitingen vandaag`, `Wegenwerken ${label}`]);
}

/**
 * @param {{ name: string }} province
 * @param {number} gemeenteCount
 * @param {readonly string[]} [mainRoads]  the motorways and rings of the province, by number
 */
export function provinceDescription(province, gemeenteCount, mainRoads = []) {
  const n = `${gemeenteCount} ${gemeenteCount === 1 ? 'gemeente' : 'gemeenten'}`;
  const roads = mainRoads.slice(0, 4);
  const first = roads.length ? `Eerst de ${joinDutch(roads)}, daarna` : 'Eerst de autosnelwegen, daarna';
  return fitText([
    `Wegenwerken in de provincie ${province.name}: wat is vandaag afgesloten? ${first} de werken en afsluitingen in de ${n}. ${FRESHNESS}`,
    `Wegenwerken in de provincie ${province.name}: wat is vandaag afgesloten? ${first} de ${n}. ${FRESHNESS}`,
    `Wegenwerken en afsluitingen in de provincie ${province.name}, vandaag. ${FRESHNESS}`,
  ]);
}

const linkable = (model, path) => {
  const page = model.byPath.get(path);
  return Boolean(page) && page.thin !== true;
};

/** Roads through the places of the province that are in Google: motorways and rings first, then by number. */
export function roadsInProvince(model, province) {
  const { roadsByPlace } = model.index.roadPlaces();
  const roads = new Set();
  for (const g of province.gemeenten) {
    for (const w of model.index.woonplaatsenByGemeente.get(g.code) ?? []) {
      for (const { slug } of roadsByPlace.get(w.slug) ?? []) {
        const road = model.index.roadBySlug.get(slug);
        if (road) roads.add(road);
      }
    }
  }
  return [...roads]
    .filter((r) => linkable(model, `/weg/${r.slug}/`))
    .sort(compareRoads)
    .map((r) => ({ road: r.road, href: `/weg/${r.slug}/`, badgeClass: roadKind(r.type).badge, main: MAIN_ROAD_TYPES.has(r.type) }));
}

/**
 * Template variables of a province page. `base` is pages.mjs baseContext; the snapshot comes from
 * the build (snapshot.mjs), null without data.
 */
export function provinceContext(model, page, { base }) {
  const province = page.entity;
  const gemeenten = [...province.gemeenten]
    .sort((a, b) => a.naam.localeCompare(b.naam, 'nl'))
    .map((g) => ({ name: g.naam, href: `/gemeente/${g.slug}/` }));
  const roads = roadsInProvince(model, province);
  const mainRoads = roads.filter((r) => r.main).map((r) => r.road);
  const href = province.lon !== null && province.lat !== null ? mapHref(province.lon, province.lat, PROVINCE_ZOOM) : '/';
  const snap = model.snapshotFor ? model.snapshotFor(page, { mapHref: href }) : null;
  const label = provinceLabel(province, model.lists.gemeenten);
  const count = gemeenten.length;
  const named = mainRoads.slice(0, MAX_NAMED_ROADS);
  const more = mainRoads.length - named.length;
  const roadsFirst = named.length
    ? `de autosnelwegen en ringen eerst (${named.join(', ')}${more > 0 ? ` en ${more} andere` : ''})`
    : 'de grootste wegen eerst';
  // Only the groups the page has: a province without road pages does not promise any.
  const below = [`de ${count} ${count === 1 ? 'gemeente' : 'gemeenten'}`, roads.length ? `de ${roads.length} wegen` : ''].filter(Boolean);
  return {
    ...base(model, page, {
      title: provinceTitle(province, model.lists.gemeenten),
      description: provinceDescription(province, count, mainRoads),
      crumbs: [{ name: 'Kaart', href: '/' }, { name: 'Plaatsen', href: '/plaatsen/' }],
      current: `Provincie ${province.name}`,
    }),
    list: 'vandaag',
    prov: province.name,
    provCode: province.code,
    heading: `Wegenwerken ${label}`,
    kicker: 'Provincie',
    lead: `Wat er vandaag hindert op de wegen in de provincie ${province.name}: ${roadsFirst}, daarna de werken, afsluitingen en files. Onder de lijst staan ${joinDutch(below)} van de provincie.`,
    summaryFallback: snap ? snap.summary : 'Actuele meldingen worden geladen…',
    hasSnapshot: Boolean(snap),
    snapshotList: snap?.listHtml ?? '',
    emptyHtml: `<p><strong>Niets gemeld voor vandaag.</strong> In onze bronnen staan voor vandaag geen werken, afsluitingen of files in de provincie ${escapeHtml(province.name)}. Dat is geen garantie: niet elke werf wordt ingegeven. <a href="${escapeHtml(href)}">Bekijk de kaart</a> voor de komende dagen.</p>`,
    mapHref: href,
    gemeenten,
    gemeentenTitle: `Gemeenten in ${province.name}`,
    gemeenteCount: count,
    roads,
    hasRoads: roads.length > 0,
    roadsTitle: `Wegen in ${province.name}`,
    roadCount: roads.length,
  };
}

/**
 * "Per provincie" above the gemeenten on /plaatsen/: links to the province pages, so the long
 * list is not the only way into a region.
 */
export function renderProvinceNav(provinces) {
  if (!provinces?.length) return '';
  const links = provinces.map((p) => `<li><a class="chip" href="/provincie/${escapeHtml(p.slug)}/">${escapeHtml(p.name)}</a></li>`).join('');
  return `<nav class="list-group province-nav" aria-labelledby="province-nav-title"><h2 id="province-nav-title">Per provincie</h2><ul class="chips">${links}</ul></nav>\n`;
}
