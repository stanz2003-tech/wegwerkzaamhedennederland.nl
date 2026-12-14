import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRecord, compactPermit, permitToItem, permitWindow, retention } from '../src/street-manager.js';
import { placeLabel } from '../src/text.js';
import { slugify } from '../src/slug.js';

/**
 * Records below are real permits from the November 2026 archive (state on 1 December), in the
 * compact form the pipeline keeps. Only where a test says so is a field changed.
 */
const IRTHLINGBOROUGH = { ref: 'AD00169481877-01', er: 170455723, et: '2026-11-30T08:32:04.654Z', ev: 'PERMIT_GRANTED', ws: 'in_progress', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'North Northamptonshire Council', hac: '2840', po: 'ANGLIAN WATER', sn: 'IRTHLINGBOROUGH ROAD', an: null, tn: 'WELLINGBOROUGH', usrn: '42900274', geo: 'LINESTRING(490665.123405135 267406.720310102,490669.587115723 267403.045284352)', wc: 'immediate_urgent', at: 'Utility repair and maintenance works', s: '2026-11-28T14:04:00.000Z', e: '2026-12-04T00:00:00.000Z', st: '2026-11-28T14:04:00.000Z', en: null, as: '2026-11-28T14:04:00.000Z', ae: null, ttro: 'Not provided', ts: 'No', wlt: 'Footway, Carriageway, Verge', cf: 'no', rc: '2' };
const STANWAY = { ref: 'AD01310808362-01', er: 168882548, et: '2026-11-10T09:51:41.791Z', ev: 'PERMIT_GRANTED', ws: 'planned', ps: 'granted', tm: 'two_way_signals', ctm: null, ha: 'ESSEX COUNTY COUNCIL', hac: '1585', po: 'ANGLIAN WATER', sn: 'LONDON ROAD', an: null, tn: 'STANWAY', usrn: '8901111', geo: 'POINT(594243.516833361 224408.65)', wc: 'standard', at: 'Utility repair and maintenance works', s: '2026-12-10T00:00:00.000Z', e: '2026-12-16T00:00:00.000Z', st: null, en: null, as: null, ae: null, ttro: 'No', ts: 'Yes', wlt: 'Footway, Carriageway', cf: 'yes_provide_alternative_route', rc: '3' };
const STONELY = { ref: 'AD01210797986-05', er: 168869754, et: '2026-11-10T08:56:54.989Z', ev: 'PERMIT_ALTERATION_GRANTED', ws: 'planned', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'CAMBRIDGESHIRE COUNTY COUNCIL', hac: '535', po: 'ANGLIAN WATER', sn: 'MAIN ROAD', an: null, tn: 'STONELY', usrn: '17802894', geo: 'POINT(510928.874854483 266999.5134246)', wc: 'major', at: 'Utility repair and maintenance works', s: '2026-12-14T00:00:00.000Z', e: '2026-12-16T00:00:00.000Z', st: null, en: null, as: null, ae: null, ttro: 'Yes', ts: 'No', wlt: 'Verge', cf: 'yes_provide_alternative_route', rc: '3' };
const PRESTON_CAPES = { ref: 'AD00168946989-02', er: 168249474, et: '2026-11-02T16:32:25.807Z', ev: 'PERMIT_ALTERATION_GRANTED', ws: 'in_progress', ps: 'granted', tm: 'some_carriageway_incursion', ctm: 'no_carriageway_incursion', ha: 'West Northamptonshire Council', hac: '2845', po: 'ANGLIAN WATER', sn: 'HIGH STREET', an: null, tn: 'PRESTON CAPES', usrn: '10600020', geo: 'POINT(457524.611067351 255497.837489319)', wc: 'major', at: 'Utility repair and maintenance works', s: '2026-10-06T23:00:00.000Z', e: '2026-12-20T00:00:00.000Z', st: null, en: null, as: '2026-10-08T10:00:00.000Z', ae: null, ttro: 'No', ts: 'No', wlt: 'Verge', cf: 'no', rc: '4' };
const M65 = { ref: 'AE22806842155-02', er: 169653956, et: '2026-11-18T16:30:24.522Z', ev: 'PERMIT_GRANTED', ws: 'planned', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'NATIONAL HIGHWAYS', hac: '11', po: 'BLACKBURN WITH DARWEN BOROUGH COUNCIL', sn: 'M65 THROUGH J4 E', an: null, tn: 'BLACKBURN WITH DARWEN', usrn: '99502912', geo: 'LINESTRING(367919.14897696 424495.883034972,368077.209451241 424535.766038549,368866.98670479 424492.734376794)', wc: 'major', at: 'Highway improvement works', s: '2026-12-14T21:00:00.000Z', e: '2026-12-19T06:00:00.000Z', st: '2026-12-14T21:00:00.000Z', en: '2026-12-19T06:00:00.000Z', as: null, ae: null, ttro: 'Yes', ts: 'No', wlt: 'Carriageway', cf: 'no', rc: '5' };
const A21 = { ref: 'A2101CLAREMONT-01', er: 168371242, et: '2026-11-03T16:30:22.786Z', ev: 'PERMIT_GRANTED', ws: 'planned', ps: 'granted', tm: 'lane_closure', ctm: null, ha: 'NATIONAL HIGHWAYS', hac: '11', po: 'mua Electricity Limited', sn: 'A21 FROM J A28/A2100 TO J B2244', an: null, tn: 'ROTHER', usrn: '99507163', geo: 'LINESTRING(579741.976591595 114193.955129503,579769.676963547 114135.005257144)', wc: 'standard', at: 'New service connection', s: '2027-01-25T07:00:00.000Z', e: '2027-02-05T18:00:00.000Z', st: '2027-01-25T07:00:00.000Z', en: '2027-02-05T18:00:00.000Z', as: null, ae: null, ttro: 'No', ts: 'Yes', wlt: 'Carriageway', cf: 'no', rc: '1' };
const MARKET_DEEPING = { ref: 'AD022-SPA-07339-212-02', er: 169536113, et: '2026-11-17T16:06:41.527Z', ev: 'PERMIT_ALTERATION_GRANTED', ws: 'in_progress', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'LINCOLNSHIRE COUNTY COUNCIL', hac: '2500', po: 'ANGLIAN WATER', sn: 'MARKET DEEPING FOOTPATH 1/2', an: null, tn: 'MARKET DEEPING', usrn: '35811123', geo: 'LINESTRING(512135.593056096 311039.377733751,512171.039364347 311030.508365422)', wc: 'major', at: 'Utility asset works', s: '2026-08-02T23:00:00.000Z', e: '2027-02-12T00:00:00.000Z', st: null, en: null, as: '2026-08-03T09:50:00.000Z', ae: null, ttro: 'Yes', ts: 'No', wlt: 'Footpath', cf: 'no', rc: '8' };
const HAROLDS_BANK = { ref: 'AD03169473665-01', er: 169671934, et: '2026-11-19T08:46:50.285Z', ev: 'PERMIT_ALTERATION_GRANTED', ws: 'in_progress', ps: 'granted', tm: 'road_closure', ctm: null, ha: 'CAMBRIDGESHIRE COUNTY COUNCIL', hac: '535', po: 'ANGLIAN WATER', sn: 'HAROLDS BANK', an: null, tn: 'GOREFIELD', usrn: '14501459', geo: 'POINT(538732.633032118 311397.058355438)', wc: 'immediate_urgent', at: 'Utility repair and maintenance works', s: '2026-11-18T20:30:00.000Z', e: '2026-11-24T00:00:00.000Z', st: '2026-11-18T20:30:00.000Z', en: null, as: '2026-11-18T20:30:00.000Z', ae: null, ttro: 'Not provided', ts: 'No', wlt: 'Carriageway', cf: 'no', rc: '4' };
const ST_PAULS = { ref: 'AD01868803275_1-01', er: 170424712, et: '2026-11-27T16:22:03.273Z', ev: 'WORK_START', ws: 'in_progress', ps: 'submitted', tm: 'road_closure', ctm: null, ha: 'PETERBOROUGH CITY COUNCIL', hac: '540', po: 'ANGLIAN WATER', sn: 'ST PAULS ROAD', an: 'NEW ENGLAND', tn: 'PETERBOROUGH', usrn: '30101348', geo: 'POINT(518558.018234879 300986.05)', wc: 'immediate_urgent', at: 'Utility repair and maintenance works', s: '2026-11-27T15:38:00.000Z', e: '2026-12-03T00:00:00.000Z', st: '2026-11-27T15:38:00.000Z', en: null, as: '2026-11-27T15:38:00.000Z', ae: null, ttro: 'Not provided', ts: 'No', wlt: 'Carriageway', cf: 'no', rc: '3' };
const RISELEY_CANCELLED = { ref: '5A00176703567-01', er: 168154083, et: '2026-11-02T09:04:08.959Z', ev: 'PERMIT_CANCELLED', ws: 'cancelled', ps: 'cancelled', tm: 'give_and_take', ctm: null, ha: 'BEDFORD BOROUGH COUNCIL', hac: '235', po: 'Connected Kerb', sn: 'BOURNE ROAD', an: null, tn: 'RISELEY', usrn: '27300030', geo: 'POINT(503698.261680144 262600.765526469)', wc: 'standard', at: 'Utility asset works', s: '2026-08-09T23:00:00.000Z', e: '2026-08-14T23:00:00.000Z', st: null, en: null, as: null, ae: null, ttro: 'No', ts: 'No', wlt: 'Footway', cf: 'yes_provide_alternative_route', rc: '4' };

