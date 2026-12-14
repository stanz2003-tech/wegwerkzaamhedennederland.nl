/**
 * The short row of links right under the answer on road, area and place pages.
 *
 * Measured on the Dutch sister site on a phone (375 × 812), 23 Nov 2026: the first link to another
 * text page stood 5 to 9 screens down, under the list, the questions and the FAQ. Almost nobody got
 * there, so almost nobody went from one page to the next. The complete blocks at the bottom stay;
 * this row repeats the few links a reader most likely wants next, where the reader is:
 *   - a place or area: the roads with works in it, then its area or its towns;
 *   - a road: the areas where it has works.
 * Short on purpose: at most two lines of chips on a phone. The last link jumps to the full block.
 *
 * Pure: the callers (pages.mjs) pass links to pages that exist.
 */

/** Road badges in the row: one line of them on a 375 px phone. */
export const MAX_QUICK_ROADS = 4;
/** Links in the row, the jump to the full block included: two lines on a phone. */
export const MAX_QUICK_LINKS = 6;
/** Areas in the row of a road page. */
export const MAX_QUICK_AREAS = 4;

const roadLink = (r) => ({ name: r.road, href: r.href, cls: `badge badge--${r.badgeClass}` });
const placeLink = (a) => ({ name: a.name, href: a.href, cls: 'chip chip--area' });
const moreLink = (name, href) => ({ name, href, cls: 'chip chip--more' });

/**
 * The row of an area or place page. `roads`: `{ road, href, badgeClass }`, most important first;
 * `places`: `{ name, href }` (the area of a place, the towns of an area); `moreHref`: the block
 * further down that holds everything, '' when the row already shows all there is.
 */
export function placeQuickLinks({ roads, places, moreHref }) {
  const roadLinks = roads.slice(0, MAX_QUICK_ROADS).map(roadLink);
  const room = MAX_QUICK_LINKS - roadLinks.length - (moreHref ? 1 : 0);
  const links = [...roadLinks, ...places.slice(0, Math.max(0, room)).map(placeLink)];
  if (links.length === 0) return [];
  return moreHref ? [...links, moreLink('More nearby', moreHref)] : links;
}

/** The row of a road page. `areas`: `{ name, href }`, the most important first. */
export function roadQuickLinks({ areas, moreHref }) {
  const links = areas.slice(0, MAX_QUICK_AREAS).map(placeLink);
  if (links.length === 0) return [];
  return moreHref ? [...links, moreLink('All areas along the road', moreHref)] : links;
}
