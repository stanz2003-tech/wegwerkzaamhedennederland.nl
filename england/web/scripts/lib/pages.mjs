/**
 * Page model: every generated route with its type, template variables, metadata and JSON-LD.
 * Used by `gen-pages.mjs` (build) and `dev-pages-plugin.mjs` (on-request rendering).
 *
 * Routes (src/data/routes.ts): /road/<road>/, /area/<area>/, /roadworks/<place>/,
 * /street/<place>/<street>/, /region/<region>/, the list pages, the help guides under /help/ and
 * the text pages from content/*.md.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { markdownToHtml, parseFrontMatter, splitSections, stripMarkdown } from './markdown.mjs';
import { withInArticleAd } from './in-article-ad.mjs';
import { escapeHtml, protectEmails } from './render.mjs';
import { isThinPage, normalizeName, roadKey } from './activity.mjs';
import { decideThin } from './index-state.mjs';
import { earnsPlacePage, loadRegistries, nearestByCentroid } from './lists.mjs';
import { renderAreasList, renderPlacesList, renderRoadsList } from './fragments.mjs';
import { buildRoadLinks, placesAlongRoad, roadsThroughPlace } from './road-places.mjs';
import { MAX_QUICK_ROADS, placeQuickLinks, roadQuickLinks } from './quick-links.mjs';
import { regionContext, regionPath, regionRoutes, regionTallies } from './region-pages.mjs';
import { streetContext, streetIndex, streetLinks, streetRoutes } from './street-pages.mjs';
import {
  areaTitle, clampText, countWords, fitTitle, mapHref, moment, placeDescription, placeFaq, placeHeading, placeIntro, placeTitle, publisherVars,
  roadDescription, roadFaq, roadHeading, roadIntro, roadKind, roadTitle, todayLabel, weekendLabel, weekendListDescription, weekendListTitle,
} from './text.mjs';

export const PAGE_TYPES = ['road', 'place', 'street', 'region', 'list', 'static'];

/** Content slug → URL and `data-list` value. Order = navigation order. */
export const LIST_ROUTES = [
  { slug: 'road-closures', path: '/road-closures/', list: 'closures', priority: 0.9, changefreq: 'hourly' },
  { slug: 'today', path: '/today/', list: 'today', priority: 0.9, changefreq: 'hourly' },
  { slug: 'tonight', path: '/tonight/', list: 'tonight', priority: 0.8, changefreq: 'hourly' },
  { slug: 'this-weekend', path: '/this-weekend/', list: 'weekend', priority: 0.9, changefreq: 'daily' },
  { slug: 'roads', path: '/roads/', list: 'roads', priority: 0.8, changefreq: 'weekly' },
  { slug: 'places', path: '/places/', list: 'places', priority: 0.7, changefreq: 'weekly' },
  { slug: 'areas', path: '/areas/', list: 'areas', priority: 0.7, changefreq: 'weekly' },
];

/** The lists prerendered from the registries; the others are live data. */
export const STATIC_LISTS = new Set(['roads', 'places', 'areas']);

const MAIN_STATIC = new Set(['about', 'faq', 'help']);

export const STATIC_ROUTES = ['about', 'faq', 'help', 'whats-new', 'data-sources', 'privacy', 'cookies', 'disclaimer', 'contact'].map((slug) => ({
  slug,
  path: `/${slug}/`,
  priority: MAIN_STATIC.has(slug) ? 0.5 : 0.3,
  changefreq: 'monthly',
}));

/**
 * The guides under /help/: written by hand, one `content/help-<name>.md` each, so the site has more
 * to read than the generated pages. Order = order on the /help/ page and in the sitemap.
 */
export const GUIDE_ROUTES = ['reading-a-roadworks-notice', 'diversions', 'overnight-and-weekend-closures', 'temporary-traffic-lights'].map((name) => ({
  slug: `help-${name}`,
  path: `/help/${name}/`,
  parent: { name: 'Help', href: '/help/' },
  priority: 0.5,
  changefreq: 'monthly',
}));

export const NOT_FOUND_SLUG = 'not-found';

/** Legal and contact pages keep their text whole: no ad between two of their sections. */
const NO_IN_ARTICLE_AD = new Set(['privacy', 'cookies', 'disclaimer', 'contact', NOT_FOUND_SLUG]);

const AREA_ZOOM = 10;
const PLACE_ZOOM = 13;
const MAX_RELATED_PLACES = 60;
const MAX_NEARBY_AREAS = 6;

/* ------------------------------------------------------------------------------------------ */
/* Loading                                                                                    */
/* ------------------------------------------------------------------------------------------ */

export function loadSite(webRoot) {
  return JSON.parse(readFileSync(join(webRoot, 'site.config.json'), 'utf8'));
}

