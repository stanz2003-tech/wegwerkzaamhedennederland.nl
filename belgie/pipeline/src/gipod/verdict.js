/**
 * The verdict of one hindrance from the consequence labels of its zones (belgie/README.md, "GIPOD
 * → item"). The heaviest consequence wins, but what holds for all motorised traffic goes before
 * what holds for lorries or cyclists only: a street with narrowed lanes and a closed cycle path
 * is "hinder" for everyone, with the closed cycle path still readable in `detail.gevolg`.
 */

import { ruleOf } from './taxonomy.js';

/** @typedef {import('./taxonomy.js').Verdict} Verdict */
/** @typedef {'lorry'|'bicycle'|'moped'} Vehicle */

/**
 * @typedef {object} HindranceVerdict
 * @property {boolean} relevant        false: nothing for motorised traffic or cyclists, drop it
 * @property {Verdict} imp
 * @property {Vehicle[]=} veh          absent = all traffic
 * @property {string=} sub
 * @property {string[]} unknown        labels the taxonomy table does not know
 */

/** @type {Record<Verdict, number>} */
const RANK = { dicht: 4, rijbaan: 3, hinder: 2, onbekend: 1 };
/** @type {Vehicle[]} */
const VEHICLE_ORDER = ['lorry', 'bicycle', 'moped'];
/** @type {Record<'lorry'|'cyclist', Vehicle[]>} */
const VEHICLES_OF = { lorry: ['lorry'], cyclist: ['bicycle', 'moped'] };

/**
 * The distinct, non-empty labels of a `Consequences` value ("a;b;c").
 * @param {unknown} consequences
 * @returns {string[]}
 */
export function splitConsequences(consequences) {
  if (typeof consequences !== 'string') return [];
  return [...new Set(consequences.split(';').map((label) => label.trim()).filter((label) => label.length > 0))];
}

/**
 * The heaviest rule of a list; the first one wins a tie, so the result is stable.
 * @param {import('./taxonomy.js').Rule[]} rules
 */
function heaviest(rules) {
  let best = rules[0];
  for (const rule of rules) if (RANK[rule.imp ?? 'onbekend'] > RANK[best.imp ?? 'onbekend']) best = rule;
  return best;
}

/**
 * @param {string[]} labels   every consequence label of the hindrance
 * @returns {HindranceVerdict}
 */
export function verdictOf(labels) {
  /** @type {string[]} */
  const unknown = [];
  /** @type {import('./taxonomy.js').Rule[]} */
  const forAll = [];
  /** @type {import('./taxonomy.js').Rule[]} */
  const forSome = [];
  for (const label of new Set(labels)) {
    const rule = ruleOf(label);
    if (!rule) unknown.push(label);
    else if (rule.who === 'motor') forAll.push(rule);
    else if (rule.who !== 'none') forSome.push(rule);
  }

  if (forAll.length > 0) {
    const top = heaviest(forAll);
    return compact({ relevant: true, imp: top.imp ?? 'onbekend', sub: top.sub, unknown });
  }
  if (forSome.length > 0) {
    const top = heaviest(forSome);
    const imp = top.imp ?? 'onbekend';
    const groups = new Set(forSome.filter((rule) => (rule.imp ?? 'onbekend') === imp).flatMap((rule) => VEHICLES_OF[/** @type {'lorry'|'cyclist'} */ (rule.who)]));
    return compact({ relevant: true, imp, veh: VEHICLE_ORDER.filter((v) => groups.has(v)), sub: top.sub, unknown });
  }
  // An unknown label may well concern traffic: publish it as "unclear" instead of hiding it.
  if (unknown.length > 0) return { relevant: true, imp: 'onbekend', unknown };
  return { relevant: false, imp: 'onbekend', unknown };
}

/**
 * @template {object} T
 * @param {T} obj
 * @returns {T} a copy without undefined values
 */
function compact(obj) {
  return /** @type {T} */ (Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined)));
}
