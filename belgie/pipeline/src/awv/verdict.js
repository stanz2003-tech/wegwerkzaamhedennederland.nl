/**
 * AWV Werf inname → may it be published (status) and what does a driver notice (verdict).
 *
 * Every value below was tallied on the live layer `awv:Werf_Innames` on 2026-12-08 (2,288 innames
 * that end after now and start within 30 days). A value that is not in a table is reported in
 * `meta.unknownTypes`, never guessed.
 */

/**
 * `Status` → publish or not. Counts of 2026-12-08:
 *   InUitvoering 610            running                                   → keep
 *   ConcreetVoorUitvoering 167  fixed dates, about to start               → keep
 *   ConcreetGepland 161         fixed dates                               → keep
 *   Geannuleerd 742             cancelled                                 → never
 *   NietConcreetGepland 480     no fixed dates yet (389 without lanes)    → never
 *   Uitgevoerd 104              done                                      → never
 *   InOpmaak 24                 still being drawn up, not yet a plan      → never
 */
export const STATUS_DECISIONS = Object.freeze({
  InUitvoering: 'keep',
  ConcreetVoorUitvoering: 'keep',
  ConcreetGepland: 'keep',
  Geannuleerd: 'skip',
  NietConcreetGepland: 'skip',
  Uitgevoerd: 'skip',
  InOpmaak: 'skip',
});

/** Statuses the server may leave out; an unknown status still comes in and is reported. */
export const EXCLUDED_STATUSES = Object.freeze(Object.keys(STATUS_DECISIONS).filter((s) => STATUS_DECISIONS[s] === 'skip'));

/**
 * @param {unknown} status
 * @returns {'keep'|'skip'|'unknown'}
 */
export function statusDecision(status) {
  return typeof status === 'string' && Object.hasOwn(STATUS_DECISIONS, status) ? STATUS_DECISIONS[status] : 'unknown';
}

/**
 * Parts of `Innametypes` that leave every traffic lane free. Counts of 2026-12-08 over all parts:
 * Zijberm 285, Pechstrook 176, Middenberm 127, Voetpad 71, Tussenberm 68, Parkeerstrook 43,
 * Halte openbaar vervoer 26.
 */
const OFF_CARRIAGEWAY = new Set(['Zijberm', 'Pechstrook', 'Middenberm', 'Voetpad', 'Tussenberm', 'Parkeerstrook', 'Halte openbaar vervoer']);
const FULL_CARRIAGEWAY = 'Volledige rijbaan'; // 222
const MOBILE = 'Mobiele werf'; // 416: says how the works move, not where they are
const CYCLE_PATH = 'Fietspad'; // 161
const BUS_LANE = 'Busbaan'; // 4
/** "Rijstrook 1" 461, "Rijstrook 2,1" 106, "Rijstrook 3,2,1" 8 …: the lanes taken, counted from the right. */
const LANES_RE = /^Rijstrook (\d+(?:,\d+)*)$/;

/**
 * @typedef {object} InnameParts
 * @property {boolean} full          the whole carriageway is taken
 * @property {number[]} lanes        lane numbers taken, ascending
 * @property {boolean} mobile
 * @property {boolean} cyclePath
 * @property {boolean} busLane
 * @property {boolean} offCarriageway   at least one part beside the lanes
 * @property {string[]} unknown      parts without a row
 */

/**
 * @param {unknown} value   "Rijstrook 2,1;Mobiele werf;Pechstrook"
 * @returns {InnameParts}
 */
