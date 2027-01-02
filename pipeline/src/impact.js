/**
 * Impact verdict — what a measure means for someone who wants to use the road
 * (`Impact` in web/src/data/types.ts). Evaluated over ALL records of the merged
 * situation, so a MaintenanceWorks parent with a roadClosed child is `dicht`.
 *
 * Precedence: dicht > rijbaan > hinder > geen > onbekend.
 *
 * | Verdict    | When                                                                                  |
 * |------------|---------------------------------------------------------------------------------------|
 * A closure record whose locations all lie on an on-ramp, off-ramp, connecting carriageway or
 * parallel carriageway (`side`, see `sidePartsOf()`) closes that part, not the road: it counts as
 * `hinder` and the result names the part (`part`), so the site can say "Afrit dicht".
 *
 * | `dicht`    | a `roadClosed` record; `carriagewayClosures` on a road that is not A or N (local       |
 * |            | streets and stadsroutes have one carriageway, so "rijbaan dicht" closes the street);   |
 * |            | or a bridge opening (cat `brug`)                                                        |
 * | `rijbaan`  | `carriagewayClosures` on an A- or N-road (the other direction may be open)             |
 * | `hinder`   | lane closed / deviated / narrowed, use of specified lanes, a temporary speed limit,     |
 * |            | `lanes.closed > 0`, traffic lights or verkeersregelaars, a signed detour,               |
 * |            | cat `file` / `incident`, a delay band of `upToTenMinutes` or worse on a `werk` item, or |
 * |            | ten minutes or more on any other item                                                   |
 * | `geen`     | delay band `negligible`, or an extra lane that is open (spitsstrook), and none of the   |
 * |            | above; events without any traffic measure                                               |
 * | `onbekend` | nothing above applies                                                                   |
 *
 * Read from the publisher's words, and only ever making the verdict heavier (`by` in the result):
 *   - "<weg> is dicht" / "<weg> is afgesloten" next to a detour record: `rijbaan` on A/N (`dicht`
 *     with "in beide richtingen"), `dicht` elsewhere — `by: 'tekst'` (`closedInWords()`; for a
 *     street without a number also "Spoed afsluiting" and "Wegafsluiting", `streetClosed()`);
 *   - Melvin's label "Weg dicht in beide richtingen" → at least `dicht`, "Weg dicht in een
 *     richting" → at least `rijbaan` — `by: 'gevolg'`, or `'beide'` when a record closes one
 *     carriageway; the vehicle list of such a closure stays;
 *   - that label over a closure whose vehicle list leaves out cars, when the list is not credible
 *     (`listLeavesOutCars`): the closure counts for everyone — `overruled` keeps the list.
 *   - a carriageway closure under a sentence that says the road is shut "in beide richtingen":
 *     `dicht` — `by: 'beide'` (`bothWaysClosedSentence()`).
 * Disagreements the other way are explained on the site, not acted on (src/consistency.js).
 *
 * `veh` is the union of `forVehiclesWithCharacteristicsOf` over the records
 * that produced the winning verdict — but only when every one of those records
 * restricts vehicles: one unrestricted `roadClosed` next to a `roadClosed` for
 * bicycles still closes the road for everyone.
 *
 * The published list is never second-guessed from the free text. A heuristic that
 * rewrote a bare `['car']` to `['bicycle']` whenever the description mentioned a
 * fietspad was tried and removed on 2026-09-21: it was right for about five of the
 * 37 situations it touched and dangerously wrong for the rest, because a municipal
 * works description almost always names a path somewhere. Worse, the commonest
 * phrasing it hit is "rijbaan dicht muv fietsers en voetgangers" — the roadway is
 * shut EXCEPT for bicycles — which it inverted into "only affects bicycles", telling
 * drivers they could pass a street that was closed to them. Interpretation notes:
 *   - a delay band on an `evenement`/`overig` item only counts from
 *     `betweenTenMinutesAndThirtyMinutes` (Melvin's default for works is
 *     `upToTenMinutes`, which the spec wants as `hinder` on works; on an event
 *     "up to ten minutes" with no measure is `geen`);
 *   - `temporaryTrafficLights` / `trafficBeingManuallyDirected` and a lone
 *     `ReroutingManagement` record are treated as `hinder` (the road is usable,
 *     with a regulator, lights or a detour) — neither is in the literal list.
 */

/** @typedef {'dicht'|'rijbaan'|'hinder'|'geen'|'onbekend'} Impact */
/** @typedef {'car'|'lorry'|'bicycle'|'moped'|'bus'|'agricultural'|'other'} Vehicle */
/** @typedef {'oprit'|'afrit'|'verbinding'|'parallel'} Part  a part of the road that is not the main carriageway */

/**
 * @typedef {object} ImpactRecord   the subset of a parsed SituationRecord the verdict reads
 * @property {string} type
 * @property {string=} lane           roadOrCarriagewayOrLaneManagementType
 * @property {number=} lanesRestricted
 * @property {string=} speedType
 * @property {number=} speed
 * @property {string=} gnm
 * @property {string=} rerouteType
 * @property {string[]=} vehicles
 * @property {Part[]=} side           a closure record that only closes these parts (`sidePartsOf()`)
 */

/**
 * @typedef {object} ImpactContext
 * @property {string} cat                                 item category
 * @property {string=} roadType                           A | N | S | E | lokaal
 * @property {string=} road                               the item's road number ("A22"), for `detouredOverAnotherRoad()`
 * @property {string=} delay                              merged delay band
 * @property {boolean=} hasPeriods                        the item has recurring sub-periods (ItemDetail.periods)
 * @property {{ closed?: number }=} lanes                 merged lanes
 * @property {number=} speed                              merged temporary speed limit
 * @property {(string | undefined)[]=} texts              comment / description, for the path check
 * @property {string=} gevolg                             Melvin's "gevolg voor het verkeer" label, lower case
 *                                                        (`gevolgOf()` in src/consistency.js)
 * @property {boolean=} yearNotice                        a notice for a whole calendar year (`isYearNotice()` in
 *                                                        src/item.js): its label does not say when the road is shut
 * @property {ImpactRecord[]=} allRecords                 every record of the situation, also those not in
 *                                                        force in this stretch (the detour checks read them)
 * @property {Part[]=} mainSide                           the works themselves lie on these parts only
 *                                                        (`sidePartsOf()` of the main record), for `textOf()`
 */

