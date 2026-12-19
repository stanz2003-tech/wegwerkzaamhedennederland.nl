/**
 * DfT Street Manager permits → items of the data contract (docs/spec.md §3).
 *
 * Street Manager cannot be queried: it pushes one message per change of a permit, and every
 * message carries the whole permit. The pipeline keeps the latest message per permit in a compact
 * record (`compactPermit`, `applyRecord`) and decides at every run what that record means now
 * (`permitWindow`, `permitToItem`).
 *
 * The thresholds below come from the November 2026 archive (375,238 permits, state on
 * 1 December). Promoters must send start and stop notices by the end of the next working day,
 * and a good share do not:
 *   - 10,668 granted permits had a start date in the past and no start notice. 72% of those
 *     starts were less than two days old, after three days the tail is thin (4%).
 *   - 20% of the road closures "in progress" were past their end date. Works that really overrun
 *     get a new end date (the promoter pays a daily charge otherwise), so a closure long past its
 *     end is almost always a forgotten stop notice: the road is open.
 */

import { clean, orgLabel, roadOf, streetLabel } from './text.js';
import { DAY_MS, isLocalMidnight, londonClock, nextLocalMidnight, toMinuteIso, toMs } from './time.js';
import { wktToGeometry } from './wkt.js';

/** Days a planned start may have passed without a start notice before the permit is dropped. */
export const UNCONFIRMED_DAYS = 3;
/** Days past the end date within which works in progress still count as stated. */
export const OVERRUN_STATED_DAYS = 2;
/** Days past the end date after which works in progress are no longer shown at all. */
export const OVERRUN_SHOWN_DAYS = 14;
/** Planned works are published this many days ahead (the same horizon as the other sources). */
export const PLANNED_DAYS = 30;
/**
 * Days a closed permit is remembered, so a late older message cannot bring it back. The archive
 * of a month is replayed up to the 23rd of the next month, and a repair can replay it later in
 * that month still: an older grant from it must meet the tombstone of a cancel from the start of
 * the month. About 10,000 permits close a day, so this keeps ~450,000 tombstones (~8 MB gzip).
 */
export const TOMBSTONE_DAYS = 45;

const HIGHWAY_AUTHORITY_NATIONAL_HIGHWAYS = '11';

/**
 * Traffic management types (`traffic_management_type_ref`). Tier 1 is shown on the map; tier 2
 * (works beside the carriageway) only in the per-area list of minor works.
 * @type {Record<string, { imp: 'dicht' | 'hinder' | 'geen', cat: 'afsluiting' | 'werk', sev: 1 | 2 | 3, tier: 1 | 2 }>}
 */
export const TRAFFIC_MANAGEMENT = Object.freeze({
  road_closure: { imp: 'dicht', cat: 'afsluiting', sev: 3, tier: 1 },
  lane_closure: { imp: 'hinder', cat: 'werk', sev: 2, tier: 1 },
  contra_flow: { imp: 'hinder', cat: 'werk', sev: 2, tier: 1 },
  multi_way_signals: { imp: 'hinder', cat: 'werk', sev: 2, tier: 1 },
  two_way_signals: { imp: 'hinder', cat: 'werk', sev: 2, tier: 1 },
  convoy_workings: { imp: 'hinder', cat: 'werk', sev: 2, tier: 1 },
  stop_go_boards: { imp: 'hinder', cat: 'werk', sev: 2, tier: 1 },
  priority_working: { imp: 'hinder', cat: 'werk', sev: 1, tier: 1 },
  give_and_take: { imp: 'hinder', cat: 'werk', sev: 1, tier: 1 },
  temp_obstruction_15_minute_delay: { imp: 'hinder', cat: 'werk', sev: 1, tier: 1 },
  some_carriageway_incursion: { imp: 'hinder', cat: 'werk', sev: 1, tier: 2 },
  no_carriageway_incursion: { imp: 'geen', cat: 'werk', sev: 1, tier: 2 },
});

const WORKS_LOCATIONS = new Set(['footway', 'carriageway', 'verge', 'footpath', 'cycleway', 'bus stop or stand', 'parking place']);
const FOOTWAY_CLOSURE = Object.freeze({ yes_provide_alternative_route: 'route', yes_provide_pedestrian_walkway: 'walkway' });
const PERMIT_OVER = new Set(['cancelled', 'revoked', 'closed']);
const PERMIT_GRANTED = new Set(['granted', 'permit_modification_request']);
const FOOTPATH_NAME = /\b(FOOTPATH|BRIDLEWAY)\b/i;

