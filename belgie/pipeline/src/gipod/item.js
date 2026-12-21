/**
 * GIPOD hindrance → item of the data contract (`web/src/data/types.ts`, belgie/README.md "GIPOD →
 * item"). Two steps, because the street comes from the geocoder: `buildDraft` decides whether a
 * hindrance is published and fills everything GIPOD itself says; `finalizeDraft` adds street,
 * place and title.
 */

import { toMinuteIso, windowState } from '../../../../pipeline/src/time.js';
import { roundLine, simplifyRing } from '../geo/simplify.js';
import { cleanText, isPersonalNote, joinParagraphs, titleCase, truncateTitle } from '../text.js';
import { detourOf } from './detour.js';
import { drawnZones, labelsOf } from './group.js';
import { CONSEQUENCE_RULES } from './taxonomy.js';
import { verdictOf } from './verdict.js';

export const ID_PREFIX = 'GIPOD_';
export const SOURCE_FALLBACK = 'GIPOD';
export const ROAD_TYPE_LOCAL = 'lokaal';
/** A hindrance is drawn with at most this many zone outlines (largest first) … */
export const MAX_RINGS = 12;
/** … and this many points in total; outlines are coarsened until they fit. */
export const MAX_POINTS = 120;
const COARSER_TOLERANCES_M = [6, 12, 25, 50, 100];
const FALLBACK_TITLE = 'Hinder';
/** A first line shorter than this is a tag, not a title. */
const MIN_TITLE_CHARS = 12;
/** [west, south, east, north] around Flanders; a centre outside it is a drawing mistake. */
const FLANDERS_BBOX = [2.5, 50.65, 5.95, 51.55];

/**
 * Stad Gent files thousands of permits (terraces, bins, scaffolds, and real road works) with one
 * fixed consequence and the zone type as description: nothing in the row says what happens to
 * traffic. Seen 2026-12-07: 7,191 zone rows.
 */
export const PLACEHOLDER_LABEL = 'Vermindering van rijstroken';
const PLACEHOLDER_DESCRIPTIONS = new Set(['', 'hinderzone', 'werfzone']);
const LABEL_ORDER = new Map(Object.keys(CONSEQUENCE_RULES).map((label, index) => [label, index]));
/** "9700 Oudenaarde, Ronseweg 5: Wegeniswerk": postcode, place, street, house number, what. */
const ADDRESS = /^\d{4} [^,:]{2,40}, ([^:,\d()]{3,60}?)(?:\s+\d[^:,]{0,20})?\s*:/;

/** @typedef {'ended'|'future'|'invalid'|'irrelevant'|'placeholder'|'nogeom'|'outside'} SkipReason */

/**
 * @typedef {object} DraftContext
 * @property {number} nowMs
 * @property {(lon: number, lat: number) => { naam: string, prov: string, provCode: string } | undefined} gemeenteOf
 * @property {Map<string, string>=} workDescriptions                        parent id → description
 * @property {Map<number, import('./detour.js').Diversion[]>=} diversions   hindrance id → detours
 */

/**
 * @typedef {object} Draft
 * @property {object} item                the item, still without title, street and woonplaats
 * @property {string=} describedStreet    street read from the description, when it names one
 * @property {string=} fallbackTitle      first line of the description
 */

/**
 * @template {object} T
 * @param {T} obj
 * @returns {T} a copy without undefined values
 */
function compact(obj) {
  return /** @type {T} */ (Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined)));
}

/** @param {string | undefined} description */
function isPlaceholderText(description) {
  return PLACEHOLDER_DESCRIPTIONS.has((description ?? '').trim().toLowerCase());
}

/**
 * True for a hindrance that only carries the fixed consequence and no description of its own.
 * @param {import('./group.js').Hindrance} hindrance
 */
export function isPlaceholder(hindrance) {
  if (!isPlaceholderText(hindrance.description)) return false;
  return hindrance.zones.length > 0 && hindrance.zones.every((zone) => zone.labels.length === 1 && zone.labels[0] === PLACEHOLDER_LABEL);
}

/**
 * The consequences as GIPOD words them, in the order of the taxonomy (traffic before parking and
 * shops), unknown labels last.
 * @param {string[]} labels
 * @returns {string | undefined}
 */
export function gevolgOf(labels) {
  const rank = (/** @type {string} */ label) => LABEL_ORDER.get(label) ?? LABEL_ORDER.size;
  const sorted = [...new Set(labels)].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  return sorted.length > 0 ? sorted.join('; ') : undefined;
}

/**
 * The street a description starts with, in the fixed form many permit systems write.
 * @param {string | undefined} description   cleaned text
 * @returns {string | undefined}
 */
export function describedStreetOf(description) {
  const match = description ? ADDRESS.exec(description.split('\n')[0]) : null;
  const street = match?.[1].trim();
  if (!street || !/\p{L}{3}/u.test(street)) return undefined;
  return street === street.toUpperCase() ? titleCase(street) : street;
}

