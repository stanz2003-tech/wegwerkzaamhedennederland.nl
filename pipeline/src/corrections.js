/**
 * Hand corrections of a publisher's data (`pipeline/static/correcties.json`), for the rare melding
 * whose own text and data plainly disagree and that matters to drivers — the Merwedebrug at
 * Gorinchem: "Langdurige afsluiting fietspad Merwedebrug westzijde", filed as a closure for cars,
 * painted the A27 bridge red while cars cross it at 70 km/u (Rijkswaterstaat's own records).
 *
 * A correction is pinned to one version of one situation and says one of two things:
 *   { id, ver, van: ['car'], naar: ['bicycle'], reden }   the closure is for other vehicles: rewrites
 *     that exact vehicle list on the closure records (`roadClosed` / `carriagewayClosures`);
 *   { id, ver, open: true, voor: ['car', …], bron, reden }   the road is not closed: leaves out the
 *     closure records and Melvin's label "Weg dicht in …". For the Steekterbrug (N207), where both
 *     directions have used the new half of the bridge since 7 December 2026 while the province's melding
 *     says "Weg dicht in beide richtingen" until the end of 2027. Only with a public source (`bron`) that
 *     says so. `voor`: for whom it is open; the rest of the melding then speaks for those vehicles alone
 *     (the cycle path over the Steekterbrug is shut).
 * It touches nothing else. When the publisher edits the melding (`ver` changes) or it no longer says
 * what the correction corrects, the correction does nothing and is reported as expired (`meta.qa`,
 * bin/check-teksten.js): a stale correction can never hide a later closure.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLOSURE_TYPES } from './classify.js';
import { gevolgOf } from './consistency.js';
import { labelClosesRoad } from './impact.js';

const DEFAULT_PATH = fileURLToPath(new URL('../static/correcties.json', import.meta.url));

/**
 * @typedef {object} Correction
 * @property {string} id       situation id
 * @property {string} ver      situation version (situationVersionTime) the correction was made for
 * @property {string[]=} van    the closure's vehicle list as published
 * @property {string[]=} naar   what it should be
 * @property {true=} open       instead of `van` and `naar`: the road is not closed
 * @property {string[]=} voor   with `open`: the vehicles it is open for, when that is not everybody
 * @property {string=} bron     the public page that says the road is open
 * @property {string} reden    shown on the site, one or two Dutch sentences
 */

/** @param {string=} path @returns {Correction[]} */
export function loadCorrections(path = DEFAULT_PATH) {
  return JSON.parse(readFileSync(path, 'utf8')).correcties;
}

/** @param {string[] | undefined} a @param {string[]} b */
function sameList(a, b) {
  return a !== undefined && a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

/** @param {import('./parse.js').SituationRecord} r */
const isClosure = (r) => CLOSURE_TYPES.has(r.lane ?? '');
/** @param {{ text: string }} comment */
const saysClosed = (comment) => labelClosesRoad(gevolgOf([comment.text])?.key);

/**
 * The records as the correction wants them; undefined when they no longer say what it corrects, or when
 * nothing else is in the melding: without records it would silently leave the site.
 * @param {import('./parse.js').SituationRecord[]} recs
 * @param {Correction} c
 */
function correctedRecords(recs, c) {
  if (c.open) {
    if (!recs.some((r) => isClosure(r) || r.comments?.some(saysClosed))) return undefined;
    const rest = recs
      .filter((r) => !isClosure(r))
      .map((r) => (r.comments ? { ...r, comments: r.comments.filter((t) => !saysClosed(t)) } : r))
      .map((r) => (c.voor && !r.vehicles?.length ? { ...r, vehicles: [...c.voor] } : r));
    return rest.length > 0 ? rest : undefined;
  }
  const { van = [], naar = [] } = c;
  const isMeant = (/** @type {import('./parse.js').SituationRecord} */ r) => isClosure(r) && sameList(r.vehicles, van);
  return recs.some(isMeant) ? recs.map((r) => (isMeant(r) ? { ...r, vehicles: [...naar] } : r)) : undefined;
}

/** @param {Correction} c */
function assertValid(c) {
  if (!c.id || !c.ver || !c.reden) throw new Error(`correctie ${c.id ?? '?'}: id, ver en reden zijn verplicht`);
  if (c.open !== undefined && c.open !== true) throw new Error(`correctie ${c.id}: 'open' is true of staat er niet`);
  if (c.open && (c.van || c.naar)) throw new Error(`correctie ${c.id}: 'open' gaat niet samen met 'van' en 'naar'`);
  if (c.open && !c.bron?.startsWith('https://')) throw new Error(`correctie ${c.id}: 'open' heeft een openbare bron nodig ('bron': https://…)`);
  if (c.voor && (!c.open || c.voor.length === 0)) throw new Error(`correctie ${c.id}: 'voor' noemt minstens één voertuig en hoort bij 'open'`);
  if (!c.open && (!c.van?.length || !c.naar?.length)) throw new Error(`correctie ${c.id}: 'van' en 'naar' zijn verplicht, of 'open'`);
}

/** @param {Correction[]} list */
export function createCorrections(list) {
  /** @type {Map<string, Correction>} */
  const byId = new Map();
  for (const c of list) {
    assertValid(c);
    byId.set(c.id, c);
  }
  /** @type {string[]} */
  const applied = [];
  /** @type {string[]} */
  const expired = [];

  return {
    /**
     * @param {import('./parse.js').Situation} situation
     * @returns {{ situation: import('./parse.js').Situation, reden?: string, opened?: true }}   opened: the correction says the road is not closed
     */
    apply(situation) {
      const c = byId.get(situation.id);
      if (!c) return { situation };
      const recs = situation.ver === c.ver ? correctedRecords(situation.recs, c) : undefined;
      if (!recs) {
        expired.push(c.id);
        return { situation };
      }
      applied.push(c.id);
      return { situation: { ...situation, recs }, reden: c.reden, opened: c.open };
    },
    stats() {
      return { applied: [...applied], expired: [...expired] };
    },
  };
}