/** `content/*.md` → Map<slug, {data, body}> (slug = front matter `slug` or file name). */
export function loadContent(webRoot, warn = console.warn) {
  const dir = join(webRoot, 'content');
  const map = new Map();
  if (!existsSync(dir)) {
    warn(`[gen-pages] folder ${dir} is missing: no text pages`);
    return map;
  }
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    try {
      const { data, body } = parseFrontMatter(readFileSync(join(dir, file), 'utf8'));
      map.set(data.slug || file.replace(/\.md$/, ''), { data, body, file });
    } catch (err) {
      warn(`[gen-pages] content/${file}: ${err.message}`);
    }
  }
  return map;
}

/* ------------------------------------------------------------------------------------------ */
/* Model                                                                                      */
/* ------------------------------------------------------------------------------------------ */

function groupBy(list, key) {
  const out = new Map();
  for (const x of list) {
    const k = key(x);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(x);
  }
  return out;
}

/** The normalised names that occur more than once (three Actons, two Ashfords). */
function sharedNames(names) {
  const counts = groupBy(names.map(normalizeName), (n) => n);
  return new Set([...counts].filter(([, list]) => list.length > 1).map(([n]) => n));
}

/** Every route of the site, before thin/quiet are decided; and the redirects of `same` places. */
function buildRoutes({ registries, content, streets, areaBySlug, warn }) {
  const routes = [];
  const redirects = [];
  for (const r of registries.roads) {
    routes.push({ type: 'road', path: `/road/${r.slug}/`, entity: r, sitemap: true, priority: r.type === 'M' ? 0.8 : 0.7, changefreq: 'daily' });
  }
  for (const a of registries.areas) {
    routes.push({ type: 'place', kind: 'gemeente', path: `/area/${a.slug}/`, entity: a, areaName: a.name, areaSlug: a.slug, sitemap: true, priority: 0.7, changefreq: 'daily' });
  }
  routes.push(...regionRoutes(registries.regions));
  for (const p of registries.places) {
    const area = areaBySlug.get(p.area);
    if (!area) continue;
    // The place that gives its area its name (Leeds in Leeds): the area page owns the name.
    if (p.same) redirects.push({ from: `/roadworks/${p.slug}/`, to: `/area/${area.slug}/` });
    if (!earnsPlacePage(p)) continue;
    routes.push({ type: 'place', kind: 'woonplaats', path: `/roadworks/${p.slug}/`, entity: p, areaName: area.name, areaSlug: area.slug, sitemap: true, priority: 0.6, changefreq: 'daily' });
  }
  routes.push(...streetRoutes(streets).map((s) => ({ ...s, sitemap: true, priority: 0.5, changefreq: 'daily' })));
  for (const l of LIST_ROUTES) {
    if (!content.has(l.slug)) warn(`[gen-pages] content/${l.slug}.md is missing: list page ${l.path} gets default text`);
    routes.push({ type: 'list', path: l.path, slug: l.slug, list: l.list, sitemap: true, priority: l.priority, changefreq: l.changefreq });
  }
  for (const s of [...STATIC_ROUTES, ...GUIDE_ROUTES]) {
    if (!content.has(s.slug)) {
      warn(`[gen-pages] content/${s.slug}.md is missing: page ${s.path} skipped`);
      continue;
    }
    routes.push({ type: 'static', path: s.path, slug: s.slug, parent: s.parent, sitemap: true, priority: s.priority, changefreq: s.changefreq });
  }
  routes.push({ type: 'static', path: '/404.html', slug: NOT_FOUND_SLUG, sitemap: false, outFile: '404.html', noindex: true });
  return { routes, redirects };
}

/**
 * `activity` (activity.mjs, from the live data) says which road and place pages have nothing to
 * show today; with `indexState` (index-state.mjs: last day with activity per path, from the
 * previous deploy) a page only becomes `thin` (noindex, follow, out of the sitemap) after 60 days
 * without anything. Until then it is `quiet`: still indexed, but without ads, because an ad next
 * to "nothing listed" is what an AdSense reviewer calls a page without content. Without activity
 * every page is indexable. `snapshotFor` (snapshot.mjs) gives pages their server-visible content.
 * `streets` (street-pages.mjs collectStreets) are the closed streets with a page of their own.
 * `indexRows` (index/all.json rows) give the road ↔ area links and the region tallies.
 */
