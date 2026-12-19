/**
 * Transport for London road disruptions → items of the data contract (docs/spec.md §3).
 *
 * The feed lists what is in force on London's main roads right now: works, events and incidents.
 * Three things it does not say the way one would expect (feeds of 7 and 9 December 2026):
 *   - `hasClosures` is false on every disruption, also where a street is closed. Whether a street
 *     is closed is in `streets[].closure`, and sometimes only in the text.
 *   - `endDateTime` is not a forecast. Incidents get 23:59:59 of their first day and stay listed
 *     for days; a tunnel closed for the weekend was listed with the dates of the weekend after.
 *     What is listed is in force, whatever its dates say.
 *   - One disruption can close a side street and only narrow the main road. Every closed side
 *     street becomes an item of its own, so the main road is not called closed and the side
 *     street is not called open.
 */

import { inEngland } from './bng.js';
import { halfwayPoint, joinLines, lineLength, simplifyLine } from './lines.js';
import { slugify } from './slug.js';
import { clean, streetLabel } from './text.js';
import { publishedPeriods, toMinuteIso, toMs } from './time.js';

/** @typedef {import('./item.js').Item} Item */
/** @typedef {import('./street-manager.js').Geography} Geography */
/** @typedef {import('./lines.js').Pair} Pair */
/** @typedef {'dicht' | 'rijbaan' | 'hinder' | 'geen' | 'onbekend'} Impact */
/** @typedef {{ imp: Impact, sub?: string, closed: boolean, both: boolean }} Verdict */
/** @typedef {{ key: string, label: string, road?: string, isClosed: boolean, direction: string, pieces: Pair[][] }} Street */
/** @typedef {{ start: string, end?: string, periods?: [string, string][] }} Time */
/**
 * @typedef {object} Disruption  one entry of the feed, checked
 * @property {string} id
 * @property {'werk' | 'evenement' | 'incident'} kind
 * @property {boolean} isSevere
 * @property {string} comments
 * @property {string=} update
 * @property {string=} works
 * @property {{ key: string, label: string, road?: string }} name
 * @property {Pair=} point
 * @property {Street[]} streets
 * @property {Time} time
 * @property {string} upd
 */

export const TFL_URL = 'https://api.tfl.gov.uk/Road/all/Disruption';

const SOURCE = 'Transport for London';
const ID = /^[A-Za-z][A-Za-z0-9]{1,11}-\d{1,12}$/;
const MAX_DESCRIPTION = 600;
const MAX_UPDATE = 300;
const MAX_WORKS = 80;
const MAX_TITLE = 120;
const MAX_SLUG = 60;
const MAX_STREETS = 50;
const MAX_SEGMENTS = 2000;
const MAX_SCHEDULES = 400;
const MAX_LINE_TEXT = 20_000;
/** About three metres: drops the points on a straight stretch of street. */
const SIMPLIFY_DEG = 0.00003;
const COORD_DECIMALS = 5;
const SEVERITY = Object.freeze({ dicht: 3, rijbaan: 3, hinder: 2, geen: 1, onbekend: 1 });
/** What TfL itself calls serious is sorted above everything else in London. */
const SEVERE = new Set(['serious', 'severe']);
const SEVERITY_SEVERE = 4;
/** Planned kinds; every other category of the feed is something that happened. */
const PLANNED = new Map([
  ['works', /** @type {const} */ ('werk')],
  ['planned events', /** @type {const} */ ('evenement')],
]);

// --- reading the text --------------------------------------------------------------------------

