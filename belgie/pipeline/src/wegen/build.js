/**
 * Road registry and road lines from AWV `awv:Beheersegmenten` (the managed segments of every
 * numbered road in Flanders, EPSG:31370, `[x, y, z, m]` vertices). Pure: the download lives in
 * bin/build-wegen.js.
 *
 *  - `wegen.json`: one entry per road as people search it. An E-road made of several A-roads is one
 *    entry; the A-numbers are its `aliases`.
 *  - `wegen-lijnen.json`: per road the simplified lines of the road itself (index "000"), WGS84,
 *    5 decimals, every line stored in the direction traffic drives on it. Motorways and rings keep
 *    both carriageways (they lie 20–40 m apart and tell the direction of a measure); N-roads keep
 *    the one with rising kilometre posts, the other lies a lane width away.
 *    `extra` holds everything else filed under the road (ramps, junction connectors, parallel
 *    roads, branches): never drawn, only used to recognise the road of a measure that lies on one.
 *    The Verkeerscentrum feed is snapped to this same AWV network (111 of 132 lines lie within a
 *    metre of an AWV carriageway, 2026-12-07), so a measure on a ramp matches the ramp itself.
 */

import { slugify } from '../../../../pipeline/src/slug.js';
import { lineToWgs84, round5 } from '../geo/lambert72.js';
import { parseIdent8 } from './ident8.js';
import { chainByMeasure, lineLength, pointAtHalf, simplify, TOLERANCE_M } from './lines.js';
import { MOTORWAYS, RING_NAMES, signedRoadOf, TYPE_ORDER } from './signed-roads.js';

export const SOURCE = 'AWV Beheersegmenten (opendata.apps.mow.vlaanderen.be), modellicentie gratis hergebruik Vlaanderen v1.0';

/** A road without an index "000" is kept only when its branches add up to this (N395: 9.5 km). */
const MIN_BRANCH_ROAD_M = 2000;
/** Shorter leftovers are noise on a map (a stub at a regional border). */
const MIN_LINE_M = 50;
const MAIN_INDEX = '000';

/**
 * @typedef {object} SegmentFeature
 * @property {{ Ident8?: string | null }} properties
 * @property {{ type: string, coordinates: unknown } | null} geometry
 */

/** @typedef {{ admin: string, dir: 1|2, line: [number, number][] }} RoadLine   Lambert 72, travel direction */

/**
 * @param {readonly SegmentFeature[]} features
 * @returns {Map<string, Map<string, Record<1|2, number[][][]>>>} admin → index → direction → segments `[x, y, m]`
 */
export function groupSegments(features) {
  /** @type {Map<string, Map<string, Record<1|2, number[][][]>>>} */
  const roads = new Map();
  for (const f of features) {
    const id = parseIdent8(f.properties?.Ident8);
    if (!id || !signedRoadOf(id.admin)) continue;
    const g = f.geometry;
    const parts = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : [];
    const byIndex = roads.get(id.admin) ?? new Map();
    const byDir = byIndex.get(id.index) ?? { 1: [], 2: [] };
    for (const part of /** @type {unknown[]} */ (parts)) {
      if (!Array.isArray(part)) continue;
      const line = part.filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])).map((c) => [c[0], c[1], c[3] ?? c[2] ?? 0]);
      if (line.length >= 2) byDir[id.dir].push(line);
    }
    byIndex.set(id.index, byDir);
    roads.set(id.admin, byIndex);
  }
  return roads;
}

/**
 * The lines of one administrative road, in Lambert 72 metres, each in its direction of travel.
 * @param {string} admin
 * @param {Map<string, Record<1|2, number[][][]>>} byIndex
 * @param {number} toleranceM
 * @returns {RoadLine[]}
 */
export function linesOfRoad(admin, byIndex, toleranceM) {
  const indexes = byIndex.has(MAIN_INDEX) ? [MAIN_INDEX] : branchIndexes(byIndex);
  const bothWays = admin[0] === 'A' || admin[0] === 'R';
  /** @type {RoadLine[]} */
  const out = [];
  for (const index of indexes) {
    const byDir = /** @type {Record<1|2, number[][][]>} */ (byIndex.get(index));
    const dirs = bothWays ? [1, 2] : byDir[1].length > 0 ? [1] : [2];
    for (const dir of /** @type {(1|2)[]} */ (dirs)) {
      for (const chained of chainByMeasure(byDir[dir])) {
        if (lineLength(chained) < MIN_LINE_M) continue;
        const simplified = simplify(chained, toleranceM);
        out.push({ admin, dir, line: dir === 1 ? simplified : [...simplified].reverse() });
      }
    }
  }
  return out;
}

/**
 * Ramps, connectors, parallel roads and branches of a road that has a main line: one direction
 * each (they are one-way, or the two directions share their geometry).
 * @param {string} admin
 * @param {Map<string, Record<1|2, number[][][]>>} byIndex
 * @param {number} toleranceM
 * @returns {RoadLine[]}
 */