export function buildModel({
  webRoot, staticDir, site: givenSite = null, registries: given = null, activity = null, indexState = null, indexStateFailed = false,
  snapshotFor = null, streets = [], indexRows = null, now = new Date(), warn = console.warn,
}) {
  const site = givenSite ?? loadSite(webRoot);
  const registries = given ?? loadRegistries({ staticDir, warn });
  const content = loadContent(webRoot, warn);
  const areaBySlug = new Map(registries.areas.map((a) => [a.slug, a]));
  const { routes, redirects } = buildRoutes({ registries, content, streets, areaBySlug, warn });

  // A motorway page answers "is the M25 closed?" also when the answer is no: never out of Google.
  const motorwaysAlways = registries.roads.filter((r) => r.type === 'M').map((r) => `/road/${r.slug}/`);
  const { thin, quiet, lastActive } = thinPaths({
    routes, activity, indexState, indexStateFailed, site, alsoAlways: motorwaysAlways, today: now.toISOString().slice(0, 10), areaCount: registries.areas.length, warn,
  });
  const pages = routes.map((p) => (thin.has(p.path) ? { ...p, thin: true, sitemap: false } : quiet.has(p.path) ? { ...p, quiet: true } : p));
  const placePages = pages.filter((p) => p.type === 'place' && p.kind === 'woonplaats');

  const counts = {
    roads: registries.roads.length,
    areas: registries.areas.length,
    places: placePages.length,
    regions: registries.regions.length,
    streets: streets.length,
    lists: pages.filter((p) => p.type === 'list').length,
    statics: pages.filter((p) => p.type === 'static').length,
    thin: pages.filter((p) => p.thin).length,
    quiet: pages.filter((p) => p.quiet).length,
    redirects: redirects.length,
  };

  const byPath = new Map(pages.map((p) => [p.path, p]));
  const regionByName = new Map(registries.regions.map((r) => [r.name, r]));
  return {
    site, now, buildIso: now.toISOString(), registries, content, pages, counts, redirects, lastActive, snapshotFor, byPath, warn,
    streets: streetIndex(streets),
    placesByArea: groupBy(placePages.map((p) => p.entity), (p) => p.area),
    areaBySlug,
    areaByKey: new Map(registries.areas.map((a) => [normalizeName(a.name), a])),
    placeByKey: new Map(placePages.map((p) => [`${normalizeName(p.areaName)}|${normalizeName(p.entity.name)}`, p.entity])),
    sharedPlaceNames: sharedNames(placePages.map((p) => p.entity.name)),
    roadByKey: new Map(registries.roads.map((r) => [roadKey(r.road), r])),
    roadLinks: indexRows ? buildRoadLinks(indexRows) : null,
    tallies: indexRows ? regionTallies(indexRows) : null,
    regionHrefOf: (name) => {
      const r = regionByName.get(name);
      return r && byPath.has(regionPath(r)) ? regionPath(r) : '';
    },
  };
}

/**
 * More than half of the areas without a single roadwork is broken data (a shifted column, a
 * source that died), not a quiet day. Then no page is marked thin or quiet.
 */
const MAX_THIN_AREA_SHARE = 0.5;

function believable(thinAreas, areaCount, warn) {
  if (areaCount === 0 || thinAreas / areaCount <= MAX_THIN_AREA_SHARE) return true;
  warn(`[gen-pages] ${thinAreas} of ${areaCount} areas would have no roadworks; that is broken data, not a quiet day: every page stays indexable`);
  return false;
}

/**
 * Which pages are thin, which are quiet (nothing today, so no ads), and the memory for the next
 * build. Without believable data nothing is thin or quiet and the memory is carried over
 * unchanged, so an outage never shortens a page's 60 days. When the previous memory exists but
 * could not be read, nothing is thin either; the memory then holds only today's active pages.
 */
function thinPaths({ routes, activity, indexState, indexStateFailed, site, alsoAlways = [], today, areaCount, warn }) {
  const carried = { thin: new Set(), quiet: new Set(), lastActive: indexState ?? new Map() };
  if (!activity) return carried;
  const candidates = routes.filter((p) => p.type === 'place' || p.type === 'road');
  const emptyAreas = candidates.filter((p) => p.kind === 'gemeente' && isThinPage(p, activity)).length;
  if (!believable(emptyAreas, areaCount, warn)) return carried;
  const alwaysIndex = new Set([...(Array.isArray(site.seo?.alwaysIndex) ? site.seo.alwaysIndex : []), ...alsoAlways]);
  const inactiveToday = (p) => isThinPage(p, activity);
  const quiet = new Set(candidates.filter(inactiveToday).map((p) => p.path));
  const decided = decideThin({ candidates, inactiveToday, previous: indexState, today, alwaysIndex });
  return indexStateFailed ? { thin: new Set(), quiet, lastActive: decided.lastActive } : { ...decided, quiet };
}

/** File name of the entity-page manifest at the site root (src/data/entity-pages.ts reads it). */
export const ENTITY_MANIFEST_FILE = 'entity-pages.json';

/**
 * Which road, place and area pages this build generates: the map links to /roadworks/<slug>/
 * only when the page exists, and resolves `?place=` back to a name. A place that redirects to its
 * area page (`same`) stays listed: its URL keeps working. `area` of a place is the area's name.
 */
