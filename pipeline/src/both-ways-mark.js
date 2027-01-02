/**
 * Which measures leave nobody through in either direction, for the words "in één richting" on the site. The mark goes
 * into the feature itself (`props.both`), which every page and the map have:
 *
 *   'melding'  this measure shuts the road both ways. The map has no detail to read that from, and took the arrow in
 *              the title of the N207 for the only direction that was shut (2 January 2027).
 *   'samen'    it shuts one direction, and another measure shuts the other one: on the same road, along the same
 *              stretch, and for most of the time. That one may be filed under the next gemeente, whose page is
 *              another: Gorinchem read "A27 op 3 plekken in één richting" for a weekend in which nobody gets from
 *              there to Werkendam or back (15 January 2027). A closure of months is not marked for one such weekend.
 *
 * `both-ways.js` raises two such measures to `dicht`, but only twins: the same ends and the same times. This is for the
 * rest, and it never touches a verdict. It only makes the site leave words out, so it may be wider: as a verdict, an
 * overlap of 80% would have shut a road at Gorinchem of which one lane of the parallel carriageway is closed.
 */
import { LIVE_CATS } from './classify.js';
import { bboxOf, metersLong, runsAlong } from './geometry.js';
import { SIDE_SUBS } from './impact.js';
import { timelineWindow } from './timeline.js';

/** @typedef {import('./item.js').Item} Item */
/** @typedef {[start: string, end: string, imp: string, veh?: string[]]} Row */
/** @typedef {[number, number][]} Runs  start and end in ms */
/**
 * @typedef {object} Closure  one measure that shuts a numbered road
 * @property {Item} item
 * @property {string | undefined} dir
 * @property {boolean} isOneSide   "dicht" and "rijbaan" are both about its own direction
 * @property {Runs} runs           when it shuts its direction
 * @property {Runs} whole          when it shuts the road for all traffic, whatever the direction
 * @property {Runs} side           when it shuts its own direction for all traffic
 * @property {[number, number, number, number]} box
 */

const CLOSED = new Set(['dicht', 'rijbaan']);
/**
 * How a quote says it, the same as on the site (`BOTH_WAYS_QUOTE_RE` in web/src/data/forecast.ts; the test there
 * compares the two): the map goes by the mark, and the page of the road by the detail.
 */
const BOTH_WAYS_QUOTE_RE =
  /\bbeide (?:rij)?richtingen (?:(?:is|zijn|te|worden|volledig|geheel) )*(?:afgesloten|dicht|gestremd)\b|\b(?:afgesloten|dicht|gestremd) in beide (?:rij)?richtingen\b|\b(?:volledig|geheel|helemaal|compleet) (?:afgesloten|dicht)\b(?!.*\brichting\b)/i;
const NAMES_BOTH_WAYS_RE = /\bbeide (?:rij)?richtingen\b/i;
/** The two carriageways of one road lie this far apart at most (metres). */
const NEAR_M = 60;
/** What two stretches share, unless it is half of the shorter one: less, and they only meet at a junction (metres). */
const SHARED_M = 500;
/** A longer line of only two points runs straight across the bends of its road: the A2 at Maastricht, 3.9 km in two points. */
const STRAIGHT_FROM_M = 1_000;
/** How far beside its road such a line may run. It reaches as far past the end of the other one, so that comes on top of SHARED_M. */
const STRAIGHT_NEAR_M = 400;
/** STRAIGHT_NEAR_M in degrees, with room to spare. */
const NEAR_DEG = 0.008;

/**
 * @param {Item[]} items  the final items, after annotateConsistency(); `props.both` is set in place
 * @param {number} nowMs
 * @returns {{ melding: number, samen: number }}
 */
export function markBothWays(items, nowMs) {
  const window = timelineWindow(nowMs);
  // A street without a number has no direction in its title, and the site says none of it.
  const closures = items.filter((i) => i.props.road && CLOSED.has(String(i.props.imp)) && !LIVE_CATS.has(i.cat));
  const own = closures.filter(closesBothWays);
  for (const item of own) item.props.both = 'melding';

  const perRoad = Map.groupBy(closures, (i) => String(i.props.road));
  const together = [...perRoad.values()].flatMap((onRoad) => {
    const all = onRoad.map((item) => closureOf(item, window));
    return all.filter((x) => leavesSide(x) && isOtherSideShut(x, all));
  });
  for (const { item } of together) item.props.both = 'samen';
  return { melding: own.length, samen: together.length };
}

/** The same reading as `closedBothWays` of the site (web/src/data/forecast.ts), which has the detail. */
/** @param {Pick<Item, 'props' | 'detail'>} item */
export function closesBothWays({ props, detail }) {
  if (props.imp !== 'dicht') return false;
  if (/\bbeide richtingen\b/i.test(String(detail.gevolg ?? ''))) return true;
  const checks = /** @type {{ c: string, q?: string }[]} */ (detail.chk ?? []);
  return checks.some(({ c, q = '' }) => c === 'paar-beide' || c === 'tekst-beide' || (c === 'tekst-dicht' && quoteShutsBothWays(q, detail.dir)));
}