const REF = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,49}$/;
const CODE = /^[a-z0-9_]{1,60}$/;
const EVENT = /^[A-Z0-9_]{1,60}$/;
const DIGITS = /^\d{1,12}$/;
const MAX_WKT = 100_000;
const TITLE_MAX = 120;

/**
 * @typedef {object} PermitRecord  the latest message of one permit, compact
 * @property {string} ref   permit_reference_number
 * @property {number} er    event_reference: higher is newer
 * @property {string | null} et    event_time
 * @property {string | null} ev    event_type
 * @property {string | null} ws    work_status_ref
 * @property {string | null} ps    permit_status
 * @property {string | null} tm    traffic_management_type_ref
 * @property {string | null} ctm   current_traffic_management_type_ref
 * @property {string | null} ha    highway_authority
 * @property {string | null} hac   highway_authority_swa_code
 * @property {string | null} po    promoter_organisation
 * @property {string | null} sn    street_name
 * @property {string | null} an    area_name
 * @property {string | null} tn    town
 * @property {string | null} usrn
 * @property {string | null} geo   works_location_coordinates (WKT, EPSG:27700)
 * @property {string | null} wc    work_category_ref
 * @property {string | null} at    activity_type
 * @property {string | null} s     proposed_start_date
 * @property {string | null} e     proposed_end_date
 * @property {string | null} st    proposed_start_time
 * @property {string | null} en    proposed_end_time
 * @property {string | null} as    actual_start_date_time
 * @property {string | null} ae    actual_end_date_time
 * @property {string | null} ttro  is_ttro_required
 * @property {string | null} ts    is_traffic_sensitive
 * @property {string | null} wlt   works_location_type
 * @property {string | null} cf    close_footway_ref
 * @property {string | null} rc    road_category
 */

/** @typedef {{ ref: string, er: number, et: string | null, x: 1 }} Tombstone */
/** @typedef {{ code: string, name: string, slug: string, region: string, regionCode: string }} Area */
/** @typedef {{ name: string, slug: string }} Place */
/**
 * @typedef {object} Geography
 * @property {(swaCode: string) => Area | undefined} areaOfSwa
 * @property {(lonLat: [number, number]) => Area | undefined} areaAt
 * @property {(town: string | undefined, area: Area | undefined) => Place | undefined} placeOf
 */
/**
 * @typedef {object} PermitWindow
 * @property {'active' | 'upcoming'} state
 * @property {string} start
 * @property {string=} end            exclusive; absent when the works are past their end date
 * @property {string=} due            the end date that has passed
 * @property {'s' | 'e' | 'se'=} dateOnly   which ends were published as a date without a time
 * @property {'recent' | 'stale'=} overrun
 * @property {true=} unconfirmed      start date passed, no start notice yet
 */
/** @typedef {'closed' | 'paa' | 'ended' | 'future' | 'stale' | 'unstarted' | 'invalid' | 'nogeom' | 'nh-feed' | 'noarea'} SkipReason */

/**
 * One Street Manager message (the JSON in the SNS `Message`) → compact record.
 * Everything in it is untrusted: wrong types become null, text is cleaned and capped.
 * @param {unknown} message
 * @returns {PermitRecord | null}  null when it is not a usable permit message
 */