export function buildEntityManifest(model) {
  const placeSlugs = new Set([...model.byPath.values()].filter((p) => p.type === 'place' && p.kind === 'woonplaats').map((p) => p.entity.slug));
  for (const r of model.redirects) placeSlugs.add(r.from.split('/')[2]);
  return {
    v: 1,
    roads: model.registries.roads.map((r) => r.slug),
    places: model.registries.places
      .filter((p) => placeSlugs.has(p.slug))
      .map((p) => ({ slug: p.slug, name: p.name, area: model.areaBySlug.get(p.area)?.name ?? null })),
    areas: model.registries.areas.map((a) => ({ slug: a.slug, name: a.name, region: a.region ?? null })),
  };
}

/** ≈ 30 representative pages for `--sample`. */
export function samplePages(model) {
  const pick = [];
  const want = ['/road/m25/', '/road/a1-m/', '/area/kent/', '/area/leeds/', '/roadworks/kings-lynn/', '/region/south-east/'];
  for (const path of want) if (model.byPath.has(path)) pick.push(model.byPath.get(path));
  pick.push(...model.pages.filter((p) => p.type === 'place' && p.kind === 'woonplaats' && !pick.includes(p)).slice(0, 3));
  pick.push(...model.pages.filter((p) => p.type === 'street').slice(0, 3));
  pick.push(...model.pages.filter((p) => p.type === 'list' || p.type === 'static'));
  return pick;
}

/* ------------------------------------------------------------------------------------------ */
/* Shared context                                                                             */
/* ------------------------------------------------------------------------------------------ */

function lookupPath(obj, path) {
  return path.split('.').reduce((cur, key) => (cur === null || cur === undefined ? undefined : cur[key]), obj);
}

/**
 * `{{site.contactEmail}}` etc. inside Markdown and front matter, inserted unescaped (the converter
 * escapes text). An unknown variable fails the build: a page must never go live with a hole in a
 * sentence or a stray "{{…}}".
 */
export function substituteVars(md, vars, source = 'content') {
  return String(md).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, path) => {
    const v = lookupPath(vars, path);
    if (v === undefined || v === null || typeof v === 'object') throw new Error(`[gen-pages] unknown variable ${whole} in ${source}`);
    return String(v);
  });
}

