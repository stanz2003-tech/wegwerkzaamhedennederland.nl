/**
 * Verkeerscentrum situation → category, verdict (`imp`), sub type and the measures as published
 * (belgie/README.md, "Verkeerscentrum DATEX II → item"). One situation becomes one item with the
 * heaviest verdict of its records, like the Dutch `impactOf()` (pipeline/src/impact.js).
 *
 * Every record type and every management type has an explicit row below. What is not in a table is
 * reported: the item becomes `overig` / `onbekend` and the type is counted in `meta.unknownTypes`.
 */

/** @typedef {'dicht'|'rijbaan'|'hinder'|'geen'|'onbekend'} Impact */
/** @typedef {'werk'|'afsluiting'|'file'|'incident'|'evenement'|'overig'} Category */
/** @typedef {'car'|'lorry'|'bicycle'|'moped'|'bus'|'agricultural'|'other'} Vehicle */

/** Heavier wins. `onbekend` outranks `geen`: "we do not know" must not read as "no hindrance". */
export const IMPACT_RANK = Object.freeze({ geen: 0, onbekend: 1, hinder: 2, rijbaan: 3, dicht: 4 });

/**
 * `roadOrCarriagewayOrLaneManagementType` → verdict. The first six rows are in the feed of
 * 2026-12-07 (laneClosures 191, newRoadworksLayout 86, narrowLanes 28, roadClosed 17,
 * doNotUseSpecifiedLanesOrCarriageways 8, singleAlternateLineTraffic 5); the others are the rest
 * of the DATEX II v3 enumeration, so a type that turns up later is mapped on purpose.
 */
export const LANE_MANAGEMENT = Object.freeze({
  roadClosed: 'dicht',
  laneClosures: 'hinder',
  newRoadworksLayout: 'hinder',
  narrowLanes: 'hinder',
  doNotUseSpecifiedLanesOrCarriageways: 'hinder',
  singleAlternateLineTraffic: 'hinder',
  carriagewayClosures: 'rijbaan',
  closedPermanentlyForTheWinter: 'dicht',
  overnightClosures: 'dicht',
  contraflow: 'hinder',
  lanesDeviated: 'hinder',
  intermittentShortTermClosures: 'hinder',
  rollingRoadBlock: 'hinder',
  keepToTheLeft: 'hinder',
  keepToTheRight: 'hinder',
  useSpecifiedLanesOrCarriageways: 'hinder',
  turnAroundInOperation: 'hinder',
  heightRestrictionInOperation: 'hinder',
  weightRestrictionInOperation: 'hinder',
  clearALaneForEmergencyVehicles: 'hinder',
  clearALaneForSnowploughsAndGrittingVehicles: 'hinder',
  carPoolLaneInOperation: 'geen',
  hardShoulderRunningInOperation: 'geen',
  rushHourLaneInOperation: 'geen',
  tidalFlowLaneInOperation: 'geen',
  useOfSpecifiedLanesOrCarriagewaysAllowed: 'geen',
  useUnderpass: 'geen',
  roadCleared: 'geen',
  other: 'onbekend',
});

/** `generalNetworkManagementType` values that slow traffic down; anything else says too little. */
const GNM_HINDER = new Set(['temporaryTrafficLights', 'trafficBeingManuallyDirected', 'tollGatesOpen', 'bridgeSwingInOperation']);

const CLOSURES = new Set(['dicht', 'rijbaan']);
const WORKS = new Set(['MaintenanceWorks', 'ConstructionWorks']);
const INCIDENTS = new Set(['Accident', 'VehicleObstruction', 'GeneralObstruction', 'EnvironmentalObstruction', 'AnimalPresenceObstruction', 'InfrastructureDamageObstruction']);
const MEASURES = new Set(['RoadOrCarriagewayOrLaneManagement', 'SpeedManagement', 'GeneralNetworkManagement', 'ReroutingManagement']);

/** Which measure names a works item when it has several: the one a driver notices most. */
const SUB_PRIORITY = Object.freeze(['laneClosures', 'singleAlternateLineTraffic', 'contraflow', 'lanesDeviated', 'narrowLanes', 'doNotUseSpecifiedLanesOrCarriageways', 'newRoadworksLayout']);

