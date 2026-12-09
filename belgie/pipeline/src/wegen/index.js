/**
 * Numbered roads of Flanders: the registry (`static/wegen.json`), the road lines
 * (`static/wegen-lijnen.json`) and the two lookups the sources need:
 *
 *   roadOfIdent8('A0100001')  → { road: 'E40', type: 'E', admin: 'A10', dir: 1, main: true }
 *   matchRoad(geometry)       → { road: 'E40', type: 'E', slug: 'e40', distanceM, confidence, … }
 *
 * `matchRoad` reads the static files on first use; `createRoadLookup` takes them as arguments
 * (tests, or an orchestrator that already has them in memory).
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nextPlaceAhead } from './direction.js';
import { roadOfIdent8 } from './ident8.js';
import { createRoadMatcher, EXTRA_LINE } from './match.js';

export { parseIdent8, roadOfIdent8 } from './ident8.js';
export { MOTORWAYS, RING_NAMES, signedRoadOf } from './signed-roads.js';

export const STATIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'static');

/**
 * @typedef {object} RoadHit
 * @property {string} road                                   as on the signs: "E40"
 * @property {import('./signed-roads.js').BeRoadType} type
 * @property {string} slug
 * @property {number} distanceM                              mean distance to the road line
 * @property {number} confidence                             share of the geometry that lies on this road (0–1)
 * @property {1|-1|0} along                                  1 = geometry runs with the traffic of the matched line, -1 = against, 0 = unknown
 * @property {string=} admin                                 administrative number of the matched line ("A10")
 * @property {'main'|'side'} part                            side = a ramp, connector, parallel road or branch filed under the road
 * @property {(travelAlong: 1|-1) => string | undefined} towards   next named place ahead, given how traffic runs relative to the geometry
 */

/** @param {string} dir @param {string} name */
function readJson(dir, name) {
  return JSON.parse(readFileSync(join(dir, name), 'utf8'));
}

/**
 * @param {{ wegen: { roads: { road: string, type: string, slug: string }[] }, lijnen: { roads: Record<string, { lines: number[][][], adm?: string[], extra?: number[][][] }> } }} data
 */
export function createRoadLookup({ wegen, lijnen }) {
  const byRoad = new Map((wegen?.roads ?? []).map((r) => [r.road, r]));
  const match = createRoadMatcher(lijnen);
  return {
    /** @param {string | undefined} road */
    info: (road) => (road ? byRoad.get(road) : undefined),
    /**
     * @param {Parameters<ReturnType<typeof createRoadMatcher>>[0]} geometry
     * @param {{ toleranceM?: number }} [options]
     * @returns {RoadHit | undefined}
     */
    matchRoad(geometry, options) {
      const m = match(geometry, options);
      const entry = m ? byRoad.get(m.road) : undefined;
      if (!m || !entry) return undefined;
      const line = m.line === EXTRA_LINE ? undefined : lijnen.roads[m.road].lines[m.line];
      return {
        road: m.road,
        type: /** @type {import('./signed-roads.js').BeRoadType} */ (entry.type),
        slug: entry.slug,
        distanceM: m.distanceM,
        confidence: m.confidence,
        along: m.along,
        admin: m.admin,
        part: m.line === EXTRA_LINE ? 'side' : 'main',
        // The matched line is a carriageway stored in its direction of travel: a name can only be
        // given when the traffic of the measure runs the same way as that carriageway.
        towards: (travelAlong) => (m.along !== 0 && m.along === travelAlong ? nextPlaceAhead(m.admin, line, m.at) : undefined),
      };
    },
  };
}

/** @type {ReturnType<typeof createRoadLookup> | undefined} */
let shared;

/** The lookup over the committed static files, loaded once. */
export function defaultRoadLookup() {
  shared ??= createRoadLookup({ wegen: readJson(STATIC_DIR, 'wegen.json'), lijnen: readJson(STATIC_DIR, 'wegen-lijnen.json') });
  return shared;
}

/**
 * Nearest registry road for a WGS84 point or line (GeoJSON geometry), within the tolerance.
 * @param {Parameters<ReturnType<typeof createRoadMatcher>>[0]} lineOrPoint
 * @param {{ toleranceM?: number }} [options]
 * @returns {RoadHit | undefined}
 */
export function matchRoad(lineOrPoint, options) {
  return defaultRoadLookup().matchRoad(lineOrPoint, options);
}

/**
 * The registry entry for an AWV `Ident8`, or undefined when the road has no page (B, T, tiny stubs).
 * @param {unknown} ident8
 * @param {ReturnType<typeof createRoadLookup>} [lookup]
 */
export function registryRoadOfIdent8(ident8, lookup = defaultRoadLookup()) {
  const road = roadOfIdent8(ident8);
  return road && lookup.info(road.road) ? road : undefined;
}