export function parseInnametypes(value) {
  const parts = typeof value === 'string' ? value.split(';').map((p) => p.trim()).filter((p) => p) : [];
  const lanes = new Set();
  /** @type {string[]} */
  const unknown = [];
  for (const part of parts) {
    const m = LANES_RE.exec(part);
    if (m) for (const n of m[1].split(',')) lanes.add(Number(n));
    else if (![FULL_CARRIAGEWAY, MOBILE, CYCLE_PATH, BUS_LANE].includes(part) && !OFF_CARRIAGEWAY.has(part)) unknown.push(part);
  }
  return {
    full: parts.includes(FULL_CARRIAGEWAY),
    lanes: [...lanes].sort((a, b) => a - b),
    mobile: parts.includes(MOBILE),
    cyclePath: parts.includes(CYCLE_PATH),
    busLane: parts.includes(BUS_LANE),
    offCarriageway: parts.some((p) => OFF_CARRIAGEWAY.has(p)),
    unknown,
  };
}

/**
 * `Milderende_maatregelen` parts that tell nothing about the verdict. Counts of 2026-12-08:
 * Handelaars bereikbaar 173, fietsers en voetgangers hebben doorgang 132 (also in combinations),
 * Kruispunten maximaal bereikbaar 116, Plaatselijk verkeer toegelaten 94, Doorsteek 40,
 * fietsers op de rijweg 27, voetgangers op de rijbaan 5, Verkeerslichten: aanpassing cyclus 2.
 */
const NEUTRAL_MEASURES = /^(Handelaars bereikbaar|Kruispunten maximaal bereikbaar|Plaatselijk verkeer toegelaten|Doorsteek|Verkeerslichten: aanpassing cyclus|(voetgangers op de rijbaan|fietsers op de rijweg|fietsers en voetgangers hebben doorgang)(, (voetgangers op de rijbaan|fietsers op de rijweg|fietsers en voetgangers hebben doorgang))*)$/;
const PASSAGE_RE = /^Doorgang: (\d+) rijstroken( versmald)?$/; // 639 + 164
const BYPASS_RE = /^Tijdelijke bypass: (\d+) rijstroken$/; // 23
const DETOUR_RE = /^Omleidingen: (.+)$/; // 300
const SPEED = 'Snelheidsbeperking'; // 631
const LIGHTS = 'Verkeerslichten: tijdelijke lichten'; // 125
const ALTERNATING = 'Alternerend verkeer via borden'; // 55
/** Who a detour is for: "alle", "<3,5t", ">3,5t", ">7,5t", "fietsers", "voetgangers", each with an optional count "(2)". */
const DETOUR_FOR_MOTOR_RE = /^(alle|[<>]\d+(,\d+)?t)$/;

/**
 * @typedef {object} Mitigation
 * @property {number=} open            lanes that stay open ("Doorgang: 2 rijstroken")
 * @property {boolean} narrowed
 * @property {boolean} speed
 * @property {boolean} lights
 * @property {boolean} alternating
 * @property {boolean} bypass
 * @property {string[]} detourFor      "alle", "<3,5t", "fietsers" …
 * @property {boolean} motorDetour     a detour for cars or lorries
 * @property {string[]} parts          every part as published, without the detours
 * @property {string[]} unknown
 */

/**
 * @param {unknown} value   "Doorgang: 1 rijstroken versmald;Snelheidsbeperking;Omleidingen: alle"
 * @returns {Mitigation}
 */
export function parseMitigation(value) {
  const all = typeof value === 'string' ? value.split(';').map((p) => p.trim()).filter((p) => p) : [];
  /** @type {Mitigation} */
  const out = { narrowed: false, speed: false, lights: false, alternating: false, bypass: false, detourFor: [], motorDetour: false, parts: [], unknown: [] };
  for (const part of all) {
    const passage = PASSAGE_RE.exec(part);
    const detour = DETOUR_RE.exec(part);
    if (detour) {
      // Split on comma + space: "<3,5t" has a decimal comma.
      out.detourFor = detour[1].split(/,\s+/).map((d) => d.replace(/\s*\(\d+\)$/, '').trim());
      out.motorDetour = out.detourFor.some((d) => DETOUR_FOR_MOTOR_RE.test(d));
      continue;
    }
    out.parts.push(part);
    if (passage) {
      out.open = Math.min(out.open ?? Infinity, Number(passage[1]));
      out.narrowed ||= passage[2] !== undefined;
    } else if (BYPASS_RE.test(part)) out.bypass = true;
    else if (part === SPEED) out.speed = true;
    else if (part === LIGHTS) out.lights = true;
    else if (part === ALTERNATING) out.alternating = true;
    else if (!NEUTRAL_MEASURES.test(part)) out.unknown.push(part);
  }
  return out;
}

