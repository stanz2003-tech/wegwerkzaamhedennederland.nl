/**
 * The GIPOD consequence taxonomy (`/api/v1/taxonomies/mobility-hindrance/consequencetypes`, 122
 * concepts on 2026-12-07) mapped label by label to what it means for someone who wants to pass.
 * The WFS publishes the labels, not the ids, so the label is the key.
 *
 * `who` says whom the consequence concerns:
 *   motor    all motorised traffic
 *   lorry    only vehicles above a height, width or weight
 *   cyclist  cyclists and mopeds
 *   none     pedestrians, parking, shops, and the audiences of a detour: never a reason to
 *            publish a hindrance on a site about getting somewhere by road
 * `imp` is the verdict of the data contract (web/src/data/types.ts `Impact`); `sub` the DATEX-like
 * sub type the web app already has words for.
 *
 * A label that is not in this table makes the item `onbekend` and is counted in
 * `Meta.unknownTypes`; test/taxonomy.test.js fails when the published taxonomy gains a label.
 */

/** @typedef {'motor'|'lorry'|'cyclist'|'none'} Who */
/** @typedef {'dicht'|'rijbaan'|'hinder'|'onbekend'} Verdict */
/** @typedef {{ who: Who, imp?: Verdict, sub?: string }} Rule */

const MIN_LIMIT_DM = 10;
const MAX_LIMIT_DM = 50;

/** @type {Rule} */
const NONE = { who: 'none' };
/** @type {Rule} */
const CLOSED = { who: 'motor', imp: 'dicht', sub: 'roadClosed' };
/** @type {Rule} */
const ONE_WAY_CLOSED = { who: 'motor', imp: 'rijbaan', sub: 'carriagewayClosures' };
/** @type {Rule} */
const ALTERNATING = { who: 'motor', imp: 'hinder', sub: 'singleAlternateLineTraffic' };
/** @type {Rule} */
const HEIGHT = { who: 'lorry', imp: 'hinder', sub: 'heightRestrictionInOperation' };
/** @type {Rule} */
const WIDTH = { who: 'lorry', imp: 'hinder', sub: 'widthRestrictionInOperation' };
/** @type {Rule} */
const WEIGHT = { who: 'lorry', imp: 'hinder', sub: 'weightRestrictionInOperation' };

/**
 * "Hoogtebeperking: max 1,0 m" … "max 5,0 m": one concept per decimetre.
 * @param {string} prefix @param {Rule} rule
 * @returns {[string, Rule][]}
 */
function limitRange(prefix, rule) {
  /** @type {[string, Rule][]} */
  const entries = [];
  for (let dm = MIN_LIMIT_DM; dm <= MAX_LIMIT_DM; dm++) {
    entries.push([`${prefix}: max ${Math.floor(dm / 10)},${dm % 10} m`, rule]);
  }
  return entries;
}