/**
 * `by` says the verdict was not read from a measure record: `gevolg` = Melvin's dropdown,
 * `tekst` = a sentence like "De A15 is afgesloten" next to a detour. The site explains those.
 * `beide` = a carriageway closure under a sentence that says the road is shut in both directions.
 * `jaar` = the label says "weg dicht" over a whole calendar year: `onbekend`, not a year of closure.
 * `overruled` is the closure's own vehicle list when the label made it count for everyone.
 * `part`: the verdict is `hinder` because only these parts are closed, not the road itself.
 * @typedef {{ imp: Impact, veh?: Vehicle[], by?: 'gevolg'|'tekst'|'beide'|'jaar', overruled?: Vehicle[], part?: Part[], per?: true, spd?: number, lc?: number }} ImpactResult
 */

const DUAL_CARRIAGEWAY_ROAD_TYPES = new Set(['A', 'N']);
const HINDER_LANE_TYPES = new Set([
  'laneClosures',
  'lanesDeviated',
  'narrowLanes',
  'useOfSpecifiedLanesOrCarriagewaysAllowed',
]);
/** A lane more than usual. */
const EXTRA_LANE_TYPE = 'hardShoulderRunningInOperation';
const HINDER_NETWORK_TYPES = new Set(['temporaryTrafficLights', 'trafficBeingManuallyDirected']);
const MEASURE_TYPES = new Set(['RoadOrCarriagewayOrLaneManagement', 'SpeedManagement', 'GeneralNetworkManagement', 'ReroutingManagement']);
const LIVE_HINDER_CATS = new Set(['file', 'incident']);
const CLOSURE_LANE_TYPES = new Set(['roadClosed', 'carriagewayClosures']);

/**
 * DATEX `carriageway` values that are not the road itself, and the part they stand for. Measured
 * on the feeds of 2026-11-12: of Rijkswaterstaat's `carriagewayClosures` records 863 lay on an
 * entry slip road, 602 on an exit slip road, 140 on a connecting carriageway, 29 on a parallel one
 * and 255 on the main carriageway. All of them read "Rijbaan dicht", so the A27 looked shut at
 * Gorinchem whenever the on-ramp at Avelingen was. Anything not listed here (the main carriageway,
 * a service road, an unknown or absent value) stays the road itself: the stricter reading.
 * @type {Readonly<Record<string, Part[]>>}
 */
const SIDE_CARRIAGEWAYS = Object.freeze({
  entrySlipRoad: ['oprit'],
  exitSlipRoad: ['afrit'],
  slipRoads: ['oprit', 'afrit'],
  connectingCarriageway: ['verbinding'],
  parallelCarriageway: ['parallel'],
  leftHandParallelCarriageway: ['parallel'],
  rightHandParallelCarriageway: ['parallel'],
});
/** @type {Part[]} */
const PART_ORDER = ['oprit', 'afrit', 'verbinding', 'parallel'];

/**
 * The parts a closure record closes when it does not close the road itself: every location names
 * a ramp, a connector or a parallel carriageway. Undefined as soon as one location lies on the main
 * carriageway or on something unknown, or does not say where it lies: that one may be the road
 * itself, and "closed" is the stricter reading.
 * @param {(string | undefined)[]} carriageways  `Location.carriageway` of each location of the record
 * @returns {Part[] | undefined}
 */
export function sidePartsOf(carriageways) {
  if (carriageways.length === 0) return undefined;
  const parts = new Set();
  for (const c of carriageways) {
    const known = c ? SIDE_CARRIAGEWAYS[c] : undefined;
    if (!known) return undefined;
    for (const p of known) parts.add(p);
  }
  return PART_ORDER.filter((p) => parts.has(p));
}

/** Every value `sideSubOf()` returns: the sub types of an item whose own closure is not the road itself. */
export const SIDE_SUBS = new Set(['entrySlipRoadClosed', 'exitSlipRoadClosed', 'slipRoadsClosed', 'connectingCarriagewayClosed', 'parallelCarriagewayClosed', 'sideCarriagewayClosed']);

/**
 * The item's sub type when only a part of the road is closed ("entrySlipRoadClosed"), which is how
 * the part reaches the site: `sub` is in every file already, so no reader breaks.
 * @param {Part[]} part
 */
export function sideSubOf(part) {
  const key = part.join('+');
  if (key === 'oprit') return 'entrySlipRoadClosed';
  if (key === 'afrit') return 'exitSlipRoadClosed';
  if (key === 'oprit+afrit') return 'slipRoadsClosed';
  if (key === 'verbinding') return 'connectingCarriagewayClosed';
  if (key === 'parallel') return 'parallelCarriagewayClosed';
  return 'sideCarriagewayClosed';
}

/**
 * A closure record that only closes a ramp, a connector or a parallel carriageway.
 * @param {ImpactRecord} r
 */
function isSideClosure(r) {
  return CLOSURE_LANE_TYPES.has(r.lane ?? '') && (r.side?.length ?? 0) > 0;
}

/**
 * Rijkswaterstaat states the closure in prose on the parent situation and puts the `roadClosed`
 * records on its children (see src/rollup.js). Where the family link is missing from the feed,
 * the sentence plus a detour record is all there is to go on, and it beats printing "doorrijden
 * mogelijk" under the words "De A2 is dicht".
 *
 * The negative lookahead is not decoration: in Dutch "is dicht bij Hank" means "is NEAR Hank".
 * "Afgesloten" is read the same way ("De A15 is afgesloten tussen Gorinchem en Deil", 2026-10-12:
 * six RWS night closures read "doorrijden mogelijk"), but only when the words before it are not a
 * lane, a ramp, a path or a car park — those leave the road usable — and not when it is "afgesloten
 * voor vrachtverkeer", which is about one kind of traffic. "Is dicht" keeps its reading of
 * 2026-09 unchanged ("De A2 tunnelbuis vanuit Eindhoven is dicht" = rijbaan).
 */
