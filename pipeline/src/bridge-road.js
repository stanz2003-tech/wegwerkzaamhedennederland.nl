/**
 * Which numbered road an open bridge lies in, and what that bridge is called. The feed has an opening
 * as a point with a waterway code; most come without a VILD location, and then without a road number. On
 * 23 September 2026 the Haringvlietbrug stood open for half an hour while the page of the A29 said
 * "Doorrijden mogelijk"; on 24 December the A7 at Kornwerderzand.
 *
 * The number comes from the course of the road itself (Nationaal Wegenbestand), not from the geocoded
 * street: that is the nearest name, so a bridge in a street beside a motorway would shut the motorway.
 * The register has the name, and the road that a bridge is known by. That one counts where the course has
 * a gap (the N15 over the Calandbrug, every s-road), not where the road runs past the bridge: the A15
 * goes through the Botlektunnel, and the Botlekbrug beside it opens every day.
 *
 * And for whom it is: one in eleven bridges in the feeds carries a cycle path, a bus lane or a railway.
 * The Ringersbrug in Alkmaar opens eighteen times a day, and no car ever waits for it.
 */
import { metersBetween } from './bridges.js';

/**
 * An opening this close to the course of a road is in that road. Of the 374 bridges in the feeds until
 * January 2027 the ones in a numbered road lie within 13 metres of it. One in a street lies nearer than
 * 18: the Lage Euvelgunnerbrug, 14 metres from the N7. The register says so, by hand.
 */
const IN_THE_ROAD_M = 15;
/** A road that comes this close to a bridge and is not under it runs past it: 59 metres at the Botlekbrug. */
const PAST_THE_BRIDGE_M = 100;
/**
 * The register has the middle of a bridge, the feed the part that opens: 623 metres apart on the
 * Haringvlietbrug. An opening without a page of its own lies 1.4 km or more from the next bridge.
 */
const SAME_BRIDGE_M = 650;
/** A melding that names a bridge lies this close to it: half of the closed line, or a detour sign before it. */
const NAMED_NEAR_M = 1000;

/** Who stands still when such a bridge opens. */
const VEHICLES_OVER = Object.freeze({ fiets: ['bicycle', 'moped'], bus: ['bicycle', 'moped', 'bus'] });

/**
 * @typedef {object} BridgeInRoad
 * @property {string=} road   absent for a bridge in a street, or beside the road it is known by: it shuts no numbered road
 * @property {string=} name
 * @property {import('./impact.js').Vehicle[]=} veh   who goes over it, when that is not everyone
 */

/** "Ringersbrug, Alkmaar": the register names the town where the same name or none was known. @param {string | undefined} name */
const withoutTown = (name) => name?.replace(/, [^,]+$/, '');

/** "Calandbrug bij Botlek Rotterdam", "Maasbrug (A73)": what people who stand at it call it. @param {string} name */
const asSpoken = (name) => name.replace(/\s+(?:bij\s|\().*$/, '');

/**
 * @param {object} options
 * @param {{ bridges: import('./bridges.js').RegistryEntry[] }} options.registry
 * @param {import('./road-course.js').RoadCourses} options.courses
 * @param {Record<string, import('./bridges.js').BridgeCode>=} options.codes
 */
export function createBridgeRoads({ registry, courses, codes = {} }) {
  const byCode = new Map(registry.bridges.flatMap((b) => [b.id, ...(b.also ?? [])].map((code) => [code, b])));

  /** @param {[number, number]} point @param {string} road @returns {string | undefined} */
  function nameAt([lon, lat], road) {
    const [nearest] = registry.bridges
      .filter((b) => b.road === road)
      .map((b) => ({ name: b.name, m: metersBetween(b, { lon, lat }) }))
      .filter(({ m }) => m <= SAME_BRIDGE_M)
      .sort((a, b) => a.m - b.m);
    return nearest?.name;
  }

  /**
   * The road under a point, else the one that the bridge there is known by, unless that runs past it.
   * @param {[number, number]} point @param {string | undefined} known
   */
  function roadOf(point, known) {
    const under = courses.roadAt(point, IN_THE_ROAD_M);
    if (under || !known) return under;
    return courses.passes(point, known, PAST_THE_BRIDGE_M) === false ? known : undefined;
  }

  /** @param {string | undefined} ris */
  const overOf = (ris) => (ris === undefined ? undefined : byCode.get(ris)?.over ?? codes[ris]?.over);

  return {
    /**
     * The names of the bridges that lie in `road`, near a point: the words of a melding say which one is shut.
     * @param {string} road @param {[number, number]} point
     */
    namesIn(road, [lon, lat]) {
      return registry.bridges
        .filter((b) => b.road === road && metersBetween(b, { lon, lat }) <= NAMED_NEAR_M && (b.hand || roadOf([b.lon, b.lat], road) === road))
        .map((b) => asSpoken(b.name));
    },

    /** Whether any road traffic goes over this bridge: a railway bridge shuts no road. @param {string | undefined} ris */
    carriesRoad: (ris) => overOf(ris) !== 'spoor',

    /**
     * The numbered road that an opening at `point` shuts, the name of the bridge and for whom it is.
     * @param {[number, number]} point
     * @param {string} [ris]   the code of the bridge in the feed, its id in the register
     * @returns {BridgeInRoad | undefined}
     */
    at(point, ris) {
      const entry = ris === undefined ? undefined : byCode.get(ris);
      const over = overOf(ris);
      // A cycle path, a railway or a street beside a numbered road is not that road; what was set by hand, a road or none, stands.
      const road = over === undefined ? (entry?.hand ? entry.road : roadOf(point, entry?.road)) : undefined;
      // The page of a bridge that is known by a road knows its own opening by the whole name (web/src/data/bridge-select.ts).
      const inRoad = entry?.road ? entry.name : road && nameAt(point, road);
      const name = inRoad ?? withoutTown(entry?.name) ?? (ris === undefined ? undefined : codes[ris]?.name);
      const veh = over && over !== 'spoor' ? [...VEHICLES_OVER[over]] : undefined;
      return road || name ? { ...(road && { road }), ...(name && { name }), ...(veh && { veh }) } : undefined;
    },
  };
}
