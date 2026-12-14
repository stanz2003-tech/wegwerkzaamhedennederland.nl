/**
 * National Highways scheduled closures → items.
 *
 * The feed (ArcGIS, no key) lists what is planned on motorways and trunk A roads for about two
 * weeks ahead: one feature per stretch of road per night. What is closed is only said in one
 * free text per works event, for example
 *
 *   "M6 northbound Jct 13.\r\nEntry slip road closure for maintenance works.\r\nDiversion via …"
 *
 * This module reads that text with fixed rules and never guesses. A text it does not recognise
 * gives an item without a verdict ("impact unclear") that still shows the words of National
 * Highways. Where the text leaves room for doubt the heavier reading wins: saying a road is
 * closed when one lane is, costs a driver a look at the text; the other way round costs a trip.
 */

import { inEngland } from './bng.js';
import { halfwayPoint, lineLength, simplifyLine } from './lines.js';
import { clean } from './text.js';
import { publishedPeriods, startOfLocalDay, toMinuteIso, windowState } from './time.js';

/** @typedef {import('./item.js').Item} Item */
/** @typedef {import('./street-manager.js').Geography} Geography */
/** @typedef {[number, number]} Pair */

export const NH_URL = 'https://services-eu1.arcgis.com/mZXeBXkkZpekxjXT/arcgis/rest/services/PublicScheduledRoadClosures/FeatureServer/0/query';
const FIELDS = 'description,road_number,natureofworks,formattedeventnumber,scheduledplannedstartdate,scheduledplannedenddate';
const SOURCE = 'National Highways';

const EVENT_NUMBER = /^[0-9A-Za-z][0-9A-Za-z_-]{2,29}$/;
const ROAD_NUMBER = /^([AM])(\d{1,4})(M|\(M\))?$/i;
const MAX_DESCRIPTION = 600;
const MAX_TITLE = 120;
const MAX_DETOUR = 300;
/** About three metres: the lines are drawn on a road map, not surveyed. */
const SIMPLIFY_DEG = 0.00003;
const COORD_DECIMALS = 5;

const SEVERITY = { dicht: 4, rijbaan: 3, hinder: 2, onbekend: 1 };

// --- reading the description -------------------------------------------------------------------

const ENTRY_EXIT = String.raw`(?:entry|exit)(?:\s*(?:and|&|\/)\s*(?:entry|exit))?`;
/** Also the doubled words of the feed: "slip road road", "Entry Slip Road Slip Road". */
const SLIP = String.raw`(?:${ENTRY_EXIT}\s+)?slips?(?:\s+roads?){0,2}(?:\s+slips?(?:\s+roads?)?)?`;
const LINK = String.raw`links?(?:\s+roads?)?`;
/** "Entry slip road carriageway closure": the carriageway of the slip road, not of the main road. */
const OWN_CARRIAGEWAY = String.raw`(?:(?:\s*[-–]\s*|\s+)carriageways?)?`;
/** "Lane 3", "lanes 1 and 2". */
const LANE = String.raw`lanes?(?:\s+\d(?:\s*(?:,|and|&|\+)\s*\d)*)?`;
const THING = String.raw`(?:${SLIP}${OWN_CARRIAGEWAY}|${LINK}${OWN_CARRIAGEWAY}|carriageways?|${LANE}|hard\s*shoulders?|lay[-\s]?bys?|gaps?|contra[-\s]?flows?|tunnels?|bridges?)`;
const CLOSE = String.raw`(?:closures?|closed)`;
/** Between two things, with the direction of the next one: "exit slip and southbound entry slip closed". */
const JOIN = String.raw`\s*(?:,\s*and\b|,|\band\b|&|\/)\s*(?:(?:north|south|east|west)\s*-?\s*bound\s+)?`;
/**
 * "Carriageway closure", "Lane, slip road and link road closure", "Entry slip road closure, lane
 * closure and hard shoulder closure": the things that are closed, ending in the word that says so.
 */
const CHAIN_SOURCE = String.raw`\b(?:${THING}(?:\s+${CLOSE})?${JOIN})*${THING}\s+${CLOSE}\b`;
/**
 * The word "carriageway" on its own: not the carriageway of a slip road and not "carriageway lane
 * closures". The safety net under the lists above: a list with a word this module does not know
 * ("Carriageway, crossover and lane closure") still counts as a closed carriageway.
 */
