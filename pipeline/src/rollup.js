/**
 * Raises the verdict of a situation to that of the situations it declares itself related to.
 *
 * Rijkswaterstaat publishes one night closure as a family: a parent situation that carries the
 * description ("groot onderhoud A6 HRR Emmeloord-Lemmer, De A6 is dicht") and the detour, plus one
 * child situation per closed section that carries the actual `roadClosed` / `carriagewayClosures`
 * record. Because `impactOf()` looks at one situation at a time, the parent — the one whose title
 * the visitor reads — came out as `hinder`: "doorrijden mogelijk" printed directly above a sentence
 * saying the road is shut. Measured on the planning feed of 16 September 2026: 277 situations say
 * "is dicht" in their own text, 245 of them carry no closure record at all, and 130 of those point
 * at a relative that does.
 *
 * Rules, in order of how much they matter:
 *   - only ever raise, never lower. A child that happens to be a lane closure must not soften a
 *     parent that really is shut;
 *   - read every verdict from a snapshot taken before the pass, so the result does not depend on
 *     the order of the list. The output files are compared byte for byte to decide what to upload,
 *     so a non-deterministic pass would churn thousands of objects per run;
 *   - carry the winning relative's vehicle restriction along. A closure that only bans lorries must
 *     not turn the parent into a full closure, and an unrestricted closure must clear a restriction
 *     the parent inherited from something narrower. A closure that holds for others too keeps its
 *     place (`opensFor`);
 *   - only within one road. `rel` is symmetric in the feed, so children point back at the parent, and
 *     the family of a closure includes the works on the roads it joins: with 2 lanes closed and 2 open
 *     the A59 read shut because "De A27 is afgesloten" (2026-12-24; 30 items of September 2026). The
 *     closed road has its own item. An item without a road number still takes the family's verdict;
 *   - an item that its own words shut (own-words.js) is "onbekend" on purpose: only a closure takes its place.
 */

import { isSameRoute, SIDE_SUBS } from './impact.js';

/** Precedence, strongest first — the same order `impactOf()` documents. */
const IMPACT_ORDER = ['dicht', 'rijbaan', 'hinder', 'geen', 'onbekend'];

/** Lower is stronger; an unknown value sorts last so it never wins. */
function rank(imp) {
  const i = IMPACT_ORDER.indexOf(imp ?? '');
  return i < 0 ? IMPACT_ORDER.length : i;
}

/** @typedef {{ imp?: string, veh?: string[] }} Verdict */

/** The heaviest verdict; of two that weigh the same the first. */
const heaviest = (/** @type {Verdict[]} */ verdicts) => verdicts.reduce((best, v) => (rank(v.imp) < rank(best.imp) ? v : best));

/**
 * `own` shuts the road for somebody whom the list of `linked` leaves out: with that one in its place
 * a carriageway shut for everybody would read "Geldt niet voor auto's". Made-up meldingen showed it;
 * in the feeds of September and December 2026 it does not happen.
 * @param {Verdict} own @param {Verdict} linked
 */
function opensFor(own, linked) {
  if (!linked.veh || (own.imp !== 'dicht' && own.imp !== 'rijbaan')) return false;
  return !own.veh || own.veh.some((v) => !linked.veh?.includes(v));
}

/**
 * What an item reads next to its family: first the closures that hold for everybody, then those for some vehicles.
 * @param {Verdict} own @param {Verdict[]} family @returns {Verdict} `own` itself when nothing is heavier
 */
function familyVerdict(own, family) {
  const base = heaviest([own, ...family.filter((v) => !v.veh)]);
  return heaviest([base, ...family.filter((v) => v.veh && !opensFor(base, v))]);
}

/**
 * @typedef {object} RollupItem
 * @property {string} id
 * @property {string[]=} rel
 * @property {{ imp?: string, veh?: string[], sub?: string, road?: string }} props
 * @property {{ tl?: [string, string, string, string[]?][] }=} detail
 * @property {{ ledPast?: object, ledPastRelative?: true, words?: import('./own-words.js').OwnWords }=} qa   working copy for src/consistency.js
 */

/**
 * @param {RollupItem[]} items   finalized items (props.imp already set)
 * @returns {{ raised: number, byImpact: Record<string, number> }}
 */
export function rollUpRelatedImpact(items) {
  const byId = new Map(items.map((item) => [item.id, item]));
  // Snapshot before mutating: see the determinism rule above.
  /** @type {Map<string, Verdict>} */
  const before = new Map(items.map((item) => [item.id, { imp: item.props.imp, veh: item.props.veh }]));

  let raised = 0;
  /** @type {Record<string, number>} */
  const byImpact = {};

  for (const item of items) {
    // An item whose own records close a ramp or a connector says exactly what is closed. Taking the
    // family's "weg dicht" painted the A58 shut at Arnemuiden, where only the ramp to the closed
    // N57 was (2026-11-12). The closure of the road itself has its own item.
    if (SIDE_SUBS.has(/** @type {string} */ (item.props.sub))) continue;

    const family = (item.rel ?? [])
      .flatMap((id) => byId.get(id) ?? [])
      .filter((other) => !item.props.road || !other.props.road || isSameRoute(item.props.road, other.props.road));
    // Its measure was filed as shut for weeks and is not (long-closures.js): the reader of this one has to know too.
    if (item.qa && !item.qa.ledPast && family.some((other) => other.qa?.ledPast)) item.qa.ledPastRelative = true;

    const own = /** @type {Verdict} */ (before.get(item.id));
    const isShutInWords = item.qa?.words?.kind === 'sluit';
    const linked = family.map((other) => /** @type {Verdict} */ (before.get(other.id))).filter((v) => !isShutInWords || v.imp === 'dicht' || v.imp === 'rijbaan');
    const best = familyVerdict(own, linked);
    if (best === own || best.imp === undefined) continue;

    item.props.imp = best.imp;
    if (best.veh) item.props.veh = [...best.veh];
    else delete item.props.veh;
    // Contract v4: the web layer answers a chosen moment from the timeline, not from `props.imp`.
    // Raising only the item would bring back exactly what this pass exists to fix — "doorrijden
    // mogelijk" at 02:00 under the words "De A2 is dicht" — so every lighter stretch is raised too.
    raiseTimeline(item.detail?.tl, best);
    raised += 1;
    byImpact[best.imp] = (byImpact[best.imp] ?? 0) + 1;
  }

  return { raised, byImpact };
}

/**
 * Lifts every segment lighter than `to` up to it, carrying its vehicle restriction. Segments that
 * are already as heavy or heavier keep their own verdict, and so does one that `to` would open.
 * @param {[string, string, string, string[]?][] | undefined} tl
 * @param {{ imp?: string, veh?: string[] }} to
 */
function raiseTimeline(tl, to) {
  if (!tl || to.imp === undefined) return;
  for (let i = 0; i < tl.length; i++) {
    const seg = tl[i];
    if (rank(seg[2]) <= rank(to.imp) || opensFor({ imp: seg[2], veh: seg[3] }, to)) continue;
    tl[i] = to.veh ? [seg[0], seg[1], to.imp, [...to.veh]] : [seg[0], seg[1], to.imp];
  }
}
