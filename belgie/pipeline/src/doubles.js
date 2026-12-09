/**
 * One work, one item, between sources that share no id. The Verkeerscentrum announces roadworks
 * that GIPOD or AWV describe as well, with more detail. A planned item of such a yielding source
 * is left out when another source has an item on the same road, in an overlapping period, within
 * a few hundred metres. Live items (queues, incidents) are never left out.
 */

import { roadKey } from './entities.js';

export const DOUBLE_MAX_DISTANCE_M = 500;
const EARTH_RADIUS_M = 6_371_000;
const RAD = Math.PI / 180;
/** @type {Record<string, number>} */
const VERDICT_WEIGHT = Object.freeze({ dicht: 4, rijbaan: 3, hinder: 2, onbekend: 1, geen: 0 });

/** @typedef {{ id: string, role: string, mid: [number, number], geometry: { type: string, coordinates: any }, props: Record<string, any> }} PlacedItem */

/**
 * @param {{ type: string, coordinates: any }} geometry
 * @returns {number[][][]} its lines; a point is a line of one position
 */
function linesOf(geometry) {
  if (geometry.type === 'Point') return [[geometry.coordinates]];
  if (geometry.type === 'MultiPoint') return geometry.coordinates.map((/** @type {number[]} */ c) => [c]);
  if (geometry.type === 'LineString') return [geometry.coordinates];
  if (geometry.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

/**
 * Metres from `p` to the segment a–b, on a flat map around `p` (exact enough below a few km).
 * @param {number[]} p @param {number[]} a @param {number[]} b
 */
function segmentDistanceM(p, a, b) {
  const scaleX = Math.cos(p[1] * RAD) * RAD * EARTH_RADIUS_M;
  const scaleY = RAD * EARTH_RADIUS_M;
  const ax = (a[0] - p[0]) * scaleX;
  const ay = (a[1] - p[1]) * scaleY;
  const dx = (b[0] - a[0]) * scaleX;
  const dy = (b[1] - a[1]) * scaleY;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/**
 * @param {number[]} point   [lon, lat]
 * @param {{ type: string, coordinates: any }} geometry
 * @returns {number} metres to the nearest part of the geometry; Infinity for an empty one
 */
export function distanceToGeometryM(point, geometry) {
  let best = Number.POSITIVE_INFINITY;
  for (const line of linesOf(geometry)) {
    if (line.length === 1) best = Math.min(best, segmentDistanceM(point, line[0], line[0]));
    for (let i = 1; i < line.length; i++) best = Math.min(best, segmentDistanceM(point, line[i - 1], line[i]));
  }
  return best;
}

/**
 * A missing or unreadable start never overlaps: then nothing is left out.
 * @param {{ props: Record<string, any> }} a @param {{ props: Record<string, any> }} b
 */
export function overlapsInTime(a, b) {
  const end = (/** @type {{ props: Record<string, any> }} */ item) => (item.props.end ? Date.parse(item.props.end) : Number.POSITIVE_INFINITY);
  return Date.parse(a.props.start) <= end(b) && Date.parse(b.props.start) <= end(a);
}

/**
 * The published verdict may never be lighter than what a source reports: an item only makes way
 * for one whose verdict is at least as heavy ("rijbaan dicht" does not yield to "hinder"), and
 * that holds for at least the same vehicles ("dicht for bicycles" says nothing about cars).
 * @param {{ props: Record<string, any> }} other @param {{ props: Record<string, any> }} item
 */
export function saysAsMuch(other, item) {
  const heavyEnough = (VERDICT_WEIGHT[other.props.imp] ?? 0) >= (VERDICT_WEIGHT[item.props.imp] ?? 0);
  const otherVeh = other.props.veh;
  const itemVeh = item.props.veh;
  const sameVehicles = !Array.isArray(otherVeh) || (Array.isArray(itemVeh) && itemVeh.every((v) => otherVeh.includes(v)));
  return heavyEnough && sameVehicles;
}

/** @param {PlacedItem} a @param {PlacedItem} b */
function isNear(a, b) {
  return Math.min(distanceToGeometryM(a.mid, b.geometry), distanceToGeometryM(b.mid, a.geometry)) <= DOUBLE_MAX_DISTANCE_M;
}

/**
 * @template {PlacedItem} T
 * @param {T[]} items
 * @param {ReadonlySet<string>} yieldingIds   ids of the items of the yielding sources
 * @returns {{ items: T[], doubles: string[] }} the items without the doubles, and the ids left out
 */
export function withoutDoubles(items, yieldingIds) {
  /** @type {Map<string, T[]>} */
  const byRoad = new Map();
  for (const item of items) {
    const key = roadKey(item.props.road);
    if (!key || item.role !== 'planning' || yieldingIds.has(item.id)) continue;
    byRoad.set(key, [...(byRoad.get(key) ?? []), item]);
  }
  /** @type {string[]} */
  const doubles = [];
  const kept = items.filter((item) => {
    if (item.role !== 'planning' || !yieldingIds.has(item.id)) return true;
    const others = byRoad.get(roadKey(item.props.road) ?? '') ?? [];
    if (!others.some((other) => saysAsMuch(other, item) && overlapsInTime(item, other) && isNear(item, other))) return true;
    doubles.push(item.id);
    return false;
  });
  return { items: kept, doubles };
}