// "De N33 is volledig afgesloten. Er zijn omleidingen ingesteld." read "doorrijden mogelijk" until
// 2026-11-12: the adverb sat between the verb and the participle.
const ADVERB = String.raw`(?:(?:volledig|geheel|helemaal|compleet|tijdelijk)\s+)?`;
const CLOSED_BY_TEXT_RE = new RegExp(String.raw`\b(?:is|zijn)\s+${ADVERB}dicht\b(?!\s*bij\b)`, 'i');
const AFGESLOTEN_RE = new RegExp(
  String.raw`\b(?:is|zijn)\s+${ADVERB}afgesloten\b(?!\s+voor\s+(?!(?:al(?:le|l)?\s+(?:het\s+)?|het\s+)?(?:doorgaand\s+)?verkeer\b))`,
  'i',
);
/**
 * Rijkswaterstaat's title style has no verb: "Schipholtunnel afgesloten van Amsterdam richting Den
 * Haag", "Dampoort Aquaduct dicht", "Velsertunnel Vierkantafsluiting" (every lane of the
 * carriageway). Only a tunnel or an aqueduct: there is no way around the closure inside one. The
 * road number, the carriageway or the tube may stand in between ("Vlaketunnel (A58) dicht",
 * "Zeeburgertunnel Westbuis dicht"; eight night closures of September 2026 read as passable).
 */
const STRUCTURE_CLOSED_RE =
  /\b(?:vierkant|totaal)afsluiting\b|\b[\wà-ÿ]*(?:tunnel|aquaduct)\s+(?:(?:\([AN]\d{1,3}\)|HRL|HRR|(?:noord|oost|zuid|west)buis|volledig|geheel)\s+)*(?:afgesloten|dicht|gestremd)\b/i;
/** "Volledig afgesloten" without a direction: nobody gets through, whichever way they drive. */
const FULLY_CLOSED_RE = /\b(?:volledig|geheel|helemaal|compleet)\s+(?:afgesloten|dicht)\b/i;
const ONE_DIRECTION_RE = /\brichting\b/i;
const NOT_THE_ROAD_RE =
  /\b(?:rijstro(?:ok|ken)|op-?\s*en\s*afrit|(?:op|af|toe)rit(?:ten)?|verbindingsweg(?:en)?|verbindingsbo(?:og|gen)|parallel(?:rij)?ba(?:an|nen)|fiets\w*|voet\w*|trottoir|stoep|parkeer\w*|carpool\w*|verzorgingsplaats|vluchtstrook|spitsstrook|plusstrook|wisselbaan|busbaan)\b/i;

/** "Aansluiting Urmond tot aansluiting Born", "afrit 45 tot en met 47 is dicht": the road between the two. */
const UP_TO_THE_NEXT = String.raw`(?:tot|t/m)\s+(?:en\s+met\s+)?(?:de\s+)?(?:aansluiting|(?:op|af|toe)rit|knooppunt|\d{1,2}\s+(?:is|zijn|wordt|worden)\b)`;
/** "Afrit Barnveld en de A30 is dicht": the road itself is named next to its ramp. */
const THE_ROAD_TOO = String.raw`(?:\ben|,)\s+(?:(?:ook|de)\s+){0,2}(?:[AN]\s?\d|(?:hoofd)?rijbaan\b|tunnel)`;
/**
 * A sentence that opens with a ramp, a connector, a parallel carriageway, a path or a car park is
 * about that: "Afrit Urmond is dicht" shut the A2 for five days while 3 of 3 lanes were open
 * (5 October 2026).
 */
const PART_SUBJECT_RE = new RegExp(
  String.raw`^\s*(?:(?:de|het)\s+)?(?:[AN]\d{1,3}\s+)?(?:HR[LR]\s+)?(?:` +
    String.raw`(?:(?:(?:op|toe)-?\s*en\s*)?(?:op|af|toe)rit(?:ten)?|aansluiting(?:en)?)\b(?!.*\b${UP_TO_THE_NEXT})` +
    String.raw`|verbindingsweg(?:en)?|verbindingsbo(?:og|gen)|parallel\w*|fiets\w*|voet\w*|parkeer\w*|verzorgingsplaats` +
    String.raw`)\b(?!.*${THE_ROAD_TOO})`,
  'i',
);
/** One tube takes the traffic of both directions while the other is shut: nobody is turned away. */
const TWO_WAY_TUBE_RE = /\btegenverkeer\b|\b(?:beide|twee)\s+richtingen\s+(?:door|via|in)\s+de\s+(?:\w+buis|andere)/i;
/** "N57 in beide richtingen afgesloten", "De A24 richting Hoek van Holland is afgesloten". */
const NUMBERED_ROAD_SHUT_RE = /^(?:de\s+)?[AN]\s?\d{1,3}\b.*\b(?:dicht|afgesloten|gestremd)\b/i;

const BOTH_WAYS_RE = /\bbeide\s+richtingen\b/i;
/**
 * "N57 in beide richtingen afgesloten", "De A44 is afgesloten in beide richtingen": the closure
 * and the two directions in one breath. "In beide richtingen zijn 2 rijstroken beschikbaar" is not.
 */
const BOTH_WAYS_CLOSED_RE =
  /\bbeide\s+(?:rij)?richtingen\s+(?:(?:is|zijn|volledig|geheel)\s+)*(?:afgesloten|dicht|gestremd)\b|\b(?:afgesloten|dicht|gestremd)\s+in\s+beide\s+(?:rij)?richtingen\b/i;
/** A clock time ("20.30", "21 uur"): the sentence is about a stretch of time, which the records know better. */
const CLOCK_TIME_RE = /\b\d{1,2}[.:]\d{2}\b|\b\d{1,2}\s*(?:uur|u)\b/i;
/**
 * What may not follow "afgesloten" / "dicht" for the words to be about the road for everyone:
 * "dicht bij Hank" (near Hank) and "afgesloten voor vrachtverkeer" (one kind of traffic; "voor al
 * het verkeer" is everyone). The same two guards `CLOSED_BY_TEXT_RE` and `AFGESLOTEN_RE` carry.
 */