/** "[A1080] WESTBURY AVENUE (N15 ,N22 ,N8 ) (Haringey)" */
const ROAD_IN_BRACKETS = /^\s*\[([ABM]\d{1,4}(?:\(M\))?)\]\s*/i;
const GROUPS_AT_END = /(?:\s*\([^()]*\))+\s*$/;
const BRACKETED_ROAD = /\[([ABM]\d{1,4}(?:\(M\))?)\]/gi;
/** "… High Road (Southbound) at the junction of … - Lane one is closed." */
const DIRECTION_IN_HEAD = /\(((?:north|south|east|west)bound|(?:anti-?)?clockwise|both directions|all directions|all approaches)\)/i;
const ONE_WAY = /^(?:(?:north|south|east|west)bound|(?:anti-?)?clockwise)$/i;
const BOUND = /\b(north|south|east|west)\s*-?\s*bound\b/gi;
const BOTH_WAYS = /\b(?:both|all)\s+(?:directions|ways|approaches)\b/i;
const LEAD_IN = /^(?:additionally|also|in addition|furthermore|meanwhile)[,\s]+/i;
const SHUT = String.raw`(?:closed|blocked)`;
/** "Road closed", "The bridge is closed", "Road closure in place": the road itself. */
const ROAD_SHUT = new RegExp(String.raw`^(?:the\s+)?(?:road|carriageway|bridge|tunnel|flyover|underpass|street)\s+(?:(?:is|are|remains|will\s+be)\s+)?(?:fully\s+|completely\s+)?${SHUT}\b|^(?:a\s+)?(?:full\s+)?road\s+closures?\b`, 'i');
const ALL_LANES_SHUT = new RegExp(String.raw`^all\s+(?:\w+\s+)?lanes\b[^.]*\b${SHUT}\b`, 'i');
const SHUT_AFTER_NAME = new RegExp(String.raw`^\s+(?:(?:is|remains|will\s+be)\s+)?${SHUT}\b`, 'i');
/** A word that says something is shut. */
const CLOSURE_WORD = /\b(?:clos(?:ed|ures?|ing)|blocked)\b/i;
/** Things that can be shut while the road stays open. */
const BESIDE_THE_ROAD = /\b(?:lanes?|slips?|footways?|footpaths?|pavements?|cycle\s*(?:lanes?|ways?|tracks?|paths?)|bus\s+(?:lanes?|stops?)|parking|loading|bays?|crossings?|subways?|hard\s+shoulders?)\b/i;
const FOOTWAY = /\b(?:footways?|footpaths?|pavements?)\b/i;
const ON_THE_ROAD = /\b(?:lanes?|roads?|carriageways?|signals?|lights?|contra[-\s]?flow|slips?|junctions?|traffic|restrict\w*)\b/i;
const SLIP_SHUT = /\b(?:(exit|entry|off|on)[-\s]?)?slips?(?:\s+roads?)?\b[^.]*\bclos(?:ed|ures?)\b/i;
const STARTS_WITH_LANE = /^(?:the\s+)?lanes?\b/i;
const CONTRAFLOW = /\bcontra[-\s]?flow\b/i;
const TEMPORARY_SIGNALS = /\btemporary\b[^.]*\b(?:signals?|lights?)\b|\b(?:two|three|four|multi)[-\s]?way\s+(?:traffic\s+)?(?:signals?|lights?)\b/i;
const OTHER_LANES = /\b(?:bus|cycle)\s+lanes?\b/gi;
const LANE_NARROWED = /\blanes?\b[^.]*\b(?:clos\w*|blocked|restrict\w*|obstruct\w*)\b/i;

/**
 * @param {string} comments  the text of the disruption
 * @returns {{ head: string, sentences: string[] }}  the place, and what is done there
 */
function partsOf(comments) {
  const direction = DIRECTION_IN_HEAD.exec(comments);
  const dash = comments.indexOf(' - ', direction ? direction.index + direction[0].length : 0);
  const head = dash === -1 ? '' : comments.slice(0, dash);
  const measure = dash === -1 ? comments : comments.slice(dash + 3);
  const sentences = measure
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.replace(LEAD_IN, '').trim())
    .filter((sentence) => sentence !== '');
  return { head, sentences };
}

/**
 * What the disruption means for the road it is named after.
 * @param {Disruption} read
 * @returns {Verdict}
 */
