/**
 * The numbered road a melding is on: what roads.js reads in it, checked against the course of that road
 * (road-course.js). A number can be that of the road beside it. A gemeente picks a point of the location
 * table and gets the number of the nearest road with it, the words name the road the works are for, and
 * the nearest "street" of a side road can be called "N337". The page of that road then says it is shut:
 * on 2 January 2027 the whole N206 at Leiden, for a street beside it.
 *
 * Rijkswaterstaat files its own roads by the carriageway, so its numbers stand.
 */
import { detectRoad, normalizeVildRoad, publisherMayNameRoad, roadFromRoadNumberField, roadTypeOf } from './roads.js';

/**
 * A line of which less than this share comes this near to a road is beside it. Junctions, ramps and roads
 * with a wide verge keep their number: the whole line need not be on the road.
 */
const BESIDE = { nearM: 30, share: 0.2 };

/** @typedef {import('./road-course.js').RoadCourses} RoadCourses */
/** @typedef {import('./geometry.js').Geometry} Geometry */
/** @typedef {import('./roads.js').RoadType} RoadType */

/**
 * @typedef {object} MeldingRoad
 * @property {string=} road
 * @property {RoadType} roadType
 * @property {boolean} isInTable   false when the location in the table is another place: then its names and direction are not those of this melding either
 */

/**
 * @typedef {object} Judged
 * @property {RoadType} judgeAs   the kind of road for the verdict: where nobody gave a number a closed carriageway is the
 *                                whole street, and the number that we found makes that no lighter
 */

/** "N206 Vrouwenweg" where the nearest street is the Vrouwenweg: the street is meant. @param {string | undefined} field @param {string | undefined} street */
function namesTheStreet(field, street) {
  const name = field?.trim().replace(/^[A-Za-z]\d{1,3}[\s:,;-]+/, '');
  return Boolean(street && name && name.toLowerCase() === street.trim().toLowerCase());
}

/**
 * @param {object} input
 * @param {string=} input.roadNr       sit:roadOrJunctionNumber
 * @param {string=} input.vildRoad     ROADNUMBER in the location table
 * @param {(string | undefined)[]=} input.texts
 * @param {string=} input.street       the nearest street
 * @param {string=} input.publisher
 * @param {Geometry} input.geometry
 * @param {RoadCourses=} input.courses
 * @returns {MeldingRoad & Judged}
 */
export function roadOfMelding({ courses, geometry, ...named }) {
  const filed = detectRoad(named);
  const asFiled = () => ({ ...filed, isInTable: true, judgeAs: filed.roadType });
  if (!courses || /^Rijkswaterstaat/.test(named.publisher ?? '')) return asFiled();
  const isBeside = (/** @type {string} */ road) => (courses.shareNear(geometry, road, BESIDE.nearM) ?? 1) < BESIDE.share;

  const field = roadFromRoadNumberField(named.roadNr);
  if (field && !(namesTheStreet(named.roadNr, named.street) && isBeside(field))) return asFiled();

  const under = courses.under(geometry);
  const table = normalizeVildRoad(named.vildRoad);
  const isOnTable = table !== undefined && !isBeside(table) && (!under || courses.isOn(geometry, table) !== false);
  if (isOnTable) {
    const onTable = detectRoad({ ...named, roadNr: undefined });
    return { ...onTable, isInTable: true, judgeAs: onTable.roadType };
  }

  const guess = detectRoad({ texts: named.texts, street: named.street, publisher: named.publisher }).road;
  const road = under ?? (guess && courses.isOn(geometry, guess) !== false ? guess : undefined);
  const mayClose = road?.[0] !== 'A' || publisherMayNameRoad(named.publisher);
  const found = typed(mayClose ? road : undefined);
  return { ...found, isInTable: table === undefined, judgeAs: filed.road ? found.roadType : 'lokaal' };
}

/**
 * The road that an open bridge shuts, and the name of the bridge. A bridge is a point, so here the course
 * counts to the metre: the N445 has gone round Leiden for years, and the table still has it over the Zijlbrug.
 * @param {object} input
 * @param {Geometry} input.geometry
 * @param {RoadCourses=} input.courses
 * @param {{ road?: string, from?: string }=} input.alertC          the location in the table
 * @param {import('./bridge-road.js').BridgeInRoad=} input.bridge   what the course and the register say
 * @returns {MeldingRoad & { name?: string }}
 */
export function roadOfOpening({ geometry, courses, alertC, bridge }) {
  const table = normalizeVildRoad(alertC?.road);
  // A location in the table without a road number says something too: that bridge is in a street, so the
  // road beside it does not count, nor the name of the bridge in that road.
  if (alertC?.road && !table) return { ...typed(undefined), isInTable: true, name: (bridge?.road ? undefined : bridge?.name) ?? alertC.from ?? bridge?.name };
  const isOnTable = table !== undefined && !bridge?.veh && courses?.isOn(geometry, table) !== false;
  return { ...typed(isOnTable ? table : bridge?.road), isInTable: table === undefined || isOnTable, name: bridge?.name ?? alertC?.from };
}

/** @param {string | undefined} road */
const typed = (road) => ({ road, roadType: roadTypeOf(road) });