/**
 * The outlines of the zones as a MultiLineString within the size limits, and the centre of the
 * largest zone. Zones are ordered by size, then id, so the same rows always give the same lines.
 * @param {import('./group.js').Zone[]} zones
 * @returns {{ geometry: { type: 'MultiLineString', coordinates: number[][][] } | { type: 'Point', coordinates: [number, number] }, mid: [number, number] } | undefined}
 */
export function geometryOf(zones) {
  const ordered = [...zones].sort((a, b) => b.areaM2 - a.areaM2 || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (ordered.length === 0) return undefined;
  let rings = ordered.flatMap((zone) => zone.rings).slice(0, MAX_RINGS);
  const count = (/** @type {number[][][]} */ list) => list.reduce((sum, ring) => sum + ring.length, 0);
  for (const tolerance of COARSER_TOLERANCES_M) {
    if (count(rings) <= MAX_POINTS) break;
    rings = rings.map((ring) => roundLine(simplifyRing(ring, tolerance)));
  }
  rings = rings.filter((ring) => ring.length >= 2);
  // Zones too small to have an outline at five decimals are drawn as a point.
  if (rings.length === 0) return { geometry: { type: 'Point', coordinates: ordered[0].centroid }, mid: ordered[0].centroid };
  return { geometry: { type: 'MultiLineString', coordinates: rings }, mid: ordered[0].centroid };
}

/**
 * The municipality of the centre; for a centre that falls just outside every municipality (a
 * curved zone on the border, a quay) that of the first outline point that lies in one.
 * @param {[number, number]} mid @param {number[][][]} rings @param {DraftContext['gemeenteOf']} gemeenteOf
 */
function gemeenteAt(mid, rings, gemeenteOf) {
  const direct = gemeenteOf(mid[0], mid[1]);
  if (direct) return direct;
  for (const point of rings[0] ?? []) {
    const hit = gemeenteOf(point[0], point[1]);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * @param {import('./verdict.js').HindranceVerdict} verdict
 * @param {import('./group.js').Hindrance} hindrance
 */
function classOf(verdict, hindrance) {
  const forAll = !verdict.veh;
  const closedForAll = verdict.imp === 'dicht' && forAll;
  const cat = hindrance.parentKind === 'event' ? 'evenement' : forAll && (verdict.imp === 'dicht' || verdict.imp === 'rijbaan') ? 'afsluiting' : 'werk';
  const sev = closedForAll ? 3 : verdict.imp === 'rijbaan' || verdict.imp === 'dicht' || hindrance.severe ? 2 : 1;
  return { cat, sev, closed: closedForAll ? true : undefined };
}

/**
 * The periods of a recurring hindrance (a weekly market), earliest first; undefined for the
 * usual hindrance with one window. Only the periods inside the fetch window are known: `end` of
 * the item is the end of the last one of those.
 * @param {import('./group.js').Hindrance} hindrance
 * @returns {[string, string][] | undefined}
 */
export function recurringPeriods(hindrance) {
  if (!hindrance.periods || hindrance.periods.length < 2) return undefined;
  return [...hindrance.periods].sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]) || Date.parse(a[1]) - Date.parse(b[1]));
}

/**
 * @param {import('./group.js').Hindrance} hindrance
 * @param {DraftContext} ctx
 * @returns {{ draft?: Draft, skip?: SkipReason, placeholder?: 'kept' | 'dropped', unknown: string[] }}
 */
export function buildDraft(hindrance, ctx) {
  const start = toMinuteIso(hindrance.start);
  const state = start ? windowState({ start: hindrance.start, end: hindrance.end, periods: recurringPeriods(hindrance) }, ctx.nowMs) : 'invalid';
  if (state !== 'active' && state !== 'upcoming') return { skip: state, unknown: [] };

  const labels = labelsOf(hindrance);
  const found = verdictOf(labels);
  if (!found.relevant) return { skip: 'irrelevant', unknown: found.unknown };
  const placeholder = isPlaceholder(hindrance);
  // Only a groundwork is certainly work on the road itself; what happens there is unknown.
  if (placeholder && hindrance.parentKind !== 'groundwork') return { skip: 'placeholder', placeholder: 'dropped', unknown: found.unknown };
  const verdict = placeholder ? { relevant: true, imp: /** @type {const} */ ('onbekend'), unknown: found.unknown } : found;

  const drawn = geometryOf(drawnZones(hindrance));
  if (!drawn) return { skip: 'nogeom', unknown: found.unknown };
  const [lon, lat] = drawn.mid;
  if (lon < FLANDERS_BBOX[0] || lon > FLANDERS_BBOX[2] || lat < FLANDERS_BBOX[1] || lat > FLANDERS_BBOX[3]) return { skip: 'outside', unknown: found.unknown };

  const draft = draftOf(hindrance, { state, start, labels, verdict, drawn, placeholder }, ctx);
  return { draft, placeholder: placeholder ? 'kept' : undefined, unknown: found.unknown };
}