const FREE_CARRIAGEWAY = /(?<!\b(?:slips?|links?)(?:\s+roads?)?(?:\s*[-–]\s*|\s+))\bcarriageways?\b(?!\s+lanes?\b)/i;
const FIRST_CHAIN = new RegExp(CHAIN_SOURCE, 'i');
/** Only for matchAll: a global expression keeps its place between calls of exec. */
const ALL_CHAINS = new RegExp(CHAIN_SOURCE, 'gi');
const SIDE_ROAD_CARRIAGEWAY = /\b((?:slips?|links?)(?:\s+roads?)?)(?:\s*[-–]\s*|\s+)carriageways?\b/g;
/** A location that ends in "entry slip road": says which slip road "slip road closure" is about. */
const SLIP_AT_END = new RegExp(String.raw`\b(${ENTRY_EXIT})\s+slips?(?:\s+roads?)?[\s\-–,:.]*$`, 'i');
/**
 * "A1M northbound closed between junction 44 and junction 46", "Deptford closed between exit and
 * entry slip road": the road itself is closed, with no noun to say so.
 */
const CLOSED_WORD = /\s+(?:(?:is|will\s+be)\s+)?closed\b/gi;
const DIRECTION_AT_END = /(?:(?:north|south|east|west)\s*-?\s*bound|(?:anti[-\s]*)?clockwise|both\s+directions)$/i;
const STRETCH_AT_START = /^\s+(?:between|from)\b/i;
/** "Road closure", "full closure". Only looked for when no thing is named: "road" ends too many street names. */
const ROAD_CLOSED = /\b(?:(?:full|total)\s+(?:road\s+)?closures?|road\s+(?:closures?|closed))\b/i;
const CONTRAFLOW = /\bcontra[-\s]?flow\b/i;
/** "Hindhead Tunnel closure", "Junction Road closed": the first of the closure words ends a name. */
const NAME_END = /^(?:Tunnel|Bridge|Road)\b/;
const NAME_BEFORE = /[A-Z][\w'’]*[ \t]+$/;
/** After these words comes the kind of works ("for carriageway repairs"), not what is closed. */
const WORKS_FOLLOW = /\b(?:for|due\s+to|on\s+behalf\s+of)\b/i;
/** A location that runs from one place to another. */
const RANGE = /\b(?:to|between)\b/i;
const SEPARATOR_BEFORE = /[-–:,.;\r\n]\s*$/;

const DIVERSION_TAIL = String.raw`(?:\s+routes?)?(?!\s*(?:for|due|on\s+behalf)\b)\s*(?:is\s+)?(?:via\b|on\b|:|-|–)?\s*(?:-\s*)?([^\r\n]+)`;
/** A sentence or line that starts with "Diversion", or with one or two words before it. */
const DIVERSION_SENTENCE = new RegExp(String.raw`(?:^|[.\r\n]|\s{2})\s*((?:[A-Za-z]+\s+){0,2}?)diversions?${DIVERSION_TAIL}`, 'i');
/** On one line, only the capital shows where the sentence starts. */
const DIVERSION_CAPITAL = new RegExp(String.raw`\s()Diversions?${DIVERSION_TAIL}`);
const ROAD_TOKEN = /\b([AM])(\d{1,4})(\(M\)|M\b)?/gi;
/** A location about a junction itself: "M25 Jct 3 Roundabout and Approaches", "Chester Road interchange". */
const JUNCTION_ITSELF = /\b(?:roundabout|interchange|gyratory)\b/i;
/** …unless it is a stretch that ends there: "from Burford Road to Air Balloon Roundabout". */
const STRETCH_WORD = /\b(?:from|between|to)\b/i;
/** What can be left at the end of the location when the closure words are cut off. */
const TITLE_TAIL = /(?:[\s\-–,.:;]+|\b(?:and|with|plus|including|leading\s+to|the|between|from)|\b24\/7|\bnarrow\s+lanes?)$/i;

const BOTH_WAYS = /\b(?:both\s+(?:directions|ways|carriageways)|bi-?directional|two-?way)\b/i;
const BOUND = /\b(north|south|east|west)\s*-?\s*bound\b/gi;
/** The first half of "North and Southbound". */
const BOUND_PAIRED = /\b(north|south|east|west)\s*(?:and|&|\/|or)\s*(?=(?:north|south|east|west)\s*-?\s*bound\b)/gi;
const BOUND_SHORT = /\b([NSEW])\/?B\b/g;
const ANTICLOCKWISE = /\banti[-\s]*clockwise\b/i;
const CLOCKWISE = /(?<!anti[-\s]*)\bclockwise\b/i;
const OPPOSITES = [
  ['n', 's'],
  ['e', 'w'],
  ['cw', 'acw'],
];

/**
 * @typedef {object} ClosureVerdict
 * @property {'dicht' | 'rijbaan' | 'hinder' | 'onbekend'} imp
 * @property {string=} sub        what is closed, in the words of the data contract
 * @property {'afsluiting' | 'werk'} cat
 * @property {number} sev
 * @property {boolean} closed     the carriageway itself is closed (in one or both directions)
 * @property {boolean} both       closed in both directions
 * @property {string=} title      the location as National Highways wrote it
 * @property {string=} detour     the diversion as National Highways wrote it
 */

/** @typedef {'carriageway' | 'entrySlipRoadClosed' | 'exitSlipRoadClosed' | 'slipRoadsClosed' | 'connectingCarriagewayClosed' | 'laneClosures' | 'contraflow'} Kind */

/**
 * What a description says is closed. `road` narrows the direction to that road when the text
 * covers two ("M62 eastbound Jct 26 to Jct 27, M621 clockwise and anticlockwise …").
 * @param {unknown} description
 * @param {string} [road]  "M62", "A1(M)"
 * @returns {ClosureVerdict}
 */
export function closureVerdict(description, road) {
  const text = typeof description === 'string' ? description.slice(0, MAX_DESCRIPTION * 2) : '';
  const diversion = diversionOf(text);
  const { kind, location } = readMeasure(text, diversion?.index);
  if (kind) return verdictOf(kind, location, road, diversion?.text);
  const title = titleOf(location);
  return { imp: 'onbekend', cat: 'werk', sev: SEVERITY.onbekend, closed: false, both: false, ...(title ? { title } : {}), ...(diversion ? { detour: diversion.text } : {}) };
}

/**
 * Where it is and what is done there. No kind: the text names nothing this module knows.
 * @param {string} text @param {number} [diversionIndex]  where the sentence about the diversion starts
 * @returns {{ location: string, kind?: Kind }}
 */
function readMeasure(text, diversionIndex) {
  const head = headOf(text, diversionIndex);
  const chain = FIRST_CHAIN.exec(head);
  const free = FREE_CARRIAGEWAY.exec(head);
  const outright = closedOutright(head, chain);
  if (outright && (!chain || outright.index < chain.index)) {
    // The location is the sentence without the word "closed", up to the next thing that is closed.
    const stop = [chain?.index, free?.index].reduce((/** @type {number} */ best, i) => (i !== undefined && i >= outright.end && i < best ? i : best), head.length);
    return { kind: 'carriageway', location: `${head.slice(0, outright.index)}${head.slice(outright.end, stop)}` };
  }
  if (chain || free) return readThings(head, chain, free);
  const plain = ROAD_CLOSED.exec(head);
  if (plain) return { kind: 'carriageway', location: locationBefore(head, plain) };
  const firstSentence = text.split(/\r?\n|\.\s/)[0];
  return CONTRAFLOW.test(head) ? { kind: 'contraflow', location: firstSentence } : { location: firstSentence };
}

/**
 * @param {string} head @param {RegExpExecArray | null} chain @param {RegExpExecArray | null} free
 * @returns {{ location: string, kind: Kind }}
 */
function readThings(head, chain, free) {
  const start = Math.min(chain?.index ?? head.length, free?.index ?? head.length);
  const location = chain && chain.index === start ? locationBefore(head, chain) : head.slice(0, start);
  if (free) return { kind: 'carriageway', location };
  const things = closedThings(head);
  const named = kindOf(things);
  // "Jct 4 entry slip road. Slip road closure": the location says which slip road.
  const kind = named === 'slipRoadsClosed' ? kindOf(`${SLIP_AT_END.exec(location)?.[1].toLowerCase() ?? ''} ${things}`) : named;
  return { kind, location };
}

/**
 * The part of the text that says where and what: up to the kind of works ("for …") or the
 * diversion, whichever comes first.
 * @param {string} text @param {number} [diversionIndex]
 */
function headOf(text, diversionIndex) {
  const limit = diversionIndex ?? text.length;
  const works = WORKS_FOLLOW.exec(text);
  const head = text.slice(0, Math.min(works?.index ?? text.length, limit));
  if (!works || /\bclos(?:ures?|ed)\b|\bcarriageways?\b|\bcontra[-\s]?flow\b/i.test(head)) return head;
  // "Jct 15 (for Stoke) carriageway closure for …": the first "for" was part of the location.
  const chain = FIRST_CHAIN.exec(text.slice(0, limit));
  if (!chain) return head;
  const chainEnd = chain.index + chain[0].length;
  const next = WORKS_FOLLOW.exec(text.slice(chainEnd, limit));
  return text.slice(0, next ? chainEnd + next.index : limit);
}

/**
 * The word "closed" that says the road itself is closed: after a direction ("northbound closed")
 * or in front of a stretch ("closed between …"), and not the end of the first list of things.
 * @param {string} head @param {RegExpExecArray | null} chain
 * @returns {{ index: number, end: number } | undefined}
 */
function closedOutright(head, chain) {
  for (const match of head.matchAll(CLOSED_WORD)) {
    const index = match.index ?? 0;
    const end = index + match[0].length;
    if (chain && end > chain.index && end <= chain.index + chain[0].length) continue;
    if (DIRECTION_AT_END.test(head.slice(0, index)) || STRETCH_AT_START.test(head.slice(end))) return { index, end };
  }
  return undefined;
}

/**
 * The part of a description that says where, for telling the roads of one event apart.
 * @param {string} text
 */
function locationOf(text) {
  return readMeasure(text, diversionOf(text)?.index).location;
}

/**
 * @param {Kind} kind @param {string} location @param {string | undefined} road @param {string | undefined} detour
 * @returns {ClosureVerdict}
 */
function verdictOf(kind, location, road, detour) {
  const title = titleOf(location);
  const shared = { ...(title ? { title } : {}), ...(detour ? { detour } : {}) };
  if (kind !== 'carriageway') return { imp: 'hinder', sub: kind, cat: 'werk', sev: SEVERITY.hinder, closed: false, both: false, ...shared };
  // No direction named: the heavier reading.
  const both = directionOf(location, road) !== 'one';
  return both
    ? { imp: 'dicht', sub: 'roadClosed', cat: 'afsluiting', sev: SEVERITY.dicht, closed: true, both: true, ...shared }
    : { imp: 'rijbaan', sub: 'carriagewayClosures', cat: 'afsluiting', sev: SEVERITY.rijbaan, closed: true, both: false, ...shared };
}

/**
 * The text in front of the closure words, with their first word when that is the end of a name.
 * @param {string} text @param {RegExpExecArray} closure
 */
function locationBefore(text, closure) {
  const before = text.slice(0, closure.index);
  const noun = NAME_END.exec(closure[0]);
  return noun && NAME_BEFORE.test(before) ? text.slice(0, closure.index + noun[0].length) : before;
}

/**
 * The things named as closed, lower case. "Slip road carriageway" counts as the slip road, except
 * where the words run on from a location with a "to" in it ("Jct 4 to Jct 5 exit slip
 * carriageway closure"): that can also be the road up to the slip road, and stays a carriageway.
 * @param {string} head
 */
function closedThings(head) {
  /** @type {string[]} */
  const things = [];
  for (const match of head.matchAll(ALL_CHAINS)) {
    const before = head.slice(0, match.index);
    const isAmbiguous = !SEPARATOR_BEFORE.test(before) && RANGE.test(before);
    const chain = match[0].toLowerCase();
    things.push(isAmbiguous ? chain : chain.replace(SIDE_ROAD_CARRIAGEWAY, '$1'));
  }
  return things.join(' ; ');
}

/** @param {string} things  the closure chains, lower case @returns {Kind} */
function kindOf(things) {
  if (/\b(?:carriageways?|tunnels?|bridges?)\b/.test(things)) return 'carriageway';
  if (/\bslips?\b/.test(things)) {
    const entry = /\bentry\b/.test(things);
    const exit = /\bexit\b/.test(things);
    if (entry && !exit) return 'entrySlipRoadClosed';
    return exit && !entry ? 'exitSlipRoadClosed' : 'slipRoadsClosed';
  }
  return /\blinks?\b/.test(things) ? 'connectingCarriagewayClosed' : 'laneClosures';
}

/**
 * @param {string} location @param {string} [road]
 * @returns {'both' | 'one' | 'none'}
 */
function directionOf(location, road) {
  const own = road ? directionIn(partFor(location, road)) : 'none';
  return own === 'none' ? directionIn(location) : own;
}

/** @param {string} text @returns {'both' | 'one' | 'none'} */
function directionIn(text) {
  if (BOTH_WAYS.test(text)) return 'both';
  /** @type {Set<string>} */
  const seen = new Set();
  for (const m of text.matchAll(BOUND)) seen.add(m[1][0].toLowerCase());
  for (const m of text.matchAll(BOUND_PAIRED)) seen.add(m[1][0].toLowerCase());
  for (const m of text.matchAll(BOUND_SHORT)) seen.add(m[1].toLowerCase());
  if (ANTICLOCKWISE.test(text)) seen.add('acw');
  if (CLOCKWISE.test(text)) seen.add('cw');
  if (OPPOSITES.some(([a, b]) => seen.has(a) && seen.has(b))) return 'both';
  return seen.size > 0 ? 'one' : 'none';
}

/**
 * The stretches of the location text that are about one road: from its number to the number of
 * the next other road.
 * @param {string} location @param {string} road
 */
function partFor(location, road) {
  const wanted = roadKey(road);
  const tokens = [...location.matchAll(ROAD_TOKEN)].map((m) => ({ index: m.index ?? 0, key: roadKey(m[0]) }));
  /** @type {string[]} */
  const parts = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].key !== wanted) continue;
    const next = tokens.slice(i + 1).find((t) => t.key !== wanted);
    parts.push(location.slice(tokens[i].index, next ? next.index : location.length));
  }
  return parts.join(' ');
}