export function compactPermit(message) {
  if (!isObject(message)) return null;
  const data = message.object_data;
  if (!isObject(data)) return null;
  const er = message.event_reference;
  if (typeof er !== 'number' || !Number.isFinite(er)) return null;
  const ref = typeof data.permit_reference_number === 'string' ? data.permit_reference_number.trim() : '';
  if (!REF.test(ref)) return null;
  const geo = typeof data.works_location_coordinates === 'string' && data.works_location_coordinates.length <= MAX_WKT ? data.works_location_coordinates.trim() : null;

  return {
    ref,
    er,
    et: iso(message.event_time),
    ev: matching(message.event_type, EVENT),
    ws: matching(data.work_status_ref, CODE),
    ps: matching(data.permit_status, CODE),
    tm: matching(data.traffic_management_type_ref, CODE),
    ctm: matching(data.current_traffic_management_type_ref, CODE),
    ha: clean(data.highway_authority, 120) ?? null,
    hac: digits(data.highway_authority_swa_code),
    po: clean(data.promoter_organisation, 120) ?? null,
    sn: clean(data.street_name, 200) ?? null,
    an: clean(data.area_name, 80) ?? null,
    tn: clean(data.town, 80) ?? null,
    usrn: digits(data.usrn),
    geo: geo || null,
    wc: matching(data.work_category_ref, CODE),
    at: clean(data.activity_type, 120) ?? null,
    s: iso(data.proposed_start_date),
    e: iso(data.proposed_end_date),
    st: iso(data.proposed_start_time),
    en: iso(data.proposed_end_time),
    as: iso(data.actual_start_date_time),
    ae: iso(data.actual_end_date_time),
    ttro: clean(data.is_ttro_required, 20) ?? null,
    ts: clean(data.is_traffic_sensitive, 20) ?? null,
    wlt: clean(data.works_location_type, 120) ?? null,
    cf: matching(data.close_footway_ref, CODE),
    rc: digits(data.road_category),
  };
}

/**
 * Put a record into the state when it is newer than what the state has for that permit.
 * @param {Map<string, PermitRecord | Tombstone>} state
 * @param {PermitRecord | Tombstone} record
 * @returns {boolean}  true when the state changed
 */
export function applyRecord(state, record) {
  const current = state.get(record.ref);
  if (current && current.er >= record.er) return false;
  state.set(record.ref, record);
  return true;
}

/**
 * What the state should remember of a record: the whole record while it can still be published,
 * a tombstone for a while after that, then nothing.
 * @param {PermitRecord | Tombstone} record
 * @param {number} nowMs
 * @returns {'keep' | 'tombstone' | 'drop'}
 */
export function retention(record, nowMs) {
  if (!('x' in record)) {
    const window = permitWindow(record, nowMs);
    if ('state' in window || window.skip === 'future') return 'keep';
  }
  const eventMs = toMs(record.et);
  return eventMs !== undefined && nowMs - eventMs <= TOMBSTONE_DAYS * DAY_MS ? 'tombstone' : 'drop';
}

/**
 * Is this permit running or coming, and from when to when?
 * @param {PermitRecord} rec
 * @param {number} nowMs
 * @returns {PermitWindow | { skip: SkipReason }}
 */
export function permitWindow(rec, nowMs) {
  if (rec.ws === 'in_progress') {
    if (rec.ps && PERMIT_OVER.has(rec.ps)) return { skip: 'closed' };
    return runningWindow(rec, nowMs);
  }
  if (rec.ws === 'planned' && rec.ps && PERMIT_GRANTED.has(rec.ps)) {
    // A provisional advance authorisation reserves road space months ahead; the permit that
    // follows it has its own reference and its own messages.
    if (rec.wc === 'paa') return { skip: 'paa' };
    return plannedWindow(rec, nowMs);
  }
  return { skip: 'closed' };
}

/** @param {PermitRecord} rec @param {number} nowMs @returns {PermitWindow | { skip: SkipReason }} */
function runningWindow(rec, nowMs) {
  const actualStart = toMs(rec.as);
  const startMs = actualStart ?? toMs(rec.s);
  if (startMs === undefined) return { skip: 'invalid' };
  const end = endOf(rec.e);
  const startIsDate = actualStart === undefined && isLocalMidnight(startMs);
  const dateOnly = dateOnlyOf(startIsDate, end?.isDate ?? false);
  const start = /** @type {string} */ (toMinuteIso(startMs));

  if (!end) return { state: 'active', start, ...dateOnly };
  if (end.ms >= nowMs) return { state: 'active', start, end: /** @type {string} */ (toMinuteIso(end.ms)), ...dateOnly };

  const lateDays = (nowMs - end.ms) / DAY_MS;
  if (lateDays > OVERRUN_SHOWN_DAYS) return { skip: 'stale' };
  return { state: 'active', start, due: /** @type {string} */ (toMinuteIso(end.ms)), ...dateOnly, overrun: lateDays <= OVERRUN_STATED_DAYS ? 'recent' : 'stale' };
}