const VEHICLE_GROUPS = Object.freeze({
  car: 'car',
  carWithTrailer: 'car',
  carWithCaravan: 'car',
  van: 'car',
  motorcycle: 'car',
  lorry: 'lorry',
  heavyGoodsVehicle: 'lorry',
  heavyVehicle: 'lorry',
  articulatedVehicle: 'lorry',
  largeGoodsVehicle: 'lorry',
  bus: 'bus',
  bicycle: 'bicycle',
  moped: 'moped',
  agriculturalVehicle: 'agricultural',
});
const VEHICLE_ORDER = Object.freeze(['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'other']);
const ALL_TRAFFIC = new Set(['anyVehicle']);
const MAX_MEASURES = 8;

/**
 * The verdict of one record, or `unknown` when its type has no row.
 * @param {import('./parse.js').VcRecord} rec
 * @returns {{ imp: Impact, unknown?: string }}
 */
export function recordImpact(rec) {
  switch (rec.type) {
    case 'RoadOrCarriagewayOrLaneManagement': {
      const lane = rec.lane ?? 'other';
      return Object.hasOwn(LANE_MANAGEMENT, lane) ? { imp: LANE_MANAGEMENT[lane] } : { imp: 'onbekend', unknown: `${rec.type}:${lane}` };
    }
    case 'SpeedManagement':
      return { imp: 'hinder' };
    case 'GeneralNetworkManagement':
      return { imp: GNM_HINDER.has(rec.gnm ?? '') ? 'hinder' : 'onbekend' };
    case 'ReroutingManagement':
    case 'PublicEvent':
      return { imp: 'geen' };
    case 'AbnormalTraffic':
      return { imp: 'hinder' };
    default:
      if (WORKS.has(rec.type) || INCIDENTS.has(rec.type)) return { imp: 'hinder' };
      return { imp: 'onbekend', unknown: rec.type };
  }
}

/** @param {string} lane */
function laneImpact(lane) {
  return Object.hasOwn(LANE_MANAGEMENT, lane) ? LANE_MANAGEMENT[lane] : undefined;
}

/** @param {string} s */
function lowerFirst(s) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/**
 * @param {import('./parse.js').VcRecord[]} recs
 * @param {Category} cat
 */
function subOf(recs, cat) {
  if (cat === 'file') return recs.find((r) => r.type === 'AbnormalTraffic')?.traffic;
  if (cat === 'incident') {
    const incident = /** @type {import('./parse.js').VcRecord} */ (recs.find((r) => INCIDENTS.has(r.type)));
    const specific = incident.accident ?? incident.vehObs ?? incident.obstruction ?? incident.envObs ?? incident.animal;
    return specific && specific !== 'other' ? specific : lowerFirst(incident.type);
  }
  if (cat === 'evenement') return recs.find((r) => r.type === 'PublicEvent')?.event ?? 'publicEvent';
  const lanes = recs.map((r) => r.lane).filter((l) => l !== undefined);
  if (cat === 'afsluiting') return lanes.find((l) => laneImpact(l) === 'dicht') ?? lanes.find((l) => laneImpact(l) === 'rijbaan');
  const main = recs[0];
  return (
    SUB_PRIORITY.find((l) => lanes.includes(l)) ??
    recs.find((r) => r.speedType)?.speedType ??
    recs.find((r) => r.gnm && r.gnm !== 'other')?.gnm ??
    recs.find((r) => r.maint)?.maint ??
    (cat === 'werk' ? 'maintenanceWork' : main ? (main.lane ?? main.gnm ?? main.rerouteType ?? lowerFirst(main.type)) : undefined)
  );
}

/**
 * @param {import('./parse.js').VcRecord[]} recs
 * @param {Impact} imp
 * @returns {Category}
 */
function categoryOf(recs, imp) {
  if (recs.some((r) => r.type === 'AbnormalTraffic')) return 'file';
  if (recs.some((r) => INCIDENTS.has(r.type))) return 'incident';
  if (recs.some((r) => r.type === 'PublicEvent')) return 'evenement';
  if (CLOSURES.has(imp)) return 'afsluiting';
  // What the traffic centre publishes without an incident or a queue is "actuele wegenwerken":
  // lane closures and layouts that stay for weeks. A record type nobody mapped stays `overig`.
  if (recs.some((r) => WORKS.has(r.type) || (MEASURES.has(r.type) && r.type !== 'ReroutingManagement' && recordImpact(r).unknown === undefined))) return 'werk';
  return 'overig';
}

/**
 * Vehicle groups the verdict applies to: only when every record that carries it names vehicles.
 * @param {import('./parse.js').VcRecord[]} deciding
 * @returns {Vehicle[] | undefined}
 */
function vehiclesOf(deciding) {
  if (deciding.length === 0 || deciding.some((r) => !r.vehicles || r.vehicles.some((v) => ALL_TRAFFIC.has(v)))) return undefined;
  const groups = new Set(deciding.flatMap((r) => r.vehicles ?? []).map((v) => (Object.hasOwn(VEHICLE_GROUPS, v) ? VEHICLE_GROUPS[v] : 'other')));
  return /** @type {Vehicle[]} */ (VEHICLE_ORDER.filter((g) => groups.has(g)));
}

/**
 * The measures as the traffic centre published them, for `ItemDetail.ms`.
 * @param {import('./parse.js').VcRecord[]} recs
 */
export function reportedMeasures(recs) {
  const seen = new Set();
  const out = [];
  for (const r of recs) {
    const t = MEASURES.has(r.type) ? (r.lane ?? r.speedType ?? r.gnm ?? r.rerouteType) : undefined;
    // "other" says nothing a reader can use.
    if (!t || t === 'other') continue;
    const m = { t, ...(r.vehicles ? { veh: r.vehicles } : {}), ...(r.lanesRestricted ? { n: r.lanesRestricted } : {}), ...(r.speed ? { spd: r.speed } : {}) };
    const key = JSON.stringify(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out.slice(0, MAX_MEASURES);
}

/** @param {(number | undefined)[]} values @param {(...n: number[]) => number} pick */
function pickNumber(values, pick) {
  const known = values.filter((v) => typeof v === 'number' && v > 0);
  return known.length > 0 ? pick(...known) : undefined;
}

/**
 * @typedef {object} Verdict
 * @property {Category} cat
 * @property {'live'|'planning'} role     files and incidents are what is happening now
 * @property {Impact} imp
 * @property {string=} sub
 * @property {boolean} closed
 * @property {Vehicle[]=} veh
 * @property {number=} lc                 lanes closed
 * @property {number=} open               lanes still open
 * @property {number=} spd                temporary speed limit, km/h
 * @property {{ t: string, n?: number, spd?: number, veh?: string[] }[]} ms
 * @property {string[]} unknown           record types without a row, one entry per record
 */

/**
 * @param {import('./parse.js').VcSituation} situation
 * @returns {Verdict}
 */
export function classifySituation(situation) {
  const recs = situation.recs ?? [];
  const judged = recs.map((rec) => ({ rec, ...recordImpact(rec) }));
  const imp = judged.reduce((best, j) => (IMPACT_RANK[j.imp] > IMPACT_RANK[best] ? j.imp : best), /** @type {Impact} */ (judged.length > 0 ? 'geen' : 'onbekend'));
  const cat = categoryOf(recs, imp);
  return {
    cat,
    role: cat === 'file' || cat === 'incident' ? 'live' : 'planning',
    imp,
    sub: subOf(recs, cat),
    closed: CLOSURES.has(imp),
    veh: vehiclesOf(judged.filter((j) => j.imp === imp).map((j) => j.rec)),
    lc: pickNumber(recs.map((r) => r.lanesRestricted), Math.max),
    open: pickNumber(recs.map((r) => r.lanesOperational), Math.min),
    spd: pickNumber(recs.map((r) => r.speed), Math.min),
    ms: reportedMeasures(recs),
    unknown: judged.map((j) => j.unknown).filter((u) => u !== undefined),
  };
}
