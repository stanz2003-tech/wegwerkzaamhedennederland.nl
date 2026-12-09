/**
 * Verkeerscentrum situation → item of the data contract (`web/src/data/types.ts`).
 *
 * What the feed lacks is added here: the road number (geometry laid over the AWV road lines,
 * src/wegen), the municipality (`ctx.gemeenteOf`), the direction of travel and a title.
 *
 * Direction. The feed draws every linear location from the head of the measure back to its tail,
 * against the traffic: on 2026-12-07 all 25 lines on a motorway carriageway ran against the
 * direction AWV files for that carriageway. Lines are therefore turned round, so the arrows the
 * map draws along them point the way traffic drives; "richting <place>" then follows from the
 * road line (src/wegen/direction.js). The AlertC codes are not used: the location table BE 601 is
 * not open data, so `detail.from` stays empty.
 */

import { toMinuteIso, toMs, windowState } from '../../../../pipeline/src/time.js';
import { DERIVED_SEVERITY, isSideClosure, SIDE_CLOSURE_SUB } from '../wegen/item-common.js';
import { compact, itemGeometry } from '../wegen/item-geometry.js';
import { classifySituation } from './classify.js';

export const SOURCE_LABEL = 'Vlaams Verkeerscentrum';
export const ID_PREFIX = 'VC_';
const TITLE_MAX = 120;

/** DATEX II overallSeverity → 0..4, as in the Dutch pipeline. The feed of 2026-12-07 has none. */
const SEVERITY = Object.freeze({ none: 0, lowest: 0, low: 1, medium: 2, unknown: 2, high: 3, highest: 4 });
/** Title when neither road nor municipality is known. */
const FALLBACK_TITLE = Object.freeze({ werk: 'Wegenwerken', afsluiting: 'Weg afgesloten', file: 'File', incident: 'Incident', evenement: 'Evenement', overig: 'Verkeersmaatregel' });

/**
 * @typedef {object} VcContext
 * @property {number} nowMs
 * @property {{ matchRoad: (geometry: object) => import('../wegen/index.js').RoadHit | undefined }} roads
 * @property {((lon: number, lat: number) => { naam: string, prov?: string, provCode?: string } | undefined)=} gemeenteOf
 */

/**
 * The window of a situation: from the first start to the last end of its records; open ended as
 * soon as one record is.
 * @param {import('./parse.js').VcRecord[]} recs
 */
export function windowOf(recs) {
  const starts = recs.map((r) => toMs(r.start)).filter((ms) => ms !== undefined);
  const ends = recs.map((r) => toMs(r.end));
  return {
    start: starts.length > 0 ? new Date(Math.min(...starts)).toISOString() : undefined,
    end: ends.length > 0 && ends.every((ms) => ms !== undefined) ? new Date(Math.max(.../** @type {number[]} */ (ends))).toISOString() : undefined,
  };
}

/**
 * @param {{ road?: string, gemeente?: string, to?: string, cat: string }} parts
 * @returns {string}
 */
export function titleOf({ road, gemeente, to, cat }) {
  const place = [road, gemeente].filter((p) => p).join(' · ') || FALLBACK_TITLE[cat] || FALLBACK_TITLE.overig;
  // "E429 · Halle, richting Halle" says nothing: the next place ahead is where the item lies.
  const title = to && road && to !== gemeente ? `${place}, richting ${to}` : place;
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title;
}

/** @param {(string | undefined)[]} times */
function latest(times) {
  const ms = times.map(toMs).filter((t) => t !== undefined);
  return ms.length > 0 ? toMinuteIso(Math.max(...ms)) : undefined;
}

/**
 * A closure that lies on a ramp or connector of a motorway or ring is hindrance, not a closed
 * motorway (src/wegen/item-common.js).
 * @param {import('./classify.js').Verdict} verdict
 * @param {import('../wegen/index.js').RoadHit | undefined} hit
 */
function withSideClosure(verdict, hit) {
  if (verdict.cat !== 'afsluiting' || !isSideClosure(verdict.imp, hit)) return verdict;
  return { ...verdict, imp: /** @type {const} */ ('hinder'), sub: SIDE_CLOSURE_SUB, closed: false };
}

/**
 * @param {import('./parse.js').VcSituation} situation
 * @param {VcContext} ctx
 * @returns {{ item?: object, skip?: 'ended'|'future'|'invalid'|'nogeom'|'notlive', unknown: string[], dropped: number }}
 */
export function buildVcItem(situation, ctx) {
  const recs = situation.recs ?? [];
  const classified = classifySituation(situation);
  const window = windowOf(recs);
  const state = windowState(window, ctx.nowMs);
  if (state === 'ended' || state === 'future' || state === 'invalid') return { skip: state, unknown: classified.unknown, dropped: 0 };
  if (classified.role === 'live' && state !== 'active') return { skip: 'notlive', unknown: classified.unknown, dropped: 0 };

  const geo = itemGeometry({
    // Turned round: the feed draws against the traffic (see the header).
    lines: recs.map((r) => r.loc?.line).filter((l) => l !== undefined).map((l) => [...l].reverse()),
    points: recs.map((r) => r.loc?.point).filter((p) => p !== undefined),
  });
  if (!geo.geometry || !geo.mid) return { skip: 'nogeom', unknown: classified.unknown, dropped: geo.dropped };

  const hit = ctx.roads.matchRoad(geo.geometry);
  const verdict = withSideClosure(classified, hit);
  const to = hit?.towards(1);
  const place = ctx.gemeenteOf?.(geo.mid[0], geo.mid[1]);
  const id = `${ID_PREFIX}${situation.id}`;
  const start = toMinuteIso(window.start) ?? toMinuteIso(ctx.nowMs);
  const sev = situation.sev && Object.hasOwn(SEVERITY, situation.sev) ? SEVERITY[situation.sev] : DERIVED_SEVERITY[verdict.imp];

  const props = compact({
    id,
    cat: verdict.cat,
    sub: verdict.sub,
    sev,
    title: titleOf({ road: hit?.road, gemeente: place?.naam, to, cat: verdict.cat }),
    road: hit?.road,
    roadType: hit?.type,
    gemeente: place?.naam,
    prov: place?.prov,
    start,
    end: toMinuteIso(window.end),
    closed: verdict.closed ? true : undefined,
    prob: recs[0]?.prob,
    src: SOURCE_LABEL,
    imp: verdict.imp,
    veh: verdict.veh,
    spd: verdict.spd,
    lc: verdict.lc,
  });
  const lanes = compact({ closed: verdict.lc, open: verdict.open });
  const detail = compact({
    id,
    desc: recs.map((r) => r.comment).find((c) => c !== undefined),
    detour: recs.map((r) => r.detour).find((d) => d !== undefined),
    lanes: Object.keys(lanes).length > 0 ? lanes : undefined,
    speed: verdict.spd,
    delaySec: recs.map((r) => r.delaySec).find((d) => d !== undefined),
    queueM: recs.map((r) => r.queue).find((q) => q !== undefined),
    to,
    src: SOURCE_LABEL,
    vehicles: verdict.veh ? [...new Set(recs.flatMap((r) => r.vehicles ?? []))] : undefined,
    works: recs.map((r) => r.maint).find((m) => m !== undefined),
    ms: verdict.ms.length > 0 ? verdict.ms : undefined,
    upd: latest([situation.ver, ...recs.map((r) => r.ver)]) ?? start,
  });
  const item = compact({ id, role: verdict.role, state, cat: verdict.cat, geometry: geo.geometry, mid: geo.mid, provCode: place?.provCode, props, detail });
  return { item, unknown: classified.unknown, dropped: geo.dropped };
}