/** @param {PermitRecord} rec @param {number} nowMs @returns {PermitWindow | { skip: SkipReason }} */
function plannedWindow(rec, nowMs) {
  const startMs = toMs(rec.s);
  if (startMs === undefined) return { skip: 'invalid' };
  const end = endOf(rec.e);
  if (end && end.ms <= startMs) return { skip: 'invalid' };
  if (end && end.ms < nowMs) return { skip: 'ended' };

  const dateOnly = dateOnlyOf(isLocalMidnight(startMs), end?.isDate ?? false);
  /** @type {PermitWindow} */
  const window = { state: 'upcoming', start: /** @type {string} */ (toMinuteIso(startMs)), ...(end ? { end: /** @type {string} */ (toMinuteIso(end.ms)) } : {}), ...dateOnly };
  if (startMs > nowMs) return startMs - nowMs > PLANNED_DAYS * DAY_MS ? { skip: 'future' } : window;
  if (nowMs - startMs > UNCONFIRMED_DAYS * DAY_MS) return { skip: 'unstarted' };
  return { ...window, state: 'active', unconfirmed: true };
}

/**
 * The end of a permit. An end at midnight (or at 23:59) is a date: the works may run to the end
 * of that day. 10,559 planned permits in the archive start and end on the same date.
 * @param {string | null} iso
 * @returns {{ ms: number, isDate: boolean } | undefined}
 */
function endOf(iso) {
  const ms = toMs(iso);
  if (ms === undefined) return undefined;
  if (isLocalMidnight(ms)) return { ms: nextLocalMidnight(ms), isDate: true };
  const clock = londonClock(ms);
  if (clock.hour === 23 && clock.minute === 59) return { ms: nextLocalMidnight(ms), isDate: true };
  return { ms, isDate: false };
}

/** @param {boolean} startIsDate @param {boolean} endIsDate @returns {{ dateOnly?: 's' | 'e' | 'se' }} */
function dateOnlyOf(startIsDate, endIsDate) {
  if (startIsDate && endIsDate) return { dateOnly: 'se' };
  if (startIsDate) return { dateOnly: 's' };
  if (endIsDate) return { dateOnly: 'e' };
  return {};
}

/**
 * @param {PermitRecord} rec
 * @param {{ nowMs: number, geo: Geography }} ctx
 * @returns {{ item?: import('./item.js').Item, minor?: { area: string, row: unknown[] }, skip?: SkipReason }}
 */
