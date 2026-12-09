/**
 * Keeps the items of a fast-changing source in one detail shard.
 *
 * The site finds the detail of an item in `detail/<sha1(id) % 32>.json`. The Verkeerscentrum
 * feed changes every minute, and its items would be spread over all 32 shards: every run would
 * upload 32 files for a handful of jams. An id gets a short suffix chosen so that its hash lands
 * in one fixed shard ("VC_EVT22582104" → "VC_EVT22582104-17"). The suffix follows from the id
 * alone, so the id of a situation is the same in every run and links to it keep working; the
 * site needs no change, it hashes whatever id it is given.
 */

import { shardOf } from '../../../pipeline/src/output.js';

export const PINNED_SHARD = 0;
/** 32 shards: a suffix is found within a few dozen tries; this is the "something is wrong" limit. */
const MAX_TRIES = 10_000;

/**
 * @param {string} id
 * @param {number} [shard]
 * @returns {string} `id-<n>` for the smallest n whose hash falls in the shard
 */
export function pinnedId(id, shard = PINNED_SHARD) {
  for (let n = 0; n < MAX_TRIES; n++) {
    const candidate = `${id}-${n}`;
    if (shardOf(candidate) === shard) return candidate;
  }
  throw new Error(`no suffix puts "${id}" in shard ${shard}`);
}

/**
 * A copy of the item under its pinned id (item, properties and detail all carry the id).
 * @template {{ id: string, props: Record<string, unknown>, detail: Record<string, unknown> }} T
 * @param {T} item
 * @param {number} [shard]
 * @returns {T}
 */
export function withPinnedId(item, shard = PINNED_SHARD) {
  const id = pinnedId(item.id, shard);
  return { ...item, id, props: { ...item.props, id }, detail: { ...item.detail, id } };
}