/**
 * @param {import('./group.js').Hindrance} hindrance
 * @param {{ state: string, start: string, labels: string[], verdict: import('./verdict.js').HindranceVerdict, drawn: NonNullable<ReturnType<typeof geometryOf>>, placeholder: boolean }} decided
 * @param {DraftContext} ctx
 * @returns {Draft}
 */
function draftOf(hindrance, { state, start, labels, verdict, drawn, placeholder }, ctx) {
  const id = `${ID_PREFIX}${hindrance.id}`;
  const place = gemeenteAt(drawn.mid, drawn.geometry.type === 'MultiLineString' ? drawn.geometry.coordinates : [], ctx.gemeenteOf);
  const { cat, sev, closed } = placeholder ? { cat: 'werk', sev: 1, closed: undefined } : classOf(verdict, hindrance);
  const src = hindrance.owner ?? SOURCE_FALLBACK;
  const own = isPlaceholderText(hindrance.description) ? undefined : cleanText(hindrance.description);
  const work = hindrance.parentId ? cleanText(ctx.workDescriptions?.get(hindrance.parentId)) : undefined;
  const desc = joinParagraphs([own, work]);
  const detour = detourOf(ctx.diversions?.get(hindrance.id));
  const periods = recurringPeriods(hindrance)?.map(([from, to]) => [toMinuteIso(from), toMinuteIso(to)]);

  // Key order as in the Dutch pipeline: it is part of the published bytes.
  const props = compact({
    id,
    cat,
    sub: verdict.sub,
    sev,
    roadType: ROAD_TYPE_LOCAL,
    gemeente: place?.naam,
    prov: place?.prov,
    start,
    end: toMinuteIso(hindrance.end),
    closed,
    src,
    imp: verdict.imp,
    veh: verdict.veh,
    per: periods ? true : undefined,
  });
  const detail = compact({
    id,
    desc,
    detour: detour.detour,
    gevolg: gevolgOf(labels),
    periods,
    src,
    detourGeom: detour.detourGeom,
    upd: toMinuteIso(hindrance.modified) ?? start,
  });
  const item = compact({ id, role: 'planning', state, cat, geometry: drawn.geometry, mid: drawn.mid, provCode: place?.provCode, parentId: hindrance.parentId, props, detail });
  return compact({ item, describedStreet: describedStreetOf(own) ?? describedStreetOf(work), fallbackTitle: fallbackTitleOf(own, work) });
}

/**
 * The description that says most as a title: the hindrance's own, unless that is a mere tag
 * ("Fase 1", "zone 2") and the work it belongs to has a real description.
 * @param {string | undefined} own @param {string | undefined} work
 */
function fallbackTitleOf(own, work) {
  const firstLine = (/** @type {string | undefined} */ text) => text?.split('\n')[0];
  const candidates = [firstLine(own), firstLine(work)].filter((line) => line !== undefined);
  return candidates.find((line) => line.length >= MIN_TITLE_CHARS) ?? candidates[0];
}

/**
 * Insert `entries` into `obj` right after key `after` (key order is part of the published bytes).
 * @param {Record<string, unknown>} obj @param {string} after @param {Record<string, unknown>} entries
 */
function insertAfter(obj, after, entries) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    out[key] = value;
    if (key === after) Object.assign(out, entries);
  }
  return out;
}

/**
 * The published item: street, place and title added. The draft is not changed.
 * @param {Draft} draft
 * @param {{ street?: string, woonplaats?: string }} [found]   from the geocoder
 * @returns {object}
 */
export function finalizeDraft(draft, found = {}) {
  const { props, detail } = /** @type {{ props: Record<string, any>, detail: Record<string, any> }} */ (draft.item);
  const street = found.street ?? draft.describedStreet;
  const place = found.woonplaats ?? props.gemeente;
  const named = street ? [street, place].filter((part) => part).join(', ') : undefined;
  // A note from an applicant names people: then the municipality is the title (21 Dec 2026).
  const fallback = draft.fallbackTitle && !isPersonalNote(draft.fallbackTitle) ? draft.fallbackTitle : undefined;
  const title = truncateTitle(named ?? fallback ?? props.gemeente ?? FALLBACK_TITLE);
  const withTitle = insertAfter(props, 'sev', { title });
  return {
    ...draft.item,
    props: found.woonplaats ? insertAfter(withTitle, props.gemeente ? 'gemeente' : 'roadType', { woonplaats: found.woonplaats }) : withTitle,
    detail: street ? insertAfter(detail, detail.gevolg ? 'gevolg' : detail.detour ? 'detour' : detail.desc ? 'desc' : 'id', { street }) : detail,
  };
}