function jsonLd(graph) {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function breadcrumbLd(siteUrl, crumbs, current, path) {
  const items = [...crumbs.map((c) => ({ name: c.name, item: siteUrl + c.href })), { name: current, item: siteUrl + path }];
  return { '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.item })) };
}

function faqLd(items) {
  const text = (html) => String(html).replace(/<[^>]+>/g, '');
  return { '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: text(f.a) } })) };
}

/** `ca-pub-…` for the `google-adsense-account` meta when ads are on; '' otherwise. */
function adsenseAccount(site) {
  const client = site.ads?.enabled ? String(site.ads.adsenseClient ?? '') : '';
  return /^ca-pub-\d{10,20}$/.test(client) ? client : '';
}

function baseContext(model, page, { title, description, crumbs, current, ogType = 'website', extraLd = [] }) {
  const { site } = model;
  const siteUrl = String(site.url ?? '').replace(/\/+$/, '');
  const ogImage = site.ogImage ? (site.ogImage.startsWith('http') ? site.ogImage : siteUrl + site.ogImage) : '';
  return {
    site,
    pageType: page.type,
    path: page.path,
    title,
    ogTitle: title.replace(/\s*\|\s*[^|]+$/, ''),
    description,
    canonical: siteUrl + page.path,
    ogType,
    ogImage,
    robots: page.noindex ? 'noindex, nofollow' : page.thin ? 'noindex, follow' : 'index, follow, max-image-preview:large',
    adsenseAccount: adsenseAccount(site),
    adsOff: page.quiet === true,
    jsonld: jsonLd([breadcrumbLd(siteUrl, crumbs, current, page.path), ...extraLd]),
    crumbs,
    crumbCurrent: current,
    buildIso: model.buildIso,
    buildLabel: moment(Date.parse(model.buildIso)),
    year: new Date(model.buildIso).getUTCFullYear(),
    refreshMinutes: site.refreshMinutes ?? 20,
  };
}

/** The template fields of a snapshot; of `null` the empty ones. */
export function snapshotVarsOf(snap) {
  return {
    hasSnapshot: Boolean(snap),
    /** Notices now and in the next 30 days; null without data (then nothing is decided from it). */
    snapshotCount: snap && Number.isFinite(snap.count) ? snap.count : null,
    /** Works, closures and events among them: what lasts longer than a breakdown. */
    snapshotLasting: snap && Number.isFinite(snap.lasting) ? snap.lasting : null,
    snapshotAnswer: snap?.answerHtml ?? '',
    snapshotList: snap?.listHtml ?? '',
    hasQuestions: Boolean(snap?.questionsHtml),
    questionsHtml: snap?.questionsHtml ?? '',
    /** "What's happening in Leeds": the facts of the main closures (notice-facts.mjs). */
    factsHtml: snap?.factsHtml ?? '',
    /** "Is the M25 closed this weekend?" and its answer, for the line under the answer card. */
    weekendQ: snap?.weekend?.q ?? '',
    weekendA: snap?.weekend?.a ?? '',
  };
}

/**
 * The "nothing here" text, as HTML for a `data-empty` attribute: the page script shows it only
 * when the live data has nothing. As visible text in the HTML it read, to crawlers that run no
 * script, as a fact about pages that did have roadworks.
 */
function emptyHtml(strong, text, href, tail = '') {
  return `<p><strong>${escapeHtml(strong)}</strong> ${escapeHtml(text)} See <a href="${escapeHtml(href)}">the map</a> for the area around it${tail}.</p>`;
}

/**
 * The links of `list` whose page exists and is in Google: a row of links to pages that say
 * "nothing listed" (noindex) helps nobody, and a redirected place is not linked either.
 */
function inGoogle(model, list) {
  return list.filter((x) => {
    const target = model.byPath.get(x.href);
    return target !== undefined && target.thin !== true;
  });
}

/** No works now or in the next 30 days: no ads. Without a snapshot the index decides (`quiet`). */
function adsOffFor(page, snapVars) {
  return snapVars.snapshotLasting === null ? page.quiet === true : snapVars.snapshotLasting === 0;
}

/* ------------------------------------------------------------------------------------------ */
/* Roads                                                                                      */
/* ------------------------------------------------------------------------------------------ */

function relatedRoads(model, r) {
  const sameType = model.registries.roads.filter((o) => o !== r && o.type === r.type && model.byPath.get(`/road/${o.slug}/`)?.thin !== true);
  const n = Number(/\d+/.exec(r.road)?.[0] ?? 0);
  return sameType
    .map((o) => ({ o, d: Math.abs(Number(/\d+/.exec(o.road)?.[0] ?? 0) - n) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 12)
    .map(({ o }) => ({ road: o.road, href: `/road/${o.slug}/`, badgeClass: o.type.toLowerCase() }));
}

function roadContext(model, page) {
  const r = page.entity;
  const href = mapHref({ param: 'road', slug: r.slug });
  const snap = model.snapshotFor ? model.snapshotFor(page, { mapHref: href }) : null;
  const snapVars = snapshotVarsOf(snap);
  const along = placesAlongRoad(model, r.road);
  const areas = inGoogle(model, along.areas);
  const places = inGoogle(model, along.places);
  const quickLinks = roadQuickLinks({ areas, moreHref: areas.length > 0 ? '#along-title' : '' });
  const related = relatedRoads(model, r);
  const buildLabel = moment(Date.parse(model.buildIso));
  return {
    ...snapVars,
    emptyHtml: emptyHtml(`Nothing listed for the ${r.road}.`, `No current or planned closure or roadworks on the ${r.road} is listed at the moment.`, href),
    ...baseContext(model, page, {
      title: roadTitle(r.road),
      description: roadDescription(r.road, snap),
      crumbs: [{ name: 'Map', href: '/' }, { name: 'Roads', href: '/roads/' }],
      current: r.road,
      ogType: 'article',
    }),
    adsOff: adsOffFor(page, snapVars),
    road: r.road,
    slug: r.slug,
    roadType: r.type,
    badgeClass: r.type.toLowerCase(),
    kindLabel: roadKind(r.type),
    bbox: Array.isArray(snap?.bbox) ? snap.bbox.map((v) => Number(v).toFixed(4)).join(',') : '',
    heading: roadHeading(r.road),
    intro: roadIntro({ road: r.road, type: r.type, snap, areas }),
    faq: roadFaq({ road: r.road, snap, questions: snap?.questions ?? [], buildLabel }),
    related,
    hasRelated: related.length > 0,
    quickLinks,
    hasQuickLinks: quickLinks.length > 0,
    quickLinksTitle: `Along the ${r.road}`,
    alongAreas: areas,
    hasAlongAreas: areas.length > 0,
    alongPlaces: places,
    hasAlongPlaces: places.length > 0,
    hasAlong: areas.length + places.length > 0,
    mapHref: href,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Areas and places                                                                           */
/* ------------------------------------------------------------------------------------------ */

function relatedOfPlace(model, page) {
  const isArea = page.kind === 'gemeente';
  const own = model.placesByArea.get(isArea ? page.entity.slug : page.areaSlug) ?? [];
  const places = own
    .filter((p) => p !== page.entity)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
    .slice(0, MAX_RELATED_PLACES)
    .map((p) => ({ name: p.name, href: `/roadworks/${p.slug}/` }));
  const area = isArea ? page.entity : model.areaBySlug.get(page.areaSlug);
  const centre = area?.bbox ? { lon: (area.bbox[0] + area.bbox[2]) / 2, lat: (area.bbox[1] + area.bbox[3]) / 2 } : null;
  const withCentre = model.registries.areas.filter((a) => a.bbox).map((a) => ({ a, lon: (a.bbox[0] + a.bbox[2]) / 2, lat: (a.bbox[1] + a.bbox[3]) / 2 }));
  const self = withCentre.find((x) => x.a === area);
  const nearby = isArea && centre && self
    ? nearestByCentroid(self, withCentre, MAX_NEARBY_AREAS).map((x) => ({ name: x.a.name, href: `/area/${x.a.slug}/` }))
    : area ? [{ name: area.name, href: `/area/${area.slug}/` }] : [];
  return { places, areas: nearby };
}

function placeContext(model, page) {
  const p = page.entity;
  const isArea = page.kind === 'gemeente';
  const area = isArea ? p : model.areaBySlug.get(page.areaSlug);
  const region = area?.region ?? '';
  const regionHref = model.regionHrefOf(region);
  const centre = isArea && p.bbox ? [(p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2] : [p.lon, p.lat];
  const href = mapHref({ param: isArea ? 'area' : 'place', slug: p.slug, lon: centre[0], lat: centre[1], zoom: isArea ? AREA_ZOOM : PLACE_ZOOM });
  const snap = model.snapshotFor ? model.snapshotFor(page, { mapHref: href }) : null;
  const snapVars = snapshotVarsOf(snap);
  const crumbs = [{ name: 'Map', href: '/' }, regionHref ? { name: region, href: regionHref } : { name: 'Areas', href: '/areas/' }];
  if (!isArea && area) crumbs.push({ name: area.name, href: `/area/${area.slug}/` });
  const related = relatedOfPlace(model, page);
  const nearbyRoads = inGoogle(model, roadsThroughPlace(model, page));
  const closedStreets = streetLinks(model, page);
  const areaHref = area ? `/area/${area.slug}/` : '/areas/';
  const quickPlaces = (isArea ? related.places : related.areas).filter((x) => model.byPath.get(x.href)?.thin !== true);
  const moreBelow = nearbyRoads.length > MAX_QUICK_ROADS || related.places.length > 0 || closedStreets.length > 0;
  const quickLinks = placeQuickLinks({ roads: nearbyRoads, places: quickPlaces, moreHref: moreBelow ? '#related-title' : '' });
  const minor = snap?.minor ?? null;
  const buildLabel = moment(Date.parse(model.buildIso));
  const where = isArea ? p.name : `${p.name}, ${area?.name ?? ''}`;
  return {
    ...snapVars,
    emptyHtml: emptyHtml(`Nothing listed for ${p.name}.`, `No current or planned closure or roadworks with traffic management is listed in ${p.name} at the moment.`, href, isArea ? '' : ` or the <a href="${escapeHtml(areaHref)}">${escapeHtml(area?.name ?? '')} page</a>`),
    ...baseContext(model, page, {
      title: isArea ? areaTitle(p.name) : placeTitle(p.name, area?.name ?? '', model.sharedPlaceNames?.has(normalizeName(p.name)) ?? false),
      description: placeDescription({ name: p.name, areaName: area?.name ?? '', kind: page.kind, snap, minorCount: minor?.count ?? 0 }),
      crumbs,
      current: p.name,
      ogType: 'article',
    }),
    adsOff: adsOffFor(page, snapVars),
    kind: page.kind,
    isArea,
    name: p.name,
    slug: p.slug,
    heading: placeHeading(p.name),
    kicker: isArea ? `Council area · ${region}` : `${area?.name ?? ''} · ${region}`,
    area: area?.name ?? '',
    areaSlug: area?.slug ?? '',
    areaHref,
    region,
    regionCode: area?.regionCode ?? '',
    lon: Number(centre[0]).toFixed(5),
    lat: Number(centre[1]).toFixed(5),
    intro: placeIntro({ name: p.name, kind: page.kind, area: area?.name ?? '', areaHref, region, snap, minor, places: isArea ? model.placesByArea.get(p.slug) ?? [] : [], roads: nearbyRoads }),
    faq: placeFaq({ name: p.name, snap, questions: snap?.questions ?? [], buildLabel }),
    hasMinor: Boolean(minor && minor.count > 0),
    minorHtml: minor?.html ?? '',
    minorTitle: `Smaller works in ${p.name}`,
    minorLead: minor && minor.count > 0 ? `${countWords(minor.count, 'job', 'jobs')} by utility companies and the council that ${minor.count === 1 ? 'stays' : 'stay'} off the road or ${minor.count === 1 ? 'takes' : 'take'} up only part of it, without lights or a closure. They can still narrow a pavement or a lane.` : '',
    quickLinks,
    hasQuickLinks: quickLinks.length > 0,
    quickLinksTitle: 'Also nearby',
    relatedPlaces: related.places,
    hasRelatedPlaces: related.places.length > 0,
    relatedPlacesTitle: isArea ? `Towns in ${p.name}` : `Other towns in ${area?.name ?? ''}`,
    relatedAreas: related.areas,
    hasRelatedAreas: related.areas.length > 0,
    relatedAreasTitle: isArea ? 'Neighbouring areas' : 'Council area',
    nearbyRoads,
    hasNearbyRoads: nearbyRoads.length > 0,
    nearbyRoadsTitle: `Roads with works in ${p.name}`,
    closedStreets,
    hasClosedStreets: closedStreets.length > 0,
    closedStreetsTitle: `Streets closed for two weeks or longer in ${where}`,
    mapHref: href,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Lists and text pages                                                                       */
/* ------------------------------------------------------------------------------------------ */

const LIST_DEFAULTS = {
  heading: 'Overview',
  kicker: 'Overview',
  lead: '',
  emptyTitle: 'Nothing listed.',
  emptyText: 'None of the sources lists anything right now, or the data could not be loaded.',
};

/** The variables content may use (docs/web-port.md); anything else fails the build. */
function contentVars(model) {
  const ms = Date.parse(model.buildIso);
  return {
    site: model.site,
    year: new Date(model.buildIso).getUTCFullYear(),
    refreshMinutes: model.site.refreshMinutes ?? 20,
    publisher: publisherVars(model.site.owner, model.site.name),
    todayLabel: todayLabel(ms),
    weekendLabel: weekendLabel(ms),
  };
}

function prerenderedList(model, list) {
  if (list === 'roads') return renderRoadsList(model.registries.roads);
  if (list === 'places') return renderPlacesList({ regions: model.registries.regions, areas: model.registries.areas, placesByArea: model.placesByArea });
  if (list === 'areas') return renderAreasList({ regions: model.registries.regions, areas: model.registries.areas });
  return '';
}

function staticListSummary(model, list) {
  if (list === 'roads') return `${countWords(model.counts.roads, 'road', 'roads')} with a page of their own`;
  if (list === 'places') return `${countWords(model.counts.places, 'town or village', 'towns and villages')} in ${countWords(model.counts.areas, 'council area', 'council areas')}`;
  return `${countWords(model.counts.areas, 'council area', 'council areas')} in ${countWords(model.counts.regions, 'region', 'regions')}`;
}

function listContext(model, page) {
  const entry = model.content.get(page.slug);
  const data = { ...LIST_DEFAULTS, ...(entry?.data ?? {}) };
  const vars = contentVars(model);
  const source = `content/${page.slug}.md`;
  const body = entry ? markdownToHtml(substituteVars(entry.body, vars, source), { headingOffset: 0 }) : '';
  const isStatic = STATIC_LISTS.has(page.list);
  const prerendered = isStatic ? prerenderedList(model, page.list) : '';
  const snap = !isStatic && model.snapshotFor ? model.snapshotFor(page, { mapHref: '/' }) : null;
  // No " | Roadworks England" on list titles: they are written to fit 60 characters, and Google
  // adds the site name itself. The weekend page names its closed motorways when the data has them.
  const weekend = page.list === 'weekend' ? snap?.motorways : null;
  const title = weekendListTitle(weekend, vars.weekendLabel) || (data.title ? substituteVars(data.title, vars, source) : `${data.heading} | ${model.site.name}`);
  const description = weekendListDescription(weekend, vars.weekendLabel, snap?.asOf) ||
    clampText(data.description ? substituteVars(data.description, vars, source) : stripMarkdown(data.lead || data.heading), 158);
  return {
    ...baseContext(model, page, { title, description, crumbs: [{ name: 'Map', href: '/' }], current: data.heading }),
    list: page.list,
    slug: page.slug,
    heading: data.heading,
    kicker: data.kicker,
    lead: substituteVars(String(data.lead ?? ''), vars, source),
    summaryFallback: snap ? snap.summary : isStatic ? staticListSummary(model, page.list) : 'Loading the latest roadworks…',
    hasSnapshot: Boolean(snap),
    snapshotList: snap?.listHtml ?? '',
    // The motorways in one sentence under the heading of the window pages; the page script refreshes it.
    hasListAnswer: page.list === 'today' || page.list === 'tonight' || page.list === 'weekend',
    listAnswer: snap?.motorwayAnswer ?? '',
    emptyHtml: `<p><strong>${escapeHtml(substituteVars(data.emptyTitle, vars, source))}</strong> ${escapeHtml(substituteVars(data.emptyText, vars, source))} <a href="/">See the map</a> for the full picture.</p>`,
    body,
    hasBody: body.trim() !== '',
    prerendered,
    hasPrerendered: prerendered !== '',
    isLive: !isStatic,
  };
}

/** Article markup for a guide: who wrote it and when, which a generated page cannot claim. */
function guideLd(model, page, { heading, description, published, updated }) {
  const siteUrl = String(model.site.url ?? '').replace(/\/+$/, '');
  const owner = String(model.site.owner?.name ?? '').trim();
  const org = { '@type': 'Organization', name: model.site.longName, url: `${siteUrl}/` };
  return {
    '@type': 'Article',
    headline: heading,
    description,
    inLanguage: 'en-GB',
    mainEntityOfPage: siteUrl + page.path,
    ...(published ? { datePublished: published } : {}),
    ...(updated ? { dateModified: updated } : {}),
    author: owner ? { '@type': 'Person', name: owner } : org,
    publisher: org,
  };
}

function staticContext(model, page) {
  const entry = model.content.get(page.slug);
  const data = entry?.data ?? {};
  const vars = contentVars(model);
  const source = `content/${entry?.file ?? page.slug}`;
  const bodyMd = entry ? substituteVars(entry.body, vars, source) : '';
  const isFaq = data.layout === 'faq';
  const extraLd = [];
  if (isFaq) {
    const { sections } = splitSections(bodyMd, 2);
    const items = sections.filter((s) => s.body).map((s) => ({ q: stripMarkdown(s.heading), a: markdownToHtml(s.body, { headingIds: false }) }));
    if (items.length) extraLd.push(faqLd(items));
  }
  const heading = data.heading ?? page.slug;
  const own = data.title ? substituteVars(data.title, vars, source) : heading;
  const title = fitTitle(`${own} | ${model.site.name}`, own);
  const updated = data.updated ? String(data.updated) : '';
  const description = clampText(data.description ? substituteVars(data.description, vars, source) : stripMarkdown(data.lead || heading), 158);
  if (page.parent) extraLd.push(guideLd(model, page, { heading, description, published: data.published ? String(data.published) : updated, updated }));
  const html = markdownToHtml(bodyMd);
  return {
    ...baseContext(model, page, {
      title,
      description,
      crumbs: [{ name: 'Map', href: '/' }, ...(page.parent ? [page.parent] : [])],
      current: heading,
      ogType: 'article',
      extraLd,
    }),
    slug: page.slug,
    heading,
    kicker: data.kicker ?? '',
    lead: substituteVars(String(data.lead ?? ''), vars, source),
    updated,
    updatedLabel: updated ? dateLabelOf(updated) : '',
    // A guide shows who wrote it (the same name as its Article JSON-LD author); without an owner name, nothing.
    author: page.parent && String(model.site.owner?.name ?? '').trim() ? String(model.site.owner.name).trim() : '',
    body: NO_IN_ARTICLE_AD.has(page.slug) ? html : withInArticleAd(html),
    isFaq,
    isNotFound: page.slug === NOT_FOUND_SLUG,
  };
}

/** "15 December 2026" of a `YYYY-MM-DD` front-matter date. */
function dateLabelOf(day) {
  const ms = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(ms)) return day;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }).format(ms);
}

export function pageContext(page, model) {
  switch (page.type) {
    case 'road':
      return roadContext(model, page);
    case 'place':
      return placeContext(model, page);
    case 'region':
      return regionContext(model, page, { base: baseContext, snapshotVarsOf });
    case 'street':
      return streetContext(model, page, { base: baseContext, snapshotVarsOf });
    case 'list':
      return listContext(model, page);
    case 'static':
      return staticContext(model, page);
    default:
      throw new Error(`Unknown page type ${page.type}`);
  }
}

/**
 * Ad slots without a unit id in site.config.json `ads.slots` render no container at all: an empty
 * box would hold space for an ad that never comes. Auto ads (the AdSense script after `load`) do
 * not need these boxes. A row left without slots goes too.
 */
export function stripEmptyAdSlots(html, slots) {
  const filled = (name) => typeof slots?.[name] === 'string' && slots[name].trim() !== '';
  const out = html.replace(/<div class="ad-slot[^"]*"[^>]*\sdata-ad-slot="([a-z]+)"[^>]*><\/div>/g, (whole, name) => (filled(name) ? whole : ''));
  return out.replace(/<div class="ad-row">\s*<\/div>/g, '');
}

/** Render a page with the compiled templates (`type → fn`). */
export function renderPage(page, model, templates) {
  const tpl = templates[page.type];
  if (!tpl) throw new Error(`Template for ${page.type} is missing`);
  return protectEmails(stripEmptyAdSlots(tpl(pageContext(page, model)), model.site.ads?.slots));
}

/** Synthetic 404 page (also used by the dev plugin for unknown slugs). */
export function notFoundPage(model, requestedPath = '') {
  const page = model.byPath.get('/404.html');
  return { ...page, requestedPath };
}

/** Output file path (relative to the dist root) for a page. */
export function outFileFor(page) {
  if (page.outFile) return page.outFile;
  return `${page.path.replace(/^\//, '')}index.html`;
}

export { escapeHtml };
