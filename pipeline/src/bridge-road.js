/**
 * Which numbered road an open bridge lies in, and what that bridge is called. The feed has an opening
 * as a point with a waterway code; most come without a VILD location, and then without a road number. On
 * 23 September 2026 the Haringvlietbrug stood open for half an hour while the page of the A29 said
 * "Doorrijden mogelijk"; on 24 December the A7 at Kornwerderzand.
 *
 * The number comes from the course of the road itself (Nationaal Wegenbestand), not from the geocoded
 * street: that is the nearest name, so a bridge in a street beside a motorway would shut the motorway.
 * The register has the name, and the road that a bridge is known by. That one counts where the course has
 * a gap (a stretch that a town keeps, the N15 over the Calandbrug), not where the road runs past the
 * bridge: the A15 goes through the Botlektunnel, and the Botlekbrug beside it opens every day.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { metersBetween } from './bridges.js';
import { bboxOf, metersApart } from './geometry.js';

/** The main carriageway of every A- and N-road, made for the map by bin/build-road-lines.js. */
export const DEFAULT_ROAD_LINES_DIR = fileURLToPath(new URL('../../web/public/road-lines', import.meta.url));
/**
 * An opening this close to the course of a road is in that road. Of the 374 bridges in the feeds until
 * January 2027 the ones in a motorway lie within 11 metres of it, those beside one at 44 or more.
 */
const IN_THE_ROAD_M = 15;
/** A road that comes this close to a bridge and is not under it runs past it: 59 metres at the Botlekbrug. */
const PAST_THE_BRIDGE_M = 100;
/**
 * The register has the middle of a bridge, the feed the part that opens: 623 metres apart on the
 * Haringvlietbrug. An opening without a page of its own lies 1.4 km or more from the next bridge.
 */
const SAME_BRIDGE_M = 650;
/** Roughly 100 metres, so that a point beside a straight road is still looked at. */
const BBOX_MARGIN_DEG = 0.0015;

/**
 * @typedef {object} BridgeInRoad
 * @property {string=} road   absent for a bridge beside the road it is known by: it shuts no numbered road
 * @property {string=} name   as in the register, when the bridge has an entry with a road
 */

/**
 * @typedef {object} RoadCourse
 * @property {string} road
 * @property {import('./geometry.js').Geometry} geometry
 * @property {[number, number, number, number]} bbox
 */

/**
 * @param {string} dir
 * @returns {RoadCourse[]}
 */
function loadRoadCourses(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const { road, lines } = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      const geometry = /** @type {import('./geometry.js').Geometry} */ ({ type: 'MultiLineString', coordinates: lines });
      return { road, geometry, bbox: bboxOf(geometry) };
    });
}

/**
 * @param {object} options
 * @param {{ bridges: import('./bridges.js').RegistryEntry[] }} options.registry
 * @param {string=} options.linesDir
 */
export function createBridgeRoads({ registry, linesDir = DEFAULT_ROAD_LINES_DIR }) {
  const byCode = new Map(registry.bridges.map((b) => [b.id, b]));
  /** @type {RoadCourse[] | undefined} */
  let courses;
  // Some 570 small files: only read in a run with an opening in it.
  const coursesNear = (/** @type {[number, number]} */ [lon, lat]) => {
    courses ??= loadRoadCourses(linesDir);
    const m = BBOX_MARGIN_DEG;
    return courses.filter(({ bbox: [west, south, east, north] }) => lon > west - m && lon < east + m && lat > south - m && lat < north + m);
  };

  /** The roads that come close to a point, nearest first. @param {[number, number]} point */
  function roadsBy(point) {
    const here = /** @type {import('./geometry.js').Geometry} */ ({ type: 'Point', coordinates: point });
    return coursesNear(point)
      .map(({ road, geometry }) => ({ road, m: metersApart(here, geometry) }))
      .filter(({ m }) => m <= PAST_THE_BRIDGE_M)
      .sort((a, b) => a.m - b.m);
  }

  /** @param {[number, number]} point @param {string} [known]  the road of the register @returns {string | undefined} */
  function roadAt(point, known) {
    const near = roadsBy(point);
    if (near.length > 0 && near[0].m <= IN_THE_ROAD_M) return near[0].road;
    // Without the lines nobody can tell a gap from a road that runs past.
    const runsPast = !courses?.length || near.some(({ road }) => road === known);
    return runsPast ? undefined : known;
  }

  /** @param {[number, number]} point @param {string} road @returns {string | undefined} */
  function nameAt([lon, lat], road) {
    const [nearest] = registry.bridges
      .filter((b) => b.road === road)
      .map((b) => ({ name: b.name, m: metersBetween(b, { lon, lat }) }))
      .filter(({ m }) => m <= SAME_BRIDGE_M)
      .sort((a, b) => a.m - b.m);
    return nearest?.name;
  }

  return {
    /**
     * The numbered road that an opening at `point` shuts, and its name; undefined for a bridge in a street.
     * @param {[number, number]} point
     * @param {string} [ris]   the code of the bridge in the feed, its id in the register
     * @returns {BridgeInRoad | undefined}
     */
    at(point, ris) {
      const entry = ris === undefined ? undefined : byCode.get(ris);
      const road = roadAt(point, entry?.road);
      // The page of such a bridge knows its own opening by this name (web/src/data/bridge-select.ts).
      if (!road) return entry?.road ? { name: entry.name } : undefined;
      const name = entry?.road === road ? entry.name : nameAt(point, road);
      return name ? { road, name } : { road };
    },
  };
}