const NOT_FOR_EVERYONE_RE = /^\s*(?:bij\b|voor\s+(?!(?:al(?:le|l)?\s+(?:het\s+)?|het\s+)?(?:doorgaand\s+)?verkeer\b))/i;

/** Melvin's dropdown labels that state a closure, and the verdict they stand for. */
const GEVOLG_VERDICT = Object.freeze({
  'weg dicht in beide richtingen': 'dicht',
  'weg dicht in een richting': 'rijbaan',
});
const WEAKER_THAN_RIJBAAN = new Set(['hinder', 'geen', 'onbekend']);

/**
 * True when Melvin's label (lower case, `gevolgOf()`) says the road is closed in one or both
 * directions.
 * @param {string | undefined} gevolg
 */
export function labelClosesRoad(gevolg) {
  return GEVOLG_VERDICT[gevolg ?? ''] !== undefined;
}

/** Delay bands in increasing order of hindrance. */
const DELAY_ORDER = [
  'negligible',
  'upToTenMinutes',
  'betweenTenMinutesAndThirtyMinutes',
  'betweenThirtyMinutesAndOneHour',
  'betweenOneHourAndThreeHours',
  'longerThanThreeHours',
];

/** DATEX vehicleType → Vehicle group. */
const VEHICLE_GROUPS = Object.freeze({
  car: 'car',
  lorry: 'lorry',
  heavyGoodsVehicle: 'lorry',
  heavyVehicle: 'lorry',
  bicycle: 'bicycle',
  moped: 'moped',
  bus: 'bus',
  agriculturalVehicle: 'agricultural',
});
const VEHICLE_ORDER = ['car', 'lorry', 'bicycle', 'moped', 'bus', 'agricultural', 'other'];

/**
 * @param {ImpactRecord[]} recs   all records of the situation
 * @param {ImpactContext} ctx
 * @returns {ImpactResult}
 */
export function impactOf(recs, ctx) {
  const dual = DUAL_CARRIAGEWAY_ROAD_TYPES.has(ctx.roadType ?? '');
  // A closed ramp, connector or parallel carriageway is not a closed road: through traffic drives on.
  const sideRecs = recs.filter(isSideClosure);
  const roadRecs = recs.filter((r) => !isSideClosure(r));
  const closedRecs = roadRecs.filter((r) => r.lane === 'roadClosed' || (r.lane === 'carriagewayClosures' && !dual));
  const carriagewayRecs = roadRecs.filter((r) => r.lane === 'carriagewayClosures' && dual);
  const hinderRecs = recs.filter((r) => isHinderRecord(r) || isSideClosure(r));
  const rerouteRecs = recs.filter((r) => r.type === 'ReroutingManagement');

  /** @type {Impact} */
  let imp;
  /** @type {ImpactRecord[]} */
  let winning;
  /** @type {ImpactResult['by']} */
  let by;
  /** @type {string | undefined} */
  let sentence;
  if (closedRecs.length > 0 || ctx.cat === 'brug') {
    imp = 'dicht';
    winning = closedRecs;
  } else if (carriagewayRecs.length > 0) {
    // Rijkswaterstaat publishes each direction as its own situation. When the words say the road is
    // shut both ways, one carriageway is not the whole story (N57 Dampoort, 2026-11-12). The
    // closure's own vehicle list stays.
    const bothWays = bothWaysClosedSentence(textOf(ctx)) !== undefined;
    imp = bothWays ? 'dicht' : 'rijbaan';
    winning = carriagewayRecs;
    if (bothWays) by = 'beide';
  } else if ((sentence = closedInWords(textOf(ctx), ctx.road, rerouteRecs, ctx.allRecords ?? recs))) {
    // Same reading as `carriagewayClosures`: on a road with two carriageways "de A6 is dicht"
    // means this carriageway, and the other direction stays open — unless the text says "in
    // beide richtingen" or "volledig afgesloten". The detour's vehicle list says who the detour is
    // for, not who the road is closed to, so it does not narrow this verdict.
    // On a motorway "volledig" is no more than the whole carriageway when only the own-number wording
    // says so: "De A37 is volledig afgesloten" closed the open direction too (2026-12-24).
    const wholeCarriageway = /^A/i.test(ctx.road ?? '') && !(rerouteRecs.length > 0 && closedByText(textOf(ctx)));
    const bothWays = wholeCarriageway ? BOTH_WAYS_RE.test(sentence) : saysBothWays(sentence);
    imp = dual && !bothWays && bothWaysClosedSentence(textOf(ctx)) === undefined ? 'rijbaan' : 'dicht';
    winning = [];
    by = 'tekst';
  } else if (hinderRecs.length > 0 || LIVE_HINDER_CATS.has(ctx.cat) || (ctx.lanes?.closed ?? 0) > 0 || delayIsHinder(ctx)) {
    imp = 'hinder';
    winning = hinderRecs;
  } else if (ctx.delay === 'negligible' || recs.some((r) => r.lane === EXTRA_LANE_TYPE) || (ctx.cat === 'evenement' && !recs.some((r) => MEASURE_TYPES.has(r.type)))) {
    imp = 'geen';
    winning = [];
  } else {
    imp = 'onbekend';
    winning = [];
  }

  // Melvin's "gevolg voor het verkeer" is a drop-down the publisher fills in, not prose. On
  // 2026-10-12 about 140 situations said "Weg dicht in beide richtingen" there without a closure
  // record (only a detour, a speed limit or nothing) and the site printed "doorrijden mogelijk".
  // It only ever makes the verdict heavier. Over a closure with a vehicle list it usually means
  // that list ("weg dicht" over a closure for bicycles is a closed cycle path), except when the list
  // itself is not credible (`listLeavesOutCars`): then the closure counts for everyone.
  const byLabel = GEVOLG_VERDICT[ctx.gevolg ?? ''];
  const listed = vehiclesOf(winning);
  // Only a closure's list: a lane closure for some vehicles is not what the label overrules.
  const closing = imp === 'dicht' || imp === 'rijbaan';
  const overruled = byLabel && closing && listed && listLeavesOutCars(listed, ctx.allRecords ?? recs) ? listed : undefined;
  const unrestricted = listed === undefined || overruled !== undefined;
  if (byLabel && ctx.yearNotice && WEAKER_THAN_RIJBAAN.has(imp)) {
    // Never lighter than unknown: at some time in that year the road is shut.
    imp = 'onbekend';
    winning = [];
    by = 'jaar';
  } else if (byLabel && WEAKER_THAN_RIJBAAN.has(imp)) {
    imp = byLabel;
    winning = [];
    by = 'gevolg';
  } else if (byLabel === 'dicht' && imp === 'rijbaan') {
    // One closed carriageway is with this label both of them; one for lorries stays one for lorries.
    imp = 'dicht';
    if (unrestricted) winning = [];
    by = carriagewayRecs.length > 0 ? 'beide' : 'gevolg';
  } else if (by === 'tekst' && byLabel === imp) {
    // Same verdict, clearer reason: the site quotes the label instead of a sentence.
    by = 'gevolg';
  }

  /** @type {ImpactResult} */
  const out = { imp };
  const veh = overruled ? undefined : vehiclesOf(winning);
  if (veh) out.veh = veh;
  if (by) out.by = by;
  if (overruled) out.overruled = overruled;
  if (imp === 'hinder' && sideRecs.length > 0) out.part = PART_ORDER.filter((p) => sideRecs.some((r) => r.side?.includes(p)));
  if (ctx.hasPeriods) out.per = true;
  if (ctx.speed !== undefined && ctx.speed > 0) out.spd = ctx.speed;
  if (ctx.lanes?.closed !== undefined && ctx.lanes.closed > 0) out.lc = ctx.lanes.closed;
  return out;
}