const NOW = Date.parse('2026-12-01T12:00:00Z');
const DAY = 86_400_000;

const AREAS = {
  2840: { code: 'E06000061', name: 'North Northamptonshire', slug: 'north-northamptonshire', region: 'East Midlands', regionCode: 'E12000004' },
  1585: { code: 'E10000012', name: 'Essex', slug: 'essex', region: 'East of England', regionCode: 'E12000006' },
  535: { code: 'E10000003', name: 'Cambridgeshire', slug: 'cambridgeshire', region: 'East of England', regionCode: 'E12000006' },
  2500: { code: 'E10000019', name: 'Lincolnshire', slug: 'lincolnshire', region: 'East Midlands', regionCode: 'E12000004' },
  540: { code: 'E06000031', name: 'Peterborough', slug: 'peterborough', region: 'East of England', regionCode: 'E12000006' },
  2845: { code: 'E06000062', name: 'West Northamptonshire', slug: 'west-northamptonshire', region: 'East Midlands', regionCode: 'E12000004' },
};
const EAST_SUSSEX = { code: 'E10000011', name: 'East Sussex', slug: 'east-sussex', region: 'South East', regionCode: 'E12000008' };

/** A stand-in for src/geography.js with the same three questions. */
const geo = {
  areaOfSwa: (/** @type {string} */ code) => AREAS[/** @type {keyof typeof AREAS} */ (/** @type {unknown} */ (code))],
  areaAt: () => EAST_SUSSEX,
  placeOf: (/** @type {string | undefined} */ town, /** @type {{ slug: string } | undefined} */ area) => (town && area && town !== 'LONDON' ? { name: placeLabel(town), slug: slugify(town) } : undefined),
};
const ctx = { nowMs: NOW, geo };

