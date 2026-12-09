/**
 * Which numbered road does a geometry lie on? The Verkeerscentrum feed has coordinates but no
 * road number or name, so its lines and points are laid over the road lines of
 * `static/wegen-lijnen.json` (src/wegen/build.js).
 *
 * A grid index holds every segment of every road line. A geometry is sampled along its length;
 * each sample votes for the roads within the tolerance, and the road most samples agree on wins.
 * One vote is not enough for a line: a motorway measure passes over or under several N-roads, and
 * each of those collects a single sample.
 */

import { distance, segmentDistance2 } from './lines.js';

/** How far a sample may lie from the road line: simplification (15 m) + the other lane + a ramp nose. */
export const TOLERANCE_M = 40;
/** A road needs this share of the samples of a line. */
export const MIN_SHARE = 0.5;

const CELL_M = 200;
const INDEX_STEP_M = 100;
const SAMPLE_STEP_M = 75;
const MAX_SAMPLES = 40;
const M_PER_DEG_LAT = 111_320;
/** Flanders lies between 50.7° and 51.5° N; one scale for the whole region is within 1%. */
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((51.1 * Math.PI) / 180);

/** @typedef {[number, number]} XY */
/** @typedef {{ road: string, line: number, a: XY, b: XY }} Segment */
/** @typedef {{ type: 'Point', coordinates: number[] } | { type: 'LineString', coordinates: number[][] } | { type: 'MultiLineString', coordinates: number[][][] }} Geometry */

/**
 * @typedef {object} RoadMatch
 * @property {string} road          as on the signs: "E40"
 * @property {number} distanceM     mean distance of the agreeing samples to the road line
 * @property {number} confidence    share of the samples that lie on this road (0–1)
 * @property {number} line          index of the road line most samples lie on (the carriageway); -1 = a ramp or branch (`extra`)
 * @property {string=} admin        administrative number of that line: "A10"
 * @property {1|-1|0} along         1 = the geometry runs the way traffic drives on that line, -1 = against, 0 = unknown (a point, a ramp)
 * @property {[number, number]} at  [lon, lat] of the middle sample
 */

/** @param {readonly number[]} c @returns {XY} */
export function toLocal(c) {
  return [c[0] * M_PER_DEG_LON, c[1] * M_PER_DEG_LAT];
}

/** @param {number} x @param {number} y */
function cellKey(x, y) {
  return `${Math.floor(x / CELL_M)}:${Math.floor(y / CELL_M)}`;
}

/** Line index of the segments of `extra` lines: ramps and branches, which say nothing about direction. */
export const EXTRA_LINE = -1;

/**
 * @param {Record<string, { lines: number[][][], extra?: number[][][] }>} roads
 * @returns {Map<string, Segment[]>}
 */
function buildIndex(roads) {
  /** @type {Map<string, Segment[]>} */
  const grid = new Map();
  for (const [road, value] of Object.entries(roads)) {
    value.lines.forEach((line, lineIndex) => {
      const xy = line.map(toLocal);
      for (let i = 1; i < xy.length; i++) addSegment(grid, { road, line: lineIndex, a: xy[i - 1], b: xy[i] });
    });
    for (const line of value.extra ?? []) {
      const xy = line.map(toLocal);
      for (let i = 1; i < xy.length; i++) addSegment(grid, { road, line: EXTRA_LINE, a: xy[i - 1], b: xy[i] });
    }
  }
  return grid;
}

/** @param {Map<string, Segment[]>} grid @param {Segment} segment */
function addSegment(grid, segment) {
  const steps = Math.max(1, Math.ceil(distance(segment.a, segment.b) / INDEX_STEP_M));
  let lastKey = '';
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const key = cellKey(segment.a[0] + (segment.b[0] - segment.a[0]) * t, segment.a[1] + (segment.b[1] - segment.a[1]) * t);
    if (key === lastKey) continue;
    lastKey = key;
    const cell = grid.get(key);
    if (cell) cell.push(segment);
    else grid.set(key, [segment]);
  }
}

/**
 * Up to `MAX_SAMPLES` points along the geometry, with the local heading at each.
 * @param {Geometry} geometry
 * @returns {{ p: XY, heading?: XY }[]}
 */
export function samplesOf(geometry) {
  if (geometry.type === 'Point') return [{ p: toLocal(geometry.coordinates) }];
  const parts = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
  const lines = parts.map((part) => part.map(toLocal)).filter((l) => l.length >= 2);
  const total = lines.reduce((sum, l) => sum + lengthOf(l), 0);
  if (total === 0) return lines.length > 0 ? [{ p: lines[0][0] }] : [];
  const step = Math.max(SAMPLE_STEP_M, total / (MAX_SAMPLES - 1));
  return lines.flatMap((l) => samplesOfLine(l, step));
}