/**
 * The sentence that says the road is closed, when there is a detour as well: prose alone is not
 * enough. A detour record backs every wording; a detour that is only in the words backs the
 * strictest one, the road shut by its own number — and only when the situation has no detour record
 * at all. With one, its dates count: works of three months whose detour runs one weekend do not
 * close the road for three months.
 * @param {string} text
 * @param {string | undefined} road       the item's own road number
 * @param {ImpactRecord[]} detours        the detour records in force in this stretch
 * @param {ImpactRecord[]} allRecords     every record of the situation
 * @returns {string | undefined} the sentence
 */
function closedInWords(text, road, detours, allRecords) {
  if (detours.length > 0) return closureSentence(text, road);
  const hasDetourLater = allRecords.some((r) => r.type === 'ReroutingManagement');
  return !hasDetourLater && DETOUR_WORD_RE.test(text) ? ownRoadClosed(text, road) : undefined;
}

/**
 * Every wording that closes the road next to a detour record, strongest first. Exported for the
 * consistency check, which quotes the sentence the verdict was read from.
 * @param {string} text
 * @param {string | undefined} road  the item's own road number
 * @returns {string | undefined} the sentence
 */
export function closureSentence(text, road) {
  return closedByText(text) ?? bothWaysClosedSentence(text) ?? detouredOverAnotherRoad(text, road) ?? (road ? ownRoadClosed(text, road) : streetClosed(text));
}

/**
 * The publisher's words, as far as they are about this road. When the works themselves lie on a ramp
 * or a connector and a sentence shuts another numbered road, only the sentences that name this one
 * count: "Dampoort Aquaduct dicht. N57 in beide richtingen afgesloten." closed the A58, where two
 * lanes stayed open both ways (28 September 2026). Works on the main or a parallel carriageway keep
 * every word: the stricter reading.
 * @param {ImpactContext} ctx
 */
function textOf(ctx) {
  const text = (ctx.texts ?? []).filter(Boolean).join('\n');
  const name = ctx.mainSide && !ctx.mainSide.includes('parallel') ? roadNamePattern(ctx.road) : undefined;
  if (!name) return text;
  const own = new RegExp(`\\b${name}`, 'i');
  const sentences = sentencesOf(text);
  const shutsAnotherRoad = sentences.some((s) => NUMBERED_ROAD_SHUT_RE.test(s) && !own.test(s));
  return shutsAnotherRoad ? sentences.filter((s) => own.test(s)).join('\n') : text;
}

/**
 * True when a sentence says the road itself is closed ("De A15 is afgesloten tussen …"). The
 * words before the verb are its subject: "de rijstrook is afgesloten" is not about the road.
 * Exported for the consistency check, which quotes the sentence.
 * @param {string} text
 * @returns {string | undefined} the sentence
 */
export function closedByText(text) {
  const sentences = sentencesOf(text);
  // "Is dicht" is read over the whole text, as before 2026-10-12: a line break inside the phrase
  // ("De A2 is⏎dicht") must not undo it. The sentence is only for the quote.
  const flat = text.replace(/\s+/g, ' ');
  const dicht = CLOSED_BY_TEXT_RE.exec(flat);
  const said = sentences.filter((s) => CLOSED_BY_TEXT_RE.test(s));
  if (dicht && said.length === 0) return flat.slice(Math.max(0, dicht.index - 60), dicht.index + dicht[0].length).trim();
  return (
    said.find((s) => !PART_SUBJECT_RE.test(s)) ??
    sentences.find((s) => {
      const m = AFGESLOTEN_RE.exec(s);
      return m !== null && !NOT_THE_ROAD_RE.test(s.slice(0, m.index)) && !PART_SUBJECT_RE.test(s);
    }) ??
    // The whole sentence is searched for a path or a ramp: "Totaalafsluiting van de fietstunnel"
    // names it after the match. And the guards of the verb forms hold here too: "Tunnel dicht bij
    // Hank" is near Hank, "Aquaduct afgesloten voor fietsers" is one kind of traffic.
    sentences.find((s) => {
      const m = STRUCTURE_CLOSED_RE.exec(s);
      return m !== null && !NOT_THE_ROAD_RE.test(s) && !NOT_FOR_EVERYONE_RE.test(s.slice(m.index + m[0].length)) && !TWO_WAY_TUBE_RE.test(text);
    })
  );
}

