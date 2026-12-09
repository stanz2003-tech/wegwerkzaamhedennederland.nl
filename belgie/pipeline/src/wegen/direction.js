/**
 * "Richting Gent": the next place the signs name, ahead of a point on a motorway.
 *
 * The Belgian TMC location table (BE 601), which would give from/to names for the AlertC codes in
 * the Verkeerscentrum feed, is not published as open data (searched 2026-12-08: not on
 * verkeerscentrum.be/data, not in the Flemish data portal). The direction is therefore read from
 * the geometry: the feed is snapped to the AWV carriageways, each road line of
 * `wegen-lijnen.json` is stored in its direction of travel, and `MOTORWAYS[..].nodes` lists the
 * places along it.
 */

import { segmentDistance2 } from './lines.js';
import { toLocal } from './match.js';
import { MOTORWAYS } from './signed-roads.js';

/** A place this close ahead is where you are, not where you are going. */
export const AHEAD_MARGIN_M = 3000;

/**
 * Distance along `line` to the point on it nearest to `p`, and how far `p` lies from the line.
 * @param {readonly [number, number][]} line   local metres
 * @param {readonly [number, number]} p
 */
export function chainage(line, p) {
  let best = { along: 0, off: Infinity };
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const off = Math.sqrt(segmentDistance2(p, a, b));
    if (off < best.off) {
      const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
      best = { along: walked + t * len, off };
    }
    walked += len;
  }
  return best;
}

/**
 * @param {string | undefined} admin                 administrative number of the line: "A10"
 * @param {readonly number[][] | undefined} line     the road line, WGS84, in its direction of travel
 * @param {readonly number[] | undefined} at         [lon, lat] of the measure
 * @param {number} [marginM]
 * @returns {string | undefined} the label of the next node ahead; undefined when the road has no nodes
 */
export function nextPlaceAhead(admin, line, at, marginM = AHEAD_MARGIN_M) {
  const nodes = admin ? MOTORWAYS[admin]?.nodes : undefined;
  if (!nodes || !line || line.length < 2 || !at) return undefined;
  const local = line.map(toLocal);
  const here = chainage(local, toLocal(at)).along;
  const ahead = nodes
    .map(([label, lon, lat]) => ({ label, ...chainage(local, toLocal([lon, lat])) }))
    .filter((n) => n.along > here + marginM)
    .sort((a, b) => a.along - b.along || a.off - b.off);
  if (ahead.length > 0) return ahead[0].label;
  // Past the last named place: the road still ends somewhere, and that is the last node this way.
  const last = nodes.map(([label, lon, lat]) => ({ label, ...chainage(local, toLocal([lon, lat])) })).sort((a, b) => b.along - a.along || a.off - b.off)[0];
  return last.along > here ? last.label : undefined;
}
