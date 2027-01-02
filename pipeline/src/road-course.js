/**
 * Where the numbered roads run (Nationaal Wegenbestand, the lines made for the map by
 * bin/build-road-lines.js), and what lies on them: an open bridge (bridge-road.js) or a closed line.
 *
 * A melding without a road number of its own used to get the first number in its words, or none. On
 * 2 January 2027 the page of the N206 said "Dicht ter hoogte van Leiden, in beide richtingen" because
 * a street beside it was shut, and in September the page of the N228 said "Doorrijden mogelijk" while
 * the road itself was shut. One measure for both, so that giving a number and refusing one cannot
 * contradict each other.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bboxOf, isNearLine, linesOf, metersApart, metersLong, pointsAlong } from './geometry.js';

/** The main carriageway of every A- and N-road, made for the map by bin/build-road-lines.js. */
export const DEFAULT_ROAD_LINES_DIR = fileURLToPath(new URL('../../web/public/road-lines', import.meta.url));

/** A point of a closed line is looked at for every this many metres: many closures are shorter than 100 metres. */
const STEP_M = 10;
/** Closer than this a point is on the road: the lines of the map leave out the smallest bends. */
const ON_THE_ROAD_M = 15;
/** The words also name the road beside the closed line, or the one that it crosses: of 86 numbers that came from the words alone 29 were of such a road (September 2026). */
const MOSTLY = 0.5;
/** To give a number that nobody mentioned takes more: nearly the whole line, and closer. */
const UNDER_THE_LINE = { nearM: 8, share: 0.85, minM: 40 };
/** Roughly 100 metres, so that a point beside a straight road is still looked at. */
const BBOX_MARGIN_DEG = 0.0015;

/** @typedef {import('./geometry.js').Geometry} Geometry */
/** @typedef {[number, number]} Point */
/** @typedef {[number, number, number, number]} BBox */
/** @typedef {{ line: Point[], bbox: BBox }} CourseLine */
/** @typedef {{ road: string, bbox: BBox, lines: CourseLine[] }} RoadCourse */
/** @typedef {ReturnType<typeof createRoadCourses>} RoadCourses */

/** @param {string} dir @returns {RoadCourse[]} */
function loadCourses(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const { road, lines } = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      const bbox = bboxOf({ type: 'MultiLineString', coordinates: lines });
      return { road, bbox, lines: lines.map((/** @type {Point[]} */ line) => ({ line, bbox: bboxOf({ type: 'LineString', coordinates: line }) })) };
    });
}

/** Whether two boxes touch or nearly do. @param {BBox} a @param {BBox} b */
const areClose = (a, b) => a[0] < b[2] + BBOX_MARGIN_DEG && a[2] > b[0] - BBOX_MARGIN_DEG && a[1] < b[3] + BBOX_MARGIN_DEG && a[3] > b[1] - BBOX_MARGIN_DEG;

/** The lines of a course that come near a box. @param {RoadCourse} course @param {BBox} box */
const linesNear = (course, box) => (areClose(course.bbox, box) ? course.lines.filter((l) => areClose(l.bbox, box)) : []);

/**
 * The share of the points that lie within `nearM` of these lines; 0 as soon as it cannot be `atLeast` any more.
 * @param {Point[]} points @param {CourseLine[]} lines @param {number} nearM @param {number} [atLeast]
 */
function shareNear(points, lines, nearM, atLeast = 0) {
  const mayMiss = points.length * (1 - atLeast);
  let missed = 0;
  for (const p of points) {
    if (lines.some((l) => areClose(l.bbox, [...p, ...p]) && isNearLine(p, l.line, nearM))) continue;
    missed += 1;
    if (missed > mayMiss) return 0;
  }
  return (points.length - missed) / points.length;
}

/** Six hundred files: read once in a process, and only when something is asked. @type {Map<string, RoadCourse[]>} */
const loaded = new Map();

/** @param {string} dir */
function coursesIn(dir) {
  const courses = loaded.get(dir) ?? loadCourses(dir);
  loaded.set(dir, courses);
  return courses;
}

/** @param {string} [dir] */
export function createRoadCourses(dir = DEFAULT_ROAD_LINES_DIR) {
  const courses = () => coursesIn(dir);

  return {
    /**
     * The road whose course runs nearest to a point, within `nearM`.
     * @param {Point} point @param {number} nearM
     * @returns {string | undefined}
     */
    roadAt(point, nearM) {
      const here = /** @type {Geometry} */ ({ type: 'Point', coordinates: point });
      const [nearest] = courses()
        .map((course) => ({ road: course.road, near: linesNear(course, [...point, ...point]).map((l) => l.line) }))
        .filter(({ near }) => near.length > 0)
        .map(({ road, near }) => ({ road, m: metersApart(here, { type: 'MultiLineString', coordinates: near }) }))
        .filter(({ m }) => m <= nearM)
        .sort((a, b) => a.m - b.m);
      return nearest?.road;
    },

    /**
     * Whether this road comes within `nearM` of a point, at most 100 metres; undefined when there is no course of any road.
     * @param {Point} point @param {string} road @param {number} nearM
     * @returns {boolean | undefined}
     */
    passes(point, road, nearM) {
      const all = courses();
      if (all.length === 0) return undefined;
      const course = all.find((c) => c.road === road);
      return course !== undefined && shareNear([point], linesNear(course, [...point, ...point]), nearM) > 0;
    },

    /**
     * How much of a closed line (or the point) lies within `nearM` of this road, 0 to 1; undefined when its course is not known.
     * @param {Geometry} geometry @param {string} road @param {number} nearM
     * @returns {number | undefined}
     */
    shareNear(geometry, road, nearM) {
      const course = courses().find((c) => c.road === road);
      return course && shareNear(linesOf(geometry).flatMap((l) => pointsAlong(l, STEP_M)), linesNear(course, bboxOf(geometry)), nearM);
    },

    /**
     * Whether most of a closed line (or the point) lies on this road; undefined when its course is not known.
     * @param {Geometry} geometry @param {string} road
     * @returns {boolean | undefined}
     */
    isOn(geometry, road) {
      const share = this.shareNear(geometry, road, ON_THE_ROAD_M);
      return share === undefined ? undefined : share > MOSTLY;
    },

    /**
     * The numbered road that a closed line follows from end to end; undefined for a point and for a
     * street that only crosses one.
     * @param {Geometry} geometry
     * @returns {string | undefined}
     */
    under(geometry) {
      if (geometry.type === 'Point') return undefined;
      const lines = linesOf(geometry);
      if (lines.reduce((sum, l) => sum + metersLong(l), 0) < UNDER_THE_LINE.minM) return undefined;
      const points = lines.flatMap((l) => pointsAlong(l, STEP_M));
      const box = bboxOf(geometry);
      const [best] = courses()
        .map((course) => ({ road: course.road, near: linesNear(course, box) }))
        .filter(({ near }) => near.length > 0)
        .map(({ road, near }) => ({ road, share: shareNear(points, near, UNDER_THE_LINE.nearM, UNDER_THE_LINE.share) }))
        .filter(({ share }) => share >= UNDER_THE_LINE.share)
        .sort((a, b) => b.share - a.share);
      return best?.road;
    },
  };
}
