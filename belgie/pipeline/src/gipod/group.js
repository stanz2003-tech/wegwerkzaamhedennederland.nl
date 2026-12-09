/**
 * HINDER rows (one per zone) → one hindrance per `HindranceGipodId`, with the zone polygons
 * reduced at once to simplified, rounded outer rings: a page of 10,000 rows is 25 MB of JSON and
 * nothing of it is needed after this step. Contact fields are never copied.
 */

import { ringAreaM2, ringCentroid } from '../geo/polygon.js';
import { round5, roundLine, simplifyRing } from '../geo/simplify.js';
import { splitConsequences } from './verdict.js';

/** Outline tolerance: a zone is a strip of street, 3 m keeps its shape at every zoom of the map. */
export const RING_TOLERANCE_M = 3;
const MIN_RING_POINTS = 4;
const PARENT = /\/(works|groundworks|events)\/(\d+)/;

/** @typedef {'work'|'groundwork'|'event'} ParentKind */

/**
 * @typedef {object} Zone
 * @property {string} id
 * @property {'HinderZone'|'WerfZone'|string} type
 * @property {string[]} labels                 consequence labels of this zone
 * @property {[number, number][][]} rings      simplified outer rings, 5 decimals
 * @property {number} areaM2                   area of the largest ring
 * @property {[number, number]} centroid       of the largest ring
 */

/**
 * @typedef {object} Hindrance
 * @property {number} id
 * @property {Zone[]} zones
 * @property {boolean} severe
 * @property {ParentKind=} parentKind
 * @property {string=} parentId
 * @property {string=} description             as published (not yet cleaned)
 * @property {string=} owner
 * @property {string=} start                   earliest start of its periods
 * @property {string=} end                     latest end of its periods
 * @property {[string, string][]=} periods     every distinct [start, end]; more than one for a recurring hindrance
 * @property {string=} modified
 */

/**
 * What a hindrance is the consequence of: "https://…/api/v1/events/123;" → event 123.
 * @param {unknown} consequenceOf
 * @returns {{ kind: ParentKind, id: string } | undefined}
 */
export function parentOf(consequenceOf) {
  const match = typeof consequenceOf === 'string' ? PARENT.exec(consequenceOf) : null;
  if (!match) return undefined;
  const kind = match[1] === 'events' ? 'event' : match[1] === 'groundworks' ? 'groundwork' : 'work';
  return { kind, id: match[2] };
}

/**
 * The outer rings of a (Multi)Polygon, simplified and rounded, with the area and the centroid of
 * the largest one (both taken before simplifying).
 * @param {{ type: string, coordinates: any } | null | undefined} geometry
 * @param {number} toleranceM
 * @returns {{ rings: [number, number][][], areaM2: number, centroid: [number, number] } | undefined}
 */
export function reduceZoneGeometry(geometry, toleranceM = RING_TOLERANCE_M) {
  if (!geometry) return undefined;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  /** @type {[number, number][][]} */
  const rings = [];
  let areaM2 = -1;
  /** @type {[number, number] | undefined} */
  let centroid;
  for (const polygon of polygons) {
    const outer = polygon?.[0];
    if (!Array.isArray(outer) || outer.length < MIN_RING_POINTS) continue;
    const area = ringAreaM2(outer);
    if (area > areaM2) {
      areaM2 = area;
      const [lon, lat] = ringCentroid(outer);
      centroid = [round5(lon), round5(lat)];
    }
    const ring = roundLine(simplifyRing(outer, toleranceM));
    if (ring.length >= 2) rings.push(ring);
  }
  // A zone of a few decimetres (a pole, a manhole) has no outline left after rounding: it is a point.
  if (!centroid) return undefined;
  return { rings, areaM2, centroid };
}

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Add the rows of one page to `into`. Rows without an id or without a usable polygon are counted
 * and left out.
 *
 * The layer has one row per zone and per period: a weekly market is the same zone four times in
 * a month, each row with its own HindranceStart and HindranceEnd (seen 2026-12-07: 41 hindrances,
 * up to 8 periods). The zone is kept once, every period is kept. A row that brings neither a new
 * zone nor a new period is a real duplicate (paging overlap).
 * @param {Map<number, Hindrance>} into
 * @param {any[]} features   HINDER features with geometry
 * @returns {{ rows: number, noGeometry: number, duplicates: number }}
 */
export function addZoneRows(into, features) {
  const stats = { rows: 0, noGeometry: 0, duplicates: 0 };
  for (const feature of features) {
    const p = feature?.properties;
    const id = Number(p?.HindranceGipodId);
    if (!p || !Number.isInteger(id)) continue;
    stats.rows++;
    const hindrance = into.get(id) ?? newHindrance(id, p);
    const zoneId = String(p.ZoneId ?? feature.id ?? '');
    const knownZone = hindrance.zones.some((zone) => zone.id === zoneId);
    const reduced = knownZone ? undefined : reduceZoneGeometry(feature.geometry);
    if (!knownZone && !reduced) {
      stats.noGeometry++;
      continue;
    }
    const newPeriod = addPeriod(hindrance, text(p.HindranceStart), text(p.HindranceEnd));
    if (reduced) hindrance.zones.push({ id: zoneId, type: String(p.ZoneType ?? ''), labels: splitConsequences(p.Consequences), ...reduced });
    else if (!newPeriod) stats.duplicates++;
    if (p.SevereHindrance === true) hindrance.severe = true;
    into.set(id, hindrance);
  }
  return stats;
}

/**
 * Note a period of the hindrance and widen its overall window.
 * @param {Hindrance} hindrance @param {string | undefined} start @param {string | undefined} end
 * @returns {boolean} true when the period was not known yet
 */
function addPeriod(hindrance, start, end) {
  if (!start || !end) return false;
  const periods = hindrance.periods ?? [];
  if (periods.some(([s, e]) => s === start && e === end)) return false;
  hindrance.periods = [...periods, [start, end]];
  if (!hindrance.start || Date.parse(start) < Date.parse(hindrance.start)) hindrance.start = start;
  if (!hindrance.end || Date.parse(end) > Date.parse(hindrance.end)) hindrance.end = end;
  return true;
}

/**
 * @param {number} id @param {Record<string, unknown>} p   properties of the first row seen
 * @returns {Hindrance}
 */
function newHindrance(id, p) {
  const parent = parentOf(p.HindranceConsequenceOf);
  /** @type {Hindrance} */
  const hindrance = { id, zones: [], severe: false };
  if (parent) {
    hindrance.parentKind = parent.kind;
    hindrance.parentId = parent.id;
  }
  const fields = /** @type {const} */ ([
    ['description', 'HindranceDescription'],
    ['owner', 'HindranceOwner'],
    ['start', 'HindranceStart'],
    ['end', 'HindranceEnd'],
    ['modified', 'HindranceLastModifiedOn'],
  ]);
  for (const [key, source] of fields) {
    const value = text(p[source]);
    if (value !== undefined) hindrance[key] = value;
  }
  return hindrance;
}

/**
 * The zones an item is drawn from: the HinderZones, or the WerfZones when there are none.
 * @param {Hindrance} hindrance
 * @returns {Zone[]}
 */
export function drawnZones(hindrance) {
  const hinder = hindrance.zones.filter((zone) => zone.type === 'HinderZone');
  return hinder.length > 0 ? hinder : hindrance.zones;
}

/**
 * Every consequence label of the hindrance, in the order first seen.
 * @param {Hindrance} hindrance
 * @returns {string[]}
 */
export function labelsOf(hindrance) {
  return [...new Set(hindrance.zones.flatMap((zone) => zone.labels))];
}
