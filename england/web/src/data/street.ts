/**
 * A page per closed street: "/street/sheffield/london-road/" answers "Is London Road in Sheffield
 * closed?" (docs/spec.md, page types). On the Dutch sister site, searches that name a street
 * landed on an area page with dozens of notices, far down the results; a street page answers
 * them directly.
 *
 * The rules of which notice belongs to which street live here, shared by the build
 * (scripts/lib/street-pages.mjs) and the page (pages/street.ts), so the two never disagree.
 * The street is the one of the permit or TfL disruption (`ItemDetail.street`). A notice only
 * counts when its own title or description names the street too: Street Manager titles are
 * "<street>, <place>" ("Wyle Cop, Shrewsbury"). Pure, no DOM.
 */
import { normalizeText } from './filter';
import type { EntityItem, ItemProperties } from './types';
import { slugify } from './types';
import { isFootpathOnly } from './verdict';

/**
 * A closure shorter than this gets no page of its own: it stays on the page of its place. Two
 * weeks, because a new page needs days to reach Google: the page of a one-week closure would be
 * gone again before anyone found it.
 */
export const STREET_MIN_CLOSURE_DAYS = 14;

const DAY_MS = 86_400_000;

/** Categories that stay for a while; an incident never shows on a street page. */
const LASTING: ReadonlySet<string> = new Set(['werk', 'afsluiting', 'evenement', 'overig']);

/**
 * Categories that can earn a street its page. An event cannot: a weekly market closes its street
 * a few hours a week for years, and nobody asks whether that street "is closed".
 */
const EARNING: ReadonlySet<string> = new Set(['werk', 'afsluiting']);

/** The street of a notice without a road number; null when it has none. */
export function streetOf(it: Pick<EntityItem, 'f' | 'd'>): string | null {
  if (it.f.properties.road) return null;
  const street = typeof it.d?.street === 'string' ? it.d.street.trim() : '';
  return street === '' ? null : street;
}

/** Letters and digits only, lower case: "St. John's Road" and "st johns road" compare equal. */
function squash(s: string): string {
  return normalizeText(s).replace(/[^a-z0-9]+/g, ' ').trim();
}

/** The street as a key: two spellings of one street name give the same key. */
export function streetKey(street: string): string {
  return squash(street);
}

/** True when the notice's title or description names this street as whole words. */
export function namesStreet(it: Pick<EntityItem, 'f' | 'd'>, street: string): boolean {
  const needle = squash(street);
  if (needle === '') return false;
  const text = ` ${squash(`${it.f.properties.title} ${it.d?.desc ?? ''}`)} `;
  return text.includes(` ${needle} `);
}

/**
 * Closed for drivers: the whole street or one direction, and not for other road users only. A
 * closed footpath (`veh: ['pedestrian']`, Street Manager "Footpath 47") never counts: it does not
 * close the street to a car.
 */
export function isCarClosure(p: Pick<ItemProperties, 'imp' | 'veh'>): boolean {
  if (p.imp !== 'dicht' && p.imp !== 'rijbaan') return false;
  if (isFootpathOnly(p.veh)) return false;
  return p.veh === undefined || p.veh === null || p.veh.includes('car');
}

/** The notices a street page shows: lasting ones on this street in this place. */
export function onStreet(street: string, woonplaats: string): (it: Pick<EntityItem, 'f' | 'd'>) => boolean {
  const s = squash(street);
  const w = normalizeText(woonplaats);
  return (it) => {
    const p = it.f.properties;
    const own = streetOf(it);
    if (own === null || squash(own) !== s) return false;
    if (typeof p.woonplaats !== 'string' || normalizeText(p.woonplaats) !== w) return false;
    return LASTING.has(p.cat) && namesStreet(it, street);
  };
}

/**
 * True when this notice earns its street a page: works or a closure, closed for drivers, for at
 * least `STREET_MIN_CLOSURE_DAYS` from start to end (or without an end), and not over yet.
 */
export function earnsStreetPage(p: Pick<ItemProperties, 'cat' | 'imp' | 'veh' | 'start' | 'end' | 'per'>, now: number): boolean {
  if (!EARNING.has(p.cat) || !isCarClosure(p)) return false;
  // A measure with gaps (overnight blocks) carries the heaviest verdict of its whole span: "closed"
  // may be two nights out of three weeks. It shows on a street page, but the promise "closed for
  // two weeks or longer" has to come from a notice that is closed throughout.
  if (p.per === true) return false;
  const start = Date.parse(p.start);
  if (!Number.isFinite(start)) return false;
  if (p.end === undefined || p.end === null) return true;
  const end = Date.parse(p.end);
  if (!Number.isFinite(end) || end <= now) return false;
  return end - start >= STREET_MIN_CLOSURE_DAYS * DAY_MS;
}

/**
 * The street as it reads in a sentence. English street names take no article ("London Road is
 * closed", "Is Wyle Cop closed?"), so this is the name itself. Kept so the build and the pages
 * have one place to ask.
 */
export function streetWithArticle(name: string): string {
  return name;
}

/**
 * The slug of a street within its place: "london-road". The page is /street/<place>/<street>/
 * (routes.ts `streetPath(placeSlug, streetSlug)`), so the place is not part of the slug.
 */
export function streetSlug(street: string): string {
  return slugify(street);
}