function mainVerdict(read) {
  const closedInList = read.streets.filter((street) => street.key === read.name.key && street.isClosed);
  if (closedInList.length > 0) return closedVerdict(isBothWays(closedInList));

  const { head, sentences } = partsOf(read.comments);
  const closing = sentences.find((sentence) => saysRoadShut(sentence, read.name.label));
  // The text says closed where the list says open (or nothing): the heavier reading.
  if (closing) return closedVerdict((directionIn(closing) ?? directionOfHead(head)) === 'both');

  const hasClosedSideStreet = read.streets.some((street) => street.key !== read.name.key && street.isClosed);
  const isUnexplained = sentences.some((sentence) => CLOSURE_WORD.test(sentence) && !BESIDE_THE_ROAD.test(sentence));
  // Something is shut and it is not clear what that does to this road: no guess.
  if (isUnexplained && !hasClosedSideStreet) return { imp: 'onbekend', closed: false, both: false };

  const measure = sentences.join(' ');
  if (FOOTWAY.test(measure) && !ON_THE_ROAD.test(measure)) return { imp: 'geen', closed: false, both: false };
  const sub = measureOf(sentences);
  return { imp: 'hinder', ...(sub ? { sub } : {}), closed: false, both: false };
}

/** @param {boolean} both @returns {Verdict} */
function closedVerdict(both) {
  return both ? { imp: 'dicht', sub: 'roadClosed', closed: true, both: true } : { imp: 'rijbaan', sub: 'carriagewayClosures', closed: true, both: false };
}

/** @param {string} sentence @param {string} streetName  "High Road" */
function saysRoadShut(sentence, streetName) {
  if (ROAD_SHUT.test(sentence) || ALL_LANES_SHUT.test(sentence)) return true;
  if (streetName === '' || !sentence.toLowerCase().startsWith(streetName.toLowerCase())) return false;
  return SHUT_AFTER_NAME.test(sentence.slice(streetName.length));
}

/** @param {string} text @returns {'both' | 'one' | undefined} */
function directionIn(text) {
  if (BOTH_WAYS.test(text)) return 'both';
  const bounds = new Set([...text.matchAll(BOUND)].map((match) => match[1].toLowerCase()));
  if (bounds.size === 0) return undefined;
  return bounds.size === 1 ? 'one' : 'both';
}

/** No direction in the place: the heavier reading. @param {string} head @returns {'both' | 'one'} */
function directionOfHead(head) {
  const direction = DIRECTION_IN_HEAD.exec(head);
  return direction && ONE_WAY.test(direction[1]) ? 'one' : 'both';
}

/** @param {Street[]} closed  entries of one street that are closed */
function isBothWays(closed) {
  if (closed.some((street) => !ONE_WAY.test(street.direction))) return true;
  return new Set(closed.map((street) => street.direction.toLowerCase())).size > 1;
}

/**
 * The measure on a road that stays open, in the words of the data contract.
 * @param {string[]} sentences
 * @returns {string | undefined}
 */
function measureOf(sentences) {
  const slip = sentences.filter((sentence) => !STARTS_WITH_LANE.test(sentence)).map((sentence) => SLIP_SHUT.exec(sentence)).find(Boolean);
  if (slip) {
    const which = slip[1]?.toLowerCase();
    if (which === 'exit' || which === 'off') return 'exitSlipRoadClosed';
    return which ? 'entrySlipRoadClosed' : 'slipRoadsClosed';
  }
  const measure = sentences.join(' ');
  if (CONTRAFLOW.test(measure)) return 'contraflow';
  if (TEMPORARY_SIGNALS.test(measure)) return 'temporaryTrafficLights';
  return sentences.some((sentence) => LANE_NARROWED.test(sentence.replace(OTHER_LANES, ''))) ? 'laneClosures' : undefined;
}

// --- disruptions → items -----------------------------------------------------------------------