export function permitToItem(rec, ctx) {
  const window = permitWindow(rec, ctx.nowMs);
  if ('skip' in window) return { skip: window.skip };

  const type = rec.ctm ?? rec.tm ?? 'unknown';
  const known = TRAFFIC_MANAGEMENT[type];
  const isNationalHighways = rec.hac === HIGHWAY_AUTHORITY_NATIONAL_HIGHWAYS;
  // The National Highways feed has the same closure, with the hours of every night.
  if (isNationalHighways && type === 'road_closure') return { skip: 'nh-feed' };

  const located = wktToGeometry(rec.geo);
  if (!located) return { skip: 'nogeom' };

  const area = (rec.hac ? ctx.geo.areaOfSwa(rec.hac) : undefined) ?? ctx.geo.areaAt(located.mid);
  // On the trunk road network the gazetteer's "town" is the district, not a place.
  const place = ctx.geo.placeOf(isNationalHighways ? undefined : rec.tn ?? undefined, area);
  const street = rec.sn ? streetLabel(rec.sn) : undefined;
  const promoter = rec.po ? orgLabel(rec.po) : 'Not stated';

  if (known?.tier === 2) {
    if (!area || window.overrun === 'stale') return { skip: area ? 'stale' : 'noarea' };
    return { minor: { area: area.slug, row: [street ?? 'Unnamed road', place?.name ?? null, type, promoter, window.start, window.end ?? null, window.state === 'active' ? 1 : 0] } };
  }

  const isFootpath = rec.wlt?.toLowerCase() === 'footpath' && FOOTPATH_NAME.test(rec.sn ?? '');
  const stale = window.overrun === 'stale';
  const imp = stale || !known ? 'onbekend' : known.imp;
  const cat = !known || (isFootpath && known.cat === 'afsluiting') ? 'werk' : known.cat;
  const closed = imp === 'dicht' && !isFootpath;
  const road = roadOf(rec.sn ?? undefined);
  const id = `SM-${rec.ref}`;

  const props = {
    id,
    cat,
    sub: type,
    sev: stale || isFootpath || !known ? 1 : known.sev,
    title: titleOf(street, place, road ? undefined : area),
    ...(road ? { road: road.road, roadType: road.roadType } : {}),
    ...(area ? { gemeente: area.name } : {}),
    ...(place ? { woonplaats: place.name } : {}),
    ...(area ? { prov: area.region } : {}),
    start: window.start,
    ...(window.end ? { end: window.end } : {}),
    ...(closed ? { closed: true } : {}),
    ...(window.unconfirmed || window.overrun === 'recent' ? { prob: 'probable' } : {}),
    src: promoter,
    imp,
    ...(isFootpath ? { veh: ['pedestrian'] } : {}),
  };

  const footway = rec.cf ? FOOTWAY_CLOSURE[/** @type {keyof typeof FOOTWAY_CLOSURE} */ (rec.cf)] : undefined;
  const locations = worksLocations(rec.wlt);
  const detail = {
    id,
    ...(street ? { street } : {}),
    src: promoter,
    status: rec.ws,
    ...(rec.at ? { works: rec.at } : {}),
    ...(window.dateOnly ? { dateOnly: window.dateOnly } : {}),
    ...(window.overrun ? { overrun: true, due: window.due } : {}),
    ...(isNightSpan(window) ? { night: true } : {}),
    ...(rec.wc ? { wc: rec.wc } : {}),
    ...(rec.ha ? { ha: orgLabel(rec.ha) } : {}),
    ...(footway ? { fw: footway } : {}),
    ...(locations.length > 0 ? { loc: locations } : {}),
    ...(rec.ttro === 'Yes' ? { ttro: true } : {}),
    ...(rec.ts === 'Yes' ? { ts: true } : {}),
    ref: rec.ref,
    ...(rec.usrn ? { usrn: rec.usrn } : {}),
    upd: toMinuteIso(rec.et ?? undefined) ?? window.start,
  };

  return { item: { id, role: 'planning', state: window.state, cat, geometry: located.geometry, mid: located.mid, ...(area ? { provCode: area.regionCode } : {}), props, detail } };
}

/**
 * "Elmsett Road, Aldham". A numbered trunk road needs no area behind it.
 * @param {string | undefined} street
 * @param {Place | undefined} place
 * @param {Area | undefined} area
 */
function titleOf(street, place, area) {
  const where = place?.name ?? area?.name;
  const title = where ? `${street ?? 'Unnamed road'}, ${where}` : street ?? 'Unnamed road';
  if (title.length <= TITLE_MAX) return title;
  const cut = title.slice(0, TITLE_MAX - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), TITLE_MAX / 2)).trimEnd()}…`;
}

/**
 * The open data has no working hours. Dates that start in the evening and end in the early
 * morning days later are the one hint that the works are done at night.
 * @param {PermitWindow} window
 */
function isNightSpan(window) {
  if (window.dateOnly || !window.end) return false;
  const startMs = /** @type {number} */ (toMs(window.start));
  const endMs = /** @type {number} */ (toMs(window.end));
  if (endMs - startMs <= DAY_MS) return false;
  const startHour = londonClock(startMs).hour;
  const end = londonClock(endMs);
  return (startHour >= 19 || startHour < 4) && (end.hour < 7 || (end.hour === 7 && end.minute === 0));
}

/** @param {string | null} raw  "Footway, Carriageway, Verge" */
function worksLocations(raw) {
  if (!raw) return [];
  return raw
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => WORKS_LOCATIONS.has(part));
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {unknown} value @param {RegExp} pattern */
function matching(value, pattern) {
  return typeof value === 'string' && pattern.test(value) ? value : null;
}

/** @param {unknown} value */
function digits(value) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  return DIGITS.test(text) ? text : null;
}

/** @param {unknown} value  an ISO date-time as a string that parses */
function iso(value) {
  return typeof value === 'string' && value.length <= 40 && toMs(value) !== undefined ? value : null;
}
