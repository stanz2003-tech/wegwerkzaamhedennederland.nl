/**
 * A main carriageway that Rijkswaterstaat files as closed for weeks, while the traffic is led past it.
 *
 * When the lanes are shifted to the hard shoulder or to the other carriageway, the works records often
 * carry a `roadClosed` or `carriagewayClosures` for the carriageway that is being worked on. Read as a
 * closed road, that painted the A7 over the Afsluitdijk shut for ten weeks (one lane per direction was
 * open), and the A15 at the Suurhoffbrug from the very day all traffic moved to the hard shoulder.
 *
 * What tells the two apart is the detour. Rijkswaterstaat cannot shut a motorway for weeks without
 * sending the traffic somewhere: the Papendrechtsebrug (N3), really shut for nine months, carries eight
 * detour records. Of the 21 measures with a main carriageway closure of ten days or more in the feeds of
 * September and December 2026, 15 had no detour at all: A1 Muiden, A7, A15, A32 and A67. The announcements
 * for the A7 and the A15 say the traffic kept running, and on 25 December 2026 NDW's own counters showed it
 * running on both main carriageways of the A1; no report of a closed motorway was found for the others.
 *
 * So the closure record of a measure is left out when all of this holds:
 *   - it is a measure of Rijkswaterstaat (other road authorities do forget the detour);
 *   - every closure of the main carriageway in it runs on for ten days or more without a break, for all
 *     traffic. The length proves nothing by itself: in 2026 the A1, A30, A44 and A58 really were shut for
 *     ten days to three months, with a detour. It keeps the rule away from the short closures, where a
 *     forgotten detour does happen: seven single nights out of 243 closures of six hours to four days;
 *   - the same measure regulates passing traffic all that time: shifted lanes, a lane left open, a speed limit;
 *   - it was planned (filed before it began) and has been in force for two days: an emergency closure has
 *     no detour in the feed either, at first;
 *   - no detour record and none of the usual words for a shut road or another way round, in the measure, in its other
 *     publication or in a situation it is linked to; a linked situation that is not in the feed may have
 *     said so. The project's OTHER measures do not count: a night closure under the same project has a
 *     detour of its own;
 *   - the traffic centre has not kept a closure of its own up at that spot for a day.
 * Or, whatever the detour records (they may be for the closed ramps), when the measure has a record for the
 * lanes the traffic uses, as long as the closure lasts, and the project says it in so many words: "Het verkeer
 * wordt over de andere rijbaan geleid" (A6 Emmeloord–Lemmer), without those usual words next to it.
 *
 * Apart from a hand correction this is the one place where a verdict gets lighter than its records. It
 * rests on what is missing in weeks of data, and the site says so next to the melding (`langs-werk`) and
 * next to the project it belongs to (`langs-werk-project`, rollup.js).
 * What it cannot see is a short full closure that nobody files: the A6 towards Joure was announced as shut
 * from Friday 25 September 2026 until Sunday, the feed only had the two nights. The note says that too.
 */

import { CLOSURE_TYPES } from './classify.js';
import { baseId } from './dedup.js';
import { metersApart } from './geometry.js';
import { sidePartsOf } from './impact.js';
import { sentencesOf } from './sentences.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const MIN_LENGTH_MS = 10 * DAY_MS;
export const MIN_IN_FORCE_MS = 2 * DAY_MS;
/** Records of one measure share their window to the minute. */
const SLACK_MS = 60 * 1000;

/** A measure ("SM"), not the project ("SP") it belongs to. */
const RWS_MEASURE_RE = /^RWS\d*_SM/;
/** The records that say where the passing traffic drives. */
const PASSING_LANE_TYPES = new Set(['lanesDeviated', 'useOfSpecifiedLanesOrCarriagewaysAllowed']);
/**
 * The usual words for a shut road or another way round, with the slips of the pen in them. Wide on purpose, where
 * impact.js is strict because it closes roads on words: here a hit too many only keeps a closure. Not the
 * Afsluitdijk, "dicht bij", "aangesloten", nor "Volg route 1", the text on the signs of a detour record.
 */