/**
 * @param {unknown} disruptions  the answer of the feed
 * @param {{ nowMs: number, geo: Geography }} ctx
 * @returns {{ items: Item[], stats: { disruptions: number, bad: number, items: number, unknown: number } }}
 */
export function tflItems(disruptions, ctx) {
  const list = Array.isArray(disruptions) ? disruptions : [];
  /** @type {Map<string, Item>} */
  const byId = new Map();
  let bad = 0;
  for (const raw of list) {
    const read = readDisruption(raw, ctx.nowMs);
    const made = read && !byId.has(read.id) ? itemsOf(read, ctx) : [];
    if (made.length === 0) bad++;
    // A side street never takes the place of an item that is already there.
    for (const item of made) if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const items = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  return { items, stats: { disruptions: list.length, bad, items: items.length, unknown: items.filter((item) => item.props.imp === 'onbekend').length } };
}

/**
 * @param {unknown} raw @param {number} nowMs
 * @returns {Disruption | undefined}  undefined when it cannot be trusted or placed in time
 */
function readDisruption(raw, nowMs) {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !ID.test(raw.id)) return undefined;
  const comments = clean(raw.comments, MAX_DESCRIPTION * 2);
  const name = nameOf(raw.location);
  if (!comments && name.label === '') return undefined;

  const kind = PLANNED.get(String(clean(raw.category, 40)).toLowerCase()) ?? 'incident';
  const time = timeOf(raw, nowMs, kind === 'incident');
  if (!time) return undefined;
  const update = clean(raw.currentUpdate, MAX_UPDATE);
  const works = clean(raw.subCategory, MAX_WORKS);
  const point = pointOf(raw);
  return {
    id: raw.id,
    kind,
    isSevere: SEVERE.has(String(clean(raw.severity, 40)).toLowerCase()),
    comments: comments ?? '',
    ...(update ? { update } : {}),
    ...(works ? { works } : {}),
    name,
    ...(point ? { point } : {}),
    streets: streetsOf(raw.streets),
    time,
    upd: toMinuteIso(toMs(raw.lastModifiedTime)) ?? time.start,
  };
}

/**
 * The street a text is about. "[A2] NEW CROSS ROAD (SE14 ,SE8 ) (Lewisham)" → A2, New Cross Road.
 * @param {unknown} raw
 * @returns {{ key: string, label: string, road?: string }}
 */
function nameOf(raw) {
  const text = clean(raw, 200) ?? '';
  const road = ROAD_IN_BRACKETS.exec(text);
  const street = (road ? text.slice(road[0].length) : text).replace(GROUPS_AT_END, '').trim();
  return { key: street.toUpperCase(), label: street === '' ? '' : streetLabel(street), ...(road ? { road: road[1].toUpperCase() } : {}) };
}

/**
 * When it is in force. Listed means in force now; the dates only count when they agree.
 * @param {Record<string, unknown>} raw @param {number} nowMs @param {boolean} isIncident
 * @returns {Time | undefined}
 */
function timeOf(raw, nowMs, isIncident) {
  const start = toMs(raw.startDateTime);
  const changed = toMs(raw.lastModifiedTime);
  const schedules = Array.isArray(raw.recurringSchedules) ? raw.recurringSchedules.slice(0, MAX_SCHEDULES) : [];
  const windows = [[start, toMs(raw.endDateTime)], ...schedules.map((entry) => (isRecord(entry) ? [toMs(entry.startTime), toMs(entry.endTime)] : []))].filter(
    /** @returns {pair is [number, number]} */ (pair) => pair[0] !== undefined && pair[1] !== undefined && pair[1] > pair[0],
  );
  // The end time of an incident is the end of its first day, not a forecast.
  if (!isIncident && windows.some(([from, to]) => from <= nowMs && nowMs <= to)) {
    const periods = publishedPeriods(windows, nowMs);
    return { start: periods[0][0], end: periods[periods.length - 1][1], ...(periods.length > 1 ? { periods } : {}) };
  }
  if (start !== undefined && start <= nowMs) return { start: /** @type {string} */ (toMinuteIso(start)) };
  if (start === undefined && changed === undefined) return undefined;
  // Listed with the dates of a later round: in force since at least the last change of the entry.
  return { start: /** @type {string} */ (toMinuteIso(Math.min(changed ?? nowMs, nowMs))) };
}

