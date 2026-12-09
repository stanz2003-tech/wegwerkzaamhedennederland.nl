/**
 * The last good items of each road source, in `<cache>/last/road-<name>.json` (not committed; the
 * workflow keeps `last/` with the Actions cache). When a source fails, its last items stand in for
 * a while, so one timeout does not take hundreds of works off the site and change every road and
 * municipality file twice (code review 2026-12-09). Items that ended in the meantime are left out.
 */

import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeFileAtomic } from '../../../pipeline/src/output.js';

const MINUTE_MS = 60_000;
/**
 * How long the last items may stand in, per source. Queues and incidents change by the minute; the
 * workflow restores `last/` from the run that last fetched GIPOD, up to ~30 minutes earlier.
 */
export const ROAD_SNAPSHOT_MAX_AGE_MIN = Object.freeze({ verkeerscentrum: 45, awv: 6 * 60 });
export const ROAD_SNAPSHOT_DEFAULT_MAX_AGE_MIN = 60;

/** @param {string} cacheDir @param {string} name */
function snapshotPath(cacheDir, name) {
  return join(cacheDir, 'last', `road-${name.replace(/[^a-z0-9-]/gi, '_')}.json`);
}

/** @param {string} name */
function maxAgeMinOf(name) {
  return /** @type {Record<string, number>} */ (ROAD_SNAPSHOT_MAX_AGE_MIN)[name] ?? ROAD_SNAPSHOT_DEFAULT_MAX_AGE_MIN;
}

/**
 * @param {string} cacheDir @param {string} name @param {number} nowMs
 * @param {any[]} items   the finished items of this run
 */
export function saveRoadSnapshot(cacheDir, name, nowMs, items) {
  const path = snapshotPath(cacheDir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileAtomic(path, JSON.stringify({ savedMs: nowMs, items }));
}

/**
 * The last good items when they are young enough, without the ones that have ended by `nowMs`.
 * @param {string} cacheDir @param {string} name @param {number} nowMs
 * @returns {{ items: any[], ageMin: number } | undefined}
 */
export function loadRoadSnapshot(cacheDir, name, nowMs) {
  let snapshot;
  try {
    snapshot = JSON.parse(readFileSync(snapshotPath(cacheDir, name), 'utf8'));
  } catch {
    return undefined;
  }
  const savedMs = Number(snapshot?.savedMs);
  if (!Number.isFinite(savedMs) || !Array.isArray(snapshot.items)) return undefined;
  const ageMin = Math.max(0, Math.round((nowMs - savedMs) / MINUTE_MS));
  if (ageMin > maxAgeMinOf(name)) return undefined;
  const items = snapshot.items.filter((/** @type {any} */ item) => !item?.props?.end || Date.parse(item.props.end) > nowMs);
  return { items, ageMin };
}
