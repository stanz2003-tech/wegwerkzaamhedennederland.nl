/**
 * A page per closed street (2026-12-04): "/straat/nedereindseweg-utrecht/" answers "Is de
 * Nedereindseweg in Utrecht afgesloten?". Search Console, 28 days to 3 December: the searches that
 * name a street ("nedereindseweg nieuwegein afgesloten", "rijksweg voorthuizen afgesloten") land on
 * a gemeente page with up to 80 meldingen, at position 5.3 on average.
 *
 * The rules of which melding belongs to which street live here, shared by the build
 * (scripts/lib/street-pages.mjs) and the page (pages/street.ts), so the two never disagree.
 * The street is the geocoded one (`ItemDetail.street`, the road nearest the melding's midpoint).
 * That can be the cross street of a junction, so a melding only counts when its own text names the
 * street too. Pure, no DOM.
 */
import { normalizeText } from './filter';
import type { EntityItem, ItemDetail, ItemProperties } from './types';
import { slugify } from './types';

/**
 * A closure shorter than this gets no page of its own: it stays on the page of its place. A new
 * page needs days to reach Google: the page of a one-week closure would be gone again before
 * anyone found it. On 2026-12-04: 1,747 streets at 7 days, 1,569 at 14 (1,466 without the ones
 * that are only closed in blocks). Raised from 14 to 30 days on 2026-12-19 to cut the churn of
 * pages that appear and vanish within weeks: on 17 December Search Console mailed about the 404s
 * of street pages whose closure had ended (since then those redirect, scripts/lib/street-redirects.mjs).
 */
export const STREET_MIN_CLOSURE_DAYS = 30;

const DAY_MS = 86_400_000;

/** Categories that stay for a while; a queue or an incident never shows on a street page. */
const LASTING: ReadonlySet<string> = new Set(['werk', 'afsluiting', 'evenement', 'overig']);

/**
 * Categories that can earn a street its page. An event cannot: a weekly market ("Markt Florijnburg
 * iedere dinsdag", two years from start to end) is one melding that closes the street a few hours
 * a week, and nobody asks whether that street "is afgesloten".
 */
const EARNING: ReadonlySet<string> = new Set(['werk', 'afsluiting']);

const ROAD_NUMBER_NAME_RE =
  /^(?:(?:rijksweg|autosnelweg|autoweg|provinciale ?weg)[\s-]+(?:RW\s+)?[AN][\s-]?\d{1,3}\b.*|[AN]\s?\d{1,3}(?:\s+rijksweg)?|rijksweg\s+(?:nr\.?\s+)?\d{1,3})$/i;

/**
 * "A12", "Rijksweg A37", "Rijksweg 58", "Provincialeweg N215": what the geocoder calls the spot of a local report
 * next to a numbered road. Not a street name, and not the road the report is about. The same rule
 * as pipeline/src/title.js, which titles such a report "Weg bij de A12".
 */
export function isRoadNumberName(name: string): boolean {
  return ROAD_NUMBER_NAME_RE.test(name.trim());
}

/** A melding as a page holds it; an item of the live file can come without its detail. */
export type StreetItem = Pick<EntityItem, 'f'> & { d?: EntityItem['d'] | null };

/** The geocoded street of a melding without a road number; null when it has none. */
export function streetOf(it: StreetItem): string | null {
  if (it.f.properties.road) return null;
  const street = typeof it.d?.street === 'string' ? it.d.street.trim() : '';
  return street === '' || isRoadNumberName(street) ? null : street;
}

/** Letters and digits only, lower case: "Burg. Van Holthelaan" and "burg van holthelaan" compare equal. */
function squash(s: string): string {
  return normalizeText(s).replace(/[^a-z0-9]+/g, ' ').trim();
}

/** The street as a key: two spellings of one street name give the same key. */
export function streetKey(street: string): string {
  return squash(street);
}

/** What `namesStreet` reads of a melding: its title and its description. */
export interface StreetText {
  f: { properties: Pick<ItemProperties, 'title'> };
  d?: Pick<ItemDetail, 'desc'> | null;
}

/** True when the melding's title or description names this street as whole words. */
export function namesStreet(it: StreetText, street: string): boolean {
  const needle = squash(street);
  if (needle === '') return false;
  const text = ` ${squash(`${it.f.properties.title} ${it.d?.desc ?? ''}`)} `;
  return text.includes(` ${needle} `);
}

/** Closed for cars: the whole street or one direction, and not for cyclists or lorries only. */
export function isCarClosure(p: Pick<ItemProperties, 'imp' | 'veh'>): boolean {
  if (p.imp !== 'dicht' && p.imp !== 'rijbaan') return false;
  return p.veh === undefined || p.veh === null || p.veh.includes('car');
}

/** The meldingen a street page shows: lasting ones on this street in this woonplaats. */
export function onStreet(street: string, woonplaats: string): (it: StreetItem) => boolean {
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
 * True when this melding earns its street a page: works or a closure, closed for cars, for at
 * least `STREET_MIN_CLOSURE_DAYS` from start to end (or without an end), and not over yet.
 */
export function earnsStreetPage(p: Pick<ItemProperties, 'cat' | 'imp' | 'veh' | 'start' | 'end' | 'per'>, now: number): boolean {
  if (!EARNING.has(p.cat) || !isCarClosure(p)) return false;
  // A measure that varies over time (nightly blocks, phases) carries the heaviest verdict of its
  // whole timeline: "dicht" may be two nights out of three weeks. It shows on a street page, but
  // the promise "closed for 30 days or longer" has to come from a melding that is closed throughout.
  if (p.per === true) return false;
  const start = Date.parse(p.start);
  if (!Number.isFinite(start)) return false;
  if (p.end === undefined || p.end === null) return true;
  const end = Date.parse(p.end);
  if (!Number.isFinite(end) || end <= now) return false;
  return end - start >= STREET_MIN_CLOSURE_DAYS * DAY_MS;
}

const DE = /(straat|straatweg|weg|laan|dijk|dyk|kade|kaai|singel|gracht|steeg|dreef|baan|allee|boulevard|wal|markt|brug|tunnel|ring|vaart|haven|wetering|zijde|dam|wei|lei|rotonde|sluis)$/;
const HET = /(plein|pad|plantsoen|park|erf|veld|eind|einde)$/;

/**
 * The street as it reads in a sentence: "de Nedereindseweg", "het Koningsplein". A name without a
 * street word ("Peperbos", "Lekdijk Oost") gets no article: a guessed one reads worse than none.
 */
export function streetWithArticle(name: string): string {
  const last = normalizeText(name).split(/[\s.'-]+/).filter(Boolean).pop() ?? '';
  if (HET.test(last)) return `het ${name}`;
  if (DE.test(last)) return `de ${name}`;
  return name;
}

/** "/straat/nedereindseweg-utrecht/": the street and the slug of its woonplaats page. */
export function streetSlug(street: string, placeSlug: string): string {
  return `${slugify(street)}-${placeSlug}`;
}