/**
 * @typedef {object} InnameVerdict
 * @property {'rijbaan'|'hinder'|'geen'|'onbekend'} imp
 * @property {string} sub
 * @property {boolean} closed
 * @property {number=} lc            lanes closed
 * @property {number=} open          lanes that stay open
 * @property {('bicycle'|'bus')[]=} veh
 * @property {string[]} unknown      `Innametype:<part>` / `Maatregel:<part>` without a row
 */

/**
 * What the lanes say, before the mitigating measures are looked at.
 * @param {InnameParts} parts
 * @param {Mitigation} measures
 * @returns {Omit<InnameVerdict, 'unknown' | 'open'>}
 */
function verdictOfParts(parts, measures) {
  if (parts.full) {
    // "Volledige rijbaan" with "Doorgang: 1 rijstroken" (12 of 181 on 2026-12-08): the carriageway
    // is taken, yet traffic keeps a lane over a bypass or the other carriageway.
    if (measures.open !== undefined && measures.open > 0) return { imp: 'hinder', sub: 'lanesDeviated', closed: false };
    return { imp: 'rijbaan', sub: 'carriagewayClosures', closed: true };
  }
  if (parts.lanes.length > 0) return { imp: 'hinder', sub: 'laneClosures', closed: false, lc: parts.lanes.length };
  if (parts.busLane) return { imp: 'hinder', sub: 'laneClosures', closed: false, veh: ['bus'] };
  if (parts.cyclePath) return { imp: 'hinder', sub: 'cyclePathWorks', closed: false, veh: ['bicycle'] };
  if (parts.offCarriageway) return { imp: 'geen', sub: parts.mobile ? 'mobileRoadworks' : 'roadsideWork', closed: false };
  // A moving works without a word on where it drives takes road space somewhere.
  if (parts.mobile) return { imp: 'hinder', sub: 'mobileRoadworks', closed: false };
  return { imp: 'onbekend', sub: 'maintenanceWork', closed: false };
}

/**
 * A measure that every driver meets makes hindrance of "none" or "unknown", and of hindrance for
 * cyclists or buses only.
 * @param {Mitigation} m
 * @returns {string | undefined} the sub type of the measure that decides
 */
function measureForAll(m) {
  if (m.alternating) return 'singleAlternateLineTraffic';
  if (m.lights) return 'temporaryTrafficLights';
  if (m.narrowed || m.bypass) return 'narrowLanes';
  if (m.speed) return 'speedRestrictionInOperation';
  if (m.motorDetour) return 'followDiversionSigns';
  return undefined;
}

/**
 * README: "Volledige rijbaan" → rijbaan; "Rijstrook n" → hinder with `lc`; "Pechstrook" only → geen.
 * @param {unknown} innametypes
 * @param {unknown} milderende
 * @returns {InnameVerdict}
 */
export function verdictOfInname(innametypes, milderende) {
  const parts = parseInnametypes(innametypes);
  const measures = parseMitigation(milderende);
  const base = verdictOfParts(parts, measures);
  const unknown = [...parts.unknown.map((p) => `Innametype:${p}`), ...measures.unknown.map((p) => `Maatregel:${p.replace(/\d+/g, 'N')}`)];
  const open = measures.open !== undefined && measures.open > 0 ? measures.open : undefined;
  const forAll = base.imp === 'geen' || base.imp === 'onbekend' || base.veh !== undefined ? measureForAll(measures) : undefined;
  if (forAll) return { imp: 'hinder', sub: forAll, closed: false, open, unknown };
  return { ...base, open, unknown };
}