export function extraLinesOfRoad(admin, byIndex, toleranceM) {
  if (!byIndex.has(MAIN_INDEX)) return [];
  /** @type {RoadLine[]} */
  const out = [];
  for (const index of [...byIndex.keys()].filter((i) => i !== MAIN_INDEX).sort()) {
    const byDir = /** @type {Record<1|2, number[][][]>} */ (byIndex.get(index));
    const dir = byDir[1].length > 0 ? 1 : 2;
    for (const chained of chainByMeasure(byDir[dir])) {
      if (lineLength(chained) >= MIN_LINE_M) out.push({ admin, dir, line: simplify(chained, toleranceM) });
    }
  }
  return out;
}

/** @param {Map<string, Record<1|2, number[][][]>>} byIndex */
function branchIndexes(byIndex) {
  let total = 0;
  for (const byDir of byIndex.values()) for (const s of byDir[1]) total += lineLength(s);
  return total >= MIN_BRANCH_ROAD_M ? [...byIndex.keys()].sort() : [];
}

/** @param {string} road */
function roadNumber(road) {
  return Number(road.slice(1));
}

/** @param {{ road: string, type: string }} a @param {{ road: string, type: string }} b */
function byTypeThenNumber(a, b) {
  return TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || roadNumber(a.road) - roadNumber(b.road);
}

/**
 * @param {string} road
 * @param {string[]} admins
 */
function namesOf(road, admins) {
  const names = admins.map((a) => MOTORWAYS[a]?.name).filter((n) => n !== undefined);
  return RING_NAMES[road] ? [RING_NAMES[road], ...names] : names;
}

/**
 * One registry entry plus the WGS84 lines of the road.
 * @param {string} road
 * @param {import('./signed-roads.js').BeRoadType} type
 * @param {RoadLine[]} roadLines
 * @param {RoadLine[]} extraLines
 */
function entryOf(road, type, roadLines, extraLines) {
  const admins = [...new Set(roadLines.map((l) => l.admin))].sort((a, b) => roadNumber(a) - roadNumber(b));
  const kept = roadLines.map((l) => ({ admin: l.admin, line: lineToWgs84(l.line) })).filter((l) => l.line.length >= 2);
  const longest = roadLines.reduce((best, l) => (lineLength(l.line) > lineLength(best.line) ? l : best));
  const [lon, lat] = lineToWgs84([pointAtHalf(longest.line)])[0];
  const all = kept.flatMap((l) => l.line);
  const bbox = [Math.min(...all.map((c) => c[0])), Math.min(...all.map((c) => c[1])), Math.max(...all.map((c) => c[0])), Math.max(...all.map((c) => c[1]))];
  const extra = extraLines.map((l) => lineToWgs84(l.line)).filter((l) => l.length >= 2);
  const lines = { lines: kept.map((l) => l.line), ...(type === 'E' || type === 'A' ? { adm: kept.map((l) => l.admin) } : {}), ...(extra.length > 0 ? { extra } : {}) };
  return {
    entry: { road, slug: slugify(road), type, names: namesOf(road, admins), lon, lat, bbox: bbox.map(round5), points: all.length, aliases: admins.filter((a) => a !== road) },
    lines,
  };
}

/**
 * @param {readonly SegmentFeature[]} features   awv:Beheersegmenten in EPSG:31370
 * @param {{ version: string, toleranceM?: number }} options
 * @returns {{ wegen: { version: string, source: string, roads: object[] }, lijnen: { version: string, source: string, toleranceM: number, roads: Record<string, { lines: [number, number][][], adm?: string[], extra?: [number, number][][] }> } }}
 */
export function buildRoadData(features, { version, toleranceM = TOLERANCE_M }) {
  /** @type {Map<string, { type: import('./signed-roads.js').BeRoadType, lines: RoadLine[], extra: RoadLine[] }>} */
  const bySigned = new Map();
  const grouped = groupSegments(features);
  for (const admin of [...grouped.keys()].sort()) {
    const signed = /** @type {{ road: string, type: import('./signed-roads.js').BeRoadType }} */ (signedRoadOf(admin));
    const byIndex = /** @type {Map<string, Record<1|2, number[][][]>>} */ (grouped.get(admin));
    const lines = linesOfRoad(admin, byIndex, toleranceM);
    if (lines.length === 0) continue;
    const bucket = bySigned.get(signed.road) ?? { type: signed.type, lines: [], extra: [] };
    bySigned.set(signed.road, { type: bucket.type, lines: [...bucket.lines, ...lines], extra: [...bucket.extra, ...extraLinesOfRoad(admin, byIndex, toleranceM)] });
  }
  const built = [...bySigned.entries()].map(([road, b]) => entryOf(road, b.type, b.lines, b.extra)).sort((a, b) => byTypeThenNumber(a.entry, b.entry));
  return {
    wegen: { version, source: SOURCE, roads: built.map((b) => b.entry) },
    lijnen: { version, source: SOURCE, toleranceM, roads: Object.fromEntries(built.map((b) => [b.entry.road, b.lines])) },
  };
}
