/**
 * AWV Werf inname → item of the data contract (belgie/README.md, "AWV Werf → item").
 *
 * One inname is one stretch of one road taken for one period; a werf (works) has many. The item
 * id is `AWV_<Werf_ID>_<n>` with for `<n>` the first eight characters of the inname's own id (the
 * feature id `Werf_Innames.<uuid>`): a running number would shift every time an earlier inname of
 * the werf ends, and with it the address of the item.
 */

import { toMinuteIso, windowState } from '../../../../pipeline/src/time.js';
import { detourOf } from '../gipod/detour.js';
import { cleanText, joinParagraphs, truncateTitle } from '../text.js';
import { roadOfIdent8, signedRoadOf } from '../wegen/index.js';
import { DERIVED_SEVERITY, isSideClosure, SIDE_CLOSURE_SUB } from '../wegen/item-common.js';
import { compact, itemGeometry } from '../wegen/item-geometry.js';
import { brusselsLocalToMs } from './time.js';
import { parseMitigation, statusDecision, verdictOfInname } from './verdict.js';

export const SOURCE_LABEL = 'Agentschap Wegen en Verkeer';
export const ID_PREFIX = 'AWV_';
const FEATURE_ID_PREFIX = 'Werf_Innames.';
const SHORT_ID_LENGTH = 8;
const FALLBACK_TITLE = 'Wegenwerken';
const MAX_KIND_OBJECTS = 3;
/**
 * "R1a2", "R1t2" (2 of 938 on 2026-12-08, the second one the Kennedytunnel): not an Ident8, but
 * the road is clear. Whether it is the road itself or a ramp is not, so it counts as the road: a
 * closed tunnel tube must not read as a closed ramp.
 */
const LOOSE_IDENT_RE = /^([ANR])0*(\d{1,3})[a-z]/i;
const DETOUR_AUDIENCE_RE = /^([<>])(\d+(?:,\d+)?)t$/;

/**
 * @typedef {object} AwvContext
 * @property {number} nowMs
 * @property {{ info: (road: string) => object | undefined, matchRoad: (geometry: object) => import('../wegen/index.js').RoadHit | undefined }} roads
 * @property {Map<string, import('../gipod/detour.js').Diversion[]>=} detours   per inname id
 * @property {((lon: number, lat: number) => { naam: string, prov?: string, provCode?: string } | undefined)=} gemeenteOf
 */

/** @param {any} feature @returns {string} the inname's own id, '' when the feature has none */
export function innameIdOf(feature) {
  const id = typeof feature?.id === 'string' ? feature.id : '';
  return id.startsWith(FEATURE_ID_PREFIX) ? id.slice(FEATURE_ID_PREFIX.length) : id;
}

/**
 * May this inname be published now? Status first, then the window (active now, or starting within
 * 30 days; ended more than an hour ago is gone).
 * @param {any} feature
 * @param {number} nowMs
 * @returns {{ state?: 'active'|'upcoming', startMs?: number, endMs?: number, skip?: 'status'|'unknownStatus'|'ended'|'future'|'invalid'|'noid' }}
 */
export function acceptInname(feature, nowMs) {
  const p = feature?.properties ?? {};
  const decision = statusDecision(p.Status);
  if (decision !== 'keep') return { skip: decision === 'skip' ? 'status' : 'unknownStatus' };
  if (!Number.isInteger(p.Werf_ID) || !innameIdOf(feature)) return { skip: 'noid' };
  const startMs = brusselsLocalToMs(p.Inname_van_datum);
  const endMs = brusselsLocalToMs(p.Inname_tot_datum);
  const iso = (/** @type {number | undefined} */ ms) => (ms === undefined ? undefined : new Date(ms).toISOString());
  const state = startMs === undefined ? 'invalid' : windowState({ start: iso(startMs), end: iso(endMs) }, nowMs);
  if (state !== 'active' && state !== 'upcoming') return { skip: state };
  return { state, startMs, endMs };
}

