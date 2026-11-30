/**
 * Named road tunnels from the VILD AlertC table, for the tunnel pages (/tunnel/<slug>/).
 *
 * People search tunnels by name, not by the word "tunnel": "heinenoordtunnel dicht", "tunnel dicht
 * westerschelde", "coentunnel afgesloten" (docs/groei-onderzoek-2026-11.md §2.4). VILD 6.13.A has
 * 44 `P3.1` rows, every one a tunnel, each with its road, the water or road it passes under and a
 * point. A tunnel can have one row per carriageway or road: the Leidsche Rijntunnel has "A2" and
 * "A2 hrb" 2.3 km apart, the Koning Willem-Alexandertunnel "A2" and "N2" on the same spot. Those
 * fold into one tunnel at the middle of their points.
 *
 * Left out: rows without a road number we have pages for (the Maastunnel is on Rotterdam's own
 * "R112", which no melding carries), and generic names that are not a tunnel's own name.
 */

import { metersBetween } from './bridges.js';
import { roundCoord } from './geometry.js';

/** Rows of one tunnel lie at most this far apart (the Leidsche Rijntunnel's are 2.3 km). */
export const TUNNEL_FOLD_M = 3000;

/** Names that describe rather than name a tunnel ("Spoortunnel" on the N14 in The Hague). */
const GENERIC_NAMES = new Set(['spoortunnel', 'tunnel']);

/**
 * @typedef {object} VildTunnel
 * @property {string} id        synthetic id, "VILD-7211" (the first row's number)
 * @property {string[]} nrs     every VILD row folded into this tunnel
 * @property {string} name
 * @property {string} road      main road: an A-road before an N-road ("A2" for the KWA tunnel)
 * @property {string[]} roads   every road number of its rows, main road first
 * @property {string=} water    what it passes under, in the source spelling ("Oude Maas")
 * @property {number} lon
 * @property {number} lat
 */

const roadRank = (/** @type {string} */ r) => (/^A/i.test(r) ? 0 : /^N/i.test(r) ? 1 : 2);

/**
 * Every named tunnel of the VILD table with a usable road number, folded per physical tunnel.
 * @param {import('./vild.js').Vild} vild
 * @param {(road: string | undefined) => string | undefined} normalizeRoad
 * @returns {VildTunnel[]}
 */
export function vildTunnels(vild, normalizeRoad) {
  /** @type {(VildTunnel & { points: [number, number][] })[]} */
  const out = [];
  for (const row of vild.rows()) {
    if (row.type !== 'P3.1' || !row.name1 || !row.lonlat) continue;
    const name = row.name1.replace(/\s+/g, ' ').trim();
    if (!/tunnel/i.test(name) || GENERIC_NAMES.has(name.toLowerCase())) continue;
    const road = normalizeRoad(row.road);
    if (!road) continue;
    const [lon, lat] = roundCoord(row.lonlat);
    const fold = out.find((t) => t.name.toLowerCase() === name.toLowerCase() && metersBetween(t, { lon, lat }) < TUNNEL_FOLD_M);
    if (fold) {
      fold.nrs.push(row.nr);
      fold.points.push([lon, lat]);
      if (!fold.roads.includes(road)) fold.roads.push(road);
      if (!fold.water && row.name2) fold.water = row.name2;
      continue;
    }
    out.push({ id: `VILD-${row.nr}`, nrs: [row.nr], name, road, roads: [road], water: row.name2 || undefined, lon, lat, points: [[lon, lat]] });
  }
  return out
    .map(({ points, ...t }) => {
      const roads = [...t.roads].sort((a, b) => roadRank(a) - roadRank(b));
      const [lon, lat] = roundCoord([points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length]);
      /** @type {VildTunnel} */
      const tunnel = { ...t, road: roads[0], roads, lon, lat };
      if (!tunnel.water) delete tunnel.water;
      return tunnel;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'nl'));
}
