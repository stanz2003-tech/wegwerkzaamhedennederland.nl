/**
 * AWV `Ident8`: the key of a numbered road in every AWV dataset.
 *
 *   N 368 000 1
 *   │ │   │   └ direction: 1 = with rising kilometre posts, 2 = against
 *   │ │   └──── index: "000" is the road itself; anything else is a ramp, a connector at a
 *   │ │               junction, a parallel road or a branch (tallied on awv:Beheersegmenten,
 *   │ │               2026-12-07: 3,854 of 9,719 segments are "000", they hold 13,106 of 14,900 km)
 *   │ └──────── number, zero padded
 *   └────────── A motorway, R ring, N regional road, B link road, T former tram or service road
 */

import { signedRoadOf } from './signed-roads.js';

const IDENT8_RE = /^([ABNRT])(\d{3})(\d{3})([12])$/;
const MAIN_INDEX = '000';

/**
 * @typedef {object} Ident8
 * @property {string} admin    administrative number: "A10", "R0", "N60"
 * @property {string} letter   A, B, N, R or T
 * @property {string} index    "000" for the road itself
 * @property {1|2} dir
 * @property {boolean} main
 */

/**
 * @param {unknown} value
 * @returns {Ident8 | undefined} undefined when the value is not a well-formed Ident8
 */
export function parseIdent8(value) {
  if (typeof value !== 'string') return undefined;
  const m = value.trim().toUpperCase().match(IDENT8_RE);
  if (!m) return undefined;
  return {
    admin: `${m[1]}${Number(m[2])}`,
    letter: m[1],
    index: m[3],
    dir: /** @type {1|2} */ (Number(m[4])),
    main: m[3] === MAIN_INDEX,
  };
}

/**
 * The road as signs show it, for an AWV `Ident8`: "A0100001" → E40, "N3680001" → N368.
 * @param {unknown} ident8
 * @returns {{ road: string, type: import('./signed-roads.js').BeRoadType, admin: string, dir: 1|2, main: boolean } | undefined}
 *   undefined for a malformed value and for B- and T-roads
 */
export function roadOfIdent8(ident8) {
  const parsed = parseIdent8(ident8);
  if (!parsed) return undefined;
  const signed = signedRoadOf(parsed.admin);
  if (!signed) return undefined;
  return { road: signed.road, type: signed.type, admin: parsed.admin, dir: parsed.dir, main: parsed.main };
}