/** "De N7 is volledig afgesloten" stood in one melding for each direction: with a direction of its own the words must name both. */
/** @param {string} quote @param {unknown} dir */
function quoteShutsBothWays(quote, dir) {
  return BOTH_WAYS_QUOTE_RE.test(quote) && (!dir || NAMES_BOTH_WAYS_RE.test(quote));
}

/** @param {Item} item @param {{ floor: number, to: number }} window @returns {Closure} */
function closureOf(item, window) {
  const { props, detail } = item;
  const rows = rowsOf(item);
  const forAll = rows.filter(([, , , veh]) => !veh);
  const dir = /** @type {string | undefined} */ (detail.dir);
  // "Weg dicht" for one carriageway: it names the direction, or the road is a motorway (`shutsOneSide` on the site).
  const isOneSide = Boolean(dir) && props.both !== 'melding' && (/^A\d/i.test(String(props.road)) || detail.to !== undefined);
  const isSlipRoad = SIDE_SUBS.has(String(props.sub));
  return {
    item,
    dir,
    isOneSide,
    runs: runsOf(rows, window),
    whole: isOneSide || isSlipRoad ? [] : runsOf(forAll.filter(([, , imp]) => imp === 'dicht'), window),
    side: isSlipRoad ? [] : runsOf(forAll, window),
    box: bboxOf(item.geometry),
  };
}

/** When the measure shuts the road: from its timeline, its working periods or its whole span. */
/** @param {Item} item @returns {Row[]} */
function rowsOf({ props, detail }) {
  const blocks = /** @type {[string, string][]} */ (detail.periods ?? [[props.start, props.end ?? '']]);
  const rows = /** @type {Row[]} */ (detail.tl ?? blocks.map(([start, end]) => [start, end, props.imp, props.veh]));
  return rows.filter(([, , imp]) => CLOSED.has(imp));
}

/** @param {Row[]} rows @param {{ floor: number, to: number }} window @returns {Runs} */
function runsOf(rows, { floor, to }) {
  const runs = rows.map(([start, end]) => /** @type {[number, number]} */ ([Math.max(Date.parse(start), floor), end ? Math.min(Date.parse(end), to) : to]));
  return joined(runs.filter(([start, end]) => end > start));
}

/** The same hours, each of them once. */
/** @param {Runs} runs @returns {Runs} */
function joined(runs) {
  return runs
    .toSorted(([a], [b]) => a - b)
    .reduce((/** @type {Runs} */ out, [start, end]) => {
      const last = out.at(-1);
      if (last === undefined || start > last[1]) return [...out, [start, end]];
      return [...out.slice(0, -1), [last[0], Math.max(last[1], end)]];
    }, []);
}

/** The site says of it that one direction is shut, and the data tells which. */
/** @param {Closure} x */
function leavesSide({ item: { props }, dir, isOneSide, runs, whole }) {
  return Boolean(dir) && props.both !== 'melding' && runs.length > 0 && (isOneSide || lengthOf(whole) < lengthOf(runs));
}

/** The others keep the direction that `x` leaves open shut for at least half of the time in the coming month. */
/** @param {Closure} x @param {Closure[]} onRoad */
function isOtherSideShut(x, onRoad) {
  const runs = onRoad
    .map((y) => ({ y, against: y.dir && y.dir !== x.dir ? y.side : y.whole }))
    .filter(({ y, against }) => y !== x && shared(against, x.runs) > 0 && areClose(x.box, y.box) && isSameStretch(x.item, y.item))
    .flatMap(({ against }) => against);
  return shared(joined(runs), x.runs) >= lengthOf(x.runs) / 2;
}

/** @param {Item} a @param {Item} b */
function isSameStretch(a, b) {
  const { metres, share } = runsAlong(a.geometry, b.geometry, NEAR_M);
  if (metres >= SHARED_M || share >= 0.5 || runsAlong(b.geometry, a.geometry, NEAR_M).share >= 0.5) return true;
  if (!isDrawnStraight(a) && !isDrawnStraight(b)) return false;
  const along = Math.max(runsAlong(a.geometry, b.geometry, STRAIGHT_NEAR_M).metres, runsAlong(b.geometry, a.geometry, STRAIGHT_NEAR_M).metres);
  return along >= SHARED_M + STRAIGHT_NEAR_M;
}

/** @param {Item} item */
function isDrawnStraight({ geometry }) {
  return geometry.type === 'LineString' && geometry.coordinates.length === 2 && metersLong(geometry.coordinates) > STRAIGHT_FROM_M;
}

/** @param {number[]} a @param {number[]} b  [w, s, e, n] */
function areClose([w, s, e, n], [w2, s2, e2, n2]) {
  return w <= e2 + NEAR_DEG && w2 <= e + NEAR_DEG && s <= n2 + NEAR_DEG && s2 <= n + NEAR_DEG;
}

/** @param {Runs} runs */
function lengthOf(runs) {
  return runs.reduce((sum, [start, end]) => sum + end - start, 0);
}

/** @param {Runs} a @param {Runs} b */
function shared(a, b) {
  return a.reduce((sum, [start, end]) => sum + b.reduce((s, [from, to]) => s + Math.max(0, Math.min(end, to) - Math.max(start, from)), 0), 0);
}