/** @type {Readonly<Record<string, Rule>>} */
export const CONSEQUENCE_RULES = Object.freeze(
  Object.fromEntries([
    // Branch "Hinderzones" and its category nodes. A bare category says who, not what.
    ['Hinderzones', NONE],
    ['Voetgangers', NONE],
    ['Geen doorgang voor voetgangers', NONE],
    ['Beperkte doorgang voor voetgangers', NONE],
    ['Fietsers', { who: 'cyclist', imp: 'onbekend' }],
    ['Geen doorgang voor fietsers', { who: 'cyclist', imp: 'dicht' }],
    ['Beperkte doorgang voor fietsers', { who: 'cyclist', imp: 'hinder' }],
    ['Gemotoriseerd verkeer', { who: 'motor', imp: 'onbekend' }],
    ['Geen doorgang voor gemotoriseerd verkeer', CLOSED],
    ['Geen doorgang voor gemotoriseerd verkeer uitgezonderd hulpdiensten', CLOSED],
    ['Geen doorgang voor gemotoriseerd verkeer uitgezonderd openbaar vervoer', CLOSED],
    ['Geen doorgang voor gemotoriseerd verkeer uitgezonderd plaatselijk verkeer', CLOSED],
    ['Beperkte doorgang voor gemotoriseerd verkeer', { who: 'motor', imp: 'hinder', sub: 'narrowLanes' }],
    ['Vermindering van rijstroken', { who: 'motor', imp: 'hinder', sub: 'laneClosures' }],
    ['Versmalde rijstroken', { who: 'motor', imp: 'hinder', sub: 'narrowLanes' }],
    ['Wisselend verkeer', ALTERNATING],
    ['Wisselend verkeer via verkeerslichten', ALTERNATING],
    ['Wisselend verkeer via verkeersborden', ALTERNATING],
    ['Afgesloten in 1 rijrichting', ONE_WAY_CLOSED],
    ['Afgesloten in 1 rijrichting uitgezonderd hulpdiensten', ONE_WAY_CLOSED],
    ['Afgesloten in 1 rijrichting uitgezonderd openbaar vervoer', ONE_WAY_CLOSED],
    ['Rijrichting omgekeerd', { who: 'motor', imp: 'hinder' }],
    ['Tijdelijk tweerichtingsverkeer', { who: 'motor', imp: 'hinder' }],
    ['Snelheidsbeperking', { who: 'motor', imp: 'hinder', sub: 'speedRestrictionInOperation' }],
    ['Hoogtebeperking', HEIGHT],
    ['Max x m hoogte', HEIGHT],
    ...limitRange('Hoogtebeperking', HEIGHT),
    ['Breedtebeperking', WIDTH],
    ['Max x m breed', WIDTH],
    ...limitRange('Breedtebeperking', WIDTH),
    ['Gewichtsbeperking', WEIGHT],
    ['Verboden voor + 3,5 ton', WEIGHT],
    ['Verboden voor + 7,5 ton', WEIGHT],
    ['Parkeerverbod', NONE],
    ['Handelaars moeilijk bereikbaar', NONE],
    // Branch "Weggebruikers": for whom a detour is meant (layer OMLEIDING), never a hindrance.
    ['Weggebruikers', NONE],
    ['Omleiding voetgangers', NONE],
    ['Omleiding (brom)fietsers', NONE],
    ['Omleiding gemotoriseerd verkeer', NONE],
    ['Omleiding +3,5 ton', NONE],
    ['Omleiding +7,5 ton', NONE],
    ['Omleiding uitzonderlijk vervoer', NONE],
  ]),
);

/** The detour audience that counts as "the detour" of an item: the one for all motorised traffic. */
export const MOTOR_DIVERSION = 'Omleiding gemotoriseerd verkeer';

/**
 * Substrings that between them occur in every label with `who` other than `none`, and in no
 * other label of the "Hinderzones" branch. The WFS request uses them as `Consequences LIKE
 * '%…%'`, so zones with only a parking ban or a pedestrian consequence are never downloaded.
 */
export const RELEVANCE_PATTERNS = Object.freeze([
  'emotoriseerd verkeer',
  'rijstroken',
  'Wisselend verkeer',
  'ijrichting',
  'tweerichtingsverkeer',
  'beperking',
  'Max x m',
  'Verboden voor',
  'ietsers',
]);

/**
 * @param {string} label
 * @returns {Rule | undefined} undefined for a label the table does not know
 */
export function ruleOf(label) {
  return Object.hasOwn(CONSEQUENCE_RULES, label) ? CONSEQUENCE_RULES[label] : undefined;
}

/**
 * What the server-side filter does with one label (SQL LIKE is case sensitive here).
 * @param {string} label
 */
export function matchesRelevancePattern(label) {
  return RELEVANCE_PATTERNS.some((pattern) => label.includes(pattern));
}

/**
 * Every concept of the published taxonomy (a SKOS tree) as `{ label, path }`.
 * @param {unknown} json   the response of the consequencetypes endpoint
 * @returns {{ label: string, path: string[] }[]}
 */
export function flattenTaxonomy(json) {
  /** @type {{ label: string, path: string[] }[]} */
  const out = [];
  /** @param {any} concept @param {string[]} path */
  const walk = (concept, path) => {
    if (!concept || typeof concept.prefLabel !== 'string') return;
    out.push({ label: concept.prefLabel, path });
    for (const child of concept.narrower ?? []) walk(child, [...path, concept.prefLabel]);
  };
  const graph = json && typeof json === 'object' ? /** @type {any} */ (json)['@graph'] : undefined;
  for (const concept of Array.isArray(graph) ? graph : []) walk(concept, []);
  return out;
}