/** "A1(M)" and "a1m" → "A1M". @param {string} road */
function roadKey(road) {
  return road.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** @param {string} location */
function titleOf(location) {
  let title = clean(location, 2 * MAX_TITLE) ?? '';
  // Cut between two words, not in the middle of one.
  if (title.length > MAX_TITLE) title = title.slice(0, MAX_TITLE + 1).replace(/\s+\S*$/, '');
  let previous;
  do {
    previous = title;
    title = title.replace(TITLE_TAIL, '');
  } while (title !== previous);
  return title === '' ? undefined : title;
}

/**
 * @param {string} text
 * @returns {{ text: string, index: number } | undefined}  the diversion and where its sentence starts
 */
function diversionOf(text) {
  const sentence = DIVERSION_SENTENCE.exec(text);
  const capital = DIVERSION_CAPITAL.exec(text);
  const match = sentence && capital ? (sentence.index <= capital.index ? sentence : capital) : sentence ?? capital;
  if (!match) return undefined;
  // "Light vehicle diversion via …": the words in front say who it is for, so the sentence is kept whole.
  const raw = match[1] ? match[0].replace(/^[.\s]+/, '') : match[2];
  const detour = clean(raw, MAX_DETOUR)?.replace(/[\s.]+$/, '');
  return detour ? { text: detour, index: match.index } : undefined;
}

// --- features → items --------------------------------------------------------------------------

/**
 * @typedef {object} Group  one works event on one road
 * @property {string} event
 * @property {string=} road
 * @property {string=} description
 * @property {string=} works
 * @property {Map<string, [number, number]>} periods
 * @property {Map<string, Pair[]>} parts
 */

/**
 * @param {unknown[]} features  GeoJSON features as the service returns them (untrusted)
 * @param {{ nowMs: number, geo: Geography, fetchedMs?: number }} ctx
 * @returns {{ items: Item[], stats: { features: number, bad: number, items: number, ended: number, future: number, unknown: number } }}
 */
export function nhItems(features, ctx) {
  const stats = { features: features.length, bad: 0, items: 0, ended: 0, future: 0, unknown: 0 };
  /** @type {Map<string, Group>} */
  const groups = new Map();
  for (const feature of features) {
    const read = readFeature(feature);
    if (!read) {
      stats.bad++;
      continue;
    }
    addToGroup(groups, read);
  }

  /** @type {Map<string, Group[]>} */
  const byEvent = new Map();
  for (const group of groups.values()) byEvent.set(group.event, [...(byEvent.get(group.event) ?? []), group]);

  /** @type {Item[]} */
  const items = [];
  for (const group of [...byEvent.values()].flatMap((groups) => onRoadOfText(withoutSideRoads(groups)))) {
    const built = groupToItem(group, ctx);
    if ('skip' in built) {
      stats[built.skip]++;
      continue;
    }
    if (built.item.props.imp === 'onbekend') stats.unknown++;
    items.push(built.item);
  }
  items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  stats.items = items.length;
  return { items, stats };
}

/**
 * @param {unknown} feature
 * @returns {{ event: string, road?: string, description?: string, works?: string, start: number, end: number, parts: Pair[][] } | null}
 */
function readFeature(feature) {
  const f = /** @type {{ properties?: Record<string, unknown>, geometry?: { type?: unknown, coordinates?: unknown } } | null} */ (feature);
  const p = f?.properties;
  if (!p || typeof p !== 'object') return null;
  const event = p.formattedeventnumber;
  const start = p.scheduledplannedstartdate;
  const end = p.scheduledplannedenddate;
  if (typeof event !== 'string' || !EVENT_NUMBER.test(event)) return null;
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const parts = partsOf(f?.geometry);
  if (parts.length === 0) return null;
  const road = roadOf(p.road_number);
  const description = typeof p.description === 'string' && p.description.trim() !== '' ? p.description : undefined;
  const works = clean(p.natureofworks, 80);
  return { event, ...(road ? { road } : {}), ...(description ? { description } : {}), ...(works ? { works } : {}), start, end, parts };
}

/** "A1M" → "A1(M)"; anything that is not a motorway or A road number → undefined. @param {unknown} value */
function roadOf(value) {
  const match = typeof value === 'string' ? ROAD_NUMBER.exec(value.trim()) : null;
  if (!match) return undefined;
  return `${match[1].toUpperCase()}${match[2]}${match[3] ? '(M)' : ''}`;
}

/**
 * The lines of a geometry that lie in England, rounded.
 * @param {{ type?: unknown, coordinates?: unknown } | undefined} geometry
 * @returns {Pair[][]}
 */
function partsOf(geometry) {
  const coordinates = geometry?.coordinates;
  if (!Array.isArray(coordinates)) return [];
  const lines = geometry?.type === 'LineString' ? [coordinates] : geometry?.type === 'MultiLineString' ? coordinates : [];
  /** @type {Pair[][]} */
  const parts = [];
  for (const line of lines) {
    if (!Array.isArray(line) || line.length < 2) continue;
    const isUsable = line.every((c) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' && inEngland([c[0], c[1]]));
    if (isUsable) parts.push(line.map((c) => [round(c[0]), round(c[1])]));
  }
  return parts;
}

/** @param {number} value */
function round(value) {
  const factor = 10 ** COORD_DECIMALS;
  return Math.round(value * factor) / factor;
}

/**
 * @param {Map<string, Group>} groups
 * @param {NonNullable<ReturnType<typeof readFeature>>} read
 */
function addToGroup(groups, read) {
  const key = `${read.event}|${read.road ?? ''}`;
  let group = groups.get(key);
  if (!group) {
    group = { event: read.event, ...(read.road ? { road: read.road } : {}), periods: new Map(), parts: new Map() };
    groups.set(key, group);
  }
  group.description ??= read.description;
  group.works ??= read.works;
  group.periods.set(`${read.start}-${read.end}`, [read.start, read.end]);
  // The same link comes back for every night it is closed: keep it once.
  for (const part of read.parts) group.parts.set(JSON.stringify(part), part);
}

/**
 * One works event can lie on two roads. A second road keeps its own item when the text says in
 * which direction it is closed ("… and M180 eastbound and westbound Jct 5 to Jct 1"). Where the
 * text names it only as the end of the closure ("M5 both directions Jct 1 to M6 Jct 8") or not at
 * all, its lines are the links onto the closed road: they join the item of the main road, so the
 * second road is not reported as closed.
 * @param {Group[]} groups  the groups of one event, one per road
 * @returns {Group[]}
 */
function withoutSideRoads(groups) {
  if (groups.length < 2) return groups;
  const location = locationOf(groups.find((g) => g.description)?.description ?? '');
  const main = mainGroup(groups, location);
  const merged = { ...main, periods: new Map(main.periods), parts: new Map(main.parts) };
  const kept = [merged];
  for (const group of groups) {
    if (group === main) continue;
    if (group.road && directionIn(partFor(location, group.road)) !== 'none') {
      kept.push(group);
      continue;
    }
    for (const [key, period] of group.periods) merged.periods.set(key, period);
    for (const [key, part] of group.parts) merged.parts.set(key, part);
  }
  return kept;
}

/**
 * The lines of a closure are coded on the road link they lie on, which at a junction can be the
 * crossing road or a link: "M1 northbound Jct 32 Carriageway closure" comes on M18 lines. The
 * item belongs to the road the text starts with, so the M18 page does not say the M18 is closed.
 * Not when the junction itself is closed ("M25 Jct 3 Roundabout and Approaches" on A20 lines: the
 * M25 is open), not when the text gives the coded road a direction of its own, and not when the
 * text names the same road less precisely ("A1" for the A1(M)).
 * Measured on 9 December 2026: 16 of 559 items had a road their text did not name.
 * @param {Group[]} groups  the groups of one event after withoutSideRoads; the first is the main one
 * @returns {Group[]}
 */
function onRoadOfText(groups) {
  const [main, ...rest] = groups;
  if (!main?.road || !main.description) return groups;
  const location = locationOf(main.description);
  const first = location.matchAll(ROAD_TOKEN).next().value;
  const named = first ? roadOf(first[0]) : undefined;
  if (!named) return groups;
  const base = (/** @type {string} */ road) => roadKey(road).replace(/M$/, '');
  if (groups.some((group) => group.road !== undefined && base(group.road) === base(named))) return groups;
  // "A1M southbound Jct 49 to A168 eastbound and westbound": the A168 is closed in its own right.
  if (directionIn(partFor(location, main.road)) !== 'none') return groups;
  if (JUNCTION_ITSELF.test(location) && !STRETCH_WORD.test(location)) return groups;
  return [{ ...main, road: named }, ...rest];
}

/**
 * The road the text starts with; when it names none of the roads, the one with most road closed.
 * @param {Group[]} groups @param {string} location
 */
function mainGroup(groups, location) {
  for (const match of location.matchAll(ROAD_TOKEN)) {
    const named = groups.find((g) => g.road !== undefined && roadKey(g.road) === roadKey(match[0]));
    if (named) return named;
  }
  const length = (/** @type {Group} */ g) => [...g.parts.values()].reduce((sum, part) => sum + lineLength(part), 0);
  return [...groups].sort((a, b) => length(b) - length(a) || ((a.road ?? '') < (b.road ?? '') ? -1 : 1))[0];
}

/**
 * @param {Group} group
 * @param {{ nowMs: number, geo: Geography, fetchedMs?: number }} ctx
 * @returns {{ item: Item } | { skip: 'ended' | 'future' }}
 */
function groupToItem(group, ctx) {
  const periods = publishedPeriods([...group.periods.values()], ctx.nowMs);
  if (periods.length === 0) return { skip: 'ended' };
  const start = periods[0][0];
  const end = periods[periods.length - 1][1];
  const state = windowState({ start, end, periods }, ctx.nowMs);
  if (state !== 'active' && state !== 'upcoming') return { skip: state === 'future' ? 'future' : 'ended' };

  const verdict = closureVerdict(group.description, group.road);
  const { geometry, mid } = geometryOf(group.parts);
  const area = ctx.geo.areaAt(mid);
  const id = group.road ? `NH-${group.event}-${roadKey(group.road)}` : `NH-${group.event}`;
  const desc = clean(group.description, MAX_DESCRIPTION);

  const props = {
    id,
    cat: verdict.cat,
    ...(verdict.sub ? { sub: verdict.sub } : {}),
    sev: verdict.sev,
    title: verdict.title ?? group.road ?? 'Unnamed road',
    ...(group.road ? { road: group.road, roadType: group.road.startsWith('M') || group.road.endsWith('(M)') ? 'M' : 'A' } : {}),
    ...(area ? { gemeente: area.name, prov: area.region } : {}),
    start,
    end,
    ...(verdict.closed ? { closed: true } : {}),
    src: SOURCE,
    imp: verdict.imp,
    ...(periods.length > 1 ? { per: true } : {}),
  };
  const detail = {
    id,
    ...(desc ? { desc } : {}),
    ...(verdict.detour ? { detour: verdict.detour } : {}),
    ...(periods.length > 1 ? { periods } : {}),
    ...(verdict.both ? { dir: 'both' } : {}),
    src: SOURCE,
    ...(group.works ? { works: group.works } : {}),
    ref: group.event,
    // The feed has no "last changed". The day of the download is honest and keeps the detail
    // files the same from run to run.
    upd: toMinuteIso(startOfLocalDay(ctx.fetchedMs ?? ctx.nowMs)),
  };
  return { item: { id, role: 'planning', state, cat: verdict.cat, geometry, mid, ...(area ? { provCode: area.regionCode } : {}), props, detail } };
}

/**
 * @param {Map<string, Pair[]>} parts  distinct lines by their text
 * @returns {{ geometry: Item['geometry'], mid: Pair }}
 */
function geometryOf(parts) {
  // Sorted by their text, so the order of the features in the download does not matter.
  const lines = [...parts.keys()].sort().map((key) => /** @type {Pair[]} */ (parts.get(key)));
  const longest = lines.reduce((best, line) => (lineLength(line) > lineLength(best) ? line : best), lines[0]);
  const [lon, lat] = halfwayPoint(longest);
  const simplified = lines.map((line) => simplifyLine(line, SIMPLIFY_DEG));
  /** @type {Item['geometry']} */
  const geometry = simplified.length === 1 ? { type: 'LineString', coordinates: simplified[0] } : { type: 'MultiLineString', coordinates: simplified };
  return { geometry, mid: [round(lon), round(lat)] };
}

// --- download ----------------------------------------------------------------------------------

/**
 * All features of the service, page by page.
 * @param {{ fetchImpl?: typeof fetch, pageSize?: number, maxPages?: number, url?: string }} [options]
 * @returns {Promise<unknown[]>}
 */
export async function fetchNhFeatures({ fetchImpl = fetch, pageSize = 1000, maxPages = 20, url = NH_URL } = {}) {
  /** @type {unknown[]} */
  const features = [];
  for (let page = 0; page < maxPages; page++) {
    const query = new URLSearchParams({
      where: '1=1',
      outFields: FIELDS,
      outSR: '4326',
      geometryPrecision: String(COORD_DECIMALS),
      orderByFields: 'objectid',
      resultOffset: String(features.length),
      resultRecordCount: String(pageSize),
      f: 'geojson',
    });
    const response = await fetchImpl(`${url}?${query}`);
    if (!response.ok) throw new Error(`National Highways feed answered ${response.status}`);
    const body = /** @type {{ error?: { message?: unknown }, features?: unknown, properties?: { exceededTransferLimit?: unknown } } | null} */ (await response.json());
    // ArcGIS reports its own errors with status 200.
    if (body?.error) throw new Error(`National Highways feed error: ${clean(body.error.message, 200) ?? 'no message'}`);
    if (!Array.isArray(body?.features)) throw new Error('National Highways feed: no features in the answer');
    features.push(...body.features);
    if (body.properties?.exceededTransferLimit !== true || body.features.length === 0) return features;
  }
  // A list cut short would take closures off the site without anyone noticing.
  throw new Error(`National Highways feed: more than ${maxPages} pages`);
}