/** @param {Record<string, unknown>} raw @returns {Pair | undefined} */
function pointOf(raw) {
  const fromGeography = isRecord(raw.geography) && raw.geography.type === 'Point' ? pairOf(raw.geography.coordinates) : undefined;
  return fromGeography ?? pairOf(parseJson(raw.point));
}

/** @param {unknown} raw @returns {Street[]} */
function streetsOf(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {Street[]} */
  const streets = [];
  for (const entry of raw.slice(0, MAX_STREETS)) {
    if (!isRecord(entry)) continue;
    const name = nameOf(entry.name);
    if (name.key === '') continue;
    const segments = Array.isArray(entry.segments) ? entry.segments.slice(0, MAX_SEGMENTS) : [];
    const pieces = segments.map((segment) => (isRecord(segment) ? pieceOf(segment.lineString) : undefined)).filter((piece) => piece !== undefined);
    streets.push({ ...name, isClosed: String(clean(entry.closure, 20)).toLowerCase() === 'closed', direction: clean(entry.directions, 40) ?? '', pieces });
  }
  return streets;
}

/** @param {unknown} lineString  "[[-0.103176,51.590497],[-0.103316,51.590376]]" @returns {Pair[] | undefined} */
function pieceOf(lineString) {
  if (typeof lineString !== 'string' || lineString.length > MAX_LINE_TEXT) return undefined;
  const parsed = parseJson(lineString);
  if (!Array.isArray(parsed) || parsed.length < 2) return undefined;
  const points = parsed.map(pairOf);
  return points.every((point) => point !== undefined) ? /** @type {Pair[]} */ (points) : undefined;
}

/** @param {unknown} value @returns {Pair | undefined}  lon lat inside England, rounded */
function pairOf(value) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  /** @type {Pair} */
  const pair = [round(value[0]), round(value[1])];
  return inEngland(pair) ? pair : undefined;
}

/**
 * The main item and one item per closed side street.
 * @param {Disruption} read @param {{ nowMs: number, geo: Geography }} ctx
 * @returns {Item[]}
 */
function itemsOf(read, ctx) {
  /** @type {Map<string, Street[]>} */
  const others = new Map();
  for (const street of read.streets) if (street.key !== read.name.key) others.set(street.key, [...(others.get(street.key) ?? []), street]);
  const closedSides = [...others.values()].filter((entries) => entries.some((street) => street.isClosed));
  const openSides = [...others.values()].filter((entries) => !entries.some((street) => street.isClosed)).flat();
  const own = read.streets.filter((street) => street.key === read.name.key);

  const main = toItem(read, ctx, { id: read.id, name: read.name, verdict: mainVerdict(read), pieces: [...own, ...openSides].flatMap((street) => street.pieces) });
  const sides = closedSides.map((entries) => {
    const slug = slugify(entries[0].label).slice(0, MAX_SLUG);
    const verdict = closedVerdict(isBothWays(entries.filter((street) => street.isClosed)));
    return slug === '' ? undefined : toItem(read, ctx, { id: `${read.id}-${slug}`, name: entries[0], verdict, pieces: entries.flatMap((street) => street.pieces) });
  });
  return [main, ...sides].filter((item) => item !== undefined);
}

/**
 * @param {Disruption} read @param {{ nowMs: number, geo: Geography }} ctx
 * @param {{ id: string, name: { label: string, road?: string }, verdict: Verdict, pieces: Pair[][] }} part
 * @returns {Item | undefined}  undefined when there is nowhere to draw it
 */
