/**
 * Every URL path of the site, in one place (england/docs/spec.md §7). The page generator
 * (scripts/) and the app (src/) both build links from here, so a path can never differ between
 * the page that exists and the link that points to it. Paths end in a slash, as Cloudflare Pages
 * serves them. Slugs come from the registries (pipeline/static/*.json) and are never re-slugged.
 *
 * Contract names stay Dutch inside the data (`gemeente` = area, `woonplaats` = place); the
 * addresses a visitor sees are English.
 */

/** `/roadworks/<place>/`: a town or village (contract: woonplaats). */
export const placePath = (slug: string): string => `/roadworks/${slug}/`;

/** `/area/<area>/`: a county or unitary authority (contract: gemeente). */
export const areaPath = (slug: string): string => `/area/${slug}/`;

/** `/road/<road>/`: a motorway, trunk A road, TfL corridor or busy council A road. */
export const roadPath = (slug: string): string => `/road/${slug}/`;

/** `/street/<place>/<street>/`: a street closed for 14 days or longer. */
export const streetPath = (placeSlug: string, streetSlug: string): string => `/street/${placeSlug}/${streetSlug}/`;

/** `/region/<region>/`: one of the nine English regions, the navigation layer above the areas. */
export const regionPath = (slug: string): string => `/region/${slug}/`;

/** `/help/<guide>/`: one of the guides. */
export const guidePath = (slug: string): string => `/help/${slug}/`;

/** Fixed pages. */
export const PATHS = {
  home: '/',
  roadClosures: '/road-closures/',
  today: '/today/',
  tonight: '/tonight/',
  thisWeekend: '/this-weekend/',
  roads: '/roads/',
  places: '/places/',
  areas: '/areas/',
  help: '/help/',
  faq: '/faq/',
  whatsNew: '/whats-new/',
  about: '/about/',
  contact: '/contact/',
  privacy: '/privacy/',
  cookies: '/cookies/',
  disclaimer: '/disclaimer/',
  dataSources: '/data-sources/',
} as const;

/**
 * Query parameters of the map (spec §7: all English). The Dutch site's names are given for
 * whoever ports a change from it. Unchanged: `z`, `c`, `id`, `q`, `v`, `cat`, `t`.
 */
export const MAP_PARAMS = {
  /** `?place=<slug>` (Dutch `plaats`): centre the map on a place and list what is there. */
  place: 'place',
  /** `?area=<slug>` (Dutch `gemeente`): the same for an area. */
  area: 'area',
  /** `?road=<slug>` (Dutch `weg`): road mode, one road highlighted. */
  road: 'road',
  /** `?from=` and `?to=` (Dutch `van`, `naar`): the two ends of a planned route. */
  from: 'from',
  to: 'to',
  /** `?day=<yyyy-mm-dd>` and `?part=` (Dutch `dag`, `deel`): the map for another day or part of it. */
  day: 'day',
  part: 'part',
} as const;

/** The first path segment of each page type, for code that reads a path back. */
export const PAGE_PREFIX = {
  place: 'roadworks',
  area: 'area',
  road: 'road',
  street: 'street',
  region: 'region',
  help: 'help',
} as const;