const SHUT_OR_AWAY_RE = new RegExp(
  [
    String.raw`\bdicht(?!\s?bij|er|st)|(?<!aan)gesloten|afs[lt]{1,3}ui?t(?!dijk|bo)|strem|versper|blokk(?:e+r|ade)`,
    String.raw`\bafge(?:zet|kruist)\b|\bopgebroken\b|buiten\s+(?:gebruik|bedrijf|dienst)|niet\s+(?:toegankelijk|mogelijk|te\s+gebruiken)`,
    String.raw`\bgeen\s+(?:(?:doorgaand\s+)?verkeer\b|door(?:gang|rit))`,
    String.raw`omrij|\brijd(?:t|en)?\s+om\b|omleid|omgeleid|\boml\b|\bleid(?:t|en)\b[^.]*\bom\b|\bom\s+via\b`,
    String.raw`(?:alternatieve|andere)\s+(?:route|weg)\b|\bvia\s+(?:de\s+)?[ANS]\s?\d|\bvolg(?:t|en)?\s+(?:de\s+)?[AN]\s?\d|\bvolgt\s+(?:de\s+)?route`,
  ].join('|'),
  'i',
);
/** "Het verkeer wordt over de andere rijbaan geleid", "Het verkeer in beide richtingen wordt over deze rijbaan geleid": the whole sentence, so no "tot 1 december". */
const LED_OVER_RE = /^(?:(?:het|al\s+het)\s+)?verkeer\s+(?:in\s+beide\s+richtingen\s+)?wordt\s+over\s+(?:de\s+andere|deze|één|een|1)\s+rijbaan\s+geleid[\s.!]*$/i;
/** Typed in by the people who control the road at that moment. */
const TRAFFIC_CENTRE_RE = /^NLRWS_/;
const TRAFFIC_CENTRE_MAX_M = 300;
/** Shorter ones are accidents: meldingen of their own, which say themselves that the road is shut. */
const TRAFFIC_CENTRE_MIN_MS = DAY_MS;

/** @typedef {import('./parse.js').Situation} Situation */
/** @typedef {import('./parse.js').SituationRecord} SituationRecord */
/** @typedef {import('./item.js').Item} Item */

/** @param {SituationRecord} r */
const liesOnRoadItself = (r) => sidePartsOf(r.locs.map((l) => l.carriageway)) === undefined;

/**
 * The window of a record that is in force without a break; undefined for blocks (nights), or an open end.
 * @param {SituationRecord} r
 * @returns {[number, number] | undefined}
 */
function unbrokenWindow(r) {
  const start = Date.parse(r.start ?? '');
  const end = Date.parse(r.end ?? '');
  if (!(end > start)) return undefined;
  // An open end is undefined in a fresh parse and null in the cached one.
  const isUmbrella = ([a, b]) => Date.parse(a) <= start + SLACK_MS && (b == null || Date.parse(b) >= end - SLACK_MS);
  return (r.periods ?? []).every(isUmbrella) ? [start, end] : undefined;
}

/** @param {SituationRecord} r */
function regulatesPassingTraffic(r) {
  if (!liesOnRoadItself(r)) return false;
  if (r.type === 'SpeedManagement') return (r.speed ?? 0) > 0;
  return PASSING_LANE_TYPES.has(r.lane ?? '') || (r.lane === 'laneClosures' && (r.lanesOperational ?? 0) > 0);
}

/** @param {SituationRecord} r */
const isUnplanned = (r) => Date.parse(r.created ?? '') >= Date.parse(r.start ?? '');

/**
 * The situation without its closure of the road itself, when its own records allow for traffic being led
 * past it (see above); undefined for every other situation. `openLongClosures()` decides whether it counts.
 * @param {Situation} situation
 * @returns {{ situation: Situation, start: number, hasLanes: boolean } | undefined}   hasLanes: records say which lanes the traffic uses, all that time
 */
export function ledPast(situation) {
  if (!RWS_MEASURE_RE.test(situation.id)) return undefined;
  const closures = situation.recs.filter((r) => CLOSURE_TYPES.has(r.lane ?? '') && liesOnRoadItself(r));
  const windows = closures.map((r) => (r.vehicles?.length ? undefined : unbrokenWindow(r)));
  if (windows.length === 0 || !windows.every((w) => w !== undefined && w[1] - w[0] >= MIN_LENGTH_MS)) return undefined;
  if (closures.some(isUnplanned)) return undefined;

  const lastAsLong = (/** @type {SituationRecord[]} */ recs) => {
    const own = recs.map(unbrokenWindow);
    return windows.every(([start, end]) => own.some((w) => w !== undefined && w[0] <= start + SLACK_MS && w[1] >= end - SLACK_MS));
  };
  if (!lastAsLong(situation.recs.filter(regulatesPassingTraffic))) return undefined;
  return {
    situation: { ...situation, recs: situation.recs.filter((r) => !closures.includes(r)) },
    start: Math.max(...windows.map((w) => w[0])),
    hasLanes: lastAsLong(situation.recs.filter((r) => PASSING_LANE_TYPES.has(r.lane ?? '') && liesOnRoadItself(r))),
  };
}

