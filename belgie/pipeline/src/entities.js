/**
 * Which items belong on which road page and municipality page. The Belgian variant of the Dutch
 * `pipeline/src/entities.js`: road numbers are matched as written on the signs ("E40", "R1",
 * "N60") or by an administrative alias of the registry ("A10" → E40).
 */

import { sortEntityItems } from '../../../pipeline/src/entities.js';
import { slugify } from '../../../pipeline/src/slug.js';

/** @typedef {{ id: string, state: string, props: Record<string, any>, detail: Record<string, any> }} Item */
/** @typedef {{ kind: 'road' | 'gemeente', key: string, slug: string, items: Item[] }} EntityGroup */

/**
 * "e 40" → "E40"; undefined when nothing is left.
 * @param {unknown} road
 * @returns {string | undefined}
 */
export function roadKey(road) {
  if (typeof road !== 'string') return undefined;
  const key = road.replace(/\s+/g, '').toUpperCase();
  return key.length > 0 ? key : undefined;
}

/**
 * @template T
 * @param {Map<string, T[]>} map @param {string} key @param {T} value
 */
function push(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * @param {Item[]} items
 * @param {import('./registries.js').RoadEntry[]} roads
 * @param {{ naam: string, slug: string }[]} gemeenten
 * @returns {EntityGroup[]} only entities with at least one item; roads first, sorted by slug
 */
export function groupEntities(items, roads, gemeenten) {
  /** @type {Map<string, Item[]>} */
  const byRoad = new Map();
  /** @type {Map<string, Item[]>} */
  const byGemeente = new Map();
  for (const item of items) {
    const road = roadKey(item.props.road);
    if (road) push(byRoad, road, item);
    if (item.props.gemeente) push(byGemeente, slugify(String(item.props.gemeente)), item);
  }

  /** @type {EntityGroup[]} */
  const groups = [];
  const seen = new Set();
  for (const entry of roads) {
    if (seen.has(`road/${entry.slug}`)) continue;
    const keys = [entry.road, ...(entry.aliases ?? [])].map(roadKey).filter((key) => key !== undefined);
    const list = [...new Set(keys.flatMap((key) => byRoad.get(key) ?? []))];
    if (list.length === 0) continue;
    seen.add(`road/${entry.slug}`);
    groups.push({ kind: 'road', key: entry.road, slug: entry.slug, items: sortEntityItems(list) });
  }
  for (const entry of gemeenten) {
    const list = byGemeente.get(slugify(entry.naam));
    if (!list || seen.has(`gemeente/${entry.slug}`)) continue;
    seen.add(`gemeente/${entry.slug}`);
    groups.push({ kind: 'gemeente', key: entry.naam, slug: entry.slug, items: sortEntityItems(list) });
  }
  return groups.sort((a, b) => (a.kind !== b.kind ? (a.kind === 'road' ? -1 : 1) : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}