/** The SNS message a record came from, as far as the pipeline reads it. */
function messageOf(/** @type {Record<string, any>} */ rec) {
  return {
    event_reference: rec.er,
    event_type: rec.ev,
    event_time: rec.et,
    object_type: 'PERMIT',
    object_reference: rec.ref,
    version: 1,
    object_data: {
      permit_reference_number: rec.ref,
      work_status_ref: rec.ws,
      permit_status: rec.ps,
      traffic_management_type_ref: rec.tm,
      current_traffic_management_type_ref: rec.ctm ?? undefined,
      highway_authority: rec.ha,
      highway_authority_swa_code: rec.hac,
      promoter_organisation: rec.po,
      street_name: rec.sn,
      area_name: rec.an ?? '',
      town: rec.tn,
      usrn: rec.usrn,
      works_location_coordinates: rec.geo,
      work_category_ref: rec.wc,
      activity_type: rec.at,
      proposed_start_date: rec.s,
      proposed_end_date: rec.e,
      proposed_start_time: rec.st,
      proposed_end_time: rec.en,
      actual_start_date_time: rec.as,
      actual_end_date_time: rec.ae,
      is_ttro_required: rec.ttro,
      is_traffic_sensitive: rec.ts,
      works_location_type: rec.wlt,
      close_footway_ref: rec.cf,
      road_category: rec.rc,
    },
  };
}