/** @param {Item} item */
function textOf(item) {
  const { comment, desc, causeDesc, detour } = item.raw.merged;
  return [comment, desc, causeDesc, detour].filter(Boolean).join('\n');
}

/** @param {Item} item */
const saysShutOrAway = (item) => SHUT_OR_AWAY_RE.test(textOf(item));
/** @param {Item} item */
const hasDetour = (item) => item.raw.merged.measures.some((r) => r.type === 'ReroutingManagement');

/**
 * The measure, its other publication ("…_D2" in the planning feed, "…_D2_WWA" in the actual one) and
 * every situation either of them is linked to. Not `complete` when one of those is not among the items:
 * absent from the feed, ended, or not begun within our horizon.
 * @param {Item} item
 * @param {Map<string, Item>} byId
 * @param {Map<string, Item[]>} linkedFrom   items by the ids they name in `rel`
 * @returns {{ members: Item[], complete: boolean }}
 */
function familyOf(item, byId, linkedFrom) {
  const base = baseId(item.id);
  const publications = [item, byId.get(base), byId.get(`${base}_WWA`)].filter((i) => i !== undefined);
  const named = publications.flatMap((p) => (p.rel ?? []).map((id) => byId.get(id)));
  const members = new Set([...publications, ...named, ...publications.flatMap((p) => linkedFrom.get(p.id) ?? [])]);
  return { members: [...members].filter((i) => i !== undefined), complete: !named.includes(undefined) };
}

/** The traffic centre has kept a closure of the road itself, for all traffic, in force for a day. */
/** @param {Item} item @param {number} nowMs */
function isTrafficCentreClosure(item, nowMs) {
  if (!TRAFFIC_CENTRE_RE.test(item.id) || !(nowMs - Date.parse(item.raw.merged.start) >= TRAFFIC_CENTRE_MIN_MS)) return false;
  return item.raw.merged.measures.some((m) => CLOSURE_TYPES.has(m.lane ?? '') && !m.vehicles?.length && m.side === undefined);
}

/**
 * Why the closure of this measure does not count (`q`: the words that say so), or undefined when it stays.
 * @param {Item} item
 * @param {{ members: Item[], complete: boolean }} family
 * @param {Item[]} centreClosures
 * @param {number} nowMs
 * @returns {{ q?: string } | undefined}
 */
function ledPastNote(item, { members, complete }, centreClosures, nowMs) {
  if (members.some(saysShutOrAway)) return undefined;
  if (centreClosures.some((c) => metersApart(c.geometry, item.geometry) <= TRAFFIC_CENTRE_MAX_M)) return undefined;
  const words = members.flatMap((m) => sentencesOf(textOf(m))).find((s) => LED_OVER_RE.test(s));
  if (words && item.raw.past.hasLanes) return { q: words };
  const inForce = nowMs - item.raw.past.start >= MIN_IN_FORCE_MS;
  return inForce && complete && !members.some(hasDetour) ? {} : undefined;
}

/**
 * Runs when every source has been read and before the verdicts are made: only then is it known whether
 * anything in the family sends the traffic away.
 * @param {Item[]} items   as built by buildItem(), not finalized
 * @param {number} nowMs
 * @returns {{ opened: number, kept: number }}
 */
export function openLongClosures(items, nowMs) {
  const candidates = items.filter((i) => i.raw.past);
  const byId = new Map(items.map((i) => [i.id, i]));
  /** @type {Map<string, Item[]>} */
  const linkedFrom = new Map();
  for (const item of items) for (const id of item.rel ?? []) linkedFrom.set(id, [...(linkedFrom.get(id) ?? []), item]);

  const centreClosures = candidates.length > 0 ? items.filter((i) => isTrafficCentreClosure(i, nowMs)) : [];

  // Decided for all of them first: replacing one reading must not change what its twin is judged on.
  const readings = candidates.map((item) => ({ item, note: ledPastNote(item, familyOf(item, byId, linkedFrom), centreClosures, nowMs) }));
  for (const { item, note } of readings) {
    if (!note) continue;
    const { cls, merged } = item.raw.past;
    item.cat = cls.cat;
    item.raw = { ...item.raw, cls, merged, ledPast: note };
  }
  const opened = readings.filter((r) => r.note).length;
  return { opened, kept: readings.length - opened };
}