function toItem(read, ctx, { id, name, verdict, pieces }) {
  const located = geometryOf(pieces, read.point);
  if (!located) return undefined;
  const area = ctx.geo.areaAt(located.mid);
  const cat = read.kind === 'werk' && verdict.closed ? 'afsluiting' : read.kind;
  const street = name.label === '' ? undefined : name.label;
  const desc = clean(read.comments.replace(BRACKETED_ROAD, '$1'), MAX_DESCRIPTION);
  const { start, end, periods } = read.time;

  const props = {
    id,
    cat,
    ...(verdict.sub ? { sub: verdict.sub } : {}),
    sev: read.isSevere ? SEVERITY_SEVERE : SEVERITY[verdict.imp],
    title: clean([street ?? 'Unnamed road', area?.name].filter(Boolean).join(', '), MAX_TITLE),
    ...(name.road ? { road: name.road, roadType: name.road.startsWith('M') || name.road.endsWith('(M)') ? 'M' : name.road[0] } : {}),
    ...(area ? { gemeente: area.name, prov: area.region } : {}),
    start,
    ...(end ? { end } : {}),
    ...(verdict.closed ? { closed: true } : {}),
    src: SOURCE,
    imp: verdict.imp,
    ...(periods ? { per: true } : {}),
  };
  const detail = {
    id,
    ...(desc ? { desc } : {}),
    ...(read.update ? { gevolg: read.update } : {}),
    ...(street ? { street } : {}),
    ...(periods ? { periods } : {}),
    ...(verdict.both ? { dir: 'both' } : {}),
    src: SOURCE,
    ...(read.works ? { works: read.works } : {}),
    ref: read.id,
    upd: read.upd,
  };
  return { id, role: read.kind === 'incident' ? 'live' : 'planning', state: 'active', cat, geometry: located.geometry, mid: located.mid, ...(area ? { provCode: area.regionCode } : {}), props, detail };
}

/**
 * The pieces of the street as lines; with no pieces, the point of the disruption.
 * @param {Pair[][]} pieces @param {Pair | undefined} point
 * @returns {{ geometry: Item['geometry'], mid: Pair } | undefined}
 */
function geometryOf(pieces, point) {
  const lines = joinLines(pieces);
  if (lines.length === 0) return point ? { geometry: { type: 'Point', coordinates: point }, mid: point } : undefined;
  const longest = lines.reduce((best, line) => (lineLength(line) > lineLength(best) ? line : best), lines[0]);
  const [lon, lat] = halfwayPoint(longest);
  const simplified = lines.map((line) => simplifyLine(line, SIMPLIFY_DEG));
  /** @type {Item['geometry']} */
  const geometry = simplified.length === 1 ? { type: 'LineString', coordinates: simplified[0] } : { type: 'MultiLineString', coordinates: simplified };
  return { geometry, mid: [round(lon), round(lat)] };
}

/** @param {unknown} text @returns {unknown}  undefined when it is not JSON */
function parseJson(text) {
  if (typeof text !== 'string') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON: the caller treats the value as missing.
    return undefined;
  }
}

/** @param {number} value */
function round(value) {
  const factor = 10 ** COORD_DECIMALS;
  return Math.round(value * factor) / factor;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// --- download ----------------------------------------------------------------------------------

/**
 * The whole list in one call. No key is needed for the three calls an hour the pipeline makes.
 * @param {{ fetchImpl?: typeof fetch, url?: string }} [options]
 * @returns {Promise<unknown[]>}
 */
export async function fetchTflDisruptions({ fetchImpl = fetch, url = TFL_URL } = {}) {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`TfL disruptions answered ${response.status}`);
  /** @type {unknown} */
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error('TfL disruptions: the answer is not JSON');
  }
  if (!Array.isArray(body)) throw new Error('TfL disruptions: the answer is not a list');
  return body;
}