/** @param {XY[]} line */
function lengthOf(line) {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distance(line[i - 1], line[i]);
  return total;
}

/** @param {XY[]} line @param {number} step */
function samplesOfLine(line, step) {
  /** @type {{ p: XY, heading?: XY }[]} */
  const out = [];
  let next = 0;
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = distance(a, b);
    if (len === 0) continue;
    const heading = /** @type {XY} */ ([(b[0] - a[0]) / len, (b[1] - a[1]) / len]);
    while (next <= walked + len) {
      const t = (next - walked) / len;
      out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading });
      next += step;
    }
    walked += len;
  }
  const last = line[line.length - 1];
  if (out.length > 0 && distance(out[out.length - 1].p, last) > step / 2) out.push({ p: last, heading: out[out.length - 1].heading });
  return out;
}

/**
 * The nearest segment of every road within the tolerance of one sample.
 * @param {Map<string, Segment[]>} grid @param {XY} p @param {number} toleranceM
 * @returns {Map<string, { d: number, segment: Segment }>}
 */
function nearestPerRoad(grid, p, toleranceM) {
  /** @type {Map<string, { d: number, segment: Segment }>} */
  const best = new Map();
  const reach = Math.ceil(toleranceM / CELL_M);
  const cx = Math.floor(p[0] / CELL_M);
  const cy = Math.floor(p[1] / CELL_M);
  for (let ix = cx - reach; ix <= cx + reach; ix++) {
    for (let iy = cy - reach; iy <= cy + reach; iy++) {
      for (const segment of grid.get(`${ix}:${iy}`) ?? []) {
        const d = Math.sqrt(segmentDistance2(p, segment.a, segment.b));
        if (d > toleranceM) continue;
        const known = best.get(segment.road);
        if (!known || d < known.d) best.set(segment.road, { d, segment });
      }
    }
  }
  return best;
}

/** @typedef {{ hits: number, sum: number, lines: Map<number, number>, along: number }} Tally */

/**
 * @param {Map<string, Tally>} tallies
 * @param {{ p: XY, heading?: XY }} sample
 * @param {Map<string, { d: number, segment: Segment }>} near
 */
function vote(tallies, sample, near) {
  for (const [road, { d, segment }] of near) {
    const t = tallies.get(road) ?? { hits: 0, sum: 0, lines: new Map(), along: 0 };
    t.hits += 1;
    t.sum += d;
    t.lines.set(segment.line, (t.lines.get(segment.line) ?? 0) + 1);
    if (sample.heading && segment.line !== EXTRA_LINE) {
      const len = distance(segment.a, segment.b) || 1;
      t.along += (sample.heading[0] * (segment.b[0] - segment.a[0]) + sample.heading[1] * (segment.b[1] - segment.a[1])) / len;
    }
    tallies.set(road, t);
  }
}

/**
 * @param {{ roads: Record<string, { lines: number[][][], adm?: string[], extra?: number[][][] }> }} lijnen   `static/wegen-lijnen.json`
 * @returns {(geometry: Geometry | null | undefined, options?: { toleranceM?: number }) => RoadMatch | undefined}
 */
export function createRoadMatcher(lijnen) {
  const roads = lijnen?.roads ?? {};
  const grid = buildIndex(roads);
  return function matchRoad(geometry, options = {}) {
    if (!geometry || !Array.isArray(geometry.coordinates)) return undefined;
    const samples = samplesOf(geometry);
    if (samples.length === 0) return undefined;
    /** @type {Map<string, Tally>} */
    const tallies = new Map();
    for (const sample of samples) vote(tallies, sample, nearestPerRoad(grid, sample.p, options.toleranceM ?? TOLERANCE_M));
    const ranked = [...tallies.entries()].sort((a, b) => b[1].hits - a[1].hits || a[1].sum / a[1].hits - b[1].sum / b[1].hits || a[0].localeCompare(b[0]));
    const winner = ranked[0];
    if (!winner || winner[1].hits / samples.length < MIN_SHARE) return undefined;
    const [road, tally] = winner;
    const line = [...tally.lines.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    const mid = samples[Math.floor(samples.length / 2)].p;
    return {
      road,
      distanceM: Math.round((tally.sum / tally.hits) * 10) / 10,
      confidence: Math.round((tally.hits / samples.length) * 100) / 100,
      line,
      admin: roads[road].adm?.[line],
      along: line === EXTRA_LINE || !samples[0].heading ? 0 : tally.along > 0 ? 1 : tally.along < 0 ? -1 : 0,
      at: [mid[0] / M_PER_DEG_LON, mid[1] / M_PER_DEG_LAT],
    };
  };
}