test('compactPermit keeps exactly the fields the pipeline uses', () => {
  assert.deepEqual(compactPermit(messageOf(IRTHLINGBOROUGH)), IRTHLINGBOROUGH);
  assert.deepEqual(compactPermit(messageOf(PRESTON_CAPES)), PRESTON_CAPES);
});

test('compactPermit rejects what is not a permit message', () => {
  const base = messageOf(STANWAY);
  for (const bad of [null, 'text', 42, [], {}, { ...base, event_reference: 'x' }, { ...base, object_data: null }, { ...base, object_data: { ...base.object_data, permit_reference_number: '' } }, { ...base, object_data: { ...base.object_data, permit_reference_number: '../../etc/passwd' } }, { ...base, object_data: { ...base.object_data, permit_reference_number: 'x'.repeat(80) } }]) {
    assert.equal(compactPermit(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
});

test('compactPermit cleans and caps text from the feed', () => {
  const msg = messageOf(STANWAY);
  msg.object_data.street_name = `  LONDON \n ROAD ${'X'.repeat(500)}`;
  msg.object_data.works_location_coordinates = 'P'.repeat(200_000);
  msg.object_data.proposed_start_date = 12345;
  const rec = compactPermit(msg);

  assert.equal(rec?.sn?.length, 200);
  assert.ok(rec?.sn?.startsWith('LONDON ROAD X'));
  assert.equal(rec?.geo, null);
  assert.equal(rec?.s, null);
});

test('applyRecord: the message with the highest event reference wins, whatever the order', () => {
  /** @type {Map<string, any>} */
  const state = new Map();
  const started = { ...STANWAY, er: 200, ws: 'in_progress' };
  const granted = { ...STANWAY, er: 100 };

  assert.equal(applyRecord(state, started), true);
  assert.equal(applyRecord(state, granted), false);
  assert.equal(applyRecord(state, { ...started }), false);
  assert.equal(state.get(STANWAY.ref).ws, 'in_progress');
  assert.equal(applyRecord(state, { ...STANWAY, er: 300, ws: 'completed', ps: 'closed' }), true);
  assert.equal(state.get(STANWAY.ref).ws, 'completed');
});

test('applyRecord: a tombstone still blocks an older message that arrives late', () => {
  /** @type {Map<string, any>} */
  const state = new Map([[STANWAY.ref, { ref: STANWAY.ref, er: 300, et: '2026-11-30T10:00:00.000Z', x: 1 }]]);

  assert.equal(applyRecord(state, { ...STANWAY, er: 100 }), false);
  assert.equal(state.get(STANWAY.ref).x, 1);
});

test('permitWindow: works in progress run to the end of their last day', () => {
  assert.deepEqual(permitWindow(IRTHLINGBOROUGH, NOW), { state: 'active', start: '2026-11-28T14:04:00Z', end: '2026-12-05T00:00:00Z', dateOnly: 'e' });
});

test('permitWindow: a granted permit that starts within 30 days is planned', () => {
  assert.deepEqual(permitWindow(STANWAY, NOW), { state: 'upcoming', start: '2026-12-10T00:00:00Z', end: '2026-12-17T00:00:00Z', dateOnly: 'se' });
  assert.deepEqual(permitWindow(M65, NOW), { state: 'upcoming', start: '2026-12-14T21:00:00Z', end: '2026-12-19T06:00:00Z' });
  assert.deepEqual(permitWindow(A21, NOW), { skip: 'future' });
});

test('permitWindow: dates in summer are midnight in London, 23:00 UTC', () => {
  const summer = { ...STANWAY, s: '2026-08-09T23:00:00.000Z', e: '2026-08-14T23:00:00.000Z' };

  assert.deepEqual(permitWindow(summer, Date.parse('2026-08-01T12:00:00Z')), { state: 'upcoming', start: '2026-08-09T23:00:00Z', end: '2026-08-15T23:00:00Z', dateOnly: 'se' });
});

test('permitWindow: an end at 23:59 is the end of that day', () => {
  const rec = { ...STANWAY, s: '2026-12-10T08:00:00.000Z', e: '2026-12-16T23:59:00.000Z' };

  assert.deepEqual(permitWindow(rec, NOW), { state: 'upcoming', start: '2026-12-10T08:00:00Z', end: '2026-12-17T00:00:00Z', dateOnly: 'e' });
});

test('permitWindow: a start that has passed without a start notice is shown as not confirmed, for three days', () => {
  const rec = { ...STANWAY, s: '2026-11-30T00:00:00.000Z', e: '2026-12-16T00:00:00.000Z' };

  assert.deepEqual(permitWindow(rec, NOW), { state: 'active', start: '2026-11-30T00:00:00Z', end: '2026-12-17T00:00:00Z', dateOnly: 'se', unconfirmed: true });
  assert.deepEqual(permitWindow(rec, NOW + 3 * DAY), { skip: 'unstarted' });
});

test('permitWindow: a planned permit whose period has passed is gone', () => {
  assert.deepEqual(permitWindow({ ...STANWAY, s: '2026-11-20T00:00:00.000Z', e: '2026-11-25T00:00:00.000Z' }, NOW), { skip: 'ended' });
});

test('permitWindow: only granted permits are planned works', () => {
  assert.deepEqual(permitWindow({ ...STANWAY, ps: 'submitted' }, NOW), { skip: 'closed' });
  assert.deepEqual(permitWindow({ ...STANWAY, ps: 'refused' }, NOW), { skip: 'closed' });
  assert.deepEqual(permitWindow(RISELEY_CANCELLED, NOW), { skip: 'closed' });
  assert.deepEqual(permitWindow({ ...STANWAY, ws: 'completed', ps: 'closed' }, NOW), { skip: 'closed' });
  assert.equal(permitWindow({ ...STANWAY, ps: 'permit_modification_request' }, NOW).state, 'upcoming');
});

test('permitWindow: a provisional advance authorisation is not a permit yet', () => {
  assert.deepEqual(permitWindow({ ...STANWAY, wc: 'paa' }, NOW), { skip: 'paa' });
});

test('permitWindow: urgent works run before their permit is granted', () => {
  assert.equal(permitWindow(ST_PAULS, NOW).state, 'active');
  assert.equal(permitWindow({ ...ST_PAULS, ps: 'refused' }, NOW).state, 'active');
});

test('permitWindow: works in progress on a cancelled, revoked or closed permit are not shown', () => {
  for (const ps of ['cancelled', 'revoked', 'closed']) assert.deepEqual(permitWindow({ ...ST_PAULS, ps }, NOW), { skip: 'closed' }, ps);
});

test('permitWindow: past the end date without a stop notice', () => {
  // Harolds Bank was due to finish on 24 November; no stop notice by 1 December.
  // Up to two days late the closure still counts, with the date it was due.
  assert.deepEqual(permitWindow(HAROLDS_BANK, Date.parse('2026-11-26T12:00:00Z')), { state: 'active', start: '2026-11-18T20:30:00Z', due: '2026-11-25T00:00:00Z', dateOnly: 'e', overrun: 'recent' });
  // After that nobody can tell whether the road is still closed: the item stays, the verdict goes.
  assert.deepEqual(permitWindow(HAROLDS_BANK, NOW), { state: 'active', start: '2026-11-18T20:30:00Z', due: '2026-11-25T00:00:00Z', dateOnly: 'e', overrun: 'stale' });
  // Two weeks late it is a forgotten stop notice.
  assert.deepEqual(permitWindow(HAROLDS_BANK, Date.parse('2026-12-09T12:00:00Z')), { skip: 'stale' });
});

test('permitWindow: without usable dates there is nothing to show', () => {
  assert.deepEqual(permitWindow({ ...STANWAY, s: null }, NOW), { skip: 'invalid' });
  assert.deepEqual(permitWindow({ ...IRTHLINGBOROUGH, as: null, s: 'rubbish' }, NOW), { skip: 'invalid' });
  assert.deepEqual(permitWindow({ ...STANWAY, s: '2026-12-10T00:00:00.000Z', e: '2026-12-01T00:00:00.000Z' }, NOW), { skip: 'invalid' });
});

test('permitToItem: a road closure in progress', () => {
  const out = permitToItem(IRTHLINGBOROUGH, ctx);

  assert.equal(out.skip, undefined);
  const item = out.item;
  assert.equal(item?.id, 'SM-AD00169481877-01');
  assert.equal(item?.state, 'active');
  assert.equal(item?.cat, 'afsluiting');
  assert.equal(item?.provCode, 'E12000004');
  assert.equal(item?.geometry.type, 'LineString');
  assert.deepEqual(item?.props, {
    id: 'SM-AD00169481877-01',
    cat: 'afsluiting',
    sub: 'road_closure',
    sev: 3,
    title: 'Irthlingborough Road, Wellingborough',
    gemeente: 'North Northamptonshire',
    woonplaats: 'Wellingborough',
    prov: 'East Midlands',
    start: '2026-11-28T14:04:00Z',
    end: '2026-12-05T00:00:00Z',
    closed: true,
    src: 'Anglian Water',
    imp: 'dicht',
  });
  assert.deepEqual(item?.detail, {
    id: 'SM-AD00169481877-01',
    street: 'Irthlingborough Road',
    src: 'Anglian Water',
    status: 'in_progress',
    works: 'Utility repair and maintenance works',
    dateOnly: 'e',
    wc: 'immediate_urgent',
    ha: 'North Northamptonshire Council',
    loc: ['footway', 'carriageway', 'verge'],
    ref: 'AD00169481877-01',
    usrn: '42900274',
    upd: '2026-11-30T08:32:00Z',
  });
});

test('permitToItem: planned temporary traffic lights', () => {
  const { item } = permitToItem(STANWAY, ctx);

  assert.equal(item?.state, 'upcoming');
  assert.equal(item?.cat, 'werk');
  assert.deepEqual(item?.props, {
    id: 'SM-AD01310808362-01',
    cat: 'werk',
    sub: 'two_way_signals',
    sev: 2,
    title: 'London Road, Stanway',
    gemeente: 'Essex',
    woonplaats: 'Stanway',
    prov: 'East of England',
    start: '2026-12-10T00:00:00Z',
    end: '2026-12-17T00:00:00Z',
    src: 'Anglian Water',
    imp: 'hinder',
  });
  assert.equal(item?.detail.status, 'planned');
  assert.equal(item?.detail.dateOnly, 'se');
  assert.equal(item?.detail.fw, 'route');
  assert.equal(item?.detail.ts, true);
  assert.equal(item?.geometry.type, 'Point');
  assert.deepEqual(item?.mid, item?.geometry.coordinates);
});

test('permitToItem: a road closure stays a road closure when the works are in the verge', () => {
  const { item } = permitToItem(STONELY, ctx);

  assert.equal(item?.props.imp, 'dicht');
  assert.equal(item?.props.closed, true);
  assert.equal(item?.props.veh, undefined);
  assert.equal(item?.detail.ttro, true);
  assert.deepEqual(item?.detail.loc, ['verge']);
});

test('permitToItem: a closed public footpath is closed for people on foot, not a closed road', () => {
  const { item } = permitToItem(MARKET_DEEPING, ctx);

  assert.equal(item?.props.imp, 'dicht');
  assert.deepEqual(item?.props.veh, ['pedestrian']);
  assert.equal(item?.props.closed, undefined);
  assert.equal(item?.cat, 'werk');
  assert.equal(item?.props.sev, 1);
  assert.equal(item?.props.title, 'Market Deeping Footpath 1/2, Market Deeping');
});

test('permitToItem: a road closure next to a footpath is not read as a footpath closure', () => {
  // The works location alone ("Footpath") is not enough: the street has to be a footpath too.
  const { item } = permitToItem({ ...MARKET_DEEPING, sn: 'CHURCH STREET' }, ctx);

  assert.equal(item?.props.veh, undefined);
  assert.equal(item?.props.closed, true);
});

test('permitToItem: the traffic management in force now wins over the planned one', () => {
  const { item } = permitToItem({ ...IRTHLINGBOROUGH, ctm: 'two_way_signals' }, ctx);

  assert.equal(item?.props.sub, 'two_way_signals');
  assert.equal(item?.props.imp, 'hinder');
  assert.equal(item?.props.closed, undefined);
});

test('permitToItem: works without traffic control go to the list of minor works, not the map', () => {
  const out = permitToItem(PRESTON_CAPES, ctx);

  assert.equal(out.item, undefined);
  assert.deepEqual(out.minor, { area: 'west-northamptonshire', row: ['High Street', 'Preston Capes', 'no_carriageway_incursion', 'Anglian Water', '2026-10-08T10:00:00Z', '2026-12-21T00:00:00Z', 1] });
});

test('permitToItem: National Highways closures come from the National Highways feed', () => {
  assert.deepEqual(permitToItem(M65, ctx), { skip: 'nh-feed' });
});

test('permitToItem: a lane closure on a trunk road keeps its road number and takes its area from the map', () => {
  const { item } = permitToItem(A21, { nowMs: Date.parse('2027-01-10T12:00:00Z'), geo });

  assert.equal(item?.props.road, 'A21');
  assert.equal(item?.props.roadType, 'A');
  assert.equal(item?.props.title, 'A21 from J A28/A2100 to J B2244');
  // "ROTHER" is the district, not a town: no place, and the area found from the coordinates.
  assert.equal(item?.props.woonplaats, undefined);
  assert.equal(item?.props.gemeente, 'East Sussex');
  assert.equal(item?.provCode, 'E12000008');
  assert.equal(item?.props.src, 'mua Electricity Limited');
  assert.equal(item?.detail.ha, 'National Highways');
});

test('permitToItem: night hours in the permit dates are passed on as a hint', () => {
  const { item } = permitToItem({ ...M65, ha: 'LANCASHIRE COUNTY COUNCIL', hac: '2500' }, ctx);

  assert.equal(item?.detail.night, true);
  assert.equal(permitToItem(STANWAY, ctx).item?.detail.night, undefined);
  assert.equal(permitToItem(IRTHLINGBOROUGH, ctx).item?.detail.night, undefined);
});

test('permitToItem: start not confirmed and overdue works are marked, never stated as fact', () => {
  const unconfirmed = permitToItem({ ...STONELY, s: '2026-11-30T00:00:00.000Z' }, ctx).item;
  assert.equal(unconfirmed?.state, 'active');
  assert.equal(unconfirmed?.props.prob, 'probable');
  assert.equal(unconfirmed?.props.imp, 'dicht');

  const recent = permitToItem(HAROLDS_BANK, { nowMs: Date.parse('2026-11-26T12:00:00Z'), geo }).item;
  assert.equal(recent?.props.imp, 'dicht');
  assert.equal(recent?.props.prob, 'probable');
  assert.equal(recent?.props.end, undefined);
  assert.equal(recent?.detail.overrun, true);
  assert.equal(recent?.detail.due, '2026-11-25T00:00:00Z');

  const stale = permitToItem(HAROLDS_BANK, ctx).item;
  assert.equal(stale?.props.imp, 'onbekend');
  assert.equal(stale?.props.closed, undefined);
  assert.equal(stale?.props.sev, 1);
  assert.equal(stale?.cat, 'afsluiting');
  assert.equal(stale?.detail.overrun, true);
});

test('permitToItem: an unknown type of traffic management is shown without a verdict', () => {
  const { item } = permitToItem({ ...IRTHLINGBOROUGH, tm: 'something_new' }, ctx);

  assert.equal(item?.props.imp, 'onbekend');
  assert.equal(item?.props.sub, 'something_new');
  assert.equal(item?.cat, 'werk');
});

test('permitToItem: "LONDON" is not a place, and a missing street has a plain title', () => {
  const london = permitToItem({ ...IRTHLINGBOROUGH, tn: 'LONDON' }, ctx).item;
  assert.equal(london?.props.woonplaats, undefined);
  assert.equal(london?.props.title, 'Irthlingborough Road, North Northamptonshire');

  const unnamed = permitToItem({ ...IRTHLINGBOROUGH, sn: null }, ctx).item;
  assert.equal(unnamed?.props.title, 'Unnamed road, Wellingborough');
  assert.equal(unnamed?.detail.street, undefined);
});

test('permitToItem: no usable location, no item', () => {
  assert.deepEqual(permitToItem({ ...IRTHLINGBOROUGH, geo: null }, ctx), { skip: 'nogeom' });
  assert.deepEqual(permitToItem({ ...IRTHLINGBOROUGH, geo: 'POINT(0 0)' }, ctx), { skip: 'nogeom' });
  assert.deepEqual(permitToItem(RISELEY_CANCELLED, ctx), { skip: 'closed' });
});

test('retention: open permits are kept whole, closed ones as a tombstone for 45 days', () => {
  assert.equal(retention(IRTHLINGBOROUGH, NOW), 'keep');
  assert.equal(retention(STANWAY, NOW), 'keep');
  assert.equal(retention(A21, NOW), 'keep');
  assert.equal(retention(PRESTON_CAPES, NOW), 'keep');
  assert.equal(retention({ ...STANWAY, ps: 'submitted', et: '2026-11-28T09:00:00.000Z' }, NOW), 'tombstone');
  assert.equal(retention({ ...RISELEY_CANCELLED, et: '2026-11-25T09:00:00.000Z' }, NOW), 'tombstone');
  assert.equal(retention(RISELEY_CANCELLED, NOW), 'tombstone');
  // Cancelled 2 Nov 09:04: remembered until 17 Dec 09:04.
  assert.equal(retention(RISELEY_CANCELLED, Date.parse('2026-12-17T09:00:00Z')), 'tombstone');
  assert.equal(retention(RISELEY_CANCELLED, Date.parse('2026-12-17T09:10:00Z')), 'drop');
  // In progress but three weeks past its end: nothing will be published from it any more, but
  // its tombstone still guards against older messages.
  assert.equal(retention(HAROLDS_BANK, Date.parse('2026-12-20T12:00:00Z')), 'tombstone');
  assert.equal(retention(HAROLDS_BANK, Date.parse('2027-01-04T12:00:00Z')), 'drop');
  assert.equal(retention({ ref: 'X-01', er: 1, et: '2026-11-30T00:00:00.000Z', x: 1 }, NOW), 'tombstone');
  assert.equal(retention({ ref: 'X-01', er: 1, et: '2026-11-01T00:00:00.000Z', x: 1 }, NOW), 'tombstone');
  assert.equal(retention({ ref: 'X-01', er: 1, et: '2026-10-15T00:00:00.000Z', x: 1 }, NOW), 'drop');
});

// Review 14 Dec 2026: with a 14-day tombstone, replaying November's archive on 23 December
// brought back a road closure granted on 20 November and cancelled on 3 December, as planned.
// The archive of a month is replayed up to the 23rd of the next month (and a repair within that
// month replays it later still), so the tombstone must outlive that.
test('a cancel stays remembered until the archive with the older grant has been replayed', () => {
  const grant = { ...PRESTON_CAPES, ref: 'TEST-1234-01', er: 100, et: '2026-11-20T10:00:00.000Z', ws: 'planned', ps: 'granted', tm: 'road_closure', s: '2027-01-10T08:00:00.000Z', e: '2027-01-12T17:00:00.000Z' };
  const cancel = { ref: 'TEST-1234-01', er: 120, et: '2026-12-03T10:00:00.000Z', x: /** @type {const} */ (1) };
  const replayDay = Date.parse('2026-12-23T11:40:00Z');
  assert.equal(retention(cancel, replayDay), 'tombstone');
  const state = new Map([[cancel.ref, cancel]]);
  assert.equal(applyRecord(state, grant), false);
  assert.equal(state.get(cancel.ref), cancel);
});