/**
 * The numbered road of an inname, from its `Ident8`. Roads without a page (B, T) give undefined.
 * @param {unknown} ident8
 * @param {AwvContext['roads']} roads
 * @returns {{ road: string, type: string, dir?: 1|2, part: 'main'|'side' } | undefined}
 */
export function roadOfInname(ident8, roads) {
  const exact = roadOfIdent8(ident8);
  const loose = !exact && typeof ident8 === 'string' ? LOOSE_IDENT_RE.exec(ident8.trim()) : null;
  const signed = loose ? signedRoadOf(`${loose[1].toUpperCase()}${Number(loose[2])}`) : undefined;
  const found = exact ? { road: exact.road, type: exact.type, dir: exact.dir, part: /** @type {'main'|'side'} */ (exact.main ? 'main' : 'side') } : signed ? { road: signed.road, type: signed.type, part: /** @type {const} */ ('main') } : undefined;
  return found && roads.info(found.road) ? found : undefined;
}

/** @param {any} geometry Lambert 72 */
function lambertParts(geometry) {
  if (geometry?.type === 'MultiLineString') return { lines: geometry.coordinates };
  if (geometry?.type === 'LineString') return { lines: [geometry.coordinates] };
  if (geometry?.type === 'Point') return { points: [geometry.coordinates] };
  if (geometry?.type === 'MultiPoint') return { points: geometry.coordinates };
  return {};
}

/** @param {import('../wegen/item-geometry.js').ItemGeometry} geometry @returns {import('../wegen/item-geometry.js').ItemGeometry} */
function reversed(geometry) {
  if (geometry.type === 'LineString') return { type: 'LineString', coordinates: [...geometry.coordinates].reverse() };
  if (geometry.type === 'MultiLineString') return { type: 'MultiLineString', coordinates: geometry.coordinates.map((l) => [...l].reverse()) };
  return geometry;
}

/**
 * Turn the line so it runs with the traffic and name the next place ahead. AWV draws an inname
 * from its first to its last reference point, whichever way the traffic drives. The road lines
 * know the way: a carriageway of a motorway or ring is stored as the traffic drives; an N-road is
 * stored once, with rising kilometre posts, and the last digit of `Ident8` tells the side (2 =
 * against).
 * @param {import('../wegen/item-geometry.js').ItemGeometry} geometry
 * @param {ReturnType<typeof roadOfInname>} road
 * @param {AwvContext['roads']} roads
 */
function withTraffic(geometry, road, roads) {
  const hit = road?.part === 'main' && geometry.type !== 'Point' ? roads.matchRoad(geometry) : undefined;
  if (!road || !hit || hit.road !== road.road || hit.part !== 'main' || hit.along === 0) return { geometry, to: undefined };
  const travel = road.type === 'N' && road.dir === 2 ? -1 : 1;
  return { geometry: hit.along === travel ? geometry : reversed(geometry), to: road.type === 'N' ? undefined : hit.towards(hit.along) };
}

/** "(Her)aanleg - Rijbaan incl. riolering - Mobiel" → "Soort werk: (her)aanleg (rijbaan incl. riolering)". */
/** @param {unknown} type */
export function kindLine(type) {
  const segments = typeof type === 'string' ? type.split(' - ').map((s) => s.trim()).filter((s) => s) : [];
  if (segments.length === 0) return undefined;
  const objects = segments.slice(1).filter((s) => s !== 'Mobiel').flatMap((s) => s.split(', '));
  const detail = objects.length > 0 && objects.length <= MAX_KIND_OBJECTS ? ` (${objects.join(', ').toLowerCase()})` : '';
  return `Soort werk: ${segments[0].toLowerCase()}${detail}`;
}

/** @param {string[]} parts mitigating measures as published, without the detours */
export function measuresLine(parts) {
  if (parts.length === 0) return undefined;
  const readable = parts.map((p) => p.replace(/\b1 rijstroken\b/, '1 rijstrook').replace(/^./, (c) => c.toLowerCase()));
  return `Maatregelen: ${readable.join('; ')}`;
}

