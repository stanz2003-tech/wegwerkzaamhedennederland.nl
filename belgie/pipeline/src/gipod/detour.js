/**
 * OMLEIDING rows → the detour of a hindrance: one polyline of at most 12 points (the contract's
 * `ItemDetail.detourGeom`) and a sentence for `ItemDetail.detour`. Only detours meant for all
 * motorised traffic count; GIPOD has no text for a detour, so the sentence only says that there
 * is one.
 */

import { roundLine, thinToMax } from '../geo/simplify.js';
import { splitConsequences } from './verdict.js';
import { MOTOR_DIVERSION } from './taxonomy.js';

export const DETOUR_MAX_POINTS = 12;
/** Two parts of a detour are one line when their ends are this close (rounding of the editor). */
const JOIN_TOLERANCE_DEG = 0.0002;
const M_PER_DEG = 111_320;

/** @typedef {{ id: string, line: [number, number][], lengthM: number }} Diversion */

/** @param {number[]} a @param {number[]} b */
function near(a, b) {
  return Math.abs(a[0] - b[0]) <= JOIN_TOLERANCE_DEG && Math.abs(a[1] - b[1]) <= JOIN_TOLERANCE_DEG;
}

/** @param {number[][]} line */
export function lengthM(line) {
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const kx = Math.cos((line[i][1] * Math.PI) / 180);
    total += Math.hypot((line[i][0] - line[i - 1][0]) * kx, line[i][1] - line[i - 1][1]) * M_PER_DEG;
  }
  return total;
}

/**
 * Chain the parts of a MultiLineString that touch end to start (in either direction) and return
 * the longest chain. Parts that do not connect to it are left out.
 * @param {number[][][]} parts
 * @returns {number[][]}
 */
export function longestChain(parts) {
  const rest = parts.filter((part) => Array.isArray(part) && part.length >= 2).map((part) => [...part]);
  /** @type {number[][]} */
  let best = [];
  let bestLength = -1;
  while (rest.length > 0) {
    let chain = /** @type {number[][]} */ (rest.shift());
    for (let grown = true; grown; ) {
      grown = false;
      for (let i = 0; i < rest.length; i++) {
        const joined = joinLines(chain, rest[i]);
        if (!joined) continue;
        chain = joined;
        rest.splice(i, 1);
        grown = true;
        break;
      }
    }
    const length = lengthM(chain);
    if (length > bestLength) {
      best = chain;
      bestLength = length;
    }
  }
  return best;
}

/**
 * @param {number[][]} a @param {number[][]} b
 * @returns {number[][] | undefined} one line when an end of `b` meets an end of `a`
 */
function joinLines(a, b) {
  const aEnd = a[a.length - 1];
  if (near(aEnd, b[0])) return [...a, ...b.slice(1)];
  if (near(aEnd, b[b.length - 1])) return [...a, ...[...b].reverse().slice(1)];
  if (near(a[0], b[b.length - 1])) return [...b, ...a.slice(1)];
  if (near(a[0], b[0])) return [...[...b].reverse(), ...a.slice(1)];
  return undefined;
}

/**
 * Add the detours for motorised traffic of one page to `into`, per hindrance id.
 * @param {Map<number, Diversion[]>} into
 * @param {any[]} features   OMLEIDING features with geometry
 * @returns {number} rows used
 */
export function addDiversionRows(into, features) {
  let used = 0;
  for (const feature of features) {
    const p = feature?.properties;
    const id = Number(p?.HindranceGipodId);
    if (!p || !Number.isInteger(id) || !splitConsequences(p.Consequences).includes(MOTOR_DIVERSION)) continue;
    const g = feature.geometry;
    const parts = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : [];
    const chain = longestChain(parts);
    const line = roundLine(thinToMax(chain, DETOUR_MAX_POINTS));
    if (line.length < 2) continue;
    const diversionId = String(p.DiversionId ?? feature.id ?? '');
    const list = into.get(id) ?? [];
    if (list.some((d) => d.id === diversionId)) continue;
    list.push({ id: diversionId, line, lengthM: Math.round(lengthM(chain)) });
    into.set(id, list);
    used++;
  }
  return used;
}

/**
 * @param {Diversion[] | undefined} diversions
 * @returns {{ detour?: string, detourGeom?: [number, number][] }}
 */
export function detourOf(diversions) {
  if (!diversions || diversions.length === 0) return {};
  // Longest first; the id settles a tie so the choice does not depend on the order of the rows.
  const [longest] = [...diversions].sort((a, b) => b.lengthM - a.lengthM || (a.id < b.id ? -1 : 1));
  const detour =
    diversions.length === 1
      ? 'Er is een omleiding voor gemotoriseerd verkeer.'
      : `Er zijn ${diversions.length} omleidingen voor gemotoriseerd verkeer; de kaart toont de langste.`;
  return { detour, detourGeom: longest.line };
}
