/**
 * VILD (Dutch TMC/AlertC location table 6.13.A) lookup.
 *
 * `static/vild.json`: `{version, date, source, fields, loc: {"<LOC_NR>": row}}`
 * with `row = [type, road, roadName, name1, name2, [lon, lat] | null, linRef, areaRef, hectoPos]`.
 * Point rows (P*) reference their road segment via `linRef` → an L row whose
 * name1/name2 are the route ends ("Amsterdam" → "Osnabrück"). P3.2 rows are
 * bridges (name1 = bridge name, name2 = water).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_VILD_PATH = fileURLToPath(new URL('../static/vild.json', import.meta.url));

/**
 * @typedef {object} VildRow
 * @property {string} nr
 * @property {string} type
 * @property {string} road
 * @property {string} roadName
 * @property {string} name1
 * @property {string} name2
 * @property {[number, number] | null} lonlat
 * @property {number} linRef
 * @property {number} areaRef
 * @property {number} hectoPos
 */

/**
 * @typedef {object} AlertCInfo
 * @property {string=} road
 * @property {string=} roadName
 * @property {string=} from       start of the stretch in the direction of travel (AlertC secondary)
 * @property {string=} to         end of the stretch = the direction (AlertC primary)
 * @property {string=} dir
 * @property {string=} route      "Amsterdam → Osnabrück"
 * @property {[number, number]=} point
 */

const MAX_HOPS = 6;

/**
 * Where a road ends on another one, VILD names the point after that road's junction: "A18: Varsseveld" on
 * the N18. In a title or a sentence the place goes first: "Varsseveld (A18)". A point named after the road
 * itself is just the place, for the road is in front of the title: "N276 · Sittard".
 * @param {string | undefined} name
 * @param {string | undefined} ownRoad
 */
function pointName(name, ownRoad) {
  const m = /^([A-Za-z]\d{1,3}[A-Za-z]?)\s*:\s*(\S.*)$/.exec(name ?? '');
  if (!m) return name;
  return m[1] === ownRoad ? m[2] : `${m[2]} (${m[1]})`;
}

/**
 * @param {Record<string, unknown[]>} loc  raw `loc` object from vild.json
 */
export function createVild(loc) {
  /** @type {Map<string, VildRow>} */
  const cache = new Map();

  /** @param {string | number | undefined} nr @returns {VildRow | undefined} */
  function lookup(nr) {
    if (nr === undefined || nr === null) return undefined;
    const key = String(nr);
    const cached = cache.get(key);
    if (cached) return cached;
    const raw = loc[key];
    if (!Array.isArray(raw)) return undefined;
    /** @type {VildRow} */
    const row = {
      nr: key,
      type: String(raw[0] ?? ''),
      road: String(raw[1] ?? ''),
      roadName: String(raw[2] ?? ''),
      name1: String(raw[3] ?? ''),
      name2: String(raw[4] ?? ''),
      lonlat: Array.isArray(raw[5]) && raw[5].length === 2 ? [Number(raw[5][0]), Number(raw[5][1])] : null,
      linRef: Number(raw[6] ?? 0),
      areaRef: Number(raw[7] ?? 0),
      hectoPos: Number(raw[8] ?? -1),
    };
    cache.set(key, row);
    return row;
  }

  /**
   * Follow `linRef` to the first L row that carries route names.
   * @param {string | number | undefined} nr
   * @returns {VildRow | undefined}
   */
  function routeRow(nr) {
    let row = lookup(nr);
    for (let hop = 0; row && hop < MAX_HOPS; hop++) {
      if (row.type.startsWith('L') && (row.name1 || row.name2)) return row;
      if (!row.linRef) return undefined;
      row = lookup(row.linRef);
    }
    return undefined;
  }

  /** @param {string | number | undefined} nr */
  function routeName(nr) {
    const row = routeRow(nr);
    if (!row) return undefined;
    if (row.name1 && row.name2) return `${row.name1} → ${row.name2}`;
    return row.name1 || row.name2 || undefined;
  }

  /** @param {string | number | undefined} nr @returns {[number, number] | undefined} */
  function point(nr) {
    const row = lookup(nr);
    return row?.lonlat ?? undefined;
  }

  /**
   * Describe an AlertC reference: road number, road name, from/to and point.
   *
   * An AlertC linear location names its head as the primary location (the downstream end,
   * where the measure ends in the direction of travel) and its tail as the secondary one, so
   * traffic drives secondary → primary: `from` = secondary, `to` = primary, and `to` is the
   * direction ("richting <to>"). Checked with `bin/check-direction.js` on the NDW feeds of
   * 2026-10-12: the gml line runs secondary → primary in 1,744 of 1,750 clear cases, and for
   * 2,091 of 2,130 pairs of opposite measures on one stretch, each measure's line lies to the
   * right of its twin's when looking from its own secondary to its own primary location (Dutch
   * right-hand traffic). A single named location (an AlertC point, a linear one whose ends
   * share a name, or one end missing from the table) is `from`.
   * @param {{ p?: string, s?: string, dir?: string } | undefined} alertC
   * @returns {AlertCInfo | undefined}
   */
  function describe(alertC) {
    if (!alertC) return undefined;
    const primary = lookup(alertC.p);
    const secondary = lookup(alertC.s);
    if (!primary && !secondary) return undefined;
    const base = primary ?? secondary;
    const route = routeRow(base?.nr);
    /** @type {AlertCInfo} */
    const info = {};
    const road = base?.road || route?.road;
    if (road) info.road = road;
    const roadName = base?.roadName || route?.roadName;
    if (roadName) info.roadName = roadName;
    const head = pointName(primary?.name1, road);
    const tail = pointName(secondary?.name1, road);
    if (head && tail && tail !== head) {
      info.from = tail;
      info.to = head;
    } else if (head || tail) {
      info.from = head || tail;
    }
    if (alertC.dir === 'positive' || alertC.dir === 'negative' || alertC.dir === 'both') info.dir = alertC.dir;
    const name = routeName(base?.nr);
    if (name) info.route = name;
    const pt = primary?.lonlat ?? secondary?.lonlat;
    if (pt) info.point = pt;
    return info;
  }

  /** Iterate all rows (used by the static list builders). */
  function* rows() {
    for (const key of Object.keys(loc)) {
      const row = lookup(key);
      if (row) yield row;
    }
  }

  return { lookup, routeRow, routeName, point, describe, rows, size: Object.keys(loc).length };
}

/** @typedef {ReturnType<typeof createVild>} Vild */

/**
 * @param {string} [path]
 * @returns {Vild}
 */
export function loadVild(path = DEFAULT_VILD_PATH) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!raw || typeof raw.loc !== 'object') throw new Error(`Invalid VILD table: ${path}`);
  return createVild(raw.loc);
}