/** @param {string} audience "alle", "<3,5t", "fietsers" */
function audienceLabel(audience) {
  const m = DETOUR_AUDIENCE_RE.exec(audience);
  return m ? `voertuigen ${m[1] === '<' ? 'tot' : 'boven'} ${m[2]} ton` : audience;
}

/**
 * @param {string[]} detourFor
 * @param {import('../gipod/detour.js').Diversion[] | undefined} diversions
 * @returns {{ detour?: string, detourGeom?: [number, number][] }}
 */
export function detourOfInname(detourFor, diversions) {
  const drawn = detourOf(diversions);
  if (detourFor.length === 0) return drawn;
  const detour = detourFor.includes('alle') ? 'Er is een omleiding voor alle verkeer.' : `Er is een omleiding voor ${detourFor.map(audienceLabel).join(', ')}.`;
  return { detour, detourGeom: drawn.detourGeom };
}

/**
 * @param {any} feature   one feature of `awv:Werf_Innames`, geometry in EPSG:31370
 * @param {AwvContext} ctx
 * @returns {{ item?: object, skip?: string, unknown: string[] }}
 */
export function buildAwvItem(feature, ctx) {
  const accepted = acceptInname(feature, ctx.nowMs);
  if (accepted.skip) return { skip: accepted.skip, unknown: [] };
  const p = feature.properties;
  const innameId = innameIdOf(feature);
  const verdict = verdictOfInname(p.Innametypes, p.Milderende_maatregelen);
  const geo = itemGeometry(lambertParts(feature.geometry));
  if (!geo.geometry || !geo.mid) return { skip: 'nogeom', unknown: verdict.unknown };

  const road = roadOfInname(p.Ident8, ctx.roads);
  const { geometry, to } = withTraffic(geo.geometry, road, ctx.roads);
  const side = isSideClosure(verdict.imp, road);
  const imp = side ? 'hinder' : verdict.imp;
  const closed = !side && verdict.closed;
  const cat = closed ? 'afsluiting' : 'werk';
  const place = ctx.gemeenteOf?.(geo.mid[0], geo.mid[1]);
  const measures = parseMitigation(p.Milderende_maatregelen);
  const text = cleanText(p.Omschrijving);
  const title = text ? truncateTitle(text) : [road?.road, place?.naam].filter((s) => s).join(' · ') || FALLBACK_TITLE;
  const id = `${ID_PREFIX}${p.Werf_ID}_${innameId.slice(0, SHORT_ID_LENGTH)}`;
  const start = /** @type {string} */ (toMinuteIso(accepted.startMs));
  const lanes = compact({ closed: verdict.lc, open: verdict.open });

  const props = compact({
    id,
    cat,
    sub: side ? SIDE_CLOSURE_SUB : verdict.sub,
    sev: DERIVED_SEVERITY[imp],
    title,
    road: road?.road,
    roadType: road?.type,
    gemeente: place?.naam,
    prov: place?.prov,
    start,
    end: toMinuteIso(accepted.endMs),
    closed: closed ? true : undefined,
    src: SOURCE_LABEL,
    imp,
    veh: verdict.veh,
    lc: verdict.lc,
  });
  const detail = compact({
    id,
    desc: joinParagraphs([text && text !== title ? text : undefined, kindLine(p.Type), measuresLine(measures.parts)]),
    ...detourOfInname(measures.detourFor, ctx.detours?.get(innameId)),
    lanes: Object.keys(lanes).length > 0 ? lanes : undefined,
    to,
    src: SOURCE_LABEL,
    upd: toMinuteIso(brusselsLocalToMs(p.Gewijzigd_op)) ?? start,
  });
  const gipodId = Number.isInteger(p.GIPOD_ID) ? p.GIPOD_ID : undefined;
  const item = compact({ id, role: 'planning', state: accepted.state, cat, geometry, mid: geo.mid, provCode: place?.provCode, gipodId, props, detail });
  return { item, unknown: verdict.unknown };
}
