/**
 * Streaming parser for the DATEX II v3 feed of the Vlaams Verkeerscentrum
 * (https://www.verkeerscentrum.be/uitwisseling/datex2v3full) → one plain object per situation.
 *
 * Differences with the Dutch NDW feeds (pipeline/src/parse.js), found on the feed of 2026-12-07:
 *  - the root is `d2Payload:payload`, and the namespace prefixes are generated (`ns2:` … `ns5:`):
 *    elements are matched on their local name only;
 *  - coordinates are Belgian Lambert 72 (`gmlLineString srsName="EPSG:31370"`, "x y x y"), also in
 *    `pointByCoordinates`, where `latitude` holds the northing (y) and `longitude` the easting (x);
 *  - a `locationReference` may be empty (`<locationReference xsi:type="PointLocation"/>`);
 *  - there are no comments, no source names and no overall severity.
 * Coordinates are passed on as Lambert 72; src/verkeerscentrum/item.js converts them.
 */

import { SaxesParser } from 'saxes';
import { parseLambertPosList } from '../geo/lambert72.js';

/**
 * @typedef {object} VcLocation
 * @property {[number, number][]=} line     Lambert 72 `[x, y]`, in the order of the feed
 * @property {[number, number]=} point      Lambert 72 `[x, y]`
 * @property {{ p?: string, s?: string, dir?: string, table?: string }=} alertC
 */

/**
 * @typedef {object} VcRecord
 * @property {string} id
 * @property {string} type               xsi:type without prefix: "RoadOrCarriagewayOrLaneManagement"
 * @property {string=} ver               situationRecordVersionTime
 * @property {string=} prob
 * @property {string=} start
 * @property {string=} end
 * @property {string=} validity          validityStatus
 * @property {string=} lane              roadOrCarriagewayOrLaneManagementType
 * @property {number=} lanesRestricted
 * @property {number=} lanesOperational
 * @property {string=} maint             roadMaintenanceType
 * @property {string=} maintAction       maintenanceVehicleActions
 * @property {string=} gnm               generalNetworkManagementType
 * @property {string=} rerouteType
 * @property {string=} detour            reroutingItineraryDescription
 * @property {string=} speedType
 * @property {number=} speed             temporarySpeedLimit (km/h)
 * @property {string=} traffic           abnormalTrafficType
 * @property {number=} queue             queueLength (m)
 * @property {number=} delaySec
 * @property {string=} accident
 * @property {string=} vehObs
 * @property {string=} obstruction
 * @property {string=} envObs
 * @property {string=} animal
 * @property {string=} event
 * @property {string[]=} vehicles
 * @property {string=} comment           public comment (never an internal note)
 * @property {VcLocation=} loc
 */

/**
 * @typedef {object} VcSituation
 * @property {string} id
 * @property {string=} ver       situationVersionTime
 * @property {string=} sev       overallSeverity
 * @property {VcRecord[]} recs
 */

/** @typedef {{ n: string, a: Record<string, string>, c: Node[], t: string }} Node */

const TEXT_MAX = 4000;

/**
 * @param {AsyncIterable<string | Buffer>} readable   decoded XML
 * @param {(situation: VcSituation) => void} onSituation
 * @returns {Promise<{ publicationTime?: string, count: number }>}
 */
export async function parseVcFeed(readable, onSituation) {
  const parser = new SaxesParser({ xmlns: true, position: false });
  /** @type {Node[]} */
  const stack = [];
  /** @type {Error | undefined} */
  let failure;
  let publicationTime;
  let publicationText;
  let count = 0;

  parser.on('opentag', (tag) => {
    const local = tag.local ?? tag.name;
    if (stack.length === 0) {
      if (local === 'situation') stack.push({ n: local, a: attrs(tag.attributes), c: [], t: '' });
      else if (local === 'publicationTime' && publicationTime === undefined) publicationText = '';
      return;
    }
    const node = { n: local, a: attrs(tag.attributes), c: [], t: '' };
    stack[stack.length - 1].c.push(node);
    stack.push(node);
  });
  parser.on('text', (text) => {
    if (stack.length > 0) {
      const node = stack[stack.length - 1];
      if (node.t.length < TEXT_MAX * 64) node.t += text;
    } else if (publicationText !== undefined) publicationText += text;
  });
  parser.on('closetag', () => {
    if (stack.length === 0) {
      if (publicationText !== undefined) {
        publicationTime = publicationText.trim() || undefined;
        publicationText = undefined;
      }
      return;
    }
    const node = /** @type {Node} */ (stack.pop());
    if (stack.length === 0) {
      count += 1;
      onSituation(situationFromNode(node));
    }
  });
  parser.on('error', (err) => {
    failure ??= err;
  });

  for await (const chunk of readable) {
    parser.write(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    if (failure) throw failure;
  }
  parser.close();
  if (failure) throw failure;
  return { publicationTime, count };
}

/** @param {Record<string, { local?: string, name: string, value: string }>} attributes */
function attrs(attributes) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const attr of Object.values(attributes)) out[attr.local ?? attr.name] = attr.value;
  return out;
}

/** @param {Node | undefined} node @param {string} name */
function child(node, name) {
  return node?.c.find((c) => c.n === name);
}

/** @param {Node | undefined} node @param {string} name */
function children(node, name) {
  return node ? node.c.filter((c) => c.n === name) : [];
}

/** @param {Node | undefined} node @param {...string} names */
function descend(node, ...names) {
  let cur = node;
  for (const name of names) cur = child(cur, name);
  return cur;
}