/** "Verkeer wordt omgeleid via de A9": the numbered roads a detour sentence names. */
const DETOUR_VIA_RE = /\bomgeleid\s+via\s+(?:de\s+)?((?:[AN]\d{1,3})(?:\s*(?:[-–,/]|en)\s*(?:de\s+)?[AN]\d{1,3})*)/i;

/**
 * The sentence that sends the traffic over another numbered road, never back over this one:
 * "Verkeer richting het Zuiden wordt omgeleid via de A9 links Wijkertunnel" on the A22. Whoever
 * drives this road in that direction is led off it, so it is closed to them — whatever the
 * records call the closure. Rijkswaterstaat files the Velsertunnel closure as a closed entry slip
 * road (the tunnel has no other way in), which on its own reads "oprit dicht" (2026-11-12).
 * A detour that stays on the road itself ("via de A27 en het onderliggend wegennet": the traffic of
 * a closed ramp) and a sentence about a ramp or a path are not it.
 * @param {string} text
 * @param {string | undefined} road  the item's own road number
 * @returns {string | undefined}
 */
export function detouredOverAnotherRoad(text, road) {
  const own = (road ?? '').replace(/\s+/g, '').toUpperCase();
  if (!/^[AN]\d/.test(own)) return undefined;
  return sentencesOf(text).find((s) => {
    const m = DETOUR_VIA_RE.exec(s);
    if (m === null || PART_SUBJECT_RE.test(s) || NOT_THE_ROAD_RE.test(s.slice(0, m.index))) return false;
    const named = (m[1].toUpperCase().match(/[AN]\d{1,3}/g) ?? []);
    return named.length > 0 && !named.includes(own);
  });
}

/** "Er is een omleiding ingesteld", "Verkeer wordt omgeleid": a detour without a record of its own. */
const DETOUR_WORD_RE = /\b(?:omleiding\w*|omgeleid)\b/i;
const CARRIAGEWAY_TAG = String.raw`(?:\s*(?:HRL|HRR|Li|Re|links|rechts)\b)`;
/** An A-road and an N-road with one number are one route ("De N7 is dicht" on the A7), but the N2 runs beside the A2. */
const NUMBERS_OF_TWO_ROADS = new Set(['2']);

/**
 * True when two road numbers stand for one route: the same number, or the A and the N of it
 * ("De N50 is dicht" is filed on the A50). Exported for the roll-up, which must not close a road
 * because the one it crosses is shut.
 * @param {string} a
 * @param {string} b
 */
export function isSameRoute(a, b) {
  if (a === b) return true;
  const number = a.slice(1);
  return number === b.slice(1) && /^[AN]\d/.test(a) && /^[AN]\d/.test(b) && !NUMBERS_OF_TWO_ROADS.has(number);
}

/**
 * The source of a pattern for this road's own number in running text ("A10", "N 201").
 * @param {string | undefined} road
 * @returns {string | undefined} undefined for a road without an A or N number
 */
function roadNamePattern(road) {
  const [, letter, number] = /^([AN])\s*(\d{1,3})$/i.exec(road ?? '') ?? [];
  return number ? `${NUMBERS_OF_TWO_ROADS.has(number) ? letter : '[AN]'}\\s?${number}(?!\\d)` : undefined;
}

/** Between the road's number and "dicht": a part of the road, only half of it, the way to another road, or "niet meer". */
const PART_OF_ROAD_RE =
  /\b(?:verbinding|aansluiting|afslag(?:en)?|\w*stro(?:ok|ken)|(?:weef|uitrij|invoeg|voorsorteer)vak(?:ken)?|parallel\w*|boog|lus|[a-z]-baan|kruising|linksaf|rechtsaf|tankstation|rustplaats|deels|gedeeltelijk|niet)\b|\bnaar\s+(?:de\s+)?[AN]\s?\d/i;
/** A ramp or a junction that only says where: "tussen afrit 45 en afrit 47", "vanaf aansluiting Urmond". */
const LANDMARK_RE = /\b(?:tussen|en|van|vanaf|tot(?:\s+en\s+met)?|t\/m|richting|bij|na|voor)\s+(?:de\s+)?(?:(?:op|af|toe)rit|aansluiting)\b/gi;
/** Further on in the same clause than `NOT_FOR_EVERYONE_RE` looks: "afgesloten tussen de Randweg en de Dorpsstraat voor fietsers". */
const ONE_KIND_OF_TRAFFIC_RE = /\bvoor\s+(?:(?:brom)?fiets\w*|voetgangers|vracht\w*|landbouw\w*|bussen)\b/i;
/** "A2 dicht, 1 rijstrook beschikbaar". */
const LANE_LEFT_RE = /\brijstro(?:ok|ken)\s+(?:(?:is|zijn|blijft|blijven)\s+)?(?:beschikbaar|open|vrij)\b|\bover\s+(?:één|een|1)\s+rijstrook\b/i;

/**
 * The sentence in which this road, by its own number, is shut: "De A10 is dicht", "A2 dicht tussen
 * Urmond en Born", "A2 richting Eindhoven dicht tussen …", "Nachtafsluiting A50HRL", or "De
 * hoofdrijbaan is dicht". Rijkswaterstaat writes many night closures only this way, and they read
 * "Doorrijden mogelijk" under a title with the opposite (2026-12-24: the A10, the A12 and four
 * nights on the A2). Of the 156 numbered-road items of September 2026 with such a sentence, 143
 * were closed by their records too. Never a ramp, a lane, another road, one kind of traffic or
 * "dicht bij", and not with a clock time: the records know the hours better.
 * @param {string} text
 * @param {string | undefined} road  the item's own road number
 * @returns {string | undefined}
 */