/** @param {Node | undefined} node */
function text(node) {
  const t = node?.t.trim();
  return t ? t.slice(0, TEXT_MAX) : undefined;
}

/** @param {Node | undefined} node */
function num(node) {
  const t = text(node);
  const n = t === undefined ? Number.NaN : Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** Multilingual `values/value[@lang]` → the Dutch value, else the first one. */
/** @param {Node | undefined} node */
function multilingual(node) {
  const values = children(child(node, 'values'), 'value');
  const nl = values.find((v) => (v.a.lang ?? '').toLowerCase().startsWith('nl'));
  return text(nl ?? values[0]);
}

/** @param {string | undefined} xsiType */
function stripPrefix(xsiType) {
  return xsiType ? xsiType.slice(xsiType.indexOf(':') + 1) : undefined;
}

/** @param {Node} node @returns {VcSituation} */
export function situationFromNode(node) {
  return compact({
    id: node.a.id ?? '',
    ver: text(child(node, 'situationVersionTime')),
    sev: text(child(node, 'overallSeverity')),
    recs: children(node, 'situationRecord').map(recordFromNode),
  });
}

/** @param {Node} node */
function publicComment(node) {
  const comments = children(node, 'generalPublicComment')
    .filter((c) => text(child(c, 'commentType')) !== 'internalNote')
    .map((c) => multilingual(child(c, 'comment')))
    .filter((c) => c !== undefined);
  return comments.length > 0 ? comments.join('\n') : undefined;
}

/** @param {Node} node @returns {VcRecord} */
function recordFromNode(node) {
  const validity = child(node, 'validity');
  const span = child(validity, 'validityTimeSpecification');
  const impact = child(node, 'impact');
  const vehicles = children(node, 'forVehiclesWithCharacteristicsOf')
    .flatMap((v) => children(v, 'vehicleType').map(text))
    .filter((v) => v !== undefined);
  return compact({
    id: node.a.id ?? '',
    type: stripPrefix(node.a.type) ?? 'Unknown',
    ver: text(child(node, 'situationRecordVersionTime')),
    prob: text(child(node, 'probabilityOfOccurrence')),
    start: text(child(span, 'overallStartTime')),
    end: text(child(span, 'overallEndTime')),
    validity: text(child(validity, 'validityStatus')),
    lane: text(child(node, 'roadOrCarriagewayOrLaneManagementType')),
    lanesRestricted: num(child(impact, 'numberOfLanesRestricted')),
    lanesOperational: num(child(impact, 'numberOfOperationalLanes')),
    maint: text(child(node, 'roadMaintenanceType')),
    maintAction: text(descend(node, 'maintenanceVehicles', 'maintenanceVehicleActions')),
    gnm: text(child(node, 'generalNetworkManagementType')),
    rerouteType: text(child(node, 'reroutingManagementType')),
    detour: multilingual(child(node, 'reroutingItineraryDescription')),
    speedType: text(child(node, 'speedManagementType')),
    speed: num(child(node, 'temporarySpeedLimit')),
    traffic: text(child(node, 'abnormalTrafficType')),
    queue: num(child(node, 'queueLength')),
    delaySec: num(descend(impact, 'delays', 'delayTimeValue')),
    accident: text(child(node, 'accidentType')),
    vehObs: text(child(node, 'vehicleObstructionType')),
    obstruction: text(child(node, 'obstructionType')),
    envObs: text(child(node, 'environmentalObstructionType')),
    animal: text(child(node, 'animalPresenceType')),
    event: text(child(node, 'publicEventType')),
    vehicles: vehicles.length > 0 ? vehicles : undefined,
    comment: publicComment(node),
    loc: locationFromNode(child(node, 'locationReference')),
  });
}

/**
 * @param {Node | undefined} node
 * @returns {VcLocation | undefined} undefined for an empty or absent location
 */
export function locationFromNode(node) {
  if (!node) return undefined;
  /** @type {VcLocation} */
  const loc = {};
  const posList = text(descend(node, 'gmlLineString', 'posList'));
  const line = posList ? parseLambertPosList(posList) : [];
  if (line.length >= 2) loc.line = line;
  else if (line.length === 1) loc.point = line[0];
  if (!loc.line && !loc.point) {
    const coords = descend(node, 'pointByCoordinates', 'pointCoordinates');
    // Not a typo: the feed files the Lambert northing under `latitude`, the easting under `longitude`.
    const y = num(child(coords, 'latitude'));
    const x = num(child(coords, 'longitude'));
    if (x !== undefined && y !== undefined) loc.point = [x, y];
  }
  const alertC = child(node, 'alertCLinear') ?? child(node, 'alertCPoint');
  if (alertC) loc.alertC = alertCFromNode(alertC);
  return Object.keys(loc).length > 0 ? loc : undefined;
}

/** @param {Node} node */
function alertCFromNode(node) {
  const primary = node.c.find((c) => /PrimaryPointLocation$/.test(c.n));
  const secondary = node.c.find((c) => /SecondaryPointLocation$/.test(c.n));
  return compact({
    p: text(descend(primary, 'alertCLocation', 'specificLocation')),
    s: text(descend(secondary, 'alertCLocation', 'specificLocation')),
    dir: text(descend(node, 'alertCDirection', 'alertCDirectionCoded')),
    table: text(child(node, 'alertCLocationTableNumber')),
  });
}

/**
 * @template {object} T
 * @param {T} obj
 * @returns {T}
 */
function compact(obj) {
  return /** @type {T} */ (Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)));
}