export function ownRoadClosed(text, road) {
  const name = roadNamePattern(road);
  if (!name) return undefined;
  const shut = String.raw`(?:(?:is|wordt)\s+)?(?:in\s+beide\s+richtingen\s+)?${ADVERB}(?:dicht|afgesloten|gestremd)\b(?!\s*(?:op\s+de|langs|naast|verkeer)\b)`;
  const patterns = [
    // "A2 richting Eindhoven dicht", "A9 tussen Haarlem en Beverwijk dicht", "De A27 is ter hoogte van knooppunt Hooipolder afgesloten",
    // "De A58 is van knooppunt de Stok tot knooppunt Princeville afgesloten"
    String.raw`^(?:de\s+)?(?:rijksweg\s+)?${name}${CARRIAGEWAY_TAG}?(?:\s+(?:richting|vanuit)\s+[^,.;:]{2,40}?)?(?:\s+(?:is\s+|wordt\s+)?(?:tussen|ter\s+hoogte\s+van|van(?:af)?)\s+[^.;:]{3,70}?)?\s+${shut}`,
    // "Voor deze werkzaamheden dient de rijbaan geheel afgesloten te zijn"
    String.raw`\bdient\s+de\s+(?:${name}|(?:hoofd)?rijbaan)[^.;]*?\s(?:te\s+worden\s+afgesloten|afgesloten\s+te\s+(?:worden|zijn))\b`,
    String.raw`^de\s+hoofdrijbaan\s+${shut}`,
    // "Nachtafsluiting A50HRL", "Weekendafsluiting N2 kp de Hogt - kp Leenderheide", "Verlengde weekendafsluiting N294"
    String.raw`^(?:(?:vierkante?|verlengde)\s+)?(?:nacht|weekend)afsluiting\s+${name}(?:${CARRIAGEWAY_TAG}|\s+(?:kp|knp|knooppunt|tussen)\b|\s+[^-–]{2,40}\s[-–]\s|\s*$)`,
    String.raw`^${name}\s+(?:nacht|weekend)afsluiting${CARRIAGEWAY_TAG}`,
  ].map((source) => new RegExp(source, 'i'));
  return sentencesOf(text).find((s) => {
    const m = patterns.map((re) => re.exec(s)).find((hit) => hit !== null);
    if (!m || CLOCK_TIME_RE.test(s)) return false;
    // "Nachtafsluiting A2 HRL afrit Echt" names the ramp after the match, "A2 HRR afrit Echt dicht" inside it.
    const subject = (/afsluiting/i.test(m[0]) ? s : m[0]).replace(LANDMARK_RE, '');
    if (NOT_THE_ROAD_RE.test(subject) || PART_OF_ROAD_RE.test(subject)) return false;
    const rest = s.slice(m.index + m[0].length);
    const [sameClause = ''] = rest.split(/[,;:]/, 1);
    return ![m[0], sameClause].some((part) => ONE_KIND_OF_TRAFFIC_RE.test(part)) && !NOT_FOR_EVERYONE_RE.test(rest) && !LANE_LEFT_RE.test(rest);
  });
}

/** "Wegafsluiting", "Spoed afsluiting i.v.m. risico inzakken riool", "Omleiding wegens afsluiting weg". */
const STREET_CLOSED_RE = /^(?:(?:spoed|weg|volledige|gehele|totale|tijdelijke)\s*)?afsluiting\b|\bafsluiting\s+(?:van\s+de\s+)?weg\b/i;
/** "Afsluiting" of something in the street that leaves the street itself usable, or of half of it. */
const PART_OF_STREET_RE =
  /\b(?:\w*rijstro(?:ok|ken)\w*|weghelft|\w*fiets\w*|\w*rijwiel\w*|\w*voet\w*|vracht(?:verkeer|auto|wagen)\w*|landbouw(?:verkeer|voertuig)\w*|bus(?:sen|baan|strook)?|trottoir\w*|stoep|park|p\W?plaats\w*|parkeer\w*|oprit|afrit|toerit|paral\w*|halve|half|deel|gedeelte\w*|inrit\w*|uitrit\w*|linksaf\w*|rechtsaf\w*|kruis\w*|rijbaanhelft)\b/i;
/** The closure is over, or there is none. */
const NOT_ANY_MORE_RE = /\b(?:vervall\w*|vervalt|opgeheven|(?:geen|zonder)\s+(?:\w+\s+)?afsluiting)\b/i;
/** "Voor fietsers"; "voor al het (doorgaand) verkeer" is everyone. */
const FOR_SOME_RE = /\bvoor\s+(?!(?:al(?:le|l)?\s+(?:het\s+)?|het\s+)?(?:doorgaand\s+)?verkeer\b)/i;

/**
 * The words with which a municipality shuts a street that has no road number. Next to a detour
 * record they nearly always are a closure: 226 of the 232 such streets of September 2026 and 103 of
 * the 106 of December were closed by their own records. The others read "Doorrijden mogelijk" under
 * the title "Spoed afsluiting" (Kostverlorenstraat in Zandvoort, 24 December 2026).
 * @param {string} text
 * @returns {string | undefined} the sentence
 */
function streetClosed(text) {
  return sentencesOf(text).find(
    (s) => STREET_CLOSED_RE.test(s) && ![PART_OF_STREET_RE, NOT_ANY_MORE_RE, CLOCK_TIME_RE, FOR_SOME_RE].some((re) => re.test(s)),
  );
}

/** The sentence closes the road for both directions of travel. */
/** @param {string} sentence */
function saysBothWays(sentence) {
  return BOTH_WAYS_RE.test(sentence) || (FULLY_CLOSED_RE.test(sentence) && !ONE_DIRECTION_RE.test(sentence));
}

/**
 * The sentence that says the road is closed in both directions, when there is one: not about a
 * lane, a ramp or a path (the words before it are its subject), and not tied to a clock time
 * ("Tussen 20.30 en 21.00 uur is de tunnel in beide richtingen afgesloten" — half an hour, after
 * which traffic passes; the records carry the times). Exported for the consistency check.
 * @param {string} text
 * @returns {string | undefined}
 */
export function bothWaysClosedSentence(text) {
  return sentencesOf(text).find((s) => {
    // Melvin's label is a drop-down, weighed on its own terms further down in impactOf().
    if (labelVerdict(s) !== undefined) return false;
    const m = BOTH_WAYS_CLOSED_RE.exec(s);
    if (m === null || NOT_THE_ROAD_RE.test(s.slice(0, m.index)) || CLOCK_TIME_RE.test(s)) return false;
    // "In beide richtingen afgesloten voor vrachtverkeer" closes the road for lorries, not for all.
    return !NOT_FOR_EVERYONE_RE.test(s.slice(m.index + m[0].length));
  });
}

/**
 * The verdict Melvin's label stands for ("Weg dicht in beide richtingen" → `dicht`), from the
 * label as written. Undefined for the other labels.
 * @param {string | undefined} gevolg
 * @returns {Impact | undefined}
 */
export function labelVerdict(gevolg) {
  return /** @type {Impact | undefined} */ (GEVOLG_VERDICT[(gevolg ?? '').trim().toLowerCase()]);
}

/**
 * Sentences of publisher text, without the closing full stop. A full stop only ends a sentence
 * before a capital, and not after an abbreviation: "i.v.m. de bouw" and "De rijstrook t.h.v.
 * Vianen is afgesloten" stay in one piece.
 * @param {string} text
 * @returns {string[]}
 */
export function sentencesOf(text) {
  /** @type {string[]} */
  const out = [];
  for (const line of text.split(/\n|\s\|\s/)) {
    let current = '';
    for (const piece of line.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý])/)) {
      if (current && ABBREVIATION_END_RE.test(current)) {
        current = `${current} ${piece}`;
      } else {
        pushSentence(out, current);
        current = piece;
      }
    }
    pushSentence(out, current);
  }
  return out;
}

/** "t.h.v.", "i.v.m.", "ca.", "nr." at the end of a piece: not the end of a sentence. */
const ABBREVIATION_END_RE = /(?:^|\s)(?:[a-z]\.(?:[a-z]+\.)+|[a-z]{1,3}\.)$/;

/** @param {string[]} out @param {string} s */
function pushSentence(out, s) {
  const t = s.trim().replace(/[.!?]+$/, '');
  if (t) out.push(t);
}

/** @param {ImpactRecord} r */
function isHinderRecord(r) {
  if (r.lane && HINDER_LANE_TYPES.has(r.lane)) return true;
  if (r.type === 'SpeedManagement' || r.speed !== undefined) return true;
  if ((r.lanesRestricted ?? 0) > 0) return true;
  if (r.gnm && HINDER_NETWORK_TYPES.has(r.gnm)) return true;
  if (r.type === 'ReroutingManagement') return true;
  return false;
}

/** @param {ImpactContext} ctx */
function delayIsHinder(ctx) {
  const rank = DELAY_ORDER.indexOf(ctx.delay ?? '');
  if (rank < 0) return false;
  const threshold = ctx.cat === 'werk' ? DELAY_ORDER.indexOf('upToTenMinutes') : DELAY_ORDER.indexOf('betweenTenMinutesAndThirtyMinutes');
  return rank >= threshold;
}

/**
 * Vehicle groups the winning records restrict themselves to. Absent when any
 * winning record applies to all traffic, or when no record restricts vehicles.
 *
 * DATEX `forVehiclesWithCharacteristicsOf` restricts the record it sits on and
 * nothing else. Until 2026-09-23 a closure without a list of its own took the
 * list of its DETOUR as its audience; measured on the feed of that day it touched
 * 225 situations, and nearly all of them read "Weg dicht in beide richtingen —
 * de weg is afgesloten voor al het verkeer" next to a detour for cyclists. The
 * site then told car drivers "Geldt niet voor auto's" about a street closed to
 * them. That fallback caused 2.233 of the 2.416 dangerous answers an independent
 * check found. A closure without its own list now applies to all traffic: over-
 * warning a footbridge closure to drivers is the lesser error.
 * @param {ImpactRecord[]} winning
 * @returns {Vehicle[] | undefined}
 */
function vehiclesOf(winning) {
  if (winning.length === 0) return undefined;
  const restricted = winning.filter((r) => r.vehicles && r.vehicles.length > 0);
  if (restricted.length === 0) return undefined;
  return restricted.length === winning.length ? unionOf(restricted) : undefined;
}

const HEAVY_GROUPS = new Set(['lorry', 'bus']);
const SLOW_GROUPS = new Set(['bicycle', 'moped']);

/**
 * True when a closure's vehicle list that leaves out cars cannot be what the publisher meant, given
 * that Melvin's label says "weg dicht". Two signs, each enough (review 2026-10-16, the 95 situations
 * whose label said "weg dicht" over a list without cars):
 *   - the list bans heavy traffic AND bicycles or mopeds: works that let only cars through do not
 *     exist ("Mijnsherenlaan": lorries, buses, tractors, mopeds and bicycles — asphalting);
 *   - the situation sends ALL traffic along a detour (a ReroutingManagement record without a
 *     vehicle list) while the closure names only some ("Johan Willem Frisostraat": bicycles).
 * The real cycle-path closures and lorry bans under the same label fail both: a cycle path bans
 * bicycles and mopeds (sometimes tractors) and diverts cyclists; a lorry ban diverts lorries.
 * The detour counts when the situation has one at all, not only in this stretch: a detour with a
 * shorter window must not flip the verdict back and forth over time.
 * @param {Vehicle[]} listed   the closure's vehicle groups
 * @param {ImpactRecord[]} recs every record of the situation
 */
function listLeavesOutCars(listed, recs) {
  if (listed.includes('car')) return false;
  const heavyAndSlow = listed.some((v) => HEAVY_GROUPS.has(v)) && listed.some((v) => SLOW_GROUPS.has(v));
  const detourForAll = recs.some((r) => r.type === 'ReroutingManagement' && !(r.vehicles && r.vehicles.length > 0));
  return heavyAndSlow || detourForAll;
}

/** @param {ImpactRecord[]} recs @returns {Vehicle[]} */
function unionOf(recs) {
  return vehicleGroupsOf(recs.flatMap((r) => r.vehicles ?? []));
}

/**
 * The groups of a list of DATEX vehicle types, once each and always in the same order.
 * @param {string[]} vehicleTypes
 * @returns {Vehicle[]}
 */
export function vehicleGroupsOf(vehicleTypes) {
  const set = new Set(vehicleTypes.map(vehicleGroup));
  return VEHICLE_ORDER.filter((v) => set.has(v));
}

/** @param {string} vehicleType @returns {Vehicle} */
export function vehicleGroup(vehicleType) {
  return VEHICLE_GROUPS[vehicleType] ?? 'other';
}
